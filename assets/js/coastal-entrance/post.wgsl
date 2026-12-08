// post.wgsl — print pass: glow, tone curve, vignette, grain (our own code).
//
// Glow: the bright pass is blurred by sampling 4 taps at increasing
// radius (a cheap stand-in for the design's "halve 6x and add back");
// then exposure, an ACES-like curve (Narkowicz fit), S-contrast, a soft
// vignette and animated grain.

@group(0) @binding(0) var airTex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

struct PostUniforms {
  time: f32,
  exposure: f32,
  pad0: f32,
  pad1: f32,
};
@group(0) @binding(2) var<uniform> postU: PostUniforms;

struct PostOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn postVert(@builtin(vertex_index) vi: u32) -> PostOut {
  var out: PostOut;
  let p = vec2<f32>(f32((vi << 1u) & 2u), f32(vi & 2u));
  out.uv = p;
  out.pos = vec4<f32>(p * 2.0 - 1.0, 0.0, 1.0);
  return out;
}

fn hash21(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
}

// ACES fitted curve (Narkowicz 2015 approximation).
fn aces(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn postFrag(in: PostOut) -> @location(0) vec4<f32> {
  let texSize = vec2<f32>(textureDimensions(airTex));
  let px = 1.0 / texSize;
  var col = textureSampleLevel(airTex, samp, in.uv, 0.0).rgb;
  // Glow: bright-pass taps at 4 radii, added back.
  var glow = vec3<f32>(0.0);
  glow += textureSampleLevel(airTex, samp, in.uv + vec2<f32>(px.x, 0.0) * 2.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv - vec2<f32>(px.x, 0.0) * 2.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv + vec2<f32>(0.0, px.y) * 2.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv - vec2<f32>(0.0, px.y) * 2.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv + vec2<f32>(px.x, px.y) * 5.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv - vec2<f32>(px.x, px.y) * 5.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv + vec2<f32>(px.x, -px.y) * 9.0, 0.0).rgb;
  glow += textureSampleLevel(airTex, samp, in.uv - vec2<f32>(px.x, -px.y) * 9.0, 0.0).rgb;
  glow /= 8.0;
  let bright = max(glow - vec3<f32>(0.55), vec3<f32>(0.0));
  col += bright * 0.45;
  // Exposure + ACES-like curve + gentle S-contrast.
  col *= postU.exposure;
  col = aces(col);
  col = clamp((col - 0.5) * 1.06 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0));
  // Soft vignette.
  let d = distance(in.uv, vec2<f32>(0.5));
  col *= 1.0 - 0.28 * smoothstep(0.45, 0.95, d);
  // Animated grain.
  let g = hash21(in.pos.xy + fract(postU.time) * 61.7) - 0.5;
  col += vec3<f32>(g * 0.028);
  return vec4<f32>(col, 1.0);
}
