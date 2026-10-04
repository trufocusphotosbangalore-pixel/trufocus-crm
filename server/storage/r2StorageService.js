/**
 * TRUFOCUS STUDIO ERP — PHASE 5 PRODUCTION CLOUDFLARE R2 / S3 STORAGE SERVICE
 * Module: server/storage/r2StorageService.js
 * 
 * Production S3/R2 storage service supporting:
 * - Structured key prefixing: tenants/{tenant_id}/{category}/{year}/{filename}
 * - 11 Production categories:
 *   customers, work-orders, raw, edited, videos, albums, contracts, invoices, receipts, documents, avatars
 * - Presigned upload & download URLs with HMAC-SHA256 signatures & expirations
 * - MIME type validation & 100MB file size limit
 * - SHA-256 duplicate detection & content integrity validation
 * - Tenant isolation access controls & cross-tenant access rejection
 * - Per-tenant storage quotas & audit-logged object deletion policy
 * 
 * CRITICAL RULE:
 * Synthetic test files only. Does NOT upload legacy production documents to live R2.
 */

import crypto from 'crypto';
import stagingDb from '../staging/stagingDatabase.js';

export const STORAGE_CATEGORIES = {
  CUSTOMERS: 'customers',
  WORK_ORDERS: 'work-orders',
  RAW: 'raw',
  EDITED: 'edited',
  VIDEOS: 'videos',
  ALBUMS: 'albums',
  CONTRACTS: 'contracts',
  INVOICES: 'invoices',
  RECEIPTS: 'receipts',
  DOCUMENTS: 'documents',
  AVATARS: 'avatars',
  // Backward compatibility aliases
  ASSETS: 'customers',
  DELIVERABLES: 'edited'
};

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
  'video/mp4',
  'video/quicktime',
  'application/zip',
  'application/octet-stream',
  'text/plain',
  'application/json'
];

export const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB per file

export class R2StorageSecurityError extends Error {
  constructor(message, tenantId, key) {
    super(`[R2_SECURITY_VIOLATION] ${message} (Tenant: ${tenantId}, Key: ${key})`);
    this.name = 'R2StorageSecurityError';
    this.code = 'R2_STORAGE_SECURITY_VIOLATION';
    this.tenantId = tenantId;
    this.key = key;
  }
}

export class R2StorageValidationError extends Error {
  constructor(message, field, value) {
    super(`[R2_VALIDATION_ERROR] ${message} (${field}: ${value})`);
    this.name = 'R2StorageValidationError';
    this.code = 'R2_VALIDATION_ERROR';
    this.field = field;
    this.value = value;
  }
}

export class R2StorageService {
  constructor(db = stagingDb, secretKey = null) {
    this.db = db;
    this.secretKey = secretKey || crypto.randomBytes(32).toString('hex');
    this.storageBucket = new Map(); // key -> { buffer, metadata, sha256, contentType, deletedAt }
    this.hashIndex = new Map();     // `${tenantId}:${sha256}` -> key (for duplicate detection)
    this.tenantQuotas = new Map();  // tenantId -> quotaBytes (default 5 GB)
    this.DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
  }

  /**
   * Constructs standard tenant-isolated object key
   */
  buildObjectKey(tenantId, category, filename, year = new Date().getFullYear()) {
    if (!tenantId) throw new Error('Tenant ID required to build R2 key');
    const safeCat = Object.values(STORAGE_CATEGORIES).includes(category) ? category : STORAGE_CATEGORIES.DOCUMENTS;
    const sanitizedFilename = (filename || `file_${Date.now()}.bin`).replace(/[^a-zA-Z0-9._-]/g, '_');
    return `tenants/${tenantId}/${safeCat}/${year}/${sanitizedFilename}`;
  }

  /**
   * Validates that an object key strictly belongs to the requesting tenant
   */
  validateTenantAccess(tenantId, key) {
    if (!key || typeof key !== 'string') {
      throw new R2StorageSecurityError('Key is required and must be a string', tenantId, key);
    }
    const expectedPrefix = `tenants/${tenantId}/`;
    if (!key.startsWith(expectedPrefix)) {
      throw new R2StorageSecurityError('Cross-tenant file access blocked. Key does not belong to tenant.', tenantId, key);
    }
  }

