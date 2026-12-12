// Hero alignment regression test (2026-12-11 hero refinement).
//
// The desktop hero grid must stay top-aligned: the right portrait card is
// far taller than the editorial column, so `items-center` pushed the
// "Kenyan Craft • Japanese Engineering" eyebrow ~184px below the card top
// (208px of empty space under the announcement ribbon). The fix is
// `items-start` plus a deliberate `lg:pt-8` offset on the text column.
// This is a static markup guard so the centring cannot quietly return.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const home = fs.readFileSync(path.join(__dirname, '..', '..',
  'Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html'), 'utf8');

test('hero grid is top-aligned with an intentional text-column offset', () => {
  const grid = home.match(/<div class="grid grid-cols-1 lg:grid-cols-12[^"]*">/);
  assert(grid, 'hero split grid must exist');
  assert(grid[0].includes('items-start'), 'hero grid must be items-start, not vertically centred');
  assert(!grid[0].includes('items-center'), 'items-center caused the excessive hero whitespace');
  assert(home.includes('class="lg:col-span-6 space-y-5 lg:pt-8"'),
    'editorial column keeps its deliberate lg:pt-8 offset');
  assert(home.includes('id="hero-carousel"'), 'hero editorial carousel remains in place');
  assert(home.includes('Kenyan Craft • Japanese Engineering'), 'hero eyebrow remains');
});
