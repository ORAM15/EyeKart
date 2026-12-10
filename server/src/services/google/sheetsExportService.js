/**
 * EyeKart GO 04 — Google Sheets one-way controlled exports.
 *
 * Direction is strictly backend -> Sheets. PostgreSQL remains authoritative
 * for catalog, orders and inventory; a spreadsheet edit NEVER silently
 * overrides a live price, stock level or order. Any future import path is a
 * separate, owner-approved design (human review + validation + audit).
 *
 * Safety rules enforced by the builders below:
 *   - Column allowlists are frozen per export. Anything not on the list
 *     (national ids, prescription data, passwords, tokens, clinical notes,
 *     full customer addresses, payment secrets) is dropped, never exported.
 *   - Rows are built from plain objects so the builders are testable
 *     without a database; the route/service layer supplies the rows.
 *   - Exports are batched (max 500 rows / request, ~2 MB guidance) and
 *     carry an idempotency hash so a retried sync can be recognised as a
 *     duplicate instead of appending the same rows twice.
 *   - Quotas (checked 2026-12-10): Sheets API allows 300 read + 300 write
 *     requests / minute / project and 60 / minute / user, free. Batching
 *     is what keeps a catalog sync inside those limits.
 *   - No network call happens while Sheets/Drive is unconfigured: the
 *     client returns AUTHORIZATION_REQUIRED and the admin status UI shows
 *     it honestly.
 */
'use strict';

const crypto = require('crypto');
const { readGoogleConfig } = require('../../config/google');

const MAX_ROWS_PER_REQUEST = 500;

const CATALOG_COLUMNS = Object.freeze(['sku', 'name', 'category', 'material', 'price_kes', 'stock', 'variants', 'publication_status', 'last_updated']);
const ORDER_COLUMNS = Object.freeze(['reference', 'date', 'status', 'payment_status', 'total_kes', 'fulfillment_status']);
const INVENTORY_COLUMNS = Object.freeze(['sku', 'available_stock', 'reserved_stock', 'reorder_threshold', 'last_updated']);
const PERFORMANCE_COLUMNS = Object.freeze(['metric', 'period', 'value']);

const FORBIDDEN_EXPORT_KEYS = Object.freeze([
  'national_id', 'nationalid', 'prescription', 'diagnosis', 'clinical',
  'password', 'password_hash', 'token', 'secret', 'mpesa', 'card', 'cvv',
  'biometric', 'face', 'landmark', 'photo', 'image', 'address', 'phone', 'email'
]);

function _pick(row, columns) {
  const out = {};
  for (const col of columns) out[col] = row[col] === undefined || row[col] === null ? '' : row[col];
  return out;
}

function _stripForbidden(row) {
  const out = {};
  for (const [key, value] of Object.entries(row || {})) {
    const normalized = key.toLowerCase().replace(/[-_]/g, '');
    if (FORBIDDEN_EXPORT_KEYS.some((bad) => normalized.includes(bad))) continue;
    out[key] = value;
  }
  return out;
}

function buildCatalogExportRows(products = []) {
  const rows = products.map((p) => {
    const clean = _stripForbidden(p);
    return _pick({
      sku: clean.sku,
      name: clean.name,
      category: clean.category,
      material: clean.material,
      price_kes: clean.price_kes ?? clean.price,
      stock: clean.stock,
      variants: Array.isArray(clean.variants) ? clean.variants.join('; ') : (clean.variants || ''),
      publication_status: clean.publication_status ?? clean.status,
      last_updated: clean.last_updated ?? clean.updated_at
    }, CATALOG_COLUMNS);
  });
  return { columns: [...CATALOG_COLUMNS], rows };
}

function buildOrdersExportRows(orders = []) {
  const rows = orders.map((o) => {
    const clean = _stripForbidden(o);
    return _pick({
      reference: clean.reference ?? clean.booking_reference ?? clean.id,
      date: clean.date ?? clean.created_at,
      status: clean.status,
      payment_status: clean.payment_status,
      total_kes: clean.total_kes ?? clean.total,
      fulfillment_status: clean.fulfillment_status
    }, ORDER_COLUMNS);
  });
  return { columns: [...ORDER_COLUMNS], rows };
}

