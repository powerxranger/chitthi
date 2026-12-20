import { useCallback, useEffect, useRef, useState } from 'react';
import { BandBadge, EmptyState, ErrorBanner, Reasons, Spinner } from '../components/Feedback';
import { ArrowRight, MapPin } from '../components/icons';
import { Monogram } from '../components/Monogram';
import { api, errorMessage } from '../lib/api';
import { cx } from '../lib/format';
import { href } from '../lib/router';
import type { Band, MatchCounts, MatchDto } from '../lib/types';
import { useApp } from '../state/AppContext';

const PAGE_SIZE = 30;
const FALLBACK_SECTORS = [
  'AI & ML',
  'Fintech',
  'Health & Bio',
  'Edtech',
  'Developer Tools',
  'SaaS & B2B',
  'Consumer & Marketplace',
  'Climate & Energy',
  'Hardware & Deep Tech',
  'Logistics & Mobility',
  'PropTech & Real Estate',
];
const CITY_OPTIONS = ['Bengaluru', 'Delhi NCR', 'Mumbai', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata', 'Ahmedabad'];
const BANDS: Band[] = ['Strong', 'Good', 'Possible'];

interface Filters {
  sector: string;
  city: string;
  hiring: boolean;
  band: string;
}

const EMPTY_FILTERS: Filters = { sector: '', city: '', hiring: false, band: '' };

function MatchCard({ match, rank }: { match: MatchDto; rank: number }) {
  const { founder, startup } = match;
  return (
    <a
      href={href.founder(founder.id)}
      className="group block rounded-2xl border border-line bg-paper-2 p-4 shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-ink/25 hover:shadow-lift sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="w-6 shrink-0 pt-1 font-display text-[15px] font-semibold tabular-nums text-ink-faint">
            {String(rank).padStart(2, '0')}
          </span>
          <Monogram name={founder.name} seed={founder.id} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="font-display text-[21px] font-semibold leading-tight tracking-tight text-ink transition group-hover:text-rust-dark">
                {founder.name}
              </h2>
              <BandBadge band={match.band} />
            </div>
            <p className="mt-1 text-sm text-ink">
              {founder.role} <span className="text-ink-faint">at</span> <span className="font-semibold">{startup.name}</span>
            </p>
            <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-ink-soft">{startup.oneLiner}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-faint">
              {startup.city ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin width={12} height={12} /> {startup.city}
                </span>
              ) : null}
              {startup.batch ? <span>{startup.batch}</span> : null}
              {startup.teamSize !== null ? <span>Team of {startup.teamSize}</span> : null}
              {startup.isHiring ? <span className="font-semibold text-forest">Hiring</span> : null}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-4 border-t border-line pt-3 sm:w-[46%] sm:shrink-0 sm:flex-col sm:gap-2 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
          <div className="flex shrink-0 items-baseline gap-1.5 sm:w-full sm:justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Score</span>
            <span className="font-display text-[24px] font-semibold leading-none text-ink">{match.score}</span>
          </div>
          <div className="min-w-0 flex-1 sm:flex-none">
            <Reasons reasons={match.reasons} />
          </div>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-rust">
          View profile <ArrowRight width={14} height={14} />
        </span>
      </div>
    </a>
  );
}

function MatchSkeleton() {
  return (
    <div className="rounded-2xl border border-line bg-paper-2 p-5">
      <div className="flex items-start gap-3">
        <div className="skeleton h-11 w-11 rounded-[14px]" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-5 w-44" />
          <div className="skeleton h-3.5 w-64" />
          <div className="skeleton h-3 w-52" />
        </div>
      </div>
    </div>
  );
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  allLabel: string;
}) {
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 appearance-none rounded-full border border-line bg-paper-2 pl-4 pr-9 text-[13px] font-medium text-ink transition hover:border-ink/30 focus:border-rust focus:outline-none focus:ring-2 focus:ring-rust/20"
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width={14}
        height={14}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </div>
  );
}

