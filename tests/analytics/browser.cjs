// Run with Playwright installed, QA_CHROMIUM set, and a reviewed, locally saved
// public gtm.js in GTM_FIXTURE. All requests are intercepted, including GA4.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
process.env.NODE_ENV='test';
process.env.SPEXLENS_GA4_STREAM='G-HBTS0V59SP';
const config=require('../../server/src/config/env');
Object.assign(config,{mode:'live',prelaunch:false,isProd:true});
const app=require('../../server/src/app').buildApp({logger:false});
const fixture=fs.readFileSync(process.env.GTM_FIXTURE,'utf8');
assert.match(fixture,/"vtp_destinationId":"G-HBTS0V59SP"/);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM});
 try {
 const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:900},reducedMotion:'reduce'});
 const log=[],events=[],errors=[],views=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error' && /violates/.test(m.text()))console.log(m.text().slice(0,95))});
 const host='https://spexlens.com';
 const hit=()=>log.filter(r=>r.includes('googletagmanager.com/gtm.js')).length;
 const visits=()=>events.filter(e=>e==='page_view').length;
 let home=false,baseline=false;
 await p.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if (u.origin!==host && u.hostname!=='eyekart-web.onrender.com'){
    log.push([req.url(),req.postData(),req.headers().referer].join(' '));
    if(u.hostname==='www.googletagmanager.com'&&u.pathname==='/gtm.js') {
      assert.equal(u.search,'?id=GTM-NZH7X84Z');
      return route.fulfill({body:fixture,contentType:'application/javascript'});
    }
    if(u.hostname.endsWith('.google-analytics.com')){
      for (const q of [u.search,...(req.postData()||'').split('\n')]) {
        const params=new URLSearchParams(q);
        if(params.has('en'))events.push(params.get('en'));
        if(params.get('en')==='page_view'){
          const get=k=>params.get(k) ?? u.searchParams.get(k);
          views.push({client:get('cid'),session:get('sid'),start:get('_ss'),first:get('_fv'),
            screen:get('sr'),source:get('cs'),medium:get('cm')});
        }
      }
      assert.equal(u.searchParams.get('tid'),'G-HBTS0V59SP');
      assert.equal(u.searchParams.get('npa'),'1');
    }
    return route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}});
  }
  if(u.pathname==='/'&&!home){
    const csp=(await app.inject({url:'/',headers:{host:u.host}})).headers['content-security-policy'];
    return route.fulfill({contentType:'text/html',headers:{'content-security-policy':csp},body:`
    <input name="email" value="CANARY@example.invalid"><textarea>CANARY-prescription</textarea>
    <article data-sku="EK-804">Product</article><div data-product-reviews data-sku="EK-804"></div>
    <div id="vtoLiveStatus"></div><script defer data-page="product" src="/assets/js/storefront-privacy.js"></script>`});
  }
  if(u.pathname.startsWith('/api/')&&!u.pathname.startsWith('/api/analytics/'))return route.fulfill({status:503,contentType:'application/json',body:'{}'});
  const r=await app.inject({url:u.pathname,headers:{host:u.host,'sec-fetch-dest':req.resourceType()==='document'?'iframe':'script'}});
  const headers={...r.headers};delete headers['content-length'];
  const body=baseline && u.pathname==='/'?r.body.replace(/<script defer src="\/assets\/js\/storefront-privacy.js"[^>]*><\/script>/,''):r.rawPayload;
  return route.fulfill({status:r.statusCode,headers,body});
 });
 await p.goto(host+'/?token=CANARY-query#CANARY-hash',{referer:'https://www.google.com/?q=CANARY-secret'});
 await p.getByText('Allow analytics').waitFor();
 assert.equal(hit(),0);
 await p.getByText('Decline').click();
 await p.goto(host+'/?token=CANARY-query#CANARY-hash',{referer:'https://www.google.com/?q=CANARY-secret'});
 await p.getByText('Cookie settings').click();
 assert.equal(hit(),0);
 await p.getByText('Allow analytics').click();
 await p.waitForFunction(()=>window.spexlensCartAddition!==undefined);
 await p.evaluate(()=>{
   window.spexlensCartAddition('EK-804',1);
   window.spexlensCartAddition('CANARY-product',1);
   dispatchEvent(new Event('eyekart:verified-product'));
   document.getElementById('vtoLiveStatus').textContent='Camera on';
 });
 await p.waitForTimeout(8200);
 console.log('Intercepted events',events,'tags',hit());
 assert.equal(hit(),1);assert.equal(visits(),1);
 for (const name of ['view_item_list','view_item','add_to_cart','try_on_start'])assert.equal(events.filter(n=>n===name).length,1,name);
 assert(!events.includes('scroll'));
 assert(!/CANARY/i.test(decodeURIComponent(log.join('\n'))));
 // Same visitor on a second document must not create a second GA session.
 const saved=()=>p.evaluate(()=>!!localStorage.getItem('spexlens.analytics.session.v1'));
 assert(await saved());
 await p.goto(host+'/?next=CANARY-query',{referer:host+'/'});
 await p.waitForTimeout(8000);
 assert.equal(hit(),2);assert.equal(visits(),2);
 assert.ok(views[0].client && views[0].session && views[0].screen);
 assert.equal(views[0].source,'google');assert.equal(views[0].medium,'organic');
 assert.equal(views[0].client,views[1].client);
 assert.equal(views[0].session,views[1].session);
 assert.equal(views.filter(v=>v.start==='1').length,1);
 assert.equal(views.filter(v=>v.first==='1').length,1);
 assert(!/CANARY/i.test(decodeURIComponent(log.join('\n'))));
 console.log('Two page views, one visitor and one session. Source and screen metadata present.');
 await p.getByText('Cookie settings').click();await p.getByText('Withdraw').click();
 await p.waitForFunction(()=>!document.querySelector('iframe') && !window.spexlensCartAddition);
 await p.reload();await p.getByText('Cookie settings').waitFor();assert.equal(hit(),2);assert.equal(await saved(),false);
 console.log('Opt-in, decline persistence, withdrawal, deduplication and privacy passed');
 if(process.env.CAPTURE){
   home=true;
   await p.evaluate(()=>localStorage.clear());
   for (const width of [1440,390]){
     await p.setViewportSize({width,height:width===390?844:900});
     for (baseline of [true,false]){
       await p.goto(host+'/?intro=0',{waitUntil:'domcontentloaded'});
       await p.waitForTimeout(1600);
       if(!baseline)await p.getByText('Allow analytics').waitFor();
       assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
       await p.screenshot({path:'docs/analytics/'+(baseline?'before':'after')+'-'+width+'.jpg',quality:86});
     }
   }
 }
 console.log('Page exceptions',errors.slice(0,3));
 }finally{await browser.close();await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
