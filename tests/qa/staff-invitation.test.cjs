const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { readFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3000');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Run against an isolated demo.');

test('G05 owner invites synthetic staff and the invitee signs in after private recovery', { timeout: 45000 }, async () => {
  assert(process.env.DEMO_RESET_MAILBOX, 'Use the same private demo mailbox as Fastify.');
  assert.equal(await (await fetch(new URL('/ready', origin))).json().then(data => data.mode), 'demo');
  const email = `staff-${randomUUID()}@eyekart.test`;
  const password = 'InvitedSynthetic2026!';
  const mailbox = join(process.env.DEMO_RESET_MAILBOX, createHash('sha256').update(email).digest('hex') + '.json');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
  try {
    const adminUrl = new URL('/admin', origin).href;
    const owner = await browser.newPage();
    await owner.goto(adminUrl);
    const login = owner.locator('#login');
    await login.getByLabel('Email').fill('dev-admin@eyekart.test');
    await login.getByLabel('Password').fill('EyeKartDevAdmin2026!');
    await login.getByRole('button', { name: 'Sign in' }).click();
    await owner.getByRole('navigation', { name: 'Workspace' }).getByText('Staff', { exact: true }).click();
    await owner.getByRole('button', { name: 'Invite demo staff' }).click();
    const dialog = owner.getByRole('dialog', { name: 'Invite demo staff' });
    await dialog.getByLabel('Full name').fill('Synthetic Optical Staff');
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('Staff role').selectOption('STORE_STAFF');
    await dialog.getByRole('button', { name: 'Create invitation' }).click();
    await owner.getByText('Changes saved.', { exact: true }).waitFor();
    const { token } = JSON.parse(await readFile(mailbox, 'utf8'));

    const staff = await browser.newPage();
    await staff.goto(adminUrl);
    await staff.getByText('Recover a demo account', { exact: true }).click();
    const reset = staff.locator('[data-reset-confirm]');
    await reset.getByLabel('Recovery code').fill(token);
    await reset.getByLabel('New password').fill(password);
    await reset.getByRole('button', { name: 'Update password' }).click();
    await staff.getByRole('status').filter({ hasText: 'Password updated.' }).waitFor();
    await staff.locator('#login').getByLabel('Email').fill(email);
    await staff.locator('#login').getByLabel('Password').fill(password);
    await staff.locator('#login').getByRole('button', { name: 'Sign in' }).click();
    await staff.locator('#workspace').waitFor();
    assert.match(await staff.locator('#account-role').innerText(), /store staff/i);
    assert.equal(await staff.getByRole('navigation', { name: 'Workspace' }).getByText('Staff', { exact: true }).count(), 0);
  } finally {
    await browser.close();
    await rm(mailbox, { force: true });
  }
});
