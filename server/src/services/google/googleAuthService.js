/**
 * EyeKart GO 04 — Google Identity Services (GIS) server-side verification.
 *
 * Zero new dependencies: ID-token verification is implemented with Node's
 * built-in `crypto` (RS256 against Google's published JWKS) and `fetch`.
 * This keeps the supply chain unchanged and the verification logic fully
 * testable with a mocked JWKS endpoint.
 *
 * What is verified (all of it, every time — a token that fails any check
 * is rejected, never partially trusted):
 *   1. Signature: RS256 with a key from Google's JWKS (kid match).
 *   2. Issuer: https://accounts.google.com OR accounts.google.com.
 *   3. Audience: exactly GOOGLE_CLIENT_ID (this app — tokens minted for
 *      another app are rejected).
 *   4. Expiry (exp) and issued-at sanity (iat not in the future).
 *   5. email_verified == true (unverified Google emails can never create
 *      or link an account).
 *   6. Nonce: a browser-bound nonce must match exactly and
 *      be single-use (anti-replay). Nonces live in an in-memory store with
 *      a 10-minute TTL. LIMITATION: in a multi-instance deployment a nonce
 *      issued by one instance is unknown to another — a DB-backed nonce
 *      store is the follow-up if the app ever runs multi-instance.
 *
 * Account rules (see decideGoogleLink):
 *   - Google sign-in is an ADDITION to email/password auth, never a
 *     replacement. Password accounts keep working unchanged.
 *   - A Google identity can never grant ADMIN / staff / practitioner
 *     roles. New Google accounts are always CUSTOMER; role changes happen
 *     only through the existing owner-managed staff invitation flow.
 *   - Linking requires a verified email. A Google email that already
 *     belongs to a different local account is a CONFLICT, never a silent
 *     merge — the user must sign in with the password account first and
 *     link explicitly.
 *   - Sessions are the existing DB-backed sessions (hashed tokens,
 *     revocable). Google sign-out revokes the EyeKart session; it does not
 *     (and cannot) sign the user out of Google itself.
 */
'use strict';

const crypto = require('crypto');
const { readGoogleConfig } = require('../../config/google');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const NONCE_TTL_MS = 10 * 60 * 1000;

// --- Nonce store (single-use, TTL-bound, in-memory) ---
const nonceStore = new Map(); // nonce -> expiresAtMs

function createNonce() {
  _pruneNonces();
  const nonce = crypto.randomBytes(16).toString('hex');
  nonceStore.set(nonce, Date.now() + NONCE_TTL_MS);
  return nonce;
}

function consumeNonce(nonce) {
  if (!nonce || typeof nonce !== 'string') return false;
  const expiresAt = nonceStore.get(nonce);
  if (!expiresAt) return false;
  nonceStore.delete(nonce); // single-use even if expired
  return expiresAt > Date.now();
}

function _pruneNonces(now = Date.now()) {
  for (const [nonce, expiresAt] of nonceStore) {
    if (expiresAt <= now) nonceStore.delete(nonce);
  }
}

