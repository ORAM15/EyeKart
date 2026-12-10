const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');
const path = require('node:path');
const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3032');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname));
const route = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_live_camera_virtual_try_on_vto_studio/code.html';
const portrait = path.join(__dirname, '../../assets/img/hero-model.jpg');
let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM,
    args: ['--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(() => browser?.close());

async function onPage(options, execute) {
  const context = await browser.newContext({ serviceWorkers: 'block', permissions: ['camera'], ...options });
  try {
    await context.addInitScript(() => {
      window.cameraRequests = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        window.cameraRequests++;
        const image = new Image();
        image.src = '/assets/img/hero-model.jpg';
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 640;
        const context = canvas.getContext('2d');
        const paint = () => {
          if (window.blankFixture) context.fillRect(0, 0, 640, 640);
          else context.drawImage(image, 0, 0, 640, 640);
        };
        paint();
        const stream = canvas.captureStream(15);
        const repaint = setInterval(() => {
          if (stream.active) paint();
          else clearInterval(repaint);
        }, 66);
        window.lastTestStream = stream;
        return window.lastTestStream;
      };
    });
    const page = await context.newPage();
    await execute(page);
  } finally { await context.close(); }
}

async function open(page, query = '') {
  await page.goto(new URL(route + query, origin).href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.EyeKartVTO?.videoEl);
}

async function upload(page) {
  await page.locator('#vtoPhotoInput').setInputFiles(portrait);
  await page.waitForFunction(() => window.EyeKartVTO?.renderer?.drawn === true, null, { polling: 100, timeout: 40000 });
}

