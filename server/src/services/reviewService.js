/**
 * EyeKart Phase 6.3 Optometrist Review Service
 * Manages clinical prescription review workflows, role verification,
 * decision immutability, and clinical order status synchronization.
 */
const { query, withTransaction } = require('../db/pool');
const { logAuditEvent } = require('./auditService');
const { RX_STATES } = require('./prescriptionService');
const config = require('../config/env');
const notificationService = require('./notification/notificationService');

/**
 * Enforce optometrist role verification
 */
function verifyReviewerRole(role) {
  if (role !== 'OPTOMETRIST' && role !== 'ADMIN') {
    const err = new Error('Access denied. Only licensed Optometrists or Administrators can perform clinical prescription reviews.');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_REVIEWER_ROLE';
    throw err;
  }
}

/**
 * Get Optometrist Review Queue
 */
async function getReviewQueue({ status = RX_STATES.PENDING_OPTOMETRIST_REVIEW, limit = 50, offset = 0, practitionerId = null } = {}) {
  let whereClause = `WHERE p.status = $1`;
  let params = [status];

  if (status === 'ALL') {
    whereClause = `WHERE p.status IN ('PENDING_OPTOMETRIST_REVIEW', 'SUBMITTED', 'CLARIFICATION_REQUIRED', 'APPROVED', 'REJECTED')`;
    params = [];
  }

  if (practitionerId) {
    params.push(practitionerId);
    whereClause += ` AND EXISTS (
      SELECT 1 FROM appointments a WHERE a.user_id = p.user_id AND a.practitioner_id = $${params.length}
        AND a.status IN ('BOOKED', 'CONFIRMED', 'COMPLETED')
    )`;
  }
  if (config.isDemo) whereClause += " AND EXISTS (SELECT 1 FROM users fixture WHERE fixture.id = p.user_id AND fixture.email LIKE '%@eyekart.test')";
  limit = Math.min(100, Math.max(1, limit || 50));
  offset = Math.min(100000, Math.max(0, offset || 0));

  const listSql = `
    SELECT 
      p.id,
      p.user_id,
      p.order_id,
      p.current_revision,
      p.status,
      p.prescription_mode,
      p.source,
      p.notes AS customer_notes,
      p.created_at,
      p.updated_at,
      u.full_name AS customer_name,
      u.email AS customer_email,
      u.phone AS customer_phone,
      r.od_sph, r.od_cyl, r.od_axis, r.od_add,
      r.os_sph, r.os_cyl, r.os_axis, r.os_add,
      r.pd, r.patient_note,
      o.order_number
    FROM prescriptions p
    JOIN users u ON p.user_id = u.id
    LEFT JOIN prescription_revisions r ON p.id = r.prescription_id AND p.current_revision = r.revision_number
    LEFT JOIN orders o ON p.order_id = o.id
    ${whereClause}
    ORDER BY p.updated_at DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `;

  const countSql = `SELECT COUNT(*) FROM prescriptions p ${whereClause}`;

  const [itemsRes, countRes] = await Promise.all([
    query(listSql, [...params, limit, offset]),
    query(countSql, params)
  ]);

  return {
    items: itemsRes.rows,
    total: parseInt(countRes.rows[0].count, 10),
    limit,
    offset
  };
}

const DECISIONS = {
  APPROVE: {
    status: RX_STATES.APPROVED, audit: 'PRESCRIPTION_APPROVED', message: 'PRESCRIPTION_APPROVED'
  },
  REJECT: {
    status: RX_STATES.REJECTED, audit: 'PRESCRIPTION_REJECTED', message: 'PRESCRIPTION_REJECTED',
    requiredNotes: 'REJECTION_REASON_REQUIRED'
  },
  REQUEST_CLARIFICATION: {
    status: RX_STATES.CLARIFICATION_REQUIRED, audit: 'PRESCRIPTION_CLARIFICATION_REQUESTED',
    message: 'PRESCRIPTION_CLARIFICATION_REQUIRED', requiredNotes: 'CLARIFICATION_NOTES_REQUIRED'
  }
};

async function reviewPrescription(action, { prescriptionId, reviewerId, reviewerRole, reviewerName, notes, ipAddress }) {
  verifyReviewerRole(reviewerRole);
  const decision = DECISIONS[action];
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
  if ((decision.requiredNotes && cleanNotes.length < 3) || cleanNotes.length > 2000) {
    throw Object.assign(new Error('Enter review notes between 3 and 2,000 characters.'), {
      statusCode: 400, code: decision.requiredNotes || 'INVALID_REVIEW_NOTES'
    });
  }
  const result = await withTransaction(async client => {
    const { rows: [rx] } = await client.query(`
      SELECT p.* FROM prescriptions p WHERE p.id::text = $1
       AND ($2::boolean OR EXISTS (
          SELECT 1 FROM appointments a WHERE a.user_id = p.user_id AND a.practitioner_id = $3
            AND a.status IN ('BOOKED', 'CONFIRMED', 'COMPLETED')
        ))
       AND (NOT $4::boolean OR EXISTS (SELECT 1 FROM users fixture WHERE fixture.id = p.user_id AND fixture.email LIKE '%@eyekart.test'))
      FOR UPDATE
    `, [prescriptionId, reviewerRole === 'ADMIN', reviewerId, config.isDemo]);
    if (!rx) throw Object.assign(new Error('Prescription not found.'), { statusCode: 404, code: 'PRESCRIPTION_NOT_FOUND' });
    if (![RX_STATES.PENDING_OPTOMETRIST_REVIEW, RX_STATES.SUBMITTED].includes(rx.status)) {
      throw Object.assign(new Error('This prescription is no longer awaiting review.'), {
        statusCode: 409, code: 'ILLEGAL_PRESCRIPTION_STATE_TRANSITION'
      });
    }
    const { rows: [review] } = await client.query(`
      INSERT INTO prescription_reviews (prescription_id, revision_number, reviewer_id, reviewer_role, reviewer_name, action, notes)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *
    `, [rx.id, rx.current_revision, reviewerId, reviewerRole, reviewerName, action, cleanNotes]);
    const { rows: [prescription] } = await client.query(`
      UPDATE prescriptions SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *
    `, [decision.status, rx.id]);
    if (rx.order_id) {
      await client.query('UPDATE orders SET prescription_status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [
        decision.status, rx.order_id
      ]);
    }
    await logAuditEvent({
      actorId: reviewerId, actorRole: reviewerRole, ipAddress, action: decision.audit,
      entity: 'Prescription', entityId: rx.id, metadata: { revision: rx.current_revision, orderId: rx.order_id }
    }, client);
    return { prescription, review };
  });

  // The notice points to the account and excludes examination findings.
  const rx = result.prescription;
  try {
    const { rows: [user] } = await query('SELECT phone, email FROM users WHERE id = $1', [rx.user_id]);
    const recipient = user?.phone || user?.email;
    if (recipient) {
      await notificationService.sendTransactionalNotification({
        userId: rx.user_id, recipient, channel: user.phone ? 'SMS' : 'EMAIL', templateId: decision.message,
        payload: { prescriptionId: rx.id }, resourceId: rx.id, ipAddress
      });
    }
  } catch (error) {
    console.warn('[Review] Status notice failed:', error.code || 'NOTIFICATION_ERROR');
  }
  return result;
}

module.exports = {
  getReviewQueue,
  approvePrescription: data => reviewPrescription('APPROVE', data),
  rejectPrescription: data => reviewPrescription('REJECT', data),
  requestClarification: data => reviewPrescription('REQUEST_CLARIFICATION', data)
};
