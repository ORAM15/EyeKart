/**
 * Canonical Product & Catalog Service
 * Authoritative Server-Side Catalog Engine
 */
const { query, withTransaction } = require('../db/pool');
const { logAuditEvent } = require('./auditService');
const { normalizePublicBrand } = require('../config/businessAuthority');

// Each public facet counts distinct frames against the other active filters.
// Query parameters are bound even when used in a dimensional aggregation.
const CATALOG_FACETS = [
  ['category', 'category_id', 'category_name', '(lower(category_id) = $2 OR lower(category_slug) = $2)'],
  ['collection', 'collection_id', 'collection_name', 'lower(collection_id) = $3'],
  ['shape', 'shape', 'shape', 'lower(shape) = $4'],
  ['material', 'material', 'material', 'lower(material) = $5'],
  ['gender', 'gender', 'gender', 'lower(gender) = $6'],
  ['brand', 'brand', 'brand', 'lower(brand) = $7']
];
const CATALOG_ORDERS = {
  'price-asc': 'base_price ASC, sku ASC',
  'price-desc': 'base_price DESC, sku ASC',
  name: 'lower(name) ASC, sku ASC',
  relevance: '(lower(sku) = $1) DESC, sku ASC'
};

async function getAllProducts({
  search = '', category = '', collection = '', shape = '', material = '', gender = '', brand = '',
  minPrice = null, maxPrice = null, inStock = null, sort = 'relevance', limit = null, offset = 0
} = {}) {
  const normalize = value => value.trim().toLowerCase();
  const filters = [
    ...CATALOG_FACETS.map(([key, , , condition], i) => [key, `($${i + 2} = '' OR ${condition})`]),
    ['price', '($8::numeric IS NULL OR base_price >= $8) AND ($9::numeric IS NULL OR base_price <= $9)'],
    ['availability', '($10::boolean IS NULL OR (available_stock > 0) = $10)']
  ];
  const conditions = omitted => filters.filter(([key]) => key !== omitted).map(([, condition]) => condition).join(' AND ');
  const facets = CATALOG_FACETS.map(([key, column, label]) => `
    '${key}', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('value', value, 'label', label, 'count', count)
        ORDER BY lower(label), value), '[]'::jsonb)
      FROM (
        SELECT lower(${column}) AS value, min(${label}) AS label, count(*)::int AS count
        FROM searchable WHERE ${conditions(key)} AND nullif(trim(${column}), '') IS NOT NULL
        GROUP BY lower(${column})
      ) counts
    )`).join(',');
  const ordering = Object.hasOwn(CATALOG_ORDERS, sort) ? CATALOG_ORDERS[sort] : CATALOG_ORDERS.relevance;
  const { rows } = await query(`
    WITH searchable AS (
      SELECT p.*, c.name AS category_name, c.slug AS category_slug, col.name AS collection_name,
        greatest(p.stock - p.reserved_stock, 0) AS available_stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN collections col ON col.id = p.collection_id
      WHERE p.is_active AND NOT EXISTS (
        SELECT FROM unnest(regexp_split_to_array($1, '\\s+')) AS terms(term)
        WHERE position(terms.term IN lower(concat_ws(' ', p.sku, p.name, p.brand, p.shape,
          p.material, p.gender, c.name, col.name))) = 0
        AND NOT EXISTS (
          SELECT FROM product_variants v WHERE v.sku = p.sku AND v.is_active
            AND position(terms.term IN lower(concat_ws(' ', v.name, p.sku || v.sku_suffix))) > 0
        )
      )
    ), matched AS (
      SELECT * FROM searchable WHERE ${conditions()}
    ), page AS (
      SELECT * FROM matched ORDER BY ${ordering} LIMIT $11 OFFSET $12
    ), products_with_variants AS (
      SELECT p.*, COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', v.id, 'name', v.name, 'colorHex', v.color_hex,
          'skuSuffix', v.sku_suffix, 'priceDelta', v.price_delta
        ) ORDER BY v.sku_suffix)
        FROM product_variants v WHERE v.sku = p.sku AND v.is_active
      ), '[]'::jsonb) AS variants
      FROM page p
    )
    SELECT (SELECT count(*)::int FROM matched) AS total,
      (SELECT COALESCE(jsonb_agg(to_jsonb(products_with_variants) ORDER BY ${ordering}), '[]'::jsonb)
        FROM products_with_variants) AS products,
      jsonb_build_object(${facets},
        'price', (
          SELECT jsonb_build_object('min', min(base_price), 'max', max(base_price))
          FROM searchable WHERE ${conditions('price')}
        ),
        'availability', (
          SELECT jsonb_build_object('inStock', count(*) FILTER (WHERE available_stock > 0),
            'outOfStock', count(*) FILTER (WHERE available_stock = 0))
          FROM searchable WHERE ${conditions('availability')}
        )
      ) AS facets
  `, [[search, category, collection, shape, material, gender, brand].map(normalize),
    minPrice, maxPrice, inStock, limit, offset].flat());

  const products = rows[0].products.map(row => ({
    sku: row.sku,
    name: row.name,
    brand: normalizePublicBrand(row.brand),
    categoryId: row.category_id,
    collectionId: row.collection_id,
    gender: row.gender,
    shape: row.shape,
    material: row.material,
    price: parseFloat(row.base_price),
    compareAtPrice: row.compare_at_price ? parseFloat(row.compare_at_price) : null,
    dimensions: row.dimensions,
    weight: row.weight,
    stock: Math.max(0, row.stock - row.reserved_stock),
    sourceConflict: row.source_conflict,
    sourceConflictDetails: row.source_conflict_details,
    gallery: row.gallery,
    prescriptionCompatibility: row.prescription_compatibility,
    asset3D: row.asset_3d,
    assetVTO: row.asset_vto,
    variants: row.variants
  }));
  return { products, total: rows[0].total, facets: rows[0].facets };
}

