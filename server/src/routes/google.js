/**
 * EyeKart GO 04 — Google Business Ecosystem routes.
 *
 * Public:
 *   GET  /api/google/client-config   (public identifiers only: client id is
 *                                      public by GIS design; no secrets)
 *   POST /api/auth/google            (GIS sign-in: verify ID token, link or
 *                                      create a CUSTOMER account, start a
 *                                      DB-backed session)
 *   POST /api/auth/google/link       (signed-in user links a Google identity)
 *   POST /api/auth/google/unlink     (signed-in user removes the link)
 *   POST /api/auth/google/revoke     (revoke all sessions for the user)
 * Admin (owner-level, ADMIN role):
 *   GET  /api/admin/google/integrations
 *   GET  /api/admin/google/integrations/:service
 *
 * Rules:
 *   - Google sign-in never changes a role. New accounts are CUSTOMER.
 *   - Password auth is untouched and keeps working.
 *   - The raw session token travels ONLY in the HttpOnly cookie (same rule
 *     as /api/auth/login) — never in a JSON body.
 *   - Bag preservation: Google sign-in behaves exactly like password
 *     login — the client calls POST /api/cart/merge with its guest items
 *     afterwards (existing flow); nothing about the bag is destroyed here.
 *   - All Google auth endpoints are rate-limited like password login.
 *   - No Google authorization is ever simulated: without a verified ID
 *     token the endpoints fail closed (503 GOOGLE_NOT_CONFIGURED or 401).
 */
'use strict';

const crypto = require('crypto');
const { query } = require('../db/pool');
const { logAuditEvent } = require('../services/auditService');
const { requireAuth, requireRole } = require('../middleware/auth');
const { rateLimitAuth } = require('../middleware/rateLimit');
const config = require('../config/env');
const { BRAND } = require('../config/brand');
const { readGoogleConfig } = require('../config/google');
const {
  createNonce,
  verifyGoogleIdToken,
  decideGoogleLink
} = require('../services/google/googleAuthService');
const {
  createSession,
  invalidateSession,
  invalidateSessionsForUser,
  sanitizeUser,
  hashPassword
} = require('../services/authService');
const { getIntegrationStatuses, getIntegrationStatus } = require('../services/google/integrationStatusService');

function setSessionCookie(reply, session) {
  reply.setCookie('eyekart_session', session.rawToken, {
    path: '/',
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    expires: session.expiresAt
  });
}

async function readStatusProbes() {
  // Best-effort: the status table may not exist on older databases (the
  // GO 04 migration adds it). Any failure degrades to "no probe data" —
  // states then fall back to the honest config verdict.
  try {
    const res = await query(
      'SELECT service, status, last_success_at, last_error FROM google_integration_status'
    );
    const probes = {};
    for (const row of res.rows) {
      probes[row.service] = {
        lastSuccessAt: row.last_success_at ? new Date(row.last_success_at).toISOString() : null,
        lastError: row.last_error || null
      };
    }
    return probes;
  } catch {
    return {};
  }
}

