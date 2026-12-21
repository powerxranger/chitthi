import { describe, expect, it } from 'vitest';
import { isAllowedOrigin } from '../src/config.js';

const allowed = ['https://chitthi-two.vercel.app'];

describe('isAllowedOrigin', () => {
  it('allows requests with no origin (curl, smoke tests, server-to-server)', () => {
    expect(isAllowedOrigin(undefined, allowed)).toBe(true);
    expect(isAllowedOrigin('', allowed)).toBe(true);
  });

  it('allows the exact production origin', () => {
    expect(isAllowedOrigin('https://chitthi-two.vercel.app', allowed)).toBe(true);
  });

  it('allows deployment and branch alias URLs of this Vercel project', () => {
    expect(isAllowedOrigin('https://chitthi-aiw4f44eg-krish-8f26.vercel.app', allowed)).toBe(true);
    expect(isAllowedOrigin('https://chitthi-two-git-main-krish-8f26.vercel.app', allowed)).toBe(true);
  });

  it('rejects lookalike, insecure and unrelated origins', () => {
    expect(isAllowedOrigin('https://evil-chitthi.vercel.app', allowed)).toBe(false);
    expect(isAllowedOrigin('https://chitthi-two.vercel.app.evil.com', allowed)).toBe(false);
    expect(isAllowedOrigin('http://chitthi-two.vercel.app', allowed)).toBe(false);
    expect(isAllowedOrigin('https://example.com', allowed)).toBe(false);
    expect(isAllowedOrigin('http://localhost:5173', allowed)).toBe(false);
  });

  it('keeps explicit allowlist entries working and supports the wildcard', () => {
    expect(isAllowedOrigin('http://localhost:5173', ['http://localhost:5173'])).toBe(true);
    expect(isAllowedOrigin('https://anything.example', ['*'])).toBe(true);
  });

  it('does not open Vercel project aliases when production is not on the allowlist', () => {
    expect(isAllowedOrigin('https://chitthi-aiw4f44eg-krish-8f26.vercel.app', ['https://other.example'])).toBe(false);
  });
});
