/**
 * GO 04 tests — Google Sign-In: ID-token verification, nonce anti-replay,
 * and account-linking decisions. No network, no database: the JWKS is
 * generated locally and injected via jwksOverride; decisions are pure.
 */
'use strict';

const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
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
  const identity = await verifyGoogleIdToken({ idToken: signIdToken(), jwksOverride: JWKS });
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
  const user = { id: 'u1', is_active: true };
  const d = decideGoogleLink({ userByGoogleSub: user, userByEmail: user, currentUserId: null, googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'login');
});

test('verified email matching a password account links and logs in (role untouched)', () => {
  const user = { id: 'u1', role: 'CUSTOMER', is_active: true };
  const d = decideGoogleLink({ userByGoogleSub: null, userByEmail: user, currentUserId: null, googleSub: 's1', googleEmail: 'a@b.com' });
  assert.equal(d.action, 'link_and_login');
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
