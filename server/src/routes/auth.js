/**
 * Authentication & Identity Routes
 * POST /api/auth/register
 * POST /api/auth/login
 * POST /api/auth/logout
 * GET /api/me
 */
const { 
  hashPassword, 
  verifyPassword, 
  createSession,
  createLoginSession,
  invalidateSession, 
  sanitizeUser,
  updateUserProfile,
  changeUserPassword
} = require('../services/authService');
const { query } = require('../db/pool');
const { logAuditEvent } = require('../services/auditService');
const { requireAuth } = require('../middleware/auth');
const { rateLimitAuth, rateLimitLoginPerAccount, rateLimitChangePasswordPerAccount, makeRateLimit } = require('../middleware/rateLimit');
const notificationService = require('../services/notification/notificationService');
const config = require('../config/env');
const { setTimeout: wait } = require('node:timers/promises');
const { passwordResetEnabled, requestPasswordReset, confirmPasswordReset } = require('../services/passwordResetService');

const rateLimitPasswordReset = makeRateLimit(10, 60000, 'password reset');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function authRoutes(fastify, options) {
  // 1. User Registration
  fastify.post('/api/auth/register', { preHandler: rateLimitAuth }, async (req, reply) => {
    const { email, password, fullName, phone, role } = req.body || {};

    // Input Validation
    if (!email || typeof email !== 'string' || email.length > 255 || !EMAIL_REGEX.test(email.trim())) {
      return reply.status(400).send({
        success: false,
        error: 'A valid email address is required.',
        code: 'INVALID_EMAIL'
      });
    }

    if (!password || typeof password !== 'string' || (password.length < 8 || password.length > 128)) {
      return reply.status(400).send({
        success: false,
        error: 'Password must be 8 to 128 characters.',
        code: 'WEAK_PASSWORD'
      });
    }

    if (!fullName || typeof fullName !== 'string' || (fullName.trim().length < 2 || fullName.trim().length > 128)) {
      return reply.status(400).send({
        success: false,
        error: 'Full name must be 2 to 128 characters.',
        code: 'INVALID_NAME'
      });
    }

    // Role Manipulation Safeguard (Rule 8, Rule 9, Rule 20)
    // Client role claims are NEVER trusted. Self-registration is strictly CUSTOMER.
    if (role && role !== 'CUSTOMER') {
      await logAuditEvent({
        actorRole: 'ANONYMOUS',
        ipAddress: req.ip,
        action: 'PRIVILEGE_ESCALATION_ATTEMPT',
        entity: 'User',
        correlationId: req.id,
        metadata: { attemptedRole: role, email: email.trim().toLowerCase() }
      });
      return reply.status(400).send({
        success: false,
        error: 'Client role manipulation rejected. Self-registration is strictly CUSTOMER role.',
        code: 'UNAUTHORIZED_ROLE_ASSIGNMENT'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone ? String(phone).trim() : null;

    // Check existing email
    const existing = await query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
    if (existing.rows.length > 0) {
      return reply.status(409).send({
        success: false,
        error: 'An account with this email address already exists.',
        code: 'EMAIL_ALREADY_EXISTS'
      });
    }

    if (cleanPhone) {
      const existingPhone = await query('SELECT id FROM users WHERE phone = $1', [cleanPhone]);
      if (existingPhone.rows.length > 0) {
        return reply.status(409).send({
          success: false,
          error: 'An account with this phone number already exists.',
          code: 'PHONE_ALREADY_EXISTS'
        });
      }
    }

    const pHash = await hashPassword(password);
    const insertRes = await query(
      `INSERT INTO users (email, phone, full_name, password_hash, role)
       VALUES ($1, $2, $3, $4, 'CUSTOMER')
       RETURNING id, email, phone, full_name, role, created_at`,
      [cleanEmail, cleanPhone, fullName.trim(), pHash]
    );

    const newUser = insertRes.rows[0];
    const session = await createSession(newUser.id, req.ip, req.headers['user-agent']);

    // Set HTTP-only secure cookie
    reply.setCookie('eyekart_session', session.rawToken, {
      path: '/',
      httpOnly: true,
      secure: config.isProd,
      sameSite: 'lax',
      expires: session.expiresAt
    });

    // Audit Event
    await logAuditEvent({
      actorId: newUser.id,
      actorRole: newUser.role,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      action: 'USER_REGISTERED',
      entity: 'User',
      entityId: newUser.id,
      correlationId: req.id,
      metadata: { email: cleanEmail }
    });

    // Transactional welcome notification
    try {
      const recipient = cleanPhone || cleanEmail;
      const channel = cleanPhone ? 'SMS' : 'EMAIL';
      notificationService.sendTransactionalNotification({
        userId: newUser.id,
        recipient,
        channel,
        templateId: 'ACCOUNT_CREATED',
        payload: { fullName: newUser.full_name },
        resourceId: newUser.id,
        ipAddress: req.ip
      }).catch(() => {});
    } catch {}

    // The session travels ONLY in the HttpOnly cookie set above. The raw
    // token is deliberately NOT returned in the JSON body: a JSON copy is
    // readable from JavaScript, which defeats the HttpOnly flag entirely.
    return reply.status(201).send({
      success: true,
      message: 'Account successfully registered.',
      user: sanitizeUser(newUser)
    });
  });

  // 2. User Login (IP limiter + per-account limiter: rotating source IPs
  // cannot evade the per-account bucket)
  fastify.post('/api/auth/login', { preHandler: [rateLimitAuth, rateLimitLoginPerAccount] }, async (req, reply) => {
    const { email, password, mfaCode } = req.body || {};

    if (!email || !password || typeof email !== 'string' || typeof password !== 'string' || email.length > 255 || password.length > 128) {
      return reply.status(400).send({
        success: false,
        error: 'Email and password are required.',
        code: 'MISSING_CREDENTIALS'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const userRes = await query(
      `SELECT id, email, phone, full_name, role, password_hash, is_active, created_at
       FROM users WHERE email = $1`,
      [cleanEmail]
    );

    if (!userRes.rowCount || (config.prelaunch && userRes.rows[0].role !== 'ADMIN')) {
      await logAuditEvent({
        actorRole: 'ANONYMOUS',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        action: 'LOGIN_FAILED',
        entity: 'User',
        correlationId: req.id,
        metadata: { reason: 'User not found', email: cleanEmail }
      });
      return reply.status(401).send({
        success: false,
        error: 'Invalid email or password.',
        code: 'INVALID_CREDENTIALS'
      });
    }

    const user = userRes.rows[0];
    if (!user.is_active) {
      return reply.status(403).send({
        success: false,
        error: 'Account is deactivated.',
        code: 'ACCOUNT_DEACTIVATED'
      });
    }

    const isMatch = await verifyPassword(password, user.password_hash);
    if (!isMatch) {
      await logAuditEvent({
        actorId: user.id,
        actorRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        action: 'LOGIN_FAILED',
        entity: 'User',
        entityId: user.id,
        correlationId: req.id,
        metadata: { reason: 'Invalid password' }
      });
      return reply.status(401).send({
        success: false,
        error: 'Invalid email or password.',
        code: 'INVALID_CREDENTIALS'
      });
    }

    const { session, status } = await createLoginSession(user, mfaCode, req.ip, req.headers['user-agent']);
    if (!session) {
      const responses = {
        unenrolled: [403, 'MFA_ENROLLMENT_REQUIRED', 'Contact your account administrator to enroll staff MFA.'],
        throttled: [429, 'MFA_RATE_LIMITED', 'Too many attempts. Wait before trying another code.'],
        'credentials-changed': [401, 'INVALID_CREDENTIALS', 'Invalid email or password.'],
        invalid: [401, 'MFA_REQUIRED', 'Enter a current authenticator code or an unused recovery code.']
      };
      const [httpStatus, code, error] = responses[status];
      return reply.code(httpStatus).send({ success: false, error, code });
    }

    reply.setCookie('eyekart_session', session.rawToken, {
      path: '/',
      httpOnly: true,
      secure: config.isProd,
      sameSite: 'lax',
      expires: session.expiresAt
    });

    await logAuditEvent({
      actorId: user.id,
      actorRole: user.role,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      action: 'LOGIN_SUCCESS',
      entity: 'User',
      entityId: user.id,
      correlationId: req.id,
      metadata: { role: user.role }
    });

    // The session travels ONLY in the HttpOnly cookie set above (see the
    // register handler comment). No raw token is returned in JSON.
    return reply.send({
      success: true,
      message: 'Authentication successful.',
      user: sanitizeUser(user)
    });
  });

  fastify.get('/api/auth/password-reset/status', async () => ({ enabled: await passwordResetEnabled() }));

  fastify.post('/api/auth/password-reset/request', { bodyLimit: 1024, preHandler: rateLimitPasswordReset }, async (req, reply) => {
    const { email } = req.body || {};
    const responseDelay = wait(150);
    if (typeof email === 'string' && email.length <= 255 && EMAIL_REGEX.test(email.trim())) {
      await requestPasswordReset(email.trim().toLowerCase(), { ipAddress: req.ip, correlationId: req.id })
        .catch(() => req.log.error('Password reset delivery failed'));
    }
    await responseDelay;
    return reply.code(202).send({
      success: true,
      message: 'If password recovery is available for that account, a reset code will be delivered.'
    });
  });

  fastify.post('/api/auth/password-reset/confirm', { bodyLimit: 1024, preHandler: rateLimitPasswordReset }, async (req, reply) => {
    const { token, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return reply.code(400).send({ success: false, code: 'WEAK_PASSWORD', error: 'Password must be 8 to 128 characters.' });
    }
    const changed = typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) &&
      await confirmPasswordReset(token, newPassword, { ipAddress: req.ip, correlationId: req.id });
    if (!changed) {
      return reply.code(400).send({ success: false, code: 'INVALID_RESET_TOKEN', error: 'The reset code is invalid or expired.' });
    }
    reply.clearCookie('eyekart_session', { path: '/' });
    return reply.send({ success: true, message: 'Password changed. Sign in again with the new password.' });
  });

  // 3. User Logout
  fastify.post('/api/auth/logout', { preHandler: requireAuth }, async (req, reply) => {
    let token = req.cookies?.eyekart_session;
    if (!token && req.headers.authorization) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (token) {
      await invalidateSession(token);
    }

    reply.clearCookie('eyekart_session', { path: '/' });

    await logAuditEvent({
      actorId: req.user.id,
      actorRole: req.user.role,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      action: 'LOGOUT',
      entity: 'User',
      entityId: req.user.id,
      correlationId: req.id
    });

    return reply.send({
      success: true,
      message: 'Session invalidated and logged out successfully.'
    });
  });

  // 4. Authenticated User Profile
  fastify.get('/api/me', { preHandler: requireAuth }, async (req, reply) => {
    return reply.send({
      success: true,
      user: req.user
    });
  });

  // 5. Update Profile (Strict Privilege Escalation Prevention)
  fastify.patch('/api/me', { preHandler: requireAuth }, async (req, reply) => {
    const updated = await updateUserProfile(req.user.id, req.body || {}, req.ip);

    await logAuditEvent({
      actorId: req.user.id,
      actorRole: req.user.role,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      action: 'USER_PROFILE_UPDATED',
      entity: 'User',
      entityId: req.user.id,
      correlationId: req.id
    });

    return reply.send({
      success: true,
      message: 'Profile updated successfully.',
      user: updated
    });
  });

  // 6. Change Password (Requires current password verification)
  // Per-account rate limited (keyed by user id) so the current password
  // cannot be brute-forced through this endpoint by a stolen session.
  // The current session (req.sessionId) is passed through so it survives
  // the change; every OTHER session for the user is revoked.
  fastify.post('/api/auth/change-password', { preHandler: [requireAuth, rateLimitChangePasswordPerAccount] }, async (req, reply) => {
    const { currentPassword, newPassword } = req.body || {};
    try {
      const result = await changeUserPassword(req.user.id, currentPassword, newPassword, req.ip, req.sessionId);

      await logAuditEvent({
        actorId: req.user.id,
        actorRole: req.user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        action: 'PASSWORD_CHANGED',
        entity: 'User',
        entityId: req.user.id,
        correlationId: req.id,
        metadata: { revokedOtherSessions: result.revokedOtherSessions }
      });

      return reply.send({
        success: true,
        message: result.message,
        revokedOtherSessions: result.revokedOtherSessions
      });
    } catch (err) {
      await logAuditEvent({
        actorId: req.user.id,
        actorRole: req.user.role,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        action: 'PASSWORD_CHANGE_FAILED',
        entity: 'User',
        entityId: req.user.id,
        correlationId: req.id,
        metadata: { reason: err.code || 'PASSWORD_CHANGE_ERROR' }
      });
      throw err;
    }
  });
}

module.exports = authRoutes;
