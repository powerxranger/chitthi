import type { Config } from './config.js';
import { cleanStartupSummary, draftProblems, maxBodyWords, type ComposedEmail } from './core/emailCompose.js';
import type { FounderMatch } from './core/matching.js';
import { escapeRegExp, wordCount } from './core/text.js';
import type { Founder, Profile, Startup, Tone } from './core/types.js';

export interface PolishRequest {
  draft: ComposedEmail;
  profile: Profile;
  founder: Founder;
  startup: Startup;
  match: FounderMatch;
  tone: Tone;
  variant: number;
}

export interface PolishUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
}

export interface PolishedText {
  subject: string;
  body: string;
  /** Provider token usage, when the AI provider reports it. */
  usage?: PolishUsage;
}

/** Validate provider usage numbers before they reach an API response. */
export function sanitizeUsage(raw: unknown): PolishUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const num = (key: string): number | undefined => (typeof value[key] === 'number' && Number.isFinite(value[key]) ? (value[key] as number) : undefined);
  const promptTokens = num('promptTokens') ?? num('prompt_tokens');
  const completionTokens = num('completionTokens') ?? num('completion_tokens');
  if (promptTokens === undefined || completionTokens === undefined) return null;
  const cacheHitTokens = num('cacheHitTokens') ?? num('prompt_cache_hit_tokens');
  const cacheMissTokens = num('cacheMissTokens') ?? num('prompt_cache_miss_tokens');
  return {
    promptTokens,
    completionTokens,
    totalTokens: num('totalTokens') ?? num('total_tokens') ?? promptTokens + completionTokens,
    ...(cacheHitTokens !== undefined ? { cacheHitTokens } : {}),
    ...(cacheMissTokens !== undefined ? { cacheMissTokens } : {}),
  };
}

/** Returns polished text, or null to fall back to the deterministic template. Never throws. */
export type Polisher = (request: PolishRequest) => Promise<PolishedText | null>;

const POLISH_MIN_WORDS = 55;

function digitsIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const match of text.matchAll(/\d+/g)) out.add(match[0]);
  return out;
}

/**
 * Validate an AI-polished draft against the deterministic template's facts.
 * Rejects anything that drops the right names, changes length limits, adds numbers not present in the
 * source facts, or uses markdown/placeholders. Exported for unit tests.
 */
