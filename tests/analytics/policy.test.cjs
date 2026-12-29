'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../../server/src/config/env');
const { enabled, stream } = require('../../server/src/services/analytics');
const {buildApp}=require('../../server/src/app');

test('exact production origins, role, release and configured stream are all required', async t=>{
  const req={headers:{host:'spexlens.com'}};
  const app=buildApp({logger:false});
  t.after(()=>app.close());
  assert.equal(enabled(req),false);
  Object.assign(config,{isProd:true,mode:'live',prelaunch:false});
  assert.equal(enabled(req),false);
  process.env.SPEXLENS_GA4_STREAM=stream;
  for (const host of ['localhost','eyekart-web.onrender.com','spexlens.com.invalid','127.0.0.1']) {
    assert.equal(enabled({headers:{host}}),false);
  }
  for(const role of ['ADMIN','STAFF','STORE_STAFF','OPTOMETRIST','LAB_TECH']) assert.equal(enabled({...req,user:{role}}),false);
  assert.equal(enabled({...req,cookies:{eyekart_session:'orphan'}}),false);
  assert.equal(enabled({...req,user:{role:'CUSTOMER'}}),true);
  assert.equal(enabled({headers:{host:'www.spexlens.com'}}),true);
  config.mode='demo';assert.equal(enabled(req),false);config.mode='live';
  config.prelaunch=true;assert.equal(enabled(req),false);config.prelaunch=false;
  const headers={host:'eyekart-web.onrender.com','sec-fetch-dest':'iframe'};
  const url='/api/analytics/frame';
  assert.equal((await app.inject({url,headers:req.headers})).statusCode,403);
  const frame=await app.inject({url,headers});
  assert.equal(frame.statusCode,200);
  assert.match(frame.headers['content-security-policy'],/sandbox allow-scripts allow-same-origin/);
  assert.doesNotMatch(frame.headers['content-security-policy'],/unsafe|doubleclick|googleads/);
  assert.equal(frame.headers['referrer-policy'],'no-referrer');
  assert.equal(frame.headers['x-frame-options'],undefined);
  for (const url of ['/','/admin','/api/health']) {
    const csp=(await app.inject({url,headers:req.headers})).headers['content-security-policy'];
    assert.doesNotMatch(csp,/googletagmanager|google-analytics/);
    assert.equal(csp.includes('onrender.com/api/analytics/frame'),url==='/');
  }
});

test('public panel opt-in list excludes all private templates',()=>{
  const root=path.resolve(__dirname,'../../Stitch/stitch_eyekart_optical_commerce_platform');
  let count=0;
  for(const file of fs.readdirSync(root)){
    const f=path.join(root,file,'code.html');
    if(!fs.existsSync(f))continue;
    const html=fs.readFileSync(f,'utf8');
    assert.doesNotMatch(html,/googletagmanager|google-analytics|gtag\(/i);
    const tags=html.match(/storefront-privacy\.js/g)||[];
    if(tags.length) {
      assert.equal(tags.length,1);
      assert.doesNotMatch(file,/account|calibration|clinic|claim|appointment|insurance|tax_|prescription|admin|dispatch/);
      count++;
    }
  }
  assert.equal(count,14);
});
