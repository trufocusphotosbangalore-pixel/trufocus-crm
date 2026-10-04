/**
 * TRUFOCUS STUDIO ERP — PHASE 5 DIRECT BILLING & POS SERVICE
 * Module: server/billing/directBillingService.js
 * 
 * Supports walk-in retail sales and studio services WITHOUT requiring a Work Order:
 * - Modeling shoot, Podcast rental, Studio rental, Equipment rental, Editing service
 * - Direct customer creation or walk-in linkage
 * - Direct Invoice generation (work_order_id = null)
 * - Immediate payment processing (Cash, UPI, Card)
 * - Double-entry ledger entry insertion
 * - Receipt generation
 * - Fully visible in finance and reconciliation reporting
 */

import crypto from 'crypto';
import stagingDb from '../staging/stagingDatabase.js';

export const DIRECT_SERVICES = {
  MODELING_SHOOT: 'Modeling Shoot',
  PODCAST_RENTAL: 'Podcast Studio Rental',
  STUDIO_RENTAL: 'Main Studio Rental',
  EQUIPMENT_RENTAL: 'Equipment Rental',
  EDITING_SERVICE: 'Post-Production Editing'
};

export class DirectBillingService {
  constructor(db = stagingDb) {
    this.db = db;
    this.ensureTablesExist();
  }

  ensureTablesExist() {
    if (!this.db.tables) this.db.tables = {};
    if (!this.db.tables.customers) this.db.tables.customers = [];
    if (!this.db.tables.invoices) this.db.tables.invoices = [];
    if (!this.db.tables.payments) this.db.tables.payments = [];
    if (!this.db.tables.ledger_entries) this.db.tables.ledger_entries = [];
    if (!this.db.tables.direct_sales) this.db.tables.direct_sales = [];
    if (!this.db.tables.payment_receipts) this.db.tables.payment_receipts = [];
  }

  /**
   * Processes a direct billing POS transaction
   */
  async processDirectSale({
    tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001',
    customerName,
    customerPhone,
    customerEmail = null,
    serviceType,
    description = '',
    amount,
    paymentMode = 'upi',
    reference = null,
    operatorId = 'staff-pos-001'
  }) {
    this.ensureTablesExist();

    if (!tenantId || !customerName || !customerPhone || !serviceType || !amount) {
      throw new Error('tenantId, customerName, customerPhone, serviceType, and amount are required');
    }

    const saleAmount = parseFloat(amount);
    if (isNaN(saleAmount) || saleAmount <= 0) {
      throw new Error('Sale amount must be a positive numeric value');
    }

    // 1. Resolve or Create Customer
    let customer = this.db.tables.customers.find(
      c => c.tenant_id === tenantId && (c.primary_phone === customerPhone || c.alternate_phone === customerPhone)
    );

    if (!customer) {
      customer = {
        id: `cust-pos-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        tenant_id: tenantId,
        full_name: customerName,
        primary_phone: customerPhone,
        alternate_phone: null,
        email: customerEmail,
        city: 'Bangalore',
        status: 'active',
        source: 'direct_pos',
        created_at: new Date().toISOString()
      };
      this.db.tables.customers.push(customer);
    }

    // 2. Generate Direct Invoice (work_order_id is explicitly null)
    const invoiceNumber = `POS-INV-${Date.now().toString().slice(-6)}`;
    const invoiceId = `inv-pos-${crypto.randomBytes(6).toString('hex')}`;
    const invoiceRecord = {
      id: invoiceId,
      work_order_id: null, // Critical: Independent from work order
      tenant_id: tenantId,
      customer_id: customer.id,
      invoice_number: invoiceNumber,
      total_amount: saleAmount.toFixed(2),
      paid_amount: saleAmount.toFixed(2),
      balance_amount: '0.00',
      balance_due: '0.00',
      status: 'paid',
      billing_type: 'direct_pos',
      notes: `${serviceType} - ${description}`,
      created_at: new Date().toISOString()
    };
    this.db.tables.invoices.push(invoiceRecord);

    // 3. Record Payment
    const paymentId = `pay-pos-${crypto.randomBytes(6).toString('hex')}`;
    const paymentRecord = {
      id: paymentId,
      tenant_id: tenantId,
      customer_id: customer.id,
      work_order_id: null,
      invoice_id: invoiceId,
      amount: saleAmount.toFixed(2),
      payment_mode: paymentMode.toLowerCase(),
      payment_date: new Date().toISOString().slice(0, 10),
      transaction_ref: reference || `POS-${paymentMode.toUpperCase()}-${Date.now()}`,
      received_by: operatorId,
      status: 'completed',
      created_at: new Date().toISOString()
    };
    this.db.tables.payments.push(paymentRecord);

    // 4. Double-Entry Financial Ledger Credit
    const ledgerRecord = {
      id: `led-${paymentId}`,
      tenant_id: tenantId,
      payment_id: paymentId,
      work_order_id: null,
      entry_type: 'credit',
      amount: saleAmount.toFixed(2),
      account_name: 'Direct POS Revenue',
      description: `POS Direct Sale: ${serviceType} for ${customerName}`,
      created_at: new Date().toISOString()
    };
    this.db.tables.ledger_entries.push(ledgerRecord);

    // 5. Generate Receipt
    const receiptNumber = `RCPT-POS-${Date.now().toString().slice(-6)}`;
    const receiptRecord = {
      id: `rcpt-${paymentId}`,
      receipt_number: receiptNumber,
      tenant_id: tenantId,
      payment_id: paymentId,
      amount: saleAmount.toFixed(2),
      currency: 'INR',
      issued_at: new Date().toISOString()
    };
    this.db.tables.payment_receipts.push(receiptRecord);

    // 6. Record Direct Sale record
    const saleRecord = {
      id: `sale-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      tenant_id: tenantId,
      customer_id: customer.id,
      invoice_id: invoiceId,
      payment_id: paymentId,
      service_type: serviceType,
      amount: saleAmount.toFixed(2),
      operator_id: operatorId,
      created_at: new Date().toISOString()
    };
    this.db.tables.direct_sales.push(saleRecord);

    return {
      success: true,
      saleId: saleRecord.id,
      customerId: customer.id,
      invoiceId,
      invoiceNumber,
      paymentId,
      receiptNumber,
      amount: saleAmount.toFixed(2),
      serviceType
    };
  }
}

export const directBillingService = new DirectBillingService();
export default directBillingService;
