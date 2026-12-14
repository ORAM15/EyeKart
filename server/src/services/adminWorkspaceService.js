const { query, withTransaction } = require('../db/pool');
const { logAuditEvent } = require('./auditService');

async function getOverview({ days, demo }) {
  const { rows: [overview] } = await query(`
    WITH local_today AS (
      SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Nairobi')::date AS today
    ), dates AS (
      SELECT today, today - ($1::int - 1) AS start_day FROM local_today
    ), calendar AS (
      SELECT start_day + n AS day FROM dates CROSS JOIN generate_series(0, $1::int - 1) AS n
    ), order_totals AS (
      SELECT (o.created_at AT TIME ZONE 'Africa/Nairobi')::date AS day,
        count(*)::int AS orders,
        coalesce(sum(o.total), 0) AS gross_total,
        coalesce(sum(o.total) FILTER (WHERE o.status = 'CANCELLED' AND o.payment_status = 'SUCCESS'), 0) AS refund_pending_total
      FROM orders o, dates
      WHERE o.created_at >= (dates.start_day::timestamp AT TIME ZONE 'Africa/Nairobi')
        AND o.created_at < ((dates.today + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
      GROUP BY 1
    ), settled AS (
      SELECT (p.updated_at AT TIME ZONE 'Africa/Nairobi')::date AS day, sum(p.amount) AS payments
      FROM payment_attempts p, dates
      WHERE p.status = 'SUCCESS' AND p.currency = 'KES'
        AND CASE WHEN $2 THEN p.provider = 'DEMO' ELSE p.metadata->>'environment' = 'LIVE' END
        AND p.updated_at >= (dates.start_day::timestamp AT TIME ZONE 'Africa/Nairobi')
        AND p.updated_at < ((dates.today + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
      GROUP BY 1
    ), daily AS (
      SELECT day, coalesce(orders, 0) AS orders, coalesce(payments, 0) AS payments
      FROM calendar LEFT JOIN order_totals USING (day) LEFT JOIN settled USING (day)
    ), status_counts AS (
      SELECT status, count(*)::int AS total FROM orders o, dates
      WHERE o.created_at >= (dates.start_day::timestamp AT TIME ZONE 'Africa/Nairobi')
        AND o.created_at < ((dates.today + 1)::timestamp AT TIME ZONE 'Africa/Nairobi')
      GROUP BY status
    ), low_stock AS (
      SELECT sku, name, stock - reserved_stock AS available FROM products
      WHERE is_active AND base_price > 0 AND stock - reserved_stock <= 5
    ), upcoming AS (
      SELECT count(*)::int AS total FROM appointments
      WHERE start_time >= CURRENT_TIMESTAMP AND start_time < CURRENT_TIMESTAMP + interval '7 days'
        AND status IN ('BOOKED', 'CONFIRMED')
    )
    SELECT coalesce((SELECT sum(payments) FROM daily), 0)::text AS payments,
      coalesce((SELECT sum(gross_total) FROM order_totals), 0)::text AS "grossOrdersTotal",
      coalesce((SELECT sum(refund_pending_total) FROM order_totals), 0)::text AS "refundPendingTotal",
      greatest(coalesce((SELECT sum(payments) FROM daily), 0) - coalesce((SELECT sum(refund_pending_total) FROM order_totals), 0), 0)::text AS "netSettledPayments",
      coalesce((SELECT sum(orders) FROM daily), 0)::int AS orders,
      (SELECT total FROM upcoming) AS appointments,
      (SELECT count(*)::int FROM low_stock) AS "lowStockCount",
      coalesce((SELECT json_agg(daily ORDER BY day) FROM daily), '[]') AS series,
      coalesce((SELECT json_agg(status_counts ORDER BY total DESC, status) FROM status_counts), '[]') AS "orderStates",
      coalesce((SELECT json_agg(alert ORDER BY available, sku) FROM (
        SELECT * FROM low_stock ORDER BY available, sku LIMIT 8
      ) alert), '[]') AS "stockAlerts"
  `, [days, demo]);
  return overview;
}

