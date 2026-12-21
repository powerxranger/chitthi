import { describe, expect, it } from 'vitest';
import { composeEmail } from '../src/core/emailCompose.js';
import { scoreMatch } from '../src/core/matching.js';
import { loadConfig } from '../src/config.js';
import { createDeepSeekPolisher, validatePolished, type PolishRequest } from '../src/polish.js';
import { makeFounder, makeProfile, makeStartup } from './helpers.js';

function buildRequest(): PolishRequest {
  const profile = makeProfile();
  const founder = makeFounder();
  const startup = makeStartup();
  const match = scoreMatch(profile, founder, startup);
  const draft = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
  return { draft, profile, founder, startup, match, tone: 'concise', variant: 0 };
}

const validPolished = (request: PolishRequest) => ({
  subject: `Quick question for ${request.founder.firstName}`,
  body: request.draft.body.replace(/^Hi /, 'Hello '),
});

function configWithKey(key: string | null) {
  return loadConfig({
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    MAIL_MODE: 'dry_run',
    DEEPSEEK_API_KEY: key || '',
    DEEPSEEK_BASE_URL: 'https://deepseek.example/',
    DEEPSEEK_MODEL: 'deepseek-flash',
  } as NodeJS.ProcessEnv);
}

describe('polished draft validation', () => {
  it('accepts a valid rephrase of the factual template', () => {
    const request = buildRequest();
    const result = validatePolished(validPolished(request), request);
    expect(result).not.toBeNull();
    expect(result?.subject.length).toBeLessThanOrEqual(78);
    expect(result?.body.startsWith('Hello Riya,')).toBe(true);
  });

  it('rejects drafts that break names, greeting, length, formatting or add unsourced facts', () => {
    const request = buildRequest();
    const base = request.draft.body;
    const bad = [
      'not an object',
      { subject: 'x'.repeat(79), body: base.replace(/^Hi /, 'Hello ') },
      { subject: 'Line\nBreak', body: base.replace(/^Hi /, 'Hello ') },
      { subject: 'Hi', body: base.replace(/^Hi Riya,/, 'Hi Priya,') }, // wrong first name in greeting
      { subject: 'Hi', body: base.replace(/^Hi Riya,/, 'Hey there,') },
      { subject: 'Hi', body: base.replace(/^Hi Riya,\n/, '').replace('Ananya Iyer', 'A. Person').replace('Ananya Iyer', 'A. Person') },
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ').replaceAll('Testco', 'OtherCo') },
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ') + ' Our users save 42 hours a week.' }, // new number
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ') + ' See https://invented.example/portfolio.' }, // new link
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ').replace('Best,', '**Best,**') }, // markdown
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ') + ' [Your Company]' }, // placeholder
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ') + ' extra'.repeat(140) }, // too long
      { subject: 'Hi', body: base.replace(/^Hi /, 'Hello ').replace('Testco', '**Testco**') },
    ];
    for (const candidate of bad) {
      expect(validatePolished(candidate, request), JSON.stringify(candidate).slice(0, 120)).toBeNull();
    }
  });

  it('rejects drafts shorter than the minimum polish length', () => {
    const request = buildRequest();
    const result = validatePolished({ subject: 'Quick note', body: 'Hi Riya,\n\nAnanya Iyer admires Testco.\n\nBest,\nAnanya Iyer' }, request);
    expect(result).toBeNull();
  });

  it('requires the sign-off links and labels from the template to survive polishing', () => {
    const profile = makeProfile({
      links: {
        github: 'https://github.com/example-user',
        linkedin: 'https://www.linkedin.com/in/example-user',
        portfolio: 'https://example-user.dev/',
      },
    });
    const founder = makeFounder();
    const startup = makeStartup();
    const match = scoreMatch(profile, founder, startup);
    const draft = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    const request: PolishRequest = { draft, profile, founder, startup, match, tone: 'concise', variant: 0 };
    const polishedBody = draft.body.replace(/^Hi /, 'Hello ');
    expect(validatePolished({ subject: 'Quick note', body: polishedBody }, request)).not.toBeNull();
    expect(validatePolished({ subject: 'Quick note', body: polishedBody.replace('Portfolio: ', '') }, request)).toBeNull();
    expect(validatePolished({ subject: 'Quick note', body: polishedBody.replace('GitHub: ', '') }, request)).toBeNull();
    expect(validatePolished({ subject: 'Quick note', body: polishedBody.replace('https://example-user.dev/', '') }, request)).toBeNull();
  });
});

