import { describe, expect, it } from 'vitest';
import { effectiveMailDelivery, loadConfig } from '../src/config.js';
import { MailerError, createMailer } from '../src/mailer.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/chitthi_test',
} as NodeJS.ProcessEnv;

describe('config loading', () => {
  it('requires DATABASE_URL and resolves defaults', () => {
    expect(() => loadConfig({} as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
    const config = loadConfig({ ...baseEnv });
    expect(config.port).toBe(8787);
    expect(config.mailMode).toBe('auto');
    expect(config.allowedOrigins).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
    expect(config.resendFrom).toBe('Chitthi <onboarding@resend.dev>');
    expect(config.deepseekBaseUrl).toBe('https://api.deepseek.com');
    expect(config.deepseekModel).toBe('deepseek-flash');
    expect(config.deepseekApiKey).toBeNull();
  });

  it('selects delivery mode honestly and fails fast on misconfiguration', () => {
    expect(effectiveMailDelivery({ mailMode: 'auto', resendApiKey: null })).toBe('dry_run');
    expect(effectiveMailDelivery({ mailMode: 'auto', resendApiKey: 're_x' })).toBe('resend');
    expect(effectiveMailDelivery({ mailMode: 'dry_run', resendApiKey: 're_x' })).toBe('dry_run');
    expect(effectiveMailDelivery({ mailMode: 'resend', resendApiKey: 're_x' })).toBe('resend');
    expect(() => loadConfig({ ...baseEnv, MAIL_MODE: 'resend' })).toThrow(/RESEND_API_KEY/);
    const config = loadConfig({
      ...baseEnv,
      PORT: '9000',
      ALLOWED_ORIGINS: 'https://app.example, https://preview.example',
      MAIL_MODE: 'auto',
      RESEND_API_KEY: 're_key',
      DEEPSEEK_API_KEY: 'ds_key',
      DEEPSEEK_BASE_URL: 'https://api.deepseek.com/v1///',
    });
    expect(config.port).toBe(9000);
    expect(config.allowedOrigins).toEqual(['https://app.example', 'https://preview.example']);
    expect(effectiveMailDelivery(config)).toBe('resend');
    expect(config.deepseekBaseUrl).toBe('https://api.deepseek.com/v1');
    expect(config.deepseekApiKey).toBe('ds_key');
  });
});

describe('test-send mailer', () => {
  it('never calls a network provider in dry-run mode', async () => {
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      throw new Error('no network expected');
    }) as unknown as typeof fetch;
    const config = loadConfig({ ...baseEnv, MAIL_MODE: 'dry_run', RESEND_API_KEY: 're_should_not_be_used' });
    const mailer = createMailer(config, fakeFetch);
    expect(mailer.delivery).toBe('dry_run');
    const result = await mailer.sendTest({ to: 'reviewer@example.com', subject: 'Hello', text: 'Body' });
    expect(result.sentVia).toBe('dry_run');
    expect(result.providerMessageId).toMatch(/^dry-run-/);
    expect(called).toBe(false);
  });

  it('posts the test copy to Resend with only the recipient it was given', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init || {} });
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'email_123' }) } as unknown as Response;
    }) as unknown as typeof fetch;
    const config = loadConfig({ ...baseEnv, MAIL_MODE: 'resend', RESEND_API_KEY: 're_secret_key', RESEND_FROM: 'Chitthi <hello@example.invalid>' });
    const mailer = createMailer(config, fakeFetch);
    expect(mailer.delivery).toBe('resend');
    const result = await mailer.sendTest({ to: 'reviewer@example.com', subject: 'Test subject', text: 'Line one\n\nLine two' });
    expect(result).toEqual({ providerMessageId: 'email_123', sentVia: 'resend' });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.resend.com/emails');
    expect(calls[0].init.method).toBe('POST');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer re_secret_key');
    expect(headers['content-type']).toBe('application/json');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toEqual({
      from: 'Chitthi <hello@example.invalid>',
      to: ['reviewer@example.com'],
      subject: 'Test subject',
      text: 'Line one\n\nLine two',
      reply_to: 'reviewer@example.com',
    });
  });

  it('surfaces provider failures as MailerError without leaking the API key', async () => {
    const respond = (ok: boolean, status: number, text: string) =>
      (async () => ({ ok, status, text: async () => text })) as unknown as typeof fetch;
    const config = loadConfig({ ...baseEnv, MAIL_MODE: 'resend', RESEND_API_KEY: 're_super_secret' });

    await expect(createMailer(config, respond(false, 422, JSON.stringify({ message: 'Invalid `to` field' }))).sendTest({ to: 'x@example.com', subject: 'S', text: 'T' })).rejects.toSatisfy((err: unknown) => {
      return err instanceof MailerError && /Invalid `to` field/.test(err.message) && err.providerStatus === 422 && !err.message.includes('re_super_secret');
    });
    await expect(createMailer(config, respond(true, 200, '{}')).sendTest({ to: 'x@example.com', subject: 'S', text: 'T' })).rejects.toBeInstanceOf(MailerError);
    const throwing = (async () => {
      throw new Error('socket hang up');
    }) as unknown as typeof fetch;
    await expect(createMailer(config, throwing).sendTest({ to: 'x@example.com', subject: 'S', text: 'T' })).rejects.toThrow(/Resend request failed/);
  });
});
