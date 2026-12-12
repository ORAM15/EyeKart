/* Spexlens homepage hero editorial carousel.
 *
 * Hero-only behaviour: timed crossfades, manual/swipe/keyboard controls,
 * and pauses for hover, focus, hidden tabs, off-screen placement, user
 * request, and reduced-motion preference. The generated campaign models
 * are described by eyewear type only; no slide claims a catalog SKU.
 */
(function () {
  'use strict';

  var AUTOPLAY_MS = 5500;
  var SWIPE_THRESHOLD = 42;

  function init() {
    var root = document.getElementById('hero-carousel');
    if (!root || root.dataset.heroCarouselReady === 'true') return;

    var viewport = root.querySelector('[data-hero-carousel-viewport]');
    var slides = Array.prototype.slice.call(root.querySelectorAll('[data-hero-slide]'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('[data-hero-dot]'));
    var previous = root.querySelector('[data-hero-previous]');
    var next = root.querySelector('[data-hero-next]');
    var pauseButton = root.querySelector('[data-hero-pause]');
    var pauseIcon = pauseButton && pauseButton.querySelector('.material-symbols-outlined');
    var caption = root.querySelector('[data-hero-caption]');
    var status = root.querySelector('[data-hero-status]');
    if (!viewport || slides.length < 2 || dots.length !== slides.length) return;

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var index = Math.max(0, slides.findIndex(function (slide) {
      return slide.classList.contains('is-active');
    }));
    var timer = null;
    var pauseReasons = new Set();
    if (reducedMotion.matches) pauseReasons.add('reduced-motion');

    root.dataset.heroCarouselReady = 'true';
    root.classList.add('is-enhanced');

    function preload(slide) {
      var img = slide && slide.querySelector('img');
      if (!img) return;
      img.loading = 'eager';
      if (img.decode) img.decode().catch(function () {});
    }

    function render(announce) {
      slides.forEach(function (slide, i) {
        var active = i === index;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', String(!active));
      });
      dots.forEach(function (dot, i) {
        if (i === index) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
      var label = slides[index].getAttribute('data-caption') || '';
      if (caption) caption.textContent = label;
      if (status && announce) {
        status.textContent = 'Portrait ' + (index + 1) + ' of ' + slides.length + ': ' + label;
      }
      preload(slides[(index + 1) % slides.length]);
    }

    function stopTimer() {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    }

    function schedule() {
      stopTimer();
      if (pauseReasons.size > 0) return;
      timer = window.setTimeout(function () {
        show(index + 1, false);
      }, AUTOPLAY_MS);
    }

    function show(nextIndex, announce) {
      index = (nextIndex + slides.length) % slides.length;
      render(announce);
      schedule();
    }

    function setPaused(reason, paused) {
      if (paused) pauseReasons.add(reason);
      else pauseReasons.delete(reason);
      root.classList.toggle('is-paused', pauseReasons.size > 0);
      schedule();
    }

    function syncPauseButton() {
      var userPaused = pauseReasons.has('user');
      if (pauseIcon) pauseIcon.textContent = userPaused ? 'play_arrow' : 'pause';
      if (pauseButton) {
        pauseButton.setAttribute('aria-pressed', String(userPaused));
        pauseButton.setAttribute('aria-label', userPaused ? 'Play hero portrait rotation' : 'Pause hero portrait rotation');
      }
    }

    previous.addEventListener('click', function () { show(index - 1, true); });
    next.addEventListener('click', function () { show(index + 1, true); });
    dots.forEach(function (dot, i) {
      dot.addEventListener('click', function () { show(i, true); });
    });
    pauseButton.addEventListener('click', function () {
      setPaused('user', !pauseReasons.has('user'));
      syncPauseButton();
    });

    root.addEventListener('mouseenter', function () { setPaused('hover', true); });
    root.addEventListener('mouseleave', function () { setPaused('hover', false); });
    root.addEventListener('focusin', function () { setPaused('focus', true); });
    root.addEventListener('focusout', function (event) {
      if (!root.contains(event.relatedTarget)) setPaused('focus', false);
    });
    document.addEventListener('visibilitychange', function () {
      setPaused('hidden', document.hidden);
    });
    if (document.hidden) pauseReasons.add('hidden');

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        setPaused('offscreen', !entries[0].isIntersecting);
      }, { threshold: 0.18 }).observe(root);
    }

    function onReducedMotionChange(event) {
      setPaused('reduced-motion', event.matches);
    }
    if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', onReducedMotionChange);
    else if (reducedMotion.addListener) reducedMotion.addListener(onReducedMotionChange);

    viewport.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') { event.preventDefault(); show(index - 1, true); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); show(index + 1, true); }
      else if (event.key === 'Home') { event.preventDefault(); show(0, true); }
      else if (event.key === 'End') { event.preventDefault(); show(slides.length - 1, true); }
    });

    var pointerStart = null;
    viewport.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    viewport.addEventListener('pointerup', function (event) {
      if (!pointerStart || pointerStart.id !== event.pointerId) return;
      var dx = event.clientX - pointerStart.x;
      var dy = event.clientY - pointerStart.y;
      pointerStart = null;
      if (Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy) * 1.25) {
        show(index + (dx < 0 ? 1 : -1), true);
      }
    });
    viewport.addEventListener('pointercancel', function () { pointerStart = null; });

    render(false);
    syncPauseButton();
    schedule();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
