'use strict';

const { createHash } = require('node:crypto');
const { customerFacing } = require('../../config/businessAuthority');
const brand = customerFacing.tradingName;
const drive = 'https://www.googleapis.com/drive/v3';
const fields = 'id,name,appProperties,parents,trashed,ownedByMe,shared,mimeType';
const fingerprint = value => createHash('sha256').update('sandbox:' + value).digest('hex');
const error = (code, status = 409, ambiguous = false) => Object.assign(new Error(code), { code, status, ambiguous });

function transport(token, fetchImpl) {
  return async (url, method = 'GET', body, creating = false) => {
    let response;
    try {
      response = await fetchImpl(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch {
      throw error('GOOGLE_UNREACHABLE', 503, creating);
    }
    if (!response.ok) {
      const details = await response.json().catch(() => ({}));
      const reason = details.error?.errors?.[0]?.reason;
      const quota = ['userRateLimitExceeded', 'rateLimitExceeded', 'storageQuotaExceeded', 'quotaExceeded'].includes(reason);
      throw error(quota ? 'GOOGLE_QUOTA' : 'GOOGLE_HTTP_' + response.status,
        quota ? 429 : response.status, creating && (response.status >= 500 || response.status === 408));
    }
    if (response.status === 204) return {};
    try { return await response.json(); }
    catch { throw error('GOOGLE_INVALID_RESPONSE', 502, creating); }
  };
}

async function lookup(client, service, key) {
  const result = await client.query(
    'SELECT provider_id AS id, url FROM google_resources WHERE service=$1 AND resource_key=$2', [service, key]);
  return result.rows[0];
}

// Caller holds a session advisory lock. Use an autocommit client, never the
// transaction that recorded the order. A crash after POST cannot erase intent.
async function ensure(ctx, service, key, discover, create, urlFor) {
  const { client } = ctx;
  const previous = await lookup(client, service, key);
  if (previous) return previous;
  let id = await discover();
  const args = [service, key];
  if (!id) {
    if (ctx.job.reconcile) {
      const unresolved = await client.query('SELECT 1 FROM google_creation_intents WHERE service=$1 AND resource_key=$2', args);
      if (unresolved.rowCount) throw error('RESOURCE_NOT_FOUND_ON_RECONCILIATION', 409, true);
      // Earlier work was recovered; leave remaining steps to a deliberate retry.
      throw error('RESUME_PROVISIONING', 424);
    }
    const intent = await client.query(
      'INSERT INTO google_creation_intents(service,resource_key) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING service', args);
    if (!intent.rowCount) throw error('GOOGLE_CREATE_NEEDS_RECONCILIATION', 409, true);
    try {
      id = await create();
      if (!id || typeof id !== 'string') throw error('GOOGLE_MISSING_ID', 502, true);
    } catch (err) {
      if (err.ambiguous === false) await client.query(
        'DELETE FROM google_creation_intents WHERE service=$1 AND resource_key=$2', args);
      throw err;
    }
  }
  const url = urlFor(encodeURIComponent(id));
  await client.query(
    'INSERT INTO google_resources(service,resource_key,provider_id,url) VALUES($1,$2,$3,$4)', [...args, id, url]);
  await client.query('DELETE FROM google_creation_intents WHERE service=$1 AND resource_key=$2', args);
  return { id, url };
}

const urls = {
  folder: id => 'https://drive.google.com/drive/folders/' + id,
  spreadsheet: id => 'https://docs.google.com/spreadsheets/d/' + id + '/edit',
  document: id => 'https://docs.google.com/document/d/' + id + '/edit',
  form: id => 'https://docs.google.com/forms/d/' + id + '/edit'
};

function requirePrivate(file, type, parent) {
  if (!file || file.trashed || file.shared !== false || file.ownedByMe !== true ||
      file.mimeType !== 'application/vnd.google-apps.' + type || (parent && !file.parents?.includes(parent))) {
    throw error('GOOGLE_RESOURCE_NOT_PRIVATE_OR_MOVED', 403);
  }
}

async function verifyFile(ctx, id, type, parent) {
  const file = await ctx.request(drive + '/files/' + encodeURIComponent(id) + '?fields=' + fields);
  requirePrivate(file, type, parent);
  return file;
}

async function fileResource(ctx, service, key, name, type, parent) {
  const tag = fingerprint(service + ':' + key);
  const mimeType = 'application/vnd.google-apps.' + type;
  const discover = async () => {
    const q = "trashed=false and appProperties has { key='spexlensSync' and value='" + tag + "' }";
    const params = new URLSearchParams({ q, fields: 'nextPageToken,files(' + fields + ')', pageSize: 2 });
    const data = await ctx.request(drive + '/files?' + params);
    if (data.nextPageToken || data.files?.length > 1) throw error('GOOGLE_DUPLICATE_RESOURCE', 409, true);
    if (data.files?.length) requirePrivate(data.files[0], type, parent);
    return data.files?.[0]?.id;
  };
  const create = async () => {
    const metadata = { name, mimeType, appProperties: { spexlensSync: tag } };
    if (parent) metadata.parents = [parent];
    const file = await ctx.request(drive + '/files?fields=id', 'POST', metadata, true);
    return file.id;
  };
  const ref = await ensure(ctx, service, key, discover, create, urls[type]);
  const verified = await verifyFile(ctx, ref.id, type, parent);
  if (verified.appProperties?.spexlensSync !== tag) throw error('GOOGLE_RESOURCE_IDENTITY_MISMATCH', 403);
  return ref;
}

const folders = {
  admin: '00 - Business Administration', orders: '01 - Orders', inventory: '02 - Catalog and Inventory',
  finance: '03 - Finance and Accounting', appointments: '04 - Appointments and Operations',
  suppliers: '05 - Suppliers and Procurement', support: '06 - Customer Support',
  marketing: '07 - Marketing and Brand Assets', analytics: '08 - Business Analytics',
  templates: '09 - Document Templates', exports: '10 - Approved Data Exports',
  policies: '11 - Policies and Procedures', sandbox: '99 - Sandbox and Testing'
};
const orderFolders = {
  summaries: 'Order Summaries', confirmations: 'Confirmations',
  returns: 'Returns and Refunds', fulfilment: 'Fulfilment Reports'
};

async function folder(ctx, key) {
  const ref = await lookup(ctx.client, 'drive', key);
  if (!ref) throw error('PROVISION_DRIVE_FIRST', 424);
  const file = await verifyFile(ctx, ref.id, 'folder');
  if (file.appProperties?.spexlensSync !== fingerprint('drive:' + key)) throw error('GOOGLE_FOLDER_MISMATCH', 403);
  return ref.id;
}

async function provisionDrive(ctx) {
  const root = await fileResource(ctx, 'drive', 'root', brand + ' · Sandbox', 'folder');
  for (const [key, name] of Object.entries(folders)) {
    const created = await fileResource(ctx, 'drive', key, name, 'folder', root.id);
    if (key === 'orders') {
      for (const [nested, title] of Object.entries(orderFolders)) {
        await fileResource(ctx, 'drive', nested, title, 'folder', created.id);
      }
    }
  }
  return root;
}

module.exports = { brand, drive, fingerprint, error, transport, lookup, ensure, urls, verifyFile, fileResource,
  folders, orderFolders, folder, provisionDrive };
