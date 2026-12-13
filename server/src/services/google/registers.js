'use strict';

const { brand, error, fingerprint, folder, fileResource, lookup, verifyFile } = require('./resourceStore');

const columns = {
  feedback: ['rating','submitted_at'],
  orders: ['order_number','status','payment_status','currency','subtotal','vat','delivery_fee','total','created_at','updated_at','payment_method','fulfillment_status','summary_url'],
  order_items: ['order_number','sku','name','variant','qty','frame_price','lens_price','total_price','created_at'],
  inventory: ['sku','name','category_id','base_price','stock','reserved_stock','available_stock','is_active','updated_at'],
  product_variants: ['sku','name','sku_suffix','price_delta','is_active','created_at'],
  inventory_movements: ['sku','stock_delta','reserved_delta','stock','reserved_stock','created_at'],
  payments: ['order_number','provider','amount','currency','status','updated_at'],
  appointments: ['booking_reference','status','start_time','end_time','timezone','updated_at']
};
const money = new Set(['subtotal','vat','delivery_fee','total','frame_price','lens_price','total_price','base_price','price_delta','amount']);
const number = new Set([...money,'rating','qty','stock','reserved_stock','available_stock','stock_delta','reserved_delta']);
const headers = register => ['record_id', ...columns[register]];
const title = brand + ' · Sandbox registers';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';

function literal(value) {
  if (value == null) return '';
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value !== 'string' || value.length > 2048) throw error('UNEXPECTED_REGISTER_VALUE', 422);
  // RAW writes already block Sheets evaluation. Prefix risky text for CSV consumers too.
  return /^[\s\u0000-\u001f]*[=+@-]/u.test(value) ? "'" + value : value;
}

function cells(register, key, data) {
  return [literal(key), ...columns[register].map(field => {
    const value = data[field];
    if (number.has(field) && value !== undefined && value !== null && value !== '') {
      if (!['number','string'].includes(typeof value) || !Number.isFinite(Number(value))) throw error('INVALID_NUMBER', 422);
      return Number(value);
    }
    return literal(value);
  })];
}

function createTab(register, sheetId) {
  const fields = headers(register);
  const requests = [
    { addSheet: { properties: { title: register, sheetId, gridProperties: { frozenRowCount: 1, columnCount: fields.length, rowCount: 1000 } } } },
    { updateCells: {
      start: { sheetId, rowIndex: 0, columnIndex: 0 }, fields: 'userEnteredValue,userEnteredFormat',
      rows: [{ values: fields.map(field => ({
        userEnteredValue: { stringValue: field },
        userEnteredFormat: { textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
          backgroundColor: { red: 0.08, green: 0.17, blue: 0.24 } }
      })) }]
    } },
    { setBasicFilter: { filter: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: fields.length } } } },
    { addProtectedRange: { protectedRange: { range: { sheetId }, description: 'Generated from PostgreSQL. Edits are overwritten on sync.', warningOnly: true } } }
  ];
  fields.forEach((field, index) => {
    const range = { sheetId, startRowIndex: 1, startColumnIndex: index, endColumnIndex: index + 1 };
    if (money.has(field)) requests.push({ repeatCell: {
      range, cell: { userEnteredFormat: { numberFormat: { type: 'CURRENCY', pattern: '"KES" #,##0.00' } } },
      fields: 'userEnteredFormat.numberFormat'
    } });
    if (field === 'currency') requests.push({ setDataValidation: {
      range, rule: { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'KES' }] }, strict: true }
    } });
  });
  return requests;
}

async function provisionSheets(ctx) {
  const ref = await fileResource(ctx, 'sheets', 'registers', title, 'spreadsheet', await folder(ctx, 'admin'));
  const url = sheets + encodeURIComponent(ref.id);
  const book = await ctx.request(url + '?fields=sheets(properties(sheetId,title))');
  const requests = [{ updateSpreadsheetProperties: { properties: { timeZone: 'Africa/Nairobi' }, fields: 'timeZone' } }];
  let id = Math.max(0, ...book.sheets.map(tab => tab.properties.sheetId));
  for (const register of Object.keys(columns)) {
    if (!book.sheets.some(tab => tab.properties.title === register)) requests.push(...createTab(register, ++id));
  }
  if (requests.length > 1) await ctx.request(url + ':batchUpdate', 'POST', { requests });
  return ref;
}

async function syncSheet(ctx, register, key, data) {
  const ref = await lookup(ctx.client, 'sheets', 'registers');
  if (!ref) throw error('PROVISION_SHEETS_FIRST', 424);
  const file = await verifyFile(ctx, ref.id, 'spreadsheet', await folder(ctx, 'admin'));
  if (file.appProperties?.spexlensSync !== fingerprint('sheets:registers')) throw error('REGISTER_MARKER_MISMATCH', 403);
  const url = sheets + encodeURIComponent(ref.id);
  // The session lock serializes read/locate/write and lets replays recover after
  // an ambiguous response. Locate by immutable key each time to tolerate sorting.
  const query = new URLSearchParams([['ranges', register + '!1:1'], ['ranges', register + '!A:A']]);
  const index = await ctx.request(url + '/values:batchGet?' + query);
  const [headings, ids] = index.valueRanges;
  if (JSON.stringify(headings.values?.[0]) !== JSON.stringify(headers(register))) throw error('REGISTER_HEADER_MISMATCH');
  const keys = (ids.values || []).map(row => String(row[0] ?? ''));
  if (keys[0] !== 'record_id' || literal(key) === keys[0]) throw error('REGISTER_KEY_MISMATCH', 409);
  const match = keys.indexOf(literal(key));
  if (match !== keys.lastIndexOf(literal(key))) throw error('REGISTER_DUPLICATE_KEY', 409, true);
  const row = match < 0 ? keys.length + 1 : match + 1;
  if (row > 1000 && row % 1000 === 1) {
    const book = await ctx.request(url + '?fields=sheets(properties(sheetId,title,gridProperties(rowCount)))');
    const sheet = book.sheets.find(tab => tab.properties.title === register).properties;
    if (sheet.gridProperties.rowCount < row) await ctx.request(url + ':batchUpdate', 'POST', {
      requests: [{ appendDimension: { sheetId: sheet.sheetId, dimension: 'ROWS', length: 1000 } }]
    });
  }
  if (register === 'orders' && data.order_number) {
    const summary = await lookup(ctx.client, 'docs', 'order:' + key);
    data = { ...data, summary_url: summary?.url || '' };
  }
  const response = await ctx.request(url + '/values:batchUpdate', 'POST', {
    valueInputOption: 'RAW',
    data: [{ range: register + '!A' + row, values: [cells(register, key, data)] }]
  });
  if (response.totalUpdatedRows !== 1) throw error('REGISTER_UPDATE_UNCONFIRMED', 502);
  return ref;
}

module.exports = { columns, cells, headers, title, provisionSheets, syncSheet };
