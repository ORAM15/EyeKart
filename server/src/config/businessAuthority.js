/**
 * Spexlens Authoritative Business Source of Truth
 *
 * CRITICAL BUSINESS INVARIANTS:
 * 1. Maintain strict distinction between LEGAL / REGISTRATION information and CURRENT CUSTOMER-FACING business information.
 * 2. Do NOT treat 2022 registered-office address as current customer-facing store/clinic address.
 * 3. Do NOT invent telephone numbers, WhatsApp numbers, doctor names, branches, courier partners, or merchant IDs.
 * 4. KRA REGISTRATION ≠ LIVE eTIMS INTEGRATION. KRA corporate registration does not prove live fiscal website integration.
 */
const path = require('path');
const dotenv = require('dotenv');

// Ensure .env is loaded before reading PUBLIC_* overrides even if this module
// is required directly before config/env.js.
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const publicDomain = (process.env.PUBLIC_DOMAIN || 'spexlens.com').trim();
const domainConnected = (process.env.PUBLIC_DOMAIN_CONNECTED || '').trim().toLowerCase() === 'true';
const explicitWebsiteUrl = (process.env.PUBLIC_WEBSITE_URL || '').trim().replace(/\/+$/, '');
const hostedFallbackUrl = (process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
const publicWebsite = explicitWebsiteUrl || (domainConnected ? `https://${publicDomain}` : (hostedFallbackUrl || `https://${publicDomain}`));
const publicEmail = (process.env.PUBLIC_CONTACT_EMAIL || 'spexlens1@gmail.com').trim();
const tradingName = (process.env.PUBLIC_BRAND_NAME || 'Spexlens').trim();
const atelierName = (process.env.PUBLIC_ATELIER_NAME || `${tradingName} Nairobi Atelier`).trim();

const LEGAL_ENTITY_NAME = 'EYE KART HEALTHCARE LIMITED';

/**
 * Safely normalize legacy public-facing brand strings when reading existing DB
 * records, without mutating production data or altering the registered legal entity.
 */
function normalizePublicBrand(value) {
  if (typeof value !== 'string') return value;
  if (/EYE\s*KART\s+HEALTHCARE\s+LIMITED/i.test(value)) {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (/^eyekart\s+nairobi\s+atelier$/i.test(trimmed)) {
    return atelierName;
  }
  if (/^eyekart\s+optical\s+clinic$/i.test(trimmed)) {
    return `${tradingName} Optical Clinic`;
  }
  if (/^eyekart$/i.test(trimmed)) {
    return tradingName;
  }
  return value.replace(/\bEyeKart\b/gi, tradingName);
}

const BUSINESS_AUTHORITY = {
  // 1. LEGAL / REGISTRATION INFORMATION (Authoritative from company incorporation documents)
  legal: {
    legalEntityName: LEGAL_ENTITY_NAME,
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
    domainConnected,
    website: publicWebsite,
    smsSenderId: (process.env.SMS_SENDER_ID || tradingName).trim(),
    emailSenderName: (process.env.SMTP_SENDER_NAME || tradingName).trim(),
    emailSenderAddress: (process.env.SMTP_FROM || publicEmail).trim(),
    note: 'Current customer-facing brand, configurable domain, location, and official Gmail confirmed by business owner for website use.'
  },

  // 3. UNCONFIRMED OPERATIONAL ITEMS (Strictly NOT to be invented; flagged for owner confirmation)
  unconfirmed: {
    telephoneNumbers: null, // Storefront placeholder '+254 700 393 527' awaits owner confirmation
    whatsAppNumber: null, // Storefront placeholder '254700393527' awaits owner confirmation
    openingHours: null, // Storefront hours ('Mon–Sat 08:30–19:30 | Sun 10:00–17:00') await owner confirmation
    additionalBranches: null, // 4 clinic branches (Sarit Centre, Junction Mall, Village Market, Westlands Square) are unconfirmed beyond Corner Plaza Westlands
    optometristNames: null, // Clinician names & OCK numbers (Dr. Farida Maina, Dr. Kevin Omondi, etc.) are test placeholders
    courierPartners: null, // Nairobi courier SLA & logistics partners await formal commercial sign-off
    mpesaPaybillNumber: null, // Displayed Till '889211' is a demo placeholder awaiting Safaricom Business onboarding
    kraPinAndEtims: null, // Sample KRA PIN 'P051289410Z' and eTIMS serials are test placeholders
    liveEtimsIntegration: false, // KRA registration exists, but live eTIMS API/middleware is NOT integrated
    spexlensDomainConnected: domainConnected, // spexlens.com DNS/TLS cutover pending; current hosted domain stays active
    permanentLogoAndStudioPhotography: false // Temporary Spexlens typographic wordmark active; legacy UI-mockup product thumbnails flagged for studio replacement
  },

  normalizePublicBrand
};

module.exports = BUSINESS_AUTHORITY;
