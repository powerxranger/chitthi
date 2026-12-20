import type { GroundedFact } from './core/emailCompose.js';
import type { FounderMatch, MatchBand, MatchBreakdown, MatchReason } from './core/matching.js';
import type { Founder, Startup } from './core/types.js';
import { dateOnly, isoDate } from './db.js';

export function startupSummary(startup: Startup) {
  return {
    id: startup.id,
    name: startup.name,
    oneLiner: startup.oneLiner,
    website: startup.website,
    sectors: startup.sectors,
    tags: startup.tags,
    city: startup.city,
    state: startup.state,
    stage: startup.stage,
    teamSize: startup.teamSize,
    isHiring: startup.isHiring,
    batch: startup.batch,
    batchYear: startup.batchYear,
    accelerator: startup.accelerator,
    signals: startup.signals,
    curationNote: startup.curationNote,
    sourceName: startup.sourceName,
    sourceUrl: startup.sourceUrl,
  };
}

export function startupDetail(startup: Startup) {
  return {
    ...startupSummary(startup),
    description: startup.description,
    industry: startup.industry,
    remoteFriendly: startup.remoteFriendly,
    locationRaw: startup.locationRaw,
    sourceIndexUrl: startup.sourceIndexUrl,
    fetchedAt: startup.fetchedAt,
  };
}

/** Founder fields safe for list views (no email candidate). */
export function founderSummary(founder: Founder) {
  return {
    id: founder.id,
    name: founder.name,
    firstName: founder.firstName,
    role: founder.role,
    roleKind: founder.roleKind,
    bio: founder.bio,
    linkedinUrl: founder.linkedinUrl,
    twitterUrl: founder.twitterUrl,
    sourceName: founder.sourceName,
    sourceUrl: founder.sourceUrl,
  };
}

/** Derived email candidate shown on the profile view, always with its confidence and caveat. */
export function founderEmailInfo(founder: Founder) {
  const candidate = founder.email ?? null;
  const status = candidate ? founder.emailStatus || 'mx_ok' : 'not_found';
  let note: string | null = null;
  if (candidate) {
    note =
      status === 'verified'
        ? 'Mailbox confirmed by the verification provider (SMTP check, no message sent).'
        : "Pattern guess from the founder's public name and company domain. The domain has a mail server (MX), but this inbox has not been verified. Never used as a send-to address in this demo.";
  }
  return {
    candidate,
    pattern: candidate ? founder.emailPattern ?? null : null,
    status,
    confidence: candidate ? founder.emailConfidence ?? 'low' : null,
    note,
    source: candidate ? founder.emailSource ?? null : null,
    checkedAt: candidate ? founder.emailCheckedAt ?? null : null,
  };
}

export function founderDetail(founder: Founder) {
  return {
    ...founderSummary(founder),
    email: founderEmailInfo(founder),
  };
}

export interface MatchDto {
  founderId: string;
  score: number;
  band: MatchBand;
  breakdown: MatchBreakdown;
  reasons: MatchReason[];
  matchedConcepts: string[];
  founder: ReturnType<typeof founderSummary>;
  startup: ReturnType<typeof startupSummary>;
}

export function matchSummary(match: FounderMatch): MatchDto {
  return {
    founderId: match.founderId,
    score: match.score,
    band: match.band,
    breakdown: match.breakdown,
    reasons: match.reasons,
    matchedConcepts: match.matchedConcepts,
    founder: founderSummary(match.founder),
    startup: startupSummary(match.startup),
  };
}

export interface DraftDto {
  id: string;
  founderId: string;
  startupId: string;
  subject: string;
  body: string;
  tone: string;
  grounded: GroundedFact[];
  generator: string;
  editedByUser: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  founder: ReturnType<typeof founderSummary>;
  startup: ReturnType<typeof startupSummary>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function draftDto(row: any, founder: Founder, startup: Startup): DraftDto {
  return {
    id: row.id,
    founderId: row.founder_id,
    startupId: founder.startupId,
    subject: row.subject,
    body: row.body,
    tone: row.tone,
    grounded: row.grounded ?? [],
    generator: row.generator,
    editedByUser: Boolean(row.edited_by_user),
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
    founder: founderSummary(founder),
    startup: startupSummary(startup),
  };
}

export function outreachRecord(row: any) {
  return {
    founderId: row.founder_id,
    status: row.status,
    sentTo: row.sent_to ?? null,
    sentAt: isoDate(row.sent_at),
    sentVia: row.sent_via ?? null,
    note: row.note ?? null,
    followUpAt: dateOnly(row.follow_up_at),
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
