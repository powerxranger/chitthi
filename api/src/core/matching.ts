import { extractConceptLabels, extractDomainConcepts, isSkillLabel, labelForSentence } from './lexicon.js';
import {
  citiesMatch,
  cityKey,
  clamp,
  contentTokens,
  escapeRegExp,
  INTEREST_STOPWORDS,
  joinList,
  stripTrailingPunctuation,
  uniqueStrings,
} from './text.js';
import type { Founder, Profile, Startup } from './types.js';

export interface MatchReason {
  id: string;
  label: string;
  detail: string;
  evidence: string[];
  weight: number;
}

export interface MatchBreakdown {
  /** Skill / domain overlap with what the startup does (0–45). */
  domain: number;
  /** Alignment with the sectors the user said they want (0–15). */
  sector: number;
  /** Factual common ground: city, shared college/company, shared interests (0–20). */
  background: number;
  /** Intent + access: hiring, team size, stage, preferred city (0–20). */
  role: number;
  total: number;
}

export type MatchBand = 'Strong' | 'Good' | 'Possible';

export interface FounderMatch {
  founderId: string;
  founder: Founder;
  startup: Startup;
  score: number;
  band: MatchBand;
  breakdown: MatchBreakdown;
  reasons: MatchReason[];
  matchedConcepts: string[];
}

interface ConceptWeight {
  label: string;
  weight: number;
  isSkill: boolean;
}

function addConcept(map: Map<string, ConceptWeight>, key: string, label: string, weight: number, isSkill: boolean) {
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { label, weight, isSkill });
    return;
  }
  existing.weight = Math.max(existing.weight, weight);
  existing.isSkill = existing.isSkill || isSkill;
}

/** Canonical concepts + weights the profile brings, plus free-form skills outside the lexicon. */
function buildProfileConcepts(profile: Profile): { concepts: Map<string, ConceptWeight>; rawSkills: string[] } {
  const concepts = new Map<string, ConceptWeight>();
  const rawSkills: string[] = [];

  const addFromText = (text: string | null | undefined, weight: number) => {
    for (const c of extractConceptLabels(text || '')) {
      addConcept(concepts, c.key, c.label, weight, isSkillLabel(c.label));
    }
  };

  for (const rawSkill of profile.skills || []) {
    const value = rawSkill.trim();
    if (!value) continue;
    const mapped = extractConceptLabels(value);
    if (mapped.length > 0) {
      for (const c of mapped) addConcept(concepts, c.key, c.label, 3, isSkillLabel(c.label));
    } else {
      rawSkills.push(value);
    }
  }
  for (const exp of profile.experience || []) {
    addFromText([exp.role, exp.summary, exp.company].filter(Boolean).join(' '), 2);
  }
  addFromText(profile.lookingFor || '', 2);
  for (const interest of profile.interests || []) addFromText(interest, 1.5);
  addFromText(profile.answers?.whatSpendTimeOn || '', 1.25);
  addFromText(profile.headline || '', 1);

  return { concepts, rawSkills: uniqueStrings(rawSkills) };
}

/** Concepts the startup brings from its sectors, tags, one-liner and description. */
function buildStartupConcepts(startup: Startup): Map<string, ConceptWeight> {
  const concepts = new Map<string, ConceptWeight>();
  const addFromText = (text: string | null | undefined, weight: number, couldBeSkill = true) => {
    for (const c of extractConceptLabels(text || '')) {
      const isSkill = couldBeSkill && isSkillLabel(c.label);
      const existing = concepts.get(c.key);
      if (existing) {
        existing.weight = Math.min(3, existing.weight + weight);
        existing.isSkill = existing.isSkill || isSkill;
      } else {
        concepts.set(c.key, { label: c.label, weight, isSkill });
      }
    }
  };

  // Sectors are controlled values; map them to canonical concepts with a strong weight.
  for (const sector of startup.sectors || []) {
    const mapped = extractDomainConcepts(sector);
    for (const c of mapped) {
      const existing = concepts.get(c.key);
      if (existing) existing.weight = Math.min(3, Math.max(existing.weight, 2.5));
      else concepts.set(c.key, { label: c.label, weight: 2.5, isSkill: false });
    }
  }
  addFromText((startup.tags || []).join(' '), 2, false);
  addFromText(startup.oneLiner, 1.5);
  addFromText(startup.name, 1);
  addFromText(startup.description, 0.75, false);
  return concepts;
}

function phraseIn(haystack: string | null | undefined, phrase: string | null | undefined): boolean {
  if (!haystack || !phrase) return false;
  const clean = phrase.trim();
  if (clean.length < 3) return false;
  return new RegExp(`(?<![a-z0-9])${escapeRegExp(clean)}(?![a-z0-9])`, 'i').test(haystack);
}

