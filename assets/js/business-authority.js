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
      note: 'Current customer-facing brand, configurable domain, location, and official Gmail confirmed by business owner for website use.'
    },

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
      permanentLogoAndStudioPhotography: false // Temporary Spexlens typographic wordmark active; legacy UI-mockup thumbnails flagged for studio replacement
    },

    normalizePublicBrand: normalizePublicBrand
  };

  global.SpexlensBusinessAuthority = authority;
  // Backward-compatible global alias for internal modules
  global.EyeKartBusinessAuthority = authority;
})(typeof window !== 'undefined' ? window : global);
