'use strict';

const crypto = require('node:crypto');
const business = require('../../config/businessAuthority');
const owner = business.customerFacing.contactEmail;
const driveFile = 'https://www.googleapis.com/auth/drive.file';
const scopes = Object.freeze({
  drive: [driveFile],
  sheets: [driveFile],
  docs: [driveFile],
  forms: [driveFile],
  calendar: [
    'https://www.googleapis.com/auth/calendar.app.created',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
  ],
  gmail: ['https://www.googleapis.com/auth/gmail.send'],
  analytics: ['https://www.googleapis.com/auth/analytics.readonly']
});

function failure(code, status = 400) {
  return Object.assign(new Error(code), { code, status, statusCode: status });
}

function configuration() {
  const {
    GOOGLE_BUSINESS_CLIENT_ID: id,
    GOOGLE_BUSINESS_CLIENT_SECRET: secret,
    GOOGLE_BUSINESS_REDIRECT_URI: redirect,
    GOOGLE_TOKEN_ENCRYPTION_KEY: key
  } = process.env;
  if (![id, secret, redirect, key].some(Boolean)) throw failure('NOT_CONFIGURED', 503);
  const uri = URL.canParse(redirect) ? new URL(redirect) : null;
  const local = uri && process.env.NODE_ENV !== 'production' && uri.protocol === 'http:'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(uri.hostname);
  if (!id || !secret || id === process.env.GOOGLE_CLIENT_ID || !uri ||
      (!local && uri.protocol !== 'https:') || uri.username || uri.password || uri.hash || uri.search ||
      uri.pathname !== '/api/admin/google/oauth/callback' || owner !== 'spexlens1@gmail.com' ||
      !key || !/^[a-zA-Z0-9+/]{43}=$/.test(key)) {
    throw failure('CONFIGURATION_INCOMPLETE', 503);
  }
  return { id, secret, redirect, key: Buffer.from(key, 'base64') };
}

function seal(config, purpose, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(Buffer.from([purpose, owner, config.id].join('|')));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function open(config, purpose, sealed) {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', config.key, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from([purpose, owner, config.id].join('|')));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString());
  } catch {
    throw failure('GOOGLE_GRANT_UNREADABLE', 503);
  }
}

// Call with a dedicated, autocommit pg client. State consumption and disabling
// a pending revocation must survive a provider failure or a process restart.
async function exclusive(client, action) {
  await client.query('SELECT pg_advisory_lock(41004, 1)');
  try {
    return await action();
  } finally {
    await client.query('SELECT pg_advisory_unlock(41004, 1)');
  }
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('base64url');
}

async function start(client, userId, services) {
  const config = configuration();
  if (!Array.isArray(services) || !services.length || services.length > Object.keys(scopes).length ||
      services.some(name => typeof name !== 'string' || !Object.hasOwn(scopes, name))) {
    throw failure('INVALID_GOOGLE_SERVICES');
  }
  const state = crypto.randomBytes(32).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const requested = [...new Set(services)];
  const scope = [...new Set(['openid', 'email', ...requested.flatMap(name => scopes[name])])];
  const challenge = seal(config, digest(state), { verifier, services: requested });
  await exclusive(client, async () => {
    if ((await readGrant(client))?.revoke_pending) throw failure('REVOCATION_PENDING', 409);
    // Only the latest administrator request may replace this singleton grant.
    await client.query('DELETE FROM google_business_consent');
    await client.query(
      "INSERT INTO google_business_consent(state_hash,admin_id,challenge,expires_at) VALUES ($1,$2,$3,now()+interval '10 minutes')",
      [digest(state), userId, challenge]
    );
  });
  const params = new URLSearchParams({
    client_id: config.id, redirect_uri: config.redirect, response_type: 'code',
    scope: scope.join(' '), state, code_challenge: digest(verifier), code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent', login_hint: owner
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
}

async function google(url, options) {
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(12000) });
    const data = await response.json().catch(() => ({}));
    return { data, ok: response.ok, status: response.status };
  } catch {
    throw failure('GOOGLE_AUTH_UNAVAILABLE', 503);
  }
}

async function exchange(config, params, services) {
  const { data, ok, status } = await google('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: config.id, client_secret: config.secret, ...params })
  });
  if (!ok && data.error === 'invalid_grant') throw failure('AUTHORIZATION_REQUIRED', 403);
  if (!ok || typeof data.access_token !== 'string' || !data.access_token ||
      !Number.isSafeInteger(data.expires_in) || data.expires_in < 1) {
    throw failure('GOOGLE_TOKEN_EXCHANGE_FAILED', status === 429 ? 429 : 503);
  }
  // Google can return a subset of the scopes checked in the consent screen.
  // Refresh responses may omit scope when it matches the original grant.
  if (params.grant_type === 'authorization_code' || data.scope !== undefined) {
    const granted = new Set(String(data.scope || '').split(' '));
    if (services.some(name => scopes[name].some(scope => !granted.has(scope)))) {
      throw failure('GOOGLE_SCOPE_DENIED', 403);
    }
  }
  return {
    access: data.access_token, refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    refreshExpires: data.refresh_token_expires_in ? Date.now() + Number(data.refresh_token_expires_in) * 1000 : null
  };
}

