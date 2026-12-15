'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

test('real PostgreSQL receipt projection rejects demo, stale, tampered and cancelled payments',async t=>{
  const url=new URL(process.env.GO04_TEST_DATABASE_URL);
  assert.ok(['localhost','127.0.0.1'].includes(url.hostname));
  assert.equal(url.pathname,'/google_hub_test');
  assert.equal(url.search,'');
  const schema='measurement_'+randomUUID().replaceAll('-','');
  url.searchParams.set('options','-c search_path='+schema);
  Object.assign(process.env,{NODE_ENV:'test',TEST_DATABASE_URL:url.href,DB_SSL:'false',GOOGLE_MODE:'disabled'});
  const db=require('../../server/src/db/pool');
  const app=require('../../server/node_modules/fastify')({logger:false});
  const c=await db.getClient();
  await c.query('CREATE SCHEMA '+schema);
  t.after(async()=>{
    await app.close();
    await c.query('DROP SCHEMA '+schema+' CASCADE');
    c.release();
    await db.closePool();
  });
  await require('../../server/src/db/schema').runMigrations();
  await c.query(`
    INSERT INTO users(email,password_hash,full_name) VALUES('customer@example.invalid','unused','Example');
    INSERT INTO products(sku,name,stock,base_price,shape,material,dimensions)
      VALUES ('EK-804','Frame',2,5000,'round','metal','50-18');
    INSERT INTO orders(order_number,user_id,subtotal,vat,total,delivery_address,customer_snapshot,status,payment_status)
      SELECT 'EK-LOCAL-1',id,5000,0,5000,'private','{}','PAID','SUCCESS' FROM users;
    INSERT INTO order_items(order_id,sku,name,variant,qty,frame_price,total_price,product_snapshot)
      SELECT id,'EK-804','Frame','Silver',1,5000,5000,'{}' FROM orders;
    INSERT INTO payment_attempts(order_id,provider,status,amount,metadata,payment_rail)
      SELECT id,'DEMO','SUCCESS',5000,'{}','DEMO' FROM orders`);
  const {rows:[order]}=await c.query('SELECT id,user_id FROM orders');
  const config=require('../../server/src/config/env');
  config.isProd=true;
  config.integrations.mpesa.environment='LIVE';
  app.addHook('preHandler',async req=>{
    req.user={role:'CUSTOMER',id:order.user_id};req.sessionId=randomUUID();
  });
  app.register(require('../../server/src/routes/analyticsPurchase'),{policy:{enabled:()=>true}});
  const get=()=>app.inject('/api/analytics/purchase/'+order.id);
  assert.equal((await get()).statusCode,204);
  await c.query(`UPDATE payment_attempts SET provider='MPESA_DARAJA',payment_rail='M-PESA',
    metadata='{"environment":"LIVE"}',transaction_ref='fixture',mpesa_receipt_number='fixture',
    checkout_request_id='fixture',callback_received_at=now()`);
  const r=await get();
  assert.equal(r.statusCode,200);
  assert.equal(r.json().value,5000);
  assert.doesNotMatch(r.body,/private|fixture|customer/);
  for(const sql of ["UPDATE payment_attempts SET amount=4999",
    "UPDATE payment_attempts SET amount=5000,callback_received_at=now()-interval '25 hours'",
    "UPDATE payment_attempts SET callback_received_at=now(); UPDATE orders SET status='CANCELLED'"]){
    await c.query(sql);assert.equal((await get()).statusCode,204);
  }
});
