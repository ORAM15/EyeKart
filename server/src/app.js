const path = require('path');
const { randomUUID } = require('node:crypto');
const fs = require('fs');
const Fastify = require('fastify');
const cors = require('@fastify/cors');
const cookie = require('@fastify/cookie');
const fastifyStatic = require('@fastify/static');
const config = require('./config/env');
const identity = require('./identity');
const browse = require('./publicBrowse');
const { authenticate } = require('./middleware/auth');
const { errorHandler } = require('./middleware/errorHandler');

// Route Modules
const healthRoutes = require('./routes/health');
const authRoutes = require('./routes/auth');
const productRoutes = require('./routes/products');
const taxonomyRoutes = require('./routes/categories');
const pricingRoutes = require('./routes/pricing');
const adminRoutes = require('./routes/admin');
const cartRoutes = require('./routes/cart');
const checkoutRoutes = require('./routes/checkout');
const orderRoutes = require('./routes/orders');
const paymentRoutes = require('./routes/payments');
const prescriptionRoutes = require('./routes/prescriptions');
const optometristRoutes = require('./routes/optometrist');
const fulfillmentRoutes = require('./routes/fulfillment');
const inventoryRoutes = require('./routes/inventory');
const appointmentRoutes = require('./routes/appointments');
const webhookRoutes = require('./routes/webhooks');
const storageRoutes = require('./routes/storage');
const notificationRoutes = require('./routes/notifications');

// Content-Security-Policy for the served Stitch panels + /assets.
//   - WebAssembly: 'wasm-unsafe-eval' on script-src for vendored MediaPipe WASM.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.tailwindcss.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.tailwindcss.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com",
  "media-src 'self' blob:",
  "connect-src 'self' https://lh3.googleusercontent.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'"
].join('; ');

const ADMIN_STRICT_CSP = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const STRICT_TRANSPORT_SECURITY = 'max-age=31536000; includeSubDomains';

