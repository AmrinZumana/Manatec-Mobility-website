import { PoolClient } from 'pg';
import { getPool, queryOne } from '../db/pool.js';
import { generateTokenPair, hashToken } from './tokens.js';

export const SESSION_COOKIE = 'fms_session';
const TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 30);

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  role: 'owner' | 'manager';
  organisationId: string;
  organisationName: string;
}

/** Create a new session and return the raw token to set as a cookie. */
export async function createSession(
  userId: string,
  organisationId: string,
  client?: PoolClient
): Promise<string> {
  const { raw, hash } = generateTokenPair();
  const expiresAt = new Date(Date.now() + TTL_DAYS * 86400 * 1000);

  const sql = `
    INSERT INTO sessions (user_id, token_hash, active_org_id, expires_at)
    VALUES ($1, $2, $3, $4)
  `;
  if (client) {
    await client.query(sql, [userId, hash, organisationId, expiresAt]);
  } else {
    await getPool().query(sql, [userId, hash, organisationId, expiresAt]);
  }
  return raw;
}

/** Validate a session cookie value. Returns full user context or null. */
export async function validateSession(
  rawToken: string
): Promise<SessionUser | null> {
  if (!rawToken) return null;
  const hash = hashToken(rawToken);

  const row = await queryOne<{
    user_id: string;
    email: string;
    full_name: string;
    is_active: boolean;
    email_verified_at: string | null;
    active_org_id: string;
    org_name: string;
    role: string;
    expires_at: string;
  }>(
    `SELECT
       s.user_id,
       u.email,
       u.full_name,
       u.is_active,
       u.email_verified_at,
       s.active_org_id,
       o.name  AS org_name,
       m.role,
       s.expires_at
     FROM sessions s
     JOIN users        u ON u.id = s.user_id
     JOIN organisations o ON o.id = s.active_org_id
     JOIN memberships  m ON m.user_id = s.user_id
                        AND m.organisation_id = s.active_org_id
     WHERE s.token_hash = $1
       AND s.expires_at > now()
       AND u.is_active = TRUE
       AND u.email_verified_at IS NOT NULL`,
    [hash]
  );

  if (!row) return null;

  // Slide expiry on activity (optional — update last_seen_at)
  void getPool()
    .query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [hash])
    .catch(() => undefined);

  return {
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role as 'owner' | 'manager',
    organisationId: row.active_org_id,
    organisationName: row.org_name,
  };
}

/** Destroy a single session (logout). */
export async function destroySession(rawToken: string): Promise<void> {
  const hash = hashToken(rawToken);
  await getPool().query('DELETE FROM sessions WHERE token_hash = $1', [hash]);
}

/** Destroy all sessions for a user (password change, deactivation). */
export async function destroyAllSessions(
  userId: string,
  client?: PoolClient
): Promise<void> {
  const sql = 'DELETE FROM sessions WHERE user_id = $1';
  if (client) {
    await client.query(sql, [userId]);
  } else {
    await getPool().query(sql, [userId]);
  }
}

/** Sweep expired sessions (run periodically). */
export async function sweepExpiredSessions(): Promise<number> {
  const result = await getPool().query(
    'DELETE FROM sessions WHERE expires_at < now()'
  );
  return result.rowCount ?? 0;
}
