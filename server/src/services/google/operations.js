'use strict';

const { brand, drive, transport, error, folders, orderFolders, provisionDrive } = require('./resourceStore');
const { columns, title, provisionSheets, syncSheet } = require('./registers');
const { calendar, forms, document, calendarTitle, documentPlan, exportReports, formTitle } = require('./office');

function plan(service) {
  switch (service) {
    case 'drive': return [brand + ' · Sandbox', ...Object.values(folders),
      ...Object.values(orderFolders).map(name => folders.orders + '/' + name)];
    case 'sheets': return [title, ...Object.keys(columns)];
    case 'calendar': return [calendarTitle];
    case 'docs': return documentPlan;
    case 'forms': return [formTitle + ' (unpublished)'];
    default: return [];
  }
}

async function dispatch(ctx) {
  const { client, job, request } = ctx;
  if (job.kind === 'provision') {
    switch (job.service) {
      case 'drive': return provisionDrive(ctx);
      case 'sheets': return provisionSheets(ctx);
      case 'calendar': return calendar(ctx);
      case 'docs': return document(ctx);
      case 'forms': return forms(ctx);
      default: throw error('UNSUPPORTED_PROVISIONING', 422);
    }
  }
  if (job.service === 'drive' && job.kind === 'quota') {
    const { storageQuota } = await request(drive + '/about?fields=storageQuota(usage,limit)');
    if (!storageQuota?.usage || !/^\d+$/.test(storageQuota.usage)) throw error('QUOTA_NOT_RETURNED', 502);
    const quota = { usage: storageQuota.usage, limit: storageQuota.limit ?? null };
    return { id: 'storageQuota', ...quota, quota };
  }
  if (job.service === 'forms' && job.kind === 'ingest') return forms(ctx);
  if (job.service === 'docs' && job.kind === 'summaries') return exportReports(ctx);
  const register = job.payload?.register;
  if (job.kind !== 'sync' || !Object.hasOwn(columns, register)) throw error('UNSUPPORTED_MIRROR_JOB', 422);

  // Re-read current state after acquiring the provider lock. Replayed or old
  // jobs cannot restore a previous payment, price, or appointment status.
  const result = await client.query('SELECT google_projection($1,$2) AS payload', [register, job.entity_id]);
  const data = result.rows[0]?.payload;
  if (job.service === 'sheets') return syncSheet(ctx, register, job.entity_id, data || {});
  if (job.service === 'calendar' && register === 'appointments') return calendar(ctx, data || {});
  if (job.service === 'docs' && register === 'orders' && data?.order_number) {
    const ref = await document(ctx, data);
    // Re-enqueue the canonical order with its private document link. Google
    // Sheets can be disabled independently and will then retain a pending job.
    await client.query("SELECT google_enqueue('sheets','sync',$1,$2::jsonb)", [
      job.entity_id, { register, event: 'document_updated', summary_id: ref.id }
    ]);
    return ref;
  }
  throw error('UNSUPPORTED_MIRROR_SOURCE', 422);
}

async function perform({ client, job, token, fetchImpl = fetch }) {
  if (!token || process.env.NODE_ENV === 'production' || process.env.GOOGLE_MODE !== 'sandbox') throw error('GOOGLE_SANDBOX_AUTH_REQUIRED', 403);
  // No transaction or row lock spans an external request. A worker crash
  // disconnects this session and releases the service lock in PostgreSQL.
  const lock = ['spexlens:google:' + job.service];
  const acquired = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', lock);
  if (!acquired.rows[0]?.locked) throw error('GOOGLE_SERVICE_BUSY', 429);
  try {
    const send = transport(token, fetchImpl);
    // Recovery may discover and persist provider IDs, but it must never
    // repeat an external mutation until the operator requests a retry.
    const request = (url, method = 'GET', ...args) => {
      if (job.reconcile && method !== 'GET') throw error('RESUME_PROVISIONING', 424);
      return send(url, method, ...args);
    };
    return await dispatch({ client, job, request });
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', lock);
  }
}

module.exports = { perform, plan };
