'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync(require.resolve('../../assets/js/measurement-frame.js'), 'utf8');

function frame(session, blocked = false) {
  const sent = [], writes = [], parent = {};
  let handshake, change;
  const context = {
    parent,
    location: {origin:'https://eyekart-web.onrender.com'},
    addEventListener: (_, fn) => { handshake = fn; },
    removeEventListener() {},
    document: {
      createElement: () => ({}), head: {append() {}},
      set cookie(value) {
        if (blocked) throw new Error('No access');
        writes.push(value);
      }
    },
    cookieStore: {addEventListener: (_, fn) => { change = fn; }}
  };
  context.window = context;
  vm.runInNewContext(code, context);
  handshake({
    origin:'https://spexlens.com', source:parent,
    data:{page:'home', client:'a'.repeat(32), session},
    ports:[{postMessage: value => sent.push(value)}]
  });
  return {writes, sent, change};
}

test('only bounded opaque GA4 stream state crosses the isolated channel', () => {
  const value = 'GS2.1.s123$g1$t124';
  const {writes, sent, change} = frame(value);
  assert.deepEqual(writes, ['_ga_HBTS0V59SP=' + value + '; Path=/; SameSite=None; Secure; Partitioned']);
  change({changed:[
    {name:'eyekart_session', value},
    {name:'_ga', value},
    {name:'_ga_HBTS0V59SP', value:'unrelated'},
    {name:'_ga_HBTS0V59SP', value}
  ]});
  assert.deepEqual(sent,[value]);
  for (const invalid of [undefined, {}, value + '; Domain=example.com', value + 'a'.repeat(500)]) {
    assert.deepEqual(frame(invalid).writes, []);
  }
  assert.deepEqual(frame(value,true).writes, []);
});
