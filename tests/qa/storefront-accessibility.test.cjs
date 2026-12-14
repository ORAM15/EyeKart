const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
const { source: axe } = require('axe-core');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3000');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Run against the isolated local demo.');
const root = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_';
const core = [
  'optical_catalog_faceted_filters',
  '3d_product_detail_studio',
  'clinic_appointment_28_point_eye_exam_booking',
  'desktop_m_pesa_express_checkout',
  'precision_lens_configurator',
  'live_camera_virtual_try_on_vto_studio'
];

let browser;
before(async () => {
  const readiness = await (await fetch(new URL('/ready', origin))).json();
  assert.equal(readiness.mode, 'demo');
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
});
after(() => browser?.close());

for (const name of core) {
  test(`QA-16 ${name} has a keyboard skip link and no serious or critical axe findings`, { timeout: 45000 }, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    try {
      // A source override allows verification on a detached module review.
      // The normal integration test uses only the Fastify-served script.
      if (process.env.QA_A11Y_SCRIPT) await context.addInitScript({ path: process.env.QA_A11Y_SCRIPT });
      const page = await context.newPage();
      await page.goto(new URL(root + name + '/code.html', origin).href, { waitUntil: 'domcontentloaded' });
      const link = page.getByRole('link', { name: 'Skip to main content', exact: true });
      assert.equal(await link.count(), 1);
      await page.evaluate(axe);
      const violations = await page.evaluate(async () =>
        (await window.axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations
          .filter(rule => ['serious', 'critical'].includes(rule.impact))
          .map(rule => ({ id: rule.id, targets: rule.nodes.map(node => node.target) })));
      assert.deepEqual(violations, []);
      await page.keyboard.press('Tab');
      assert.equal(await link.evaluate(element => document.activeElement === element), true);
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.matches('main')), true);
    } finally {
      await context.close();
    }
  });
}