  /**
   * Generates a presigned upload URL with expiry and signature
   */
  generatePresignedUploadUrl({
    tenantId,
    category = STORAGE_CATEGORIES.DOCUMENTS,
    filename,
    contentType = 'application/octet-stream',
    expiresInSec = 900
  }) {
    if (!ALLOWED_MIME_TYPES.includes(contentType)) {
      throw new R2StorageValidationError(`Disallowed MIME type: ${contentType}`, 'contentType', contentType);
    }

    const key = this.buildObjectKey(tenantId, category, filename);
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSec;

    const signaturePayload = `${tenantId}:${key}:${contentType}:${expiresAt}`;
    const signature = crypto.createHmac('sha256', this.secretKey).update(signaturePayload).digest('hex');

    return {
      uploadUrl: `https://storage.trufocus.photos/${key}?expires=${expiresAt}&sig=${signature}`,
      key,
      contentType,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
      maxSizeBytes: MAX_FILE_SIZE_BYTES,
      method: 'PUT'
    };
  }

  /**
   * Generates a presigned download URL with expiry and signature
   */
  generatePresignedDownloadUrl({
    tenantId,
    key,
    expiresInSec = 3600
  }) {
    this.validateTenantAccess(tenantId, key);

    const stored = this.storageBucket.get(key);
    if (stored && stored.deletedAt) {
      throw new Error(`Cannot generate download URL: object is deleted (${key})`);
    }

    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSec;
    const signaturePayload = `${tenantId}:${key}:download:${expiresAt}`;
    const signature = crypto.createHmac('sha256', this.secretKey).update(signaturePayload).digest('hex');

    return {
      downloadUrl: `https://storage.trufocus.photos/${key}?expires=${expiresAt}&sig=${signature}`,
      key,
      expiresAt: new Date(expiresAt * 1000).toISOString()
    };
  }

  /**
   * Uploads an object into staging bucket with validation, duplicate detection, and quotas
   */
  async uploadObject({
    tenantId,
    category = STORAGE_CATEGORIES.DOCUMENTS,
    filename = null,
    key = null,
    buffer,
    contentType = 'application/octet-stream',
    entityType = 'synthetic_test',
    entityId = 'test-file-01'
  }) {
    if (!Buffer.isBuffer(buffer)) {
      buffer = Buffer.from(buffer);
    }

    const byteSize = buffer.length;

    // 1. File Size Validation
    if (byteSize > MAX_FILE_SIZE_BYTES) {
      throw new R2StorageValidationError(`File exceeds maximum allowed size of ${MAX_FILE_SIZE_BYTES} bytes`, 'byteSize', byteSize);
    }

    // 2. MIME Validation
    if (!ALLOWED_MIME_TYPES.includes(contentType)) {
      throw new R2StorageValidationError(`Unsupported MIME type: ${contentType}`, 'contentType', contentType);
    }

    const finalKey = key || this.buildObjectKey(tenantId, category, filename);
    this.validateTenantAccess(tenantId, finalKey);

    // 3. Quota Enforcement
    const quota = this.getTenantQuotaUsage(tenantId);
    if (quota.bytesUsed + byteSize > quota.quotaLimitBytes) {
      throw new Error(`Storage quota exceeded for tenant ${tenantId}. Used: ${quota.bytesUsed}, Attempted: ${byteSize}, Quota: ${quota.quotaLimitBytes}`);
    }

    // 4. SHA-256 Hashing & Duplicate Detection
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const hashIndexKey = `${tenantId}:${sha256}`;
    const existingDuplicateKey = this.hashIndex.get(hashIndexKey);
    const isDuplicate = !!existingDuplicateKey && existingDuplicateKey !== finalKey;

    // 5. Store in staging bucket
    this.storageBucket.set(finalKey, {
      buffer,
      byteSize,
      sha256,
      contentType,
      uploadedAt: new Date().toISOString(),
      deletedAt: null
    });
    this.hashIndex.set(hashIndexKey, finalKey);

    // 6. Record metadata in staging database
    const fileRecord = {
      id: `file-${sha256.slice(0, 12)}`,
      tenant_id: tenantId,
      entity_type: entityType,
      entity_id: entityId,
      field_name: category,
      mime_type: contentType,
      byte_size: byteSize,
      sha256,
      target_r2_key: finalKey,
      status: 'staged',
      is_duplicate: isDuplicate,
      original_key: isDuplicate ? existingDuplicateKey : finalKey,
      created_at: new Date().toISOString()
    };

    if (this.db && this.db.tables && this.db.tables.file_storage_objects) {
      this.db.tables.file_storage_objects.push(fileRecord);
    }

    return {
      key: finalKey,
      sha256,
      byteSize,
      contentType,
      isDuplicate,
      duplicateOf: isDuplicate ? existingDuplicateKey : null,
      recordId: fileRecord.id
    };
  }

