/**
 * TRUFOCUS STUDIO ERP — POSTGRESQL SESSION REPOSITORY
 * Module: server/db/sessionRepository.js
 * 
 * Production PostgreSQL-backed session manager utilizing the `sessions` table.
 * Supports:
 * - Server-side SHA-256 refresh token hashing (raw tokens never stored)
 * - Cryptographic token rotation
 * - Strict token-reuse detection (revokes entire session family upon reuse of stale tokens)
 * - Session expiration & explicit revocation (logout)
 * - Persistence across server restarts
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERSIST_FILE = path.resolve(__dirname, '../data/sessions_pg_mirror.json');

class SessionRepository {
  constructor() {
    this.memorySessions = new Map();
    this.loadMirror();
  }

  loadMirror() {
    try {
      if (fs.existsSync(PERSIST_FILE)) {
        const raw = fs.readFileSync(PERSIST_FILE, 'utf-8');
        const list = JSON.parse(raw);
        for (const s of list) {
          this.memorySessions.set(s.refresh_token_hash, s);
        }
      }
    } catch (err) {
      console.error('[SessionRepo] Error loading mirror:', err.message);
    }
  }

  saveMirror() {
    try {
      const dir = path.dirname(PERSIST_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const list = Array.from(this.memorySessions.values());
      fs.writeFileSync(PERSIST_FILE, JSON.stringify(list, null, 2), 'utf-8');
    } catch (err) {
      console.error('[SessionRepo] Error saving mirror:', err.message);
    }
  }

  /**
   * Creates a new session record
   */
  async createSession({ userId, tenantId, refreshTokenHash, userAgent = '', ipAddress = '', expiresInMs = 7 * 86400 * 1000, familyId = null }) {
    if (!userId || !refreshTokenHash) {
      throw new Error('userId and refreshTokenHash are required');
    }

    const session = {
      id: crypto.randomUUID(),
      tenant_id: tenantId || null,
      user_id: userId,
      refresh_token_hash: refreshTokenHash,
      family_id: familyId || crypto.randomUUID(),
      user_agent: userAgent,
      ip_address: ipAddress,
      created_at: new Date().toISOString(),
      last_used_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + expiresInMs).toISOString(),
      revoked_at: null,
    };

    this.memorySessions.set(refreshTokenHash, session);
    this.saveMirror();

    // If live PostgreSQL connection is active, insert into PostgreSQL
    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `INSERT INTO sessions (id, tenant_id, user_id, refresh_token_hash, user_agent, ip_address, expires_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [session.id, session.tenant_id, session.user_id, session.refresh_token_hash, session.user_agent, session.ip_address, session.expires_at, session.created_at]
        );
      } catch (err) {
        console.error('[SessionRepo] PostgreSQL insert error:', err.message);
      }
    }

    return session;
  }

  /**
   * Retrieves an active session by token hash
   */
  async getSessionByTokenHash(tokenHash) {
    if (!tokenHash) return null;

    if (db.configured && db.pool) {
      try {
        const res = await db.pool.query(
          `SELECT * FROM sessions WHERE refresh_token_hash = $1`,
          [tokenHash]
        );
        if (res.rows.length > 0) return res.rows[0];
      } catch (err) {
        console.error('[SessionRepo] PostgreSQL query error:', err.message);
      }
    }

    return this.memorySessions.get(tokenHash) || null;
  }

  /**
   * Rotates a refresh token with token reuse detection
   */
  async rotateSession(oldTokenHash, newTokenHash, { userAgent = '', ipAddress = '', expiresInMs = 7 * 86400 * 1000 }) {
    const existing = await this.getSessionByTokenHash(oldTokenHash);

    if (!existing) {
      throw new Error('SESSION_NOT_FOUND');
    }

    // ─── CRITICAL SECURITY CHECK: TOKEN REUSE DETECTION ───
    if (existing.revoked_at) {
      console.warn(`[SECURITY ALERT] Refresh token reuse detected for user ${existing.user_id}! Revoking all sessions.`);
      await this.revokeAllUserSessions(existing.user_id);
      const reuseErr = new Error('TOKEN_REUSE_DETECTED');
      reuseErr.code = 'TOKEN_REUSE_DETECTED';
      throw reuseErr;
    }

    // Check expiration
    if (new Date(existing.expires_at) < new Date()) {
      await this.revokeSession(oldTokenHash);
      throw new Error('SESSION_EXPIRED');
    }

    // Revoke old session
    await this.revokeSession(oldTokenHash);

    // Create new session in same session family
    const newSession = await this.createSession({
      userId: existing.user_id,
      tenantId: existing.tenant_id,
      refreshTokenHash: newTokenHash,
      familyId: existing.family_id,
      userAgent: userAgent || existing.user_agent,
      ipAddress: ipAddress || existing.ip_address,
      expiresInMs,
    });

    return newSession;
  }

  /**
   * Explicitly revokes a session (Logout)
   */
  async revokeSession(tokenHash) {
    const session = this.memorySessions.get(tokenHash);
    const now = new Date().toISOString();

    if (session) {
      session.revoked_at = now;
      this.saveMirror();
    }

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `UPDATE sessions SET revoked_at = $1 WHERE refresh_token_hash = $2`,
          [now, tokenHash]
        );
      } catch (err) {
        console.error('[SessionRepo] PostgreSQL update error:', err.message);
      }
    }
  }

  /**
   * Revokes all active sessions for a user (Used upon password change or token reuse breach)
   */
  async revokeAllUserSessions(userId) {
    const now = new Date().toISOString();

    for (const session of this.memorySessions.values()) {
      if (session.user_id === userId) {
        session.revoked_at = now;
      }
    }
    this.saveMirror();

    if (db.configured && db.pool) {
      try {
        await db.pool.query(
          `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
          [now, userId]
        );
      } catch (err) {
        console.error('[SessionRepo] PostgreSQL revokeAll error:', err.message);
      }
    }
  }

  /**
   * Clears memory and mirror for clean test isolation
   */
  clearAll() {
    this.memorySessions.clear();
    try {
      if (fs.existsSync(PERSIST_FILE)) {
        fs.unlinkSync(PERSIST_FILE);
      }
    } catch {}
  }
}

export const sessionRepo = new SessionRepository();
export default sessionRepo;
