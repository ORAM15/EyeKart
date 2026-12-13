/**
 * Spexlens GO 04 — Google Business Ecosystem routes.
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
 *   - Bag preservation: sign-in leaves the guest bag intact.
 *   - All Google auth endpoints are rate-limited like password login.
 *   - No Google authorization is ever simulated: without a verified ID
 *     token the endpoints fail closed (503 GOOGLE_NOT_CONFIGURED or 401).
 */
'use strict';

const { query, withTransaction } = require('../db/pool');
const { logAuditEvent } = require('../services/auditService');
const { requireRole } = require('../middleware/auth');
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
  verifyPassword,
  invalidateSessionsForUser,
  sanitizeUser,
  hashPassword
} = require('../services/authService');
function setSessionCookie(reply, session) {
  reply.setCookie('eyekart_session', session.rawToken, {
    path: '/',
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    expires: session.expiresAt
  });
}

// Not a scrypt hash, so verifyPassword can never authenticate this marker.
const googleOnly = '!google-only';
const challengeCookie = 'gis_challenge';
const cookieOptions = { path: '/api/auth/google', httpOnly: true, secure: config.isProd, sameSite: 'strict' };

function enabledForRequest(req, signIn) {
  if (!signIn.enabled || !signIn.clientId || signIn.clientId === process.env.GOOGLE_BUSINESS_CLIENT_ID) return false;
  if (config.isProd && !signIn.allowedOrigins.length) return false;
  const origin = req.headers.origin || req.headers.referer || req.protocol + '://' + req.headers.host;
  try {
    return !signIn.allowedOrigins.length || signIn.allowedOrigins.includes(new URL(origin).origin);
  } catch { return false; }
}

async function verifiedIdentity(req, reply, purpose) {
  const signed = req.cookies[challengeCookie];
  reply.clearCookie(challengeCookie, cookieOptions);
  const challenge = signed && req.unsignCookie(signed);
  const prefix = purpose + ':' + (req.user?.id || '') + ':';
  if (!enabledForRequest(req, readGoogleConfig().signIn)) {
    throw Object.assign(new Error('Unavailable'), { statusCode: 503, code: 'GOOGLE_NOT_CONFIGURED' });
  }
  if (!challenge?.valid || !challenge.value.startsWith(prefix)) {
    throw Object.assign(new Error('Refresh sign-in'), { statusCode: 401, code: 'INVALID_NONCE' });
  }
  return verifyGoogleIdToken({ idToken: req.body?.idToken, expectedNonce: challenge.value.slice(prefix.length) });
}

async function confirmedPassword(req, reply) {
  const password = req.body?.currentPassword;
  const result = await query("SELECT password_hash FROM users WHERE id = $1 AND role = 'CUSTOMER' AND is_active", [req.user.id]);
  const hash = result.rows[0]?.password_hash;
  if (hash && typeof password === 'string' && password.length <= 256 && await verifyPassword(password, hash)) return hash;
  reply.status(403).send({ success: false, error: 'Confirm your current Spexlens password first.', code: 'PASSWORD_REQUIRED' });
}

