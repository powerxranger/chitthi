import { describe, expect, it } from 'vitest';
import { rankFounders, scoreMatch } from '../src/core/matching.js';
import { makeFounder, makeProfile, makeStartup } from './helpers.js';

describe('founder matching', () => {
  it('ranks a skill + sector + city match above an unrelated startup', () => {
    const profile = makeProfile();
    const strongStartup = makeStartup();
    const strongFounder = makeFounder();
    const weakStartup = makeStartup({
      id: 'yc-weakco',
      slug: 'yc-weakco',
      name: 'Weakco Labs',
      oneLiner: 'Lab diagnostics for hospitals',
      description: 'At-home blood tests and pathology labs for hospitals and clinics.',
      sectors: ['Health & Bio'],
      tags: ['Health Tech', 'Diagnostics'],
      city: 'Mumbai',
      state: 'Maharashtra',
      teamSize: 200,
      stage: 'Growth',
      isHiring: false,
      batch: 'Winter 2020',
      batchYear: 2020,
    });
    const weakFounder = makeFounder({
      id: 'fd-weakco-founder',
      startupId: 'yc-weakco',
      name: 'Vikram Rao',
      firstName: 'Vikram',
      bio: 'Doctor turned operator. Previously at a hospital chain.',
    });

    const ranked = rankFounders(profile, [weakStartup, strongStartup], [weakFounder, strongFounder]);
    expect(ranked.map((m) => m.founder.id)).toEqual(['fd-testco-founder', 'fd-weakco-founder']);

    const [strong, weak] = ranked;
    expect(strong.score).toBeGreaterThan(weak.score);
    expect(strong.band).toBe('Strong');
    expect(weak.band).toBe('Possible');
    expect(strong.breakdown.domain).toBe(45);
    expect(strong.breakdown.sector).toBe(15);
    expect(strong.breakdown.background).toBe(8); // same city
    expect(strong.breakdown.role).toBe(20); // hiring + small team + early + preferred city

    const strongIds = strong.reasons.map((r) => r.id);
    expect(strongIds).toContain('domain');
    expect(strongIds).toContain('sector');
    expect(strongIds).toContain('city');
    expect(strong.reasons.find((r) => r.id === 'domain')?.detail).toContain('fintech');

    const weakIds = weak.reasons.map((r) => r.id);
    expect(weakIds).not.toContain('domain');
    expect(weakIds).not.toContain('city');
    expect(weakIds).not.toContain('sector');
    expect(weak.breakdown.background).toBe(0);
  });

  it('never invents common ground when there is none', () => {
    const profile = makeProfile({
      location: 'Mumbai',
      college: 'IIT Bombay',
      interests: ['Cricket'],
      preferredSectors: ['AI & ML'],
      preferredCities: ['Mumbai'],
      experience: [{ company: 'Finlite', role: 'Intern', summary: 'Built internal dashboards.' }],
      skills: ['Python'],
    });
    const founder = makeFounder({
      bio: 'Previously built fleet routing software at Acme Logistics. Mechanical Engineering, Pune University.',
    });
    const startup = makeStartup({
      oneLiner: 'Fleet routing software for trucking companies',
      description: 'Route planning and dispatch software for truck fleets.',
      sectors: ['Logistics & Mobility'],
      tags: ['Logistics', 'B2B'],
      city: 'Pune',
      state: 'Maharashtra',
      teamSize: 30,
      stage: 'Early',
      isHiring: false,
    });

    const match = scoreMatch(profile, founder, startup);
    const ids = match.reasons.map((r) => r.id);
    expect(ids).not.toContain('city');
    expect(ids).not.toContain('affiliation');
    expect(ids.some((id) => id.startsWith('interest:'))).toBe(false);
    for (const reason of match.reasons) {
      expect(reason.detail).not.toMatch(/BITS|Cricket|Bengaluru|IIT Bombay/i);
    }
    expect(match.breakdown.background).toBe(0);
  });

  it('detects shared college and shared interest only from the founder bio', () => {
    const profile = makeProfile({
      location: 'Mumbai',
      preferredSectors: [],
      preferredCities: [],
    });
    const founder = makeFounder({
      bio: 'Studied at BITS Pilani, then built logistics software at Acme. Plays cricket on weekends.',
    });
    const startup = makeStartup({
      id: 'yc-other-ai',
      name: 'Other AI',
      city: 'Hyderabad',
      state: 'Telangana',
      teamSize: 25,
      isHiring: false,
    });
    founder.startupId = startup.id;

    const match = scoreMatch(profile, founder, startup);
    const ids = match.reasons.map((r) => r.id);
    expect(ids).toContain('affiliation');
    expect(ids).toContain('interest:cricket');
    const affiliation = match.reasons.find((r) => r.id === 'affiliation');
    expect(affiliation?.detail).toContain('BITS Pilani');
    const interest = match.reasons.find((r) => r.id === 'interest:cricket');
    expect(interest?.detail.toLowerCase()).toContain('cricket');
    expect(match.breakdown.background).toBe(10);
  });

  it('treats a preferred city as intent, not as "Same city"', () => {
    const profile = makeProfile({ location: 'Mumbai', preferredCities: ['Bengaluru'], college: 'IIT Bombay' });
    const founder = makeFounder({ bio: 'Built infrastructure tools at Acme.' });
    const startup = makeStartup({ teamSize: 12, isHiring: false });
    const match = scoreMatch(profile, founder, startup);
    const ids = match.reasons.map((r) => r.id);
    expect(ids).not.toContain('city');
    expect(ids).toContain('preferred_city');
    expect(match.reasons.find((r) => r.id === 'preferred_city')?.detail).toContain('Bengaluru');

    const withoutPreference = scoreMatch(makeProfile({ ...profile, preferredCities: [] }), founder, startup);
    expect(match.breakdown.role).toBe(withoutPreference.breakdown.role + 5);
  });

  it('is deterministic and ignores inactive founders or missing startups', () => {
    const profile = makeProfile();
    const startups = [makeStartup(), makeStartup({ id: 'yc-b', slug: 'yc-b', name: 'Beta Co', sectors: ['AI & ML'], tags: ['AI'] })];
    const founders = [
      makeFounder(),
      makeFounder({ id: 'fd-b', startupId: 'yc-b', name: 'Asha Rao', firstName: 'Asha' }),
      makeFounder({ id: 'fd-inactive', startupId: 'yc-b', name: 'Inactive Person', isActive: false }),
      makeFounder({ id: 'fd-orphan', startupId: 'yc-missing', name: 'Orphan Person' }),
    ];
    const first = rankFounders(profile, startups, founders);
    const second = rankFounders(profile, startups, founders);
    expect(first.map((m) => [m.founderId, m.score])).toEqual(second.map((m) => [m.founderId, m.score]));
    expect(first.map((m) => m.founderId)).not.toContain('fd-inactive');
    expect(first.map((m) => m.founderId)).not.toContain('fd-orphan');
    expect(first).toHaveLength(2);
    for (let i = 1; i < first.length; i++) {
      expect(first[i - 1].score).toBeGreaterThanOrEqual(first[i].score);
    }
    for (const match of first) {
      expect(Number.isInteger(match.score)).toBe(true);
      expect(match.score).toBeGreaterThanOrEqual(0);
      expect(match.score).toBeLessThanOrEqual(100);
      expect(['Strong', 'Good', 'Possible']).toContain(match.band);
      expect(match.reasons.length).toBeGreaterThan(0);
      expect(match.reasons.length).toBeLessThanOrEqual(3);
      expect(match.score).toBe(match.breakdown.domain + match.breakdown.sector + match.breakdown.background + match.breakdown.role);
    }
  });

  it('gives a broader domain fit credit only when no sector preference is stated', () => {
    const startup = makeStartup();
    const founder = makeFounder();
    const withPrefs = scoreMatch(makeProfile({ preferredSectors: ['AI & ML'] }), founder, startup);
    const withoutPrefs = scoreMatch(makeProfile({ preferredSectors: [] }), founder, startup);
    expect(withPrefs.breakdown.sector).toBe(15);
    expect(withoutPrefs.breakdown.sector).toBe(8);
  });
});
