/**
 * TRUFOCUS STUDIO ERP — USER & MEMBERSHIP REPOSITORY
 * Module: server/db/userRepository.js
 * 
 * Manages users and multi-tenant organization memberships.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERSIST_FILE = path.resolve(__dirname, '../data/users_pg_mirror.json');

// Default initial tenant
export const DEFAULT_TENANT_ID = '9b1deb4d-3b7d-4a11-9a79-22a07c30d001';

class UserRepository {
  constructor() {
    this.users = new Map();
    this.memberships = new Map(); // key: user_id -> Array of memberships
    this.organizations = new Map();
    this.loadMirror();
    this.initDefaultSeed();
  }

  initDefaultSeed() {
    // Seed default tenant if not exists
    if (!this.organizations.has(DEFAULT_TENANT_ID)) {
      this.organizations.set(DEFAULT_TENANT_ID, {
        id: DEFAULT_TENANT_ID,
        slug: 'trufocus-blr',
        name: 'Trufocus Photography Bangalore',
        status: 'active',
      });
    }
  }

  loadMirror() {
    try {
      if (fs.existsSync(PERSIST_FILE)) {
        const data = JSON.parse(fs.readFileSync(PERSIST_FILE, 'utf-8'));
        if (data.users) {
          for (const u of data.users) this.users.set(u.id, u);
        }
        if (data.memberships) {
          for (const m of data.memberships) {
            const list = this.memberships.get(m.user_id) || [];
            list.push(m);
            this.memberships.set(m.user_id, list);
          }
        }
        if (data.organizations) {
          for (const o of data.organizations) this.organizations.set(o.id, o);
        }
      }
    } catch (err) {
      console.error('[UserRepo] Error loading mirror:', err.message);
    }
  }

  saveMirror() {
    try {
      const dir = path.dirname(PERSIST_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const allMemberships = [];
      for (const list of this.memberships.values()) {
        allMemberships.push(...list);
      }
      const data = {
        users: Array.from(this.users.values()),
        memberships: allMemberships,
        organizations: Array.from(this.organizations.values()),
      };
      fs.writeFileSync(PERSIST_FILE, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err) {
      console.error('[UserRepo] Error saving mirror:', err.message);
    }
  }

  async createUser({ id = null, email, fullName, phone = '', status = 'active' }) {
    const existing = await this.findByEmail(email);
    if (existing) return existing;

    const user = {
      id: id || crypto.randomUUID(),
      email: email.toLowerCase().trim(),
      full_name: fullName,
      phone,
      status,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.users.set(user.id, user);
    this.saveMirror();

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `INSERT INTO users (id, email, full_name, phone, status, password_hash)
           VALUES ($1, $2, $3, $4, $5, 'MANAGED_IN_PASSWORD_CREDENTIALS')
           ON CONFLICT (email) DO NOTHING`,
          [user.id, user.email, user.full_name, user.phone, user.status]
        );
      } catch (err) {
        console.error('[UserRepo] PostgreSQL user insert:', err.message);
      }
    }

    return user;
  }

  async findByEmail(email) {
    if (!email) return null;
    const cleanEmail = email.toLowerCase().trim();

    if (db.configured && db.pool) {
      try {
        const res = await db.pool.query(`SELECT * FROM users WHERE email = $1`, [cleanEmail]);
        if (res.rows.length > 0) return res.rows[0];
      } catch (err) {
        console.error('[UserRepo] PG findByEmail error:', err.message);
      }
    }

    for (const u of this.users.values()) {
      if (u.email === cleanEmail) return u;
    }
    return null;
  }

  async findById(userId) {
    if (!userId) return null;

    if (db.configured && db.pool) {
      try {
        const res = await db.pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
        if (res.rows.length > 0) return res.rows[0];
      } catch (err) {
        console.error('[UserRepo] PG findById error:', err.message);
      }
    }

    return this.users.get(userId) || null;
  }

  async addMembership({ userId, tenantId, role = 'tenant_staff', status = 'active' }) {
    const list = this.memberships.get(userId) || [];
    const existing = list.find((m) => m.tenant_id === tenantId);
    if (existing) {
      existing.role = role;
      existing.status = status;
      this.saveMirror();
      return existing;
    }

    const membership = {
      id: crypto.randomUUID(),
      user_id: userId,
      tenant_id: tenantId,
      role,
      status,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    list.push(membership);
    this.memberships.set(userId, list);
    this.saveMirror();

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `INSERT INTO memberships (id, user_id, tenant_id, role, status)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = EXCLUDED.role, status = EXCLUDED.status`,
          [membership.id, membership.user_id, membership.tenant_id, membership.role, membership.status]
        );
      } catch (err) {
        console.error('[UserRepo] PG membership insert:', err.message);
      }
    }

    return membership;
  }

  async getMemberships(userId) {
    if (!userId) return [];

    if (db.configured && db.pool) {
      try {
        const res = await db.pool.query(
          `SELECT m.*, o.name as organization_name, o.slug as organization_slug
           FROM memberships m
           JOIN organizations o ON m.tenant_id = o.id
           WHERE m.user_id = $1 AND m.status = 'active'`,
          [userId]
        );
        if (res.rows.length > 0) return res.rows;
      } catch (err) {
        console.error('[UserRepo] PG getMemberships error:', err.message);
      }
    }

    return this.memberships.get(userId) || [];
  }

  async getOrganization(orgId) {
    if (db.configured && db.pool) {
      try {
        const res = await db.pool.query(`SELECT * FROM organizations WHERE id = $1`, [orgId]);
        if (res.rows.length > 0) return res.rows[0];
      } catch {}
    }
    return this.organizations.get(orgId) || null;
  }

  async updateOrganization(orgId, updateValues) {
    const org = this.organizations.get(orgId);
    if (!org) throw new Error('ORGANIZATION_NOT_FOUND');
    Object.assign(org, updateValues, { updated_at: new Date().toISOString() });
    this.saveMirror();

    if (db.configured && db.pool) {
      try {
        const keys = Object.keys(updateValues);
        const setClauses = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
        const values = [orgId, ...keys.map((k) => updateValues[k])];
        await db.pool.query(`UPDATE organizations SET ${setClauses}, updated_at = NOW() WHERE id = $1`, values);
      } catch {}
    }

    return org;
  }

  clearAll() {
    this.users.clear();
    this.memberships.clear();
    this.organizations.clear();
    try {
      if (fs.existsSync(PERSIST_FILE)) fs.unlinkSync(PERSIST_FILE);
    } catch {}
  }
}

export const userRepo = new UserRepository();
export default userRepo;
