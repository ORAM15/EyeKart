/* GO 02 — Spexlens Optical Threshold: Custom GLSL ES 1.00 Shaders & Procedural Titanium Maps.
 * WebGL1 + Three.js r128 compatible plain IIFE module (no ES imports/exports).
 */
(function (global) {
  'use strict';

  var root = global.SpexlensOpening = global.SpexlensOpening || {};

  // Pass 1: Aspect-preserving cover-fit portrait shader into rtSharp
  var PORTRAIT_VERT = [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  var PORTRAIT_FRAG = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'uniform vec2 uUvOffset;',
    'uniform vec2 uUvScale;',
    'void main() {',
    '  vec2 sampleUv = clamp(uUvOffset + vUv * uUvScale, vec2(0.001), vec2(0.999));',
    '  gl_FragColor = texture2D(uTex, sampleUv);',
    '}'
  ].join('\n');

  // Pass 2: 6-tap Vogel/disc bokeh blur shader with directional equatorial louver streak
  // and gentle radial chromatic dispersion for rtBlur.
  var BLUR_VERT = [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  var BLUR_FRAG = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'uniform vec2 uTexelSize;',
    'uniform float uBlurRadius;',
    'uniform float uChroma;',
    '',
    'vec3 sampleChroma(vec2 uv, vec2 disp) {',
    '  float r = texture2D(uTex, clamp(uv + disp, vec2(0.002), vec2(0.998))).r;',
    '  float g = texture2D(uTex, clamp(uv, vec2(0.002), vec2(0.998))).g;',
    '  float b = texture2D(uTex, clamp(uv - disp, vec2(0.002), vec2(0.998))).b;',
    '  return vec3(r, g, b);',
    '}',
    '',
    'void main() {',
    '  vec2 stepUv = uTexelSize * uBlurRadius;',
    '  // Equatorial louver directional stretch (1.35x along raking horizontal-diagonal)',
    '  vec2 streak = vec2(1.35, 0.80);',
    '  vec2 disp = (vUv - 0.5) * uChroma;',
    '',
    '  vec3 acc = vec3(0.0);',
    '  // 6-tap Vogel spiral disc (golden angle 2.39996 rad)',
    '  acc += sampleChroma(vUv + vec2( 0.289,  0.000) * streak * stepUv, disp);',
    '  acc += sampleChroma(vUv + vec2(-0.369,  0.338) * streak * stepUv, disp);',
    '  acc += sampleChroma(vUv + vec2( 0.056, -0.643) * streak * stepUv, disp);',
    '  acc += sampleChroma(vUv + vec2( 0.465,  0.606) * streak * stepUv, disp);',
    '  acc += sampleChroma(vUv + vec2(-0.852, -0.151) * streak * stepUv, disp);',
    '  acc += sampleChroma(vUv + vec2( 0.808, -0.513) * streak * stepUv, disp);',
    '',
    '  gl_FragColor = vec4(acc * (1.0 / 6.0), 1.0);',
    '}'
  ].join('\n');

  // Pass 3A: Fullscreen backdrop blending rtBlur & rtSharp via expanding radial clarity
  // centered on dual projected lens centers uLensL / uLensR, with raking equatorial louver rays.
  var BACKDROP_VERT = [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = vec4(position.xy, 0.9999, 1.0);',
    '}'
  ].join('\n');

  var BACKDROP_FRAG = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTexSharp;',
    'uniform sampler2D uTexBlur;',
    'uniform vec2 uResolution;',
    'uniform vec2 uLensL;',
    'uniform vec2 uLensR;',
    'uniform float uAmbientClarity;',
    'uniform float uLouverShift;',
    'uniform float uThemeDark;',
    'uniform float uFocus;',
    '',
    'void main() {',
    '  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);',
    '  float dL = length((vUv - uLensL) * aspect);',
    '  float dR = length((vUv - uLensR) * aspect);',
    '  float dLens = min(dL, dR);',
    '',
    '  float bloomR = clamp(uAmbientClarity, 0.0, 1.0) * 1.65;',
    '  float clarity = smoothstep(bloomR + 0.10, bloomR - 0.14, dLens) * smoothstep(0.0, 0.04, uAmbientClarity);',
    '',
    '  vec2 fromC = vUv - 0.5;',
    '  float r2 = dot(fromC, fromC);',
    '  float ca = (1.0 - clarity) * (0.0035 + 0.0065 * r2) * (1.0 - 0.35 * clamp(uFocus, 0.0, 1.0));',
    '',
    '  vec3 blurCol = vec3(',
    '    texture2D(uTexBlur, clamp(vUv + fromC * ca, vec2(0.002), vec2(0.998))).r,',
    '    texture2D(uTexBlur, vUv).g,',
    '    texture2D(uTexBlur, clamp(vUv - fromC * ca, vec2(0.002), vec2(0.998))).b',
    '  );',
    '  vec3 sharpCol = texture2D(uTexSharp, vUv).rgb;',
    '  vec3 col = mix(blurCol, sharpCol, clarity);',
    '',
    '  // Animated raking equatorial louver rays (#E5D7B7)',
    '  float diag = vUv.x * 0.86 + vUv.y * 0.42;',
    '  float band1 = pow(0.5 + 0.5 * cos(diag * 18.0 - uLouverShift * 2.4), 3.0);',
    '  float band2 = pow(0.5 + 0.5 * cos((vUv.x * 0.65 - vUv.y * 0.35) * 9.0 + uLouverShift * 1.1), 2.0);',
    '  float rayField = (0.55 * band1 + 0.45 * band2) * (1.0 - clarity * 0.88);',
    '  float rayMask = rayField * smoothstep(0.04, 0.90, vUv.y) * smoothstep(0.95, 0.18, length(fromC));',
    '  vec3 champagne = vec3(0.898, 0.843, 0.718);',
    '',
    '  // Theme-aware edge integration (#05070d dark obsidian / #FDFBF6 optical ivory)',
    '  vec3 obsidian = vec3(0.0196, 0.0275, 0.0510);',
    '  vec3 ivory = vec3(0.9922, 0.9843, 0.9647);',
    '  float edgeVig = smoothstep(0.18, 0.80, length(fromC * vec2(1.05, 0.95)));',
    '',
    '  if (uThemeDark > 0.5) {',
    '    float darkDim = mix(0.40, 1.0, clarity);',
    '    col *= darkDim;',
    '    col = mix(col, obsidian, edgeVig * mix(0.88, 0.22, clarity));',
    '    col += champagne * rayMask * 0.16;',
    '  } else {',
    '    col = mix(col, ivory, edgeVig * mix(0.84, 0.18, clarity));',
    '    col = mix(col, mix(col, ivory, 0.45), (1.0 - clarity) * 0.42);',
    '    col = mix(col, champagne, rayMask * 0.20);',
    '  }',
    '',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  // Pass 3B: Custom ShaderMaterial for Lens_L and Lens_R (transparent: false, depth-tested).
  // Resolves rtBlur -> rtSharp inside the 3D lens geometry with spherical diopter bend,
  // R/G/B chromatic convergence, rim micro-caustic glint, and Schlick Fresnel AR sheen.
  var LENS_VERT = [
    'varying vec2 vUv;',
    'varying vec3 vNormal;',
    'varying vec3 vViewDir;',
    'void main() {',
    '  vUv = uv;',
    '  vNormal = normalize(normalMatrix * normal);',
    '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
    '  vViewDir = normalize(-mvPos.xyz);',
    '  gl_Position = projectionMatrix * mvPos;',
    '}'
  ].join('\n');

  var LENS_FRAG = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'varying vec3 vNormal;',
    'varying vec3 vViewDir;',
    'uniform sampler2D uTexSharp;',
    'uniform sampler2D uTexBlur;',
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'uniform highp vec2 uResolution;',
    '#else',
    'uniform vec2 uResolution;',
    '#endif',
    'uniform float uFocus;',
    'uniform float uTime;',
    'uniform float uThemeDark;',
    'uniform float uLightIntensity;',
    '',
    'void main() {',
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    '  highp vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));',
    '#else',
    '  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));',
    '#endif',
    '  vec2 lensLocal = (vUv - 0.5) * 2.0;',
    '  float r = clamp(length(lensLocal), 0.0, 1.25);',
    '  float focus = clamp(uFocus, 0.0, 1.0);',
    '  float sharpMix = smoothstep(0.08, 0.94, focus);',
    '',
    '  // Subtle spherical diopter magnification toward lens optical axis',
    '  float diopterBend = (0.010 + (1.0 - focus) * 0.014) * (1.0 - 0.55 * min(r * r, 1.0));',
    '  vec2 refractedUv = screenUv - lensLocal * diopterBend * 0.45;',
    '',
    '  // R/G/B chromatic convergence (converges to 0px as uFocus -> 1.0)',
    '  float fringe = (1.0 - smoothstep(0.18, 0.96, focus)) * 0.0080 * (0.30 + 0.70 * r);',
    '  vec2 fVec = lensLocal * fringe;',
    '',
    '  vec3 blurSample = vec3(',
    '    texture2D(uTexBlur, clamp(refractedUv + fVec, vec2(0.002), vec2(0.998))).r,',
    '    texture2D(uTexBlur, clamp(refractedUv, vec2(0.002), vec2(0.998))).g,',
    '    texture2D(uTexBlur, clamp(refractedUv - fVec, vec2(0.002), vec2(0.998))).b',
    '  );',
    '  vec3 sharpSample = vec3(',
    '    texture2D(uTexSharp, clamp(refractedUv + fVec * 0.35, vec2(0.002), vec2(0.998))).r,',
    '    texture2D(uTexSharp, clamp(refractedUv, vec2(0.002), vec2(0.998))).g,',
    '    texture2D(uTexSharp, clamp(refractedUv - fVec * 0.35, vec2(0.002), vec2(0.998))).b',
    '  );',
    '',
    '  vec3 opticalCol = mix(blurSample, sharpSample, sharpMix);',
    '  // Subtle optical glass transmission contrast inside calibrated lenses',
    '  opticalCol = mix(opticalCol, opticalCol * vec3(1.01, 1.02, 1.03), 0.25);',
    '',
    '  // Rim micro-caustic glint along bevel edge',
    '  float rimBand = smoothstep(0.74, 0.98, r);',
    '  float causticWave = pow(0.5 + 0.5 * cos(lensLocal.x * 4.5 + lensLocal.y * 3.0 - uTime * 1.4), 3.0);',
    '  vec3 champagne = vec3(0.898, 0.843, 0.718);',
    '  opticalCol += champagne * rimBand * causticWave * (0.12 + 0.08 * uLightIntensity);',
    '',
    '  // Physically plausible Schlick Fresnel AR coating sheen (#06B6D4 / #E5D7B7)',
    '  vec3 N = normalize(vNormal);',
    '  if (!gl_FrontFacing) N = -N;',
    '  vec3 V = normalize(vViewDir);',
    '  float ndotv = clamp(dot(N, V), 0.0, 1.0);',
    '  float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.0);',
    '  vec3 arCyan = vec3(0.024, 0.714, 0.831);',
    '  vec3 arTint = mix(arCyan, champagne, 0.32 + 0.30 * sin(vUv.x * 3.14159 + uTime * 0.65));',
    '  float arStrength = (uThemeDark > 0.5 ? 0.34 : 0.24) * (0.65 + 0.35 * uLightIntensity);',
    '  opticalCol += arTint * fresnel * arStrength;',
    '',
    '  // Soft diagonal AR specular sweep across lens curvature',
    '  float sheenAxis = vUv.x * 0.75 + vUv.y * 0.65 - (0.55 + 0.25 * sin(uTime * 0.8));',
    '  float sheenBand = exp(-sheenAxis * sheenAxis * 36.0) * 0.08 * (0.5 + 0.5 * uLightIntensity);',
    '  opticalCol += mix(arCyan, vec3(1.0), 0.5) * sheenBand;',
    '',
    '  gl_FragColor = vec4(clamp(opticalCol, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  // Procedural 256x256 anisotropic brushed titanium bumpMap + roughnessMap
  function createBrushedTitaniumMaps(THREE) {
    if (!THREE || typeof document === 'undefined') {
      return { bumpMap: null, roughnessMap: null, dispose: function () {} };
    }

    var size = 256;
    var bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    var roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;

    var bCtx = bumpCanvas.getContext('2d');
    var rCtx = roughCanvas.getContext('2d');
    var bImg = bCtx.createImageData(size, size);
    var rImg = rCtx.createImageData(size, size);
    var bData = bImg.data;
    var rData = rImg.data;

    // Deterministic LCG PRNG for flicker-free anisotropic micro-grooves
    var seed = 1337902;
    function nextRand() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    for (var y = 0; y < size; y++) {
      var rowBase = 128 + (nextRand() - 0.5) * 44;
      var rowPhase = nextRand() * Math.PI * 2;
      var rowFreq = 0.04 + nextRand() * 0.08;
      var roughBase = 188 + (nextRand() - 0.5) * 34;

      for (var x = 0; x < size; x++) {
        var idx = (y * size + x) * 4;
        var streak = Math.sin(x * rowFreq + rowPhase) * 14 + Math.sin(x * 0.17 + y * 0.02) * 6;
        var micro = (nextRand() - 0.5) * 14;

        var bVal = Math.max(40, Math.min(220, Math.round(rowBase + streak + micro)));
        var rVal = Math.max(140, Math.min(242, Math.round(roughBase + streak * 0.45 + micro * 0.5)));

        bData[idx] = bVal;
        bData[idx + 1] = bVal;
        bData[idx + 2] = bVal;
        bData[idx + 3] = 255;

        rData[idx] = rVal;
        rData[idx + 1] = rVal;
        rData[idx + 2] = rVal;
        rData[idx + 3] = 255;
      }
    }

    bCtx.putImageData(bImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    var bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(3, 3);
    bumpMap.needsUpdate = true;

    var roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(3, 3);
    roughnessMap.needsUpdate = true;

    return {
      bumpMap: bumpMap,
      roughnessMap: roughnessMap,
      dispose: function () {
        try { if (bumpMap) bumpMap.dispose(); } catch (e) {}
        try { if (roughnessMap) roughnessMap.dispose(); } catch (e) {}
        bumpMap = null;
        roughnessMap = null;
      }
    };
  }

  root.Shaders = {
    PORTRAIT_VERT: PORTRAIT_VERT,
    PORTRAIT_FRAG: PORTRAIT_FRAG,
    BLUR_VERT: BLUR_VERT,
    BLUR_FRAG: BLUR_FRAG,
    BACKDROP_VERT: BACKDROP_VERT,
    BACKDROP_FRAG: BACKDROP_FRAG,
    LENS_VERT: LENS_VERT,
    LENS_FRAG: LENS_FRAG,
    createBrushedTitaniumMaps: createBrushedTitaniumMaps
  };
})(typeof window !== 'undefined' ? window : this);
