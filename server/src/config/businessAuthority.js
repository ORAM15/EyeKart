/**
 * Spexlens Authoritative Business Source of Truth
 *
 * CRITICAL BUSINESS INVARIANTS:
 * 1. Maintain strict distinction between LEGAL / REGISTRATION information and CURRENT CUSTOMER-FACING business information.
 * 2. Do NOT treat 2022 registered-office address as current customer-facing store/clinic address.
 * 3. Do NOT invent telephone numbers, WhatsApp numbers, doctor names, branches, courier partners, or merchant IDs.
 * 4. KRA REGISTRATION ≠ LIVE eTIMS INTEGRATION. KRA corporate registration does not prove live fiscal website integration.
 */

const publicDomain = (process.env.PUBLIC_DOMAIN || 'spexlens.com').trim();
const publicWebsite = (process.env.PUBLIC_WEBSITE_URL || `https://${publicDomain}`).replace(/\/+$/, '');
const publicEmail = (process.env.PUBLIC_CONTACT_EMAIL || 'spexlens1@gmail.com').trim();
const tradingName = (process.env.PUBLIC_BRAND_NAME || 'Spexlens').trim();
const atelierName = (process.env.PUBLIC_ATELIER_NAME || `${tradingName} Nairobi Atelier`).trim();

const BUSINESS_AUTHORITY = {
  // 1. LEGAL / REGISTRATION INFORMATION (Authoritative from company incorporation documents)
  legal: {
    legalEntityName: 'EYE KART HEALTHCARE LIMITED',
    companyNumber: 'PVT-8LU79RXX',
    incorporationDate: '2022-05-05', // 5 May 2022
    jurisdiction: 'Kenya',
    registryAuthority: 'Business Registration Service (BRS), Republic of Kenya',
    taxAuthority: 'Kenya Revenue Authority (KRA)',
    taxObligation: 'Company Income Tax (Active)',
    note: 'Authoritative legal registration information. Historical registered office and legal entity remain unchanged.'
  },

  // 2. CURRENT CUSTOMER-FACING BUSINESS INFORMATION (Provided by the Business Owner)
  customerFacing: {
    businessLocation: 'Corner Plaza Building, 4th Floor, Westlands, Nairobi, Kenya',
    contactEmail: publicEmail,
    supportEmail: publicEmail,
    billingEmail: publicEmail,
    clinicEmail: publicEmail,
    tradingName,
    atelierName,
    domain: publicDomain,
    website: publicWebsite,
    smsSenderId: (process.env.SMS_SENDER_ID || tradingName).trim(),
    emailSenderName: (process.env.SMTP_SENDER_NAME || tradingName).trim(),
    emailSenderAddress: (process.env.SMTP_FROM || publicEmail).trim(),
    note: 'Current customer-facing brand, configurable domain, location, and official Gmail confirmed by business owner for website use.'
  },

  // 3. UNCONFIRMED OPERATIONAL ITEMS (Strictly NOT to be invented; awaiting business confirmation)
  unconfirmed: {
    telephoneNumbers: null, // Any numbers in codebase are TEST PLACEHOLDERS ONLY
    whatsAppNumber: null,  // Any numbers in codebase are TEST PLACEHOLDERS ONLY
    openingHours: null,    // Awaiting business owner confirmation
    additionalBranches: null, // 4 DB clinic branches (Sarit, Junction, Village Market, Westlands Square) are unconfirmed dev scaffolding
    optometristNames: null,   // Any clinician names in codebase are TEST PLACEHOLDERS ONLY
    courierPartners: null,    // Awaiting formal logistics agreement confirmation
    mpesaPaybillNumber: null, // Live Paybill/Till number awaiting Safaricom Business onboarding
    liveEtimsIntegration: false // KRA registration exists, but live eTIMS API/middleware is NOT integrated
  }
};

module.exports = BUSINESS_AUTHORITY;
