const config = require('../config/env');
const { requireRole } = require('../middleware/auth');
const { passwordResetEnabled } = require('../services/passwordResetService');
const { invitationRoles, inviteDemoStaff } = require('../services/staffInvitationService');
const { getOverview, listStaff, updateStaffStatus, appointmentOptions, createAppointmentSlot } = require('../services/adminWorkspaceService');

const admin = requireRole('ADMIN');
const staffId = { type: 'string', pattern: '^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$' };

async function adminWorkspaceRoutes(app) {
  app.get('/api/admin/overview', {
    preHandler: admin,
    schema: { querystring: { type: 'object', properties: { days: { type: 'integer', enum: [7, 30, 90] } } } }
  }, async req => {
    const days = req.query.days || 30;
    return { mode: config.mode, currency: 'KES', timeZone: 'Africa/Nairobi', days,
      ...(await getOverview({ days, demo: config.isDemo })) };
  });

  app.get('/api/admin/appointment-options', { preHandler: admin }, appointmentOptions);
  app.post('/api/admin/appointment-slots', {
    preHandler: admin,
    schema: { body: { type: 'object', required: ['clinicId', 'practitionerId', 'startsAt', 'minutes'],
      additionalProperties: false, properties: {
        clinicId: { type: 'string', minLength: 1, maxLength: 64 },
        practitionerId: staffId,
        startsAt: { type: 'string', format: 'date-time' },
        minutes: { type: 'integer', minimum: 15, maximum: 180 }
      }
    } }
  }, async (req, reply) => reply.code(201).send({ data: await createAppointmentSlot(req.body, req.user, req.ip) }));

  app.get('/api/admin/staff', {
    preHandler: admin,
    schema: { querystring: { type: 'object', properties: {
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
      offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
      search: { type: 'string', maxLength: 100, default: '' }
    } } }
  }, async req => listStaff(req.query));

  app.get('/api/admin/staff/invitations/status', { preHandler: admin }, async () => ({
    enabled: await passwordResetEnabled(), roles: invitationRoles
  }));
  app.post('/api/admin/staff/invitations', {
    preHandler: admin,
    schema: { body: { type: 'object', required: ['email', 'fullName', 'role'], additionalProperties: false, properties: {
      email: { type: 'string', minLength: 6, maxLength: 255 },
      fullName: { type: 'string', minLength: 2, maxLength: 128 },
      role: { type: 'string', enum: invitationRoles }
    } } }
  }, async (req, reply) => reply.code(201).send({ data: await inviteDemoStaff(req.body, {
    actor: req.user, ipAddress: req.ip, correlationId: req.id
  }) }));

  app.patch('/api/admin/staff/:id', {
    preHandler: admin,
    schema: {
      params: { type: 'object', properties: { id: staffId }, required: ['id'] },
      body: { type: 'object', required: ['active'], additionalProperties: false, properties: { active: { type: 'boolean' } } }
    }
  }, async req => ({ data: await updateStaffStatus({
    id: req.params.id, active: req.body.active, actor: req.user, ipAddress: req.ip
  }) }));

  // Read-only GO 04 Gmail & Drive Hub status aligned with live google/mode
  app.get('/api/admin/google/integrations', { preHandler: admin }, async () => {
    const flag = name => (process.env[name] || '').trim().toLowerCase() === 'true';
    const googleMode = require('../services/google/mode').mode();
    const googleWorker = require('../services/google/worker');
    const configured = Boolean(
      process.env.GOOGLE_BUSINESS_CLIENT_ID
      && process.env.GOOGLE_BUSINESS_CLIENT_SECRET
      && process.env.GOOGLE_TOKEN_ENCRYPTION_KEY
    );
    return {
      success: true,
      mode: googleMode || 'disabled',
      workerEnabled: googleWorker.enabled(),
      handoff: googleMode ? `GO04_${googleMode.toUpperCase()}` : 'GO04_READY',
      handoffDoc: 'docs/google/LAUNCH.md',
      hubUrl: '/admin/google-integrations.html',
      services: {
        signIn: { enabled: flag('GOOGLE_SIGN_IN_ENABLED'), configured: Boolean(process.env.GOOGLE_CLIENT_ID) },
        gmail: {
          enabled: Boolean(googleMode) && flag('GOOGLE_GMAIL_ENABLED'),
          configured,
          provider: googleMode ? 'GMAIL_HUB' : config.integrations.notifications.provider
        },
        drive: { enabled: Boolean(googleMode), configured },
        sheets: { enabled: false },
        calendar: { enabled: false },
        ga4: { enabled: false },
        searchConsole: { enabled: false }
      }
    };
  });
}

module.exports = adminWorkspaceRoutes;
