const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3324');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Use an isolated loopback demo.');
const bookingPath = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_clinic_appointment_28_point_eye_exam_booking/code.html';
const placements = [
  { key: 'storefront-notice', label: 'Storefront notice', title: 'QA demo storefront notice' },
  { key: 'appointment-note', label: 'Appointment note', title: 'QA demo appointment note' },
  { key: 'footer-note', label: 'Footer note', title: 'QA demo footer note' }
];
const content = 'Sizing options <medium> & fit.\nSynthetic demonstration copy.';

test('G08 owner publication reaches homepage and booking, and hidden copy stays out', { timeout: 75000 }, async () => {
  const readiness = await (await fetch(new URL('/ready', origin))).json();
  assert.equal(readiness.ready, true);
  assert.equal(readiness.mode, 'demo');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
  try {
    const staff = await browser.newContext();
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const admin = await staff.newPage();
    await admin.goto(new URL('/admin#content', origin).href);
    const login = admin.locator('#login');
    await login.getByLabel('Email').fill('dev-admin@eyekart.test');
    await login.getByLabel('Password').fill(process.env.QA_ADMIN_PASSWORD || 'EyeKartDevAdmin2026!');
    await login.getByRole('button', { name: 'Sign in' }).click();
    await admin.getByRole('heading', { name: 'Website content' }).waitFor();
    const list = await staff.request.get(new URL('/api/admin/site-content', origin).href);
    assert.equal(list.status(), 200);
    const original = new Map((await list.json()).data.map(row => [row.content_key, row]));
    const touched = new Map();

    async function save(placement, title, body, published) {
      await admin.getByRole('row').filter({ hasText: placement.label }).getByRole('button', { name: 'Edit' }).click();
      const editor = admin.getByRole('dialog', { name: placement.label });
      await editor.getByLabel('Heading').fill(title);
      await editor.getByLabel('Content', { exact: true }).fill(body);
      await editor.getByLabel('Publication').selectOption(String(published));
      const [response] = await Promise.all([
        admin.waitForResponse(result => result.request().method() === 'PUT' && result.url().endsWith('/' + placement.key)),
        editor.getByRole('button', { name: 'Save changes' }).click()
      ]);
      assert.equal(response.status(), 200);
      touched.set(placement.key, (await response.json()).data.revision);
      await editor.waitFor({ state: 'hidden' });
      await admin.getByRole('row').filter({ hasText: placement.label }).getByText(title).waitFor();
    }

    const page = await guest.newPage();
    const slot = key => page.locator(`[data-site-content="${key}"]`);
    async function check(placement) {
      const section = slot(placement.key);
      await section.getByRole('heading', { name: placement.title }).waitFor();
      const body = section.locator('[data-content-body]');
      assert.equal(await body.textContent(), content);
      assert.equal(await body.locator('*').count(), 0, 'CMS copy is rendered as text nodes');
    }

    try {
      for (const placement of placements) await save(placement, placement.title, content, true);
      await page.goto(origin.href, { waitUntil: 'domcontentloaded' });
      await check(placements[0]);
      await check(placements[2]);
      await page.goto(new URL(bookingPath, origin).href, { waitUntil: 'domcontentloaded' });
      await check(placements[1]);
      await check(placements[2]);
      await guest.setOffline(true);
      await slot('appointment-note').waitFor({ state: 'hidden' });
      await guest.setOffline(false);
      await check(placements[1]);
      await save(placements[1], placements[1].title, content, false);
      const [publicData] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === '/api/site-content'),
        page.reload({ waitUntil: 'domcontentloaded' })
      ]);
      assert(!(await publicData.json()).data.some(row => row.content_key === 'appointment-note'));
      await check(placements[2]);
      assert.equal(await slot('appointment-note').isVisible(), false);
      assert.equal((await slot('appointment-note').textContent()).trim(), '');
    } finally {
      for (const [key, expectedRevision] of touched) {
        const old = original.get(key);
        const response = await staff.request.put(new URL('/api/admin/site-content/' + key, origin).href, {
          headers: { origin: origin.origin },
          data: { expectedRevision, title: old?.title || 'Hidden QA fixture', body: old?.body || content, published: old?.published || false }
        });
        assert.equal(response.status(), 200);
      }
    }
  } finally {
    await browser.close();
  }
});
