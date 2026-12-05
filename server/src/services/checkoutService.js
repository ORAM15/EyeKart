/**
 * EyeKart Phase 5 Checkout Service
 * Generates authoritative checkout quotes, validates SKU existence,
 * checks inventory availability, and calculates delivery fees.
 * Client totalPrice, vat, and subtotal are explicitly ignored.
 */
const crypto = require('crypto');
const { getCartDetails } = require('./cartService');
const { calculateAuthoritativeQuote } = require('./pricingService');
const { quotePromotion } = require('./businessContentService');
const { query } = require('../db/pool');
const { permittedLensConfig } = require('./clinicalIntakeService');

/**
 * Generate server-authoritative checkout quote
 */
async function generateCheckoutQuote({ userId = null, cartId = null, items = [], deliveryOption = 'STANDARD_NAIROBI', promotionCode = null }) {
  let quoteItems = [];

  if (cartId) {
    const cartData = await getCartDetails(cartId, userId);
    if (!cartData || !Array.isArray(cartData.items) || cartData.items.length === 0) {
      const err = new Error('Cannot generate checkout quote for an empty or nonexistent cart.');
      err.statusCode = 400;
      err.code = 'EMPTY_CART';
      throw err;
    }
    if (cartData.userId !== userId || cartData.status !== 'ACTIVE') {
      throw Object.assign(new Error('Cart is unavailable.'), { statusCode: 403, code: 'FORBIDDEN_CART_ACCESS' });
    }
    quoteItems = cartData.items.map(it => ({
      sku: it.sku,
      variant: it.variant || 'Standard',
      qty: parseInt(it.qty || 1, 10),
      lensConfig: permittedLensConfig(it.lensConfig) || null
    }));
  } else if (Array.isArray(items) && items.length > 0) {
    // Quote from direct items (e.g. Buy Now or direct checkout)
    quoteItems = items.map(it => {
      const rawQty = it.qty;
      if (rawQty === undefined || rawQty === null || typeof rawQty !== 'number' || !Number.isInteger(rawQty) || rawQty <= 0) {
        const err = new Error(`Invalid item quantity for SKU '${it.sku}'. Must be a positive integer.`);
        err.statusCode = 400;
        err.code = 'INVALID_QUANTITY';
        throw err;
      }
      if (rawQty > 100) {
        const err = new Error(`Quantity for SKU '${it.sku}' exceeds maximum limit of 100.`);
        err.statusCode = 400;
        err.code = 'EXCESSIVE_QUANTITY';
        throw err;
      }
      return {
        sku: String(it.sku || '').trim(),
        variant: it.variant || 'Standard',
        qty: rawQty,
        lensConfig: permittedLensConfig(it.lensConfig) || null
      };
    });
  } else {
    const err = new Error('A valid cartId or items array is required to generate a checkout quote.');
    err.statusCode = 400;
    err.code = 'INVALID_CHECKOUT_INPUT';
    throw err;
  }

  // Pre-validate inventory availability for all items
  for (const it of quoteItems) {
    const prodRes = await query(
      `SELECT sku, name, stock, is_active, COALESCE(reserved_stock, 0) as reserved_stock
       FROM products WHERE sku = $1`,
      [it.sku]
    );
    if (prodRes.rows.length === 0) {
      const err = new Error(`Product with SKU '${it.sku}' not found in canonical catalog.`);
      err.statusCode = 400;
      err.code = 'INVALID_CHECKOUT_ITEMS';
      throw err;
    }

    const prod = prodRes.rows[0];
    if (!prod.is_active) {
      const err = new Error(`Product '${it.sku}' is inactive and cannot be purchased.`);
      err.statusCode = 400;
      err.code = 'PRODUCT_INACTIVE';
      throw err;
    }

    const available = prod.stock - prod.reserved_stock;
    if (available < it.qty) {
      const err = new Error(`Insufficient inventory for SKU '${it.sku}'. Available: ${Math.max(0, available)}, Requested: ${it.qty}`);
      err.statusCode = 400;
      err.code = 'INSUFFICIENT_STOCK';
      throw err;
    }
  }

  // Calculate authoritative pricing
  const calc = await calculateAuthoritativeQuote(quoteItems);

  // Authoritative delivery fee calculation
  let deliveryFee = 0;
  let deliveryLabel = 'Complimentary Westlands & Greater Nairobi Courier';
  if (deliveryOption === 'EXPRESS_SAMEDAY') {
    deliveryFee = 500;
    deliveryLabel = 'Priority Same-Day Express Courier (Nairobi)';
  }

  const promotion = await quotePromotion(promotionCode);
  const originalSubtotal = Math.round(calc.subtotal * 100);
  const discountMinor = promotion ? Math.round(originalSubtotal * promotion.percent / 100) : 0;
  const subtotal = (originalSubtotal - discountMinor) / 100;
  // VAT-inclusive pricing: extract VAT component from subtotal (Kenya 16% standard)
  const vat = Math.round(subtotal * 16 / 116 * 100) / 100;
  const total = (originalSubtotal - discountMinor + deliveryFee * 100) / 100;

  const quoteId = 'QTE-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const expiresAt = Date.now() + 15 * 60 * 1000; // 15-minute TTL

  const quote = {
    id: quoteId,
    quoteId,
    userId: userId || null,
    cartId: cartId || null,
    items: calc.items.map(it => ({
      sku: it.sku,
      name: it.name,
      variant: it.variant,
      qty: it.qty,
      lensConfig: it.lensConfig || null,
      framePrice: it.authoritativeFramePrice,
      lensPrice: it.authoritativeLensPrice,
      totalPrice: it.authoritativeItemTotal
    })),
    itemCount: calc.items.length,
    subtotal,
    discountAmount: discountMinor / 100,
    promotion,
    vat,
    vatNote: 'VAT included (16%)',
    deliveryOption,
    deliveryFee,
    deliveryLabel,
    total,
    currency: 'KES',
    expiresAt,
    createdAt: new Date().toISOString()
  };

  await query(`
    INSERT INTO checkout_quotes (id, user_id, snapshot, expires_at)
    VALUES ($1, $2, $3, $4)
  `, [quoteId, userId, JSON.stringify(quote), new Date(expiresAt)]);

  return quote;
}

async function getQuoteById(quoteId) {
  const { rows: [row] } = await query(`
    SELECT snapshot FROM checkout_quotes WHERE id = $1 AND expires_at > CURRENT_TIMESTAMP
  `, [quoteId]);
  return row?.snapshot || null;
}

module.exports = {
  generateCheckoutQuote,
  getQuoteById
};
