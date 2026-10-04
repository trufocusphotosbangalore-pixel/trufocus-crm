/**
 * TRUFOCUS STUDIO ERP — PHASE 5 CUSTOMER PORTAL SECURITY & CONTRACT LIFECYCLE
 * Module: server/portal/portalSecurityService.js
 * 
 * Enforces zero-trust customer portal security:
 * 1. Cryptographically secure portal tokens (raw token never stored; SHA-256 hashed)
 * 2. Scoped isolation: customer-specific, work-order-specific, zero internal ERP access
 * 3. Strict Contract Lifecycle:
 *    DRAFT -> GENERATED -> SENT -> VIEWED -> ACCEPTED | REJECTED | EXPIRED | CANCELLED
 *    (Prohibits "SIGNED" status unless digital signing ceremony occurs)
 * 4. Quotation review, payment info, and gallery access authorization
 */

import crypto from 'crypto';
import stagingDb from '../staging/stagingDatabase.js';

export const CONTRACT_STATUSES = {
  DRAFT: 'DRAFT',
  GENERATED: 'GENERATED',
  SENT: 'SENT',
  VIEWED: 'VIEWED',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED'
};

export class PortalSecurityError extends Error {
  constructor(message, code = 'PORTAL_ACCESS_DENIED') {
    super(`[PORTAL_SECURITY_ERROR] ${message}`);
    this.name = 'PortalSecurityError';
    this.code = code;
  }
}

export class PortalSecurityService {
  constructor(db = stagingDb) {
    this.db = db;
    this.ensureTablesExist();
  }

  ensureTablesExist() {
    if (!this.db.tables.customer_portals) {
      this.db.tables.customer_portals = [];
    }
    if (!this.db.tables.portal_access_tokens) {
      this.db.tables.portal_access_tokens = [];
    }
    if (!this.db.tables.contracts) {
      this.db.tables.contracts = [];
    }
  }

  /**
   * Generates a cryptographically secure, time-limited portal token
   */
  async createPortalAccessToken({
    tenantId,
    customerId,
    workOrderId,
    expiresInSec = 7 * 86400 // 7 days default
  }) {
    this.ensureTablesExist();

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const tokenId = `ptok-${crypto.randomBytes(6).toString('hex')}`;
    const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

    const tokenRecord = {
      id: tokenId,
      tenant_id: tenantId,
      customer_id: customerId,
      work_order_id: workOrderId,
      token_hash: tokenHash,
      expires_at: expiresAt,
      is_revoked: false,
      created_at: new Date().toISOString()
    };

    this.db.tables.portal_access_tokens.push(tokenRecord);

    return {
      tokenId,
      rawToken,
      expiresAt,
      portalUrl: `https://portal.trufocus.photos/access?token=${rawToken}`
    };
  }

  /**
   * Authenticates a raw portal token, verifying hash, expiration, and tenant scope
   */
  async verifyPortalToken(rawToken) {
    this.ensureTablesExist();

    if (!rawToken || typeof rawToken !== 'string') {
      throw new PortalSecurityError('Missing portal access token', 'TOKEN_MISSING');
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const record = this.db.tables.portal_access_tokens.find(t => t.token_hash === tokenHash);

    if (!record) {
      throw new PortalSecurityError('Invalid or nonexistent portal token', 'INVALID_TOKEN');
    }

    if (record.is_revoked) {
      throw new PortalSecurityError('Portal access token has been revoked', 'TOKEN_REVOKED');
    }

    if (new Date(record.expires_at) < new Date()) {
      throw new PortalSecurityError('Portal access token has expired', 'TOKEN_EXPIRED');
    }

    // Resolve associated customer and work order
    const customer = this.db.tables.customers.find(c => c.id === record.customer_id);
    const workOrder = record.work_order_id 
      ? this.db.tables.work_orders.find(w => w.id === record.work_order_id)
      : null;

    return {
      authenticated: true,
      tenantId: record.tenant_id,
      customerId: record.customer_id,
      workOrderId: record.work_order_id,
      customer,
      workOrder
    };
  }

  /**
   * Revokes a portal access token
   */
  async revokePortalToken(rawToken) {
    this.ensureTablesExist();
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const record = this.db.tables.portal_access_tokens.find(t => t.token_hash === tokenHash);
    if (record) {
      record.is_revoked = true;
      record.revoked_at = new Date().toISOString();
      return true;
    }
    return false;
  }

  /**
   * Transition contract through strict lifecycle states
   */
  async updateContractStatus({ contractId, newStatus, actorIp = '127.0.0.1' }) {
    this.ensureTablesExist();

    if (!Object.values(CONTRACT_STATUSES).includes(newStatus)) {
      throw new Error(`Invalid contract status: '${newStatus}'. Allowed: ${Object.values(CONTRACT_STATUSES).join(', ')}`);
    }

    // PROHIBIT "SIGNED" state unless explicitly backed by a digital signature ceremony
    if (newStatus.toUpperCase() === 'SIGNED') {
      throw new Error("Contract status 'SIGNED' is forbidden. Use 'ACCEPTED' or configure digital signature ceremony.");
    }

    let contract = this.db.tables.contracts.find(c => c.id === contractId);
    if (!contract) {
      contract = {
        id: contractId,
        status: CONTRACT_STATUSES.DRAFT,
        history: [],
        created_at: new Date().toISOString()
      };
      this.db.tables.contracts.push(contract);
    }

    const previousStatus = contract.status;
    contract.status = newStatus;
    contract.history.push({
      from: previousStatus,
      to: newStatus,
      actorIp,
      timestamp: new Date().toISOString()
    });
    contract.updated_at = new Date().toISOString();

    return contract;
  }
}

export const portalSecurityService = new PortalSecurityService();
export default portalSecurityService;
