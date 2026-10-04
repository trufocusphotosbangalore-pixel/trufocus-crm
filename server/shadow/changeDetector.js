/**
 * TRUFOCUS STUDIO ERP — PHASE 4 READ-ONLY CHANGE DETECTOR
 * Module: server/shadow/changeDetector.js
 * 
 * Captures legacy data changes from Firestore read streams or differential snapshots.
 * Evaluates changes against PostgreSQL shadow state without mutating legacy systems.
 * 
 * STRICT INVARIANT:
 * Zero writes to legacy systems. Zero writes from PostgreSQL to Firestore.
 */

import changeLedger, { CHANGE_STATUSES } from './changeLedger.js';
import divergenceDetector from './divergenceDetector.js';
import stagingDb from '../staging/stagingDatabase.js';
import { guardMetrics } from '../etl/legacyGuard.js';

export class ChangeDetector {
  constructor(db = stagingDb, ledger = changeLedger, detector = divergenceDetector) {
    this.db = db;
    this.ledger = ledger;
    this.detector = detector;
    this.metrics = {
      changes_processed: 0,
      matched: 0,
      divergences_detected: 0,
      financial_discrepancies: 0,
      reviews_required: 0
    };
  }

  /**
   * Processes a legacy change event (e.g. from Firestore read stream or differential poll)
   */
  async processLegacyChangeEvent({
    source = 'legacy_firestore_read_stream',
    entityType,
    operationType = 'UPDATE',
    legacyRecord,
    tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001'
  }) {
    this.metrics.changes_processed++;

    const sourceRecordId = legacyRecord.id || legacyRecord.work_order_id || legacyRecord.customer_id;
    if (!sourceRecordId) {
      throw new Error('Legacy record missing unique identifier for change detection');
    }

    // 1. Record change in append-only shadow ledger as DETECTED
    const ledgerEntry = this.ledger.recordChange({
      tenantId,
      source,
      sourceRecordId,
      entityType,
      operationType,
      rawPayload: legacyRecord,
      status: CHANGE_STATUSES.DETECTED
    });

    let divergenceResult = { hasDivergence: false };

    // 2. Perform entity-specific comparison against PostgreSQL shadow state
    if (entityType === 'work_order') {
      const stagedOrder = this.db.findOne('work_orders', w => w.legacy_id === sourceRecordId || w.id === sourceRecordId);
      divergenceResult = this.detector.compareWorkOrder(legacyRecord, stagedOrder);
    } else if (entityType === 'customer') {
      const stagedCustomer = this.db.findOne('customers', c => 
        c.source_references?.some(ref => ref.source_id === sourceRecordId) || 
        c.id === sourceRecordId || 
        c.primary_phone === legacyRecord.mobile ||
        c.alternate_phone === legacyRecord.mobile
      );
      divergenceResult = this.detector.compareCustomer(legacyRecord, stagedCustomer);
    } else if (entityType === 'payment') {
      const stagedPayment = this.db.findOne('payments', p => p.id === sourceRecordId || p.transaction_ref === legacyRecord.transaction_ref);
      divergenceResult = this.detector.comparePayment(legacyRecord, stagedPayment);
    }

    // 3. Update change ledger status & record divergence if applicable
    if (divergenceResult.hasDivergence) {
      this.metrics.divergences_detected++;
      const isFinancial = divergenceResult.divergenceType.includes('FINANCIAL') || divergenceResult.divergenceType.includes('PAYMENT');
      if (isFinancial) {
        this.metrics.financial_discrepancies++;
      }

      const finalStatus = isFinancial ? CHANGE_STATUSES.REQUIRES_REVIEW : CHANGE_STATUSES.DIFFERENT;
      if (finalStatus === CHANGE_STATUSES.REQUIRES_REVIEW) {
        this.metrics.reviews_required++;
      }

      const divergenceRecord = this.detector.recordDivergence({
        changeId: ledgerEntry.change_id,
        tenantId,
        entityType,
        entityId: sourceRecordId,
        divergenceType: divergenceResult.divergenceType,
        severity: divergenceResult.severity,
        differences: divergenceResult.differences,
        message: divergenceResult.message
      });

      this.ledger.updateStatus(ledgerEntry.change_id, finalStatus, divergenceRecord);

      return {
        change_id: ledgerEntry.change_id,
        status: finalStatus,
        divergence: divergenceRecord
      };
    }

    // If perfectly matched
    this.metrics.matched++;
    this.ledger.updateStatus(ledgerEntry.change_id, CHANGE_STATUSES.MATCHED);

    return {
      change_id: ledgerEntry.change_id,
      status: CHANGE_STATUSES.MATCHED,
      divergence: null
    };
  }

  getMetrics() {
    return {
      ...this.metrics,
      guard_violations: guardMetrics.getMetrics().writeOperationsBlocked
    };
  }
}

export const changeDetector = new ChangeDetector();
export default changeDetector;
