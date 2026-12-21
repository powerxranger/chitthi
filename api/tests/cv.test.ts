import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CvError, MAX_CV_BYTES, extractCvLinks, extractCvText, parseCv, profilePatchFromCv } from '../src/core/cv.js';

const fixture = (name: string) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

describe('CV text extraction', () => {
  it('reads plain text CVs', async () => {
    const text = await extractCvText('sample-cv.txt', fixture('sample-cv.txt'));
    expect(text).toContain('ANANYA IYER');
    expect(text).toContain('BITS Pilani');
  });

  it('reads PDF CVs', async () => {
    const text = await extractCvText('sample-cv.pdf', fixture('sample-cv.pdf'));
    expect(text).toContain('ANANYA IYER');
    expect(text).toContain('ananya.iyer@example.com');
    expect(text).toContain('BITS Pilani');
  });

  it('rejects unsupported, empty, oversized and unreadable files with clear errors', async () => {
    await expect(extractCvText('photo.png', Buffer.from('not a cv'))).rejects.toMatchObject({ name: 'CvError', code: 'unsupported_type' });
    await expect(extractCvText('empty.txt', Buffer.alloc(0))).rejects.toMatchObject({ name: 'CvError', code: 'empty' });
    await expect(extractCvText('tiny.txt', Buffer.from('hi'))).rejects.toMatchObject({ name: 'CvError', code: 'empty' });
    await expect(extractCvText('huge.txt', Buffer.alloc(MAX_CV_BYTES + 1, 65))).rejects.toMatchObject({ name: 'CvError', code: 'too_large' });
    await expect(extractCvText('broken.pdf', Buffer.from('%PDF-1.4 this is not a real pdf'))).rejects.toBeInstanceOf(CvError);
  });
});

