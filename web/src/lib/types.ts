export type Band = 'Strong' | 'Good' | 'Possible';
export type Tone = 'concise' | 'warm';
export type OutreachStatus = 'draft' | 'test_sent' | 'replied' | 'no_reply';

export interface GroundedFact {
  id: string;
  text: string;
  source: 'profile' | 'founder' | 'startup';
  field: string;
}

export interface MatchReason {
  id: string;
  label: string;
  detail: string;
  evidence: string[];
  weight: number;
}

export interface Breakdown {
  domain: number;
  sector: number;
  background: number;
  role: number;
  total: number;
}

export interface FounderSummary {
  id: string;
  name: string;
  firstName: string;
  role: string;
  roleKind: string;
  bio: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  sourceName: string;
  sourceUrl: string;
}

export interface FounderEmailInfo {
  candidate: string | null;
  pattern: string | null;
  status: string;
  confidence: string | null;
  note: string | null;
  source: string | null;
  checkedAt: string | null;
}

export interface FounderDetail extends FounderSummary {
  email: FounderEmailInfo;
}

export interface StartupSummary {
  id: string;
  name: string;
  oneLiner: string;
  website: string;
  sectors: string[];
  tags: string[];
  city: string | null;
  state: string | null;
  stage: 'Early' | 'Growth' | null;
  teamSize: number | null;
  isHiring: boolean | null;
  batch: string | null;
  batchYear: number | null;
  accelerator: string;
  signals: string[];
  curationNote: string | null;
  sourceName: string;
  sourceUrl: string;
}

export interface StartupDetail extends StartupSummary {
  description: string;
  industry: string | null;
  remoteFriendly: boolean;
  locationRaw: string;
  sourceIndexUrl?: string | null;
  fetchedAt: string | null;
}

export interface MatchDto {
  founderId: string;
  score: number;
  band: Band;
  breakdown: Breakdown;
  reasons: MatchReason[];
  matchedConcepts: string[];
  founder: FounderSummary;
  startup: StartupSummary;
}

export interface MatchCounts {
  all: number;
  strong: number;
  good: number;
  possible: number;
}

export interface MatchListResponse {
  total: number;
  filteredTotal: number;
  limit: number;
  offset: number;
  counts: MatchCounts;
  matches: MatchDto[];
  profileUpdatedAt: string | null;
}

export interface FounderResponse {
  founder: FounderDetail;
  startup: StartupDetail;
  match: {
    founderId: string;
    score: number;
    band: Band;
    breakdown: Breakdown;
    reasons: MatchReason[];
    matchedConcepts: string[];
  };
  cofounders: FounderSummary[];
}

export interface ExperienceEntry {
  company: string;
  role: string;
  period?: string | null;
  summary?: string | null;
}

export interface ProfileLinks {
  github?: string | null;
  linkedin?: string | null;
  portfolio?: string | null;
}

export interface ProfileAnswers {
  whatSpendTimeOn?: string | null;
}

export interface Profile {
  fullName: string;
  headline?: string | null;
  email?: string | null;
  location?: string | null;
  hometown?: string | null;
  college?: string | null;
  major?: string | null;
  graduationYear?: number | null;
  links?: ProfileLinks;
  experience?: ExperienceEntry[];
  skills?: string[];
  interests?: string[];
  lookingFor?: string | null;
  preferredSectors?: string[];
  preferredCities?: string[];
  answers?: ProfileAnswers;
  factsMeta?: Record<string, string>;
  cvFilename?: string | null;
  isSample?: boolean;
}

export interface CvUploadResponse {
  filename: string;
  patch: Partial<Profile>;
  facts: string[];
}

export interface DraftDto {
  id: string;
  founderId: string;
  startupId: string;
  subject: string;
  body: string;
  tone: Tone;
  grounded: GroundedFact[];
  generator: string;
  editedByUser: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  founder: FounderSummary;
  startup: StartupSummary;
}

export interface DraftResponse {
  draft: DraftDto;
  polish: {
    available: boolean;
    applied: boolean;
    usage?: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      cacheHitTokens?: number;
      cacheMissTokens?: number;
    };
  };
}

export interface OutreachRecord {
  founderId: string;
  status: OutreachStatus;
  sentTo: string | null;
  sentAt: string | null;
  sentVia: 'resend' | 'dry_run' | null;
  note: string | null;
  followUpAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OutreachRow extends OutreachRecord {
  founderName: string;
  founderRole: string;
  startupId: string;
  startupName: string;
  draftId: string | null;
  subject: string | null;
  tone: string | null;
}

export interface OutreachCounts {
  total: number;
  draft: number;
  testSent: number;
  replied: number;
  noReply: number;
}

export interface OutreachResponse {
  rows: OutreachRow[];
  counts: OutreachCounts;
}

export interface TestSendResponse {
  outreach: OutreachRecord;
  delivery: 'resend' | 'dry_run';
  message: string;
}

export interface MetaResponse {
  dataset: {
    startups: number;
    founders: number;
    foundersWithEmailCandidate: number;
    byAccelerator: { name: string; startups: number }[];
    latestFetch: string | null;
  };
  features: {
    aiPolish: boolean;
    emailDelivery: 'resend' | 'dry_run';
  };
  sectors: string[];
  demoPolicy: string;
}

export interface DraftGeneratePayload {
  founderId: string;
  tone?: Tone;
  variant?: number;
  polish?: boolean;
}

export interface DraftPatchPayload {
  subject?: string;
  body?: string;
  tone?: Tone;
}

export interface OutreachPatchPayload {
  status?: OutreachStatus;
  note?: string | null;
  followUpAt?: string | null;
}
