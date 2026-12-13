-- Local transaction only. The worker repeats google_projection before each
-- write, so retries and explicit backfills always use the same field policy.
-- Only movement deltas are added here. Existing source rows remain authoritative.
CREATE TABLE IF NOT EXISTS google_inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku varchar(64) NOT NULL,
  stock_delta integer NOT NULL,
  reserved_delta integer NOT NULL,
  stock integer NOT NULL,
  reserved_stock integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- A demo or sandbox completion must never become accounting revenue. Match
-- the local callback evidence written by webhookService after verification.
-- Neither receipt nor callback content leaves this projection boundary.
CREATE OR REPLACE VIEW google_payment_projection AS
SELECT p.id, p.order_id, o.order_number, p.amount, p.currency, p.updated_at,
       CASE WHEN p.provider IN ('DEMO', 'MPESA_DARAJA') THEN p.provider ELSE 'OTHER' END AS provider,
       CASE
         WHEN p.status <> 'SUCCESS' THEN
           CASE WHEN p.status IN ('INITIATED','PENDING','FAILED','CANCELLED','EXPIRED')
                THEN p.status ELSE 'RECONCILIATION_REQUIRED' END
         WHEN p.provider = 'DEMO' THEN 'DEMO_SUCCESS'
         WHEN p.metadata->>'environment' = 'SANDBOX' THEN 'SANDBOX_SUCCESS'
         WHEN p.provider = 'MPESA_DARAJA' AND p.metadata->>'environment' = 'LIVE'
              AND p.amount = o.total AND p.currency = o.currency AND o.currency = 'KES'
              AND p.callback_received_at IS NOT NULL AND NULLIF(p.checkout_request_id,'') IS NOT NULL
              AND NULLIF(p.mpesa_receipt_number,'') = p.transaction_ref
              AND o.payment_status = 'SUCCESS' THEN 'SUCCESS'
         ELSE 'RECONCILIATION_REQUIRED'
       END AS status
  FROM payment_attempts p JOIN orders o ON o.id = p.order_id;

CREATE OR REPLACE FUNCTION google_projection(register_name text, entity_key text)
RETURNS jsonb LANGUAGE plpgsql SET timezone = 'UTC' AS $$
DECLARE
  projection jsonb;
BEGIN
  CASE register_name
    WHEN 'feedback' THEN
      SELECT jsonb_build_object('rating',rating,'submitted_at',submitted_at) INTO projection
      FROM google_feedback WHERE mirror_id=entity_key::uuid AND submitted_at>now()-interval '90 days';
    WHEN 'orders' THEN
      SELECT jsonb_build_object(
        'order_number', o.order_number, 'created_at', o.created_at, 'updated_at', o.updated_at,
        'status', CASE WHEN o.status = 'PAID' AND p.status IS DISTINCT FROM 'SUCCESS'
                       THEN 'PAYMENT_REVIEW' ELSE o.status END,
        'payment_status', CASE WHEN o.payment_status = 'SUCCESS'
            THEN COALESCE(p.status, 'RECONCILIATION_REQUIRED') ELSE o.payment_status END,
        'payment_method', p.provider, 'currency', o.currency, 'subtotal', o.subtotal,
        'vat', o.vat, 'delivery_fee', o.delivery_fee, 'total', o.total,
        'fulfillment_status', f.status
      ) INTO projection
      FROM orders o
      LEFT JOIN LATERAL (
        SELECT candidate.provider, candidate.status
        FROM google_payment_projection candidate
        WHERE candidate.order_id = o.id
        ORDER BY (candidate.status = 'SUCCESS') DESC, candidate.updated_at DESC, candidate.id
        LIMIT 1
      ) p ON TRUE
      LEFT JOIN fulfillments f ON f.order_id = o.id
      WHERE o.id = entity_key::uuid;
    WHEN 'payments' THEN
      SELECT jsonb_build_object('order_number', order_number, 'provider', provider,
        'amount', amount, 'currency', currency, 'status', status, 'updated_at', updated_at)
      INTO projection FROM google_payment_projection WHERE id = entity_key::uuid;
    WHEN 'order_items' THEN
      SELECT jsonb_build_object('order_number', o.order_number, 'sku', i.sku,
        'name', i.name, 'variant', i.variant, 'qty', i.qty, 'frame_price', i.frame_price,
        'lens_price', i.lens_price, 'total_price', i.total_price, 'created_at', i.created_at)
      INTO projection FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE i.id = entity_key::uuid;
    WHEN 'inventory' THEN
      SELECT jsonb_build_object('sku', sku, 'name', name, 'category_id', category_id,
        'base_price', base_price, 'stock', stock, 'reserved_stock', reserved_stock,
        'available_stock', greatest(0, stock - reserved_stock), 'is_active', is_active,
        'updated_at', updated_at)
      INTO projection FROM products WHERE sku = entity_key;
    WHEN 'inventory_movements' THEN
      SELECT jsonb_build_object('sku', sku, 'stock_delta', stock_delta,
        'reserved_delta', reserved_delta, 'stock', stock, 'reserved_stock', reserved_stock,
        'created_at', created_at)
      INTO projection FROM google_inventory_movements WHERE id = entity_key::uuid;
    WHEN 'product_variants' THEN
      SELECT jsonb_build_object('sku', sku, 'name', name, 'sku_suffix', sku_suffix,
        'price_delta', price_delta, 'is_active', is_active, 'created_at', created_at)
      INTO projection FROM product_variants WHERE id = entity_key::uuid;
    WHEN 'appointments' THEN
      SELECT jsonb_build_object('booking_reference', booking_reference, 'status', status,
        'start_time', start_time, 'end_time', end_time, 'timezone', 'Africa/Nairobi',
        'updated_at', updated_at)
      INTO projection FROM appointments WHERE id = entity_key::uuid;
    ELSE
      RAISE EXCEPTION 'Unsupported Google register' USING ERRCODE='22023';
  END CASE;
  RETURN projection || jsonb_build_object('register', register_name);
