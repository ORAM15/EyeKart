/**
 * Authoritative Server-Side Pricing Engine
 * Computes frame price, lens index surcharges, coatings, and VAT.
 * Strictly ignores and rejects client-submitted totals.
 */
const { getProductBySku } = require('./catalogService');
const { query } = require('../db/pool');
const { validateVariant, validateLensConfig, isNonRxLensConfig } = require('./opticalConfigService');

async function getLensPrices() {
  const { rows } = await query('SELECT kind, option_key, price_minor FROM lens_prices ORDER BY kind, option_key');
  const prices = { type: {}, index: {}, coating: {} };
  for (const { kind, option_key, price_minor } of rows) prices[kind][option_key] = price_minor;
  return prices;
}

function lensOptionPrice(prices, kind, key) {
  if (key == null) return 0;
  const price = prices[kind][String(key).trim()];
  if (!Number.isInteger(price)) {
    throw Object.assign(new Error('Lens option is unavailable.'), { statusCode: 400, code: 'LENS_PRICE_UNAVAILABLE' });
  }
  return price;
}

/**
 * Calculate authoritative quote for a list of cart/order items
 */
async function calculateAuthoritativeQuote(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('Pricing calculation requires a non-empty array of items');
    err.statusCode = 400;
    err.code = 'EMPTY_ITEMS_ARRAY';
    throw err;
  }

  const prices = items.some(item => item.lensConfig) ? await getLensPrices() : null;
  let subtotalMinor = 0;
  let computedItems = [];

  for (const item of items) {
    if (!item.sku) {
      const err = new Error('Each item must specify a valid SKU');
      err.statusCode = 400;
      err.code = 'INVALID_SKU';
      throw err;
    }

    const product = await getProductBySku(item.sku);
    if (!product) {
      const err = new Error(`Product with SKU '${item.sku}' not found in canonical catalog`);
      err.statusCode = 400;
      err.code = 'PRODUCT_NOT_FOUND';
      throw err;
    }

    const qty = parseInt(item.qty || 1, 10);
    if (isNaN(qty) || qty < 1 || qty > 100) {
      const err = new Error(`Invalid quantity for SKU '${item.sku}'`);
      err.statusCode = 400;
      err.code = 'INVALID_QUANTITY';
      throw err;
    }

    // Validate variant and apply price delta
    const validatedVariant = validateVariant(product, item.variant);
    const framePrice = product.price + validatedVariant.priceDelta;

    // Validate lens config if provided
    let lensMinor = 0;
    const cfg = item.lensConfig;
    if (cfg) {
      validateLensConfig(product, cfg);
      const indexMinor = isNonRxLensConfig(cfg) ? 0 : lensOptionPrice(prices, 'index', cfg.index);
      lensMinor += indexMinor;
      lensMinor += lensOptionPrice(prices, 'type', cfg.lensType);
      for (const coating of new Set(cfg.coatings || [])) lensMinor += lensOptionPrice(prices, 'coating', coating);
    }

    const itemTotalMinor = (Math.round(framePrice * 100) + lensMinor) * qty;
    const itemTotal = itemTotalMinor / 100;
    subtotalMinor += itemTotalMinor;

    computedItems.push({
      sku: product.sku,
      name: product.name,
      variant: validatedVariant.name || item.variant || 'Standard',
      qty,
      lensConfig: item.lensConfig || null,
      authoritativeFramePrice: framePrice,
      authoritativeLensPrice: lensMinor / 100,
      authoritativeItemTotal: itemTotal,
      clientSubmittedTotalIgnored: item.totalPrice !== undefined ? item.totalPrice : null
    });
  }

  // Authoritative VAT Calculation — VAT-inclusive pricing (Kenya 16% standard)
  // All EyeKart selling prices include VAT. Extract the VAT component for transparency.
  // VAT component = VAT-inclusive subtotal × 16 / 116
  const subtotal = subtotalMinor / 100;
  const vat = Math.round(subtotalMinor * 16 / 116) / 100;
  const deliveryFee = 0; // Standard Nairobi Express
  const total = subtotal + deliveryFee; // Total = subtotal (VAT already included in prices)

  return {
    subtotal,
    vat,
    vatNote: 'VAT included (16%)',
    deliveryFee,
    total,
    currency: 'KES',
    itemCount: computedItems.length,
    items: computedItems,
    pricingSource: {
      frame: 'VERIFIED_CANONICAL_CATALOG',
      opticalConfiguration: 'DATABASE_LENS_OPTIONS',
      taxEngine: 'STATUTORY_KENYA_VAT_16_INCLUSIVE'
    }
  };
}

module.exports = {
  calculateAuthoritativeQuote,
  getLensPrices
};
