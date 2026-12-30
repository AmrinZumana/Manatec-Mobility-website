import { Pool, PoolClient } from 'pg';

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required environment variable: ${key}`);
  return val;
}

function boolEnv(key: string, def: boolean): boolean {
  const val = process.env[key];
  if (val === undefined) return def;
  return val === 'true' || val === '1';
}

let _pool: Pool | null = null;

export function getPool(): Pool {
  if (!_pool) {
    const ssl = boolEnv('DB_SSL', false);
    _pool = new Pool({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME || 'DB_FMS',
      user: requireEnv('DB_USER'),
      password: requireEnv('DB_PASSWORD'),
      ssl: ssl ? { rejectUnauthorized: false } : false,
      min: Number(process.env.DB_POOL_MIN || 2),
      max: Number(process.env.DB_POOL_MAX || 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    _pool.on('error', (err) => {
      console.error('[pool] idle client error:', err.message);
    });
  }
  return _pool;
}

/** Run a function inside a transaction; rolls back on any thrown error. */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** Parameterised query shorthand using the pool. */
export async function query<T extends object = Record<string, unknown>>(
  sql: string,
  params?: unknown[]
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query<T>(sql, params);
  return result.rows;
}

/** Parameterised query returning the first row or null. */
export async function queryOne<T extends object = Record<string, unknown>>(
  sql: string,
  params?: unknown[]
): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

/** Test the database connection. */
export async function testConnection(): Promise<boolean> {
  try {
    const pool = getPool();
    const result = await pool.query<{ now: Date }>('SELECT now()');
    return !!result.rows[0]?.now;
  } catch {
    return false;
  }
}
