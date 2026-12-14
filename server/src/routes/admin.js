/**
 * EyeKart Phase 7 Admin & Privileged Operations Routes
 * Strictly protected by requireRole('ADMIN').
 * Rejects non-admin roles and client-side role-claim tampering.
 */
const { requireRole } = require('../middleware/auth');
const { getRecentAuditLogs, queryAuditLogs, getAuditLogStats } = require('../services/auditService');
const { listAllOrders, getOrderById, updateOrderStatus, cancelOrder } = require('../services/orderService');
const { getAdminProducts, updateProduct, createDraftProduct, listProductVariants, saveProductVariant } = require('../services/catalogService');
const { adjustStock } = require('../services/inventoryService');
const notificationService = require('../services/notification/notificationService');
const { importCatalog } = require('../db/seedCatalog');
const { logAuditEvent } = require('../services/auditService');
const { query, withTransaction } = require('../db/pool');

async function adminRoutes(fastify, options) {
  // ==========================================
  // 1. AUDIT LOGGING & OVERSIGHT
  // ==========================================
  fastify.get('/api/admin/audit-logs', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const { action, entity, entityId, actorId, actorRole, correlationId, startDate, endDate } = req.query || {};
    const limit = Math.min(Math.max(1, parseInt(req.query.limit || '50', 10)), 100);
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10));

    const result = await queryAuditLogs({
      action,
      entity,
      entityId,
      actorId,
      actorRole,
      correlationId,
      startDate,
      endDate,
      limit,
      offset
    });

    return reply.send({
      success: true,
      count: result.rows.length,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      data: result.rows
    });
  });

  fastify.get('/api/admin/audit-logs/stats', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const stats = await getAuditLogStats();
    return reply.send({
      success: true,
      stats
    });
  });

  // ==========================================
  // 2. ORDER OPERATIONAL CONTROL
  // ==========================================
  // List all orders with bounded pagination and status/payment filters
  fastify.get('/api/admin/orders', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const limit = parseInt(req.query.limit || '20', 10);
    const offset = parseInt(req.query.offset || '0', 10);
    const { status, paymentStatus, search } = req.query || {};

    const result = await listAllOrders({ limit, offset, status, paymentStatus, search });
    return reply.send({
      success: true,
      ...result
    });
  });

  // Detailed operational view of a single order
  fastify.get('/api/admin/orders/:id', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const order = await getOrderById(req.params.id, req.user.id, req.user.role);

    // Fetch associated fulfillment records and timeline events
    const fulfillmentsRes = await query(
      `SELECT * FROM fulfillments WHERE order_id = $1 ORDER BY created_at DESC`,
      [order.id]
    );

    const fulfillmentEventsRes = await query(
      `SELECT fe.*
       FROM fulfillment_events fe
       JOIN fulfillments f ON fe.fulfillment_id = f.id
       WHERE f.order_id = $1
       ORDER BY fe.created_at ASC`,
      [order.id]
    );

    return reply.send({
      success: true,
      order: {
        ...order,
        fulfillments: fulfillmentsRes.rows,
        fulfillmentEvents: fulfillmentEventsRes.rows
      }
    });
  });

  // Update order operational status with state machine & optical/payment gating
  fastify.patch('/api/admin/orders/:id/status', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const { status, reason, stageInfo } = req.body || {};
    if (!status) {
      return reply.status(400).send({
        error: 'Target order status is required.',
        code: 'MISSING_TARGET_STATUS'
      });
    }

    const updatedOrder = await updateOrderStatus(
      req.params.id,
      status,
      req.user.role,
      stageInfo || null,
      req.user.id,
      req.ip,
      reason || 'Operational status update by Administrator'
    );

    return reply.send({
      success: true,
      order: updatedOrder
    });
  });

  // Administrative order cancellation (releases stock and marks order cancelled)
  fastify.post('/api/admin/orders/:id/cancel', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const { reason } = req.body || {};
    const cancelledOrder = await cancelOrder(
      req.params.id,
      req.user.id,
      req.user.role,
      reason || 'Administrative cancellation by Westlands Atelier Operations',
      req.ip
    );

    return reply.send({
      success: true,
      order: cancelledOrder
    });
  });

  // ==========================================
  // 3. CATALOG & PRODUCT INTEGRITY
  // ==========================================
  // List all products with admin metrics (stock, reserved_stock, active state)
  fastify.get('/api/admin/products', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const limit = parseInt(req.query.limit || '50', 10);
    const offset = parseInt(req.query.offset || '0', 10);
    const search = req.query.search;

    const result = await getAdminProducts({ limit, offset, search });
    return reply.send({
      success: true,
      ...result
    });
  });

  fastify.post('/api/admin/products', {
    preHandler: requireRole('ADMIN'),
    schema: { body: {
      type: 'object', required: ['sku', 'name', 'brand', 'shape', 'material', 'dimensions', 'basePrice'],
      additionalProperties: false,
      properties: {
        sku: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9-]{1,63}$' },
        name: { type: 'string', maxLength: 128, pattern: '\\S' },
        brand: { type: 'string', maxLength: 64, pattern: '\\S' },
        shape: { type: 'string', maxLength: 32, pattern: '\\S' },
        material: { type: 'string', maxLength: 255, pattern: '\\S' },
        dimensions: { type: 'string', maxLength: 32, pattern: '\\S' },
        categoryId: { type: 'string', maxLength: 64 },
        basePrice: { type: 'number', minimum: 0, maximum: 9999999999.99, multipleOf: 0.01 }
      }
    } }
  }, async (req, reply) => reply.code(201).send({
    success: true, product: await createDraftProduct(req.body, req.user, req.ip)
  }));

  fastify.get('/api/admin/products/:sku/variants', { preHandler: requireRole('ADMIN') }, async req => ({
    data: await listProductVariants(req.params.sku)
  }));

  fastify.put('/api/admin/products/:sku/variants/:suffix', {
    preHandler: requireRole('ADMIN'),
    schema: {
      params: { type: 'object', required: ['sku', 'suffix'], properties: {
        sku: { type: 'string', pattern: '^[A-Z0-9][A-Z0-9-]{1,63}$' },
        suffix: { type: 'string', pattern: '^-[A-Z0-9]{1,15}$' }
      } },
      body: { type: 'object', additionalProperties: false, required: ['name', 'colorHex', 'priceDelta', 'active'], properties: {
        name: { type: 'string', pattern: '\\S', maxLength: 64 },
        colorHex: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        priceDelta: { type: 'number', minimum: 0, maximum: 9999999999.99, multipleOf: 0.01 },
        active: { type: 'boolean' }
      } }
    }
  }, async req => ({ data: await saveProductVariant(req.params.sku, {
    ...req.body, suffix: req.params.suffix
  }, req.user, req.ip) }));

  // Update product catalog attributes (price in KES >= 0, active state, etc.)
  fastify.patch('/api/admin/products/:sku', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const updatedProduct = await updateProduct(
      req.params.sku,
      req.body || {},
      {
        actorId: req.user.id,
        actorRole: req.user.role,
        ipAddress: req.ip
      }
    );

    return reply.send({
      success: true,
      product: updatedProduct
    });
  });

  // ==========================================
  // 4. INVENTORY CONTROLS & STOCK ADJUSTMENT
  // ==========================================
  // Explicit stock adjustment with mandatory audit reason and delta/newStock
  fastify.post('/api/admin/inventory/adjust', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const { sku, delta, newStock, reason } = req.body || {};

    const adjustment = await adjustStock({
      sku,
      delta,
      newStock,
      reason,
      actorId: req.user.id,
      actorRole: req.user.role,
      ipAddress: req.ip
    });

    return reply.send({
      success: true,
      adjustment
    });
  });

  // ==========================================
  // 5. CUSTOMER ACCOUNTS OVERSIGHT (SANITIZED)
  // ==========================================
  // List customer accounts with strict data minimization (no password_hash, tokens, salts)
  fastify.get('/api/admin/customers', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const limit = Math.min(Math.max(1, parseInt(req.query.limit || '20', 10)), 100);
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10));
    const search = req.query.search;

    const whereClauses = ["role = 'CUSTOMER'"];
    const params = [];

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      whereClauses.push(`(full_name ILIKE $${params.length} OR email ILIKE $${params.length} OR phone ILIKE $${params.length})`);
    }

    const whereStr = `WHERE ${whereClauses.join(' AND ')}`;

    const countRes = await query(`SELECT COUNT(*) as total FROM users ${whereStr}`, params);
    const total = parseInt(countRes.rows[0]?.total || 0, 10);

    params.push(limit);
    const limitIndex = params.length;
    params.push(offset);
    const offsetIndex = params.length;

    const usersRes = await query(`
      SELECT id, email, full_name, phone, role, is_active, created_at, updated_at
      FROM users
      ${whereStr}
      ORDER BY created_at DESC
      LIMIT $${limitIndex} OFFSET $${offsetIndex}
    `, params);

    return reply.send({
      success: true,
      customers: usersRes.rows,
      total,
      limit,
      offset
    });
  });

  // ==========================================
  // 6. NOTIFICATION OUTBOX RELIABILITY MONITORING
  // ==========================================
  fastify.post('/api/admin/notifications/outbox/process', { preHandler: requireRole('ADMIN') }, async () => {
    const results = await notificationService.processOutbox();
    return { success: true, count: results.length, completed: results.filter(row => row.success).length };
  });

  fastify.get('/api/admin/notifications/outbox', { preHandler: requireRole('ADMIN') }, async (req, reply) => {
    const metrics = await notificationService.getOutboxMetrics();
    return reply.send({
      success: true,
      outbox: metrics
    });
  });

  // ==========================================
  // 7. CATALOG IMPORT TRIGGER (PR #119) & PAYMENTS RECONCILIATION
  // ==========================================
  fastify.post('/api/admin/catalog/import', {
    preHandler: requireRole('ADMIN'),
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          dryRun: { type: 'boolean', default: true },
          confirm: { type: 'boolean', default: false }
        }
      }
    }
  }, async (req, reply) => {
    if (!require('../config/env').isDemo) {
      return reply.code(403).send({ success:false, code:'BUNDLED_CATALOG_DISABLED' });
    }
    const dryRun = req.body?.dryRun !== false;
    const confirm = req.body?.confirm === true;
    if (!dryRun && !confirm) {
      return reply.status(400).send({
        success: false,
        code: 'CONFIRMATION_REQUIRED',
        error: 'Set confirm=true to apply the catalog import.'
      });
    }
    const result = await importCatalog({
      db: dryRun ? null : { withTransaction },
      dryRun,
      allowLive: !dryRun && confirm
    });
    if (!dryRun) {
      await logAuditEvent({
        actorId: req.user.id,
        actorRole: req.user.role,
        ipAddress: req.ip,
        correlationId: req.id,
        action: 'CATALOG_IMPORTED',
        entity: 'Catalog',
        entityId: 'canonical-13',
        metadata: result.summary
      });
    }
    return reply.send({ success: true, summary: result.summary });
  });

  fastify.get('/api/admin/payments', {
    preHandler: requireRole('ADMIN'),
    schema: {
      querystring: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
          offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
          status: { type: 'string', maxLength: 32 },
          provider: { type: 'string', maxLength: 32 }
        }
      }
    }
  }, async (req, reply) => {
    const limit = req.query.limit || 25;
    const offset = req.query.offset || 0;
    const status = req.query.status ? String(req.query.status).trim().toUpperCase() : null;
    const provider = req.query.provider ? String(req.query.provider).trim().toUpperCase() : null;
    const { rows } = await query(`
      SELECT pa.id, pa.order_id, o.order_number, o.status AS order_status,
        pa.provider, pa.payment_rail, pa.amount, pa.currency, pa.status,
        pa.transaction_ref, pa.mpesa_receipt_number, pa.failure_reason,
        pa.callback_received_at, pa.created_at, pa.updated_at,
        count(*) OVER ()::int AS total
      FROM payment_attempts pa
      JOIN orders o ON o.id = pa.order_id
      WHERE ($1::text IS NULL OR pa.status = $1)
        AND ($2::text IS NULL OR pa.provider = $2)
      ORDER BY pa.created_at DESC, pa.id DESC
      LIMIT $3 OFFSET $4
    `, [status, provider, limit, offset]);
    const total = rows[0]?.total ?? 0;
    return reply.send({
      success: true,
      data: rows.map(({ total: _total, ...row }) => row),
      total,
      limit,
      offset
    });
  });
}

module.exports = adminRoutes;
