// render.wgsl — mesh renderer for the coastal entrance (our own code).
//
// Terrain mesh displaced by the interpolated height keys, water mesh
// displaced by the live sim, analytic sky with baked-style far hills,
// procedural walker, and the shadow-height doubling compute (8 passes).
// No raymarching: this is the deliberate mesh-based deviation from the
// reference (DESIGN.md section 4).
//
// Colours follow the documented rules (our own shader code): depth-based
// water colour — pale sand through the water with red removed first,
// turquoise shallow, blue below ~1.7 m; Oren-Nayar-style sand; GGX sun
// glints; caustics from two ridged noises; foam from the sim mask with a
// two-size Voronoi bubble pattern; low sun at 7.5 deg elevation.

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

struct ShadowParams {
  stepCells: f32,
  tanElev: f32,
  pad0: f32,
  pad1: f32,
};

@group(0) @binding(0) var<uniform> globals: Globals;
@group(0) @binding(1) var heights: texture_2d_array<u32>;
@group(0) @binding(2) var moves: texture_2d_array<u32>;
@group(0) @binding(3) var simState: texture_2d<f32>;
@group(0) @binding(4) var shadowTex: texture_2d<f32>;
@group(0) @binding(5) var cloudsTex: texture_2d<f32>;
@group(0) @binding(6) var samp: sampler;
@group(1) @binding(0) var shadowIn: texture_storage_2d<r32float, read>;
@group(1) @binding(1) var shadowOut: texture_storage_2d<r32float, write>;
@group(1) @binding(2) var<uniform> shadowParams: ShadowParams;

const H0: f32 = -4.0;
const SUN_COL: vec3<f32> = vec3<f32>(1.0, 0.72, 0.45);
const PI: f32 = 3.14159265359;

// --- terrain height (shared helper; duplicated in sim.wgsl) ------------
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

// Coast-frame terrain height at world (x, z). The coast frame translates
// +z by one bay per loop while the camera retreats by the same amount, so
// the view is seamless at the wrap (DESIGN.md section 2); the scroll is
// applied only when placing vertices in world space, never here, and the
// sim samples this same coast-frame field.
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
  if (h > 0.0) { h *= globals.exaggeration; }
  return h;
}

// --- small procedural noise -------------------------------------------
fn hash21(p: vec2<f32>) -> f32 {
  let h = fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
  return h;
}
fn vnoise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn ridged(p: vec2<f32>) -> f32 {
  let n = vnoise(p);
  return 1.0 - abs(2.0 * n - 1.0);
}
// Worley F1 (two cell sizes used for foam bubbles).
fn worley(p: vec2<f32>) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var dmin = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2<f32>(f32(i), f32(j));
      let o = vec2<f32>(hash21(ip + g), hash21(ip + g + 19.19));
      let r = g + o - fp;
      dmin = min(dmin, dot(r, r));
    }
  }
  return sqrt(dmin);
}

// =======================================================================
// Shadow-height doubling compute
// S(x) = max over the sun ray of (h(x + s*d) - s*tanElev); a point is lit
// when h(x) >= S(x). 8 passes with doubling steps (1,2,4,...,128 cells)
// cover ~191 m of ray. Pass 0 (shadowInit) sets S = h.
// =======================================================================
@compute @workgroup_size(16, 16)
fn shadowInit(@builtin(global_invocation_id) id: vec3<u32>) {
  let c = i32(id.x);
  let r = i32(id.y);
  if (c >= 352 || r >= 400) { return; }
  let x = (f32(c) + 0.5) * 0.75 - 132.0;
  let z = (f32(r) + 0.5) * 0.75 - 150.0;
  // Coast-frame height (no loop scroll: the shadow field lives in the
  // coast frame, like the sim).
  let colF = (x + 132.0) / 0.75;
  let rowF = (z + 150.0) / 0.75;
  let kf = globals.keyF;
  let k = i32(floor(kf)) % 32;
  let k1 = (k + 1) % 32;
  let f = fract(kf);
  let bc = clamp(i32(floor(colF / 8.0)), 0, 43);
  let br = clamp(i32(floor(rowF / 8.0)), 0, 49);
  let dCells = (f32(textureLoad(moves, vec3<i32>(bc, br, k), 0).r) - 33.0) * 0.5;
  var h = mix(heightAtLayer(k, colF, rowF + dCells * f),
              heightAtLayer(k1, colF, rowF - dCells * (1.0 - f)), f);
  if (h > 0.0) { h *= globals.exaggeration; }
  textureStore(shadowOut, vec2<i32>(c, r), vec4<f32>(h, 0.0, 0.0, 0.0));
}

