// Spexlens Launch Branding, Emblem, Icon, Manifest, SW & PR #132+PR #133 Integration Contract Tests.
//
// Offline asset/markup/integration tests run everywhere (including CI `verify`).
// Live Chromium branding visibility tests run when QA_ORIGIN is set.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');

const root = path.join(__dirname, '..', '..');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} must be valid PNG`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test('approved Spexlens emblem SVGs, lockups, PNGs, OG share image, icons, favicon, and manifest exist and are valid', () => {
  // Original preserved master
  const orig = path.join(root, 'assets/images/originals/logo_spexlens_source.jpg');
  assert(fs.existsSync(orig) && fs.statSync(orig).size > 50000, 'Untouched source master JPG must exist');

  // Vector emblems (zero white background rect)
  for (const name of ['spexlens-emblem-black.svg', 'spexlens-emblem-white.svg']) {
    const svgPath = path.join(root, 'assets/images', name);
    assert(fs.existsSync(svgPath), `${name} must exist`);
    const src = fs.readFileSync(svgPath, 'utf8');
    assert.match(src, /viewBox="0 0 638 430"/, `${name} must preserve exact emblem viewBox`);
    assert.match(src, /<path\b/, `${name} must contain vector path`);
    assert.doesNotMatch(src, /<rect[^>]*fill="#fff(fff)?"/i, `${name} must have transparent background`);
  }
  assert.match(fs.readFileSync(path.join(root, 'assets/images/spexlens-emblem-black.svg'), 'utf8'), /fill="#090b0e"/i);
  assert.match(fs.readFileSync(path.join(root, 'assets/images/spexlens-emblem-white.svg'), 'utf8'), /fill="#ffffff"/i);

  // Horizontal lockups
  for (const name of ['spexlens-wordmark.svg', 'spexlens-wordmark-white.svg']) {
    const svgPath = path.join(root, 'assets/images', name);
    assert(fs.existsSync(svgPath), `${name} must exist`);
    const src = fs.readFileSync(svgPath, 'utf8');
    assert.match(src, /viewBox="0 0 260 52"/, `${name} must have clean horizontal lockup viewBox`);
    assert(src.includes('Spexlens'), `${name} must include Spexlens wordmark`);
  }

  // Transparent emblem PNGs & OG share card
  const pngExpectations = [
    ['assets/images/spexlens-emblem-64.png', 64, 64],
    ['assets/images/spexlens-emblem-192.png', 192, 192],
    ['assets/images/spexlens-emblem-512.png', 512, 512],
    ['assets/images/spexlens-og-share.png', 1200, 630],
    ['assets/icons/icon-192.png', 192, 192],
    ['assets/icons/icon-512.png', 512, 512],
    ['assets/icons/icon-maskable-512.png', 512, 512],
    ['assets/icons/apple-touch-icon.png', 180, 180],
  ];
  for (const [rel, w, h] of pngExpectations) {
    const abs = path.join(root, rel);
    assert(fs.existsSync(abs), `${rel} must exist`);
    const dims = readPngDimensions(abs);
    assert.deepEqual(dims, { width: w, height: h }, `${rel} dimensions mismatch`);
  }

  // Multi-size favicon.ico (ICONDIR reserved=0, type=1, count>=3)
  const icoPath = path.join(root, 'favicon.ico');
  assert(fs.existsSync(icoPath), 'favicon.ico must exist');
  const ico = fs.readFileSync(icoPath);
  assert.equal(ico.readUInt16LE(0), 0, 'favicon.ico reserved header');
  assert.equal(ico.readUInt16LE(2), 1, 'favicon.ico type=1');
  assert(ico.readUInt16LE(4) >= 3, 'favicon.ico must contain >= 3 icon sizes (16, 32, 48)');

  // Web manifest
  const manifestPath = path.join(root, 'assets/manifest.webmanifest');
  assert(fs.existsSync(manifestPath), 'assets/manifest.webmanifest must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.short_name, 'Spexlens');
  assert(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const icon of manifest.icons) {
    const rel = icon.src.replace(/^\/+/, '');
    assert(fs.existsSync(path.join(root, rel)), `Manifest icon missing on disk: ${icon.src}`);
  }
});

test('all Stitch storefront pages, admin consoles, Aurora, sw.js v8, and backend branding preserve Spexlens emblem contracts', () => {
  const stitchRoot = path.join(root, 'Stitch/stitch_eyekart_optical_commerce_platform');
  const stitchDirs = fs.readdirSync(stitchRoot, { withFileTypes: true })
    .filter(d => d.isDirectory() && fs.existsSync(path.join(stitchRoot, d.name, 'code.html')));
  assert(stitchDirs.length >= 23, `Expected >= 23 Stitch panels, got ${stitchDirs.length}`);

  for (const dir of stitchDirs) {
    const html = fs.readFileSync(path.join(stitchRoot, dir.name, 'code.html'), 'utf8');
    assert(html.includes('rel="icon"'), `${dir.name} missing favicon link`);
    assert(html.includes('/assets/icons/apple-touch-icon.png'), `${dir.name} missing apple-touch-icon`);
    assert(html.includes('/assets/manifest.webmanifest'), `${dir.name} missing manifest link`);
    assert(html.includes('/assets/images/spexlens-og-share.png'), `${dir.name} missing OG/Twitter share image`);
  }

  const homeHtml = fs.readFileSync(path.join(stitchRoot, 'eyekart_grand_optical_homepage/code.html'), 'utf8');
  assert(homeHtml.includes('/assets/images/spexlens-emblem-black.svg'), 'Homepage header includes light-mode emblem');
  assert(homeHtml.includes('/assets/images/spexlens-emblem-white.svg'), 'Homepage header/footer/Aurora include dark-mode white emblem');
  assert(homeHtml.includes('spexlens-aurora__emblem'), 'Aurora topbar includes emblem');
  assert(homeHtml.includes('spexlens-aurora__aurora-emblem'), 'Aurora Scene 04 includes emblem');
  assert(homeHtml.includes('data-aurora-skip'), 'Aurora Skip Intro preserved');

  for (const adminFile of ['assets/admin/admin.html', 'admin/catalog.html', 'admin/google-integrations.html']) {
    const html = fs.readFileSync(path.join(root, adminFile), 'utf8');
    assert(html.includes('/assets/manifest.webmanifest'), `${adminFile} missing manifest`);
    assert(html.includes('/favicon.ico'), `${adminFile} missing favicon`);
    assert(html.includes('/assets/icons/apple-touch-icon.png'), `${adminFile} missing apple-touch-icon`);
    assert(/spexlens-(?:emblem|wordmark)/.test(html), `${adminFile} missing Spexlens emblem/wordmark`);
  }

  const swSrc = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(swSrc, /const VERSION = 'v8';/, 'sw.js must be bumped to v8');
  assert(swSrc.includes('/assets/images/spexlens-emblem-black.svg'));
  assert(swSrc.includes('/assets/images/spexlens-emblem-white.svg'));
  assert(swSrc.includes('/assets/images/spexlens-og-share.png'));

  const baServer = fs.readFileSync(path.join(root, 'server/src/config/businessAuthority.js'), 'utf8');
  const baClient = fs.readFileSync(path.join(root, 'assets/js/business-authority.js'), 'utf8');
  const brandCfg = fs.readFileSync(path.join(root, 'server/src/config/brand.js'), 'utf8');
  const templatesSrc = fs.readFileSync(path.join(root, 'server/src/services/notification/notificationTemplates.js'), 'utf8');
  for (const [label, src] of [['businessAuthority.js (server)', baServer], ['business-authority.js (client)', baClient]]) {
    assert(src.includes('Spexlens'), `${label} must include Spexlens`);
    assert(src.includes('spexlens-emblem'), `${label} must reference Spexlens emblem`);
  }
  assert(brandCfg.includes("require('./businessAuthority')") && brandCfg.includes('brandAssets'), 'brand.js must re-export businessAuthority brandAssets');
  assert(baServer.includes('spexlens1@gmail.com') && baServer.includes('EYE KART HEALTHCARE LIMITED'));
  assert(templatesSrc.includes('BRAND_ASSETS?.emblemViewBox') && templatesSrc.includes('BRAND_ASSETS?.emblemPathD'), 'notificationTemplates.js must embed emblem SVG from businessAuthority');
  const { renderTemplate, TEMPLATE_IDS } = require(path.join(root, 'server/src/services/notification/notificationTemplates.js'));
  const rendered = renderTemplate(TEMPLATE_IDS.ACCOUNT_CREATED, { customerName: 'Test Member', recipient: 'member@example.invalid' });
  assert(rendered.html.includes('viewBox="0 0 638 430"'), 'Rendered email HTML embeds monochrome Spexlens vector emblem');
  assert(rendered.html.includes('Spexlens') && rendered.html.includes('spexlens1@gmail.com') && rendered.html.includes('EYE KART HEALTHCARE LIMITED'));
});

test('PR #132 and PR #133 reconciled schema 001-014 and GO 04 contracts exist', () => {
  const schemaSrc = fs.readFileSync(path.join(root, 'server/src/db/schema.js'), 'utf8');
  const pr119Migration = fs.readFileSync(path.join(root, 'server/src/db/migrations/lensPricesPR119.js'), 'utf8');
  const go04Migration = fs.readFileSync(path.join(root, 'server/src/db/migrations/go04GmailDrive.js'), 'utf8');
  assert(schemaSrc.includes("require('./migrations/lensPricesPR119')"), 'schema.js includes PR #119 migration 013');
  assert(schemaSrc.includes("require('./migrations/go04GmailDrive')"), 'schema.js includes PR #132 GO 04 migration 014');
  assert(pr119Migration.includes('013-lens-prices-pr119'), 'PR #119/GO 07 migration 013 present');
  assert(go04Migration.includes('014-go04-gmail-drive-launch'), 'PR #132 GO 04 migration 014 present');
  for (const sqlFile of [
    'googleOutbox.sql',
    'googleOAuth.sql',
    'googleMail.sql',
    'googleResources.sql',
    'googleEvents.sql',
  ]) {
    assert(fs.existsSync(path.join(root, 'server/src/db', sqlFile)), `Missing GO 04 SQL: ${sqlFile}`);
  }
});

const hasBrowserOrigin = !!process.env.QA_ORIGIN;
let browser;

before(async () => {
  if (!hasBrowserOrigin) return;
  const { chromium } = require('playwright');
  require('./csp-wait.cjs');
  browser = await chromium.launch({
    executablePath: process.env.QA_CHROMIUM,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
});

after(() => browser?.close());

test('Live Chromium: Spexlens emblem/wordmark renders cleanly on desktop, mobile, light/dark, footer, Aurora, and admin', {
  skip: !hasBrowserOrigin,
  timeout: 120000,
}, async () => {
  const base = new URL(process.env.QA_ORIGIN);
  const checkImagesLoaded = async (page, selector) => {
    return page.evaluate((sel) => {
      const els = [...document.querySelectorAll(sel)];
      return els.map(el => {
        const rect = el.getBoundingClientRect();
        return {
          src: el.getAttribute('src'),
          complete: el.complete,
          naturalWidth: el.naturalWidth,
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      });
    }, selector);
  };

  // Desktop Storefront (Aurora -> Skip -> Header/Footer -> Theme switch)
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.SpexlensAurora && ['ARRIVAL', 'DAYLIGHT'].includes(window.SpexlensAurora.getState().state), null, { timeout: 20000 });
    const auroraImgs = await checkImagesLoaded(page, '#spexlens-aurora-root img[src*="spexlens-"]');
    assert(auroraImgs.length > 0 && auroraImgs.every(i => i.complete && i.naturalWidth > 0), `Aurora emblem missing/broken: ${JSON.stringify(auroraImgs)}`);

    await page.locator('[data-aurora-skip]').click();
    await page.waitForFunction(() => window.SpexlensAurora?.getState().isTerminal === true, null, { timeout: 10000 });

    const headerImgs = await checkImagesLoaded(page, 'header img[src*="spexlens-"]');
    assert(headerImgs.some(i => i.complete && i.naturalWidth > 0 && i.height >= 20 && i.height <= 56), `Header emblem sizing/load failed: ${JSON.stringify(headerImgs)}`);

    const footerImgs = await checkImagesLoaded(page, 'footer img[src*="spexlens-"]');
    assert(footerImgs.some(i => i.complete && i.naturalWidth > 0 && i.height > 0), `Footer emblem missing/broken: ${JSON.stringify(footerImgs)}`);

    // Light <-> Dark monochrome swap on homepage
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
    });
    const lightHeader = await checkImagesLoaded(page, 'header img[src*="spexlens-emblem-black"]');
    assert(lightHeader.some(i => i.complete && i.naturalWidth > 0 && i.height > 0), `Light-theme black emblem missing: ${JSON.stringify(lightHeader)}`);
    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
    });
    const darkHeader = await checkImagesLoaded(page, 'header img[src*="spexlens-emblem-white"]');
    assert(darkHeader.some(i => i.complete && i.naturalWidth > 0 && i.height > 0), `Dark-theme white emblem missing: ${JSON.stringify(darkHeader)}`);
    await ctx.close();
  }

  // Mobile Storefront (390x844 + drawer)
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(base.href, { waitUntil: 'load', timeout: 30000 });
    const headerImgs = await checkImagesLoaded(page, 'header img[src*="spexlens-"]');
    assert(headerImgs.some(i => i.complete && i.naturalWidth > 0 && i.height > 0), `Mobile header emblem missing: ${JSON.stringify(headerImgs)}`);
    await page.getByRole('button', { name: 'Open menu' }).tap();
    const drawerImgs = await checkImagesLoaded(page, '[role="dialog"] img[src*="spexlens-"]');
    assert(drawerImgs.some(i => i.complete && i.naturalWidth > 0 && i.height > 0), `Mobile drawer emblem missing: ${JSON.stringify(drawerImgs)}`);
    await ctx.close();
  }

  // Admin surfaces (/admin, /admin/catalog.html, /admin/google-integrations.html)
  for (const adminRoute of ['/admin', '/admin/catalog.html', '/admin/google-integrations.html']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(new URL(adminRoute, base).href, { waitUntil: 'load', timeout: 25000 });
    if (adminRoute === '/admin') {
      await page.locator('#signin, #workspace').first().waitFor({ state: 'visible', timeout: 10000 });
    }
    const imgs = await checkImagesLoaded(page, 'img[src*="spexlens-"]');
    assert(imgs.some(i => i.complete && i.naturalWidth > 0 && i.height > 0), `${adminRoute} emblem missing/broken: ${JSON.stringify(imgs)}`);
    await ctx.close();
  }
});
