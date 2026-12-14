'use strict';

const { createHash } = require('node:crypto');
const { customerFacing } = require('../../config/businessAuthority');
const brand = customerFacing.tradingName;
const drive = 'https://www.googleapis.com/drive/v3';
const fields = 'id,appProperties,parents,trashed,ownedByMe,shared,mimeType,sha256Checksum';
const fingerprint = value => createHash('sha256').update(value).digest('hex');
const marker = (ctx, key) => fingerprint('spexlens-launch:' + ctx.mode + ':' + key);
const error = (code, status = 409, ambiguous = false) => Object.assign(new Error(code), { code, status, ambiguous });

function transport(token, fetchImpl) {
  return async (url, method = 'GET', body, creating = false) => {
    let response;
    try {
      response = await fetchImpl(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body)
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

const folderType = 'application/vnd.google-apps.folder';
const textType = 'text/plain';
const folders = { orders: 'Order summaries', business: 'Business documents' };
const rootName = mode => brand + (mode === 'live' ? ' · Business' : ' · Sandbox');

function requirePrivate(ctx, file, key, type, parent) {
  if (!file || file.trashed !== false || file.shared !== false || file.ownedByMe !== true ||
      file.mimeType !== type || file.appProperties?.spexlensSync !== marker(ctx, key) ||
      (parent && (file.parents?.length !== 1 || file.parents[0] !== parent))) {
    throw error('GOOGLE_RESOURCE_NOT_PRIVATE_OR_MOVED', 403);
  }
}

async function verify(ctx, id, key, type, parent) {
  const file = await ctx.request(drive + '/files/' + encodeURIComponent(id) + '?fields=' + fields);
  requirePrivate(ctx, file, key, type, parent);
  if (file.id !== id) throw error('GOOGLE_RESOURCE_MISMATCH', 403);
  return file;
}

async function resource(ctx, key, name, type, parent) {
  const tag = marker(ctx, key);
  const discover = async () => {
    const q = "trashed=false and appProperties has { key='spexlensSync' and value='" + tag + "' }";
    const params = new URLSearchParams({ q, fields: 'nextPageToken,incompleteSearch,files(' + fields + ')', pageSize: 2 });
    const data = await ctx.request(drive + '/files?' + params);
    if (data.incompleteSearch || !Array.isArray(data.files) || data.nextPageToken || data.files.length > 1) {
      throw error('GOOGLE_AMBIGUOUS_RESOURCE', 409, true);
    }
    if (data.files.length) requirePrivate(ctx, data.files[0], key, type, parent);
    return data.files[0]?.id;
  };
  const create = async () => {
    // Create metadata only. Upload content only after checking ownership,
    // visibility, parent and app marker on the resulting object.
    const metadata = { name, mimeType: type, appProperties: { spexlensSync: tag } };
    if (parent) metadata.parents = [parent];
    const file = await ctx.request(drive + '/files?fields=id', 'POST', metadata, true);
    return file.id;
  };
  const urlFor = id => type === folderType
    ? 'https://drive.google.com/drive/folders/' + id : 'https://drive.google.com/file/d/' + id + '/view';
  const ref = await ensure(ctx, 'drive', key, discover, create, urlFor);
  return { ...ref, file: await verify(ctx, ref.id, key, type, parent) };
}

async function folder(ctx, key, parent) {
  const ref = await lookup(ctx.client, 'drive', key);
  if (!ref) throw error('PROVISION_DRIVE_FIRST', 424);
  await verify(ctx, ref.id, key, folderType, parent);
  return ref.id;
}

async function provisionDrive(ctx) {
  const root = await resource(ctx, 'root', rootName(ctx.mode), folderType);
  for (const [key, name] of Object.entries(folders)) {
    await resource(ctx, key, name, folderType, root.id);
  }
  return { id: root.id, url: root.url };
}

async function writeText(ctx, key, parent, name, text) {
  const ref = await resource(ctx, key, name, textType, parent);
  const checksum = fingerprint(text);
  // A lost upload reply can be reconciled by comparing the content digest.
  // Retrying always writes the same remote ID, never an appended copy.
  if (ref.file.sha256Checksum !== checksum) {
    const url = 'https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(ref.id) +
      '?uploadType=media&fields=' + fields;
    const file = await ctx.request(url, 'PATCH', text, true);
    requirePrivate(ctx, file, key, textType, parent);
    if (file.id !== ref.id || file.sha256Checksum !== checksum) throw error('GOOGLE_CONTENT_UNCONFIRMED', 502, true);
  }
  return { id: ref.id, url: ref.url };
}

module.exports = { brand, drive, error, transport, rootName, folders, folder, provisionDrive, writeText };
