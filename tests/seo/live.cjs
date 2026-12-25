// Read-only production smoke check. Defaults to the pre-activation state.
// node tests/seo/live.cjs --published checks the allowlist after approved deployment.
'use strict';
const assert=require('node:assert/strict');
const {paths}=require('../../server/src/identity');
const published=process.argv.includes('--published');
const base='https://spexlens.com';
async function get(path) {
  const response=await fetch(base+path,{redirect:'manual', signal:AbortSignal.timeout(35000)});
  const body=await response.text();
  const hidden=/noindex/i.test(response.headers.get('x-robots-tag')||'');
  console.log(path,response.status,hidden?'noindex':'no noindex header');
  return {status:response.status,body,hidden};
}
(async()=>{
  for (const path of ['/health','/ready']) assert.equal((await get(path)).status,200);
  const rules=await get('/robots.txt'), sitemap=await get('/sitemap.xml');
  assert.equal(rules.status,200);
  assert.equal(sitemap.status,200);
  assert.equal(rules.body.includes('Sitemap: '+base+'/sitemap.xml'),published);
  assert.equal(/^Disallow:\s*\/\s*$/m.test(rules.body),!published);
  assert.deepEqual([...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(x=>x[1]).sort(),
    published?paths.map(path=>base+path).sort():[]);
  for (const path of published?paths:['/']) {
    const {body,hidden,status}=await get(path);
    assert.equal(status,200);
    assert.equal(hidden,!published);
    if (published) {
      assert.ok(body.includes('rel="canonical" href="'+base+path+'"'));
      assert.doesNotMatch(body,/name="robots"[^>]+noindex/i);
      const schema=JSON.parse(body.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
      assert.ok(schema['@graph'].some(n=>n.legalName==='EYE KART HEALTHCARE LIMITED'));
    }
  }
  for(const path of ['/admin','/api/admin/overview','/api/orders','/api/appointments','/index.html']) {
    const result=await get(path);
    assert.equal(result.hidden,true);
    if(path.startsWith('/api/'))assert.equal(result.status,403);
  }
  const analytics=await get('/api/analytics/eligible');
  assert.equal(JSON.parse(analytics.body).enabled,false);
  console.log('Passed',published?'published':'pre-activation','checks. Index coverage requires Search Console.');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
