/**
 * EyeKart Catalog-Only Import (Launch Sprint)
 * --------------------------------------------
 * Imports the canonical 13-SKU catalog from assets/js/catalog-data.js
 * into the live database — products + product_variants ONLY.
 *
 * What it NEVER does (by design, not by flag):
 *   - NEVER inserts users, roles, clinics, appointment types or slots.
 *     (That is what server/src/db/seed.js does in sections 1 and 5-8:
 *     it creates 6 dev accounts — dev-admin@eyekart.test etc. — with
 *     hard-coded public passwords, plus 4 demo clinics and 7 days of
 *     appointment slots. Running seed.js against any shared database
 *     would create those accounts. This file contains no user/clinic/
 *     slot code at all, so it cannot do that even by accident.)
 *   - NEVER runs seed.js, NEVER calls db:seed.
 *   - NEVER writes a credential anywhere (it takes no credential input;
 *     the database connection comes from the existing pool config).
 *
 * What it DOES insert, and why:
 *   - categories (3 rows) + collections (12 rows): the products table
 *     has FOREIGN KEYs category_id -> categories(id) and
 *     collection_id -> collections(id). A product row cannot be inserted
 *     until its category and collection rows exist. These are catalog
 *     taxonomy, not users/clinics/slots, and the values are copied
 *     verbatim from seed.js sections 2-3 so the import matches the
 *     existing canonical taxonomy.
 *   - products (13 rows) + product_variants (32 rows).
 *
 * Safety properties:
 *   - Validate-first: every row is validated BEFORE any write. The first
 *     invalid row aborts the whole import (dry-run and real runs alike)
 *     with a clear error naming the SKU and field. Nothing is
 *     half-written: real runs execute inside a single transaction, so a
 *     failure part-way through rolls everything back.
 *   - --dry-run prints every planned statement (SQL + parameters) and
 *     executes NOTHING. In dry-run mode the database pool is never even
 *     loaded, so a dry run cannot touch a database by construction.
 *   - Idempotent: every statement is INSERT ... ON CONFLICT DO UPDATE
 *     (same pattern as seed.js), so running the import twice gives the
 *     same final state. Each statement RETURNs whether the row was
 *     inserted or updated, so the summary can report both counts.
 *   - Approved-price lock: EK-902 must be KSh 18,500. If the catalog
 *     source ever changes that price, the import fails loudly instead
 *     of silently changing an approved price.
 *
 * Field mapping (catalog-data.js -> products / product_variants):
 *   category -> category_id, collection (name) -> collection_id (via
 *   COLLECTION_NAME_TO_ID, same map as assets/js/catalog-admin.js),
 *   price -> base_price, compareAtPrice -> compare_at_price,
 *   lensWidth/lensHeight/pantoscopicAngle/baseCurve/frameTotalWidth
 *   -> snake_case columns, variants[].price -> price_delta
 *   (variant price minus base price), gallery /
 *   prescriptionCompatibility / asset3D / assetVTO -> JSONB columns.
 *   Fields with NO database column are dropped, never invented:
 *   color, finish, recommendedFaceShapes, lensCompatibility, status,
 *   seoMetadata.
 *
 * Usage:
 *   node server/src/db/seedCatalog.js --dry-run   # print plan, change nothing
 *   node server/src/db/seedCatalog.js              # real import (needs DATABASE_URL)
 *   node server/src/db/seedCatalog.js --source <path-to-catalog-data.js>
 *   npm run db:seed:catalog [-- --dry-run]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { normalizePublicBrand } = require('../config/businessAuthority');

// ---------------------------------------------------------------------------
// Canonical reference data (copied verbatim from seed.js sections 2-3)
// ---------------------------------------------------------------------------

const CATEGORIES = [
  { id: 'eyeglasses', name: 'Prescription Eyeglasses', slug: 'eyeglasses', description: 'Optical prescription frames with digital surfacing' },
  { id: 'sunglasses', name: 'Polarized Sunglasses', slug: 'sunglasses', description: 'UV400 protective fashion & outdoor optics' },
  { id: 'screen', name: 'Screen & Blue Light Glasses', slug: 'screen', description: 'High-energy blue light filtering for digital eye strain' }
];

const COLLECTIONS = [
  { id: 'nairobi_precision', name: 'The Nairobi Precision Series', description: 'Lightweight beta-titanium engineered for African facial ergonomics' },
  { id: 'equatorial_edition', name: 'Equatorial Edition', description: 'Italian Mazzucchelli bio-acetate frames hand-crafted for equatorial wear' },
  { id: 'savannah_air', name: 'Savannah Air', description: 'Equatorial teardrop silhouette engineered for East African solar protection' },
  { id: 'executive_club', name: 'Executive Club', description: 'Heavy architectural browline silhouettes for boardroom presence' },
  { id: 'crystal_series', name: 'Crystal Series', description: 'High-clarity bio-derived crystal lucent polymer frames' },
  { id: 'cat_eye_atelier', name: 'Cat-Eye Atelier', description: 'Sculpted brow contour designed for cheekbone clearance' },
  { id: 'pure_rimless', name: 'Pure Rimless', description: 'Screwless compression bushing system in Japanese beta-titanium' },
  { id: 'bold_silhouette', name: 'Bold Silhouette', description: 'Substantial 8mm milled acetate faceplate with beveled chamfers' },
  { id: 'nairobi_tech', name: 'Nairobi Tech', description: 'Flexible TR90 memory polymer with integrated silicone temple grips' },
  { id: 'semi_rimless', name: 'Semi-Rimless', description: 'High-tensile nylon cord suspension with titanium chassis' },
  { id: 'equatorial_sun_rx', name: 'Equatorial Sun Rx', description: 'Dual-curved polarized optics with rear anti-reflective multi-coating' },
  { id: 'bespoke_horn', name: 'Bespoke Horn', description: 'Hand-carved organic horn with 24K gold electroplated precision joints' }
];

// Collection names (catalog-data.js `collection`) -> ids (seed.js collections).
// Same map as assets/js/catalog-admin.js COLLECTION_NAME_TO_ID.
const COLLECTION_NAME_TO_ID = {
  'The Nairobi Precision Series': 'nairobi_precision',
  'Equatorial Edition': 'equatorial_edition',
  'Savannah Air': 'savannah_air',
  'Executive Club': 'executive_club',
  'Crystal Series': 'crystal_series',
  'Cat-Eye Atelier': 'cat_eye_atelier',
  'Pure Rimless': 'pure_rimless',
  'Bold Silhouette': 'bold_silhouette',
  'Nairobi Tech': 'nairobi_tech',
  'Semi-Rimless': 'semi_rimless',
  'Equatorial Sun Rx': 'equatorial_sun_rx',
  'Bespoke Horn': 'bespoke_horn'
};

// ---------------------------------------------------------------------------
// Allowed sets & limits (schema.js constrains price/stock by CHECK, but has
// no CHECK on shape/gender/category — so this import enforces the closed
// sets the catalog itself uses, and fails loudly on anything outside them)
// ---------------------------------------------------------------------------

const SKU_RE = /^EK-\d{3}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const SUFFIX_RE = /^-[A-Z0-9]{2,4}$/;
const ALLOWED_SHAPES = new Set(['round', 'octagonal', 'aviator', 'browline', 'square', 'cat-eye', 'rimless', 'rectangle', 'semi-rimless']);
const ALLOWED_GENDERS = new Set(['men', 'women', 'unisex']);
const ALLOWED_CATEGORIES = new Set(CATEGORIES.map((c) => c.id));

// VARCHAR limits from server/src/db/schema.js — a row longer than its
// column would fail at the database; fail here first, with a clear error.
const MAX_LEN = {
  sku: 64, name: 128, brand: 64, material: 255, dimensions: 32, weight: 16,
  pantoscopic_angle: 16, base_curve: 16, source_conflict: 255,
  variant_name: 64, color_hex: 16, sku_suffix: 16
};

// Approved prices that must never change through this import. EK-902 is
// fixed at KSh 18,500 (QA B2 decision, 2026-12-06).
const PRICE_LOCKS = { 'EK-902': 18500 };

class CatalogValidationError extends Error {
  constructor(sku, field, detail) {
    super(`Catalog validation failed [${sku || 'unknown SKU'}] ${field}: ${detail}`);
    this.name = 'CatalogValidationError';
    this.sku = sku || null;
    this.field = field;
    this.code = 'CATALOG_VALIDATION_FAILED';
  }
}

function fail(sku, field, detail) {
  throw new CatalogValidationError(sku, field, detail);
}

function isInt(n) {
  return typeof n === 'number' && Number.isInteger(n);
}

function checkLen(sku, field, value, max) {
  if (typeof value === 'string' && value.length > max) {
    fail(sku, field, `exceeds ${max} characters for the database column (got ${value.length})`);
  }
}

// ---------------------------------------------------------------------------
// Loading the canonical catalog (assets/js/catalog-data.js is a browser
// file; it assigns window.EyeKartCatalog, so run it in a sandbox)
// ---------------------------------------------------------------------------

function defaultCatalogPath() {
  return path.resolve(__dirname, '../../../assets/js/catalog-data.js');
}

function loadCatalog(sourcePath) {
  const file = sourcePath || defaultCatalogPath();
  let src;
  try {
    src = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read catalog source '${file}': ${err.message}`);
  }
  if (path.extname(file) === '.json') return JSON.parse(src);
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: path.basename(file) });
  const catalog = sandbox.EyeKartCatalog;
  if (!Array.isArray(catalog) || catalog.length === 0) {
    throw new Error(`Catalog source '${file}' did not define a non-empty EyeKartCatalog array.`);
  }
  return catalog;
}

// ---------------------------------------------------------------------------
// Validation + normalization (pure: no I/O, no database)
// ---------------------------------------------------------------------------

function validateCatalog(rawProducts) {
  if (!Array.isArray(rawProducts) || rawProducts.length === 0) {
    fail(null, 'catalog', 'catalog must be a non-empty array of products');
  }

  const seenSkus = new Set();
  const normalized = [];

  for (let i = 0; i < rawProducts.length; i++) {
    const p = rawProducts[i] || {};
    const where = `products[${i}]`;
    const sku = typeof p.sku === 'string' ? p.sku.trim() : '';

    if (!sku) fail(null, `${where}.sku`, 'SKU is required');
    if (!SKU_RE.test(sku)) fail(sku, 'sku', `must match EK-NNN (e.g. EK-902), got '${sku}'`);
    if (seenSkus.has(sku)) fail(sku, 'sku', `duplicate SKU in catalog (appears more than once)`);
    seenSkus.add(sku);

    // Required string fields
    for (const field of ['name', 'brand', 'material', 'dimensions']) {
      if (typeof p[field] !== 'string' || !p[field].trim()) {
        fail(sku, field, 'required field is missing or empty');
      }
    }
    checkLen(sku, 'name', p.name, MAX_LEN.name);
    checkLen(sku, 'brand', p.brand, MAX_LEN.brand);
    checkLen(sku, 'material', p.material, MAX_LEN.material);
    checkLen(sku, 'dimensions', p.dimensions, MAX_LEN.dimensions);
    if (p.weight != null) checkLen(sku, 'weight', String(p.weight), MAX_LEN.weight);
    if (p.pantoscopicAngle != null) checkLen(sku, 'pantoscopicAngle', String(p.pantoscopicAngle), MAX_LEN.pantoscopic_angle);
    if (p.baseCurve != null) checkLen(sku, 'baseCurve', String(p.baseCurve), MAX_LEN.base_curve);
    if (p.sourceConflict != null) checkLen(sku, 'sourceConflict', String(p.sourceConflict), MAX_LEN.source_conflict);

    // Category / gender / shape: closed sets
    if (!ALLOWED_CATEGORIES.has(p.category)) {
      fail(sku, 'category', `must be one of ${[...ALLOWED_CATEGORIES].join(', ')}, got '${p.category}'`);
    }
    if (!ALLOWED_GENDERS.has(p.gender)) {
      fail(sku, 'gender', `must be one of ${[...ALLOWED_GENDERS].join(', ')}, got '${p.gender}'`);
    }
    if (!ALLOWED_SHAPES.has(p.shape)) {
      fail(sku, 'shape', `must be one of ${[...ALLOWED_SHAPES].join(', ')}, got '${p.shape}'`);
    }

    // Collection: must map to a known collection id
    const collectionId = COLLECTION_NAME_TO_ID[p.collection];
    if (!collectionId) {
      fail(sku, 'collection', `unknown collection name '${p.collection}' — no id mapping exists`);
    }

    // Prices (schema CHECK: base_price >= 0; compare_at_price has no CHECK
    // so this import enforces null-or-positive itself)
    if (typeof p.price !== 'number' || !Number.isFinite(p.price)) {
      fail(sku, 'price', `base price must be a number, got '${p.price}'`);
    }
    if (p.price < 0) fail(sku, 'price', `base price must be >= 0 (schema CHECK base_price >= 0), got ${p.price}`);
    if (PRICE_LOCKS[sku] !== undefined && p.price !== PRICE_LOCKS[sku]) {
      fail(sku, 'price', `approved price for ${sku} is locked at KSh ${PRICE_LOCKS[sku]} — catalog says ${p.price}; refusing to change an approved price`);
    }
    if (p.compareAtPrice !== null && p.compareAtPrice !== undefined) {
      if (typeof p.compareAtPrice !== 'number' || !Number.isFinite(p.compareAtPrice)) {
        fail(sku, 'compareAtPrice', `must be null or a number, got '${p.compareAtPrice}'`);
      }
      if (p.compareAtPrice <= 0) {
        fail(sku, 'compareAtPrice', `must be null or positive, got ${p.compareAtPrice}`);
      }
    }

    // Stock (schema CHECK: stock >= 0; must be an integer)
    if (!isInt(p.stock)) fail(sku, 'stock', `must be an integer, got '${p.stock}'`);
    if (p.stock < 0) fail(sku, 'stock', `must be >= 0 (schema CHECK stock >= 0), got ${p.stock}`);

    // Integer measurement fields, when present
    for (const field of ['bridge', 'temple', 'lensWidth', 'lensHeight', 'frameTotalWidth']) {
      if (p[field] !== null && p[field] !== undefined && !isInt(p[field])) {
        fail(sku, field, `must be an integer or null, got '${p[field]}'`);
      }
    }

    // JSONB fields must be JSON-serializable
    for (const field of ['gallery', 'prescriptionCompatibility', 'asset3D', 'assetVTO']) {
      if (p[field] !== undefined && p[field] !== null) {
        try {
          JSON.stringify(p[field]);
        } catch (err) {
          fail(sku, field, `is not JSON-serializable: ${err.message}`);
        }
      }
    }

    // Variants: at least one, each fully specified, suffixes unique
    if (!Array.isArray(p.variants) || p.variants.length === 0) {
      fail(sku, 'variants', 'at least one variant is required (a frame with no buyable variant cannot be sold)');
    }
    const seenSuffixes = new Set();
    const variants = p.variants.map((v, vi) => {
      const vw = `variants[${vi}]`;
      if (!v || typeof v !== 'object') fail(sku, vw, 'variant must be an object');
      if (typeof v.name !== 'string' || !v.name.trim()) fail(sku, `${vw}.name`, 'variant name is required');
      checkLen(sku, `${vw}.name`, v.name, MAX_LEN.variant_name);
      if (typeof v.colorHex !== 'string' || !HEX_RE.test(v.colorHex)) {
        fail(sku, `${vw}.colorHex`, `must be a 6-digit hex colour like #202224, got '${v.colorHex}'`);
      }
      if (typeof v.skuSuffix !== 'string' || !SUFFIX_RE.test(v.skuSuffix)) {
        fail(sku, `${vw}.skuSuffix`, `must look like -GLD, got '${v.skuSuffix}'`);
      }
      if (seenSuffixes.has(v.skuSuffix)) {
        fail(sku, `${vw}.skuSuffix`, `duplicate variant suffix '${v.skuSuffix}' on this product (unique per SKU)`);
      }
      seenSuffixes.add(v.skuSuffix);
      if (typeof v.price !== 'number' || !Number.isFinite(v.price)) {
        fail(sku, `${vw}.price`, `variant price must be a number, got '${v.price}'`);
      }
      if (v.price < 0) fail(sku, `${vw}.price`, `variant price must be >= 0, got ${v.price}`);
      const priceDelta = v.price - p.price;
      if (!Number.isFinite(priceDelta)) fail(sku, `${vw}.priceDelta`, 'price delta is not finite');
      return {
        name: v.name.trim(),
        colorHex: v.colorHex,
        skuSuffix: v.skuSuffix,
        priceDelta
      };
    });

    normalized.push({
      sku,
      name: p.name.trim(),
      brand: normalizePublicBrand(p.brand.trim()),
      categoryId: p.category,
      collectionId,
      gender: p.gender,
      shape: p.shape,
      material: p.material.trim(),
      basePrice: p.price,
      compareAtPrice: p.compareAtPrice === undefined ? null : p.compareAtPrice,
      dimensions: p.dimensions.trim(),
      weight: p.weight == null ? null : String(p.weight),
      bridge: p.bridge == null ? null : p.bridge,
      temple: p.temple == null ? null : p.temple,
      lensWidth: p.lensWidth == null ? null : p.lensWidth,
      lensHeight: p.lensHeight == null ? null : p.lensHeight,
      pantoscopicAngle: p.pantoscopicAngle == null ? null : String(p.pantoscopicAngle),
      baseCurve: p.baseCurve == null ? null : String(p.baseCurve),
      frameTotalWidth: p.frameTotalWidth == null ? null : p.frameTotalWidth,
      stock: p.stock,
      sourceConflict: p.sourceConflict == null ? null : String(p.sourceConflict),
      sourceConflictDetails: p.sourceConflictDetails == null ? null : String(p.sourceConflictDetails),
      gallery: p.gallery == null ? [] : p.gallery,
      prescriptionCompatibility: p.prescriptionCompatibility == null ? {} : p.prescriptionCompatibility,
      asset3D: p.asset3D == null ? {} : p.asset3D,
      assetVTO: p.assetVTO == null ? {} : p.assetVTO,
      variants
    });
  }

  return normalized;
}

// ---------------------------------------------------------------------------
// Statement building (pure: no I/O, no database). Every statement is
// INSERT ... ON CONFLICT DO UPDATE ... RETURNING (xmax = 0) AS inserted,
// so the caller can tell inserted rows from updated rows.
// ---------------------------------------------------------------------------

const CATEGORY_SQL = `INSERT INTO categories (id, name, slug, description) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug, description = EXCLUDED.description
       RETURNING (xmax = 0) AS inserted`;

const COLLECTION_SQL = `INSERT INTO collections (id, name, description) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING (xmax = 0) AS inserted`;

const PRODUCT_SQL = `INSERT INTO products (
        sku, name, brand, category_id, collection_id, gender, shape, material,
        base_price, compare_at_price, dimensions, weight, bridge, temple, lens_width, lens_height,
        pantoscopic_angle, base_curve, frame_total_width, stock, source_conflict, source_conflict_details,
        gallery, prescription_compatibility, asset_3d, asset_vto, is_active
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26, TRUE)
      ON CONFLICT (sku) DO UPDATE SET
        name = EXCLUDED.name,
        brand = EXCLUDED.brand,
        category_id = EXCLUDED.category_id,
        collection_id = EXCLUDED.collection_id,
        gender = EXCLUDED.gender,
        shape = EXCLUDED.shape,
        material = EXCLUDED.material,
        base_price = EXCLUDED.base_price,
        compare_at_price = EXCLUDED.compare_at_price,
        dimensions = EXCLUDED.dimensions,
        weight = EXCLUDED.weight,
        bridge = EXCLUDED.bridge,
        temple = EXCLUDED.temple,
        lens_width = EXCLUDED.lens_width,
        lens_height = EXCLUDED.lens_height,
        pantoscopic_angle = EXCLUDED.pantoscopic_angle,
        base_curve = EXCLUDED.base_curve,
        frame_total_width = EXCLUDED.frame_total_width,
        stock = products.stock,
        source_conflict = EXCLUDED.source_conflict,
        source_conflict_details = EXCLUDED.source_conflict_details,
        gallery = EXCLUDED.gallery,
        prescription_compatibility = EXCLUDED.prescription_compatibility,
        asset_3d = EXCLUDED.asset_3d,
        asset_vto = EXCLUDED.asset_vto,
        is_active = TRUE,
        updated_at = CURRENT_TIMESTAMP
      RETURNING (xmax = 0) AS inserted`;

const VARIANT_SQL = `INSERT INTO product_variants (sku, name, color_hex, sku_suffix, price_delta, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (sku, sku_suffix) DO UPDATE SET
           name = EXCLUDED.name,
           color_hex = EXCLUDED.color_hex,
           price_delta = EXCLUDED.price_delta,
           is_active = TRUE
         RETURNING (xmax = 0) AS inserted`;

function buildStatements(normalizedProducts) {
  const statements = [];

  // Taxonomy first: products FK-reference categories + collections.
  for (const c of CATEGORIES) {
    statements.push({ kind: 'category', label: c.id, text: CATEGORY_SQL, params: [c.id, c.name, c.slug, c.description] });
  }
  for (const col of COLLECTIONS) {
    statements.push({ kind: 'collection', label: col.id, text: COLLECTION_SQL, params: [col.id, col.name, col.description] });
  }

  for (const p of normalizedProducts) {
    statements.push({
      kind: 'product',
      label: p.sku,
      text: PRODUCT_SQL,
      params: [
        p.sku, p.name, p.brand, p.categoryId, p.collectionId, p.gender, p.shape, p.material,
        p.basePrice, p.compareAtPrice, p.dimensions, p.weight, p.bridge, p.temple, p.lensWidth, p.lensHeight,
        p.pantoscopicAngle, p.baseCurve, p.frameTotalWidth, p.stock, p.sourceConflict, p.sourceConflictDetails,
        JSON.stringify(p.gallery), JSON.stringify(p.prescriptionCompatibility),
        JSON.stringify(p.asset3D), JSON.stringify(p.assetVTO)
      ]
    });
    for (const v of p.variants) {
      statements.push({
        kind: 'variant',
        label: `${p.sku}${v.skuSuffix}`,
        text: VARIANT_SQL,
        params: [p.sku, v.name, v.colorHex, v.skuSuffix, v.priceDelta]
      });
    }
  }

  return statements;
}

// ---------------------------------------------------------------------------
// Import runner. `db` is { query, withTransaction? } — the pool is loaded
// lazily ONLY for a real run, so --dry-run and unit tests never touch pg.
// ---------------------------------------------------------------------------

function emptySummary() {
  return {
    dryRun: false,
    products: { inserted: 0, updated: 0 },
    variants: { inserted: 0, updated: 0 },
    taxonomy: { inserted: 0, updated: 0 },
    statements: 0,
    errors: []
  };
}

function tally(summary, kind, inserted) {
  const bucket = kind === 'product' ? summary.products
    : kind === 'variant' ? summary.variants
    : summary.taxonomy;
  if (inserted) bucket.inserted += 1;
  else bucket.updated += 1;
}

async function executeStatements(db, statements, summary) {
  const run = async (client) => {
    for (const st of statements) {
      const res = await client.query(st.text, st.params);
      summary.statements += 1;
      const inserted = res && Array.isArray(res.rows) && res.rows[0] ? res.rows[0].inserted !== false : true;
      tally(summary, st.kind, inserted);
    }
  };
  if (db.withTransaction) {
    await db.withTransaction(run);
  } else {
    await run(db);
  }
}

async function importCatalog({ db = null, dryRun = false, allowLive = false, sourcePath = null, logger = console } = {}) {
  // 1. Load + validate EVERYTHING before any write. The first invalid row
  //    throws here, before a single statement is executed.
  if (!dryRun && !require('../config/env').isDemo &&
      (!allowLive || !sourcePath || path.extname(sourcePath) !== '.json')) {
    throw Object.assign(new Error('Live catalog writes require explicit confirmation and a reviewed JSON array.'),
      { code:'CATALOG_IMPORT_AUTH_REQUIRED', statusCode:403 });
  }
  const raw = loadCatalog(sourcePath);
  const normalized = validateCatalog(raw);
  if (!dryRun && !require('../config/env').isDemo &&
      normalized.some(p => /^(demo|sample|test|sandbox)/i.test(p.sku) || p.sourceConflict)) {
    throw new Error('Resolve provisional catalog records before import.');
  }
  const statements = buildStatements(normalized);

  const summary = emptySummary();
  summary.dryRun = dryRun;
  summary.plannedStatements = statements.length;

  if (dryRun) {
    for (const st of statements) {
      logger.info(`[DRY-RUN] ${st.kind} ${st.label}\n  SQL: ${st.text.replace(/\s+/g, ' ').trim()}\n  params: ${JSON.stringify(st.params)}`);
    }
    logger.info(`[DRY-RUN] Planned ${statements.length} statements ` +
      `(${CATEGORIES.length} categories, ${COLLECTIONS.length} collections, ` +
      `${normalized.length} products, ${normalized.reduce((n, p) => n + p.variants.length, 0)} variants). ` +
      `Nothing was written — no database connection was opened.`);
    summary.statements = 0;
    return { summary, statements, products: normalized };
  }

  // 2. Real run: require explicit confirmation when targeting production.
  if (process.env.NODE_ENV === 'production' && !allowLive) {
    throw Object.assign(
      new Error('Catalog import in production requires explicit confirmation (--confirm-live or confirm=true).'),
      { code: 'CATALOG_IMPORT_AUTH_REQUIRED', statusCode: 403 }
    );
  }

  // 3. Load the pool lazily (only now is a DB needed).
  const pool = db || require('./pool');
  await executeStatements(pool, statements, summary);
  logger.info(`[Spexlens Catalog Import] Done: ${summary.products.inserted} products inserted, ` +
    `${summary.products.updated} updated; ${summary.variants.inserted} variants inserted, ` +
    `${summary.variants.updated} updated; ${summary.taxonomy.inserted} taxonomy rows inserted, ` +
    `${summary.taxonomy.updated} updated.`);
  return { summary, statements, products: normalized };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { dryRun: false, allowLive: process.env.CATALOG_IMPORT_CONFIRMED === 'true', sourcePath: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--confirm-live') opts.allowLive = true;
    else if (a === '--source') opts.sourcePath = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument '${a}'. Usage: node seedCatalog.js [--dry-run] [--confirm-live] [--source <path>]`);
  }
  return opts;
}

if (require.main === module) {
  (async () => {
    try {
      const opts = parseArgs(process.argv.slice(2));
      if (opts.help) {
        console.info('Usage: node server/src/db/seedCatalog.js [--dry-run] [--confirm-live] [--source <path-to-catalog-data.js>]');
        console.info('  --dry-run       Print every planned INSERT/UPSERT and change nothing (no DB connection opened).');
        console.info('  --confirm-live  Explicitly authorize catalog writes when NODE_ENV=production.');
        console.info('  --source        Catalog file to import (default: assets/js/catalog-data.js).');
        console.info('Catalog-only: products + product_variants (+ the 3 categories / 12 collections they FK-reference).');
        console.info('Never inserts users, clinics, slots or anything else. Never runs seed.js.');
        process.exit(0);
      }
      const { summary } = await importCatalog(opts);
      console.info(JSON.stringify(summary, null, 2));
      process.exit(0);
    } catch (err) {
      console.error(`[Spexlens Catalog Import] FAILED: ${err.message}`);
      if (err.code) console.error(`  code: ${err.code}`);
      process.exit(1);
    }
  })();
}

module.exports = {
  importCatalog,
  loadCatalog,
  validateCatalog,
  buildStatements,
  CatalogValidationError,
  CATEGORIES,
  COLLECTIONS,
  COLLECTION_NAME_TO_ID,
  ALLOWED_SHAPES,
  ALLOWED_GENDERS,
  ALLOWED_CATEGORIES,
  PRICE_LOCKS
};
