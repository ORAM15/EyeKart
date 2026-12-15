// Loaded only in a separate origin. The frame cannot read the storefront DOM or cookies.
(() => {
  'use strict';
  if (window === parent || location.origin !== 'https://eyekart-web.onrender.com') return;
  const stream = 'G-HBTS0V59SP';
  const pages = ['home','catalog','product','comparison','try-on','store'];
  function start({origin,source,data,ports}) {
    if (source !== parent || !['https://spexlens.com','https://www.spexlens.com'].includes(origin) ||
        !ports[0] || !pages.includes(data?.page) || !/^[a-f0-9]{32}$/.test(data.client)) return;
    removeEventListener('message', start);
    const port = ports[0];
    const layer = window.dataLayer = [];
    function gtag() { layer.push(arguments); }
    const denied = {ad_storage:'denied', ad_user_data:'denied', ad_personalization:'denied'};
    gtag('consent','default',{...denied, analytics_storage:'denied'});
    gtag('consent','update',{...denied, analytics_storage:'granted'});
    const context = {
      send_page_view:false, allow_google_signals:false, allow_ad_personalization_signals:false,
      allow_enhanced_conversions:false, ads_data_redaction:true, cookie_expires:0, cookie_update:false, cookie_domain:'none', cookie_flags:'SameSite=None;Secure;Partitioned',
      client_id:data.client, page_location:'https://spexlens.com/' + (data.page === 'home' ? '' : data.page),
      page_title:'Spexlens', page_referrer:''
    };
    if (['google','bing','instagram','facebook','referral','direct'].includes(data.source)) {
      context.campaign_source = data.source;
      context.campaign_medium = ['google','bing'].includes(data.source) ? 'organic' :
        data.source === 'direct' ? '(none)' : 'referral';
    }
    gtag('set',context);

    gtag('js',new Date());
    gtag('config',stream,context);
    layer.push({"gtm.start":Date.now(),event:"gtm.js"});
    port.onmessage = ({data:event}) => {
      gtag('event',event.name,{...event.params});
    };
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-NZH7X84Z';
    document.head.append(script);
  }
  addEventListener('message',start);
})();
