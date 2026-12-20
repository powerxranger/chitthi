import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, resolved the same from api/src and api/dist. */
export const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(API_ROOT, '..');

export function sampleProfilePath(): string {
  return process.env.SAMPLE_PROFILE_PATH?.trim() || path.join(REPO_ROOT, 'data', 'sample-profile.json');
}

export async function readTextFile(filePath: string): Promise<string> {
  return fs.readFile(filePath, 'utf8');
}
