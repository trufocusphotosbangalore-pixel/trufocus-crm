/**
 * TRUFOCUS STUDIO ERP — PHASE 4 CONFLICT & DIVERGENCE DETECTOR
 * Module: server/shadow/divergenceDetector.js
 * 
 * Compares incoming legacy changes against current PostgreSQL shadow data.
 * Identifies discrepancies in Work Orders, Customers, Invoices, and Payments.
 * 
 * STRICT INVARIANT:
 * Zero bidirectional synchronization. Never overwrites either side automatically.
 */

import crypto from 'crypto';
import stagingDb from '../staging/stagingDatabase.js';

export const DIVERGENCE_SEVERITIES = {
  CRITICAL: 'CRITICAL',
  WARNING: 'WARNING',
  INFO: 'INFO'
};

export class DivergenceDetector {
  constructor(db = stagingDb) {
    this.db = db;
    this.ensureTableExists();
  }

  ensureTableExists() {
    if (!this.db.tables.shadow_divergence_records) {
      this.db.tables.shadow_divergence_records = [];
    }
  }

  /**
   * Compares a legacy customer candidate against PostgreSQL staged customer
   */
  compareCustomer(legacyCustomer, stagedCustomer) {
    const diffs = [];

    if (!stagedCustomer) {
      return {
        hasDivergence: true,
        divergenceType: 'CUSTOMER_NOT_FOUND_IN_SHADOW',
        severity: DIVERGENCE_SEVERITIES.CRITICAL,
        message: `Customer ${legacyCustomer.name || legacyCustomer.id} exists in legacy but not in shadow database`,
        differences: [{ field: 'existence', legacyValue: 'EXISTS', shadowValue: 'MISSING' }]
      };
    }

    // Name comparison (normalized)
    const legName = (legacyCustomer.name || legacyCustomer.customer_name || '').trim().toLowerCase();
    const stgName = (stagedCustomer.full_name || '').trim().toLowerCase();
    if (legName && stgName && legName !== stgName) {
      diffs.push({
        field: 'full_name',
        legacyValue: legacyCustomer.name || legacyCustomer.customer_name,
        shadowValue: stagedCustomer.full_name
      });
    }

    // Phone comparison (handles Maseeha approved dual-phone mapping)
    const legPhone = (legacyCustomer.mobile || legacyCustomer.phone || '').replace(/\D/g, '').slice(-10);
    const stgPrimary = (stagedCustomer.primary_phone || '').replace(/\D/g, '').slice(-10);
    const stgAlternate = (stagedCustomer.alternate_phone || '').replace(/\D/g, '').slice(-10);

    const matchesKnownPhone = (legPhone === stgPrimary || legPhone === stgAlternate);

    if (legPhone && !matchesKnownPhone) {
      diffs.push({
        field: 'phone',
        legacyValue: legPhone,
        shadowValue: `${stgPrimary} / ${stgAlternate || 'none'}`
      });
    }

    // Email comparison
    const legEmail = (legacyCustomer.email || '').trim().toLowerCase();
    const stgEmail = (stagedCustomer.email || '').trim().toLowerCase();
    if (legEmail && stgEmail && legEmail !== stgEmail) {
      diffs.push({
        field: 'email',
        legacyValue: legEmail,
        shadowValue: stgEmail
      });
    }

    if (diffs.length > 0) {
      return {
        hasDivergence: true,
        divergenceType: 'CUSTOMER_ATTRIBUTE_DIVERGENCE',
        severity: diffs.some(d => d.field === 'phone') ? DIVERGENCE_SEVERITIES.WARNING : DIVERGENCE_SEVERITIES.INFO,
        differences: diffs
      };
    }

    return { hasDivergence: false, differences: [] };
  }

