'use strict';

const { createHmac } = require('node:crypto');
const config = require('../config/env');
const db = require('../db/pool');

// The confirmation page may ask for this only after consent. The browser never
// supplies the payment state, recipient, amount, currency or product list.
// google_payment_projection is migration 014's local receipt check, independent
// of Google OAuth. It requires a matching LIVE callback, receipt and amount.
const purchaseSql = `
  SELECT o.total, json_agg(json_build_object('item_id', i.sku, 'quantity', i.qty)
    ORDER BY i.id) AS items
  FROM orders o JOIN order_items i ON i.order_id = o.id
  WHERE o.id = $1 AND o.user_id = $2
    AND o.status IN ('PAID','PROCESSING','COMPLETED')
    AND o.payment_status = 'SUCCESS' AND o.currency = 'KES' AND o.total > 0
    AND o.order_number !~* '^(demo|test|sample|synthetic|sandbox)'
    AND NOT EXISTS (SELECT 1 FROM eyekart_demo_dataset)
    AND EXISTS (
      SELECT 1 FROM google_payment_projection p
      JOIN payment_attempts attempt ON attempt.id = p.id
      WHERE attempt.callback_received_at BETWEEN now() - interval '24 hours' AND now()
        AND p.order_id = o.id AND p.provider = 'MPESA_DARAJA'
        AND p.status = 'SUCCESS' AND p.currency = 'KES' AND p.amount = o.total
    )
  GROUP BY o.id, o.total`;

module.exports = async function analyticsPurchase(app, options) {
  const policy = options.policy || require('../services/analytics');
  app.get('/api/analytics/purchase/:id', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('Referrer-Policy', 'no-referrer');
    const empty = () => reply.code(204).send();
    const id = req.params.id.toLowerCase();
    if (!config.isProd || config.isDemo || config.prelaunch ||
        config.integrations.mpesa.environment !== 'LIVE' ||
        req.user?.role !== 'CUSTOMER' || !req.user.id || !req.sessionId ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
        !await policy.enabled(req)) return empty();

    try {
      const { rows: [order] } = await db.getPool().query(purchaseSql, [id, req.user.id]);
      const value = Number(order?.total);
      if (!Number.isFinite(value) || value <= 0 || !Array.isArray(order.items) ||
          !order.items.length || order.items.length > 200) return empty();
      const items = [];
      for (const { item_id, quantity } of order.items) {
        if (typeof item_id !== 'string' || !/^EK-\d{3}$/.test(item_id) ||
            !Number.isSafeInteger(quantity) || quantity < 1) return empty();
        items.push({ item_id, quantity });
      }
      const transaction_id = createHmac('sha256', config.session.secret)
        .update('spexlens:ga4:purchase:v1:' + id).digest('hex');
      return { transaction_id, currency: 'KES', value, items };
    } catch {
      // Optional measurement must never break checkout or log payment details.
      return empty();
    }
  });
};
