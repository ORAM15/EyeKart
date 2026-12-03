const config = require('../config/env');
const { getPool, withTransaction } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { logAuditEvent } = require('../services/auditService');

const params = { type: 'object', required: ['id'], properties: {
  id: { type: 'string', pattern: '^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$' }
} };

async function assignedAppointment(database, id, userId, lock = false) {
  const { rows: [appointment] } = await database.query(`
    SELECT a.id, a.booking_reference, a.patient_name, a.practitioner_name, a.start_time, a.status, c.name AS clinic
    FROM appointments a JOIN clinics c ON c.id = a.clinic_id
    WHERE a.id = $1 AND a.practitioner_id = $2 AND a.booking_reference LIKE 'DEMO-EYE-%'
    ${lock ? 'FOR UPDATE OF a' : ''}
  `, [id, userId]);
  if (!appointment) throw Object.assign(new Error('Demonstration appointment not found.'), {
    statusCode: 404, code: 'DEMO_APPOINTMENT_NOT_FOUND'
  });
  return appointment;
}

async function demoExamReportRoutes(app) {
  if (!config.isDemo) return;
  const optometrist = requireRole('OPTOMETRIST');
  const path = '/api/optometrist/examination-reports/:id';
  app.get(path, { preHandler: optometrist, schema: { params } }, async req => {
    const database = getPool();
    const appointment = await assignedAppointment(database, req.params.id, req.user.id);
    const result = await database.query(`
      SELECT revision, status, findings, follow_up, created_at FROM demo_exam_reports
      WHERE appointment_id = $1 ORDER BY revision DESC
    `, [appointment.id]);
    return { mode: 'demo', appointment, revisions: result.rows };
  });

  app.post(path, {
    preHandler: optometrist,
    schema: {
      params,
      body: { type: 'object', required: ['findings', 'status', 'expectedRevision'], additionalProperties: false, properties: {
        findings: { type: 'string', pattern: '\\S', maxLength: 2000 },
        followUp: { type: 'string', maxLength: 1000, default: '' },
        status: { type: 'string', enum: ['DRAFT', 'FINAL'] },
        expectedRevision: { type: 'integer', minimum: 0 }
      } }
    }
  }, async (req, reply) => {
    const report = await withTransaction(async client => {
      const { status, expectedRevision, findings, followUp } = req.body;
      const appointment = await assignedAppointment(client, req.params.id, req.user.id, true);
      const { rows: [latest] } = await client.query(
        'SELECT revision, status FROM demo_exam_reports WHERE appointment_id = $1 ORDER BY revision DESC LIMIT 1',
        [appointment.id]
      );
      if ((latest?.revision || 0) !== expectedRevision) {
        throw Object.assign(new Error('The report changed. Reopen it to review the latest revision.'), { statusCode: 409, code: 'REPORT_VERSION_CONFLICT' });
      }
      if (status === 'FINAL' && appointment.status !== 'COMPLETED') {
        throw Object.assign(new Error('Complete the appointment before finalizing the report.'), { statusCode: 409, code: 'APPOINTMENT_NOT_COMPLETE' });
      }
      const { rows: [created] } = await client.query(`
        INSERT INTO demo_exam_reports (appointment_id, revision, author_id, status, findings, follow_up)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING revision, status, findings, follow_up, created_at
      `, [appointment.id, expectedRevision + 1, req.user.id, status, findings.trim(), followUp.trim()]);
      await logAuditEvent({
        actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip, action: 'DEMO_EXAM_REPORT_SAVED',
        entity: 'DemoExamReport', entityId: appointment.id, metadata: { revision: created.revision, status }
      }, client);
      return created;
    });
    return reply.code(201).send({ mode: 'demo', report });
  });
}

module.exports = demoExamReportRoutes;