describe('CV fact extraction', () => {
  it('pulls the core profile facts out of a clean CV', () => {
    const text = fixture('sample-cv.txt').toString('utf8');
    const parsed = parseCv(text);
    expect(parsed.fullName).toBe('Ananya Iyer');
    expect(parsed.email).toBe('ananya.iyer@example.com');
    expect(parsed.links).toEqual({
      github: 'https://github.com/ananya-iyer',
      linkedin: 'https://www.linkedin.com/in/ananya-iyer',
      portfolio: 'https://ananya.dev/',
    });
    expect(parsed.college).toBe('BITS Pilani');
    expect(parsed.major).toBe('Computer Science');
    expect(parsed.graduationYear).toBe(2027);
    expect(parsed.headline).toMatch(/^Final-year Computer Science student/);
    for (const skill of ['Python', 'TypeScript', 'React', 'FastAPI', 'PostgreSQL', 'LLMs', 'RAG', 'LangChain', 'Tailwind CSS']) {
      expect(parsed.skills).toContain(skill);
    }
    expect(parsed.skills).not.toContain('Git'); // www.github.com link should not turn into a skill
    expect(parsed.interests).toEqual(expect.arrayContaining(['Fintech', 'Open source', 'AI agents', 'Cricket', 'Design']));

    expect(parsed.experience).toHaveLength(2);
    const [internship, ta] = parsed.experience;
    expect(internship.company).toBe('Finlite');
    expect(internship.role).toBe('Software Engineering Intern');
    expect(internship.period).toContain('2026');
    expect(internship.summary).toContain('UPI settlement reconciliation');
    expect(ta.company).toBe('BITS Pilani');
    expect(ta.role).toMatch(/^Teaching Assistant, Data Structures/);
    expect(ta.summary).toContain('weekly labs');
  });

  it('extracts the same facts from the PDF version', async () => {
    const text = await extractCvText('sample-cv.pdf', fixture('sample-cv.pdf'));
    const parsed = parseCv(text);
    expect(parsed.fullName).toBe('Ananya Iyer');
    expect(parsed.email).toBe('ananya.iyer@example.com');
    expect(parsed.college).toBe('BITS Pilani');
    expect(parsed.major).toBe('Computer Science');
    expect(parsed.graduationYear).toBe(2027);
    expect(parsed.skills).toEqual(expect.arrayContaining(['Python', 'TypeScript', 'LLMs', 'RAG']));
    expect(parsed.experience[0]?.company).toBe('Finlite');
    expect(parsed.experience[1]?.company).toBe('BITS Pilani');
  });

  it('reads company-over-role layouts, wrapped bullets, PDF link annotations and derived headline/location', () => {
    const resume = [
      'Aarav Sharma',
      '+91 99999 00000 | aarav@example.com | Portfolio | LinkedIn | LeetCode',
      '',
      'Education',
      'Example Institute of Technology Pune, India',
      'B.Tech in Information Technology 2022 – 2026',
      '',
      'Experience',
      'Nimbus Labs | LLMs, RAG, Python, FastAPI | Bengaluru, India (Remote)',
      'Software Engineering Intern May 2026 – Aug 2026',
      '• Built citation and podcast features for a research platform,',
      'comparing studies and chatting with papers through cited answers.',
      '• Implemented hybrid search with query expansion.',
      '',
      'Technical Skills',
      'Languages: C++, Python, JavaScript',
      'AI & Agents: Prompt Engineering, LLMs, RAG',
    ].join('\n');
    const annotations = [
      'mailto:aarav@example.com',
      'https://aarav-portfolio.example.app/',
      'https://www.linkedin.com/in/aarav-sharma',
      'https://leetcode.com/u/aarav/',
      'https://github.com/example-user/travel-planner',
      'https://travel-planner.example.app/',
    ];
    const parsed = parseCv(resume, annotations);
    expect(parsed.fullName).toBe('Aarav Sharma');
    expect(parsed.email).toBe('aarav@example.com');
    expect(parsed.location).toBe('Pune');
    expect(parsed.links).toEqual({
      github: 'https://github.com/example-user',
      linkedin: 'https://www.linkedin.com/in/aarav-sharma',
      portfolio: 'https://aarav-portfolio.example.app/',
    });
    expect(parsed.headline).toBe('Information Technology at Example Institute of Technology · Class of 2026');
    expect(parsed.experience).toHaveLength(1);
    expect(parsed.experience[0]).toMatchObject({
      company: 'Nimbus Labs',
      role: 'Software Engineering Intern',
      period: 'May 2026 – Aug 2026',
    });
    expect(parsed.experience[0].summary).toContain('comparing studies and chatting with papers');
    expect(parsed.experience[0].summary).toContain('Implemented hybrid search');
    expect(parsed.skills).toEqual(expect.arrayContaining(['C++', 'Python', 'Prompt Engineering', 'LLMs', 'RAG']));
    expect(parsed.skills.every((skill) => skill.length <= 40)).toBe(true);
    expect(parsed.skills.length).toBeLessThanOrEqual(25);
  });

  it('extracts link annotations and facts from a PDF fixture (no sample-specific values)', async () => {
    const buffer = fixture('generic-cv.pdf');
    const [text, links] = await Promise.all([
      extractCvText('generic-cv.pdf', buffer),
      extractCvLinks('generic-cv.pdf', buffer),
    ]);
    expect(links).toEqual(expect.arrayContaining([
      'https://aarav-portfolio.example.app/',
      'https://www.linkedin.com/in/aarav-sharma',
      'https://github.com/example-user/travel-planner',
    ]));
    const parsed = parseCv(text, links);
    expect(parsed.fullName).toBe('Aarav Sharma');
    expect(parsed.email).toBe('aarav@example.com');
    expect(parsed.links).toEqual({
      github: 'https://github.com/example-user',
      linkedin: 'https://www.linkedin.com/in/aarav-sharma',
      portfolio: 'https://aarav-portfolio.example.app/',
    });
    expect(parsed.location).toBe('Pune');
    expect(parsed.college).toBe('Example Institute of Technology');
    expect(parsed.major).toBe('Information Technology');
    expect(parsed.graduationYear).toBe(2026);
    expect(parsed.headline).toBe('Information Technology at Example Institute of Technology · Class of 2026');
    expect(parsed.experience).toHaveLength(1);
    expect(parsed.experience[0]).toMatchObject({
      company: 'Nimbus Labs',
      role: 'Software Engineering Intern',
      period: 'May 2026 – Aug 2026',
    });
    expect(parsed.experience[0].summary).toContain('comparing studies');
    expect(parsed.experience[0].summary).toContain('Implemented hybrid search');
    expect(parsed.skills).toEqual(expect.arrayContaining(['Python', 'Prompt Engineering', 'LLMs', 'RAG']));
  });

  it('parses experience layouts where role, company and period sit on separate lines', () => {
    const roleFirst = parseCv([
      'Test Candidate',
      'test@example.com',
      'Experience',
      'Software Engineer Intern',
      'Acme Corp, Bengaluru',
      'May 2024 – Jul 2024',
      '• Built an internal dashboard.',
      'Education',
      'Example University',
      'B.Tech in Computer Science 2021 – 2025',
    ].join('\n'));
    expect(roleFirst.experience).toHaveLength(1);
    expect(roleFirst.experience[0]).toMatchObject({
      company: 'Acme Corp',
      role: 'Software Engineer Intern',
      period: 'May 2024 – Jul 2024',
    });
    expect(roleFirst.experience[0].summary).toContain('internal dashboard');

    const companyFirst = parseCv([
      'Test Candidate',
      'test@example.com',
      'Experience',
      'Northwind Studio | Remote',
      'Product Design Intern',
      'Jan 2025 – Apr 2025',
      '• Prototyped onboarding flows for a fintech app.',
    ].join('\n'));
    expect(companyFirst.experience).toHaveLength(1);
    expect(companyFirst.experience[0]).toMatchObject({
      company: 'Northwind Studio',
      role: 'Product Design Intern',
      period: 'Jan 2025 – Apr 2025',
    });
  });

  it('stays useful and does not throw on a rough, unsectioned CV', () => {
    const parsed = parseCv('JOHN DOE\njohn@example.com\nPython developer with two years of experience building internal tools.');
    expect(parsed.fullName).toBe('John Doe');
    expect(parsed.email).toBe('john@example.com');
    expect(parsed.skills).toContain('Python');
    expect(parsed.experience).toEqual([]);
    expect(parsed.college).toBeNull();
  });

  it('returns a profile patch with provenance for the fields it read', () => {
    const parsed = parseCv(fixture('sample-cv.txt').toString('utf8'));
    const { patch, facts } = profilePatchFromCv(parsed);
    expect(patch.fullName).toBe('Ananya Iyer');
    expect(patch.college).toBe('BITS Pilani');
    expect(patch.skills).toEqual(expect.arrayContaining(['Python', 'LLMs']));
    expect(facts).toEqual(expect.arrayContaining(['fullName', 'email', 'college', 'major', 'graduationYear', 'skills', 'experience']));
  });
});
