/**
 * GO 04 tests — Google Sign-In: ID-token verification, nonce anti-replay,
 * and account-linking decisions. No network: the JWKS is
 * generated locally and injected via jwksOverride; decisions are pure.
 */
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const crypto = require('node:crypto');

process.env.GOOGLE_SIGN_IN_ENABLED = 'true';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

const {
  createNonce,
  consumeNonce,
  verifyGoogleIdToken,
  decideGoogleLink
} = require('../../server/src/services/google/googleAuthService');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
jwk.kid = 'test-kid-1';
jwk.alg = 'RS256';
jwk.use = 'sig';

function base64url(input) {
  return Buffer.from(input).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signIdToken(overrides = {}, headerOverrides = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT', ...headerOverrides };
  const payload = {
    iss: 'https://accounts.google.com',
    aud: 'test-client-id.apps.googleusercontent.com',
    sub: 'google-sub-123',
    email: 'customer@example.com',
    email_verified: true,
    name: 'Test Customer',
    iat: nowSec - 60,
    exp: nowSec + 3600,
    ...overrides
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
  return `${signingInput}.${base64url(signature)}`;
}

const JWKS = [jwk];

test('valid token verifies and returns the identity', async () => {
  const nonce = createNonce();
  const identity = await verifyGoogleIdToken({ idToken: signIdToken({ nonce }), expectedNonce: nonce, jwksOverride: JWKS });
  assert.equal(identity.sub, 'google-sub-123');
  assert.equal(identity.email, 'customer@example.com');
  assert.equal(identity.emailVerified, true);
});

test('wrong audience is rejected', async () => {
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: signIdToken({ aud: 'other-app.apps.googleusercontent.com' }), jwksOverride: JWKS }),
    (err) => err.code === 'INVALID_ID_TOKEN'
  );
});

test('wrong issuer is rejected', async () => {
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: signIdToken({ iss: 'https://evil.example.com' }), jwksOverride: JWKS }),
    (err) => err.code === 'INVALID_ID_TOKEN'
  );
});

test('expired token is rejected', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: signIdToken({ exp: nowSec - 10 }), jwksOverride: JWKS }),
    (err) => err.code === 'INVALID_ID_TOKEN'
  );
});

test('tampered payload fails signature verification', async () => {
  const token = signIdToken();
  const parts = token.split('.');
  const tamperedPayload = base64url(JSON.stringify({
    iss: 'https://accounts.google.com',
    aud: 'test-client-id.apps.googleusercontent.com',
    sub: 'google-sub-ATTACKER',
    email: 'attacker@example.com',
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 3600
  }));
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: `${parts[0]}.${tamperedPayload}.${parts[2]}`, jwksOverride: JWKS }),
    (err) => err.code === 'INVALID_ID_TOKEN'
  );
});

test('unverified Google email can never sign in', async () => {
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: signIdToken({ email_verified: false }), jwksOverride: JWKS }),
    (err) => err.code === 'GOOGLE_EMAIL_UNVERIFIED'
  );
});

test('nonce must match and is single-use (anti-replay)', async () => {
  const nonce = createNonce();
  const identity = await verifyGoogleIdToken({
    idToken: signIdToken({ nonce }), expectedNonce: nonce, jwksOverride: JWKS
  });
  assert.equal(identity.sub, 'google-sub-123');
  // Same token + same nonce again must fail: the nonce was consumed.
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: signIdToken({ nonce }), expectedNonce: nonce, jwksOverride: JWKS }),
    (err) => err.code === 'INVALID_NONCE'
  );
});

test('token without the expected nonce is rejected', async () => {
  const nonce = createNonce();
  await assert.rejects(
    () => verifyGoogleIdToken({ idToken: signIdToken({ nonce: 'different-nonce' }), expectedNonce: nonce, jwksOverride: JWKS }),
    (err) => err.code === 'INVALID_NONCE'
  );
  // The issued nonce was not consumed by the failed attempt's mismatch path
  // (payload nonce differed), so it remains usable exactly once.
  assert.equal(consumeNonce(nonce), true);
  assert.equal(consumeNonce(nonce), false);
});

