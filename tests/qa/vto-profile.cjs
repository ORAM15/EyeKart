// Profile the integrated mirror with a repeatable 15 Hz local portrait stream.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const origin = new URL(process.env.QA_ORIGIN || 'http://127.0.0.1:3032');
assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), 'Use a loopback Studio.');
const path = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_live_camera_virtual_try_on_vto_studio/code.html';

function installCameraFixture() {
  navigator.mediaDevices.getUserMedia = async () => {
    const image = new Image();
    image.src = '/assets/img/hero-model.jpg';
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 640;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(15);
    const draw = () => context.drawImage(image, -16 + 9 * Math.sin(performance.now() / 460), -12, 672, 672);
    draw();
    const timer = setInterval(() => {
      if (stream.active) draw();
      else clearInterval(timer);
    }, 66);
    window.fixtureStream = stream;
    return stream;
  };
}

function metrics() {
  const engine = window.EyeKartVTO;
  return { time: performance.now(), ...engine.metrics, delegate: engine.trackingDelegate, lowPower: engine.renderer.lowPower };
}

async function profile() {
  const browser = await chromium.launch({
    executablePath: process.env.QA_CHROMIUM,
    args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await page.addInitScript(installCameraFixture);
    await page.goto(new URL(path, origin).href, { waitUntil: 'domcontentloaded' });
    const session = await page.context().newCDPSession(page);
    for (let cycle = 1; cycle <= 3; cycle++) {
      await page.locator('#vtoStartCamera').click();
      await page.waitForFunction(() => window.EyeKartVTO?.renderer?.drawn, null, { timeout: 65000, polling: 100 });
      const start = await page.evaluate(metrics);
      await page.waitForTimeout(6000);
      const end = await page.evaluate(metrics);
      await page.getByRole('button', { name: 'Stop camera', exact: true }).click();
      const released = await page.evaluate(() => {
        const engine = window.EyeKartVTO;
        return !engine.stream && !engine.renderer && !engine.latestLandmarks
          && window.fixtureStream.getTracks().every(track => track.readyState === 'ended');
      });
      assert(released, 'Stop must release the media, renderer and face landmarks.');
      await session.send('HeapProfiler.collectGarbage');
      const { usedSize } = await session.send('Runtime.getHeapUsage');
      const seconds = (end.time - start.time) / 1000;
      const inferences = end.inferences - start.inferences;
      console.log(JSON.stringify({
        cycle, seconds, inferences, delegate: end.delegate, lowPower: Boolean(end.lowPower),
        overlayDrawsPerSecond: (end.renders - start.renders) / seconds,
        meanInferenceMs: inferences ? (end.inferenceMs - start.inferenceMs) / inferences : null,
        postStopJsHeapMiB: usedSize / 1048576, released
      }));
    }
  } finally {
    await browser.close();
  }
}

profile().catch(error => { console.error(error); process.exitCode = 1; });
