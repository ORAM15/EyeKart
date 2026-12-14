const crypto = require('node:crypto');
const config = require('../config/env');
const { withTransaction } = require('../db/pool');
const { logAuditEvent } = require('./auditService');

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30_000;
const RECOVERY_CODE_COUNT = 10;

function isStaffRole(role) {
  return typeof role === 'string' && role !== 'CUSTOMER';
}

function encryptionKey() {
  const key = process.env.STAFF_MFA_KEY;
  if (typeof key === 'string' && /^[a-f\d]{64}$/i.test(key)) return Buffer.from(key, 'hex');
  if (!key && config.isDemo && !config.isProd) {
    return crypto.createHmac('sha256', config.session.secret).update('EyeKart demonstration staff MFA v1').digest();
  }
  throw new Error('STAFF_MFA_KEY must contain 64 hexadecimal characters.');
}

function encryptSecret(userId, secret) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  cipher.setAAD(Buffer.from(userId));
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function decryptSecret(userId, value) {
  const encrypted = Buffer.from(value, 'base64');
  const cipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), encrypted.subarray(0, 12));
  cipher.setAAD(Buffer.from(userId));
  cipher.setAuthTag(encrypted.subarray(12, 28));
  return Buffer.concat([cipher.update(encrypted.subarray(28)), cipher.final()]);
}

function base32(value) {
  let bits = 0;
  let pending = 0;
  let encoded = '';
  for (const byte of value) {
    pending = (pending << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += BASE32[(pending >>> bits) & 31];
    }
  }
  return bits ? encoded + BASE32[(pending << (5 - bits)) & 31] : encoded;
}

function totpCode(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

function hashRecoveryCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

async function provisionStaffMfa(email, { replace = false } = {}) {
  return withTransaction(async client => {
    const { rows: [user] } = await client.query(
      'SELECT id, email, role, is_active FROM users WHERE email = $1 FOR UPDATE',
      [email.trim().toLowerCase()]
    );
    if (!user?.is_active || !isStaffRole(user.role)) throw new Error('Active staff account required.');
    const existing = await client.query('SELECT 1 FROM staff_mfa_credentials WHERE user_id = $1', [user.id]);
    if (existing.rowCount && !replace) throw new Error('This account already has MFA. Approve replacement before using --replace.');

    const secret = crypto.randomBytes(20);
    const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, () => crypto.randomBytes(16).toString('hex'));
    await client.query(
      `INSERT INTO staff_mfa_credentials (user_id, encrypted_secret) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE
       SET encrypted_secret = EXCLUDED.encrypted_secret, last_totp_step = NULL, failed_attempts = 0, retry_after = NULL, enrolled_at = CURRENT_TIMESTAMP`,
      [user.id, encryptSecret(user.id, secret)]
    );
    await client.query('DELETE FROM staff_mfa_recovery_codes WHERE user_id = $1', [user.id]);
    await client.query(
      'INSERT INTO staff_mfa_recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])',
      [user.id, recoveryCodes.map(hashRecoveryCode)]
    );
    await client.query('UPDATE sessions SET is_revoked = TRUE WHERE user_id = $1', [user.id]);
    await logAuditEvent({
      actorRole: 'DATABASE_OPERATOR',
      action: existing.rowCount ? 'STAFF_MFA_REPLACED' : 'STAFF_MFA_PROVISIONED',
      entity: 'User',
      entityId: user.id
    }, client);

    const issuer = config.isDemo ? 'Spexlens Demo' : 'Spexlens';
    const params = new URLSearchParams({ secret: base32(secret), issuer, algorithm: 'SHA1', digits: '6', period: '30' });
    return { enrollmentUri: `otpauth://totp/${encodeURIComponent(issuer + ':' + user.email)}?${params}`, recoveryCodes };
  });
}

// Login and enrollment both lock the user row. Consume a factor in the same transaction as its session.
async function recordFailure(client, userId, previous, now) {
  const attempts = previous + 1;
  const retryAfter = attempts >= 5 ? new Date(now + 5 * 60 * 1000) : null;
  await client.query(
    'UPDATE staff_mfa_credentials SET failed_attempts = $2, retry_after = $3 WHERE user_id = $1',
    [userId, attempts, retryAfter]
  );
  return retryAfter ? 'throttled' : 'invalid';
}

async function verifyStaffMfa(client, userId, code, now = Date.now()) {
  const { rows: [credential] } = await client.query(
    'SELECT encrypted_secret, last_totp_step, failed_attempts, retry_after FROM staff_mfa_credentials WHERE user_id = $1',
    [userId]
  );
  if (!credential) return config.isDemo && !config.isProd ? 'optional' : 'unenrolled';
  if (credential.retry_after && credential.retry_after.getTime() > now) return 'throttled';
  const failedAttempts = credential.retry_after ? 0 : credential.failed_attempts;
  if (code === undefined || code === '') return 'invalid';
  const normalized = typeof code === 'string' && code.length <= 64 ? code.trim().toLowerCase() : '';
  if (/^[a-f\d]{32}$/.test(normalized)) {
    const result = await client.query(
      'DELETE FROM staff_mfa_recovery_codes WHERE user_id = $1 AND code_hash = $2',
      [userId, hashRecoveryCode(normalized)]
    );
    if (!result.rowCount) return recordFailure(client, userId, failedAttempts, now);
    await client.query('UPDATE staff_mfa_credentials SET failed_attempts = 0, retry_after = NULL WHERE user_id = $1', [userId]);
    await logAuditEvent({ actorId: userId, actorRole: 'STAFF', action: 'STAFF_MFA_RECOVERY_USED', entity: 'User', entityId: userId }, client);
    return 'verified';
  }
  if (!/^\d{6}$/.test(normalized)) return recordFailure(client, userId, failedAttempts, now);
  const currentStep = Math.floor(now / STEP_MS);
  const secret = decryptSecret(userId, credential.encrypted_secret);
  for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
    if (credential.last_totp_step !== null && step <= Number(credential.last_totp_step)) continue;
    if (crypto.timingSafeEqual(Buffer.from(normalized), Buffer.from(totpCode(secret, step)))) {
      await client.query('UPDATE staff_mfa_credentials SET last_totp_step = $2, failed_attempts = 0, retry_after = NULL WHERE user_id = $1', [userId, step]);
      return 'verified';
    }
  }
  return recordFailure(client, userId, failedAttempts, now);
}

module.exports = { isStaffRole, provisionStaffMfa, verifyStaffMfa, totpCode };
