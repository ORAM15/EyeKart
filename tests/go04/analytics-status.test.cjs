/**
 * GO 04 tests — GA4 privacy allowlist + integration status computation.
 * Proves: forbidden analytics parameters drop the event (never silently
 * sanitized), unknown events are refused, and no service ever reports
 * CONNECTED from configuration alone.
 */
'use strict';

const assert = require('node:assert/strict');
const { test, beforeEach, afterEach } = require('node:test');

const { buildGa4Event, sendGa4Event } = require('../../server/src/services/google/docsAnalyticsService');
const { readGoogleConfig, serviceStatus } = require('../../server/src/config/google');
const { getIntegrationStatuses } = require('../../server/src/services/google/integrationStatusService');

const SAVED_ENV = {};
const GO04_KEYS = [
  'GOOGLE_SIGN_IN_ENABLED', 'GOOGLE_CLIENT_ID', 'GOOGLE_GMAIL_ENABLED',
  'GOOGLE_GMAIL_CLIENT_ID', 'GOOGLE_GMAIL_CLIENT_SECRET', 'GOOGLE_GMAIL_REFRESH_TOKEN',
  'GOOGLE_DRIVE_ENABLED', 'GOOGLE_DRIVE_CLIENT_ID', 'GOOGLE_DRIVE_CLIENT_SECRET',
  'GOOGLE_DRIVE_REFRESH_TOKEN', 'GOOGLE_SHEETS_ENABLED', 'GOOGLE_SHEETS_SPREADSHEET_ID',
  'GOOGLE_CALENDAR_ENABLED', 'GOOGLE_CALENDAR_ID', 'GA4_ENABLED',
  'GA4_MEASUREMENT_ID', 'GA4_API_SECRET', 'GOOGLE_SEARCH_CONSOLE_ENABLED'
];

beforeEach(() => {
  for (const key of GO04_KEYS) { SAVED_ENV[key] = process.env[key]; delete process.env[key]; }
});

afterEach(() => {
  for (const key of GO04_KEYS) {
    if (SAVED_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = SAVED_ENV[key];
  }
});

// --- GA4 ---

test('allowlisted GA4 events build a clean Measurement Protocol payload', () => {
  const result = buildGa4Event({
    name: 'item_added_to_bag', params: { sku: 'EK-902', quantity: 1 },
    clientId: 'anon-client-1', environment: 'development'
  });
  assert.equal(result.ok, true);
  assert.equal(result.payload.events[0].name, 'item_added_to_bag');
  assert.equal(result.payload.events[0].params.sku, 'EK-902');
  assert.equal(result.payload.events[0].params.environment, 'development');
});

test('GA4 drops (never sends) events carrying forbidden parameters', () => {
  const withEmail = buildGa4Event({ name: 'product_viewed', params: { sku: 'EK-902', email: 'a@b.com' }, clientId: 'anon-1' });
  assert.equal(withEmail.ok, false);
  const withRx = buildGa4Event({ name: 'product_viewed', params: { sku: 'EK-902', prescription: 'OD -2.00' }, clientId: 'anon-1' });
  assert.equal(withRx.ok, false);
  const withFace = buildGa4Event({ name: 'vto_opened', params: { sku: 'EK-902', facial_landmarks: [1, 2, 3] }, clientId: 'anon-1' });
  assert.equal(withFace.ok, false);
  const withToken = buildGa4Event({ name: 'checkout_initiated', params: { item_count: 2, token: 'abc' }, clientId: 'anon-1' });
  assert.equal(withToken.ok, false);
});

test('unknown GA4 event names are refused', () => {
  const result = buildGa4Event({ name: 'camera_frame_captured', params: {}, clientId: 'anon-1' });
  assert.equal(result.ok, false);
});

test('GA4 never touches the network while disabled', async () => {
  const result = await sendGa4Event({
    event: { payload: { client_id: 'anon-1', events: [] } },
    fetchImpl: async () => { throw new Error('must not be called'); }
  });
  assert.equal(result.success, false);
  assert.equal(result.code, 'DISABLED');
});

// --- Status computation ---

test('all services are DISABLED / NOT_CONFIGURED with empty env (fail-closed default)', () => {
  const statuses = getIntegrationStatuses();
  assert.equal(statuses.length, 8);
  for (const entry of statuses) {
    assert.ok(['DISABLED', 'NOT_CONFIGURED'].includes(entry.state), `${entry.service} was ${entry.state}`);
    assert.equal(entry.lastSuccessfulSync, null);
    assert.equal('clientId' in entry, false, 'no identifiers leak into status output');
  }
  const gmail = statuses.find((s) => s.service === 'gmail');
  assert.equal(gmail.state, 'DISABLED');
  assert.equal(gmail.requiresOwnerAction, false, 'a switched-off service needs no owner action until enabled');
});

test('enabled Gmail without credentials is CONFIGURATION_INCOMPLETE, never CONNECTED', () => {
  process.env.GOOGLE_GMAIL_ENABLED = 'true';
  const cfg = readGoogleConfig();
  assert.equal(serviceStatus('gmail', cfg).state, 'CONFIGURATION_INCOMPLETE');
});

test('enabled Gmail with credentials is AUTHORIZATION_REQUIRED until a real call succeeds', () => {
  process.env.GOOGLE_GMAIL_ENABLED = 'true';
  process.env.GOOGLE_GMAIL_CLIENT_ID = 'cid';
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'secret';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'refresh';
  const cfg = readGoogleConfig();
  assert.equal(serviceStatus('gmail', cfg).state, 'AUTHORIZATION_REQUIRED');
  const statuses = getIntegrationStatuses();
  const gmail = statuses.find((s) => s.service === 'gmail');
  assert.equal(gmail.state, 'AUTHORIZATION_REQUIRED');
  // Only a recorded successful provider call flips it to CONNECTED.
  const connected = getIntegrationStatuses({ probes: { gmail: { lastSuccessAt: new Date().toISOString() } } });
  assert.equal(connected.find((s) => s.service === 'gmail').state, 'CONNECTED');
  const failed = getIntegrationStatuses({ probes: { gmail: { lastError: 'HTTP 401' } } });
  assert.equal(failed.find((s) => s.service === 'gmail').state, 'CONNECTION_FAILED');
});

test('Search Console stays DISABLED even when its flag is set (inactive until GO 08)', () => {
  process.env.GOOGLE_SEARCH_CONSOLE_ENABLED = 'true';
  const cfg = readGoogleConfig();
  assert.equal(serviceStatus('search_console', cfg).state, 'DISABLED');
  const entry = getIntegrationStatuses().find((s) => s.service === 'search_console');
  assert.equal(entry.state, 'DISABLED');
});

test('status output never contains a secret value', () => {
  process.env.GOOGLE_GMAIL_ENABLED = 'true';
  process.env.GOOGLE_GMAIL_CLIENT_ID = 'cid';
  process.env.GOOGLE_GMAIL_CLIENT_SECRET = 'super-secret-value';
  process.env.GOOGLE_GMAIL_REFRESH_TOKEN = 'refresh-token-value';
  process.env.GA4_API_SECRET = 'ga4-secret-value';
  const text = JSON.stringify(getIntegrationStatuses());
  assert.equal(text.includes('super-secret-value'), false);
  assert.equal(text.includes('refresh-token-value'), false);
  assert.equal(text.includes('ga4-secret-value'), false);
});
