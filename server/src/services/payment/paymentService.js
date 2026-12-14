/**
 * EyeKart Phase 4 Payment Management Service
 * Provides payment status queries with IDOR protection,
 * and automated expiration cleanup for stale pending payments.
 */
const { query, getClient } = require('../../db/pool');
const { logAuditEvent } = require('../auditService');
const { releaseStock } = require('../inventoryService');
const { PAYMENT_STATES } = require('./PaymentProvider');
const notificationService = require('../notification/notificationService');

/**
 * Retrieve status of a payment attempt with IDOR access control
 */
async function getPaymentStatus({ attemptId, userId, userRole }) {
  if (!attemptId) {
    const err = new Error('attemptId is required.');
    err.statusCode = 400;
    err.code = 'MISSING_ATTEMPT_ID';
    throw err;
  }

  const res = await query(
    `SELECT pa.*, o.user_id as order_user_id, o.order_number, o.status as order_status, o.payment_status as order_payment_status
     FROM payment_attempts pa
     JOIN orders o ON pa.order_id = o.id
     WHERE pa.id = $1`,
    [attemptId]
  );

  if (res.rows.length === 0) {
    const err = new Error('Payment attempt not found.');
    err.statusCode = 404;
    err.code = 'PAYMENT_NOT_FOUND';
    throw err;
  }

  const attempt = res.rows[0];

  // IDOR check: Only owner of the order or ADMIN can query status
  if (userId && attempt.order_user_id !== userId && userRole !== 'ADMIN') {
    const err = new Error('Access denied. You cannot view payment details for another user.');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_PAYMENT_ACCESS';
    throw err;
  }

  return {
    id: attempt.id,
    orderId: attempt.order_id,
    orderNumber: attempt.order_number,
    provider: attempt.provider,
    paymentRail: attempt.payment_rail,
    amount: Number(attempt.amount),
    currency: attempt.currency,
    status: attempt.status,
    transactionRef: attempt.transaction_ref || attempt.mpesa_receipt_number,
    mpesaReceiptNumber: attempt.mpesa_receipt_number,
    checkoutRequestId: attempt.checkout_request_id,
    failureReason: attempt.failure_reason,
    orderStatus: attempt.order_status,
    orderPaymentStatus: attempt.order_payment_status,
    createdAt: attempt.created_at,
    updatedAt: attempt.updated_at
  };
}

/**
 * Expire pending payment attempts older than TTL minutes
 * @param {number} [ttlMinutes=30]
 */
async function expirePendingPayments(ttlMinutes = 30) {
  if (!Number.isInteger(ttlMinutes) || ttlMinutes < 1 || ttlMinutes > 43200) {
    throw Object.assign(new Error('Expiration age must be between 1 and 43200 minutes.'), {
      statusCode: 400, code: 'INVALID_EXPIRATION_AGE'
    });
  }
  const expiredAttempts = [];
  const candidates = await query(`
    SELECT DISTINCT order_id FROM payment_attempts
    WHERE status IN ('INITIATED', 'PENDING') AND created_at < NOW() - ($1 * interval '1 minute')
    ORDER BY order_id LIMIT 100
  `, [ttlMinutes]);

  for (const { order_id: orderId } of candidates.rows) {
    const client = await getClient();
    try {
      await client.query('BEGIN');
      const { rows: [order] } = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      if (!order) {
        await client.query('ROLLBACK');
        continue;
      }
      const { rows: attempts } = await client.query(`
        UPDATE payment_attempts SET status = 'EXPIRED', failure_reason = 'Payment attempt timed out',
          updated_at = CURRENT_TIMESTAMP
        WHERE order_id = $1 AND status IN ('INITIATED', 'PENDING') AND created_at < NOW() - ($2 * interval '1 minute')
        RETURNING id
      `, [orderId, ttlMinutes]);
      if (attempts.length && ['CREATED', 'PAYMENT_PENDING'].includes(order.status) && order.payment_status !== 'SUCCESS') {
        const result = await client.query(`
          UPDATE orders SET status = 'EXPIRED', payment_status = 'EXPIRED', updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 AND NOT EXISTS (
            SELECT 1 FROM payment_attempts WHERE order_id = $1 AND status IN ('INITIATED', 'PENDING', 'SUCCESS')
          )
        `, [orderId]);
        if (result.rowCount) await releaseStock({ client, orderId, actorId: order.user_id });
      }
      for (const { id } of attempts) {
        await logAuditEvent({ actorId: order.user_id, actorRole: 'SYSTEM', action: 'PAYMENT_EXPIRED',
          entity: 'Order', entityId: orderId, metadata: { attemptId: id, ttlMinutes } }, client);
      }
      await client.query('COMMIT');
      expiredAttempts.push(...attempts.map(({ id }) => ({ id, orderId, userId: order.user_id, orderNumber: order.order_number })));
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // Trigger async payment expiration notification
  for (const exp of expiredAttempts) {
    await (async () => {
      try {
        const userRes = await query(`SELECT phone, email FROM users WHERE id = $1`, [exp.userId]);
        const user = userRes.rows[0];
        const recipient = user?.phone || user?.email;
        const channel = user?.phone ? 'SMS' : 'EMAIL';
        if (recipient) {
          await notificationService.sendTransactionalNotification({
            userId: exp.userId,
            recipient,
            channel,
            templateId: 'PAYMENT_EXPIRED',
            payload: { orderNumber: exp.orderNumber },
            resourceId: exp.id
          });
        }
      } catch {}
    })();
  }

  return {
    expiredCount: expiredAttempts.length,
    expiredAttemptIds: expiredAttempts.map(e => e.id)
  };

}

module.exports = {
  getPaymentStatus,
  expirePendingPayments
};
