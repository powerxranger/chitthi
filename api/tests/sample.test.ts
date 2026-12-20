import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { composeEmail, draftProblems } from '../src/core/emailCompose.js';
import { rankFounders } from '../src/core/matching.js';
import { wordCount } from '../src/core/text.js';
import type { Founder, Profile, Startup } from '../src/core/types.js';

const load = <T>(name: string): T => JSON.parse(fs.readFileSync(new URL(`../../data/${name}`, import.meta.url), 'utf8')) as T;

const profile = load<Profile>('sample-profile.json');
const startups = load<Startup[]>('startups.json');
const founders = load<Founder[]>('founders.json');

describe('sample profile against the real dataset', () => {
  const ranked = rankFounders(profile, startups, founders);

  it('ranks every active founder and returns a stable, sorted list', () => {
    expect(ranked).toHaveLength(founders.filter((f) => f.isActive).length);
    expect(ranked).toHaveLength(488);
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score);
    for (const m of ranked) {
      expect(Number.isInteger(m.score)).toBe(true);
      expect(m.score).toBeGreaterThanOrEqual(0);
      expect(m.score).toBeLessThanOrEqual(100);
      expect(m.reasons.length).toBeGreaterThan(0);
      expect(m.reasons.length).toBeLessThanOrEqual(3);
    }
    const ids = ranked.map((m) => m.founder.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('produces a meaningful spread of match quality', () => {
    const strong = ranked.filter((m) => m.band === 'Strong');
    const good = ranked.filter((m) => m.band === 'Good');
    expect(strong.length).toBeGreaterThanOrEqual(5);
    expect(strong.length).toBeLessThan(80);
    expect(good.length).toBeGreaterThanOrEqual(30);
    expect(ranked[0].band).toBe('Strong');
    expect(ranked[0].score).toBeGreaterThanOrEqual(74);
    // The top of the list should point at AI / fintech / devtools companies, not random sectors.
    const topStartups = ranked.slice(0, 15).map((m) => m.startup);
    const relevant = topStartups.filter((s) => s.sectors.some((sector) => ['AI & ML', 'Fintech', 'Developer Tools', 'SaaS & B2B'].includes(sector)));
    expect(relevant.length).toBeGreaterThanOrEqual(12);
  });

  it('explains each top match with concrete evidence', () => {
    for (const m of ranked.slice(0, 20)) {
      expect(m.reasons.length).toBeGreaterThan(0);
      for (const reason of m.reasons) {
        expect(reason.detail.length).toBeGreaterThan(10);
        expect(reason.detail).not.toMatch(/undefined|null/);
      }
      const ids = m.reasons.map((r) => r.id);
      // Every top match is in a preferred sector, same city, or has real overlap.
      expect(ids.some((id) => ['domain', 'sector', 'city', 'affiliation'].includes(id) || id.startsWith('interest:'))).toBe(true);
    }
  });

  it('drafts an editable grounded email for the top match in both tones', () => {
    const top = ranked[0];
    for (const tone of ['concise', 'warm'] as const) {
      for (const variant of [0, 1]) {
        const email = composeEmail({ profile, founder: top.founder, startup: top.startup, match: top, tone, variant });
        expect(draftProblems(email)).toEqual([]);
        expect(email.body).toContain(profile.fullName);
        expect(email.body).toContain(top.startup.name);
        expect(email.body.startsWith(`${variant === 0 ? 'Hi' : 'Hello'} ${top.founder.firstName},`)).toBe(true);
        expect(wordCount(email.body)).toBeLessThanOrEqual(170);
        expect(email.grounded.length).toBeGreaterThanOrEqual(4);
        expect(email.grounded.some((g) => g.source === 'startup')).toBe(true);
        expect(email.grounded.some((g) => g.source === 'profile')).toBe(true);
        expect(email.body).not.toMatch(/undefined|\[object/);
      }
    }
  });
});
