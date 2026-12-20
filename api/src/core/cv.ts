import { extractSkills } from './lexicon.js';
import { normalizeHttpUrl } from './guards.js';
import { uniqueStrings } from './text.js';
import type { ExperienceEntry, Profile, ProfileLinks } from './types.js';

export type CvErrorCode = 'unsupported_type' | 'too_large' | 'unreadable' | 'empty';

export class CvError extends Error {
  constructor(message: string, readonly code: CvErrorCode) {
    super(message);
    this.name = 'CvError';
  }
}

export const MAX_CV_BYTES = 5 * 1024 * 1024;

/** Read plain text from an uploaded PDF, DOCX, TXT or MD file. Files are never stored. */
export async function extractCvText(filename: string, buffer: Buffer): Promise<string> {
  if (!buffer || buffer.length === 0) throw new CvError('That file is empty.', 'empty');
  if (buffer.length > MAX_CV_BYTES) throw new CvError('That file is larger than 5 MB. Upload a shorter CV or add your profile manually.', 'too_large');
  const ext = (filename.toLowerCase().split('.').pop() || '').trim();
  let raw = '';
  if (ext === 'pdf') {
    try {
      const { extractText } = await import('unpdf');
      const result = await extractText(new Uint8Array(buffer), { mergePages: true });
      raw = result.text;
    } catch {
      throw new CvError("We couldn't read that PDF. Try exporting it again, or add your profile manually.", 'unreadable');
    }
  } else if (ext === 'docx') {
    try {
      const mammoth = await import('mammoth');
      const result = await mammoth.extractRawText({ buffer });
      raw = result.value;
    } catch {
      throw new CvError("We couldn't read that DOCX. Try exporting it as PDF or add your profile manually.", 'unreadable');
    }
  } else if (ext === 'txt' || ext === 'md' || ext === 'markdown') {
    raw = buffer.toString('utf8');
  } else {
    throw new CvError('Unsupported file type. Upload a PDF, DOCX, TXT or MD file.', 'unsupported_type');
  }
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (cleaned.replace(/\s+/g, ' ').length < 30) {
    throw new CvError("We couldn't find readable text in that file. If it's a scanned PDF, add your profile manually instead.", 'empty');
  }
  return cleaned;
}

export interface ParsedCv {
  fullName: string | null;
  email: string | null;
  links: ProfileLinks;
  college: string | null;
  major: string | null;
  graduationYear: number | null;
  skills: string[];
  interests: string[];
  experience: ExperienceEntry[];
  headline: string | null;
}

type SectionName = 'summary' | 'education' | 'experience' | 'skills' | 'interests' | 'projects' | 'other';

const SECTION_HEADINGS: { name: SectionName; pattern: RegExp }[] = [
  { name: 'summary', pattern: /^(summary|profile|objective|about(?: me)?)\s*:?$/i },
  { name: 'education', pattern: /^(education|academic background|academics|qualifications)\s*:?$/i },
  { name: 'experience', pattern: /^(experience|work experience|professional experience|internships?|work history|employment|professional background)\s*:?$/i },
  { name: 'skills', pattern: /^(skills|technical skills|technologies|tech stack|tools(?:\s*&\s*technologies)?|skills\s*&\s*tools|languages\s*&\s*frameworks)\s*:?$/i },
  { name: 'interests', pattern: /^(interests|hobbies|activities|extracurricular(?: activities)?|leadership(?: & activities)?|outside (?:of )?(?:work|school|class)|beyond (?:work|class))\s*:?$/i },
  { name: 'projects', pattern: /^(projects?|personal projects|academic projects|selected projects)\s*:?$/i },
  { name: 'other', pattern: /^(achievements|awards|honors|honours|certifications?|publications|positions of responsibility|volunteering)\s*:?$/i },
];

const SECTION_HEADING_SET = new Set(SECTION_HEADINGS.map((h) => h.pattern.source));

