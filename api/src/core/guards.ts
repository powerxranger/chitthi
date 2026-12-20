import type { OutreachStatus } from './types.js';

export const OUTREACH_STATUSES: OutreachStatus[] = ['draft', 'test_sent', 'replied', 'no_reply'];

export const OUTREACH_STATUS_LABELS: Record<OutreachStatus, string> = {
  draft: 'Draft',
  test_sent: 'Test sent',
  replied: 'Replied',
  no_reply: 'No reply',
};

/** Deliberately conservative email format check (no quoted local parts, no display names). */
const SIMPLE_EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return false;
  if (/[\r\n<>]/.test(trimmed)) return false;
  const [local, domain] = trimmed.split('@');
  if (!local || !domain || local.length > 64) return false;
  return SIMPLE_EMAIL.test(trimmed);
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export type RecipientCheck =
  | { ok: true; recipient: string }
  | {
      ok: false;
      code: 'missing_recipient' | 'invalid_recipient' | 'profile_email_missing' | 'invalid_profile_email' | 'recipient_not_self';
      message: string;
    };

/**
 * The only send the product allows is a test copy to the user's own saved email.
 * Founder addresses in the database are never eligible recipients.
 */
export function checkTestSendRecipient(recipient: unknown, profileEmail: unknown): RecipientCheck {
  if (typeof recipient !== 'string' || recipient.trim().length === 0) {
    return { ok: false, code: 'missing_recipient', message: 'Enter the email address to send the test copy to.' };
  }
  if (!isValidEmail(recipient)) {
    return { ok: false, code: 'invalid_recipient', message: "That doesn't look like a valid email address." };
  }
  if (typeof profileEmail !== 'string' || profileEmail.trim().length === 0) {
    return { ok: false, code: 'profile_email_missing', message: 'Add your own email to your profile before sending a test copy.' };
  }
  if (!isValidEmail(profileEmail)) {
    return { ok: false, code: 'invalid_profile_email', message: "Your saved email doesn't look valid. Update it in your profile." };
  }
  if (normalizeEmail(recipient) !== normalizeEmail(profileEmail)) {
    return {
      ok: false,
      code: 'recipient_not_self',
      message: 'For this assignment, Chitthi only sends a test copy to your own saved email. Founder addresses are never emailed.',
    };
  }
  return { ok: true, recipient: normalizeEmail(recipient) };
}

const ALLOWED_NEXT: Record<OutreachStatus, OutreachStatus[]> = {
  draft: ['test_sent'],
  test_sent: ['replied', 'no_reply'],
  replied: ['no_reply'],
  no_reply: ['replied'],
};

export function isOutreachStatus(value: unknown): value is OutreachStatus {
  return typeof value === 'string' && (OUTREACH_STATUSES as string[]).includes(value);
}

/** Statuses the user can pick next. Same-status saves are allowed as no-ops by the API. */
export function allowedNextStatuses(from: OutreachStatus): OutreachStatus[] {
  return [...ALLOWED_NEXT[from]];
}

export function canTransitionStatus(from: OutreachStatus, to: OutreachStatus): boolean {
  return from === to || ALLOWED_NEXT[from].includes(to);
}

export function statusTransitionError(from: OutreachStatus, to: OutreachStatus): string | null {
  if (canTransitionStatus(from, to)) return null;
  if (to === 'test_sent' && from !== 'draft') {
    return from === 'test_sent' ? null : `This founder is already marked "${OUTREACH_STATUS_LABELS[from]}".`;
  }
  if (to === 'draft') return 'Sent outreach can’t be moved back to Draft.';
  if (from === 'draft') return `Send a test copy first before marking this founder "${OUTREACH_STATUS_LABELS[to]}".`;
  return `Can’t move from "${OUTREACH_STATUS_LABELS[from]}" to "${OUTREACH_STATUS_LABELS[to]}".`;
}

// Manual edits never move a founder into "test_sent": only actually sending a test copy does that.
const MANUAL_NEXT: Record<OutreachStatus, OutreachStatus[]> = {
  draft: [],
  test_sent: ['replied', 'no_reply'],
  replied: ['no_reply'],
  no_reply: ['replied'],
};

export function canManualStatusChange(from: OutreachStatus, to: OutreachStatus): boolean {
  return from === to || MANUAL_NEXT[from].includes(to);
}

export function manualStatusError(from: OutreachStatus, to: OutreachStatus): string | null {
  if (canManualStatusChange(from, to)) return null;
  if (to === 'test_sent') return 'Test sent is set automatically when you send a test copy to yourself — it can’t be chosen by hand.';
  return statusTransitionError(from, to);
}

/** Daily per-session cap on real test sends (protects the shared Resend quota from abuse). */
export const DAILY_TEST_SEND_LIMIT = 10;

export function canSendToday(sentToday: number): boolean {
  return sentToday < DAILY_TEST_SEND_LIMIT;
}

export function normalizeLinkedInUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/in\/[a-z0-9_%-]+\/?$/i.test(value)) return null;
  return value.replace(/^http:\/\//i, 'https://');
}

export function normalizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}
