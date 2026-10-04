/**
 * TRUFOCUS STUDIO ERP — SECURE AUDIT LOGGER
 * Module: server/db/auditLogger.js
 * 
 * Provides append-only forensic logging to `audit_logs` table.
 * Strictly sanitizes all input objects to prevent credential or secret leakage.
 */

import crypto from 'crypto';
import db from './client.js';

const FORBIDDEN_SECRET_KEYS = new Set([
  'password',
  'password_hash',
  'passwordhash',
  'refreshtoken',
  'refresh_token',
  'rawtoken',
  'token',
  'secret',
  'jwt_secret',
  'api_key',
  'apikey',
  'database_url',
  'postgres_password',
  'razorpay_secret',
  'salt',
]);

/**
 * Recursively redacts sensitive keys from audit payloads
 */
export function sanitizeAuditData(data) {
  if (!data || typeof data !== 'object') {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(sanitizeAuditData);
  }

  const clean = {};
  for (const [key, value] of Object.entries(data)) {
    if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      clean[key] = '[REDACTED_SECRET]';
    } else if (typeof value === 'object' && value !== null) {
      clean[key] = sanitizeAuditData(value);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export class AuditLogger {
  constructor() {
    this.memoryLogs = [];
  }

  /**
   * Records an audit event
   */
  async log({
    tenantId = null,
    userId = null,
    actorEmail = 'system',
    action,
    entityType,
    entityId,
    correlationId = null,
    oldValues = null,
    newValues = null,
    ipAddress = null,
    userAgent = null,
  }) {
    if (!action || !entityType || !entityId) {
      throw new Error('action, entityType, and entityId are required for audit logs');
    }

    const entry = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      user_id: userId,
      actor_email: actorEmail,
      action,
      entity_type: entityType,
      entity_id: String(entityId),
      correlation_id: correlationId || crypto.randomUUID(),
      old_values: sanitizeAuditData(oldValues),
      new_values: sanitizeAuditData(newValues),
      ip_address: ipAddress,
      user_agent: userAgent,
      created_at: new Date().toISOString(),
    };

    this.memoryLogs.push(entry);

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `INSERT INTO audit_logs (id, tenant_id, user_id, actor_email, action, entity_type, entity_id, correlation_id, old_values, new_values, ip_address, user_agent, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            entry.id,
            entry.tenant_id,
            entry.user_id,
            entry.actor_email,
            entry.action,
            entry.entity_type,
            entry.entity_id,
            entry.correlation_id,
            JSON.stringify(entry.old_values),
            JSON.stringify(entry.new_values),
            entry.ip_address,
            entry.user_agent,
            entry.created_at,
          ]
        );
      } catch (err) {
        console.error('[AuditLogger] PostgreSQL insert error:', err.message);
      }
    }

    return entry;
  }

  getLogs() {
    return [...this.memoryLogs];
  }

  clearAll() {
    this.memoryLogs = [];
  }
}

export const auditLogger = new AuditLogger();
export default auditLogger;
