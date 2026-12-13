'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { perform } = require('../../server/src/services/google/reporting');
const { buildGa4Event, sendGa4Event } = require('../../server/src/services/google/docsAnalyticsService');
test('Data API limits reporting to aggregate seven-day sandbox counts and rejects incomplete responses', async () => {
  Object.assign(process.env,{NODE_ENV:'test',GOOGLE_MODE:'sandbox',GOOGLE_SANDBOX_GA4_PROPERTY:'123'});
  const writes=[];
  const context={job:{kind:'report'},token:'fixture',client:{query:async(s,p)=>writes.push(p)}};
  const fetchImpl=async (url,options)=>{
    assert.equal(url,'https://analyticsdata.googleapis.com/v1beta/properties/123:runReport');
    assert.deepEqual(JSON.parse(options.body),{dateRanges:[{startDate:'7daysAgo',endDate:'yesterday'}],metrics:[{name:'sessions'},{name:'ecommercePurchases'}]});
    return Response.json({rows:[{metricValues:[{value:'25'},{value:'2'}]}]});
  };
  await perform({...context,fetchImpl});
  await assert.rejects(perform({...context,fetchImpl:async()=>Response.json({})}));
  assert.deepEqual(writes,[['25','2']]);
});
test('Analytics rejects sensitive values, requires consent and only calls the validation endpoint', async () => {
  Object.assign(process.env,{NODE_ENV:'test',GOOGLE_MODE:'sandbox',GA4_ENABLED:'true',GA4_MEASUREMENT_ID:'G-TEST',GA4_API_SECRET:'test'});
  const input={clientId:'anon-session',name:'product_viewed',params:{sku:'DEMO-1'}};
  for(const sku of ['person@example.invalid','?token=abc',{nested:'secret'},['DEMO-1']]){
    assert.equal(buildGa4Event({...input,params:{sku}}).ok,false);
  }
  const event=buildGa4Event(input);
  const calls=[];
  const fetchImpl=async url=>{calls.push(url.pathname);return Response.json({validationMessages:[]});};
  assert.equal((await sendGa4Event({event,fetchImpl})).code,'DISABLED');
  assert.equal((await sendGa4Event({event,fetchImpl,consent:true})).code,'VALIDATED_ONLY');
  assert.deepEqual(calls,['/debug/mp/collect']);
});
