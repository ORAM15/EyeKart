'use strict';

const { mode, bound } = require('./mode');
const { brand, drive, transport, error, rootName, folders, folder, provisionDrive, writeText } = require('./resourceStore');

function plan(service) {
  return service === 'drive' ? [rootName(mode()), ...Object.values(folders)] : [];
}

function code(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw error('INVALID_DOCUMENT_REFERENCE', 422);
  return value;
}

function money(value) {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(value))) throw error('INVALID_DOCUMENT_AMOUNT', 422);
  return 'KES ' + Number(value).toFixed(2);
}

async function syncOrder(ctx) {
  const { client, job } = ctx;
  const root = await folder(ctx, 'root');
  const orders = await folder(ctx, 'orders', root);
  // Read the current projection and items in one consistent snapshot.
  // Never serialize the queued body, a product name, buyer or lens configuration.
  const { rows: [record] } = await client.query(`
    SELECT google_projection('orders',$1) AS payload,
      (SELECT jsonb_agg(jsonb_build_object('sku',sku,'qty',qty,'total',total_price) ORDER BY id)
        FROM order_items WHERE order_id=$1::text::uuid) AS items`, [job.entity_id]);
  const data = record?.payload;
  if (!data?.order_number || data.currency !== 'KES') throw error('INVALID_ORDER', 422);
  const number = code(data.order_number);
  if (ctx.mode === 'live' && (/^(demo|sample|sandbox|test)/i.test(number) ||
      data.payment_method === 'DEMO' || ['SANDBOX_SUCCESS','DEMO_SUCCESS'].includes(data.payment_status))) {
    throw error('INVALID_LIVE_ORDER', 422);
  }
  const title = brand + (ctx.mode === 'sandbox' ? ' · Sandbox example' : '');
  const summary = [
    title + ' · Order summary', 'Reference  ' + number,
    'Order  ' + code(data.status), 'Payment  ' + code(data.payment_status),
    'Fulfilment  ' + code(data.fulfillment_status || 'PENDING'), '',
    ...(record.items || []).map(item => code(item.sku) + ' × ' + code(String(item.qty)) + '   ' + money(item.total)),
    '', 'Total  ' + money(data.total), 'Internal summary. This is not proof of payment or a tax invoice.'
  ].join('\n');
  const ref = await writeText(ctx, 'order:' + job.entity_id, orders, 'Order ' + number + '.txt', summary);
  if (data.payment_status === 'SUCCESS') {
    const business = await folder(ctx, 'business', root);
    const { rows: [payment] } = await client.query(`
      SELECT amount,updated_at FROM google_payment_projection WHERE order_id=$1
      AND order_number=$2 AND status='SUCCESS' AND currency='KES' AND amount=$3
      ORDER BY updated_at LIMIT 1`, [job.entity_id, number, data.total]);
    if (!payment) throw error('RECHECK_PAYMENT', 409);
    const receipt = [title + ' · Internal payment record', 'Reference  ' + number,
      'Verified  ' + payment.updated_at.toISOString(), 'Amount  ' + money(payment.amount),
      'This is not an eTIMS tax invoice.'].join('\n');
    await writeText(ctx, 'payment:' + job.entity_id, business, 'Payment ' + number + '.txt', receipt);
  }
  return ref;
}

async function dispatch(ctx) {
  if (ctx.job.kind === 'provision') return provisionDrive(ctx);
  if (ctx.job.kind === 'quota') {
    const { storageQuota } = await ctx.request(drive + '/about?fields=storageQuota(usage,limit)');
    if (!/^\d+$/.test(storageQuota?.usage) || (storageQuota.limit != null && !/^\d+$/.test(storageQuota.limit))) {
      throw error('QUOTA_NOT_RETURNED', 502);
    }
    return { id: 'storageQuota', usage: storageQuota.usage, limit: storageQuota.limit ?? null };
  }
  if (ctx.job.kind === 'sync') return syncOrder(ctx);
  throw error('UNSUPPORTED_DRIVE_OPERATION', 422);
}

async function perform({ client, job, token, fetchImpl = fetch }) {
  const active = mode();
  if (!token || !active || job.service !== 'drive' || !await bound(client)) throw error('GOOGLE_AUTH_REQUIRED', 403);
  // Session lock across discovery and upload. No transaction or row lock
  // spans a network call. Disconnecting a crashed worker releases the lock.
  const lock = ['spexlens:google:drive'];
  const acquired = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', lock);
  if (!acquired.rows[0]?.locked) throw error('GOOGLE_SERVICE_BUSY', 429);
  try {
    const send = transport(token, fetchImpl);
    const request = (url, method = 'GET', ...args) => {
      if (job.reconcile && method !== 'GET') throw error('RESUME_PROVISIONING', 424);
      return send(url, method, ...args);
    };
    return await dispatch({ client, job, request, mode: active });
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', lock);
  }
}

module.exports = { perform, plan };
