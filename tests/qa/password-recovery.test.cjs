const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { readFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3000');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Run against an isolated loopback demo.');

test('C01 customer recovery consumes the private code and accepts the new password', { timeout: 45000 }, async () => {
  assert(process.env.DEMO_RESET_MAILBOX, 'Use the same private demo mailbox as Fastify.');
  const readiness = await (await fetch(new URL('/ready', origin))).json();
  assert.equal(readiness.mode, 'demo');
  assert.deepEqual(await (await fetch(new URL('/api/auth/password-reset/status', origin))).json(), { enabled: true });
  const email = `recovery-${randomUUID()}@eyekart.test`;
  const originalPassword = 'InitialSynthetic2026!';
  const newPassword = 'UpdatedSynthetic2026!';
  const fixture = await fetch(new URL('/api/auth/register', origin), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: originalPassword, fullName: 'Demo Recovery Customer' })
  });
  assert.equal(fixture.status, 201);
  const mailboxFile = join(process.env.DEMO_RESET_MAILBOX, createHash('sha256').update(email).digest('hex') + '.json');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
  try {
    const page = await browser.newPage();
    await page.goto(new URL('/admin', origin).href);
    await page.getByText('Recover a demo account', { exact: true }).waitFor();
    const account = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_customer_account_orders_prescriptions_management/code.html';
    await page.goto(new URL(account, origin).href);
    await page.getByText('Recover a demo account', { exact: true }).click();
    const request = page.locator('[data-reset-request]');
    await request.getByLabel('Email').fill(email);
    await request.getByRole('button', { name: 'Request recovery code' }).click();
    const status = page.locator('[data-password-recovery]').getByRole('status');
    await status.filter({ hasText: 'private demo mailbox' }).waitFor();
    const { token } = JSON.parse(await readFile(mailboxFile, 'utf8'));
    const confirm = page.locator('[data-reset-confirm]');
    await confirm.getByLabel('Recovery code').fill(token);
    await confirm.getByLabel('New password').fill(newPassword);
    await confirm.getByRole('button', { name: 'Update password' }).click();
    await status.filter({ hasText: 'Password updated' }).waitFor();
    const signIn = page.locator('#customer-login');
    await signIn.getByLabel('Email').fill(email);
    await signIn.getByLabel('Password').fill(newPassword);
    await signIn.getByRole('button', { name: 'Sign in' }).click();
    await page.locator('#customer-data').waitFor();
  } finally {
    await browser.close();
    await rm(mailboxFile, { force: true });
  }
});
