'use strict';

// This is a separate publication state, never a demo database or a checkout mode.
const publicRoutes = new Set(['/', '/index.html', '/robots.txt', '/sitemap.xml', '/sw.js',
  '/favicon.ico', '/health', '/ready', '/api/health', '/api/ready', '/admin', '/admin/',
  '/api/auth/login', '/api/auth/logout', '/api/auth/password-reset/status']);
const publicAssets = new Set(['images/spexlens-wordmark.svg', 'images/spexlens-wordmark-white.svg',
  'images/spexlens-black.svg', 'images/spexlens-white.svg',
  'images/spexlens-emblem-black.svg', 'images/spexlens-emblem-white.svg',
  'images/spexlens-emblem-64.png', 'images/spexlens-emblem-192.png',
  'images/spexlens-emblem-512.png', 'images/spexlens-og-share.png',
  'icons/apple-touch-icon.png', 'aurora/web/03-aurora-coast.webp', 'admin/admin.html',
  'admin/admin.js', 'admin/admin.css', 'js/server-password-recovery.js',
  'js/business-authority.js', 'js/google-hub.js', 'css/google-hub.css']);

async function restrict(req, reply) {
  const route = req.routeOptions.url;
  const browse = require('./publicBrowse');
  const file = browse.publicFile(req);
  if (typeof file === 'string') return browse.sendPage(file, reply);
  if (file || (browse.enabled && route === '/api/analytics/eligible' && req.method === 'GET')) return;
  if (publicRoutes.has(route)) return;
  if (route === '/assets/*' && publicAssets.has(req.params['*'])) return;
  if (route === '/admin/*' && req.params['*'] === 'google-integrations.html') return;
  if (route?.startsWith('/api/')) {
    if (req.user?.role === 'ADMIN' && (route.startsWith('/api/admin/') ||
        ['/api/categories','/api/me','/api/prescriptions/intake-status'].includes(route))) return;
    return reply.code(403).send({ success:false, code:'PRELAUNCH', error:'Online services are not open yet.' });
  }
  if (route === '/Stitch/*' && req.method === 'GET' && req.url.split('?')[0].endsWith('/code.html')) {
    return reply.redirect('/');
  }
  return reply.code(404).type('text/plain').send('Page unavailable during prelaunch.');
}
module.exports = { restrict };
