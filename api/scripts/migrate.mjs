#!/usr/bin/env node
/** Applies api/sql/schema.sql to DATABASE_URL (idempotent). */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const file of [path.join(HERE, '..', '.env'), path.join(HERE, '..', '..', '.env')]) {
  try {
    process.loadEnvFile(file);
    break;
  } catch {
    /* no env file */
  }
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set. Copy api/.env.example to api/.env and fill it in.');
  process.exit(1);
}

const sql = await fs.readFile(path.join(HERE, '..', 'sql', 'schema.sql'), 'utf8');
const client = new pg.Client({ connectionString: databaseUrl });
try {
  await client.connect();
  await client.query(sql);
  console.log('Schema applied.');
} catch (err) {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