END $$;

-- All branches use typed columns. Do not serialize a whole NEW or OLD record:
-- even free-text notes and cancellation reasons can contain medical information.
CREATE OR REPLACE FUNCTION google_capture_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  register_name text := TG_ARGV[0];
  entity_key text;
  event_name text := lower(TG_OP);
  snapshot jsonb;
  notify_customer boolean := false;
  mirror_calendar boolean := false;
  movement_key text;
BEGIN
  IF TG_TABLE_NAME = 'google_feedback' THEN
    entity_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.mirror_id ELSE NEW.mirror_id END;
  ELSIF TG_TABLE_NAME = 'products' THEN
    entity_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.sku ELSE NEW.sku END;
  ELSIF TG_TABLE_NAME = 'fulfillments' THEN
    entity_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END;
  ELSE
    entity_key := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  END IF;
  snapshot := google_projection(register_name, entity_key);
  IF snapshot IS NULL THEN
    -- A cascaded delete can remove the parent before its children. The parent
    -- order trigger owns removal of its register row.
    IF TG_TABLE_NAME = 'fulfillments' THEN RETURN NULL; END IF;
    snapshot := jsonb_build_object('register', register_name, 'event', 'deleted');
    PERFORM google_enqueue('sheets', 'sync', entity_key, snapshot);
    IF register_name = 'appointments' THEN
      PERFORM google_enqueue('calendar', 'sync', entity_key, snapshot);
    END IF;
    RETURN NULL;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'orders' THEN
      IF TG_OP = 'INSERT' AND NEW.status = 'CREATED' THEN
        event_name := 'order_created';
        notify_customer := true;
      ELSIF TG_OP = 'UPDATE' AND NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM NEW.status THEN
        event_name := 'order_cancelled';
        notify_customer := true;
      ELSIF TG_OP = 'UPDATE' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status
            AND snapshot->>'payment_status' = 'SUCCESS' THEN
        event_name := 'payment_verified';
        notify_customer := true;
      END IF;
    WHEN 'fulfillments' THEN
      IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN RETURN NULL; END IF;
      IF TG_OP <> 'DELETE' AND NEW.status IN ('DISPATCHED','DELIVERED') THEN
        event_name := lower(NEW.status);
        notify_customer := snapshot->>'payment_status' = 'SUCCESS';
      END IF;
    WHEN 'products' THEN
      IF TG_OP = 'UPDATE' AND (NEW.stock, NEW.reserved_stock) IS DISTINCT FROM (OLD.stock, OLD.reserved_stock) THEN
        INSERT INTO google_inventory_movements(sku, stock_delta, reserved_delta, stock, reserved_stock)
        VALUES (NEW.sku, NEW.stock - OLD.stock, NEW.reserved_stock - OLD.reserved_stock, NEW.stock, NEW.reserved_stock)
        RETURNING id INTO movement_key;
        PERFORM google_enqueue('sheets', 'sync', movement_key,
          google_projection('inventory_movements', movement_key) || jsonb_build_object('event', 'adjustment'));
        -- Alert on threshold crossings, never on repeated reads of a low SKU.
        IF NEW.is_active AND OLD.stock - OLD.reserved_stock > 3 AND NEW.stock - NEW.reserved_stock <= 3 THEN
          event_name := 'low_stock';
          notify_customer := true;
        END IF;
      END IF;
    WHEN 'appointments' THEN
      mirror_calendar := NEW.status = 'CONFIRMED' OR NEW.status IN ('RESCHEDULED','CANCELLED','EXPIRED')
                         OR (TG_OP = 'UPDATE' AND OLD.status = 'CONFIRMED' AND NEW.status = 'BOOKED');
      IF NEW.status = 'CONFIRMED' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
        event_name := 'appointment_confirmed';
        notify_customer := true;
      ELSIF TG_OP = 'UPDATE' AND NEW.status = 'CANCELLED' AND NEW.status <> OLD.status THEN
        event_name := 'appointment_cancelled';
        notify_customer := true;
      ELSIF TG_OP = 'UPDATE' AND (NEW.start_time, NEW.end_time) IS DISTINCT FROM (OLD.start_time, OLD.end_time) THEN
        event_name := 'appointment_rescheduled';
        notify_customer := true;
      END IF;
    ELSE NULL;
  END CASE;

  snapshot := snapshot || jsonb_build_object('event', event_name);
  PERFORM google_enqueue('sheets', 'sync', entity_key, snapshot);
  IF register_name = 'orders' THEN
    PERFORM google_enqueue('docs', 'sync', entity_key, snapshot);
  END IF;
  IF notify_customer THEN PERFORM google_enqueue('gmail', 'sync', entity_key, snapshot); END IF;
  IF mirror_calendar THEN PERFORM google_enqueue('calendar', 'sync', entity_key, snapshot); END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS google_ratings ON google_feedback;
