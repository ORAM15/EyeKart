/**
 * GO 04 tests — Sheets exports, Drive guardrails, Calendar minimality,
 * Docs templates. All pure builders: no network, no database.
 */
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  buildCatalogExportRows,
  buildOrdersExportRows,
  buildInventoryExportRows,
  planBatches,
  hashExport,
  appendSheetRows,
  MAX_ROWS_PER_REQUEST
} = require('../../server/src/services/google/sheetsExportService');
const {
  DRIVE_FOLDER_STRUCTURE,
  validateDriveExport,
  buildDriveFileMetadata
} = require('../../server/src/services/google/driveExportService');
const {
  buildCalendarEvent,
  validateAppointmentForSync
} = require('../../server/src/services/google/calendarSyncService');
const { renderDocFromTemplate } = require('../../server/src/services/google/docsAnalyticsService');

// --- Sheets ---

test('catalog export keeps only allowlisted columns', () => {
  const { columns, rows } = buildCatalogExportRows([{
    sku: 'EK-902', name: 'EK-902', category: 'Full Rim', material: 'Acetate',
    price_kes: 18500, stock: 12, variants: ['Black', 'Tortoise'],
    publication_status: 'PUBLISHED', last_updated: '2026-12-10',
    national_id: '12345678', password: 'secret', email: 'customer@example.com'
  }]);
  assert.deepEqual(columns, ['sku', 'name', 'category', 'material', 'price_kes', 'stock', 'variants', 'publication_status', 'last_updated']);
  assert.equal(rows[0].sku, 'EK-902');
  assert.equal(rows[0].price_kes, 18500);
  assert.equal('national_id' in rows[0], false);
  assert.equal('password' in rows[0], false);
  assert.equal('email' in rows[0], false);
});

test('orders export excludes customer identity and payment secrets', () => {
  const { columns, rows } = buildOrdersExportRows([{
    reference: 'EK-1001', date: '2026-12-10', status: 'PAID', payment_status: 'PAID',
    total_kes: 20300, fulfillment_status: 'PENDING',
    email: 'customer@example.com', phone: '+254700000000', mpesa_receipt: 'ABC123'
  }]);
  assert.deepEqual(columns, ['reference', 'date', 'status', 'payment_status', 'total_kes', 'fulfillment_status']);
  assert.equal(rows[0].reference, 'EK-1001');
  assert.equal('email' in rows[0], false);
  assert.equal('phone' in rows[0], false);
});

test('inventory export carries available + reserved stock, never prices of patients', () => {
  const { rows } = buildInventoryExportRows([{ sku: 'EK-902', available_stock: 10, reserved_stock: 2, reorder_threshold: 5, last_updated: '2026-12-10' }]);
  assert.equal(rows[0].available_stock, 10);
  assert.equal(rows[0].reserved_stock, 2);
});

test('batching splits large exports at the 500-row limit', () => {
  const rows = Array.from({ length: 1200 }, (_, i) => ({ sku: `SKU-${i}` }));
  const batches = planBatches(rows);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].rowCount, 500);
  assert.equal(batches[2].rowCount, 200);
  assert.equal(MAX_ROWS_PER_REQUEST, 500);
});

test('identical exports hash identically (idempotency); different exports do not', () => {
  const a = buildCatalogExportRows([{ sku: 'EK-902', name: 'EK-902' }]);
  const b = buildCatalogExportRows([{ sku: 'EK-902', name: 'EK-902' }]);
  const c = buildCatalogExportRows([{ sku: 'EK-903', name: 'EK-903' }]);
  assert.equal(hashExport(a.columns, a.rows), hashExport(b.columns, b.rows));
  assert.notEqual(hashExport(a.columns, a.rows), hashExport(c.columns, c.rows));
});