async function getProductBySku(sku) {
  if (!sku || typeof sku !== 'string') return null;
  const cleanSku = sku.trim().toUpperCase();

  const res = await query(`
    SELECT p.*,
      COALESCE(
        json_agg(
          json_build_object(
            'id', v.id,
            'name', v.name,
            'colorHex', v.color_hex,
            'skuSuffix', v.sku_suffix,
            'priceDelta', v.price_delta
          )
        ) FILTER (WHERE v.id IS NOT NULL), '[]'
      ) AS variants
    FROM products p
    LEFT JOIN product_variants v ON p.sku = v.sku AND v.is_active = TRUE
    WHERE p.sku = $1 AND p.is_active = TRUE
    GROUP BY p.sku
  `, [cleanSku]);

  if (res.rows.length === 0) return null;
  const row = res.rows[0];

  return {
    sku: row.sku,
    name: row.name,
    brand: normalizePublicBrand(row.brand),
    categoryId: row.category_id,
    collectionId: row.collection_id,
    gender: row.gender,
    shape: row.shape,
    material: row.material,
    price: parseFloat(row.base_price),
    compareAtPrice: row.compare_at_price ? parseFloat(row.compare_at_price) : null,
    dimensions: row.dimensions,
    weight: row.weight,
    bridge: row.bridge,
    temple: row.temple,
    lensWidth: row.lens_width,
    lensHeight: row.lens_height,
    pantoscopicAngle: row.pantoscopic_angle,
    baseCurve: row.base_curve,
    frameTotalWidth: row.frame_total_width,
    stock: Math.max(0, row.stock - row.reserved_stock),
    sourceConflict: row.source_conflict,
    sourceConflictDetails: row.source_conflict_details,
    gallery: row.gallery,
    prescriptionCompatibility: row.prescription_compatibility,
    asset3D: row.asset_3d,
    assetVTO: row.asset_vto,
    variants: row.variants
  };
}

async function getAllCategories() {
  const res = await query(`SELECT id, name, slug, description FROM categories ORDER BY name ASC`);
  return res.rows;
}

async function getAllCollections() {
  const res = await query(`SELECT id, name, description FROM collections ORDER BY name ASC`);
  return res.rows;
}