async function googleRoutes(fastify, options) {
  fastify.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Cache-Control', 'private, no-store');
    return payload;
  });

  fastify.get('/api/auth/google/status', async (req, reply) => {
    if (!req.user) return reply.send({ success: true, signedIn: false });
    if (req.user.role !== 'CUSTOMER') return reply.status(403).send({ error: 'Use a customer session for this feature.' });
    const result = await query('SELECT google_sub IS NOT NULL AS linked, password_hash=$2 AS needs_password FROM users WHERE id=$1', [req.user.id, googleOnly]);
    return reply.send({ success: true, signedIn: true, email: req.user.email, linked: result.rows[0]?.linked === true, needsPassword: result.rows[0]?.needs_password === true });
  });

  // --- Public client config (public identifiers only) ---
  fastify.get('/api/google/client-config', async (req, reply) => {
    const cfg = readGoogleConfig();
    return reply.send({
      success: true,
      brandName: BRAND.publicName,
      googleSignInEnabled: enabledForRequest(req, cfg.signIn),
      // The GIS client id is a public identifier by design (it is embedded
      // in frontend JS by Google's own integration). No secret is exposed.
      clientId: enabledForRequest(req, cfg.signIn) ? (cfg.signIn.clientId || null) : null
    });
  });

  // --- GIS sign-in: verify the ID token, then link / create / log in ---
  fastify.post('/api/auth/google', { preHandler: rateLimitAuth }, async (req, reply) => {
    let identity;
    try {
      identity = await verifiedIdentity(req, reply, 'signin');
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

    if (!['create', 'login'].includes(decision.action)) {
      return reply.status(409).send({ success: false, error: decision.reason, code: 'GOOGLE_LINK_REQUIRED' });
    }
    let user = decision.user || null;
    try {
      if (decision.action === 'create') {
        const fullName = (identity.fullName || identity.email.split('@')[0]).slice(0,128);
        const created = await query(
          `INSERT INTO users (email, full_name, password_hash, role, google_sub, google_email, google_linked_at)
           VALUES ($1, $2, $3, 'CUSTOMER', $4, $5, NOW())
           RETURNING id, email, full_name, role, is_active, created_at`,
          [identity.email, fullName, googleOnly, identity.sub, identity.email]
        );
        user = created.rows[0];
        await logAuditEvent({
          actorId: user.id, actorRole: 'CUSTOMER', ipAddress: req.ip,
          userAgent: req.headers['user-agent'], action: 'USER_REGISTERED_GOOGLE',
          entity: 'User', entityId: user.id, correlationId: req.id,
          metadata: { via: 'google' }
        });
      }
    } catch (err) {
      // Never turn an email uniqueness race into authentication.
      if (err.code !== '23505') throw err;
      return reply.status(409).send({ success: false, error: 'Account changed. Please sign in again.' });
    }

    if (!user || user.role !== 'CUSTOMER' || !user.is_active) {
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
      // Available to clients that synchronize their guest bag.
      bagMergeEndpoint: '/api/cart/merge'
    });
  });

  // --- Link a Google identity to the signed-in account ---
  fastify.post('/api/auth/google/link', { preHandler: [requireRole('CUSTOMER'), rateLimitAuth] }, async (req, reply) => {
    const passwordHash = await confirmedPassword(req, reply);
    if (!passwordHash) return reply;
    let identity;
    try {
      identity = await verifiedIdentity(req, reply, 'link');
    } catch (err) {
      const status = err.statusCode || 401;
      return reply.status(status).send({ success: false, error: 'Google identity could not be verified.', code: err.code || 'INVALID_ID_TOKEN' });
    }
    const bySub = await query('SELECT id FROM users WHERE google_sub = $1', [identity.sub]);
    const byEmail = await query('SELECT id, role, is_active, google_sub FROM users WHERE email = $1', [identity.email]);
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
    let updated;
    try {
      updated = await query(
        `UPDATE users SET google_sub = $1, google_email = $2, google_linked_at = NOW()
         WHERE id = $3 AND email = $2 AND google_sub IS NULL AND role = 'CUSTOMER' AND is_active AND password_hash = $4`,
        [identity.sub, identity.email, req.user.id, passwordHash]
      );
    } catch (err) {
      if (err.code !== '23505') throw err;
    }
    if (!updated?.rowCount) return reply.status(409).send({ error: 'The account changed. Refresh before trying again.' });
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'GOOGLE_ACCOUNT_LINKED',
      entity: 'User', entityId: req.user.id, correlationId: req.id,
      metadata: { via: 'google' }
    });
    return reply.send({ success: true, message: 'Google account linked.' });
  });

  // A Google-only customer must prove control again and establish a
  // replacement password before disconnecting their only login method.
  fastify.post('/api/auth/google/password', { preHandler: [requireRole('CUSTOMER'), rateLimitAuth] }, async (req, reply) => {
    const password = req.body?.newPassword;
    if (typeof password !== 'string' || password.length < 8 || password.length > 256) {
      return reply.status(400).send({ error: 'Choose a password between 8 and 256 characters.' });
    }
    let identity;
    try {
      identity = await verifiedIdentity(req, reply, 'password');
    } catch {
      return reply.status(401).send({ error: 'Confirm your linked Google account again.' });
    }
    const hash = await hashPassword(password);
    const changed = await withTransaction(async client => {
      const { rowCount } = await client.query(
        `UPDATE users SET password_hash=$1 WHERE id=$2 AND role='CUSTOMER' AND is_active
          AND password_hash=$3 AND google_sub=$4 AND email=$5`,
        [hash, req.user.id, googleOnly, identity.sub, identity.email]
      );
      if (rowCount) await invalidateSessionsForUser(req.user.id, req.sessionId, client);
      return rowCount;
    });
    if (!changed) return reply.status(409).send({ error: 'Cannot set a password with this identity.' });
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      action: 'GOOGLE_CUSTOMER_PASSWORD_SET', entity: 'User', entityId: req.user.id, correlationId: req.id
    });
    return reply.send({ success: true });
  });

  // --- Unlink Google identity (password auth keeps working) ---
  fastify.post('/api/auth/google/unlink', { preHandler: [requireRole('CUSTOMER'), rateLimitAuth] }, async (req, reply) => {
    const passwordHash = await confirmedPassword(req, reply);
    if (!passwordHash) return reply;
    const removed = await withTransaction(async client => {
      const result = await client.query(
        `UPDATE users SET google_sub = NULL, google_email = NULL, google_linked_at = NULL
         WHERE id = $1 AND password_hash = $2 AND google_sub IS NOT NULL AND role = 'CUSTOMER' AND is_active`,
        [req.user.id, passwordHash]
      );
      if (result.rowCount) await invalidateSessionsForUser(req.user.id, req.sessionId, client);
      return result;
    });
    if (!removed.rowCount) return reply.status(409).send({ error: 'No matching connection.' });
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'GOOGLE_ACCOUNT_UNLINKED',
      entity: 'User', entityId: req.user.id, correlationId: req.id, metadata: {}
    });
    return reply.send({ success: true, message: 'Google account unlinked. Email/password sign-in still works.' });
  });

  // --- Revoke all sessions (secure sign-out everywhere) ---
  fastify.post('/api/auth/google/revoke', { preHandler: [requireRole('CUSTOMER'), rateLimitAuth] }, async (req, reply) => {
    await invalidateSessionsForUser(req.user.id);
    reply.clearCookie('eyekart_session', { path: '/' });
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      userAgent: req.headers['user-agent'], action: 'SESSIONS_REVOKED',
      entity: 'User', entityId: req.user.id, correlationId: req.id,
      metadata: { via: 'google_revoke' }
    });
    return reply.send({ success: true, message: 'All sessions revoked. Sign out of Google itself in your Google account if needed — Spexlens cannot sign you out of Google.' });
  });

  // --- Nonce issuance for the GIS button flow (anti-replay) ---
  fastify.get('/api/auth/google/nonce', { preHandler: rateLimitAuth }, async (req, reply) => {
    const cfg = readGoogleConfig();
    if (!enabledForRequest(req, cfg.signIn)) {
      return reply.status(503).send({ success: false, error: 'Google Sign-In is not configured yet.', code: 'GOOGLE_NOT_CONFIGURED' });
    }
    if (req.user && req.user.role !== 'CUSTOMER') return reply.status(403).send({ error: 'Customers only.' });
    const nonce = createNonce();
    const purpose = req.query?.purpose === 'password' ? 'password' : 'link';
    const prefix = req.user ? purpose + ':' + req.user.id + ':' : 'signin::';
    reply.setCookie(challengeCookie, prefix + nonce, { ...cookieOptions, signed: true, maxAge: 600 });
    return reply.send({ success: true, nonce });
  });

  // Retain original bookmarks without reporting obsolete env-only provider states.
  for (const path of ['/api/admin/google/integrations', '/api/admin/google/integrations/:service']) {
    fastify.get(path, { preHandler: requireRole('ADMIN') }, async (_, reply) => reply.redirect('/api/admin/google/hub'));
  }
}

module.exports = googleRoutes;
