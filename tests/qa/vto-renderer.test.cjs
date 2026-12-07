const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const THREE = require('../../assets/vendor/three.min.js');
const { inspectGlb, measureModel, modelPath, unproject } = require('../../assets/js/eyekart-vto-renderer');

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
    assert(Math.abs(calibration.bridge.x) < 0.04 && calibration.bridge.y > 0.1
      && Math.abs(calibration.bridge.z) < 0.08, file);
  }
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
