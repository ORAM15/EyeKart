// Offline after downloading the Schema.org vocabulary. No account, network or database required.
// node tests/seo/vocabulary.cjs path/to/schemaorg-current-https.jsonld
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { paths,graph } = require('../../server/src/identity');
const vocab = JSON.parse(fs.readFileSync(process.argv[2],'utf8'))['@graph'];
const defs = new Map(vocab.map(node=>[node['@id'],node]));
const asList = value => value == null ? [] : [value].flat();
function isType(id, type) {
  return id === type || asList(defs.get(id)?.['rdfs:subClassOf']).some(p=>isType(p['@id'],type));
}
const types=new Set(), keys=new Set();
for (const path of paths) {
  const nodes=graph(path)['@graph'];
  const ids=new Map(nodes.map(node=>[node['@id'],node]));
  assert.equal(ids.size,nodes.length,'duplicate entity ID');
  function check(node) {
    const type='schema:'+node['@type'];
    assert.ok(defs.has(type),type);
    types.add(type);
    for (const [key,value] of Object.entries(node)) {
      if (key.startsWith('@')) continue;
      keys.add(key);
      const prop=defs.get('schema:'+key);
      assert.ok(prop,key);
      const domains=asList(prop['schema:domainIncludes']);
      const ranges=asList(prop['schema:rangeIncludes']);
      assert.ok(domains.some(d=>isType(type,d['@id'])),type+' cannot use '+key);
      for (const v of asList(value)) {
        if (typeof v === 'object') {
          const target=v['@type'] ? v : ids.get(v['@id']);
          assert.ok(target,'unresolved reference');
          assert.ok(ranges.some(r=>isType('schema:'+target['@type'],r['@id'])),key+' relation to '+target['@type']);
          if (v['@type']) check(v);
        } else {
          const candidates = typeof v === 'number' ? ['Integer','Number'] :
            v.startsWith('https://') ? ['URL','Text','Thing'] :
            /^\d{4}-\d{2}-\d{2}$/.test(v) ? ['Date'] : ['Text'];
          assert.ok(ranges.some(r=>candidates.includes(r['@id'].slice(7))),key+' range');
        }
      }
    }
  }
  nodes.forEach(check);
}
console.log(paths.length,'graphs,',types.size,'types,',keys.size,'properties. References, vocabulary, domains and ranges passed.');
