/**
 * EyeKart GO 04 — Gmail API email provider.
 *
 * Extends the existing notification-provider contract
 * (server/src/services/notification/NotificationProvider.js) so Gmail
 * delivery flows through the same transactional outbox, idempotency keys,
 * retry state machine and audit trail as every other channel — it does not
 * duplicate them. Delivery is DISABLED by default and stays restricted to
 * an owner-approved test-recipient allowlist until live activation is
 * explicitly approved (see docs/google/GO04-OWNER-ACTIONS.md, G-MAIL-3).
 *
 * Rules (all enforced here, not by convention):
 *   - Never report SENT unless the Gmail API returned HTTP 200 with a
 *     message id. A queued / accepted-by-us record is PENDING, not SENT.
 *   - No network call at all while unconfigured or disabled: the provider
 *     returns PROVIDER_DISABLED and the outbox retry machine handles it.
 *   - OAuth tokens are server-side only. The refresh token is exchanged
 *     for a short-lived access token via Google's token endpoint; the
 *     access token is cached in memory only until expiry and never logged,
 *     stored in the DB, or sent to the frontend.
 *   - HTTP 429 (quota) -> RATE_LIMITED (retryable, back off).
 *     HTTP 401/403 -> PROVIDER_REJECTED (credentials revoked / scope
 *     missing — surfaces as AUTHORIZATION_REQUIRED to the admin UI).
 *     HTTP 5xx -> TEMPORARY_PROVIDER_ERROR (retryable).
 *   - Sender identity is the Spexlens business mailbox
 *     (spexlens1@gmail.com) with the Spexlens brand name; Reply-To is
 *     env-configurable. No prescription / clinical content is ever sent
 *     through this provider (the notification templates already exclude
 *     it; this provider additionally refuses payloads flagged clinical).
 *
 * Free-tier note: Gmail API Standard Tier usage is free (no charges below
 * the daily quota threshold; personal Gmail accounts may send 500 messages
 * / day). Never enrol the project in the Scaled Tier — see
 * docs/google/GO04-COSTS.md.
 */
'use strict';

const { NotificationProvider, NOTIFICATION_STATES, FAILURE_CATEGORIES } = require('../notification/NotificationProvider');
const { readGoogleConfig } = require('../../config/google');
const { senderIdentity } = require('../../config/brand');

