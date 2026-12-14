-- Older order tables predate payment evidence. Keep unknown evidence null.
ALTER TABLE payment_attempts
 ADD COLUMN IF NOT EXISTS currency VARCHAR(8),
 ADD COLUMN IF NOT EXISTS payment_rail VARCHAR(64),
 ADD COLUMN IF NOT EXISTS transaction_ref VARCHAR(64),
 ADD COLUMN IF NOT EXISTS failure_reason TEXT,
 ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
ALTER TABLE fulfillments
 ADD COLUMN IF NOT EXISTS notes TEXT,
 ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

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
    ELSE RAISE EXCEPTION 'Only order summaries are supported' USING ERRCODE='22023';
  END CASE;
  RETURN projection || jsonb_build_object('register','orders');
END $$;

-- Only order lifecycle signals enter this outbox. No provider call or mail
-- recipient lookup inside a checkout transaction.
CREATE OR REPLACE FUNCTION google_capture_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  key text;
  snapshot jsonb;
  event_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM google_environment) THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='orders' THEN
    key := NEW.id;
    IF TG_OP='INSERT' THEN event_name := 'order_created';
    ELSIF NEW.status='CANCELLED' AND NEW.status IS DISTINCT FROM OLD.status THEN event_name := 'order_cancelled';
    END IF;
  ELSE
    key := NEW.order_id;
  END IF;
  snapshot := google_projection('orders',key);
  IF snapshot IS NULL THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM google_environment WHERE environment='live')
    AND (snapshot->>'order_number' ~* '^(test|demo|sample|sandbox)' OR
      snapshot->>'payment_method'='DEMO' OR snapshot->>'payment_status'='SANDBOX_SUCCESS') THEN RETURN NULL;
  END IF;
  PERFORM google_enqueue('drive','sync',key,snapshot);
  IF snapshot->>'payment_status'='SUCCESS' AND snapshot->>'status'<>'CANCELLED' THEN
    IF TG_TABLE_NAME='payment_attempts' OR (TG_TABLE_NAME='orders' AND TG_OP='UPDATE') THEN
      -- Deduplicated across the order update and the deferred payment signal.
      PERFORM google_enqueue('gmail','sync',key,jsonb_build_object('register','orders',
        'order_number',snapshot->>'order_number','event','payment_verified'));
    END IF;
    IF TG_TABLE_NAME='fulfillments' AND NEW.status IN ('DISPATCHED','DELIVERED') THEN
      event_name := lower(NEW.status);
    END IF;
  END IF;
  IF event_name IS NOT NULL THEN
    PERFORM google_enqueue('gmail','sync',key,jsonb_build_object('register','orders',
      'order_number',snapshot->>'order_number','event',event_name));
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS google_orders ON orders;
CREATE TRIGGER google_orders AFTER INSERT OR UPDATE OF status,payment_status,subtotal,vat,delivery_fee,total
 ON orders FOR EACH ROW EXECUTE FUNCTION google_capture_order();
DROP TRIGGER IF EXISTS google_payments ON payment_attempts;
CREATE CONSTRAINT TRIGGER google_payments AFTER INSERT OR UPDATE ON payment_attempts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION google_capture_order();
DROP TRIGGER IF EXISTS google_fulfillments ON fulfillments;
CREATE TRIGGER google_fulfillments AFTER INSERT OR UPDATE OF status ON fulfillments
 FOR EACH ROW EXECUTE FUNCTION google_capture_order();

CREATE OR REPLACE FUNCTION google_backfill(register_name text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  key text;
  processed integer := 0;
  snapshot jsonb;
BEGIN
  IF register_name IS DISTINCT FROM 'orders' THEN RAISE EXCEPTION 'Only orders supported' USING ERRCODE='22023'; END IF;
  FOR key IN SELECT id::text FROM orders ORDER BY id LOOP
    snapshot := google_projection('orders',key);
    IF EXISTS (SELECT 1 FROM google_environment WHERE environment='live')
      AND (snapshot->>'order_number' ~* '^(test|demo|sample|sandbox)' OR snapshot->>'payment_method'='DEMO'
        OR snapshot->>'payment_status'='SANDBOX_SUCCESS') THEN CONTINUE; END IF;
    PERFORM google_enqueue('drive','sync',key,snapshot || '{"event":"backfill"}'::jsonb);
    processed := processed+1;
  END LOOP;
  RETURN processed;
END $$;
