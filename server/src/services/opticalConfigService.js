/**
 * Optical Configuration & Lens Validation Service
 * 
 * ============================================================
 * SOURCE OF TRUTH & BUSINESS AUTHORITY AUDIT CLASSIFICATION
 * ============================================================
 * 
 * 1. FRAME BASE PRICES:
 *    CLASSIFICATION: VERIFIED BUSINESS FACT (Canonical Repository Catalog)
 *    SOURCE: assets/js/catalog-data.js, server/src/db/seed.js
 * 
 * 2. LENS OPTIONS & SURCHARGES (Lens Types, Indices, Coatings):
 *    CLASSIFICATION: CONFIGURATION REQUIRED / ENGINEERING DEFAULTS (UNVERIFIED)
 *    SOURCE: Scaffolding defaults inherited from pricingService.js / lens-configurator-engine.js.
 *    NOTE: These prices (e.g. 1800, 6500, 8500 KES) are engineering configuration defaults,
 *    NOT verified EyeKart Healthcare Limited commercial contracts. Formal commercial sign-off
 *    by the business owner is required before production freeze.
 * 
 * 3. PRESCRIPTION COMPATIBILITY BOUNDS (sphMin, sphMax, cylMax, supportsHighIndex):
 *    CLASSIFICATION: ENGINEERING VALIDATION PARAMETERS (CLINICAL REVIEW REQUIRED)
 *    SOURCE: catalog-data.js frame schema scaffolding.
 *    NOTE: These thresholds are engineering validation limits to prevent mechanical mounting
 *    errors; they are NOT verified medical safety protocols signed off by licensed Kenyan optometrists.
 * 
 * 4. TERMINOLOGY & CLAIMS:
 *    All unverified medical or third-party trademark claims (e.g. "Crizal-Grade", "Diamond Hard-Coat")
 *    are reclassified as engineering aliases. Neutral optical descriptors are the primary standard.
 */

const OPTICAL_CONFIG_AUDIT = {
  framePricing: {
    status: 'VERIFIED_CANONICAL_CATALOG',
    source: 'assets/js/catalog-data.js & database seed'
  },
  lensPricing: {
    status: 'CONFIGURATION_REQUIRED',
    source: 'ENGINEERING_DEFAULT_UNVERIFIED',
    isVerifiedBusinessFact: false,
    note: 'Surcharges are engineering configuration defaults. Production requires business confirmation.'
  },
  prescriptionCompatibility: {
    status: 'CLINICAL_VALIDATION_REQUIRED',
    source: 'ENGINEERING_BOUNDS_SCAFFOLDING',
    isVerifiedClinicalProtocol: false,
    note: 'Refractive limits are structural frame bounds, awaiting clinical protocol verification.'
  }
};

