/**
 * TRUFOCUS STUDIO ERP — PHASE 3A FINANCIAL RECONCILER & CANONICAL CHECKSUM
 * 
 * Reconciles financial data across work order payments, embedded ledgers, and
 * standalone finance_payments receipts. Validates mathematical invariants and produces
 * a tamper-evident canonical SHA-256 financial checksum.
 * 
 * STRICT RULE: Financial discrepancies are NEVER silently corrected.
 */

import crypto from 'crypto';
import { canonicalizeJson } from './snapshotManager.js';

export function reconcileFinances({
  workOrders = [],
  standalonePayments = [],
  tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001'
} = {}) {
  const anomalies = [];
  const canonicalFinancialRecords = [];

  let portfolioTotalInvoiced = 0;
  let portfolioTotalLedgerReceived = 0;
  let portfolioTotalReportedReceived = 0;
  let portfolioTotalReportedBalance = 0;
  let portfolioTotalCalculatedBalance = 0;

  let totalLedgerEntriesCount = 0;
  let matchedStandalonePayments = 0;
  let unmatchedStandalonePayments = 0;

  // Index standalone payments by work_order_id or payment id
  const standaloneByWoId = new Map();
  for (const sp of standalonePayments) {
    const woId = sp.work_order_id;
    if (woId) {
      if (!standaloneByWoId.has(woId)) {
        standaloneByWoId.set(woId, []);
      }
      standaloneByWoId.get(woId).push(sp);
    }
  }

  for (const wo of workOrders) {
    const woId = wo.id || wo.legacy_id;
    const woNum = wo.work_order_number || woId;
    const payment = wo.payment || {};

    const packageAmount = parseFloat(payment.package_amount || wo.package_amount || 0);
    const discountAmount = parseFloat(payment.discount_amount || wo.discount_amount || 0);
    const gstAmount = parseFloat(payment.gst_amount || wo.gst_amount || 0);
    const reportedNetAmount = parseFloat(payment.net_amount || wo.net_amount || 0);
    const reportedReceived = parseFloat(payment.amount_received || wo.advance_paid || 0);
    const reportedBalance = parseFloat(payment.balance_amount || wo.balance_due || 0);

    // 1. Invariant 1: Calculated Net = Package - Discount + GST
    const calculatedNetAmount = packageAmount - discountAmount + gstAmount;
    const netDiscrepancy = Math.abs(reportedNetAmount - calculatedNetAmount);
    if (netDiscrepancy > 0.01) {
      anomalies.push({
        type: 'FINANCIAL_NET_MISMATCH',
        severity: 'WARNING',
        work_order_id: woId,
        work_order_number: woNum,
        message: `Reported net amount (${reportedNetAmount.toFixed(2)}) diverges from package - discount + gst (${calculatedNetAmount.toFixed(2)}) by ${netDiscrepancy.toFixed(2)}`,
        reported_value: reportedNetAmount.toFixed(2),
        calculated_value: calculatedNetAmount.toFixed(2),
        delta: (reportedNetAmount - calculatedNetAmount).toFixed(2)
      });
    }

    // 2. Sum Ledger Entries
    const rawLedger = Array.isArray(payment.ledger) ? payment.ledger : [];
    let ledgerSum = 0;
    const ledgerCanonical = [];

    for (let lIdx = 0; lIdx < rawLedger.length; lIdx++) {
      const entry = rawLedger[lIdx];
      const entryAmt = parseFloat(entry.amount || 0);
      ledgerSum += entryAmt;
      totalLedgerEntriesCount++;

      ledgerCanonical.push({
        id: entry.id || `ledger-${woId}-${lIdx}`,
        amount: entryAmt.toFixed(2),
        payment_date: entry.payment_date || null,
        payment_mode: entry.payment_mode || 'unknown',
        transaction_ref: entry.transaction_ref || '',
        received_by: entry.received_by || ''
      });
    }

    // 3. Invariant 2: Ledger Sum vs Reported Received
    const ledgerDiscrepancy = Math.abs(reportedReceived - ledgerSum);
    if (ledgerDiscrepancy > 0.01) {
      anomalies.push({
        type: 'FINANCIAL_LEDGER_RECEIPT_MISMATCH',
        severity: 'CRITICAL',
        work_order_id: woId,
        work_order_number: woNum,
        message: `Sum of ledger items (${ledgerSum.toFixed(2)}) does not match reported amount_received (${reportedReceived.toFixed(2)}) by ${ledgerDiscrepancy.toFixed(2)}`,
        reported_value: reportedReceived.toFixed(2),
        calculated_value: ledgerSum.toFixed(2),
        delta: (reportedReceived - ledgerSum).toFixed(2)
      });
    }

    // 4. Invariant 3: Net Amount - Received = Balance
    const calculatedBalance = reportedNetAmount - ledgerSum;
    const balanceDiscrepancy = Math.abs(reportedBalance - calculatedBalance);
    if (balanceDiscrepancy > 0.01) {
      anomalies.push({
        type: 'FINANCIAL_BALANCE_MISMATCH',
        severity: 'CRITICAL',
        work_order_id: woId,
        work_order_number: woNum,
        message: `Reported balance (${reportedBalance.toFixed(2)}) diverges from net - ledger received (${calculatedBalance.toFixed(2)}) by ${balanceDiscrepancy.toFixed(2)}`,
        reported_value: reportedBalance.toFixed(2),
        calculated_value: calculatedBalance.toFixed(2),
        delta: (reportedBalance - calculatedBalance).toFixed(2)
      });
    }

    // 5. Standalone Payments Matching
    if (standaloneByWoId.has(woId)) {
      const relatedStandalone = standaloneByWoId.get(woId);
      for (const sp of relatedStandalone) {
        const spAmt = parseFloat(sp.amount || 0);
        // Find matching ledger entry
        const match = rawLedger.find(le => Math.abs(parseFloat(le.amount || 0) - spAmt) < 0.01);
        if (match) {
          matchedStandalonePayments++;
        } else {
          unmatchedStandalonePayments++;
          anomalies.push({
            type: 'FINANCIAL_STANDALONE_PAYMENT_UNMATCHED',
            severity: 'WARNING',
            work_order_id: woId,
            work_order_number: woNum,
            message: `Standalone payment ${sp.id} (Amount: ${spAmt.toFixed(2)}) has no matching ledger entry in work order ${woNum}`,
            reported_value: spAmt.toFixed(2),
            calculated_value: '0.00',
            delta: spAmt.toFixed(2)
          });
        }
      }
    }

    // Accumulate portfolio totals
    portfolioTotalInvoiced += reportedNetAmount;
    portfolioTotalLedgerReceived += ledgerSum;
    portfolioTotalReportedReceived += reportedReceived;
    portfolioTotalReportedBalance += reportedBalance;
    portfolioTotalCalculatedBalance += calculatedBalance;

    // Canonical item for deterministic hashing
    canonicalFinancialRecords.push({
      work_order_id: woId,
      work_order_number: woNum,
      package_amount: packageAmount.toFixed(2),
      discount_amount: discountAmount.toFixed(2),
      gst_amount: gstAmount.toFixed(2),
      net_amount: reportedNetAmount.toFixed(2),
      amount_received: reportedReceived.toFixed(2),
      balance_amount: reportedBalance.toFixed(2),
      calculated_balance: calculatedBalance.toFixed(2),
      ledger_entries_count: rawLedger.length,
      ledger: ledgerCanonical.sort((a, b) => (a.id || '').localeCompare(b.id || ''))
    });
  }

  // Check any orphaned standalone payments (pointing to non-existent work orders)
  for (const [woId, spList] of standaloneByWoId.entries()) {
    const woExists = workOrders.some(w => (w.id === woId || w.legacy_id === woId));
    if (!woExists) {
      for (const sp of spList) {
        unmatchedStandalonePayments++;
        anomalies.push({
          type: 'FINANCIAL_STANDALONE_ORPHAN_PAYMENT',
          severity: 'CRITICAL',
          work_order_id: woId,
          work_order_number: 'UNKNOWN',
          message: `Standalone payment ${sp.id} references non-existent work order ${woId}`,
          reported_value: parseFloat(sp.amount || 0).toFixed(2),
          calculated_value: '0.00',
          delta: parseFloat(sp.amount || 0).toFixed(2)
        });
      }
    }
  }

  // Portfolio-level invariant check: Invoiced - Received = Balance
  const portfolioGrandFormulaDelta = portfolioTotalInvoiced - portfolioTotalLedgerReceived - portfolioTotalReportedBalance;
  const portfolioReconciles = Math.abs(portfolioGrandFormulaDelta) < 0.01;

  if (!portfolioReconciles) {
    anomalies.push({
      type: 'PORTFOLIO_GRAND_TOTAL_MISMATCH',
      severity: 'CRITICAL',
      work_order_id: 'ALL_PORTFOLIO',
      work_order_number: 'PORTFOLIO',
      message: `Portfolio sum(Net) [${portfolioTotalInvoiced.toFixed(2)}] - sum(Ledger) [${portfolioTotalLedgerReceived.toFixed(2)}] differs from sum(Reported Balance) [${portfolioTotalReportedBalance.toFixed(2)}] by ${portfolioGrandFormulaDelta.toFixed(2)}`,
      reported_value: portfolioTotalReportedBalance.toFixed(2),
      calculated_value: (portfolioTotalInvoiced - portfolioTotalLedgerReceived).toFixed(2),
      delta: portfolioGrandFormulaDelta.toFixed(2)
    });
  }

  // Sort canonical records deterministically by work_order_id
  canonicalFinancialRecords.sort((a, b) => a.work_order_id.localeCompare(b.work_order_id));

  // Compute Canonical SHA-256 Financial Checksum
  const canonicalPayload = canonicalizeJson({
    tenant_id: tenantId,
    totals: {
      total_invoiced: portfolioTotalInvoiced.toFixed(2),
      total_received: portfolioTotalLedgerReceived.toFixed(2),
      total_balance: portfolioTotalReportedBalance.toFixed(2)
    },
    records: canonicalFinancialRecords
  });

  const canonicalJsonString = JSON.stringify(canonicalPayload);
  const financialChecksumSha256 = crypto.createHash('sha256').update(canonicalJsonString, 'utf8').digest('hex');

  return {
    portfolio: {
      total_invoiced: portfolioTotalInvoiced.toFixed(2),
      total_ledger_received: portfolioTotalLedgerReceived.toFixed(2),
      total_reported_received: portfolioTotalReportedReceived.toFixed(2),
      total_reported_balance: portfolioTotalReportedBalance.toFixed(2),
      total_calculated_balance: portfolioTotalCalculatedBalance.toFixed(2),
      total_ledger_transactions: totalLedgerEntriesCount,
      matched_standalone_payments: matchedStandalonePayments,
      unmatched_standalone_payments: unmatchedStandalonePayments,
      portfolio_reconciles: portfolioReconciles,
      formula_variance: portfolioGrandFormulaDelta.toFixed(2)
    },
    anomalies,
    canonical_records: canonicalFinancialRecords,
    canonical_financial_sha256: financialChecksumSha256
  };
}
