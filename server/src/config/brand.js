/**
 * EyeKart GO 04 — Brand seam for Google Business integrations.
 *
 * Single place where Google-facing code reads brand identity (sender name,
 * business email, public brand, legal entity, timezone, location).
 *
 * OWNERSHIP NOTE (GO 04 / GO 05 dependency): the canonical, site-wide brand
 * configuration is owned by GO 05 (Spexlens rebranding,
 * feature/go05-spexlens-rebranding). This file is deliberately tiny and
 * env-overridable so GO 04 can ship without duplicating GO 05's branding
 * work: when GO 05 lands, this module must be replaced by (or re-export)
 * GO 05's centralized brand config and these defaults deleted. Until then
 * the values below are the owner-confirmed facts (2026-12-10):
 *   - public brand: Spexlens
 *   - legal entity: EYE KART HEALTHCARE LIMITED (used wherever legally /
 *     administratively required — never replaced by the public brand)
 *   - business email: spexlens1@gmail.com
 *   - future domain spexlens.com: prepared only, never attached here
 *   - market: Kenya; premises: Corner Plaza Building, 4th Floor,
 *     Westlands, Nairobi
 * No registration numbers, tax info, phone numbers, hours, clinical
 * credentials or commercial claims are invented anywhere in this file.
 */
'use strict';

const BRAND = Object.freeze({
  // Public brand (exact spelling S P E X L E N S).
  publicName: process.env.BRAND_PUBLIC_NAME || 'Spexlens',
  // Legal entity — unchanged by the rebrand.
  legalName: process.env.BRAND_LEGAL_NAME || 'EYE KART HEALTHCARE LIMITED',
  // Central business mailbox / Google account (created + secured by Oram).
  businessEmail: process.env.BRAND_BUSINESS_EMAIL || 'spexlens1@gmail.com',
  // Future domain — preparation only. Nothing in GO 04 attaches it,
  // changes DNS, or activates indexing.
  futureDomain: process.env.BRAND_FUTURE_DOMAIN || 'spexlens.com',
  // Business timezone for Calendar / reporting. Never UTC-naive.
  timezone: process.env.BUSINESS_TIMEZONE || 'Africa/Nairobi',
  // Owner-confirmed premises (no phone / hours invented).
  location: process.env.BUSINESS_LOCATION || 'Corner Plaza Building, 4th Floor, Westlands, Nairobi',
  market: process.env.BUSINESS_MARKET || 'Kenya'
});

function senderIdentity() {
  return { name: BRAND.publicName, email: BRAND.businessEmail };
}

module.exports = { BRAND, senderIdentity };
