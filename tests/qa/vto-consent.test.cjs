const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
require('./csp-wait.cjs');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3000');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Run against the isolated local demo.');
const root = '/Stitch/stitch_eyekart_optical_commerce_platform/';

test('QA-15 VTO waits for consent and releases the stream after Stop', { timeout: 60000 }, async () => {
  const health = await (await fetch(new URL('/ready', origin))).json();
  assert.equal(health.mode, 'demo');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    const context = await browser.newContext({ permissions: ['camera'], serviceWorkers: 'block' });
    await context.addInitScript(() => {
      const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.cameraRequests = 0;
      navigator.mediaDevices.getUserMedia = async options => {
        window.cameraRequests++;
        window.testCameraStream = await getUserMedia(options);
        return window.testCameraStream;
      };
    });
    const page = await context.newPage();
    const modelResponses = [];
    page.on('response', response => {
      if (new URL(response.url()).pathname.startsWith('/assets/vendor/mediapipe/')) modelResponses.push(response);
    });
    await page.goto(new URL(root + 'eyekart_live_camera_virtual_try_on_vto_studio/code.html', origin).href);
    await page.waitForFunction(() => window.EyeKartVTO?.videoEl);
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    assert.equal(modelResponses.length, 0);

    const model = page.waitForResponse(response => response.url().endsWith('/face_landmarker.task') && response.ok());
    await page.locator('#vtoStartCamera').click();
    await page.waitForFunction(() => window.EyeKartVTO.cameraStatus === 'ACTIVE');
    await model;
    assert.equal(await page.evaluate(() => window.cameraRequests), 1);
    assert(modelResponses.every(response => response.ok()));
    await page.locator('#vtoStopCameraDock').click();
    await page.waitForFunction(() => window.testCameraStream.getTracks().every(track => track.readyState === 'ended'));
    assert.equal(await page.evaluate(() => window.EyeKartVTO.videoEl.srcObject), null);

    modelResponses.length = 0;
    await page.goto(new URL(root + 'eyekart_vto_calibration_pd_biometric_scanner/code.html', origin).href);
    await page.locator('#pdCameraFeed').waitFor({ state: 'attached' });
    await page.locator('#modeBtnB').click();
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    assert.equal(modelResponses.length, 0);
    await page.locator('#pdStartScanBtn').click();
    await page.waitForFunction(() => window.cameraRequests === 1);
  } finally { await browser.close(); }
});
