import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState, ErrorBanner, PageLoading, Spinner } from '../components/Feedback';
import { Clock } from '../components/icons';
import { Monogram } from '../components/Monogram';
import { api, errorMessage } from '../lib/api';
import {
  MANUAL_STATUS_OPTIONS,
  STATUS_LABELS,
  STATUS_STYLES,
  cx,
  emailDeliveryLabel,
  formatDate,
  formatDateTime,
  toneLabel,
} from '../lib/format';
import { href } from '../lib/router';
import type { OutreachCounts, OutreachPatchPayload, OutreachRecord, OutreachRow, OutreachStatus } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';

function countsFromRows(rows: OutreachRow[]): OutreachCounts {
  const counts: OutreachCounts = { total: rows.length, draft: 0, testSent: 0, replied: 0, noReply: 0 };
  for (const row of rows) {
    if (row.status === 'draft') counts.draft += 1;
    else if (row.status === 'test_sent') counts.testSent += 1;
    else if (row.status === 'replied') counts.replied += 1;
    else if (row.status === 'no_reply') counts.noReply += 1;
  }
  return counts;
}

const STAT_TILES: { key: keyof Omit<OutreachCounts, 'total'>; label: string; caption: string; dot: string }[] = [
  { key: 'draft', label: 'Drafted', caption: 'Not sent yet', dot: 'bg-ink-faint' },
  { key: 'testSent', label: 'Test sent', caption: 'Awaiting a reply', dot: 'bg-amber' },
  { key: 'replied', label: 'Replied', caption: 'Conversation started', dot: 'bg-forest' },
  { key: 'noReply', label: 'No reply', caption: 'Moved on or follow up', dot: 'bg-rust' },
];

