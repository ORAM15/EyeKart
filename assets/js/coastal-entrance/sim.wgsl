// sim.wgsl — live shallow-water wave simulation (our own implementation).
//
// Scheme (from the documented methods the design cites — Audusse et al.
// 2004 hydrostatic reconstruction, HLL/Rusanov fluxes, minmod slopes —
// written from scratch here):
//   state per cell: water depth d, discharges qx, qy, foam f.
//   120 steps/s (2 substeps per 60 fps frame), dt = 1/120 s.
//   Waves are driven toward 7 swells at the far (sea) edge over the
//   first 16 m; films below 5 cm sink into the sand; foam is carried by
//   the water, made where the surface slope exceeds ~0.16 or at run-up
//   tips, and dies within seconds.
//
// Grid: 240 x 400 cells @ 0.75 m. x in [-90, 90] m along the coast,
// z in [-150, 150] m across it (row 0 = sea edge). The bed is the live
// interpolated terrain (same height-key interpolation as the renderer),
// so waves break on the same shoreline the eye sees.
//
// NOTE on the swell frequencies: the design gives omega = 2*pi*(m - n/8)/40
// for 7 waves; we take m = n, i.e. omega_n = 2*pi*(7n/8)/40, n = 1..7,
// with deep-water dispersion k_n = omega_n^2 / g and small approach
// angles. Amplitudes fall as 1/n^0.8.

struct Globals {
  viewProj: mat4x4<f32>,
  invViewProj: mat4x4<f32>,
  camPos: vec3<f32>,
  time: f32,
  sunDir: vec3<f32>,
  sunElevTan: f32,
  keyF: f32,
  exaggeration: f32,
  worldOffsetZ: f32,
  loopPhase: f32,
  simTime: f32,
  pad0: f32,
  pad1: f32,
  pad2: f32,
};

struct SimParams {
  dt: f32,
  time: f32,
  cell: f32,
  pad: f32,
  omega: array<f32, 7>,
  amp: array<f32, 7>,
  wavenum: array<f32, 7>,
  theta: array<f32, 7>,
  phase: array<f32, 7>,
  pad2: f32,
};

@group(0) @binding(0) var<uniform> globals: Globals;
@group(0) @binding(1) var heights: texture_2d_array<u32>;
@group(0) @binding(2) var moves: texture_2d_array<u32>;
@group(0) @binding(3) var<uniform> simParams: SimParams;
@group(1) @binding(0) var stateIn: texture_storage_2d<rgba16float, read>;
@group(1) @binding(1) var stateOut: texture_storage_2d<rgba16float, write>;

const GRID_W: i32 = 240;
const GRID_H: i32 = 400;
const GRAV: f32 = 9.81;
const H0: f32 = -4.0;
const SEA_ROWS: f32 = 21.0; // forcing band: first 16 m from the sea edge
const DT: f32 = 0.008333333333; // 1/120 s
const DX: f32 = 0.75;

// --- terrain height (shared helper; duplicated in render.wgsl) ---------
fn heightAtLayer(layer: i32, colF: f32, rowF: f32) -> f32 {
  let c0 = clamp(i32(floor(colF)), 0, 351);
  let r0 = clamp(i32(floor(rowF)), 0, 399);
  let c1 = min(c0 + 1, 351);
  let r1 = min(r0 + 1, 399);
  let fx = clamp(colF - floor(colF), 0.0, 1.0);
  let fz = clamp(rowF - floor(rowF), 0.0, 1.0);
  let h00 = f32(textureLoad(heights, vec3<i32>(c0, r0, layer), 0).r);
  let h10 = f32(textureLoad(heights, vec3<i32>(c1, r0, layer), 0).r);
  let h01 = f32(textureLoad(heights, vec3<i32>(c0, r1, layer), 0).r);
  let h11 = f32(textureLoad(heights, vec3<i32>(c1, r1, layer), 0).r);
  let h = mix(mix(h00, h10, fx), mix(h01, h11, fx), fz);
  return h * 0.001 + H0;
}