function affiliations(profile: Profile): string[] {
  const items: string[] = [];
  if (profile.college) items.push(profile.college);
  for (const exp of profile.experience || []) {
    if (exp.company) items.push(exp.company);
  }
  return uniqueStrings(items).filter((value) => value.length >= 3 && !/^(self|freelance|none|n\/a)$/i.test(value));
}

function sharedInterests(profile: Profile, founder: Founder): { token: string; display: string }[] {
  if (!founder.bio) return [];
  const hay = founder.bio.toLowerCase();
  const tokens: string[] = [];
  for (const interest of profile.interests || []) tokens.push(...contentTokens(interest, INTEREST_STOPWORDS));
  tokens.push(...contentTokens(profile.answers?.whatSpendTimeOn || '', INTEREST_STOPWORDS));
  const unique = uniqueStrings(tokens).filter((t) => t.length >= 4);
  const found: { token: string; display: string }[] = [];
  for (const token of unique) {
    if (!new RegExp(`(?<![a-z0-9])${escapeRegExp(token)}(?![a-z0-9])`, 'i').test(hay)) continue;
    const phrase =
      [...(profile.interests || []), profile.answers?.whatSpendTimeOn || '']
        .filter(Boolean)
        .find((value) => new RegExp(`\\b${escapeRegExp(token)}\\b`, 'i').test(value)) || token;
    found.push({ token, display: stripTrailingPunctuation(phrase.replace(/\s+/g, ' ')) });
    if (found.length >= 2) break;
  }
  return found;
}

