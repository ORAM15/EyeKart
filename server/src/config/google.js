/**
 * EyeKart GO 04 — Google Business Ecosystem configuration.
 *
 * Env-driven, fail-closed, free-first. Every Google service is DISABLED by
 * default and becomes usable only when the owner has completed the matching
 * authorization steps (see docs/google/GO04-OWNER-ACTIONS.md). Nothing here
 * ever enables a paid service, and no secret value is ever returned by any
 * function in this module.
 *
 * Service states (the single vocabulary used by the admin status UI, the
 * API, docs and tests — never invent a "connected" state):
 *   NOT_CONFIGURED           no credentials / identifiers configured at all
 *   CONFIGURATION_INCOMPLETE  partly configured (e.g. client id but no secret)
 *   AUTHORIZATION_REQUIRED   configured but no usable authorization yet
 *                              (no OAuth grant / refresh token / consent)
 *   CONNECTED                configured + authorization present (liveness is
 *                              proven only by a successful provider call,
 *                              never by this flag alone)
 *   CONNECTION_FAILED        last provider call failed (see lastError)
 *   DISABLED                 explicitly switched off by env / owner
 *
 * A service is "operational" only when state is CONNECTED *and* a real
 * provider call has succeeded after authorization. Adapter code that merely
 * compiles is never reported as operational.
 */
'use strict';

const GOOGLE_SERVICES = Object.freeze([
  'google_sign_in',
  'gmail',
  'drive',
  'sheets',
  'calendar',
  'docs',
  'analytics',
  'search_console'
]);

const INTEGRATION_STATES = Object.freeze({
  NOT_CONFIGURED: 'NOT_CONFIGURED',
  CONFIGURATION_INCOMPLETE: 'CONFIGURATION_INCOMPLETE',
  AUTHORIZATION_REQUIRED: 'AUTHORIZATION_REQUIRED',
  CONNECTED: 'CONNECTED',
  CONNECTION_FAILED: 'CONNECTION_FAILED',
  DISABLED: 'DISABLED'
});

