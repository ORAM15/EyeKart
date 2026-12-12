/* Spexlens GO 02 — Deterministic Cinematic Timeline & Optical Motion Math
 *
 * Plain browser IIFE module (no ES imports/exports).
 * Exposes window.SpexlensOpening.Timeline:
 *   - TOTAL_DURATION (6.0s)
 *   - SCENES (5 scenes matching docs/go02/CONCEPT-AND-STORYBOARD.md)
 *   - sample(t, userState, isMobile) -> immutable frame state
 *   - Math helpers (cubicBezier, easeOutQuart, easeInOutCubic, dampFactor, damp, clamp, lerp, smoothstep)
 */
(function (global) {
  'use strict';

  var NS = global.SpexlensOpening = global.SpexlensOpening || {};

  var TOTAL_DURATION = 6.0;
  var FOLDED_TEMPLE_RAD = (82 * Math.PI) / 180;
  var DEG_TO_RAD = Math.PI / 180;

  function clamp(value, min, max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    if (edge1 === edge0) return x < edge0 ? 0 : 1;
    var t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeOutQuart(t) {
    var u = clamp(t, 0, 1);
    var inv = 1 - u;
    return 1 - inv * inv * inv * inv;
  }

  function easeInOutCubic(t) {
    var u = clamp(t, 0, 1);
    return u < 0.5
      ? 4 * u * u * u
      : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }

  function dampFactor(k, dt) {
    if (!(dt > 0) || !(k > 0)) return 0;
    return 1 - Math.exp(-k * dt);
  }

  function damp(current, target, k, dt) {
    return current + (target - current) * dampFactor(k, dt);
  }

  // Exact CSS cubic-bezier(p1x, p1y, p2x, p2y) evaluator using Newton-Raphson
  // with bisection fallback for monotonic [0, 1] control points.
  function cubicBezier(p1x, p1y, p2x, p2y) {
    var cx = 3 * p1x;
    var bx = 3 * (p2x - p1x) - cx;
    var ax = 1 - cx - bx;

    var cy = 3 * p1y;
    var by = 3 * (p2y - p1y) - cy;
    var ay = 1 - cy - by;

    function sampleCurveX(t) {
      return ((ax * t + bx) * t + cx) * t;
    }

    function sampleCurveY(t) {
      return ((ay * t + by) * t + cy) * t;
    }

    function sampleCurveDerivativeX(t) {
      return (3 * ax * t + 2 * bx) * t + cx;
    }

    function solveCurveX(x) {
      var t2 = x;
      var i;
      for (i = 0; i < 8; i++) {
        var x2 = sampleCurveX(t2) - x;
        if (Math.abs(x2) < 1e-6) return t2;
        var d2 = sampleCurveDerivativeX(t2);
        if (Math.abs(d2) < 1e-6) break;
        t2 -= x2 / d2;
      }
      var t0 = 0;
      var t1 = 1;
      t2 = x;
      while (t0 < t1) {
        var xEst = sampleCurveX(t2);
        if (Math.abs(xEst - x) < 1e-6) return t2;
        if (x > xEst) t0 = t2;
        else t1 = t2;
        t2 = 0.5 * (t0 + t1);
        if (t1 - t0 < 1e-7) break;
      }
      return t2;
    }

    return function (t) {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      return sampleCurveY(solveCurveX(t));
    };
  }

  var easeAtelierOut = cubicBezier(0.16, 1.0, 0.3, 1.0);
  var easeOpticalGlide = cubicBezier(0.37, 0.0, 0.63, 1.0);

  var SCENES = Object.freeze([
    Object.freeze({
      id: 1,
      name: 'Equatorial Aberration',
      start: 0.0,
      end: 1.3,
      eyebrow: 'SPEXLENS · NAIROBI OPTICAL ATELIER',
      caption: 'Equatorial light before calibration.'
    }),
    Object.freeze({
      id: 2,
      name: 'Sabae Instrument Emergence',
      start: 1.3,
      end: 2.7,
      eyebrow: 'SABAE TITANIUM · 0.05MM TOLERANCE',
      caption: 'Japanese titanium. Equatorial light.'
    }),
    Object.freeze({
      id: 3,
      name: 'Calibration & Clarity',
      start: 2.7,
      end: 4.3,
      eyebrow: 'DIOPTRIC REFRACTION · ACTIVE LENSES',
      caption: 'Optical precision in human focus.'
    }),
    Object.freeze({
      id: 4,
      name: 'Focus Lock & Spatial Bloom',
      start: 4.3,
      end: 5.2,
      eyebrow: '0.00 D · CALIBRATION VERIFIED',
      caption: 'Precision vision, calibrated.'
    }),
    Object.freeze({
      id: 5,
      name: 'Storefront Match-Cut Handover',
      start: 5.2,
      end: 6.0,
      eyebrow: 'THE NAIROBI PRECISION COLLECTION',
      caption: ''
    })
  ]);

  function getScene(idOrIndex) {
    var id = Number(idOrIndex);
    for (var i = 0; i < SCENES.length; i++) {
      if (SCENES[i].id === id) return SCENES[i];
    }
    return SCENES[0];
  }

  function getSceneAtTime(t) {
    var clamped = clamp(Number(t) || 0, 0, TOTAL_DURATION);
    for (var i = 0; i < SCENES.length; i++) {
      var s = SCENES[i];
      if (clamped < s.end || i === SCENES.length - 1) {
        return s;
      }
    }
    return SCENES[SCENES.length - 1];
  }

  function lerpVec3(a, b, t) {
    return [
      lerp(a[0], b[0], t),
      lerp(a[1], b[1], t),
      lerp(a[2], b[2], t)
    ];
  }

  // Piecewise C1-continuous track interpolation across sorted [time, value] keyframes.
  function sampleTrackScalar(keyframes, t, easeFn) {
    if (t <= keyframes[0][0]) return keyframes[0][1];
    var last = keyframes.length - 1;
    if (t >= keyframes[last][0]) return keyframes[last][1];
    for (var i = 0; i < last; i++) {
      var k0 = keyframes[i];
      var k1 = keyframes[i + 1];
      if (t <= k1[0]) {
        var span = k1[0] - k0[0];
        var u = span > 0 ? clamp((t - k0[0]) / span, 0, 1) : 1;
        return lerp(k0[1], k1[1], easeFn(u));
      }
    }
    return keyframes[last][1];
  }

  function sampleTrackVec3(keyframes, t, easeFn) {
    if (t <= keyframes[0][0]) return keyframes[0][1].slice();
    var last = keyframes.length - 1;
    if (t >= keyframes[last][0]) return keyframes[last][1].slice();
    for (var i = 0; i < last; i++) {
      var k0 = keyframes[i];
      var k1 = keyframes[i + 1];
      if (t <= k1[0]) {
        var span = k1[0] - k0[0];
        var u = span > 0 ? clamp((t - k0[0]) / span, 0, 1) : 1;
        return lerpVec3(k0[1], k1[1], easeFn(u));
      }
    }
    return keyframes[last][1].slice();
  }

  // Smooth temple articulation: folded at 82 deg in Scene 1, unfolding
  // cleanly across 1.3s..2.5s to 0 rad with a subtle damped mechanical settle.
  function computeTempleAngle(t) {
    if (t <= 1.3) return FOLDED_TEMPLE_RAD;
    if (t >= 2.7) return 0;

    var unfold = easeInOutCubic(clamp((t - 1.3) / 1.15, 0, 1));
    var base = FOLDED_TEMPLE_RAD * (1 - unfold);

    // Whisper of damped hinge settle (at most ~1.1 deg) between 2.15s and 2.7s.
    var settle = 0;
    if (t > 2.15) {
      var s = clamp((t - 2.15) / 0.55, 0, 1);
      var env = Math.sin(s * Math.PI) * Math.exp(-3.4 * s);
      settle = -0.024 * env * Math.sin(s * Math.PI * 1.5);
    }
    return base + settle;
  }

  // Auto focus curve: 0.06 (Scene 1) -> 0.32 (Scene 2) -> 0.94 (Scene 3) -> 1.0 (Scene 4-5).
  function computeAutoFocus(t) {
    if (t <= 1.3) {
      return lerp(0.06, 0.10, easeInOutCubic(t / 1.3));
    }
    if (t <= 2.7) {
      return lerp(0.10, 0.32, easeInOutCubic((t - 1.3) / 1.4));
    }
    if (t <= 4.3) {
      return lerp(0.32, 0.94, easeInOutCubic((t - 2.7) / 1.6));
    }
    if (t <= 4.65) {
      return lerp(0.94, 1.0, easeOutQuart((t - 4.3) / 0.35));
    }
    return 1.0;
  }

  function sample(t, userState, isMobile) {
    var time = clamp(Number.isFinite(t) ? t : 0, 0, TOTAL_DURATION);
    var normalized = time / TOTAL_DURATION;
    var mobile = Boolean(isMobile);

    var state = userState || {};
    var px = clamp(Number.isFinite(state.parallaxX) ? state.parallaxX : 0, -1, 1);
    var py = clamp(Number.isFinite(state.parallaxY) ? state.parallaxY : 0, -1, 1);
    var activeScrub = Boolean(state.activeScrub);
    var hasFocusOverride =
      state.focusOverride !== null &&
      state.focusOverride !== undefined &&
      Number.isFinite(state.focusOverride);

    var scene = getSceneAtTime(time);

    // Focus & diopter telemetry
    var autoFocus = computeAutoFocus(time);
    var uFocus = autoFocus;
    if (hasFocusOverride) {
      var clampedOverride = clamp(state.focusOverride, 0, 1);
      if (time < 4.3 || activeScrub) {
        uFocus = clampedOverride;
      } else {
        uFocus = lerp(clampedOverride, 1.0, easeOutQuart(clamp((time - 4.3) / 0.35, 0, 1)));
      }
    }

    var rawDiopter = Math.max(0, 2.75 * (1.0 - uFocus));
    var isCalibrated = uFocus >= 0.96;
    var diopterValue = isCalibrated ? 0.0 : rawDiopter;
    var diopterText = isCalibrated ? '0.00 D' : ('+' + rawDiopter.toFixed(2) + ' D');

    // Ambient clarity stays inside Lens_L/R through Scene 3, then blooms radially across 4.3s..5.1s.
    var ambientClarity = 0.0;
    if (time > 4.3) {
      ambientClarity = time >= 5.1
        ? 1.0
        : easeAtelierOut(clamp((time - 4.3) / 0.8, 0, 1));
    }

    // Handover cross-dissolve opacity: 1.0 through 5.25s, then smooth fade to 0.0 at 6.0s.
    var handoverOpacity = 1.0;
    if (time > 5.25) {
      handoverOpacity = time >= TOTAL_DURATION
        ? 0.0
        : 1.0 - easeInOutCubic(clamp((time - 5.25) / 0.75, 0, 1));
    }

    // Louver shift sweeps steadily across the timeline with subtle parallax response.
    var louverShift = clamp(easeOpticalGlide(normalized) + px * 0.05 * handoverOpacity, 0, 1);

    // Optical axis reticle fades in softly in Scene 1 and clears before handover.
    var reticleIn = smoothstep(0.15, 0.85, time);
    var reticleOut = 1.0 - smoothstep(4.3, 4.95, time);
    var reticleOpacity = clamp(reticleIn * reticleOut * (0.88 + 0.08 * uFocus), 0, 1);

    // Temple articulation
    var templeAngle = computeTempleAngle(time);

    // Camera & frame choreography (desktop vs mobile aspect-safe framing)
    // Scene 1 opens oblique macro along the titanium craft before sweeping front-on in Scene 3,
    // and Scene 4-5 glides smoothly forward PAST the lenses so rims clear screen periphery cleanly.
    var camPosKeys = mobile
      ? [
          [0.0, [2.85, -0.24, 3.15]],
          [1.3, [2.15,  0.14, 3.60]],
          [2.7, [0.18,  0.08, 5.15]],
          [4.3, [0.08,  0.04, 4.90]],
          [5.18, [0.00, 0.00, 0.40]],
          [6.0, [0.00,  0.00, 0.20]]
        ]
      : [
          [0.0, [2.80, -0.22, 2.75]],
          [1.3, [1.95,  0.16, 3.15]],
          [2.7, [0.16,  0.07, 3.92]],
          [4.3, [0.08,  0.03, 3.72]],
          [5.18, [0.00, 0.00, 0.35]],
          [6.0, [0.00,  0.00, 0.20]]
        ];

    var camTargetKeys = [
      [0.0, [0.10, 0.02, 0.0]],
      [1.3, [0.05, 0.01, 0.0]],
      [2.7, [0.00, 0.00, 0.0]],
      [4.3, [0.00, 0.00, 0.0]],
      [5.2, [0.00, 0.00, 0.0]],
      [6.0, [0.00, 0.00, 0.0]]
    ];

    var fovKeys = mobile
      ? [
          [0.0, 44.0],
          [1.3, 44.0],
          [2.7, 46.0],
          [4.3, 46.0],
          [5.2, 45.0],
          [6.0, 44.0]
        ]
      : [
          [0.0, 34.0],
          [1.3, 34.0],
          [2.7, 36.0],
          [4.3, 36.0],
          [5.2, 35.0],
          [6.0, 34.0]
        ];

    var framePosKeys = [
      [0.0, [0.0, -0.05, -0.32]],
      [1.3, [0.0, -0.02, -0.14]],
      [2.7, [0.0,  0.00,  0.00]],
      [4.3, [0.0,  0.00,  0.04]],
      [5.2, [0.0,  0.00,  0.14]],
      [6.0, [0.0,  0.00,  0.34]]
    ];

    var frameRotKeys = [
      [0.0, [0.05, -0.22, 0.0]],
      [1.3, [0.03, -0.10, 0.0]],
      [2.7, [0.01,  0.00, 0.0]],
      [4.3, [0.00,  0.00, 0.0]],
      [5.2, [0.00,  0.00, 0.0]],
      [6.0, [0.00,  0.00, 0.0]]
    ];

    var lightKeys = [
      [0.0, 0.78],
      [1.3, 0.96],
      [2.7, 1.15],
      [4.3, 1.22],
      [5.2, 1.25],
      [6.0, 1.10]
    ];

    var camPos = sampleTrackVec3(camPosKeys, time, easeOpticalGlide);
    var camTarget = sampleTrackVec3(camTargetKeys, time, easeOpticalGlide);
    var fov = sampleTrackScalar(fovKeys, time, easeOpticalGlide);
    var framePos = sampleTrackVec3(framePosKeys, time, easeOpticalGlide);
    var frameRot = sampleTrackVec3(frameRotKeys, time, easeOpticalGlide);
    var lightIntensity = sampleTrackScalar(lightKeys, time, easeOpticalGlide);

    // Subtle pointer parallax attenuates cleanly during handover so match-cut aligns.
    var parallaxWeight = handoverOpacity * (1.0 - 0.55 * ambientClarity);
    camPos[0] += px * 0.12 * parallaxWeight;
    camPos[1] -= py * 0.07 * parallaxWeight;
    frameRot[1] += px * (5.5 * DEG_TO_RAD) * parallaxWeight;
    frameRot[0] += py * (3.5 * DEG_TO_RAD) * parallaxWeight;

    return Object.freeze({
      time: time,
      normalized: normalized,
      sceneIndex: scene.id,
      sceneName: scene.name,
      eyebrow: scene.eyebrow,
      caption: scene.caption,
      uFocus: uFocus,
      diopterValue: diopterValue,
      diopterText: diopterText,
      ambientClarity: ambientClarity,
      louverShift: louverShift,
      reticleOpacity: reticleOpacity,
      templeAngle: templeAngle,
      framePos: Object.freeze(framePos),
      frameRot: Object.freeze(frameRot),
      camPos: Object.freeze(camPos),
      camTarget: Object.freeze(camTarget),
      fov: fov,
      lightIntensity: lightIntensity,
      handoverOpacity: handoverOpacity
    });
  }

  NS.Timeline = Object.freeze({
    TOTAL_DURATION: TOTAL_DURATION,
    SCENES: SCENES,
    getScene: getScene,
    getSceneAtTime: getSceneAtTime,
    sample: sample,
    clamp: clamp,
    lerp: lerp,
    smoothstep: smoothstep,
    cubicBezier: cubicBezier,
    easeOutQuart: easeOutQuart,
    easeInOutCubic: easeInOutCubic,
    dampFactor: dampFactor,
    damp: damp
  });
})(typeof window !== 'undefined' ? window : this);
