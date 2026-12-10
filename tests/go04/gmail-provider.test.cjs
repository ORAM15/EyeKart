/**
 * GO 04 tests — Gmail API provider (mocked transport only).
 * Proves: disabled by default (no network call), test-recipient allowlist,
 * SENT only on a confirmed Gmail message id, 429/401 classification.
 */
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { GmailProvider } = require('../../server/src/services/google/gmailProvider');
const { FAILURE_CATEGORIES, NOTIFICATION_STATES } = require('../../server/src/services/notification/NotificationProvider');

function fakeConfig(overrides = {}) {
  return {
    gmail: {
      enabled: false,
      clientId: '',
      hasClientSecret: false,
      hasRefreshToken: false,
      senderEmail: 'spexlens1@gmail.com',
      replyTo: 'spexlens1@gmail.com',
      testRecipients: ['tester@example.com'],
      allowlistOnly: true,
      ...overrides
    }
  };
}

function providerWith(configOverrides, fetchImpl) {
  return new GmailProvider({
    fetchImpl,
    configReader: () => fakeConfig(configOverrides)
  });
}

test('disabled by default: no network call, PROVIDER_DISABLED', async () => {
  let calls = 0;
  const provider = providerWith({}, async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; });
  assert.equal(provider.isConfigured(), false);
  const result = await provider.sendEmail({ to: 'tester@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' });
  assert.equal(result.success, false);
  assert.equal(result.failureCategory, FAILURE_CATEGORIES.PROVIDER_DISABLED);
  assert.equal(calls, 0, 'no network call may happen while disabled');
});

test('configured but recipient outside the allowlist is refused without a network call', async () => {
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'test-refresh';
  let calls = 0;
  const provider = providerWith(
    { enabled: true, clientId: 'cid', hasClientSecret: true, hasRefreshToken: true },
    async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }
  );
  assert.equal(provider.isConfigured(), true);
  const result = await provider.sendEmail({ to: 'real-customer@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' });
  assert.equal(result.success, false);
  assert.equal(result.failureCategory, FAILURE_CATEGORIES.INVALID_RECIPIENT);
  assert.equal(calls, 0);
});

test('allowlisted recipient + confirmed Gmail message id => SENT', async () => {
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'test-refresh';
  const fetchImpl = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'at-123', expires_in: 3600 }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 'gmail-msg-123' }) };
  };
  const provider = providerWith(
    { enabled: true, clientId: 'cid', hasClientSecret: true, hasRefreshToken: true },
    fetchImpl
  );
  const result = await provider.sendEmail({ to: 'tester@example.com', subject: 'Order confirmed', text: 'thanks', html: '<p>thanks</p>' });
  assert.equal(result.success, true);
  assert.equal(result.status, NOTIFICATION_STATES.SENT);
  assert.equal(result.providerMessageId, 'gmail-msg-123');
});

test('Gmail 200 without a message id is NOT reported as sent', async () => {
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'test-refresh';
  const fetchImpl = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'at-123', expires_in: 3600 }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const provider = providerWith(
    { enabled: true, clientId: 'cid', hasClientSecret: true, hasRefreshToken: true },
    fetchImpl
  );
  const result = await provider.sendEmail({ to: 'tester@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' });
  assert.equal(result.success, false);
  assert.equal(result.failureCategory, FAILURE_CATEGORIES.TEMPORARY_PROVIDER_ERROR);
});

test('HTTP 429 maps to RATE_LIMITED (retryable); 401 maps to PROVIDER_REJECTED', async () => {
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'test-refresh';
  const tokenFetch = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'at-123', expires_in: 3600 }) };
    }
    return { ok: false, status: 429, json: async () => ({}) };
  };
  const p429 = providerWith({ enabled: true, clientId: 'cid', hasClientSecret: true, hasRefreshToken: true }, tokenFetch);
  const r429 = await p429.sendEmail({ to: 'tester@example.com', subject: 'Hi', text: 'x', html: '<p>x</p>' });
  assert.equal(r429.failureCategory, FAILURE_CATEGORIES.RATE_LIMITED);

  const authFetch = async (url) => {
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'at-123', expires_in: 3600 }) };
    }
    return { ok: false, status: 401, json: async () => ({}) };
  };
  const p401 = providerWith({ enabled: true, clientId: 'cid', hasClientSecret: true, hasRefreshToken: true }, authFetch);
  const r401 = await p401.sendEmail({ to: 'tester@example.com', subject: 'Hi', text: 'x', html: '<p>x</p>' });
  assert.equal(r401.failureCategory, FAILURE_CATEGORIES.PROVIDER_REJECTED);
});

test('clinical content is refused before any network call', async () => {
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'test-refresh';
  let calls = 0;
  const provider = providerWith(
    { enabled: true, clientId: 'cid', hasClientSecret: true, hasRefreshToken: true },
    async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }
  );
  const result = await provider.sendEmail({
    to: 'tester@example.com', subject: 'Rx', text: 'rx', html: '<p>rx</p>',
    metadata: { containsClinicalContent: true }
  });
  assert.equal(result.success, false);
  assert.equal(calls, 0);
});