  /**
   * Retrieves an object with tenant boundary and SHA-256 integrity verification
   */
  async getObject(arg1, arg2) {
    let tenantId, key;
    if (typeof arg1 === 'object' && arg1 !== null) {
      tenantId = arg1.tenantId;
      key = arg1.key;
    } else {
      tenantId = arg1;
      key = arg2;
    }

    this.validateTenantAccess(tenantId, key);

    const stored = this.storageBucket.get(key);
    if (!stored || stored.deletedAt) {
      throw new Error(`Object not found in R2 storage: ${key}`);
    }

    // Verify SHA-256 integrity dynamically on read
    const verifySha256 = crypto.createHash('sha256').update(stored.buffer).digest('hex');
    if (verifySha256 !== stored.sha256) {
      throw new Error(`R2 Object integrity failure! Checksum mismatch for ${key}`);
    }

    return {
      buffer: stored.buffer,
      byteSize: stored.byteSize,
      sha256: stored.sha256,
      contentType: stored.contentType,
      uploadedAt: stored.uploadedAt
    };
  }

  /**
   * Deletes an object in accordance with deletion policy (soft-delete with audit flag)
   */
  async deleteObject({ tenantId, key, hardDelete = false }) {
    this.validateTenantAccess(tenantId, key);

    const stored = this.storageBucket.get(key);
    if (!stored) {
      return { success: false, message: 'Object not found' };
    }

    if (hardDelete) {
      this.storageBucket.delete(key);
      const hashKey = `${tenantId}:${stored.sha256}`;
      this.hashIndex.delete(hashKey);
    } else {
      stored.deletedAt = new Date().toISOString();
    }

    // Update metadata table
    if (this.db && this.db.tables && this.db.tables.file_storage_objects) {
      const rec = this.db.tables.file_storage_objects.find(r => r.target_r2_key === key);
      if (rec) {
        rec.status = hardDelete ? 'purged' : 'deleted';
        rec.deleted_at = new Date().toISOString();
      }
    }

    return { success: true, key, hardDelete };
  }

  /**
   * Calculates storage quota usage for a tenant
   */
  getTenantQuotaUsage(tenantId) {
    let bytesUsed = 0;
    let objectCount = 0;

    for (const [key, obj] of this.storageBucket.entries()) {
      if (key.startsWith(`tenants/${tenantId}/`) && !obj.deletedAt) {
        bytesUsed += obj.byteSize;
        objectCount++;
      }
    }

    const quotaLimitBytes = this.tenantQuotas.get(tenantId) || this.DEFAULT_QUOTA_BYTES;
    const usagePercent = parseFloat(((bytesUsed / quotaLimitBytes) * 100).toFixed(2));

    return {
      tenantId,
      bytesUsed,
      objectCount,
      quotaLimitBytes,
      usagePercent,
      availableBytes: Math.max(0, quotaLimitBytes - bytesUsed)
    };
  }
}

export const r2Service = new R2StorageService();
export default r2Service;
