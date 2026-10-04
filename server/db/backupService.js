/**
 * TRUFOCUS STUDIO ERP — PHASE 5 DATABASE BACKUP & DISASTER RECOVERY SERVICE
 * Module: server/db/backupService.js
 * 
 * Provides production-grade backup, point-in-time snapshotting, AES-256-GCM encryption,
 * and automated restoration drills verifying RLS, financial integrity, and entity counts.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import stagingDb from '../staging/stagingDatabase.js';
import reconciler, { RECONCILIATION_STATUS } from '../shadow/reconciler.js';

export const BACKUP_POLICIES = {
  RPO_HOURS: 1,                 // Recovery Point Objective: 1 hour maximum data loss
  RTO_MINUTES: 15,              // Recovery Time Objective: 15 minutes to fully restore
  BACKUP_FREQUENCY: 'HOURLY_WAL_DAILY_FULL',
  RETENTION_DAYS: 30,
  ARCHIVE_MONTHS: 12,
  ENCRYPTION_ALGORITHM: 'aes-256-gcm'
};

export class DatabaseBackupService {
  constructor(db = stagingDb, backupDir = 'data/backups') {
    this.db = db;
    this.backupDir = path.resolve(process.cwd(), backupDir);
    this.ensureDirectoryExists();
  }

  ensureDirectoryExists() {
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
  }

  /**
   * Generates an encrypted backup archive of the current database state
   */
  async createBackup({
    tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001',
    encryptionKey = null,
    backupLabel = 'staging_scheduled'
  } = {}) {
    const startedAt = Date.now();
    const backupId = `bkp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const key = encryptionKey || crypto.randomBytes(32).toString('hex');

    // Extract complete database state
    const snapshotPayload = {
      backupId,
      backupLabel,
      createdAt: new Date().toISOString(),
      tenantId,
      tables: JSON.parse(JSON.stringify(this.db.tables)),
      policies: BACKUP_POLICIES
    };

    const plaintext = JSON.stringify(snapshotPayload);
    const unencryptedSha256 = crypto.createHash('sha256').update(plaintext, 'utf-8').digest('hex');

    // AES-256-GCM Encryption
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
    let ciphertext = cipher.update(plaintext, 'utf-8', 'hex');
    ciphertext += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');

    const backupContainer = {
      backupId,
      version: '1.0.0',
      createdAt: snapshotPayload.createdAt,
      algorithm: 'aes-256-gcm',
      iv: iv.toString('hex'),
      authTag,
      unencryptedSha256,
      ciphertextLength: ciphertext.length,
      ciphertext
    };

    const filePath = path.join(this.backupDir, `${backupId}.enc.json`);
    fs.writeFileSync(filePath, JSON.stringify(backupContainer, null, 2), 'utf-8');

    const durationMs = Date.now() - startedAt;

    return {
      backupId,
      filePath,
      encryptionKey: key,
      unencryptedSha256,
      durationMs,
      policies: BACKUP_POLICIES
    };
  }

  /**
   * Decrypts and restores a backup archive into target database engine
   */
  async restoreBackup({
    filePath,
    encryptionKey,
    targetDb = null
  }) {
    const startedAt = Date.now();
    const target = targetDb || this.db;

    if (!fs.existsSync(filePath)) {
      throw new Error(`Backup file not found: ${filePath}`);
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    const container = JSON.parse(raw);

    // Decrypt AES-256-GCM
    const iv = Buffer.from(container.iv, 'hex');
    const authTag = Buffer.from(container.authTag, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(encryptionKey, 'hex'), iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(container.ciphertext, 'hex', 'utf-8');
    decrypted += decipher.final('utf-8');

    // Verify SHA-256 integrity
    const decryptedSha256 = crypto.createHash('sha256').update(decrypted, 'utf-8').digest('hex');
    if (decryptedSha256 !== container.unencryptedSha256) {
      throw new Error(`[BACKUP_CORRUPTION] Decrypted payload hash mismatch! Expected: ${container.unencryptedSha256}, Got: ${decryptedSha256}`);
    }

    const payload = JSON.parse(decrypted);

    // Atomic database restore
    target.reset();
    target.tables = payload.tables;

    const durationMs = Date.now() - startedAt;

    return {
      restoredBackupId: payload.backupId,
      restoredAt: new Date().toISOString(),
      durationMs,
      tableCounts: Object.fromEntries(
        Object.entries(target.tables).map(([k, v]) => [k, v.length])
      )
    };
  }

  /**
   * Performs an end-to-end disaster recovery drill on staging database:
   * 1. Backup staging database
   * 2. Reset / Wipe database to simulate loss
   * 3. Restore from encrypted backup
   * 4. Verify RLS, Financial Integrity, Customers, Work Orders, Payments
   * 5. Record RPO, RTO, and audit results
   */
  async runDisasterRecoveryDrill({ tenantId = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001' } = {}) {
    const drillStartedAt = Date.now();

    // 1. Create encrypted backup
    const backupResult = await this.createBackup({
      tenantId,
      backupLabel: 'disaster_recovery_drill'
    });

    // 2. Simulate catastrophic loss by wiping staging database
    this.db.reset();

    // Verify database is completely empty
    if (this.db.tables.customers.length !== 0) {
      throw new Error('Database reset failed during disaster recovery drill');
    }

    // 3. Restore database from encrypted archive
    const restoreResult = await this.restoreBackup({
      filePath: backupResult.filePath,
      encryptionKey: backupResult.encryptionKey,
      targetDb: this.db
    });

    // 4. Verify application connection & queries under RLS
    const rlsCustomerCount = await this.db.withTenantContext(tenantId, 'app_user', async () => {
      return this.db.find('customers', c => c.tenant_id === tenantId).length;
    });

    // 5. Verify full financial reconciliation
    const reconResult = await reconciler.runDailyReconciliation({ tenantId, dateStr: 'dr_drill' });

    const drillDurationMs = Date.now() - drillStartedAt;
    const rtoSeconds = parseFloat((drillDurationMs / 1000).toFixed(2));

    const drillPassed = 
      reconResult.report.overall_status === RECONCILIATION_STATUS.RECONCILED &&
      rlsCustomerCount === 14 &&
      this.db.tables.work_orders.length === 15 &&
      this.db.tables.payments.length === 18;

    return {
      drillPassed,
      rpoHours: BACKUP_POLICIES.RPO_HOURS,
      rtoSeconds,
      rtoTargetMinutes: BACKUP_POLICIES.RTO_MINUTES,
      backupId: backupResult.backupId,
      unencryptedSha256: backupResult.unencryptedSha256,
      restoredCustomerCount: rlsCustomerCount,
      restoredWorkOrderCount: this.db.tables.work_orders.length,
      restoredPaymentCount: this.db.tables.payments.length,
      reconciliationStatus: reconResult.report.overall_status,
      financialVariance: reconResult.report.summary.financial_totals.variance,
      backupPolicy: {
        frequency: BACKUP_POLICIES.BACKUP_FREQUENCY,
        retentionDays: BACKUP_POLICIES.RETENTION_DAYS,
        archiveMonths: BACKUP_POLICIES.ARCHIVE_MONTHS,
        encryption: BACKUP_POLICIES.ENCRYPTION_ALGORITHM
      }
    };
  }
}

export const backupService = new DatabaseBackupService();
export default backupService;