// Interpolated terrain height at world (x, z), DESIGN section 5:
//   h(x,t) = mix(key_k(x + d*f), key_{k+1}(x - d*(1-f)), f)
// where d is the block move in cells along the across-coast (row) axis.
fn terrainHeight(x: f32, z: f32) -> f32 {
  let colF = (x + 132.0) / 0.75;
  let rowF = (z + 150.0) / 0.75;
  let kf = globals.keyF;
  let k = i32(floor(kf)) % 32;
  let k1 = (k + 1) % 32;
  let f = fract(kf);
  let bc = clamp(i32(floor(colF / 8.0)), 0, 43);
  let br = clamp(i32(floor(rowF / 8.0)), 0, 49);
  let dCells = (f32(textureLoad(moves, vec3<i32>(bc, br, k), 0).r) - 33.0) * 0.5;
  let hA = heightAtLayer(k, colF, rowF + dCells * f);
  let hB = heightAtLayer(k1, colF, rowF - dCells * (1.0 - f));
  let h = mix(hA, hB, f);
  // Dunes drawn 1.25x taller (artistic choice, not baked into the keys).
  if (h > 0.0) { h *= globals.exaggeration; }
  return h;
}

fn minmod(a: f32, b: f32) -> f32 {
  if (a * b <= 0.0) { return 0.0; }
  if (a > 0.0) { return min(a, b); }
  return max(a, b);
}

fn ci(v: i32, hi: i32) -> i32 { return clamp(v, 0, hi); }

@compute @workgroup_size(16, 16)
fn clearState(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x);
  let j = i32(id.y);
  if (i >= GRID_W || j >= GRID_H) { return; }
  let x = (f32(i) + 0.5) * DX - 90.0;
  let z = (f32(j) + 0.5) * DX - 150.0;
  let b = terrainHeight(x, z);
  textureStore(stateOut, vec2<i32>(i, j), vec4<f32>(max(0.0, -b), 0.0, 0.0, 0.0));
}

