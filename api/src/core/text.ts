/** Text helpers shared by matching, email drafting and CV extraction. */

export const STOPWORDS = new Set(`
a about above across after again against all allow allows almost along already also although always am among an and another any anyone anything
are around as at back be became because become becomes been before being below between both but by can cannot could did do does doing done down
during each either else enough etc even ever every few first for former from further get gets getting give given go goes going got had has have
having he her here hers herself him himself his how however i if in into is it its itself just keep kept know known last later least less let like
likely lot lots made make makes making many may me might more most much must my myself near need needed needs never new next no nor not now of off
often on once one only onto or other others our ours ourselves out over own part per perhaps please plus put quite rather really said same say says
see seem seems several shall she should show since so some something still such take taken than that the their theirs them themselves then there
these they thing things think this those though through thus time times to together too toward towards two under until up upon us use used using
usually very via want wants was way we well were what whatever when where whether which while who whom whose why will with within without would
yet you your yours yourself yourselves
`.split(/\s+/).filter(Boolean));

/** Lowercase, strip diacritics, and split into searchable tokens. */
export function tokenize(input: string | null | undefined): string[] {
  if (!input) return [];
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

/** Content tokens (stopwords removed, length >= 3) for interest/background overlap. */
export function contentTokens(input: string | null | undefined, extraStop: Set<string> = new Set()): string[] {
  return tokenize(input).filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !extraStop.has(t));
}

/** Words like "building", "startups", "india" are too generic to claim shared interest on. */
export const INTEREST_STOPWORDS = new Set([
  'india', 'indian', 'startup', 'startups', 'company', 'companies', 'product', 'products', 'building', 'build', 'built',
  'working', 'work', 'works', 'tools', 'tool', 'technology', 'technologies', 'tech', 'team', 'teams', 'user', 'users',
  'customer', 'customers', 'business', 'businesses', 'market', 'markets', 'platform', 'platforms', 'service', 'services',
  'software', 'developer', 'developers', 'engineer', 'engineers', 'engineering', 'design', 'designing', 'student',
  'students', 'college', 'school', 'years', 'year', 'time', 'spend', 'spends', 'real', 'outside', 'world', 'people',
  'solving', 'problem', 'problems', 'solution', 'solutions', 'help', 'helping', 'make', 'making', 'create', 'creating',
  'learning', 'learn', 'open', 'source', 'data', 'small', 'large', 'fast', 'simple', 'modern', 'early', 'stage', 'global',
  'globally', 'based', 'remote', 'online', 'digital', 'using', 'built', 'uses', 'projects', 'project',
]);

export function uniqueStrings(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value.trim());
  }
  return out;
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripTrailingPunctuation(value: string): string {
  return value.replace(/[\s.;:,!?–—-]+$/u, '').trim();
}

export function lowerFirst(value: string): string {
  if (!value) return value;
  // Don't lowercase acronyms/proper nouns like "RAG" or "BITS".
  if (/^[A-Z0-9]{2,}/.test(value)) return value;
  return value[0].toLowerCase() + value.slice(1);
}

export function sentenceCaseLabel(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function joinList(items: string[], conjunction = 'and'): string {
  const list = items.filter(Boolean);
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} ${conjunction} ${list[1]}`;
  return `${list.slice(0, -1).join(', ')}, ${conjunction} ${list[list.length - 1]}`;
}

const CITY_ALIASES: Record<string, string> = {
  bengaluru: 'bengaluru', bangalore: 'bengaluru', blr: 'bengaluru',
  mumbai: 'mumbai', bombay: 'mumbai', navi_mumbai: 'mumbai', 'navi mumbai': 'mumbai',
  delhi: 'delhi ncr', 'new delhi': 'delhi ncr', 'delhi ncr': 'delhi ncr', ncr: 'delhi ncr',
  gurugram: 'delhi ncr', gurgaon: 'delhi ncr', noida: 'delhi ncr', 'greater noida': 'delhi ncr', faridabad: 'delhi ncr', ghaziabad: 'delhi ncr',
  hyderabad: 'hyderabad', secunderabad: 'hyderabad',
  chennai: 'chennai', madras: 'chennai',
  pune: 'pune', kolkata: 'kolkata', calcutta: 'kolkata',
  ahmedabad: 'ahmedabad', gandhinagar: 'ahmedabad',
  jaipur: 'jaipur', chandigarh: 'chandigarh', mohali: 'chandigarh', panchkula: 'chandigarh',
  indore: 'indore', bhopal: 'bhopal', lucknow: 'lucknow', kanpur: 'kanpur', varanasi: 'varanasi',
  surat: 'surat', vadodara: 'vadodara', raipur: 'raipur', kochi: 'kochi', cochin: 'kochi', thiruvananthapuram: 'thiruvananthapuram',
  coimbatore: 'coimbatore', madurai: 'madurai', visakhapatnam: 'visakhapatnam', vijayawada: 'vijayawada',
  bhubaneswar: 'bhubaneswar', patna: 'patna', guwahati: 'guwahati', dehradun: 'dehradun', goa: 'goa', panaji: 'goa', mysuru: 'mysuru', mysore: 'mysuru', mangaluru: 'mangaluru',
};

/** Canonical city/region key so "New Delhi", "Gurugram" and "Delhi NCR" compare equal when intended. */
export function cityKey(city: string | null | undefined): string | null {
  if (!city) return null;
  const raw = city.trim().toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ');
  if (!raw) return null;
  if (CITY_ALIASES[raw]) return CITY_ALIASES[raw];
  const first = raw.split(/\s*,\s*/)[0].trim();
  return CITY_ALIASES[first] || first;
}

export function citiesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = cityKey(a);
  const kb = cityKey(b);
  return Boolean(ka && kb && ka === kb);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
