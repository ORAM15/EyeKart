'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
Object.assign(process.env, {
  NODE_ENV:'test', EYEKART_MODE:'live', PRELAUNCH:'true', PRELAUNCH_BROWSE:'true',
  PUBLIC_SITE_ORIGIN:'https://spexlens.com', STORAGE_PROVIDER:'DISABLED',
  GOOGLE_MODE:'disabled', MPESA_ENVIRONMENT:'DISABLED', LIVE_CLINICAL_INTAKE_ENABLED:'false'
});
const config=require('../src/config/env');
const {buildApp}=require('../src/app');
const {searchPolicy}=require('../src/identity');
const site = 'https://spexlens.com';
const paths = ['/','/about','/company','/contact','/faq','/privacy','/terms','/virtual-try-on'];
const active = {SPEXLENS_PUBLIC_SEARCH:'true',PUBLIC_SITE_ORIGIN:site};
const production = {mode:'live',prelaunch:true,isProd:true,isDemo:false};
const request=(app,url,host='spexlens.com',method='GET')=>app.inject({method,url,headers:{host,'x-forwarded-host':'spexlens.com'}});

test('search needs explicit authorization, live mode, the real origin and public browsing',()=>{
  const req={headers:{host:'spexlens.com'},method:'GET',url:'/'};
  for(const [cfg,show,env] of [
    [production,true,{}],[production,true,{...active,SPEXLENS_PUBLIC_SEARCH:'1'}],
    [production,true,{...active,PUBLIC_SITE_ORIGIN:'https://example.org'}],
    [{...production,isProd:false},true,active],[{...production,isDemo:true,mode:'demo'},true,active],
    [production,false,active]
  ]) assert.equal(searchPolicy(cfg,show,env).eligible(req,200),false);
  const policy=searchPolicy(production,true,active);
  assert.equal(policy.eligible(req,200),true);
  for(const status of [301,400,403,404,500,503]) assert.equal(policy.eligible(req,status),false);
  assert.equal(policy.eligible({...req,method:'POST'},200),false);
  assert.ok(searchPolicy({...production,prelaunch:false},false,active).eligible(req,200));
});

test('unauthorized releases remain hidden, including every corporate page', async t=>{
  // Test-only settings in this isolated Node test process. No database connection.
  const old=config.isProd;
  config.isProd=true;
  process.env.SPEXLENS_PUBLIC_SEARCH='false';
  const app=buildApp({logger:false});
  t.after(async()=>{config.isProd=old;await app.close();});
  for (const path of paths) {
    const res=await request(app,path);
    assert.equal(res.statusCode,200);
    assert.match(res.headers['x-robots-tag'],/noindex/);
  }
  assert.match((await request(app,'/robots.txt')).body,/Disallow: \/\n/);
  assert.doesNotMatch((await request(app,'/sitemap.xml')).body,/<loc>/);
});

