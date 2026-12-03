const { requireRole } = require('../middleware/auth');
const {
  listSiteContent, saveSiteContent, listPromotions, savePromotion
} = require('../services/businessContentService');

const admin = requireRole('ADMIN');

async function businessContentRoutes(app) {
  app.get('/api/site-content', async () => ({ data: await listSiteContent({ publishedOnly: true }) }));
  app.get('/api/admin/site-content', { preHandler: admin }, async () => ({ data: await listSiteContent({ publishedOnly: false }) }));
  app.put('/api/admin/site-content/:key', {
    preHandler: admin,
    schema: {
      params: { type: 'object', required: ['key'], properties: {
        key: { type: 'string', enum: ['storefront-notice', 'appointment-note', 'footer-note'] }
      } },
      body: { type: 'object', required: ['title', 'body', 'published', 'expectedRevision'], additionalProperties: false, properties: {
        title: { type: 'string', pattern: '\\S', maxLength: 120 },
        body: { type: 'string', pattern: '\\S', maxLength: 1600 },
        published: { type: 'boolean' },
        expectedRevision: { type: 'integer', minimum: 0 }
      } }
    }
  }, async req => ({ data: await saveSiteContent(req.params.key, req.body, req.user, req.ip) }));

  app.get('/api/admin/promotions', { preHandler: admin }, async () => ({ data: await listPromotions() }));
  app.put('/api/admin/promotions/:code', {
    preHandler: admin,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', pattern: '^[A-Z0-9-]{3,32}$' } } },
      body: { type: 'object', required: ['label', 'percent', 'maxRedemptions', 'expiresAt', 'active'], additionalProperties: false, properties: {
        label: { type: 'string', pattern: '\\S', maxLength: 120 },
        percent: { type: 'integer', minimum: 1, maximum: 50 },
        maxRedemptions: { type: 'integer', minimum: 1, maximum: 100000 },
        expiresAt: { type: 'string', maxLength: 40 },
        active: { type: 'boolean' }
      } }
    }
  }, async req => ({ data: await savePromotion(req.params.code, req.body, req.user, req.ip) }));
}

module.exports = businessContentRoutes;
