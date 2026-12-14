/**
 * EyeKart Phase 5 Order Service
 * Manages atomic order creation from authoritative quotes, immutable historical product snapshots,
 * strict state machine transitions, IDOR security, and state-aware cancellations.
 */
const { query, getPool, withTransaction } = require('../db/pool');
const { getQuoteById, generateCheckoutQuote } = require('./checkoutService');
const { clearCart } = require('./cartService');
const { logAuditEvent } = require('./auditService');
const { checkIdempotency, saveIdempotency } = require('./idempotencyService');
const { reserveStock, releaseStock, allocateStock } = require('./inventoryService');
const { validateRefractivePowers } = require('./opticalConfigService');
const { requireClinicalIntake, permittedLensConfig } = require('./clinicalIntakeService');
const config = require('../config/env');
const { redeemPromotion } = require('./businessContentService');
const notificationService = require('./notification/notificationService');

const ORDER_STATES = {
  CREATED: 'CREATED',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PAID: 'PAID',
  PROCESSING: 'PROCESSING',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
  EXPIRED: 'EXPIRED'
};

const LEGAL_ORDER_TRANSITIONS = {
  CREATED: ['PAYMENT_PENDING', 'CANCELLED', 'EXPIRED'],
  PAYMENT_PENDING: ['PAID', 'CANCELLED', 'EXPIRED'],
  PAID: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['COMPLETED', 'CANCELLED'],
  CANCELLED: [], // Terminal
  COMPLETED: [], // Terminal
  EXPIRED: []    // Terminal
};

function isValidOrderTransition(fromState, toState) {
  if (fromState === toState) return true;
  const allowed = LEGAL_ORDER_TRANSITIONS[fromState] || [];
  return allowed.includes(toState);
}

/**
 * Generate unique order number (e.g. EK-NBI-XXXXX)
 */
async function generateUniqueOrderNumber() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const num = 'EK-NBI-' + Math.floor(10000 + Math.random() * 90000);
    const check = await query(`SELECT id FROM orders WHERE order_number = $1`, [num]);
    if (check.rows.length === 0) {
      return num;
    }
  }
  return 'EK-NBI-' + Date.now().toString().slice(-6);
}

/**
 * Create order from an authoritative quote inside an atomic transaction
 */
