/**
 * TRUFOCUS STUDIO ERP — PHASE 3A IMMUTABLE SNAPSHOT MANAGER
 * 
 * Manages extraction snapshots with deterministic canonical JSON serialization
 * and SHA-256 checksum integrity verification.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export class SnapshotIntegrityError extends Error {
  constructor(message, expectedHash, actualHash) {
    super(`[SNAPSHOT_INTEGRITY_VIOLATION] ${message} (Expected: ${expectedHash}, Actual: ${actualHash})`);
    this.name = 'SnapshotIntegrityError';
    this.code = 'SNAPSHOT_INTEGRITY_MISMATCH';
    this.expectedHash = expectedHash;
    this.actualHash = actualHash;
  }
}

/**
 * Deterministically sorts object keys deeply to guarantee identical canonical JSON strings.
 */
export function canonicalizeJson(obj) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(canonicalizeJson);
  }
  const sortedKeys = Object.keys(obj).sort();
  const sortedObj = {};
  for (const key of sortedKeys) {
    sortedObj[key] = canonicalizeJson(obj[key]);
  }
  return sortedObj;
}

/**
 * Computes deterministic SHA-256 hash of any JS object or string.
 */
export function computeSha256(data) {
  const content = typeof data === 'string' ? data : JSON.stringify(canonicalizeJson(data));
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Creates an immutable snapshot from raw legacy collection records.
 */
export function createSnapshot({
  snapshotId = `snap-legacy-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  source = 'legacy_firestore_logical_export',
  collections = {},
  outputDir = path.resolve(process.cwd(), 'data/snapshots'),
  fileName = 'legacy_snapshot_20261003.json'
} = {}) {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const normalizedCollections = {};
  const collectionStats = {};
  let totalRecordCount = 0;

  for (const [colName, records] of Object.entries(collections)) {
    const canonicalRecords = canonicalizeJson(records || []);
    normalizedCollections[colName] = canonicalRecords;
    const count = Array.isArray(canonicalRecords) ? canonicalRecords.length : 1;
    totalRecordCount += count;
    collectionStats[colName] = {
      record_count: count,
      sha256: computeSha256(canonicalRecords)
    };
  }

  const payload = {
    collections: normalizedCollections
  };

  const canonicalPayloadString = JSON.stringify(canonicalizeJson(payload), null, 2);
  const fullSha256 = crypto.createHash('sha256').update(canonicalPayloadString, 'utf8').digest('hex');
  const byteCount = Buffer.byteLength(canonicalPayloadString, 'utf8');

  const snapshotDocument = {
    snapshot_id: snapshotId,
    source,
    created_at: new Date().toISOString(),
    sha256: fullSha256,
    byte_count: byteCount,
    total_record_count: totalRecordCount,
    collection_stats: collectionStats,
    payload: canonicalizeJson(payload)
  };

  const finalString = JSON.stringify(snapshotDocument, null, 2);
  const targetFilePath = path.join(outputDir, fileName);
  fs.writeFileSync(targetFilePath, finalString, 'utf8');

  // Update manifest file
  const manifestPath = path.join(outputDir, 'manifest.json');
  let manifest = { snapshots: [] };
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      manifest = { snapshots: [] };
    }
  }

  // Replace or prepend snapshot entry
  manifest.snapshots = manifest.snapshots.filter(s => s.snapshot_id !== snapshotId);
  manifest.snapshots.unshift({
    snapshot_id: snapshotId,
    file_name: fileName,
    source,
    created_at: snapshotDocument.created_at,
    sha256: fullSha256,
    byte_count: byteCount,
    total_record_count: totalRecordCount,
    collection_stats: collectionStats
  });
  manifest.last_updated = new Date().toISOString();

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  return {
    filePath: targetFilePath,
    metadata: {
      snapshot_id: snapshotId,
      source,
      created_at: snapshotDocument.created_at,
      sha256: fullSha256,
      byte_count: byteCount,
      total_record_count: totalRecordCount,
      collection_stats: collectionStats
    }
  };
}

/**
 * Loads an existing snapshot and verifies SHA-256 integrity.
 */
export function loadSnapshot(snapshotPath) {
  if (!fs.existsSync(snapshotPath)) {
    throw new Error(`Snapshot file not found: ${snapshotPath}`);
  }

  const rawContent = fs.readFileSync(snapshotPath, 'utf8');
  const parsed = JSON.parse(rawContent);

  const expectedSha = parsed.sha256;
  const canonicalPayloadString = JSON.stringify(canonicalizeJson(parsed.payload), null, 2);
  const computedSha = crypto.createHash('sha256').update(canonicalPayloadString, 'utf8').digest('hex');

  if (expectedSha !== computedSha) {
    throw new SnapshotIntegrityError('Snapshot payload checksum verification failed. The file may have been modified or corrupted.', expectedSha, computedSha);
  }

  return parsed;
}

/**
 * Ingests collections from logical backup export folder into a standard snapshot.
 */
export function ingestFromLogicalExport(
  backupDir = path.resolve(process.cwd(), 'supabase/backups/2026-08-06/logical'),
  outputDir = path.resolve(process.cwd(), 'data/snapshots'),
  fileName = 'legacy_snapshot_20261003.json'
) {
  const collectionNames = [
    'work_orders',
    'finance_payments',
    'team_members',
    'customer_portals',
    'business_profile',
    'enquiries',
    'client_requests',
    'post_production',
    'settings',
    'data_storage'
  ];

  const collections = {};

  for (const name of collectionNames) {
    const filePath = path.join(backupDir, `${name}.json`);
    if (fs.existsSync(filePath)) {
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        collections[name] = JSON.parse(content);
      } catch (err) {
        collections[name] = [];
      }
    } else {
      collections[name] = [];
    }
  }

  return createSnapshot({
    snapshotId: 'snap-20261003-legacy-core',
    source: 'legacy_firestore_logical_export_2026-08-06',
    collections,
    outputDir,
    fileName
  });
}
