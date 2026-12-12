// Homepage hero editorial carousel regression guard.
// The carousel must use only the six owner-supplied campaign portraits,
// describe them by eyewear type (never as customers or catalog SKUs), and
// keep the accessible rotation controls wired.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.join(__dirname, '..', '..');
const home = fs.readFileSync(path.join(root,
  'Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/css/eyekart-hero-carousel.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/js/eyekart-hero-carousel.js'), 'utf8');

const expected = [
  'hero-carousel-01-gold-titanium-woman',
  'hero-carousel-02-black-acetate-man',
  'hero-carousel-03-tortoiseshell-acetate-woman',
  'hero-carousel-04-silver-semirimless-man',
  'hero-carousel-05-metal-sunglasses-woman',
  'hero-carousel-06-brown-acetate-sunglasses-man',
];

test('hero carousel contains six optimized supplied portraits with honest labels', () => {
  assert.equal((home.match(/data-hero-slide/g) || []).length, 6);
  assert.equal((home.match(/data-hero-dot/g) || []).length, 6);
  for (const name of expected) {
    assert(home.includes(`/assets/img/${name}.webp`), `${name} WebP is referenced`);
    assert(home.includes(`/assets/img/${name}.jpg`), `${name} JPEG fallback is referenced`);
    for (const ext of ['webp', 'jpg']) {
      const file = path.join(root, 'assets/img', `${name}.${ext}`);
      assert(fs.existsSync(file), `${name}.${ext} exists`);
      assert(fs.statSync(file).size <= 250 * 1024, `${name}.${ext} is at most 250KB`);
    }
  }
  const carousel = home.slice(home.indexOf('id="hero-carousel"'), home.indexOf('id="hero-frame-img"'));
  assert(!/customer|EK-\d+/i.test(carousel), 'carousel makes no customer or SKU claim');
  assert(!carousel.includes('hero-model.jpg'), 'old static portrait is not a carousel slide');
});

test('hero carousel keeps rotation, controls, swipe, pause and reduced-motion behaviour', () => {
  assert(home.includes('/assets/css/eyekart-hero-carousel.css'));
  assert(home.includes('/assets/js/eyekart-hero-carousel.js'));
  assert(home.includes('data-hero-previous'));
  assert(home.includes('data-hero-next'));
  assert(home.includes('data-hero-pause'));
  assert(home.includes('aria-live="polite"'));
  assert(css.includes('aspect-ratio: 4 / 5'), 'fixed-ratio viewport prevents layout shift');
  assert(css.includes('@media (prefers-reduced-motion: reduce)'));
  assert(js.includes('AUTOPLAY_MS = 5500'), 'rotation stays in the requested 5-6 second range');
  assert(js.includes("setPaused('hover'"), 'hover pauses rotation');
  assert(js.includes("setPaused('focus'"), 'focus pauses rotation');
  assert(js.includes("setPaused('hidden'"), 'hidden tab pauses rotation');
  assert(js.includes('SWIPE_THRESHOLD = 42'), 'touch swipe threshold is wired');
  assert(js.includes("event.key === 'ArrowLeft'"), 'keyboard navigation is wired');
});