async function createOrderFromQuote({
  userId,
  quoteId = null,
  cartId = null,
  items = null,
  deliveryAddress,
  gateProtocol = null,
  customerSnapshot = {},
  prescriptionSnapshot = null,
  prescriptionId = null,
  idempotencyKey = null,
  actorRole = 'CUSTOMER',
  ipAddress = null
}) {
  if (!userId) {
    const err = new Error('User authentication required to create an order.');
    err.statusCode = 401;
    err.code = 'AUTHENTICATION_REQUIRED';
    throw err;
  }

  if (prescriptionId != null || prescriptionSnapshot != null) requireClinicalIntake();

  // 1. Idempotency Check (payload supplied so a replayed key with a
  // different payload is a conflict, not a replay of the first order).
  // The payload must cover every input that decides what order is built:
  // quoteId, cartId and items (a quote is generated from cartId/items when
  // quoteId is omitted), plus the delivery address. The same object is
  // reused for the save below so check and save can never drift apart.
  // Fields are normalised to null so `undefined` vs `null` cannot change
  // the hash between a check and its save, or between retries.
  const idempotencyPayload = {
    quoteId: quoteId || null,
    cartId: cartId || null,
    items: items || null,
    deliveryAddress,
    gateProtocol,
    customerSnapshot,
    prescriptionSnapshot,
    prescriptionId
  };
  const key = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
  if (key.length > 128) {
    throw Object.assign(new Error('Idempotency key exceeds 128 characters.'), { statusCode: 400, code: 'INVALID_IDEMPOTENCY_KEY' });
  }
  const checkOrderReplay = async client => {
    if (!key) return null;
    let previous = await checkIdempotency(key, userId, '/api/orders', idempotencyPayload, client);
    if (previous.conflict && !gateProtocol && !prescriptionSnapshot && !prescriptionId) {
      const legacyPayload = { quoteId: idempotencyPayload.quoteId, cartId: idempotencyPayload.cartId, items: idempotencyPayload.items, deliveryAddress };
      previous = await checkIdempotency(key, userId, '/api/orders', legacyPayload, client);
    }
    if (previous.conflict) {
      throw Object.assign(new Error('The idempotency key belongs to a different request.'), { statusCode: 409, code: 'IDEMPOTENCY_CONFLICT' });
    }
    return previous.hit ? previous.body : null;
  };
  const replay = await checkOrderReplay();
  if (replay) return replay;

  // 2. Validate and normalize delivery address
  let formattedAddress = deliveryAddress;
  if (typeof deliveryAddress === 'object' && deliveryAddress !== null) {
    formattedAddress = [
      deliveryAddress.street,
      deliveryAddress.estate,
      deliveryAddress.landmark,
      deliveryAddress.county
    ].filter(Boolean).join(', ');
  }
  if (!formattedAddress || typeof formattedAddress !== 'string' || formattedAddress.trim().length < 5) {
    const err = new Error('A complete delivery address is required (minimum 5 characters).');
    err.statusCode = 400;
    err.code = 'INVALID_DELIVERY_ADDRESS';
    throw err;
  }

  let formattedGate = gateProtocol;
  if (typeof gateProtocol === 'object' && gateProtocol !== null) {
    formattedGate = JSON.stringify(gateProtocol);
  }

  // 3. Resolve Authoritative Quote
  const quote = quoteId
    ? await getQuoteById(quoteId)
    : await generateCheckoutQuote({ userId, cartId, items });
  if (!quote) {
    throw Object.assign(new Error('This quote has expired. Refresh your checkout total.'), { statusCode: 409, code: 'QUOTE_EXPIRED' });
  }
  if (quote.userId !== userId || (cartId && quote.cartId !== cartId)) {
    throw Object.assign(new Error('The quote does not belong to this checkout.'), { statusCode: 403, code: 'FORBIDDEN_QUOTE_ACCESS' });
  }
  cartId = quote.cartId;
  if (!quote || !quote.items || quote.items.length === 0) {
    const err = new Error('Cannot create an order with zero items.');
    err.statusCode = 400;
    err.code = 'EMPTY_ORDER_ITEMS';
    throw err;
  }

  for (const item of quote.items) item.lensConfig = permittedLensConfig(item.lensConfig || item.lens_config) || null;

  // Currency validation: Spexlens strictly operates in KES
  if (quote.currency && quote.currency.toUpperCase() !== 'KES') {
    const err = new Error(`Spexlens only supports orders in 'KES' currency. Provided: '${quote.currency}'.`);
    err.statusCode = 400;
    err.code = 'INVALID_CURRENCY';
    throw err;
  }

  // 3b. Validate and link Prescription if provided
  let targetPrescriptionId = prescriptionId;
  if (!targetPrescriptionId && prescriptionSnapshot && (prescriptionSnapshot.id || prescriptionSnapshot.prescriptionId)) {
    targetPrescriptionId = prescriptionSnapshot.id || prescriptionSnapshot.prescriptionId;
  }
  if (!targetPrescriptionId && quote.items) {
    for (const it of quote.items) {
      const cfg = it.lensConfig || it.lens_config;
      if (cfg && (cfg.prescriptionId || cfg.linkedRxId)) {
        targetPrescriptionId = cfg.prescriptionId || cfg.linkedRxId;
        break;
      }
    }
  }

  let linkedPrescription = null;
  if (targetPrescriptionId) {
    const rxCheck = await query(`
      SELECT p.*, r.od_sph, r.od_cyl, r.od_axis, r.od_add, r.os_sph, r.os_cyl, r.os_axis, r.os_add, r.pd
      FROM prescriptions p
      LEFT JOIN prescription_revisions r ON p.id = r.prescription_id AND p.current_revision = r.revision_number
      WHERE p.id::text = $1
    `, [targetPrescriptionId]);
    if (rxCheck.rows.length === 0) {
      const err = new Error('Referenced prescription not found.');
      err.statusCode = 404;
      err.code = 'PRESCRIPTION_NOT_FOUND';
      throw err;
    }
    linkedPrescription = rxCheck.rows[0];
    if (actorRole !== 'ADMIN' && linkedPrescription.user_id !== userId) {
      const err = new Error('Access denied. Cannot associate an order with another customer\'s prescription.');
      err.statusCode = 403;
      err.code = 'FORBIDDEN_PRESCRIPTION_ACCESS';
      throw err;
    }
    if (linkedPrescription.status === 'REJECTED') {
      const err = new Error('Cannot checkout with a rejected prescription. Please submit a valid prescription or book an eye test.');
      err.statusCode = 400;
      err.code = 'PRESCRIPTION_REJECTED';
      throw err;
    }
    if (linkedPrescription.status === 'ARCHIVED') {
      const err = new Error('Cannot checkout with an archived prescription.');
      err.statusCode = 400;
      err.code = 'PRESCRIPTION_ARCHIVED';
      throw err;
    }

    // Validate prescription refractive limits against all items in the quote
    for (const it of quote.items) {
      const prodRes = await query(`SELECT prescription_compatibility FROM products WHERE sku = $1`, [it.sku]);
      if (prodRes.rows.length > 0 && prodRes.rows[0].prescription_compatibility) {
        validateRefractivePowers(prodRes.rows[0].prescription_compatibility, linkedPrescription);
      }
    }
  }

  // Build authoritative immutable clinical snapshot if prescription is linked
  let finalPrescriptionSnapshot = prescriptionSnapshot;
  if (!finalPrescriptionSnapshot && linkedPrescription) {
    finalPrescriptionSnapshot = {
      prescriptionId: linkedPrescription.id,
      revision: linkedPrescription.current_revision || 1,
      status: linkedPrescription.status,
      od_sph: linkedPrescription.od_sph,
      od_cyl: linkedPrescription.od_cyl,
      od_axis: linkedPrescription.od_axis,
      od_add: linkedPrescription.od_add,
      os_sph: linkedPrescription.os_sph,
      os_cyl: linkedPrescription.os_cyl,
      os_axis: linkedPrescription.os_axis,
      os_add: linkedPrescription.os_add,
      pd: linkedPrescription.pd
    };
  }

  // 4. Determine Clinical Review Requirement
  const requiresPrescriptionReview = Boolean(
    linkedPrescription ||
    (finalPrescriptionSnapshot !== null && finalPrescriptionSnapshot !== undefined) ||
    quote.items.some(it => {
      const cfg = it.lensConfig || it.lens_config;
      if (!cfg) return false;
      const mode = String(cfg.prescriptionMode || cfg.prescription_mode || '').toLowerCase();
      return mode && mode !== 'no_rx' && mode !== 'plano';
    })
  );

  let initialPrescriptionStatus = 'NOT_APPLICABLE';
  if (requiresPrescriptionReview) {
    if (linkedPrescription && linkedPrescription.status === 'APPROVED') {
      initialPrescriptionStatus = 'APPROVED';
    } else {
      initialPrescriptionStatus = 'PENDING_OPTOMETRIST_REVIEW';
    }
  }
  const orderNumber = await generateUniqueOrderNumber();

  const initialTracking = {
    stage: "CONFIRMED",
    stageNumber: 1,
    stageTitle: requiresPrescriptionReview
      ? "Stage 1 of 10: Clinical Review Queued"
      : "Stage 1 of 10: Order Confirmed (Frame Only — Cleared for Assembly)",
    routeText: config.isDemo ? 'Simulated order awaiting payment' : 'Order awaiting payment'
  };

  // 5. ATOMIC TRANSACTION: Order Insertion + Items + Stock Reservation + Cart Conversion
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    if (key) {
      await client.query('SELECT pg_advisory_xact_lock(154577529, hashtext($1))', ['order:' + key]);
      const concurrentReplay = await checkOrderReplay(client);
      if (concurrentReplay) {
        await client.query('COMMIT');
        return concurrentReplay;
      }
    }
    const claim = await client.query(`
      SELECT order_id, expires_at > clock_timestamp() AS valid FROM checkout_quotes WHERE id = $1 FOR UPDATE
    `, [quote.id]);
    if (!claim.rows[0]?.valid || claim.rows[0].order_id) {
      throw Object.assign(new Error('This quote has expired or already been used.'), { statusCode: 409, code: 'QUOTE_UNAVAILABLE' });
    }
    if (cartId) {
      const cart = await client.query(`
        SELECT id FROM carts WHERE id = $1 AND user_id = $2 AND status = 'ACTIVE' FOR UPDATE
      `, [cartId, userId]);
      if (!cart.rowCount) throw Object.assign(new Error('Cart is unavailable.'), { statusCode: 409, code: 'CART_UNAVAILABLE' });
    }


    await redeemPromotion(client, quote.promotion);

    // 5a. Insert Order record
    const orderRes = await client.query(
      `INSERT INTO orders (
        order_number, user_id, cart_id, status, payment_status, currency,
        subtotal, vat, delivery_fee, total, delivery_address, gate_protocol,
        customer_snapshot, requires_prescription_review, prescription_status,
        prescription_snapshot, tracking, promotion_code, discount_amount
      ) VALUES ($1, $2, $3, 'CREATED', 'NOT_STARTED', 'KES', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING *`,
      [
        orderNumber,
        userId,
        cartId || null,
        quote.subtotal,
        quote.vat,
        quote.deliveryFee,
        quote.total,
        formattedAddress.trim(),
        formattedGate ? formattedGate.trim() : null,
        JSON.stringify(customerSnapshot),
        requiresPrescriptionReview,
        initialPrescriptionStatus,
        finalPrescriptionSnapshot ? JSON.stringify(finalPrescriptionSnapshot) : null,
        JSON.stringify(initialTracking),
        quote.promotion?.code || null,
        quote.discountAmount || 0
      ]
    );
    const order = orderRes.rows[0];

    // 5b. Fetch real product details from database and insert immutable order items
    const savedItems = [];
    for (const it of quote.items) {
      const prodRes = await client.query(`SELECT * FROM products WHERE sku = $1`, [it.sku]);
      if (prodRes.rows.length === 0) {
        const err = new Error(`Product SKU '${it.sku}' not found.`);
        err.statusCode = 404;
        err.code = 'PRODUCT_NOT_FOUND';
        throw err;
      }
      const product = prodRes.rows[0];
      if (!product.is_active) {
        const err = new Error(`Product '${it.sku}' is inactive and cannot be ordered.`);
        err.statusCode = 400;
        err.code = 'PRODUCT_INACTIVE';
        throw err;
      }

      const productSnapshot = {
        sku: product.sku,
        name: product.name,
        brand: product.brand,
        category_id: product.category_id,
        collection_id: product.collection_id,
        shape: product.shape,
        material: product.material,
        dimensions: product.dimensions,
        weight: product.weight,
        base_price: Number(product.base_price),
        compare_at_price: product.compare_at_price ? Number(product.compare_at_price) : null,
        gallery: product.gallery,
        prescription_compatibility: product.prescription_compatibility
      };

      const itemRes = await client.query(
        `INSERT INTO order_items (
          order_id, sku, name, variant, qty, frame_price, lens_price, total_price, lens_config, product_snapshot
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *`,
        [
          order.id,
          it.sku,
          it.name,
          it.variant || 'Standard',
          it.qty || 1,
          it.framePrice !== undefined ? it.framePrice : (it.authoritativeFramePrice || 0),
          it.lensPrice !== undefined ? it.lensPrice : (it.authoritativeLensPrice || 0),
          it.totalPrice !== undefined ? it.totalPrice : (it.authoritativeItemTotal || 0),
          it.lensConfig ? JSON.stringify(it.lensConfig) : null,
          JSON.stringify(productSnapshot)
        ]
      );
      savedItems.push(itemRes.rows[0]);
    }

    // Reserve the total per frame SKU even when several variants share stock.
    const quantityBySku = new Map();
    for (const { sku, qty } of quote.items) quantityBySku.set(sku, (quantityBySku.get(sku) || 0) + qty);
    const reservations = [...quantityBySku.entries()].sort().map(([sku, qty]) => ({ sku, qty }));
    await reserveStock({
      orderId: order.id,
      items: reservations,
      client, // Participating in the atomic transaction
      actorId: userId,
      actorRole,
      ipAddress
    });

    // 5d. Clear cart and mark converted if cartId was provided
    if (cartId) {
      await client.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cartId]);
      await client.query(`UPDATE carts SET status = 'CONVERTED', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [cartId]);
    }

    // 5e. Atomically link prescription to order if applicable
    if (targetPrescriptionId) {
      await client.query(
        `UPDATE prescriptions SET order_id = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND order_id IS NULL`,
        [order.id, targetPrescriptionId]
      );
    }

    // 5f. Transactional Outbox: Enqueue ORDER_CREATED notification within same DB transaction
    const snap = customerSnapshot || {};
    const recipientPhone = snap.phone || null;
    const recipientEmail = snap.email || null;

    if (recipientPhone) {
      await notificationService.enqueueOutbox({
        client,
        userId,
        recipient: recipientPhone,
        channel: 'SMS',
        templateId: 'ORDER_CREATED',
        payload: { orderNumber: order.order_number, total: order.total },
        resourceId: order.id
      }).catch(notifErr => {
        console.warn('[OrderService] Outbox SMS enqueue warning:', notifErr.message);
      });
    }

    if (recipientEmail) {
      await notificationService.enqueueOutbox({
        client,
        userId,
        recipient: recipientEmail,
        channel: 'EMAIL',
        templateId: 'ORDER_CREATED',
        payload: { orderNumber: order.order_number, total: order.total },
        resourceId: order.id
      }).catch(notifErr => {
        console.warn('[OrderService] Outbox Email enqueue warning:', notifErr.message);
      });
    }

    const fullOrder = { ...order, items: savedItems };
    await client.query('UPDATE checkout_quotes SET order_id = $2 WHERE id = $1', [quote.id, order.id]);
    await logAuditEvent({
      actorId: userId, actorRole, ipAddress, action: 'ORDER_CREATED', entity: 'Order', entityId: order.id,
      metadata: { orderNumber: order.order_number, total: order.total, currency: order.currency, itemCount: savedItems.length }
    }, client);
    if (key) await saveIdempotency(key, userId, '/api/orders', idempotencyPayload, 201, fullOrder, 24, client);
    await client.query('COMMIT');

    notificationService.processOutbox().catch(error => {
      console.warn('[OrderService] Post-commit outbox processing failed:', error.code || 'PROCESSING_ERROR');
    });
    return fullOrder;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Retrieve a specific order with strict IDOR access control
 */
async function getOrderById(orderId, userId, userRole) {
  const orderRes = await query(
    `SELECT * FROM orders WHERE id::text = $1 OR order_number = $1`,
    [orderId]
  );

  if (orderRes.rows.length === 0) {
    const err = new Error(`Order '${orderId}' not found.`);
    err.statusCode = 404;
    err.code = 'ORDER_NOT_FOUND';
    throw err;
  }

  const order = orderRes.rows[0];

  // IDOR Protection: Must be the order owner OR a privileged role
  const isPrivileged = (userRole === 'ADMIN' || userRole === 'STORE_STAFF' || userRole === 'LAB_TECH' || userRole === 'OPTOMETRIST');
  if (order.user_id !== userId && !isPrivileged) {
    const err = new Error('You do not have permission to access this order.');
    err.statusCode = 403;
    err.code = 'UNAUTHORIZED_ORDER_ACCESS';
    throw err;
  }

  const itemsRes = await query(`SELECT * FROM order_items WHERE order_id = $1`, [order.id]);
  const attemptsRes = await query(`SELECT * FROM payment_attempts WHERE order_id = $1 ORDER BY created_at DESC`, [order.id]);

  return {
    ...order,
    items: itemsRes.rows,
    paymentAttempts: attemptsRes.rows
  };
}

/**
 * List orders for the authenticated customer (Strictly scoped to requesting customer)
 */
async function listCustomerOrders(userId, { limit = 20, offset = 0 } = {}) {
  const ordersRes = await query(
    `SELECT o.*, 
            COUNT(oi.id) as item_count,
            COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
     FROM orders o
     LEFT JOIN order_items oi ON o.id = oi.order_id
     WHERE o.user_id = $1
     GROUP BY o.id
     ORDER BY o.created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );

  return ordersRes.rows;
}

