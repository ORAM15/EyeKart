'use strict';

// Only owner-approved public copy belongs here. No request data, CMS content or private records.
const origin = 'https://spexlens.com';
const email = 'spexlens1@gmail.com';
const company = 'EyeKart Healthcare Limited';
const directory = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_';
const catalog = directory + 'optical_catalog_faceted_filters/code.html';
const studio = directory + 'live_camera_virtual_try_on_vto_studio/code.html';
const summary = 'Spexlens is a Kenyan eyewear brand operated by EyeKart Healthcare Limited, incorporated in Kenya on 5 May 2022. Based in Nairobi, Spexlens brings together contemporary eyewear and digital Virtual Try-On.';
const photo = '/assets/img/hero-carousel-01-gold-titanium-woman.webp';
const icon = '/assets/icons/icon-512.png';
const pages = {
  '/': {name:'Home', title:'Spexlens Kenya | Eyewear & Virtual Try-On in Nairobi', description:'Explore eyewear from Spexlens, a brand of EyeKart Healthcare Limited in Nairobi, Kenya. Compare frames in 3D or try a pair on virtually.'},
  '/about': {
    name:'About Spexlens', title:'About Spexlens | Kenyan eyewear by EyeKart Healthcare', type:'AboutPage',
    description:'Meet Spexlens, the Nairobi eyewear brand bringing frame discovery and virtual try-on together. Learn about our relationship with EyeKart Healthcare Limited.',
    heading:'A closer look at Spexlens', intro:summary, image:photo, alt:'A fine gold frame with softly rounded corners',
    sections:[
      ['Start with a silhouette','A round frame follows a softer line. An angular frame draws attention to the brow. Explore the collection by shape, then rotate a frame to see the bridge and temples in profile.'],
      ['See the difference','Take two frames you like into <a href="/virtual-try-on">Virtual Try-On</a>. Keep your head position and lighting the same as you switch between them. A small change in rim width can change how a frame looks.'],
      ['The company behind the brand','<a href="/company">EyeKart Healthcare Limited</a> operates this website. You can explore the collection now. Online orders and appointments are closed during the preview.']
    ], cta:[catalog,'Explore the collection']
  },
  '/company': {
    name:company, title:'EyeKart Healthcare Limited | The company behind Spexlens', type:'AboutPage',
    description:'EyeKart Healthcare Limited was incorporated in Kenya on 5 May 2022. It operates Spexlens, the Nairobi eyewear brand at spexlens.com.',
    heading:company, intro:'EyeKart Healthcare Limited is the Kenyan company behind Spexlens. We use the Spexlens name for our eyewear collection and virtual try-on experience.',
    sections:[
      ['5 May 2022','EYE KART HEALTHCARE LIMITED was incorporated in the Republic of Kenya as a private limited company under the Companies Act, 2015. This date marks the incorporation of the company.'],
      ['Our presence in Nairobi','Spexlens is based in Nairobi, Kenya. <a href="/">spexlens.com</a> is the official website for the brand. For enquiries about visiting in person, please <a href="/contact">contact us</a> before travelling.'],
      ['Recognising our brand','“EyeKart Healthcare Limited” is how we write our corporate name in public. “Spexlens” is the name you will see as you browse frames. For company correspondence, please use the legal name above.']
    ], cta:['/about','Discover Spexlens']
  },
  '/contact': {
    name:'Contact', type:'ContactPage', title:'Contact Spexlens | EyeKart Healthcare Limited, Nairobi',
    description:'Contact Spexlens in Nairobi, Kenya for frame enquiries, virtual try-on support or questions for EyeKart Healthcare Limited.',
    heading:'Contact Spexlens', intro:'For questions about a frame, the website or EyeKart Healthcare Limited, email our Nairobi team.',
    sections:[
      ['Email us','<a href="mailto:'+email+'">'+email+'</a>'],
      ['Questions about a frame','Include the frame name or the code shown on its product page. If you need help with Virtual Try-On, include your browser and device type. Please leave out face photos, prescriptions, payment details and medical records.'],
      ['Visiting in Nairobi','Please email us to confirm the current location and visiting hours before you travel. This site does not take appointments.']
    ], cta:['/faq','Read common questions']
  },
  '/virtual-try-on': {
    name:'Virtual Try-On', title:'Virtual Try-On for eyewear in Kenya | Spexlens',
    description:'Preview glasses with your camera or a photo on your device. Learn how Spexlens Virtual Try-On works, how to switch frames and how to stop the camera.',
    heading:'Try a frame on virtually', intro:'See how different shapes sit against your face. Start with one pair and switch to another without losing your point of view.',
    image:'/assets/img/hero-carousel-02-black-acetate-man.webp',alt:'A bold dark acetate frame seen from the front',
    sections:[
      ['Choose a frame','Open a frame from the <a href="'+catalog+'">collection</a> and select Try On, or start directly in the studio.'],
      ['Choose your view','Start the camera and grant permission when prompted, or choose a photo on your device. Face the light, take off any glasses and look straight ahead. Switch frames to compare their shapes.'],
      ['What happens on your device','The studio uses facial landmarks to position a digital frame as you move. It processes the camera image or selected photo in your browser. Use Stop camera when finished. <a href="/privacy">Read about privacy</a>.'],
      ['Fit and prescription','The preview is a visual guide. It cannot determine your prescription, take clinical measurements or guarantee a physical fit. Ask an optical professional to check fit and vision requirements.']
    ], cta:[studio,'Open the try-on studio']
  },
  '/faq': {
    name:'FAQ',title:'Questions about eyewear and Virtual Try-On | Spexlens Kenya',
    description:'Find out who operates Spexlens, how to compare frames, what the preview prices mean and how to use Virtual Try-On without a camera.',
    heading:'Common questions',intro:'A guide to exploring the Spexlens collection from your phone or computer.',
    sections:[
      ['Who operates Spexlens?','<a href="/company">EyeKart Healthcare Limited</a>, a Kenyan private limited company incorporated on 5 May 2022, operates Spexlens. The brand is based in Nairobi.'],
      ['Can I buy a frame online?','The collection is open for browsing and virtual try-on. Prices are examples. Online payments, orders and appointments are closed.'],
      ['Can I try on glasses without camera access?','Yes. Choose Upload photo in the <a href="/virtual-try-on">try-on studio</a> or explore the product images without sharing a photo.'],
      ['How can I compare sizes?','If a frame shows three measurements, they normally indicate lens width, bridge width and temple length in millimetres. Compare them with a pair you already wear. An optical professional can help confirm fit.'],
      ['Where can I visit?','<a href="/contact">Email our Nairobi team</a> for current visitor information before travelling.']
    ], cta:['/contact','Contact Spexlens']
  },
  '/privacy': {
    name:'Privacy', title:'Privacy and camera use | Spexlens Kenya',
    description:'How Spexlens handles camera access, photos, local storage, analytics choices and email enquiries. Contact EyeKart Healthcare Limited about your privacy.',
    heading:'Privacy and your choices',intro:'EyeKart Healthcare Limited operates Spexlens in Kenya. This notice covers the public browsing and try-on experience.',
    sections:[
      ['Browsing','Serving the site involves processing your IP address, requested pages and browser information. Our hosting provider, Render, processes requests for delivery and security. Some pages request fonts from Google. Service providers may process requests outside Kenya.'],
      ['Camera and photos','Virtual Try-On starts the camera only after you choose to use it and your browser permits access. The studio processes face landmarks and photos on your device. It does not upload them to our server. Stop the camera in the studio or revoke access in your browser.'],
      ['Browser storage and analytics','The site uses browser storage for choices such as theme, intro playback and selected frames. You can remove this data in your browser. Optional measurement is disabled in the preview. If enabled later, the analytics controls will let you accept, decline or withdraw consent.'],
      ['Email and your rights','If you email us, we receive your email address and message through Gmail to handle your enquiry. Please avoid sending sensitive information. For access, correction, objection or deletion requests, contact <a href="mailto:'+email+'">'+email+'</a>. You may also raise concerns with Kenya’s Office of the Data Protection Commissioner.']
    ], cta:['/contact','Contact the team']
  },
  '/terms': {
    name:'Site terms', title:'Website terms and preview information | Spexlens',
    description:'Read the terms for browsing the Spexlens eyewear preview, using virtual try-on and contacting EyeKart Healthcare Limited in Kenya.',
    heading:'Using this website',intro:'This website is operated by EyeKart Healthcare Limited, Kenya. The following terms describe the current public preview.',
    sections:[
      ['The collection','Frames, measurements, colours, prices and availability shown are illustrative. Screens and lighting affect how a frame appears. The website does not accept orders, payments or appointment bookings.'],
      ['Optical information','The site offers styling and visual comparisons. For eye health concerns, prescriptions and clinical measurements, consult a qualified professional. Do not send prescriptions through this website or by email.'],
      ['Using the studio','Use your own image or one you have permission to use. You can browse without a camera. See <a href="/privacy">privacy and camera use</a> for details.'],
      ['Questions','These terms do not limit rights protected by applicable Kenyan law. Please <a href="/contact">contact us</a> if information here appears incorrect.']
    ], cta:['/','Back to Spexlens']
  }
};

