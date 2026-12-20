import type { ReactNode } from 'react';
import { BAND_STYLES, cx } from '../lib/format';
import type { Band, MatchReason } from '../lib/types';
import { AlertCircle, Refresh } from './icons';

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent opacity-80', className)}
    />
  );
}

export function ErrorBanner({ message, onRetry, retryLabel = 'Try again' }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-start gap-3 rounded-2xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
      <AlertCircle width={17} height={17} className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1 leading-relaxed">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn btn-secondary px-3 py-1.5 text-xs text-danger hover:border-danger/40">
          <Refresh width={13} height={13} /> {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

export function PageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center justify-center gap-3 px-6 py-24 text-center text-ink-soft">
      <Spinner className="h-5 w-5 text-rust" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function BandBadge({ band, className }: { band: Band; className?: string }) {
  return (
    <span className={cx('chip', BAND_STYLES[band].chip, className)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', BAND_STYLES[band].dot)} aria-hidden="true" />
      {band}
    </span>
  );
}

export function Reasons({ reasons }: { reasons: MatchReason[] }) {
  return (
    <ul className="space-y-1.5">
      {reasons.map((reason) => (
        <li key={reason.id} className="flex gap-2 text-[13px] leading-snug">
          <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-rust" aria-hidden="true" />
          <p className="text-ink-soft">
            <span className="font-semibold text-ink">{reason.label}.</span> {reason.detail}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
      <h2 className="font-display text-3xl font-semibold tracking-tight text-ink">{title}</h2>
      <div className="max-w-md text-[15px] leading-relaxed text-ink-soft">{children}</div>
      {action ? <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
