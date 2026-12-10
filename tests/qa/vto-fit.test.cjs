const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createProjection, fitFace, smoothFit, frameWidthMm } = require('../../assets/js/eyekart-vto-fit');

const frame = { frameTotalWidth: 136, lensWidth: 50, bridge: 19 };
const base = { sourceWidth: 640, sourceHeight: 480, width: 640, height: 480 };
const anchors = {
  33: [-48, 0, 0], 133: [-16, 0, 0], 362: [16, 0, 0], 263: [48, 0, 0],
  168: [0, 3, 14], 6: [0, -3, 15], 10: [0, 60, 0], 152: [0, -75, 0],
  234: [-70, -12, 0], 454: [70, -12, 0]
};
const close = (actual, expected, tolerance = 1e-9) => assert(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
const closeAll = (actual, expected) => actual.forEach((value, index) => close(value, expected[index]));

function face(transform = point => point) {
  const points = new Array(478);
  for (const [index, point] of Object.entries(anchors)) {
    const [x, y, z] = transform(point);
    points[index] = { x: 0.5 + x / 640, y: 0.5 - y / 480, z: -z / 640 };
  }
  return points;
}

function eulerRotation(yaw, pitch, roll) {
  return ([x, y, z]) => {
    // Three's YXZ Euler order, with right-handed +Y up and +Z facing the camera.
    const [cr, sr, cp, sp, cy, sy] = [Math.cos(roll), Math.sin(roll), Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
    const rx = cr * x - sr * y;
    const ry = sr * x + cr * y;
    const pz = sp * ry + cp * z;
    return [cy * rx + sy * pz, cp * ry - sp * z, -sy * rx + cy * pz];
  };
}

test('cover crop and contain letterboxing map media edges and relative depth in CSS pixels', () => {
  const source = { sourceWidth: 640, sourceHeight: 480, width: 200, height: 200 };
  const topLeft = { x: 0, y: 0, z: -0.05 };
  const cover = createProjection(source).point(topLeft);
  close(cover.x, -(640 * (200 / 480) - 200) / 2);
  close(cover.y, 0);
  close(cover.z, 640 * (200 / 480) * 0.05);
  const contain = createProjection({ ...source, fit: 'contain', positionY: 0.25 }).point(topLeft);
  close(contain.x, 0);
  close(contain.y, 12.5);
  close(contain.z, 10);
  const portrait = createProjection({ sourceWidth: 480, sourceHeight: 640, width: 480, height: 320, positionY: 0 });
  close(portrait.point({ x: 0.5, y: 0.25 }).y, 160);
});

test('non-centered media is mirrored once around the CSS content box', () => {
  const source = { ...base, width: 200, height: 400, positionX: 0.2 };
  const point = { x: 0.25, y: 0.4, z: -0.1 };
  const a = createProjection(source).point(point);
  const b = createProjection({ ...source, mirror: true }).point(point);
  close(a.x + b.x, source.width);
  close(a.y, b.y);
  close(a.z, b.z);
});

test('old 190 px baseline varies inversely with DPR while corrected sizing stays invariant', () => {
  // At frontal 136 mm and no ratio clamp, old frame width remained 190 on
  // every backing buffer. Converting that to CSS shrank it by 50% at DPR 2
  // and 66.7% at DPR 3, even though the face occupies the same CSS width.
  const legacy = (css, dpr) => 190 * ((0.173 * css * dpr) / (0.173 * css * dpr)) / dpr;
  assert.deepEqual([1, 2, 3].map(dpr => legacy(640, dpr)), [190, 95, 190 / 3]);
  const landmarks = face();
  for (const dpr of [1, 2, 3]) {
    const fitted = fitFace(landmarks, createProjection({ ...base, dpr }), frame);
    close(fitted.frameWidth, 136);
  }
  const small = fitFace(landmarks, createProjection({ ...base, width: 320, height: 240 }), frame);
  close(small.frameWidth / 320, 136 / 640);
  close(small.x, 160);
});

test('frame sizing follows catalog dimensions, wearer distance and broad face proportions', () => {
  const projection = createProjection(base);
  const normal = fitFace(face(), projection, frame);
  const narrowerFrame = fitFace(face(), projection, { lensWidth: 47, bridge: 18 });
  close(narrowerFrame.frameWidth / normal.frameWidth, 124 / 136);
  const closer = fitFace(face(p => p.map(value => 1.3 * value)), projection, frame);
  close(closer.frameWidth / normal.frameWidth, 1.3);
  const wideCheeks = fitFace(face(([x, y, z]) => [Math.abs(x) === 70 ? x * 1.15 : x, y, z]), projection, frame);
  assert(wideCheeks.frameWidth > normal.frameWidth);
  assert(frameWidthMm({ lensWidth: 0, bridge: 12 }) === null);
});

test('pose uses a right-handed basis without applying yaw narrowing twice', () => {
  const projection = createProjection(base);
  const turn = eulerRotation(0.48, 0.2, -0.15);
  const normal = fitFace(face(), projection, frame);
  const fitted = fitFace(face(turn), projection, frame);
  closeAll(fitted.basis.right, turn([1, 0, 0]));
  closeAll(fitted.basis.up, turn([0, 1, 0]));
  closeAll(fitted.basis.forward, turn([0, 0, 1]));
  close(normal.frameWidth, fitted.frameWidth);
  close(normal.eyeHeightMm, -0.48);
  close(fitted.eyeHeightMm, normal.eyeHeightMm);
  const reflected = fitFace(face(turn), createProjection({ ...base, mirror: true }), frame);
  close(fitted.yaw, -reflected.yaw);
  close(fitted.roll, -reflected.roll);
  close(fitted.pitch, reflected.pitch);
  close(reflected.eyeHeightMm, fitted.eyeHeightMm);
  close(fitted.x + reflected.x, base.width);
});

test('gaze changes do not shift the frame, invalid anchors hide it, and no iris landmarks are required', () => {
  const projection = createProjection(base);
  const landmarks = face();
  const fitted = fitFace(landmarks, projection, frame);
  landmarks[468] = { x: 0.7, y: 0.4, z: 0.2 };
  landmarks[473] = { x: 0.2, y: 0.3, z: -0.2 };
  assert.deepEqual(fitFace(landmarks, projection, frame), fitted);
  landmarks[168] = { x: NaN, y: 0.4 };
  assert.equal(fitFace(landmarks, projection, frame), null);
  assert.equal(createProjection({ ...base, sourceHeight: 0 }), null);
  assert.equal(fitFace(face(eulerRotation(Math.PI / 2, 0, 0)), projection, frame), null);
});

test('adaptive filtering attenuates jitter, responds to motion, and resets after a gap', () => {
  const projection = createProjection(base);
  const previous = fitFace(face(), projection, frame);
  const jitter = fitFace(face(([x, y, z]) => [x + 0.24, y, z]), projection, frame);
  const moved = fitFace(face(([x, y, z]) => [x + 40, y, z]), projection, frame);
  const rotation = fitFace(face(eulerRotation(0.6, 0, 0)), projection, frame);
  const smallResponse = smoothFit(previous, jitter, 33);
  const largeResponse = smoothFit(previous, moved, 33);
  const angularResponse = smoothFit(previous, rotation, 33);
  assert((smallResponse.x - previous.x) / (jitter.x - previous.x) < 0.5);
  assert((largeResponse.x - previous.x) / (moved.x - previous.x) > 0.8);
  assert(angularResponse.yaw > 0.4 && angularResponse.yaw < rotation.yaw);
  assert.equal(smoothFit(previous, moved, 250), moved);
  assert.equal(smoothFit(previous, null, 33), null);
});