test('published pages match the sitemap, canonical, navigation and entity graph',async t=>{
  const old=config.isProd;
  config.isProd=true;
  process.env.SPEXLENS_PUBLIC_SEARCH='true';
  const app=buildApp({logger:false});
  t.after(async()=>{config.isProd=old;await app.close();});
  const robots=await request(app,'/robots.txt');
  assert.ok(robots.body.includes('Sitemap: '+site+'/sitemap.xml'));
  assert.match(robots.body,/Disallow: \/api\//);
  assert.doesNotMatch(robots.body,/Disallow: \/\n/);
  const sitemap=await request(app,'/sitemap.xml');
  assert.match(sitemap.headers['content-type'],/application\/xml/);
  assert.deepEqual([...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]).sort(),paths.map(p=>site+p).sort());
  const titles=new Set(), descriptions=new Set(), links=new Set();
  for(const path of paths){
    const r=await request(app,path);
    assert.equal(r.statusCode,200,path);
    assert.equal(r.headers['x-robots-tag'],undefined,path);
    assert.equal((await request(app,path,'spexlens.com','HEAD')).headers['x-robots-tag'],undefined);
    assert.match(r.headers['content-security-policy'],/object-src 'none'/);
    const html=r.body;
    assert.equal((html.match(/rel="canonical"/g)||[]).length,1);
    assert.ok(html.includes('rel="canonical" href="'+site+path+'"'));
    assert.ok(html.includes('property="og:url" content="'+site+path+'"'));
    assert.equal((html.match(/<title>/g)||[]).length,1);
    assert.equal((html.match(/<meta name="description"/g)||[]).length,1);
    titles.add(html.match(/<title>([^<]+)/)[1]);
    descriptions.add(html.match(/name="description" content="([^"]+)/)[1]);
    assert.match(html,/Spexlens — A brand of <a href="\/company">EyeKart Healthcare Limited<\/a>, Kenya\./);
    assert.doesNotMatch(html,/name="robots"[^>]*noindex|Clinics open|Certified MOH|preserve retinal|Buy Goods|optometrist-approved|In Stock|28-point eye exams/i);
    const blocks=[...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)];
    assert.equal(blocks.length,1);
    const root=JSON.parse(blocks[0][1]);
    assert.equal(root['@context'],'https://schema.org');
    const [org,brand,web,page,breadcrumb]=root['@graph'];
    assert.equal(org.legalName,'EYE KART HEALTHCARE LIMITED');
    assert.equal(org.foundingDate,'2022-05-05');
    assert.equal(org.brand['@id'],brand['@id']);
    assert.equal(web.publisher['@id'],org['@id']);
    assert.equal(page.isPartOf['@id'],web['@id']);
    assert.equal(page.url,site+path);
    assert.equal(brand.name,'Spexlens');
    assert.doesNotMatch(blocks[0][1],/sameAs|Rating|Product|Offer|Review|taxID|vatID|telephone|streetAddress/);
    if (path==='/') {
      assert.doesNotMatch(html,/href="#"|individually serial-numbered|Add Rx Lens/);
      assert.match(html,/id="lens-guide"/);
      for (const [,link] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
        if (link.startsWith('/')) links.add(link);
      }
    }
    if (path!=='/') {
      assert.equal(page.breadcrumb['@id'],breadcrumb['@id']);
      assert.equal(breadcrumb.itemListElement[1].item,site+path);
      for(const [,link] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
        assert.ok(link!=='#');
        if(link.startsWith('/'))links.add(link);
      }
    }
    if(path==='/contact')assert.equal(page['@type'],'ContactPage');
    if(path==='/company'||path==='/about')assert.equal(page['@type'],'AboutPage');
  }
  assert.equal(titles.size,paths.length);
  assert.equal(descriptions.size,paths.length);
  for(const link of links)assert.equal((await request(app,link)).statusCode,200,link);
  for(const file of ['/favicon.ico','/assets/images/spexlens-wordmark.svg','/assets/icons/icon-512.png']) {
    const r=await request(app,file);
    assert.equal(r.statusCode,200);
    assert.equal(r.headers['x-robots-tag'],undefined);
  }
  for(const host of ['localhost','www.spexlens.com','eyekart-web.onrender.com','spexlens.com.example.org']) {
    assert.match((await request(app,'/company',host)).headers['x-robots-tag'],/noindex/);
    assert.doesNotMatch((await request(app,'/sitemap.xml',host)).body,/<loc>/);
    assert.match((await request(app,'/robots.txt',host)).body,/Disallow: \/\n/);
  }
  for(const path of ['/index.html','/?intro=1','/about?tracking=123','/admin','/ready','/health','/sw.js','/not-a-page',
    '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html',
    '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_3d_product_detail_studio/code.html']) {
    const res=await request(app,path);
    assert.match(res.headers['x-robots-tag'],/noindex/,path);
  }
  for(const url of ['/api/orders','/api/appointments','/api/prescriptions','/api/admin/overview','/api/cart','/api/analytics/frame']) {
    assert.equal((await request(app,url)).statusCode,403);
  }
  assert.equal((await request(app,'/api/analytics/eligible')).json().enabled,false);
});
