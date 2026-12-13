'use strict';

const { randomBytes } = require('node:crypto');
const { NotificationProvider, NOTIFICATION_STATES, FAILURE_CATEGORIES } = require('../notification/NotificationProvider');
const { senderIdentity } = require('../../config/brand');
const { readGoogleConfig } = require('../../config/google');

const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

function validAddress(value) {
  return typeof value === 'string' && value.length <= 254 &&
    /^[A-Za-z0-9_+.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(value) && !value.includes('..');
}

function encodePart(value) {
  return Buffer.from(value).toString('base64').match(/.{1,76}/g).join('\r\n');
}

function buildRawMessage({ to, subject, text, html, reference }) {
  const sender = senderIdentity();
  if (sender.email !== 'spexlens1@gmail.com' || !validAddress(to) ||
      !/^[a-z0-9-]{1,100}$/i.test(reference) || /[\r\n]/.test(subject + sender.name)) {
    throw new Error('Invalid Gmail envelope');
  }
  const boundary = randomBytes(18).toString('hex');
  const lines = [
    'From: "' + sender.name + '" <' + sender.email + '>',
    'To: ' + to,
    'Reply-To: ' + sender.email,
    'Message-ID: <go04-' + reference + '@spexlens.com>',
    'Subject: =?UTF-8?B?' + Buffer.from(subject).toString('base64') + '?=',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    ''
  ];
  for (const [type, content] of [['plain', text], ['html', html]]) {
    lines.push('--' + boundary, 'Content-Type: text/' + type + '; charset=UTF-8',
      'Content-Transfer-Encoding: base64', '', encodePart(content));
  }
  lines.push('--' + boundary + '--', '');
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

// The access token must come from the pinned business account's OAuth session.
// The legacy notification outbox never receives this token or a delivery claim.
class GmailProvider extends NotificationProvider {
  constructor({ fetchImpl = fetch, configReader = readGoogleConfig, token } = {}) {
    super('GMAIL_PROVIDER');
    this.fetchImpl = fetchImpl;
    this.configReader = configReader;
    this.token = token;
  }

  isConfigured() {
    return Boolean(this.configReader().gmail.enabled && this.token && process.env.NODE_ENV !== 'production' && process.env.GOOGLE_MODE === 'sandbox');
  }

  isDeliveryEnabled() { return this.isConfigured(); }

  isRecipientAllowed(email) {
    const approved = this.configReader().gmail.testRecipients;
    const denied = (process.env.GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS || '').split(',').map(s => s.trim().toLowerCase());
    return validAddress(email) && approved.includes(email.toLowerCase()) && !denied.includes(email.toLowerCase());
  }

  failure(failureCategory, error, httpStatus, ambiguous = false) {
    return { success: false, status: NOTIFICATION_STATES.FAILED, failureCategory, error, httpStatus, ambiguous, provider: this.name };
  }

  async sendEmail({ to, subject, html, text, reference, metadata = {} }) {
    if (!this.isConfigured()) {
      return this.failure(FAILURE_CATEGORIES.PROVIDER_DISABLED, 'Gmail sandbox disabled or unavailable', 403);
    }
    if (!this.isRecipientAllowed(to)) {
      return this.failure(FAILURE_CATEGORIES.INVALID_RECIPIENT, 'Unapproved or suppressed test recipient', 403);
    }
    if (metadata?.containsClinicalContent || !text || !html || !subject || !reference) {
      return this.failure(FAILURE_CATEGORIES.PERMANENT_PROVIDER_ERROR, 'Invalid transactional content', 400);
    }
    let raw;
    try {
      raw = buildRawMessage({ to, subject, text, html, reference });
    } catch {
      return this.failure(FAILURE_CATEGORIES.PERMANENT_PROVIDER_ERROR, 'Invalid envelope', 400);
    }

    let response;
    try {
      response = await this.fetchImpl(GMAIL_SEND_URL, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw })
      });
    } catch {
      return this.failure(FAILURE_CATEGORIES.PROVIDER_TIMEOUT, 'Unconfirmed Gmail submission', 504, true);
    }
    if (response.ok) {
      const message = await response.json().catch(() => null);
      if (typeof message?.id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(message.id)) {
        return this.failure(FAILURE_CATEGORIES.TEMPORARY_PROVIDER_ERROR, 'No Gmail acceptance ID', 502, true);
      }
      return { success: true, status: NOTIFICATION_STATES.SENT, messageId: message.id,
        providerMessageId: message.id, provider: this.name };
    }
    if (response.status === 429) {
      return this.failure(FAILURE_CATEGORIES.RATE_LIMITED, 'Gmail quota exceeded', 429);
    }
    if (response.status >= 500 || response.status === 408 || response.status < 400) {
      return this.failure(FAILURE_CATEGORIES.TEMPORARY_PROVIDER_ERROR, 'Unconfirmed Gmail submission', response.status, true);
    }
    return this.failure(FAILURE_CATEGORIES.PROVIDER_REJECTED, 'Gmail rejected submission', response.status);
  }
}

module.exports = { GmailProvider, buildRawMessage, GMAIL_SEND_URL };
