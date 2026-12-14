const config = require('../config/env');
const { query, withTransaction } = require('../db/pool');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logAuditEvent } = require('../services/auditService');

async function productReviewRoutes(app) {
  app.get('/api/products/:sku/reviews', async req => {
    const { rows } = await query(`
      SELECT r.id, r.stars, r.body, r.created_at
      FROM product_reviews r JOIN products p ON p.sku = r.sku
      WHERE r.sku = $1 AND r.status = 'PUBLISHED' AND p.is_active
      ORDER BY r.created_at DESC, r.id LIMIT 50
    `, [req.params.sku.toUpperCase()]);
    return { mode: config.mode, reviews: rows };
  });

  app.post('/api/products/:sku/reviews', {
    preHandler: requireAuth,
    schema: { body: { type: 'object', required: ['stars', 'body'], additionalProperties: false, properties: {
      stars: { type: 'integer', minimum: 1, maximum: 5 },
      body: { type: 'string', pattern: '\\S', maxLength: 1000 }
    } } }
  }, async (req, reply) => {
    const { rows: [review] } = await query(`
      INSERT INTO product_reviews (sku, user_id, order_id, stars, body)
      SELECT oi.sku, o.user_id, o.id, $3, $4
      FROM order_items oi JOIN orders o ON oi.order_id = o.id JOIN products p ON p.sku = oi.sku
      WHERE oi.sku = $1 AND o.user_id = $2 AND o.status = 'COMPLETED' AND o.payment_status = 'SUCCESS' AND p.is_active
      ORDER BY o.created_at DESC LIMIT 1
      RETURNING id, sku, stars, status
    `, [req.params.sku.toUpperCase(), req.user.id, req.body.stars, req.body.body.trim()]);
    if (!review) return reply.code(403).send({ error: 'A completed purchase is required to review this frame.', code: 'REVIEW_PURCHASE_REQUIRED' });
    return reply.code(201).send({ review });
  });

  const admin = requireRole('ADMIN');
  app.get('/api/admin/product-reviews', { preHandler: admin }, async () => {
    const { rows } = await query(`
      SELECT r.id, r.sku, r.stars, r.body, r.status, r.created_at, p.name
      FROM product_reviews r JOIN products p ON p.sku = r.sku
      ORDER BY (r.status = 'PENDING') DESC, r.created_at DESC, r.id LIMIT 200
    `);
    return { data: rows };
  });
  app.patch('/api/admin/product-reviews/:id', {
    preHandler: admin,
    schema: { body: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['PUBLISHED', 'HIDDEN'] } } } }
  }, async req => withTransaction(async client => {
    const { rows: [review] } = await client.query(`
      UPDATE product_reviews SET status = $2 WHERE id::text = $1 RETURNING id, sku, stars, status
    `, [req.params.id, req.body.status]);
    if (!review) throw Object.assign(new Error('Review not found.'), { statusCode: 404, code: 'REVIEW_NOT_FOUND' });
    await logAuditEvent({
      actorId: req.user.id, actorRole: req.user.role, ipAddress: req.ip,
      action: 'REVIEW_MODERATED', entity: 'ProductReview', entityId: review.id, metadata: { status: review.status }
    }, client);
    return { data: review };
  }));
}

module.exports = productReviewRoutes;
