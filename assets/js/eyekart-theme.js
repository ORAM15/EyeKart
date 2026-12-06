/* EyeKart theme toggle: dark mode for the whole site (Saltmere default).
 *
 * Navigation here is full page loads (the router sets
 * window.location.href), so the choice must survive across documents:
 * it lives in localStorage under "eyekart-theme". First visit with no
 * saved choice is dark (the Saltmere default); a saved choice always
 * wins, so a user who picks light stays light.
 *
 * Anti-flash: each panel also carries a tiny inline <script> right
 * after <head> that applies the saved class before first paint. This
 * file re-applies the same decision (same key, same logic) and owns
 * the toggle button, so the two can never disagree.
 *
 * Saltmere ambience (dark mode only): a fixed starfield canvas with
 * ~60 tiny slowly-drifting glowing dots behind the content, and a
 * scroll fade-in that reveals each <section> as it arrives. Both
 * respect prefers-reduced-motion (off entirely) and never run in
 * light mode. The reveal classes live in eyekart-dark.css and are
 * added here, so without this file (or without JS) nothing is hidden.
 */
(function (global) {
  'use strict';

  var KEY = 'eyekart-theme';

  function saved() {
    try { return global.localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function resolve() {
    var s = saved();
    if (s === 'dark' || s === 'light') return s;
    return 'dark'; // Saltmere default: dark on first visit
  }

  var REDUCED = false;
  try {
    REDUCED = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    REDUCED = false;
  }

  // ---- Saltmere starfield (dark mode only, cheap, pausable) ----
  var starCanvas = null;
  var starCtx = null;
  var starDots = [];
  var starRaf = null;
  var starHidden = false;

  function starResize() {
    if (!starCanvas) return;
    var dpr = Math.min(global.devicePixelRatio || 1, 1.5);
    starCanvas.width = Math.round(global.innerWidth * dpr);
    starCanvas.height = Math.round(global.innerHeight * dpr);
    starCanvas.style.width = global.innerWidth + 'px';
    starCanvas.style.height = global.innerHeight + 'px';
    if (starCtx) starCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function starTick() {
    starRaf = null;
    if (!starCanvas || !starCtx || starHidden) return;
    var w = global.innerWidth, h = global.innerHeight;
    starCtx.clearRect(0, 0, w, h);
    var t = Date.now() / 1000;
    for (var i = 0; i < starDots.length; i++) {
      var d = starDots[i];
      d.x += d.vx;
      d.y += d.vy;
      if (d.x < -4) d.x = w + 4;
      if (d.x > w + 4) d.x = -4;
      if (d.y < -4) d.y = h + 4;
      if (d.y > h + 4) d.y = -4;
      var tw = 0.55 + 0.45 * Math.sin(t * d.tw + d.ph);
      starCtx.globalAlpha = d.a * tw;
      starCtx.fillStyle = d.c;
      starCtx.beginPath();
      starCtx.arc(d.x, d.y, d.r, 0, 6.2832);
      starCtx.fill();
    }
    starCtx.globalAlpha = 1;
    starRaf = global.requestAnimationFrame(starTick);
  }

  function startStarfield() {
    if (REDUCED || starCanvas) return;
    var doc = global.document;
    if (!doc.body) return;
    starCanvas = doc.createElement('canvas');
    starCanvas.id = 'ek-starfield';
    starCanvas.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(starCanvas);
    starCtx = starCanvas.getContext('2d');
    if (!starCtx) { stopStarfield(); return; }
    var colours = ['#ffffff', '#c7d2fe', '#8fa3ff', '#67e8f9'];
    starDots = [];
    for (var i = 0; i < 60; i++) {
      starDots.push({
        x: Math.random() * global.innerWidth,
        y: Math.random() * global.innerHeight,
        r: 0.6 + Math.random() * 1.4,
        a: 0.15 + Math.random() * 0.35,
        c: colours[i % colours.length],
        vx: (Math.random() - 0.5) * 0.08,
        vy: (Math.random() - 0.5) * 0.06,
        tw: 0.4 + Math.random() * 0.9,
        ph: Math.random() * 6.2832
      });
    }
    starResize();
    global.addEventListener('resize', starResize);
    if (starRaf === null) starRaf = global.requestAnimationFrame(starTick);
  }

  function stopStarfield() {
    if (starRaf !== null) {
      try { global.cancelAnimationFrame(starRaf); } catch (e) {}
      starRaf = null;
    }
    try { global.removeEventListener('resize', starResize); } catch (e) {}
    if (starCanvas && starCanvas.parentNode) starCanvas.parentNode.removeChild(starCanvas);
    starCanvas = null;
    starCtx = null;
    starDots = [];
  }

  // ---- Saltmere scroll fade-in (dark mode only) ----
  var revealObserver = null;

  function setupReveal() {
    if (REDUCED) return;
    var doc = global.document;
    var sections = doc.querySelectorAll('section');
    if (!sections.length) return;
    if (!global.IntersectionObserver) {
      for (var i = 0; i < sections.length; i++) sections[i].classList.add('ek-reveal-visible');
      return;
    }
    if (!revealObserver) {
      revealObserver = new global.IntersectionObserver(function (entries) {
        for (var j = 0; j < entries.length; j++) {
          if (entries[j].isIntersecting) {
            entries[j].target.classList.add('ek-reveal-visible');
            revealObserver.unobserve(entries[j].target);
          }
        }
      }, { threshold: 0.08 });
    }
    for (var k = 0; k < sections.length; k++) {
      // Skip sections already revealed (or already being revealed) so a
      // re-run never makes a visible section fade in a second time.
      if (sections[k].classList.contains('ek-reveal') || sections[k].classList.contains('ek-reveal-visible')) continue;
      sections[k].classList.add('ek-reveal');
      revealObserver.observe(sections[k]);
    }
  }

  function teardownReveal() {
    if (revealObserver) {
      try { revealObserver.disconnect(); } catch (e) {}
      revealObserver = null;
    }
    var doc = global.document;
    var hidden = doc.querySelectorAll('.ek-reveal');
    for (var i = 0; i < hidden.length; i++) hidden[i].classList.remove('ek-reveal', 'ek-reveal-visible');
  }

  function syncAmbient(mode) {
    if (mode === 'dark' && !REDUCED) {
      startStarfield();
      setupReveal();
    } else {
      stopStarfield();
      teardownReveal();
    }
  }

  function apply(mode) {
    global.document.documentElement.classList.toggle('dark', mode === 'dark');
    var btn = global.document.getElementById('ek-theme-toggle');
    if (btn) {
      btn.textContent = mode === 'dark' ? '☀' : '☾';
      btn.setAttribute('aria-label', mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      btn.title = btn.getAttribute('aria-label');
    }
    syncAmbient(mode);
  }

  // ---- PWA (F07a): service worker + offline banner + cache purge ----
  // The worker (sw.js, site root) caches public assets + catalog snapshots
  // only — never /api/* and never protected pages. Registration is
  // best-effort: if /sw.js is missing (e.g. the root mount is not deployed
  // yet) the site works exactly as before. The offline banner is honest
  // state, not a loading spinner: it shows only while actually offline.
  var PWA_BANNER_ID = 'ek-offline-banner';

  function pwaBanner() {
    var doc = global.document;
    var el = doc.getElementById(PWA_BANNER_ID);
    if (el) return el;
    el = doc.createElement('div');
    el.id = PWA_BANNER_ID;
    el.className = 'ek-offline-banner';
    el.setAttribute('role', 'status');
    el.hidden = true;
    el.textContent = "You're offline — you can keep browsing the catalog. Checkout and booking need a connection.";
    doc.body.appendChild(el);
    return el;
  }

  function pwaSyncOnline() {
    var offline = false;
    try { offline = global.navigator && global.navigator.onLine === false; } catch (e) {}
    try { global.document.documentElement.toggleAttribute('data-ek-offline', offline); } catch (e) {}
    var el = pwaBanner();
    el.hidden = !offline;
  }

  function pwaPurgeCaches() {
    // Logout purge: ask the worker to drop all EyeKart caches, and drop
    // them from the page too (in case the worker is not controlling us).
    try {
      if (global.navigator && global.navigator.serviceWorker && global.navigator.serviceWorker.controller) {
        global.navigator.serviceWorker.controller.postMessage({ type: 'PURGE' });
      }
    } catch (e) {}
    try {
      if (global.caches && global.caches.keys) {
        global.caches.keys().then(function (keys) {
          keys.forEach(function (k) { if (k.indexOf('eyekart-') === 0) global.caches.delete(k); });
        });
      }
    } catch (e) {}
  }

  function initPwa() {
    try {
      if (global.navigator && 'serviceWorker' in global.navigator) {
        global.navigator.serviceWorker.register('/sw.js').catch(function () {
          /* no service worker (root mount not deployed yet) — site works as before */
        });
      }
    } catch (e) {}
    try {
      global.addEventListener('online', pwaSyncOnline);
      global.addEventListener('offline', pwaSyncOnline);
      // Sign-out purge (F05): the actions layer dispatches
      // [data-ek-action="sign-out"] clicks in the capture phase to the
      // account engine, which clears the demo session and calls
      // purgeCaches(). This listener stays as a fallback for any
      // sign-out control the actions layer does not intercept.
      global.document.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('[data-ek-action="sign-out"]') : null;
        if (t) pwaPurgeCaches();
      });
      pwaSyncOnline();
    } catch (e) {}
    global.EyeKartPWA = { purgeCaches: pwaPurgeCaches };
  }

  function mount() {
    initPwa();
    var doc = global.document;
    if (doc.getElementById('ek-theme-toggle')) { apply(resolve()); return; }
    var btn = doc.createElement('button');
    btn.id = 'ek-theme-toggle';
    btn.type = 'button';
    btn.className = 'ek-theme-toggle';
    btn.addEventListener('click', function () {
      var next = doc.documentElement.classList.contains('dark') ? 'light' : 'dark';
      try { global.localStorage.setItem(KEY, next); } catch (e) { /* private mode: session-only */ }
      apply(next);
    });
    doc.body.appendChild(btn);
    // DBG-1 NAV-FAB: hide the fixed button while scrolling down (it
    // covers prices and headings as cards pass under it), show it again
    // on scroll up or at the top. Same 120px / 8px thresholds as the
    // navbar; never hide while the button has keyboard focus.
    try {
      var fabLastY = 0;
      var fabTicking = false;
      var fabOnScroll = function () {
        var y = global.scrollY || global.pageYOffset || 0;
        var hide = y > 120 && y > fabLastY + 8 && doc.activeElement !== btn;
        btn.classList.toggle('ek-theme-toggle--hidden', hide);
        fabLastY = y;
        fabTicking = false;
      };
      global.addEventListener('scroll', function () {
        if (fabTicking) return;
        fabTicking = true;
        if (global.requestAnimationFrame) global.requestAnimationFrame(fabOnScroll);
        else fabOnScroll();
      }, { passive: true });
    } catch (e) { /* scroll hiding is progressive enhancement only */ }
    apply(resolve());
  }

  // Pause the starfield loop while the tab is hidden; resume on return.
  try {
    global.document.addEventListener('visibilitychange', function () {
      starHidden = !!global.document.hidden;
      if (starHidden) {
        if (starRaf !== null) {
          try { global.cancelAnimationFrame(starRaf); } catch (e) {}
          starRaf = null;
        }
      } else if (starCanvas && starRaf === null) {
        starRaf = global.requestAnimationFrame(starTick);
      }
    });
  } catch (e) { /* no visibility API — the loop is cheap anyway */ }

  apply(resolve());
  if (docReady()) mount();
  else global.document.addEventListener('DOMContentLoaded', mount);

  // Re-run the reveal after DOMContentLoaded: sections injected at load
  // (the Find-your-shape / Material-stories sections built
  // by eyekart-lenskart-sections.js — the Try @ Home section was removed
  // by F06) are not in the document when the
  // first setupReveal runs during parsing. This listener registers
  // after that file's, so the injected sections exist by the time it
  // fires; already-revealed sections are skipped (see setupReveal).
  try {
    global.document.addEventListener('DOMContentLoaded', function () { setupReveal(); });
  } catch (e) { /* no DOM events — the first run already covered it */ }

  function docReady() {
    return global.document.readyState !== 'loading';
  }
})(typeof window !== 'undefined' ? window : this);