async function getAdminProducts({ limit = 50, offset = 0, search = null } = {}) {
  const cleanLimit = Math.min(Math.max(1, parseInt(limit || 50, 10)), 100);
  const cleanOffset = Math.max(0, parseInt(offset || 0, 10));

  const whereClauses = [];
  const params = [];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    whereClauses.push(`(sku ILIKE $${params.length} OR name ILIKE $${params.length} OR brand ILIKE $${params.length})`);
  }

  const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const countRes = await query(`SELECT COUNT(*) as total FROM products ${whereStr}`, params);
  const total = parseInt(countRes.rows[0]?.total || 0, 10);

  params.push(cleanLimit);
  const limitIndex = params.length;
  params.push(cleanOffset);
  const offsetIndex = params.length;

  const res = await query(`
    SELECT sku, name, brand, category_id, collection_id, gender, shape, material, dimensions,
           base_price, compare_at_price, stock, reserved_stock,
           (stock - reserved_stock) as available_stock,
           is_active, gallery, asset_3d, asset_vto, created_at, updated_at
    FROM products
    ${whereStr}
    ORDER BY sku ASC
    LIMIT $${limitIndex} OFFSET $${offsetIndex}
  `, params);

  return {
    products: res.rows.map(row => ({
      ...row,
      brand: normalizePublicBrand(row.brand),
      basePrice: parseFloat(row.base_price),
      compareAtPrice: row.compare_at_price ? parseFloat(row.compare_at_price) : null,
      stock: parseInt(row.stock, 10),
      reservedStock: parseInt(row.reserved_stock, 10),
      availableStock: parseInt(row.available_stock, 10)
    })),
    total,
    limit: cleanLimit,
    offset: cleanOffset
  };
}

async function updateProduct(sku, updates, { actorId, actorRole, ipAddress } = {}) {
  if (actorRole !== 'ADMIN') {
    const err = new Error('Privilege required to update product catalog.');
    err.statusCode = 403;
    err.code = 'UNAUTHORIZED_CATALOG_UPDATE';
    throw err;
  }

  if (!sku || typeof sku !== 'string') {
    const err = new Error('Valid SKU is required.');
    err.statusCode = 400;
    err.code = 'INVALID_SKU';
    throw err;
  }

  const cleanSku = sku.trim().toUpperCase();

  // Enforce SKU immutability once created
  if (updates.sku !== undefined && String(updates.sku).trim().toUpperCase() !== cleanSku) {
    const err = new Error(`Product SKU is immutable once created. Changing '${cleanSku}' to '${updates.sku}' is prohibited.`);
    err.statusCode = 400;
    err.code = 'SKU_IMMUTABLE';
    throw err;
  }

  // Check product exists
  const checkRes = await query(`SELECT * FROM products WHERE sku = $1`, [cleanSku]);
  if (checkRes.rows.length === 0) {
    const err = new Error(`Product '${cleanSku}' not found.`);
    err.statusCode = 404;
    err.code = 'PRODUCT_NOT_FOUND';
    throw err;
  }

  // Prevent direct tampering of stock/reserved_stock through product updates
  if (updates.stock !== undefined || updates.reserved_stock !== undefined || updates.reservedStock !== undefined) {
    const err = new Error('Inventory stock cannot be modified via catalog product endpoint. Use /api/admin/inventory/adjust.');
    err.statusCode = 400;
    err.code = 'DIRECT_STOCK_MUTATION_PROHIBITED';
    throw err;
  }

  const allowedFields = {
    name: 'name',
    brand: 'brand',
    categoryId: 'category_id',
    collectionId: 'collection_id',
    gender: 'gender',
    shape: 'shape',
    dimensions: 'dimensions',
    material: 'material',
    basePrice: 'base_price',
    compareAtPrice: 'compare_at_price',
    isActive: 'is_active',
    gallery: 'gallery',
    asset3D: 'asset_3d',
    assetVTO: 'asset_vto'
  };

  const setClauses = [];
  const params = [];

  for (const [key, col] of Object.entries(allowedFields)) {
    const val = updates[key] !== undefined ? updates[key] : (updates[col] !== undefined ? updates[col] : undefined);
    if (val !== undefined) {
      if (key === 'basePrice') {
        const num = Number(val);
        if (!Number.isFinite(num) || num < 0 || num > 9999999999.99 || !/^\d+(?:\.\d{1,2})?$/.test(String(val))) {
          const err = new Error('Base price must be a non-negative number in KES.');
          err.statusCode = 400;
          err.code = 'INVALID_PRICE';
          throw err;
        }
        params.push(num);
      } else if (key === 'compareAtPrice') {
        if (val === null || val === '') {
          params.push(null);
        } else {
          const num = Number(val);
          if (!Number.isFinite(num) || num < 0 || num > 9999999999.99 || !/^\d+(?:\.\d{1,2})?$/.test(String(val))) {
            const err = new Error('Compare-at price must be a non-negative number in KES.');
            err.statusCode = 400;
            err.code = 'INVALID_COMPARE_AT_PRICE';
            throw err;
          }
          params.push(num);
        }
      } else if (key === 'isActive') {
        if (typeof val !== 'boolean') {
          throw Object.assign(new Error('Publication status must be a boolean.'), { statusCode: 400, code: 'INVALID_PUBLICATION_STATUS' });
        }
        params.push(val);
      } else if (key === 'gallery') {
        params.push(JSON.stringify(Array.isArray(val) ? val : [String(val)]));
      } else {
        params.push(typeof val === 'string' ? val.trim() : val);
      }
      setClauses.push(`${col} = $${params.length}`);
    }
  }

  if (setClauses.length === 0) {
    const err = new Error('No valid fields provided for update.');
    err.statusCode = 400;
    err.code = 'NO_FIELDS_TO_UPDATE';
    throw err;
  }

  setClauses.push(`updated_at = CURRENT_TIMESTAMP`);
  params.push(cleanSku);
  const skuIndex = params.length;

  return withTransaction(async client => {
    const { rows: [updatedProduct] } = await client.query(
      `UPDATE products SET ${setClauses.join(', ')} WHERE sku = $${skuIndex} RETURNING *`,
      params
    );
    if (updatedProduct.is_active && Number(updatedProduct.base_price) <= 0) {
      throw Object.assign(new Error('A published frame requires a positive KES price.'), { statusCode: 400, code: 'INVALID_PUBLISH_PRICE' });
    }
    await logAuditEvent({
      actorId, actorRole, ipAddress, action: 'PRODUCT_UPDATED', entity: 'Product',
      entityId: cleanSku, metadata: { sku: cleanSku, updatedFields: Object.keys(updates) }
    }, client);
    return updatedProduct;
  });
}

