import { z } from 'zod';
import { isValidEmail } from './core/guards.js';
import { SECTORS, type FactSource, type Profile } from './core/types.js';
import { uniqueStrings } from './core/text.js';
import { ApiError } from './errors.js';

function optionalText(max: number) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed ? trimmed : null;
    })
    .refine((value) => value == null || value.length <= max, { message: `Keep this under ${max} characters.` });
}

function normaliseWebUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.includes('.');
  } catch {
    return false;
  }
}

const urlField = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const normalised = normaliseWebUrl(value);
    return normalised ? normalised : null;
  })
  .refine((value) => value == null || isWebUrl(value), { message: 'Enter a full link, like https://github.com/you.' });

const emailField = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = value.trim().toLowerCase();
    return trimmed ? trimmed : null;
  })
  .refine((value) => value == null || isValidEmail(value), { message: "That doesn't look like a valid email address." });

const experienceSchema = z.object({
  company: z.string({ message: 'Add the company or organisation.' }).trim().min(1, { message: 'Add the company or organisation.' }).max(80, { message: 'Keep the company name under 80 characters.' }),
  role: z.string({ message: 'Add your role.' }).trim().min(1, { message: 'Add your role.' }).max(80, { message: 'Keep the role under 80 characters.' }),
  period: optionalText(60),
  summary: optionalText(1200),
});

const answersSchema = z.object({
  whatSpendTimeOn: optionalText(700),
});

export const profileInputSchema = z.object({
  fullName: z.string({ message: 'Add your name.' }).trim().min(1, { message: 'Add your name.' }).max(80, { message: 'Keep your name under 80 characters.' }),
  headline: optionalText(140),
  email: emailField,
  location: optionalText(80),
  hometown: optionalText(80),
  college: optionalText(120),
  major: optionalText(80),
  graduationYear: z
    .union([z.number({ message: 'Enter your graduation year as a number, like 2027.' }), z.null()])
    .optional()
    .refine((value) => value == null || (Number.isInteger(value) && value >= 1990 && value <= 2035), { message: 'Enter a graduation year between 1990 and 2035.' }),
  links: z.object({ github: urlField, linkedin: urlField, portfolio: urlField }).optional(),
  experience: z.array(experienceSchema).max(5, { message: 'Keep up to 5 experience entries.' }).optional(),
  skills: z
    .array(z.string().trim().min(1, { message: 'Skills cannot be empty.' }).max(40, { message: 'Keep each skill under 40 characters.' }))
    .max(25, { message: 'Keep skills to 25 or fewer.' })
    .optional()
    .transform((value) => (value === undefined ? undefined : uniqueStrings(value))),
  interests: z
    .array(z.string().trim().min(1, { message: 'Interests cannot be empty.' }).max(40, { message: 'Keep each interest under 40 characters.' }))
    .max(15, { message: 'Keep interests to 15 or fewer.' })
    .optional()
    .transform((value) => (value === undefined ? undefined : uniqueStrings(value))),
  lookingFor: optionalText(160),
  preferredSectors: z
    .array(z.string().trim())
    .max(6, { message: 'Pick up to 6 sectors.' })
    .optional()
    .transform((value) => (value === undefined ? undefined : uniqueStrings(value)))
    .refine((value) => !value || value.every((sector) => (SECTORS as readonly string[]).includes(sector)), { message: 'Pick sectors from the supported list.' }),
  preferredCities: z
    .array(z.string().trim().min(1, { message: 'Cities cannot be empty.' }).max(40, { message: 'Keep each city under 40 characters.' }))
    .max(8, { message: 'Pick up to 8 cities.' })
    .optional()
    .transform((value) => (value === undefined ? undefined : uniqueStrings(value))),
  answers: answersSchema.optional(),
  factsMeta: z.record(z.string(), z.string().max(20)).optional(),
});

export type ProfileInput = z.infer<typeof profileInputSchema>;

const FACT_SOURCES = new Set<FactSource>(['cv', 'answers', 'edited', 'sample']);