test('verification fails closed when Google Sign-In is not configured', async () => {
  const savedEnabled = process.env.GOOGLE_SIGN_IN_ENABLED;
  const savedClient = process.env.GOOGLE_CLIENT_ID;
  process.env.GOOGLE_SIGN_IN_ENABLED = 'false';
  process.env.GOOGLE_CLIENT_ID = '';
  try {
    await assert.rejects(
      () => verifyGoogleIdToken({ idToken: signIdToken(), jwksOverride: JWKS }),
      (err) => err.code === 'GOOGLE_NOT_CONFIGURED'
    );
  } finally {
    process.env.GOOGLE_SIGN_IN_ENABLED = savedEnabled;
    process.env.GOOGLE_CLIENT_ID = savedClient;
  }
});

// --- Account-linking decisions (pure function) ---

test('sign-in with a linked Google identity logs in as that account', () => {
  const user = { id: 'u1', role: 'CUSTOMER', is_active: true };
  const d = decideGoogleLink({ userByGoogleSub: user, userByEmail: user, currentUserId: null, googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'login');
});

test('verified email matching a password account requires explicit linking', () => {
  const user = { id: 'u1', role: 'CUSTOMER', is_active: true };
  const d = decideGoogleLink({ userByGoogleSub: null, userByEmail: user, currentUserId: null, googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'explicit_link_required');
});

test('unknown verified email creates a CUSTOMER account (never staff/admin)', () => {
  const d = decideGoogleLink({ userByGoogleSub: null, userByEmail: null, currentUserId: null, googleSub: 's1', googleEmail: 'new@example.com' });
  assert.equal(d.action, 'create');
});

test('Google identity linked elsewhere is a conflict, never a silent merge', () => {
  const other = { id: 'u2', is_active: true };
  const d = decideGoogleLink({ userByGoogleSub: other, userByEmail: null, currentUserId: 'u1', googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'conflict_sub_linked_elsewhere');
});

test('Google email belonging to another account is a conflict in link flow', () => {
  const other = { id: 'u2', is_active: true };
  const d = decideGoogleLink({ userByGoogleSub: null, userByEmail: other, currentUserId: 'u1', googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'conflict_email_belongs_to_other');
});

test('deactivated accounts can never sign in via Google', () => {
  const user = { id: 'u1', is_active: false };
  const d = decideGoogleLink({ userByGoogleSub: user, userByEmail: user, currentUserId: null, googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'account_deactivated');
});

test('a valid token without a browser challenge cannot sign in', async () => {
  await assert.rejects(verifyGoogleIdToken({ idToken: signIdToken(), jwksOverride: JWKS }), { code: 'INVALID_NONCE' });
});

test('a privileged role cannot authenticate even if already linked', () => {
  for (const role of ['ADMIN', 'STAFF', 'PRACTITIONER']) {
    const user = { id: 'u1', role, is_active: true };
    assert.equal(decideGoogleLink({ userByGoogleSub: user, userByEmail: user }).action, 'identity_conflict');
  }
});

test('linking requires the same active customer email and cannot replace another identity', () => {
  const active = { id: 'u1', is_active: true, role: 'CUSTOMER' };
  const link = userByEmail => decideGoogleLink({ currentUserId: 'u1', userByEmail }).action;
  assert.equal(link(active), 'link');
  for (const invalid of [null, { ...active, is_active: false }, { ...active, google_sub: 'another' }, { ...active, role: 'ADMIN' }]) {
    assert.equal(link(invalid), 'conflict_email');
  }
});

const database = process.env.GO04_TEST_DATABASE_URL;
test('Mock GIS with real sessions: nonce binding, register, set password, unlink, explicit link and revocation', {
  skip: !database && 'Set GO04_TEST_DATABASE_URL for isolated PostgreSQL tests'
}, async t => {
  const url = new URL(database);
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/\w+_test$/);
  assert.equal(url.search, '');
  const schema = 'go04_identity_' + crypto.randomBytes(10).toString('hex');
  url.searchParams.set('options', '-c search_path=' + schema);
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: url.toString(), DB_SSL: 'false',
    GOOGLE_SIGN_IN_ALLOWED_ORIGINS: 'http://localhost', AUTH_RATE_LIMIT_MAX: '100'
  });
  const db = require('../../server/src/db/pool');
  const app = require('../../server/node_modules/fastify')();
  const { runMigrations } = require('../../server/src/db/schema');
  await db.query('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await app.close();
    await db.query('DROP SCHEMA ' + schema + ' CASCADE');
    await db.closePool();
  });
  assert.equal((await db.query('SELECT current_schema() AS sc')).rows[0].sc, schema);
  await runMigrations();
  await db.query("INSERT INTO roles(name,description) VALUES ('CUSTOMER','Test customer')");
  app.register(require('../../server/node_modules/@fastify/cookie'), { secret: crypto.randomBytes(32).toString('hex') });
  app.addHook('preHandler', require('../../server/src/middleware/auth').authenticate);
  app.register(require('../../server/src/routes/google'));
  t.mock.method(global, 'fetch', async uri => {
    assert.equal(uri, 'https://www.googleapis.com/oauth2/v3/certs');
    return Response.json({ keys: JWKS });
  });
  const request = (path, cookies, payload, origin = 'http://localhost') => app.inject({
    url: '/api/auth/google' + path, method: payload ? 'POST' : 'GET',
    headers: { host: 'localhost', origin }, payload, cookies
  });
  const challenge = async (cookies = {}, purpose = '') => {
    const response = await request('/nonce' + purpose, cookies);
    assert.equal(response.statusCode, 200);
    const nonce = response.json().nonce;
    const cookie = response.cookies.find(c => c.name === 'gis_challenge');
    assert.equal(cookie.httpOnly, true);
    return { cookies: { ...cookies, gis_challenge: cookie.value }, idToken: signIdToken({ nonce }) };
  };
  assert.equal((await request('/nonce', {}, null, 'https://untrusted.invalid')).statusCode, 503);
  const login = await challenge();
  const token = { idToken: login.idToken };
  assert.equal((await request('', {}, token)).statusCode, 401);
  const registered = await request('', login.cookies, token);
  assert.equal(registered.statusCode, 200);
  assert.equal(registered.json().user.role, 'CUSTOMER');
  const sessionCookie = registered.cookies.find(c => c.name === 'eyekart_session');
  assert.equal(sessionCookie.httpOnly, true);
  assert.equal(registered.body.includes(sessionCookie.value), false);
  const session = { eyekart_session: sessionCookie.value };
  assert.equal((await request('', login.cookies, token)).statusCode, 401);
  assert.equal((await request('/status', session)).json().needsPassword, true);
  const password = crypto.randomBytes(18).toString('hex');
  const wrongPurpose = await challenge(session);
  const set = proof => request('/password', proof.cookies, { idToken: proof.idToken, newPassword: password });
  assert.equal((await set(wrongPurpose)).statusCode, 401);
  assert.equal((await set(await challenge(session, '?purpose=password'))).statusCode, 200);
  assert.equal((await set(await challenge(session, '?purpose=password'))).statusCode, 409);
  assert.equal((await request('/unlink', session, { currentPassword: 'wrong' })).statusCode, 403);
  assert.equal((await request('/unlink', session, { currentPassword: password })).statusCode, 200);
  const retry = await challenge();
  assert.equal((await request('', retry.cookies, { idToken: retry.idToken })).statusCode, 409);
  const link = await challenge(session);
  assert.equal((await request('/link', link.cookies, { currentPassword: password, idToken: link.idToken })).statusCode, 200);
  const second = await challenge();
  assert.equal((await request('', second.cookies, { idToken: second.idToken })).statusCode, 200);
  assert.equal((await request('/revoke', session, {})).statusCode, 200);
  assert.equal((await request('/status', session)).json().signedIn, false);
  assert.equal((await db.query('SELECT id FROM sessions WHERE NOT is_revoked')).rowCount, 0);
});
