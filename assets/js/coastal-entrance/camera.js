// camera.js — tiny camera math for the coastal entrance (no three.js).
// Own implementation: column-major mat4 helpers + a drift camera that
// retreats one bay (60 m) per 40 s loop and accepts pointer drag.

export function mat4Identity() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function mat4Multiply(a, b) {
  // Returns a * b (column-major, as WebGPU expects).
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
}

export function mat4Perspective(fovY, aspect, near, far) {  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (far * near) / (near - far);
  return m;
}

export function mat4LookAt(eye, target, up) {
  const zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let zl = Math.hypot(zx, zy, zz);
  const z = [zx / zl, zy / zl, zz / zl];
  let xx = up[1] * z[2] - up[2] * z[1];
  let xy = up[2] * z[0] - up[0] * z[2];
  let xz = up[0] * z[1] - up[1] * z[0];
  const xl = Math.hypot(xx, xy, xz) || 1;
  const x = [xx / xl, xy / xl, xz / xl];
  const y = [
    z[1] * x[2] - z[2] * x[1],
    z[2] * x[0] - z[0] * x[2],
    z[0] * x[1] - z[1] * x[0],
  ];
  const m = new Float32Array(16);
  m[0] = x[0]; m[1] = y[0]; m[2] = z[0]; m[3] = 0;
  m[4] = x[1]; m[5] = y[1]; m[6] = z[1]; m[7] = 0;
  m[8] = x[2]; m[9] = y[2]; m[10] = z[2]; m[11] = 0;
  m[12] = -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]);
  m[13] = -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]);
  m[14] = -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]);
  m[15] = 1;
  return m;
}

/**
 * Drift camera.
 * World: x along the coast, z across the coast (row 0 of the heightmap is
 * the sea edge at z = -150 m; shoreline near z = 0; dunes inland z > 0).
 * The camera looks toward the sea (-z) and retreats inland (+z) at
 * 1.5 m/s — exactly one 60 m bay per 40 s loop — with a gentle lateral
 * drift. The loop wraps every 40 s; the world scrolls under the camera
 * so the retreat is seamless (see coastal.js: worldOffsetZ).
 */
export class DriftCamera {
  constructor() {
    this.fovY = (55 * Math.PI) / 180;
    this.near = 0.5;
    this.far = 900;
    // Drag state (orbit-style, damped).
    this.dragYaw = 0;
    this.dragPitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;
  }

  addDrag(dx, dy) {
    this.targetYaw = Math.max(-0.45, Math.min(0.45, this.targetYaw - dx * 0.0022));
    this.targetPitch = Math.max(-0.12, Math.min(0.18, this.targetPitch + dy * 0.0016));
  }

  resetDrag() {
    this.targetYaw = 0;
    this.targetPitch = 0;
  }

  /** Camera state at loop time t (seconds, 0..40). Returns { eye, viewProj, ... }. */
  update(t, aspect) {
    // Damping toward drag targets.
    this.dragYaw += (this.targetYaw - this.dragYaw) * 0.06;
    this.dragPitch += (this.targetPitch - this.dragPitch) * 0.06;
    const loopT = 40;
    const phase = (t % loopT) / loopT; // 0..1 per loop
    // Retreat: 60 m per loop inland (+z), starting just behind the
    // shoreline so the sea fills the frame.
    const retreat = phase * 60;
    const driftX = 6 * Math.sin((2 * Math.PI * phase) * 1) + 2 * Math.sin(phase * 9.1);
    const eye = [
      driftX,
      7.2 + 0.9 * Math.sin(2 * Math.PI * phase * 2),
      34 + retreat,
    ];
    // Look toward the sea and slightly down; drag adds yaw/pitch.
    const lookDist = 86;
    const yaw = this.dragYaw;
    const pitch = -0.10 + this.dragPitch;
    const target = [
      eye[0] + Math.sin(yaw) * lookDist,
      eye[1] + Math.tan(pitch) * lookDist - 6.5,
      eye[2] - Math.cos(yaw) * lookDist,
    ];
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    const proj = mat4Perspective(this.fovY, aspect, this.near, this.far);
    return {
      eye,
      viewProj: mat4Multiply(proj, view),
      // World scroll: terrain/water sampling offset so the 40 s loop is
      // seamless (coast repeats every 60 m bay; see DESIGN.md section 2).
      worldOffsetZ: retreat,
      phase,
    };
  }
}

// General 4x4 inverse (column-major), cofactor method.
export function mat4Inverse(m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (det === 0) return mat4Identity();
  det = 1 / det;
  const out = new Float32Array(16);
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}
