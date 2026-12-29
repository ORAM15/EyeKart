const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');
require('./csp-wait.cjs');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3032');
assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), 'Use a local demo for navigation checks.');
const panel = name => '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_' + name + '/code.html';
const studio = panel('live_camera_virtual_try_on_vto_studio');
const compare = panel('split_screen_comparison_vto_frame_a_vs_frame_b');
const lenses = panel('precision_lens_configurator');
const details = panel('3d_product_detail_studio');
const pd = panel('vto_calibration_pd_biometric_scanner');
const booking = panel('clinic_appointment_28_point_eye_exam_booking');
let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM }); });
after(() => browser?.close());

async function withStudio(width, run) {
  const touch = width < 1000;
  const context = await browser.newContext({
    viewport: { width, height: touch ? 844 : 900 }, deviceScaleFactor: touch ? 3 : 1,
    colorScheme: 'dark', hasTouch: touch, isMobile: touch, serviceWorkers: 'block'
  });
  try {
    const page = await context.newPage();
    const assets = [];
    page.on('request', request => {
      if (/\/assets\/(models\/|vendor\/mediapipe\/)|eyekart-vto-worker\.js/.test(request.url())) assets.push(request.url());
    });
    await context.addInitScript(() => {
      window.cameraRequests = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        window.cameraRequests++;
        throw new DOMException('Denied in browser fixture', 'NotAllowedError');
      };
    });
    await page.goto(new URL(studio, origin).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.EyeKartVTO?.initialized);
    await run(page, assets);
  } finally {
    await context.close();
  }
}

async function follow(page, locator, target) {
  await Promise.all([
    page.waitForURL(url => url.pathname === target, { waitUntil: 'domcontentloaded' }),
    locator.click({ noWaitAfter: true })
  ]);
  return new URL(page.url());
}

for (const width of [320, 390, 768, 1440]) {
  test('Studio stays responsive before consent and after camera denial at ' + width + 'px', { timeout: 45000 }, async () => {
    await withStudio(width, async (page, assets) => {
      const initial = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth, viewport: innerWidth,
        dark: document.documentElement.classList.contains('dark'), requests: window.cameraRequests,
        video: window.EyeKartVTO.videoEl.srcObject,
        height: document.getElementById('vtoStartCamera').getBoundingClientRect().height
      }));
      assert.equal(initial.dark, true);
      assert(initial.width <= initial.viewport, JSON.stringify(initial));
      assert.equal(initial.requests, 0);
      assert.equal(initial.video, null);
      assert(initial.height >= 44);
      assert.deepEqual(assets, []);
      await page.locator('#vtoStartCamera').press('Enter');
      await page.waitForFunction(() => document.getElementById('vtoLiveStatus').textContent.includes('Camera unavailable'));
      assert.equal(await page.evaluate(() => window.cameraRequests), 1);
      assert.equal(await page.locator('#vtoUploadPhoto').isVisible(), true);
      assert.equal(await page.locator('#btnCaptureSnapshot').isDisabled(), true);
      assert.deepEqual(assets, []);
    });
  });
}

for (const width of [390, 1440]) {
  test('Signed-out Studio selection survives shopping and comparison handoff at ' + width + 'px', { timeout: 140000 }, async () => {
    await withStudio(width, async page => {
      async function selectFrame() {
        await page.locator('[data-vto-sku="EK-102"]').press('Enter');
        await page.locator('[data-vto-finishes] button[aria-label="Polished Onyx"]').click();
      }
      async function backToStudio() {
        await page.goBack({ waitUntil: 'domcontentloaded' });
        assert.equal(new URL(page.url()).pathname, studio);
        await page.waitForFunction(() => window.EyeKartVTO?.initialized);
      }
      for (const [id, target] of [['lens-customizer', lenses], ['product-details', details], ['compare-vto', compare]]) {
        await selectFrame();
        const url = await follow(page, page.locator('main [data-path="' + id + '"]'), target);
        assert.equal(url.searchParams.get('sku'), 'EK-102');
        assert.equal(url.searchParams.get('variant'), 'Polished Onyx');
        if (target === compare) {
          assert.match(await page.locator('#compareFrameAName').innerText(), /Karen Round Acetate EK-102/);
          assert.equal(await page.locator('#compareFrameAFinish').inputValue(), 'Polished Onyx');
          assert.equal(await page.locator('[data-compare-spec="bridge"]').innerText(), '20 mm');
          await page.locator('#compareFrameAFinish').selectOption('Havana Amber');
          const frameALink = new URL(await page.getByRole('link', { name: 'Try the selected finish' }).getAttribute('href'), origin);
          assert.equal(frameALink.pathname, studio);
          assert.equal(frameALink.searchParams.get('sku'), 'EK-102');
          assert.equal(frameALink.searchParams.get('variant'), 'Havana Amber');
          const checked = await follow(page, page.getByRole('link', { name: 'Choose Frame A' }), lenses);
          assert.equal(checked.searchParams.get('sku'), 'EK-102');
          assert.equal(checked.searchParams.get('variant'), 'Havana Amber');
          await page.goBack({ waitUntil: 'domcontentloaded' });
        } else if (target === lenses) {
          await page.waitForFunction(() => window.EyeKartLensEngine?.activeSku === 'EK-102');
        } else {
          await page.waitForFunction(() => window.EyeKartStore?.getSelectedSku() === 'EK-102');
          assert.match(await page.getByRole('main').innerText(), /Karen Round Acetate/);
        }
        await backToStudio();
      }
      await follow(page, page.locator('main [data-path="book-eye-test"]'), booking);
      await backToStudio();
      await follow(page, page.locator('footer [data-path="vto-calibration"]'), pd);
      await page.waitForFunction(() => typeof window.EyeKartVTO?.startPdMeasurement === 'function');
      assert.match(await page.locator('#pdMeasureState').innerText(), /estimate/i);
      assert.equal(await page.evaluate(() => window.cameraRequests), 0);
      await backToStudio();
    });
  });
}

test('An unknown comparison SKU cannot open or buy a substitute Frame A', async () => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.goto(new URL(compare + '?sku=EK-999', origin).href, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('#compareFrameAName').innerText(), 'Selected frame unavailable');
    assert.equal(await page.locator('#compareFrameAFinish').isDisabled(), true);
    assert.equal(await page.locator('#compareFramePair').isDisabled(), true);
    assert.equal(await page.locator('[data-compare-frame-a][href]').count(), 0);
  } finally {
    await context.close();
  }
});
