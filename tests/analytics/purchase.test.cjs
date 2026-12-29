'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fastify = require('../../server/node_modules/fastify');
const config = require('../../server/src/config/env');
const db = require('../../server/src/db/pool');
const plugin = require('../../server/src/routes/analyticsPurchase');

test('only a verified owner purchase yields a minimal, stable conversion', async t => {
  const app = fastify({ logger:false });
  const original = {isProd:config.isProd,isDemo:config.isDemo,prelaunch:config.prelaunch};
  const originalRail = config.integrations.mpesa.environment;
  t.after(async () => {
    Object.assign(config, original);
    config.integrations.mpesa.environment = originalRail;
    await app.close();
  });
  Object.assign(config, {isProd:true,isDemo:false,prelaunch:false});
  config.integrations.mpesa.environment = 'LIVE';
  const order = randomUUID(), owner = randomUUID();
  let role = 'CUSTOMER', enabled = true, calls = 0, user = owner;
  let row = { total:'5800.00', email:'test@example.invalid',
    items:[{item_id:'EK-902',quantity:1,prescription:'excluded'}] };
  app.addHook('preHandler', async req => {
    req.user = {id:user,role};
    req.sessionId = role && randomUUID();
  });
  app.register(plugin,{ policy:{enabled:()=>enabled} });
  t.mock.method(db,'getPool',()=>({query:async (sql,[id,customer])=>{
    calls++;
    assert.match(sql,/o.id = \$1 AND o.user_id = \$2/);
    assert.match(sql,/google_payment_projection/);
    assert.match(sql,/p.status = 'SUCCESS'/);
    assert.match(sql,/p.provider = 'MPESA_DARAJA'/);
    assert.match(sql,/p.amount = o.total/);
    assert.match(sql,/NOT EXISTS \(SELECT 1 FROM eyekart_demo_dataset\)/);
    if (!row) throw Error('unavailable');
    return {rows:customer === owner && id === order ? [row] : []};
  }}));
  const get = (id=order)=>app.inject('/api/analytics/purchase/'+id);
  const deny = async id => {
    const result = await get(id);
    assert.equal(result.statusCode,204);
    assert.equal(result.body,'');
    assert.match(result.headers['cache-control'],/no-store/);
  };
  for(role of [null,'STAFF','ADMIN','OPTOMETRIST']) await deny();
  role='CUSTOMER';
  await deny('bad-id');
  enabled=false; await deny(); enabled=true;
  config.isDemo=true; await deny(); config.isDemo=false;
  config.isProd=false; await deny(); config.isProd=true;
  config.prelaunch=true; await deny(); config.prelaunch=false;
  config.integrations.mpesa.environment='SANDBOX'; await deny();
  config.integrations.mpesa.environment='LIVE';
  assert.equal(calls,0);
  user=randomUUID(); await deny(); user=owner;
  await deny(randomUUID());
  const result = await get();
  assert.equal(result.statusCode,200);
  assert.match(result.headers['cache-control'],/no-store/);
  const {transaction_id} = result.json();
  assert.match(transaction_id,/^[a-f0-9]{64}$/);
  assert.deepEqual(result.json(), {transaction_id,currency:'KES',value:5800,items:[{item_id:'EK-902',quantity:1}]});
  assert.equal((await get(order.toUpperCase())).body,result.body);
  row.items[0].item_id='test@example.invalid'; await deny();
  row.items=[]; await deny();
  row=null; await deny();
});
