const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3000');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Run against an isolated seeded demo.');

test('Storefront reviews show published database records and require sign-in for submission', { timeout: 45000 }, async () => {
  const ready = await (await fetch(new URL('/ready', origin))).json();
  assert.equal(ready.mode, 'demo');
  const auth = await fetch(new URL('/api/auth/login', origin), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'dev-admin@eyekart.test', password: 'EyeKartDevAdmin2026!' })
  });
  assert.equal(auth.status, 200);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const moderation = await fetch(new URL('/api/admin/product-reviews', origin), { headers: { Cookie: cookie } });
  const { data } = await moderation.json();
  const published = data.find(row => row.status === 'PUBLISHED');
  assert(published, 'Seed a published synthetic review.');
  assert.equal((await fetch(new URL('/api/auth/logout', origin), {
    method: 'POST', headers: { Cookie: cookie, Origin: origin.origin }
  })).status, 200);

  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const pdp = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_3d_product_detail_studio/code.html';
    const url = new URL(pdp, origin);
    url.searchParams.set('sku', published.sku);
    await page.goto(url.href);
    const reviews = page.getByRole('region', { name: 'Customer reviews' });
    await reviews.getByText(published.body, { exact: true }).waitFor();
    await reviews.getByRole('textbox', { name: 'Review' }).fill('Synthetic test of the sign-in requirement.');
    await reviews.getByRole('button', { name: 'Submit review' }).click();
    await reviews.getByRole('link', { name: 'Sign in to review this frame' }).waitFor();
  } finally { await browser.close(); }
});