fn shadowSampleBilinear(colF: f32, rowF: f32) -> f32 {
  let c0 = clamp(i32(floor(colF)), 0, 351);
  let r0 = clamp(i32(floor(rowF)), 0, 399);
  let c1 = min(c0 + 1, 351);
  let r1 = min(r0 + 1, 399);
  let fx = clamp(colF - floor(colF), 0.0, 1.0);
  let fz = clamp(rowF - floor(rowF), 0.0, 1.0);
  let s00 = textureLoad(shadowIn, vec2<i32>(c0, r0)).r;
  let s10 = textureLoad(shadowIn, vec2<i32>(c1, r0)).r;
  let s01 = textureLoad(shadowIn, vec2<i32>(c0, r1)).r;
  let s11 = textureLoad(shadowIn, vec2<i32>(c1, r1)).r;
  return mix(mix(s00, s10, fx), mix(s01, s11, fx), fz);
}

@compute @workgroup_size(16, 16)
fn shadowPass(@builtin(global_invocation_id) id: vec3<u32>) {
  let c = i32(id.x);
  let r = i32(id.y);
  if (c >= 352 || r >= 400) { return; }
  let step = shadowParams.stepCells;
  // Ground direction toward the sun (low sun over the sea, ahead-left).
  let d = normalize(vec2<f32>(globals.sunDir.x, globals.sunDir.z));
  let here = textureLoad(shadowIn, vec2<i32>(c, r)).r;
  let ahead = shadowSampleBilinear(f32(c) + 0.5 + d.x * step, f32(r) + 0.5 + d.y * step);
  let lifted = ahead - step * 0.75 * shadowParams.tanElev;
  textureStore(shadowOut, vec2<i32>(c, r), vec4<f32>(max(here, lifted), 0.0, 0.0, 0.0));
}

// =======================================================================
// Sky (fullscreen triangle)
// =======================================================================
struct SkyOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn skyVert(@builtin(vertex_index) vi: u32) -> SkyOut {
  var out: SkyOut;
  // Fullscreen triangle.
  let p = vec2<f32>(f32((vi << 1u) & 2u), f32(vi & 2u));
  out.ndc = p * 2.0 - 1.0;
  out.pos = vec4<f32>(out.ndc, 1.0, 1.0);
  return out;
}

fn skyColor(dir: vec3<f32>) -> vec3<f32> {
  let sunAmt = max(dot(dir, globals.sunDir), 0.0);
  let azWarm = pow(max(dot(normalize(dir.xz), normalize(globals.sunDir.xz)), 0.0), 3.0);
  let horizon = mix(vec3<f32>(0.62, 0.66, 0.72), vec3<f32>(1.0, 0.62, 0.30), azWarm);
  let zenith = vec3<f32>(0.16, 0.28, 0.46);
  var col = mix(horizon, zenith, pow(clamp(dir.y, 0.0, 1.0), 0.55));
  // Below the horizon: sea haze (the water mesh covers most of it).
  col = mix(vec3<f32>(0.55, 0.58, 0.62), col, smoothstep(-0.06, 0.02, dir.y));
  // Sun disc + glow.
  col += SUN_COL * (smoothstep(0.9993, 0.9997, sunAmt) * 3.0
    + pow(sunAmt, 350.0) * 1.6 + pow(sunAmt, 24.0) * 0.30);
  // Far hills: procedural ridge silhouette just above the horizon,
  // strongest ahead over the sea.
  let az = atan2(dir.z, dir.x);
  let ridge = 0.010
    + 0.022 * (0.5 + 0.5 * sin(az * 3.1 + 1.7)) * (0.5 + 0.5 * sin(az * 7.3 + 0.4))
    + 0.008 * (0.5 + 0.5 * sin(az * 13.7 + 4.2));
  let ahead = smoothstep(0.2, 0.8, -dir.z); // hills only over the sea
  let hillMask = (1.0 - smoothstep(ridge * 0.4, ridge, dir.y)) * step(0.0, dir.y) * ahead;
  col = mix(col, vec3<f32>(0.23, 0.27, 0.36), hillMask * 0.85);
  return col;
}

