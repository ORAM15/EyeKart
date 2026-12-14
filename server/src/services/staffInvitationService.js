const { randomBytes } = require('node:crypto');
const { withTransaction } = require('../db/pool');
const { hashPassword } = require('./authService');
const { logAuditEvent } = require('./auditService');
const { passwordResetEnabled, issueDemoResetCode } = require('./passwordResetService');

const invitationRoles = Object.freeze(['STAFF', 'STORE_STAFF', 'LAB_TECH', 'OPTOMETRIST']);

function invitationUnavailable() {
  return Object.assign(new Error('Set up the private demo mailbox before inviting staff.'), {
    statusCode: 503, code: 'STAFF_INVITATION_UNAVAILABLE'
  });
}

async function inviteDemoStaff({ email, fullName, role }, { actor, ipAddress, correlationId }) {
  if (!(await passwordResetEnabled())) throw invitationUnavailable();

  email = email.trim().toLowerCase();
  fullName = fullName.trim();
  if (!/^[^\s@]+@[^\s@]+\.test$/.test(email) || fullName.length < 2 || !invitationRoles.includes(role)) {
    throw Object.assign(new Error('Provide a synthetic .test address, a name and an eligible staff role.'), {
      statusCode: 400, code: 'INVALID_STAFF_INVITATION'
    });
  }

  const passwordHash = await hashPassword(randomBytes(32).toString('hex'));
  return withTransaction(async client => {
    const { rows: [staff] } = await client.query(`
      INSERT INTO users (email, full_name, role, password_hash) VALUES ($1, $2, $3, $4)
      ON CONFLICT (email) DO NOTHING RETURNING id, full_name, email, role, is_active
    `, [email, fullName, role, passwordHash]);
    if (!staff) throw Object.assign(new Error('An account already uses this address.'), {
      statusCode: 409, code: 'STAFF_ADDRESS_IN_USE'
    });

    await logAuditEvent({
      actorId: actor.id, actorRole: actor.role, ipAddress, correlationId, action: 'STAFF_INVITED',
      entity: 'Staff', entityId: staff.id, metadata: { role }
    }, client);
    const delivered = await issueDemoResetCode(client, staff).catch(() => false);
    if (!delivered) throw invitationUnavailable();
    return staff;
  });
}

module.exports = { invitationRoles, inviteDemoStaff };
