/**
 * Product & Catalog Routes
 * GET /api/products
 * GET /api/products/:sku
 */
const { getAllProducts, getProductBySku } = require('../services/catalogService');

async function productRoutes(fastify, options) {
  // Get all canonical products
  fastify.get('/api/products', { schema: { querystring: { type: 'object', properties: {
    search: { type: 'string', maxLength: 100 },
    category: { type: 'string', maxLength: 128 },
    collection: { type: 'string', maxLength: 64 },
    shape: { type: 'string', maxLength: 32 },
    material: { type: 'string', maxLength: 255 },
    gender: { type: 'string', maxLength: 16 },
    brand: { type: 'string', maxLength: 64 },
    minPrice: { type: 'number', minimum: 0, maximum: 9999999999.99 },
    maxPrice: { type: 'number', minimum: 0, maximum: 9999999999.99 },
    inStock: { type: 'boolean' },
    sort: { type: 'string', enum: ['relevance', 'price-asc', 'price-desc', 'name'] },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    offset: { type: 'integer', minimum: 0, maximum: 100000 }
  } } } }, async (req, reply) => {
    const { minPrice, maxPrice } = req.query;
    if (minPrice != null && maxPrice != null && minPrice > maxPrice) {
      return reply.status(400).send({ success: false, error: 'Minimum price exceeds maximum price', code: 'INVALID_PRICE_RANGE' });
    }
    const { products, total, facets } = await getAllProducts(req.query);
    return reply.send({
      success: true,
      count: products.length,
      total,
      facets,
      data: products
    });
  });

  // Get canonical product by SKU
  fastify.get('/api/products/:sku', async (req, reply) => {
    const { sku } = req.params || {};
    if (!sku) {
      return reply.status(400).send({
        success: false,
        error: 'SKU parameter is required',
        code: 'MISSING_SKU'
      });
    }

    const product = await getProductBySku(sku);
    if (!product) {
      return reply.status(404).send({
        success: false,
        error: `Product with SKU '${sku}' not found`,
        code: 'PRODUCT_NOT_FOUND'
      });
    }

    return reply.send({
      success: true,
      data: product
    });
  });
}

module.exports = productRoutes;
