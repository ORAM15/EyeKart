'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
Object.assign(process.env, { NODE_ENV:'test', EYEKART_MODE:'live', PRELAUNCH:'true',
  GOOGLE_MODE:'disabled', STORAGE_PROVIDER:'DISABLED', MPESA_ENVIRONMENT:'DISABLED',
  LIVE_CLINICAL_INTAKE_ENABLED:'false' });
const {buildApp} = require('../src/app');
const config = require('../src/config/env');

test('controlled release keeps business surfaces private and contact available', async t => {
  const app = buildApp({logger:false});
  t.after(() => app.close());
  for (const url of ['/','/index.html','/admin','/assets/images/spexlens-wordmark.svg','/assets/admin/admin.js']) {
    const r = await app.inject({url});
    assert.equal(r.statusCode,200,url);
    assert.match(r.headers['x-robots-tag'],/noindex/);
    if (url === '/' || url === '/index.html') {
      assert.match(r.body,/Opening online soon/);
      assert.doesNotMatch(r.body,/DEMO|catalog-data|<form/);
    }
  }
  for(const url of ['/api/auth/register','/api/orders','/api/checkout/quote','/api/appointments','/api/admin/catalog/import']) {
    const r=await app.inject({method:'POST',url,payload:{}});
    assert.equal(r.statusCode,403,url);
    assert.equal(r.json().code,'PRELAUNCH');
  }
  assert.equal((await app.inject('/api/products')).statusCode,403);
  assert.equal((await app.inject('/assets/js/catalog-data.js')).statusCode,404);
  assert.equal((await app.inject('/admin/catalog.html')).statusCode,404);
  assert.match((await app.inject('/robots.txt')).body,/Disallow: \//);
  assert.doesNotMatch((await app.inject('/sitemap.xml')).body,/<loc>/);
  assert.match((await app.inject('/sw.js')).body,/unregister/);
  const forged = await app.inject({method:'POST',url:'/api/auth/logout',headers:{
    origin:'https://untrusted.invalid',referer:'http://127.0.0.1:3000/',cookie:'eyekart_session=invalid'}});
  assert.equal(forged.json().code,'CSRF_VALIDATION_FAILED');
  assert.throws(()=>config.validateConfig({...config,isDemo:true}),/Prelaunch/);
  await assert.rejects(require('../src/db/seedCatalog').importCatalog({allowLive:true}),/reviewed JSON/);
});