export function sanitizeFactsMeta(raw?: Record<string, string>): Record<string, FactSource> {
  const out: Record<string, FactSource> = {};
  if (!raw) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (!key || key.length > 60) continue;
    if (!FACT_SOURCES.has(value as FactSource)) continue;
    out[key] = value as FactSource;
  }
  return out;
}

export function profileFromInput(
  input: ProfileInput,
  options: { isSample?: boolean; cvFilename?: string | null } = {},
): Profile {
  const answers: Record<string, string | null> = {};
  if (input.answers && input.answers.whatSpendTimeOn !== undefined) {
    answers.whatSpendTimeOn = input.answers.whatSpendTimeOn ?? null;
  }
  return {
    fullName: input.fullName,
    headline: input.headline ?? null,
    email: input.email ?? null,
    location: input.location ?? null,
    hometown: input.hometown ?? null,
    college: input.college ?? null,
    major: input.major ?? null,
    graduationYear: input.graduationYear ?? null,
    links: {
      github: input.links?.github ?? null,
      linkedin: input.links?.linkedin ?? null,
      portfolio: input.links?.portfolio ?? null,
    },
    experience: (input.experience ?? []).map((entry) => ({
      company: entry.company,
      role: entry.role,
      period: entry.period ?? null,
      summary: entry.summary ?? null,
    })),
    skills: input.skills ?? [],
    interests: input.interests ?? [],
    lookingFor: input.lookingFor ?? null,
    preferredSectors: input.preferredSectors ?? [],
    preferredCities: input.preferredCities ?? [],
    answers,
    factsMeta: sanitizeFactsMeta(input.factsMeta),
    cvFilename: options.cvFilename ?? null,
    isSample: Boolean(options.isSample),
  };
}

/** Convert a Zod error into our API error shape with the first message surfaced and per-field messages. */
export function validationApiError(error: z.ZodError): ApiError {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join('.') : 'form';
    if (!fields[key]) fields[key] = issue.message || 'Check this value.';
  }
  const first = Object.values(fields)[0] || 'Check the highlighted fields.';
  return new ApiError(400, 'validation_error', first, fields);
}

export const founderIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,159}$/i);

export const draftGenerateSchema = z.object({
  founderId: z.string({ message: 'Choose a founder first.' }).trim().min(1, { message: 'Choose a founder first.' }),
  tone: z.enum(['concise', 'warm'], { message: 'Pick either the concise or warm tone.' }).optional(),
  variant: z.number().int().min(0).max(50).optional(),
  polish: z.boolean().optional(),
});

export const draftPatchSchema = z
  .object({
    subject: z
      .string({ message: 'Subject must be text.' })
      .trim()
      .min(1, { message: 'Add a subject before saving.' })
      .max(160, { message: 'Keep the subject under 160 characters.' })
      .refine((value) => !/[\r\n]/.test(value), { message: 'Subject must stay on one line.' })
      .optional(),
    body: z
      .string({ message: 'Email body must be text.' })
      .trim()
      .min(1, { message: 'Add a message before saving.' })
      .max(6000, { message: 'Keep the email under 6,000 characters.' })
      .optional(),
    tone: z.enum(['concise', 'warm'], { message: 'Pick either the concise or warm tone.' }).optional(),
  })
  .refine((value) => value.subject !== undefined || value.body !== undefined || value.tone !== undefined, { message: 'Nothing to update.' });

export const testSendSchema = z.object({
  draftId: z.string({ message: 'Choose a draft to test-send.' }).uuid({ message: 'That draft reference is invalid.' }),
  recipient: z.string({ message: 'Enter the email address to send the test copy to.' }).trim().min(1, { message: 'Enter the email address to send the test copy to.' }).max(320, { message: "That doesn't look like a valid email address." }),
});

function isIsoDate(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const followUpField = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  })
  .refine((value) => value == null || isIsoDate(value), { message: 'Use a date in YYYY-MM-DD format.' });

export const outreachPatchSchema = z
  .object({
    status: z.enum(['draft', 'test_sent', 'replied', 'no_reply'], { message: 'Pick a valid outreach status.' }).optional(),
    note: optionalText(600),
    followUpAt: followUpField,
  })
  .refine((value) => value.status !== undefined || value.note !== undefined || value.followUpAt !== undefined, { message: 'Nothing to update.' });

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
