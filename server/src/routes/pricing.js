/**
 * Server-Authoritative Pricing Routes
 * POST /api/pricing/quote
 */
const { calculateAuthoritativeQuote, getLensPrices } = require('../services/pricingService');
const { withTransaction } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { rateLimitCheckout } = require('../middleware/rateLimit');
const { logAuditEvent } = require('../services/auditService');

async function pricingRoutes(fastify, options) {
  fastify.get('/api/pricing/lens-options', async () => ({ success: true, currency: 'KES', pricesMinor: await getLensPrices() }));

  fastify.patch('/api/admin/lens-prices', {
    preHandler: requireRole('ADMIN'),
    schema: { body: { type: 'object', required: ['kind', 'option', 'priceMinor'], additionalProperties: false,
      properties: {
        kind: { enum: ['type', 'index', 'coating'] },
        option: { type: 'string', maxLength: 120 },
        priceMinor: { type: 'integer', minimum: 0, maximum: 100000000 }
      } } }
  }, async (request, reply) => {
    const { kind, option, priceMinor } = request.body;
    const result = await withTransaction(async client => {
      const { rows: [row] } = await client.query(`
        UPDATE lens_prices SET price_minor = $3
        WHERE kind = $1 AND option_key = $2 RETURNING kind, option_key, price_minor
      `, [kind, option, priceMinor]);
      if (row) await logAuditEvent({ actorId: request.user.id, actorRole: request.user.role, ipAddress: request.ip,
        action: 'LENS_PRICE_UPDATED', entity: 'LensPrice', entityId: kind + ':' + option, metadata: { priceMinor } }, client);
      return row;
    });
    if (!result) return reply.code(404).send({ error: 'Lens option not found' });
    return { success: true, option: result };
  });

  fastify.post('/api/pricing/quote', { preHandler: rateLimitCheckout }, async (req, reply) => {
    const { items } = req.body || {};

    if (!items || !Array.isArray(items) || items.length === 0) {
      return reply.status(400).send({
        success: false,
        error: 'Pricing calculation requires a non-empty array of items.',
        code: 'EMPTY_ITEMS_ARRAY'
      });
    }

    try {
      const quote = await calculateAuthoritativeQuote(items);
      return reply.send({
        success: true,
        data: quote
      });
    } catch (err) {
      return reply.status(400).send({
        success: false,
        error: err.message,
        code: 'PRICING_CALCULATION_ERROR'
      });
    }
  });
}

module.exports = pricingRoutes;
