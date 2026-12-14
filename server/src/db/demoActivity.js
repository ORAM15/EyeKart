async function insertDemoActivity(client) {
  await client.query(`
    INSERT INTO users (email, full_name, password_hash, role)
    SELECT 'demo-customer-' || n || '@eyekart.test',
      (ARRAY['Amani Otieno', 'Neema Kamau', 'Zuri Mwangi', 'Imani Wekesa', 'Jabari Kiptoo', 'Nia Ochieng'])[n] || ' (Demo)',
      password_hash, 'CUSTOMER'
    FROM users CROSS JOIN generate_series(1, 6) AS n
    WHERE email = 'dev-customer@eyekart.test'
    ON CONFLICT (email) DO NOTHING
  `);

  // Deliberately include pending and failed attempts so reports can distinguish them from settlements.
  await client.query(`
    WITH customers AS (
      SELECT *, row_number() OVER (ORDER BY email) AS n FROM users WHERE email LIKE 'demo-customer-%@eyekart.test'
    ), frames AS (
      SELECT *, row_number() OVER (ORDER BY sku) AS n FROM products WHERE base_price > 0
    ), sample AS (
      SELECT i, c.id AS customer_id, c.full_name, c.email, p.sku, p.name, p.base_price,
        CASE WHEN i % 7 = 0 THEN 'FAILED' WHEN i % 5 = 0 THEN 'PENDING' ELSE 'SUCCESS' END AS payment,
        CURRENT_TIMESTAMP - make_interval(days => (i * 7) % 29, hours => i % 4) AS placed
      FROM generate_series(1, 26) AS i
      JOIN customers c ON c.n = (i % 6) + 1
      JOIN frames p ON p.n = (i % 8) + 1
    ), new_orders AS (
      INSERT INTO orders (order_number, user_id, status, payment_status, subtotal, vat, delivery_fee, total,
          delivery_address, customer_snapshot, created_at, updated_at)
      SELECT 'DEMO-NBI-' || lpad(i::text, 4, '0'), customer_id,
        CASE WHEN payment <> 'SUCCESS' THEN 'PAYMENT_PENDING' WHEN i % 3 = 0 THEN 'PROCESSING' ELSE 'COMPLETED' END,
        payment, base_price, 0, 350, base_price + 350,
        'Synthetic delivery address, Nairobi', jsonb_build_object('name', full_name, 'email', email, 'demo', true),
        placed, placed
      FROM sample
      RETURNING *
    ), items AS (
      INSERT INTO order_items (order_id, sku, name, variant, qty, frame_price, total_price, product_snapshot, created_at)
      SELECT o.id, s.sku, s.name, 'Standard', 1, s.base_price, s.base_price,
        jsonb_build_object('sku', s.sku, 'name', s.name), s.placed
      FROM new_orders o JOIN sample s ON o.order_number = 'DEMO-NBI-' || lpad(s.i::text, 4, '0')
    ), payment_attempts_insert AS (
      INSERT INTO payment_attempts (order_id, provider, payment_rail, amount, status, transaction_ref, metadata, created_at, updated_at)
      SELECT id, 'DEMO', 'Simulated M-PESA', total, payment_status,
        CASE WHEN payment_status = 'SUCCESS' THEN order_number || '-SIM' END,
        '{"synthetic":true}'::jsonb, created_at, created_at
      FROM new_orders
    ), deliveries AS (
      INSERT INTO fulfillments (order_id, status, tracking_number, carrier, rider_name, rider_phone, vehicle_reg,
          shipping_address, dispatched_at, delivered_at, created_at, updated_at)
      SELECT id, CASE WHEN status = 'COMPLETED' THEN 'COMPLETED' ELSE 'PACKED' END,
        order_number || '-SHIP', 'Spexlens demonstration courier', NULL, NULL, NULL,
        delivery_address, CASE WHEN status = 'COMPLETED' THEN created_at END,
        CASE WHEN status = 'COMPLETED' THEN created_at END, created_at, created_at
      FROM new_orders WHERE payment_status = 'SUCCESS'
      RETURNING *
    )
    INSERT INTO fulfillment_events (fulfillment_id, from_status, to_status, stage_title, actor_role, created_at)
    SELECT id, 'PACKED', status,
      CASE WHEN status = 'COMPLETED' THEN 'Simulated delivery complete' ELSE 'Sample order packed' END,
      'SYSTEM', created_at FROM deliveries
  `);

  await client.query(`
    WITH customer_rows AS (
      SELECT *, row_number() OVER (ORDER BY email) AS n FROM users WHERE email LIKE 'demo-customer-%@eyekart.test'
    ), selected_slots AS (
      SELECT *, row_number() OVER (ORDER BY start_time) AS n FROM (
        SELECT * FROM appointment_slots WHERE clinic_id = 'westlands' AND start_time > CURRENT_TIMESTAMP AND is_available
        ORDER BY start_time LIMIT 6
      ) slots
    ), assigned AS (
      UPDATE appointment_slots s SET is_available = false, practitioner_id = p.id, practitioner_name = p.full_name
      FROM selected_slots sl CROSS JOIN users p
      WHERE s.id = sl.id AND p.email = 'dev-optom@eyekart.test'
      RETURNING s.*
    )
    INSERT INTO appointments (booking_reference, user_id, clinic_id, slot_id, appointment_type_id,
      practitioner_id, practitioner_name, start_time, end_time, status, patient_name, patient_phone, patient_email, confirmed_at)
    SELECT 'DEMO-EYE-' || c.n, c.id, sl.clinic_id, sl.id, 'signature_28_point', a.practitioner_id, a.practitioner_name,
      sl.start_time, sl.end_time, CASE WHEN c.n % 2 = 0 THEN 'CONFIRMED' ELSE 'BOOKED' END, c.full_name,
      '+254700000004', c.email, CASE WHEN c.n % 2 = 0 THEN CURRENT_TIMESTAMP END
    FROM selected_slots sl JOIN assigned a ON a.id = sl.id JOIN customer_rows c ON c.n = sl.n
  `);

  await client.query(`
    WITH fictional AS (
      INSERT INTO prescriptions (user_id, status, source, notes)
      SELECT id, 'PENDING_OPTOMETRIST_REVIEW', 'DEMO_FIXTURE', 'Synthetic example for training only.'
      FROM users WHERE email IN ('demo-customer-1@eyekart.test', 'demo-customer-2@eyekart.test')
      RETURNING id, user_id
    )
    INSERT INTO prescription_revisions (prescription_id, revision_number, od_sph, od_cyl, od_axis,
      os_sph, os_cyl, os_axis, pd, author_id)
    SELECT id, 1, -1.25, -0.50, 90, -1.50, -0.25, 85, 63, user_id FROM fictional
  `);
}

module.exports = { insertDemoActivity };
