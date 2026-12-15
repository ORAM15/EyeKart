'use strict';
const config = require('../config/env');
const stream = 'G-HBTS0V59SP';

function active() {
  return config.isProd && config.mode === 'live' && !config.prelaunch &&
    process.env.SPEXLENS_GA4_STREAM === stream;
}
function enabled(req) {
  return active() &&
    ['spexlens.com','www.spexlens.com'].includes(req.headers.host) &&
    (req.user ? req.user.role === 'CUSTOMER' : !req.cookies?.eyekart_session && !req.headers.authorization);
}

// The storefront retains its existing CSP. Only this cross-origin sandbox can load GTM.
const frameCsp = [
  "default-src 'none'", "sandbox allow-scripts allow-same-origin", "base-uri 'none'", "form-action 'none'",
  "frame-ancestors https://spexlens.com https://www.spexlens.com", "script-src 'self' https://www.googletagmanager.com",
  "connect-src https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com",
  "img-src https://www.google-analytics.com https://region1.google-analytics.com"
].join('; ');

async function routes(app) {
  app.get('/api/analytics/eligible', async (req,reply) => {
    reply.header('Cache-Control','private, no-store');
    return { enabled: enabled(req) };
  });
  app.get('/api/analytics/frame', async (req,reply) => {
    reply.header('Cache-Control','private, no-store').header('Referrer-Policy','no-referrer');
    if (!active() || req.headers.host !== 'eyekart-web.onrender.com' || req.headers['sec-fetch-dest'] !== 'iframe') return reply.code(403).send();
    return reply.header('Content-Security-Policy',frameCsp)
      .type('text/html').send('<!doctype html><title>Spexlens</title><svg height="10000" width="1" aria-hidden="true"></svg><script src="/assets/js/measurement-frame.js"></script>');
  });
}
module.exports = { enabled, routes, stream };
