import pg from 'pg';
import type { Founder, Profile, Startup } from './core/types.js';

// Keep calendar dates (OID 1082) as 'YYYY-MM-DD' strings so follow-up dates don't shift across time zones.
pg.types.setTypeParser(1082, (value: string) => value);

export type Queryable = Pick<pg.PoolClient, 'query'>;

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
}

export function dateOnly(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

export function isoDate(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function mapStartupRow(row: any): Startup {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    website: row.website,
    domain: row.domain,
    oneLiner: row.one_liner,
    description: row.description,
    sectors: row.sectors ?? [],
    tags: row.tags ?? [],
    industry: row.industry ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    country: row.country,
    locationRaw: row.location_raw,
    remoteFriendly: Boolean(row.remote_friendly),
    accelerator: row.accelerator,
    batch: row.batch ?? null,
    batchYear: row.batch_year ?? null,
    stage: row.stage ?? null,
    teamSize: row.team_size ?? null,
    isHiring: row.is_hiring ?? null,
    topCompany: Boolean(row.top_company),
    signals: row.signals ?? [],
    curationNote: row.curation_note ?? null,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    sourceIndexUrl: row.source_index_url ?? null,
    fetchedAt: dateOnly(row.fetched_at),
  };
}

export function mapFounderRow(row: any): Founder {
  return {
    id: row.id,
    startupId: row.startup_id,
    name: row.name,
    firstName: row.first_name,
    role: row.role,
    roleKind: row.role_kind,
    bio: row.bio ?? null,
    linkedinUrl: row.linkedin_url ?? null,
    twitterUrl: row.twitter_url ?? null,
    isActive: Boolean(row.is_active),
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    fetchedAt: dateOnly(row.fetched_at),
    email: row.email ?? null,
    emailPattern: row.email_pattern ?? null,
    emailStatus: row.email_status ?? null,
    emailConfidence: row.email_confidence ?? null,
    emailSource: row.email_source ?? null,
    emailCheckedAt: dateOnly(row.email_checked_at),
  };
}

export function mapProfileRow(row: any): Profile {
  return {
    fullName: row.full_name,
    headline: row.headline ?? null,
    email: row.email ?? null,
    location: row.location ?? null,
    hometown: row.hometown ?? null,
    college: row.college ?? null,
    major: row.major ?? null,
    graduationYear: row.graduation_year ?? null,
    links: row.links ?? {},
    experience: row.experience ?? [],
    skills: row.skills ?? [],
    interests: row.interests ?? [],
    lookingFor: row.looking_for ?? null,
    preferredSectors: row.preferred_sectors ?? [],
    preferredCities: row.preferred_cities ?? [],
    answers: row.answers ?? {},
    factsMeta: row.facts_meta ?? {},
    cvFilename: row.cv_filename ?? null,
    isSample: Boolean(row.is_sample),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function getProfile(db: Queryable, sessionId: string): Promise<Profile | null> {
  const result = await db.query('SELECT * FROM profiles WHERE session_id = $1', [sessionId]);
  return result.rows[0] ? mapProfileRow(result.rows[0]) : null;
}

export async function saveProfile(
  db: Queryable,
  sessionId: string,
  profile: Profile,
  flags: { isSample: boolean; cvFilename: string | null },
): Promise<Profile> {
  const result = await db.query(
    `INSERT INTO profiles (
       session_id, full_name, headline, email, location, hometown, college, major, graduation_year,
       links, experience, skills, interests, looking_for, preferred_sectors, preferred_cities,
       answers, facts_meta, cv_filename, is_sample, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9,
       $10, $11, $12, $13, $14, $15, $16,
       $17, $18, $19, $20, now()
     )
     ON CONFLICT (session_id) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       headline = EXCLUDED.headline,
       email = EXCLUDED.email,
       location = EXCLUDED.location,
       hometown = EXCLUDED.hometown,
       college = EXCLUDED.college,
       major = EXCLUDED.major,
       graduation_year = EXCLUDED.graduation_year,
       links = EXCLUDED.links,
       experience = EXCLUDED.experience,
       skills = EXCLUDED.skills,
       interests = EXCLUDED.interests,
       looking_for = EXCLUDED.looking_for,
       preferred_sectors = EXCLUDED.preferred_sectors,
       preferred_cities = EXCLUDED.preferred_cities,
       answers = EXCLUDED.answers,
       facts_meta = EXCLUDED.facts_meta,
       cv_filename = EXCLUDED.cv_filename,
       is_sample = EXCLUDED.is_sample,
       updated_at = now()
     RETURNING *`,
    [
      sessionId, profile.fullName, profile.headline ?? null, profile.email ?? null, profile.location ?? null,
      profile.hometown ?? null, profile.college ?? null, profile.major ?? null, profile.graduationYear ?? null,
      JSON.stringify(profile.links ?? {}), JSON.stringify(profile.experience ?? []), profile.skills ?? [],
      profile.interests ?? [], profile.lookingFor ?? null, profile.preferredSectors ?? [],
      profile.preferredCities ?? [], JSON.stringify(profile.answers ?? {}), JSON.stringify(profile.factsMeta ?? {}),
      flags.cvFilename, flags.isSample,
    ],
  );
  return mapProfileRow(result.rows[0]);
}

export async function deleteSessionDraftsAndOutreach(db: Queryable, sessionId: string): Promise<void> {
  await db.query('DELETE FROM outreach WHERE session_id = $1', [sessionId]);
  await db.query('DELETE FROM drafts WHERE session_id = $1', [sessionId]);
}

export async function loadPool(db: Queryable): Promise<{ startups: Startup[]; founders: Founder[] }> {
  const [startupRows, founderRows] = await Promise.all([
    db.query('SELECT * FROM startups ORDER BY name'),
    db.query('SELECT * FROM founders ORDER BY name'),
  ]);
  return {
    startups: startupRows.rows.map(mapStartupRow),
    founders: founderRows.rows.map(mapFounderRow),
  };
}

export async function getFounderWithStartup(db: Queryable, founderId: string): Promise<{ founder: Founder; startup: Startup } | null> {
  const result = await db.query(
    `SELECT f.*, s.id AS s_id, s.slug AS s_slug, s.name AS s_name, s.website AS s_website, s.domain AS s_domain,
            s.one_liner AS s_one_liner, s.description AS s_description, s.sectors AS s_sectors, s.tags AS s_tags,
            s.industry AS s_industry, s.city AS s_city, s.state AS s_state, s.country AS s_country,
            s.location_raw AS s_location_raw, s.remote_friendly AS s_remote_friendly, s.accelerator AS s_accelerator,
            s.batch AS s_batch, s.batch_year AS s_batch_year, s.stage AS s_stage, s.team_size AS s_team_size,
            s.is_hiring AS s_is_hiring, s.top_company AS s_top_company, s.signals AS s_signals,
            s.curation_note AS s_curation_note, s.source_name AS s_source_name, s.source_url AS s_source_url,
            s.source_index_url AS s_source_index_url, s.fetched_at AS s_fetched_at
       FROM founders f JOIN startups s ON s.id = f.startup_id WHERE f.id = $1`,
    [founderId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const startupRow: Record<string, unknown> = { id: row.s_id };
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('s_')) startupRow[key.slice(2)] = value;
  }
  return { founder: mapFounderRow(row), startup: mapStartupRow(startupRow) };
}

export async function logEvent(db: Queryable, sessionId: string, type: string, payload: Record<string, unknown> = {}): Promise<void> {
  try {
    await db.query('INSERT INTO events (session_id, type, payload) VALUES ($1, $2, $3)', [sessionId, type, JSON.stringify(payload)]);
  } catch (err) {
    console.warn(`[events] could not record ${type}:`, (err as Error).message);
  }
}