CREATE TRIGGER google_ratings AFTER INSERT OR DELETE OR UPDATE OF rating,submitted_at ON google_feedback
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('feedback');
DROP TRIGGER IF EXISTS google_orders ON orders;
CREATE TRIGGER google_orders AFTER INSERT OR DELETE OR UPDATE OF
  status, payment_status, currency, subtotal, vat, delivery_fee, total ON orders
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('orders');
DROP TRIGGER IF EXISTS google_items ON order_items;
CREATE TRIGGER google_items AFTER INSERT OR DELETE OR UPDATE OF
  sku, name, variant, qty, frame_price, lens_price, total_price ON order_items
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('order_items');
DROP TRIGGER IF EXISTS google_fulfillments ON fulfillments;
CREATE TRIGGER google_fulfillments AFTER INSERT OR DELETE OR UPDATE OF status ON fulfillments
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('orders');
DROP TRIGGER IF EXISTS google_inventory ON products;
CREATE TRIGGER google_inventory AFTER INSERT OR DELETE OR UPDATE OF
  name, category_id, base_price, stock, reserved_stock, is_active ON products
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('inventory');
DROP TRIGGER IF EXISTS google_variants ON product_variants;
CREATE TRIGGER google_variants AFTER INSERT OR DELETE OR UPDATE OF
  sku, name, sku_suffix, price_delta, is_active ON product_variants
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('product_variants');
DROP TRIGGER IF EXISTS google_appointments ON appointments;
CREATE TRIGGER google_appointments AFTER INSERT OR DELETE OR UPDATE OF
  status, start_time, end_time ON appointments
  FOR EACH ROW EXECUTE FUNCTION google_capture_event('appointments');
-- The existing callback handler writes the attempt before the order within
-- one transaction. Inspect both final rows before labeling a payment verified.
DROP TRIGGER IF EXISTS google_payments ON payment_attempts;
CREATE CONSTRAINT TRIGGER google_payments AFTER INSERT OR UPDATE OR DELETE ON payment_attempts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION google_capture_event('payments');

-- Historical sync is explicitly requested by the admin route. Never replay
-- customer mail, create calendars or generate documents as a side effect.
CREATE OR REPLACE FUNCTION google_backfill(register_name text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  relation_name text;
  key_column text;
  entity_key text;
  snapshot jsonb;
  processed integer := 0;
BEGIN
  relation_name := CASE register_name
    WHEN 'inventory' THEN 'products' WHEN 'inventory_movements' THEN 'google_inventory_movements'
    WHEN 'payments' THEN 'payment_attempts' WHEN 'orders' THEN 'orders'
    WHEN 'order_items' THEN 'order_items' WHEN 'appointments' THEN 'appointments'
    WHEN 'product_variants' THEN 'product_variants' END;
  IF relation_name IS NULL THEN RAISE EXCEPTION 'Unsupported Google register' USING ERRCODE='22023'; END IF;
  key_column := CASE WHEN register_name = 'inventory' THEN 'sku' ELSE 'id' END;
  FOR entity_key IN EXECUTE format('SELECT %I::text FROM %I ORDER BY 1', key_column, relation_name) LOOP
    snapshot := google_projection(register_name, entity_key);
    IF snapshot IS NOT NULL THEN
      PERFORM google_enqueue('sheets', 'sync', entity_key, snapshot || jsonb_build_object('event', 'backfill'));
      processed := processed + 1;
    END IF;
  END LOOP;
  RETURN processed;
END $$;
