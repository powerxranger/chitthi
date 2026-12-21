import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PolishRequest, PolishedText } from '../../src/polish.js';
import {
  auth,
  baseProfile,
  createRecordingMailer,
  createTestApp,
  dbClient,
  newSessionId,
} from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
});

interface MatchDto {
  founderId: string;
  startup: { id: string; name: string };
  founder: { id: string; firstName: string; name: string };
  score: number;
}

async function setupSession(target: FastifyInstance, overrides: Record<string, unknown> = {}) {
  const sessionId = newSessionId();
  const saved = await target.inject({ method: 'PUT', url: '/api/profile', headers: auth(sessionId), payload: baseProfile(overrides) });
  expect(saved.statusCode).toBe(200);
  const matchesRes = await target.inject({ method: 'GET', url: '/api/matches?limit=15', headers: auth(sessionId) });
  expect(matchesRes.statusCode).toBe(200);
  return { sessionId, matches: matchesRes.json().matches as MatchDto[] };
}

async function createDraft(target: FastifyInstance, sessionId: string, founderId: string, payload: Record<string, unknown> = {}) {
  return target.inject({ method: 'POST', url: '/api/drafts', headers: auth(sessionId), payload: { founderId, ...payload } });
}

describe('drafts: generate, edit, regenerate and isolation', () => {
  it('creates a grounded draft, persists edits, and regenerates cleanly', async () => {
    const { sessionId, matches } = await setupSession(app);
    const founderId = matches[0].founderId;

    const created = await createDraft(app, sessionId, founderId);
    expect(created.statusCode).toBe(200);
    const body = created.json();
    expect(body.polish).toEqual({ available: false, applied: false });
    const draft = body.draft;
    expect(draft.founderId).toBe(founderId);
    expect(draft.startup.id).toBe(matches[0].startup.id);
    expect(draft.tone).toBe('concise');
    expect(draft.generator).toBe('template');
    expect(draft.editedByUser).toBe(false);
    expect(draft.subject.length).toBeGreaterThan(3);
    expect(draft.subject.length).toBeLessThanOrEqual(78);
    expect(draft.body).toContain('Meera Nair');
    expect(draft.body).toContain(matches[0].startup.name);
    expect(Array.isArray(draft.grounded)).toBe(true);
    expect(draft.grounded.length).toBeGreaterThan(2);
    expect(draft.grounded.every((fact: { source: string; text: string }) => ['profile', 'founder', 'startup'].includes(fact.source) && fact.text.length > 0)).toBe(true);
    expect(draft.body).not.toMatch(/undefined|\[object/);

    const loaded = await app.inject({ method: 'GET', url: `/api/drafts/${founderId}`, headers: auth(sessionId) });
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json().draft.id).toBe(draft.id);

    const editedSubject = 'A quick question about the founding team';
    const editedBody = 'Hi there,\n\nA custom note from Meera Nair about the team.\n\nBest,\nMeera Nair';
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/drafts/${draft.id}`,
      headers: auth(sessionId),
      payload: { subject: editedSubject, body: editedBody },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().draft).toMatchObject({ subject: editedSubject, body: editedBody, editedByUser: true, generator: 'template', tone: 'concise' });

    const afterPatch = await app.inject({ method: 'GET', url: `/api/drafts/${founderId}`, headers: auth(sessionId) });
    expect(afterPatch.json().draft.subject).toBe(editedSubject);
    expect(afterPatch.json().draft.editedByUser).toBe(true);

    const regenerated = await createDraft(app, sessionId, founderId, { tone: 'warm', variant: 1 });
    expect(regenerated.statusCode).toBe(200);
    const regen = regenerated.json().draft;
    expect(regen.id).toBe(draft.id);
    expect(regen.tone).toBe('warm');
    expect(regen.editedByUser).toBe(false);
    expect(regen.body).not.toBe(editedBody);
    expect(regen.body).not.toBe(draft.body);
  });

  it('validates draft requests with friendly errors', async () => {
    const { sessionId } = await setupSession(app);
    const noFounder = await app.inject({ method: 'POST', url: '/api/drafts', headers: auth(sessionId), payload: {} });
    expect(noFounder.statusCode).toBe(400);
    expect(noFounder.json().error.code).toBe('validation_error');
    expect(noFounder.json().error.fields.founderId).toMatch(/choose a founder/i);

    const unknownFounder = await createDraft(app, sessionId, 'yc-not-a-real-founder');
    expect(unknownFounder.statusCode).toBe(404);
    expect(unknownFounder.json().error.code).toBe('founder_not_found');

    const badTone = await createDraft(app, sessionId, 'yc-waybill--rishi-laddha', { tone: 'shouty' });
    expect(badTone.statusCode).toBe(400);

    const missingDraft = await app.inject({ method: 'GET', url: '/api/drafts/yc-waybill--rishi-laddha', headers: auth(sessionId) });
    expect(missingDraft.statusCode).toBe(404);
    expect(missingDraft.json().error.code).toBe('draft_not_found');

    const draft = (await createDraft(app, sessionId, 'yc-waybill--rishi-laddha')).json().draft;
    const emptyPatch = await app.inject({ method: 'PATCH', url: `/api/drafts/${draft.id}`, headers: auth(sessionId), payload: {} });
    expect(emptyPatch.statusCode).toBe(400);
    const newlineSubject = await app.inject({ method: 'PATCH', url: `/api/drafts/${draft.id}`, headers: auth(sessionId), payload: { subject: 'line one\nline two' } });
    expect(newlineSubject.statusCode).toBe(400);
    expect(newlineSubject.json().error.fields.subject).toMatch(/one line/i);
    const badId = await app.inject({ method: 'PATCH', url: '/api/drafts/not-a-uuid', headers: auth(sessionId), payload: { subject: 'Hi' } });
    expect(badId.statusCode).toBe(404);
  });

  it('keeps drafts private to their own session and requires a profile', async () => {
    const { sessionId, matches } = await setupSession(app);
    const draft = (await createDraft(app, sessionId, matches[0].founderId)).json().draft;

    const other = await setupSession(app);
    const peek = await app.inject({ method: 'GET', url: `/api/drafts/${matches[0].founderId}`, headers: auth(other.sessionId) });
    expect(peek.statusCode).toBe(404);
    const tamper = await app.inject({ method: 'PATCH', url: `/api/drafts/${draft.id}`, headers: auth(other.sessionId), payload: { subject: 'Hijacked' } });
    expect(tamper.statusCode).toBe(404);

    const noProfile = await app.inject({ method: 'POST', url: '/api/drafts', headers: auth(newSessionId()), payload: { founderId: matches[0].founderId } });
    expect(noProfile.statusCode).toBe(409);
    expect(noProfile.json().error.code).toBe('profile_required');
  });
});

describe('test send: self-only guard and delivery outcome', () => {
  it('rejects every recipient except the saved profile email, before touching the mailer', async () => {
    const mailer = createRecordingMailer();
    const target = await createTestApp({ mailer });
    try {
      const { sessionId, matches } = await setupSession(target, { email: 'reviewer@example.com' });
      const founderId = matches[0].founderId;
      const draft = (await createDraft(target, sessionId, founderId)).json().draft;

      const attempts: [string, number, string][] = [
        [`founder-${founderId}@example-startup.test`, 403, 'recipient_not_self'],
        ['someone.else@example.com', 403, 'recipient_not_self'],
        ['reviewer@example.com.evil.test', 403, 'recipient_not_self'],
        ['reviewer+other@example.com', 403, 'recipient_not_self'],
        ['Meera <reviewer@example.com>', 400, 'invalid_recipient'],
        ['not-an-email', 400, 'invalid_recipient'],
        ['', 400, 'validation_error'],
      ];
      for (const [recipient, status, code] of attempts) {
        const res = await target.inject({ method: 'POST', url: '/api/outreach/test-send', headers: auth(sessionId), payload: { draftId: draft.id, recipient } });
        expect(res.statusCode, recipient).toBe(status);
        expect(res.json().error.code, recipient).toBe(code);
      }
      expect(mailer.sent).toHaveLength(0);

      const trackerAfterFailures = (await target.inject({ method: 'GET', url: '/api/outreach', headers: auth(sessionId) })).json();
      expect(trackerAfterFailures.counts).toMatchObject({ total: 1, draft: 1, testSent: 0 });
      expect(trackerAfterFailures.rows[0].status).toBe('draft');

      // A profile without a saved email cannot send either.
      const noEmail = await setupSession(target, { email: null, fullName: 'No Email' });
      const draftNoEmail = (await createDraft(target, noEmail.sessionId, noEmail.matches[0].founderId)).json().draft;
      const resNoEmail = await target.inject({
        method: 'POST',
        url: '/api/outreach/test-send',
        headers: auth(noEmail.sessionId),
        payload: { draftId: draftNoEmail.id, recipient: 'reviewer@example.com' },
      });
      expect(resNoEmail.statusCode).toBe(409);
      expect(resNoEmail.json().error.code).toBe('profile_email_missing');
      expect(mailer.sent).toHaveLength(0);

      // The allowed case: the saved email, matched case-insensitively and trimmed.
      const allowed = await target.inject({
        method: 'POST',
        url: '/api/outreach/test-send',
        headers: auth(sessionId),
        payload: { draftId: draft.id, recipient: '  REVIEWER@Example.COM ' },
      });
      expect(allowed.statusCode).toBe(200);
      const body = allowed.json();
      expect(body.delivery).toBe('dry_run');
      expect(body.outreach).toMatchObject({ status: 'test_sent', sentTo: 'reviewer@example.com', sentVia: 'dry_run' });
      expect(body.outreach.sentAt).toBeTruthy();
      expect(body.message).toMatch(/only your own saved address is ever eligible/i);
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]).toMatchObject({ to: 'reviewer@example.com', subject: draft.subject, text: draft.body });

      const tracker = (await target.inject({ method: 'GET', url: '/api/outreach', headers: auth(sessionId) })).json();
      expect(tracker.counts).toMatchObject({ total: 1, draft: 0, testSent: 1 });
      expect(tracker.rows[0]).toMatchObject({ status: 'test_sent', sentTo: 'reviewer@example.com', sentVia: 'dry_run' });

      // Sending the test copy again is allowed and does not regress the status.
      const again = await target.inject({ method: 'POST', url: '/api/outreach/test-send', headers: auth(sessionId), payload: { draftId: draft.id, recipient: 'reviewer@example.com' } });
      expect(again.statusCode).toBe(200);
      expect(again.json().outreach.status).toBe('test_sent');
      expect(mailer.sent).toHaveLength(2);
    } finally {
      await target.close();
    }
  });

  it('reports a provider failure clearly and leaves the outreach row as a draft', async () => {
    const target = await createTestApp({ mailer: createRecordingMailer('fail') });
    try {
      const { sessionId, matches } = await setupSession(target);
      const draft = (await createDraft(target, sessionId, matches[0].founderId)).json().draft;
      const res = await target.inject({ method: 'POST', url: '/api/outreach/test-send', headers: auth(sessionId), payload: { draftId: draft.id, recipient: 'reviewer@example.com' } });
      expect(res.statusCode).toBe(502);
      expect(res.json().error.code).toBe('send_failed');
      expect(res.json().error.message).toMatch(/couldn't be sent/i);
      expect(res.json().error.message).toMatch(/saved/i);
      const tracker = (await target.inject({ method: 'GET', url: '/api/outreach', headers: auth(sessionId) })).json();
      expect(tracker.counts).toMatchObject({ draft: 1, testSent: 0 });
      expect(tracker.rows[0].status).toBe('draft');
    } finally {
      await target.close();
    }
  });

  it('caps real test sends per session on a rolling 24-hour window', async () => {
    const { sessionId, matches } = await setupSession(app);
    const founders = matches.slice(0, 11);
    const draft = (await createDraft(app, sessionId, founders[10].founderId)).json().draft;
    const db = await dbClient();
    try {
      for (const founder of founders.slice(0, 10)) {
        await db.query(
          `INSERT INTO outreach (session_id, founder_id, status, sent_at, sent_via, updated_at)
           VALUES ($1, $2, 'test_sent', now() - interval '1 hour', 'dry_run', now())`,
          [sessionId, founder.founderId],
        );
      }
      const limited = await app.inject({ method: 'POST', url: '/api/outreach/test-send', headers: auth(sessionId), payload: { draftId: draft.id, recipient: 'reviewer@example.com' } });
      expect(limited.statusCode).toBe(429);
      expect(limited.json().error.code).toBe('daily_send_limit');

      const stillDraft = await app.inject({ method: 'GET', url: '/api/outreach', headers: auth(sessionId) });
      expect(stillDraft.json().rows.find((row: { founderId: string }) => row.founderId === founders[10].founderId).status).toBe('draft');

      // Once the older sends fall outside the 24-hour window, sending works again.
      await db.query("UPDATE outreach SET sent_at = now() - interval '25 hours' WHERE session_id = $1", [sessionId]);
      const allowed = await app.inject({ method: 'POST', url: '/api/outreach/test-send', headers: auth(sessionId), payload: { draftId: draft.id, recipient: 'reviewer@example.com' } });
      expect(allowed.statusCode).toBe(200);
    } finally {
      await db.end();
    }
  });
});

describe('outreach tracker: manual status transitions and notes', () => {
  it('enforces the path draft → test sent → replied / no reply and persists notes', async () => {
    const { sessionId, matches } = await setupSession(app);
    const founderA = matches[0].founderId;
    const founderB = matches[1].founderId;
    const draftA = (await createDraft(app, sessionId, founderA)).json().draft;
    await createDraft(app, sessionId, founderB);

    const skipTooEarly = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: { status: 'replied' } });
    expect(skipTooEarly.statusCode).toBe(409);
    expect(skipTooEarly.json().error.code).toBe('invalid_transition');
    expect(skipTooEarly.json().error.message).toMatch(/test copy/i);

    const fakeSent = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderB}`, headers: auth(sessionId), payload: { status: 'test_sent' } });
    expect(fakeSent.statusCode).toBe(409);
    expect(fakeSent.json().error.code).toBe('invalid_transition');
    expect(fakeSent.json().error.message).toMatch(/automatically/i);

    const sent = await app.inject({ method: 'POST', url: '/api/outreach/test-send', headers: auth(sessionId), payload: { draftId: draftA.id, recipient: 'reviewer@example.com' } });
    expect(sent.statusCode).toBe(200);

    const replied = await app.inject({
      method: 'PATCH',
      url: `/api/outreach/${founderA}`,
      headers: auth(sessionId),
      payload: { status: 'replied', note: 'Founder replied and asked for my GitHub.', followUpAt: '2027-01-15' },
    });
    expect(replied.statusCode).toBe(200);
    expect(replied.json().outreach).toMatchObject({ status: 'replied', note: 'Founder replied and asked for my GitHub.', followUpAt: '2027-01-15', sentTo: 'reviewer@example.com', sentVia: 'dry_run' });
    expect(replied.json().outreach.sentAt).toBeTruthy();

    const backwards = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: { status: 'draft' } });
    expect(backwards.statusCode).toBe(409);
    expect(backwards.json().error.code).toBe('invalid_transition');

    const noteOnly = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderB}`, headers: auth(sessionId), payload: { note: 'Drafting follow-up notes', followUpAt: '2027-02-01' } });
    expect(noteOnly.statusCode).toBe(200);
    expect(noteOnly.json().outreach).toMatchObject({ status: 'draft', note: 'Drafting follow-up notes', followUpAt: '2027-02-01' });

    const noReply = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: { status: 'no_reply' } });
    expect(noReply.statusCode).toBe(200);
    expect(noReply.json().outreach.status).toBe('no_reply');
    const correction = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: { status: 'replied' } });
    expect(correction.statusCode).toBe(200);
    expect(correction.json().outreach.status).toBe('replied');

    const badDate = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: { followUpAt: '2026-13-40' } });
    expect(badDate.statusCode).toBe(400);
    expect(badDate.json().error.fields.followUpAt).toMatch(/YYYY-MM-DD/);
    const emptyPatch = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: {} });
    expect(emptyPatch.statusCode).toBe(400);
    const clearNote = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(sessionId), payload: { note: '' } });
    expect(clearNote.statusCode).toBe(200);
    expect(clearNote.json().outreach.note).toBeNull();

    const unknown = await app.inject({ method: 'PATCH', url: '/api/outreach/yc-nobody', headers: auth(sessionId), payload: { status: 'replied' } });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe('outreach_not_found');
    const invalidId = await app.inject({ method: 'PATCH', url: '/api/outreach/bad%20id!', headers: auth(sessionId), payload: { status: 'replied' } });
    expect(invalidId.statusCode).toBe(404);

    const tracker = (await app.inject({ method: 'GET', url: '/api/outreach', headers: auth(sessionId) })).json();
    expect(tracker.counts).toEqual({ total: 2, draft: 1, testSent: 0, replied: 1, noReply: 0 });
    const rowA = tracker.rows.find((row: { founderId: string }) => row.founderId === founderA);
    expect(rowA).toMatchObject({ status: 'replied', note: null, sentTo: 'reviewer@example.com', sentVia: 'dry_run' });
    expect(rowA.founderName).toBe(matches[0].founder.name);
    expect(rowA.startupName).toBe(matches[0].startup.name);
    expect(rowA.subject).toBe(draftA.subject);

    // Another browser session can neither read nor edit this tracker.
    const other = await setupSession(app);
    const otherTracker = (await app.inject({ method: 'GET', url: '/api/outreach', headers: auth(other.sessionId) })).json();
    expect(otherTracker).toEqual({ rows: [], counts: { total: 0, draft: 0, testSent: 0, replied: 0, noReply: 0 } });
    const otherPatch = await app.inject({ method: 'PATCH', url: `/api/outreach/${founderA}`, headers: auth(other.sessionId), payload: { status: 'no_reply' } });
    expect(otherPatch.statusCode).toBe(404);

    // Tracker state survives a fresh app instance (stored in Postgres).
    const freshApp = await createTestApp();
    try {
      const freshTracker = (await freshApp.inject({ method: 'GET', url: '/api/outreach', headers: auth(sessionId) })).json();
      expect(freshTracker.rows.find((row: { founderId: string }) => row.founderId === founderA).status).toBe('replied');
    } finally {
      await freshApp.close();
    }
  });
});

describe('optional AI polish routes', () => {
  const validPolished = (request: PolishRequest): PolishedText => ({
    subject: `Polished: ${request.founder.firstName}`,
    body: request.draft.body.replace(/^Hi /, 'Hello '),
    usage: { promptTokens: 720, completionTokens: 96, totalTokens: 816, cacheHitTokens: 64, cacheMissTokens: 656 },
  });

  it('uses the polisher when available, records the generator, and can be skipped per request', async () => {
    let calls = 0;
    const target = await createTestApp({
      polisher: async (request) => {
        calls += 1;
        return validPolished(request);
      },
    });
    try {
      const { sessionId, matches } = await setupSession(target);
      const meta = (await target.inject({ method: 'GET', url: '/api/meta' })).json();
      expect(meta.features.aiPolish).toBe(true);

      const polished = (await createDraft(target, sessionId, matches[0].founderId)).json();
      expect(polished.polish).toEqual({
        available: true,
        applied: true,
        usage: { promptTokens: 720, completionTokens: 96, totalTokens: 816, cacheHitTokens: 64, cacheMissTokens: 656 },
      });
      expect(polished.draft.generator).toBe('deepseek');
      expect(polished.draft.subject).toBe(`Polished: ${matches[0].founder.firstName}`);
      expect(polished.draft.body.startsWith('Hello ')).toBe(true);
      expect(calls).toBe(1);

      const skipped = (await createDraft(target, sessionId, matches[0].founderId, { polish: false })).json();
      expect(skipped.polish).toEqual({ available: true, applied: false });
      expect(skipped.draft.generator).toBe('template');
      expect(calls).toBe(1);
    } finally {
      await target.close();
    }
  });

  it('falls back to the deterministic template when polish returns junk or throws', async () => {
    const junk = await createTestApp({ polisher: async () => ({ subject: 'x', body: 'too short' }) });
    const throwing = await createTestApp({
      polisher: async () => {
        throw new Error('polisher exploded');
      },
    });
    try {
      const plain = await setupSession(app);
      const template = (await createDraft(app, plain.sessionId, plain.matches[0].founderId, { polish: false })).json().draft;

      const sessionJunk = await setupSession(junk);
      const junkResult = (await createDraft(junk, sessionJunk.sessionId, sessionJunk.matches[0].founderId)).json();
      expect(junkResult.polish.applied).toBe(false);
      expect(junkResult.draft.generator).toBe('template');
      expect(junkResult.draft.body).toBe(template.body);
      expect(junkResult.draft.subject).toBe(template.subject);

      const sessionThrow = await setupSession(throwing);
      const throwResult = (await createDraft(throwing, sessionThrow.sessionId, sessionThrow.matches[0].founderId)).json();
      expect(throwResult.polish.applied).toBe(false);
      expect(throwResult.draft.generator).toBe('template');

      const disabled = await createTestApp({ polisher: async () => validPolished(template as never), polishAvailable: false });
      try {
        const sessionDisabled = await setupSession(disabled);
        const disabledResult = (await createDraft(disabled, sessionDisabled.sessionId, sessionDisabled.matches[0].founderId)).json();
        expect(disabledResult.polish).toEqual({ available: false, applied: false });
        expect(disabledResult.draft.generator).toBe('template');
      } finally {
        await disabled.close();
      }
    } finally {
      await junk.close();
      await throwing.close();
    }
  });
});