@fragment
fn skyFrag(in: SkyOut) -> FragOut {
  let p = globals.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let dir = normalize(p.xyz / p.w - globals.camPos);
  var out: FragOut;
  out.color = vec4<f32>(skyColor(dir), 1.0);
  out.depth = vec4<f32>(900.0, 0.0, 0.0, 0.0);
  return out;
}

// =======================================================================
// Terrain
// =======================================================================
struct TerrainOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) height: f32,
  @location(3) shadowF: f32,
  @location(4) cloud: f32,
};

@vertex
fn terrainVert(@location(0) gridPos: vec2<f32>) -> TerrainOut {
  let x = (gridPos.x - 176.0) * 0.75;
  let z = (gridPos.y - 200.0) * 0.75;
  let h = terrainHeight(x, z);
  // Smooth normal by central differences (1 cell).
  let hx = terrainHeight(x + 0.75, z) - terrainHeight(x - 0.75, z);
  let hz = terrainHeight(x, z + 0.75) - terrainHeight(x, z - 0.75);
  let n = normalize(vec3<f32>(-hx / 1.5, 1.0, -hz / 1.5));
  // Shadow factor: lit when the terrain height reaches its shadow height.
  // The shadow field lives in the coast frame, indexed by the same grid.
  // r32float is not filterable, so bilinear is done manually.
  let shU = gridPos.x + 0.5;
  let shV = gridPos.y + 0.5;
  let shC0 = clamp(i32(floor(shU)), 0, 351);
  let shR0 = clamp(i32(floor(shV)), 0, 399);
  let shC1 = min(shC0 + 1, 351);
  let shR1 = min(shR0 + 1, 399);
  let shFx = clamp(shU - floor(shU), 0.0, 1.0);
  let shFz = clamp(shV - floor(shV), 0.0, 1.0);
  let s00 = textureLoad(shadowTex, vec2<i32>(shC0, shR0), 0).r;
  let s10 = textureLoad(shadowTex, vec2<i32>(shC1, shR0), 0).r;
  let s01 = textureLoad(shadowTex, vec2<i32>(shC0, shR1), 0).r;
  let s11 = textureLoad(shadowTex, vec2<i32>(shC1, shR1), 0).r;
  let s = mix(mix(s00, s10, shFx), mix(s01, s11, shFx), shFz);
  let shadowF = 1.0 - smoothstep(0.03, 0.25, s - h);
  // Cloud shadow: one sliding texture (clouds drift with the wind).
  let cloudUv = (vec2<f32>(x, z) + vec2<f32>(globals.time * 1.5, globals.time * 0.4)) / 512.0;
  let cloud = textureSampleLevel(cloudsTex, samp, cloudUv, 0.0).r;
  var out: TerrainOut;
  out.worldPos = vec3<f32>(x, h, z + globals.worldOffsetZ);
  out.pos = globals.viewProj * vec4<f32>(out.worldPos, 1.0);
  out.normal = n;
  out.height = h;
  out.shadowF = shadowF;
  out.cloud = cloud;
  return out;
}

struct FragOut {
  @location(0) color: vec4<f32>,
  @location(1) depth: vec4<f32>,
};

