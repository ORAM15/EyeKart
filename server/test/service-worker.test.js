const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const repoRoot = join(__dirname, '../..');
const source = readFileSync(join(repoRoot, 'sw.js'), 'utf8');
const origin = 'https://preview.example.invalid';

function harness(network) {
  const handlers = new Map();
  const stored = new Map();
  const calls = [];
  const cache = {
    put: async (req, res) => { stored.set(req.url, res); },
    delete: async req => stored.delete(req.url)
  };
  vm.runInNewContext(source, {
    self: { location: { origin }, addEventListener: (type, fn) => handlers.set(type, fn) },
    URL, Response, Promise,
    fetch: async (req, options) => { calls.push({ url: req.url, options }); return network(req); },
    caches: { open: async () => cache, match: async req => stored.get(req.url) }
  });
  function dispatch(path, mode = 'cors') {
    let result;
    handlers.get('fetch')({
      request: { url: new URL(path, origin).href, method: 'GET', mode },
      respondWith: value => { result = value; }
    });
    return result;
  }
  return { dispatch, stored, calls };
}

test('service worker leaves protected, admin and readiness requests network-only', () => {
  const h = harness(() => { throw new Error('protected request intercepted'); });
  const paths = ['/api', '/api/me', '/health', '/ready', '/admin', '/admin/',
    '/assets/admin/admin.html', '/assets/admin/admin.js',
    '/Stitch/assets/admin/admin.html', '/assets/%61dmin/admin.html',
    '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_customer_account_orders_prescriptions_management/code.html'];
  for (const path of paths) assert.equal(h.dispatch(path, 'navigate'), undefined, path);
  assert.equal(h.calls.length, 0);
  assert.equal(h.stored.size, 0);
});

test('public scripts revalidate online, retain an offline copy, and respect no-store', async () => {
  let state = 'first';
  const h = harness(() => {
    if (state === 'offline') throw new Error('offline');
    return new Response(state, { headers: { 'Cache-Control': state === 'private' ? 'private, no-store' : 'public' } });
  });
  const path = '/assets/js/catalog-data.js';
  assert.equal(await (await h.dispatch(path)).text(), 'first');
  assert.equal(h.calls[0].options.cache, 'no-cache');
  state = 'second';
  assert.equal(await (await h.dispatch(path)).text(), 'second');
  state = 'offline';
  assert.equal(await (await h.dispatch(path)).text(), 'second');
  state = 'private';
  assert.equal(await (await h.dispatch(path)).text(), 'private');
  assert.equal(h.stored.size, 0);
  state = 'offline';
  assert.equal((await h.dispatch(path)).type, 'error');
});

test('service worker v8 precaches Spexlens branding/icons/manifest on disk and isolates GO 04 Google endpoints', () => {
  assert.match(source, /const VERSION = 'v10';/);
  const h = harness(() => { throw new Error('protected request intercepted'); });
  for (const path of ['/api/google/hub', '/api/admin/google/hub', '/admin/google-integrations.html', '/admin/catalog.html']) {
    assert.equal(h.dispatch(path, 'navigate'), undefined, `${path} must bypass SW`);
  }
  const arrays = [...source.matchAll(/const PRECACHE_(?:STATIC|MODELS|PAGES) = \[([\s\S]*?)\];/g)];
  assert.equal(arrays.length, 3, 'PRECACHE_STATIC, PRECACHE_MODELS, and PRECACHE_PAGES must be defined');
  const entries = arrays.flatMap(m => [...m[1].matchAll(/'(\/[^']+)'/g)].map(x => x[1]));
  assert(entries.length >= 60, `Expected full precache set, got ${entries.length}`);
  for (const asset of [
    '/assets/images/spexlens-emblem-black.svg',
    '/assets/images/spexlens-emblem-white.svg',
    '/assets/images/spexlens-wordmark.svg',
    '/assets/images/spexlens-wordmark-white.svg',
    '/assets/images/spexlens-emblem-64.png',
    '/assets/images/spexlens-emblem-192.png',
    '/assets/images/spexlens-emblem-512.png',
    '/assets/images/spexlens-og-share.png',
    '/assets/manifest.webmanifest',
    '/assets/icons/apple-touch-icon.png',
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
    '/assets/icons/icon-maskable-512.png',
    '/favicon.ico',
  ]) {
    assert(entries.includes(asset), `sw.js v8 must precache ${asset}`);
  }
  for (const entry of entries) {
    assert(!entry.endsWith('.mp4'), `sw.js must not precache MP4: ${entry}`);
    assert(existsSync(join(repoRoot, entry.replace(/^\/+/, ''))), `Precache asset missing on disk: ${entry}`);
  }
});
