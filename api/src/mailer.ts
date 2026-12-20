import { randomUUID } from 'node:crypto';
import { effectiveMailDelivery, type Config } from './config.js';

export interface OutgoingTestEmail {
  to: string;
  subject: string;
  text: string;
}

export interface MailSendResult {
  providerMessageId: string;
  sentVia: 'resend' | 'dry_run';
}

export interface Mailer {
  readonly delivery: 'resend' | 'dry_run';
  sendTest(email: OutgoingTestEmail): Promise<MailSendResult>;
}

export class MailerError extends Error {
  constructor(message: string, readonly providerStatus?: number) {
    super(message);
    this.name = 'MailerError';
  }
}

/**
 * Test-send mailer.
 *  - "resend": sends through Resend's HTTP API (free sandbox address works only to the account owner's inbox).
 *  - "dry_run": records the action without sending anything; used locally and whenever no provider key is set.
 */
export function createMailer(config: Config, fetchImpl: typeof fetch = fetch): Mailer {
  const delivery = effectiveMailDelivery(config);
  if (delivery === 'dry_run') {
    return {
      delivery,
      async sendTest() {
        return { providerMessageId: `dry-run-${randomUUID()}`, sentVia: 'dry_run' };
      },
    };
  }
  const apiKey = config.resendApiKey;
  if (!apiKey) throw new Error('Resend delivery selected without RESEND_API_KEY.');
  return {
    delivery,
    async sendTest(email) {
      let res: Response;
      try {
        res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            from: config.resendFrom,
            to: [email.to],
            subject: email.subject,
            text: email.text,
            reply_to: email.to,
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (err) {
        throw new MailerError(`Resend request failed: ${(err as Error).message}`);
      }
      const raw = await res.text().catch(() => '');
      let parsed: { id?: string; message?: string } = {};
      try {
        parsed = raw ? JSON.parse(raw) : {};
      } catch {
        /* non-JSON error body */
      }
      if (!res.ok || !parsed.id) {
        throw new MailerError(`Resend rejected the test email (HTTP ${res.status}): ${parsed.message || raw.slice(0, 200)}`, res.status);
      }
      return { providerMessageId: String(parsed.id), sentVia: 'resend' };
    },
  };
}
