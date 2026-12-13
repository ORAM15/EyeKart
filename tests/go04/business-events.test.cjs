'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const database = process.env.GO04_TEST_DATABASE_URL;

// The migration runs through the normal connection pool, scoped to a fresh
// schema. A test-only SQL sink captures the exact worker contract independently
// of service authorization and job dispatch.
test('PostgreSQL projects order, financial, stock and booking changes without private data', {
  skip: !database && 'Set GO04_TEST_DATABASE_URL for the local PostgreSQL integration test'
}, async t => {
  const url = new URL(database);
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.equal(url.search, '');
  const schema = 'go04_events_' + randomUUID().replaceAll('-', '');
  url.searchParams.set('options', '-c search_path=' + schema);
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = url.toString();
  process.env.DB_SSL = 'false';
  const { Client } = require('../../server/node_modules/pg');
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  const db = require('../../server/src/db/pool');
  const { runMigrations } = require('../../server/src/db/schema');
  const sql = (query, params) => client.query(query, params);
  const rows = async (query, params) => (await sql(query, params)).rows;
  await sql('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await db.closePool();
    await sql('ROLLBACK');
    await sql('DROP SCHEMA ' + schema + ' CASCADE');
    await client.end();
  });
  assert.equal((await db.query('SELECT current_schema() AS sc')).rows[0].sc, schema);
  await runMigrations();
  const events = readFileSync(path.join(__dirname, '../../server/src/db/googleEvents.sql'), 'utf8');
  await sql(events);
  await sql(events);
  await sql(`
    CREATE TABLE captured(service text, kind text, entity_id text, payload jsonb);
    DROP FUNCTION IF EXISTS google_enqueue(text,text,text,jsonb);
    CREATE FUNCTION google_enqueue(text,text,text,jsonb) RETURNS void LANGUAGE sql AS
      $$ INSERT INTO captured VALUES ($1,$2,$3,$4) $$;
    INSERT INTO roles(name,description) VALUES ('CUSTOMER','Test customer');
    INSERT INTO users(email,password_hash,full_name) VALUES ('private@example.invalid','private-password','private-name');
    INSERT INTO products(sku,name,shape,material,dimensions,stock,base_price)
      VALUES ('DEMO-1','=test','round','metal','50-18',10,5800);
    INSERT INTO product_variants(sku,name,sku_suffix,color_hex) VALUES ('DEMO-1','Silver','S','#CCC');
    INSERT INTO orders(order_number,user_id,subtotal,vat,total,delivery_address,customer_snapshot,prescription_snapshot)
      SELECT 'DEMO-ORDER',id,5800,0,5800,'private-address','{"name":"private-name"}','{"power":"private-rx"}' FROM users;
    INSERT INTO order_items(order_id,sku,name,variant,qty,frame_price,total_price,lens_config,product_snapshot)
      SELECT id,'DEMO-1','Test frame','Silver',1,5800,5800,'{"rx":"private-value"}','{}' FROM orders;
  `);
  const seen = async service => (await rows('SELECT payload FROM captured WHERE service=$1', [service])).map(r => r.payload);
  assert.deepEqual((await seen('gmail')).map(p => p.event), ['order_created']);
  assert.deepEqual((await seen('docs')).map(p => p.payment_status), ['NOT_STARTED']);
  await sql("BEGIN; UPDATE products SET stock=1; ROLLBACK;");
  assert.equal((await rows('SELECT * FROM google_inventory_movements')).length, 0);
  assert.equal((await seen('gmail')).length, 1);
  await sql('UPDATE products SET reserved_stock=7; UPDATE products SET reserved_stock=8;');
  assert.equal((await seen('gmail')).filter(p => p.event === 'low_stock').length, 1);
  assert.deepEqual((await rows('SELECT reserved_delta FROM google_inventory_movements ORDER BY reserved_delta')).map(r => r.reserved_delta), [1,7]);
  assert.equal((await seen('sheets')).filter(p => p.register === 'inventory').at(-1).available_stock, 2);

  await sql(`
    INSERT INTO payment_attempts(order_id,provider,status,amount,phone_number,metadata)
      SELECT id,'DEMO','SUCCESS',5800,'private-phone','{"callback":"private-data"}' FROM orders;
    UPDATE orders SET status='PAID',payment_status='SUCCESS';
  `);
  assert.equal((await seen('docs')).at(-1).payment_status, 'DEMO_SUCCESS');
  assert.equal((await seen('gmail')).some(p => p.event === 'payment_verified'), false);
  await sql(`
    DELETE FROM payment_attempts;
    UPDATE orders SET status='PAYMENT_PENDING',payment_status='INITIATED';
    INSERT INTO payment_attempts(order_id,provider,status,amount,metadata)
      SELECT id,'MPESA_DARAJA','SUCCESS',5800,'{"environment":"LIVE"}' FROM orders;
  `);
  assert.equal((await seen('sheets')).filter(p => p.register === 'payments').at(-1).status, 'RECONCILIATION_REQUIRED');
  await sql(`
    BEGIN;
    UPDATE payment_attempts SET transaction_ref='private-ref',mpesa_receipt_number='private-ref',
      checkout_request_id='private-checkout',callback_received_at=now();
    UPDATE orders SET payment_status='SUCCESS',status='PAID';
    COMMIT;
    UPDATE orders SET payment_status='SUCCESS';
    INSERT INTO fulfillments(order_id,status,tracking_number,shipping_address)
      SELECT id,'DISPATCHED','private-tracking','private-delivery' FROM orders;
    UPDATE fulfillments SET status='DELIVERED';
    UPDATE orders SET status='CANCELLED',cancel_reason='private-reason';
  `);
  assert.equal((await seen('sheets')).filter(p => p.register === 'payments').at(-1).status, 'SUCCESS');
  assert.deepEqual((await seen('gmail')).slice(-4).map(p => p.event),
    ['payment_verified', 'dispatched', 'delivered', 'order_cancelled']);

  await sql(`
    INSERT INTO clinics(id,name,address) VALUES ('test','Demo','private-address');
    INSERT INTO appointment_types(id,name) VALUES ('test','private-service');
    INSERT INTO appointments(booking_reference,user_id,clinic_id,appointment_type_id,start_time,end_time,
      patient_name,patient_phone,patient_email,notes)
      SELECT 'TEST-BOOKING',id,'test','test',now(),now()+interval '30 min',
      'private-name','private-phone','private@example.invalid','private-note' FROM users;
  `);
  assert.equal((await seen('calendar')).length, 0);
  await sql(`
    UPDATE appointments SET status='CONFIRMED';
    UPDATE appointments SET start_time=start_time+interval '1 day',end_time=end_time+interval '1 day';
    UPDATE appointments SET status='CANCELLED';
    UPDATE appointments SET notes='private-notes';
  `);
  assert.deepEqual((await seen('calendar')).map(p => p.event),
    ['appointment_confirmed','appointment_rescheduled','appointment_cancelled']);
  const original = await rows('SELECT * FROM captured');
  assert.doesNotMatch(JSON.stringify(original), /private-|@example|patient|phone|prescription|receipt|checkout_request/);
  assert(original.every(job => Object.values(job.payload).every(v => v === null || typeof v !== 'object')));
  await sql('TRUNCATE captured');
  for (const name of ['orders','payments','order_items','appointments','inventory','inventory_movements','product_variants']) {
    const [{ count }] = await rows('SELECT google_backfill($1) AS count', [name]);
    assert.equal(count, name === 'inventory_movements' ? 2 : 1);
  }
  assert((await rows('SELECT * FROM captured')).every(r => r.service === 'sheets' && r.payload.event === 'backfill'));
  await assert.rejects(sql("SELECT google_backfill('users')"), { code: '22023' });
  await sql('DELETE FROM appointments');
  assert.equal((await seen('calendar')).at(-1).event, 'deleted');
});