test('Sheets client refuses to call the network while unauthorized', async () => {
  const result = await appendSheetRows({
    spreadsheetId: '', range: 'Catalog!A1', columns: ['sku'], rows: [{ sku: 'EK-902' }],
    accessToken: null, fetchImpl: async () => { throw new Error('must not be called'); }
  });
  assert.equal(result.success, false);
  assert.equal(result.code, 'AUTHORIZATION_REQUIRED');
});

// --- Drive ---

test('Drive folder structure covers the ten business areas under Spexlens/', () => {
  assert.equal(DRIVE_FOLDER_STRUCTURE.root, 'Spexlens');
  assert.equal(DRIVE_FOLDER_STRUCTURE.folders.length, 10);
  assert.ok(DRIVE_FOLDER_STRUCTURE.folders.includes('Product Catalog'));
  assert.ok(DRIVE_FOLDER_STRUCTURE.folders.includes('Business Backups'));
});

test('Drive refuses unknown export kinds and forbidden content', () => {
  assert.equal(validateDriveExport({ kind: 'random-dump', fileName: 'x.csv', mimeType: 'text/csv' }).ok, false);
  assert.equal(validateDriveExport({ kind: 'catalog-export', fileName: 'catalog.csv', mimeType: 'text/csv', contentFlags: ['prescription'] }).ok, false);
  assert.equal(validateDriveExport({ kind: 'catalog-export', fileName: '../secret.csv', mimeType: 'text/csv' }).ok, false);
  const good = validateDriveExport({ kind: 'catalog-export', fileName: 'catalog-2026-12-10.csv', mimeType: 'text/csv' });
  assert.equal(good.ok, true);
  assert.equal(good.folder, 'Product Catalog');
});

test('Drive file metadata is private by default', () => {
  const meta = buildDriveFileMetadata({ kind: 'invoice-export', fileName: 'inv-1001.pdf', mimeType: 'application/pdf' });
  assert.equal(meta.visibility, 'private');
  assert.deepEqual(meta.parents, []);
});

// --- Calendar ---

test('Calendar event is minimal: reference + times + Nairobi timezone, no patient data', () => {
  const event = buildCalendarEvent({
    booking_reference: 'APT-42', start_time: '2026-12-15T09:00:00+03:00', end_time: '2026-12-15T09:30:00+03:00', status: 'CONFIRMED'
  });
  assert.equal(event.summary, 'Spexlens appointment — APT-42');
  assert.equal(event.start.timeZone, 'Africa/Nairobi');
  assert.equal(event.visibility, 'private');
  assert.deepEqual(event.attendees, [], 'no invitations until authorized');
  assert.equal(JSON.stringify(event).includes('APT-42'), true);
});

test('Calendar sync rejects appointments carrying patient/clinical fields', () => {
  const check = validateAppointmentForSync({
    booking_reference: 'APT-42', start_time: '2026-12-15T09:00:00+03:00', end_time: '2026-12-15T09:30:00+03:00',
    patient_name: 'Jane', patient_phone: '+254700000000', notes: 'Has astigmatism'
  });
  assert.equal(check.ok, false);
  assert.throws(() => buildCalendarEvent({
    booking_reference: 'APT-42', start_time: '2026-12-15T09:00:00+03:00', end_time: '2026-12-15T09:30:00+03:00',
    patient_name: 'Jane'
  }));
});

// --- Docs ---

test('Docs templates render only allowlisted fields and refuse clinical content', () => {
  const ok = renderDocFromTemplate({
    templateId: 'operational-report',
    data: { period: 'Dec 2026', summary: 'Steady week.', metrics: ['Orders: 12'], notes: 'None' }
  });
  assert.equal(ok.ok, true);
  assert.ok(ok.bodyMarkdown.includes('Dec 2026'));
  const bad = renderDocFromTemplate({
    templateId: 'operational-report',
    data: { period: 'Dec 2026', prescription: 'OD -2.00' }
  });
  assert.equal(bad.ok, false);
  const unknown = renderDocFromTemplate({ templateId: 'nope', data: {} });
  assert.equal(unknown.ok, false);
});