function OutreachCard({ row, onUpdated }: { row: OutreachRow; onUpdated: (founderId: string, record: OutreachRecord) => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<OutreachStatus>(row.status);
  const [note, setNote] = useState(row.note ?? '');
  const [followUpAt, setFollowUpAt] = useState(row.followUpAt ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStatus(row.status);
    setNote(row.note ?? '');
    setFollowUpAt(row.followUpAt ?? '');
  }, [row.founderId, row.status, row.note, row.followUpAt, row.updatedAt]);

  const savedNote = row.note ?? '';
  const savedFollowUp = row.followUpAt ?? '';
  const nextStatuses = MANUAL_STATUS_OPTIONS[row.status];
  const dirty = status !== row.status || note.trim() !== savedNote.trim() || (note.trim().length === 0 && savedNote.length > 0) || followUpAt !== savedFollowUp;

  const save = async () => {
    if (!dirty || saving) return;
    setError(null);
    const payload: OutreachPatchPayload = {};
    if (status !== row.status) payload.status = status;
    if (note.trim() !== savedNote.trim()) payload.note = note.trim() ? note.trim() : null;
    if (followUpAt !== savedFollowUp) payload.followUpAt = followUpAt || null;
    setSaving(true);
    try {
      const response = await api.patchOutreach(row.founderId, payload);
      onUpdated(row.founderId, response.outreach);
      toast.push('Outreach updated.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const idBase = `outreach-${row.founderId}`;
  const selectableStatuses: OutreachStatus[] = [row.status, ...nextStatuses];

  return (
    <article className="card p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <Monogram name={row.founderName} seed={row.founderId} />
          <div className="min-w-0">
            <a href={href.founder(row.founderId)} className="font-display text-[22px] font-semibold leading-tight tracking-tight text-ink hover:text-rust-dark">
              {row.founderName}
            </a>
            <p className="mt-0.5 text-sm text-ink-soft">
              {row.founderRole} <span className="text-ink-faint">at</span> <span className="font-medium text-ink">{row.startupName}</span>
            </p>
            {row.subject ? (
              <p className="mt-2 text-sm leading-snug text-ink">
                <span className="text-ink-faint">Subject: </span>
                {row.subject}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <span className={cx('chip', STATUS_STYLES[row.status])}>{STATUS_LABELS[row.status]}</span>
          {row.tone ? <span className="text-xs text-ink-faint">{toneLabel(row.tone)} tone</span> : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4 text-[13px] text-ink-soft">
        {row.sentAt ? (
          <span className="inline-flex items-center gap-1.5">
            <Clock width={13} height={13} /> Sent {formatDateTime(row.sentAt)} to {row.sentTo}
          </span>
        ) : (
          <span>Not sent yet — saved as a draft.</span>
        )}
        {row.sentVia ? (
          <span className="chip border-line bg-paper" title="Only your own saved email address is ever used.">
            {emailDeliveryLabel(row.sentVia)}
          </span>
        ) : null}
      </div>

      {row.status !== 'draft' ? (
        <div className="mt-4 rounded-xl border border-line bg-paper/60 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Log what happened next</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${idBase}-status`} className="field-label">
                Status
              </label>
              <select
                id={`${idBase}-status`}
                className="field-input h-[42px] py-0"
                value={status}
                onChange={(event) => setStatus(event.target.value as OutreachStatus)}
                disabled={saving}
              >
                {selectableStatuses.map((option) => (
                  <option key={option} value={option}>
                    {STATUS_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${idBase}-followup`} className="field-label">
                Follow-up date <span className="ml-1 font-normal normal-case tracking-normal text-ink-faint">optional</span>
              </label>
              <input
                id={`${idBase}-followup`}
                type="date"
                className="field-input h-[42px] py-0"
                value={followUpAt}
                onChange={(event) => setFollowUpAt(event.target.value)}
                disabled={saving}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${idBase}-note`} className="field-label">
                Note <span className="ml-1 font-normal normal-case tracking-normal text-ink-faint">optional</span>
              </label>
              <textarea
                id={`${idBase}-note`}
                rows={2}
                maxLength={600}
                className="field-input resize-y"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="e.g. Replied — asked for my GitHub. Call on Thursday."
                disabled={saving}
              />
            </div>
          </div>
          {error ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-faint">Outcomes are logged by you — Chitthi doesn&rsquo;t read your mailbox.</p>
            <button type="button" className="btn btn-primary px-4 py-2 text-[13px]" onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? <Spinner /> : null}
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-line-strong bg-paper/50 px-4 py-3 text-sm text-ink-soft">
          Draft only. Open it to send yourself a test copy before logging what happened.
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {row.draftId ? (
          <a href={href.review(row.founderId)} className="inline-flex items-center gap-1 font-semibold text-rust hover:underline">
            {row.status === 'draft' ? 'Open draft to send' : 'Open draft'} →
          </a>
        ) : null}
        <a href={href.founder(row.founderId)} className="nav-link">
          Founder profile
        </a>
        {row.followUpAt ? <span className="text-xs text-ink-faint sm:ml-auto">Follow up {formatDate(row.followUpAt)}</span> : null}
      </div>
    </article>
  );
}

export function OutreachPage() {
  const { profile } = useApp();
  const [rows, setRows] = useState<OutreachRow[]>([]);
  const [counts, setCounts] = useState<OutreachCounts>({ total: 0, draft: 0, testSent: 0, replied: 0, noReply: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.getOutreach();
      setRows(response.rows);
      setCounts(response.counts);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onUpdated = useCallback((founderId: string, record: OutreachRecord) => {
    setRows((current) => {
      const next = current.map((row) =>
        row.founderId === founderId
          ? {
              ...row,
              status: record.status,
              sentTo: record.sentTo,
              sentAt: record.sentAt,
              sentVia: record.sentVia,
              note: record.note,
              followUpAt: record.followUpAt,
              updatedAt: record.updatedAt,
            }
          : row,
      );
      setCounts(countsFromRows(next));
      return next;
    });
  }, []);

  const summary = useMemo(() => counts, [counts]);

  if (!profile) return null;
  if (loading) return <PageLoading label="Loading your outreach…" />;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-10 sm:px-6 lg:px-8">
      <header className="animate-rise">
        <p className="eyebrow">Step 4 · Outreach</p>
        <h1 className="mt-3 max-w-3xl font-display text-4xl font-semibold tracking-[-0.02em] text-ink sm:text-5xl">
          Who you&rsquo;ve contacted, and what happened next.
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
          Test copies only ever go to your own saved email — no founder is emailed during this assignment. Log replies, notes and
          follow-ups here yourself.
        </p>
      </header>

      {error ? (
        <div className="mt-8">
          <ErrorBanner message={error} onRetry={() => void load()} />
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="Nothing sent yet."
            action={
              <>
                <a href={href.matches} className="btn btn-primary">
                  Find your first founder
                </a>
                <a href={href.background} className="btn btn-secondary">
                  Edit background
                </a>
              </>
            }
          >
            Pick a founder from your matches, review a short grounded email, and send yourself a test copy. Then log what happens
            next right here.
          </EmptyState>
        </div>
      ) : (
        <>
          <section aria-label="Outreach summary" className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STAT_TILES.map((tile) => (
              <div key={tile.key} className="card px-4 py-4">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                  <span className={cx('h-1.5 w-1.5 rounded-full', tile.dot)} aria-hidden="true" />
                  {tile.label}
                </div>
                <p className="mt-2 font-display text-4xl font-semibold leading-none text-ink">{summary[tile.key]}</p>
                <p className="mt-1.5 text-xs text-ink-soft">{tile.caption}</p>
              </div>
            ))}
          </section>

          <p className="mt-6 text-[13px] text-ink-faint">
            {summary.total} {summary.total === 1 ? 'founder' : 'founders'} in your tracker · updates save to this browser&rsquo;s session
          </p>

          <div className="mt-3 space-y-4">
            {rows.map((row) => (
              <OutreachCard key={row.founderId} row={row} onUpdated={onUpdated} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