const LENS_TYPES = {
  'Single Vision': { price: 0, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' },
  'Digital Single Vision': { price: 0, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' },
  'Blue Defense Plano': { price: 1800, requiresPrescription: false, classification: 'ENGINEERING_DEFAULT' },
  // Launch sprint (2026-12-07): the lens configurator submits this exact
  // name for its 'screen_zeropower' option ('Digital Non-Rx Screen',
  // +KSh 1,800 plano blue-light filter). It was missing here, so a
  // configurator-built non-Rx quote failed server validation with
  // INVALID_LENS_TYPE even though the frontend had already charged for
  // it. Same price as 'Blue Defense Plano' — the same plano product
  // under the configurator's name. Still an ENGINEERING_DEFAULT:
  // unverified commercial price, awaiting business sign-off.
  'Digital Non-Rx Screen': { price: 1800, requiresPrescription: false, classification: 'ENGINEERING_DEFAULT' },
  'Office Near-Variable': { price: 6500, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' },
  // Owner decision (Oram, 2026-12-07): the lens panel submits its own
  // names for these options and the server rejected them (400
  // INVALID_LENS_TYPE), so no prescription quote from the browser could
  // succeed. The server now learns the panel's names — the panel titles
  // stay exactly as they are. Same style as the 'Digital Non-Rx Screen'
  // entry above: the panel's name as the key, priced at the panel's
  // displayed price so the server quote agrees with the panel total.
  // 'Single Vision (Distance)' / '(Near)' are the panel's names for plain
  // single vision (KSh 0, same as 'Single Vision' — the server does not
  // distinguish distance/near single vision). 'Free-Form Progressive' is
  // the panel's name for a progressive at the panel's +KSh 8,500.
  // Owner decision (Oram, 2026-12-07): 8,500 is the single progressive
  // price. The pre-existing 'Digital Free-Form Progressive' key at
  // KSh 12,500 was removed — no product client submitted it (zero
  // references in assets/ and Stitch/; only a docs table row and dormant
  // scratch/verify_phase10 check #20, both updated to 8,500 with this
  // change) — so no quote anywhere can charge 12,500 for progressive
  // lenses anymore.
  // 'anti_fatigue' is the panel's price-table key for its anti-fatigue
  // option (KSh 1,800); no current code path submits it as a lensType
  // (the configurator falls back to 'Digital Single Vision'), so this
  // entry is defensive — it makes the name valid at the panel's price if
  // anything ever sends it. All four are ENGINEERING_DEFAULTs: unverified
  // commercial prices, awaiting business sign-off.
  'Single Vision (Distance)': { price: 0, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' },
  'Single Vision (Near)': { price: 0, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' },
  'Free-Form Progressive': { price: 8500, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' },
  'anti_fatigue': { price: 1800, requiresPrescription: true, classification: 'ENGINEERING_DEFAULT' }
};

const LENS_INDICES = {
  '1.50': { price: 0, minIndex: 1.50, classification: 'ENGINEERING_DEFAULT' },
  '1.56': { price: 2400, minIndex: 1.56, classification: 'ENGINEERING_DEFAULT' },
  '1.60': { price: 4800, minIndex: 1.60, classification: 'ENGINEERING_DEFAULT' },
  // Owner decision (Oram, 2026-12-07): add the 1.61 index the lens panel
  // already offers at +KSh 5,000. The server previously had no 1.61 key
  // and rejected quotes using it (400 INVALID_LENS_INDEX). Still an
  // ENGINEERING_DEFAULT: unverified commercial price, awaiting business
  // sign-off. Panel price was already 5,000 — the server now agrees.
  '1.61': { price: 5000, minIndex: 1.61, classification: 'ENGINEERING_DEFAULT' },
  '1.67': { price: 8200, minIndex: 1.67, classification: 'ENGINEERING_DEFAULT' },
  '1.74': { price: 14500, minIndex: 1.74, requiresHighIndexSupport: true, classification: 'ENGINEERING_DEFAULT' }
};

const COATINGS = {
  // Neutralized standard descriptions
  'Anti-Glare AR': { price: 1500, classification: 'ENGINEERING_DEFAULT' },
  'BlueShield 420nm': { price: 1800, classification: 'ENGINEERING_DEFAULT' },
  // Owner decision (Oram, 2026-12-07): the three coatings the lens
  // configurator selects by default are INCLUDED in the pair price — the
  // server charges KSh 0 for them, matching the panel, which shows them as
  // "Included" / "+ KSh 0 (Bundle)". Only these three defaults are bundled;
  // the other coatings keep their engineering-default prices, so the Rx
  // control quote (EK-902 + Single Vision + 1.60 + Anti-Glare AR = 24,800)
  // is unchanged.
  'BlueShield UV420 High-Energy Filter': { price: 0, classification: 'ENGINEERING_DEFAULT' },
  'Crizal-Grade Hydrophobic Anti-Glare': { price: 0, classification: 'ENGINEERING_DEFAULT_ALIAS', note: 'Third-party trademark alias retained for backward compatibility' },
  'Diamond Hard-Coat Scratch Armour': { price: 0, classification: 'ENGINEERING_DEFAULT_ALIAS', note: 'Marketing label alias retained for backward compatibility' }
};

/**
 * Validate product variant against authoritative product variants
 */
function validateVariant(product, variant) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];

  // If variant is not provided or explicitly 'Standard'
  if (!variant || variant === 'Standard') {
    if (variants.length > 0) {
      const match = variants.find(v => (v.name || '').toLowerCase() === 'standard');
      if (match) {
        return {
          name: match.name,
          skuSuffix: match.skuSuffix || match.sku_suffix || '',
          priceDelta: parseFloat(match.priceDelta || match.price_delta || 0)
        };
      }
    }
    return { name: 'Standard', skuSuffix: '', priceDelta: 0 };
  }

  const cleanVariant = String(variant).trim();

  if (variants.length > 0) {
    const match = variants.find(v => 
      (v.name || '').toLowerCase() === cleanVariant.toLowerCase() ||
      (v.skuSuffix || v.sku_suffix || '').toLowerCase() === cleanVariant.toLowerCase()
    );
    if (!match) {
      const err = new Error(`Variant '${cleanVariant}' is invalid for product '${product.sku}'.`);
      err.statusCode = 400;
      err.code = 'INVALID_VARIANT';
      throw err;
    }
    return {
      name: match.name,
      skuSuffix: match.skuSuffix || match.sku_suffix || '',
      priceDelta: parseFloat(match.priceDelta || match.price_delta || 0)
    };
  }

  // If product has no variants defined, only 'Standard' is accepted
  if (cleanVariant.toLowerCase() !== 'standard') {
    const err = new Error(`Variant '${cleanVariant}' is not valid for product '${product.sku}'.`);
    err.statusCode = 400;
    err.code = 'INVALID_VARIANT';
    throw err;
  }

  return { name: 'Standard', skuSuffix: '', priceDelta: 0 };
}

/**
 * Validate refractive powers against frame compatibility limits
 */
function validateRefractivePowers(compatibility = {}, powers = {}) {
  if (!compatibility || typeof compatibility !== 'object') return;

  const { sphMin, sphMax, cylMax } = compatibility;
  const { od_sph, os_sph, od_cyl, os_cyl } = powers;

  for (const [key, val] of Object.entries({ od_sph, os_sph })) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (isNaN(num)) {
        const err = new Error(`Invalid sphere value '${val}' for ${key}.`);
        err.statusCode = 400;
        err.code = 'INVALID_PRESCRIPTION_DATA';
        throw err;
      }
      if (sphMin !== undefined && num < Number(sphMin)) {
        const err = new Error(`Refractive sphere ${num} exceeds minimum limit (${sphMin}) for this frame.`);
        err.statusCode = 400;
        err.code = 'REFRACTIVE_POWER_OUT_OF_RANGE';
        throw err;
      }
      if (sphMax !== undefined && num > Number(sphMax)) {
        const err = new Error(`Refractive sphere ${num} exceeds maximum limit (${sphMax}) for this frame.`);
        err.statusCode = 400;
        err.code = 'REFRACTIVE_POWER_OUT_OF_RANGE';
        throw err;
      }
    }
  }

  for (const [key, val] of Object.entries({ od_cyl, os_cyl })) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (isNaN(num)) {
        const err = new Error(`Invalid cylinder value '${val}' for ${key}.`);
        err.statusCode = 400;
        err.code = 'INVALID_PRESCRIPTION_DATA';
        throw err;
      }
      if (cylMax !== undefined) {
        const limit = Math.abs(Number(cylMax));
        if (Math.abs(num) > limit) {
          const err = new Error(`Refractive cylinder ${num} exceeds maximum limit (${cylMax}) for this frame.`);
          err.statusCode = 400;
          err.code = 'REFRACTIVE_POWER_OUT_OF_RANGE';
          throw err;
        }
      }
    }
  }
}