const paths = Object.keys(pages);
const info = paths.slice(1);
const esc = s => s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ref = id => ({'@id': origin + '/#' + id});
function graph(path) {
  const page = pages[path], url = origin + path;
  const nodes = [
    {'@type':'Organization', ...ref('organization'), name:company, legalName:'EYE KART HEALTHCARE LIMITED',
      foundingDate:'2022-05-05', url:origin+'/company', email, brand:ref('brand'),
      location:{'@type':'City', name:'Nairobi',containedInPlace:{'@type':'Country', name:'Kenya'}},
      contactPoint:{'@type':'ContactPoint',email,contactType:'General enquiries',url:origin+'/contact'}},
    {'@type':'Brand',...ref('brand'),name:'Spexlens',url:origin+'/',logo:origin+icon},
    {'@type':'WebSite',...ref('website'),name:'Spexlens',url:origin+'/',inLanguage:'en-KE',publisher:ref('organization'),about:ref('brand')},
    {'@type':page.type||'WebPage','@id':url+'#page',url,name:page.title,description:page.description,inLanguage:'en-KE',
      isPartOf:ref('website'),publisher:ref('organization'),about:ref(path==='/company'?'organization':'brand'),
      ...(path==='/'?{}:{breadcrumb:{'@id':url+'#breadcrumb'}})}
  ];
  if (path!=='/') nodes.push({'@type':'BreadcrumbList','@id':url+'#breadcrumb',itemListElement:[
    {'@type':'ListItem',position:1,name:'Spexlens',item:origin+'/'},
    {'@type':'ListItem',position:2,name:page.name,item:url}
  ]});
  return {'@context':'https://schema.org','@graph':nodes};
}
function metadata(path) {
  const page=pages[path], title=esc(page.title), description=esc(page.description), url=origin+path;
  return `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<link rel="icon" type="image/png" sizes="512x512" href="${icon}">
<meta property="og:site_name" content="Spexlens"><meta property="og:locale" content="en_KE">
<meta property="og:type" content="website"><meta property="og:url" content="${url}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:image" content="${origin+icon}"><meta property="og:image:alt" content="Spexlens emblem">
<meta name="twitter:card" content="summary"><meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${origin+icon}">
<script type="application/ld+json">${JSON.stringify(graph(path)).replaceAll('<','\\u003c')}</script>`;
}

