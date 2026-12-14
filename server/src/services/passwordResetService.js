const { createHash, randomBytes } = require('node:crypto');
const { open, realpath, rename, rm, stat } = require('node:fs/promises');
const { isAbsolute, join, relative, resolve, sep } = require('node:path');
const config = require('../config/env');
const { query, withTransaction } = require('../db/pool');
const { hashPassword, invalidateSessionsForUser } = require('./authService');
const { logAuditEvent } = require('./auditService');

const TOKEN_TTL_MINUTES = 30;
const checkoutDirectory = resolve(__dirname, '../../..');

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function demoMailbox() {
  const path = process.env.DEMO_RESET_MAILBOX;
  return config.isDemo && !config.isProd && path && isAbsolute(path) ? path : null;
}

async function privateDirectory(path) {
  const mailbox = await realpath(path);
  const fromCheckout = relative(checkoutDirectory, mailbox);
  const outsideCheckout = isAbsolute(fromCheckout) || fromCheckout.startsWith(`..${sep}`) || fromCheckout === '..';
  if (!outsideCheckout) throw new Error('Demo password reset mailbox must be outside the checkout.');

  const directory = await stat(mailbox);
  if (!directory.isDirectory() || (process.getuid && ((directory.mode & 0o077) !== 0 || directory.uid !== process.getuid()))) {
    throw new Error('Demo password reset mailbox must be a private directory owned by the server user.');
  }

  return mailbox;
}

async function passwordResetEnabled() {
  const path = demoMailbox();
  if (!path) return false;
  return privateDirectory(path).then(() => true, () => false);
}

async function deliverToDemoMailbox(path, email, token, expiresAt) {
  const mailbox = await privateDirectory(path);
  const temporary = join(mailbox, `.${randomBytes(16).toString('hex')}.tmp`);
  try {
    const file = await open(temporary, 'wx', 0o600);
    try {
      await file.writeFile(JSON.stringify({ recipient: email, token, expiresAt }) + '\n');
    } finally {
      await file.close();
    }
    await rename(temporary, join(mailbox, `${digest(email)}.json`));
  } finally {
    await rm(temporary, { force: true });
  }
}

async function issueDemoResetCode(client, { id, email }) {
  const mailbox = demoMailbox();
  if (!mailbox || !email.endsWith('.test')) return false;

  const token = randomBytes(32).toString('hex');
  const result = await client.query(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, clock_timestamp() + $3 * INTERVAL '1 minute')
     ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at
     WHERE password_reset_tokens.expires_at <= clock_timestamp()
     RETURNING expires_at`,
    [id, digest(token), TOKEN_TTL_MINUTES]
  );
  if (!result.rowCount) return false;
  await deliverToDemoMailbox(mailbox, email, token, result.rows[0].expires_at);
  return true;
}

async function requestPasswordReset(email, audit) {
  if (!demoMailbox() || !email.endsWith('.test')) return;

  await withTransaction(async client => {
    const { rows: [user] } = await client.query('SELECT id, email FROM users WHERE email = $1 AND is_active FOR UPDATE', [email]);
    if (!user || !(await issueDemoResetCode(client, user))) return;
    await logAuditEvent({ ...audit, action: 'PASSWORD_RESET_REQUESTED', entity: 'User', entityId: user.id }, client);
  });
}

async function confirmPasswordReset(token, newPassword, audit) {
  if (!demoMailbox()) return false;
  const tokenHash = digest(token);
  const { rows: [candidate] } = await query(
    'SELECT user_id FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > clock_timestamp()', [tokenHash]
  );
  if (!candidate) return false;
  const passwordHash = await hashPassword(newPassword);

  return withTransaction(async client => {
    const { rows: [user] } = await client.query(
      'SELECT id, role, email, is_active FROM users WHERE id = $1 FOR UPDATE', [candidate.user_id]
    );
    if (!user?.is_active || !user.email.endsWith('.test')) return false;
    const redeemed = await client.query(
      'DELETE FROM password_reset_tokens WHERE user_id = $1 AND token_hash = $2 AND expires_at > clock_timestamp()',
      [user.id, tokenHash]
    );
    if (!redeemed.rowCount) return false;

    await client.query('UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [passwordHash, user.id]);
    const revokedSessions = await invalidateSessionsForUser(user.id, null, client);
    await logAuditEvent({ ...audit, actorId: user.id, actorRole: user.role, action: 'PASSWORD_RESET',
      entity: 'User', entityId: user.id, metadata: { revokedSessions } }, client);
    return true;
  });
}

module.exports = { passwordResetEnabled, issueDemoResetCode, requestPasswordReset, confirmPasswordReset };
