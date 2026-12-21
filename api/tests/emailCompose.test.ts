import { describe, expect, it } from 'vitest';
import { composeEmail, draftProblems } from '../src/core/emailCompose.js';
import { scoreMatch } from '../src/core/matching.js';
import { wordCount } from '../src/core/text.js';
import type { Profile } from '../src/core/types.js';
import { makeFounder, makeProfile, makeStartup } from './helpers.js';

function setup(profileOverrides: Partial<Profile>, founderBio: string, startupOverrides = {}) {
  const profile = makeProfile(profileOverrides);
  const startup = makeStartup({ teamSize: 25, isHiring: false, city: 'Hyderabad', state: 'Telangana', ...startupOverrides });
  const founder = makeFounder({ bio: founderBio, startupId: startup.id });
  // Keep founder id aligned when a test uses a different startup id.
  founder.startupId = startup.id;
  const match = scoreMatch(profile, founder, startup);
  return { profile, founder, startup, match };
}

describe('grounded email drafting', () => {
  it('drafts a short, editable email that uses only facts from the profile, founder and startup', () => {
    const { profile, founder, startup, match } = setup(
      { location: 'Mumbai', preferredSectors: [], preferredCities: [] },
      'Studied at BITS Pilani, then built logistics software at Acme. Plays cricket on weekends.',
    );
    expect(match.reasons.map((r) => r.id)).toEqual(expect.arrayContaining(['affiliation', 'interest:cricket']));

    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(draftProblems(email)).toEqual([]);
    expect(email.subject.length).toBeGreaterThan(5);
    expect(email.subject.length).toBeLessThanOrEqual(78);
    expect(email.body.startsWith('Hi Riya,')).toBe(true);
    expect(email.body).toContain('Ananya Iyer');
    expect(email.body).toContain('Final-year CS student at BITS Pilani');
    expect(email.body).toContain('Testco');
    expect(email.body).toContain('AI agents for payments teams');
    expect(email.body).toContain('looking for a founding engineer or SDE internship');
    expect(email.body).toMatch(/we've both spent time at BITS Pilani/);
    expect(email.body).not.toMatch(/undefined|\[object|null/);
    const words = wordCount(email.body);
    expect(words).toBeGreaterThanOrEqual(60);
    expect(words).toBeLessThanOrEqual(150);

    // Facts are attributed to where they came from.
    const ids = email.grounded.map((g) => g.id);
    expect(ids).toEqual(expect.arrayContaining(['profile.fullName', 'profile.headline', 'profile.lookingFor', 'startup.name', 'startup.oneLiner', 'profile.affiliation', 'founder.bio']));
    expect(new Set(email.grounded.map((g) => g.source))).toEqual(new Set(['profile', 'founder', 'startup']));
    for (const fact of email.grounded) {
      expect(fact.text.trim().length).toBeGreaterThan(0);
    }
    // Startup facts used in prose appear verbatim in the email.
    for (const fact of email.grounded.filter((g) => g.source === 'startup' && g.id !== 'startup.city')) {
      expect(email.body.toLowerCase()).toContain(fact.text.toLowerCase());
    }
  });

  it('mentions a shared interest only when the founder bio actually contains it', () => {
    const { profile, founder, startup, match } = setup(
      { location: 'Mumbai', preferredSectors: [], preferredCities: [], college: 'IIT Bombay' },
      'Plays cricket on weekends and builds infrastructure tools at Acme.',
    );
    expect(match.reasons.map((r) => r.id)).toContain('interest:cricket');
    expect(match.reasons.map((r) => r.id)).not.toContain('affiliation');

    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(draftProblems(email)).toEqual([]);
    expect(email.body.toLowerCase()).toMatch(/cricket/);
    expect(email.body).toMatch(/comes up in Riya's background too/);
    expect(email.body).not.toMatch(/spent time at/);
    expect(email.grounded.map((g) => g.id)).toEqual(expect.arrayContaining(['profile.interest', 'founder.bio']));
  });

  it('does not invent common ground when nothing is shared', () => {
    const { profile, founder, startup, match } = setup(
      { location: 'Mumbai', preferredSectors: [], preferredCities: [], college: 'IIT Bombay', interests: ['Cricket'] },
      'Built fleet software at Acme Logistics.',
      { city: 'Pune', state: 'Maharashtra', sectors: ['Logistics & Mobility'], tags: ['Logistics'], oneLiner: 'Fleet routing software', description: 'Route planning for truck fleets.' },
    );
    expect(match.reasons.some((r) => r.id === 'affiliation' || r.id === 'city' || r.id.startsWith('interest:'))).toBe(false);

    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(draftProblems(email)).toEqual([]);
    expect(email.body).not.toMatch(/we've both|comes up in|shows up in|Since we're both|spent time at/i);
    expect(email.grounded.some((g) => g.source === 'founder')).toBe(false);
  });

  it('uses same-city common ground only for a real city match', () => {
    const { profile, founder, startup, match } = setup(
      { location: 'Bengaluru', college: 'Some Other College', interests: ['Chess'] },
      'Built developer tools at Acme before starting Testco.',
      { city: 'Bengaluru', state: 'Karnataka' },
    );
    expect(match.reasons.map((r) => r.id)).toContain('city');
    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(draftProblems(email)).toEqual([]);
    expect(email.body).toContain("Since we're both in Bengaluru");
    expect(email.grounded.map((g) => g.id)).toEqual(expect.arrayContaining(['startup.city', 'profile.location']));
  });

  it('handles a sparse profile without placeholder text', () => {
    const profile: Profile = { fullName: 'Test User' };
    const startup = makeStartup({ name: 'Testco', city: 'Pune', state: 'Maharashtra' });
    const founder = makeFounder({ bio: null, startupId: startup.id });
    const match = scoreMatch(profile, founder, startup);
    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(draftProblems(email)).toEqual([]);
    expect(email.body).toContain('Hi Riya,');
    expect(email.body).toContain('Test User');
    expect(email.body).toContain('Testco');
    expect(email.body).not.toMatch(/undefined|null|\[object Object\]/);
    expect(email.subject.length).toBeGreaterThan(0);
  });

  it('changes phrasing and tone on regeneration while staying grounded', () => {
    const { profile, founder, startup, match } = setup(
      { location: 'Mumbai', preferredSectors: [], preferredCities: [] },
      'Studied at BITS Pilani. Plays cricket on weekends.',
    );
    const concise = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    const warm = composeEmail({ profile, founder, startup, match, tone: 'warm', variant: 1 });
    expect(draftProblems(warm)).toEqual([]);
    expect(warm.variant).toBe(1);
    expect(warm.tone).toBe('warm');
    expect(warm.subject).not.toBe(concise.subject);
    expect(warm.body).not.toBe(concise.body);
    expect(warm.body.startsWith('Hello Riya,')).toBe(true);
    expect(wordCount(warm.body)).toBeGreaterThan(wordCount(concise.body) - 5);
    expect(warm.body.length).toBeGreaterThan(concise.body.length - 20);
    for (const fact of warm.grounded) expect(fact.text.trim().length).toBeGreaterThan(0);
    // Tone changes wording, not facts.
    expect(warm.body).toContain('Ananya Iyer');
    expect(warm.body).toContain('Testco');
  });

  it('labels every sign-off link and keeps the headline capitalization', () => {
    const { profile, founder, startup, match } = setup(
      {
        headline: 'Information Technology at Example Institute of Technology · Class of 2026',
        links: {
          github: 'https://github.com/example-user',
          linkedin: 'https://www.linkedin.com/in/example-user',
          portfolio: 'https://example-user.dev/',
        },
      },
      'Built logistics software at Acme.',
    );
    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(draftProblems(email)).toEqual([]);
    expect(email.body).toContain('Information Technology at Example Institute of Technology, Class of 2026.');
    expect(email.body).not.toContain('information Technology');
    expect(email.body).toContain('GitHub: https://github.com/example-user');
    expect(email.body).toContain('LinkedIn: https://www.linkedin.com/in/example-user');
    expect(email.body).toContain('Portfolio: https://example-user.dev/');
  });

  it('turns startup one-liners into grammatical openings without repeating the startup name', () => {
    const named = setup(
      {},
      'Built logistics software at Acme.',
      { name: 'Testco', oneLiner: 'Testco is India’s property intelligence platform,…' },
    );
    const appositive = composeEmail({ ...named, tone: 'concise', variant: 0 });
    expect(draftProblems(appositive)).toEqual([]);
    expect(appositive.body).toContain('Testco — India’s property intelligence platform —');
    expect(appositive.body).not.toMatch(/Testco — Testco/);
    expect(appositive.body).not.toContain('…');
    expect(appositive.grounded.find((fact) => fact.id === 'startup.oneLiner')?.text).toBe('India’s property intelligence platform');

    const verb = setup(
      {},
      'Built logistics software at Acme.',
      { name: 'Testco', oneLiner: 'Testco helps finance teams reconcile payments.' },
    );
    const clause = composeEmail({ ...verb, tone: 'concise', variant: 0 });
    expect(draftProblems(clause)).toEqual([]);
    expect(clause.body).toContain('Testco, which helps finance teams reconcile payments.');
    expect(clause.body).not.toContain('Testco — Testco');

    const warm = composeEmail({ ...named, tone: 'warm', variant: 1 });
    expect(warm.body).toContain('contribute to Testco');
  });

  it('uses a clean ask and keeps the warm tone grammatical for a graduate profile', () => {
    const { profile, founder, startup, match } = setup(
      {
        fullName: 'Aarav Sharma',
        headline: 'Information Technology at Example Institute of Technology · Class of 2026',
        lookingFor: 'SWE and AI Engineer roles',
        links: {
          github: 'https://github.com/example-user',
          linkedin: 'https://www.linkedin.com/in/example-user',
          portfolio: 'https://example-user.dev/',
        },
      },
      'Built fintech tools at Acme.',
      { name: 'Testco', oneLiner: 'Testco is India’s property intelligence platform,…' },
    );
    const concise = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(concise.body).toContain('I came across Testco — India’s property intelligence platform — and it stood out');
    expect(concise.body).toContain('where I could help Testco');
    const warm = composeEmail({ profile, founder, startup, match, tone: 'warm', variant: 1 });
    expect(warm.body).toContain('Testco — India’s property intelligence platform — caught my eye');
    expect(warm.body).toContain('where I could contribute to Testco');
    for (const body of [concise.body, warm.body]) {
      expect(body).not.toContain('information Technology');
      expect(body).not.toContain('…');
      expect(body).not.toMatch(/Testco — Testco/);
      expect(body).toContain('Portfolio: https://example-user.dev/');
    }
  });

  it('keeps the subject within limits even with a very long startup name', () => {
    const startup = makeStartup({ name: 'A Very Long Startup Name That Keeps Going And Going For Ages Private Limited' });
    const founder = makeFounder({ startupId: startup.id });
    const profile = makeProfile({ location: 'Mumbai', preferredSectors: [], preferredCities: [] });
    const match = scoreMatch(profile, founder, startup);
    const email = composeEmail({ profile, founder, startup, match, tone: 'concise', variant: 0 });
    expect(email.subject.length).toBeGreaterThan(0);
    expect(email.subject.length).toBeLessThanOrEqual(78);
    expect(draftProblems(email)).toEqual([]);
  });

  it('draftProblems catches broken drafts before they can be sent', () => {
    expect(draftProblems({ subject: '', body: 'Hi' })).not.toEqual([]);
    expect(draftProblems({ subject: 'Line one\nLine two', body: 'Hi' })).not.toEqual([]);
    expect(draftProblems({ subject: 'Hi', body: 'Hello undefined' })).not.toEqual([]);
    expect(draftProblems({ subject: 'x'.repeat(95), body: 'Short body.' })).not.toEqual([]);
    expect(draftProblems({ subject: 'Short', body: 'Hello there.' })).toEqual([]);
  });
});