const links = list => list.map(path=>`<a href="${path}">${esc(pages[path].name)}</a>`).join('');
const mark = '<img class="identity-mark" width="178" height="41" alt="Spexlens" src="/assets/images/spexlens-wordmark.svg">';
const footer = `<footer class="identity-footer">
<div class="identity-wrap"><div class="identity-signature"><a href="/">${mark}</a>
<p>Spexlens — A brand of <a href="/company">EyeKart Healthcare Limited</a>, Kenya.</p></div>
<nav aria-label="About and support">${links(info)}</nav></div></footer>`;
const style = '<link rel="stylesheet" href="/assets/css/spexlens-identity.css">';
function render(path) {
  const p=pages[path];
  const image=p.image ? `<img class="identity-portrait" src="${p.image}" alt="${p.alt}" fetchpriority="high">` : '';
  return `<!doctype html><html lang="en-KE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${metadata(path)}${style}<script src="/assets/js/spexlens-identity.js" defer></script></head>
<body class="identity"><a class="skip" href="#main">Skip to content</a>
<header><div class="identity-wrap"><a href="/" aria-label="Spexlens home">${mark}</a>
<nav aria-label="Primary"><a href="${catalog}">Collection</a><a href="/virtual-try-on">Virtual Try-On</a><a href="/contact">Contact</a></nav>
<button hidden type="button" id="appearance">Dark theme</button></div></header>
<main id="main" class="identity-wrap"><nav class="crumb" aria-label="Breadcrumb"><a href="/">Spexlens</a><span aria-hidden="true">/</span><span aria-current="page">${esc(p.name)}</span></nav>
<div class="identity-layout"><div class="identity-lead">
<h1>${esc(p.heading)}</h1><p>${esc(p.intro)}</p>
<a class="identity-button" href="${p.cta[0]}">${esc(p.cta[1])} <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6"/></svg></a>
${image}</div>
<div class="identity-sections">${p.sections.map(([title,text])=>path==='/faq'
  ? `<details><summary>${esc(title)}</summary><p>${text}</p></details>`
  : `<section><h2>${esc(title)}</h2><p>${text}</p></section>`).join('')}</div></div>
</main>${footer}</body></html>`;
}

