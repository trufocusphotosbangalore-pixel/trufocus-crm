/**
 * TRUFOCUS STUDIO ERP — PHASE 4 APPEND-ONLY SHADOW CHANGE LEDGER
 * Module: server/shadow/changeLedger.js
 * 
 * Records every detected legacy change in an append-only audit trail.
 * Status lifecycle:
 * DETECTED -> VALIDATED -> MATCHED | DIFFERENT | UNMAPPED | REQUIRES_REVIEW | IGNORED
 * 
 * STRICT INVARIANT:
 * Never silently discards a detected change. Never mutates legacy data.
 */

import crypto from 'crypto';
import stagingDb from '../staging/stagingDatabase.js';

export const CHANGE_STATUSES = {
  DETECTED: 'DETECTED',
  VALIDATED: 'VALIDATED',
  MATCHED: 'MATCHED',
  DIFFERENT: 'DIFFERENT',
  UNMAPPED: 'UNMAPPED',
  REQUIRES_REVIEW: 'REQUIRES_REVIEW',
  IGNORED: 'IGNORED'
};

export class ShadowChangeLedger {
  constructor(db = stagingDb) {
    this.db = db;
    this.ensureTableExists();
  }

  ensureTableExists() {
    if (!this.db.tables.shadow_change_ledger) {
      this.db.tables.shadow_change_ledger = [];
    }
  }

  /**
   * Appends a newly detected change into the ledger
   */
  recordChange({
    tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001',
    source = 'legacy_firestore_read_stream',
    sourceRecordId,
    entityType,
    operationType = 'UPDATE',
    rawPayload = {},
    sourceVersion = null,
    status = CHANGE_STATUSES.DETECTED,
    divergenceDetails = null
  }) {
    this.ensureTableExists();

    if (!sourceRecordId || !entityType) {
      throw new Error('ShadowChangeLedger requires sourceRecordId and entityType');
    }

    const payloadString = JSON.stringify(rawPayload);
    const payloadChecksum = crypto.createHash('sha256').update(payloadString, 'utf8').digest('hex');
    const changeId = `chg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const entry = {
      change_id: changeId,
      tenant_id: tenantId,
      source,
      source_record_id: sourceRecordId,
      entity_type: entityType,
      operation_type: operationType,
      detected_at: new Date().toISOString(),
      source_version: sourceVersion || new Date().toISOString(),
      payload_checksum: payloadChecksum,
      raw_payload: rawPayload,
      processing_status: status,
      divergence_details: divergenceDetails,
      created_at: new Date().toISOString()
    };

    this.db.tables.shadow_change_ledger.push(entry);
    return entry;
  }

  /**
   * Updates the processing status of an existing change
   */
  updateStatus(changeId, newStatus, divergenceDetails = null) {
    this.ensureTableExists();
    const entry = this.db.tables.shadow_change_ledger.find(e => e.change_id === changeId);
    if (!entry) {
      throw new Error(`Change entry ${changeId} not found in shadow ledger`);
    }

    if (!Object.values(CHANGE_STATUSES).includes(newStatus)) {
      throw new Error(`Invalid change status: ${newStatus}`);
    }

    entry.processing_status = newStatus;
    if (divergenceDetails) {
      entry.divergence_details = divergenceDetails;
    }
    entry.updated_at = new Date().toISOString();
    return entry;
  }

  /**
   * Retrieves a single change by change_id
   */
  getChange(changeId) {
    this.ensureTableExists();
    return this.db.tables.shadow_change_ledger.find(e => e.change_id === changeId) || null;
  }

  /**
   * Queries change records with optional status and entity filtering
   */
  getChanges({ tenantId = null, status = null, entityType = null, limit = 100 } = {}) {
    this.ensureTableExists();
    let records = this.db.tables.shadow_change_ledger;

    if (tenantId) {
      records = records.filter(r => r.tenant_id === tenantId);
    }
    if (status) {
      records = records.filter(r => r.processing_status === status);
    }
    if (entityType) {
      records = records.filter(r => r.entity_type === entityType);
    }

    return records.slice(-limit).reverse();
  }

  getMetrics(tenantId = null) {
    this.ensureTableExists();
    const records = tenantId 
      ? this.db.tables.shadow_change_ledger.filter(r => r.tenant_id === tenantId)
      : this.db.tables.shadow_change_ledger;

    const metrics = {
      total_detected: records.length,
      by_status: {
        DETECTED: 0,
        VALIDATED: 0,
        MATCHED: 0,
        DIFFERENT: 0,
        UNMAPPED: 0,
        REQUIRES_REVIEW: 0,
        IGNORED: 0
      },
      by_entity: {}
    };

    for (const r of records) {
      metrics.by_status[r.processing_status] = (metrics.by_status[r.processing_status] || 0) + 1;
      metrics.by_entity[r.entity_type] = (metrics.by_entity[r.entity_type] || 0) + 1;
    }

    return metrics;
  }
}

export const changeLedger = new ShadowChangeLedger();
export default changeLedger;
