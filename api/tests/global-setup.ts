import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function testDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL || 'postgresql://postgres@localhost:5432/chitthi_test';
}

function adminDatabaseUrl(testUrl: string): string {
  if (process.env.TEST_ADMIN_URL) return process.env.TEST_ADMIN_URL;
  const url = new URL(testUrl);
  url.pathname = '/postgres';
  return url.toString();
}

/**
 * Integration tests run against a real local Postgres database (chitthi_test by default).
 * Creates the database if needed, applies api/sql/schema.sql, and seeds the dataset with derived
 * founder emails disabled so results don't depend on gitignored cache files.
 */
export default async function setup() {
  const testUrl = testDatabaseUrl();
  const dbName = decodeURIComponent(new URL(testUrl).pathname.replace(/^\//, ''));
  if (!/^[a-z0-9_]+$/i.test(dbName)) throw new Error('TEST_DATABASE_URL database name must be a simple identifier.');

  const admin = new pg.Client({ connectionString: adminDatabaseUrl(testUrl) });
  try {
    await admin.connect();
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end().catch(() => {});
  }

  const schema = fs.readFileSync(path.join(API_ROOT, 'sql', 'schema.sql'), 'utf8');
  const client = new pg.Client({ connectionString: testUrl });
  try {
    await client.connect();
    await client.query(schema);
  } finally {
    await client.end().catch(() => {});
  }

  execFileSync(process.execPath, [path.join(API_ROOT, 'scripts', 'seed.mjs')], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL: testUrl, SEED_EMAILS: '0' },
    stdio: 'pipe',
  });
}