  /**
   * Compares a legacy work order against PostgreSQL staged work order
   */
  compareWorkOrder(legacyOrder, stagedOrder) {
    const diffs = [];

    if (!stagedOrder) {
      return {
        hasDivergence: true,
        divergenceType: 'WORK_ORDER_NOT_FOUND_IN_SHADOW',
        severity: DIVERGENCE_SEVERITIES.CRITICAL,
        message: `Work Order ${legacyOrder.work_order_number || legacyOrder.id} exists in legacy but not in shadow database`,
        differences: [{ field: 'existence', legacyValue: 'EXISTS', shadowValue: 'MISSING' }]
      };
    }

    // Status check
    const legStatus = String(legacyOrder.status || '').toLowerCase();
    const stgStatus = String(stagedOrder.status || '').toLowerCase();
    if (legStatus && stgStatus && legStatus !== stgStatus) {
      diffs.push({
        field: 'status',
        legacyValue: legStatus,
        shadowValue: stgStatus
      });
    }

    // Financial calculations check
    const legPayment = legacyOrder.payment || {};
    const legNet = parseFloat(legPayment.net_amount || legacyOrder.net_amount || 0);
    const stgNet = parseFloat(stagedOrder.net_amount || 0);
    if (Math.abs(legNet - stgNet) > 0.01) {
      diffs.push({
        field: 'net_amount',
        legacyValue: legNet.toFixed(2),
        shadowValue: stgNet.toFixed(2),
        delta: (legNet - stgNet).toFixed(2)
      });
    }

    const legRecd = parseFloat(legPayment.amount_received || legacyOrder.advance_paid || 0);
    const stgRecd = parseFloat(stagedOrder.advance_paid || 0);
    if (Math.abs(legRecd - stgRecd) > 0.01) {
      diffs.push({
        field: 'advance_paid',
        legacyValue: legRecd.toFixed(2),
        shadowValue: stgRecd.toFixed(2),
        delta: (legRecd - stgRecd).toFixed(2)
      });
    }

    const legBal = parseFloat(legPayment.balance_amount || legacyOrder.balance_due || 0);
    const stgBal = parseFloat(stagedOrder.balance_due || 0);
    if (Math.abs(legBal - stgBal) > 0.01) {
      diffs.push({
        field: 'balance_due',
        legacyValue: legBal.toFixed(2),
        shadowValue: stgBal.toFixed(2),
        delta: (legBal - stgBal).toFixed(2)
      });
    }

    if (diffs.length > 0) {
      const hasFinancialDiff = diffs.some(d => ['net_amount', 'advance_paid', 'balance_due'].includes(d.field));
      return {
        hasDivergence: true,
        divergenceType: hasFinancialDiff ? 'WORK_ORDER_FINANCIAL_DIVERGENCE' : 'WORK_ORDER_STATUS_DIVERGENCE',
        severity: hasFinancialDiff ? DIVERGENCE_SEVERITIES.CRITICAL : DIVERGENCE_SEVERITIES.WARNING,
        differences: diffs
      };
    }

    return { hasDivergence: false, differences: [] };
  }

  /**
   * Compares a legacy payment against PostgreSQL staged payment
   */
  comparePayment(legacyPayment, stagedPayment) {
    const diffs = [];

    if (!stagedPayment) {
      return {
        hasDivergence: true,
        divergenceType: 'PAYMENT_NOT_FOUND_IN_SHADOW',
        severity: DIVERGENCE_SEVERITIES.CRITICAL,
        message: `Payment ${legacyPayment.id} exists in legacy but not in shadow database`,
        differences: [{ field: 'existence', legacyValue: 'EXISTS', shadowValue: 'MISSING' }]
      };
    }

    const legAmt = parseFloat(legacyPayment.amount || 0);
    const stgAmt = parseFloat(stagedPayment.amount || 0);
    if (Math.abs(legAmt - stgAmt) > 0.01) {
      diffs.push({
        field: 'amount',
        legacyValue: legAmt.toFixed(2),
        shadowValue: stgAmt.toFixed(2),
        delta: (legAmt - stgAmt).toFixed(2)
      });
    }

    const legMode = String(legacyPayment.payment_mode || '').trim().toLowerCase();
    const stgMode = String(stagedPayment.payment_mode || '').trim().toLowerCase();
    if (legMode && stgMode && legMode !== stgMode) {
      diffs.push({
        field: 'payment_mode',
        legacyValue: legMode,
        shadowValue: stgMode
      });
    }

    if (diffs.length > 0) {
      return {
        hasDivergence: true,
        divergenceType: 'PAYMENT_DATA_DIVERGENCE',
        severity: diffs.some(d => d.field === 'amount') ? DIVERGENCE_SEVERITIES.CRITICAL : DIVERGENCE_SEVERITIES.WARNING,
        differences: diffs
      };
    }

    return { hasDivergence: false, differences: [] };
  }

  /**
   * Records a detected divergence into the audit log
   */
  recordDivergence({
    changeId = null,
    tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001',
    entityType,
    entityId,
    divergenceType,
    severity = DIVERGENCE_SEVERITIES.WARNING,
    differences = [],
    message = ''
  }) {
    this.ensureTableExists();

    const divergenceId = `div-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const record = {
      divergence_id: divergenceId,
      change_id: changeId,
      tenant_id: tenantId,
      entity_type: entityType,
      entity_id: entityId,
      divergence_type: divergenceType,
      severity,
      differences,
      message: message || `${entityType} ${entityId} exhibits ${divergenceType}`,
      resolution_status: 'OPEN',
      detected_at: new Date().toISOString()
    };

    this.db.tables.shadow_divergence_records.push(record);
    return record;
  }

  getDivergences({ tenantId = null, severity = null, status = 'OPEN' } = {}) {
    this.ensureTableExists();
    let records = this.db.tables.shadow_divergence_records;

    if (tenantId) records = records.filter(r => r.tenant_id === tenantId);
    if (severity) records = records.filter(r => r.severity === severity);
    if (status) records = records.filter(r => r.resolution_status === status);

    return records;
  }
}

export const divergenceDetector = new DivergenceDetector();
export default divergenceDetector;