async function callback(client, userId, query) {
  const config = configuration();
  if (typeof query?.state !== 'string' || !/^[\w-]{43}$/.test(query.state)) throw failure('INVALID_GOOGLE_STATE');
  return exclusive(client, async () => {
    const hash = digest(query.state);
    const { rows } = await client.query(
      'DELETE FROM google_business_consent WHERE state_hash=$1 AND admin_id=$2 AND expires_at>now() RETURNING challenge',
      [hash, userId]
    );
    if (!rows.length) throw failure('INVALID_GOOGLE_STATE');
    if (query.error || typeof query.code !== 'string' || !query.code || query.code.length > 4096) {
      throw failure('GOOGLE_CONSENT_DENIED', 403);
    }
    const { verifier, services } = open(config, hash, rows[0].challenge);
    const tokens = await exchange(config, {
      grant_type: 'authorization_code', code: query.code, redirect_uri: config.redirect, code_verifier: verifier
    }, services);
    const identity = await google('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + tokens.access }
    });
    if (!identity.ok || identity.data.email !== owner || identity.data.email_verified !== true || !identity.data.sub) {
      throw failure('GOOGLE_BUSINESS_ACCOUNT_REQUIRED', 403);
    }
    if (!tokens.refresh) throw failure('GOOGLE_OFFLINE_CONSENT_REQUIRED', 403);
    const grant = seal(config, 'grant', { ...tokens, services, sub: identity.data.sub });
    const result = await client.query(
      `INSERT INTO google_business_grant(sealed_grant) VALUES ($1)
       ON CONFLICT (singleton) DO UPDATE SET sealed_grant=EXCLUDED.sealed_grant,authorized_at=now()
       WHERE NOT google_business_grant.revoke_pending RETURNING singleton`, [grant]
    );
    if (!result.rowCount) throw failure('REVOCATION_PENDING', 409);
    return { email: owner, services };
  });
}

async function readGrant(client) {
  return (await client.query('SELECT * FROM google_business_grant WHERE singleton')).rows[0];
}

async function getToken(client, service) {
  const config = configuration();
  return exclusive(client, async () => {
    const row = await readGrant(client);
    if (!row || row.revoke_pending) throw failure('AUTHORIZATION_REQUIRED', 403);
    const grant = open(config, 'grant', row.sealed_grant);
    if (!grant.services.includes(service)) throw failure('GOOGLE_SCOPE_DENIED', 403);
    if (grant.refreshExpires && grant.refreshExpires <= Date.now()) throw failure('AUTHORIZATION_REQUIRED', 403);
    if (grant.expires > Date.now() + 60000) return grant.access;
    try {
      const tokens = await exchange(config, { grant_type: 'refresh_token', refresh_token: grant.refresh }, grant.services);
      const updated = seal(config, 'grant', {
        ...grant, ...tokens, refresh: tokens.refresh || grant.refresh,
        refreshExpires: tokens.refreshExpires || grant.refreshExpires
      });
      await client.query('UPDATE google_business_grant SET sealed_grant=$1 WHERE singleton', [updated]);
      return tokens.access;
    } catch (error) {
      if (error.code === 'AUTHORIZATION_REQUIRED') await client.query('DELETE FROM google_business_grant');
      throw error;
    }
  });
}

async function revoke(client) {
  return exclusive(client, async () => {
    await client.query('DELETE FROM google_business_consent');
    const row = await readGrant(client);
    if (!row) return { revoked: false };
    await client.query('UPDATE google_business_grant SET revoke_pending=true WHERE singleton');
    const grant = open(configuration(), 'grant', row.sealed_grant);
    const result = await google('https://oauth2.googleapis.com/revoke', {
      method: 'POST', body: new URLSearchParams({ token: grant.refresh })
    }).catch(() => null);
    if (!result?.ok && result?.data?.error !== 'invalid_token') throw failure('REVOCATION_PENDING', 503);
    await client.query('DELETE FROM google_business_grant');
    return { revoked: true };
  });
}

async function status(client) {
  const empty = { configured: false, email: null, services: [], authorizedAt: null, expiresAt: null };
  try {
    const config = configuration();
    const row = await readGrant(client);
    if (!row || row.revoke_pending) {
      return { ...empty, configured: true, state: row ? 'REVOCATION_PENDING' : 'AUTHORIZATION_REQUIRED' };
    }
    const grant = open(config, 'grant', row.sealed_grant);
    if (grant.refreshExpires && grant.refreshExpires <= Date.now()) {
      return { ...empty, configured: true, state: 'AUTHORIZATION_REQUIRED' };
    }
    return {
      configured: true, state: 'AUTHORIZED', email: owner, services: grant.services,
      authorizedAt: row.authorized_at, expiresAt: new Date(grant.expires).toISOString(),
      refreshExpiresAt: grant.refreshExpires ? new Date(grant.refreshExpires).toISOString() : null
    };
  } catch (error) {
    if (!['CONFIGURATION_INCOMPLETE', 'NOT_CONFIGURED', 'GOOGLE_GRANT_UNREADABLE'].includes(error.code)) throw error;
    return { ...empty, state: error.code };
  }
}

module.exports = { start, callback, getToken, revoke, status };
