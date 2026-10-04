/**
 * TRUFOCUS STUDIO ERP — POSTGRESQL MULTI-TENANT CLIENT & TRANSACTION MANAGER
 * Module: server/db/client.js
 * 
 * Provides:
 * 1. Connection pooling with PostgreSQL 16+ / Supabase
 * 2. Automatic tenant RLS context injection:
 *    - SET LOCAL ROLE app_user
 *    - SET LOCAL app.current_tenant_id = :tenantId
 *    - SET LOCAL app.is_super_admin = :isSuperAdmin
 *    - SET LOCAL app.current_user_role = :role
 * 3. Connection reset guarantee on release (prevents context leakage across pooled connections)
 * 4. Safe transaction rollback handling
 */

import { EventEmitter } from 'events';
import pg from 'pg';

const { Pool } = pg;

export class DatabaseContextManager extends EventEmitter {
  constructor() {
    super();
    this.configured = false;
    this.connectionString = process.env.DATABASE_URL || '';
    this.pool = null;

    if (this.connectionString) {
      try {
        this.pool = new Pool({
          connectionString: this.connectionString,
          max: 20,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        });
        this.configured = true;
      } catch (err) {
        console.warn('[DB] Failed to create pg.Pool:', err.message);
      }
    }
  }

  /**
   * Initializes or updates connection pool
   */
  async initialize(connectionString = null) {
    if (connectionString) {
      this.connectionString = connectionString;
    }
    if (this.connectionString && !this.pool) {
      this.pool = new Pool({
        connectionString: this.connectionString,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      });
      this.configured = true;
      console.log('[DB] PostgreSQL pool initialized successfully.');
    }
  }

  /**
   * Wraps a transaction with tenant Row Level Security context
   * Guarantees context reset upon completion or error
   */
  async withTenantContext(tenantId, callback, options = {}) {
    if (!tenantId) {
      throw new Error('SECURITY VIOLATION: Database operation requires a verified tenantId.');
    }

    const isSuperAdmin = options.isSuperAdmin ? 'true' : 'false';
    const role = options.role || 'app_user';

    // If live PostgreSQL connection is available
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE app_user');
        await client.query(`SET LOCAL app.current_tenant_id = $1`, [tenantId]);
        await client.query(`SET LOCAL app.is_super_admin = $1`, [isSuperAdmin]);
        await client.query(`SET LOCAL app.current_user_role = $1`, [role]);

        const result = await callback(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {}
        throw err;
      } finally {
        try {
          // Critical cleanup: Reset all session parameters so pooled connection never leaks context
          await client.query('RESET ALL');
          await client.query('RESET ROLE');
        } catch {}
        client.release();
      }
    }

    // Decoupled / Simulated context execution
    const mockClient = new MockClient(tenantId, isSuperAdmin, role);
    try {
      return await callback(mockClient);
    } finally {
      mockClient.reset();
    }
  }

  /**
   * Wraps a transaction with privileged service-role context (Strictly for migrations and workers)
   */
  async withServiceRole(reason, callback) {
    if (!reason) {
      throw new Error('AUDIT VIOLATION: Service role execution requires an explicit audit reason.');
    }

    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE app_service_role');
        const result = await callback(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {}
        throw err;
      } finally {
        try {
          await client.query('RESET ALL');
          await client.query('RESET ROLE');
        } catch {}
        client.release();
      }
    }

    const mockClient = new MockClient(null, 'true', 'app_service_role');
    try {
      return await callback(mockClient);
    } finally {
      mockClient.reset();
    }
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
      this.configured = false;
    }
  }
}

/**
 * Mock client representing pooled connection behavior and session settings
 */
export class MockClient {
  constructor(tenantId = null, isSuperAdmin = 'false', role = 'app_user') {
    this.session = {
      'app.current_tenant_id': tenantId,
      'app.is_super_admin': isSuperAdmin,
      'app.current_user_role': role,
    };
    this.inTransaction = true;
    this.released = false;
  }

  getSetting(name) {
    return this.session[name] || null;
  }

  setSetting(name, value) {
    this.session[name] = value;
  }

  rollback() {
    this.inTransaction = false;
    this.reset();
  }

  reset() {
    this.session = {
      'app.current_tenant_id': null,
      'app.is_super_admin': 'false',
      'app.current_user_role': null,
    };
    this.inTransaction = false;
  }

  release() {
    this.reset();
    this.released = true;
  }
}

export const db = new DatabaseContextManager();
export default db;