async function googleRoutes(fastify, options) {
  // --- Public client config (public identifiers only) ---
  fastify.get('/api/google/client-config', async (req, reply) => {
    const cfg = readGoogleConfig();
    return reply.send({
      success: true,
      brandName: BRAND.publicName,
      googleSignInEnabled: Boolean(cfg.signIn.enabled && cfg.signIn.clientId),
      // The GIS client id is a public identifier by design (it is embedded
      // in frontend JS by Google's own integration). No secret is exposed.
      clientId: cfg.signIn.enabled ? (cfg.signIn.clientId || null) : null
    });
  });

  // --- GIS sign-in: verify the ID token, then link / create / log in ---
  fastify.post('/api/auth/google', { preHandler: rateLimitAuth }, async (req, reply) => {
    const { idToken, nonce } = req.body || {};
    let identity;
    try {
      identity = await verifyGoogleIdToken({ idToken, expectedNonce: nonce || null });
    } catch (err) {
      await logAuditEvent({
        actorRole: 'ANONYMOUS',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        action: 'GOOGLE_SIGNIN_FAILED',
        entity: 'User',
        correlationId: req.id,
        metadata: { code: err.code || 'INVALID_ID_TOKEN' }
      });
      const status = err.statusCode || 401;
      return reply.status(status).send({
        success: false,
        error: err.code === 'GOOGLE_NOT_CONFIGURED'
          ? 'Google Sign-In is not configured yet.'
          : 'Google sign-in could not be verified.',
        code: err.code || 'INVALID_ID_TOKEN'
      });
    }

    const bySub = await query(
      'SELECT id, email, full_name, role, is_active, created_at FROM users WHERE google_sub = $1',
      [identity.sub]
    );
    const byEmail = await query(
      'SELECT id, email, full_name, role, is_active, created_at FROM users WHERE email = $1',
      [identity.email]
    );
    const decision = decideGoogleLink({
      userByGoogleSub: bySub.rows[0] || null,
      userByEmail: byEmail.rows[0] || null,
      currentUserId: null,
      googleSub: identity.sub,
      googleEmail: identity.email
    });

    if (decision.action === 'account_deactivated') {
      return reply.status(403).send({ success: false, error: 'Account is deactivated.', code: 'ACCOUNT_DEACTIVATED' });
    }

    let user = decision.user || null;
    try {
      if (decision.action === 'create') {
        // New Google-only accounts get a random, unknown password hash:
        // password login is impossible until the owner sets a password via
        // the existing change-password flow. Role is always CUSTOMER.
        const unusablePassword = crypto.randomBytes(32).toString('hex');
        const passwordHash = await hashPassword(unusablePassword);
        const fullName = identity.fullName || identity.email.split('@')[0];
        const created = await query(
          `INSERT INTO users (email, full_name, password_hash, role, google_sub, google_email, google_linked_at)
           VALUES ($1, $2, $3, 'CUSTOMER', $4, $5, NOW())
           RETURNING id, email, full_name, role, is_active, created_at`,
          [identity.email, fullName, passwordHash, identity.sub, identity.email]
        );
        user = created.rows[0];
        await logAuditEvent({
          actorId: user.id, actorRole: 'CUSTOMER', ipAddress: req.ip,
          userAgent: req.headers['user-agent'], action: 'USER_REGISTERED_GOOGLE',
          entity: 'User', entityId: user.id, correlationId: req.id,
          metadata: { via: 'google', email: identity.email }
        });
      } else if (decision.action === 'link_and_login') {
        await query(
          'UPDATE users SET google_sub = $1, google_email = $2, google_linked_at = NOW() WHERE id = $3',
          [identity.sub, identity.email, user.id]
        );
        await logAuditEvent({
          actorId: user.id, actorRole: user.role, ipAddress: req.ip,
          userAgent: req.headers['user-agent'], action: 'GOOGLE_ACCOUNT_LINKED',
          entity: 'User', entityId: user.id, correlationId: req.id,
          metadata: { via: 'google_signin', email: identity.email }
        });
      }
    } catch (err) {
      // A concurrent sign-in racing the same link/create surfaces as a
      // unique-violation; re-read instead of failing the user.
      if (err.code === '23505') {
        const retry = await query(
          'SELECT id, email, full_name, role, is_active, created_at FROM users WHERE google_sub = $1 OR email = $2 LIMIT 1',
          [identity.sub, identity.email]
        );
        user = retry.rows[0] || null;
      }
      if (!user) throw err;
    }

    if (!user || !user.is_active) {
      return reply.status(403).send({ success: false, error: 'Account is deactivated.', code: 'ACCOUNT_DEACTIVATED' });
    }

    const session = await createSession(user.id, req.ip, req.headers['user-agent']);
    setSessionCookie(reply, session);
    await logAuditEvent({
      actorId: user.id, actorRole: user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'LOGIN_SUCCESS',
      entity: 'User', entityId: user.id, correlationId: req.id,
      metadata: { via: 'google', role: user.role }
    });
    return reply.send({
      success: true,
      message: 'Authentication successful.',
      user: sanitizeUser(user),
      // Bag preservation: same flow as password login — the client merges
      // its guest bag via POST /api/cart/merge after sign-in.
      bagMergeEndpoint: '/api/cart/merge'
    });
  });

  // --- Link a Google identity to the signed-in account ---
  fastify.post('/api/auth/google/link', { preHandler: [requireAuth, rateLimitAuth] }, async (req, reply) => {
    const { idToken, nonce } = req.body || {};
    let identity;
    try {
      identity = await verifyGoogleIdToken({ idToken, expectedNonce: nonce || null });
    } catch (err) {
      const status = err.statusCode || 401;
      return reply.status(status).send({ success: false, error: 'Google identity could not be verified.', code: err.code || 'INVALID_ID_TOKEN' });
    }
    const bySub = await query('SELECT id FROM users WHERE google_sub = $1', [identity.sub]);
    const byEmail = await query('SELECT id FROM users WHERE email = $1', [identity.email]);
    const decision = decideGoogleLink({
      userByGoogleSub: bySub.rows[0] || null,
      userByEmail: byEmail.rows[0] || null,
      currentUserId: req.user.id,
      googleSub: identity.sub,
      googleEmail: identity.email
    });
    if (decision.action === 'already_linked') {
      return reply.send({ success: true, message: 'This Google account is already linked to your account.' });
    }
    if (decision.action !== 'link') {
      return reply.status(409).send({ success: false, error: decision.reason, code: 'GOOGLE_LINK_CONFLICT' });
    }
    await query(
      'UPDATE users SET google_sub = $1, google_email = $2, google_linked_at = NOW() WHERE id = $3',
      [identity.sub, identity.email, req.user.id]
    );
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'GOOGLE_ACCOUNT_LINKED',
      entity: 'User', entityId: req.user.id, correlationId: req.id,
      metadata: { email: identity.email }
    });
    return reply.send({ success: true, message: 'Google account linked.' });
  });

  // --- Unlink Google identity (password auth keeps working) ---
  fastify.post('/api/auth/google/unlink', { preHandler: [requireAuth, rateLimitAuth] }, async (req, reply) => {
    await query(
      'UPDATE users SET google_sub = NULL, google_email = NULL, google_linked_at = NULL WHERE id = $1',
      [req.user.id]
    );
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'GOOGLE_ACCOUNT_UNLINKED',
      entity: 'User', entityId: req.user.id, correlationId: req.id, metadata: {}
    });
    return reply.send({ success: true, message: 'Google account unlinked. Email/password sign-in still works.' });
  });

  // --- Revoke all sessions (secure sign-out everywhere) ---
  fastify.post('/api/auth/google/revoke', { preHandler: [requireAuth, rateLimitAuth] }, async (req, reply) => {
    const token = req.cookies?.eyekart_session;
    let currentSessionId = null;
    if (token) {
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      const found = await query('SELECT id FROM sessions WHERE token_hash = $1', [hash]);
      currentSessionId = found.rows[0] ? found.rows[0].id : null;
      await invalidateSession(token);
    }
    await invalidateSessionsForUser(req.user.id, currentSessionId);
    reply.clearCookie('eyekart_session', { path: '/' });
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'SESSIONS_REVOKED',
      entity: 'User', entityId: req.user.id, correlationId: req.id,
      metadata: { via: 'google_revoke' }
    });
    return reply.send({ success: true, message: 'All sessions revoked. Sign out of Google itself in your Google account if needed — EyeKart cannot sign you out of Google.' });
  });

  // --- Nonce issuance for the GIS button flow (anti-replay) ---
  fastify.get('/api/auth/google/nonce', { preHandler: rateLimitAuth }, async (req, reply) => {
    const cfg = readGoogleConfig();
    if (!cfg.signIn.enabled || !cfg.signIn.clientId) {
      return reply.status(503).send({ success: false, error: 'Google Sign-In is not configured yet.', code: 'GOOGLE_NOT_CONFIGURED' });
    }
    return reply.send({ success: true, nonce: createNonce() });
  });

  // --- Admin: real integration states (no secrets, ever) ---
  fastify.get('/api/admin/google/integrations', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const probes = await readStatusProbes();
    return reply.send({
      success: true,
      projectDisplayName: readGoogleConfig().projectDisplayName,
      account: BRAND.businessEmail,
      integrations: getIntegrationStatuses({ probes })
    });
  });

  fastify.get('/api/admin/google/integrations/:service', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const probes = await readStatusProbes();
    const entry = getIntegrationStatus(req.params.service, { probes });
    if (!entry) {
      return reply.status(404).send({ success: false, error: `Unknown Google service '${req.params.service}'.`, code: 'UNKNOWN_SERVICE' });
    }
    return reply.send({ success: true, integration: entry });
  });
}

module.exports = googleRoutes;
