export const SECTORS = [
  'AI & ML',
  'Fintech',
  'Health & Bio',
  'Edtech',
  'Developer Tools',
  'SaaS & B2B',
  'Consumer & Marketplace',
  'Climate & Energy',
  'Hardware & Deep Tech',
  'Logistics & Mobility',
  'PropTech & Real Estate',
] as const;

export type Sector = (typeof SECTORS)[number];

export type Stage = 'Early' | 'Growth';

export interface Startup {
  id: string;
  slug: string;
  name: string;
  website: string;
  domain: string;
  oneLiner: string;
  description: string;
  sectors: string[];
  tags: string[];
  industry: string | null;
  city: string | null;
  state: string | null;
  country: string;
  locationRaw: string;
  remoteFriendly: boolean;
  accelerator: string;
  batch: string | null;
  batchYear: number | null;
  stage: Stage | null;
  teamSize: number | null;
  isHiring: boolean | null;
  topCompany: boolean;
  signals: string[];
  curationNote: string | null;
  sourceName: string;
  sourceUrl: string;
  sourceIndexUrl?: string | null;
  fetchedAt: string | null;
}

export type EmailStatus = 'pattern_guess' | 'mx_ok' | 'smtp_verified' | 'verified' | 'not_found';
export type EmailConfidence = 'high' | 'medium' | 'low';

export interface Founder {
  id: string;
  startupId: string;
  name: string;
  firstName: string;
  role: string;
  roleKind: string;
  bio: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  isActive: boolean;
  sourceName: string;
  sourceUrl: string;
  fetchedAt: string | null;
  email?: string | null;
  emailPattern?: string | null;
  emailStatus?: EmailStatus | string | null;
  emailConfidence?: EmailConfidence | string | null;
  emailSource?: string | null;
  emailCheckedAt?: string | null;
}

export interface ProfileLinks {
  github?: string | null;
  linkedin?: string | null;
  portfolio?: string | null;
}

export interface ExperienceEntry {
  company: string;
  role: string;
  period?: string | null;
  summary?: string | null;
}

export interface ProfileAnswers {
  whatSpendTimeOn?: string | null;
  [key: string]: string | null | undefined;
}

export type FactSource = 'cv' | 'answers' | 'edited' | 'sample';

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
  factsMeta?: Record<string, FactSource>;
  cvFilename?: string | null;
  isSample?: boolean;
}

export type Tone = 'concise' | 'warm';

export type OutreachStatus = 'draft' | 'test_sent' | 'replied' | 'no_reply';