// --- JWT helpers (no dependency on a JWT library) ---
function base64UrlDecode(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(segment.length + ((4 - (segment.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64');
}

function jwkToPem(jwk) {
  // Node can import a JWK directly (since v15.9+ for RSA via createPublicKey).
  return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}

let jwksCache = { keys: null, fetchedAt: 0 };
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;

async function fetchJwks(fetchImpl = fetch) {
  const now = Date.now();
  if (jwksCache.keys && now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS) return jwksCache.keys;
  const res = await fetchImpl(GOOGLE_JWKS_URL, { method: 'GET', signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    const err = new Error(`Google JWKS fetch failed (HTTP ${res.status}).`);
    err.code = 'GOOGLE_JWKS_UNAVAILABLE';
    throw err;
  }
  const body = await res.json();
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    const err = new Error('Google JWKS response contained no keys.');
    err.code = 'GOOGLE_JWKS_EMPTY';
    throw err;
  }
  jwksCache = { keys: body.keys, fetchedAt: now };
  return body.keys;
}

function _clearJwksCacheForTests() {
  jwksCache = { keys: null, fetchedAt: 0 };
}

/**
 * Verify a Google ID token. Returns the verified identity claims.
 * Throws an Error with `.code` on any failure (never returns partial trust).
 *
 * Options: { idToken, expectedNonce, nowMs?, fetchImpl?, jwksOverride? }
 * `jwksOverride` (test-only) supplies keys directly instead of fetching.
 */
async function verifyGoogleIdToken({ idToken, expectedNonce = null, nowMs = Date.now(), fetchImpl = fetch, jwksOverride = null }) {
  const cfg = readGoogleConfig();
  if (!cfg.signIn.enabled || !cfg.signIn.clientId) {
    const err = new Error('Google Sign-In is not configured (GOOGLE_SIGN_IN_ENABLED + GOOGLE_CLIENT_ID).');
    err.code = 'GOOGLE_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }
  if (!idToken || typeof idToken !== 'string' || idToken.length > 8192) {
    const err = new Error('A Google ID token is required.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 400;
    throw err;
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    const err = new Error('Malformed ID token.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 400;
    throw err;
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    const err = new Error('Malformed ID token encoding.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 400;
    throw err;
  }

  if (!header || !payload || header.alg !== 'RS256') {
    const err = new Error('Only RS256 is accepted.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (!header.kid) {
    const err = new Error('ID token has no key id (kid).');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }

  const keys = jwksOverride || await fetchJwks(fetchImpl);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    const err = new Error('ID token key id is not in Google\'s published keys.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureOk = verifier.verify(jwkToPem(jwk), base64UrlDecode(signatureB64));
  if (!signatureOk) {
    const err = new Error('ID token signature verification failed.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (!GOOGLE_ISSUERS.has(payload.iss)) {
    const err = new Error(`Unexpected ID token issuer: '${payload.iss}'.`);
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (payload.aud !== cfg.signIn.clientId || (payload.azp !== undefined && payload.azp !== cfg.signIn.clientId)) {
    const err = new Error('ID token audience does not match this application.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (!Number.isSafeInteger(payload.exp) || payload.exp <= nowSec) {
    const err = new Error('ID token is expired.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (!Number.isSafeInteger(payload.iat) || payload.iat > nowSec + 300) {
    const err = new Error('ID token was issued in the future.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (typeof payload.sub !== 'string' || !/^[!-~]{1,255}$/.test(payload.sub)) {
    const err = new Error('ID token has no subject (sub).');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (typeof payload.email !== 'string' || payload.email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(payload.email)) {
    const err = new Error('ID token has no email claim.');
    err.code = 'INVALID_ID_TOKEN';
    err.statusCode = 401;
    throw err;
  }
  if (payload.email_verified !== true) {
    const err = new Error('Google email is not verified. Only verified Google emails can sign in or link.');
    err.code = 'GOOGLE_EMAIL_UNVERIFIED';
    err.statusCode = 403;
    throw err;
  }
  if (!expectedNonce || !payload.nonce || payload.nonce !== expectedNonce || !consumeNonce(expectedNonce)) {
    const err = new Error('ID token nonce mismatch or replay.');
    err.code = 'INVALID_NONCE';
    err.statusCode = 401;
    throw err;
  }

  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: true,
    fullName: typeof payload.name === 'string' ? payload.name.trim() : '',
    issuer: payload.iss,
    audience: payload.aud,
    expiresAt: new Date(payload.exp * 1000)
  };
}

/**
 * Pure account-linking decision. No DB access here — the route supplies the
 * three lookups (by google_sub, by email, current session user) and this
 * function returns exactly one action, so the rule is testable in isolation.
 *
 * Inputs: { userByGoogleSub, userByEmail, currentUserId, googleSub, googleEmail }
 *   userByGoogleSub: local user whose google_sub matches (or null)
 *   userByEmail:     local user whose email matches the verified Google email (or null)
 *   currentUserId:   signed-in user id for an explicit link flow (or null for sign-in)
 */
function decideGoogleLink({ userByGoogleSub, userByEmail, currentUserId, googleSub, googleEmail }) {
  const email = String(googleEmail || '').trim().toLowerCase();

  // Explicit link flow (user is already signed in and linking Google).
  if (currentUserId) {
    if (userByGoogleSub && userByGoogleSub.id !== currentUserId) {
      return { action: 'conflict_sub_linked_elsewhere', reason: 'This Google account is already linked to a different Spexlens account.' };
    }
    if (userByEmail && userByEmail.id !== currentUserId) {
      return { action: 'conflict_email_belongs_to_other', reason: 'The verified Google email belongs to a different Spexlens account. Sign in to that account first, or use a different Google account.' };
    }
    if (userByGoogleSub && userByGoogleSub.id === currentUserId) {
      return { action: 'already_linked', reason: 'This Google account is already linked to your account.' };
    }
    if (!userByEmail || !userByEmail.is_active || userByEmail.role !== 'CUSTOMER' || userByEmail.google_sub) {
      return { action: 'conflict_email', reason: 'Use the same email as your active customer account. Disconnect an existing link before adding another.' };
    }
    return { action: 'link', reason: 'Link this Google identity to the signed-in account.', googleSub, email };
  }

  // Sign-in flow.
  if (userByGoogleSub) {
    if (!userByGoogleSub.is_active) {
      return { action: 'account_deactivated', reason: 'The linked account is deactivated.' };
    }
    if (userByGoogleSub.role !== 'CUSTOMER' || userByEmail?.id !== userByGoogleSub.id) {
      return { action: 'identity_conflict', reason: 'Google sign-in requires a matching customer account.' };
    }
    return { action: 'login', user: userByGoogleSub, reason: 'Google identity already linked — sign in as the linked account.' };
  }
  if (userByEmail) {
    if (!userByEmail.is_active) {
      return { action: 'account_deactivated', reason: 'The account with this email is deactivated.' };
    }
    return { action: 'explicit_link_required', reason: 'Sign in with your password on the account page and connect Google first.' };
  }
  return { action: 'create', reason: 'No account for this verified Google email — create a new CUSTOMER account.', googleSub, email };
}

module.exports = {
  GOOGLE_JWKS_URL,
  NONCE_TTL_MS,
  createNonce,
  consumeNonce,
  verifyGoogleIdToken,
  decideGoogleLink,
  _pruneNonces,
  _clearJwksCacheForTests
};
