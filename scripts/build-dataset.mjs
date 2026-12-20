#!/usr/bin/env node
/**
 * Builds the Chitthi startup/founder dataset from public sources.
 *
 * Sources
 *  1. Y Combinator public company directory — India-based, active, for-profit companies.
 *     Index:  https://yc-oss.github.io/api/companies/all.json (public mirror of YC's Algolia index)
 *     Detail: https://www.ycombinator.com/companies/<slug> (founder names, titles, bios, public LinkedIn)
 *  2. Antler India public blog profiles for recent portfolio companies.
 *     Index/config: scripts/data/antler-india-2026.json
 *
 * Only public pages are read, with a small delay between live requests. Responses are cached in
 * .cache/dataset (gitignored) so rebuilds are deterministic. Nothing here sends email or posts data.
 *
 * Usage: node scripts/build-dataset.mjs [--refresh] [--skip-antler]
 * Output: data/startups.json, data/founders.json, data/meta.json
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, '.cache', 'dataset');
const DATA_DIR = path.join(ROOT, 'data');
const ANTLER_CONFIG = path.join(ROOT, 'scripts', 'data', 'antler-india-2026.json');
const TODAY = new Date().toISOString().slice(0, 10);
const REFRESH = process.argv.includes('--refresh');
const SKIP_ANTLER = process.argv.includes('--skip-antler');
const SKIP_BLUME = process.argv.includes('--skip-blume');
const UA = 'Mozilla/5.0 (compatible; ChitthiDatasetBuilder/1.0; public-data research; polite)';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cachePath(key) {
  return path.join(CACHE_DIR, ...key.split('/'));
}

/** Fetch text with an on-disk cache, retries, and a stale-cache fallback. */
async function fetchCached(url, { key, refresh = REFRESH, headers = {}, retries = 3, delayMs = 0, timeoutMs = 30000 } = {}) {
  const file = cachePath(key);
  if (!refresh) {
    try {
      return { text: await fs.readFile(file, 'utf8'), fromCache: true };
    } catch {
      /* not cached yet */
    }
  }
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'user-agent': UA, accept: 'text/html,application/json;q=0.9,*/*;q=0.8', ...headers },
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        err.status = res.status;
        err.retryAfter = res.headers.get('retry-after');
        throw err;
      }
      const text = await res.text();
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text, 'utf8');
      if (delayMs) await delay(delayMs);
      return { text, fromCache: false };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        const retryAfterSec = Number(err.retryAfter);
        const waitMs = err.status === 429 || err.status === 503
          ? Math.max(Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 0, 6000 + attempt * 4000)
          : 700 * (attempt + 1);
        await delay(waitMs);
      }
    }
  }
  // Network failed — use a stale cache if one exists, otherwise rethrow.
  try {
    const text = await fs.readFile(file, 'utf8');
    console.warn(`  ! network failed for ${url}; using stale cache`);
    return { text, fromCache: true };
  } catch {
    throw lastErr;
  }
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', middot: '·', rupee: '₹',
};