function buildInventoryExportRows(items = []) {
  const rows = items.map((item) => {
    const clean = _stripForbidden(item);
    return _pick({
      sku: clean.sku,
      available_stock: clean.available_stock ?? clean.stock,
      reserved_stock: clean.reserved_stock ?? 0,
      reorder_threshold: clean.reorder_threshold,
      last_updated: clean.last_updated ?? clean.updated_at
    }, INVENTORY_COLUMNS);
  });
  return { columns: [...INVENTORY_COLUMNS], rows };
}

function buildPerformanceAggregates(aggregates = []) {
  const rows = aggregates.map((a) => _pick({
    metric: a.metric,
    period: a.period,
    value: a.value
  }, PERFORMANCE_COLUMNS));
  return { columns: [...PERFORMANCE_COLUMNS], rows };
}

function hashExport(columns, rows) {
  return crypto.createHash('sha256')
    .update(JSON.stringify({ columns, rows }))
    .digest('hex');
}

function planBatches(rows, maxRows = MAX_ROWS_PER_REQUEST) {
  const batches = [];
  for (let i = 0; i < rows.length; i += maxRows) {
    batches.push({ batchIndex: batches.length, rowCount: Math.min(maxRows, rows.length - i), rows: rows.slice(i, i + maxRows) });
  }
  return batches;
}

function _valuesArray(columns, rows) {
  return rows.map((row) => columns.map((col) => row[col]));
}

/**
 * Minimal Sheets values client (values.append). Transport is injectable so
 * tests never touch the network. Returns a result object — never throws
 * for an expected "not ready" state.
 */
async function appendSheetRows({ spreadsheetId, range, columns, rows, accessToken, fetchImpl = fetch }) {
  const cfg = readGoogleConfig();
  if (!cfg.sheets.enabled || !cfg.drive.enabled || !cfg.drive.hasRefreshToken) {
    return { success: false, code: 'AUTHORIZATION_REQUIRED', error: 'Sheets export is not authorized yet (Drive OAuth grant + GOOGLE_SHEETS_ENABLED required).' };
  }
  if (!spreadsheetId) {
    return { success: false, code: 'CONFIGURATION_INCOMPLETE', error: 'No target spreadsheet configured (GOOGLE_SHEETS_SPREADSHEET_ID).' };
  }
  if (!accessToken) {
    return { success: false, code: 'AUTHORIZATION_REQUIRED', error: 'No Google access token available for the Sheets write.' };
  }
  const batches = planBatches(rows);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  let updatedCells = 0;
  for (const batch of batches) {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ range, majorDimension: 'ROWS', values: _valuesArray(columns, batch.rows) })
    });
    if (res.status === 429) {
      return { success: false, code: 'RATE_LIMITED', error: 'Sheets API quota exceeded (HTTP 429). Retry with backoff; reduce batch frequency.', batchesCompleted: batches.indexOf(batch) };
    }
    if (!res.ok) {
      return { success: false, code: res.status === 401 || res.status === 403 ? 'AUTHORIZATION_REQUIRED' : 'PROVIDER_ERROR', error: `Sheets API error (HTTP ${res.status}).`, batchesCompleted: batches.indexOf(batch) };
    }
    const body = await res.json().catch(() => ({}));
    updatedCells += (body.updates && body.updates.updatedCells) || batch.rows.length;
  }
  return { success: true, code: 'OK', batches: batches.length, updatedCells, idempotencyHash: hashExport(columns, rows) };
}

module.exports = {
  MAX_ROWS_PER_REQUEST,
  CATALOG_COLUMNS,
  ORDER_COLUMNS,
  INVENTORY_COLUMNS,
  PERFORMANCE_COLUMNS,
  buildCatalogExportRows,
  buildOrdersExportRows,
  buildInventoryExportRows,
  buildPerformanceAggregates,
  hashExport,
  planBatches,
  appendSheetRows
};
