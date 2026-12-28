// Optional browser suite with Playwright and axe-core provided by the QA environment.
// Runs the real Fastify prelaunch guard on loopback. No production credentials.
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
Object.assign(process.env, { NODE_ENV:'test', EYEKART_MODE:'live', PRELAUNCH:'true',
  PRELAUNCH_BROWSE:'true', GOOGLE_MODE:'disabled', STORAGE_PROVIDER:'DISABLED',
  MPESA_ENVIRONMENT:'DISABLED', LIVE_CLINICAL_INTAKE_ENABLED:'false',
  TEST_DB_HOST:'127.0.0.1',TEST_DB_PORT:'54999' });
const {paths} = require('../../server/src/identity');
const app = require('../../server/src/app').buildApp({logger:false});
const out = process.env.QA_SCREENSHOTS;
async function run() {
  const addr=await app.listen({port:0,host:'127.0.0.1'});
  const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM});
  const errors=[];
  if (out) fs.mkdirSync(out,{recursive:true});
  try {
    let layouts=0, scans=0;
    for (const width of [320,360,390,768,1024,1440,1920]) {
      const context=await browser.newContext({viewport:{width,height:width<500?844:990},
        isMobile:width<500,hasTouch:width<500});
      const page=await context.newPage();
      page.on('pageerror', e=>errors.push(e.message));
      page.on('response', r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
      page.on('request', req=>{if(new URL(req.url()).origin!==addr)errors.push('unexpected third-party resource');});
      for (const route of paths.slice(1)) {
        await page.goto(addr+route);
        assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://spexlens.com'+route);
        assert.equal(await page.locator('script[type="application/ld+json"]').count(),1);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
          Array.from(document.images).every(i=>i.naturalWidth>0)),route+' at '+width);
        layouts++;
        if(out && [390,1440].includes(width)) {
          await page.screenshot({path:path.join(out,route.slice(1)+'-'+width+'.jpg'),quality:87,fullPage:true});
        }
        if(route==='/faq') {
          await page.locator('summary').first().focus();
          await page.keyboard.press('Enter');
          assert.equal(await page.locator('details[open]').count(),1);
        }
        if(width!==1440) continue;
        await page.addScriptTag({content:fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8')});
        for (const theme of ['dark','light']) {
          assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
          const issues=await page.evaluate(async ()=>(await window.axe.run(document,
            {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}))
            .violations.map(i=>i.id));
          assert.deepEqual(issues,[],route+' '+theme);
          scans++;
          if(out && theme==='light' && route==='/company') {
            await page.screenshot({path:path.join(out,'company-light.jpg'),quality:87,fullPage:true});
          }
          await page.locator('#appearance').click();
        }
      }
      await context.close();
    }
    const page=await browser.newPage({javaScriptEnabled:false});
    await page.route('**/*',route=>new URL(route.request().url()).origin===addr?route.continue():route.abort());
    await page.goto(addr);
    await page.getByRole('link',{name:'About Spexlens'}).last().click();
    await page.getByRole('link',{name:'EyeKart Healthcare Limited'}).first().click();
    assert.equal(page.url(),addr+'/company');
    assert.deepEqual(errors,[]);
    console.log({layouts,scans,errors,scriptFreeNavigation:true});
  } finally { await browser.close(); }
}
run().finally(()=>app.close()).catch(e=>{console.error(e);process.exitCode=1;});