/**
 * Authoritatively validate an optical lens configuration
 */
function validateLensConfig(product, lensConfig) {
  if (!lensConfig) return null;
  if (typeof lensConfig !== 'object' || Array.isArray(lensConfig)) {
    const err = new Error('Lens configuration must be a valid object.');
    err.statusCode = 400;
    err.code = 'INVALID_LENS_CONFIG';
    throw err;
  }

  const { lensType, index, coatings, prescriptionMode, od_sph, os_sph, od_cyl, os_cyl } = lensConfig;

  // 1. Lens Type validation
  if (lensType !== undefined && lensType !== null) {
    if (!LENS_TYPES[lensType]) {
      const err = new Error(`Invalid lens type '${lensType}'. Allowed: ${Object.keys(LENS_TYPES).join(', ')}`);
      err.statusCode = 400;
      err.code = 'INVALID_LENS_TYPE';
      throw err;
    }
  }

  // 2. Lens Index validation
  if (index !== undefined && index !== null) {
    const strIndex = String(index).trim();
    if (!LENS_INDICES[strIndex]) {
      const err = new Error(`Invalid lens index '${strIndex}'. Allowed: ${Object.keys(LENS_INDICES).join(', ')}`);
      err.statusCode = 400;
      err.code = 'INVALID_LENS_INDEX';
      throw err;
    }

    // High Index 1.74 compatibility check
    if (strIndex === '1.74') {
      const rxCompat = product?.prescriptionCompatibility || product?.prescription_compatibility || {};
      if (rxCompat.supportsHighIndex !== true) {
        const err = new Error(`Frame '${product?.sku || 'UNKNOWN'}' does not support high-index 1.74 lenses.`);
        err.statusCode = 400;
        err.code = 'INCOMPATIBLE_HIGH_INDEX';
        throw err;
      }
    }
  }

  // 3. Lens Coatings validation
  if (coatings !== undefined && coatings !== null) {
    if (!Array.isArray(coatings)) {
      const err = new Error('Coatings must be an array of valid coating names.');
      err.statusCode = 400;
      err.code = 'INVALID_LENS_COATING';
      throw err;
    }
    for (const c of coatings) {
      if (!COATINGS[c]) {
        const err = new Error(`Invalid lens coating '${c}'. Allowed: ${Object.keys(COATINGS).join(', ')}`);
        err.statusCode = 400;
        err.code = 'INVALID_LENS_COATING';
        throw err;
      }
    }
  }

  // 4. Refractive Power Range Check
  const rxCompat = product?.prescriptionCompatibility || product?.prescription_compatibility || {};
  validateRefractivePowers(rxCompat, { od_sph, os_sph, od_cyl, os_cyl });

  return true;
}

