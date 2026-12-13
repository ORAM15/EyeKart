/**
 * EyeKart GO 04 — Admin integration-status service.
 *
 * Aggregates the REAL state of every Google service for the admin UI and
 * the admin API. States come from configuration (config/google.js) plus
 * optional last-success / last-error probes supplied by the caller (read
 * from the google_integration_status table when the DB is reachable).
 *
 * Guarantees:
 *   - Never reports CONNECTED / operational on the basis of config alone
 *     for services that need a live grant (Gmail, Drive, Sheets, Calendar,
 *     Docs, Analytics): those report AUTHORIZATION_REQUIRED until a real
 *     provider call has succeeded and recorded lastSuccessAt.
 *   - Never includes a secret value. The API response carries booleans
 *     (configured / enabled) and guidance text only.
 *   - Works without a database: when the status table is unreachable the
 *     probe is empty and states degrade honestly to the config verdict.
 */
'use strict';

const { GOOGLE_SERVICES, INTEGRATION_STATES, readGoogleConfig, serviceStatus } = require('../../config/google');

const SERVICE_GUIDANCE = Object.freeze({
  google_sign_in: 'Create the OAuth client in Google Cloud (Spexlens Business Platform), set GOOGLE_CLIENT_ID + GOOGLE_SIGN_IN_ENABLED=true, add the site origin to Authorized JavaScript origins. See docs/google/GO04-OWNER-ACTIONS.md (G-SIGNIN-*).',
  gmail: 'Enable the Gmail API, create an OAuth client, grant gmail.send consent as spexlens1@gmail.com, store the refresh token server-side, then approve live activation. Delivery stays allowlist-only until then. See G-MAIL-*.',
  drive: 'Enable the Drive API, create an OAuth client, grant drive.file consent as spexlens1@gmail.com, store the refresh token server-side. See G-DRIVE-*.',
  sheets: 'Complete the Drive authorization first, then set GOOGLE_SHEETS_SPREADSHEET_ID to the target spreadsheet (shared with spexlens1@gmail.com). Exports are one-way; PostgreSQL stays authoritative. See G-SHEETS-*.',
  calendar: 'Complete the Drive authorization first, then set GOOGLE_CALENDAR_ID to the staff calendar. Events carry minimal info only and no invitations until authorized. See G-CAL-*.',
  docs: 'Complete the Drive authorization first. Docs generation is optional — the site never depends on it. See G-DOCS-*.',
  analytics: 'Create the GA4 property, set GA4_MEASUREMENT_ID + GA4_API_SECRET server-side, enable GA4_ENABLED only after owner approval + privacy configuration. No prod tracking before then. See G-GA4-*.',
  search_console: 'Prepared only. Inactive until GO 08 is authorized. No DNS change, no verification, no indexing submission in GO 04.'
});

const SERVICE_LABELS = Object.freeze({
  google_sign_in: 'Google Sign-In',
  gmail: 'Gmail (transactional email)',
  drive: 'Google Drive',
  sheets: 'Google Sheets (exports)',
  calendar: 'Google Calendar (appointments)',
  docs: 'Google Docs (generation)',
  analytics: 'Google Analytics 4',
  search_console: 'Google Search Console'
});

function getIntegrationStatuses({ probes = {} } = {}) {
  const cfg = readGoogleConfig();
  return GOOGLE_SERVICES.map((service) => {
    const probe = probes[service] || {};
    const verdict = serviceStatus(service, cfg, probe);
    // A live grant is proven only by a successful provider call.
    const needsLiveProof = ['gmail', 'drive', 'sheets', 'calendar', 'docs', 'analytics'].includes(service);
    let state = verdict.state;
    if (needsLiveProof && state === 'CONNECTED') state = INTEGRATION_STATES.AUTHORIZATION_REQUIRED;
    if (needsLiveProof && probe.lastSuccessAt && !probe.lastError) state = INTEGRATION_STATES.CONNECTED;
    return {
      service,
      label: SERVICE_LABELS[service],
      state,
      configured: verdict.configured,
      enabled: verdict.enabled,
      reason: verdict.reason || '',
      guidance: SERVICE_GUIDANCE[service],
      lastSuccessfulSync: probe.lastSuccessAt || null,
      lastError: probe.lastError ? String(probe.lastError).slice(0, 500) : null,
      requiresOwnerAction: state === INTEGRATION_STATES.NOT_CONFIGURED
        || state === INTEGRATION_STATES.CONFIGURATION_INCOMPLETE
        || state === INTEGRATION_STATES.AUTHORIZATION_REQUIRED
    };
  });
}

function getIntegrationStatus(service, options = {}) {
  if (!GOOGLE_SERVICES.includes(service)) return null;
  return getIntegrationStatuses(options).find((entry) => entry.service === service) || null;
}

module.exports = { GOOGLE_SERVICES, SERVICE_GUIDANCE, SERVICE_LABELS, getIntegrationStatuses, getIntegrationStatus };
