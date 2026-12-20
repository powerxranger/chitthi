import { useCallback, useEffect, useState } from 'react';
import { BandBadge, EmptyState, ErrorBanner, PageLoading, Reasons, Spinner } from '../components/Feedback';
import { ArrowLeft, ArrowRight, ArrowUpRight, Copy, MapPin } from '../components/icons';
import { Monogram } from '../components/Monogram';
import { ApiRequestError, api, errorMessage } from '../lib/api';
import { href, navigate, rememberReview } from '../lib/router';
import type { FounderResponse } from '../lib/types';
import { useToast } from '../state/ToastContext';

const BREAKDOWN_ROWS = [
  { key: 'domain', label: 'Skills & domain overlap', max: 45 },
  { key: 'sector', label: 'Sector you want', max: 15 },
  { key: 'background', label: 'Shared ground', max: 20 },
  { key: 'role', label: 'Intent & access', max: 20 },
] as const;

export function FounderPage({ founderId }: { founderId: string }) {
  const toast = useToast();
  const [data, setData] = useState<FounderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [opening, setOpening] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    setData(null);
    setHasDraft(false);
    setActionError(null);
    try {
      const response = await api.getFounder(founderId);
      setData(response);
      try {
        await api.getDraft(founderId);
        setHasDraft(true);
      } catch (draftError) {
        if (!(draftError instanceof ApiRequestError) || draftError.status !== 404) {
          // A draft lookup hiccup shouldn't block the profile; the draft button handles it.
          setHasDraft(false);
        }
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) setNotFound(true);
      else setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [founderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openOrCreateDraft = async () => {
    if (!data) return;
    setOpening(true);
    setActionError(null);
    try {
      if (!hasDraft) {
        let exists = false;
        try {
          await api.getDraft(data.founder.id);
          exists = true;
        } catch (err) {
          if (!(err instanceof ApiRequestError) || err.status !== 404) throw err;
        }
        if (!exists) {
          await api.generateDraft({ founderId: data.founder.id, tone: 'concise' });
        }
      }
      rememberReview(data.founder.id);
      navigate(href.review(data.founder.id));
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setOpening(false);
    }
  };

  const copyEmail = async (email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      toast.push('Email candidate copied — it is an unverified guess, display only.', 'info');
    } catch {
      toast.push("Couldn't copy automatically. Select the address and copy it instead.", 'error');
    }
  };

  if (loading) return <PageLoading label="Opening founder profile…" />;

  if (notFound) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-16 sm:px-6">
        <EmptyState
          title="We couldn't find that founder."
          action={
            <a href={href.matches} className="btn btn-secondary">
              <ArrowLeft width={15} height={15} /> Back to matches
            </a>
          }
        >
          The link may be out of date, or the founder is no longer in the pool.
        </EmptyState>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-12 sm:px-6">
        <ErrorBanner message={error ?? 'Could not load this founder.'} onRetry={() => void load()} />
        <a href={href.matches} className="nav-link mt-5 inline-flex items-center gap-1.5">
          <ArrowLeft width={15} height={15} /> Back to matches
        </a>
      </div>
    );
  }

  const { founder, startup, match, cofounders } = data;
  const email = founder.email;
  const metaBits = [startup.batch, startup.accelerator].filter(Boolean).join(' · ');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a href={href.matches} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft transition hover:text-ink">
          <ArrowLeft width={15} height={15} /> All matches
        </a>
        <a href={href.outreach} className="nav-link text-sm">
          Outreach tracker
        </a>
      </div>

      <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <main className="min-w-0 animate-rise">
          <div className="flex flex-wrap items-start gap-4 sm:gap-5">
            <Monogram name={founder.name} seed={founder.id} size="xl" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-[-0.02em] text-ink sm:text-[46px]">{founder.name}</h1>
                <BandBadge band={match.band} />
              </div>
              <p className="mt-2 text-[17px] leading-snug text-ink">
                {founder.role} <span className="text-ink-faint">at</span> <span className="font-semibold">{startup.name}</span>
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-soft">
                {startup.city ? (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin width={14} height={14} /> {startup.city}
                    {startup.state ? `, ${startup.state}` : ''}
                  </span>
                ) : null}
                {metaBits ? <span>{metaBits}</span> : null}
                {founder.linkedinUrl ? (
                  <a href={founder.linkedinUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-rust hover:underline">
                    LinkedIn <ArrowUpRight width={13} height={13} />
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          <section className="card mt-8 p-5 sm:p-6">
            <h2 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-ink">Background</h2>
            {founder.bio ? (
              <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink-soft">{founder.bio}</p>
            ) : (
              <p className="mt-3 text-[15px] leading-relaxed text-ink-faint">
                No public bio was captured for this founder. Their public source page may have more.
              </p>
            )}

            <div className="mt-6 border-t border-line pt-5">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Experience</h3>
              <div className="mt-3 flex gap-3">
                <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-rust" aria-hidden="true" />
                <div>
                  <p className="font-medium text-ink">
                    {founder.role} <span className="font-normal text-ink-faint">·</span> {startup.name}
                  </p>
                  <p className="mt-0.5 text-sm leading-snug text-ink-soft">{startup.oneLiner}</p>
                  <p className="mt-1 text-xs text-ink-faint">{startup.curationNote || metaBits || 'India'}</p>
                </div>
              </div>
              {founder.bio ? (
                <p className="mt-3 pl-5 text-xs leading-relaxed text-ink-faint">
                  Earlier roles, education and context are described in the background above and on the public source page.
                </p>
              ) : null}
            </div>
          </section>

          <section className="card mt-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3.5">
                <Monogram name={startup.name} seed={`${startup.id}-company`} size="md" />
                <div className="min-w-0">
                  <h2 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-ink">{startup.name}</h2>
                  <p className="mt-0.5 text-[15px] leading-snug text-ink-soft">{startup.oneLiner}</p>
                </div>
              </div>
              {startup.isHiring ? (
                <span className="chip border-forest/25 bg-forest-soft text-forest">
                  <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" /> Hiring now
                </span>
              ) : null}
            </div>

            <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-ink-soft">{startup.description}</p>

            <dl className="mt-5 grid gap-x-6 gap-y-3 border-t border-line pt-5 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Sectors</dt>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {startup.sectors.map((sector) => (
                    <span key={sector} className="chip border-line bg-paper">
                      {sector}
                    </span>
                  ))}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Snapshot</dt>
                <dd className="mt-1.5 space-y-0.5 text-ink-soft">
                  <p>{startup.city ? `${startup.city}${startup.state ? `, ${startup.state}` : ''}` : 'India'}</p>
                  {startup.teamSize !== null ? <p>Team of {startup.teamSize}</p> : null}
                  {startup.stage ? <p>{startup.stage === 'Early' ? 'Early-stage' : 'Growth-stage'}</p> : null}
                  {startup.batch ? <p>{startup.batch}</p> : null}
                </dd>
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-4 text-sm">
              <a href={startup.website} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-rust hover:underline">
                Visit website <ArrowUpRight width={13} height={13} />
              </a>
              <a href={startup.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-ink-soft hover:text-ink hover:underline">
                {startup.sourceName} <ArrowUpRight width={13} height={13} />
              </a>
            </div>
          </section>

          {cofounders.length > 0 ? (
            <section className="mt-4">
              <h2 className="px-1 font-display text-[22px] font-semibold tracking-tight text-ink">Also building {startup.name}</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {cofounders.map((cofounder) => (
                  <a
                    key={cofounder.id}
                    href={href.founder(cofounder.id)}
                    className="group flex items-center gap-3 rounded-2xl border border-line bg-paper-2 p-3.5 transition hover:border-ink/25 hover:shadow-card"
                  >
                    <Monogram name={cofounder.name} seed={cofounder.id} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink group-hover:text-rust-dark">{cofounder.name}</p>
                      <p className="truncate text-xs text-ink-soft">{cofounder.role}</p>
                    </div>
                    <ArrowRight width={15} height={15} className="shrink-0 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-rust" />
                  </a>
                ))}
              </div>
            </section>
          ) : null}
        </main>

        <aside className="space-y-4 animate-rise">
          <section className="card p-5">
            <div className="flex items-start justify-between gap-4">
              <p className="eyebrow">Why matched</p>
              <p className="font-display text-[32px] font-semibold leading-none text-ink">
                {match.score}
                <span className="ml-1 text-xs font-sans font-medium text-ink-faint">/ 100</span>
              </p>
            </div>
            <div className="mt-4">
              <Reasons reasons={match.reasons} />
            </div>
            <div className="mt-5 space-y-3 border-t border-line pt-4">
              {BREAKDOWN_ROWS.map((row) => {
                const value = match.breakdown[row.key];
                const width = Math.max(2, Math.round((value / row.max) * 100));
                return (
                  <div key={row.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-soft">{row.label}</span>
                      <span className="tabular-nums text-ink-faint">
                        {value}/{row.max}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-3">
                      <div className="h-full rounded-full bg-ink/65" style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-4 text-[12px] leading-relaxed text-ink-faint">
              Scores are deterministic and use only your profile facts and this founder&rsquo;s public background.
            </p>
          </section>

          <section className="card p-5">
            <p className="eyebrow">Founder contact</p>
            {email.candidate ? (
              <>
                <div className="mt-3 flex items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-paper px-3 py-2.5 text-[13px] text-ink">{email.candidate}</code>
                  <button
                    type="button"
                    aria-label="Copy email candidate"
                    onClick={() => void copyEmail(email.candidate as string)}
                    className="btn btn-secondary h-10 w-10 shrink-0 px-0 py-0"
                  >
                    <Copy width={15} height={15} />
                  </button>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <span className="chip border-amber/25 bg-amber-soft text-amber">Pattern guess</span>
                  <span className="chip border-line bg-paper">MX valid</span>
                  <span className="chip border-line bg-paper">Not verified</span>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-ink-faint">{email.note}</p>
              </>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                No email candidate found for this founder yet.
                {email.note ? ` ${email.note}` : ' The company domain may not publish a mail server.'}
              </p>
            )}
            <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-ink-faint">
              Display only. Test sends go to your own saved email — never to this address.
            </p>
          </section>

          <section>
            {actionError ? (
              <div className="mb-3">
                <ErrorBanner message={actionError} />
              </div>
            ) : null}
            <button type="button" className="btn btn-primary w-full py-3 text-[15px]" onClick={() => void openOrCreateDraft()} disabled={opening}>
              {opening ? <Spinner /> : null}
              {opening ? 'Opening draft…' : hasDraft ? 'Open email draft' : `Draft email to ${founder.firstName}`}
              {!opening ? <ArrowRight width={16} height={16} /> : null}
            </button>
            <p className="mt-2.5 px-2 text-center text-xs leading-relaxed text-ink-faint">
              You&rsquo;ll review and edit before anything is sent. Only a test copy to yourself can be sent.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