// Read env lazily (per call) so tests can mutate process.env safely and the
// server picks up the deployed environment without a restart-time snapshot.
function readGoogleConfig(env = process.env) {
  const flag = (name, defaultValue = false) => {
    const raw = (env[name] || '').trim().toLowerCase();
    if (raw === '') return defaultValue;
    return raw === 'true' || raw === '1' || raw === 'yes';
  };
  const text = (name, fallback = '') => (env[name] || '').trim() || fallback;

  return {
    projectDisplayName: text('GOOGLE_CLOUD_PROJECT_NAME', 'Spexlens Business Platform'),
    projectId: text('GOOGLE_CLOUD_PROJECT_ID', ''),
    // --- Google Identity Services (Sign-In) ---
    signIn: {
      enabled: flag('GOOGLE_SIGN_IN_ENABLED', false),
      clientId: text('GOOGLE_CLIENT_ID', ''),
      // The GIS client id is a public identifier (it ships in frontend JS
      // by design). The client SECRET is never used by GIS web sign-in and
      // must never be placed in frontend code.
      allowedOrigins: text('GOOGLE_SIGN_IN_ALLOWED_ORIGINS', '')
        .split(',').map((s) => s.trim()).filter(Boolean)
    },
    // --- Gmail API (transactional email via the notification outbox) ---
    gmail: {
      enabled: flag('GOOGLE_GMAIL_ENABLED', false),
      clientId: text('GOOGLE_GMAIL_CLIENT_ID', '') || text('GOOGLE_CLIENT_ID', ''),
      // Presence is reported as boolean only; values never leave this module.
      hasClientSecret: Boolean(text('GOOGLE_GMAIL_CLIENT_SECRET', '')),
      hasRefreshToken: Boolean(text('GOOGLE_GMAIL_REFRESH_TOKEN', '')),
      senderEmail: text('GOOGLE_GMAIL_SENDER_EMAIL', 'spexlens1@gmail.com'),
      replyTo: text('GOOGLE_GMAIL_REPLY_TO', 'spexlens1@gmail.com'),
      // Delivery is restricted to this allowlist until the owner approves
      // live activation (GO04-OWNER-ACTIONS.md, action G-MAIL-3).
      testRecipients: text('GOOGLE_GMAIL_TEST_RECIPIENTS', '')
        .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      allowlistOnly: flag('GOOGLE_GMAIL_ALLOWLIST_ONLY', true)
    },
    // --- Drive / Sheets / Calendar / Docs (OAuth user-consent APIs) ---
    drive: {
      enabled: flag('GOOGLE_DRIVE_ENABLED', false),
      clientId: text('GOOGLE_DRIVE_CLIENT_ID', '') || text('GOOGLE_CLIENT_ID', ''),
      hasClientSecret: Boolean(text('GOOGLE_DRIVE_CLIENT_SECRET', '')),
      hasRefreshToken: Boolean(text('GOOGLE_DRIVE_REFRESH_TOKEN', '')),
      rootFolderId: text('GOOGLE_DRIVE_ROOT_FOLDER_ID', '')
    },
    sheets: {
      enabled: flag('GOOGLE_SHEETS_ENABLED', false),
      // Sheets reuses the Drive OAuth grant (same user consent); a separate
      // spreadsheet id is configured per export, never a single global one.
      spreadsheetId: text('GOOGLE_SHEETS_SPREADSHEET_ID', '')
    },
    calendar: {
      enabled: flag('GOOGLE_CALENDAR_ENABLED', false),
      calendarId: text('GOOGLE_CALENDAR_ID', ''),
      timezone: text('GOOGLE_CALENDAR_TIMEZONE', 'Africa/Nairobi')
    },
    docs: {
      enabled: flag('GOOGLE_DOCS_ENABLED', false)
    },
    // --- GA4 (Measurement Protocol, server-side only in GO 04) ---
    analytics: {
      enabled: flag('GA4_ENABLED', false),
      measurementId: text('GA4_MEASUREMENT_ID', ''),
      // Presence only; the API secret is server-side and never exposed.
      hasApiSecret: Boolean(text('GA4_API_SECRET', ''))
    },
    // --- Search Console (prepared only; inactive until GO 08) ---
    searchConsole: {
      enabled: flag('GOOGLE_SEARCH_CONSOLE_ENABLED', false)
    }
  };
}

/**
 * Pure status computation for one service. `probe` is an optional override
 * supplied by the status service ({ lastError, lastSuccessAt }) — the
 * config layer never performs network I/O, so a CONNECTED verdict here
 * means "configured + authorized", not "just proved live".
 */
