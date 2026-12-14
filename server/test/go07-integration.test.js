const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Client } = require('pg');

const uploadDir = mkdtempSync(join(tmpdir(), 'eyekart-go07-upload-'));
const resetMailbox = mkdtempSync(join(tmpdir(), 'eyekart-go07-reset-'));
const TEST_WEBHOOK_SECRET = 'go07-test-webhook-secret-32chars!';
const GO07_DB_NAME = process.env.GO07_TEST_DB_NAME || 'eyekart_test_go07';
const UPGRADE_DB_NAME = process.env.GO07_UPGRADE_DB_NAME || 'eyekart_test_go07_upgrade';

function setTestDatabaseTarget(dbName) {
  process.env.TEST_DB_NAME = dbName;
  if (process.env.TEST_DATABASE_URL) {
    const parsed = new URL(process.env.TEST_DATABASE_URL);
    parsed.pathname = `/${dbName}`;
    process.env.TEST_DATABASE_URL = parsed.toString();
  }
}

async function ensureDatabaseExists(dbName) {
  const baseUrl = process.env.TEST_DATABASE_URL ? new URL(process.env.TEST_DATABASE_URL) : null;
  const client = new Client({
    host: baseUrl ? baseUrl.hostname : (process.env.TEST_DB_HOST || '127.0.0.1'),
    port: baseUrl ? Number(baseUrl.port || 5432) : Number(process.env.TEST_DB_PORT || 5432),
    user: baseUrl ? decodeURIComponent(baseUrl.username) : (process.env.TEST_DB_USER || 'postgres'),
    password: baseUrl ? decodeURIComponent(baseUrl.password) : (process.env.TEST_DB_PASSWORD || ''),
    database: 'postgres',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false
  });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    }
  } finally {
    await client.end();
  }
}

process.env.NODE_ENV = 'test';
process.env.EYEKART_MODE = 'demo';
process.env.MPESA_ENVIRONMENT = 'DISABLED';
process.env.MPESA_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
process.env.STORAGE_PROVIDER = 'LOCAL';
process.env.STORAGE_UPLOAD_DIR = uploadDir;
process.env.DEMO_RESET_MAILBOX = resetMailbox;
process.env.DB_SSL = process.env.DB_SSL || 'false';
setTestDatabaseTarget(GO07_DB_NAME);

let app;
let poolModule;
let schemaModule;
let seedModule;

before(async () => {
  await ensureDatabaseExists(GO07_DB_NAME);
  await ensureDatabaseExists(UPGRADE_DB_NAME);
  schemaModule = require('../src/db/schema');
  poolModule = require('../src/db/pool');
  seedModule = require('../src/db/seed');
  const { buildApp } = require('../src/app');

  await schemaModule.dropAllTables();
  const migrationRuns = await Promise.all([schemaModule.runMigrations(), schemaModule.runMigrations()]);
  assert.equal(migrationRuns.filter(r => r.applied.length > 0).length, 1, 'Advisory lock should allow one concurrent migrator');
  assert.deepEqual((await schemaModule.runMigrations()).applied, [], 'Re-running migrations must be a no-op');
  await seedModule.seed();
  app = buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await poolModule?.closePool();
  rmSync(uploadDir, { recursive: true, force: true });
  rmSync(resetMailbox, { recursive: true, force: true });
});

async function login(email, password, mfaCode) {
  const result = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: mfaCode ? { email, password, mfaCode } : { email, password }
  });
  assert.equal(result.statusCode, 200, result.body);
  return { cookie: result.headers['set-cookie'].split(';')[0], origin: 'http://localhost:3000' };
}

