const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { mkdir, readFile, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { after, before, test } = require('node:test');

assert(process.env.TEST_DB_NAME?.startsWith('eyekart_test_'), 'Set a dedicated disposable test database.');
const mailbox = mkdtempSync(join(tmpdir(), 'eyekart-staff-invitations-'));
Object.assign(process.env, {
  NODE_ENV: 'test', EYEKART_MODE: 'demo', MPESA_ENVIRONMENT: 'DISABLED', STORAGE_PROVIDER: 'DISABLED',
  DEMO_RESET_MAILBOX: mailbox, DB_SSL: 'false'
});
const { buildApp } = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const { runMigrations } = require('../src/db/schema');
const { seed } = require('../src/db/seed');
const { provisionStaffMfa } = require('../src/services/staffMfaService');

const url = '/api/admin/staff/invitations';
let app;
let owner;
let customer;

async function login(email, password, mfaCode) {
  return app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password, mfaCode } });
}

async function signedInHeaders(email, password) {
  const response = await login(email, password);
  assert.equal(response.statusCode, 200);
  return { cookie: response.headers['set-cookie'].split(';')[0], origin: 'http://localhost:3000' };
}

function invite(payload, headers = owner) {
  return app.inject({ method: 'POST', url, payload, headers });
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

before(async () => {
  await runMigrations();
  await seed();
  app = buildApp({ logger: false });
  owner = await signedInHeaders('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  customer = await signedInHeaders('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
});

after(async () => {
  await app?.close();
  await closePool();
  rmSync(mailbox, { recursive: true, force: true });
});

test('only the owner can invite staff and can only choose permitted roles and synthetic addresses', async () => {
  const valid = { email: `staff-${randomUUID()}@eyekart.test`, fullName: 'Synthetic Store Staff', role: 'STORE_STAFF' };
  assert.equal((await app.inject(`${url}/status`)).statusCode, 401);
  assert.equal((await invite(valid, {})).statusCode, 401);
  assert.equal((await invite(valid, customer)).statusCode, 403);
  assert.equal((await invite(valid, { ...owner, origin: 'https://unrelated.test' })).statusCode, 403);
  const status = await app.inject({ url: `${url}/status`, headers: owner });
  assert.deepEqual(status.json(), { enabled: true, roles: ['STAFF', 'STORE_STAFF', 'LAB_TECH', 'OPTOMETRIST'] });
  assert.equal((await invite({ ...valid, role: 'ADMIN' })).statusCode, 400);
  assert.equal((await invite({ ...valid, email: 'staff@example.com' })).statusCode, 400);
  assert.equal((await invite({ ...valid, email: 'dev-customer@eyekart.test' })).statusCode, 409);
  assert.equal((await query('SELECT id FROM users WHERE email = $1', [valid.email])).rowCount, 0);
});

test('concurrent invitations create one account and one private redeemable code, preserving staff MFA', async () => {
  const email = `staff-${randomUUID()}@eyekart.test`;
  const payload = { email, fullName: 'Synthetic Optical Technician', role: 'LAB_TECH' };
  const responses = await Promise.all([invite(payload), invite(payload)]);
  assert.deepEqual(responses.map(response => response.statusCode).sort(), [201, 409]);
  const response = responses.find(response => response.statusCode === 201);
  const { data: staff } = response.json();
  assert.deepEqual(staff, { id: staff.id, full_name: payload.fullName, email, role: payload.role, is_active: true });
  const password = 'InvitedSynthetic2026!';
  assert.equal((await login(email, password)).statusCode, 401);

  const messagePath = join(mailbox, `${digest(email)}.json`);
  const message = JSON.parse(await readFile(messagePath, 'utf8'));
  assert.equal(message.recipient, email);
  if (process.getuid) assert.equal((await stat(messagePath)).mode & 0o777, 0o600);
  assert.match(message.token, /^[a-f0-9]{64}$/);
  assert(!responses.some(response => response.body.includes(message.token)));
  const { rows: [stored] } = await query('SELECT token_hash FROM password_reset_tokens WHERE user_id = $1', [staff.id]);
  assert.equal(stored.token_hash, digest(message.token));

  const { recoveryCodes } = await provisionStaffMfa(email);
  const confirm = () => app.inject({ method: 'POST', url: '/api/auth/password-reset/confirm',
    payload: { token: message.token, newPassword: password } });
  assert.equal((await confirm()).statusCode, 200);
  assert.equal((await confirm()).statusCode, 400);
  assert.equal((await login(email, password)).json().code, 'MFA_REQUIRED');
  assert.equal((await login(email, password, recoveryCodes[0])).statusCode, 200);

  const events = await query(`SELECT action, actor_id, metadata FROM audit_logs
    WHERE entity_id = $1 AND action IN ('STAFF_INVITED', 'PASSWORD_RESET') ORDER BY created_at`, [staff.id]);
  assert.deepEqual(events.rows.map(event => event.action), ['STAFF_INVITED', 'PASSWORD_RESET']);
  assert.equal(events.rows[1].actor_id, staff.id);
  assert.equal(events.rows[0].metadata.role, payload.role);
  assert(!JSON.stringify(events.rows).includes(message.token));
});

test('unavailable private delivery never leaves a partially created staff account', async () => {
  const email = `staff-${randomUUID()}@eyekart.test`;
  const payload = { email, fullName: 'Synthetic Store Staff', role: 'STORE_STAFF' };
  await mkdir(join(mailbox, `${digest(email)}.json`));
  assert.equal((await invite(payload)).statusCode, 503);
  assert.equal((await query('SELECT id FROM users WHERE email = $1', [email])).rowCount, 0);

  delete process.env.DEMO_RESET_MAILBOX;
  try {
    assert.equal((await app.inject({ url: `${url}/status`, headers: owner })).json().enabled, false);
    assert.equal((await invite(payload)).statusCode, 503);
  } finally {
    process.env.DEMO_RESET_MAILBOX = mailbox;
  }
});


test('live mode disables staff invitations even with the private demo mailbox configured', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const { passwordResetEnabled } = require('../src/services/passwordResetService');
    const { inviteDemoStaff } = require('../src/services/staffInvitationService');
    (async () => {
      assert.equal(await passwordResetEnabled(), false);
      await assert.rejects(inviteDemoStaff({ email: 'staff@eyekart.test', fullName: 'Synthetic Store Staff', role: 'STAFF' }, {}),
        { code: 'STAFF_INVITATION_UNAVAILABLE' });
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `], { cwd: __dirname, env: { ...process.env, EYEKART_MODE: 'live' }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
