const { query, withTransaction } = require('../db/pool');
const { logAuditEvent } = require('./auditService');

async function listSiteContent({ publishedOnly }) {
  const { rows } = await query(`
    WITH latest AS (
      SELECT DISTINCT ON (content_key) content_key, revision, title, body, published
      FROM site_content_versions ORDER BY content_key, revision DESC
    )
    SELECT content_key, revision, title, body, published FROM latest
    WHERE NOT $1::boolean OR published ORDER BY content_key
  `, [publishedOnly]);
  return rows;
}

async function saveSiteContent(key, data, actor, ipAddress) {
  return withTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(154577529, hashtext($1))', ['cms:' + key]);
    const { rows: [current] } = await client.query(`
      SELECT revision FROM site_content_versions WHERE content_key = $1 ORDER BY revision DESC LIMIT 1
    `, [key]);
    const version = current?.revision || 0;
    if (version !== data.expectedRevision) {
      throw Object.assign(new Error('This content changed. Reload before saving.'), { statusCode: 409, code: 'CONTENT_VERSION_CONFLICT' });
    }
    const { rows: [record] } = await client.query(`
      INSERT INTO site_content_versions (content_key, revision, title, body, published, author_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING content_key, revision, title, body, published
    `, [key, version + 1, data.title.trim(), data.body.trim(), data.published, actor.id]);
    await logAuditEvent({ actorId: actor.id, actorRole: actor.role, ipAddress,
      action: 'SITE_CONTENT_SAVED', entity: 'SiteContent', entityId: key, metadata: { version: version + 1, published: data.published } }, client);
    return record;
  });
}

async function listPromotions() {
  const { rows } = await query('SELECT * FROM promotions ORDER BY code LIMIT 200');
  return rows;
}

async function savePromotion(code, data, actor, ipAddress) {
  return withTransaction(async client => {
    const expiration = new Date(data.expiresAt);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data.expiresAt) || !Number.isFinite(expiration.getTime())) {
      throw Object.assign(new Error('Enter a valid expiration date.'), { statusCode: 400, code: 'INVALID_PROMOTION_EXPIRATION' });
    }
    const { rows: [record] } = await client.query(`
      INSERT INTO promotions (code, label, percent, max_redemptions, expires_at, is_active)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, percent = EXCLUDED.percent,
        max_redemptions = EXCLUDED.max_redemptions, expires_at = EXCLUDED.expires_at, is_active = EXCLUDED.is_active,
        updated_at = CURRENT_TIMESTAMP
      WHERE promotions.redemption_count <= EXCLUDED.max_redemptions
      RETURNING *
    `, [code, data.label.trim(), data.percent, data.maxRedemptions, expiration, data.active]);
    if (!record) {
      throw Object.assign(new Error('The redemption cap is below the number of uses.'), { statusCode: 409, code: 'PROMOTION_CAP_TOO_LOW' });
    }
    await logAuditEvent({ actorId: actor.id, actorRole: actor.role, ipAddress,
      action: 'PROMOTION_SAVED', entity: 'Promotion', entityId: code, metadata: { active: data.active } }, client);
    return record;
  });
}

async function quotePromotion(code) {
  if (!code) return null;
  const { rows: [promotion] } = await query(`
    SELECT code, percent FROM promotions
    WHERE code = $1 AND is_active AND expires_at > CURRENT_TIMESTAMP AND redemption_count < max_redemptions
  `, [String(code).trim().toUpperCase()]);
  if (!promotion) {
    throw Object.assign(new Error('This promotion is unavailable.'), { statusCode: 409, code: 'PROMOTION_UNAVAILABLE' });
  }
  return promotion;
}

async function redeemPromotion(client, promotion) {
  if (!promotion) return;
  const { rowCount } = await client.query(`
    UPDATE promotions SET redemption_count = redemption_count + 1
    WHERE code = $1 AND percent = $2 AND is_active AND expires_at > CURRENT_TIMESTAMP AND redemption_count < max_redemptions
  `, [promotion.code, promotion.percent]);
  if (!rowCount) {
    throw Object.assign(new Error('This promotion changed or has expired. Refresh your quote.'), {
      statusCode: 409, code: 'PROMOTION_UNAVAILABLE'
    });
  }
}

module.exports = { listSiteContent, saveSiteContent, listPromotions, savePromotion, quotePromotion, redeemPromotion };
