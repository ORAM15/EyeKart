// coastal.js — bootstrap + lifecycle for the coastal entrance (our own code).
//
// Owns WebGPU detection, device + pipeline setup, the frame loop, adaptive
// resolution, quality tiers, reduced-motion support, error recovery and a
// clean teardown API (stop() / dispose()). No three.js anywhere in this
// module; the camera math is in camera.js.
//
// Data: tries the real packed dunes (assets/coastal/data/dunes.bin.gz)
// and falls back to the clearly-marked synthetic fixture from
// data-loader.js when the real data has not landed yet. `dataSource`
// reports which one is live ('real' | 'synthetic').
//
// Deviations from DESIGN.md recorded here (see also TEST-REPORT.md):
//  - DecompressionStream runs on the main thread, not in workers
//    (CSP/simplicity; a one-off ~9 MB unpack).
//  - Mist integrates 16 steps, not 30 (half resolution + dither).
//  - The water mesh is 352 wide (same as terrain) and samples the
//    240-wide sim with clamped x outside the sim band.

import { DUNE, loadDunes, generateSyntheticDunes, uploadDunes } from './data-loader.js';
import { DriftCamera, mat4Inverse } from './camera.js';
import { showFallback } from './fallback.js';

const SUN_DIR = [-0.30, 0.1305, -0.945]; // low sun over the sea, ahead-left
const SUN_ELEV_TAN = 0.13165; // tan(7.5 deg)
const LOOP_T = 40;
const SIM_W = 240;
const SIM_H = 400;

async function fetchText(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`fetch ${url} -> HTTP ${res.status}`);
  return res.text();
}

// --- CPU mirror of the shader's terrain height (for walker placement) ---
function samplePackHeight(pack, x, z, keyF) {
  const colF = (x + 132) / 0.75;
  const rowF = (z + 150) / 0.75;
  const k = Math.floor(keyF) % 32;
  const k1 = (k + 1) % 32;
  const f = keyF - Math.floor(keyF);
  const bc = Math.max(0, Math.min(43, Math.floor(colF / 8)));
  const br = Math.max(0, Math.min(49, Math.floor(rowF / 8)));
  const dCells = (pack.moves[k][br * pack.mcols + bc] / 2);
  const at = (layer, cf, rf) => {
    const c0 = Math.max(0, Math.min(351, Math.floor(cf)));
    const r0 = Math.max(0, Math.min(399, Math.floor(rf)));
    const c1 = Math.min(c0 + 1, 351);
    const r1 = Math.min(r0 + 1, 399);
    const fx = Math.max(0, Math.min(1, cf - Math.floor(cf)));
    const fz = Math.max(0, Math.min(1, rf - Math.floor(rf)));
    const L = pack.heights[layer];
    const h00 = L[r0 * 352 + c0], h10 = L[r0 * 352 + c1];
    const h01 = L[r1 * 352 + c0], h11 = L[r1 * 352 + c1];
    return ((h00 + (h10 - h00) * fx) + ((h01 + (h11 - h01) * fx) - (h00 + (h10 - h00) * fx)) * fz) * 0.001 + pack.h0;
  };
  let h = at(k, colF, rowF + dCells * f) * (1 - f) + at(k1, colF, rowF - dCells * (1 - f)) * f;
  if (h > 0) h *= DUNE.EXAGGERATION;
  return h;
}

// --- walker mesh: primitives, built on the CPU ---------------------------
// Attributes per vertex: x, y, z, part (0 body, 1 head, 2 legL, 3 legR, 4 scarf).
function buildWalkerMesh() {
  const v = [];
  const quad = (a, b, c, d, part) => {
    v.push(...a, part, ...b, part, ...c, part, ...a, part, ...c, part, ...d, part);
  };
  const box = (cx, cy, cz, sx, sy, sz, part) => {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], part); // front
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], part); // back
    quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], part); // top
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], part); // bottom
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], part); // left
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], part); // right
  };
  box(0, 1.25, 0, 0.44, 0.62, 0.30, 0); // coat / body
  box(0, 1.68, 0, 0.22, 0.24, 0.22, 1); // head
  box(-0.11, 0.48, 0, 0.16, 0.95, 0.20, 2); // left leg
  box(0.11, 0.48, 0, 0.16, 0.95, 0.20, 3); // right leg
  // Scarf: ribbon trailing behind (-z), 4 segments, drooping slightly.
  const w = 0.09;
  let z = -0.15, y = 1.52;
  for (let s = 0; s < 4; s++) {
    const z2 = z - 0.20;
    const y2 = y - 0.06 - s * 0.03;
    quad([-w, y, z], [w, y, z], [w, y2, z2], [-w, y2, z2], 4);
    z = z2; y = y2;
  }
  return new Float32Array(v);
}