test('local photo uses one detection, keeps its exact frame and handles mirror and keyboard comparison', { timeout: 100000 }, async () => {
  await onPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }, async page => {
    const modelRequests = [];
    const outgoingWrites = [];
    page.on('request', request => {
      if (/mediapipe|\/assets\/models\//.test(request.url())) modelRequests.push(request.url());
      if (!['GET', 'HEAD'].includes(request.method())) outgoingWrites.push(request.url());
    });
    await open(page);
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    assert.equal(modelRequests.length, 0);
    await page.evaluate(() => {
      const engine = window.EyeKartVTO;
      const detect = engine.detectImage.bind(engine);
      window.photoDetections = 0;
      engine.detectImage = (...args) => { window.photoDetections++; return detect(...args); };
    });
    await upload(page);
    assert.equal(await page.evaluate(() => window.EyeKartVTO.detectorMode), 'IMAGE');
    const before = await page.evaluate(() => window.EyeKartVTO.fit.frameWidth);
    await page.locator('[data-vto-sku="EK-612"]').first().click();
    await page.waitForFunction(() => window.EyeKartVTO.renderer?.drawn && window.EyeKartVTO.renderer.url.endsWith('ek612.glb'));
    await page.locator('#toggleMirrorFeed').press('Enter');
    assert.equal(await page.locator('#toggleMirrorFeed').getAttribute('aria-pressed'), 'true');
    assert(await page.evaluate(() => window.EyeKartVTO.fit.frameWidth > 100));
    assert(before > 100);
    await page.locator('#toggleBareFace').press('Enter');
    assert.equal(await page.evaluate(() => window.EyeKartVTO.renderer.drawn), false);
    assert.equal(await page.locator('#vtoFitStatus').innerText(), 'Frame hidden.');
    await page.locator('#toggleBareFace').press('Enter');
    assert.equal(await page.evaluate(() => window.EyeKartVTO.renderer.drawn), true);
    const download = page.waitForEvent('download');
    await page.locator('#btnCaptureSnapshot').click();
    assert.match((await download).suggestedFilename(), /EK-612.*\.jpg$/);
    assert.equal(await page.evaluate(() => window.photoDetections), 1);
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    await page.getByRole('button', { name: 'Clear photo' }).click();
    assert.deepEqual(await page.evaluate(() => [window.EyeKartVTO.photoUrl, window.EyeKartVTO.latestLandmarks]), [null, null]);
    assert.deepEqual(outgoingWrites, []);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});

test('a missing SKU asset never substitutes another frame', { timeout: 55000 }, async () => {
  await onPage({ viewport: { width: 1000, height: 850 } }, async page => {
    await page.route('**/assets/models/ek902.glb', route => route.fulfill({ status: 404, body: 'missing' }));
    await open(page, '?sku=EK-902');
    await page.locator('#vtoPhotoInput').setInputFiles(portrait);
    await page.waitForFunction(() => window.EyeKartVTO.assetStatus === 'unavailable');
    assert.equal(await page.evaluate(() => Boolean(window.EyeKartVTO.renderer.drawn)), false);
    await page.waitForFunction(() => document.getElementById('vtoFitStatus').textContent.includes('3D preview is unavailable'));
  });
});

test('camera consent, optional background inference, media switch and track cleanup', { timeout: 125000 }, async () => {
  await onPage({ viewport: { width: 1440, height: 900 } }, async page => {
    const writes = [];
    page.context().on('request', req => { if (!['GET', 'HEAD'].includes(req.method())) writes.push(req.url()); });
    await open(page);
    await page.locator('#vtoStartCamera').click();
    await page.waitForFunction(() => window.EyeKartVTO.isCameraActive);
    assert.equal(await page.evaluate(() => window.cameraRequests), 1);
    await page.waitForFunction(() => window.EyeKartVTO.renderer?.drawn, null, { polling: 100, timeout: 45000 });
    assert.equal(await page.evaluate(() => window.EyeKartVTO.trackingDelegate), 'worker');
    await page.evaluate(() => { window.blankFixture = true; });
    await page.waitForFunction(() => !window.EyeKartVTO.latestLandmarks && !window.EyeKartVTO.renderer.drawn);
    const restoredAt = await page.evaluate(() => { window.blankFixture = false; return performance.now(); });
    await page.waitForFunction(() => window.EyeKartVTO.renderer.drawn, null, { polling: 20 });
    const recoveryMs = await page.evaluate(t => performance.now() - t, restoredAt);
    console.log('Mock camera, blank to tracked portrait, browser-observed recovery ' + recoveryMs.toFixed(0) + ' ms.');
    await upload(page);
    assert.equal(await page.evaluate(() => window.lastTestStream.getTracks().every(track => track.readyState === 'ended')), true);
    await page.locator('#vtoStartCameraDock').click();
    await page.waitForFunction(() => window.EyeKartVTO.isCameraActive);
    assert.equal(await page.evaluate(() => window.cameraRequests), 2);
    await page.locator('#vtoStopCameraDock').click();
    assert.deepEqual(await page.evaluate(() => ({ ended: window.lastTestStream.getTracks().every(track => track.readyState === 'ended'),
      stream: window.EyeKartVTO.videoEl.srcObject, renderer: window.EyeKartVTO.renderer, photoUrl: window.EyeKartVTO.photoUrl })),
    { ended: true, stream: null, renderer: null, photoUrl: null });
    assert.deepEqual(writes, []);
  });
});

test('worker load failure falls back to on-device video detection and stops on page exit', { timeout: 100000 }, async () => {
  await onPage({ viewport: { width: 1000, height: 800 } }, async page => {
    await page.route('**/eyekart-vto-worker.js', route => route.abort());
    await open(page);
    await page.locator('#vtoStartCamera').click();
    await page.waitForFunction(() => window.EyeKartVTO.trackingDelegate === 'main' && window.EyeKartVTO.renderer?.drawn,
      null, { timeout: 40000 });
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.equal(await page.evaluate(() => window.lastTestStream.getTracks().every(track => track.readyState === 'ended')), true);
  });
});

test('an unsupported, corrupt, blank or multiple-face photo cannot report an aligned frame', { timeout: 60000 }, async () => {
  await onPage({ viewport: { width: 800, height: 900 } }, async page => {
    await open(page);
    const checks = await page.evaluate(async () => {
      const engine = window.EyeKartVTO;
      const run = async file => {
        await engine.loadPhotoFile(file);
        return { text: document.querySelector('#vtoFitStatus').textContent, drawn: Boolean(engine.renderer?.drawn) };
      };
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 512;
      const file = async name => new File([await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))], name, { type: 'image/png' });
      const results = [
        await run(new File(['text'], 'text.txt', { type: 'text/plain' })),
        await run(new File(['broken'], 'broken.png', { type: 'image/png' })),
        await run(await file('blank.png'))
      ];
      const image = new Image();
      image.src = '/assets/img/hero-model.jpg';
      await image.decode();
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, 512, 512);
      context.drawImage(image, 512, 0, 512, 512);
      results.push(await run(await file('two.png')));
      return results;
    });
    assert.deepEqual(checks.map(result => result.drawn), [false, false, false, false]);
    assert.match(checks[0].text, /JPEG/);
    assert.match(checks[1].text, /could not be processed/);
    assert.match(checks[2].text, /No face found/);
    assert.match(checks[3].text, /just one face/);
  });
});
