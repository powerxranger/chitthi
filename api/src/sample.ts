import fs from 'node:fs/promises';
import { ApiError } from './errors.js';
import { sampleProfilePath } from './paths.js';
import type { Profile } from './core/types.js';
import { profileFromInput, profileInputSchema } from './validation.js';

/** Load the bundled sample persona once and validate it with the same schema as real profiles. */
export async function readSampleProfile(): Promise<Profile> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(sampleProfilePath(), 'utf8'));
  } catch (err) {
    throw new ApiError(500, 'sample_profile_missing', `Could not read the bundled sample profile: ${(err as Error).message}`);
  }
  const parsed = profileInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(500, 'sample_profile_invalid', `Bundled sample profile failed validation: ${parsed.error.issues[0]?.message}`);
  }
  return profileFromInput(parsed.data, { isSample: true, cvFilename: null });
}