@compute @workgroup_size(16, 16)
fn step(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = i32(id.x);
  let j = i32(id.y);
  if (i >= GRID_W || j >= GRID_H) { return; }
  let dt = DT;
  let dx = DX;
  let x = (f32(i) + 0.5) * dx - 90.0;
  let z = (f32(j) + 0.5) * dx - 150.0;

  // Neighbour indices (clamped: zero-gradient at the side walls).
  let il = ci(i - 1, GRID_W - 1); let il2 = ci(i - 2, GRID_W - 1);
  let ir = ci(i + 1, GRID_W - 1); let ir2 = ci(i + 2, GRID_W - 1);
  let jd = ci(j - 1, GRID_H - 1); let jd2 = ci(j - 2, GRID_H - 1);
  let ju = ci(j + 1, GRID_H - 1); let ju2 = ci(j + 2, GRID_H - 1);

  let b = terrainHeight(x, z);
  let bL = terrainHeight(x - dx, z);
  let bR = terrainHeight(x + dx, z);
  let bD = terrainHeight(x, z - dx);
  let bU = terrainHeight(x, z + dx);

  let sC = textureLoad(stateIn, vec2<i32>(i, j));
  let sL = textureLoad(stateIn, vec2<i32>(il, j));
  let sR = textureLoad(stateIn, vec2<i32>(ir, j));
  let sD = textureLoad(stateIn, vec2<i32>(i, jd));
  let sU = textureLoad(stateIn, vec2<i32>(i, ju));
  let sL2 = textureLoad(stateIn, vec2<i32>(il2, j));
  let sR2 = textureLoad(stateIn, vec2<i32>(ir2, j));
  let sD2 = textureLoad(stateIn, vec2<i32>(i, jd2));
  let sU2 = textureLoad(stateIn, vec2<i32>(i, ju2));

  // Free-surface heights.
  let etaC = b + sC.r;
  let etaL = bL + sL.r; let etaL2 = terrainHeight(x - 2.0 * dx, z) + sL2.r;
  let etaR = bR + sR.r; let etaR2 = terrainHeight(x + 2.0 * dx, z) + sR2.r;
  let etaD = bD + sD.r; let etaD2 = terrainHeight(x, z - 2.0 * dx) + sD2.r;
  let etaU = bU + sU.r; let etaU2 = terrainHeight(x, z + 2.0 * dx) + sU2.r;

  // Minmod-limited slopes (per cell) of surface, qx, qy.
  let sxEtaC = minmod(etaC - etaL, etaR - etaC);
  let sxEtaL = minmod(etaL - etaL2, etaC - etaL);
  let sxEtaR = minmod(etaR - etaC, etaR2 - etaR);
  let szEtaC = minmod(etaC - etaD, etaU - etaC);
  let szEtaD = minmod(etaD - etaD2, etaC - etaD);
  let szEtaU = minmod(etaU - etaC, etaU2 - etaU);

  let eps = 0.02;
  let uC = sC.g / max(sC.r, eps);
  let vC = sC.b / max(sC.r, eps);

  // ---- X faces: Rusanov flux with hydrostatic reconstruction ----
  // Left face (i-1 | i).
  let bFaceL = max(bL, b);
  let dLL = max(0.0, (etaL + 0.5 * sxEtaL) - bFaceL);
  let dLR = max(0.0, (etaC - 0.5 * sxEtaC) - bFaceL);
  let uLL = sL.g / max(sL.r, eps); let uLR = uC;
  let vLL = sL.b / max(sL.r, eps); let vLR = vC;
  let sLw = max(abs(uLL) + sqrt(GRAV * dLL), abs(uLR) + sqrt(GRAV * dLR));
  let fLD = 0.5 * (dLL * uLL + dLR * uLR) - 0.5 * sLw * (dLR - dLL);
  let fLQx = 0.5 * ((dLL * uLL * uLL + 0.5 * GRAV * dLL * dLL)
    + (dLR * uLR * uLR + 0.5 * GRAV * dLR * dLR)) - 0.5 * sLw * (dLR * uLR - dLL * uLL);
  let fLQy = 0.5 * (dLL * uLL * vLL + dLR * uLR * vLR) - 0.5 * sLw * (dLR * vLR - dLL * vLL);
  // Right face (i | i+1).
  let bFaceR = max(b, bR);
  let dRL = max(0.0, (etaC + 0.5 * sxEtaC) - bFaceR);
  let dRR = max(0.0, (etaR - 0.5 * sxEtaR) - bFaceR);
  let uRL = uC; let uRR = sR.g / max(sR.r, eps);
  let vRL = vC; let vRR = sR.b / max(sR.r, eps);
  let sRw = max(abs(uRL) + sqrt(GRAV * dRL), abs(uRR) + sqrt(GRAV * dRR));
  let fRD = 0.5 * (dRL * uRL + dRR * uRR) - 0.5 * sRw * (dRR - dRL);
  let fRQx = 0.5 * ((dRL * uRL * uRL + 0.5 * GRAV * dRL * dRL)
    + (dRR * uRR * uRR + 0.5 * GRAV * dRR * dRR)) - 0.5 * sRw * (dRR * uRR - dRL * uRL);
  let fRQy = 0.5 * (dRL * uRL * vRL + dRR * uRR * vRR) - 0.5 * sRw * (dRR * vRR - dRL * vRL);

  // ---- Z faces ----
  let bFaceD = max(bD, b);
  let dDL = max(0.0, (etaD + 0.5 * szEtaD) - bFaceD);
  let dDR = max(0.0, (etaC - 0.5 * szEtaC) - bFaceD);
  let vDL = sD.b / max(sD.r, eps); let vDR = vC;
  let uDL = sD.g / max(sD.r, eps); let uDR = uC;
  let sDw = max(abs(vDL) + sqrt(GRAV * dDL), abs(vDR) + sqrt(GRAV * dDR));
  let fDD = 0.5 * (dDL * vDL + dDR * vDR) - 0.5 * sDw * (dDR - dDL);
  let fDQy = 0.5 * ((dDL * vDL * vDL + 0.5 * GRAV * dDL * dDL)
    + (dDR * vDR * vDR + 0.5 * GRAV * dDR * dDR)) - 0.5 * sDw * (dDR * vDR - dDL * vDL);
  let fDQx = 0.5 * (dDL * vDL * uDL + dDR * vDR * uDR) - 0.5 * sDw * (dDR * uDR - dDL * uDL);
  let bFaceU = max(b, bU);
  let dUL = max(0.0, (etaC + 0.5 * szEtaC) - bFaceU);
  let dUR = max(0.0, (etaU - 0.5 * szEtaU) - bFaceU);
  let vUL = vC; let vUR = sU.b / max(sU.r, eps);
  let uUL = uC; let uUR = sU.g / max(sU.r, eps);
  let sUw = max(abs(vUL) + sqrt(GRAV * dUL), abs(vUR) + sqrt(GRAV * dUR));
  let fUD = 0.5 * (dUL * vUL + dUR * vUR) - 0.5 * sUw * (dUR - dUL);
  let fUQy = 0.5 * ((dUL * vUL * vUL + 0.5 * GRAV * dUL * dUL)
    + (dUR * vUR * vUR + 0.5 * GRAV * dUR * dUR)) - 0.5 * sUw * (dUR * vUR - dUL * vUL);
  let fUQx = 0.5 * (dUL * vUL * uUL + dUR * vUR * uUR) - 0.5 * sUw * (dUR * uUR - dUL * uUL);

  // ---- Update ----
  var d = sC.r - (dt / dx) * ((fRD - fLD) + (fUD - fDD));
  var qx = sC.g - (dt / dx) * ((fRQx - fLQx) + (fUQx - fDQx));
  var qy = sC.b - (dt / dx) * ((fRQy - fLQy) + (fUQy - fDQy));

  // Bed-slope source: -g * d * grad(b).
  qx -= dt * GRAV * max(sC.r, 0.0) * (bR - bL) / (2.0 * dx);
  qy -= dt * GRAV * max(sC.r, 0.0) * (bU - bD) / (2.0 * dx);

  // Quadratic bed friction.
  let speed = length(vec2<f32>(uC, vC));
  let fr = 1.0 / (1.0 + dt * 0.03 * speed / max(sC.r, 0.1));
  qx *= fr;
  qy *= fr;

  // ---- Swell forcing at the far (sea) edge, first 16 m ----
  let band = 1.0 - smoothstep(0.0, SEA_ROWS, f32(j));
  if (band > 0.0) {
    var etaTarget = 0.0;
    for (var n = 0; n < 7; n++) {
      let om = simParams.omega[n];
      let kn = simParams.wavenum[n];
      let th = simParams.theta[n];
      let ph = simParams.phase[n];
      let am = simParams.amp[n];
      etaTarget += am * sin(kn * (cos(th) * (z + 150.0) + sin(th) * x) - om * globals.simTime + ph);
    }
    let dTarget = max(0.0, etaTarget - b);
    let relax = 1.0 - exp(-dt * 4.0 * band);
    d = mix(d, dTarget, relax);
    qy = mix(qy, dTarget * 0.4, relax * 0.5);
  }

  // ---- Thin films sink into the sand ----
  if (d < 0.05) {
    d = max(0.0, d - dt * 0.03);
    qx *= 0.9;
    qy *= 0.9;
  }
  d = max(d, 0.0);

  // ---- Foam ----
  // Made where the surface slope exceeds ~0.16, or at run-up tips
  // (thin water moving fast); carried by the water; dies within seconds.
  let slopeX = abs(etaR - etaL) / (2.0 * dx);
  let slopeZ = abs(etaU - etaD) / (2.0 * dx);
  let slope = max(slopeX, slopeZ);
  var foam = sC.a;
  let gen = select(0.0, 1.0, slope > 0.16);
  let tip = select(0.0, 1.0, d > 0.005 && d < 0.05 && speed > 0.15);
  foam += dt * 2.0 * max(gen, tip) * (1.0 - foam);
  let uBack = uC * dt / dx;
  let vBack = vC * dt / dx;
  let foamUp = textureLoad(stateIn, vec2<i32>(
    ci(i - i32(sign(uBack)), GRID_W - 1),
    ci(j - i32(sign(vBack)), GRID_H - 1))).a;
  foam = mix(foam, foamUp, clamp(abs(uBack) + abs(vBack), 0.0, 0.5));
  foam *= exp(-dt / 2.5);
  foam = clamp(foam, 0.0, 1.0);

  textureStore(stateOut, vec2<i32>(i, j), vec4<f32>(d, qx, qy, foam));
}
