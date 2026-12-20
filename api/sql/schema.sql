-- Chitthi database schema (PostgreSQL 15+)
-- Applied by api/scripts/migrate.mjs. Idempotent: safe to run on every deploy.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Shared, read-only startup/founder database (seeded from data/*.json)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS startups (
  id                TEXT PRIMARY KEY,
  slug              TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  website           TEXT NOT NULL,
  domain            TEXT NOT NULL,
  one_liner         TEXT NOT NULL,
  description       TEXT NOT NULL,
  sectors           TEXT[] NOT NULL DEFAULT '{}',
  tags              TEXT[] NOT NULL DEFAULT '{}',
  industry          TEXT,
  city              TEXT,
  state             TEXT,
  country           TEXT NOT NULL DEFAULT 'India',
  location_raw      TEXT NOT NULL,
  remote_friendly   BOOLEAN NOT NULL DEFAULT FALSE,
  accelerator       TEXT NOT NULL,
  batch             TEXT,
  batch_year        INTEGER,
  stage             TEXT,
  team_size         INTEGER,
  is_hiring         BOOLEAN,
  top_company       BOOLEAN NOT NULL DEFAULT FALSE,
  signals           TEXT[] NOT NULL DEFAULT '{}',
  curation_note     TEXT,
  source_name       TEXT NOT NULL,
  source_url        TEXT NOT NULL,
  source_index_url  TEXT,
  fetched_at        DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Some sources (Blume) do not publish a funding stage; allow unknown rather than inventing one.
ALTER TABLE startups ALTER COLUMN stage DROP NOT NULL;

CREATE TABLE IF NOT EXISTS founders (
  id                TEXT PRIMARY KEY,
  startup_id        TEXT NOT NULL REFERENCES startups(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  first_name        TEXT NOT NULL,
  role              TEXT NOT NULL,
  role_kind         TEXT NOT NULL DEFAULT 'Founder',
  bio               TEXT,
  linkedin_url      TEXT,
  twitter_url       TEXT,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  source_name       TEXT NOT NULL,
  source_url        TEXT NOT NULL,
  fetched_at        DATE,
  -- Founder-email enrichment (populated by the email approach script; never guessed as verified)
  email             TEXT,
  email_pattern     TEXT,
  email_status      TEXT,           -- pattern_guess | mx_ok | smtp_verified | verified | not_found
  email_confidence  TEXT,           -- high | medium | low
  email_source      TEXT,
  email_checked_at  DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS founders_startup_id_idx ON founders(startup_id);

-- ---------------------------------------------------------------------------
-- Per-browser anonymous sessions (X-Client-Id UUID header from the web app)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id            UUID PRIMARY KEY,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One profile per session. Everything the reviewer edits here is persisted.
CREATE TABLE IF NOT EXISTS profiles (
  session_id          UUID PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  full_name           TEXT NOT NULL,
  headline            TEXT,
  email               TEXT,             -- the ONLY address the app will test-send to
  location            TEXT,
  hometown            TEXT,
  college             TEXT,
  major               TEXT,
  graduation_year     INTEGER,
  links               JSONB NOT NULL DEFAULT '{}'::jsonb,      -- {github, linkedin, portfolio}
  experience          JSONB NOT NULL DEFAULT '[]'::jsonb,      -- [{company, role, period, summary}]
  skills              TEXT[] NOT NULL DEFAULT '{}',
  interests           TEXT[] NOT NULL DEFAULT '{}',
  looking_for         TEXT,             -- role / intent, e.g. "Founding engineer internship"
  preferred_sectors   TEXT[] NOT NULL DEFAULT '{}',
  preferred_cities    TEXT[] NOT NULL DEFAULT '{}',
  answers             JSONB NOT NULL DEFAULT '{}'::jsonb,      -- {whatSpendTimeOn, ...}
  facts_meta          JSONB NOT NULL DEFAULT '{}'::jsonb,      -- provenance: {field: 'cv'|'answers'|'edited'}
  cv_filename         TEXT,
  is_sample           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One email draft per session + founder. Edits persist; regeneration overwrites generated fields.
CREATE TABLE IF NOT EXISTS drafts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  founder_id      TEXT NOT NULL REFERENCES founders(id) ON DELETE CASCADE,
  subject         TEXT NOT NULL,
  body            TEXT NOT NULL,
  tone            TEXT NOT NULL DEFAULT 'concise',
  grounded        JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{claim, source}]
  generator       TEXT NOT NULL DEFAULT 'template',     -- template | deepseek
  edited_by_user  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, founder_id)
);

-- One outreach row per session + founder. Created when a draft is created; status moves forward from there.
CREATE TABLE IF NOT EXISTS outreach (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id           UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  founder_id           TEXT NOT NULL REFERENCES founders(id) ON DELETE CASCADE,
  draft_id             UUID REFERENCES drafts(id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'test_sent', 'replied', 'no_reply')),
  sent_to              TEXT,
  sent_at              TIMESTAMPTZ,
  sent_via             TEXT CHECK (sent_via IN ('resend', 'dry_run')),
  provider_message_id  TEXT,
  note                 TEXT,
  follow_up_at         DATE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, founder_id)
);
CREATE INDEX IF NOT EXISTS outreach_session_idx ON outreach(session_id);
ALTER TABLE outreach ADD COLUMN IF NOT EXISTS sent_via TEXT;

-- Lightweight activity log (useful for smoke tests and debugging; not shown as an analytics product).
CREATE TABLE IF NOT EXISTS events (
  id          BIGSERIAL PRIMARY KEY,
  session_id  UUID REFERENCES sessions(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_session_idx ON events(session_id);
