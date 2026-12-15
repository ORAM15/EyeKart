const {chromium}=require('playwright'),a=require('assert/strict');
(async()=>{
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM});try {
const p=await b.newPage();p.on('pageerror',e=>console.log(e.message));await p.setContent('<html data-ek-film="playing" data-spexlens-aurora="daylight"><body><div class="group" data-sku="EK-804">Test</div><div data-product-reviews data-sku="EK-902"></div><section hidden id="checkout-review"></section><select id="tracking-order"><option>abcd1234-1111-1111-1111-111111111111</option></select><p id="vtoLiveStatus">Camera off</p></body></html>');
await p.addScriptTag({path:'assets/js/storefront-signals.js'});
const events=await p.evaluate(async()=>{
const wait=()=>new Promise(r=>setTimeout(r,100));
const events=[];const emit=(...args)=>events.push(args);
const measure=()=>dispatchEvent(new CustomEvent('spexlens:measure',{detail:emit}));
measure();measure();await wait();
const doc=document.documentElement;
delete doc.dataset.ekFilm;doc.dataset.spexlensAurora='done';dispatchEvent(new Event('eyekart:opening-finished'));
dispatchEvent(new Event('eyekart:verified-product'));
document.querySelector('#checkout-review').hidden=false;
document.querySelector('#tracking-order').dataset.loaded='true';
window.spexlensCartAddition('EK-902',1);
window.spexlensCartAddition('medical test',1);
document.querySelector('#vtoLiveStatus').textContent='Camera on';await wait();
document.querySelector('#vtoLiveStatus').textContent='Camera off';await wait();
dispatchEvent(new Event('spexlens:stop'));
document.querySelector('#vtoLiveStatus').textContent='Camera on';await wait();
return events;});
console.log(events);
a.deepEqual(events.map(e=>e[0]).sort(),['add_to_cart','view_item','view_item_list','begin_checkout','try_on_start','try_on_stop','purchase','aurora_start','aurora_complete'].sort());
}finally{await b.close()}})();