describe('DeepSeek polisher adapter', () => {
  it('returns null without calling fetch when no API key is configured', async () => {
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      throw new Error('should not be called');
    }) as unknown as typeof fetch;
    const polisher = createDeepSeekPolisher(configWithKey(null), fakeFetch);
    expect(await polisher(buildRequest())).toBeNull();
    expect(called).toBe(false);
  });

  it('sends only grounded facts, requests JSON, and accepts a valid response', async () => {
    const request = buildRequest();
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init || {} });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify(validPolished(request)) } }],
          usage: { prompt_tokens: 912, completion_tokens: 84, total_tokens: 996, prompt_cache_hit_tokens: 128, prompt_cache_miss_tokens: 784 },
        }),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    const polisher = createDeepSeekPolisher(configWithKey('test-key-123'), fakeFetch);
    const result = await polisher(request);
    expect(result).not.toBeNull();
    expect(result?.subject).toBe('Quick question for Riya');
    expect(result?.usage).toEqual({
      promptTokens: 912,
      completionTokens: 84,
      totalTokens: 996,
      cacheHitTokens: 128,
      cacheMissTokens: 784,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://deepseek.example/chat/completions');
    expect(calls[0].init.method).toBe('POST');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer test-key-123');
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.model).toBe('deepseek-flash');
    expect(sent.thinking).toEqual({ type: 'disabled' });
    expect(sent.response_format).toEqual({ type: 'json_object' });
    expect(sent.messages[0].role).toBe('system');
    expect(sent.messages[0].content).toMatch(/Use ONLY facts/i);
    const payload = JSON.parse(sent.messages[1].content);
    expect(payload).toHaveProperty('draftToPolish');
    expect(payload.profile.fullName).toBe('Ananya Iyer');
    expect(payload.startup.name).toBe('Testco');
    expect(payload.founder.bio).toBe(request.founder.bio);
    expect(JSON.stringify(payload)).not.toContain('test-key-123');
  });

  it('retries once at lower temperature if the first polished draft fails validation', async () => {
    const request = buildRequest();
    const bodies: string[] = [];
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body || ''));
      const good = bodies.length === 2;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify(good ? validPolished(request) : { subject: 'x', body: 'too short' }) } }],
        }),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    const result = await createDeepSeekPolisher(configWithKey('test-key-123'), fakeFetch)(request);
    expect(result).not.toBeNull();
    expect(result?.subject).toBe('Quick question for Riya');
    expect(bodies).toHaveLength(2);
    expect(JSON.parse(bodies[0]).temperature).toBe(0.5);
    expect(JSON.parse(bodies[1]).temperature).toBe(0.25);
  });

  it('returns null (for template fallback) on HTTP errors, malformed JSON, failed validation and network errors', async () => {
    const request = buildRequest();
    const respond = (body: unknown, ok = true, status = 200) =>
      (async () => ({ ok, status, json: async () => body })) as unknown as typeof fetch;
    const key = 'k';

    expect(await createDeepSeekPolisher(configWithKey(key), respond({}, false, 500))(request)).toBeNull();
    expect(await createDeepSeekPolisher(configWithKey(key), respond({ choices: [{ message: { content: 'not json' } }] }))(request)).toBeNull();
    expect(
      await createDeepSeekPolisher(configWithKey(key), respond({ choices: [{ message: { content: JSON.stringify({ subject: 'x', body: 'too short' }) } }] }))(request),
    ).toBeNull();
    const throwing = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await createDeepSeekPolisher(configWithKey(key), throwing)(request)).toBeNull();
  });
});
