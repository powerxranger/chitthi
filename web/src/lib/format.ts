import type { Band, OutreachStatus, Tone } from './types';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function initials(name: string): string {
  const parts = name
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((part) => !/^(dr|dr\.|prof|prof\.|mr|mr\.|ms|ms\.|mrs|mrs\.)$/i.test(part));
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

const MONOGRAM_TONES = [
  { bg: '#ead8c4', fg: '#6e3b1b' },
  { bg: '#dce7dc', fg: '#1e4b3a' },
  { bg: '#f1d9d2', fg: '#8a2f1b' },
  { bg: '#e5e0f0', fg: '#42356e' },
  { bg: '#f0e4c6', fg: '#6e5216' },
  { bg: '#d6e4e8', fg: '#1f4a5a' },
];

export function monogramTone(seed: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length];
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export const BAND_STYLES: Record<Band, { chip: string; bar: string; dot: string }> = {
  Strong: { chip: 'border-forest/25 bg-forest-soft text-forest', bar: 'bg-forest', dot: 'bg-forest' },
  Good: { chip: 'border-amber/25 bg-amber-soft text-amber', bar: 'bg-amber', dot: 'bg-amber' },
  Possible: { chip: 'border-ink/15 bg-paper-3 text-ink-soft', bar: 'bg-ink/35', dot: 'bg-ink-faint' },
};

export const STATUS_LABELS: Record<OutreachStatus, string> = {
  draft: 'Draft',
  test_sent: 'Test sent',
  replied: 'Replied',
  no_reply: 'No reply',
};

export const STATUS_STYLES: Record<OutreachStatus, string> = {
  draft: 'border-line bg-paper text-ink-soft',
  test_sent: 'border-amber/25 bg-amber-soft text-amber',
  replied: 'border-forest/25 bg-forest-soft text-forest',
  no_reply: 'border-ink/15 bg-paper-3 text-ink-soft',
};

/** Manual status options: test_sent is only set by an actual test send, never by hand. */
export const MANUAL_STATUS_OPTIONS: Record<OutreachStatus, OutreachStatus[]> = {
  draft: [],
  test_sent: ['replied', 'no_reply'],
  replied: ['no_reply'],
  no_reply: ['replied'],
};

export function toneLabel(tone: Tone | string | null | undefined): string {
  if (tone === 'warm') return 'Warm';
  if (tone === 'concise') return 'Concise';
  return 'Draft';
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function emailDeliveryLabel(mode: 'resend' | 'dry_run' | null | undefined): string {
  if (mode === 'resend') return 'Test copy delivered by email (Resend sandbox)';
  if (mode === 'dry_run') return 'Dry run — recorded, no real email sent';
  return 'Not sent';
}
