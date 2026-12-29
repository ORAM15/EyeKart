/**
 * Spexlens Frontend Business Source of Truth
 *
 * CRITICAL BUSINESS INVARIANTS:
 * 1. Maintain strict distinction between LEGAL / REGISTRATION information and CURRENT CUSTOMER-FACING business information.
 * 2. Do NOT treat 2022 registered-office address as current customer-facing store/clinic address.
 * 3. Do NOT invent telephone numbers, WhatsApp numbers, doctor names, branches, courier partners, or merchant IDs.
 * 4. KRA REGISTRATION ≠ LIVE eTIMS INTEGRATION.
 */
(function (global) {
  'use strict';

  var LEGAL_ENTITY_NAME = 'EYE KART HEALTHCARE LIMITED';
  var TRADING_NAME = 'Spexlens';
  var ATELIER_NAME = 'Spexlens Nairobi Atelier';
  var activeOrigin = (typeof window !== 'undefined' && window.location && window.location.origin)
    ? window.location.origin
    : 'https://spexlens.com';

  function normalizePublicBrand(value) {
    if (typeof value !== 'string') return value;
    if (/EYE\s*KART\s+HEALTHCARE\s+LIMITED/i.test(value)) {
      return value;
    }
    var trimmed = value.trim();
    if (!trimmed) return value;
    if (/^eyekart\s+nairobi\s+atelier$/i.test(trimmed)) return ATELIER_NAME;
    if (/^eyekart\s+optical\s+clinic$/i.test(trimmed)) return TRADING_NAME + ' Optical Clinic';
    if (/^eyekart$/i.test(trimmed)) return TRADING_NAME;
    return value.replace(/\bEyeKart\b/gi, TRADING_NAME);
  }

  var BRAND_ASSETS = {
    emblemViewBox: '0 0 638 430',
    emblemPathD: 'M0.9 1L144.35 1L296.2 169.75C260.4 159.1 226.2 151 183.25 151.1L144.65 151.1ZM637.1 1L493.65 1L341.8 169.75C377.6 159.1 411.8 151 454.75 151.1L493.35 151.1ZM152 288.4L261.9 288.4L135.26 428.9L12.2 428.9ZM486 288.4L376.1 288.4L502.74 428.9L625.8 428.9ZM108.6 177.1C129.4 172.1 180.65 171.35 198.95 173C260.5 168.1 280.5 210.6 319 207.6C357.5 210.6 377.5 168.1 439.05 173C457.35 171.35 508.6 172.1 529.4 177.1C432.15 171.6 339.2 189.3 380.5 271.2C359.45 244.85 349.1 223.1 319 220.1C288.9 223.1 278.55 244.85 257.5 271.2C298.8 189.3 205.85 171.6 108.6 177.1Z',
    emblemBlackSvg: '/assets/images/spexlens-emblem-black.svg',
    emblemWhiteSvg: '/assets/images/spexlens-emblem-white.svg',
    wordmarkLightSvg: '/assets/images/spexlens-wordmark.svg',
    wordmarkDarkSvg: '/assets/images/spexlens-wordmark-white.svg',
    emblemPng64: '/assets/images/spexlens-emblem-64.png',
    emblemPng192: '/assets/images/spexlens-emblem-192.png',
    emblemPng512: '/assets/images/spexlens-emblem-512.png',
    ogImage: '/assets/images/spexlens-og-share.png',
    appleTouchIcon: '/assets/icons/apple-touch-icon.png',
    icon192: '/assets/icons/icon-192.png',
    icon512: '/assets/icons/icon-512.png',
    iconMaskable512: '/assets/icons/icon-maskable-512.png',
    faviconIco: '/favicon.ico',
    manifest: '/assets/manifest.webmanifest'
  };

  var authority = {
    // 1. LEGAL / REGISTRATION INFORMATION
    legal: {
      legalEntityName: LEGAL_ENTITY_NAME,
      companyNumber: 'PVT-8LU79RXX',
      incorporationDate: '2022-05-05',
      jurisdiction: 'Kenya',
      taxObligation: 'Company Income Tax (Active)',
      note: 'Authoritative historical/legal company registration information. Distinct from current customer-facing address and public brand.'
    },

    // 2. CURRENT CUSTOMER-FACING BUSINESS INFORMATION (Provided by the Business Owner)
    customerFacing: {
      businessLocation: 'Corner Plaza Building, 4th Floor, Westlands, Nairobi, Kenya',
      contactEmail: 'spexlens1@gmail.com',
      tradingName: TRADING_NAME,
      atelierName: ATELIER_NAME,
      tagline: 'Nairobi Atelier',
      domain: 'spexlens.com',
      domainConnected: false,
      activeOrigin: activeOrigin,
      website: 'https://spexlens.com',
      copyrightLine: '© 2025 Spexlens • EYE KART HEALTHCARE LIMITED. All Rights Reserved.',
      emblemUrl: BRAND_ASSETS.emblemBlackSvg,
      emblemInverseUrl: BRAND_ASSETS.emblemWhiteSvg,
      logoUrl: BRAND_ASSETS.wordmarkLightSvg,
      logoInverseUrl: BRAND_ASSETS.wordmarkDarkSvg,
      note: 'Current customer-facing brand, configurable domain, location, and official Gmail confirmed by business owner for website use.'
    },

    brandAssets: BRAND_ASSETS,

    // 3. UNCONFIRMED ITEMS (Flagged for business owner confirmation; do not treat placeholders as live verified facts)
    unconfirmed: {
      telephone: null, // Storefront placeholder '+254 700 393 527' awaits owner confirmation
      whatsApp: null, // Storefront placeholder '254700393527' awaits owner confirmation
      openingHours: null, // Displayed hours ('Mon–Sat 08:30–19:30 | Sun 10:00–17:00') await owner confirmation
      additionalBranches: null, // 4 clinic lounges (Westlands Square, Sarit Centre, Junction Mall, Village Market) are dev scaffolding beyond Corner Plaza
      optometristNames: null, // Clinician names & OCK numbers (Dr. Farida Maina, Dr. Kevin Omondi, OCK-0512, OCK-7729) are test placeholders
      courierPartners: null, // Delivery SLAs & courier riders await logistics confirmation
      mpesaPaybill: null, // Displayed Till '889211' is a demo placeholder awaiting Safaricom Business onboarding
      kraPinAndEtims: null, // Sample KRA PIN 'P051289410Z' and eTIMS serials are test placeholders
      liveEtimsIntegration: false,
      spexlensDomainConnected: false, // spexlens.com DNS/TLS cutover pending; current hosted origin remains active
      permanentLogoAndStudioPhotography: false // Approved Spexlens emblem/wordmark active; legacy UI-mockup thumbnails flagged for studio replacement
    },

    normalizePublicBrand: normalizePublicBrand
  };

  global.SpexlensBusinessAuthority = authority;
  // Backward-compatible global alias for internal modules
  global.EyeKartBusinessAuthority = authority;
})(typeof window !== 'undefined' ? window : global);
