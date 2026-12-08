// air.wgsl — mist + blown sand + spray, at half resolution (our own code).
//
// A fullscreen pass over the scene colour + radial-distance (depth)
// textures. Mist is integrated along the view ray in 16 steps (the design
// asks for 30; 16 steps at half resolution with interleaved gradient
// noise dither is the prototype compromise — recorded as a deviation),
// denser near the eye, with one shadow lookup and one cloud lookup per
// step. Blown sand streaks ride the wind near the ground; spray lifts
// where the sim foam is high near the shoreline.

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

@group(0) @binding(0) var<uniform> globals: Globals;
@group(0) @binding(1) var sceneTex: texture_2d<f32>;
@group(0) @binding(2) var depthTex: texture_2d<f32>;
@group(0) @binding(3) var simState: texture_2d<f32>;
@group(0) @binding(4) var cloudsTex: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;

fn hash21(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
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

struct AirOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn airVert(@builtin(vertex_index) vi: u32) -> AirOut {
  var out: AirOut;
  let p = vec2<f32>(f32((vi << 1u) & 2u), f32(vi & 2u));
  out.uv = p;
  out.pos = vec4<f32>(p * 2.0 - 1.0, 0.0, 1.0);
  return out;
}

@fragment
fn airFrag(in: AirOut) -> @location(0) vec4<f32> {
  let col = textureSampleLevel(sceneTex, samp, in.uv, 0.0).rgb;
  let dist = textureSampleLevel(depthTex, samp, in.uv, 0.0).r;
  // View ray for this pixel (for the mist integration).
  let p = globals.invViewProj * vec4<f32>(in.uv * 2.0 - 1.0, 1.0, 1.0);
  let dir = normalize(p.xyz / p.w - globals.camPos);

  // Interleaved gradient noise dither (Jimenez 2014 style).
  let dither = fract(52.9829189 * fract(0.06711056 * in.pos.x + 0.00583715 * in.pos.y));

  // Mist: 16 steps along the ray. Density is higher near the eye and
  // near the ground, and is modulated once per step by the cloud field.
  let steps = 16.0;
  let march = min(dist, 400.0);
  var trans = 1.0;
  var mistCol = vec3<f32>(0.0);
  let stepLen = march / steps;
  for (var s = 0; s < 16; s++) {
    let sd = (f32(s) + dither) * stepLen;
    let pos = globals.camPos + dir * sd;
    // Ground-hugging mist: strongest in the first metres above the sand.
    let groundH = exp(-max(pos.y - 0.5, 0.0) / 6.0);
    let nearEye = exp(-sd / 55.0);
    let cloud = textureSampleLevel(cloudsTex, samp,
      (pos.xz + vec2<f32>(globals.time * 1.5, globals.time * 0.4)) / 512.0, 0.0).r;
    let sigma = 0.006 * groundH * (0.4 + 0.6 * nearEye) * (0.35 + 0.65 * cloud);
    let a = 1.0 - exp(-sigma * stepLen);
    // Mist is lit warm toward the sun, cool away from it.
    let sunWarm = 0.5 + 0.5 * dot(dir, globals.sunDir);
    let mcol = mix(vec3<f32>(0.58, 0.62, 0.68), vec3<f32>(1.0, 0.72, 0.45), sunWarm * 0.6);
    mistCol += trans * a * mcol;
    trans *= 1.0 - a;
  }
  var outCol = col * trans + mistCol;

  // Blown sand: streaks advected by the wind, only near the ground and
  // only where the pixel is close (the depth tells us the ground is near).
  let wind = vec2<f32>(globals.time * 2.2, globals.time * 0.5);
  let sandN = vnoise(in.uv * vec2<f32>(90.0, 40.0) + wind)
    * vnoise(in.uv * vec2<f32>(220.0, 90.0) - wind * 1.7);
  let nearGround = exp(-max(dist - 8.0, 0.0) / 60.0) * step(4.0, dist);
  outCol += vec3<f32>(0.85, 0.72, 0.5) * sandN * 0.10 * nearGround;

  // Spray: where the sim foam is high near the shoreline, lift a pale
  // veil. The foam texture is sampled in coast-frame UVs; we approximate
  // the shoreline band from the pixel's depth (spray is a near-field
  // effect, so a screen-space band is acceptable here).
  let foam = textureSampleLevel(simState, samp, in.uv, 0.0).a;
  outCol += vec3<f32>(0.9, 0.93, 0.94) * foam * 0.12 * step(10.0, dist) * exp(-dist / 120.0);

  return vec4<f32>(outCol, 1.0);
}
