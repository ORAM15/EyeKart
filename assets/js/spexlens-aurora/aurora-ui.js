/* Spexlens Aurora Opening Experience — Luxury Editorial UI Layer (GO 02)
 *
 * Owns:
 *  - Binding #spexlens-aurora-root controls to window.SpexlensAurora state machine
 *  - Dynamic projection of eyewear normalized bbox -> viewport coordinates under object-fit: cover
 *  - Responsive focal point object-position (landscape vs portrait mobile)
 *  - Seamless multi-layer opacity handoffs without black/white flashes
 *  - Keyboard (Escape / Space / Enter / Tab), focus retention, inert cleanup, and aria-live status
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var docEl = doc && doc.documentElement;

  var rootEl = doc ? doc.getElementById('spexlens-aurora-root') : null;
  var statusEl = doc ? doc.getElementById('spexlens-aurora-status') : null;

  function forceCleanFallback() {
    if (docEl) {
      docEl.classList.remove('spexlens-aurora-active', 'spexlens-aurora-lock');
      docEl.style.overflow = '';
      docEl.style.overscrollBehavior = '';
      if (docEl.dataset) delete docEl.dataset.ekFilm;
    }
    if (doc && doc.body) {
      doc.body.style.overflow = '';
      var children = doc.body.children;
      for (var i = 0; i < children.length; i++) {
        var el = children[i];
        if (!el || el === rootEl) continue;
        try { el.inert = false; } catch (e) {}
        el.removeAttribute('inert');
        if (el.getAttribute('aria-hidden') === 'true') el.removeAttribute('aria-hidden');
      }
    }
    if (rootEl) {
      rootEl.hidden = true;
      rootEl.setAttribute('aria-hidden', 'true');
    }
  }

  if (!rootEl) return;

  var controller = global.SpexlensAurora;
  if (!controller || !controller.STATES || !controller.ASSETS) {
    forceCleanFallback();
    return;
  }

  var STATES = controller.STATES;
  var ASSETS = controller.ASSETS;

  var stageEl = rootEl.querySelector('[data-aurora-stage]');
  var posterEl = rootEl.querySelector('[data-aurora-poster]');
  var daylightVideo = rootEl.querySelector('[data-aurora-video="daylight"]');
  var transitionVideo = rootEl.querySelector('[data-aurora-video="transition"]');
  var auroraVideo = rootEl.querySelector('[data-aurora-video="aurora"]');
  var hotspotBtn = rootEl.querySelector('[data-aurora-hotspot]');
  var haloEl = rootEl.querySelector('[data-aurora-halo]');
  var daylightPanel = rootEl.querySelector('[data-aurora-panel="daylight"]');
  var daylightCta = rootEl.querySelector('[data-aurora-cta="daylight"]');
  var auroraPanel = rootEl.querySelector('[data-aurora-panel="aurora"]');
  var auroraCta = rootEl.querySelector('[data-aurora-cta="aurora"]');
  var skipBtn = rootEl.querySelector('[data-aurora-skip]');

  var videoMap = {
    daylight: daylightVideo,
    transition: transitionVideo,
    aurora: auroraVideo
  };

  var lastSnapshot = null;
  var lastActiveLayer = 'none';
  var holdTimerId = null;
  var posterHideTimerId = null;
  var announcedPhase = '';
  var cleanedUp = false;
  var resizeObserver = null;
  var unsubscribe = null;

  function announce(message) {
    if (!statusEl || !message) return;
    if (statusEl.textContent === message) return;
    statusEl.textContent = message;
  }

  function clearMediaTimers() {
    if (holdTimerId !== null) {
      global.clearTimeout(holdTimerId);
      holdTimerId = null;
    }
    if (posterHideTimerId !== null) {
      global.clearTimeout(posterHideTimerId);
      posterHideTimerId = null;
    }
  }

  function setButtonEnabled(btn, enabled) {
    if (!btn) return;
    btn.disabled = !enabled;
    btn.setAttribute('aria-hidden', enabled ? 'false' : 'true');
    if (enabled) {
      btn.removeAttribute('tabindex');
    } else {
      btn.setAttribute('tabindex', '-1');
    }
  }

  function setPanelVisible(panel, visible) {
    if (!panel) return;
    panel.setAttribute('data-visible', visible ? 'true' : 'false');
    panel.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  function ensureStorefrontInert(active) {
    if (!doc || !doc.body) return;
    var children = doc.body.children;
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (!child || child === rootEl) continue;
      var tag = child.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK') continue;
      if (child.hasAttribute('data-aurora-live')) continue;
      if (active) {
        if (!child.hasAttribute('inert')) {
          try { child.inert = true; } catch (e) {}
          child.setAttribute('inert', '');
        }
        if (child.getAttribute('aria-hidden') !== 'true') {
          child.setAttribute('aria-hidden', 'true');
        }
      } else {
        if (child.hasAttribute('inert')) {
          try { child.inert = false; } catch (e) {}
          child.removeAttribute('inert');
        }
        if (child.getAttribute('aria-hidden') === 'true') {
          child.removeAttribute('aria-hidden');
        }
      }
    }
  }

  function updateHotspotLayout(snap) {
    if (!stageEl || !hotspotBtn) return;
    var state = snap || lastSnapshot || controller.getState();
    var rect = stageEl.getBoundingClientRect();
    var cw = rect.width || global.innerWidth || 0;
    var ch = rect.height || global.innerHeight || 0;
    if (cw <= 0 || ch <= 0) return;

    var isPortrait = cw < ch;
    var focal = isPortrait ? ASSETS.eyewear.focalMobile : ASSETS.eyewear.focalDesktop;
    stageEl.style.setProperty('--aurora-obj-pos', (focal.x * 100) + '% ' + (focal.y * 100) + '%');

    var bbox = state && state.state === STATES.ARRIVAL
      ? ASSETS.eyewear.staticBbox
      : ASSETS.eyewear.envelopeBbox;

    var projected = controller.projectEyewearRect(cw, ch, focal.x, focal.y, bbox);
    var width = Math.max(44, Math.round(projected.width));
    var height = Math.max(44, Math.round(projected.height));
    var left = Math.max(0, Math.min(cw - width, Math.round(projected.left)));
    var top = Math.max(0, Math.min(ch - height, Math.round(projected.top)));

    hotspotBtn.style.left = left + 'px';
    hotspotBtn.style.top = top + 'px';
    hotspotBtn.style.width = width + 'px';
    hotspotBtn.style.height = height + 'px';

    if (haloEl) {
      var lensPoint = controller.projectEyewearRect(cw, ch, focal.x, focal.y, {
        x: ASSETS.eyewear.frontCenter.x,
        y: ASSETS.eyewear.frontCenter.y,
        w: 0.001,
        h: 0.001
      });
      var minX = Math.min(left + 28, left + width / 2);
      var maxX = Math.max(left + width - 28, left + width / 2);
      var minY = Math.min(top + 28, top + height / 2);
      var maxY = Math.max(top + height - 28, top + height / 2);
      var haloX = Math.max(minX, Math.min(maxX, lensPoint.centerX)) - left;
      var haloY = Math.max(minY, Math.min(maxY, lensPoint.centerY)) - top;
      haloEl.style.left = Math.round(haloX) + 'px';
      haloEl.style.top = Math.round(haloY) + 'px';
    }
  }

  function syncMediaLayers(snap) {
    var active = snap.activeLayer;

    if (posterEl && snap.posterSrc && !snap.isTerminal) {
      if (posterEl.getAttribute('src') !== snap.posterSrc) {
        posterEl.setAttribute('src', snap.posterSrc);
      }
    }

    var isVideoLayer = active === 'daylight' || active === 'transition' || active === 'aurora';

    if (active !== lastActiveLayer) {
      clearMediaTimers();

      // Briefly hold outgoing video layer at opacity:1 while the incoming higher
      // z-index video layer fades in so there is never an exposed blank frame.
      var prevVideo = videoMap[lastActiveLayer];
      if (prevVideo && isVideoLayer && prevVideo !== videoMap[active]) {
        prevVideo.setAttribute('data-hold', 'true');
        holdTimerId = global.setTimeout(function () {
          holdTimerId = null;
          prevVideo.removeAttribute('data-hold');
        }, 320);
      } else {
        Object.keys(videoMap).forEach(function (k) {
          if (videoMap[k]) videoMap[k].removeAttribute('data-hold');
        });
      }

      if (posterEl) {
        if (!isVideoLayer) {
          posterEl.setAttribute('data-visible', 'true');
        } else {
          posterHideTimerId = global.setTimeout(function () {
            posterHideTimerId = null;
            if (lastSnapshot && (lastSnapshot.activeLayer === 'daylight' ||
                lastSnapshot.activeLayer === 'transition' ||
                lastSnapshot.activeLayer === 'aurora')) {
              posterEl.setAttribute('data-visible', 'false');
            }
          }, 320);
        }
      }

      lastActiveLayer = active;
    }

    Object.keys(videoMap).forEach(function (name) {
      var v = videoMap[name];
      if (!v) return;
      v.setAttribute('data-active', active === name ? 'true' : 'false');
    });
  }

  function getFocusableButtons() {
    var btns = [skipBtn, hotspotBtn, daylightCta, auroraCta];
    var out = [];
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (b && !b.disabled && b.getAttribute('aria-hidden') !== 'true') {
        out.push(b);
      }
    }
    return out;
  }

  function keepFocusSafe(snap) {
    if (!doc || snap.isTerminal) return;
    var active = doc.activeElement;
    if (active && (active === hotspotBtn || active === daylightCta || active === auroraCta) && active.disabled) {
      if (snap.state === STATES.AURORA && auroraCta && !auroraCta.disabled) {
        try { auroraCta.focus({ preventScroll: true }); } catch (e) {}
      } else if (skipBtn && !skipBtn.disabled) {
        try { skipBtn.focus({ preventScroll: true }); } catch (e) {}
      } else {
        try { rootEl.focus({ preventScroll: true }); } catch (e) {}
      }
    }
  }

  function syncPhaseAnnouncement(snap) {
    if (snap.isTerminal) {
      if (announcedPhase !== 'terminal') {
        announcedPhase = 'terminal';
        announce('Entering Spexlens storefront.');
      }
      return;
    }
    if ((snap.state === STATES.ARRIVAL || snap.state === STATES.DAYLIGHT) && announcedPhase !== 'daylight') {
      announcedPhase = 'daylight';
      announce('Spexlens coastal daylight arrival. Select Try Spexlens Eyewear or press Skip Intro.');
    } else if ((snap.state === STATES.TRANSITION_PREP || snap.state === STATES.TRANSITION) && announcedPhase !== 'transition') {
      announcedPhase = 'transition';
      announce('Transitioning through Spexlens eyewear into the aurora coastline.');
    } else if (snap.state === STATES.AURORA && announcedPhase !== 'aurora') {
      announcedPhase = 'aurora';
      announce('Aurora discovery. Select Explore Spexlens to enter the storefront.');
    } else if (snap.state === STATES.HANDOVER && announcedPhase !== 'handover') {
      announcedPhase = 'handover';
      announce('Entering Spexlens storefront.');
    } else if (snap.state === STATES.FALLBACK && announcedPhase !== 'fallback') {
      announcedPhase = 'fallback';
      announce('Spexlens eyewear preview. Entering storefront.');
    }
  }

  function onKeyDown(event) {
    if (!lastSnapshot || lastSnapshot.isTerminal) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      controller.onSkip('escape-key');
      return;
    }

    if (event.key === 'Tab') {
      var focusables = getFocusableButtons();
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      var active = doc.activeElement;
      if (!rootEl.contains(active)) {
        event.preventDefault();
        try { first.focus({ preventScroll: true }); } catch (e) {}
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        try { last.focus({ preventScroll: true }); } catch (e) {}
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        try { first.focus({ preventScroll: true }); } catch (e) {}
      }
      return;
    }

    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      var target = event.target;
      if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) {
        return;
      }
      if (lastSnapshot.state === STATES.ARRIVAL || lastSnapshot.state === STATES.DAYLIGHT ||
          lastSnapshot.state === STATES.FALLBACK) {
        event.preventDefault();
        controller.onTriggerEyewear();
      } else if (lastSnapshot.state === STATES.AURORA) {
        event.preventDefault();
        controller.onExploreStorefront();
      }
    }
  }

  function onResize() {
    updateHotspotLayout(lastSnapshot);
  }

  function cleanupListeners() {
    if (cleanedUp) return;
    cleanedUp = true;
    clearMediaTimers();
    doc.removeEventListener('keydown', onKeyDown, true);
    global.removeEventListener('resize', onResize);
    global.removeEventListener('orientationchange', onResize);
    if (global.visualViewport) {
      global.visualViewport.removeEventListener('resize', onResize);
    }
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch (e) {}
      resizeObserver = null;
    }
    if (typeof unsubscribe === 'function') {
      unsubscribe();
      unsubscribe = null;
    }
  }

  function render(snap) {
    lastSnapshot = snap;

    if (snap.isTerminal) {
      if (docEl) {
        docEl.classList.remove('spexlens-aurora-active', 'spexlens-aurora-lock');
      }
      ensureStorefrontInert(false);
      rootEl.setAttribute('data-aurora-phase', 'done');
      rootEl.setAttribute('aria-hidden', 'true');
      rootEl.hidden = true;
      syncMediaLayers(snap);
      syncPhaseAnnouncement(snap);
      cleanupListeners();
      return;
    }

    if (docEl) {
      docEl.classList.add('spexlens-aurora-active', 'spexlens-aurora-lock');
    }
    rootEl.hidden = false;
    rootEl.setAttribute('aria-hidden', 'false');
    rootEl.setAttribute('data-aurora-phase', snap.state.toLowerCase());
    ensureStorefrontInert(true);

    var showDaylight = (snap.state === STATES.ARRIVAL || snap.state === STATES.DAYLIGHT ||
      (snap.state === STATES.FALLBACK && snap.activeLayer !== 'poster-aurora'));
    var showAurora = (snap.state === STATES.AURORA ||
      (snap.state === STATES.FALLBACK && snap.activeLayer === 'poster-aurora'));
    var hotspotActive = !!snap.eyewearInteractive && showDaylight;

    if (hotspotBtn) {
      hotspotBtn.setAttribute('data-active', hotspotActive ? 'true' : 'false');
      setButtonEnabled(hotspotBtn, hotspotActive);
    }
    setPanelVisible(daylightPanel, showDaylight);
    setButtonEnabled(daylightCta, showDaylight);

    setPanelVisible(auroraPanel, showAurora);
    setButtonEnabled(auroraCta, showAurora);

    if (skipBtn) {
      setButtonEnabled(skipBtn, snap.state !== STATES.HANDOVER);
    }

    keepFocusSafe(snap);
    syncMediaLayers(snap);
    updateHotspotLayout(snap);
    syncPhaseAnnouncement(snap);
  }

  // Bind UI triggers cleanly.
  if (hotspotBtn) {
    hotspotBtn.addEventListener('click', function () {
      controller.onTriggerEyewear();
    });
  }
  if (daylightCta) {
    daylightCta.addEventListener('click', function () {
      controller.onTriggerEyewear();
    });
  }
  if (auroraCta) {
    auroraCta.addEventListener('click', function () {
      controller.onExploreStorefront();
    });
  }
  if (skipBtn) {
    skipBtn.addEventListener('click', function () {
      controller.onSkip('skip-button');
    });
  }

  doc.addEventListener('keydown', onKeyDown, true);
  global.addEventListener('resize', onResize, { passive: true });
  global.addEventListener('orientationchange', onResize, { passive: true });
  if (global.visualViewport) {
    global.visualViewport.addEventListener('resize', onResize, { passive: true });
  }
  if (typeof global.ResizeObserver === 'function' && stageEl) {
    resizeObserver = new global.ResizeObserver(onResize);
    resizeObserver.observe(stageEl);
  }

  unsubscribe = controller.subscribe(render);

  controller.mount({
    root: rootEl,
    daylightVideo: daylightVideo,
    transitionVideo: transitionVideo,
    auroraVideo: auroraVideo
  });
})(typeof window !== 'undefined' ? window : this);
