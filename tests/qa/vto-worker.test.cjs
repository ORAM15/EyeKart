const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { runInNewContext } = require('node:vm');

const clientSource = readFileSync(require.resolve('../../assets/js/eyekart-vto-worker-client.js'), 'utf8');

function workerClient({ bitmap, respond } = {}) {
  const workerWindow = {
    setTimeout, clearTimeout, OffscreenCanvas: class {},
    createImageBitmap: bitmap || (async () => ({ close() {} }))
  };
  class Worker {
    constructor() { workerWindow.instance = this; this.messages = []; }
    postMessage(message) {
      this.messages.push(message);
      respond?.(this, message);
    }
    terminate() { this.terminated = true; }
    reply(id, result) { this.onmessage({ data: { id, ok: true, result } }); }
  }
  workerWindow.Worker = Worker;
  runInNewContext(clientSource, { window: workerWindow });
  return workerWindow;
}

const media = { videoWidth: 960, videoHeight: 720 };

test('transport drops overlapping submissions and downsamples proportionally', async () => {
  let resize;
  const runtime = workerClient({
    bitmap: async (source, options) => {
      assert.equal(source, media);
      resize = options;
      return { close() {} };
    },
    respond: (worker, message) => {
      if (message.type === 'initialize') worker.reply(message.id);
    }
  });
  const client = new runtime.EyeKartVTOWorker();
  await client.ready();
  const first = client.detect(media, 10);
  assert.equal(await client.detect(media, 11), null);
  await nextTurn();
  assert.equal(resize.resizeWidth, 640);
  assert.equal(resize.resizeHeight, 480);
  const submits = runtime.instance.messages.filter(message => message.type === 'detect');
  assert.equal(submits.length, 1);
  const result = { faceLandmarks: [[{ x: 0.4, y: 0.5, z: -0.01 }]] };
  runtime.instance.reply(submits[0].id, result);
  assert.equal(await first, result);
  client.close();
  assert.equal(runtime.instance.terminated, true);
});

test('worker timeout and shutdown close outstanding work without forwarding a late image', async () => {
  let produceBitmap;
  let imageClosed = false;
  const runtime = workerClient({
    bitmap: () => new Promise(resolve => { produceBitmap = resolve; }),
    respond: (worker, message) => worker.reply(message.id)
  });
  const client = new runtime.EyeKartVTOWorker({ firstFrameTimeoutMs: 20, frameTimeoutMs: 20 });
  await client.ready();
  await assert.rejects(client.detect(media, 20), /timed out/);
  assert.equal(runtime.instance.terminated, true);
  produceBitmap({ close() { imageClosed = true; } });
  await nextTurn();
  assert.equal(imageClosed, true);
  assert.equal(runtime.instance.messages.length, 1);
  await assert.rejects(client.detect(media, 30), /closed/);
});

test('Chromium classic worker runs MediaPipe VIDEO on a same-origin portrait stream', {
  skip: !process.env.QA_ORIGIN, timeout: 35000
}, async () => {
  const { chromium } = require('playwright');
  const origin = new URL(process.env.QA_ORIGIN);
  assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), 'Use a local demo to test a portrait fixture.');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const requests = [];
    context.on('request', request => requests.push({ url: request.url(), method: request.method() }));
    await page.route(new URL('/__vto_worker_fixture', origin).href, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>VTO worker fixture</title>' }));
    await page.goto(new URL('/__vto_worker_fixture', origin).href);
    await page.addScriptTag({ url: new URL('/assets/js/eyekart-vto-worker-client.js', origin).href });
    const evidence = await page.evaluate(async () => {
      const portrait = new Image();
      portrait.src = '/assets/img/hero-model.jpg';
      await portrait.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 640;
      const ctx = canvas.getContext('2d');
      const draw = () => ctx.drawImage(portrait, 0, 0, 640, 640);
      draw();
      const video = document.createElement('video');
      video.muted = true;
      const stream = canvas.captureStream(15);
      video.srcObject = stream;
      const timer = setInterval(draw, 66);
      const tracker = new window.EyeKartVTOWorker();
      try {
        await video.play();
        await tracker.ready();
        const samples = [];
        for (let index = 0; index < 6; index++) {
          const start = performance.now();
          const result = await tracker.detect(video, performance.now());
          samples.push({ count: result.faceLandmarks[0]?.length || 0, time: performance.now() - start });
        }
        return samples;
      } finally {
        tracker.close();
        clearInterval(timer);
        stream.getTracks().forEach(track => track.stop());
      }
    });
    assert(evidence.every(sample => sample.count >= 468));
    assert(requests.every(({ url, method }) => new URL(url).origin === origin.origin && method === 'GET'));
    assert(requests.some(({ url }) => url.endsWith('/assets/js/eyekart-vto-worker.js')));
    const times = evidence.slice(1).map(sample => sample.time).sort((a, b) => a - b);
    console.log(`Local 640×640 Chromium portrait stream, warmed median worker round trip ${times[2].toFixed(1)} ms (n=5).`);
  } finally {
    await browser.close();
  }
});
