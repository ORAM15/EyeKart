const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const THREE = require('../../assets/vendor/three.min.js');
const { inspectGlb, measureModel, modelPath, unproject, faceDepthLimit, lensHeightAdjustment } = require('../../assets/js/eyekart-vto-renderer');

global.THREE = THREE;
global.self = global;
require('../../assets/vendor/GLTFLoader.js');

function readModel(filename) {
  const bytes = readFileSync(join(__dirname, '../../assets/models', filename));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

test('all 13 original models identify their SKU and have usable bridge, hinge and temple calibration', async () => {
  const files = readdirSync(join(__dirname, '../../assets/models')).filter(file => file.endsWith('.glb'));
  assert.equal(files.length, 13);
  for (const file of files) {
    const sku = 'EK-' + file.slice(2, 5);
    const source = readModel(file);
    const dimensions = inspectGlb(source, sku);
    const object = await new Promise((resolve, reject) =>
      new THREE.GLTFLoader().parse(source, '', result => resolve(result.scene), reject));
    const calibration = measureModel(THREE, object, dimensions);
    assert(calibration.width > 2 && calibration.width < 3, file);
    const fit = { widthMm: dimensions.frameTotalWidth, eyeHeightMm: -0.5 };
    const unitsPerMm = calibration.width / fit.widthMm;
    const offset = lensHeightAdjustment(fit, calibration.width, calibration.sightHeight);
    assert(offset > 0 && offset <= 12 * unitsPerMm, file);
    const alignedMm = (calibration.sightHeight + offset) / unitsPerMm;
    assert(Math.abs(alignedMm - fit.eyeHeightMm) < 0.1, file);
    assert.equal(lensHeightAdjustment({ ...fit, eyeHeightMm: 40 }, calibration.width, calibration.sightHeight),
      12 * unitsPerMm);
    assert.equal(lensHeightAdjustment({ ...fit, eyeHeightMm: -40 }, calibration.width, calibration.sightHeight),
      -12 * unitsPerMm);
    // Fit-height slider translates the group, not its calibrated lens position.
    assert.equal(lensHeightAdjustment({ ...fit, y: 80 }, calibration.width, calibration.sightHeight), offset);
    assert(calibration.frontDepth > 0 && calibration.frontDepth < 0.15, file);
    assert(Math.abs(calibration.bridge.x) < 0.04 && calibration.bridge.y > 0.1
      && Math.abs(calibration.bridge.z) < 0.08, file);
  }
});

test('the face depth cap stays behind the rotated frame, even with noisy outer cheek depths', () => {
  const width = 680, height = 420, distance = height / (2 * Math.tan(46 * Math.PI / 360));
  const clearance = 4.5;
  for (const yaw of [-0.7, -0.38, 0, 0.38, 0.7]) {
    for (const pitch of [-0.35, 0, 0.28]) {
      const forward = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
      const fit = { x: 310, y: 195, basis: { forward } };
      for (const [x, y] of [[235, 196], [403, 188], [364, 120], [280, 230]]) {
        const limit = faceDepthLimit(x, y, fit, width, height, distance, clearance);
        const [wx, wy, wz] = unproject(x, y, limit, width, height, distance);
        const depth = forward[0] * (wx - (fit.x - width / 2))
          + forward[1] * (wy - (height / 2 - fit.y)) + forward[2] * wz;
        assert(Math.abs(depth + clearance) < 1e-8);
      }
    }
  }
  assert.equal(faceDepthLimit(width, height / 2, { x: 310, y: 195, basis: { forward: [1, 0, 0] } },
    width, height, distance, clearance), null);
});

test('wrong or unsupported SKU paths and wrong or truncated GLB content are rejected', () => {
  assert.equal(modelPath({ sku: 'EK-902', asset3D: { modelUrl: 'assets/models/ek902.glb' } }), '/assets/models/ek902.glb');
  assert.equal(modelPath({ sku: 'EK-902', asset3D: { modelUrl: 'assets/models/ek007.glb' } }), null);
  assert.equal(modelPath({ sku: 'EK-MISSING' }), null);
  assert.throws(() => inspectGlb(readModel('ek902.glb'), 'EK-007'), /Uncalibrated/);
  assert.throws(() => inspectGlb(readModel('ek902.glb').slice(0, 25), 'EK-902'), /Invalid model/);
});

test('face-depth geometry projects to the same CSS point at multiple depths and viewports', () => {
  for (const [width, height] of [[360, 640], [780, 730], [1440, 900]]) {
    const distance = height / (2 * Math.tan(46 * Math.PI / 360));
    const x = width * 0.7;
    const y = height * 0.31;
    for (const z of [-60, 0, 80]) {
      const [wx, wy] = unproject(x, y, z, width, height, distance);
      const scale = distance / (distance - z);
      assert(Math.abs(wx * scale + width / 2 - x) < 1e-8);
      assert(Math.abs(height / 2 - wy * scale - y) < 1e-8);
    }
  }
});

test('Chromium restores the selected SKU after actual WebGL loss and protects both lens fronts', {
  skip: !process.env.QA_ORIGIN, timeout: 45000
}, async () => {
  const { chromium } = require('playwright');
  const origin = new URL(process.env.QA_ORIGIN);
  assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname));
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const fixture = new URL('/__vto_renderer_fixture', origin).href;
    await page.route(fixture, route => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><canvas></canvas>' }));
    await page.goto(fixture);
    for (const file of ['eyekart-three-shared', 'eyekart-vto-renderer']) {
      await page.addScriptTag({ url: new URL('/assets/js/' + file + '.js', origin).href });
    }
    const evidence = await page.evaluate(async () => {
      const frame = sku => ({ sku, asset3D: { modelUrl: 'assets/models/' + sku.toLowerCase().replace('-', '') + '.glb' } });
      const renderer = new EyeKartVtoRenderer(document.querySelector('canvas'));
      try {
        if (!await renderer.select(frame('EK-612'))) throw new Error('Original SKU missing');
        const width = 420, height = 320;
        const yaw = 0.38, c = Math.cos(yaw), s = Math.sin(yaw);
        const fit = { x: 210, y: 140, z: 0, frameWidth: 180, pxPerMm: 1.32,
          basis: { right: [c, 0, -s], up: [0, 1, 0], forward: [s, 0, c] } };
        const outline = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,
          152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
        const landmarks = [];
        landmarks[1] = { x: 210, y: 165, z: 9 };
        outline.forEach((id, i) => {
          const theta = i * 2 * Math.PI / outline.length;
          landmarks[id] = { x: 210 + 90 * Math.sin(theta), y: 165 - 110 * Math.cos(theta), z: -23 };
        });
        const face = { landmarks, projection: { point: p => p } };
        const snapshot = document.createElement('canvas');
        snapshot.width = width; snapshot.height = height;
        const ctx = snapshot.getContext('2d', { willReadFrequently: true });
        const sample = mask => {
          renderer.render(fit, width, height, mask);
          ctx.clearRect(0, 0, width, height);
          renderer.drawSnapshot(ctx, 0, 0, width, height);
          const data = ctx.getImageData(0, 0, width, height).data;
          let covered = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 8) covered++;
          return covered;
        };
        const uncovered = sample(null), covered = sample(face);
        const extension = renderer.renderer.getContext().getExtension('WEBGL_lose_context');
        if (!extension) throw new Error('Chromium lacks the WebGL context loss testing extension');
        const waitForStatus = target => new Promise(resolve => {
          renderer.onStatus = status => { if (status === target) resolve(); };
        });
        const lost = waitForStatus('context-lost');
        extension.loseContext();
        await lost;
        const cleared = !renderer.drawn;
        await renderer.select(frame('EK-902'));
        const restored = waitForStatus('ready');
        await new Promise(resolve => setTimeout(resolve, 100));
        extension.restoreContext();
        await restored;
        return { uncovered, covered, cleared, restoredSku: renderer.url, restoredPixels: sample(face) };
      } finally {
        renderer.dispose();
      }
    });
    assert(evidence.uncovered > 200 && evidence.covered > evidence.uncovered * 0.90);
    assert(evidence.covered <= evidence.uncovered);
    assert.equal(evidence.cleared, true);
    assert.equal(evidence.restoredSku, '/assets/models/ek902.glb');
    assert(evidence.restoredPixels > 200);
  } finally {
    await browser.close();
  }
});
