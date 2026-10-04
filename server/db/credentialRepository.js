/**
 * TRUFOCUS STUDIO ERP — PASSWORD CREDENTIAL REPOSITORY
 * Module: server/db/credentialRepository.js
 * 
 * Manages the `password_credentials` table.
 * Supports:
 * - Versioned algorithm tracking ('argon2id', 'scrypt')
 * - Transparent rehashing updates
 * - Secure zero-leak credential queries
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERSIST_FILE = path.resolve(__dirname, '../data/credentials_pg_mirror.json');

class CredentialRepository {
  constructor() {
    this.memoryCredentials = new Map();
    this.loadMirror();
  }

  loadMirror() {
    try {
      if (fs.existsSync(PERSIST_FILE)) {
        const raw = fs.readFileSync(PERSIST_FILE, 'utf-8');
        const list = JSON.parse(raw);
        for (const c of list) {
          this.memoryCredentials.set(c.user_id, c);
        }
      }
    } catch (err) {
      console.error('[CredRepo] Error loading mirror:', err.message);
    }
  }

  saveMirror() {
    try {
      const dir = path.dirname(PERSIST_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const list = Array.from(this.memoryCredentials.values());
      fs.writeFileSync(PERSIST_FILE, JSON.stringify(list, null, 2), 'utf-8');
    } catch (err) {
      console.error('[CredRepo] Error saving mirror:', err.message);
    }
  }

  /**
   * Saves or updates a user credential record
   */
  async saveCredential({ userId, algorithm = 'argon2id', passwordHash, salt = '', iterations = 16384 }) {
    if (!userId || !passwordHash) {
      throw new Error('userId and passwordHash are required');
    }

    const cred = {
      id: crypto.randomUUID(),
      user_id: userId,
      algorithm,
      password_hash: passwordHash,
      salt: salt || '',
      iterations,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_rehashed_at: algorithm === 'argon2id' ? new Date().toISOString() : null,
    };

    this.memoryCredentials.set(userId, cred);
    this.saveMirror();

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `INSERT INTO password_credentials (id, user_id, algorithm, password_hash, salt, iterations, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (user_id) DO UPDATE SET
             algorithm = EXCLUDED.algorithm,
             password_hash = EXCLUDED.password_hash,
             salt = EXCLUDED.salt,
             iterations = EXCLUDED.iterations,
             updated_at = NOW()`,
          [cred.id, cred.user_id, cred.algorithm, cred.password_hash, cred.salt, cred.iterations, cred.created_at, cred.updated_at]
        );
      } catch (err) {
        console.error('[CredRepo] PostgreSQL insert error:', err.message);
      }
    }

    return cred;
  }

  /**
   * Retrieves credential for user
   */
  async getCredentialByUserId(userId) {
    if (!userId) return null;

    if (db.configured && db.pool) {
      try {
        const res = await db.pool.query(
          `SELECT * FROM password_credentials WHERE user_id = $1`,
          [userId]
        );
        if (res.rows.length > 0) return res.rows[0];
      } catch (err) {
        console.error('[CredRepo] PostgreSQL query error:', err.message);
      }
    }

    return this.memoryCredentials.get(userId) || null;
  }

  /**
   * Transparently updates password hash upon algorithm upgrade
   */
  async updateRehashedPassword(userId, newAlgorithm, newPasswordHash) {
    const cred = this.memoryCredentials.get(userId);
    const now = new Date().toISOString();

    if (cred) {
      cred.algorithm = newAlgorithm;
      cred.password_hash = newPasswordHash;
      cred.updated_at = now;
      cred.last_rehashed_at = now;
      this.saveMirror();
    }

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `UPDATE password_credentials 
           SET algorithm = $1, password_hash = $2, updated_at = $3
           WHERE user_id = $4`,
          [newAlgorithm, newPasswordHash, now, userId]
        );
      } catch (err) {
        console.error('[CredRepo] PostgreSQL update error:', err.message);
      }
    }

    console.log(`[PASSWORD REHASH] User ${userId} transparently upgraded to ${newAlgorithm}.`);
  }

  clearAll() {
    this.memoryCredentials.clear();
    try {
      if (fs.existsSync(PERSIST_FILE)) {
        fs.unlinkSync(PERSIST_FILE);
      }
    } catch {}
  }
}

export const credentialRepo = new CredentialRepository();
export default credentialRepo;