// Keep session bypass limited to exact registered public GET/HEAD handlers.
function isInfo(req) {
  return ['GET','HEAD'].includes(req.method) && info.includes(req.routeOptions.url);
}
function register(app) {
  for (const path of info) {
    const html=render(path);
    app.get(path, async (_,reply)=>reply.type('text/html; charset=utf-8').header('Cache-Control','no-cache').send(html));
  }
}
function decorate(html,home) {
  let page = html.replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/i, footer)
    .replace(/<\/head>/i,style+'</head>');
  if (!home) return page;
  // Replace the legacy metadata, including the relative social image, exactly once.
  return page.replace(/<title>[^<]*<\/title>/i,metadata('/'))
    .replace(/<!-- SEO \(J03a\)[\s\S]*?(?=<meta name="theme-color")/,'')
    .replace(/<\/main>/i,`<section class="identity-about" aria-labelledby="identity-title">
      <h2 id="identity-title">Spexlens in Nairobi</h2><p>${summary}</p>
      <a href="/about">About Spexlens</a> · <a href="/virtual-try-on">How Virtual Try-On works</a>
      </section></main>`);
}

const resources = ['/robots.txt','/sitemap.xml','/favicon.ico',icon,photo,pages['/virtual-try-on'].image,
  '/assets/images/spexlens-wordmark.svg','/assets/images/spexlens-black.svg','/assets/images/spexlens-white.svg'];
function searchPolicy(config,browseEnabled,env=process.env) {
  // A deployment on a preview hostname must never publish the production sitemap.
  const active = env.SPEXLENS_PUBLIC_SEARCH === 'true' && env.PUBLIC_SITE_ORIGIN === origin &&
    config.isProd && config.mode === 'live' && !config.isDemo && (!config.prelaunch || browseEnabled);
  const publicHost = req => active && req.headers.host === 'spexlens.com';
  const eligible = (req,status) => publicHost(req) && ['GET','HEAD'].includes(req.method) &&
    [200,206,304].includes(status) && (paths.includes(req.url) || resources.includes(req.url));
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths.map(p=>`  <url><loc>${origin+p}</loc></url>`).join('\n') + '\n</urlset>\n';
  const robots = `User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin
Disallow: /assets/admin/
Disallow: /Stitch/assets/admin/
Sitemap: ${origin}/sitemap.xml
`;
  return { publicHost,eligible,sitemap,robots };
}
module.exports = { register, isInfo, decorate, searchPolicy, paths, graph };
