import type { Founder, Profile, Startup } from '../src/core/types.js';

export function makeStartup(overrides: Partial<Startup> = {}): Startup {
  return {
    id: 'yc-testco',
    slug: 'yc-testco',
    name: 'Testco',
    website: 'https://testco.example',
    domain: 'testco.example',
    oneLiner: 'AI agents for payments teams',
    description: 'We build AI agents that help payments teams reconcile transactions.',
    sectors: ['AI & ML', 'Fintech'],
    tags: ['AI', 'Fintech', 'B2B'],
    industry: 'B2B',
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    locationRaw: 'Bengaluru, KA, India',
    remoteFriendly: false,
    accelerator: 'Y Combinator',
    batch: 'Summer 2026',
    batchYear: 2026,
    stage: 'Early',
    teamSize: 6,
    isHiring: true,
    topCompany: false,
    signals: ['YC-backed', 'Actively hiring', 'Early-stage', 'Small team (≤10)'],
    curationNote: 'Summer 2026 · early-stage · team of 6 · Bengaluru',
    sourceName: 'Fixture',
    sourceUrl: 'https://example.com/testco',
    fetchedAt: '2026-12-20',
    ...overrides,
  };
}

export function makeFounder(overrides: Partial<Founder> = {}): Founder {
  return {
    id: 'fd-testco-founder',
    startupId: 'yc-testco',
    name: 'Riya Sharma',
    firstName: 'Riya',
    role: 'Founder & CEO',
    roleKind: 'CEO',
    bio: 'Previously built reconciliation tools at Acme. Computer Science, Plaksha University.',
    linkedinUrl: 'https://www.linkedin.com/in/riya-sharma',
    twitterUrl: null,
    isActive: true,
    sourceName: 'Fixture',
    sourceUrl: 'https://example.com/testco',
    fetchedAt: '2026-12-20',
    email: 'riya@testco.example',
    emailPattern: 'first@',
    emailStatus: 'mx_ok',
    emailConfidence: 'low',
    ...overrides,
  };
}

export function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    fullName: 'Ananya Iyer',
    headline: 'Final-year CS student at BITS Pilani · building with LLMs',
    email: 'ananya.iyer@example.com',
    location: 'Bengaluru',
    hometown: 'Bengaluru',
    college: 'BITS Pilani',
    major: 'Computer Science',
    graduationYear: 2027,
    links: {},
    experience: [
      {
        company: 'Finlite',
        role: 'Software Engineering Intern',
        period: 'May 2026 – Jul 2026',
        summary: 'Built a UPI settlement reconciliation dashboard in Python and PostgreSQL for a fintech team.',
      },
    ],
    skills: ['Python', 'TypeScript', 'React', 'PostgreSQL', 'LLMs', 'RAG', 'AI agents'],
    interests: ['Fintech', 'Cricket', 'Open source'],
    lookingFor: 'a founding engineer or SDE internship at an early-stage Indian startup',
    preferredSectors: ['AI & ML', 'Fintech'],
    preferredCities: ['Bengaluru'],
    answers: {
      whatSpendTimeOn: 'Building small LLM tools for Indian fintech workflows and following cricket.',
    },
    factsMeta: {},
    cvFilename: null,
    isSample: false,
    ...overrides,
  };
}