function buildApp(opts = {}) {
  const redactPaths = [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers["x-api-key"]',
    '*.password',
    '*.currentPassword',
    '*.newPassword',
    '*.idToken',
    '*.refresh_token',
    '*.access_token',
    '*.password_hash',
    '*.passwordHash',
    '*.salt',
    '*.secret',
    '*.token',
    '*.rawToken',
    '*.apiKey',
    '*.api_key',
    '*.cvv',
    '*.creditCard',
    '*.credit_card',
    '*.mpesaPasskey',
    '*.consumerSecret',
    '*.securityCredential'
  ];

  const defaultLogger = {
    serializers: {
      req: req => ({ method: req.method, url: req.url?.split('?')[0] })
    },
    level: config.isProd ? 'info' : (config.env === 'development' ? 'debug' : 'info'),
    redact: {
      paths: redactPaths,
      censor: '[REDACTED]'
    }
  };

  const app = Fastify({
    logger: opts.logger !== undefined ? opts.logger : defaultLogger,
    trustProxy: config.server?.trustProxy ?? false,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    bodyLimit: 15728640, // 15MB request body limit for secure document uploads
    ...opts,
    // Fastify's automatic logs include the full URL (OAuth code and state).
    // Use only the query-free lifecycle hook below.
    disableRequestLogging: true
  });

  const search = identity.searchPolicy(config, browse.enabled);

  // 1. Security Headers Hook & Request Correlation
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-EyeKart-Mode', config.mode);
    // Prelaunch protection is independent of demo/live database mode.
    // Indexing requires a separate owner-approved production activation.
    if (!search.eligible(request,reply.statusCode)) {
      reply.header('X-Robots-Tag', 'noindex, nofollow');
    }
    let pathname = request.url.split('?')[0];
    try { pathname = decodeURIComponent(pathname); } catch (_) { /* retain raw path */ }
    const adminResource = /^\/(?:admin(?:\/|$)|(?:Stitch\/)?assets\/admin(?:\/|$))/.test(pathname);
    if (/^\/api(?:\/|$)/.test(pathname) || adminResource) {
      reply.header('Cache-Control', 'no-store');
    } else if (pathname === '/sw.js') {
      reply.header('Cache-Control', 'no-cache');
    }
    if (request.routeOptions.url !== '/api/analytics/frame') reply.header('X-Frame-Options', 'SAMEORIGIN');
    // NOTE: X-XSS-Protection intentionally NOT set — it is deprecated and
    // ignored by Chrome/Edge; Content-Security-Policy below is its
    // replacement. Sending it can even re-enable a buggy legacy filter.
    if (!reply.hasHeader('Referrer-Policy')) reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    const strictAdminPage = adminResource && pathname !== '/admin/catalog.html';
    if (!reply.hasHeader('Content-Security-Policy')) {
      const storefront = pathname === '/' || pathname === '/index.html' ||
        /^\/Stitch\/stitch_eyekart_optical_commerce_platform\/eyekart_(?:grand_|3d_|optical_|live_camera_|mobile_|split_screen_|catalog_|integrated_|precision_lens_|desktop_m_|order_confirmation_)[a-z0-9_]+\/code\.html$/.test(pathname);
      const frame = storefront && require('./services/analytics').enabled(request)
        ? "; frame-src 'self' https://eyekart-web.onrender.com/api/analytics/frame" : '';
      reply.header('Content-Security-Policy', strictAdminPage ? ADMIN_STRICT_CSP : CONTENT_SECURITY_POLICY + frame);
    }
    if (config.isProd) {
      reply.header('Strict-Transport-Security', STRICT_TRANSPORT_SECURITY);
    }
    if (request.id) {
      reply.header('x-request-id', request.id);
      reply.header('x-correlation-id', request.id);
    }
    return payload;
  });

  // 1b. Request Lifecycle Structured Visibility
  app.addHook('onResponse', async (request, reply) => {
    const path = request.url.split('?')[0];
    if (path.startsWith('/api/') || path === '/health' || path === '/ready') {
      const durationMs = Math.round(reply.elapsedTime);
      const actorId = request.user?.id || 'ANONYMOUS';
      const actorRole = request.user?.role || 'ANONYMOUS';
      request.log.info({
        correlationId: request.id,
        method: request.method,
        route: request.routeOptions.url || 'unmatched',
        statusCode: reply.statusCode,
        durationMs,
        actorId,
        actorRole
      }, `[Request Lifecycle] ${request.method} ${request.routeOptions.url || 'unmatched'} -> ${reply.statusCode} (${durationMs}ms)`);
    }
  });

  // 2. CORS Plugin with Strict Origin Validation
  app.register(cors, {
    delegator: (request, callback) => {
      const origin = request.headers.origin;
      const allowed = config.cors?.origin || [];
      const sameOrigin = origin === `${request.protocol}://${request.host}`;
      callback(null, { origin: Boolean(origin) && (sameOrigin || allowed.includes(origin) || allowed.includes('*')) });
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  });

  // 3. Cookie Plugin
  app.register(cookie, {
    secret: config.session.cookieSecret,
    parseOptions: {}
  });

  // Support empty body or missing content-type on JSON and generic POST requests
  app.addContentTypeParser('application/json', { parseAs: 'string' }, function (req, body, done) {
    if (!body || body.trim() === '') {
      done(null, {});
    } else {
      try {
        done(null, JSON.parse(body));
      } catch (err) {
        err.statusCode = 400;
        done(err, undefined);
      }
    }
  });

  // 4. Global Authentication Pre-Handler
  app.addHook('preHandler', async (req, reply) => {
    // Only explicitly public static GET/HEAD requests are session-independent.
    if (!browse.publicFile(req) && !identity.isInfo(req)) return authenticate(req, reply);
  });
  if (config.prelaunch) app.addHook('preHandler', require('./prelaunch').restrict);

  // 5. Centralized Error Handler
  app.setErrorHandler(errorHandler);

  // 6. Register Routes
  app.register(healthRoutes);
  app.register(authRoutes);
  app.register(productRoutes);
  app.register(taxonomyRoutes);
  app.register(pricingRoutes);
  app.register(adminRoutes);
  app.register(require('./routes/adminWorkspace'));
  app.register(require('./routes/demoExamReports'));
  app.register(require('./routes/businessContent'));
  app.register(require('./routes/productReviews'));
  app.register(cartRoutes);
  app.register(checkoutRoutes);
  app.register(orderRoutes);
  app.register(paymentRoutes);
  app.register(prescriptionRoutes);
  app.register(optometristRoutes);
  app.register(fulfillmentRoutes);
  app.register(inventoryRoutes);
  app.register(appointmentRoutes);
  app.register(webhookRoutes);
  app.register(storageRoutes);
  app.register(notificationRoutes);
  app.register(require('./routes/googleHub'));
  app.register(require('./services/analytics').routes);
  app.register(require('./routes/analyticsPurchase'));

  // 7. Static Asset Serving (Frontend Unified Same-Origin Deployment)
  const projectRoot = path.resolve(__dirname, '../../');
  const assetsDir = path.join(projectRoot, 'assets');
  const stitchDir = path.join(projectRoot, 'Stitch');
  const adminDir = path.join(projectRoot, 'admin');

  if (fs.existsSync(assetsDir)) {
    app.register(fastifyStatic, {
      root: assetsDir,
      prefix: '/assets/',
      decorateReply: true
    });
  }

  if (fs.existsSync(stitchDir)) {
    app.register(fastifyStatic, {
      root: stitchDir,
      prefix: '/Stitch/',
      // Exclude inherited clinical/insurance/tax mockups outside demo mode.
      allowedPath: pathname => config.isDemo
        || !/eyekart_(?:clinical_examination_report|corporate_optical_insurance_claim|claim_approved_electronic|kra_etr_tax_invoice)/.test(pathname),
      decorateReply: false
    });
  }

  // Serve PR #114 admin/catalog.html under /admin/* while /admin and /admin/ serve the enterprise console
  if (fs.existsSync(adminDir)) {
    app.register(fastifyStatic, {
      root: adminDir,
      prefix: '/admin/',
      index: false,
      decorateReply: false
    });
  }

  // Alias /Stitch/assets/ -> /assets/ to match legacy relative panel paths
  if (fs.existsSync(assetsDir)) {
    app.register(fastifyStatic, {
      root: assetsDir,
      prefix: '/Stitch/assets/',
      decorateReply: false
    });
  }

  if (!config.prelaunch || browse.enabled) identity.register(app);

  // Root & Homepage Routes (preserve URL query/hash directly by serving 200 at / and /index.html)
  const homepagePanelRelPath = 'stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html';
  const homepageFullPath = path.join(stitchDir, homepagePanelRelPath);

  const serveRootHomepage = async (req, reply) => {
    if (config.prelaunch) return reply.header('Cache-Control','no-store').sendFile('prelaunch.html', __dirname);
    if (fs.existsSync(homepageFullPath)) {
      if (config.mode === 'live') {
        const html = await fs.promises.readFile(homepageFullPath, 'utf8');
        return reply.type('text/html; charset=utf-8').send(identity.decorate(html,true));
      }
      return reply.sendFile(homepagePanelRelPath, stitchDir);
    }
    const rootIndex = path.join(projectRoot, 'index.html');
    if (fs.existsSync(rootIndex)) {
      return reply.sendFile('index.html', projectRoot);
    }
    return reply.status(200).send({ message: 'Spexlens API Ready' });
  };

  app.get('/', serveRootHomepage);
  app.get('/index.html', serveRootHomepage);

  const serveAdminConsole = async (request, reply) => {
    return reply.sendFile('admin.html', path.join(assetsDir, 'admin'));
  };
  app.get('/admin', serveAdminConsole);
  app.get('/admin/', serveAdminConsole);

  const faviconPath = path.join(projectRoot, 'favicon.ico');
  app.get('/favicon.ico', async (req, reply) => {
    if (fs.existsSync(faviconPath)) {
      return reply.sendFile('favicon.ico', projectRoot);
    }
    return reply.status(204).send();
  });

  const siteOrigin = process.env.PUBLIC_SITE_ORIGIN;
  if (siteOrigin) {
    const parsedOrigin = new URL(siteOrigin);
    if (parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== siteOrigin) {
      throw new Error('PUBLIC_SITE_ORIGIN must be an HTTPS origin without a trailing slash.');
    }
  }

  // Allowlist root resources; the showcase must not become indexable
  // simply because EYEKART_MODE is live.
  app.get('/robots.txt', async (request, reply) => {
    if (search.publicHost(request)) return reply.type('text/plain; charset=utf-8').send(search.robots);
    return reply.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n');
  });

  app.get('/sitemap.xml', async (request, reply) => {
    if (search.publicHost(request)) return reply.type('application/xml').send(search.sitemap);
    // Do not expose the old static list of demo and operational panels.
    return reply.type('application/xml').send('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>');
  });

  app.get('/sw.js', async (request, reply) => {
    if (config.prelaunch) return reply.header('Cache-Control','no-store').type('application/javascript').send(
      `self.oninstall=()=>self.skipWaiting();
       self.onactivate=e=>e.waitUntil((async()=>{
         await self.clients.claim();
         try {
           for(const name of await caches.keys()) if(name.startsWith('eyekart-')) await caches.delete(name);
         } finally { await self.registration.unregister(); }
       })());`);
    return reply.header('Cache-Control', 'no-cache')
      .type('application/javascript').sendFile('sw.js', projectRoot);
  });

  const missingPage = 'stitch_eyekart_optical_commerce_platform/eyekart_page_not_found/code.html';
  app.get('/Stitch/' + missingPage, async (request, reply) => reply.code(404).sendFile(missingPage, stitchDir));

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split('?')[0];
    const acceptsHtml = request.headers.accept?.includes('text/html') || request.headers.accept === undefined;
    if (['GET', 'HEAD'].includes(request.method) && acceptsHtml
      && !/^\/(?:api|assets)(?:\/|$)/.test(pathname)
      && (!/\.[a-z\d]+$/i.test(pathname) || pathname.endsWith('.html'))) {
      return reply.code(404).sendFile(missingPage, stitchDir);
    }
    return reply.code(404).send({ error: 'Not Found' });
  });

  const notifications = require('./services/notification/notificationService');
  if (config.isDemo && !config.isTest) {
    let timer;
    let processing = false;
    app.addHook('onListen', async () => {
      const processDueNotifications = async () => {
        if (processing) return;
        processing = true;
        try {
          await notifications.processOutbox();
        } catch (error) {
          app.log.warn({ code: error.code }, 'Demo notification sweep failed');
        } finally {
          processing = false;
        }
      };
      timer = setInterval(processDueNotifications, 30000);
      timer.unref();
      void processDueNotifications();
    });
    app.addHook('preClose', async () => clearInterval(timer));
  }
  app.addHook('onClose', () => notifications.waitForOutbox());

  return app;
}

module.exports = { buildApp };
