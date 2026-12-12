/* ==========================================================================
   GO 02 — Spexlens Optical Threshold ("LIGHT CALIBRATED")
   Workstream D: Responsive Atelier HUD, Accessible Controls, Fallback Curtain,
   & Storefront Handover UI.
   ========================================================================== */
(function (global) {
  'use strict';

  var NS = (global.SpexlensOpening = global.SpexlensOpening || {});

  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function clamp01(val) {
    return clamp(Number(val) || 0, 0, 1);
  }

  function prefersReducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function safeCall(fn, arg1, arg2) {
    if (typeof fn === 'function') {
      return fn(arg1, arg2);
    }
  }

  function createEl(tag, className, attrs) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        el.setAttribute(keys[i], attrs[keys[i]]);
      }
    }
    return el;
  }

  NS.createUI = function createUI(rootEl, handlers) {
    var opts = handlers || {};
    var mounted = false;
    var destroyed = false;

    var stageEl = null;
    var canvasEl = null;
    var fallbackEl = null;
    var loaderEl = null;
    var eyebrowEl = null;
    var diopterEl = null;
    var skipBtn = null;
    var captionEl = null;
    var sliderEl = null;
    var enterBtn = null;
    var statusEl = null;

    var previousFocus = null;
    var currentFocus = 0.15;
    var isDraggingCanvas = false;
    var activePointerId = null;
    var dragStartX = 0;
    var dragStartFocus = 0.15;
    var isScrubbingSlider = false;

    var lastEyebrow = '';
    var lastCaption = null;
    var lastDiopter = '';
    var lastLocked = null;
    var lastStatus = '';
    var lastAnnouncedScene = -1;
    var lastAnnouncedLock = false;

    var fallbackTimer = null;
    var fallbackRaf = null;
    var fallbackResolver = null;
    var handoverTimer = null;
    var handoverRaf = null;
    var handoverPromise = null;
    var handoverResolver = null;

    var listeners = [];

    function listen(target, type, fn, options) {
      if (!target || !target.addEventListener) return;
      target.addEventListener(type, fn, options);
      listeners.push({ target: target, type: type, fn: fn, options: options });
    }

    function clearListeners() {
      for (var i = 0; i < listeners.length; i++) {
        var entry = listeners[i];
        try {
          entry.target.removeEventListener(entry.type, entry.fn, entry.options);
        } catch (e) {
          /* ignore */
        }
      }
      listeners.length = 0;
    }

    function clearTimers() {
      if (fallbackTimer !== null) {
        global.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (fallbackRaf !== null) {
        global.cancelAnimationFrame(fallbackRaf);
        fallbackRaf = null;
      }
      if (fallbackResolver) {
        var resolveFb = fallbackResolver;
        fallbackResolver = null;
        resolveFb();
      }
      if (handoverTimer !== null) {
        global.clearTimeout(handoverTimer);
        handoverTimer = null;
      }
      if (handoverRaf !== null) {
        global.cancelAnimationFrame(handoverRaf);
        handoverRaf = null;
      }
      if (handoverResolver) {
        var resolveHo = handoverResolver;
        handoverResolver = null;
        resolveHo();
      }
    }

    function setFocusCSSVar(val) {
      if (rootEl) {
        rootEl.style.setProperty('--so-focus', clamp01(val).toFixed(4));
      }
    }

    function updateDiopterDisplay(text, isLocked) {
      if (diopterEl && text !== lastDiopter) {
        diopterEl.textContent = text;
        lastDiopter = text;
      }
      if (diopterEl && isLocked !== lastLocked) {
        diopterEl.classList.toggle('is-locked', !!isLocked);
        lastLocked = !!isLocked;
      }
    }

    function startSliderScrub() {
      if (isScrubbingSlider) return;
      isScrubbingSlider = true;
      safeCall(opts.onScrubStart);
    }

    function endSliderScrub() {
      if (!isScrubbingSlider) return;
      isScrubbingSlider = false;
      safeCall(opts.onScrubEnd);
    }

    function buildDOM() {
      rootEl.innerHTML = '';

      stageEl = createEl('div', 'so-stage');
      canvasEl = createEl('canvas', '', {
        'data-go02-canvas': '',
        'aria-hidden': 'true'
      });

      fallbackEl = createEl('div', 'so-fallback', {
        'data-go02-fallback': ''
      });
      fallbackEl.hidden = true;

      var figureEl = createEl('figure', 'so-fallback__media');
      var pictureEl = document.createElement('picture');
      var sourceEl = createEl('source', '', {
        srcset: '/assets/img/hero-carousel-01-gold-titanium-woman.webp',
        type: 'image/webp'
      });
      var imgEl = createEl('img', '', {
        src: '/assets/img/hero-carousel-01-gold-titanium-woman.jpg',
        alt: 'Spexlens calibrated editorial portrait',
        decoding: 'async'
      });
      pictureEl.appendChild(sourceEl);
      pictureEl.appendChild(imgEl);
      figureEl.appendChild(pictureEl);

      var vignetteEl = createEl('div', 'so-fallback__vignette', { 'aria-hidden': 'true' });
      var reticleEl = createEl('div', 'so-fallback__reticle', { 'aria-hidden': 'true' });
      fallbackEl.appendChild(figureEl);
      fallbackEl.appendChild(vignetteEl);
      fallbackEl.appendChild(reticleEl);

      stageEl.appendChild(canvasEl);
      stageEl.appendChild(fallbackEl);

      loaderEl = createEl('div', 'so-loader', { 'aria-hidden': 'true' });
      loaderEl.appendChild(createEl('div', 'so-loader__ring'));
      var loaderLabel = createEl('span', 'so-loader__label');
      loaderLabel.textContent = 'Calibrating Optics';
      loaderEl.appendChild(loaderLabel);

      var topbarEl = createEl('div', 'so-topbar');
      var metaEl = createEl('div', 'so-topbar__meta');
      eyebrowEl = createEl('span', '', { 'data-go02-eyebrow': '' });
      eyebrowEl.textContent = 'SPEXLENS · NAIROBI OPTICAL ATELIER';
      diopterEl = createEl('span', '', { 'data-go02-diopter': '' });
      diopterEl.textContent = '+2.75 D';
      metaEl.appendChild(eyebrowEl);
      metaEl.appendChild(diopterEl);

      skipBtn = createEl('button', '', {
        type: 'button',
        'data-go02-skip': '',
        'aria-label': 'Skip opening experience'
      });
      skipBtn.textContent = 'Skip Intro';

      topbarEl.appendChild(metaEl);
      topbarEl.appendChild(skipBtn);

      var bottomHudEl = createEl('div', 'so-bottom-hud');
      captionEl = createEl('p', 'is-empty', { 'data-go02-caption': '' });

      var dockEl = createEl('div', 'so-dock', { 'data-go02-dock': '' });
      var scrubberEl = createEl('div', 'so-scrubber');

      var labelsEl = createEl('div', 'so-scrubber__labels');
      var minLbl = document.createElement('span');
      minLbl.textContent = '+2.75 D';
      var zeroLbl = createEl('span', 'so-scrubber__zero');
      zeroLbl.textContent = '0.00 D · LOCK';
      labelsEl.appendChild(minLbl);
      labelsEl.appendChild(zeroLbl);

      var trackWrapEl = createEl('div', 'so-scrubber__track-wrap');
      var tickEl = createEl('span', 'so-scrubber__tick', { 'aria-hidden': 'true' });
      sliderEl = createEl('input', '', {
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
        value: '15',
        'aria-label': 'Optical focus calibration diopter',
        'data-go02-slider': ''
      });
      trackWrapEl.appendChild(tickEl);
      trackWrapEl.appendChild(sliderEl);

      scrubberEl.appendChild(labelsEl);
      scrubberEl.appendChild(trackWrapEl);

      enterBtn = createEl('button', '', {
        type: 'button',
        'data-go02-enter': ''
      });
      enterBtn.textContent = 'Enter Atelier';

      dockEl.appendChild(scrubberEl);
      dockEl.appendChild(enterBtn);

      bottomHudEl.appendChild(captionEl);
      bottomHudEl.appendChild(dockEl);

      statusEl = createEl('div', 'so-sr-only', {
        'data-go02-status': '',
        'aria-live': 'polite',
        'aria-atomic': 'true'
      });

      rootEl.appendChild(stageEl);
      rootEl.appendChild(loaderEl);
      rootEl.appendChild(topbarEl);
      rootEl.appendChild(bottomHudEl);
      rootEl.appendChild(statusEl);

      lastEyebrow = eyebrowEl.textContent;
      lastDiopter = diopterEl.textContent;
      lastCaption = '';
      setFocusCSSVar(0.15);
    }

    function bindEvents() {
      listen(skipBtn, 'click', function (e) {
        e.preventDefault();
        safeCall(opts.onSkip);
      });

      listen(enterBtn, 'click', function (e) {
        e.preventDefault();
        safeCall(opts.onEnter);
      });

      listen(sliderEl, 'pointerdown', startSliderScrub);
      listen(sliderEl, 'touchstart', startSliderScrub, { passive: true });
      listen(sliderEl, 'keydown', function (e) {
        if (
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'Home' ||
          e.key === 'End' ||
          e.key === 'PageUp' ||
          e.key === 'PageDown'
        ) {
          startSliderScrub();
        }
      });

      listen(sliderEl, 'input', function () {
        if (!isScrubbingSlider) startSliderScrub();
        var nextFocus = clamp01(Number(sliderEl.value) / 100);
        currentFocus = nextFocus;
        setFocusCSSVar(nextFocus);
        safeCall(opts.onFocusInput, nextFocus);
      });

      listen(sliderEl, 'change', endSliderScrub);
      listen(sliderEl, 'pointerup', endSliderScrub);
      listen(sliderEl, 'pointercancel', endSliderScrub);
      listen(sliderEl, 'keyup', endSliderScrub);
      listen(sliderEl, 'blur', endSliderScrub);

      listen(canvasEl, 'pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        isDraggingCanvas = true;
        activePointerId = e.pointerId;
        dragStartX = e.clientX;
        dragStartFocus = currentFocus;
        try {
          if (canvasEl.setPointerCapture) {
            canvasEl.setPointerCapture(e.pointerId);
          }
        } catch (err) {
          /* ignore */
        }
        safeCall(opts.onScrubStart);
      });

      listen(canvasEl, 'pointermove', function (e) {
        var rect = canvasEl.getBoundingClientRect();
        var w = rect.width || global.innerWidth || 1;
        var h = rect.height || global.innerHeight || 1;
        var nx = clamp(((e.clientX - rect.left) / w) * 2 - 1, -1, 1);
        var ny = clamp(((e.clientY - rect.top) / h) * 2 - 1, -1, 1);
        safeCall(opts.onPointerParallax, nx, ny);

        if (!isDraggingCanvas) return;
        if (activePointerId !== null && e.pointerId !== activePointerId) return;

        var dragSpan = Math.max(160, Math.min(w * 0.55, 360));
        var delta = (e.clientX - dragStartX) / dragSpan;
        var nextFocus = clamp01(dragStartFocus + delta);
        currentFocus = nextFocus;
        if (sliderEl) {
          sliderEl.value = String(Math.round(nextFocus * 100));
        }
        setFocusCSSVar(nextFocus);
        safeCall(opts.onFocusInput, nextFocus);
      });

      function finishCanvasDrag(e) {
        if (!isDraggingCanvas) return;
        if (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) {
          return;
        }
        try {
          if (e && e.pointerId !== undefined && canvasEl && canvasEl.releasePointerCapture) {
            canvasEl.releasePointerCapture(e.pointerId);
          }
        } catch (err) {
          /* ignore */
        }
        isDraggingCanvas = false;
        activePointerId = null;
        safeCall(opts.onScrubEnd);
      }

      listen(canvasEl, 'pointerup', finishCanvasDrag);
      listen(canvasEl, 'pointercancel', function (e) {
        finishCanvasDrag(e);
        safeCall(opts.onPointerParallax, 0, 0);
      });
      listen(canvasEl, 'pointerleave', function () {
        if (!isDraggingCanvas) {
          safeCall(opts.onPointerParallax, 0, 0);
        }
      });

      listen(global, 'blur', function () {
        endSliderScrub();
        if (isDraggingCanvas) {
          finishCanvasDrag();
        }
        safeCall(opts.onPointerParallax, 0, 0);
      });
    }

    function returnFocusSafely() {
      if (!rootEl) return;
      var active = document.activeElement;
      if (!active || !rootEl.contains(active)) return;

      try {
        active.blur();
      } catch (e) {
        /* ignore */
      }

      var target = null;
      if (previousFocus && previousFocus.isConnected && !rootEl.contains(previousFocus)) {
        target = previousFocus;
      } else {
        target =
          document.querySelector('#hero-carousel [data-hero-carousel-viewport]') ||
          document.querySelector('main a, main button') ||
          document.body;
      }

      if (target && typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: true });
        } catch (e) {
          try {
            target.focus();
          } catch (err) {
            /* ignore */
          }
        }
      }
    }

    function mount() {
      if (!rootEl) return null;
      if (mounted && !destroyed) {
        return { canvas: canvasEl, rootEl: rootEl };
      }
      destroyed = false;

      var active = document.activeElement;
      previousFocus = active && !rootEl.contains(active) ? active : null;

      document.documentElement.classList.add('spexlens-opening-active');
      rootEl.hidden = false;
      rootEl.classList.remove('is-handover', 'is-fallback');
      rootEl.style.opacity = '';
      rootEl.style.transform = '';

      buildDOM();
      bindEvents();
      mounted = true;

      return { canvas: canvasEl, rootEl: rootEl };
    }

    function showLoading() {
      if (!mounted) mount();
      if (!rootEl) return;
      rootEl.classList.add('is-loading');
      updateDiopterDisplay('+2.75 D', false);
      setStatusText('Loading Spexlens optical threshold. Press Skip Intro or Escape to enter the storefront at any time.');
    }

    function update(frameState, controllerState) {
      if (!mounted || destroyed || !frameState) return;
      if (rootEl.classList.contains('is-loading')) {
        rootEl.classList.remove('is-loading');
      }

      var focusVal = clamp01(frameState.uFocus);
      currentFocus = focusVal;
      setFocusCSSVar(focusVal);

      if (!isScrubbingSlider && !isDraggingCanvas && sliderEl) {
        var nextSliderVal = String(Math.round(focusVal * 100));
        if (sliderEl.value !== nextSliderVal) {
          sliderEl.value = nextSliderVal;
        }
      }

      var eyebrow = frameState.eyebrow || '';
      if (eyebrowEl && eyebrow !== lastEyebrow) {
        eyebrowEl.textContent = eyebrow;
        lastEyebrow = eyebrow;
      }

      var caption = frameState.caption || '';
      if (captionEl && caption !== lastCaption) {
        captionEl.textContent = caption;
        captionEl.classList.toggle('is-empty', caption.length === 0);
        lastCaption = caption;
      }

      var diopterText = frameState.diopterText || '+2.75 D';
      var isLocked = focusVal >= 0.96 || diopterText === '0.00 D';
      updateDiopterDisplay(diopterText, isLocked);

      if (
        typeof frameState.handoverOpacity === 'number' &&
        !rootEl.classList.contains('is-handover')
      ) {
        var op = clamp01(frameState.handoverOpacity);
        if (op < 0.999) {
          rootEl.style.opacity = op.toFixed(3);
        } else if (rootEl.style.opacity !== '') {
          rootEl.style.opacity = '';
        }
      }

      var sceneIdx = typeof frameState.sceneIndex === 'number' ? frameState.sceneIndex : -1;
      if (sceneIdx !== lastAnnouncedScene && sceneIdx > 0) {
        lastAnnouncedScene = sceneIdx;
        var announcement = caption || frameState.sceneName || eyebrow;
        if (announcement) {
          setStatusText(announcement);
        }
      } else if (isLocked && !lastAnnouncedLock) {
        lastAnnouncedLock = true;
        setStatusText('Optical calibration locked at 0.00 diopters.');
      } else if (!isLocked && lastAnnouncedLock && controllerState === 'INTERACTING') {
        lastAnnouncedLock = false;
      }
    }

    function showFallback(reason) {
      if (!mounted) mount();
      if (!rootEl || destroyed) return Promise.resolve();

      clearTimers();
      rootEl.classList.remove('is-loading');
      rootEl.classList.add('is-fallback');

      if (canvasEl) canvasEl.hidden = true;
      if (fallbackEl) {
        fallbackEl.hidden = false;
        fallbackEl.classList.remove('is-resolved');
      }

      if (eyebrowEl) {
        eyebrowEl.textContent = 'SPEXLENS · NAIROBI ATELIER';
        lastEyebrow = eyebrowEl.textContent;
      }
      if (captionEl) {
        captionEl.textContent = 'Precision vision, calibrated.';
        captionEl.classList.remove('is-empty');
        lastCaption = captionEl.textContent;
      }

      var reduced = prefersReducedMotion();
      updateDiopterDisplay('0.00 D', true);
      setFocusCSSVar(1);
      if (sliderEl) sliderEl.value = '100';

      setStatusText(
        reason
          ? 'Showing editorial optical reveal. Press Skip Intro or Enter Atelier at any time.'
          : 'Calibrating editorial portrait.'
      );

      return new Promise(function (resolve) {
        fallbackResolver = resolve;

        if (reduced) {
          if (fallbackEl) fallbackEl.classList.add('is-resolved');
          fallbackTimer = global.setTimeout(function () {
            fallbackTimer = null;
            if (fallbackResolver) {
              var done = fallbackResolver;
              fallbackResolver = null;
              done();
            }
          }, 50);
          return;
        }

        fallbackRaf = global.requestAnimationFrame(function () {
          fallbackRaf = null;
          if (fallbackEl && !destroyed) {
            // Trigger CSS blur(18px) -> blur(0px) optical focus reveal
            fallbackEl.classList.add('is-resolved');
          }
        });

        fallbackTimer = global.setTimeout(function () {
          fallbackTimer = null;
          if (fallbackResolver) {
            var done = fallbackResolver;
            fallbackResolver = null;
            done();
          }
        }, 1200);
      });
    }

    function runHandover() {
      if (destroyed || !rootEl || !mounted) return Promise.resolve();
      if (handoverPromise) return handoverPromise;

      returnFocusSafely();
      rootEl.classList.remove('is-loading');
      rootEl.classList.add('is-handover');

      var reduced = prefersReducedMotion();
      var currentOp = parseFloat(rootEl.style.opacity);
      var alreadyFaded = !isNaN(currentOp) && currentOp <= 0.02;

      handoverPromise = new Promise(function (resolve) {
        handoverResolver = resolve;

        function completeHandover() {
          if (stageEl) {
            stageEl.style.transform = '';
            stageEl.style.opacity = '';
          }
          if (rootEl) {
            rootEl.style.opacity = '0';
          }
          handoverTimer = null;
          if (handoverResolver) {
            var done = handoverResolver;
            handoverResolver = null;
            done();
          }
        }

        if (reduced || alreadyFaded) {
          completeHandover();
          return;
        }

        handoverRaf = global.requestAnimationFrame(function () {
          handoverRaf = null;
          if (destroyed || !rootEl) {
            completeHandover();
            return;
          }

          var heroCarousel = document.getElementById('hero-carousel');
          if (heroCarousel && stageEl) {
            var rect = heroCarousel.getBoundingClientRect();
            var vw = global.innerWidth || document.documentElement.clientWidth || 1;
            var vh = global.innerHeight || document.documentElement.clientHeight || 1;
            if (rect.width > 40 && rect.height > 40 && rect.bottom > 0 && rect.top < vh) {
              var dx = rect.left + rect.width * 0.5 - vw * 0.5;
              var dy = rect.top + rect.height * 0.5 - vh * 0.5;
              var scale = clamp(Math.min(rect.width / vw, rect.height / vh) * 1.15, 0.45, 0.96);
              stageEl.style.transform =
                'translate3d(' +
                dx.toFixed(1) +
                'px, ' +
                dy.toFixed(1) +
                'px, 0) scale(' +
                scale.toFixed(3) +
                ')';
              stageEl.style.opacity = '0';
            }
          }

          rootEl.style.opacity = '0';
          handoverTimer = global.setTimeout(completeHandover, 450);
        });
      });

      return handoverPromise;
    }

    function setStatusText(text) {
      var next = text ? String(text) : '';
      if (statusEl && next !== lastStatus) {
        statusEl.textContent = next;
        lastStatus = next;
      }
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      mounted = false;

      clearTimers();
      clearListeners();
      returnFocusSafely();

      if (rootEl) {
        rootEl.innerHTML = '';
        rootEl.classList.remove('is-loading', 'is-fallback', 'is-handover');
        rootEl.style.opacity = '';
        rootEl.style.transform = '';
        rootEl.style.removeProperty('--so-focus');
        rootEl.hidden = true;
      }

      document.documentElement.classList.remove('spexlens-opening-active');

      stageEl = null;
      canvasEl = null;
      fallbackEl = null;
      loaderEl = null;
      eyebrowEl = null;
      diopterEl = null;
      skipBtn = null;
      captionEl = null;
      sliderEl = null;
      enterBtn = null;
      statusEl = null;
      handoverPromise = null;
    }

    return {
      mount: mount,
      showLoading: showLoading,
      update: update,
      showFallback: showFallback,
      runHandover: runHandover,
      setStatusText: setStatusText,
      destroy: destroy
    };
  };
})(window);
