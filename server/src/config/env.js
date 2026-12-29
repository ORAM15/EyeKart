/**
 * Environment Configuration Loader & Validator
 * Conforms to Spexlens Phase 6.1 Backend Specification & Phase 2A Persistence Architecture
 */
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// Load .env from workspace root BEFORE loading businessAuthority so
// PUBLIC_* environment overrides take effect deterministically.
dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const BUSINESS_AUTHORITY = require('./businessAuthority');

const isTest = process.env.NODE_ENV === 'test';
const isProd = process.env.NODE_ENV === 'production';
const mode = process.env.EYEKART_MODE || 'live';

function databaseUrl(value) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) throw new Error();
    // Keep DB_SSL and DB_SSL_CA authoritative over pg's connection string parser.
    for (const key of ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat', 'sslnegotiation']) {
      parsed.searchParams.delete(key);
    }
    return parsed;
  } catch {
    throw new Error('[Database Fatal] Database URL must be a valid PostgreSQL URL.');
  }
}

const dbUrl = databaseUrl(
  isTest
    ? (process.env.TEST_DATABASE_URL || (process.env.GO04_TEST_DATABASE_URL ? process.env.DATABASE_URL : null))
    : (process.env.DATABASE_URL || process.env.DB_URL)
);
const loopback = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const DEV_SESSION_SECRET = 'dev_session_secret_32_characters_minimum!';
const DEV_COOKIE_SECRET = 'dev_cookie_secret_32_characters_minimum!';

/**
 * Resolves database SSL configuration safely.
 * In development, defaults to false (no SSL for local postgres).
 * In production, when SSL is enabled, enforces strict certificate verification by default
 * and loads custom CA certificates from DB_SSL_CA or DB_SSL_CA_PATH.
 */
