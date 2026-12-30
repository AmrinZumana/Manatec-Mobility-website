/**
 * Database migration runner.
 * Run with: npm run db:migrate
 *
 * Reads SQL files from server/db/migrations/ in numeric order.
 * Tracks applied migrations in a simple `schema_migrations` table.
 *
 * SAFETY: Never drops tables or deletes data unless a migration file
 * explicitly does so. All migrations are run inside transactions.
 */
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { getPool } from './pool.js';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'server', 'db', 'migrations');

async function ensureMigrationsTable(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         SERIAL      PRIMARY KEY,
      filename   TEXT        NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function getApplied(pool: Pool): Promise<Set<string>> {
  const result = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations ORDER BY id'
  );
  return new Set(result.rows.map(r => r.filename));
}

async function runMigration(pool: Pool, filename: string, sql: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query(
      'INSERT INTO schema_migrations (filename) VALUES ($1)',
      [filename]
    );
    await client.query('COMMIT');
    console.log(`  ✓ ${filename}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  console.log('\nMatanec Mobility — DB_FMS migration runner');
  console.log('==========================================');

  const pool = getPool();

  const connected = await pool.query('SELECT 1').then(() => true).catch(() => false);
  if (!connected) {
    console.error('ERROR: Cannot connect to DB_FMS. Check DB_HOST, DB_USER, DB_PASSWORD.');
    process.exit(1);
  }

  await ensureMigrationsTable(pool);
  const applied = await getApplied(pool);

  if (!fs.existsSync(MIGRATIONS_DIR)) {
    console.log('No migrations directory found. Nothing to run.');
    await pool.end();
    return;
  }

  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    console.log('No migration files found.');
    await pool.end();
    return;
  }

  let ran = 0;
  for (const filename of files) {
    if (applied.has(filename)) {
      console.log(`  — ${filename} (already applied)`);
      continue;
    }
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8');
    console.log(`  → Running ${filename}...`);
    await runMigration(pool, filename, sql);
    ran++;
  }

  console.log(`\nDone. ${ran} migration(s) applied.`);
  await pool.end();
}

main().catch(err => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
