import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import type { Mailer } from '../../src/mailer.js';
import type { Polisher } from '../../src/polish.js';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://postgres@localhost:5432/chitthi_test';

export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    DATABASE_URL: TEST_DATABASE_URL,
    MAIL_MODE: 'dry_run',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    PORT: '0',
    ...overrides,
  } as NodeJS.ProcessEnv);
}

export interface TestAppOptions {
  mailer?: Mailer;
  polisher?: Polisher;
  polishAvailable?: boolean;
  config?: Record<string, string>;
}

export async function createTestApp(options: TestAppOptions = {}): Promise<FastifyInstance> {
  return buildApp({
    config: testConfig(options.config),
    mailer: options.mailer,
    polisher: options.polisher,
    polishAvailable: options.polishAvailable,
    logger: false,
  });
}

export function newSessionId(): string {
  return randomUUID();
}

export function auth(sessionId: string, extra: Record<string, string> = {}): Record<string, string> {
  return { 'x-client-id': sessionId, ...extra };
}

export function baseProfile(overrides: Record<string, unknown> = {}) {
  return {
    fullName: 'Meera Nair',
    email: 'reviewer@example.com',
    location: 'Bengaluru',
    college: 'BITS Pilani',
    major: 'Computer Science',
    graduationYear: 2027,
    skills: ['Python', 'LLMs', 'RAG'],
    interests: ['Fintech', 'Open source'],
    lookingFor: 'a founding engineer role at an early-stage startup',
    preferredSectors: ['AI & ML', 'Fintech'],
    preferredCities: ['Bengaluru'],
    ...overrides,
  };
}

/** Build a single-file multipart/form-data payload for inject(). */
export function multipartFile(filename: string, content: Buffer, contentType: string) {
  const boundary = `----chitthi-test-${randomUUID()}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    payload: Buffer.concat([head, content, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

export interface RecordingMailer extends Mailer {
  sent: { to: string; subject: string; text: string }[];
}

export function createRecordingMailer(behaviour: 'ok' | 'fail' = 'ok'): RecordingMailer {
  const sent: { to: string; subject: string; text: string }[] = [];
  return {
    delivery: 'dry_run',
    sent,
    async sendTest(email) {
      if (behaviour === 'fail') throw new Error('simulated provider outage');
      sent.push(email);
      return { providerMessageId: `fake-provider-${sent.length}`, sentVia: 'dry_run' };
    },
  };
}

export async function dbClient(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  return client;
}