export function MatchesPage() {
  const { profile, meta } = useApp();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [matches, setMatches] = useState<MatchDto[]>([]);
  const [counts, setCounts] = useState<MatchCounts | null>(null);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const sectorOptions = meta?.sectors ?? FALLBACK_SECTORS;
  const hasFilters = Boolean(filters.sector || filters.city || filters.hiring || filters.band);

  const load = useCallback(
    async (offset: number, append: boolean) => {
      const requestId = ++requestSeq.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }
      try {
        const response = await api.getMatches({
          limit: PAGE_SIZE,
          offset,
          sector: filters.sector || undefined,
          city: filters.city || undefined,
          hiring: filters.hiring || undefined,
          band: filters.band || undefined,
        });
        if (requestId !== requestSeq.current) return;
        setCounts(response.counts);
        setFilteredTotal(response.filteredTotal);
        setMatches((current) => (append ? [...current, ...response.matches] : response.matches));
        setError(null);
      } catch (err) {
        if (requestId !== requestSeq.current) return;
        setError(errorMessage(err));
        if (!append) setMatches([]);
      } finally {
        if (requestId === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [filters],
  );

  useEffect(() => {
    void load(0, false);
  }, [load]);

  if (!profile) return null;

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-10 sm:px-6 lg:px-8">
      <header className="animate-rise flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="eyebrow">Step 2 · Matches</p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-[-0.02em] text-ink sm:text-5xl">Founders ranked for you.</h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
            From {meta?.dataset.startups ?? 251} Indian startups and {meta?.dataset.founders ?? 488} founders. Every pick shows the
            evidence behind it — no invented connections.
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-paper-2/70 px-4 py-3 text-right sm:min-w-[230px]">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">Ranked for</p>
          <p className="mt-1 font-display text-lg font-semibold leading-tight text-ink">{profile.fullName}</p>
          {profile.headline ? <p className="mt-0.5 max-w-[240px] truncate text-xs text-ink-soft">{profile.headline}</p> : null}
          <a href={href.background} className="nav-link mt-1 inline-block text-xs">
            Edit background
          </a>
        </div>
      </header>

      {counts && !loading ? (
        <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-soft">
          <span className="font-medium text-ink">{counts.all} founders ranked</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" /> {counts.strong} strong
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-amber" /> {counts.good} good
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-ink-faint" /> {counts.possible} possible
          </span>
        </div>
      ) : null}

      <div className="mt-5 card flex flex-wrap items-center gap-2 p-3">
        <span className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Filter</span>
        <FilterSelect
          id="filter-sector"
          label="Filter by sector"
          value={filters.sector}
          onChange={(value) => setFilter('sector', value)}
          options={sectorOptions}
          allLabel="All sectors"
        />
        <FilterSelect
          id="filter-city"
          label="Filter by city"
          value={filters.city}
          onChange={(value) => setFilter('city', value)}
          options={CITY_OPTIONS}
          allLabel="All cities"
        />
        <div className="flex items-center gap-1.5" role="group" aria-label="Filter by match quality">
          <button
            type="button"
            aria-pressed={filters.band === ''}
            onClick={() => setFilter('band', '')}
            className={cx(
              'h-10 rounded-full border px-3.5 text-[13px] font-medium transition',
              filters.band === '' ? 'border-ink bg-ink text-paper-2' : 'border-line bg-paper-2 text-ink-soft hover:border-ink/30 hover:text-ink',
            )}
          >
            Any match
          </button>
          {BANDS.map((band) => (
            <button
              key={band}
              type="button"
              aria-pressed={filters.band === band}
              onClick={() => setFilter('band', filters.band === band ? '' : band)}
              className={cx(
                'h-10 rounded-full border px-3.5 text-[13px] font-medium transition',
                filters.band === band ? 'border-ink bg-ink text-paper-2' : 'border-line bg-paper-2 text-ink-soft hover:border-ink/30 hover:text-ink',
              )}
            >
              {band}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={filters.hiring}
          onClick={() => setFilter('hiring', !filters.hiring)}
          className={cx(
            'h-10 rounded-full border px-4 text-[13px] font-medium transition',
            filters.hiring ? 'border-forest bg-forest text-paper-2' : 'border-line bg-paper-2 text-ink-soft hover:border-ink/30 hover:text-ink',
          )}
        >
          Hiring now
        </button>
        {hasFilters ? (
          <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="ml-auto px-2 text-[13px] font-medium text-rust underline decoration-rust/40 underline-offset-4 hover:text-rust-dark">
            Clear filters
          </button>
        ) : null}
      </div>

      <div className="mt-5">
        {error ? (
          <ErrorBanner message={error} onRetry={() => void load(0, false)} />
        ) : loading ? (
          <div className="space-y-3" aria-busy="true" aria-live="polite">
            <p className="sr-only">Ranking founders…</p>
            <MatchSkeleton />
            <MatchSkeleton />
            <MatchSkeleton />
          </div>
        ) : filteredTotal === 0 ? (
          <EmptyState
            title="No founders match those filters."
            action={
              <button type="button" className="btn btn-secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
                Clear filters
              </button>
            }
          >
            Nothing in the pool fits this combination yet. Clear the filters to see all ranked founders.
          </EmptyState>
        ) : (
          <>
            <p className="mb-3 text-[13px] text-ink-faint" aria-live="polite">
              Showing {matches.length} of {filteredTotal} {hasFilters ? 'matching ' : ''}founders
            </p>
            <div className="space-y-3">
              {matches.map((match, index) => (
                <MatchCard key={match.founderId} match={match} rank={index + 1} />
              ))}
            </div>
            {matches.length < filteredTotal ? (
              <div className="mt-6 flex justify-center">
                <button type="button" className="btn btn-secondary px-6" onClick={() => void load(matches.length, true)} disabled={loadingMore}>
                  {loadingMore ? <Spinner /> : null}
                  {loadingMore ? 'Loading…' : `Show ${Math.min(PAGE_SIZE, filteredTotal - matches.length)} more founders`}
                </button>
              </div>
            ) : (
              <p className="mt-6 text-center text-[13px] text-ink-faint">You&rsquo;ve reached the end of the ranked list.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