@fragment
fn terrainFrag(in: TerrainOut) -> FragOut {
  // The seabed is hidden by the water mesh: discard where the sim says
  // the water is more than 3 cm deep (the water surface there is the
  // same bed plus the sim depth).
  let coastZ = in.worldPos.z - globals.worldOffsetZ;
  let simUv = vec2<f32>(
    clamp((in.worldPos.x + 90.0) / 180.0, 0.0, 1.0),
    clamp((coastZ + 150.0) / 300.0, 0.0, 1.0));
  let waterD = textureSampleLevel(simState, samp, simUv, 0.0).r;
  if (waterD > 0.03) { discard; }
  let N = normalize(in.normal);
  let V = normalize(globals.camPos - in.worldPos);
  let L = normalize(globals.sunDir);
  // Sand albedo: dry pale sand, darker wet band near the waterline,
  // lighter blown crests.
  let slope = 1.0 - N.y;
  var albedo = vec3<f32>(0.76, 0.66, 0.48);
  albedo = mix(albedo, vec3<f32>(0.62, 0.52, 0.38), smoothstep(0.35, 0.0, in.height) * 0.8);
  albedo = mix(albedo, vec3<f32>(0.85, 0.77, 0.60), smoothstep(0.55, 0.9, N.y) * 0.4);
  // Detail: soft swells (12 m down to 0.5 m) + ripples 0.7 m / 2.2 m
  // across the wind; crests blown smooth (less detail where flat-topped).
  let p = in.worldPos.xz;
  let detail = vnoise(p * 0.09) * 0.6 + vnoise(p * 0.35) * 0.3 + vnoise(p * 1.4) * 0.15;
  let ripple = sin(dot(p, vec2<f32>(0.83, 0.55)) * 8.98) * 0.5
    + sin(dot(p, vec2<f32>(0.83, 0.55)) * 2.86) * 0.5;
  let crestSmooth = smoothstep(0.02, 0.12, slope);
  albedo *= 0.92 + 0.16 * detail * crestSmooth + 0.05 * ripple * crestSmooth * step(0.4, in.height);
  // Oren-Nayar-style diffuse (sigma ~ 0.6).
  let sigma2 = 0.36;
  let A = 1.0 - 0.5 * sigma2 / (sigma2 + 0.33);
  let B = 0.45 * sigma2 / (sigma2 + 0.09);
  let cosTi = max(dot(N, L), 0.0);
  let cosTr = max(dot(N, V), 0.0);
  let alpha = max(acos(cosTi), acos(cosTr));
  let beta = min(acos(cosTi), acos(cosTr));
  var phi = 0.0;
  let sinT = sqrt(max(0.0, 1.0 - cosTi * cosTi));
  let sinR = sqrt(max(0.0, 1.0 - cosTr * cosTr));
  if (sinT > 0.001 && sinR > 0.001) {
    let vx = (V - N * cosTr) / sinR;
    let lx = (L - N * cosTi) / sinT;
    phi = max(dot(vx, lx), 0.0);
  }
  // Clamp tan(beta): faces perpendicular to the sun would otherwise
  // blow the diffuse term up (tan(pi/2)).
  let oren = (A + B * phi * sin(alpha) * tan(min(beta, 1.45))) * cosTi;
  // Sun x shadow x cloud + bounced light (sky above, warm sand below).
  let sunAmt = oren * SUN_COL * 2.0 * in.shadowF * mix(0.55, 1.0, in.cloud);
  let bounce = mix(vec3<f32>(0.45, 0.36, 0.26), vec3<f32>(0.35, 0.45, 0.58), N.y * 0.5 + 0.5);
  var col = albedo * (sunAmt + bounce * 0.35);
  // Wet sand near the waterline: darker + a little specular.
  let wet = smoothstep(0.45, 0.05, in.height);
  col *= 1.0 - 0.35 * wet;
  let H = normalize(L + V);
  col += SUN_COL * pow(max(dot(N, H), 0.0), 24.0) * 0.25 * wet * in.shadowF;
  var out: FragOut;
  out.color = vec4<f32>(col, 1.0);
  out.depth = vec4<f32>(length(in.worldPos - globals.camPos), 0.0, 0.0, 0.0);
  return out;
}

// =======================================================================
// Water
// =======================================================================
struct WaterOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) depth: f32,
  @location(3) foam: f32,
  @location(4) bed: f32,
};

@vertex
fn waterVert(@location(0) gridPos: vec2<f32>) -> WaterOut {
  // gridPos: terrain-grid cell (col 0..351, row 0..399), same coast frame
  // as the terrain. The sim grid is narrower (240 wide, x in [-90, 90]),
  // so the sim is sampled with clamped x outside that band — the swell
  // field is near-uniform along the coast, so the edge state is a fair
  // stand-in for the far water.
  let cx = (gridPos.x + 0.5) * 0.75 - 132.0;
  let cz = (gridPos.y + 0.5) * 0.75 - 150.0;
  let uv = vec2<f32>(clamp((cx + 90.0) / 180.0, 0.001, 0.999),
                     (gridPos.y + 0.5) / 400.0);
  let s = textureSampleLevel(simState, samp, uv, 0.0);
  let bed = terrainHeight(cx, cz);
  let d = s.r;
  let y = bed + d;
  // Normal from the sim surface gradient.
  let uvR = vec2<f32>(clamp((cx + 0.75 + 90.0) / 180.0, 0.001, 0.999), uv.y);
  let uvU = vec2<f32>(uv.x, (gridPos.y + 1.5) / 400.0);
  let dR = textureSampleLevel(simState, samp, uvR, 0.0).r
    + terrainHeight(cx + 0.75, cz);
  let dU = textureSampleLevel(simState, samp, uvU, 0.0).r
    + terrainHeight(cx, cz + 0.75);
  let n = normalize(vec3<f32>(-(dR - y) / 0.75, 1.0, -(dU - y) / 0.75));
  var out: WaterOut;
  out.worldPos = vec3<f32>(cx, max(y, bed + 0.005), cz + globals.worldOffsetZ);
  out.pos = globals.viewProj * vec4<f32>(out.worldPos, 1.0);
  out.normal = n;
  out.depth = d;
  out.foam = s.a;
  out.bed = bed;
  return out;
}

