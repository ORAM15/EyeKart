'use strict';

const { GmailProvider } = require('./gmailProvider');
const { BRAND } = require('../../config/brand');
const { readGoogleConfig } = require('../../config/google');

// These closed templates never interpolate a name, address, uploaded document,
// case description, prescription, payment instrument, or arbitrary job metadata.
const templates = new Map([
  ['account_updated', ['Account update', 'Your account settings changed. Contact support if you did not request this.']],
  ['order_created', ['Order received', 'We received your order. Payment confirmation is a separate step.']],
  ['payment_verified', ['Payment confirmed', 'Payment was verified against your order.']],
  ['dispatched', ['Order dispatched', 'Your order has been dispatched.']],
  ['delivered', ['Order delivered', 'Delivery of your order was recorded.']],
  ['order_cancelled', ['Order cancelled', 'Your order has been cancelled.']],
  ['refund_update', ['Refund update', 'The status of your refund request has changed. Please check your account.']],
  ['appointment_confirmed', ['Booking confirmed', 'Your booking is confirmed. Check your account for the time.']],
  ['appointment_reminder', ['Booking reminder', 'You have an upcoming booking. Check your account for the time.']],
  ['appointment_rescheduled', ['Booking rescheduled', 'Your booking time changed. Please review it in your account.']],
  ['appointment_cancelled', ['Booking cancelled', 'Your booking was cancelled.']],
  ['support_acknowledged', ['Support request received', 'Our team received your request.']],
  ['low_stock', ['Low inventory', 'Review the stock level in the protected inventory register.']],
  ['payment_exception', ['Payment review', 'A payment requires manual reconciliation.']],
  ['sync_failed', ['Sync review', 'Review the failed job in the Google Business Hub.']],
  ['operations_summary', ['Operations summary', 'Review the latest reporting period in the private operations register.']]
]);

function failure(status, message, ambiguous = false) {
  return Object.assign(new Error(message), { status, ambiguous });
}

function renderMail(job) {
  const template = templates.get(job.payload?.event);
  if (!template || job.service !== 'gmail' || job.kind !== 'sync' || !/^[a-z0-9-]{1,100}$/i.test(String(job.id || ''))) {
    throw failure(400, 'Unsupported Gmail operation');
  }
  const [title, description] = template;
  const number = job.payload.order_number;
  const detail = job.payload.register === 'orders' && typeof number === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(number)
    ? 'Order ' + number : 'Event ' + job.id;
  const brand = BRAND.publicName.replace(/[&<>"']/g, '');
  const subject = '[Sandbox] ' + title;
  const text = [brand, title, description, detail, 'Sandbox test message. No action required.'].join('\n\n');
  const html = '<div style="max-width:540px;padding:28px;color:#173842;font:16px/1.55 Arial,sans-serif">' +
    '<strong>' + brand + '</strong><h1 style="font-size:26px">' + title + '</h1><p>' + description +
    '</p><p>' + detail + '</p><hr><small>Sandbox test message. No action required.</small></div>';
  return { subject, text, html, reference: String(job.id) };
}

async function verifyPayment(client, job) {
  // Match the accounting projection, including the callback, currency, amount
  // and live-provider checks. Never rely on a queued "paid" flag alone.
  const { rows } = await client.query(
    `SELECT 1 FROM google_payment_projection
     WHERE order_id = $1 AND order_number = $2 AND status = 'SUCCESS'
     LIMIT 1`, [job.entity_id, job.payload.order_number]);
  if (rows.length !== 1) throw failure(409, 'Payment verification unavailable');
}

// The worker supplies an autocommit connection. Commit the send reservation
// before the request so even a crash after Gmail acceptance cannot resend it.
async function perform({ client, job, token, fetchImpl }) {
  const provider = new GmailProvider({ token, fetchImpl });
  const to = readGoogleConfig().gmail.testRecipients[0];
  if (!provider.isConfigured() || !provider.isRecipientAllowed(to)) {
    throw failure(403, 'Gmail disabled or test mailbox unavailable');
  }
  const message = renderMail(job);
  if (['payment_verified', 'delivered', 'dispatched'].includes(job.payload.event)) {
    await verifyPayment(client, job);
  }
  const limit = Number(process.env.GOOGLE_GMAIL_DAILY_LIMIT || 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw failure(400, 'Invalid Gmail test budget');
  const { rows } = await client.query('SELECT google_claim_mail($1,$2) AS claim', [message.reference, limit]);
  const claim = rows[0]?.claim;
  if (claim === 'QUOTA') throw failure(429, 'Rolling Gmail test budget exhausted');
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
