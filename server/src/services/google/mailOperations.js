'use strict';

const { GmailProvider, sandboxRecipient } = require('./gmailProvider');
const { BRAND } = require('../../config/brand');
const { mode } = require('./mode');

// These closed templates never interpolate a name, address, uploaded document,
// case description, prescription, payment instrument, or arbitrary job metadata.
const templates = new Map([
  ['order_created', ['Order received', 'We received your order. Payment confirmation is a separate step.']],
  ['payment_verified', ['Payment confirmed', 'Payment was verified against your order.']],
  ['dispatched', ['Order dispatched', 'Your order has been dispatched.']],
  ['delivered', ['Order delivered', 'Delivery of your order was recorded.']],
  ['order_cancelled', ['Order cancelled', 'Your order has been cancelled.']],
]);

function failure(status, message, ambiguous = false) {
  return Object.assign(new Error(message), { status, ambiguous });
}

function renderMail(job) {
  const template = templates.get(job.payload?.event);
  if (!template || job.payload.register !== 'orders' || typeof job.payload.order_number !== 'string' ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(job.payload.order_number) ||
      job.service !== 'gmail' || job.kind !== 'sync' || !/^[a-z0-9-]{1,100}$/i.test(String(job.id || ''))) {
    throw failure(400, 'Unsupported Gmail operation');
  }
  const [title, description] = template;
  const detail = 'Order ' + job.payload.order_number;
  const sandbox = mode() !== 'live';
  const footer = sandbox ? 'Sandbox test message. No action required.' : 'This update concerns your order.';
  const brand = BRAND.publicName.replace(/[&<>"']/g, '');
  const subject = (sandbox ? '[Sandbox] ' : '') + title;
  const text = [brand, title, description, detail, footer].join('\n\n');
  const html = '<div style="max-width:540px;padding:28px;color:#173842;font:16px/1.55 Arial,sans-serif">' +
    '<strong>' + brand + '</strong><h1 style="font-size:26px">' + title + '</h1><p>' + description +
    '</p><p>' + detail + '</p><hr><small>' + footer + '</small></div>';
  return { subject, text, html, reference: String(job.id) };
}

// The job never carries the recipient. Re-read ownership and current state,
// since a cancellation or delivery may supersede a pending notification.
async function currentOrder(client, job) {
  const {rows:[order]} = await client.query(
    `SELECT CASE WHEN $3='live' THEN lower(u.email) END AS recipient,
            o.status, f.status AS fulfillment,
            f.carrier ~* '(demo|sandbox|sample|synthetic)' AS simulated_fulfillment,
            EXISTS(SELECT 1 FROM google_payment_projection p
              WHERE p.order_id=o.id AND p.status='SUCCESS') AS verified,
            EXISTS(SELECT 1 FROM payment_attempts p
              WHERE p.order_id=o.id AND (p.provider='DEMO' OR p.payment_rail ~* '(demo|sandbox)'
                OR p.metadata->>'environment' IS DISTINCT FROM 'LIVE')) AS simulated
       FROM orders o JOIN users u ON u.id=o.user_id
       LEFT JOIN fulfillments f ON f.order_id=o.id
      WHERE o.id=$1 AND o.order_number=$2 AND u.is_active AND u.role='CUSTOMER'
        AND EXISTS (SELECT 1 FROM google_environment WHERE environment=$3)`,
    [job.entity_id, job.payload.order_number, mode()]);
  if (!order || order.status === 'EXPIRED') return null;
  const event = job.payload.event;
  if ((order.status === 'CANCELLED') !== (event === 'order_cancelled')) return null;
  if (mode() === 'live' && (order.simulated ||
      /^(demo|test|sandbox|sample|synthetic)/i.test(job.payload.order_number))) return null;
  if (event === 'dispatched' || event === 'delivered') {
    if (order.fulfillment !== event.toUpperCase() || order.simulated_fulfillment) return null;
  }
  if (['payment_verified','dispatched','delivered'].includes(event) && !order.verified) {
    throw failure(409, 'Payment verification unavailable');
  }
  return order;
}

// The worker supplies an autocommit connection. Commit the send reservation
// before the request so even a crash after Gmail acceptance cannot resend it.
async function perform({ client, job, token, fetchImpl }) {
  const message = renderMail(job);
  const activeMode = mode();
  if (!activeMode || process.env.GOOGLE_GMAIL_ENABLED !== 'true' || !token) {
    throw failure(403, 'Gmail disabled');
  }
  const createdAt = new Date(job.created_at).getTime();
  if (!Number.isFinite(createdAt) || Date.now() - createdAt > 86400000) return { skipped: true };
  const order = await currentOrder(client, job);
  if (!order) return { skipped: true };
  const to = activeMode === 'live' ? order.recipient : sandboxRecipient();
  const provider = new GmailProvider({ token, fetchImpl, orderRecipient: order.recipient });
  if (!provider.isConfigured() || !provider.isRecipientAllowed(to)) {
    throw failure(403, 'Gmail disabled or mailbox unavailable');
  }
  const limit = Number(process.env.GOOGLE_GMAIL_DAILY_LIMIT || 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw failure(400, 'Invalid Gmail budget');
  const { rows } = await client.query('SELECT google_claim_mail($1,$2) AS claim', [message.reference, limit]);
  const claim = rows[0]?.claim;
  if (claim === 'QUOTA') throw failure(429, 'Rolling Gmail budget exhausted');
  if (claim?.startsWith('ACCEPTED:')) return { id: claim.slice('ACCEPTED:'.length) };
  if (claim !== 'CLAIMED') throw failure(409, 'Check Sent mail before resolving this submission', true);

  const result = await provider.sendEmail({ to, ...message });
  if (!result.success) {
    if (!result.ambiguous) {
      await client.query('DELETE FROM google_mail_claims WHERE job_id=$1 AND message_id IS NULL', [message.reference]);
    }
    throw failure(result.httpStatus, result.error, result.ambiguous);
  }
  try {
    const stored = await client.query(
      'UPDATE google_mail_claims SET message_id=$2 WHERE job_id=$1 AND message_id IS NULL',
      [message.reference, result.messageId]);
    if (stored.rowCount !== 1) throw new Error('No delivery reservation');
  } catch {
    throw failure(503, 'Could not persist Gmail acceptance. Check Sent mail.', true);
  }
  return { id: result.messageId };
}

module.exports = { perform, renderMail };