@fragment
fn waterFrag(in: WaterOut) -> FragOut {
  let V = normalize(globals.camPos - in.worldPos);
  var N = normalize(in.normal);
  // 5 small-wave noise layers perturbing the normal, drifting with time.
  let p = in.worldPos.xz;
  let t = globals.time;
  var grad = vec2<f32>(0.0);
  grad += vec2<f32>(vnoise(p * 0.12 + vec2<f32>(t * 0.11, t * 0.05)) - 0.5,
                    vnoise(p * 0.12 + vec2<f32>(-t * 0.07, t * 0.09)) - 0.5) * 0.55;
  grad += vec2<f32>(vnoise(p * 0.33 + vec2<f32>(t * 0.21, 0.0)) - 0.5,
                    vnoise(p * 0.33 + vec2<f32>(0.0, -t * 0.17)) - 0.5) * 0.30;
  grad += vec2<f32>(vnoise(p * 0.85 + vec2<f32>(t * 0.35, t * 0.13)) - 0.5,
                    vnoise(p * 0.85 + vec2<f32>(-t * 0.29, t * 0.2)) - 0.5) * 0.16;
  grad += vec2<f32>(vnoise(p * 2.1 + vec2<f32>(t * 0.6, 0.0)) - 0.5,
                    vnoise(p * 2.1 + vec2<f32>(0.0, t * 0.5)) - 0.5) * 0.08;
  grad += vec2<f32>(vnoise(p * 5.0 + vec2<f32>(t * 0.9, t * 0.4)) - 0.5,
                    vnoise(p * 5.0 + vec2<f32>(-t * 0.7, t * 0.8)) - 0.5) * 0.04;
  N = normalize(N + vec3<f32>(grad.x, 0.0, grad.y) * (0.35 + 0.65 * smoothstep(0.0, 0.4, in.depth)));

  let d = in.depth;
  // Fully dry land shows the terrain underneath, not a water sheet.
  if (d < 0.004) { discard; }
  // Depth colour: pale sand through the water (red removed first),
  // turquoise shallow, blue below ~1.7 m.
  let sandCol = vec3<f32>(0.78, 0.70, 0.52);
  let turqCol = vec3<f32>(0.15, 0.62, 0.58);
  let deepCol = vec3<f32>(0.02, 0.23, 0.42);
  var col = mix(sandCol, turqCol, 1.0 - exp(-d / 0.6));
  col = mix(col, deepCol, 1.0 - exp(-d / 1.7));
  // Caustic net: two ridged noises drifting apart, only in the shallows.
  let ca = ridged(p * 0.55 + vec2<f32>(t * 0.05, t * 0.02))
    * ridged(p * 0.55 + vec2<f32>(-t * 0.04, t * 0.06));
  col += vec3<f32>(0.35, 0.42, 0.30) * smoothstep(0.75, 0.95, ca)
    * exp(-d / 0.9) * 0.5;
  // Sky reflection (Fresnel) + GGX sun glints.
  let L = normalize(globals.sunDir);
  let fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  let rdir = reflect(-V, N);
  let skyRef = skyColor(rdir);
  col = mix(col, skyRef, clamp(fres * 0.9, 0.0, 1.0));
  let H = normalize(L + V);
  let rough = 0.09;
  let ndh = max(dot(N, H), 0.0);
  let ggx = (rough * rough) / (PI * pow(ndh * ndh * (rough * rough - 1.0) + 1.0, 2.0));
  col += SUN_COL * ggx * max(dot(N, L), 0.0) * 0.6;
  // Foam: sim mask + two-size Voronoi bubbles; the threshold rises as
  // the foam dies, so old foam breaks up instead of fading uniformly.
  let f = in.foam;
  if (f > 0.01) {
    let thresh = 0.30 + 0.50 * (1.0 - f);
    let bub1 = worley(p * 6.0 + vec2<f32>(t * 0.15, t * 0.1));
    let bub2 = worley(p * 1.8 + vec2<f32>(-t * 0.06, t * 0.08));
    let bubbles = smoothstep(thresh, thresh + 0.25, 1.0 - bub1 * 0.7 - bub2 * 0.3);
    let foamCol = vec3<f32>(0.92, 0.95, 0.94) * (0.75 + 0.25 * bubbles);
    col = mix(col, foamCol, clamp(f * (0.45 + 0.55 * bubbles), 0.0, 1.0));
  }
  // Hide water where the sim says dry (bed above the surface).
  let dry = smoothstep(0.005, 0.02, d);
  col = mix(vec3<f32>(0.76, 0.66, 0.48), col, dry);
  var out: FragOut;
  out.color = vec4<f32>(col, 1.0);
  out.depth = vec4<f32>(length(in.worldPos - globals.camPos), 0.0, 0.0, 0.0);
  return out;
}