async function listStaff({ limit, offset, search }) {
  const { rows } = await query(`
    SELECT id, full_name, email, role, is_active,
      EXISTS (SELECT 1 FROM staff_mfa_credentials m WHERE m.user_id = users.id) AS mfa_enrolled,
      count(*) OVER ()::int AS total
    FROM users WHERE role <> 'CUSTOMER' AND ($1 = '' OR full_name ILIKE $1 OR email ILIKE $1)
    ORDER BY full_name, id LIMIT $2 OFFSET $3
  `, [search ? `%${search}%` : '', limit, offset]);
  return { data: rows.map(({ total, ...row }) => row), total: rows[0]?.total ?? 0 };
}

async function updateStaffStatus({ id, active, actor, ipAddress }) {
  return withTransaction(async client => {
    const { rows: [staff] } = await client.query(`
      UPDATE users SET is_active = $2, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND role NOT IN ('CUSTOMER', 'ADMIN')
      RETURNING id, full_name, email, role, is_active
    `, [id, active]);
    if (!staff) {
      throw Object.assign(new Error('Staff account unavailable for this action.'), { statusCode: 404, code: 'STAFF_NOT_FOUND' });
    }
    if (!active) await client.query('UPDATE sessions SET is_revoked = true WHERE user_id = $1', [id]);
    await logAuditEvent({
      actorId: actor.id, actorRole: actor.role, ipAddress, action: 'STAFF_STATUS_CHANGED',
      entity: 'Staff', entityId: id, metadata: { active }
    }, client);
    return staff;
  });
}

async function appointmentOptions() {
  const [clinics, practitioners] = await Promise.all([
    query('SELECT id, name FROM clinics WHERE is_active ORDER BY name'),
    query("SELECT id, full_name FROM users WHERE is_active AND role = 'OPTOMETRIST' ORDER BY full_name")
  ]);
  return { clinics: clinics.rows, practitioners: practitioners.rows };
}

async function createAppointmentSlot(data, actor, ipAddress) {
  const start = new Date(data.startsAt);
  if (!Number.isFinite(start.getTime()) || start <= Date.now()) {
    throw Object.assign(new Error('Choose a future appointment start time.'), { statusCode: 400, code: 'INVALID_SLOT_TIME' });
  }
  const end = new Date(start.getTime() + data.minutes * 60000);
  return withTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(154577529, hashtext($1))', ['clinic:' + data.clinicId]);
    await client.query('SELECT pg_advisory_xact_lock(154577529, hashtext($1))', ['practitioner:' + data.practitionerId]);
    const clash = await client.query(`
      SELECT id FROM appointment_slots WHERE (clinic_id = $1 OR practitioner_id = $2)
        AND start_time < $4 AND end_time > $3 LIMIT 1
    `, [data.clinicId, data.practitionerId, start, end]);
    if (clash.rowCount) {
      throw Object.assign(new Error('The clinic or practitioner already has a slot at this time.'), {
        statusCode: 409, code: 'SLOT_OVERLAP'
      });
    }
    const { rows: [slot] } = await client.query(`
      INSERT INTO appointment_slots (clinic_id, practitioner_id, practitioner_name, start_time, end_time)
      SELECT c.id, u.id, u.full_name, $3, $4 FROM clinics c CROSS JOIN users u
      WHERE c.id = $1 AND c.is_active AND u.id = $2 AND u.role = 'OPTOMETRIST' AND u.is_active
      RETURNING id, clinic_id, practitioner_id, start_time, end_time
    `, [data.clinicId, data.practitionerId, start, end]);
    if (!slot) {
      throw Object.assign(new Error('Choose an active clinic and optometrist.'), { statusCode: 400, code: 'INVALID_CLINIC_ASSIGNMENT' });
    }
    await logAuditEvent({ actorId: actor.id, actorRole: actor.role, ipAddress, action: 'APPOINTMENT_SLOT_CREATED',
      entity: 'AppointmentSlot', entityId: slot.id, metadata: { clinicId: data.clinicId } }, client);
    return slot;
  });
}

module.exports = { getOverview, listStaff, updateStaffStatus, appointmentOptions, createAppointmentSlot };