export function scoreMatch(profile: Profile, founder: Founder, startup: Startup): FounderMatch {
  const profileConcepts = buildProfileConcepts(profile);
  const startupConcepts = buildStartupConcepts(startup);

  // 1. Domain / skill overlap (0–45)
  const matched: { key: string; label: string; weight: number; isSkill: boolean }[] = [];
  const startupHaystack = [startup.oneLiner, startup.description, ...(startup.tags || []), ...(startup.sectors || [])].join(' ');
  for (const [key, p] of profileConcepts.concepts) {
    const s = startupConcepts.get(key);
    if (!s) continue;
    matched.push({ key, label: p.label, weight: Math.min(p.weight, s.weight, 3), isSkill: p.isSkill });
  }
  for (const rawSkill of profileConcepts.rawSkills) {
    if (phraseIn(startupHaystack, rawSkill)) {
      matched.push({ key: `raw:${rawSkill.toLowerCase()}`, label: rawSkill, weight: 2, isSkill: true });
    }
  }
  matched.sort((a, b) => b.weight - a.weight || Number(b.isSkill) - Number(a.isSkill) || a.label.localeCompare(b.label));
  const rawOverlap = matched.reduce((sum, m) => sum + m.weight, 0);
  const domain = clamp(Math.round((rawOverlap / 5) * 45), 0, 45);
  const matchedConcepts = uniqueStrings(matched.map((m) => m.label));

  // 2. Stated sector preference (0–15)
  const prefs = (profile.preferredSectors || []).map((sector) => sector.trim()).filter(Boolean);
  const sectorHits = prefs.filter((pref) => (startup.sectors || []).some((sector) => sector.toLowerCase() === pref.toLowerCase()));
  const sector = prefs.length > 0 ? (sectorHits.length > 0 ? 15 : 0) : matched.length > 0 ? 8 : 3;

  // 3. Factual common ground (0–20)
  const reasons: MatchReason[] = [];
  let background = 0;
  const sameCity = citiesMatch(profile.location, startup.city);
  if (sameCity) {
    background += 8;
    reasons.push({
      id: 'city',
      label: 'Same city',
      detail: `You're in ${startup.city}; ${startup.name} is based there too.`,
      evidence: [startup.city || ''],
      weight: 70,
    });
  } else if ((profile.preferredCities || []).some((city) => citiesMatch(city, startup.city))) {
    reasons.push({
      id: 'preferred_city',
      label: 'City on your list',
      detail: `You'd work in ${startup.city}, and ${startup.name} is based there.`,
      evidence: [startup.city || ''],
      weight: 55,
    });
  }

  const sharedAffiliation = affiliations(profile).find((aff) => phraseIn(founder.bio, aff));
  if (sharedAffiliation) {
    background += 8;
    reasons.push({
      id: 'affiliation',
      label: 'Shared background',
      detail: `Your time at ${sharedAffiliation} also shows up in ${founder.firstName}'s public background.`,
      evidence: [sharedAffiliation],
      weight: 74,
    });
  }

  const interests = sharedInterests(profile, founder);
  for (const hit of interests) {
    background += 2;
    reasons.push({
      id: `interest:${hit.token}`,
      label: `Shared interest: ${hit.display}`,
      detail: `You mentioned ${hit.display}; it also comes up in ${founder.firstName}'s background.`,
      evidence: [hit.token],
      weight: 64,
    });
  }
  background = clamp(background, 0, 20);

  // 4. Intent + access (0–20)
  let role = 0;
  if (startup.isHiring === true) role += 5;
  if (startup.teamSize !== null && startup.teamSize !== undefined) {
    if (startup.teamSize <= 10) role += 6;
    else if (startup.teamSize <= 30) role += 4;
    else if (startup.teamSize <= 100) role += 2;
  } else {
    role += 2; // unknown team size: neutral rather than invented
  }
  if (startup.stage === 'Early') role += 4;
  else if (startup.stage === 'Growth') role += 1;
  else role += 2; // unknown stage: neutral
  const wantedCity = (profile.preferredCities || []).some((city) => citiesMatch(city, startup.city));
  if (wantedCity) role += 5;
  role = clamp(role, 0, 20);

  if (startup.isHiring === true) {
    reasons.push({
      id: 'hiring',
      label: 'Actively hiring',
      detail: `${startup.name} is listed as hiring${startup.batch ? ` (${startup.batch})` : ''}.`,
      evidence: ['isHiring'],
      weight: 60,
    });
  }
  if (startup.teamSize !== null && startup.teamSize !== undefined && startup.teamSize <= 15) {
    reasons.push({
      id: 'small_team',
      label: 'Small, early team',
      detail: `A team of ${startup.teamSize}${startup.batch ? ` · ${startup.batch}` : ''}${startup.city ? ` · ${startup.city}` : ''}.`,
      evidence: ['teamSize'],
      weight: 50,
    });
  } else if (startup.stage === 'Early' && startup.isHiring !== true) {
    reasons.push({
      id: 'early_stage',
      label: 'Early-stage',
      detail: `Early-stage${startup.batch ? ` (${startup.batch})` : ''}${startup.city ? ` in ${startup.city}` : ''}.`,
      evidence: ['stage'],
      weight: 45,
    });
  }

  // Overlap + sector reasons are added first so the strongest evidence leads.
  const domainReason: MatchReason[] = [];
  if (matched.length > 0) {
    // Prefer specific skills and domain concepts; generic "AI" is only shown when nothing more specific matched.
    const specific = [...matched.filter((m) => m.isSkill && m.label !== 'AI'), ...matched.filter((m) => !m.isSkill)];
    const chosen = (specific.length > 0 ? specific : matched).slice(0, 3);
    const labels = chosen.map((m) => labelForSentence(m.label));
    const company = stripTrailingPunctuation(startup.oneLiner || startup.name);
    domainReason.push({
      id: 'domain',
      label: chosen.some((m) => m.isSkill) ? 'Skill fit' : 'Domain fit',
      detail: `There's a clear overlap with ${startup.name} — ${company}: ${joinList(uniqueStrings(labels))}.`,
      evidence: uniqueStrings(labels),
      weight: 100,
    });
  }
  if (prefs.length > 0 && sectorHits.length > 0) {
    domainReason.push({
      id: 'sector',
      label: 'Sector you want',
      detail: `You're targeting ${sectorHits[0]}, which is ${startup.name}'s space.`,
      evidence: sectorHits,
      weight: 82,
    });
  }

  const allReasons = [...domainReason, ...reasons].sort((a, b) => b.weight - a.weight);
  const topReasons = allReasons.slice(0, 3);
  if (topReasons.length === 0) {
    topReasons.push({
      id: 'explore',
      label: 'Worth a look',
      detail: `No direct overlap found yet; included for breadth in ${startup.sectors[0] || 'this space'}.`,
      evidence: [startup.sectors[0] || ''],
      weight: 1,
    });
  }

  const total = clamp(domain + sector + background + role, 0, 100);
  const band: MatchBand = total >= 74 ? 'Strong' : total >= 52 ? 'Good' : 'Possible';

  return {
    founderId: founder.id,
    founder,
    startup,
    score: total,
    band,
    breakdown: { domain, sector, background, role, total },
    reasons: topReasons,
    matchedConcepts,
  };
}

/** Rank every active founder whose startup is present, best first. Deterministic tie-breaking. */
export function rankFounders(profile: Profile, startups: Startup[], founders: Founder[]): FounderMatch[] {
  const startupById = new Map(startups.map((startup) => [startup.id, startup]));
  const matches: FounderMatch[] = [];
  for (const founder of founders) {
    if (!founder.isActive) continue;
    const startup = startupById.get(founder.startupId);
    if (!startup) continue;
    matches.push(scoreMatch(profile, founder, startup));
  }
  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.reasons.length !== a.reasons.length) return b.reasons.length - a.reasons.length;
    return a.founder.name.localeCompare(b.founder.name, 'en') || a.founder.id.localeCompare(b.founder.id, 'en');
  });
  return matches;
}

/** Convenience for tests / callers that only need the city key logic. */
export { cityKey };
