(() => {
  'use strict';
  const page = document.currentScript.dataset.page;
  const host = 'https://eyekart-web.onrender.com';
  const preference = 'spexlens.analytics.v1';
  const sessionKey = 'spexlens.analytics.session.v1';
  // Treat the stream state as opaque. Never accept cookie names or attributes.
  const validState = value => typeof value === 'string' && /^GS[0-9][.][A-Za-z0-9.$%_-]{1,480}$/.test(value);
  function clearSession() {
    try { localStorage.removeItem(sessionKey); } catch { /* Storage may be blocked. */ }
  }
  function sessionFor(client) {
    try {
      const saved = JSON.parse(localStorage.getItem(sessionKey));
      if (saved?.client === client && validState(saved.value)) return saved.value;
    } catch { /* Private browsing or invalid state starts a fresh session. */ }
  }
  const preview = location.pathname === '/privacy-preview' && document.currentScript.dataset.preview === 'offline';
  const allowed = ['https://spexlens.com','https://www.spexlens.com'].includes(location.origin);
  if ((!allowed && !preview) || window !== top || document.getElementById('spexlens-privacy')) return;

  function read() {
    try {
      const choice = JSON.parse(localStorage.getItem(preference));
      if (choice?.until > Date.now() && (choice.client === null || /^[a-f0-9]{32}$/.test(choice.client))) return choice;
    } catch { /* Blocked storage always defaults to off. */ }
  }
  function source() {
    try {
      const h = new URL(document.referrer).hostname;
      if (/^(www\.)?spexlens\.com$/.test(h)) return 'internal';
      for (const site of ['google','bing','instagram','facebook']) {
        if (h === site+'.com' || h.endsWith('.'+site+'.com') || (site === 'google' && h.endsWith('.google.co.ke'))) return site;
      }
      return 'referral';
    } catch { return 'direct'; }
  }
  const seen = new Set();
  let active, frame, port, timer, signals;
  function stop() {
    active = null;
    clearTimeout(timer);
    window.dispatchEvent(new Event('spexlens:stop'));
    port?.close();
    frame?.remove();
  }
  async function purchase(id, send) {
    if (page !== 'store' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return;
    const res = await fetch('/api/analytics/purchase/'+id, {cache:'no-store',referrerPolicy:'no-referrer'});
    if (res.status !== 200) return;
    const {transaction_id,items,value,currency} = await res.json();
    if (!/^[a-f0-9]{64}$/.test(transaction_id) || currency !== 'KES' || !Number.isFinite(value) || value <= 0 ||
        !Array.isArray(items) || !items.length || !items.every(i => /^EK-\d{3}$/.test(i.item_id) && Number.isSafeInteger(i.quantity) && i.quantity>0)) return;
    const key = 'spexlens.counted.' + transaction_id;
    if (localStorage.getItem(key)) return;
    if (send('purchase',{transaction_id,currency,value,items:items.map(({item_id,quantity})=>({item_id,quantity}))})) {
      localStorage.setItem(key,'1');
    }
  }
  function start(client) {
    if (active || preview || !allowed || !client) return;
    const generation = active = {};
    const current = () => active === generation && read()?.client === client;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({data}) => {
      if (!current() || !validState(data)) return;
      try {
        localStorage.setItem(sessionKey, JSON.stringify({client, value:data}));
      } catch { /* Measurement must not interrupt shopping. */ }
    };
    const send = (name,params={}) => {
      if (!current()) return false;
      port.postMessage({name,params});
      return true;
    };
    function emit(name,sku,quantity=1) {
      if (!current()) return;
      if (name === 'purchase') return void purchase(sku,send).catch(()=>{});
      if (['view_item','view_item_list','add_to_cart'].includes(name)) {
        if (typeof sku !== 'string' || !/^EK-\d{3}$/.test(sku) || !Number.isSafeInteger(quantity) || quantity<1 || quantity>99) return;
        if (name !== 'add_to_cart' && seen.has(name+sku)) return;
        seen.add(name+sku);
        send(name,{items:[{item_id:sku,quantity}]});
      } else if (['try_on_start','try_on_stop','aurora_start','aurora_skip','aurora_complete','begin_checkout'].includes(name)) send(name);
    }
    if (page !== 'store' && !seen.has('visit')) {
      seen.add('visit');
      send('page_view');
    }
    frame = document.createElement('iframe');
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden','true');
    frame.style.cssText='position:fixed;left:-10px;top:0;width:2px;height:2px;border:0;pointer-events:none';
    frame.title = 'Site analytics';
    frame.credentialless = true;
    frame.sandbox = 'allow-scripts allow-same-origin';
    frame.allow = "camera 'none'; microphone 'none'; geolocation 'none'";
    frame.referrerPolicy = 'no-referrer';
    frame.onload = () => {
      if (!current()) return;
      frame.contentWindow.postMessage({client,page,source:source(),session:sessionFor(client)},host,[channel.port2]);

    };
    frame.src = host+'/api/analytics/frame';
    document.body.append(frame);
    signals ||= new Promise(resolve=>{
      const file = document.createElement('script');
      file.src = '/assets/js/storefront-signals.js';
      file.onload = resolve;
      document.head.append(file);
    });
    signals.then(()=>{if(current()) window.dispatchEvent(new CustomEvent('spexlens:measure',{detail:emit}));});
    const expire = () => {
      if (!current()) {
        if (!read()?.client) clearSession();
        return stop();
      }
      timer = setTimeout(expire,Math.min(86400000,read().until-Date.now()));
    };
    expire();
  }
  async function init() {
    if (!preview) {
      const response = await fetch('/api/analytics/eligible',{cache:'no-store',referrerPolicy:'no-referrer'});
      if (!response.ok || (await response.json()).enabled !== true) return;
    }
    const box=document.createElement('aside');
    box.id='spexlens-privacy';
    box.setAttribute('aria-label','Analytics preferences');
    const ui=box.attachShadow({mode:'open'});
    ui.innerHTML=`<style>
      :host{position:fixed;left:16px;bottom:calc(58px + env(safe-area-inset-bottom));z-index:10001;color:#14293b;font:14px/1.5 system-ui;text-align:left}
      :host([hidden]),[hidden]{display:none!important}
      section{width:min(364px,calc(100vw - 32px));box-sizing:border-box;padding:20px;background:#fffefa;border:1px solid #d9deda;border-radius:16px;box-shadow:0 6px 28px #081b3426;max-height:75vh;overflow:auto}
      strong{font:normal 23px Georgia,serif}p{margin:10px 0 16px}div{display:flex;gap:8px}
      button{cursor:pointer;flex:1;min-height:44px;border-radius:9px;border:1px solid #647184;background:#fffefa;color:#14293b;font:600 13px system-ui}
      button:hover{background:#e5f1ee}button:focus-visible{outline:3px solid #018279;outline-offset:2px}
      #edit{font-size:12px;padding:0 12px;min-height:34px;border-radius:18px}
      @media(max-width:700px){:host{bottom:calc(82px + env(safe-area-inset-bottom))} :host([data-expanded]){bottom:calc(146px + env(safe-area-inset-bottom))} section{max-height:calc(100dvh - 165px)}}
      @media(prefers-color-scheme:dark){section,button{color:#f4f6fa;background:#102539;border-color:#698092}button:hover{background:#224157}}
    </style>
    <button id="edit" hidden>Cookie settings</button>
    <section><strong>Analytics preferences</strong><p></p>
    <div><button id="no">Decline</button><button id="yes">Allow analytics</button></div></section>`;
    const edit=ui.querySelector('#edit'),panel=ui.querySelector('section'),no=ui.querySelector('#no');
    const show=open=>{
      box.toggleAttribute('data-expanded',open);
      edit.hidden=open; panel.hidden=!open;
      no.textContent=read()?.client?'Withdraw':'Decline';
      ui.querySelector('p').textContent=(preview?'Preview only. No data is sent. ':'')+
        'May we use Google Analytics cookies to measure visits, product views, try-on activity and purchases? We exclude camera images and prescription details. You can change your choice anytime.';
    };
    edit.onclick=()=>{show(true);no.focus();};
    function decide(allow) {
      if (allow && active) { show(false); edit.focus(); return; }
      stop();
      const client=allow ? crypto.randomUUID().replaceAll('-','') : null;
      try {
        localStorage.removeItem(sessionKey);
        localStorage.setItem(preference,JSON.stringify({client,until:Date.now()+180*86400000}));
        if (!allow) for (const key of Object.keys(localStorage)) if(key.startsWith('spexlens.counted.')) localStorage.removeItem(key);
      } catch {
        ui.querySelector('p').textContent = 'Browser storage is unavailable. Analytics is off for this visit.';
        return;
      }
      show(false);edit.focus();
      if (read()?.client === client) start(client);
    }
    no.onclick=()=>decide(false);
    ui.querySelector('#yes').onclick=()=>decide(true);
    ui.addEventListener('keydown',e=>{
      if (e.key === 'Escape') {show(false);edit.focus();}
    });
    function sync() {
      const choice=read();
      if (!choice?.client) clearSession();
      show(!choice);
      if (choice?.client) start(choice.client); else stop();
    }
    const syncVisibility=()=>{box.hidden=!!document.documentElement.dataset.ekFilm;};
    new MutationObserver(syncVisibility).observe(document.documentElement,{attributes:true,attributeFilter:['data-ek-film']});
    syncVisibility();document.body.append(box);
    addEventListener('storage',e=>{if(!e.key || e.key===preference){stop();sync();}});
    addEventListener('pagehide',stop);
    addEventListener('pageshow',async e=>{
      if (!e.persisted) return;
      try {
        if (preview || (await (await fetch('/api/analytics/eligible',{cache:'no-store',referrerPolicy:'no-referrer'})).json()).enabled === true) sync();
      } catch { /* An offline or unverified restore stays paused. */ }
    });
    sync();
  }
  init().catch(()=>{});
})();
