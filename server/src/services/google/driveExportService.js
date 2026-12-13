/**
 * EyeKart GO 04 — Google Drive business-document ecosystem.
 *
 * Drive is an organized home for approved business documents and exports.
 * It is NOT a database (PostgreSQL stays authoritative), NOT a clinical
 * document store (no prescriptions / diagnoses / patient records), and
 * NOT a place for secrets (no passwords, tokens, keys, biometrics).
 *
 * Rules enforced here:
 *   - Fixed folder structure under a single `Spexlens/` root. Folders are
 *     created by the owner (or by an authorized admin action) — never
 *     silently by a customer-facing request.
 *   - Only allowlisted export kinds may be written by the backend:
 *     catalog exports, approved assets, operational reports, approved
 *     invoice exports, admin exports. Anything else is refused.
 *   - Forbidden-content guard: a document whose metadata or declared
 *     content flags clinical / secret / biometric material is refused
 *     before any upload.
 *   - No public sharing by default: files are created private to the
 *     business account; sharing is an explicit, audited owner/admin act.
 *   - Ownership boundary: files created by this integration belong to the
 *     Spexlens business account (spexlens1@gmail.com); personal Drive
 *     content is never read or written.
 */
'use strict';

const DRIVE_FOLDER_STRUCTURE = Object.freeze({
  root: 'Spexlens',
  folders: Object.freeze([
    'Business & Legal',
    'Product Catalog',
    'Product Images & 3D Assets',
    'Branding & Marketing',
    'Orders & Invoices',
    'Inventory & Suppliers',
    'Finance & Reports',
    'Website & Development',
    'Operational Documentation',
    'Business Backups'
  ])
});

const ALLOWED_EXPORT_KINDS = Object.freeze({
  'catalog-export': { folder: 'Product Catalog', mimeTypes: ['text/csv', 'application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] },
  'approved-asset': { folder: 'Product Images & 3D Assets', mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'model/gltf-binary'] },
  'operational-report': { folder: 'Operational Documentation', mimeTypes: ['text/plain', 'text/markdown', 'application/pdf'] },
  'invoice-export': { folder: 'Orders & Invoices', mimeTypes: ['application/pdf', 'text/csv'] },
  'admin-export': { folder: 'Business Backups', mimeTypes: ['application/json', 'text/csv'] }
});

const FORBIDDEN_CONTENT_FLAGS = Object.freeze([
  'prescription', 'diagnosis', 'clinical', 'patient_record',
  'password', 'secret', 'api_key', 'token', 'private_key',
  'biometric', 'facial_landmark', 'face_scan'
]);

function folderForExportKind(kind) {
  const entry = ALLOWED_EXPORT_KINDS[kind];
  return entry ? entry.folder : null;
}

function validateDriveExport({ kind, fileName, mimeType, contentFlags = [] }) {
  if (!ALLOWED_EXPORT_KINDS[kind]) {
    return { ok: false, error: `Export kind '${kind}' is not allowlisted for Drive. Allowed: ${Object.keys(ALLOWED_EXPORT_KINDS).join(', ')}.` };
  }
  const entry = ALLOWED_EXPORT_KINDS[kind];
  if (!entry.mimeTypes.includes(mimeType)) {
    return { ok: false, error: `MIME type '${mimeType}' is not allowed for '${kind}'. Allowed: ${entry.mimeTypes.join(', ')}.` };
  }
  if (!fileName || typeof fileName !== 'string' || fileName.includes('/') || fileName.includes('\\') || fileName.startsWith('.')) {
    return { ok: false, error: 'File name must be a plain file name (no paths, no hidden files).' };
  }
  const flagged = (contentFlags || []).filter((flag) => FORBIDDEN_CONTENT_FLAGS.includes(String(flag).toLowerCase()));
  if (flagged.length > 0) {
    return { ok: false, error: `Refused: content is flagged as forbidden for Drive (${flagged.join(', ')}). Drive is not a clinical or secrets store.` };
  }
  return { ok: true, folder: entry.folder };
}

function buildDriveFileMetadata({ kind, fileName, mimeType, parentFolderId = null }) {
  const check = validateDriveExport({ kind, fileName, mimeType });
  if (!check.ok) throw new Error(check.error);
  return {
    name: fileName,
    mimeType,
    // Private by default: no writers/readers are set here. Sharing is a
    // separate, explicit, audited admin act — never a default.
    parents: parentFolderId ? [parentFolderId] : [],
    appProperties: { spexlens_export_kind: kind, spexlens_folder: check.folder },
    visibility: 'private'
  };
}

module.exports = {
  DRIVE_FOLDER_STRUCTURE,
  ALLOWED_EXPORT_KINDS,
  FORBIDDEN_CONTENT_FLAGS,
  folderForExportKind,
  validateDriveExport,
  buildDriveFileMetadata
};