function serviceStatus(service, cfg, probe = {}) {
  const s = cfg[service] || cfg[{
    google_sign_in: 'signIn', gmail: 'gmail', drive: 'drive', sheets: 'sheets',
    calendar: 'calendar', docs: 'docs', analytics: 'analytics',
    search_console: 'searchConsole'
  }[service]];

  if (!s) return { state: INTEGRATION_STATES.NOT_CONFIGURED, configured: false, enabled: false };

  // Search Console is deliberately inert until GO 08 is authorized.
  if (service === 'search_console') {
    return {
      state: INTEGRATION_STATES.DISABLED,
      configured: false,
      enabled: false,
      reason: 'Prepared only. Inactive until GO 08 (search visibility) is authorized; prelaunch noindex/robots preserved.'
    };
  }

  if (!s.enabled) {
    const anyConfig = Boolean(
      s.clientId || s.hasClientSecret || s.hasRefreshToken || s.measurementId
      || s.hasApiSecret || s.spreadsheetId || s.calendarId || s.rootFolderId
    );
    return {
      state: INTEGRATION_STATES.DISABLED,
      configured: anyConfig,
      enabled: false,
      reason: anyConfig
        ? 'Configured values present but the service is switched off.'
        : 'Not configured. Enable only after the owner actions in docs/google/GO04-OWNER-ACTIONS.md.'
    };
  }

  if (probe.lastError) {
    return {
      state: INTEGRATION_STATES.CONNECTION_FAILED,
      configured: true,
      enabled: true,
      reason: 'Last provider call failed.',
      lastError: String(probe.lastError).slice(0, 500)
    };
  }

  switch (service) {
    case 'google_sign_in':
      if (!s.clientId) {
        return { state: INTEGRATION_STATES.NOT_CONFIGURED, configured: false, enabled: true, reason: 'GOOGLE_CLIENT_ID is not set.' };
      }
      return { state: INTEGRATION_STATES.CONNECTED, configured: true, enabled: true, reason: 'Client ID configured. Live sign-in is proven only by a verified ID token, never by this flag.' };
    case 'gmail':
      if (!s.clientId || !s.hasClientSecret || !s.hasRefreshToken) {
        return {
          state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: true, enabled: true,
          reason: 'Gmail API needs GOOGLE_GMAIL_CLIENT_ID + GOOGLE_GMAIL_CLIENT_SECRET + GOOGLE_GMAIL_REFRESH_TOKEN (server-side only).'
        };
      }
      return { state: INTEGRATION_STATES.AUTHORIZATION_REQUIRED, configured: true, enabled: true, reason: 'Credentials present. Authorization is proven only by a successful Gmail API call (messages.send returning a message id).' };
    case 'drive':
    case 'docs':
      if (!s.clientId || !s.hasClientSecret || !s.hasRefreshToken) {
        return {
          state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: true, enabled: true,
          reason: 'Needs an OAuth client id + client secret + refresh token (server-side only).'
        };
      }
      return { state: INTEGRATION_STATES.AUTHORIZATION_REQUIRED, configured: true, enabled: true, reason: 'Credentials present. Authorization is proven only by a successful API call.' };
    case 'sheets':
      if (!cfg.drive.enabled || !cfg.drive.hasRefreshToken) {
        return { state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: Boolean(s.spreadsheetId), enabled: true, reason: 'Sheets reuses the Drive OAuth grant — complete the Drive authorization first.' };
      }
      if (!s.spreadsheetId) {
        return { state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: true, enabled: true, reason: 'No target spreadsheet configured (GOOGLE_SHEETS_SPREADSHEET_ID).' };
      }
      return { state: INTEGRATION_STATES.AUTHORIZATION_REQUIRED, configured: true, enabled: true, reason: 'Spreadsheet + Drive grant configured. Proven only by a successful write.' };
    case 'calendar':
      if (!cfg.drive.enabled || !cfg.drive.hasRefreshToken) {
        return { state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: Boolean(s.calendarId), enabled: true, reason: 'Calendar reuses the Drive OAuth grant — complete the Drive authorization first.' };
      }
      if (!s.calendarId) {
        return { state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: true, enabled: true, reason: 'No target calendar configured (GOOGLE_CALENDAR_ID).' };
      }
      return { state: INTEGRATION_STATES.AUTHORIZATION_REQUIRED, configured: true, enabled: true, reason: 'Calendar + grant configured. Proven only by a successful event write.' };
    case 'analytics':
      if (!s.measurementId || !s.hasApiSecret) {
        return { state: INTEGRATION_STATES.CONFIGURATION_INCOMPLETE, configured: true, enabled: true, reason: 'GA4 needs GA4_MEASUREMENT_ID + GA4_API_SECRET (server-side only).' };
      }
      return { state: INTEGRATION_STATES.AUTHORIZATION_REQUIRED, configured: true, enabled: true, reason: 'Configured. Production tracking stays off until the owner approves it and the privacy configuration is in place.' };
    default:
      return { state: INTEGRATION_STATES.NOT_CONFIGURED, configured: false, enabled: false };
  }
}

module.exports = { GOOGLE_SERVICES, INTEGRATION_STATES, readGoogleConfig, serviceStatus };
