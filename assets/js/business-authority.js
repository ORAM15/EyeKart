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

  var authority = {
    // 1. LEGAL / REGISTRATION INFORMATION
    legal: {
      legalEntityName: 'EYE KART HEALTHCARE LIMITED',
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
      tradingName: 'Spexlens',
      atelierName: 'Spexlens Nairobi Atelier',
      tagline: 'Nairobi Atelier',
      domain: 'spexlens.com',
      website: 'https://spexlens.com',
      copyrightLine: '© 2025 Spexlens • EYE KART HEALTHCARE LIMITED. All Rights Reserved.',
      note: 'Current customer-facing brand, domain, location, and official Gmail confirmed by business owner for website use.'
    },

    // 3. UNCONFIRMED ITEMS (Awaiting business owner confirmation; do not invent)
    unconfirmed: {
      telephone: null,
      whatsApp: null,
      openingHours: null,
      additionalBranches: null,
      optometristNames: null,
      courierPartners: null,
      mpesaPaybill: null,
      liveEtimsIntegration: false
    }
  };

  global.SpexlensBusinessAuthority = authority;
  // Backward-compatible global alias for internal modules
  global.EyeKartBusinessAuthority = authority;
})(typeof window !== 'undefined' ? window : global);
