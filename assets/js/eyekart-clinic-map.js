/* EyeKart clinic contour map — Saltmere-style "Interactive Topography"
 * (free build, 2026-11-30).
 *
 * Saltmere's history section is a dark navy contour map with thin pale
 * contour lines, a dotted survey route, markers and place labels, and an
 * interactive map where pressing it sends a wave across the contours.
 * This is the same idea with EyeKart's own data: a schematic contour map
 * of Nairobi with the 4 real clinics (Westlands Square, Sarit Centre,
 * Junction Mall, Village Market) joined by a dotted route.
 *
 * The map is a 2D canvas (no new assets): deterministic wobbly contour
 * rings around three fixed peaks, a dashed route through the markers,
 * and an expanding wave ring when the map is pressed or the "Send a
 * wave" button is used. The markers are real DOM buttons (keyboard
 * accessible); picking one shows that clinic's hours in the frosted
 * info card. The map is schematic — positions are illustrative, not
 * surveyed geography (the caption says so).
 *
 * Reduced motion: the map draws once, statically; the wave button shows
 * a single still ring instead of animating. Without JS or canvas, the
 * markers and the default info card still work.
 */
(function (global) {
  'use strict';

  var REDUCED = false;
  try {
    REDUCED = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    REDUCED = false;
  }

  // Fixed contour peaks (fractions of the canvas) — deterministic, so
  // the map looks the same on every load.
  var PEAKS = [
    { x: 0.20, y: 0.30, r: 0.16, ph: 0.7 },
    { x: 0.62, y: 0.66, r: 0.20, ph: 2.1 },
    { x: 0.86, y: 0.24, r: 0.13, ph: 4.0 }
  ];
  var RINGS_PER_PEAK = 6;

  function wobble(theta, ph) {
    return 1 + 0.16 * Math.sin(3 * theta + ph) + 0.08 * Math.sin(7 * theta + ph * 2.3);
  }

  function init() {
    var section = document.getElementById('ek-clinic-map');
    if (!section) return;
    var canvas = section.querySelector('[data-ek-map-canvas]');
    var ctx = canvas ? canvas.getContext('2d') : null;
    var markers = section.querySelectorAll('[data-ek-map-clinic]');
    // The info card uses its own attribute names on purpose: the marker
    // buttons also carry data-ek-map-detail / data-ek-map-hours, so a
    // plain [data-ek-map-detail] query would match a marker first and
    // select() would overwrite the marker's label instead of the card.
    var infoName = section.querySelector('[data-ek-map-info-name]');
    var infoDetail = section.querySelector('[data-ek-map-info-detail]');
    var infoHours = section.querySelector('[data-ek-map-info-hours]');
    var waveBtn = section.querySelector('[data-ek-map-wave]');
    if (!canvas || !ctx || !markers.length) return;

    var W = 0, H = 0, dpr = 1;
    var waves = []; // { x, y, r, maxR, alpha }
    var rafId = null;
    var selected = null;

    function clinicData(btn) {
      return {
        name: btn.getAttribute('data-ek-map-clinic') || '',
        detail: btn.getAttribute('data-ek-map-detail') || '',
        hours: btn.getAttribute('data-ek-map-hours') || '',
        x: parseFloat(btn.getAttribute('data-x') || '0.5') || 0.5,
        y: parseFloat(btn.getAttribute('data-y') || '0.5') || 0.5
      };
    }

    function select(btn) {
      if (selected) selected.classList.remove('ek-map-marker-active');
      selected = btn;
      btn.classList.add('ek-map-marker-active');
      var d = clinicData(btn);
      if (infoName) infoName.textContent = d.name;
      if (infoDetail) infoDetail.textContent = d.detail;
      if (infoHours) infoHours.textContent = d.hours;
    }

    function drawRing(cx, cy, radius, ph, bright) {
      ctx.beginPath();
      var steps = 72;
      for (var i = 0; i <= steps; i++) {
        var th = (i / steps) * Math.PI * 2;
        var r = radius * wobble(th, ph);
        var x = cx + Math.cos(th) * r;
        var y = cy + Math.sin(th) * r * 0.82; // gently squashed ellipses
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = bright ? 'rgba(199,210,254,0.55)' : 'rgba(199,210,254,0.26)';
      ctx.lineWidth = bright ? 1.4 : 1;
      ctx.stroke();
    }

    function draw() {
      if (!W || !H) return;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, W, H);
      // Contour rings.
      for (var p = 0; p < PEAKS.length; p++) {
        var peak = PEAKS[p];
        for (var r = 1; r <= RINGS_PER_PEAK; r++) {
          drawRing(peak.x * W, peak.y * H, (peak.r * r / RINGS_PER_PEAK) * Math.min(W, H) * 1.15, peak.ph, r === RINGS_PER_PEAK);
        }
      }
      // Dotted survey route through the clinics, in marker order.
      if (markers.length > 1) {
        ctx.beginPath();
        for (var m = 0; m < markers.length; m++) {
          var d = clinicData(markers[m]);
          var x = d.x * W, y = d.y * H;
          if (m === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.setLineDash([2, 8]);
        ctx.strokeStyle = 'rgba(143,163,255,0.75)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Waves: expanding rings that brighten the contours they cross.
      for (var w = 0; w < waves.length; w++) {
        var wave = waves[w];
        ctx.beginPath();
        ctx.arc(wave.x, wave.y, wave.r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(103,232,249,' + wave.alpha.toFixed(3) + ')';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(wave.x, wave.y, Math.max(0, wave.r * 0.82), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(143,163,255,' + (wave.alpha * 0.6).toFixed(3) + ')';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    function tick() {
      rafId = null;
      var alive = false;
      for (var i = waves.length - 1; i >= 0; i--) {
        var wave = waves[i];
        wave.r += Math.max(W, H) * 0.011;
        wave.alpha = Math.max(0, 0.9 * (1 - wave.r / wave.maxR));
        if (wave.r >= wave.maxR || wave.alpha <= 0) {
          waves.splice(i, 1);
        } else {
          alive = true;
        }
      }
      draw();
      if (alive) rafId = global.requestAnimationFrame(tick);
    }

    function sendWave(x, y) {
      if (REDUCED) {
        // Still ring, no animation.
        waves = [{ x: x, y: y, r: Math.max(W, H) * 0.18, maxR: Math.max(W, H) * 0.18, alpha: 0.55 }];
        draw();
        return;
      }
      waves.push({ x: x, y: y, r: 6, maxR: Math.max(W, H) * 0.85, alpha: 0.9 });
      if (rafId === null) rafId = global.requestAnimationFrame(tick);
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      W = Math.round(rect.width);
      H = Math.round(rect.height);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    // Markers: pick the clinic (and its hours) when pressed.
    for (var i = 0; i < markers.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () { select(btn); });
      })(markers[i]);
    }
    // Pressing the map itself sends a wave from that point.
    canvas.addEventListener('pointerdown', function (e) {
      var rect = canvas.getBoundingClientRect();
      sendWave(e.clientX - rect.left, e.clientY - rect.top);
    });
    if (waveBtn) {
      waveBtn.addEventListener('click', function () { sendWave(W / 2, H / 2); });
    }

    if (markers.length) select(markers[0]);
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(resize);
      ro.observe(canvas);
    } else {
      global.addEventListener('resize', resize);
    }
    resize();
    // One gentle wave on arrival, so the map is alive without a press
    // (skipped entirely for reduced motion).
    if (!REDUCED) {
      setTimeout(function () { if (W && H) sendWave(W * 0.5, H * 0.45); }, 900);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
