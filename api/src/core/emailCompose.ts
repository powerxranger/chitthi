import { joinList, lowerFirst, stripTrailingPunctuation, wordCount } from './text.js';
import type { FounderMatch } from './matching.js';
import type { Founder, Profile, Startup, Tone } from './types.js';

export interface GroundedFact {
  id: string;
  text: string;
  source: 'profile' | 'founder' | 'startup';
  field: string;
}

export interface ComposedEmail {
  subject: string;
  body: string;
  grounded: GroundedFact[];
  tone: Tone;
  variant: number;
  generator: 'template';
  wordCount: number;
}

export interface ComposeInput {
  profile: Profile;
  founder: Founder;
  startup: Startup;
  match: FounderMatch;
  tone?: Tone;
  variant?: number;
}

const MAX_SUBJECT = 78;

function emailify(text: string): string {
  return text.replace(/\s*[·|]\s*/g, ', ').replace(/\s+/g, ' ').trim();
}

function truncateWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:–—-]+$/u, '')}…`;
}

function headlineFromProfile(profile: Profile): string | null {
  const bits: string[] = [];
  if (profile.college) bits.push(profile.major ? `${profile.major} at ${profile.college}` : profile.college);
  if (profile.graduationYear) bits.push(`Class of ${profile.graduationYear}`);
  if (bits.length > 0) return bits.join(' · ');
  if (profile.lookingFor) return profile.lookingFor;
  return null;
}

function roleDescriptor(profile: Profile): string {
  const major = (profile.major || '').toLowerCase();
  const year = profile.graduationYear ? `${profile.graduationYear}` : '';
  if (/computer science|\bcs\b|software/.test(major)) return 'CS student';
  if (major) return `${profile.major} student`;
  if (year) return 'Student';
  return 'Builder';
}

function subjectHook(match: FounderMatch): { hook: string; kind: 'affiliation' | 'interest' | 'city' | 'sector' | 'concept' | 'none' } {
  const reasons = match.reasons;
  const affiliation = reasons.find((r) => r.id === 'affiliation');
  if (affiliation) return { hook: affiliation.evidence[0] || 'Shared background', kind: 'affiliation' };
  const interest = reasons.find((r) => r.id.startsWith('interest:'));
  if (interest) return { hook: interest.label.replace(/^Shared interest:\s*/i, ''), kind: 'interest' };
  const city = reasons.find((r) => r.id === 'city');
  if (city) return { hook: match.startup.city || 'Same city', kind: 'city' };
  const sector = reasons.find((r) => r.id === 'sector');
  if (sector && sector.evidence[0]) return { hook: sector.evidence[0], kind: 'sector' };
  const specificHook = match.matchedConcepts.find((concept) => concept !== 'AI');
  if (specificHook) return { hook: specificHook, kind: 'concept' };
  if (match.matchedConcepts[0]) return { hook: match.matchedConcepts[0], kind: 'concept' };
  if (match.startup.sectors[0]) return { hook: match.startup.sectors[0], kind: 'sector' };
  return { hook: '', kind: 'none' };
}

function buildSubject(profile: Profile, match: FounderMatch, variant: number): string {
  const startup = match.startup;
  const { hook } = subjectHook(match);
  const descriptor = roleDescriptor(profile);
  const options: string[] = [];
  if (variant % 2 === 0) {
    if (hook) options.push(`${hook} · ${descriptor} interested in ${startup.name}`);
    options.push(`${startup.name} · quick question from a ${descriptor}`);
  } else {
    options.push(`${startup.name} · quick question from a ${descriptor}`);
    if (hook) options.push(`${hook} · ${descriptor} interested in ${startup.name}`);
  }
  for (const option of options) {
    if (option.length <= MAX_SUBJECT) return option;
  }
  return truncateWords(options[options.length - 1], MAX_SUBJECT);
}

function linksLine(profile: Profile): string | null {
  const links = profile.links || {};
  const parts: string[] = [];
  if (links.github) parts.push(`GitHub: ${links.github}`);
  if (links.linkedin) parts.push(`LinkedIn: ${links.linkedin}`);
  if (links.portfolio) parts.push(links.portfolio);
  return parts.length ? parts.join(' · ') : null;
}

/**
 * Deterministically draft a short, personalised email using only facts present on the profile,
 * the founder, the startup and the match reasons. Every fact used is returned in `grounded`.
 */
export function composeEmail(input: ComposeInput): ComposedEmail {
  const { profile, founder, startup, match } = input;
  const tone: Tone = input.tone === 'warm' ? 'warm' : 'concise';
  const variant = Number.isInteger(input.variant) ? Number(input.variant) : 0;
  const warm = tone === 'warm';

  const grounded: GroundedFact[] = [];
  const used = new Set<string>();
  const fact = (id: string, text: string | null | undefined, source: GroundedFact['source'], field: string): string => {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (clean && !used.has(id)) {
      used.add(id);
      grounded.push({ id, text: clean, source, field });
    }
    return clean;
  };

  const fullName = fact('profile.fullName', profile.fullName, 'profile', 'fullName');
  const firstName = founder.firstName || founder.name.split(/\s+/)[0];
  const startupName = fact('startup.name', startup.name, 'startup', 'name');
  const oneLiner = stripTrailingPunctuation(fact('startup.oneLiner', startup.oneLiner, 'startup', 'oneLiner'));
  const headlineRaw = profile.headline?.trim() || headlineFromProfile(profile);
  const headlineInline = headlineRaw ? lowerFirst(emailify(headlineRaw)) : '';
  const headline = headlineInline
    ? fact(profile.headline?.trim() ? 'profile.headline' : 'profile.headlineDerived', headlineInline, 'profile', profile.headline?.trim() ? 'headline' : 'college/major/graduationYear')
    : '';

  const reasons = match.reasons;
  const domainReason = reasons.find((r) => r.id === 'domain');
  const sectorReason = reasons.find((r) => r.id === 'sector');
  const affiliationReason = reasons.find((r) => r.id === 'affiliation');
  const interestReason = reasons.find((r) => r.id.startsWith('interest:'));
  const cityReason = reasons.find((r) => r.id === 'city');
  const preferredCityReason = reasons.find((r) => r.id === 'preferred_city');

  const paragraphs: string[] = [];

  // --- Opening: who you are + why this startup
  const greeting = variant % 2 === 0 ? `Hi ${firstName},` : `Hello ${firstName},`;
  const intro = variant % 2 === 0
    ? `I'm ${fullName}${headline ? ` — ${headline}` : ''}.`
    : `${fullName} here${headline ? ` — ${headline}` : ''}.`;

  const matchedForEmail = domainReason?.evidence?.slice(0, 3) || [];
  if (matchedForEmail.length > 0) {
    for (const label of matchedForEmail) fact(`profile.concept.${label.toLowerCase()}`, label, 'profile', 'skills/interests');
  }
  let whyThem: string;
  if (domainReason && matchedForEmail.length > 0) {
    if (variant % 2 === 0) {
      whyThem = `I came across ${startupName} — ${oneLiner} — and it stood out: my work with ${joinList(matchedForEmail)} sits close to that problem.`;
    } else {
      whyThem = `${startupName}'s work — ${oneLiner} — caught my eye because it overlaps with what I've been building with ${joinList(matchedForEmail)}.`;
    }
  } else if (sectorReason?.evidence[0]) {
    fact('profile.preferredSector', sectorReason.evidence[0], 'profile', 'preferredSectors');
    whyThem = `I came across ${startupName} — ${oneLiner} — and it stood out: ${sectorReason.evidence[0]} is exactly the space I want to build in.`;
  } else {
    whyThem = `I came across ${startupName} — ${oneLiner} — and wanted to reach out.`;
  }
  paragraphs.push(`${greeting}\n${intro} ${whyThem}`);

  // --- Common ground (only what is actually shared)
  let commonGround = '';
  if (affiliationReason?.evidence[0]) {
    const affiliation = fact('profile.affiliation', affiliationReason.evidence[0], 'profile', 'college/experience');
    const founderMention = fact('founder.bio', founder.bio, 'founder', 'bio');
    if (founderMention) {
      commonGround = variant % 2 === 0
        ? `I noticed we've both spent time at ${affiliation} — I'd love to hear how that shaped ${startupName}.`
        : `Seeing ${affiliation} come up in ${firstName}'s background felt like a good reason to write: I'd love to hear how it shaped ${startupName}.`;
    }
  } else if (interestReason) {
    const display = fact('profile.interest', interestReason.label.replace(/^Shared interest:\s*/i, ''), 'profile', 'interests');
    fact('founder.bio', founder.bio, 'founder', 'bio');
    commonGround = variant % 2 === 0
      ? `I also spend real time on ${lowerFirst(display)} — it comes up in ${firstName}'s background too.`
      : `Outside work and study, ${lowerFirst(display)} is where a lot of my time goes, and I noticed it shows up in ${firstName}'s background as well.`;
  } else if (cityReason && startup.city) {
    const city = fact('startup.city', startup.city, 'startup', 'city');
    fact('profile.location', profile.location, 'profile', 'location');
    commonGround = `Since we're both in ${city}, I'd love to make this a quick conversation.`;
  } else if (preferredCityReason && startup.city) {
    const city = fact('startup.city', startup.city, 'startup', 'city');
    fact('profile.preferredCities', city, 'profile', 'preferredCities');
    commonGround = `I'm targeting ${city}, so ${startupName} being based there stood out too.`;
  }

  for (const reason of reasons) {
    if (reason.id === 'hiring') fact('startup.isHiring', 'Actively hiring', 'startup', 'isHiring');
    if (reason.id === 'small_team' && startup.teamSize !== null) fact('startup.teamSize', String(startup.teamSize), 'startup', 'teamSize');
    if (reason.id === 'early_stage' || reason.id === 'small_team') {
      if (startup.batch) fact('startup.batch', startup.batch, 'startup', 'batch');
    }
  }

  // Warm tone adds one concrete, sourced line about the user's focus or the space they want to grow in.
  let warmLine = '';
  if (warm) {
    const spendTime = profile.answers?.whatSpendTimeOn?.trim();
    const sectorUsedInOpening = !(domainReason && matchedForEmail.length > 0) && Boolean(sectorReason?.evidence[0]);
    if (sectorReason?.evidence[0] && !sectorUsedInOpening) {
      fact('profile.preferredSector', sectorReason.evidence[0], 'profile', 'preferredSectors');
      warmLine = `${sectorReason.evidence[0]} is the space I want to grow in.`;
    } else if (spendTime) {
      const cleaned = stripTrailingPunctuation(spendTime);
      fact('profile.answers.whatSpendTimeOn', cleaned, 'profile', 'answers.whatSpendTimeOn');
      warmLine = `Outside work and study, I spend most of my time on ${lowerFirst(cleaned)}.`;
    }
  }

  const commonBits = [commonGround, warmLine].filter(Boolean);
  if (commonBits.length > 0) paragraphs.push(commonBits.join(' '));

  // --- Ask + sign-off
  const lookingFor = profile.lookingFor?.trim()
    ? fact('profile.lookingFor', stripTrailingPunctuation(profile.lookingFor.trim()), 'profile', 'lookingFor')
    : '';
  let ask: string;
  if (warm) {
    ask = lookingFor
      ? `I'm looking for ${lowerFirst(lookingFor)}. Would you be open to a 15-minute call next week to talk about where I could help at ${startupName}? If someone else on the team is the right person, I'd appreciate a pointer.`
      : `I'd love to hear whether ${startupName} is open to a conversation about where I could contribute. If someone else on the team is the right person, I'd appreciate a pointer.`;
  } else if (lookingFor) {
    ask = `I'm looking for ${lowerFirst(lookingFor)}. Would you be open to a 15-minute call next week to talk about where I could help ${startupName}?`;
  } else {
    ask = `Would you be open to a short call next week to talk about where I could help ${startupName}?`;
  }
  paragraphs.push(ask);

  const links = linksLine(profile);
  if (links) fact('profile.links', links, 'profile', 'links');
  const signOff = `Best,\n${fullName}${links ? `\n${links}` : ''}`;

  const body = `${paragraphs.join('\n\n')}\n\n${signOff}`;
  const subject = buildSubject(profile, match, variant);
  fact('profile.fullName', fullName, 'profile', 'fullName');

  return {
    subject,
    body,
    grounded,
    tone,
    variant,
    generator: 'template',
    wordCount: wordCount(`${subject} ${body}`),
  };
}

/** Quick sanity checks used by the API before returning/sending a draft. */
export function draftProblems(email: Pick<ComposedEmail, 'subject' | 'body'>): string[] {
  const problems: string[] = [];
  const subject = email.subject.trim();
  const body = email.body.trim();
  if (!subject) problems.push('Subject is empty.');
  if (subject.length > 90) problems.push('Subject is longer than 90 characters.');
  if (/[\r\n]/.test(subject)) problems.push('Subject must be a single line.');
  if (!body) problems.push('Email body is empty.');
  if (/\bundefined\b|\bnull\b|\[object Object\]/.test(body)) problems.push('Email contains an unfilled value.');
  if (wordCount(body) > 180) problems.push('Email is longer than 180 words.');
  if (body.length > 4000) problems.push('Email body is too long.');
  return problems;
}

/** Helper used by the optional AI-polish path; never let a polished draft outgrow the brief. */
export function maxBodyWords(tone: Tone): number {
  return tone === 'warm' ? 150 : 120;
}

export function profileFactsForPrompt(profile: Profile, founder: Founder, startup: Startup, match: FounderMatch): GroundedFact[] {
  const draft = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
  return draft.grounded;
}