function detectHeading(line: string): SectionName | null {
  const compact = line.replace(/^[#*\-•\s]+/, '').replace(/[:•]+$/, '').trim();
  if (!compact || compact.length > 46) return null;
  for (const heading of SECTION_HEADINGS) {
    if (heading.pattern.test(compact) || heading.pattern.test(line.trim())) return heading.name;
  }
  return null;
}

function splitSections(lines: string[]): Partial<Record<SectionName, string[]>> {
  const sections: Partial<Record<SectionName, string[]>> = {};
  let current: SectionName | null = null;
  for (const line of lines) {
    const heading = detectHeading(line);
    if (heading) {
      current = heading;
      if (!sections[current]) sections[current] = [];
      continue;
    }
    if (current) sections[current]!.push(line);
  }
  // Drop sections that were actually just the heading matched inside a sentence.
  for (const key of Object.keys(sections) as SectionName[]) {
    const body = sections[key]!;
    if (body.length > 0 && body.every((l) => SECTION_HEADING_SET.has(l))) delete sections[key];
  }
  return sections;
}

function cleanName(value: string): string {
  return value
    .replace(/[|•].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleName(value: string): string {
  if (value === value.toUpperCase()) {
    return value
      .toLowerCase()
      .split(/\s+/)
      .map((part) => (part.length <= 2 && part !== 'dr' ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
      .join(' ');
  }
  return value;
}

function findFullName(lines: string[]): string | null {
  for (const line of lines.slice(0, 20)) {
    const labelled = line.match(/^(?:name|full name)\s*[:\-–]\s*(.+)$/i);
    if (labelled) {
      const candidate = cleanName(labelled[1]);
      if (candidate) return toTitleName(candidate);
    }
  }
  for (const line of lines.slice(0, 8)) {
    if (/@|https?:\/\/|www\.|\d{5,}/i.test(line)) continue;
    if (detectHeading(line)) continue;
    if (/resume|curriculum vitae|^page\b/i.test(line)) continue;
    const candidate = cleanName(line).replace(/^[•*\-]\s*/, '');
    const words = candidate.split(/\s+/);
    if (words.length < 2 || words.length > 4) continue;
    if (candidate.length > 48) continue;
    if (!words.every((w) => /^[A-Za-z][A-Za-z.'-]*$/.test(w))) continue;
    if (words.some((w) => /^(engineer|developer|student|designer|intern|resume|curriculum|vitae|profile|contact)$/i.test(w))) continue;
    if (candidate !== candidate.toUpperCase() && !words.every((w) => /^[A-Z]/.test(w))) continue;
    return toTitleName(candidate);
  }
  return null;
}

function findLinks(text: string): ProfileLinks {
  const links: ProfileLinks = {};
  const github = text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/i);
  if (github) links.github = `https://github.com/${github[1]}`;
  const linkedin = text.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9_%-]{2,80})/i);
  if (linkedin) links.linkedin = `https://www.linkedin.com/in/${linkedin[1].replace(/\/$/, '')}`;
  const urls = text.match(/(?:https?:\/\/|www\.)[^\s,;)]+/gi) || [];
  for (const raw of urls) {
    const cleaned = raw.replace(/[.,;)]+$/, '');
    if (/github\.com|linkedin\.com/i.test(cleaned)) continue;
    const normalized = normalizeHttpUrl(cleaned);
    if (normalized) {
      links.portfolio = normalized;
      break;
    }
  }
  return links;
}

const DEGREE_RE = /\b(?:B\.?Tech|BTech|B\.E\.|B\.S\.|BSc|B\.Sc|Bachelor(?:'s)?(?: of [A-Za-z &]+)?|BBA|B\.Com|B\.A\.|M\.?Tech|MTech|M\.E\.|Master(?:'s)?(?: of [A-Za-z &]+)?|MSc|M\.Sc|MBA|MCA|Diploma)\b/i;

const COLLEGE_NAME_RE = /\b((?:[A-Z][A-Za-z&.'-]+\s+){0,5}(?:University|Institute of Technology|Institute|College of Engineering|College|School of [A-Za-z]+))\b|\b(?:IIT|NIT|IIIT|BITS|VIT|SRM|DTU|NSUT|COEP|PES|MIT)\s+[A-Z][A-Za-z]+\b/;

const MAJOR_ALIASES: [RegExp, string][] = [
  [/computer science(?:\s*(?:and|&)\s*engineering)?|\bcse\b/i, 'Computer Science'],
  [/electronics(?:\s*(?:and|&)\s*communication)?(?:\s*engineering)?|\bece\b/i, 'Electronics & Communication'],
  [/electrical(?:\s*(?:and|&)\s*electronics)?(?:\s*engineering)?|\beee\b/i, 'Electrical Engineering'],
  [/mechanical engineering/i, 'Mechanical Engineering'],
  [/information technology|\bit\b/i, 'Information Technology'],
  [/artificial intelligence(?:\s*(?:and|&)\s*(?:machine learning|ml))?|\bai\s*(?:and|&)\s*ml\b/i, 'AI & Machine Learning'],
  [/data science/i, 'Data Science'],
  [/business administration/i, 'Business Administration'],
  [/commerce|\bbcom\b/i, 'Commerce'],
  [/economics/i, 'Economics'],
  [/design/i, 'Design'],
];

function cleanMajor(raw: string): string | null {
  const value = raw.replace(/\s+/g, ' ').replace(/[|,;].*$/, '').trim();
  if (!value) return null;
  for (const [pattern, label] of MAJOR_ALIASES) if (pattern.test(value)) return label;
  const words = value.split(/\s+/).slice(0, 6);
  return words.join(' ').replace(/[.\s]+$/, '') || null;
}

function parseEducation(lines: string[]): { college: string | null; major: string | null; graduationYear: number | null } {
  const educationLines = lines.filter((line) => DEGREE_RE.test(line) || COLLEGE_NAME_RE.test(line) || /graduat|class of|expected/i.test(line));
  const pool = educationLines.length > 0 ? educationLines : lines.slice(0, 30);

  let college: string | null = null;
  for (const line of pool) {
    const match = line.match(COLLEGE_NAME_RE);
    if (match) {
      college = cleanName(match[0]).replace(/[,;]$/, '');
      if (college.length > 3) break;
      college = null;
    }
  }
  let major: string | null = null;
  for (const line of pool) {
    if (!DEGREE_RE.test(line)) continue;
    const degreeMatch = line.match(DEGREE_RE);
    if (!degreeMatch) continue;
    const after = line.slice((degreeMatch.index || 0) + degreeMatch[0].length);
    const rest = after.replace(/^[\s,:–—-]+/, '').replace(/^(?:in|of)\s+/i, '');
    const segment = rest.split(/\s*(?:\||;|\(|–|—|\s-\s|,\s*(?:\d{4}|expected|class of)|\s{2,})/i)[0].trim();
    if (segment && !/^\d{4}/.test(segment)) {
      major = cleanMajor(segment);
      if (major) break;
    }
  }
  if (!major) {
    for (const line of pool) {
      const match = line.match(/\b(computer science|electronics(?:\s*(?:and|&)\s*communication)?|electrical|mechanical|information technology|artificial intelligence|data science|business administration|commerce|economics|design)\b/i);
      if (match) {
        major = cleanMajor(match[1]);
        if (major) break;
      }
    }
  }

  let graduationYear: number | null = null;
  const yearsInRanges: number[] = [];
  for (const line of pool) {
    const range = line.match(/\b(20\d{2})\s*[–—-]\s*(20\d{2}|present|current)\b/i);
    if (range) {
      const end = /present|current/i.test(range[2]) ? new Date().getFullYear() + 1 : Number(range[2]);
      if (end >= 2015 && end <= 2035) yearsInRanges.push(end);
    }
    const expected = line.match(/\b(?:class of|expected(?: graduation)?(?:\s*:)?|graduating(?:\s*:)?)\s*(20\d{2})\b/i);
    if (expected) {
      const y = Number(expected[1]);
      if (y >= 2015 && y <= 2035) yearsInRanges.push(y);
    }
  }
  if (yearsInRanges.length === 0) {
    for (const line of pool) {
      if (!DEGREE_RE.test(line) && !/graduat/i.test(line)) continue;
      for (const m of line.matchAll(/\b(20\d{2})\b/g)) {
        const y = Number(m[1]);
        if (y >= 2015 && y <= 2035) yearsInRanges.push(y);
      }
    }
  }
  if (yearsInRanges.length > 0) graduationYear = Math.max(...yearsInRanges);
  return { college, major, graduationYear };
}

function parseSkills(text: string, sectionLines: string[] | undefined): string[] {
  // Links like github.com/<user> shouldn't be mistaken for the Git skill.
  const withoutUrls = text.replace(/(?:https?:\/\/|www\.)\S+|(?:github|linkedin)\.com\/\S+/gi, ' ');
  const fromText = extractSkills(withoutUrls);
  const fromSection: string[] = [];
  for (const line of sectionLines || []) {
    for (const raw of line.split(/[,;|•·]+|\s{2,}/)) {
      const token = raw.replace(/^[\s\-*•]+/, '').replace(/[.:]+$/, '').trim();
      if (token.length < 2 || token.length > 32) continue;
      if (token.split(/\s+/).length > 5) continue;
      const mapped = extractSkills(token);
      if (mapped.length > 0) fromSection.push(mapped[0]);
      else if (!/^(and|or|etc|others)$/i.test(token)) fromSection.push(token);
    }
  }
  return uniqueStrings([...fromSection, ...fromText]).slice(0, 24);
}

function parseInterests(sectionLines: string[] | undefined): string[] {
  if (!sectionLines) return [];
  const out: string[] = [];
  for (const line of sectionLines) {
    for (const raw of line.split(/[,;|•·]+/)) {
      const token = raw.replace(/^[\s\-*•]+/, '').replace(/[.]+$/, '').trim();
      if (token.length < 2 || token.length > 40) continue;
      if (token.split(/\s+/).length > 6) continue;
      out.push(token);
    }
  }
  return uniqueStrings(out).slice(0, 8);
}

const PERIOD_RE = /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:19|20)\d{2}\s*(?:[–—−-]|to)\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:(?:19|20)\d{2}|Present|Current)/i;
const ROLE_RE = /\b(software (?:engineering|development|engineer)(?: intern)?|software engineer(?:\s+intern)?|sde(?: intern)?|frontend (?:developer|engineer)(?: intern)?|front-end (?:developer|engineer)(?: intern)?|backend (?:developer|engineer)(?: intern)?|back-end (?:developer|engineer)(?: intern)?|full[- ]stack (?:developer|engineer)(?: intern)?|data (?:science|analyst|engineering) intern|data analyst|data scientist|machine learning (?:intern|engineer)|ml engineer|ai engineer|product (?:management|design) intern|product manager|product designer|ui\/ux designer|ux designer|graphic designer|research intern|business analyst|marketing intern|growth intern|operations intern|teaching assistant(?:,\s*[a-z][a-z &]{2,40})?|founder|co-founder|intern)\b/i;
const INTERN_RE = /\bintern(?:ship)?\b/i;

function cleanCompany(raw: string): string {
  return raw
    .replace(/[|•·]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:–—@-]+/, '')
    .replace(/^(?:at|@)\s+/i, '')
    .replace(/[\s,;:–—-]+$/, '')
    .trim();
}

function parseExperience(sections: Partial<Record<SectionName, string[]>>, allLines: string[]): ExperienceEntry[] {
  let block = sections.experience || [];
  if (block.length === 0) {
    // Fallback: any line carrying both a role and a month/year range.
    block = allLines.filter((line) => PERIOD_RE.test(line) && ROLE_RE.test(line)).slice(0, 6);
  }
  const entries: ExperienceEntry[] = [];
  for (let i = 0; i < block.length && entries.length < 4; i++) {
    const line = block[i];
    const periodMatch = line.match(PERIOD_RE);
    if (!periodMatch) continue;
    const roleMatch = line.match(ROLE_RE);
    let role = roleMatch ? roleMatch[0].replace(/\s+/g, ' ').trim() : '';
    if (!role) continue;
    // Normalize common role casing to title case words, keeping acronyms like SDE.
    role = role
      .split(/\s+/)
      .map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()))
      .join(' ');
    const period = periodMatch[0].replace(/\s+/g, ' ').trim();
    let remainder = cleanCompany(
      line
        .replace(periodMatch[0], ' ')
        .replace(roleMatch![0], ' ')
        .replace(/\b(?:internship|intern)\b/gi, roleMatch![0].toLowerCase().includes('intern') ? ' ' : ' '),
    );
    let company = remainder;
    const separators = /(?:\s+[–—|]\s+|\s+at\s+|\s+@\s+|,\s+)/i;
    if (company.length > 48 || !company) {
      const prev = i > 0 ? block[i - 1] : null;
      if (prev && !PERIOD_RE.test(prev) && prev.length <= 70) company = cleanCompany(prev);
    }
    if (!company) continue;
    // If the line was "Role, Company, Location, Period", keep the most name-like segment.
    const segments = company
      .split(/\s*[|•·]\s*|\s*[–—]\s*/)
      .map((segment) => cleanCompany(segment))
      .filter(Boolean);
    if (segments.length > 1) company = segments[0];
    // Strip a trailing location-ish segment after a comma if the first part still reads as a company.
    const summaryLines: string[] = [];
    for (let j = i + 1; j < block.length; j++) {
      if (PERIOD_RE.test(block[j])) break;
      if (!/^[•*\-–—]/.test(block[j]) && summaryLines.length > 0) break;
      summaryLines.push(block[j].replace(/^[•*\-–—]\s*/, ''));
    }
    const summary = summaryLines.join(' ').replace(/\s+/g, ' ').trim();
    entries.push({
      company: cleanName(company).slice(0, 60),
      role,
      period,
      summary: summary ? summary.slice(0, 280) : null,
    });
  }
  return entries;
}

/** Heuristic CV parser. Everything it returns is shown as editable "What we read" facts. */
export function parseCv(text: string): ParsedCv {
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sections = splitSections(lines);
  const emailMatch = normalized.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const education = parseEducation(sections.education && sections.education.length > 0 ? [...sections.education, ...lines] : lines);
  const summary = sections.summary?.join(' ').replace(/\s+/g, ' ').trim() || null;
  return {
    fullName: findFullName(lines),
    email: emailMatch ? emailMatch[0] : null,
    links: findLinks(normalized),
    college: education.college,
    major: education.major,
    graduationYear: education.graduationYear,
    skills: parseSkills(normalized, sections.skills),
    interests: parseInterests(sections.interests),
    experience: parseExperience(sections, lines),
    headline: summary && summary.length <= 140 ? summary : null,
  };
}

/** Turn parsed CV facts into a partial profile patch plus provenance labels. */
export function profilePatchFromCv(parsed: ParsedCv): { patch: Partial<Profile>; facts: string[] } {
  const patch: Partial<Profile> = {};
  const facts: string[] = [];
  if (parsed.fullName) { patch.fullName = parsed.fullName; facts.push('fullName'); }
  if (parsed.email) { patch.email = parsed.email; facts.push('email'); }
  if (parsed.headline) { patch.headline = parsed.headline; facts.push('headline'); }
  if (parsed.college) { patch.college = parsed.college; facts.push('college'); }
  if (parsed.major) { patch.major = parsed.major; facts.push('major'); }
  if (parsed.graduationYear) { patch.graduationYear = parsed.graduationYear; facts.push('graduationYear'); }
  if (parsed.skills.length > 0) { patch.skills = parsed.skills; facts.push('skills'); }
  if (parsed.interests.length > 0) { patch.interests = parsed.interests; facts.push('interests'); }
  if (parsed.experience.length > 0) { patch.experience = parsed.experience; facts.push('experience'); }
  if (parsed.links.github || parsed.links.linkedin || parsed.links.portfolio) { patch.links = parsed.links; facts.push('links'); }
  return { patch, facts };
}