const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function base64UrlEncode(buffer) {
  return Buffer.from(buffer).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildRawMessage({ to, subject, text, html }) {
  const sender = senderIdentity();
  const cfg = readGoogleConfig();
  const boundary = `eyekart-${Date.now().toString(36)}`;
  const lines = [
    `From: "${sender.name}" <${sender.email}>`,
    `To: ${to}`,
    `Reply-To: ${cfg.gmail.replyTo || sender.email}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    text || '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html || '',
    `--${boundary}--`,
    ''
  ];
  return base64UrlEncode(lines.join('\r\n'));
}

class GmailProvider extends NotificationProvider {
  constructor(options = {}) {
    super('GMAIL_PROVIDER');
    this.fetchImpl = options.fetchImpl || fetch;
    this.configReader = options.configReader || readGoogleConfig;
    this._accessToken = null;
    this._accessTokenExpiresAt = 0;
  }

  gmailConfig() {
    return this.configReader().gmail;
  }

  isConfigured() {
    const cfg = this.gmailConfig();
    return Boolean(cfg.enabled && cfg.clientId && cfg.hasClientSecret && cfg.hasRefreshToken);
  }

  isDeliveryEnabled() {
    return this.isConfigured();
  }

  /** Recipient allowlist gate — enforced before any network call. */
  isRecipientAllowed(email) {
    const cfg = this.gmailConfig();
    if (!cfg.allowlistOnly) return true;
    return cfg.testRecipients.includes(String(email || '').trim().toLowerCase());
  }

  async getAccessToken() {
    const cfg = this.gmailConfig();
    const now = Date.now();
    if (this._accessToken && this._accessTokenExpiresAt > now + 60 * 1000) return this._accessToken;

    const res = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: process.env.GOOGLE_GMAIL_CLIENT_SECRET || '',
        refresh_token: process.env.GOOGLE_GMAIL_REFRESH_TOKEN || '',
        grant_type: 'refresh_token'
      }).toString()
    });
    if (!res.ok) {
      const err = new Error(`Google OAuth token refresh failed (HTTP ${res.status}).`);
      err.code = 'GOOGLE_AUTH_FAILED';
      err.statusCode = res.status;
      throw err;
    }
    const body = await res.json();
    if (!body.access_token) {
      const err = new Error('Google OAuth token refresh returned no access token.');
      err.code = 'GOOGLE_AUTH_FAILED';
      throw err;
    }
    this._accessToken = body.access_token;
    this._accessTokenExpiresAt = now + (Number(body.expires_in) || 3600) * 1000;
    return this._accessToken;
  }

  _failure(status, failureCategory, error) {
    return {
      success: false,
      status,
      failureCategory,
      error,
      provider: this.name
    };
  }

  async sendEmail({ to, subject, html, text, templateId = null, metadata = {} }) {
    if (!this.isConfigured()) {
      return this._failure(
        NOTIFICATION_STATES.FAILED,
        FAILURE_CATEGORIES.PROVIDER_DISABLED,
        'Gmail delivery is not configured or is disabled. Live delivery disabled until the owner completes Gmail authorization (docs/google/GO04-OWNER-ACTIONS.md).'
      );
    }

    if (metadata && metadata.containsClinicalContent === true) {
      return this._failure(
        NOTIFICATION_STATES.FAILED,
        FAILURE_CATEGORIES.PERMANENT_PROVIDER_ERROR,
        'Refused: clinical / prescription content must never be sent via ordinary Gmail.'
      );
    }

    if (!this.isRecipientAllowed(to)) {
      return this._failure(
        NOTIFICATION_STATES.FAILED,
        FAILURE_CATEGORIES.INVALID_RECIPIENT,
        `Recipient '${to}' is not in the approved Gmail test-recipient allowlist. Live delivery is disabled until the owner approves activation.`
      );
    }

    let accessToken;
    try {
      accessToken = await this.getAccessToken();
    } catch (err) {
      return this._failure(
        NOTIFICATION_STATES.FAILED,
        FAILURE_CATEGORIES.PROVIDER_REJECTED,
        `Gmail authorization failed (check the OAuth grant / refresh token): ${err.message}`
      );
    }

    let res;
    try {
      res = await this.fetchImpl(GMAIL_SEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ raw: buildRawMessage({ to, subject, text, html }) })
      });
    } catch (err) {
      return this._failure(
        NOTIFICATION_STATES.FAILED,
        this.classifyError(err),
        `Gmail API request failed: ${err.message}`
      );
    }

    if (res.ok) {
      const body = await res.json().catch(() => ({}));
      if (!body.id) {
        return this._failure(
          NOTIFICATION_STATES.FAILED,
          FAILURE_CATEGORIES.TEMPORARY_PROVIDER_ERROR,
          'Gmail API returned success without a message id — delivery is NOT confirmed.'
        );
      }
      return {
        success: true,
        status: NOTIFICATION_STATES.SENT,
        providerMessageId: body.id,
        provider: this.name
      };
    }

    if (res.status === 429) {
      return this._failure(NOTIFICATION_STATES.FAILED, FAILURE_CATEGORIES.RATE_LIMITED, 'Gmail API quota exceeded (HTTP 429). Retry with backoff.');
    }
    if (res.status === 401 || res.status === 403) {
      this._accessToken = null; // force a refresh next time; a revoked grant stays rejected
      return this._failure(NOTIFICATION_STATES.FAILED, FAILURE_CATEGORIES.PROVIDER_REJECTED, `Gmail API rejected the request (HTTP ${res.status}). Check the OAuth grant / scopes — a revoked grant surfaces as AUTHORIZATION_REQUIRED.`);
    }
    if (res.status >= 500) {
      return this._failure(NOTIFICATION_STATES.FAILED, FAILURE_CATEGORIES.TEMPORARY_PROVIDER_ERROR, `Gmail API temporary error (HTTP ${res.status}).`);
    }
    return this._failure(NOTIFICATION_STATES.FAILED, FAILURE_CATEGORIES.PERMANENT_PROVIDER_ERROR, `Gmail API error (HTTP ${res.status}).`);
  }

  async sendSms() {
    throw new Error('GmailProvider does not support SMS channel.');
  }

  async sendWhatsApp() {
    throw new Error('GmailProvider does not support WhatsApp channel.');
  }
}

module.exports = { GmailProvider, buildRawMessage, GMAIL_SEND_URL, GOOGLE_TOKEN_URL };
