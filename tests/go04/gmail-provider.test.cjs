/**
 * GO 04 tests — Gmail API provider (mocked transport only).
 * Proves: disabled by default (no network call), test-recipient allowlist,
 * SENT only on a confirmed Gmail message id, 429/401 classification.
 */
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

process.env.NODE_ENV = 'test';
process.env.GOOGLE_GMAIL_SUPPRESSED_RECIPIENTS = '';
process.env.GOOGLE_MODE = 'sandbox';

const { GmailProvider } = require('../../server/src/services/google/gmailProvider');
const { FAILURE_CATEGORIES, NOTIFICATION_STATES } = require('../../server/src/services/notification/NotificationProvider');

function fakeConfig(overrides = {}) {
  return {
    gmail: {
      enabled: false,
      testRecipients: ['tester@example.com'],
      allowlistOnly: false, // legacy switch cannot bypass recipient checks
      ...overrides
    }
  };
}

function providerWith(configOverrides, fetchImpl) {
  return new GmailProvider({
    fetchImpl,
    token: 'sandbox-test-token',
    configReader: () => fakeConfig(configOverrides)
  });
}

test('disabled by default: no network call, PROVIDER_DISABLED', async () => {
  let calls = 0;
  const provider = providerWith({}, async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; });
  assert.equal(provider.isConfigured(), false);
  const result = await provider.sendEmail({ reference: 'test-1', to: 'tester@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' });
  assert.equal(result.success, false);
  assert.equal(result.failureCategory, FAILURE_CATEGORIES.PROVIDER_DISABLED);
  assert.equal(calls, 0, 'no network call may happen while disabled');
});

test('configured but recipient outside the allowlist is refused without a network call', async () => {
  let calls = 0;
  const provider = providerWith(
    { enabled: true },
    async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }
  );
  assert.equal(provider.isConfigured(), true);
  const result = await provider.sendEmail({ reference: 'test-1', to: 'real-customer@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' });
  assert.equal(result.success, false);
  assert.equal(result.failureCategory, FAILURE_CATEGORIES.INVALID_RECIPIENT);
  assert.equal(calls, 0);
});

test('allowlisted recipient + confirmed Gmail message id => SENT', async () => {
  const fetchImpl = async (url) => {
    assert.equal(String(url), 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    return { ok: true, status: 200, json: async () => ({ id: 'gmail-msg-123' }) };
  };
  const provider = providerWith(
    { enabled: true },
    fetchImpl
  );
  const result = await provider.sendEmail({ reference: 'test-1', to: 'tester@example.com', subject: 'Order confirmed', text: 'thanks', html: '<p>thanks</p>' });
  assert.equal(result.success, true);
  assert.equal(result.status, NOTIFICATION_STATES.SENT);
  assert.equal(result.providerMessageId, 'gmail-msg-123');
});

test('Gmail 200 without a message id is NOT reported as sent', async () => {
  const fetchImpl = async (url) => {
    assert.equal(String(url), 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const provider = providerWith(
    { enabled: true },
    fetchImpl
  );
  const result = await provider.sendEmail({ reference: 'test-1', to: 'tester@example.com', subject: 'Hi', text: 'hello', html: '<p>hello</p>' });
  assert.equal(result.success, false);
  assert.equal(result.failureCategory, FAILURE_CATEGORIES.TEMPORARY_PROVIDER_ERROR);
});

test('HTTP 429 maps to RATE_LIMITED (retryable); 401 maps to PROVIDER_REJECTED', async () => {
  const tokenFetch = async (url) => {
    assert.equal(String(url), 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    return { ok: false, status: 429, json: async () => ({}) };
  };
  const p429 = providerWith({ enabled: true }, tokenFetch);
  const r429 = await p429.sendEmail({ reference: 'test-1', to: 'tester@example.com', subject: 'Hi', text: 'x', html: '<p>x</p>' });
  assert.equal(r429.failureCategory, FAILURE_CATEGORIES.RATE_LIMITED);

  const authFetch = async (url) => {
    assert.equal(String(url), 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    return { ok: false, status: 401, json: async () => ({}) };
  };
  const p401 = providerWith({ enabled: true }, authFetch);
  const r401 = await p401.sendEmail({ reference: 'test-1', to: 'tester@example.com', subject: 'Hi', text: 'x', html: '<p>x</p>' });
  assert.equal(r401.failureCategory, FAILURE_CATEGORIES.PROVIDER_REJECTED);
});

test('clinical content is refused before any network call', async () => {
  let calls = 0;
  const provider = providerWith(
    { enabled: true },
    async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; }
  );
  const result = await provider.sendEmail({
    reference: 'test-1', to: 'tester@example.com', subject: 'Rx', text: 'rx', html: '<p>rx</p>',
    metadata: { containsClinicalContent: true }
  });
  assert.equal(result.success, false);
  assert.equal(calls, 0);
});
