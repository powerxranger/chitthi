#!/usr/bin/env node
/**
 * Founder-email approach, run on the real dataset.
 *
 * 1. For each startup domain, check whether it can receive mail (MX records via Cloudflare DNS-over-HTTPS).
 * 2. For each founder at a mail-enabled domain, derive candidate work addresses from common patterns
 *    (first@, first.last@, firstlast@, first_last@, f.last@, firstl@) using the public founder name.
 * 3. Optionally verify a sample of candidates with an email verification provider when PINGUTIL_API_KEY
 *    is set (free tier: 300 mailbox checks/day, SMTP RCPT handshake, no message sent). Without a key
 *    nothing is marked verified: candidates stay labelled as pattern guesses on MX-valid domains.
 *
 * Outputs:
 *   data/founder-emails.json         derived candidates (gitignored; feeds the DB seed)
 *   data/founder-email-report.json   aggregate report with NO email addresses (committed)
 *
 * Usage: node scripts/founder-emails.mjs [--refresh] [--verify-sample 25]
 * This script never sends email.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, '.cache', 'dataset');
const DATA_DIR = path.join(ROOT, 'data');
const MX_CACHE_FILE = path.join(CACHE_DIR, 'mx.json');
const TODAY = new Date().toISOString().slice(0, 10);
const REFRESH = process.argv.includes('--refresh');
const VERIFY_SAMPLE_SIZE = (() => {
  const arg = process.argv.find((a) => a.startsWith('--verify-sample'));
  if (!arg) return 0;
  const eq = arg.split('=')[1];
  const next = process.argv[process.argv.indexOf(arg) + 1];
  const n = Number(eq ? eq : next);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 150) : 25;
})();

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const PATTERNS = [
  { key: 'first@', build: (f, l) => `${f}@` },
  { key: 'first.last@', build: (f, l) => `${f}.${l}@` },
  { key: 'firstlast@', build: (f, l) => `${f}${l}@` },
  { key: 'first_last@', build: (f, l) => `${f}_${l}@` },
  { key: 'f.last@', build: (f, l) => `${f[0]}.${l}@` },
  { key: 'firstl@', build: (f, l) => `${f}${l[0]}@` },
];

const TITLES = new Set(['dr', 'dr.', 'prof', 'prof.', 'mr', 'mr.', 'ms', 'ms.', 'mrs', 'mrs.', 'shri', 'smt', 'smt.']);
const SUFFIXES = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'phd', 'ph.d.']);

function asciiWord(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

function nameParts(fullName) {
  const raw = String(fullName || '')
    .replace(/,/g, ' ')
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !TITLES.has(part.toLowerCase()) && !SUFFIXES.has(part.toLowerCase()));
  if (raw.length === 0) return null;
  const words = raw.map(asciiWord).filter(Boolean);
  if (words.length === 0) return null;
  if (words.length === 1) return { first: words[0], last: null };
  return { first: words[0], last: words[words.length - 1] };
}

function candidatesFor(fullName, domain) {
  const parts = nameParts(fullName);
  if (!parts) return [];
  const out = [];
  const seen = new Set();
  for (const pattern of PATTERNS) {
    if (pattern.key !== 'first@' && !parts.last) continue;
    const local = pattern.build(parts.first, parts.last || '');
    const email = `${local}${domain}`.toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({ email, pattern: pattern.key });
  }
  return out;
}

function normalizeDomain(raw) {
  const value = String(raw || '').trim().toLowerCase().replace(/^www\./, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) return null;
  return value;
}

async function loadJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function lookupMx(domain) {
  const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`;
  const res = await fetch(url, {
    headers: { accept: 'application/dns-json' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`DoH HTTP ${res.status}`);
  const json = await res.json();
  if (json.Status !== 0) return { hasMx: false, mxHosts: [], dnsStatus: json.Status };
  const records = (json.Answer || [])
    .filter((answer) => answer.type === 15)
    .map((answer) => {
      const parts = String(answer.data).trim().split(/\s+/);
      const priority = Number(parts[0]);
      const host = String(parts[1] || '').replace(/\.$/, '').toLowerCase();
      return { priority: Number.isFinite(priority) ? priority : 0, host };
    })
    .filter((record) => record.host && record.host !== '.')
    .sort((a, b) => a.priority - b.priority || a.host.localeCompare(b.host));
  return { hasMx: records.length > 0, mxHosts: [...new Set(records.map((r) => r.host))].slice(0, 4), dnsStatus: 0 };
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

/** Optional mailbox verification through pingutil's free tier (requires an API key). */
async function verifyWithPingutil(email, apiKey) {
  const res = await fetch('https://pingutil.com/v1/verify', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`pingutil HTTP ${res.status}: ${body.slice(0, 140)}`);
  }
  return res.json();
}

