/* ==========================================================================
   Spexlens "Through the Lens" intro (GO 02)
   --------------------------------------------------------------------------
   Scroll-driven lens reveal that opens the EyeKart homepage. The scroll rig
   (one pinned, scrubbed GSAP timeline driving glare sweep -> zoom into the
   lenses -> scene fade inside the lenses -> word-by-word headline, with the
   scene clipped to the true lens outlines) is adapted from:

     Through the Lens — https://github.com/tahabakri/through-the-lens
     MIT License, Copyright (c) 2026 Taha Bakri

     Permission is hereby granted, free of charge, to any person obtaining a
     copy of this software and associated documentation files (the
     "Software"), to deal in the Software without restriction, including
     without limitation the rights to use, copy, modify, merge, publish,
     distribute, sublicense, and/or sell copies of the Software, and to
     permit persons to whom the Software is furnished to do so, subject to
     the following conditions:

     The above copyright notice and this permission notice shall be included
     in all copies or substantial portions of the Software.

     THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
     OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
     MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
     IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
     CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
     TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
     SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

   Full licence text: /assets/through-lens/LICENSE-through-the-lens

   What changed in the adaptation (see GO 02 adaptation notes):
   - No Vite, no modules: plain script over vendored GSAP + ScrollTrigger +
     Lenis (assets/vendor/through-lens/), so the static site stays static.
   - Own artwork: the frames SVG below is drawn for Spexlens/EyeKart and the
     scene revealed inside the lenses is the EyeKart hero portrait
     (/assets/img/hero-model.jpg). The reference portrait is not shipped.
   - Retuned motion: zoom eases in AND out (power2.inOut, was power2.in),
     scene fade eases (power1.inOut, was linear), headline settles with
     power3.out; softer glare peak (0.45, was 0.55); the entry actions fade
     in at the very end of the timeline.
   - Mobile composition fix: centred artwork, lower final zoom, shorter pin,
     headline parked in the upper frame (the baseline put the lenses at the
     bottom edge and the headline over the nose bridge on narrow screens).
   - Integrated as the single entry experience: it replaces the old opening
     film (assets/js/eyekart-opening-film.js is no longer included on the
     homepage), with session replay protection, a skip control, reduced-
     motion fallback, and a clean teardown that hands scrolling back to the
     storefront untouched.
   ========================================================================== */
