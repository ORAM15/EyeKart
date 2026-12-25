'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('./config/env');
const identity = require('./identity');
const { EyeKartRouter } = require('../../assets/js/eyekart-router');

// Publication switch only. PRELAUNCH still applies to every API and private page.
const enabled = config.prelaunch && process.env.PRELAUNCH_BROWSE === 'true';
const directory = 'stitch_eyekart_optical_commerce_platform/';
const home = directory + 'eyekart_grand_optical_homepage/code.html';
const panels = new Set([
  home,
  ...[
    'optical_catalog_faceted_filters', '3d_product_detail_studio',
    'catalog_collection_live_try_on_studio_active_mode',
    'optical_catalog_quick_view_dimension_blueprint',
    'live_camera_virtual_try_on_vto_studio', 'split_screen_comparison_vto_frame_a_vs_frame_b',
    'mobile_split_screen_vto_comparison', 'optical_comparison_matrix_multi_sku_technical_spec_studio'
  ].map(name => directory + 'eyekart_' + name + '/code.html')
]);

function publicFile(req) {
  if (!enabled || !['GET','HEAD'].includes(req.method)) return false;
  const route = req.routeOptions.url;
  if (route === '/' || route === '/index.html') return home;
  const file = req.params?.['*'];
  if (route === '/Stitch/*' && panels.has(file)) return file;
  if (route !== '/assets/*' && route !== '/Stitch/assets/*') return false;
  if (!file || file.split('/').some(s => !/^[a-z0-9_-][a-z0-9._ -]*$/i.test(s))) return false;
  return file === 'manifest.webmanifest' ||
    /^(aurora\/web|css|fonts|icons|images|img|models|threeui|vendor)\//.test(file) ||
    /^js\/(?:spexlens-aurora\/aurora-(?:controller|ui)|spexlens-identity|eyekart-[\w-]+|business-authority|catalog-data|product-detail|public-browse|storefront-privacy|storefront-signals|server-product-reviews|three-studio|vto-engine|booking-engine|lens-configurator-engine|mpesa-service|account-engine)\.js$/.test(file);
}

// The homepage must have working anchors even before the router binds. Reuse
// its mappings, but never link to an unapproved panel during the preview.
function homeAnchor(tag, key) {
  if (key === 'home') return tag.replace('href="#"','href="/"');
  if (key === 'lens-customizer') return tag.replace('data-path="lens-customizer" href="#"','href="#lens-guide"');
  // Keep the general studio link neutral instead of selecting a default SKU.
  if (key === 'virtual-try-on' && !tag.includes('data-sku=')) return tag;
  const sku = tag.match(/data-sku="(EK-[0-9]+)"/)?.[1];
  const target = EyeKartRouter.resolveTarget(key, sku ? 'sku=' + sku : '');
  const file = target.split('?')[0].slice('/Stitch/'.length);
  const href = panels.has(file) ? target.replaceAll('&','&amp;') : '/faq';
  return tag.replace('href="#"', 'href="' + href + '"');
}

async function sendPage(file, reply) {
  // Only the exact panel names above reach the filesystem. No session or catalog lookup.
  const html = await fs.readFile(path.join(__dirname, '../../Stitch', file), 'utf8');
  // The preview must be truthful and navigable before deferred scripts run.
  const notice = '<aside id="spexlens-preview" role="status">Collection preview · Sample prices · Online orders closed</aside>';
  const ribbon = /(<header\b[^>]*>\s*<div class="bg-graphite [^"]*">)[\s\S]*?<\/div><\/div><\/div>/;
  let page = ribbon.test(html) ? html.replace(ribbon, '$1' + notice + '</div>')
    : html.replace(/<body\b[^>]*>/, '$&' + notice);
  if (file === home) {
    page = page.replace(/<a\b[^>]*data-path="([a-z0-9-]+)"[^>]*href="#"[^>]*>/g,homeAnchor)
      .replaceAll('Add Rx Lens','Lens guide')
      .replace('Each pair is individually serial-numbered, finished with anti-corrosion equatorial coatings, and eligible for verified M-PESA checkout.',
        'Explore the shapes, colours and details of the featured frames. Prices are illustrative.');
  }
  return reply.header('Cache-Control','no-store').type('text/html; charset=utf-8')
    .send(identity.decorate(page
      // Do not deliver booking forms, sample endorsements or clinic claims to visitors.
      .replace(/<!-- preview:omit -->[\s\S]*?<!-- preview:resume -->/g, '')
      .replace(/<html\b/i, '<html data-spexlens-browse')
      .replaceAll('data-path="home" href="#"', 'data-path="home" href="/"')
      .replaceAll('data-path="catalog" href="#"', `data-path="catalog" href="/Stitch/${directory}eyekart_optical_catalog_faceted_filters/code.html"`)
      .replaceAll('data-path="virtual-try-on" href="#"', `data-path="virtual-try-on" href="/Stitch/${directory}eyekart_live_camera_virtual_try_on_vto_studio/code.html"`)
      .replaceAll('View Full 120+ Inventory', 'View the collection')
      .replaceAll('>In Stock<','>Preview<')
      .replaceAll('Westlands / Junction Mall','Nairobi, Kenya')
      .replaceAll('Physical Clinics','Spexlens')
      .replaceAll('Free Eye Test at Sarit Centre','Contact Spexlens')
      .replaceAll('MOH Registered', 'Preview')
      .replaceAll('Nairobi Same-Day Courier: Orders by 14:00', 'Browse the collection')
      .replaceAll('M-PESA / Card', 'Preview price')
      .replaceAll('Express Stock', 'Preview')
      .replaceAll('Search 120+ designer frames, shapes, or optical power...', 'Search frames, shapes or materials')
      .replace('Fitting Nairobi optics since 2018 • <strong>4.9/5 Clinical Satisfaction</strong>', 'Explore the collection with virtual try-on')
      .replace('and eligible for verified M-PESA checkout.', 'and presented here for preview.')
      .replace(/<\/head>/i, '<script defer src="/assets/js/public-browse.js"></script></head>'), file === home));
}

module.exports = {enabled, publicFile, sendPage};