async function createDraftProduct(product, actor, ipAddress) {
  const sku = product.sku.toUpperCase();
  return withTransaction(async client => {
    const { rows: [created] } = await client.query(`
      INSERT INTO products (sku, name, brand, shape, material, dimensions, base_price, category_id, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)
      RETURNING *
    `, [sku, product.name.trim(), product.brand.trim(), product.shape.trim(), product.material.trim(),
      product.dimensions.trim(), product.basePrice, product.categoryId || null]);
    await logAuditEvent({
      actorId: actor.id, actorRole: actor.role, ipAddress, action: 'PRODUCT_CREATED',
      entity: 'Product', entityId: sku, metadata: { sku }
    }, client);
    return created;
  });
}

async function listProductVariants(sku) {
  const { rows } = await query(`
    SELECT name, color_hex, sku_suffix, price_delta, is_active
    FROM product_variants WHERE sku = $1 ORDER BY sku_suffix
  `, [sku.toUpperCase()]);
  return rows;
}

async function saveProductVariant(sku, variant, actor, ipAddress) {
  return withTransaction(async client => {
    const { rows: [row] } = await client.query(`
      INSERT INTO product_variants (sku, name, color_hex, sku_suffix, price_delta, is_active)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (sku, sku_suffix) DO UPDATE SET
        name = EXCLUDED.name, color_hex = EXCLUDED.color_hex, price_delta = EXCLUDED.price_delta, is_active = EXCLUDED.is_active
      RETURNING name, color_hex, sku_suffix, price_delta, is_active
    `, [sku, variant.name.trim(), variant.colorHex, variant.suffix, variant.priceDelta, variant.active]);
    await logAuditEvent({
      actorId: actor.id, actorRole: actor.role, ipAddress, action: 'PRODUCT_VARIANT_SAVED',
      entity: 'Product', entityId: sku, metadata: { suffix: variant.suffix, active: variant.active }
    }, client);
    return row;
  });
}

/**
 * Fetch raw product DB record with optional inactive filter
 */
async function getProductRecord(sku, { includeInactive = false } = {}) {
  if (!sku || typeof sku !== 'string') return null;
  const cleanSku = sku.trim().toUpperCase();
  const queryStr = includeInactive
    ? `SELECT * FROM products WHERE sku = $1`
    : `SELECT * FROM products WHERE sku = $1 AND is_active = TRUE`;
  const res = await query(queryStr, [cleanSku]);
  return res.rows[0] || null;
}

module.exports = {
  getAllProducts,
  createDraftProduct,
  listProductVariants,
  saveProductVariant,
  getProductBySku,
  getProductRecord,
  getAllCategories,
  getAllCollections,
  getAdminProducts,
  updateProduct
};