(function (window, document) {
  'use strict';

  var SESSION_KEY = 'spexlens-intro-seen';
  var HOME_PATHS = ['/', '/index.html'];
  var root = document.documentElement;

  /* ------------------------------------------------------------------ */
  /* Frames artwork — the live copy. The editable source is the identical */
  /* file at /assets/through-lens/spexlens-frames.svg (keep them in sync). */
  /* Lens geometry matches the glasses band of the EyeKart hero portrait:  */
  /* left lens centre (496, 577), right lens centre (778, 577).           */
  /* ------------------------------------------------------------------ */
  var FRAMES_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254" role="img" aria-label="Spexlens round titanium frames">' +
    '<rect x="0" y="0" width="1254" height="1254" fill="#0b1c30"/>' +
    '<circle cx="627" cy="577" r="340" fill="none" stroke="#d8c08d" stroke-opacity="0.20" stroke-width="1.5"/>' +
    '<circle cx="627" cy="577" r="352" fill="none" stroke="#d8c08d" stroke-opacity="0.10" stroke-width="1"/>' +
    '<path d="M 380 560 L 118 516" fill="none" stroke="#c8a96a" stroke-width="6" stroke-linecap="round"/>' +
    '<path d="M 894 560 L 1136 516" fill="none" stroke="#c8a96a" stroke-width="6" stroke-linecap="round"/>' +
    '<path class="lens" fill="#010100" d="M 380 577 C 380 526 432 485 496 485 C 560 485 612 526 612 577 C 612 628 560 669 496 669 C 432 669 380 628 380 577 Z"/>' +
    '<path class="lens" fill="#010100" d="M 662 577 C 662 526 714 485 778 485 C 842 485 894 526 894 577 C 894 628 842 669 778 669 C 714 669 662 628 662 577 Z"/>' +
    '<path d="M 380 577 C 380 526 432 485 496 485 C 560 485 612 526 612 577 C 612 628 560 669 496 669 C 432 669 380 628 380 577 Z" fill="none" stroke="#d8c08d" stroke-width="5"/>' +
    '<path d="M 662 577 C 662 526 714 485 778 485 C 842 485 894 526 894 577 C 894 628 842 669 778 669 C 714 669 662 628 662 577 Z" fill="none" stroke="#d8c08d" stroke-width="5"/>' +
    '<path d="M 612 548 Q 637 530 662 548" fill="none" stroke="#d8c08d" stroke-width="5" stroke-linecap="round"/>' +
    '<circle cx="380" cy="560" r="7" fill="#d8c08d"/>' +
    '<circle cx="894" cy="560" r="7" fill="#d8c08d"/>' +
    '<ellipse cx="620" cy="614" rx="9" ry="15" transform="rotate(12 620 614)" fill="#d8c08d" fill-opacity="0.14" stroke="#d8c08d" stroke-width="2.5"/>' +
    '<ellipse cx="654" cy="614" rx="9" ry="15" transform="rotate(-12 654 614)" fill="#d8c08d" fill-opacity="0.14" stroke="#d8c08d" stroke-width="2.5"/>' +
    '</svg>';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var VIEWBOX = 1254;

  /* Single knob panel (same idea as the reference `settings` object). */
  var settings = {
    image: '/assets/img/hero-model.jpg', // EyeKart hero portrait, revealed inside the lenses
    glares: 3, // light streaks swept across each lens
    zoomDesktop: 8, // final scale of the frames as we push into the glasses
    zoomNarrow: 5.5, // lower on phones so the lenses stay in frame
    pinDesktop: '+=420%',
    pinNarrow: '+=320%',
    background: '#0b1c30', // EyeKart deep navy — the "empty glass" state
    lensColor: '#0b1c30',
    tint: '#d9a441', // faint warm wash over the revealed portrait
    tintStrength: 0.18, // kept light so the photo stays true (was 0.82)
    glarePeak: 0.45 // softer than the reference 0.55
  };

  var mqNarrow = window.matchMedia('(max-width: 640px)');
  var mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ------------------------------------------------------------------ */
  /* Replay protection: seen this session, or arrived from inside the    */
  /* site (e.g. back from a product page) -> no intro, straight to the   */
  /* storefront. Mirrors the old opening film's session rule.            */
  /* ------------------------------------------------------------------ */
  function shouldSkip() {
    try {
      if (window.sessionStorage.getItem(SESSION_KEY)) return true;
    } catch (e) { /* private mode: fall through to the referrer check */ }
    try {
      var ref = document.referrer ? new window.URL(document.referrer) : null;
      if (ref && ref.origin === window.location.origin &&
          HOME_PATHS.indexOf(ref.pathname) === -1) return true;
    } catch (e) { /* malformed referrer: show the intro */ }
    return false;
  }

  function markSeen() {
    try { window.sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) { /* private mode */ }
  }

  var wrapper = document.getElementById('ek-lens-intro');
  if (!wrapper) return;

  if (root.getAttribute('data-ek-intro') === 'done' || shouldSkip()) {
    root.setAttribute('data-ek-intro', 'done');
    if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
    return;
  }
  root.setAttribute('data-ek-intro', 'active');

  /* ------------------------------------------------------------------ */
  /* State                                                                */
  /* ------------------------------------------------------------------ */
  var stage = document.getElementById('ek-stage');
  var line = document.getElementById('ek-reveal-line');
  var cta = document.getElementById('ek-intro-cta');
  var exploreBtn = document.getElementById('ek-explore');
  var skipBtn = document.getElementById('ek-skip-intro');
  var spotlight = document.getElementById('ek-spotlight');

  var zoom = null;
  var focus = { x: VIEWBOX / 2, y: VIEWBOX * 0.46 };
  var images = [];
  var words = [];
  var art = null; /* built once by buildArtwork(); buildRig() reuses it */
  var lenis = null;
  var lenisRaf = null;
  var tl = null;
  var triggers = [];
  var finished = false;
  var passed = false;
  var resizeTimer = null;
  var narrow = mqNarrow.matches;

  /* ------------------------------------------------------------------ */
  /* Build the artwork: inject the frames SVG, wrap it in a zoom group,  */
  /* find the two lenses, and rebuild each lens into a clipped "window"  */
  /* holding the shared portrait + warm tint + sweeping glare bands.     */
  /* ------------------------------------------------------------------ */
  function buildArtwork() {
    if (!stage) return false;
    stage.innerHTML = FRAMES_SVG;
    var svg = stage.querySelector('svg');
    if (!svg) return false;
    /* Desktop keeps the reference bottom anchor; narrow screens centre the
       square artwork (see the mobile composition fix in the CSS). */
    svg.setAttribute('preserveAspectRatio', narrow ? 'xMidYMid meet' : 'xMidYMax meet');

    zoom = document.createElementNS(SVG_NS, 'g');
    while (svg.firstChild) zoom.appendChild(svg.firstChild);
    var defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    svg.appendChild(zoom);
    zoom.style.willChange = 'transform';

    var lenses = Array.prototype.slice.call(svg.querySelectorAll('path.lens'));
    if (lenses.length === 0) {
      lenses = Array.prototype.slice.call(svg.querySelectorAll('path[fill="#010100"]'));
    }

    /* Root-space box = local getBBox + the path's own (pure-translate)
       transform. Our paths carry no transform, so this is just getBBox. */
    var measured = lenses.map(function (lens) {
      var bb = lens.getBBox();
      var m = lens.transform.baseVal.consolidate();
      var matrix = m ? m.matrix : null;
      var tx = matrix ? matrix.e : 0;
      var ty = matrix ? matrix.f : 0;
      return { lens: lens, box: { x: bb.x + tx, y: bb.y + ty, w: bb.width, h: bb.height } };
    });

    var centers = measured.map(function (d) {
      return { x: d.box.x + d.box.w / 2, y: d.box.y + d.box.h / 2 };
    });
    if (centers.length) {
      focus = {
        x: centers.reduce(function (s, c) { return s + c.x; }, 0) / centers.length,
        y: centers.reduce(function (s, c) { return s + c.y; }, 0) / centers.length
      };
    }

    /* ONE continuous scene behind the glasses: the portrait spans the union
       of both lenses, so each lens is a window onto its own slice of the
       same photo — not two identical copies. */
    var minX = Math.min.apply(null, measured.map(function (d) { return d.box.x; }));
    var minY = Math.min.apply(null, measured.map(function (d) { return d.box.y; }));
    var maxX = Math.max.apply(null, measured.map(function (d) { return d.box.x + d.box.w; }));
    var maxY = Math.max.apply(null, measured.map(function (d) { return d.box.y + d.box.h; }));
    var scene = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };

    images = [];
    var glareEls = [];
    var glares = [];

    measured.forEach(function (d, i) {
      var lens = d.lens;
      var box = d.box;
      /* Recolour the lens to the backdrop so it reads as empty glass until
         the portrait fades in. */
      lens.setAttribute('fill', settings.lensColor);

      var clip = document.createElementNS(SVG_NS, 'clipPath');
      var clipId = 'ek-lens-clip-' + i;
      clip.setAttribute('id', clipId);
      var clone = lens.cloneNode(true);
      clone.removeAttribute('class');
      clip.appendChild(clone);
      defs.appendChild(clip);

      var group = document.createElementNS(SVG_NS, 'g');
      group.setAttribute('clip-path', 'url(#' + clipId + ')');
      group.style.isolation = 'isolate'; /* keep the blend contained to this lens */

      var img = document.createElementNS(SVG_NS, 'image');
      img.setAttributeNS(XLINK_NS, 'xlink:href', settings.image);
      img.setAttribute('href', settings.image);
      img.setAttribute('x', scene.x);
      img.setAttribute('y', scene.y);
      img.setAttribute('width', scene.w);
      img.setAttribute('height', scene.h);
      img.setAttribute('preserveAspectRatio', 'xMidYMid slice');
      group.appendChild(img);
      images.push(img);

      var tintRect = document.createElementNS(SVG_NS, 'rect');
      tintRect.setAttribute('x', scene.x);
      tintRect.setAttribute('y', scene.y);
      tintRect.setAttribute('width', scene.w);
      tintRect.setAttribute('height', scene.h);
      tintRect.setAttribute('fill', settings.tint);
      tintRect.setAttribute('fill-opacity', settings.tintStrength);
      tintRect.style.mixBlendMode = 'color';
      group.appendChild(tintRect);
      images.push(tintRect); /* fades in together with the image */

      var bandW = box.w * 0.16;
      var sweep = box.w + bandW * 3; /* travel fully across + off both edges */
      var cx = box.x + box.w / 2;
      var cy = box.y + box.h / 2;
      for (var g = 0; g < settings.glares; g++) {
        var rect = document.createElementNS(SVG_NS, 'rect');
        var startX = box.x - bandW * 2 + (g * box.w) / settings.glares;
        rect.setAttribute('x', startX);
        rect.setAttribute('y', box.y - box.h * 0.4);
        rect.setAttribute('width', bandW);
        rect.setAttribute('height', box.h * 1.8);
        rect.setAttribute('fill', '#ffffff');
        rect.setAttribute('transform', 'rotate(-18 ' + cx + ' ' + cy + ')');
        group.appendChild(rect);
        glareEls.push(rect);
        glares.push({ el: rect, startX: startX, sweep: sweep });
      }

      /* Drop the window in right after the lens (keeps the dark glass
         beneath; the gold rim paths sit after it in source order, so the
         rim stays visible over the photo edge). */
      lens.after(group);
    });

    /* Headline -> individual words. */
    words = [];
    if (line) {
      var parts = line.textContent.trim().split(/\s+/);
      line.innerHTML = parts.map(function (w) {
        return '<span class="word">' + w + '</span>';
      }).join(' ');
      words = line.querySelectorAll('.word');
    }

    return { glares: glares, glareEls: glareEls };
  }

  /* ------------------------------------------------------------------ */
  /* Teardown: kill the rig, hand scrolling back, remove the intro.      */
  /* ------------------------------------------------------------------ */
  function teardownRig() {
    if (tl) {
      /* Kill the timeline's own ScrollTrigger first (killing the timeline
         alone does not guarantee it), then the timeline. Only triggers
         this module created are ever touched — the storefront's own
         scroll work is left alone. */
      try { if (tl.scrollTrigger) tl.scrollTrigger.kill(); } catch (e) { /* already dead */ }
      tl.kill();
      tl = null;
    }
    triggers.forEach(function (t) { try { t.kill(); } catch (e) { /* already dead */ } });
    triggers = [];
    if (lenis) {
      try { lenis.destroy(); } catch (e) { /* already destroyed */ }
      lenis = null;
    }
    if (lenisRaf && window.gsap) {
      try { window.gsap.ticker.remove(lenisRaf); } catch (e) { /* already removed */ }
      lenisRaf = null;
    }
  }

  function enterStore(focusMain) {
    if (finished) return;
    finished = true;
    markSeen();
    teardownRig();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    if (mqNarrow.removeEventListener) mqNarrow.removeEventListener('change', onBreakpoint);
    else if (mqNarrow.removeListener) mqNarrow.removeListener(onBreakpoint);
    root.setAttribute('data-ek-intro', 'done');
    /* Scroll home FIRST, while the intro is still in the document: with
       scrollY already at 0, removing the intro (which sits below the
       viewport top) cannot drag the scroll position back down. Two
       subtleties, both found in testing:
       - The page's <html> carries class "scroll-smooth", so a plain
         scrollTo() is a SMOOTH scroll — and removing the intro
         mid-animation aborts it, stranding the page near the pin end.
         Every scroll here is therefore forced instant (inline
         scroll-behavior + behavior:'instant'), restored right after.
       - A late layout shift (hero 3D / images settling) can still
         re-anchor the page, so the scroll is re-applied on a short,
         bounded ladder (rAF + 80/300 ms); after that the visitor owns
         the scroll position. */
    root.style.overflowAnchor = 'none';
    var scrollHomeTop = function () {
      var prev = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
      root.style.scrollBehavior = prev;
    };
    scrollHomeTop();
    var removed = false;
    var removeIntro = function () {
      if (!removed) {
        removed = true;
        if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      }
      scrollHomeTop();
    };
    window.requestAnimationFrame(removeIntro);
    window.setTimeout(function () { removeIntro(); root.style.overflowAnchor = ''; }, 80);
    window.setTimeout(scrollHomeTop, 300);
    if (focusMain !== false) {
      var main = document.querySelector('main');
      if (main) {
        if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
        main.focus({ preventScroll: true });
      }
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && !passed) enterStore();
  }

  function onResize() {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      if (window.ScrollTrigger) { try { window.ScrollTrigger.refresh(); } catch (e) { /* n/a */ } }
    }, 150);
  }

  /* Rebuild the rig when the narrow/desktop breakpoint flips (e.g. phone
     rotated); a plain resize only needs a ScrollTrigger refresh. */
  function onBreakpoint() {
    if (finished) return;
    if (mqNarrow.matches === narrow) return;
    narrow = mqNarrow.matches;
    if (mqReduced.matches) return; /* reduced-motion has no rig to rebuild */
    var svg = stage && stage.querySelector('svg');
    if (svg) svg.setAttribute('preserveAspectRatio', narrow ? 'xMidYMid meet' : 'xMidYMax meet');
    buildRig();
  }

  function setPassed(next) {
    if (next === passed || finished) return;
    passed = next;
    root.setAttribute('data-ek-intro', next ? 'passed' : 'active');
    if (next) markSeen();
  }

  /* ------------------------------------------------------------------ */
  /* Scroll rig: smooth scroll (Lenis) + one pinned, scrubbed timeline.  */
  /* Re-runnable (orientation flip): teardownRig() kills the previous rig */
  /* and the artwork (`art`, built once) is reused.                       */
  /* ------------------------------------------------------------------ */
  function buildRig() {
    teardownRig();
    var gsap = window.gsap;
    var ScrollTrigger = window.ScrollTrigger;
    var Lenis = window.Lenis;
    if (!gsap || !ScrollTrigger || !Lenis || !art) return false;
    gsap.registerPlugin(ScrollTrigger);
    try { ScrollTrigger.config({ ignoreMobileResize: true }); } catch (e) { /* older build */ }

    /* Reset to the closed state before rebuilding (orientation flip). */
    gsap.set(zoom, { scale: 1, svgOrigin: focus.x + ' ' + focus.y });
    gsap.set(images, { opacity: 0 });
    gsap.set(art.glareEls, { opacity: 0 });
    gsap.set(words, { opacity: 0, yPercent: 60 });
    if (cta) gsap.set(cta, { autoAlpha: 0 });
    if (cta) cta.classList.remove('ek-cta--on');

    lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
    lenis.on('scroll', ScrollTrigger.update);
    lenisRaf = function (t) { lenis.raf(t * 1000); };
    gsap.ticker.add(lenisRaf);
    gsap.ticker.lagSmoothing(0);

    var zoomTo = narrow ? settings.zoomNarrow : settings.zoomDesktop;
    var pinEnd = narrow ? settings.pinNarrow : settings.pinDesktop;

    tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: '#ek-spotlight',
        start: 'top top',
        end: pinEnd,
        pin: true,
        scrub: true,
        anticipatePin: 1
      }
    });

    /* Glare sweep — soft, early, gone before the zoom finishes. */
    art.glares.forEach(function (glare) {
      tl.fromTo(
        glare.el,
        { attr: { x: glare.startX }, opacity: 0 },
        { attr: { x: glare.startX + glare.sweep }, opacity: settings.glarePeak, duration: 0.5, ease: 'power1.inOut' },
        0
      );
      tl.to(glare.el, { opacity: 0, duration: 0.16 }, 0.42);
    });

    /* Push into the glasses — eased both ways now, so the move gathers
       speed gently and settles into the glass instead of stopping dead
       at full zoom (the reference used power2.in, a cubic rush). */
    tl.to(zoom, { scale: zoomTo, svgOrigin: focus.x + ' ' + focus.y, ease: 'power2.inOut', duration: 1 }, 0);

    /* The portrait fades in across the back half, eased at both ends. */
    tl.to(images, { opacity: 1, duration: 0.42, ease: 'power1.inOut' }, 0.5);

    /* Headline, word by word, each word settling softly. */
    tl.to(words, { opacity: 1, yPercent: 0, stagger: 0.06, duration: 0.3, ease: 'power3.out' }, 0.78);

    /* Entry actions arrive with the last word. */
    if (cta) {
      tl.to(cta, {
        autoAlpha: 1,
        duration: 0.06,
        onStart: function () { cta.classList.add('ek-cta--on'); },
        onReverseComplete: function () { cta.classList.remove('ek-cta--on'); }
      }, 1.26);
    }

    /* The storefront chrome returns once the visitor has scrolled past the
       whole intro (pin included); scrolling back up re-hides it. */
    triggers.push(ScrollTrigger.create({
      trigger: '#ek-lens-intro',
      start: 'bottom 75%',
      end: 'max',
      onEnter: function () { setPassed(true); },
      onLeaveBack: function () { setPassed(false); }
    }));

    window.addEventListener('resize', onResize);
    return true;
  }

  /* Reduced-motion / no-rig fallback: a static, partly-zoomed end state —
     the portrait is already in the lenses and every word is visible. The
     visitor scrolls past, or uses Explore / Skip, exactly as usual. */
  function buildReduced() {
    var gsap = window.gsap;
    if (!gsap) return false;
    gsap.set(zoom, { scale: 2.2, svgOrigin: focus.x + ' ' + focus.y });
    gsap.set(images, { opacity: 1 });
    gsap.set(words, { opacity: 1, yPercent: 0 });
    if (cta) {
      gsap.set(cta, { autoAlpha: 1 });
      cta.classList.add('ek-cta--on');
    }
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', function onScroll() {
      var h = wrapper.offsetHeight || 0;
      setPassed(window.scrollY > h - window.innerHeight * 0.5);
    }, { passive: true });
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */
  art = buildArtwork();
  if (!art || !window.gsap) {
    /* Libraries or artwork missing: never trap the visitor in front of a
       broken intro — drop it and show the storefront. */
    enterStore(false);
    return;
  }

  /* Hide the things the timeline will reveal (set before first paint). */
  window.gsap.set(images, { opacity: 0 });
  window.gsap.set(art.glareEls, { opacity: 0 });

  var rigOk;
  if (mqReduced.matches) {
    rigOk = buildReduced();
  } else {
    rigOk = buildRig();
  }
  if (!rigOk) {
    enterStore(false);
    return;
  }

  if (exploreBtn) exploreBtn.addEventListener('click', function () { enterStore(); });
  if (skipBtn) skipBtn.addEventListener('click', function () { enterStore(); });
  window.addEventListener('keydown', onKeyDown);
  if (mqNarrow.addEventListener) mqNarrow.addEventListener('change', onBreakpoint);
  else if (mqNarrow.addListener) mqNarrow.addListener(onBreakpoint);
  window.addEventListener('load', function () {
    if (window.ScrollTrigger) { try { window.ScrollTrigger.refresh(); } catch (e) { /* n/a */ } }
  });
  window.addEventListener('pagehide', function () { teardownRig(); });
})(window, document);