function decodeEntities(str = '') {
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function stripHtml(html = '') {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

function cleanText(input = '') {
  return decodeEntities(String(input))
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function oneLine(input = '') {
  return cleanText(input).replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function slugify(input = '') {
  return String(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';
}

function truncateAtSentence(text, maxLen) {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const lastStop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  return (lastStop > maxLen * 0.5 ? slice.slice(0, lastStop + 1) : slice.replace(/\s+\S*$/, '')) + '…';
}

function firstNameOf(name = '') {
  const titles = new Set(['dr.', 'dr', 'prof.', 'prof', 'mr.', 'mr', 'ms.', 'ms', 'mrs.', 'mrs', 'shri', 'smt.', 'smt']);
  const parts = name.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  return parts.find((part) => !titles.has(part.toLowerCase())) || parts[0] || name;
}

function parseUrl(rawUrl) {
  if (!rawUrl) return { website: null, domain: null };
  let value = String(rawUrl).trim();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!host.includes('.')) return { website: null, domain: null };
    return { website: url.toString(), domain: host };
  } catch {
    return { website: null, domain: null };
  }
}

function normalizeLinkedIn(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (!/^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\//i.test(value)) return null;
  return value.replace(/^http:\/\//i, 'https://');
}

/* ------------------------------------------------------------------ */
/* Location parsing                                                    */
/* ------------------------------------------------------------------ */

const STATE_BY_CODE = {
  AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam', BR: 'Bihar', CG: 'Chhattisgarh', CH: 'Chandigarh',
  CT: 'Chhattisgarh', DD: 'Daman and Diu', DL: 'Delhi', DN: 'Dadra and Nagar Haveli', GA: 'Goa', GJ: 'Gujarat',
  HR: 'Haryana', HP: 'Himachal Pradesh', JH: 'Jharkhand', JK: 'Jammu and Kashmir', KA: 'Karnataka', KL: 'Kerala',
  LA: 'Ladakh', LD: 'Lakshadweep', MH: 'Maharashtra', ML: 'Meghalaya', MN: 'Manipur', MP: 'Madhya Pradesh',
  MZ: 'Mizoram', NL: 'Nagaland', OD: 'Odisha', OR: 'Odisha', PB: 'Punjab', PY: 'Puducherry', RJ: 'Rajasthan',
  SK: 'Sikkim', TN: 'Tamil Nadu', TR: 'Tripura', TS: 'Telangana', TG: 'Telangana', UK: 'Uttarakhand',
  UA: 'Uttarakhand', UP: 'Uttar Pradesh', WB: 'West Bengal',
};
const STATE_BY_NAME = new Map(Object.values(STATE_BY_CODE).map((name) => [name.toLowerCase(), name]));

const CITY_TO_STATE = {
  bengaluru: 'Karnataka', bangalore: 'Karnataka', mysuru: 'Karnataka', mandya: 'Karnataka', mangaluru: 'Karnataka',
  mumbai: 'Maharashtra', pune: 'Maharashtra', nagpur: 'Maharashtra', nashik: 'Maharashtra',
  'new delhi': 'Delhi', delhi: 'Delhi', noida: 'Uttar Pradesh', ghaziabad: 'Uttar Pradesh', lucknow: 'Uttar Pradesh',
  gurugram: 'Haryana', gurgaon: 'Haryana', faridabad: 'Haryana', panipat: 'Haryana',
  hyderabad: 'Telangana', secunderabad: 'Telangana', warangal: 'Telangana',
  chennai: 'Tamil Nadu', coimbatore: 'Tamil Nadu', madurai: 'Tamil Nadu',
  kolkata: 'West Bengal', raipur: 'Chhattisgarh', surat: 'Gujarat', ahmedabad: 'Gujarat', vadodara: 'Gujarat',
  jaipur: 'Rajasthan', udaipur: 'Rajasthan', indore: 'Madhya Pradesh', bhopal: 'Madhya Pradesh',
  chandigarh: 'Chandigarh', kochi: 'Kerala', cochin: 'Kerala', thiruvananthapuram: 'Kerala',
  bhubaneswar: 'Odisha', patna: 'Bihar', guwahati: 'Assam', dehradun: 'Uttarakhand', goa: 'Goa',
  vijayawada: 'Andhra Pradesh', visakhapatnam: 'Andhra Pradesh', kochi: 'Kerala',
};

const CITY_DISPLAY = {
  bengaluru: 'Bengaluru', bangalore: 'Bengaluru', mumbai: 'Mumbai', 'new delhi': 'New Delhi', delhi: 'Delhi',
  'delhi ncr': 'Delhi NCR', gurugram: 'Gurugram', gurgaon: 'Gurugram', noida: 'Noida', chennai: 'Chennai',
  hyderabad: 'Hyderabad', pune: 'Pune', vijayawada: 'Vijayawada', kolkata: 'Kolkata', ahmedabad: 'Ahmedabad',
  jaipur: 'Jaipur', chandigarh: 'Chandigarh', coimbatore: 'Coimbatore', kochi: 'Kochi', indore: 'Indore',
  bhopal: 'Bhopal', lucknow: 'Lucknow', surat: 'Surat', raipur: 'Raipur', goa: 'Goa', mysuru: 'Mysuru',
};

function titleCaseCity(city) {
  return city
    .split(/\s+/)
    .map((part) => (part.length <= 2 && part.toLowerCase() !== 'new' ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1).toLowerCase()))
    .join(' ');
}

function normalizeCityName(raw) {
  const key = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return CITY_DISPLAY[key] || titleCaseCity(key);
}

/** Parse YC's "Bengaluru, KA, India; Remote" style location strings. */
function parseIndiaLocations(rawLocations = '') {
  const tokens = String(rawLocations).split(';').map((token) => token.trim()).filter(Boolean);
  const remoteFriendly = tokens.some((token) => /^remote$/i.test(token));
  let city = null;
  let state = null;
  let locationRaw = null;
  for (const token of tokens) {
    if (!/\bIndia\b/i.test(token)) continue;
    locationRaw = token;
    const parts = token.split(',').map((part) => part.trim()).filter((part) => part && !/^india$/i.test(part));
    if (parts.length === 0) continue;
    if (parts.length === 1) {
      const only = parts[0];
      const byCode = STATE_BY_CODE[only.toUpperCase()];
      const byName = STATE_BY_NAME.get(only.toLowerCase());
      if (byCode || byName) state = byCode || byName;
      else city = normalizeCityName(only);
    } else {
      city = normalizeCityName(parts[0]);
      const region = parts[1];
      state = STATE_BY_CODE[region.toUpperCase()] || STATE_BY_NAME.get(region.toLowerCase()) || region;
    }
    break;
  }
  if (!city && !state) {
    // A state-level token like "MH, India" or "HR, India" may have been skipped above; try again.
    for (const token of tokens) {
      if (!/\bIndia\b/i.test(token)) continue;
      const parts = token.split(',').map((p) => p.trim()).filter((p) => p && !/^india$/i.test(p));
      if (parts.length === 1) {
        const match = STATE_BY_CODE[parts[0].toUpperCase()] || STATE_BY_NAME.get(parts[0].toLowerCase());
        if (match) state = match;
      }
    }
  }
  if (city && !state) state = CITY_TO_STATE[city.toLowerCase()] || null;
  return { city: city || null, state: state || null, locationRaw: locationRaw || 'India', remoteFriendly };
}

/* ------------------------------------------------------------------ */
/* Sector classification                                               */
/* ------------------------------------------------------------------ */

const SECTOR_ORDER = [
  'AI & ML', 'Fintech', 'Health & Bio', 'Edtech', 'Developer Tools', 'SaaS & B2B',
  'Consumer & Marketplace', 'Climate & Energy', 'Hardware & Deep Tech', 'Logistics & Mobility', 'PropTech & Real Estate',
];

const SECTOR_PATTERNS = {
  'AI & ML': /\b(ai|artificial intelligence|generative ai|gen ai|machine learning|ml|nlp|llm|llms|computer vision|deep learning|ai assistant|ai agents?|conversational ai|chatbots?|voice ai|agentic)\b/i,
  Fintech: /\b(fintech|payments?|banking|bank|neobank|lending|loans?|credit|insurance|insurtech|investing|investment|trading|stocks?|wealth|accounting|bookkeeping|payroll|tax|taxes|invoic(?:e|es|ing)|crypto|web3|defi|stablecoin|microfinance|microinsurance|remittance|spend management|corporate card|brokerage|expense management|financial)\b/i,
  'Health & Bio': /\b(health|healthcare|health tech|healthtech|medical|medicine|pharma|biotech|biotechnology|diagnostics?|therapeutics|genomics|drug discovery|clinical|telehealth|telemedicine|mental health|femtech|fertility|women'?s health|patient|hospital|wellness|fitness|sleep|medical devices?|robotic surgery|oncology)\b/i,
  Edtech: /\b(education|edtech|e-?learning|learning|skilling|upskilling|students?|schools?|college|universit(?:y|ies)|test prep|tutoring|courses?|bootcamps?|training)\b/i,
  'Developer Tools': /\b(developer tools?|devtools|devops|apis?|infrastructure|cloud computing|databases?|kubernetes|monitoring|observability|open source|sdk|graphql|no-?code|low-?code|testing|superapi)\b/i,
  'SaaS & B2B': /\b(saas|b2b|enterprise software|enterprise|crm|sales|marketing|hr tech|human resources|recruiting|talent|productivity|workflow|operations|legal|legaltech|govtech|compliance|procurement|creator economy|lead generation|outreach|customer success|customer support|field service|restaurants?|expense|procurement)\b/i,
  'Consumer & Marketplace': /\b(consumer|marketplace|e-?commerce|ecommerce|retail|grocery|food delivery|quick commerce|fashion|apparel|beauty|cosmetics|travel|leisure|tourism|gaming|media|content|social|creator|dating|community|kids|food tech|foodtech|fmcg|beverage|home decor|furniture|jewellery|sports?|pets?|wedding|marriage)\b/i,
  'Climate & Energy': /\b(climate|climate ?tech|energy|renewable|solar|batter(?:y|ies)|electric vehicles?|ev charging|sustainability|sustainable|agriculture|agri|agritech|bioplastic|carbon|clean ?tech|water|hydrogen|recycling)\b/i,
  'Hardware & Deep Tech': /\b(hardware|robotics?|drones?|aerospace|defence|defense|semiconductors?|manufacturing|industrial|iot|autonomous|space|satellites?|3d printing|deep ?tech|hard ?tech|quantum|electronics|lidar|cameras?|machines?|factories|warehouse robots?|precision|uavs?)\b/i,
  'Logistics & Mobility': /\b(logistics|supply chain|delivery|transportation|trucking|freight|warehouse|warehousing|shipping|mobility|fleet|route|bus|buses|last mile|courier)\b/i,
  'PropTech & Real Estate': /\b(real estate|proptech|property|housing|rental|rent|construction|homes?|apartments?|housing)\b/i,
};

const SECTOR_FALLBACK_BY_INDUSTRY = {
  fintech: 'Fintech', healthcare: 'Health & Bio', 'healthcare it': 'Health & Bio', education: 'Edtech',
  'developer tools': 'Developer Tools', 'engineering, product and design': 'SaaS & B2B', 'human resources': 'SaaS & B2B',
  'job and career services': 'SaaS & B2B', marketing: 'SaaS & B2B', productivity: 'SaaS & B2B', sales: 'SaaS & B2B',
  'recruiting and talent': 'SaaS & B2B', 'legal': 'SaaS & B2B', 'government': 'SaaS & B2B', 'operations': 'SaaS & B2B',
  'consumer': 'Consumer & Marketplace', 'retail': 'Consumer & Marketplace', 'food and beverage': 'Consumer & Marketplace',
  'gaming': 'Consumer & Marketplace', 'content': 'Consumer & Marketplace', 'social': 'Consumer & Marketplace',
  'climate': 'Climate & Energy', 'energy': 'Climate & Energy', 'agriculture': 'Climate & Energy',
  'industrials': 'Hardware & Deep Tech', 'hardware': 'Hardware & Deep Tech', 'manufacturing': 'Hardware & Deep Tech',
  'aviation and space': 'Hardware & Deep Tech', 'defense': 'Hardware & Deep Tech', 'drones': 'Hardware & Deep Tech',
  'logistics': 'Logistics & Mobility', 'transportation services': 'Logistics & Mobility',
  'real estate and construction': 'PropTech & Real Estate', 'housing': 'PropTech & Real Estate',
};

function inferSectors({ text, industry } = {}) {
  const haystack = oneLine(text || '');
  const found = SECTOR_ORDER.filter((sector) => SECTOR_PATTERNS[sector].test(haystack));
  if (found.length === 0) {
    const fallback = SECTOR_FALLBACK_BY_INDUSTRY[String(industry || '').toLowerCase()];
    return fallback ? [fallback] : ['Other'];
  }
  // Keep the list focused: at most 4 sectors, AI and the primary industry first.
  return found.slice(0, 4);
}

/* ------------------------------------------------------------------ */
/* Y Combinator                                                       */
/* ------------------------------------------------------------------ */

/** Pull the embedded founders array out of a YC company page's React payload. */
function extractYcFounders(html) {
  const decoded = decodeEntities(html);
  const marker = '"founders":[';
  let cursor = 0;
  const candidates = [];
  while ((cursor = decoded.indexOf(marker, cursor)) !== -1) {
    const start = cursor + '"founders":'.length;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = start; i < decoded.length; i++) {
      const ch = decoded[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end > 0) {
      try {
        const arr = JSON.parse(decoded.slice(start, end));
        if (Array.isArray(arr) && arr.some((item) => item && typeof item === 'object' && item.full_name)) candidates.push(arr);
      } catch {
        /* ignore malformed payloads */
      }
    }
    cursor = start;
  }
  if (candidates.length === 0) return [];
  // Prefer the richest array (the company's founder list).
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0];
}

function cleanYcRole(rawTitle) {
  let role = oneLine(rawTitle || 'Founder').replace(/\s*\/\s*/g, ' & ');
  role = role
    .replace(/\bco-?founder\b/gi, 'Co-founder')
    .replace(/\bceo\b/gi, 'CEO')
    .replace(/\bcto\b/gi, 'CTO')
    .replace(/\bcoo\b/gi, 'COO')
    .replace(/\bcpo\b/gi, 'CPO')
    .replace(/\bFounder\b/g, 'Founder');
  if (/^CEO$/i.test(role)) return 'Founder & CEO';
  if (/^CTO$/i.test(role)) return 'Founder & CTO';
  if (/^COO$/i.test(role)) return 'Founder & COO';
  return role;
}

function roleKind(role = '', bio = '') {
  const r = `${role} ${bio}`.toLowerCase();
  if (/\bceo\b|chief executive/.test(r)) return 'CEO';
  if (/\bcto\b|chief technology|technical co-?founder/.test(r)) return 'CTO';
  if (/\bcoo\b|chief operating/.test(r)) return 'COO';
  if (/\b(cpo|cpto)\b|product/.test(r)) return 'Product';
  if (/founder/.test(r)) return 'Founder';
  return 'Founder';
}

async function buildYcRows() {
  console.log('Fetching YC index (public mirror of YC Algolia index)…');
  const { text: indexText } = await fetchCached('https://yc-oss.github.io/api/companies/all.json', {
    key: 'yc/all.json', headers: { accept: 'application/json' }, timeoutMs: 60000,
  });
  const allCompanies = JSON.parse(indexText);
  const isIndia = (company) => /\bIndia\b/.test(company.all_locations || '');

  const indiaActive = allCompanies.filter((c) => isIndia(c) && c.status === 'Active' && !c.nonprofit && c.website && c.slug);
  const dropped = [];
  const excludedCounts = {
    totalInIndex: allCompanies.length,
    indiaLocated: allCompanies.filter(isIndia).length,
    excludedNotActive: allCompanies.filter((c) => isIndia(c) && c.status !== 'Active').length,
    excludedNonprofit: allCompanies.filter((c) => isIndia(c) && c.status === 'Active' && c.nonprofit).length,
    excludedNoWebsiteOrSlug: allCompanies.filter((c) => isIndia(c) && c.status === 'Active' && !c.nonprofit && (!c.website || !c.slug)).length,
  };
  console.log(`  India-located & active & for-profit candidates: ${indiaActive.length}`);

  const startups = [];
  const founders = [];
  const seenFounderIds = new Set();

  for (const company of indiaActive) {
    const pageUrl = `https://www.ycombinator.com/companies/${company.slug}`;
    let html;
    try {
      ({ text: html } = await fetchCached(pageUrl, {
        key: `yc/companies/${company.slug}.html`, delayMs: 350, timeoutMs: 30000,
      }));
    } catch (err) {
      dropped.push({ name: company.name, slug: company.slug, reason: `company page fetch failed: ${err.message}` });
      continue;
    }
    const embedded = extractYcFounders(html);
    const activeFounders = embedded.filter((f) => f && f.full_name && f.is_active !== false);
    if (activeFounders.length === 0) {
      dropped.push({ name: company.name, slug: company.slug, reason: embedded.length ? 'no active founders listed' : 'no founder data on page' });
      continue;
    }

    const slug = company.slug;
    const startupId = `yc-${slug}`;
    const { website, domain } = parseUrl(company.website);
    const loc = parseIndiaLocations(company.all_locations);
    const tags = Array.isArray(company.tags) ? company.tags.map((t) => oneLine(t)).filter(Boolean) : [];
    const oneLiner = oneLine(company.one_liner || '');
    const description = cleanText(company.long_description || '') || oneLiner || null;
    const batchYear = Number(String(company.batch || '').match(/(\d{4})/)?.[1]) || null;
    const textForSectors = [tags.join(' | '), oneLiner, company.industry, company.subindustry].filter(Boolean).join(' | ');
    const sectors = inferSectors({ text: textForSectors, industry: company.industry });
    const stage = company.stage || null;
    const teamSize = Number.isFinite(Number(company.team_size)) ? Number(company.team_size) : null;
    const signals = ['YC-backed'];
    if (company.isHiring) signals.push('Actively hiring');
    if (stage === 'Early') signals.push('Early-stage');
    if (teamSize !== null && teamSize <= 10) signals.push('Small team (≤10)');
    if (company.top_company) signals.push('Top YC company');
    const whereBits = [company.batch, stage ? `${stage.toLowerCase()}-stage` : null, teamSize ? `team of ${teamSize}` : null, loc.city].filter(Boolean);

    startups.push({
      id: startupId,
      slug: startupId,
      name: oneLine(company.name),
      website,
      domain,
      oneLiner: oneLiner || null,
      description,
      sectors,
      tags,
      industry: oneLine(company.industry || '') || null,
      city: loc.city,
      state: loc.state,
      country: 'India',
      locationRaw: loc.locationRaw,
      remoteFriendly: loc.remoteFriendly,
      accelerator: 'Y Combinator',
      batch: oneLine(company.batch || '') || null,
      batchYear,
      stage,
      teamSize,
      isHiring: typeof company.isHiring === 'boolean' ? company.isHiring : null,
      topCompany: Boolean(company.top_company),
      signals,
      curationNote: whereBits.join(' · '),
      source: {
        name: 'Y Combinator public company directory',
        url: company.url || pageUrl,
        indexUrl: 'https://yc-oss.github.io/api/companies/all.json',
        fetchedAt: TODAY,
      },
    });

    for (const f of activeFounders) {
      const name = oneLine(f.full_name);
      let founderId = `${startupId}--${slugify(name)}`;
      let n = 2;
      while (seenFounderIds.has(founderId)) founderId = `${startupId}--${slugify(name)}-${n++}`;
      seenFounderIds.add(founderId);
      const role = cleanYcRole(f.title);
      const bio = oneLine(f.founder_bio || '') || null;
      founders.push({
        id: founderId,
        startupId,
        name,
        firstName: firstNameOf(name),
        role,
        roleKind: roleKind(role, bio || ''),
        bio,
        linkedinUrl: normalizeLinkedIn(f.linkedin_url),
        twitterUrl: /^https?:\/\/(www\.)?(x|twitter)\.com\//i.test(f.twitter_url || '') ? f.twitter_url : null,
        isActive: true,
        source: {
          name: 'Y Combinator public company directory',
          url: company.url || pageUrl,
          fetchedAt: TODAY,
        },
      });
    }
  }

  console.log(`  YC rows: ${startups.length} startups, ${founders.length} founders, dropped ${dropped.length}`);
  return { startups, founders, dropped, excludedCounts };
}

/* ------------------------------------------------------------------ */
/* Antler India (curated batch from public Antler India blog posts)   */
/* ------------------------------------------------------------------ */

function parseAntlerArticle(html) {
  const mainHtml = html.match(/<main[\s\S]*?<\/main>/i)?.[0] || html;
  const h1Match = mainHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const companyName = h1Match ? oneLine(stripHtml(h1Match[1])) : null;
  let subtitle = null;
  if (h1Match) {
    const after = mainHtml.slice(mainHtml.indexOf(h1Match[0]) + h1Match[0].length);
    const pMatch = after.match(/^\s*<p[^>]*>([\s\S]*?)<\/p>/i);
    if (pMatch) subtitle = oneLine(stripHtml(pMatch[1]));
  }
  const lines = stripHtml(mainHtml).split('\n').map((line) => oneLine(line)).filter(Boolean);
  // Drop the "Blog › Building & funding" breadcrumb, the H1, the author block and the subtitle.
  let bodyStart = lines.findIndex((line) => line === 'Company' || line === 'Antler India');
  if (bodyStart >= 0) bodyStart += 1;
  else bodyStart = lines.findIndex((line) => line === companyName) + 1;
  let bodyEnd = lines.findIndex((line, index) => index > bodyStart && /^Share article$/i.test(line));
  if (bodyEnd < 0) bodyEnd = lines.length;
  const bodyLines = lines.slice(bodyStart, bodyEnd).filter((line) => line !== companyName && line !== subtitle);

  // Founders block: "FOUNDER" / "FOUNDERS" followed by one or more "Name, Role" lines.
  const foundersIndex = bodyLines.findIndex((line) => /^FOUNDERS?:?$/.test(line));
  const parsedFounders = [];
  let articleLines = bodyLines;
  if (foundersIndex >= 0) {
    articleLines = bodyLines.slice(0, foundersIndex);
    for (let i = foundersIndex + 1; i < bodyLines.length && i <= foundersIndex + 8; i++) {
      const line = bodyLines[i];
      const match = line.match(/^(?:\d+\.\s*)?(.+?),\s*([A-Za-z][^,]*)$/);
      if (!match) break;
      parsedFounders.push({ name: match[1].trim(), role: match[2].trim() });
    }
  }
  const dateMatch = html.match(/datetime="(\d{4}-\d{2}-\d{2})/);
  return { companyName, subtitle, articleLines: articleLines.filter((line) => line.length > 30), parsedFounders, date: dateMatch?.[1] || null };
}

function firstNameVariants(name) {
  const titles = new Set(['dr.', 'dr', 'prof.', 'prof', 'mr.', 'mr', 'ms.', 'ms', 'mrs.', 'mrs']);
  return name.split(/\s+/).map((part) => part.replace(/[^A-Za-z]/g, '')).filter((part) => part.length >= 3 && !titles.has(part.toLowerCase()));
}

function bioForFounder(name, paragraphs) {
  const parts = firstNameVariants(name);
  const mentions = paragraphs.filter((para) => parts.some((part) => new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(para)));
  const bio = mentions.slice(0, 1).join(' ');
  return bio ? truncateAtSentence(oneLine(bio), 700) : null;
}

async function buildAntlerRows() {
  const config = JSON.parse(await fs.readFile(ANTLER_CONFIG, 'utf8'));
  const startups = [];
  const founders = [];
  const dropped = [];
  const seenFounderIds = new Set();

  for (const [slug, meta] of Object.entries(config.companies)) {
    const url = `${config.sourceBase}${slug}`;
    let html;
    try {
      ({ text: html } = await fetchCached(url, { key: `antler/blog/${slug}.html`, delayMs: 350, timeoutMs: 30000 }));
    } catch (err) {
      dropped.push({ slug, reason: `blog post fetch failed: ${err.message}` });
      continue;
    }
    const parsed = parseAntlerArticle(html);
    const name = parsed.companyName || slug;
    const founderSpecs = Array.isArray(meta.founders) && meta.founders.length ? meta.founders : parsed.parsedFounders;
    if (!founderSpecs.length) {
      dropped.push({ slug, name, reason: 'no founders found in post or config' });
      continue;
    }
    const { website, domain } = parseUrl(meta.website);
    const startupId = `antler-${slug}`;
    const descriptionParts = [];
    if (parsed.subtitle) descriptionParts.push(parsed.subtitle);
    if (parsed.articleLines.length) descriptionParts.push(parsed.articleLines.slice(0, 4).join('\n\n'));
    const description = cleanText(descriptionParts.join('\n\n')) || null;
    const sectors = Array.isArray(meta.sectors) && meta.sectors.length ? meta.sectors : ['Other'];
    const stage = meta.stage || 'Early';
    const city = meta.city || null;
    const state = meta.state || (city ? CITY_TO_STATE[city.toLowerCase()] || null : null);
    const signals = ['Antler India-backed'];
    if (stage === 'Early') signals.push('Early-stage');
    if (stage === 'Growth') signals.push('Growth-stage');
    const batchYear = config.batchYear || null;
    const textForTags = [description, name].filter(Boolean).join(' ');

    startups.push({
      id: startupId,
      slug: startupId,
      name,
      website,
      domain,
      oneLiner: parsed.subtitle || null,
      description,
      sectors,
      tags: sectors,
      industry: sectors[0] || null,
      city,
      state,
      country: 'India',
      locationRaw: meta.locationRaw || (city ? `${city}, ${state ? state : 'India'}, India` : 'India'),
      remoteFriendly: false,
      accelerator: 'Antler India',
      batch: config.batch || 'Antler India',
      batchYear,
      stage,
      teamSize: null,
      isHiring: null,
      topCompany: false,
      signals,
      curationNote: [config.batch, `${stage.toLowerCase()}-stage`, city].filter(Boolean).join(' · '),
      source: {
        name: config.sourceName,
        url,
        indexUrl: 'https://india.antler.co/blog',
        fetchedAt: TODAY,
      },
      _debug: { textForTags },
    });

    for (const spec of founderSpecs) {
      const founderName = oneLine(spec.name);
      if (!founderName) continue;
      let founderId = `${startupId}--${slugify(founderName)}`;
      let n = 2;
      while (seenFounderIds.has(founderId)) founderId = `${startupId}--${slugify(founderName)}-${n++}`;
      seenFounderIds.add(founderId);
      const role = oneLine(spec.role || 'Founder');
      const bio = bioForFounder(founderName, parsed.articleLines);
      founders.push({
        id: founderId,
        startupId,
        name: founderName,
        firstName: firstNameOf(founderName),
        role,
        roleKind: roleKind(role, bio || ''),
        bio,
        linkedinUrl: null,
        twitterUrl: null,
        isActive: true,
        source: { name: config.sourceName, url, fetchedAt: TODAY },
      });
    }
    await delay(0);
  }

  for (const startup of startups) delete startup._debug;
  console.log(`  Antler India rows: ${startups.length} startups, ${founders.length} founders, dropped ${dropped.length}`);
  return { startups, founders, dropped };
}

/* ------------------------------------------------------------------ */
/* Blume Ventures (public portfolio: active, India-located companies)  */
/* ------------------------------------------------------------------ */

// Blume's own sector labels (from each public company page) mapped to our canonical sectors.
// Preferred over keyword-guessing descriptions, which produces false positives like "real estate" in unrelated text.
const BLUME_TAG_SECTORS = {
  'AI/ ML': ['AI & ML'],
  'Artificial Intelligence': ['AI & ML'],
  'FinTech': ['Fintech'],
  'Healthcare': ['Health & Bio'],
  'EdTech': ['Edtech'],
  'Infrastructure SaaS & Dev Tools': ['Developer Tools'],
  'Horizontal SaaS': ['SaaS & B2B'],
  'SMB & Vertical SaaS': ['SaaS & B2B'],
  'B2B Services': ['SaaS & B2B'],
  'B2B Commerce & Marketplaces': ['SaaS & B2B'],
  'HRTech': ['SaaS & B2B'],
  'Commerce & Consumer Brands': ['Consumer & Marketplace'],
  'Commerce Enabler': ['Consumer & Marketplace'],
  'Consumer Services': ['Consumer & Marketplace'],
  'ConsumerTech': ['Consumer & Marketplace'],
  'Foodtech': ['Consumer & Marketplace'],
  'Media, Entertainment & Gaming': ['Consumer & Marketplace'],
  'ClimateTech': ['Climate & Energy'],
  'EV & Mobility': ['Climate & Energy', 'Logistics & Mobility'],
  'AgriTech': ['Climate & Energy'],
  'DeepTech': ['Hardware & Deep Tech'],
  'B2B Manufacturing': ['Hardware & Deep Tech'],
  'Logistics': ['Logistics & Mobility'],
  'Real Estate': ['PropTech & Real Estate'],
};

function sectorsFromBlumeTags(tags) {
  const set = new Set();
  for (const tag of tags) for (const sector of BLUME_TAG_SECTORS[tag] || []) set.add(sector);
  return SECTOR_ORDER.filter((sector) => set.has(sector)).slice(0, 4);
}

const WEBSITE_HOST_DENYLIST = /(^|\.)(google\.com|apple\.com|linkedin\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|blume\.vc)$/i;

/** Parse the Blume /startups listing into cards: slug, description, meta fields. */
function parseBlumeListing(html) {
  const starts = [...html.matchAll(/<div\s+id="([a-z0-9-]+)"/g)].filter((m) => !m[1].startsWith('filter-') && m[1] !== 'navigation');
  const seen = new Set();
  const cards = [];
  for (let i = 0; i < starts.length; i++) {
    const slug = starts[i][1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    const from = starts[i].index;
    const to = i + 1 < starts.length ? starts[i + 1].index : Math.min(html.length, from + 12000);
    let chunk = html.slice(from, to);
    const liEnd = chunk.indexOf('</li>');
    if (liEnd > 0) chunk = chunk.slice(0, liEnd);
    const descMatch = chunk.match(/<div[^>]*class="[^"]*richtext[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const description = descMatch ? oneLine(stripHtml(descMatch[1])) : '';
    const fields = {};
    for (const m of chunk.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) {
      const key = oneLine(stripHtml(m[1])).toLowerCase();
      if (key) fields[key] = oneLine(stripHtml(m[2]));
    }
    cards.push({ slug, description, fields });
  }
  return cards;
}

function parseBlumeLocation(rawLocations) {
  const parts = String(rawLocations || '').split(';').map((s) => s.trim()).filter(Boolean);
  const india = parts.find((p) => /^India\b/i.test(p));
  if (!india) return null;
  const rest = india.replace(/^India\s*,?\s*/i, '').trim();
  const city = rest ? normalizeCityName(rest) : null;
  return { city, state: city ? CITY_TO_STATE[city.toLowerCase()] || null : null, locationRaw: india };
}

/** Parse a Blume company page: title, website link, founders (with public LinkedIn), sector tags. */
function parseBlumeCompanyPage(html) {
  const title = oneLine(stripHtml((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '')).replace(/\s*-\s*Blume\s*$/i, '');
  const webAnchor = html.match(/<a[^>]+href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*?<span[^>]*>\s*Website\s*<\/span>/i);
  const website = webAnchor ? decodeEntities(webAnchor[1]).trim() : null;
  const headingMatch = html.match(/<h2[^>]*>\s*(Founders?|Co-?Founders?)\s*<\/h2>/i);
  const founders = [];
  let heading = null;
  if (headingMatch) {
    heading = oneLine(stripHtml(headingMatch[1]));
    const after = html.slice(headingMatch.index + headingMatch[0].length);
    const ul = after.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i);
    if (ul) {
      for (const li of ul[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const a = li[1].match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        const name = oneLine(stripHtml(a ? a[2] : li[1]));
        if (!name) continue;
        const href = a ? decodeEntities(a[1]).trim() : null;
        founders.push({ name, linkedinUrl: href && /linkedin\.com\/in\//i.test(href) ? href : null });
      }
    }
  }
  const sectorTags = [...new Set([...html.matchAll(/href="https:\/\/blume\.vc\/sectors\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => oneLine(stripHtml(m[1]))).filter(Boolean))];
  const categoryTags = [...new Set([...html.matchAll(/href="https:\/\/blume\.vc\/startups\/(?:model|stage|fund):[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => oneLine(stripHtml(m[1]))).filter(Boolean))];
  return { title, website, founders, heading, sectorTags, categoryTags };
}

const SITE_CACHE_FILE = path.join(CACHE_DIR, 'site-checks.json');
let siteCache = null;

async function loadSiteCache() {
  if (!siteCache) {
    try {
      siteCache = JSON.parse(await fs.readFile(SITE_CACHE_FILE, 'utf8'));
    } catch {
      siteCache = {};
    }
  }
  return siteCache;
}

async function isSiteAlive(url) {
  const cache = await loadSiteCache();
  if (!REFRESH && cache[url] && typeof cache[url].alive === 'boolean') return cache[url];
  let entry;
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(9000),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    });
    const status = res.status;
    const alive = status >= 200 && status < 500 && status !== 404 && status !== 410;
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    entry = { alive, status, checkedAt: TODAY };
  } catch (err) {
    entry = { alive: false, status: null, error: String(err.message || err).slice(0, 120), checkedAt: TODAY };
  }
  cache[url] = entry;
  return entry;
}

async function saveSiteCache() {
  if (!siteCache) return;
  await fs.mkdir(path.dirname(SITE_CACHE_FILE), { recursive: true });
  await fs.writeFile(SITE_CACHE_FILE, JSON.stringify(siteCache, null, 2), 'utf8');
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function buildBlumeRows() {
  console.log('Fetching Blume Ventures public portfolio…');
  const { text: listingHtml } = await fetchCached('https://blume.vc/startups', { key: 'blume/startups.html', timeoutMs: 45000 });
  const cards = parseBlumeListing(listingHtml);
  const activeIndia = cards.filter((c) => /^active$/i.test(c.fields['investment status'] || '') && parseBlumeLocation(c.fields['locations'] || ''));
  console.log(`  Blume active India candidates: ${activeIndia.length}`);
  const dropped = [];
  const prepared = [];

  for (const card of activeIndia) {
    const pageUrl = `https://blume.vc/${card.slug}`;
    let html;
    try {
      ({ text: html } = await fetchCached(pageUrl, { key: `blume/companies/${card.slug}.html`, delayMs: 1100, retries: 4, timeoutMs: 30000 }));
    } catch (err) {
      dropped.push({ slug: card.slug, reason: `company page fetch failed: ${err.message}` });
      continue;
    }
    if (/Access denied|Just a moment/i.test(html.slice(0, 3000))) {
      dropped.push({ slug: card.slug, reason: 'company page returned a bot challenge' });
      continue;
    }
    const detail = parseBlumeCompanyPage(html);
    if (!card.description) {
      dropped.push({ slug: card.slug, name: detail.title || card.slug, reason: 'no description on listing' });
      continue;
    }
    if (!detail.founders.length) {
      dropped.push({ slug: card.slug, name: detail.title || card.slug, reason: 'no founders listed on company page' });
      continue;
    }
    if (!detail.website) {
      dropped.push({ slug: card.slug, name: detail.title || card.slug, reason: 'no company website link' });
      continue;
    }
    const parsedSite = parseUrl(detail.website);
    if (!parsedSite.website || !parsedSite.domain || !/^https?:\/\//i.test(detail.website) || WEBSITE_HOST_DENYLIST.test(parsedSite.domain)) {
      dropped.push({ slug: card.slug, name: detail.title || card.slug, reason: `website is not a company site (${detail.website})` });
      continue;
    }
    prepared.push({ card, detail, pageUrl, website: parsedSite.website, domain: parsedSite.domain, loc: parseBlumeLocation(card.fields['locations'] || '') });
  }

  // A company marked "Active" by an investor can still have gone dark; require its website to respond.
  const aliveFlags = await mapWithConcurrency(prepared, 4, (item) => isSiteAlive(item.website));
  await saveSiteCache();

  const startups = [];
  const founders = [];
  const seenFounderIds = new Set();
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    if (!aliveFlags[i].alive) {
      dropped.push({ slug: item.card.slug, name: item.detail.title || item.card.slug, reason: `website unreachable (${aliveFlags[i].status ?? aliveFlags[i].error})` });
      continue;
    }
    const { card, detail, pageUrl, website, domain, loc } = item;
    const name = detail.title || card.slug;
    const description = card.description;
    const partneredYear = Number(card.fields['partnered in']) || null;
    const ownTags = [...detail.sectorTags, ...detail.categoryTags];
    let sectors = sectorsFromBlumeTags(ownTags);
    if (!sectors.length) {
      sectors = inferSectors({ text: [description, name].join(' | '), industry: '' }).filter((sector) => sector !== 'Other');
    }
    if (!sectors.length) {
      dropped.push({ slug: card.slug, name, reason: 'could not classify sector from public description' });
      continue;
    }
    const startupId = `blume-${card.slug}`;
    const signals = ['Blume Ventures-backed'];
    if (partneredYear && partneredYear >= 2023) signals.push('Recently funded (2023+)');
    startups.push({
      id: startupId,
      slug: startupId,
      name,
      website,
      domain,
      oneLiner: truncateAtSentence(description, 150),
      description,
      sectors,
      tags: [...new Set(ownTags)].slice(0, 10),
      industry: sectors[0] || null,
      city: loc.city,
      state: loc.state,
      country: 'India',
      locationRaw: loc.locationRaw,
      remoteFriendly: false,
      accelerator: 'Blume Ventures',
      batch: 'Blume Ventures',
      batchYear: partneredYear,
      stage: null,
      teamSize: null,
      isHiring: null,
      topCompany: false,
      signals,
      curationNote: ['Blume Ventures', partneredYear ? `partnered ${partneredYear}` : null, loc.city].filter(Boolean).join(' · '),
      source: {
        name: 'Blume Ventures public portfolio',
        url: pageUrl,
        indexUrl: 'https://blume.vc/startups',
        fetchedAt: TODAY,
      },
    });
    for (const f of detail.founders) {
      let founderId = `${startupId}--${slugify(f.name)}`;
      let n = 2;
      while (seenFounderIds.has(founderId)) founderId = `${startupId}--${slugify(f.name)}-${n++}`;
      seenFounderIds.add(founderId);
      const role = detail.heading && /co-?founder/i.test(detail.heading) ? 'Co-founder' : 'Founder';
      founders.push({
        id: founderId,
        startupId,
        name: f.name,
        firstName: firstNameOf(f.name),
        role,
        roleKind: 'Founder',
        bio: null,
        linkedinUrl: normalizeLinkedIn(f.linkedinUrl),
        twitterUrl: null,
        isActive: true,
        source: { name: 'Blume Ventures public portfolio', url: pageUrl, fetchedAt: TODAY },
      });
    }
  }
  console.log(`  Blume rows: ${startups.length} startups, ${founders.length} founders, dropped ${dropped.length}`);
  return { startups, founders, dropped, candidates: activeIndia.length };
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const yc = await buildYcRows();
  let antler = { startups: [], founders: [], dropped: [] };
  if (!SKIP_ANTLER) {
    console.log('Fetching Antler India public profiles…');
    antler = await buildAntlerRows();
  }
  let blume = { startups: [], founders: [], dropped: [], candidates: 0 };
  if (!SKIP_BLUME) {
    blume = await buildBlumeRows();
  }

  const startups = [...yc.startups, ...antler.startups, ...blume.startups].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const founders = [...yc.founders, ...antler.founders, ...blume.founders].sort((a, b) => (a.startupId === b.startupId ? a.name.localeCompare(b.name, 'en') : a.startupId.localeCompare(b.startupId, 'en')));

  // Sanity: ids unique, every founder belongs to a startup, every startup has a founder.
  const startupIds = new Set(startups.map((s) => s.id));
  if (startupIds.size !== startups.length) throw new Error('Duplicate startup ids generated');
  const founderIds = new Set(founders.map((f) => f.id));
  if (founderIds.size !== founders.length) throw new Error('Duplicate founder ids generated');
  const orphan = founders.find((f) => !startupIds.has(f.startupId));
  if (orphan) throw new Error(`Founder ${orphan.id} references missing startup ${orphan.startupId}`);
  const founderCounts = new Map();
  for (const f of founders) founderCounts.set(f.startupId, (founderCounts.get(f.startupId) || 0) + 1);
  const withoutFounders = startups.filter((s) => !founderCounts.get(s.id));
  if (withoutFounders.length) throw new Error(`Startups without founders: ${withoutFounders.map((s) => s.name).join(', ')}`);

  const countBy = (items, fn) => {
    const out = {};
    for (const item of items) {
      const value = fn(item);
      if (Array.isArray(value)) for (const v of value) out[v] = (out[v] || 0) + 1;
      else if (value != null) out[value] = (out[value] || 0) + 1;
    }
    return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  };

  const meta = {
    generatedAt: new Date().toISOString(),
    fetchedDate: TODAY,
    counts: {
      startups: startups.length,
      founders: founders.length,
      bySource: countBy(startups, (s) => s.source.name),
      startupsBySector: countBy(startups, (s) => s.sectors),
      startupsByCity: countBy(startups, (s) => s.city || 'Not stated'),
      startupsByStage: countBy(startups, (s) => s.stage || 'Not stated'),
      startupsByAccelerator: countBy(startups, (s) => s.accelerator),
      foundersWithBio: founders.filter((f) => f.bio).length,
      foundersWithLinkedIn: founders.filter((f) => f.linkedinUrl).length,
      startupsHiring: startups.filter((s) => s.isHiring === true).length,
      startupsWithWebsite: startups.filter((s) => s.website).length,
    },
    sources: [
      {
        name: 'Y Combinator public company directory (index via yc-oss mirror)',
        indexUrl: 'https://yc-oss.github.io/api/companies/all.json',
        companyUrlPattern: 'https://www.ycombinator.com/companies/{slug}',
        licenseNote: 'Publicly accessible company and founder information; read politely with delay and caching.',
      },
      {
        name: 'Antler India — public portfolio company profiles',
        indexUrl: 'https://india.antler.co/blog',
        config: 'scripts/data/antler-india-2026.json',
        licenseNote: 'Publicly accessible blog profiles; founder names/roles parsed from each post, supplementary attributes recorded in config.',
      },
      {
        name: 'Blume Ventures — public portfolio',
        indexUrl: 'https://blume.vc/startups',
        companyUrlPattern: 'https://blume.vc/{slug}',
        licenseNote: 'Publicly listed portfolio companies; active India-located companies with founders and website listed on the company page. Website liveness checked before inclusion.',
      },
    ],
    selection: {
      yc: {
        rule: 'all_locations contains India AND status is Active AND nonprofit is false AND website present AND at least one active founder is listed on the public YC company page',
        excluded: yc.excludedCounts,
        dropped: yc.dropped,
      },
      antler: {
        rule: 'Recent Antler India portfolio companies profiled on the public Antler India blog, with founders named in the profile or config; used as a recency supplement, not scraped at scale',
        dropped: antler.dropped,
      },
      blume: {
        rule: 'Blume Ventures portfolio listing marked Investment Status Active, located in India, with at least one founder and a company website on the blume.vc company page, and a website that responds (2xx-4xx other than 404/410)',
        candidates: blume.candidates,
        dropped: blume.dropped,
      },
    },
  };

  await fs.writeFile(path.join(DATA_DIR, 'startups.json'), JSON.stringify(startups, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(DATA_DIR, 'founders.json'), JSON.stringify(founders, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(DATA_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');

  console.log('\nDataset written:');
  console.log(`  data/startups.json  ${startups.length} startups`);
  console.log(`  data/founders.json  ${founders.length} founders`);
  console.log(`  data/meta.json`);
  console.log('  by sector:', JSON.stringify(meta.counts.startupsBySector));
  console.log('  by city:', JSON.stringify(meta.counts.startupsByCity));
  console.log('  by source:', JSON.stringify(meta.counts.bySource));
  console.log('  founder bio coverage:', `${meta.counts.foundersWithBio}/${founders.length}`, '| LinkedIn:', `${meta.counts.foundersWithLinkedIn}/${founders.length}`);
  if (yc.dropped.length) console.log('  YC dropped:', yc.dropped.map((d) => `${d.name} (${d.reason})`).join('; '));
  if (antler.dropped.length) console.log('  Antler dropped:', antler.dropped.map((d) => `${d.slug || d.name} (${d.reason})`).join('; '));
  if (blume.dropped.length) console.log('  Blume dropped:', blume.dropped.map((d) => `${d.slug || d.name} (${d.reason})`).join('; '));
}

main().catch((err) => {
  console.error('\nDataset build failed:', err);
  process.exitCode = 1;
});