async function main() {
  const startups = await loadJson(path.join(DATA_DIR, 'startups.json'), []);
  const founders = await loadJson(path.join(DATA_DIR, 'founders.json'), []);
  if (!startups.length || !founders.length) throw new Error('Run scripts/build-dataset.mjs first.');

  const startupById = new Map(startups.map((s) => [s.id, s]));
  const domains = [...new Set(startups.map((s) => normalizeDomain(s.domain)).filter(Boolean))].sort();
  const mxCache = await loadJson(MX_CACHE_FILE, {});
  const toFetch = REFRESH ? domains : domains.filter((d) => !mxCache[d] || typeof mxCache[d].hasMx !== 'boolean');

  console.log(`Checking MX records for ${domains.length} domains (${toFetch.length} live lookups, ${domains.length - toFetch.length} cached)…`);
  let mxErrors = 0;
  await mapWithConcurrency(toFetch, 5, async (domain) => {
    try {
      const result = await lookupMx(domain);
      mxCache[domain] = { ...result, checkedAt: TODAY };
    } catch (err) {
      mxErrors += 1;
      // Keep a transient error separate from a real "no MX" answer.
      mxCache[domain] = { hasMx: false, mxHosts: [], error: String(err.message || err).slice(0, 120), checkedAt: TODAY };
    }
    await delay(40);
  });
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(MX_CACHE_FILE, JSON.stringify(mxCache, null, 2), 'utf8');

  const candidates = [];
  let noDomain = 0;
  let noName = 0;
  for (const founder of founders) {
    const startup = startupById.get(founder.startupId);
    const domain = startup ? normalizeDomain(startup.domain) : null;
    if (!domain) {
      noDomain += 1;
      candidates.push({ founderId: founder.id, email: null, emailPattern: null, emailStatus: 'not_found', emailConfidence: null, emailSource: 'No company domain on record', emailCheckedAt: TODAY });
      continue;
    }
    const options = candidatesFor(founder.name, domain);
    if (options.length === 0) {
      noName += 1;
      candidates.push({ founderId: founder.id, email: null, emailPattern: null, emailStatus: 'not_found', emailConfidence: null, emailSource: 'No usable name for an email pattern', emailCheckedAt: TODAY });
      continue;
    }
    const mx = mxCache[domain];
    if (!mx || !mx.hasMx) {
      candidates.push({ founderId: founder.id, email: null, emailPattern: null, emailStatus: 'not_found', emailConfidence: null, emailSource: `Domain ${domain} has no usable MX record`, emailCheckedAt: TODAY });
      continue;
    }
    const primary = options[0];
    candidates.push({
      founderId: founder.id,
      email: primary.email,
      emailPattern: primary.pattern,
      emailStatus: 'mx_ok',
      emailConfidence: 'low',
      emailSource: `Pattern guess from public name + ${domain} (domain has MX; mailbox not verified)`,
      emailCheckedAt: TODAY,
    });
  }

  // Optional sample verification, only if the user has provided a verifier key.
  const verification = {
    attempted: 0,
    valid: 0,
    invalid: 0,
    riskyOrUnknown: 0,
    skippedReason: null,
  };
  const apiKey = process.env.PINGUTIL_API_KEY?.trim();
  if (VERIFY_SAMPLE_SIZE > 0) {
    if (!apiKey) {
      verification.skippedReason = 'No PINGUTIL_API_KEY set; nothing was marked verified.';
    } else {
      const sample = candidates.filter((c) => c.email).slice(0, VERIFY_SAMPLE_SIZE);
      console.log(`Verifying ${sample.length} candidates with pingutil…`);
      for (const item of sample) {
        try {
          const result = await verifyWithPingutil(item.email, apiKey);
          verification.attempted += 1;
          if (result.status === 'valid') {
            item.emailStatus = 'verified';
            item.emailConfidence = 'high';
            item.emailSource = 'Public name + domain pattern; mailbox accepted by SMTP check via pingutil';
            verification.valid += 1;
          } else if (result.status === 'invalid') {
            item.emailStatus = 'not_found';
            item.emailConfidence = null;
            item.emailSource = `Pattern candidate rejected by pingutil (${result.reason || 'invalid'})`;
            verification.invalid += 1;
          } else {
            item.emailStatus = 'mx_ok';
            item.emailConfidence = 'low';
            item.emailSource = `Pattern guess; verifier returned ${result.status}${result.reason ? ` (${result.reason})` : ''}`;
            verification.riskyOrUnknown += 1;
          }
          item.emailCheckedAt = TODAY;
        } catch (err) {
          console.warn(`  ! verification failed for ${item.founderId}: ${err.message}`);
        }
        await delay(1100); // stay under 60 requests/min
      }
    }
  } else {
    verification.skippedReason = 'Verification step not requested; candidates are labelled mx_ok (pattern guess).';
  }

  await fs.writeFile(path.join(DATA_DIR, 'founder-emails.json'), JSON.stringify(candidates, null, 2) + '\n', 'utf8');

  const withEmail = candidates.filter((c) => c.email);
  const domainsWithMx = domains.filter((d) => mxCache[d]?.hasMx).length;
  const domainsWithoutMx = domains.filter((d) => mxCache[d] && !mxCache[d].hasMx && !mxCache[d].error).length;
  const domainsErrored = domains.filter((d) => mxCache[d]?.error).length;
  const statusDistribution = {};
  for (const c of candidates) statusDistribution[c.emailStatus] = (statusDistribution[c.emailStatus] || 0) + 1;
  const report = {
    generatedAt: new Date().toISOString(),
    method: {
      discovery: 'Derive work-email candidates from each founder\'s public name and company domain using six common patterns; first@ is the primary candidate.',
      dns: 'MX lookup via Cloudflare DNS-over-HTTPS (https://cloudflare-dns.com/dns-query); a domain must publish an MX record before a candidate is emitted.',
      verification: 'Mailbox verification is an SMTP RCPT handshake (no message is sent). scripts/founder-emails.mjs supports pingutil (free tier: 300 checks/day) when PINGUTIL_API_KEY is set. Without a key, candidates stay labelled mx_ok / low confidence and are never shown as verified.',
      noEmailSent: true,
    },
    totals: {
      startups: startups.length,
      founders: founders.length,
      domainsChecked: domains.length,
      domainsWithMx,
      domainsWithoutMx,
      domainsErrored,
      mxLookupErrorsThisRun: mxErrors,
      foundersWithCandidate: withEmail.length,
      founderCoveragePct: Math.round((withEmail.length / founders.length) * 1000) / 10,
      foundersWithoutDomain: noDomain,
      foundersWithoutUsableName: noName,
    },
    candidateStatus: statusDistribution,
    candidatePatternPolicy: {
      displayedCandidate: 'first@ (primary)',
      patternsInOrder: PATTERNS.map((p) => p.key),
      note: 'The primary shown in the app is a guess; alternate patterns are derivable from the same public name and should be tried when verification rejects it.',
    },
    confidenceDistribution: withEmail.reduce((acc, c) => {
      acc[c.emailConfidence || 'none'] = (acc[c.emailConfidence || 'none'] || 0) + 1;
      return acc;
    }, {}),
    verification,
    caveats: [
      'A pattern guess on a domain with MX is a candidate, not a confirmed inbox. Common patterns vary by company; some companies use role addresses or nicknames.',
      'Verification (SMTP RCPT handshake) can reject role/catch-all behaviour; catch-all domains cannot be confirmed this way alone.',
      'Nothing in this pipeline sends email. The tool only test-sends to the user\'s own saved address.',
    ],
  };
  await fs.writeFile(path.join(DATA_DIR, 'founder-email-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

  console.log('\nFounder email approach complete:');
  console.log(`  domains: ${domains.length} checked, ${domainsWithMx} with MX, ${domainsWithoutMx} without MX, ${domainsErrored} lookup errors`);
  console.log(`  founders with a candidate: ${withEmail.length}/${founders.length} (${report.totals.founderCoveragePct}%)`);
  console.log('  statuses:', JSON.stringify(statusDistribution));
  console.log('  verification:', JSON.stringify(verification));
  console.log('  wrote data/founder-emails.json (gitignored) and data/founder-email-report.json');
}

main().catch((err) => {
  console.error('Founder-email script failed:', err);
  process.exitCode = 1;
});
