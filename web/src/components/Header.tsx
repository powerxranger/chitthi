import { useState } from 'react';
import { cx } from '../lib/format';
import { href, lastReviewFounder, navigate, useRoute, type Route } from '../lib/router';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { DataMethodDialog } from './DataMethodDialog';
import { Info, Mail } from './icons';

type StepKey = 'background' | 'matches' | 'review' | 'outreach';

interface Step {
  key: StepKey;
  number: number;
  label: string;
  active: boolean;
  target: { kind: 'link'; value: string } | { kind: 'action' } | { kind: 'disabled' };
}

function activeStepFor(route: Route): StepKey {
  if (route.name === 'matches' || route.name === 'founder') return 'matches';
  if (route.name === 'review') return 'review';
  if (route.name === 'outreach') return 'outreach';
  return 'background';
}

export function Header() {
  const { profile, meta } = useApp();
  const toast = useToast();
  const route = useRoute();
  const [dialogOpen, setDialogOpen] = useState(false);
  const active = activeStepFor(route);
  const hasProfile = Boolean(profile);

  const steps: Step[] = [
    { key: 'background', number: 1, label: 'Background', active: active === 'background', target: { kind: 'link', value: href.background } },
    {
      key: 'matches',
      number: 2,
      label: 'Matches',
      active: active === 'matches',
      target: hasProfile ? { kind: 'link', value: href.matches } : { kind: 'disabled' },
    },
    { key: 'review', number: 3, label: 'Review', active: active === 'review', target: hasProfile ? { kind: 'action' } : { kind: 'disabled' } },
    {
      key: 'outreach',
      number: 4,
      label: 'Outreach',
      active: active === 'outreach',
      target: hasProfile ? { kind: 'link', value: href.outreach } : { kind: 'disabled' },
    },
  ];

  const openReview = () => {
    const last = lastReviewFounder();
    if (last) {
      navigate(href.review(last));
    } else {
      toast.push('Pick a founder from Matches to draft your first email.', 'info');
      navigate(href.matches);
    }
  };

  const home = hasProfile ? href.matches : href.background;

  const renderStep = (step: Step, compact: boolean) => {
    const base = cx(
      'inline-flex items-center gap-2 rounded-full px-2.5 py-1.5 text-sm font-medium transition',
      step.active ? 'text-ink' : 'text-ink-soft',
    );
    const inner = (
      <>
        <span
          className={cx(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition',
            step.active ? 'bg-ink text-paper-2' : step.target.kind === 'disabled' ? 'border border-line text-ink-faint' : 'border border-line-strong text-ink-soft',
          )}
        >
          {step.number}
        </span>
        <span>{step.label}</span>
      </>
    );
    if (step.target.kind === 'disabled') {
      return (
        <span className={cx(base, 'cursor-not-allowed opacity-55')} aria-disabled="true" title="Add your background first">
          {inner}
        </span>
      );
    }
    if (step.target.kind === 'action') {
      return (
        <button type="button" onClick={openReview} className={cx(base, 'hover:bg-ink/[0.05] hover:text-ink', step.active && 'bg-paper-2 shadow-sm')} aria-current={step.active ? 'step' : undefined}>
          {inner}
        </button>
      );
    }
    return (
      <a
        href={step.target.value}
        className={cx(base, 'hover:bg-ink/[0.05] hover:text-ink', step.active && 'bg-paper-2 shadow-sm')}
        aria-current={step.active ? 'step' : undefined}
        onClick={compact ? undefined : undefined}
      >
        {inner}
      </a>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-paper/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <a href={home} className="group flex items-center gap-2.5 rounded-lg" aria-label="Chitthi — home">
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-rust text-paper-2 shadow-[0_8px_18px_-10px_rgba(196,71,31,0.9)] transition group-hover:bg-rust-dark">
            <Mail width={16} height={16} />
          </span>
          <span className="font-display text-[23px] font-semibold leading-none tracking-tight text-ink">
            Chitthi<span className="text-rust">.</span>
          </span>
        </a>

        {hasProfile ? (
          <nav aria-label="Steps" className="hidden items-center gap-0.5 md:flex">
            {steps.map((step, index) => (
              <span key={step.key} className="flex items-center">
                {index > 0 ? <span aria-hidden="true" className="mx-1 h-px w-4 bg-line-strong" /> : null}
                {renderStep(step, false)}
              </span>
            ))}
          </nav>
        ) : (
          <p className="hidden text-[13px] text-ink-soft md:block">Cold emails for Indian startups — grounded in facts</p>
        )}

        <button type="button" onClick={() => setDialogOpen(true)} className="btn btn-ghost px-3 py-2 text-[13px]">
          <Info width={15} height={15} />
          <span className="hidden sm:inline">Data &amp; method</span>
          <span className="sm:hidden">Data</span>
        </button>
      </div>

      {hasProfile ? (
        <nav aria-label="Steps" className="border-t border-line/70 md:hidden">
          <div className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-3 py-2">
            {steps.map((step, index) => (
              <span key={step.key} className="flex shrink-0 items-center">
                {index > 0 ? <span aria-hidden="true" className="mx-0.5 h-px w-2.5 bg-line-strong" /> : null}
                {renderStep(step, true)}
              </span>
            ))}
          </div>
        </nav>
      ) : null}

      <DataMethodDialog open={dialogOpen} onClose={() => setDialogOpen(false)} meta={meta} />
    </header>
  );
}
