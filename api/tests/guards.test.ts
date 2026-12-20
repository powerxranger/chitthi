import { describe, expect, it } from 'vitest';
import {
  DAILY_TEST_SEND_LIMIT,
  allowedNextStatuses,
  canManualStatusChange,
  canSendToday,
  canTransitionStatus,
  checkTestSendRecipient,
  isValidEmail,
  manualStatusError,
  normalizeHttpUrl,
  normalizeLinkedInUrl,
  statusTransitionError,
} from '../src/core/guards.js';

describe('email validation and the self-only test-send guard', () => {
  it('accepts ordinary email addresses and rejects malformed ones', () => {
    expect(isValidEmail('ananya.iyer@example.com')).toBe(true);
    expect(isValidEmail('A@B.co')).toBe(true);
    expect(isValidEmail('ananya+founder@sub.example.in')).toBe(true);
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('Name <ananya@example.com>')).toBe(false);
    expect(isValidEmail('ananya@example.com\r\nBcc: someone@example.com')).toBe(false);
    expect(isValidEmail(`${'a'.repeat(250)}@example.com`)).toBe(false);
    expect(isValidEmail(null)).toBe(false);
  });

  it('allows a test send only to the exact saved profile email', () => {
    const own = 'ananya.iyer@example.com';
    const allowed = checkTestSendRecipient(own, own);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.recipient).toBe(own);

    const withCaseAndSpaces = checkTestSendRecipient('  Ananya.Iyer@Example.COM ', own);
    expect(withCaseAndSpaces.ok).toBe(true);
    if (withCaseAndSpaces.ok) expect(withCaseAndSpaces.recipient).toBe(own);

    // Normal use in a different casing still passes the guard more than once.
    expect(checkTestSendRecipient(own.toUpperCase(), own).ok).toBe(true);
  });

  it('rejects founder addresses and every other recipient', () => {
    const own = 'ananya.iyer@example.com';
    for (const recipient of ['riya@testco.example', 'founder@gmail.com', 'ananya.iyer@example.com.evil.com', 'ananya.iyer+other@example.com', 'other@example.com']) {
      const result = checkTestSendRecipient(recipient, own);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('recipient_not_self');
        expect(result.message).toMatch(/own saved email/i);
      }
    }
  });

  it('fails clearly when the recipient or saved profile email is missing or invalid', () => {
    const own = 'ananya.iyer@example.com';
    const missingRecipient = checkTestSendRecipient('', own);
    expect(missingRecipient.ok).toBe(false);
    if (!missingRecipient.ok) expect(missingRecipient.code).toBe('missing_recipient');

    const invalidRecipient = checkTestSendRecipient('not-an-email', own);
    expect(invalidRecipient.ok).toBe(false);
    if (!invalidRecipient.ok) expect(invalidRecipient.code).toBe('invalid_recipient');

    const displayNameAttempt = checkTestSendRecipient('Ananya <ananya.iyer@example.com>', own);
    expect(displayNameAttempt.ok).toBe(false);

    const missingProfileEmail = checkTestSendRecipient(own, null);
    expect(missingProfileEmail.ok).toBe(false);
    if (!missingProfileEmail.ok) expect(missingProfileEmail.code).toBe('profile_email_missing');

    const invalidProfileEmail = checkTestSendRecipient(own, 'broken');
    expect(invalidProfileEmail.ok).toBe(false);
    if (!invalidProfileEmail.ok) expect(invalidProfileEmail.code).toBe('invalid_profile_email');
  });
});

describe('outreach status transitions', () => {
  it('walks the intended path: draft → test sent → replied / no reply', () => {
    expect(canTransitionStatus('draft', 'test_sent')).toBe(true);
    expect(canTransitionStatus('test_sent', 'replied')).toBe(true);
    expect(canTransitionStatus('test_sent', 'no_reply')).toBe(true);
    expect(canTransitionStatus('replied', 'no_reply')).toBe(true);
    expect(canTransitionStatus('no_reply', 'replied')).toBe(true);
    expect(allowedNextStatuses('draft')).toEqual(['test_sent']);
    expect(allowedNextStatuses('test_sent').sort()).toEqual(['no_reply', 'replied']);
  });

  it('blocks skipping the test send or moving sent outreach back to draft', () => {
    for (const [from, to] of [
      ['draft', 'replied'],
      ['draft', 'no_reply'],
      ['test_sent', 'draft'],
      ['replied', 'test_sent'],
      ['replied', 'draft'],
      ['no_reply', 'test_sent'],
      ['no_reply', 'draft'],
    ] as const) {
      expect(canTransitionStatus(from, to)).toBe(false);
      expect(statusTransitionError(from, to)).toBeTruthy();
    }
    expect(statusTransitionError('draft', 'replied')).toMatch(/test copy/i);
    expect(statusTransitionError('replied', 'draft')).toMatch(/draft/i);
  });

  it('never lets a manual edit mark a founder as test sent', () => {
    expect(canManualStatusChange('draft', 'test_sent')).toBe(false);
    expect(canManualStatusChange('draft', 'replied')).toBe(false);
    expect(canManualStatusChange('draft', 'no_reply')).toBe(false);
    expect(canManualStatusChange('draft', 'draft')).toBe(true);
    expect(canManualStatusChange('test_sent', 'replied')).toBe(true);
    expect(canManualStatusChange('test_sent', 'no_reply')).toBe(true);
    expect(canManualStatusChange('test_sent', 'draft')).toBe(false);
    expect(canManualStatusChange('replied', 'no_reply')).toBe(true);
    expect(canManualStatusChange('no_reply', 'replied')).toBe(true);
    expect(manualStatusError('draft', 'test_sent')).toMatch(/automatically/i);
    expect(manualStatusError('test_sent', 'replied')).toBeNull();
    expect(manualStatusError('draft', 'replied')).toMatch(/test copy first/i);
  });

  it('treats saving the same status as a no-op', () => {
    expect(canTransitionStatus('draft', 'draft')).toBe(true);
    expect(canTransitionStatus('test_sent', 'test_sent')).toBe(true);
    expect(canTransitionStatus('replied', 'replied')).toBe(true);
    expect(statusTransitionError('replied', 'replied')).toBeNull();
  });

  it('caps real test sends per session per day', () => {
    expect(DAILY_TEST_SEND_LIMIT).toBe(10);
    expect(canSendToday(0)).toBe(true);
    expect(canSendToday(DAILY_TEST_SEND_LIMIT - 1)).toBe(true);
    expect(canSendToday(DAILY_TEST_SEND_LIMIT)).toBe(false);
    expect(canSendToday(DAILY_TEST_SEND_LIMIT + 5)).toBe(false);
  });
});

describe('link normalisation', () => {
  it('accepts only LinkedIn person URLs', () => {
    expect(normalizeLinkedInUrl('http://linkedin.com/in/jane-doe')).toBe('https://linkedin.com/in/jane-doe');
    expect(normalizeLinkedInUrl('https://www.linkedin.com/in/jane-doe/')).toBe('https://www.linkedin.com/in/jane-doe/');
    expect(normalizeLinkedInUrl('https://linkedin.com/company/acme')).toBeNull();
    expect(normalizeLinkedInUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkedInUrl('')).toBeNull();
  });

  it('normalises web links and rejects junk', () => {
    expect(normalizeHttpUrl('ananya.dev')).toBe('https://ananya.dev/');
    expect(normalizeHttpUrl('https://ananya.dev/work')).toBe('https://ananya.dev/work');
    expect(normalizeHttpUrl('not a url')).toBeNull();
    expect(normalizeHttpUrl('')).toBeNull();
  });
});