export function validatePolished(candidate: unknown, request: PolishRequest): PolishedText | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const { subject: rawSubject, body: rawBody } = candidate as { subject?: unknown; body?: unknown };
  if (typeof rawSubject !== 'string' || typeof rawBody !== 'string') return null;
  if (/[\r\n]/.test(rawSubject)) return null;
  const subject = rawSubject.replace(/[ \t]+/g, ' ').trim();
  const body = rawBody.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!subject || subject.length > 78) return null;
  if (!body || body.length > 6000) return null;
  if (/[\[\]{}`]|\*\*|__|^#+\s/m.test(`${subject}\n${body}`)) return null;
  if (draftProblems({ subject, body }).length > 0) return null;

  const { profile, founder, startup, tone } = request;
  const firstName = founder.firstName || founder.name.split(/\s+/)[0];
  const greeting = new RegExp(`^(?:Hi|Hello) ${escapeRegExp(firstName)},`);
  if (!greeting.test(body)) return null;
  const lowerBody = body.toLowerCase();
  for (const required of [profile.fullName, startup.name, founder.firstName]) {
    if (required && !lowerBody.includes(required.toLowerCase())) return null;
  }

  const words = wordCount(body);
  const maxWords = maxBodyWords(tone);
  if (words < POLISH_MIN_WORDS || words > maxWords) return null;

  // No new numbers: every digit sequence in the polished copy must already exist in the source facts.
  const sourceText = [
    request.draft.subject,
    request.draft.body,
    profile.fullName,
    profile.headline || '',
    ...(profile.skills || []),
    ...(profile.interests || []),
    profile.lookingFor || '',
    profile.answers?.whatSpendTimeOn || '',
    founder.name,
    founder.role,
    founder.bio || '',
    startup.name,
    startup.oneLiner,
    startup.description,
    startup.city || '',
  ].join(' ');
  const knownDigits = digitsIn(sourceText);
  for (const digits of digitsIn(`${subject} ${body}`)) {
    if (!knownDigits.has(digits)) return null;
  }

  // Links are kept exactly as the template had them: no new URLs, no dropped URLs, labels intact.
  const cleanUrl = (url: string) => url.replace(/[).,;]+$/, '');
  const templateUrls = new Set((request.draft.body.match(/https?:\/\/\S+/g) || []).map(cleanUrl));
  const polishedUrls = new Set((body.match(/https?:\/\/\S+/g) || []).map(cleanUrl));
  for (const url of [...templateUrls, ...polishedUrls]) {
    if (!templateUrls.has(url) || !polishedUrls.has(url)) return null;
  }
  for (const label of ['GitHub:', 'LinkedIn:', 'Portfolio:']) {
    if (request.draft.body.includes(label) && !body.includes(label)) return null;
  }

  return { subject, body };
}

function buildAllowedFacts(request: PolishRequest): Record<string, unknown> {
  const { profile, founder, startup, match, tone } = request;
  return {
    tone,
    profile: {
      fullName: profile.fullName,
      headline: profile.headline || null,
      location: profile.location || null,
      college: profile.college || null,
      major: profile.major || null,
      graduationYear: profile.graduationYear ?? null,
      skills: profile.skills || [],
      interests: profile.interests || [],
      lookingFor: profile.lookingFor || null,
      answers: profile.answers || {},
      links: profile.links || {},
    },
    founder: { name: founder.name, firstName: founder.firstName, role: founder.role, bio: founder.bio || null },
    startup: {
      name: startup.name,
      oneLiner: cleanStartupSummary(startup.oneLiner),
      sectors: startup.sectors,
      city: startup.city || null,
      batch: startup.batch || null,
      accelerator: startup.accelerator,
    },
    matchReasons: match.reasons.map((reason) => ({ label: reason.label, detail: reason.detail, evidence: reason.evidence })),
    draftToPolish: { subject: request.draft.subject, body: request.draft.body },
  };
}

const SYSTEM_PROMPT = `You are an editor polishing a short cold outreach email written by a student or early-career builder to a startup founder in India.
Rewrite the draft so it reads naturally, warmly and confidently, keeping the writer's voice. Sound like a real person writing one specific founder, not a template: short sentences, natural contractions, no corporate filler, no repeated startup name, no stacked em-dashes, no exclamation marks.
Hard rules:
- Use ONLY facts present in the supplied JSON (profile, founder, startup, matchReasons, draftToPolish). Never invent or imply an employer, school, mutual connection, shared interest, metric, number, achievement or link that is not in the JSON.
- Do not add any new numbers or links, and do not drop existing links.
- Keep the sign-off exactly as supplied in draftToPolish, including the "Best," line, the writer's full name, and all links with their labels: "GitHub: ...", "LinkedIn: ...", "Portfolio: ...". Keep them plain text.
- Keep the greeting as "Hi <firstName>," or "Hello <firstName>," on its own line.
- Keep the writer's name, degree/headline wording, founder first name and startup name spelled correctly (keep the original capitalization of proper nouns like "Information Technology").
- Keep it plain text: no markdown, no placeholders, no bullet points, no subject line inside the body.
- Keep the body (including greeting and sign-off) between 65 and the tone's word budget (concise: 110 words, warm: 135 words).
- Keep the subject on one line, at most 78 characters, specific and natural.
- Return ONLY valid JSON: {"subject": "...", "body": "..."}`;

/** DeepSeek-backed polisher. Returns null (fallback to template) when no key is configured or both attempts fail. */
export function createDeepSeekPolisher(config: Config, fetchImpl: typeof fetch = fetch): Polisher {
  const apiKey = config.deepseekApiKey;
  if (!apiKey) return async () => null;
  return async (request) => {
    const payload = buildAllowedFacts(request);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetchImpl(`${config.deepseekBaseUrl}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: config.deepseekModel,
            temperature: attempt === 0 ? 0.5 : 0.25,
            max_tokens: 800,
            // Short rewrite task: skip V4.1 Flash's default thinking mode so JSON is fast, cheap and never truncated.
            thinking: { type: 'disabled' },
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: JSON.stringify(payload) },
            ],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          console.warn(`[polish] DeepSeek HTTP ${res.status} (attempt ${attempt + 1}); ${attempt === 0 ? 'retrying' : 'using template draft'}.`);
          continue;
        }
        const json = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            prompt_cache_hit_tokens?: number;
            prompt_cache_miss_tokens?: number;
          };
        };
        const content = json.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(content);
        } catch {
          console.warn(`[polish] DeepSeek returned non-JSON (attempt ${attempt + 1}); ${attempt === 0 ? 'retrying' : 'using template draft'}.`);
          continue;
        }
        const valid = validatePolished(parsed, request);
        if (!valid) {
          console.warn(`[polish] DeepSeek draft failed grounding checks (attempt ${attempt + 1}); ${attempt === 0 ? 'retrying' : 'using template draft'}.`);
          continue;
        }
        const usage = sanitizeUsage(json.usage);
        return usage ? { ...valid, usage } : valid;
      } catch (err) {
        console.warn(`[polish] DeepSeek failed (${(err as Error).message}) on attempt ${attempt + 1}.`);
      }
    }
    return null;
  };
}