/**
 * Determine whether a lens configuration or product requires a prescription
 */
function isPrescriptionRequired(lensConfig) {
  if (!lensConfig || typeof lensConfig !== 'object') return false;
  const mode = String(lensConfig.prescriptionMode || lensConfig.prescription_mode || '').toLowerCase();
  if (mode === 'plano' || mode === 'no_rx') return false;
  if (lensConfig.lensType === 'Blue Defense Plano') return false;
  if (lensConfig.lensType && LENS_TYPES[lensConfig.lensType]?.requiresPrescription) return true;
  if (mode === 'prescription' || mode === 'rx') return true;
  return false;
}

/**
 * True when a lens configuration is a non-prescription (plano) lens.
 * A plano lens has zero optical power, so lens index cannot change its
 * thickness: charging a high-index surcharge on it is unjustified.
 * pricingService zeroes the index fee for these configs (launch sprint
 * 2026-12-07); the lens-type charge itself (e.g. KSh 1,800 for the
 * blue-light filter) still applies and is shown on the configurator card.
 */
const NON_RX_LENS_TYPES = new Set(['Blue Defense Plano', 'Digital Non-Rx Screen']);
function isNonRxLensConfig(lensConfig) {
  if (!lensConfig || typeof lensConfig !== 'object') return false;
  if (NON_RX_LENS_TYPES.has(lensConfig.lensType)) return true;
  const mode = String(lensConfig.prescriptionMode || lensConfig.prescription_mode || '').toLowerCase();
  return mode === 'plano' || mode === 'no_rx';
}

module.exports = {
  OPTICAL_CONFIG_AUDIT,
  LENS_TYPES,
  LENS_INDICES,
  COATINGS,
  validateVariant,
  validateLensConfig,
  validateRefractivePowers,
  isPrescriptionRequired,
  isNonRxLensConfig
};