/**
 * List all orders across the platform (Admin & Operations oversight)
 */
async function listAllOrders({ limit = 20, offset = 0, status = null, paymentStatus = null, search = null } = {}) {
  const cleanLimit = Math.min(Math.max(1, parseInt(limit || 20, 10)), 100);
  const cleanOffset = Math.max(0, parseInt(offset || 0, 10));

  if (status && !Object.values(ORDER_STATES).includes(status)) {
    const err = new Error(`Invalid status filter: '${status}'. Allowed values: ${Object.values(ORDER_STATES).join(', ')}`);
    err.statusCode = 400;
    err.code = 'INVALID_ORDER_STATUS_FILTER';
    throw err;
  }

  const whereClauses = [];
  const params = [];

  if (status) {
    params.push(status);
    whereClauses.push(`o.status = $${params.length}`);
  }

  if (paymentStatus) {
    params.push(paymentStatus);
    whereClauses.push(`o.payment_status = $${params.length}`);
  }

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    whereClauses.push(`(o.order_number ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.phone ILIKE $${params.length})`);
  }

  const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const countRes = await query(
    `SELECT COUNT(DISTINCT o.id) as total FROM orders o JOIN users u ON o.user_id = u.id ${whereStr}`,
    params
  );
  const total = parseInt(countRes.rows[0]?.total || 0, 10);

  params.push(cleanLimit);
  const limitIndex = params.length;
  params.push(cleanOffset);
  const offsetIndex = params.length;

  const ordersRes = await query(
    `SELECT o.*, 
            u.full_name as customer_name,
            u.email as customer_email,
            u.phone as customer_phone,
            COUNT(oi.id) as item_count,
            COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
     FROM orders o
     JOIN users u ON o.user_id = u.id
     LEFT JOIN order_items oi ON o.id = oi.order_id
     ${whereStr}
     GROUP BY o.id, u.full_name, u.email, u.phone
     ORDER BY o.created_at DESC
     LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
    params
  );

  return {
    orders: ordersRes.rows,
    total,
    limit: cleanLimit,
    offset: cleanOffset
  };
}

/**
 * Cancel order with strict state machine validation and inventory release
 */
async function cancelOrder(orderId, userId, userRole, reason = null, ipAddress = null) {
  const existing = await getOrderById(orderId, userId, userRole);
  const result = await withTransaction(async client => {
    const { rows: [order] } = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [existing.id]);
    if (!order || (order.user_id !== userId && userRole !== 'ADMIN' && userRole !== 'STORE_STAFF')) {
      throw Object.assign(new Error('Order unavailable for cancellation.'), { statusCode: 403, code: 'ORDER_CANCELLATION_FORBIDDEN' });
    }

    // Terminal state guards
    if (order.status === ORDER_STATES.COMPLETED) {
      const err = new Error('Completed orders cannot be cancelled.');
      err.statusCode = 400;
      err.code = 'ORDER_CANNOT_BE_CANCELLED';
      throw err;
    }

    if (order.status === ORDER_STATES.CANCELLED) {
      const err = new Error('Order is already cancelled.');
      err.statusCode = 400;
      err.code = 'ORDER_ALREADY_CANCELLED';
      throw err;
    }

    if (order.status === ORDER_STATES.EXPIRED) {
      const err = new Error('Expired orders cannot be cancelled.');
      err.statusCode = 400;
      err.code = 'ORDER_ALREADY_EXPIRED';
      throw err;
    }

    // Processing state guard: Customers cannot unilaterally cancel custom orders undergoing lab surfacing
    if (order.status === ORDER_STATES.PROCESSING && userRole !== 'ADMIN') {
      const err = new Error('Orders currently undergoing laboratory surfacing cannot be self-cancelled. Please contact the Westlands Atelier.');
      err.statusCode = 400;
      err.code = 'CANNOT_CANCEL_PROCESSING_ORDER';
      throw err;
    }

    if (!isValidOrderTransition(order.status, ORDER_STATES.CANCELLED)) {
      const err = new Error(`Illegal order state transition from '${order.status}' to 'CANCELLED'.`);
      err.statusCode = 400;
      err.code = 'ILLEGAL_ORDER_STATE_TRANSITION';
      throw err;
    }

    const cancelReason = reason || 'Customer requested order cancellation prior to laboratory processing.';
    const cancelTime = new Date();

    // If payment was SUCCESS, note refund queue status (safely clarifying that live automated refunds require live M-PESA API credentials)
    let refundMetadata = null;
    if (order.payment_status === 'SUCCESS') {
      refundMetadata = {
        refundStatus: 'REFUND_PENDING_MANUAL',
        refundNote: 'Simulated refund record queued. Live financial reversal requires provisioned Safaricom Daraja B2C credentials.',
        refundAmount: Number(order.total)
      };
    }

    const updatedRes = await client.query(
      `UPDATE orders
       SET status = 'CANCELLED',
           cancelled_at = $1,
           cancel_reason = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [cancelTime, cancelReason, order.id]
    );

    await releaseStock({ client, orderId: order.id, actorId: userId, actorRole: userRole, ipAddress });

    await logAuditEvent({
      actorId: userId,
      actorRole: userRole,
      ipAddress,
      action: 'ORDER_CANCELLED',
      entity: 'Order',
      entityId: order.id,
      metadata: {
        orderNumber: order.order_number,
        reason: cancelReason,
        refundMetadata
      }
    }, client);

    return { ...updatedRes.rows[0], refundMetadata };
  });

  // Transactional notification on order cancellation
  if (result.customer_snapshot) {
    const cs = typeof result.customer_snapshot === 'string' ? JSON.parse(result.customer_snapshot) : result.customer_snapshot;
    const recipient = cs.phone || cs.email;
    const channel = cs.phone ? 'SMS' : 'EMAIL';
    if (recipient) {
      notificationService.sendTransactionalNotification({
        userId: result.user_id,
        recipient,
        channel,
        templateId: 'ORDER_CANCELLED',
        payload: { orderNumber: result.order_number, reason: result.cancel_reason },
        resourceId: result.id,
        ipAddress
      }).catch(err => console.warn('[OrderService] Cancel notification warning:', err.message));
    }
  }

  return result;
}