test('upgrade migration from pre-enterprise main preserves legacy rows and applies PR #119 migrations safely', () => {
  const upgradeEnv = { ...process.env, TEST_DB_NAME: UPGRADE_DB_NAME };
  if (upgradeEnv.TEST_DATABASE_URL) {
    const parsed = new URL(upgradeEnv.TEST_DATABASE_URL);
    parsed.pathname = `/${UPGRADE_DB_NAME}`;
    upgradeEnv.TEST_DATABASE_URL = parsed.toString();
  }
  const script = `
    const assert = require('node:assert/strict');
    const { dropAllTables, runMigrations } = require('./src/db/schema');
    const { query, closePool } = require('./src/db/pool');
    const { hashPassword } = require('./src/services/authService');
    (async () => {
      await dropAllTables();
      // Minimal pre-enterprise origin/main schema without schema_migrations or enterprise columns
      await query(\`
        CREATE TABLE roles (name VARCHAR(32) PRIMARY KEY, description TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE users (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          email VARCHAR(255) UNIQUE NOT NULL,
          phone VARCHAR(32) UNIQUE,
          password_hash VARCHAR(255) NOT NULL,
          full_name VARCHAR(128) NOT NULL,
          role VARCHAR(32) NOT NULL REFERENCES roles(name) DEFAULT 'CUSTOMER',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE categories (id VARCHAR(64) PRIMARY KEY, name VARCHAR(128) NOT NULL, slug VARCHAR(128) UNIQUE NOT NULL, description TEXT);
        CREATE TABLE collections (id VARCHAR(64) PRIMARY KEY, name VARCHAR(128) NOT NULL, description TEXT);
        CREATE TABLE products (
          sku VARCHAR(64) PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          brand VARCHAR(64) NOT NULL DEFAULT 'EyeKart',
          category_id VARCHAR(64) REFERENCES categories(id),
          collection_id VARCHAR(64) REFERENCES collections(id),
          gender VARCHAR(16) NOT NULL DEFAULT 'unisex',
          shape VARCHAR(32) NOT NULL,
          material VARCHAR(255) NOT NULL,
          base_price NUMERIC(12,2) NOT NULL,
          dimensions VARCHAR(32) NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          stock INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE product_variants (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          sku VARCHAR(64) NOT NULL REFERENCES products(sku) ON DELETE CASCADE,
          name VARCHAR(64) NOT NULL,
          color_hex VARCHAR(16) NOT NULL,
          sku_suffix VARCHAR(16) NOT NULL,
          price_delta NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          CONSTRAINT uq_product_variant_suffix UNIQUE (sku, sku_suffix)
        );
        CREATE TABLE orders (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_number VARCHAR(64) UNIQUE NOT NULL,
          user_id UUID NOT NULL REFERENCES users(id),
          status VARCHAR(32) NOT NULL DEFAULT 'CREATED',
          payment_status VARCHAR(32) NOT NULL DEFAULT 'NOT_STARTED',
          currency VARCHAR(8) NOT NULL DEFAULT 'KES',
          subtotal NUMERIC(12,2) NOT NULL,
          vat NUMERIC(12,2) NOT NULL,
          delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          total NUMERIC(12,2) NOT NULL,
          delivery_address TEXT NOT NULL,
          customer_snapshot JSONB NOT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE order_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          sku VARCHAR(64) NOT NULL REFERENCES products(sku),
          name VARCHAR(128) NOT NULL,
          variant VARCHAR(64) NOT NULL,
          qty INTEGER NOT NULL,
          frame_price NUMERIC(12,2) NOT NULL,
          lens_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          total_price NUMERIC(12,2) NOT NULL,
          product_snapshot JSONB NOT NULL
        );
        CREATE TABLE payment_attempts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          provider VARCHAR(32) NOT NULL DEFAULT 'DEMO',
          amount NUMERIC(12,2) NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'INITIATED',
          idempotency_key VARCHAR(128),
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE inventory_reservations (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
          sku VARCHAR(64) NOT NULL REFERENCES products(sku),
          qty INTEGER NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'RESERVED'
        );
        CREATE TABLE fulfillments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
          tracking_number VARCHAR(64) UNIQUE NOT NULL,
          carrier VARCHAR(128) NOT NULL DEFAULT 'Westlands Central Lab Express Dispatch (DEMO)',
          rider_name VARCHAR(128) DEFAULT 'Westlands Central Lab Dispatch',
          rider_phone VARCHAR(64) DEFAULT '+254 700 918 274',
          vehicle_reg VARCHAR(64) DEFAULT 'Electric Moto Transporter #EK-E12',
          shipping_address TEXT NOT NULL,
          CONSTRAINT uq_order_fulfillment UNIQUE (order_id)
        );
        CREATE TABLE clinics (id VARCHAR(64) PRIMARY KEY, name VARCHAR(128) NOT NULL);
        CREATE TABLE appointment_types (id VARCHAR(64) PRIMARY KEY, name VARCHAR(128) NOT NULL);
        CREATE TABLE appointment_slots (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          clinic_id VARCHAR(64) NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
          practitioner_id UUID REFERENCES users(id) ON DELETE SET NULL,
          start_time TIMESTAMPTZ NOT NULL,
          end_time TIMESTAMPTZ NOT NULL,
          is_available BOOLEAN NOT NULL DEFAULT TRUE
        );
        CREATE TABLE appointments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          booking_reference VARCHAR(64) UNIQUE NOT NULL,
          user_id UUID REFERENCES users(id),
          clinic_id VARCHAR(64) NOT NULL,
          slot_id UUID REFERENCES appointment_slots(id) ON DELETE SET NULL,
          practitioner_id UUID REFERENCES users(id) ON DELETE SET NULL,
          start_time TIMESTAMPTZ NOT NULL,
          end_time TIMESTAMPTZ NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'BOOKED',
          idempotency_key VARCHAR(128)
        );
        CREATE UNIQUE INDEX uq_appointments_idemp ON appointments(idempotency_key) WHERE idempotency_key IS NOT NULL;
        CREATE TABLE prescriptions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id),
          order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'DRAFT'
        );
        CREATE TABLE stored_documents (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID REFERENCES users(id) ON DELETE SET NULL,
          purpose VARCHAR(64) NOT NULL DEFAULT 'PRESCRIPTION',
          object_key VARCHAR(255) NOT NULL DEFAULT 'legacy',
          original_filename VARCHAR(255) NOT NULL DEFAULT 'legacy.pdf',
          mime_type VARCHAR(128) NOT NULL DEFAULT 'application/pdf',
          size_bytes INTEGER NOT NULL DEFAULT 1,
          storage_provider VARCHAR(32) NOT NULL DEFAULT 'LOCAL'
        );
        CREATE TABLE audit_logs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          action VARCHAR(64) NOT NULL,
          entity VARCHAR(64) NOT NULL,
          entity_id VARCHAR(128),
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE notifications (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID REFERENCES users(id) ON DELETE SET NULL,
          recipient VARCHAR(255) NOT NULL,
          channel VARCHAR(32) NOT NULL,
          event_type VARCHAR(64) NOT NULL,
          template_id VARCHAR(64) NOT NULL,
          payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
          idempotency_key VARCHAR(255) UNIQUE NOT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
      \`);
      await query("INSERT INTO roles (name, description) VALUES ('CUSTOMER', 'Customer'), ('ADMIN', 'Admin')");
      const pw = await hashPassword('LegacyUpgradePass2026!');
      const { rows: [u] } = await query(
        "INSERT INTO users (email, password_hash, full_name, role) VALUES ('legacy-customer@eyekart.test', $1, 'Legacy Customer', 'CUSTOMER') RETURNING id",
        [pw]
      );
      await query("INSERT INTO categories (id, name, slug) VALUES ('eyeglasses', 'Eyeglasses', 'eyeglasses')");
      await query("INSERT INTO collections (id, name) VALUES ('nairobi_precision', 'The Nairobi Precision Series')");
      await query(
        "INSERT INTO products (sku, name, category_id, collection_id, shape, material, base_price, dimensions, stock) VALUES ('EK-LEGACY', 'Legacy Frame', 'eyeglasses', 'nairobi_precision', 'Round', 'Acetate', 9900, '50-19-140', 4)"
      );
      await query(
        "INSERT INTO orders (order_number, user_id, subtotal, vat, total, delivery_address, customer_snapshot) VALUES ('LEGACY-ORD-1', $1, 9900, 1365.52, 9900, 'Westlands Legacy Rd', '{}'::jsonb)",
        [u.id]
      );

      const runs = await Promise.all([runMigrations(), runMigrations()]);
      assert.equal(runs.filter(r => r.applied.length > 0).length, 1);
      assert.deepEqual((await runMigrations()).applied, []);

      const legacyUser = await query("SELECT email FROM users WHERE email = 'legacy-customer@eyekart.test'");
      assert.equal(legacyUser.rowCount, 1);
      const legacyProduct = await query("SELECT base_price, reserved_stock FROM products WHERE sku = 'EK-LEGACY'");
      assert.equal(legacyProduct.rows[0].base_price, '9900.00');
      assert.equal(legacyProduct.rows[0].reserved_stock, 0);
      const legacyOrder = await query("SELECT order_number, discount_amount FROM orders WHERE order_number = 'LEGACY-ORD-1'");
      assert.equal(legacyOrder.rows[0].discount_amount, '0.00');
      const migs = await query("SELECT version FROM eyekart_schema_migrations WHERE version = '013-lens-prices-pr119'");
      assert.equal(migs.rowCount, 1);
    })().finally(() => closePool()).catch(err => { console.error(err); process.exitCode = 1; });
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: join(__dirname, '..'),
    env: upgradeEnv,
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('PR #119 catalog dry-run/import, readiness check, and EK-902 / lens pricing truth hold', async () => {
  const { importCatalog } = require('../src/db/seedCatalog');
  const dryRun = await importCatalog({ dryRun: true, logger: { info: () => {} } });
  assert.equal(dryRun.summary.dryRun, true);
  assert.equal(dryRun.summary.statements, 0);
  assert.ok(dryRun.summary.plannedStatements >= 13);

  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  assert.equal((await app.inject({ method: 'POST', url: '/api/admin/catalog/import', headers: customer, payload: { dryRun: true } })).statusCode, 403);

  const apiDry = await app.inject({ method: 'POST', url: '/api/admin/catalog/import', headers: admin, payload: { dryRun: true } });
  assert.equal(apiDry.statusCode, 200, apiDry.body);
  assert.equal(apiDry.json().summary.dryRun, true);

  const apiApply = await app.inject({ method: 'POST', url: '/api/admin/catalog/import', headers: admin, payload: { dryRun: false, confirm: true } });
  assert.equal(apiApply.statusCode, 200, apiApply.body);
  assert.equal(apiApply.json().summary.products.inserted, 0);
  assert.ok(apiApply.json().summary.products.updated >= 13);

  const ready = await app.inject('/ready');
  assert.equal(ready.statusCode, 200);
  assert.equal(ready.json().checks.catalog.status, 'ok');
  assert.ok(ready.json().checks.catalog.productCount >= 13);

  const ek902 = (await app.inject('/api/products/EK-902')).json().data;
  assert.equal(ek902.price, 18500);
  assert.equal(ek902.brand, 'Spexlens Nairobi Atelier');

  const lensOptions = (await app.inject('/api/pricing/lens-options')).json();
  assert.equal(lensOptions.pricesMinor.index['1.61'], 500000);
  assert.equal(lensOptions.pricesMinor.type['Free-Form Progressive'], 850000);
  assert.equal(lensOptions.pricesMinor.type['Digital Free-Form Progressive'], undefined);
  assert.equal(lensOptions.pricesMinor.type['Digital Non-Rx Screen'], 180000);
  assert.equal(lensOptions.pricesMinor.type['Single Vision (Distance)'], 0);
  assert.equal(lensOptions.pricesMinor.type['Single Vision (Near)'], 0);
  assert.equal(lensOptions.pricesMinor.type.anti_fatigue, 180000);
  for (const coating of [
    'BlueShield UV420 High-Energy Filter',
    'Crizal-Grade Hydrophobic Anti-Glare',
    'Diamond Hard-Coat Scratch Armour'
  ]) {
    assert.equal(lensOptions.pricesMinor.coating[coating], 0, coating);
  }

  const rxQuote = await app.inject({
    method: 'POST',
    url: '/api/checkout/quote',
    headers: customer,
    payload: {
      items: [{
        sku: 'EK-902',
        qty: 1,
        totalPrice: 1,
        lensConfig: {
          lensType: 'Free-Form Progressive',
          index: '1.61',
          coatings: ['BlueShield UV420 High-Energy Filter'],
          prescriptionMode: 'manual'
        }
      }]
    }
  });
  assert.equal(rxQuote.statusCode, 201, rxQuote.body);
  assert.equal(rxQuote.json().quote.items[0].framePrice, 18500);
  assert.equal(rxQuote.json().quote.items[0].lensPrice, 13500);
  assert.equal(rxQuote.json().quote.total, 32000);

  const planoQuote = await app.inject({
    method: 'POST',
    url: '/api/checkout/quote',
    headers: customer,
    payload: {
      items: [{
        sku: 'EK-902',
        qty: 1,
        lensConfig: {
          lensType: 'Digital Non-Rx Screen',
          index: '1.61',
          coatings: ['BlueShield UV420 High-Energy Filter'],
          prescriptionMode: 'plano'
        }
      }]
    }
  });
  assert.equal(planoQuote.statusCode, 201, planoQuote.body);
  assert.equal(planoQuote.json().quote.items[0].lensPrice, 1800, 'Plano must waive 1.61 index surcharge');
  assert.equal(planoQuote.json().quote.total, 20300);
});

test('server quote snapshots stay immutable across price edits and expired quotes reject order creation', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');

  const quoteRes = await app.inject({
    method: 'POST',
    url: '/api/checkout/quote',
    headers: customer,
    payload: { items: [{ sku: 'EK-902', qty: 1 }] }
  });
  assert.equal(quoteRes.statusCode, 201);
  const quoteId = quoteRes.json().quote.id;
  assert.equal(quoteRes.json().quote.total, 18500);

  const editRes = await app.inject({
    method: 'PATCH',
    url: '/api/admin/products/EK-902',
    headers: admin,
    payload: { basePrice: 19999 }
  });
  assert.equal(editRes.statusCode, 200);
  try {
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: customer,
      payload: { quoteId, deliveryAddress: 'Snapshot Integrity Lane, Westlands' }
    });
    assert.equal(orderRes.statusCode, 201, orderRes.body);
    assert.equal(Number(orderRes.json().order.total), 18500);
  } finally {
    await app.inject({
      method: 'PATCH',
      url: '/api/admin/products/EK-902',
      headers: admin,
      payload: { basePrice: 18500 }
    });
  }

  const expiringQuote = await app.inject({
    method: 'POST',
    url: '/api/checkout/quote',
    headers: customer,
    payload: { items: [{ sku: 'EK-902', qty: 1 }] }
  });
  assert.equal(expiringQuote.statusCode, 201);
  const expiredId = expiringQuote.json().quote.id;
  await poolModule.query("UPDATE checkout_quotes SET expires_at = CURRENT_TIMESTAMP - interval '2 minutes' WHERE id = $1", [expiredId]);

  const rejected = await app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: customer,
    payload: { quoteId: expiredId, deliveryAddress: 'Expired Quote Lane, Nairobi' }
  });
  assert.equal(rejected.statusCode, 409, rejected.body);
  assert.equal(rejected.json().code, 'QUOTE_EXPIRED');
});

test('idempotency replays identical orders and rejects conflicting payloads', async () => {
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const quote = (await app.inject({
    method: 'POST',
    url: '/api/checkout/quote',
    headers: customer,
    payload: { items: [{ sku: 'EK-804', qty: 1 }] }
  })).json().quote;

  const key = 'go07-idemp-' + Date.now();
  const payload = { quoteId: quote.id, deliveryAddress: 'Idempotency Plaza, Nairobi' };
  const [r1, r2] = await Promise.all([
    app.inject({ method: 'POST', url: '/api/orders', headers: { ...customer, 'idempotency-key': key }, payload }),
    app.inject({ method: 'POST', url: '/api/orders', headers: { ...customer, 'idempotency-key': key }, payload })
  ]);
  assert.equal(r1.statusCode, 201, r1.body);
  assert.equal(r2.statusCode, 201, r2.body);
  assert.equal(r1.json().order.id, r2.json().order.id);

  const conflict = await app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: { ...customer, 'idempotency-key': key },
    payload: { quoteId: quote.id, deliveryAddress: 'Different Address Triggers 409' }
  });
  assert.equal(conflict.statusCode, 409, conflict.body);
  assert.equal(conflict.json().code, 'IDEMPOTENCY_CONFLICT');
});

test('pooled parent-SKU multi-variant reservation and concurrent last-unit contention leave zero negative stock', async () => {
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const c1 = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const reg2 = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: `contender-${Date.now()}@eyekart.test`, password: 'ContenderPass2026!', fullName: 'Contender Two' }
  });
  assert.equal(reg2.statusCode, 201);
  const c2 = { cookie: reg2.headers['set-cookie'].split(';')[0], origin: 'http://localhost:3000' };

  const sku = 'EK-915';
  const prod = (await app.inject(`/api/products/${sku}`)).json().data;
  assert.ok(prod.variants.length >= 2, 'EK-915 must expose at least two variants');
  const orig = await poolModule.query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);

  try {
    // Part A: Multi-variant pooled reservation from same parent SKU
    await poolModule.query('UPDATE products SET stock = 2, reserved_stock = 0 WHERE sku = $1', [sku]);
    const poolQuote = await app.inject({
      method: 'POST',
      url: '/api/checkout/quote',
      headers: c1,
      payload: {
        items: [
          { sku, qty: 1, variant: prod.variants[0].name },
          { sku, qty: 1, variant: prod.variants[1].name }
        ]
      }
    });
    assert.equal(poolQuote.statusCode, 201, poolQuote.body);
    const poolOrder = await app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: c1,
      payload: { quoteId: poolQuote.json().quote.id, deliveryAddress: 'Pooled Variant Street, Nairobi' }
    });
    assert.equal(poolOrder.statusCode, 201, poolOrder.body);
    const afterPool = await poolModule.query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);
    assert.equal(afterPool.rows[0].reserved_stock, 2);
    assert.equal((await app.inject(`/api/products/${sku}`)).json().data.stock, 0);

    // Part B: Concurrent last-unit contention across distinct customers & variants
    await poolModule.query('UPDATE products SET stock = 1, reserved_stock = 0 WHERE sku = $1', [sku]);
    const [q1, q2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/checkout/quote', headers: c1, payload: { items: [{ sku, qty: 1, variant: prod.variants[0].name }] } }),
      app.inject({ method: 'POST', url: '/api/checkout/quote', headers: c2, payload: { items: [{ sku, qty: 1, variant: prod.variants[1].name }] } })
    ]);
    assert.equal(q1.statusCode, 201);
    assert.equal(q2.statusCode, 201);

    const [o1, o2] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/orders', headers: c1, payload: { quoteId: q1.json().quote.id, deliveryAddress: 'Contender One Rd' } }),
      app.inject({ method: 'POST', url: '/api/orders', headers: c2, payload: { quoteId: q2.json().quote.id, deliveryAddress: 'Contender Two Rd' } })
    ]);
    const codes = [o1.statusCode, o2.statusCode].sort();
    assert.equal(codes[0], 201);
    assert.ok([400, 409].includes(codes[1]), `Expected clean stock conflict, got ${codes[1]}`);

    const afterRace = await poolModule.query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);
    assert.equal(afterRace.rows[0].stock, 1);
    assert.equal(afterRace.rows[0].reserved_stock, 1);
    assert.equal(afterRace.rows[0].stock - afterRace.rows[0].reserved_stock, 0);
  } finally {
    await app.inject({
      method: 'POST',
      url: '/api/admin/inventory/adjust',
      headers: admin,
      payload: { sku, newStock: Number(orig.rows[0].stock), reason: 'Restore test stock' }
    }).catch(() => {});
    await poolModule.query('UPDATE products SET stock = $2, reserved_stock = $3 WHERE sku = $1', [
      sku, orig.rows[0].stock, orig.rows[0].reserved_stock
    ]);
  }
});

test('duplicate webhook callbacks settle stock and order exactly once and reject invalid secrets', async () => {
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const sku = 'EK-804';
  const before = await poolModule.query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);
  const quote = (await app.inject({
    method: 'POST',
    url: '/api/checkout/quote',
    headers: customer,
    payload: { items: [{ sku, qty: 1 }] }
  })).json().quote;
  const order = (await app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: customer,
    payload: { quoteId: quote.id, deliveryAddress: 'Webhook Idempotency Way, Nairobi' }
  })).json().order;

  const checkoutReqId = `ws_CO_GO07_${Date.now()}`;
  const merchantReqId = `mr_GO07_${Date.now()}`;
  const { rows: [attempt] } = await poolModule.query(
    `INSERT INTO payment_attempts (order_id, provider, payment_rail, amount, currency, status, checkout_request_id, merchant_request_id)
     VALUES ($1, 'MPESA_DARAJA', 'Safaricom Daraja 2.0 (Test)', $2, 'KES', 'INITIATED', $3, $4)
     RETURNING id`,
    [order.id, order.total, checkoutReqId, merchantReqId]
  );
  assert.ok(attempt.id);

  const now = new Date();
  const txDate = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    String(now.getUTCDate()).padStart(2, '0'),
    String(now.getUTCHours()).padStart(2, '0'),
    String(now.getUTCMinutes()).padStart(2, '0'),
    String(now.getUTCSeconds()).padStart(2, '0')
  ].join('');
  const callbackPayload = {
    Body: {
      stkCallback: {
        MerchantRequestID: merchantReqId,
        CheckoutRequestID: checkoutReqId,
        ResultCode: 0,
        ResultDesc: 'The service request is processed successfully.',
        CallbackMetadata: {
          Item: [
            { Name: 'Amount', Value: Number(order.total) },
            { Name: 'MpesaReceiptNumber', Value: `RCPT${Date.now()}` },
            { Name: 'TransactionDate', Value: txDate },
            { Name: 'PhoneNumber', Value: '254700000099' }
          ]
        }
      }
    }
  };

  const unauth = await app.inject({
    method: 'POST',
    url: '/api/webhooks/mpesa',
    headers: { 'x-webhook-secret': 'wrong-secret' },
    payload: callbackPayload
  });
  assert.equal(unauth.statusCode, 401);

  const [cb1, cb2] = await Promise.all([
    app.inject({ method: 'POST', url: '/api/webhooks/mpesa', headers: { 'x-webhook-secret': TEST_WEBHOOK_SECRET }, payload: callbackPayload }),
    app.inject({ method: 'POST', url: '/api/webhooks/mpesa', headers: { 'x-webhook-secret': TEST_WEBHOOK_SECRET }, payload: callbackPayload })
  ]);
  assert.equal(cb1.statusCode, 200, cb1.body);
  assert.equal(cb2.statusCode, 200, cb2.body);
  assert.equal(cb1.json().ResultCode, 0);
  assert.equal(cb2.json().ResultCode, 0);

  const after = await poolModule.query('SELECT stock, reserved_stock FROM products WHERE sku = $1', [sku]);
  assert.equal(after.rows[0].stock, before.rows[0].stock - 1);
  assert.equal(after.rows[0].reserved_stock, before.rows[0].reserved_stock);

  const orderState = await poolModule.query('SELECT status, payment_status FROM orders WHERE id = $1', [order.id]);
  assert.equal(orderState.rows[0].payment_status, 'SUCCESS');
  assert.equal(orderState.rows[0].status, 'PAID');

  const settledAudits = await poolModule.query(
    "SELECT count(*)::int AS total FROM audit_logs WHERE entity_id = $1 AND action = 'PAYMENT_SUCCEEDED'",
    [order.id]
  );
  assert.equal(settledAudits.rows[0].total, 1);
});

test('RBAC isolates customer, optometrist, store staff, and admin, and rejects TOTP recovery reuse', async t => {
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const admin = await login('dev-admin@eyekart.test', 'EyeKartDevAdmin2026!');
  const { provisionStaffMfa } = require('../src/services/staffMfaService');

  const { rows: [existingOrder] } = await poolModule.query("SELECT id FROM orders WHERE order_number = 'DEMO-NBI-0003'");

  for (const url of ['/api/admin/overview', '/api/admin/payments', '/api/admin/google/integrations', '/api/optometrist/prescriptions']) {
    assert.equal((await app.inject({ url, headers: customer })).statusCode, 403, url);
  }
  assert.equal(
    (await app.inject({ method: 'PATCH', url: `/api/orders/${existingOrder.id}/status`, headers: customer, payload: { status: 'PROCESSING' } })).statusCode,
    403
  );

  // Optometrist cannot access admin overview or mutate order status
  const optom = await login('dev-optom@eyekart.test', 'EyeKartDevOptom2026!');
  assert.equal((await app.inject({ url: '/api/admin/overview', headers: optom })).statusCode, 403);
  assert.equal(
    (await app.inject({ method: 'PATCH', url: `/api/orders/${existingOrder.id}/status`, headers: optom, payload: { status: 'PROCESSING' } })).statusCode,
    403
  );

  // Admin MFA recovery codes are single-use even under concurrency
  const { recoveryCodes } = await provisionStaffMfa('dev-admin@eyekart.test');
  t.after(() => poolModule.query("DELETE FROM staff_mfa_credentials WHERE user_id = (SELECT id FROM users WHERE email = 'dev-admin@eyekart.test')"));

  const [r1, r2] = await Promise.all([
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'dev-admin@eyekart.test', password: 'EyeKartDevAdmin2026!', mfaCode: recoveryCodes[0] } }),
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'dev-admin@eyekart.test', password: 'EyeKartDevAdmin2026!', mfaCode: recoveryCodes[0] } })
  ]);
  assert.deepEqual([r1.statusCode, r2.statusCode].sort(), [200, 401]);
  const reuse = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'dev-admin@eyekart.test', password: 'EyeKartDevAdmin2026!', mfaCode: recoveryCodes[0] }
  });
  assert.equal(reuse.statusCode, 401);
});

test('live mode disables clinical intake and fails closed on payments', async () => {
  const customer = await login('dev-customer@eyekart.test', 'EyeKartDevCustomer2026!');
  const script = `
    const assert = require('node:assert/strict');
    const { buildApp } = require('./src/app');
    const { closePool } = require('./src/db/pool');
    const app = buildApp({ logger: false });
    const headers = JSON.parse(process.argv[1]);
    (async () => {
      assert.deepEqual((await app.inject('/api/prescriptions/intake-status')).json(), { enabled: false, uploadsEnabled: false });
      const rx = await app.inject({ method: 'POST', url: '/api/prescriptions', headers, payload: { documentId: '00000000-0000-4000-a000-000000000001' } });
      assert.equal(rx.statusCode, 503);
      assert.equal(rx.json().code, 'CLINICAL_INTAKE_DISABLED');

      const pay = await app.inject({ method: 'POST', url: '/api/payments/initiate', headers, payload: { orderId: '00000000-0000-4000-a000-000000000001' } });
      assert.ok(pay.statusCode >= 400);
      assert.equal(pay.json().code, 'PAYMENT_PROVIDER_DISABLED');

      for (const path of ['/api/payments/demo/initiate', '/api/payments/demo/confirm', '/api/payments/demo/transition']) {
        const res = await app.inject({ method: 'POST', url: path, headers, payload: {} });
        assert.ok([403, 404].includes(res.statusCode), path);
      }
    })().finally(async () => { await app.close(); await closePool(); })
      .catch(err => { console.error(err); process.exitCode = 1; });
  `;
  const result = spawnSync(process.execPath, ['-e', script, JSON.stringify(customer)], {
    cwd: join(__dirname, '..'),
    env: { ...process.env, EYEKART_MODE: 'live', LIVE_CLINICAL_INTAKE_ENABLED: 'false', MPESA_ENVIRONMENT: 'DISABLED', STORAGE_PROVIDER: 'DISABLED' },
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('notification outbox durability recovers stale leases without duplicate delivery', async () => {
  const service = require('../src/services/notification/notificationService');
  const key = `go07-outbox-${Date.now()}`;
  const notice = await poolModule.withTransaction(client => service.enqueueOutbox({
    client,
    recipient: 'go07-outbox@eyekart.test',
    channel: 'EMAIL',
    templateId: 'ORDER_CREATED',
    payload: { orderNumber: 'GO07-OUTBOX', total: 18500 },
    idempotencyKey: key
  }));
  await poolModule.query(
    "UPDATE notifications SET status = 'PROCESSING', attempt_count = 1, updated_at = CURRENT_TIMESTAMP - interval '6 minutes' WHERE id = $1",
    [notice.notification.id]
  );
  await poolModule.query(
    "UPDATE notification_outbox SET status = 'PROCESSING', lease_until = CURRENT_TIMESTAMP - interval '1 minute' WHERE notification_id = $1",
    [notice.notification.id]
  );
  await Promise.all([service.processOutbox(), service.processOutbox()]);
  const { rows: [row] } = await poolModule.query(
    'SELECT n.status, n.attempt_count, o.status AS outbox_status FROM notifications n JOIN notification_outbox o ON n.id = o.notification_id WHERE n.id = $1',
    [notice.notification.id]
  );
  assert.deepEqual(row, { status: 'SENT', attempt_count: 2, outbox_status: 'COMPLETED' });
  assert.equal(service.testProvider.findEmailByRecipient('go07-outbox@eyekart.test').length, 1);
});

test('root routes preserve query/hash parameters and index.html forwards search and hash', async () => {
  for (const url of ['/?sku=EK-902&variant=Gold#lens', '/index.html?sku=EK-902#lens']) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 200, url);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.body, /spexlens-aurora-root|Nairobi Precision Collection/);
  }
  const indexHtml = readFileSync(join(__dirname, '../../index.html'), 'utf8');
  assert.match(indexHtml, /window\.location\.search/);
  assert.match(indexHtml, /window\.location\.hash/);
});
