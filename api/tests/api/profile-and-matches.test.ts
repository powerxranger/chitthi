import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auth, baseProfile, createTestApp, dbClient, multipartFile, newSessionId } from './helpers.js';

const fixture = (name: string) => fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
});

describe('health, meta and sessions', () => {
  it('serves health and dataset metadata without exposing emails or keys', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true });

    const meta = await app.inject({ method: 'GET', url: '/api/meta' });
    expect(meta.statusCode).toBe(200);
    const body = meta.json();
    expect(body.dataset).toMatchObject({ startups: 251, founders: 488 });
    expect(body.dataset.byAccelerator.map((item: { name: string }) => item.name)).toEqual(
      expect.arrayContaining(['Y Combinator', 'Blume Ventures', 'Antler India']),
    );
    expect(body.features).toMatchObject({ aiPolish: false, emailDelivery: 'dry_run' });
    expect(body.sectors).toHaveLength(11);
    expect(JSON.stringify(body)).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
  });

  it('requires a valid X-Client-Id on session routes and starts with an empty profile', async () => {
    const missing = await app.inject({ method: 'GET', url: '/api/profile' });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.code).toBe('client_id_required');

    const invalid = await app.inject({ method: 'GET', url: '/api/profile', headers: { 'x-client-id': 'not-a-uuid' } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('client_id_invalid');

    const sessionId = newSessionId();
    const fresh = await app.inject({ method: 'GET', url: '/api/profile', headers: auth(sessionId) });
    expect(fresh.statusCode).toBe(200);
    expect(fresh.json()).toEqual({ profile: null });
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/definitely-not-a-route' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });
});

describe('background profile, CV upload and persistence', () => {
  it('loads the bundled sample profile and keeps it across requests', async () => {
    const sessionId = newSessionId();
    const res = await app.inject({ method: 'POST', url: '/api/profile/sample', headers: auth(sessionId) });
    expect(res.statusCode).toBe(200);
    const { profile } = res.json();
    expect(profile).toMatchObject({ fullName: 'Ananya Iyer', isSample: true, email: null, college: 'BITS Pilani', location: 'Bengaluru' });
    expect(profile.skills).toContain('RAG');
    expect(profile.email).toBeNull(); // no test-send address until the reviewer adds their own

    const again = await app.inject({ method: 'GET', url: '/api/profile', headers: auth(sessionId) });
    expect(again.json().profile.fullName).toBe('Ananya Iyer');
    expect(again.json().profile.isSample).toBe(true);
  });

  it('clears the sample flag when saving facts parsed from the user\u2019s own CV', async () => {
    const sessionId = newSessionId();
    await app.inject({ method: 'POST', url: '/api/profile/sample', headers: auth(sessionId) });
    const payload = baseProfile({
      fullName: 'Aarav Sharma',
      email: 'aarav@example.com',
      headline: 'Information Technology at Example Institute of Technology · Class of 2026',
      location: 'Pune',
      college: 'Example Institute of Technology',
      major: 'Information Technology',
      graduationYear: 2026,
      links: { github: 'github.com/example-user', linkedin: 'linkedin.com/in/aarav-sharma', portfolio: 'https://aarav.example.app' },
      factsMeta: { fullName: 'cv', skills: 'cv', experience: 'cv', links: 'cv' },
    });
    const saved = await app.inject({ method: 'PUT', url: '/api/profile', headers: auth(sessionId), payload });
    expect(saved.statusCode).toBe(200);
    const profile = saved.json().profile;
    expect(profile.fullName).toBe('Aarav Sharma');
    expect(profile.isSample).toBe(false);
    expect(profile.location).toBe('Pune');
  });

  it('validates profile input with friendly messages and field names', async () => {
    const sessionId = newSessionId();
    const cases: [Record<string, unknown>, RegExp, string][] = [
      [{}, /add your name/i, 'fullName'],
      [{ fullName: 'Test', email: 'not-an-email' }, /valid email/i, 'email'],
      [{ fullName: 'Test', graduationYear: 1800 }, /graduation year/i, 'graduationYear'],
      [{ fullName: 'Test', preferredSectors: ['Underwater Basket Weaving'] }, /supported list/i, 'preferredSectors'],
      [{ fullName: 'Test', links: { github: 'not a link' } }, /full link/i, 'links.github'],
      [{ fullName: 'Test', experience: [{ company: '', role: 'Intern' }] }, /company/i, 'experience.0.company'],
    ];
    for (const [payload, pattern, field] of cases) {
      const res = await app.inject({ method: 'PUT', url: '/api/profile', headers: auth(sessionId), payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      const err = res.json().error;
      expect(err.code).toBe('validation_error');
      expect(err.message).toMatch(pattern);
      expect(err.fields[field]).toBeTruthy();
    }
  });

  it('saves a reviewed profile, normalises it, and reads it back from Postgres in a new app instance', async () => {
    const sessionId = newSessionId();
    const payload = baseProfile({
      fullName: 'Meera Nair',
      email: 'Meera.Nair@Example.com',
      skills: ['Python', 'LLMs', ' Python '],
      links: { github: 'github.com/meera' },
      factsMeta: { skills: 'cv', unknown: 'nonsense' },
      answers: { whatSpendTimeOn: 'Building LLM tools and playing badminton.' },
    });
    const saved = await app.inject({ method: 'PUT', url: '/api/profile', headers: auth(sessionId), payload });
    expect(saved.statusCode).toBe(200);
    const profile = saved.json().profile;
    expect(profile.email).toBe('meera.nair@example.com');
    expect(profile.skills).toEqual(['Python', 'LLMs']);
    expect(profile.links.github).toBe('https://github.com/meera');
    expect(profile.factsMeta).toEqual({ skills: 'cv' });
    expect(profile.isSample).toBe(false);

    const secondApp = await createTestApp();
    try {
      const loaded = await secondApp.inject({ method: 'GET', url: '/api/profile', headers: auth(sessionId) });
      expect(loaded.json().profile.fullName).toBe('Meera Nair');
      expect(loaded.json().profile.answers.whatSpendTimeOn).toContain('badminton');
    } finally {
      await secondApp.close();
    }
  });

  it('rejects malformed JSON clearly', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/profile',
      headers: auth(newSessionId(), { 'content-type': 'application/json' }),
      payload: '{"fullName": ',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('validation_error');
  });

  it('parses an uploaded PDF CV into an editable patch without storing the file', async () => {
    const sessionId = newSessionId();
    const upload = multipartFile('sample-cv.pdf', fixture('sample-cv.pdf'), 'application/pdf');
    const res = await app.inject({
      method: 'POST',
      url: '/api/profile/cv',
      headers: { ...auth(sessionId), ...upload.headers },
      payload: upload.payload,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.filename).toBe('sample-cv.pdf');
    expect(body.patch).toMatchObject({ fullName: 'Ananya Iyer', college: 'BITS Pilani', major: 'Computer Science', graduationYear: 2027 });
    expect(body.patch.skills).toEqual(expect.arrayContaining(['Python', 'LLMs', 'RAG']));
    expect(body.facts).toEqual(expect.arrayContaining(['fullName', 'skills', 'experience']));
    expect(body.patch.email).toBe('ananya.iyer@example.com');

    // Nothing is saved until the reviewer confirms the editable facts.
    const before = await app.inject({ method: 'GET', url: '/api/profile', headers: auth(sessionId) });
    expect(before.json().profile).toBeNull();

    const saved = await app.inject({ method: 'PUT', url: '/api/profile', headers: auth(sessionId), payload: body.patch });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().profile.college).toBe('BITS Pilani');
  });

  it('gives clear errors for bad CV uploads', async () => {
    const sessionId = newSessionId();
    const exe = multipartFile('resume.exe', Buffer.from('MZ'), 'application/octet-stream');
    const unsupported = await app.inject({ method: 'POST', url: '/api/profile/cv', headers: { ...auth(sessionId), ...exe.headers }, payload: exe.payload });
    expect(unsupported.statusCode).toBe(415);
    expect(unsupported.json().error.message).toMatch(/PDF, DOCX, TXT or MD/);

    const tiny = multipartFile('tiny.txt', Buffer.from('hi'), 'text/plain');
    const empty = await app.inject({ method: 'POST', url: '/api/profile/cv', headers: { ...auth(sessionId), ...tiny.headers }, payload: tiny.payload });
    expect(empty.statusCode).toBe(422);
    expect(empty.json().error.message).toMatch(/readable text/i);

    const plain = await app.inject({ method: 'POST', url: '/api/profile/cv', headers: auth(sessionId), payload: { not: 'multipart' } });
    expect(plain.statusCode).toBe(400);
    expect(plain.json().error.code).toBe('file_required');

    const huge = multipartFile('huge.txt', Buffer.alloc(5 * 1024 * 1024 + 64, 65), 'text/plain');
    const tooLarge = await app.inject({ method: 'POST', url: '/api/profile/cv', headers: { ...auth(sessionId), ...huge.headers }, payload: huge.payload });
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json().error.message).toMatch(/5 MB/i);
  });
});

describe('matches and founder profiles', () => {
  it('asks for a background before ranking founders', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/matches', headers: auth(newSessionId()) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('profile_required');
  });

  it('ranks all 488 founders for the sample profile with pagination and filters', async () => {
    const sessionId = newSessionId();
    await app.inject({ method: 'POST', url: '/api/profile/sample', headers: auth(sessionId) });

    const first = await app.inject({ method: 'GET', url: '/api/matches', headers: auth(sessionId) });
    expect(first.statusCode).toBe(200);
    const page1 = first.json();
    expect(page1.total).toBe(488);
    expect(page1.filteredTotal).toBe(488);
    expect(page1.matches).toHaveLength(30);
    expect(page1.counts).toMatchObject({ all: 488 });
    expect(page1.counts.strong).toBeGreaterThanOrEqual(5);
    expect(page1.matches[0].band).toBe('Strong');
    expect(page1.matches[0].startup.name).toBeTruthy();
    expect(page1.matches[0].founder.role).toBeTruthy();
    expect(page1.matches[0].reasons.length).toBeGreaterThan(0);
    expect(page1.matches[0].founder).not.toHaveProperty('email'); // list view never carries contact details
    for (let i = 1; i < page1.matches.length; i++) {
      expect(page1.matches[i - 1].score).toBeGreaterThanOrEqual(page1.matches[i].score);
    }

    const second = await app.inject({ method: 'GET', url: '/api/matches?limit=30&offset=30', headers: auth(sessionId) });
    const page2 = second.json();
    expect(page2.matches).toHaveLength(30);
    const combined = new Set([...page1.matches, ...page2.matches].map((m: { founderId: string }) => m.founderId));
    expect(combined.size).toBe(60);

    const fintech = (await app.inject({ method: 'GET', url: '/api/matches?limit=100&sector=Fintech', headers: auth(sessionId) })).json();
    expect(fintech.filteredTotal).toBeGreaterThan(0);
    expect(fintech.filteredTotal).toBeLessThan(488);
    expect(fintech.matches.every((m: { startup: { sectors: string[] } }) => m.startup.sectors.includes('Fintech'))).toBe(true);

    const hiring = (await app.inject({ method: 'GET', url: '/api/matches?limit=100&hiring=1', headers: auth(sessionId) })).json();
    expect(hiring.matches.length).toBeGreaterThan(0);
    expect(hiring.matches.every((m: { startup: { isHiring: boolean | null } }) => m.startup.isHiring === true)).toBe(true);

    const ncr = (await app.inject({ method: 'GET', url: `/api/matches?limit=100&city=${encodeURIComponent('Delhi NCR')}`, headers: auth(sessionId) })).json();
    expect(ncr.matches.length).toBeGreaterThan(0);
    expect(ncr.matches.every((m: { startup: { city: string } }) => ['Delhi NCR', 'New Delhi', 'Delhi', 'Gurugram', 'Noida'].includes(m.startup.city))).toBe(true);

    const badSector = await app.inject({ method: 'GET', url: '/api/matches?sector=NotARealSector', headers: auth(sessionId) });
    expect(badSector.statusCode).toBe(400);
    expect(badSector.json().error.code).toBe('validation_error');
  });

  it('returns the founder profile with company context, derived email provenance and cofounders', async () => {
    const sessionId = newSessionId();
    await app.inject({ method: 'POST', url: '/api/profile/sample', headers: auth(sessionId) });
    const list = (await app.inject({ method: 'GET', url: '/api/matches?limit=100', headers: auth(sessionId) })).json();
    const pair = list.matches.find((m: { startup: { id: string } }, index: number) =>
      list.matches.findIndex((other: { startup: { id: string } }) => other.startup.id === m.startup.id) !== index,
    );
    expect(pair).toBeTruthy();
    const first = list.matches.find((m: { startup: { id: string } }) => m.startup.id === pair.startup.id);

    // Simulate the founder-email enrichment the seed normally applies (test seed runs with it disabled).
    const db = await dbClient();
    try {
      await db.query(
        `UPDATE founders SET email = $2, email_pattern = 'first@', email_status = 'mx_ok', email_confidence = 'low',
           email_source = 'test fixture', email_checked_at = '2026-12-20' WHERE id = $1`,
        [first.founderId, `pattern-${first.founderId}@example.test`],
      );
    } finally {
      await db.end();
    }

    const detail = await app.inject({ method: 'GET', url: `/api/founders/${first.founderId}`, headers: auth(sessionId) });
    expect(detail.statusCode).toBe(200);
    const body = detail.json();
    expect(body.founder.id).toBe(first.founderId);
    expect(body.founder.email).toMatchObject({ status: 'mx_ok', confidence: 'low', pattern: 'first@' });
    expect(body.founder.email.candidate).toBe(`pattern-${first.founderId}@example.test`);
    expect(body.founder.email.note).toMatch(/not been verified/i);
    expect(body.startup).toMatchObject({ id: first.startup.id, description: expect.any(String), sourceUrl: expect.any(String) });
    expect(body.match.score).toBe(first.score);
    expect(body.match.reasons.length).toBeGreaterThan(0);
    expect(body.cofounders.length).toBeGreaterThanOrEqual(1);
    expect(body.cofounders.every((c: { id: string }) => c.id !== first.founderId)).toBe(true);
    expect(body.cofounders.every((c: { startupId?: string; email?: unknown }) => c.email === undefined)).toBe(true);

    const missing = await app.inject({ method: 'GET', url: '/api/founders/yc-does-not-exist', headers: auth(sessionId) });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('founder_not_found');

    const noProfile = await app.inject({ method: 'GET', url: `/api/founders/${first.founderId}`, headers: auth(newSessionId()) });
    expect(noProfile.statusCode).toBe(409);
  });
});
