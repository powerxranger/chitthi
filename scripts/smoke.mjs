#!/usr/bin/env node
/**
 * Deployed smoke test. Walks the reviewer's happy path, the guards and state persistence against live URLs.
 * No secrets required. The only email that can ever be sent is a test copy to SMOKE_TO_EMAIL — the same
 * address saved on the temporary smoke profile used by this script.
 *
 * Usage:
 *   SMOKE_API_URL=https://<api-host> SMOKE_WEB_URL=https://<web-host> SMOKE_TO_EMAIL=you@example.com node scripts/smoke.mjs
 *
 * Optional:
 *   SMOKE_EXPECT_DELIVERY=resend|dry_run   assert the API's advertised delivery mode
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = (process.env.SMOKE_API_URL || 'http://localhost:8787').replace(/\/+$/, '');
const WEB = (process.env.SMOKE_WEB_URL || 'http://localhost:5173').replace(/\/+$/, '');
const TO_EMAIL = (process.env.SMOKE_TO_EMAIL || '').trim().toLowerCase();
const EXPECT_DELIVERY = (process.env.SMOKE_EXPECT_DELIVERY || '').trim();
const REQUEST_TIMEOUT_MS = 110_000;
const startedAt = Date.now();
let checksPassed = 0;

if (!TO_EMAIL) {
  console.error('SMOKE_TO_EMAIL is required: use the email address that should receive the self test-send.');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function check(condition, message) {
  if (!condition) {
    console.error(`✗ ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  checksPassed += 1;
  console.log(`✓ ${message}`);
}

async function rawRequest(method, urlPath, { payload, headers = {}, base = API, timeout = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${base}${urlPath}`, { method, headers, body: payload, signal: controller.signal });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    return { status: response.status, headers: response.headers, text, data };
  } finally {
    clearTimeout(timer);
  }
}

/** JSON API call with the smoke session's X-Client-Id header. */
async function api(method, urlPath, { clientId, body, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (clientId) finalHeaders['x-client-id'] = clientId;
  let payload;
  if (body !== undefined) {
    finalHeaders['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  return rawRequest(method, urlPath, { payload, headers: finalHeaders });
}

async function waitForHealth() {
  const deadline = Date.now() + 150_000;
  let lastStatus = null;
  while (Date.now() < deadline) {
    try {
      const response = await rawRequest('GET', '/health', { timeout: 20_000 });
      lastStatus = response.status;
      if (response.status === 200 && response.data?.ok === true) return;
    } catch {
      lastStatus = 'unreachable';
    }
    await sleep(2500);
  }
  throw new Error(`API did not become healthy at ${API} (last: ${lastStatus})`);
}

async function main() {
  console.log(`Smoke testing Chitthi\n  API: ${API}\n  Web: ${WEB}\n  Test recipient: ${TO_EMAIL}\n`);

  // 1. Warm-up (Render free instances can take tens of seconds to wake)
  await waitForHealth();
  check(true, `API health is up (${Math.round((Date.now() - startedAt) / 1000)}s including cold start)`);

  // 2. Dataset metadata & advertised features
  const metaResponse = await api('GET', '/api/meta');
  check(metaResponse.status === 200, 'GET /api/meta responds 200');
  const meta = metaResponse.data;
  check(meta.dataset.startups === 251 && meta.dataset.founders === 488, 'dataset reports 251 startups / 488 founders');
  check(Array.isArray(meta.sectors) && meta.sectors.length === 11, 'meta lists 11 sectors');
  const delivery = meta.features?.emailDelivery;
  check(delivery === 'resend' || delivery === 'dry_run', `email delivery mode is advertised (${delivery})`);
  if (EXPECT_DELIVERY) check(delivery === EXPECT_DELIVERY, `delivery mode matches SMOKE_EXPECT_DELIVERY=${EXPECT_DELIVERY}`);
  check(!JSON.stringify(meta).match(/@[a-z0-9-]+\.[a-z]{2,}/i), 'meta leaks no email addresses');

  // 3. Web app loads + CORS allowlist admits the web origin
  const web = await rawRequest('GET', '/', { base: WEB, timeout: 60_000 });
  check(web.status === 200, 'web app returns 200');
  check(/<title>[^<]*Chitthi/i.test(web.text), 'web page title mentions Chitthi');
  const scriptMatch = web.text.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/);
  check(Boolean(scriptMatch), 'web page references its JS entry');
  if (scriptMatch) {
    const asset = await rawRequest('GET', scriptMatch[1], { base: WEB, timeout: 60_000 });
    check(asset.status === 200 && asset.text.length > 500, 'web JS entry loads');
  }
  const preflight = await fetch(`${API}/api/meta`, {
    method: 'OPTIONS',
    headers: { Origin: WEB, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-client-id' },
  });
  check(preflight.status < 400 && preflight.headers.get('access-control-allow-origin') === WEB, 'CORS allows the web origin');

  // 4. Session guard
  const noHeader = await api('GET', '/api/profile');
  check(noHeader.status === 400 && noHeader.data?.error?.code === 'client_id_required', 'session routes require X-Client-Id');
  const badHeader = await rawRequest('GET', '/api/profile', { headers: { 'x-client-id': 'not-a-uuid' } });
  check(badHeader.status === 400 && badHeader.data?.error?.code === 'client_id_invalid', 'invalid X-Client-Id is rejected');

  // 5. Background profile save + validation + persistence
  const sessionA = randomUUID();
  const profilePayload = {
    fullName: 'Smoke Test Reviewer',
    headline: 'Final-year CS student · smoke testing Chitthi',
    email: TO_EMAIL,
    location: 'Bengaluru',
    college: 'BITS Pilani',
    major: 'Computer Science',
    graduationYear: 2027,
    skills: ['Python', 'TypeScript', 'PostgreSQL', 'LLMs', 'RAG', 'AI agents'],
    interests: ['Fintech', 'Open source'],
    lookingFor: 'a founding engineer internship at an early-stage startup',
    preferredSectors: ['AI & ML', 'Fintech'],
    preferredCities: ['Bengaluru'],
    answers: { whatSpendTimeOn: 'Building small LLM tools for fintech workflows and following cricket.' },
  };
  const saved = await api('PUT', '/api/profile', { clientId: sessionA, body: profilePayload });
  check(saved.status === 200 && saved.data?.profile?.email === TO_EMAIL, 'profile saves with the smoke email as the only saved address');
  const reread = await api('GET', '/api/profile', { clientId: sessionA });
  check(reread.data?.profile?.fullName === 'Smoke Test Reviewer' && reread.data.profile.email === TO_EMAIL, 'profile persists on a fresh request');
  const invalidProfile = await api('PUT', '/api/profile', { clientId: sessionA, body: { ...profilePayload, email: 'not-an-email' } });
  check(
    invalidProfile.status === 400 && invalidProfile.data?.error?.code === 'validation_error' && Boolean(invalidProfile.data.error.fields?.email),
    'invalid profile input returns a friendly field error',
  );

  // 6. Ranked matches, filters, pagination
  const firstPage = await api('GET', '/api/matches?limit=5', { clientId: sessionA });
  check(firstPage.status === 200 && firstPage.data.total === 488 && firstPage.data.matches.length === 5, '488 founders ranked; first page has 5');
  check(firstPage.data.counts?.all === 488 && firstPage.data.counts.strong >= 5, 'match counts include the Strong band');
  const first = firstPage.data.matches[0];
  check(firstPage.data.matches.every((m, i, list) => i === 0 || list[i - 1].score >= m.score), 'matches are sorted by score');
  check(
    first.reasons?.length > 0 && Boolean(first.founder?.name) && Boolean(first.startup?.name) && !('email' in first.founder),
    'match rows show reasons, role/company and no private email field',
  );
  const fintech = await api('GET', `/api/matches?limit=50&sector=${encodeURIComponent('Fintech')}`, { clientId: sessionA });
  check(
    fintech.data.filteredTotal > 0 && fintech.data.filteredTotal < 488 && fintech.data.matches.every((m) => m.startup.sectors.includes('Fintech')),
    'sector filter narrows matches consistently',
  );
  const hiring = await api('GET', '/api/matches?limit=50&hiring=1', { clientId: sessionA });
  check(hiring.data.matches.length > 0 && hiring.data.matches.every((m) => m.startup.isHiring === true), 'hiring filter returns only hiring startups');
  const ncr = await api('GET', `/api/matches?limit=50&city=${encodeURIComponent('Delhi NCR')}`, { clientId: sessionA });
  check(
    ncr.data.matches.length > 0 && ncr.data.matches.every((m) => ['Delhi NCR', 'New Delhi', 'Delhi', 'Gurugram', 'Noida'].includes(m.startup.city)),
    'city filter treats Delhi NCR canonically',
  );
  const secondPage = await api('GET', '/api/matches?limit=5&offset=5', { clientId: sessionA });
  const overlap = secondPage.data.matches.filter((m) => firstPage.data.matches.some((x) => x.founderId === m.founderId));
  check(secondPage.data.matches.length === 5 && overlap.length === 0, 'pagination returns the next distinct page');

  // 7. Founder profile
  const founder = await api('GET', `/api/founders/${encodeURIComponent(first.founderId)}`, { clientId: sessionA });
  check(founder.status === 200 && founder.data.founder.id === first.founderId && founder.data.match.score === first.score, 'founder profile opens with the same score');
  check(
    typeof founder.data.startup.description === 'string' && founder.data.startup.description.length > 10 && Boolean(founder.data.startup.sourceUrl),
    'founder profile carries company background and public source link',
  );
  const emailInfo = founder.data.founder.email;
  check(Boolean(emailInfo) && typeof emailInfo === 'object' && 'candidate' in emailInfo && 'note' in emailInfo, 'founder profile includes the email provenance block');
  if (emailInfo.candidate) {
    check(
      emailInfo.status === 'verified' || /not been verified|unverified|pattern guess/i.test(String(emailInfo.note || '')),
      'email candidate is clearly labelled with its verification status',
    );
  }
  const missingFounder = await api('GET', '/api/founders/yc-does-not-exist-smoke', { clientId: sessionA });
  check(missingFounder.status === 404 && missingFounder.data?.error?.code === 'founder_not_found', 'unknown founder returns a friendly 404');

  // 8. Draft generation, edit persistence, session isolation
  const draftResponse = await api('POST', '/api/drafts', { clientId: sessionA, body: { founderId: first.founderId, tone: 'concise', variant: 0 } });
  const draft = draftResponse.data?.draft;
  check(
    draftResponse.status === 200 && Boolean(draft?.id) && draft.subject.length > 3 && draft.body.includes('Smoke Test Reviewer') && draft.grounded.length > 2,
    'grounded draft is generated',
  );
  if (meta.features.aiPolish) {
    check(draft.generator === 'deepseek' && draftResponse.data.polish?.applied === true, 'live AI polish ran and was applied');
    check(Number(draftResponse.data.polish?.usage?.totalTokens) > 0, 'AI polish reports token usage');
  } else {
    check(draft.generator === 'template' && draftResponse.data.polish?.applied === false, 'draft uses the grounded template while AI polish is not configured');
  }
  check(
    draft.grounded.every((g) => ['profile', 'founder', 'startup'].includes(g.source) && typeof g.text === 'string' && g.text.length > 0),
    'every draft fact is attributed to profile, founder or startup',
  );
  const editedBody = `${draft.body}\n\nP.S. Smoke test edit.`;
  const patched = await api('PATCH', `/api/drafts/${draft.id}`, { clientId: sessionA, body: { subject: 'Smoke test subject line', body: editedBody } });
  check(
    patched.status === 200 && patched.data?.draft?.subject === 'Smoke test subject line' && patched.data.draft.editedByUser === true,
    'draft edits save and mark the draft as edited',
  );
  const draftReread = await api('GET', `/api/drafts/${encodeURIComponent(first.founderId)}`, { clientId: sessionA });
  check(
    draftReread.data?.draft?.subject === 'Smoke test subject line' && draftReread.data.draft.body.includes('P.S. Smoke test edit.'),
    'edited draft persists on a fresh request',
  );

  const sessionB = randomUUID();
  const peek = await api('GET', `/api/drafts/${encodeURIComponent(first.founderId)}`, { clientId: sessionB });
  check(peek.status === 404 && peek.data?.error?.code === 'draft_not_found', 'another session cannot read this draft');
  const tamper = await api('PATCH', `/api/drafts/${draft.id}`, { clientId: sessionB, body: { subject: 'Hijacked' } });
  check(tamper.status === 404, 'another session cannot edit this draft');
  const otherSend = await api('POST', '/api/outreach/test-send', { clientId: sessionB, body: { draftId: draft.id, recipient: TO_EMAIL } });
  check(otherSend.status === 404, 'another session cannot test-send this draft');

  // 9. Self-only recipient guard (before any successful send)
  const otherRecipient = await api('POST', '/api/outreach/test-send', { clientId: sessionA, body: { draftId: draft.id, recipient: 'someone.else@example.org' } });
  check(
    otherRecipient.status === 403 && otherRecipient.data?.error?.code === 'recipient_not_self' && /own saved email/i.test(otherRecipient.data.error.message),
    'guard blocks a non-self recipient (403)',
  );
  const displayName = await api('POST', '/api/outreach/test-send', { clientId: sessionA, body: { draftId: draft.id, recipient: `Smoke <${TO_EMAIL}>` } });
  check(displayName.status === 400 && displayName.data?.error?.code === 'invalid_recipient', 'guard rejects a display-name address');
  const malformed = await api('POST', '/api/outreach/test-send', { clientId: sessionA, body: { draftId: draft.id, recipient: 'not-an-email' } });
  check(malformed.status === 400 && malformed.data?.error?.code === 'invalid_recipient', 'guard rejects a malformed recipient');
  const beforeSend = await api('GET', '/api/outreach', { clientId: sessionA });
  check(
    beforeSend.data?.counts?.draft === 1 && beforeSend.data.counts.testSent === 0 && beforeSend.data.rows[0]?.status === 'draft',
    'blocked guard attempts leave outreach as a draft',
  );

  // 10. Allowed self test-send to the saved email only
  const sent = await api('POST', '/api/outreach/test-send', { clientId: sessionA, body: { draftId: draft.id, recipient: TO_EMAIL.toUpperCase() } });
  if (sent.status !== 200) throw new Error(`Self test-send failed: HTTP ${sent.status} ${JSON.stringify(sent.data)}`);
  check(
    sent.data.outreach?.status === 'test_sent' && sent.data.outreach.sentTo === TO_EMAIL && Boolean(sent.data.outreach.sentAt),
    'the saved email (case-insensitive) is accepted and marked test sent',
  );
  check(sent.data.delivery === delivery, `test-send delivery matches the advertised mode (${delivery})`);
  if (delivery === 'resend') check(/sent to/i.test(sent.data.message || ''), 'live delivery message confirms the test copy was sent');
  else check(/dry run/i.test(sent.data.message || ''), 'dry-run message is explicit that no email left the server');
  const tracker = await api('GET', '/api/outreach', { clientId: sessionA });
  const trackerRow = tracker.data?.rows?.find((row) => row.founderId === first.founderId);
  check(
    tracker.data.counts.testSent === 1 && trackerRow?.status === 'test_sent' && trackerRow.sentTo === TO_EMAIL && trackerRow.sentVia === delivery && trackerRow.subject === 'Smoke test subject line',
    'tracker persists the test-sent row',
  );

  // 11. Outreach outcome transitions + guard rails + persistence
  const replied = await api('PATCH', `/api/outreach/${encodeURIComponent(first.founderId)}`, {
    clientId: sessionA,
    body: { status: 'replied', note: 'Smoke test: founder replied.', followUpAt: '2027-01-15' },
  });
  check(
    replied.status === 200 && replied.data?.outreach?.status === 'replied' && replied.data.outreach.note === 'Smoke test: founder replied.' && replied.data.outreach.followUpAt === '2027-01-15',
    'outreach status, note and follow-up date update',
  );
  const backToDraft = await api('PATCH', `/api/outreach/${encodeURIComponent(first.founderId)}`, { clientId: sessionA, body: { status: 'draft' } });
  check(backToDraft.status === 409 && backToDraft.data?.error?.code === 'invalid_transition', 'sent outreach cannot be moved back to draft');
  const manualTestSent = await api('PATCH', `/api/outreach/${encodeURIComponent(first.founderId)}`, { clientId: sessionA, body: { status: 'test_sent' } });
  check(
    manualTestSent.status === 409 && manualTestSent.data?.error?.code === 'invalid_transition' && /automatically/i.test(manualTestSent.data.error.message),
    'test sent cannot be set by hand',
  );
  const badDate = await api('PATCH', `/api/outreach/${encodeURIComponent(first.founderId)}`, { clientId: sessionA, body: { followUpAt: '2026-13-40' } });
  check(badDate.status === 400 && badDate.data?.error?.code === 'validation_error', 'invalid follow-up date is rejected');
  const noReply = await api('PATCH', `/api/outreach/${encodeURIComponent(first.founderId)}`, { clientId: sessionA, body: { status: 'no_reply' } });
  const corrected = await api('PATCH', `/api/outreach/${encodeURIComponent(first.founderId)}`, { clientId: sessionA, body: { status: 'replied' } });
  check(
    noReply.status === 200 && noReply.data.outreach.status === 'no_reply' && corrected.status === 200 && corrected.data.outreach.status === 'replied',
    'manual corrections between replied and no reply work',
  );
  const finalTracker = await api('GET', '/api/outreach', { clientId: sessionA });
  const finalRow = finalTracker.data?.rows?.find((row) => row.founderId === first.founderId);
  check(
    finalRow?.status === 'replied' && finalRow.note === 'Smoke test: founder replied.' && finalRow.followUpAt === '2027-01-15' && finalTracker.data.counts.replied === 1,
    'saved outcome persists on a fresh request',
  );
  const freshTracker = await api('GET', '/api/outreach', { clientId: randomUUID() });
  check(Array.isArray(freshTracker.data?.rows) && freshTracker.data.rows.length === 0, 'a fresh session starts with an empty tracker');

  // 12. Sample profile + CV upload path
  const sample = await api('POST', '/api/profile/sample', { clientId: sessionB });
  check(sample.status === 200 && sample.data?.profile?.fullName === 'Ananya Iyer' && sample.data.profile.isSample === true, 'sample profile loads');
  const sampleMatches = await api('GET', '/api/matches?limit=1', { clientId: sessionB });
  check(sampleMatches.status === 200 && sampleMatches.data.total === 488 && sampleMatches.data.matches[0]?.band === 'Strong', 'sample profile ranks founders with a Strong top match');
  const pdf = await fs.readFile(path.join(HERE, '..', 'api', 'tests', 'fixtures', 'sample-cv.pdf'));
  const form = new FormData();
  form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'sample-cv.pdf');
  const cv = await rawRequest('POST', '/api/profile/cv', { payload: form, headers: { 'x-client-id': sessionB }, timeout: 60_000 });
  check(
    cv.status === 200 &&
      cv.data?.patch?.fullName === 'Ananya Iyer' &&
      cv.data.patch?.college === 'BITS Pilani' &&
      Array.isArray(cv.data.patch?.skills) &&
      cv.data.patch.skills.includes('Python') &&
      cv.data.patch?.experience?.[0]?.company === 'Finlite' &&
      Boolean(cv.data.patch?.links?.github) &&
      Boolean(cv.data.patch?.headline),
    'CV upload parses a PDF into editable facts, experience and links',
  );

  const totalSeconds = Math.round((Date.now() - startedAt) / 1000);
  console.log(`\nSmoke test passed: ${checksPassed} checks in ${totalSeconds}s (delivery: ${delivery}).`);
  console.log(`Temporary smoke session: ${sessionA.slice(0, 8)}… — its data stays isolated to that session.`);
}

main().catch((error) => {
  console.error(`\nSmoke test FAILED after ${checksPassed} checks: ${error.message}`);
  process.exitCode = 1;
});