// =======================================================================
// Walker — procedural figure from primitives, built on the CPU.
// Attributes: position (vec3), part (f32: 0 body, 1 head, 2 legL,
// 3 legR, 4 scarf). The scarf waves in the vertex shader; the legs
// swing with the walk phase; the whole figure bobs gently.
// Uniforms: walkerPos (vec3), walkPhase (f32), mirror (f32, 0/1).
// =======================================================================
struct WalkerUniforms {
  pos: vec3<f32>,
  walkPhase: f32,
  mirror: f32,
  reflectAlpha: f32,
  pad0: f32,
  pad1: f32,
};

@group(2) @binding(0) var<uniform> walkerU: WalkerUniforms;

struct WalkerOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) part: f32,
};

@vertex
fn walkerVert(@location(0) position: vec3<f32>, @location(1) part: f32) -> WalkerOut {
  var p = position;
  let phase = walkerU.walkPhase;
  // Legs swing around the hip (y ~ 0.95 m in figure space); the figure
  // walks toward the eye, i.e. +z in world space, so the swing is along z.
  if (part >= 2.0 && part < 4.0) {
    let swing = 0.42 * sin(phase + select(0.0, PI, part < 3.0));
    p.z += swing * max(0.0, 0.95 - p.y);
  }
  // Scarf: trailing ribbon waves with a slow sine. The figure walks
  // toward +z, so the scarf trails toward -z (trail = -p.z).
  if (part >= 4.0) {
    let trail = -p.z;
    p.y += 0.12 * sin(phase * 1.7 + trail * 2.2) * max(0.0, trail);
    p.x += 0.08 * sin(phase * 1.3 + trail * 3.1) * max(0.0, trail);
  }
  // Gentle bob.
  p.y += 0.03 * sin(phase * 2.0);
  var world = p + walkerU.pos;
  if (walkerU.mirror > 0.5) {
    // Reflection: mirrored about the water level (y = 0), flattened.
    world.y = -world.y * 0.85;
  }
  var out: WalkerOut;
  out.worldPos = world;
  out.pos = globals.viewProj * vec4<f32>(world, 1.0);
  out.normal = vec3<f32>(0.0, 1.0, 0.0);
  out.part = part;
  return out;
}

@fragment
fn walkerFrag(in: WalkerOut) -> FragOut {
  // Dark coat, skin head, rust-red scarf; dimmer when mirrored.
  var col = vec3<f32>(0.16, 0.15, 0.18);
  if (in.part >= 1.0 && in.part < 2.0) { col = vec3<f32>(0.72, 0.55, 0.42); }
  if (in.part >= 4.0) { col = vec3<f32>(0.62, 0.20, 0.12); }
  let L = normalize(globals.sunDir);
  let shade = 0.55 + 0.45 * max(dot(in.normal, L), 0.0);
  var out: FragOut;
  out.color = vec4<f32>(col * shade * SUN_COL * 1.2, select(1.0, walkerU.reflectAlpha, walkerU.mirror > 0.5));
  out.depth = vec4<f32>(length(in.worldPos - globals.camPos), 0.0, 0.0, 0.0);
  return out;
}