function resolveDbSsl(prodMode = isProd) {
  const sslRaw = (process.env.DB_SSL || '').trim().toLowerCase();
  const isEnabled = ['true', 'require', 'verify-full', 'verify-ca', '1'].includes(sslRaw);

  // Explicit bypass flag (must be explicitly and loudly named as insecure)
  const explicitInsecureBypass =
    process.env.DB_SSL_INSECURE_SKIP_VERIFY === 'true' ||
    process.env.DB_SSL_ALLOW_INSECURE === 'true' ||
    process.env.DB_SSL_REJECT_UNAUTHORIZED === 'false';

  if (prodMode && (explicitInsecureBypass || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')) {
    throw new Error('[Database Fatal] Production requires strict database TLS certificate verification.');
  }
  if (!isEnabled) return false;

  // In production, certificate verification is strictly enforced by default
  const rejectUnauthorized = !explicitInsecureBypass;

  const sslOpts = {
    rejectUnauthorized
  };

  // Support CA certificate from env var or mounted path
  if (process.env.DB_SSL_CA && process.env.DB_SSL_CA.trim()) {
    sslOpts.ca = process.env.DB_SSL_CA.trim();
  } else if (process.env.DB_SSL_CA_PATH && process.env.DB_SSL_CA_PATH.trim()) {
    try {
      sslOpts.ca = fs.readFileSync(process.env.DB_SSL_CA_PATH.trim(), 'utf8');
    } catch {
      const sslErr = new Error('[Database Fatal] Could not read the configured DB_SSL_CA_PATH.');
      sslErr.code = 'DB_SSL_CA_READ_ERROR';
      throw sslErr;
    }
  }

  if (explicitInsecureBypass) {
    console.warn('[DB Security Warning] Database SSL certificate verification is explicitly bypassed (rejectUnauthorized: false). NEVER use this in production with real patient data!');
  }

  return sslOpts;
}

/**
 * Validates configuration for production readiness.
 * Throws a fatal Error if required secrets, database, or storage parameters are missing or insecure in production.
 */
function validateConfig(cfg) {
  const targetConfig = cfg || config;
  if (!['demo', 'live'].includes(targetConfig.mode)) {
    throw new Error('[Configuration Fatal] EYEKART_MODE must be demo or live.');
  }
  if (targetConfig.prelaunch && (targetConfig.isDemo || targetConfig.clinical?.liveIntakeEnabled ||
      targetConfig.integrations.mpesa.environment !== 'DISABLED' ||
      (process.env.GOOGLE_MODE || 'disabled') !== 'disabled')) {
    throw new Error('Prelaunch requires live data with payments, clinical intake and Google disabled.');
  }
  const mpesaEnvironment = targetConfig.integrations.mpesa.environment;
  if (!['DISABLED', 'SANDBOX', 'LIVE'].includes(mpesaEnvironment)) {
    throw new Error('[Configuration Fatal] MPESA_ENVIRONMENT must be DISABLED, SANDBOX, or LIVE.');
  }
  if (targetConfig.isDemo) {
    const url = targetConfig.db.connectionString ? new URL(targetConfig.db.connectionString) : null;
    const hostname = url ? url.hostname : targetConfig.db.host;
    const actualName = url ? decodeURIComponent(url.pathname.slice(1)) : targetConfig.db.database;
    const allowedDatabase = /^eyekart_(?:demo|test|go07_(?:test|upgrade_test|preview|demo))(?:_[a-z0-9]+)*$/.test(actualName);
    if (!loopback.has(hostname) || url?.search || !allowedDatabase) {
      throw new Error('[Database Fatal] Demo mode requires a loopback PostgreSQL database named eyekart_demo, eyekart_test, or eyekart_go07_* (optional suffix).');
    }
    if (mpesaEnvironment !== 'DISABLED' || !['LOCAL', 'DISABLED'].includes(targetConfig.integrations.storage.provider)
      || ['notifications', 'courier', 'tax'].some(key => targetConfig.integrations[key].provider !== 'TEST')) {
      throw new Error('[Configuration Fatal] Demo mode requires simulated providers and local or disabled storage.');
    }
  }
  const storage = targetConfig.integrations?.storage;
  const storageProvider = (storage?.provider || '').toUpperCase();
  const liveIntake = targetConfig.mode === 'live' && targetConfig.clinical?.liveIntakeEnabled;
  if ((!targetConfig.isDemo || targetConfig.isProd) && storageProvider === 'LOCAL') {
    throw new Error('[Storage Fatal] LocalStorageProvider is available only in development demo mode.');
  }
  if (liveIntake && storageProvider !== 'S3') {
    throw new Error('[Storage Fatal] Live clinical intake requires configured private S3 storage.');
  }
  if (storageProvider === 'S3' && (targetConfig.isProd || liveIntake)) {
    const s3 = storage.s3;
    if (!s3?.bucket?.trim() || !s3?.region?.trim() || !s3?.accessKeyId?.trim() || !s3?.secretAccessKey?.trim()) {
      throw new Error('[Storage Fatal] S3 storage requires S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.');
    }
  }
  if (targetConfig.isProd) {
    // 1. Session & Cookie secrets
    const sessionSecret = targetConfig.session?.secret;
    if (!sessionSecret || typeof sessionSecret !== 'string' || !sessionSecret.trim()) {
      throw new Error('[Security Fatal] SESSION_SECRET must be defined when running in production mode.');
    }
    if (sessionSecret === DEV_SESSION_SECRET || sessionSecret.includes('dev_session_secret')) {
      throw new Error('[Security Fatal] SESSION_SECRET cannot use insecure development default in production mode.');
    }
    if (sessionSecret.trim().length < 32) {
      throw new Error(`[Security Fatal] SESSION_SECRET must be at least 32 characters in production (got ${sessionSecret.trim().length}).`);
    }

    const cookieSecret = targetConfig.session?.cookieSecret;
    if (!cookieSecret || typeof cookieSecret !== 'string' || !cookieSecret.trim()) {
      throw new Error('[Security Fatal] COOKIE_SECRET must be defined when running in production mode.');
    }
    if (cookieSecret === DEV_COOKIE_SECRET || cookieSecret.includes('dev_cookie_secret')) {
      throw new Error('[Security Fatal] COOKIE_SECRET cannot use insecure development default in production mode.');
    }
    if (cookieSecret.trim().length < 32) {
      throw new Error(`[Security Fatal] COOKIE_SECRET must be at least 32 characters in production (got ${cookieSecret.trim().length}).`);
    }

    // 2. Database configuration
    const hasConnString = Boolean(targetConfig.db?.connectionString && targetConfig.db.connectionString.trim());
    const hasExplicitFields = Boolean(targetConfig.db?.host && targetConfig.db?.database && targetConfig.db?.user);
    if (!hasConnString && !hasExplicitFields) {
      throw new Error('[Database Fatal] Production database configuration required: specify DATABASE_URL or DB_HOST, DB_NAME, DB_USER.');
    }

    // Database SSL check in production
    if (!targetConfig.db?.ssl) {
      throw new Error('[Database Fatal] Production requires encrypted database connections: set DB_SSL=true (or require/verify-full/verify-ca).');
    }
    if (targetConfig.db.ssl.rejectUnauthorized !== true) {
      throw new Error('[Database Fatal] Production database TLS must verify the server certificate.');
    }

    // 3. CORS configuration
    const origins = targetConfig.cors?.origin;
    if (!origins || !Array.isArray(origins) || origins.length === 0 || origins.every(o => !o || !o.trim())) {
      throw new Error('[Security Fatal] CORS_ORIGIN must be explicitly configured in production mode.');
    }
    if (origins.some(o => o.trim() === '*')) {
      throw new Error("[Security Fatal] CORS_ORIGIN cannot contain '*' in production mode. Specify authentic production origins (e.g. https://spexlens.com).");
    }
    const hasLocalhost = origins.some(o => o.includes('localhost') || o.includes('127.0.0.1'));
    const allowLocalCorsInProd = process.env.ALLOW_LOCAL_CORS_IN_PROD === 'true';
    if (hasLocalhost && !allowLocalCorsInProd) {
      throw new Error('[Security Fatal] CORS_ORIGIN cannot contain localhost/127.0.0.1 in production mode. Specify authentic production origins (e.g. https://spexlens.com).');
    }

    // 4. M-PESA webhook authentication (fail closed, with a choice).
    const mpesa = targetConfig.integrations?.mpesa || {};
    const webhookSecret = mpesa.webhookSecret;
    const hasWebhookSecret = Boolean(webhookSecret && typeof webhookSecret === 'string' && webhookSecret.trim());
    const darajaEnv = (mpesa.environment || '').toUpperCase();
    const darajaConfigured = darajaEnv !== 'DISABLED'
      && Boolean(mpesa.consumerKey && mpesa.consumerKey.trim())
      && Boolean(mpesa.consumerSecret && mpesa.consumerSecret.trim())
      && Boolean(mpesa.passkey && mpesa.passkey.trim());
    if (darajaEnv !== 'DISABLED' && !darajaConfigured) {
      throw new Error('[Security Fatal] Enabled Daraja requires MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET and MPESA_PASSKEY.');
    }
    if (darajaConfigured && !hasWebhookSecret) {
      console.warn('[Security Warning] MPESA_WEBHOOK_SECRET is not set; production M-PESA callbacks will be verified against Safaricom via the Daraja STK query API before any payment is marked paid.');
    }
  }
  return true;
}

const serverPort = parseInt(process.env.PORT || '3001', 10);
const serverHost = process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1');

const config = {
  env: process.env.NODE_ENV || 'development',
  isTest,
  isProd,
  prelaunch: process.env.PRELAUNCH === 'true',
  mode,
  isDemo: mode === 'demo',
  clinical: { liveIntakeEnabled: process.env.LIVE_CLINICAL_INTAKE_ENABLED === 'true' },
  port: serverPort,
  host: serverHost,
  server: {
    port: serverPort,
    host: serverHost,
    // Configure a trusted ingress hop count or an address range for deployments behind a proxy.
    trustProxy: (function() {
      const tp = (process.env.TRUST_PROXY || '').trim().toLowerCase();
      if (tp === 'true') return true;
      if (/^[1-9]\d*$/.test(tp)) return Number(tp);
      if (tp === 'false' || tp === '0') return false;
      if (tp) return tp;
      return false;
    })(),
    shutdownTimeoutMs: parseInt(process.env.SHUTDOWN_TIMEOUT_MS || '10000', 10)
  },
  rateLimit: {
    maxRequests: parseInt(process.env.AUTH_RATE_LIMIT_MAX || (isProd ? '5' : '100'), 10),
    windowMs: parseInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS || '60000', 10)
  },
  db: {
    connectionString: dbUrl?.toString() || null,
    host: isTest ? (process.env.TEST_DB_HOST || '127.0.0.1') : (process.env.DB_HOST || '127.0.0.1'),
    port: parseInt((isTest ? process.env.TEST_DB_PORT : process.env.DB_PORT) || '5432', 10),
    user: (isTest ? process.env.TEST_DB_USER : process.env.DB_USER) || 'postgres',
    password: (isTest ? process.env.TEST_DB_PASSWORD : process.env.DB_PASSWORD) || '',
    database: isTest ? (process.env.TEST_DB_NAME || 'eyekart_test') : (process.env.DB_NAME || (mode === 'demo' ? 'eyekart_demo' : 'eyekart_dev')),
    ssl: resolveDbSsl(isProd),
    max: parseInt(process.env.DB_POOL_MAX || '20', 10),
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT_MS || '30000', 10),
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS || '5000', 10)
  },
  session: {
    secret: process.env.SESSION_SECRET || DEV_SESSION_SECRET,
    cookieSecret: process.env.COOKIE_SECRET || DEV_COOKIE_SECRET,
    ttlHours: parseInt(process.env.SESSION_TTL_HOURS || '24', 10)
  },
  cors: {
    origin: Array.from(new Set([
      ...(process.env.CORS_ORIGIN || 'http://127.0.0.1:3000,http://localhost:3000').split(',').map(s => s.trim()).filter(Boolean),
      ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, '')] : [])
    ]))
  },
  integrations: {
    mpesa: {
      environment: (process.env.MPESA_ENVIRONMENT || 'DISABLED').toUpperCase(),
      consumerKey: process.env.MPESA_CONSUMER_KEY || '',
      consumerSecret: process.env.MPESA_CONSUMER_SECRET || '',
      passkey: process.env.MPESA_PASSKEY || '',
      shortCode: process.env.MPESA_SHORTCODE || '174379',
      callbackUrl: process.env.MPESA_CALLBACK_URL || 'http://localhost:3001/api/webhooks/mpesa',
      webhookSecret: process.env.MPESA_WEBHOOK_SECRET || ''
    },
    storage: {
      provider: (process.env.STORAGE_PROVIDER || (isProd ? 'S3' : mode === 'demo' ? 'LOCAL' : 'DISABLED')).toUpperCase(),
      uploadDir: process.env.STORAGE_UPLOAD_DIR || path.resolve(__dirname, '../../../uploads'),
      s3: {
        bucket: process.env.S3_BUCKET || '',
        region: process.env.S3_REGION || 'af-south-1',
        accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
        endpoint: process.env.S3_ENDPOINT || '',
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
        presignedExpirySeconds: parseInt(process.env.S3_PRESIGNED_EXPIRY_SECONDS || '900', 10)
      }
    },
    notifications: {
      provider: process.env.NOTIFICATION_PROVIDER || 'TEST',
      smsSenderId: process.env.SMS_SENDER_ID || BUSINESS_AUTHORITY.customerFacing.smsSenderId
    },
    brand: {
      tradingName: BUSINESS_AUTHORITY.customerFacing.tradingName,
      atelierName: BUSINESS_AUTHORITY.customerFacing.atelierName,
      contactEmail: BUSINESS_AUTHORITY.customerFacing.contactEmail,
      domain: BUSINESS_AUTHORITY.customerFacing.domain,
      website: BUSINESS_AUTHORITY.customerFacing.website,
      legalEntityName: BUSINESS_AUTHORITY.legal.legalEntityName
    },
    courier: {
      provider: process.env.COURIER_PROVIDER || 'TEST'
    },
    tax: {
      provider: process.env.TAX_PROVIDER || 'TEST'
    }
  }
};

// Fail fast on startup in production if secrets are invalid or absent
validateConfig(config);

config.validateConfig = validateConfig;
config.resolveDbSsl = resolveDbSsl;
config.DEV_SESSION_SECRET = DEV_SESSION_SECRET;
config.DEV_COOKIE_SECRET = DEV_COOKIE_SECRET;

module.exports = config;