/**
 * Privileged order status update with state machine validation and row-level locking
 */
async function updateOrderStatus(orderId, newStatus, userRole, stageInfo = null, actorId = null, ipAddress = null, reason = null) {
  // Optometrists review prescriptions; only ADMIN and STORE_STAFF update operational order status
  if (userRole !== 'ADMIN' && userRole !== 'STORE_STAFF') {
    const err = new Error('Privilege required to update operational order status.');
    err.statusCode = 403;
    err.code = 'UNAUTHORIZED_ORDER_UPDATE';
    throw err;
  }

  if (!Object.values(ORDER_STATES).includes(newStatus)) {
    const err = new Error(`Invalid target order status: '${newStatus}'.`);
    err.statusCode = 400;
    err.code = 'INVALID_ORDER_STATUS';
    throw err;
  }

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const orderRes = await client.query(
      `SELECT * FROM orders WHERE id::text = $1 OR order_number = $1 FOR UPDATE`,
      [orderId]
    );

    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      const err = new Error('Order not found.');
      err.statusCode = 404;
      err.code = 'ORDER_NOT_FOUND';
      throw err;
    }

    const order = orderRes.rows[0];

    // Terminal state protection: Cannot transition OUT of COMPLETED, CANCELLED, or EXPIRED
    if ([ORDER_STATES.COMPLETED, ORDER_STATES.CANCELLED, ORDER_STATES.EXPIRED].includes(order.status) && order.status !== newStatus) {
      await client.query('ROLLBACK');
      const err = new Error(`Cannot transition order from terminal state '${order.status}'.`);
      err.statusCode = 400;
      err.code = 'TERMINAL_STATE_IMMUTABLE';
      throw err;
    }

    // Legal state transition verification
    if (!isValidOrderTransition(order.status, newStatus)) {
      await client.query('ROLLBACK');
      const err = new Error(`Illegal order state transition from '${order.status}' to '${newStatus}'.`);
      err.statusCode = 400;
      err.code = 'ILLEGAL_ORDER_STATE_TRANSITION';
      throw err;
    }

    if (newStatus === ORDER_STATES.PAID && order.payment_status !== 'SUCCESS') {
      throw Object.assign(new Error('Payment must be confirmed by the payment service.'), {
        statusCode: 409, code: 'PAYMENT_CONFIRMATION_REQUIRED'
      });
    }

    // Gating for PROCESSING:
    if (newStatus === ORDER_STATES.PROCESSING) {
      const isPaid = order.payment_status === 'SUCCESS';
      if (!isPaid) {
        await client.query('ROLLBACK');
        const err = new Error('Cannot move unpaid order to PROCESSING. Payment must be confirmed.');
        err.statusCode = 400;
        err.code = 'UNPAID_ORDER_PROCESSING_BLOCKED';
        throw err;
      }
      if (order.requires_prescription_review && order.prescription_status !== 'APPROVED') {
        await client.query('ROLLBACK');
        const err = new Error(`Optical order cannot move to PROCESSING without approved prescription. Current prescription status is '${order.prescription_status}'.`);
        err.statusCode = 400;
        err.code = 'OPTICAL_GATE_BLOCKED';
        throw err;
      }
    }

    // Gating for COMPLETED:
    if (newStatus === ORDER_STATES.COMPLETED) {
      const isPaid = order.payment_status === 'SUCCESS';
      if (!isPaid) {
        await client.query('ROLLBACK');
        const err = new Error('Cannot complete an unpaid order. Payment must be confirmed.');
        err.statusCode = 400;
        err.code = 'UNPAID_ORDER_COMPLETION_BLOCKED';
        throw err;
      }
      if (order.requires_prescription_review && order.prescription_status !== 'APPROVED') {
        await client.query('ROLLBACK');
        const err = new Error(`Cannot complete optical order without approved prescription. Current prescription status is '${order.prescription_status}'.`);
        err.statusCode = 400;
        err.code = 'OPTICAL_GATE_BLOCKED';
        throw err;
      }
    }

    const updatedRes = await client.query(
      `UPDATE orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *`,
      [newStatus, order.id]
    );

    // Keep inventory changes in the order transaction.
    if (newStatus === ORDER_STATES.CANCELLED) {
      await releaseStock({ client, orderId: order.id, actorId, actorRole: userRole, ipAddress });
    } else if (newStatus === ORDER_STATES.COMPLETED) {
      await allocateStock({ client, orderId: order.id, actorId, actorRole: userRole, ipAddress });
    }

    // Enqueue outbox notification for status changes
    if (order.customer_snapshot) {
      const cs = typeof order.customer_snapshot === 'string' ? JSON.parse(order.customer_snapshot) : order.customer_snapshot;
      const recipient = cs.phone || cs.email;
      const channel = cs.phone ? 'SMS' : 'EMAIL';
      const templateId = newStatus === ORDER_STATES.PROCESSING ? 'ORDER_PROCESSING'
                       : newStatus === ORDER_STATES.CANCELLED ? 'ORDER_CANCELLED'
                       : null;
      if (recipient && templateId) {
        await notificationService.enqueueOutbox({
          client,
          userId: order.user_id,
          recipient,
          channel,
          templateId,
          payload: { orderNumber: order.order_number, reason },
          resourceId: order.id
        }).catch(notifErr => {
          console.warn('[OrderService] updateOrderStatus outbox warning:', notifErr.message);
        });
      }
    }

    await client.query('COMMIT');

    // Post-commit outbox processing
    notificationService.processOutbox().catch(() => {});

    await logAuditEvent({
      actorId,
      actorRole: userRole,
      ipAddress,
      action: 'ORDER_STATUS_UPDATED',
      entity: 'Order',
      entityId: order.id,
      metadata: {
        previousStatus: order.status,
        newStatus,
        orderNumber: order.order_number,
        reason
      }
    });

    return updatedRes.rows[0];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  ORDER_STATES,
  LEGAL_ORDER_TRANSITIONS,
  isValidOrderTransition,
  createOrderFromQuote,
  getOrderById,
  listCustomerOrders,
  listAllOrders,
  cancelOrder,
  updateOrderStatus
};
