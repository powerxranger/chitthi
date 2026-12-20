#!/usr/bin/env node
/**
 * Seeds startups + founders from ../data/*.json into DATABASE_URL.
 * Idempotent: upserts by id; leaves founder email-enrichment columns untouched on update.
 */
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

const dataDir = path.join(HERE, '..', '..', 'data');
const startups = JSON.parse(await fs.readFile(path.join(dataDir, 'startups.json'), 'utf8'));
const founders = JSON.parse(await fs.readFile(path.join(dataDir, 'founders.json'), 'utf8'));

const STARTUP_COLUMNS = [
  'id', 'slug', 'name', 'website', 'domain', 'one_liner', 'description', 'sectors', 'tags', 'industry',
  'city', 'state', 'country', 'location_raw', 'remote_friendly', 'accelerator', 'batch', 'batch_year',
  'stage', 'team_size', 'is_hiring', 'top_company', 'signals', 'curation_note', 'source_name',
  'source_url', 'source_index_url', 'fetched_at',
];

const FOUNDER_COLUMNS = [
  'id', 'startup_id', 'name', 'first_name', 'role', 'role_kind', 'bio', 'linkedin_url', 'twitter_url',
  'is_active', 'source_name', 'source_url', 'fetched_at',
];

const startupRow = (s) => [
  s.id, s.slug, s.name, s.website, s.domain, s.oneLiner, s.description, s.sectors, s.tags, s.industry,
  s.city, s.state, s.country, s.locationRaw, s.remoteFriendly, s.accelerator, s.batch, s.batchYear,
  s.stage, s.teamSize, s.isHiring, s.topCompany, s.signals, s.curationNote, s.source.name,
  s.source.url, s.source.indexUrl, s.source.fetchedAt,
];

const founderRow = (f) => [
  f.id, f.startupId, f.name, f.firstName, f.role, f.roleKind, f.bio, f.linkedinUrl, f.twitterUrl,
  f.isActive, f.source.name, f.source.url, f.source.fetchedAt,
];

const placeholders = (count) => `(${Array.from({ length: count }, (_, i) => `$${i + 1}`).join(', ')})`;

const startupUpsert = `
INSERT INTO startups (${STARTUP_COLUMNS.join(', ')})
VALUES ${placeholders(STARTUP_COLUMNS.length)}
ON CONFLICT (id) DO UPDATE SET
  ${STARTUP_COLUMNS.filter((c) => c !== 'id').map((c) => `${c} = EXCLUDED.${c}`).join(',\n  ')}`;

const founderUpsert = `
INSERT INTO founders (${FOUNDER_COLUMNS.join(', ')})
VALUES ${placeholders(FOUNDER_COLUMNS.length)}
ON CONFLICT (id) DO UPDATE SET
  ${FOUNDER_COLUMNS.filter((c) => c !== 'id').map((c) => `${c} = EXCLUDED.${c}`).join(',\n  ')}`;

const client = new pg.Client({ connectionString: databaseUrl });
try {
  await client.connect();
  await client.query('BEGIN');
  for (const s of startups) await client.query(startupUpsert, startupRow(s));
  for (const f of founders) await client.query(founderUpsert, founderRow(f));

  // Remove rows no longer in the dataset so the pool stays exactly what data/ describes.
  await client.query('DELETE FROM startups WHERE NOT (id = ANY($1::text[]))', [startups.map((s) => s.id)]);
  await client.query('DELETE FROM founders WHERE NOT (id = ANY($1::text[]))', [founders.map((f) => f.id)]);

  await client.query('COMMIT');
  const counts = await client.query(`SELECT (SELECT count(*) FROM startups)::int AS startups, (SELECT count(*) FROM founders)::int AS founders`);
  console.log(`Seeded database: ${counts.rows[0].startups} startups, ${counts.rows[0].founders} founders.`);
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Seed failed:', err.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