// --- grid index buffer ----------------------------------------------------
function buildGridIndices(W, H) {
  const idx = new Uint32Array((W - 1) * (H - 1) * 6);
  let o = 0;
  for (let r = 0; r < H - 1; r++) {
    for (let c = 0; c < W - 1; c++) {
      const a = r * W + c, b = a + 1, d = a + W, e = d + 1;
      idx[o++] = a; idx[o++] = d; idx[o++] = b;
      idx[o++] = b; idx[o++] = d; idx[o++] = e;
    }
  }
  return idx;
}

function buildGridPositions(W, H) {
  const pos = new Float32Array(W * H * 2);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      pos[(r * W + c) * 2] = c;
      pos[(r * W + c) * 2 + 1] = r;
    }
  }
  return pos;
}

// --- cloud-shadow texture (own noise, generated on a canvas) --------------
function makeCloudsTexture(device) {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S; canvas.height = S;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const n = noise(x * 0.012, y * 0.012) * 0.65 + noise(x * 0.045 + 31, y * 0.045) * 0.35;
      // Soft cloud shadows: mostly clear sky (1.0), darker under clouds.
      const v = Math.max(0, Math.min(255, Math.round(255 * (0.55 + 0.45 * Math.min(1, (n - 0.35) * 2.2)))));
      const o = (y * S + x) * 4;
      img.data[o] = v; img.data[o + 1] = v; img.data[o + 2] = v; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = device.createTexture({
    label: 'cloud shadows',
    size: [S, S],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.copyExternalImageToTexture(
    { source: canvas },
    { texture: tex },
    [S, S],
  );
  return tex;
}

// ===========================================================================
export class CoastalEntrance {
  constructor(options = {}) {
    this.options = {
      dataUrl: '/assets/coastal/data/dunes.bin.gz',
      posterUrl: '/assets/coastal/data/poster.png',
      autoplay: true,
      onStats: null,
      onState: null,
      ...options,
    };
    this.state = 'idle'; // idle | loading | live | poster | error
    this.dataSource = null;
    this._raf = 0;
    this._disposed = false;
    this._camera = new DriftCamera();
    this._scale = 1.0;
    this._tier = 'high';
    this._frameMsEma = 0; // 0 until the first live frame is measured
    this._fpsEma = 0;
    this._simTime = 0;
    this._walkPhase = 0;
    this._lastT = 0;
    this._reinitTried = false;
    this._firstFrame = false;
    this._paused = false;
    this._boundResize = () => this._resize();
    this._boundVisibility = () => {
      if (document.hidden) this.pause();
      else if (this.state === 'live' && this.options.autoplay) this.resume();
    };
    this._boundPointerDown = (e) => this._onPointerDown(e);
    this._boundPointerMove = (e) => this._onPointerMove(e);
    this._boundPointerUp = () => { this._dragging = false; };
  }

  _setState(s, info) {
    this.state = s;
    if (this.options.onState) this.options.onState(s, info);
  }

  // --- mount ---------------------------------------------------------------
  async mount(container) {
    if (this._disposed) throw new Error('CoastalEntrance: disposed');
    this.container = container;
    this._setState('loading');
    // Poster first: a coherent frame immediately, whatever happens next.
    this._poster = showFallback(container, {
      posterUrl: this.options.posterUrl,
      label: 'Loading the coast…',
      interactive: false,
    });
    // Reduced motion: stay on the poster, never start the GPU.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this._poster.setLabel('Coastal entrance (still image — reduced motion)');
      this._setState('poster', { reason: 'reduced-motion' });
      return this;
    }
    try {
      await this._initGPU();
    } catch (err) {
      console.warn('[coastal] WebGPU init failed, staying on poster:', err);
      this._poster.setLabel('Coastal entrance (still image — live view unavailable)');
      this._setState('poster', { reason: 'webgpu-unavailable', error: String(err) });
      return this;
    }
    this._setState('live');
    this._resize();
    window.addEventListener('resize', this._boundResize);
    document.addEventListener('visibilitychange', this._boundVisibility);
    this._lastT = performance.now();
    if (this.options.autoplay) this._loop(this._lastT);
    return this;
  }

  async _initGPU() {
    if (!navigator.gpu) throw new Error('navigator.gpu is not available');
    // Try a hardware adapter first, then the software fallback adapter
    // (SwiftShader) — some machines only offer the latter.
    let adapter = await navigator.gpu.requestAdapter();
    if (!adapter) adapter = await navigator.gpu.requestAdapter({ forceFallbackAdapter: true });
    if (!adapter) throw new Error('requestAdapter returned null (no WebGPU adapter)');
    this._adapter = adapter;
    // Quality tier: a fallback (software) adapter starts low.
    this._tier = adapter.isFallbackAdapter ? 'low' : 'high';
    this._scale = this._tier === 'low' ? 0.6 : 1.0;
    const device = await adapter.requestDevice();
    this._device = device;
    device.lost.then((info) => {
      if (this._disposed) return;
      console.warn('[coastal] device lost:', info);
      this._onDeviceLost();
    });

    // Data (real if it has landed, synthetic fixture otherwise).
    let pack;
    try {
      pack = await loadDunes(this.options.dataUrl);
      this.dataSource = 'real';
    } catch (err) {
      console.info('[coastal] real dune data not available, using synthetic fixture:', err.message);
      pack = generateSyntheticDunes();
      this.dataSource = 'synthetic';
    }
    this._pack = pack;

    // Canvas.
    const canvas = document.createElement('canvas');
    canvas.className = 'coastal-canvas';
    canvas.setAttribute('aria-label', 'Animated coastal scene');
    this.container.appendChild(canvas);
    this._canvas = canvas;
    canvas.addEventListener('pointerdown', this._boundPointerDown);
    window.addEventListener('pointermove', this._boundPointerMove);
    window.addEventListener('pointerup', this._boundPointerUp);
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('webgpu canvas context unavailable');
    this._context = context;
    this._canvasFormat = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format: this._canvasFormat, alphaMode: 'opaque' });

    // Shaders.
    const [simCode, renderCode, airCode, postCode] = await Promise.all([
      fetchText(new URL('./sim.wgsl', import.meta.url)),
      fetchText(new URL('./render.wgsl', import.meta.url)),
      fetchText(new URL('./air.wgsl', import.meta.url)),
      fetchText(new URL('./post.wgsl', import.meta.url)),
    ]);
    const simModule = device.createShaderModule({ label: 'sim', code: simCode });
    const renderModule = device.createShaderModule({ label: 'render', code: renderCode });
    const airModule = device.createShaderModule({ label: 'air', code: airCode });
    const postModule = device.createShaderModule({ label: 'post', code: postCode });
    // Surface shader compile errors loudly instead of failing silently.
    for (const [name, mod] of [['sim', simModule], ['render', renderModule], ['air', airModule], ['post', postModule]]) {
      const info = await mod.getCompilationInfo();
      const errors = info.messages.filter((m) => m.type === 'error');
      if (errors.length) {
        throw new Error(`WGSL ${name}: ${errors.map((e) => `line ${e.lineNum}: ${e.message}`).join('; ')}`);
      }
    }

    // Textures.
    const { heightTex, moveTex } = uploadDunes(device, pack);
    this._heightTex = heightTex;
    this._moveTex = moveTex;
    this._cloudsTex = makeCloudsTexture(device);
    const simDesc = {
      size: [SIM_W, SIM_H],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    };
    this._simA = device.createTexture({ ...simDesc, label: 'sim A' });
    this._simB = device.createTexture({ ...simDesc, label: 'sim B' });
    const shadowDesc = {
      size: [DUNE.W, DUNE.H],
      format: 'r32float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    };
    this._shadowA = device.createTexture({ ...shadowDesc, label: 'shadow A' });
    this._shadowB = device.createTexture({ ...shadowDesc, label: 'shadow B' });

    // Buffers. NOTE on writeBuffer timing: queue.writeBuffer calls are
    // executed in order relative to later submits, so a buffer written
    // twice before one submit only holds the LAST value. Anything that
    // varies within a frame (shadow step, walker mirror) therefore gets
    // one slot per variant, written once, and bind groups with static
    // offsets — never two writes to the same bytes in one frame.
    this._globalsBuf = device.createBuffer({ size: 192, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._simParamsBuf = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._shadowParamsBuf = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._walkerBuf = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._postBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._writeSimParams();
    // Shadow step values, one 16-byte slot per doubling pass.
    {
      const sp = new Float32Array(32);
      for (let k = 0; k < 8; k++) {
        sp[k * 4] = 1 << k;
        sp[k * 4 + 1] = SUN_ELEV_TAN;
      }
      device.queue.writeBuffer(this._shadowParamsBuf, 0, sp);
    }

    // Samplers.
    this._sampler = device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'repeat', addressModeV: 'repeat',
    });

    // Meshes.
    const gridPos = buildGridPositions(DUNE.W, DUNE.H);
    this._gridBuf = device.createBuffer({ size: gridPos.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this._gridBuf, 0, gridPos);
    const gridIdx = buildGridIndices(DUNE.W, DUNE.H);
    this._gridIdxBuf = device.createBuffer({ size: gridIdx.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this._gridIdxBuf, 0, gridIdx);
    this._gridIdxCount = gridIdx.length;
    const walkerVerts = buildWalkerMesh();
    this._walkerBuf2 = device.createBuffer({ size: walkerVerts.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this._walkerBuf2, 0, walkerVerts);
    this._walkerVertCount = walkerVerts.length / 4;

    // Bind group layouts (explicit, shared across pipelines).
    const uintTex = { sampleType: 'uint', viewDimension: '2d-array' };
    const floatTex = { sampleType: 'float', viewDimension: '2d' };
    const unfilterableTex = { sampleType: 'unfilterable-float', viewDimension: '2d' };
    this._layoutRender = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, texture: uintTex },
        { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, texture: uintTex },
        { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: floatTex },
        { binding: 4, visibility: GPUShaderStage.VERTEX, texture: unfilterableTex },
        { binding: 5, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: floatTex },
        { binding: 6, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this._layoutSimGlobals = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: uintTex },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: uintTex },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ],
    });
    this._layoutSimState = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'read-only', format: 'rgba16float' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba16float' } },
      ],
    });
    this._layoutShadow = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'read-only', format: 'r32float' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'r32float' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ],
    });
    this._layoutWalker = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });
    this._layoutAir = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: floatTex },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float', viewDimension: '2d' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: floatTex },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: floatTex },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this._layoutPost = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: floatTex },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });

    // Bind groups (render group 0 is rebuilt when the sim/shadow ping-pong flips).
    this._simGlobalsBG = device.createBindGroup({
      layout: this._layoutSimGlobals,
      entries: [
        { binding: 0, resource: { buffer: this._globalsBuf } },
        { binding: 1, resource: this._heightTex.createView() },
        { binding: 2, resource: this._moveTex.createView() },
        { binding: 3, resource: { buffer: this._simParamsBuf } },
      ],
    });
    this._simBG_AB = device.createBindGroup({
      layout: this._layoutSimState,
      entries: [
        { binding: 0, resource: this._simA.createView() },
        { binding: 1, resource: this._simB.createView() },
      ],
    });
    this._simBG_BA = device.createBindGroup({
      layout: this._layoutSimState,
      entries: [
        { binding: 0, resource: this._simB.createView() },
        { binding: 1, resource: this._simA.createView() },
      ],
    });
    this._shadowBG_AB = [];
    this._shadowBG_BA = [];
    for (let k = 0; k < 8; k++) {
      const paramSlot = { buffer: this._shadowParamsBuf, offset: k * 16, size: 16 };
      this._shadowBG_AB.push(device.createBindGroup({
        layout: this._layoutShadow,
        entries: [
          { binding: 0, resource: this._shadowA.createView() },
          { binding: 1, resource: this._shadowB.createView() },
          { binding: 2, resource: paramSlot },
        ],
      }));
      this._shadowBG_BA.push(device.createBindGroup({
        layout: this._layoutShadow,
        entries: [
          { binding: 0, resource: this._shadowB.createView() },
          { binding: 1, resource: this._shadowA.createView() },
          { binding: 2, resource: paramSlot },
        ],
      }));
    }
    // Group 0 for the shadow passes: globals + heights + moves only.
    // (The render group 0 also binds the shadow texture as sampled,
    // which would clash with the shadow storage writes in the same pass.)
    this._layoutShadowGlobals = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: uintTex },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: uintTex },
      ],
    });
    this._shadowGlobalsBG = device.createBindGroup({
      layout: this._layoutShadowGlobals,
      entries: [
        { binding: 0, resource: { buffer: this._globalsBuf } },
        { binding: 1, resource: this._heightTex.createView() },
        { binding: 2, resource: this._moveTex.createView() },
      ],
    });
    this._walkerBG = device.createBindGroup({
      layout: this._layoutWalker,
      entries: [{ binding: 0, resource: { buffer: this._walkerBuf, offset: 0, size: 32 } }],
    });
    this._walkerMirrorBG = device.createBindGroup({
      layout: this._layoutWalker,
      entries: [{ binding: 0, resource: { buffer: this._walkerBuf, offset: 32, size: 32 } }],
    });
    this._renderBG = device.createBindGroup({
      layout: this._layoutRender,
      entries: [
        { binding: 0, resource: { buffer: this._globalsBuf } },
        { binding: 1, resource: this._heightTex.createView() },
        { binding: 2, resource: this._moveTex.createView() },
        { binding: 3, resource: this._simA.createView() },
        { binding: 4, resource: this._shadowA.createView() },
        { binding: 5, resource: this._cloudsTex.createView() },
        { binding: 6, resource: this._sampler },
      ],
    });

    // Pipelines.
    const vertexGrid = {
      module: renderModule,
      entryPoint: 'terrainVert',
      buffers: [{ arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }],
    };
    const fragTwoTargets = {
      module: renderModule,
      targets: [
        { format: 'rgba16float' },
        { format: 'r32float', blend: { color: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' } } },
      ],
    };
    const depthOn = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };
    const layoutRenderOnly = device.createPipelineLayout({ bindGroupLayouts: [this._layoutRender] });
    this._skyPipeline = device.createRenderPipeline({
      layout: layoutRenderOnly,
      vertex: { module: renderModule, entryPoint: 'skyVert', buffers: [] },
      fragment: { module: renderModule, entryPoint: 'skyFrag', targets: fragTwoTargets.targets },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
    });
    this._terrainPipeline = device.createRenderPipeline({
      layout: layoutRenderOnly,
      vertex: vertexGrid,
      fragment: { ...fragTwoTargets, entryPoint: 'terrainFrag' },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: depthOn,
    });
    this._waterPipeline = device.createRenderPipeline({
      layout: layoutRenderOnly,
      vertex: { ...vertexGrid, entryPoint: 'waterVert' },
      fragment: { ...fragTwoTargets, entryPoint: 'waterFrag' },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: depthOn,
    });
    // Walker uniforms live in group 2, so the pipeline layout needs a
    // (empty) group 1 slot.
    const layoutEmpty = device.createBindGroupLayout({ entries: [] });
    const layoutWalker = device.createPipelineLayout({ bindGroupLayouts: [this._layoutRender, layoutEmpty, this._layoutWalker] });
    const walkerVertex = {
      module: renderModule,
      entryPoint: 'walkerVert',
      buffers: [{
        arrayStride: 16,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32' },
        ],
      }],
    };
    const walkerFrag = { module: renderModule, entryPoint: 'walkerFrag', targets: fragTwoTargets.targets };
    this._walkerPipeline = device.createRenderPipeline({
      layout: layoutWalker,
      vertex: walkerVertex,
      fragment: walkerFrag,
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: depthOn,
    });
    const walkerFragBlend = {
      module: renderModule,
      entryPoint: 'walkerFrag',
      targets: [
        { format: 'rgba16float', blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' } } },
        { format: 'r32float', blend: { color: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' } } },
      ],
    };
    this._walkerMirrorPipeline = device.createRenderPipeline({
      layout: layoutWalker,
      vertex: walkerVertex,
      fragment: walkerFragBlend,
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
    });
    this._simClearPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this._layoutSimGlobals, this._layoutSimState] }),
      compute: { module: simModule, entryPoint: 'clearState' },
    });
    this._simStepPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this._layoutSimGlobals, this._layoutSimState] }),
      compute: { module: simModule, entryPoint: 'step' },
    });
    this._shadowInitPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this._layoutShadowGlobals, this._layoutShadow] }),
      compute: { module: renderModule, entryPoint: 'shadowInit' },
    });
    this._shadowPassPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this._layoutShadowGlobals, this._layoutShadow] }),
      compute: { module: renderModule, entryPoint: 'shadowPass' },
    });
    this._airPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this._layoutAir] }),
      vertex: { module: airModule, entryPoint: 'airVert', buffers: [] },
      fragment: { module: airModule, entryPoint: 'airFrag', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });
    this._postPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this._layoutPost] }),
      vertex: { module: postModule, entryPoint: 'postVert', buffers: [] },
      fragment: { module: postModule, entryPoint: 'postFrag', targets: [{ format: this._canvasFormat }] },
      primitive: { topology: 'triangle-list' },
    });

    // Initialise the sim state (still water at sea level).
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this._simClearPipeline);
    pass.setBindGroup(0, this._simGlobalsBG);
    pass.setBindGroup(1, this._simBG_AB);
    pass.dispatchWorkgroups(Math.ceil(SIM_W / 16), Math.ceil(SIM_H / 16));
    pass.end();
    device.queue.submit([enc.finish()]);
    await device.queue.onSubmittedWorkDone();
  }

  _writeSimParams() {
    const buf = new ArrayBuffer(160);
    const f = new Float32Array(buf);
    f[0] = 1 / 120; // dt
    f[1] = 0; // time (unused; sim time lives in Globals)
    f[2] = 0.75; // cell
    for (let n = 1; n <= 7; n++) {
      const om = (2 * Math.PI * (7 * n / 8)) / 40;
      const i = n - 1;
      f[4 + i] = om;
      f[11 + i] = 0.28 / Math.pow(n, 0.8);
      f[18 + i] = (om * om) / 9.81;
      f[25 + i] = (n - 4) * 0.05;
      f[32 + i] = n * 1.7;
    }
    this._device.queue.writeBuffer(this._simParamsBuf, 0, buf);
  }

  // --- resize / render targets ---------------------------------------------
  _resize() {
    if (!this._device || !this._canvas) return;
    const w = Math.max(2, Math.floor(this.container.clientWidth));
    const h = Math.max(2, Math.floor(this.container.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.floor(w * dpr);
    const ch = Math.floor(h * dpr);
    if (this._canvas.width !== cw || this._canvas.height !== ch) {
      this._canvas.width = cw;
      this._canvas.height = ch;
    }
    this._canvas.style.width = `${w}px`;
    this._canvas.style.height = `${h}px`;
    this._cssW = w; this._cssH = h;
    this._dpr = dpr;
    this._makeTargets();
  }

  _makeTargets() {
    const device = this._device;
    const rw = Math.max(2, Math.floor(this._canvas.width * this._scale));
    const rh = Math.max(2, Math.floor(this._canvas.height * this._scale));
    if (this._sceneTex && this._sceneTex.width === rw && this._sceneTex.height === rh) return;
    for (const t of [this._sceneTex, this._depthTex, this._depthStencil, this._airTex]) {
      if (t) t.destroy();
    }
    this._sceneTex = device.createTexture({
      size: [rw, rh], format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this._depthTex = device.createTexture({
      size: [rw, rh], format: 'r32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this._depthStencil = device.createTexture({
      size: [rw, rh], format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this._airTex = device.createTexture({
      size: [Math.max(2, rw >> 1), Math.max(2, rh >> 1)], format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this._airBG = device.createBindGroup({
      layout: this._layoutAir,
      entries: [
        { binding: 0, resource: { buffer: this._globalsBuf } },
        { binding: 1, resource: this._sceneTex.createView() },
        { binding: 2, resource: this._depthTex.createView() },
        { binding: 3, resource: this._simA.createView() },
        { binding: 4, resource: this._cloudsTex.createView() },
        { binding: 5, resource: this._sampler },
      ],
    });
    this._postBG = device.createBindGroup({
      layout: this._layoutPost,
      entries: [
        { binding: 0, resource: this._airTex.createView() },
        { binding: 1, resource: this._sampler },
        { binding: 2, resource: { buffer: this._postBuf } },
      ],
    });
  }

  // --- frame loop ------------------------------------------------------------
  _loop(now) {
    if (this._disposed || this._paused) return;
    this._raf = requestAnimationFrame((t) => this._loop(t));
    const dtReal = Math.min(0.1, Math.max(0.0001, (now - this._lastT) / 1000));
    this._lastT = now;
    const frameStart = performance.now();
    try {
      this._frame(dtReal);
    } catch (err) {
      console.error('[coastal] frame failed:', err);
      this._onFrameError(err);
      return;
    }
    const frameMs = performance.now() - frameStart;
    // Stats + adaptive resolution (0.5–1.0 by measured frame time).
    // Adaptation starts after 30 frames so the EMA is meaningful.
    this._frameCount = (this._frameCount || 0) + 1;
    this._frameMsEma = this._frameMsEma * 0.9 + frameMs * 0.1;
    this._fpsEma = this._fpsEma * 0.95 + (1 / Math.max(dtReal, 0.001)) * 0.05;
    if (this._frameCount > 30) {
      if (this._frameMsEma > 20 && this._scale > 0.5) {
        this._scale = Math.max(0.5, this._scale - 0.1);
        this._makeTargets();
      } else if (this._frameMsEma < 11 && this._scale < 1.0) {
        this._scale = Math.min(1.0, this._scale + 0.05);
        this._makeTargets();
      }
    }
    if (this.options.onStats) {
      this.options.onStats({
        fps: this._fpsEma,
        frameMs: this._frameMsEma,
        tier: this._tier,
        scale: this._scale,
        dataSource: this.dataSource,
      });
    }
    if (!this._firstFrame) {
      this._firstFrame = true;
      if (this._poster) this._poster.hide();
      this._canvas.style.opacity = '1';
    }
  }

  _frame(dtReal) {
    const device = this._device;
    this._simTime += dtReal;
    this._walkPhase += dtReal * (2 * Math.PI * 36) / LOOP_T; // 36 walk cycles per loop
    const loopT = this._simTime % LOOP_T;
    const keyF = (loopT / LOOP_T) * DUNE.KEYS;
    const aspect = this._cssW / this._cssH;
    const cam = this._camera.update(this._simTime, aspect);

    // Globals uniform (192 bytes, layout must match sim.wgsl/render.wgsl).
    const g = new Float32Array(48);
    const invViewProj = mat4Inverse(cam.viewProj);
    g.set(cam.viewProj, 0);
    g.set(invViewProj, 16);
    g.set(cam.eye, 32);
    g[35] = this._simTime;
    g.set(SUN_DIR, 36);
    g[39] = SUN_ELEV_TAN;
    g[40] = keyF;
    g[41] = DUNE.EXAGGERATION;
    g[42] = cam.worldOffsetZ;
    g[43] = cam.phase;
    g[44] = this._simTime;
    device.queue.writeBuffer(this._globalsBuf, 0, g);

    const enc = device.createCommandEncoder();

    // Sim: 2 substeps per frame (120 steps/s at 60 fps).
    for (let s = 0; s < 2; s++) {
      const pass = enc.beginComputePass();
      pass.setPipeline(this._simStepPipeline);
      pass.setBindGroup(0, this._simGlobalsBG);
      pass.setBindGroup(1, s === 0 ? this._simBG_AB : this._simBG_BA);
      pass.dispatchWorkgroups(Math.ceil(SIM_W / 16), Math.ceil(SIM_H / 16));
      pass.end();
    }

    // Shadow heights: init + 8 doubling passes (1,2,4,...,128 cells).
    {
      const pass = enc.beginComputePass();
      pass.setPipeline(this._shadowInitPipeline);
      pass.setBindGroup(0, this._shadowGlobalsBG);
      pass.setBindGroup(1, this._shadowBG_AB[0]);
      pass.dispatchWorkgroups(Math.ceil(DUNE.W / 16), Math.ceil(DUNE.H / 16));
      pass.end();
    }
    for (let k = 0; k < 8; k++) {
      const pass = enc.beginComputePass();
      pass.setPipeline(this._shadowPassPipeline);
      pass.setBindGroup(0, this._shadowGlobalsBG);
      pass.setBindGroup(1, k % 2 === 0 ? this._shadowBG_AB[k] : this._shadowBG_BA[k]);
      pass.dispatchWorkgroups(Math.ceil(DUNE.W / 16), Math.ceil(DUNE.H / 16));
      pass.end();
    }

    // Walker uniforms: two slots in one buffer (normal at 0, mirror at 32),
    // written once each per frame (see the writeBuffer note in _initGPU).
    const wx = 6 * Math.sin(2 * Math.PI * cam.phase * 2 + 1);
    const wzWorld = cam.eye[2] - 86 + 4 * Math.sin(2 * Math.PI * cam.phase);
    const wzCoast = wzWorld - cam.worldOffsetZ;
    const wy = samplePackHeight(this._pack, wx, wzCoast, keyF);
    const walkerU = new Float32Array(8);
    walkerU[0] = wx; walkerU[1] = wy; walkerU[2] = wzWorld;
    walkerU[3] = this._walkPhase;
    walkerU[4] = 0; walkerU[5] = 1; // normal draw
    const walkerMirrorU = new Float32Array(8);
    walkerMirrorU[0] = wx; walkerMirrorU[1] = wy; walkerMirrorU[2] = wzWorld;
    walkerMirrorU[3] = this._walkPhase;
    walkerMirrorU[4] = 1; walkerMirrorU[5] = 0.22; // mirror draw
    device.queue.writeBuffer(this._walkerBuf, 0, walkerU);
    device.queue.writeBuffer(this._walkerBuf, 32, walkerMirrorU);

    // Main pass: sky -> terrain -> water -> walker reflection -> walker.
    const mainPass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: this._sceneTex.createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.55, g: 0.58, b: 0.62, a: 1 },
        },
        {
          view: this._depthTex.createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 900, g: 0, b: 0, a: 0 },
        },
      ],
      depthStencilAttachment: {
        view: this._depthStencil.createView(),
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    mainPass.setBindGroup(0, this._renderBG);
    mainPass.setPipeline(this._skyPipeline);
    mainPass.draw(3);
    mainPass.setPipeline(this._terrainPipeline);
    mainPass.setVertexBuffer(0, this._gridBuf);
    mainPass.setIndexBuffer(this._gridIdxBuf, 'uint32');
    mainPass.drawIndexed(this._gridIdxCount);
    mainPass.setPipeline(this._waterPipeline);
    mainPass.setVertexBuffer(0, this._gridBuf);
    mainPass.setIndexBuffer(this._gridIdxBuf, 'uint32');
    mainPass.drawIndexed(this._gridIdxCount);
    // Walker reflection (mirrored, translucent, no depth write).
    mainPass.setPipeline(this._walkerMirrorPipeline);
    mainPass.setBindGroup(2, this._walkerMirrorBG);
    mainPass.setVertexBuffer(0, this._walkerBuf2);
    mainPass.draw(this._walkerVertCount);
    // Walker.
    mainPass.setPipeline(this._walkerPipeline);
    mainPass.setBindGroup(2, this._walkerBG);
    mainPass.setVertexBuffer(0, this._walkerBuf2);
    mainPass.draw(this._walkerVertCount);
    mainPass.end();

    // Air pass (half resolution).
    const airPass = enc.beginRenderPass({
      colorAttachments: [{
        view: this._airTex.createView(),
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
      }],
    });
    airPass.setPipeline(this._airPipeline);
    airPass.setBindGroup(0, this._airBG);
    airPass.draw(3);
    airPass.end();

    // Post pass to the canvas.
    const postU = new Float32Array([this._simTime, 1.15, 0, 0]);
    device.queue.writeBuffer(this._postBuf, 0, postU);
    const canvasTex = this._context.getCurrentTexture();
    const postPass = enc.beginRenderPass({
      colorAttachments: [{
        view: canvasTex.createView(),
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
      }],
    });
    postPass.setPipeline(this._postPipeline);
    postPass.setBindGroup(0, this._postBG);
    postPass.draw(3);
    postPass.end();

    device.queue.submit([enc.finish()]);
  }

  // --- controls ---------------------------------------------------------------
  pause() {
    if (this._paused) return;
    this._paused = true;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  resume() {
    if (!this._paused || this._disposed || this.state !== 'live') return;
    this._paused = false;
    this._lastT = performance.now();
    this._raf = requestAnimationFrame((t) => this._loop(t));
  }

  stop() {
    this.pause();
  }

  getStats() {
    return {
      fps: this._fpsEma,
      frameMs: this._frameMsEma,
      tier: this._tier,
      scale: this._scale,
      dataSource: this.dataSource,
      state: this.state,
    };
  }

  // --- pointer drag ------------------------------------------------------------
  _onPointerDown(e) {
    this._dragging = true;
    this._lastPointer = [e.clientX, e.clientY];
  }

  _onPointerMove(e) {
    if (!this._dragging || !this._lastPointer) return;
    const dx = e.clientX - this._lastPointer[0];
    const dy = e.clientY - this._lastPointer[1];
    this._lastPointer = [e.clientX, e.clientY];
    this._camera.addDrag(dx, dy);
  }

  // --- error recovery ------------------------------------------------------------
  _onFrameError(err) {
    this.pause();
    if (this._poster) {
      this._poster.show();
      this._poster.setLabel('Coastal entrance (still image — live view hit an error)');
    }
    this._setState('poster', { reason: 'frame-error', error: String(err) });
  }

  _onDeviceLost() {
    this.pause();
    if (!this._reinitTried) {
      this._reinitTried = true;
      setTimeout(() => {
        if (this._disposed) return;
        this._initGPU().then(() => {
          this._setState('live');
          this._resize();
          this._paused = false;
          this._lastT = performance.now();
          this._raf = requestAnimationFrame((t) => this._loop(t));
        }).catch(() => {
          if (this._poster) this._poster.show();
          this._setState('poster', { reason: 'device-lost' });
        });
      }, 1000);
    } else {
      if (this._poster) this._poster.show();
      this._setState('poster', { reason: 'device-lost' });
    }
  }

  // --- teardown -------------------------------------------------------------------
  dispose() {
    this._disposed = true;
    this.pause();
    window.removeEventListener('resize', this._boundResize);
    document.removeEventListener('visibilitychange', this._boundVisibility);
    window.removeEventListener('pointermove', this._boundPointerMove);
    window.removeEventListener('pointerup', this._boundPointerUp);
    if (this._canvas) {
      this._canvas.removeEventListener('pointerdown', this._boundPointerDown);
      this._canvas.remove();
      this._canvas = null;
    }
    if (this._poster) {
      this._poster.dispose();
      this._poster = null;
    }
    for (const t of [
      this._sceneTex, this._depthTex, this._depthStencil, this._airTex,
      this._simA, this._simB, this._shadowA, this._shadowB,
      this._heightTex, this._moveTex, this._cloudsTex,
    ]) {
      if (t) { try { t.destroy(); } catch { /* already gone */ } }
    }
    for (const b of [
      this._globalsBuf, this._simParamsBuf, this._shadowParamsBuf,
      this._walkerBuf, this._postBuf, this._gridBuf, this._gridIdxBuf, this._walkerBuf2,
    ]) {
      if (b) { try { b.destroy(); } catch { /* already gone */ } }
    }
    if (this._device) {
      try { this._device.destroy(); } catch { /* already gone */ }
      this._device = null;
    }
    this._context = null;
    this.container = null;
    this._setState('idle');
  }
}
