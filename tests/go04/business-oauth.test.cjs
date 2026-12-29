'use strict';

const { randomUUID, createHash, randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Client } = require('../../server/node_modules/pg');
const oauth = require('../../server/src/services/google/businessOAuth');

const connectionString = process.env.GO04_TEST_DATABASE_URL;
const admin = randomUUID();
const businessEmail = 'spexlens1@gmail.com';

function configure() {
  process.env.GOOGLE_BUSINESS_CLIENT_ID = 'private-client.apps.googleusercontent.com';
  process.env.GOOGLE_BUSINESS_CLIENT_SECRET = randomBytes(24).toString('base64url');
  process.env.GOOGLE_BUSINESS_REDIRECT_URI = 'https://example.test/api/admin/google/oauth/callback';
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
}

test('OAuth refuses unsafe callbacks, GIS client reuse and unrecognized services before any network or DB call', async () => {
  configure();
  process.env.GOOGLE_BUSINESS_REDIRECT_URI = 'http://example.test/api/admin/google/oauth/callback';
  await assert.rejects(oauth.start(null, admin, ['gmail']), { code: 'CONFIGURATION_INCOMPLETE' });
  configure();
  process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  await assert.rejects(oauth.start(null, admin, ['drive']), { code: 'CONFIGURATION_INCOMPLETE' });
  delete process.env.GOOGLE_CLIENT_ID;
  for (const service of ['sheets','docs','forms','analytics','calendar']) {
    await assert.rejects(oauth.start(null,admin,[service]),{code:'INVALID_GOOGLE_SERVICES'});
  }
  await assert.rejects(oauth.start(null, admin, ['__proto__']), { code: 'INVALID_GOOGLE_SERVICES' });
});

test('isolated PostgreSQL OAuth state, encrypted refresh, concurrent use, denied identity, revocation and replay', {
  skip: !connectionString, timeout: 30000
}, async t => {
  const url = new URL(connectionString);
  assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && /test/i.test(url.pathname));
  const schema = 'oauth_' + randomBytes(8).toString('hex');
  const client = new Client({ connectionString });
  const second = new Client({ connectionString });
  await client.connect();
  await second.connect();
  t.after(async () => {
    await second.end();
    try {
      await client.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    } finally {
      await client.end();
    }
  });
  await client.query('CREATE SCHEMA ' + schema);
  for (const db of [client, second]) await db.query('SET search_path TO ' + schema);
  await client.query('CREATE TABLE users(id uuid primary key)');
  await client.query('INSERT INTO users VALUES ($1)', [admin]);
  const sql = readFileSync(join(__dirname, '../../server/src/db/googleOAuth.sql'), 'utf8');
  await client.query(sql);
  await client.query(sql);
  configure();

  const refresh = randomBytes(32).toString('base64url');
  let email = 'other@example.test';
  let scope;
  let badScope = false;
  let refreshCount = 0;
  let challenge;
  let revoked = false;
  let offline = false;
  let codeChecks = 0;
  const response = (value, status = 200) => new Response(JSON.stringify(value), { status });
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    const form = options.body;
    if (endpoint === 'https://openidconnect.googleapis.com/v1/userinfo') {
      assert.equal(options.headers.Authorization, 'Bearer temporary-access');
      return response({ email, email_verified: true, sub: 'synthetic-google-sub' });
    }
    if (endpoint === 'https://oauth2.googleapis.com/revoke') {
      assert.equal(form.get('token'), refresh);
      if (offline) throw new Error('ignored upstream exception ' + refresh);
      return response({});
    }
    assert.equal(endpoint, 'https://oauth2.googleapis.com/token');
    if (form.get('grant_type') === 'authorization_code') {
      assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), challenge);
      codeChecks++;
      return response({
        access_token: 'temporary-access', refresh_token: refresh, expires_in: 1,
        scope: badScope ? 'openid email' : scope
      });
    }
    assert.equal(form.get('refresh_token'), refresh);
    if (revoked) return response({ error: 'invalid_grant' }, 400);
    refreshCount++;
    return response({ access_token: 'refreshed-access', expires_in: 3600 });
  });

  async function request() {
    const params = new URL(await oauth.start(client, admin, ['drive'])).searchParams;
    assert.equal(params.get('login_hint'), businessEmail);
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.has('client_secret'), false);
    challenge = params.get('code_challenge');
    scope = params.get('scope');
    assert.equal(scope, 'openid email https://www.googleapis.com/auth/drive.file');
    return { state: params.get('state'), code: randomUUID() };
  }
  const expired = await request();
  await client.query("UPDATE google_business_consent SET expires_at=now()-interval '1 second'");
  await assert.rejects(oauth.callback(client, admin, expired), { code: 'INVALID_GOOGLE_STATE' });
  const wrongAccount = await request();
  await assert.rejects(oauth.callback(client, randomUUID(), wrongAccount), { code: 'INVALID_GOOGLE_STATE' });
  await assert.rejects(oauth.callback(client, admin, wrongAccount), { code: 'GOOGLE_BUSINESS_ACCOUNT_REQUIRED' });
  await assert.rejects(oauth.callback(client, admin, wrongAccount), { code: 'INVALID_GOOGLE_STATE' });
  assert.equal((await oauth.status(client)).state, 'AUTHORIZATION_REQUIRED');
  email = businessEmail;
  badScope = true;
  await assert.rejects(oauth.callback(client, admin, await request()), { code: 'GOOGLE_SCOPE_DENIED' });
  badScope = false;
  const valid = await request();
  const results = await Promise.allSettled([oauth.callback(client, admin, valid), oauth.callback(second, admin, valid)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(codeChecks, 3);
  const row = (await client.query('SELECT * FROM google_business_grant')).rows[0];
  assert(!row.sealed_grant.includes(refresh));
  assert(!row.sealed_grant.includes('temporary-access'));
  const status = await oauth.status(client);
  assert.equal(status.state, 'AUTHORIZED');
  assert.equal(status.email, businessEmail);
  assert(!JSON.stringify(status).includes(refresh));
  await assert.rejects(oauth.getToken(client, 'gmail'), { code: 'GOOGLE_SCOPE_DENIED' });
  const access = await Promise.all([oauth.getToken(client, 'drive'), oauth.getToken(second, 'drive')]);
  assert.deepEqual(access, ['refreshed-access', 'refreshed-access']);
  assert.equal(refreshCount, 1);
  offline = true;
  await assert.rejects(oauth.revoke(client), { message: 'REVOCATION_PENDING' });
  assert.equal((await oauth.status(client)).state, 'REVOCATION_PENDING');
  await assert.rejects(oauth.getToken(client, 'drive'), { code: 'AUTHORIZATION_REQUIRED' });
  offline = false;
  await oauth.revoke(client);
  assert.equal((await oauth.status(client)).state, 'AUTHORIZATION_REQUIRED');
  await oauth.callback(client, admin, await request());
  revoked = true;
  await assert.rejects(oauth.getToken(client, 'drive'), { code: 'AUTHORIZATION_REQUIRED' });
  assert.equal((await oauth.status(client)).state, 'AUTHORIZATION_REQUIRED');
  await oauth.callback(client, admin, await request());
  await client.query("UPDATE google_business_grant SET sealed_grant=set_byte(sealed_grant,12,255-get_byte(sealed_grant,12))");
  await assert.rejects(oauth.getToken(client, 'drive'), { code: 'GOOGLE_GRANT_UNREADABLE' });
});
