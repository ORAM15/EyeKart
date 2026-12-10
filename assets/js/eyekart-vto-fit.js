/** Display-space fitting for the optical mirror. No camera data leaves this module. */
(function (global) {
  'use strict';

  const REFERENCE_EYE_SPAN_MM = 64;
  const REFERENCE_FACE_SPAN_MM = 140;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const interpolate = (a, b, t) => a + (b - a) * t;
  const finiteDimension = value => Number.isFinite(value) && value > 0;
  const subtract = (a, b) => a.map((value, index) => value - b[index]);
  const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = a => Math.hypot(...a);

  function normalize(vector) {
    const magnitude = length(vector);
    return magnitude > 1e-6 ? vector.map(value => value / magnitude) : null;
  }

  /** Object-fit mapping, with object position expressed as fractional CSS alignment. */
  function createProjection({ sourceWidth, sourceHeight, width, height, fit = 'cover', mirror = false, positionX = 0.5, positionY = 0.5 }) {
    if (![sourceWidth, sourceHeight, width, height].every(finiteDimension)) return null;
    if (!['cover', 'contain'].includes(fit)) return null;
    const scale = (fit === 'contain' ? Math.min : Math.max)(width / sourceWidth, height / sourceHeight);
    const drawWidth = sourceWidth * scale;
    const drawHeight = sourceHeight * scale;
    const offsetX = (width - drawWidth) * positionX;
    const offsetY = (height - drawHeight) * positionY;
    return {
      width,
      height,
      mirror,
      point(landmark) {
        if (!landmark || !Number.isFinite(landmark.x) || !Number.isFinite(landmark.y)) return null;
        const x = offsetX + landmark.x * drawWidth;
        return {
          x: mirror ? width - x : x,
          y: offsetY + landmark.y * drawHeight,
          // Face Landmarker uses approximately the same scale as normalized X
          // for its relative depth, with negative Z closer to the camera.
          z: Number.isFinite(landmark.z) ? -landmark.z * drawWidth : 0
        };
      }
    };
  }

  function frameWidthMm(frame) {
    if (finiteDimension(frame?.frameTotalWidth)) return frame.frameTotalWidth;
    if (finiteDimension(frame?.lensWidth) && finiteDimension(frame?.bridge)) return 2 * frame.lensWidth + frame.bridge + 12;
    return null;
  }

  function orthonormalBasis(rightDirection, upDirection) {
    const right = normalize(rightDirection);
    if (!right) return null;
    const forward = normalize(cross(right, upDirection));
    if (!forward) return null;
    return { right, up: cross(forward, right), forward };
  }

  function angles(basis) {
    const { forward, right } = basis;
    return {
      yaw: Math.atan2(forward[0], forward[2]),
      pitch: Math.atan2(-forward[1], Math.hypot(forward[0], forward[2])),
      roll: Math.atan2(-right[1], right[0])
    };
  }

  /**
   * Landmark values are an approximation: the axial span uses the inferred
   * depth component so model rotation (rather than another width multiplier)
   * provides foreshortening. The 64/140 mm visual priors are never patient PD.
   * Returns null on unsupported or degenerate geometry rather than inventing
   * a pose. Three.js consumers can use makeBasis with the three unit vectors.
   */
  function fitFace(landmarks, projection, frame) {
    const widthMm = frameWidthMm(frame);
    if (!landmarks || !projection || !widthMm) return null;
    // Inner and outer eye corners, glabella and ridge, forehead/chin, zygion.
    const points = [33, 133, 362, 263, 168, 6, 10, 152, 234, 454].map(index => projection.point(landmarks[index]));
    if (points.slice(0, 8).some(point => !point)) return null;
    const [outerRight, innerRight, innerLeft, outerLeft, glabella, ridge, forehead, chin, faceRight, faceLeft] = points;
    const world = point => [point.x, -point.y, point.z];
    const midpoint = (a, b) => a.map((value, index) => (value + b[index]) / 2);
    const leftEye = midpoint(world(innerLeft), world(outerLeft));
    const rightEye = midpoint(world(innerRight), world(outerRight));
    const sideDirection = subtract(leftEye, rightEye);
    const eyeSpan = length(sideDirection);
    if (eyeSpan < projection.width * 0.015 || eyeSpan > projection.width * 0.95) return null;
    // With a mirrored view, reorient the X axis along the reflected face's
    // right-hand side. The cross product restores a proper rotation (det=1).
    const rightDirection = projection.mirror ? sideDirection.map(value => -value) : sideDirection;
    const basis = orthonormalBasis(rightDirection, subtract(world(forehead), world(chin)));
    if (!basis || basis.forward[2] <= 0.15) return null;
    const faceSpan = faceRight && faceLeft ? length(subtract(world(faceLeft), world(faceRight))) : null;
    const eyeScale = eyeSpan / REFERENCE_EYE_SPAN_MM;
    const plausibleFaceSpan = faceSpan && faceSpan >= 1.5 * eyeSpan && faceSpan <= 2.75 * eyeSpan;
    const pxPerMm = plausibleFaceSpan ? interpolate(eyeScale, faceSpan / REFERENCE_FACE_SPAN_MM, 0.3) : eyeScale;
    const bridge = {
      x: interpolate(glabella.x, ridge.x, 0.42),
      y: interpolate(glabella.y, ridge.y, 0.42),
      z: interpolate(glabella.z, ridge.z, 0.42)
    };
    // Relative to the nose anchor, in head-local +Y. The user's fit slider can
    // subsequently move the whole rig without changing this observed offset.
    const eyeOffset = subtract(midpoint(leftEye, rightEye), world(bridge));
    return {
      ...bridge,
      eyeHeightMm: dot(eyeOffset, basis.up) / pxPerMm,
      frameWidth: widthMm * pxPerMm,
      widthMm,
      pxPerMm,
      eyeSpan,
      faceSpan,
      basis,
      ...angles(basis)
    };
  }

  /** Time-based adaptive smoothing. Reset by passing no previous fit. */
  function smoothFit(previous, next, elapsedMs) {
    if (!next || !previous || !Number.isFinite(elapsedMs) || elapsedMs <= 0 || elapsedMs > 180) return next;
    const dt = clamp(elapsedMs / 1000, 0.004, 0.12);
    const scalarSpeed = Math.hypot(next.x - previous.x, next.y - previous.y, next.frameWidth - previous.frameWidth)
      / (next.eyeSpan * dt);
    const dotForward = clamp(dot(previous.basis.forward, next.basis.forward), -1, 1);
    const dotRight = clamp(dot(previous.basis.right, next.basis.right), -1, 1);
    const angularSpeed = Math.max(Math.acos(dotForward), Math.acos(dotRight)) / dt;
    const cutoff = clamp(2.2 + 2.4 * scalarSpeed + 0.8 * angularSpeed, 2.2, 16);
    const alpha = 1 - Math.exp(-2 * Math.PI * dt * cutoff);
    const blendVector = (a, b) => a.map((value, index) => interpolate(value, b[index], alpha));
    const basis = orthonormalBasis(blendVector(previous.basis.right, next.basis.right), blendVector(previous.basis.up, next.basis.up))
      || next.basis;
    const pxPerMm = interpolate(previous.pxPerMm, next.pxPerMm, alpha);
    return {
      ...next,
      x: interpolate(previous.x, next.x, alpha),
      y: interpolate(previous.y, next.y, alpha),
      z: interpolate(previous.z, next.z, alpha),
      eyeHeightMm: interpolate(previous.eyeHeightMm, next.eyeHeightMm, alpha),
      pxPerMm,
      frameWidth: next.widthMm * pxPerMm,
      basis,
      ...angles(basis)
    };
  }

  const fit = { createProjection, fitFace, smoothFit, frameWidthMm };
  if (typeof module === 'object' && module.exports) module.exports = fit;
  else global.EyeKartVTOFit = fit;
})(typeof globalThis !== 'undefined' ? globalThis : this);
