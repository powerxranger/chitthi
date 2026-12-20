import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CvError, MAX_CV_BYTES, extractCvText, parseCv, profilePatchFromCv } from '../src/core/cv.js';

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
