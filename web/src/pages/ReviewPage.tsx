import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorBanner, PageLoading, Spinner } from '../components/Feedback';
import { ArrowLeft, Check, Info, Mail, Refresh, Sparkles } from '../components/icons';
import { Monogram } from '../components/Monogram';
import { ApiRequestError, api, errorMessage } from '../lib/api';
import { cx, toneLabel, truncate, wordCount } from '../lib/format';
import { href, rememberReview } from '../lib/router';
import type { DraftDto, GroundedFact, TestSendResponse, Tone } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';

const SOURCE_GROUPS: { label: string; source: GroundedFact['source'] }[] = [
  { label: 'Your profile', source: 'profile' },
  { label: "Founder's public background", source: 'founder' },
  { label: 'Startup', source: 'startup' },
];

interface DraftText {
  subject: string;
  body: string;
}

export function ReviewPage({ founderId }: { founderId: string }) {
  const { profile, meta } = useApp();
  const toast = useToast();

  const [draft, setDraft] = useState<DraftDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [savedText, setSavedText] = useState<DraftText>({ subject: '', body: '' });
  const [tone, setTone] = useState<Tone>('concise');
  const [generator, setGenerator] = useState('template');
  const [polishAvailable, setPolishAvailable] = useState(false);
  const [polishEnabled, setPolishEnabled] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [confirmRewrite, setConfirmRewrite] = useState<Tone | null>(null);

  const [recipient, setRecipient] = useState(profile?.email ?? '');
  const [recipientTouched, setRecipientTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<TestSendResponse | null>(null);

  const draftRef = useRef<DraftDto | null>(null);
  const latestRef = useRef<DraftText>({ subject: '', body: '' });
  const savedTextRef = useRef<DraftText>({ subject: '', body: '' });
  const variantRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  latestRef.current = { subject, body };

  const isDirty = Boolean(draft && (subject.trim() !== savedText.subject.trim() || body.trim() !== savedText.body.trim()));

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setDraft(null);
    draftRef.current = null;
    setSendResult(null);
    setSendError(null);
    setSaveError(null);
    setSaveState('idle');
    try {
      let loaded: DraftDto | null = null;
      let appliedPolish = false;
      try {
        const existing = await api.getDraft(founderId);
        loaded = existing.draft;
        appliedPolish = existing.draft.generator === 'deepseek';
      } catch (err) {
        if (!(err instanceof ApiRequestError) || err.status !== 404) throw err;
        const generated = await api.generateDraft({ founderId, tone: 'concise', variant: 0 });
        loaded = generated.draft;
        appliedPolish = generated.polish.applied;
        setPolishAvailable(generated.polish.available);
      }
      if (!loaded) throw new Error('No draft was returned. Please try again.');
      draftRef.current = loaded;
      setDraft(loaded);
      const text = { subject: loaded.subject, body: loaded.body };
      savedTextRef.current = text;
      setSavedText(text);
      setSubject(loaded.subject);
      setBody(loaded.body);
      setTone(loaded.tone);
      setGenerator(loaded.generator);
      setPolishAvailable(Boolean(meta?.features.aiPolish) || appliedPolish);
      variantRef.current = 0;
      setRecipient(profile?.email ?? '');
      setRecipientTouched(false);
      rememberReview(founderId);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [founderId, meta, profile?.email]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!recipientTouched) setRecipient(profile?.email ?? '');
  }, [profile?.email, recipientTouched]);

  const flushSave = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (inFlightRef.current) {
      try {
        await inFlightRef.current;
      } catch {
        /* the first request already reported its error */
      }
    }
    const currentDraft = draftRef.current;
    if (!currentDraft) return { ok: false, error: 'No draft is loaded.' };
    const snapshot = { subject: latestRef.current.subject.trim(), body: latestRef.current.body.trim() };
    const saved = { subject: savedTextRef.current.subject.trim(), body: savedTextRef.current.body.trim() };
    if (!snapshot.subject) {
      setSaveState('error');
      setSaveError('Add a subject before saving.');
      return { ok: false, error: 'Add a subject before saving.' };
    }
    if (/[\r\n]/.test(snapshot.subject)) {
      setSaveState('error');
      setSaveError('Subject must stay on one line.');
      return { ok: false, error: 'Subject must stay on one line.' };
    }
    if (!snapshot.body) {
      setSaveState('error');
      setSaveError('Add a message before saving.');
      return { ok: false, error: 'Add a message before saving.' };
    }
    if (snapshot.subject === saved.subject && snapshot.body === saved.body) return { ok: true };

    setSaveState('saving');
    setSaveError(null);
    let failure: string | null = null;
    const run = (async () => {
      try {
        const response = await api.patchDraft(currentDraft.id, snapshot);
        draftRef.current = response.draft;
        savedTextRef.current = { subject: response.draft.subject, body: response.draft.body };
        setDraft(response.draft);
        setSavedText(savedTextRef.current);
        setSaveState('saved');
        setSaveError(null);
      } catch (err) {
        failure = errorMessage(err);
        setSaveState('error');
        setSaveError(failure);
      }
    })();
    inFlightRef.current = run;
    await run;
    if (inFlightRef.current === run) inFlightRef.current = null;
    return failure ? { ok: false, error: failure } : { ok: true };
  }, []);

  // Debounced autosave while editing. A separate unmount cleanup flushes any pending edits.
  useEffect(() => {
    if (!draft || !isDirty) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushSave();
    }, 700);
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [subject, body, draft, isDirty, flushSave]);

  // Best-effort save of any pending edit when leaving the page (flushSave is a no-op when clean).
  useEffect(() => {
    return () => {
      void flushSave();
    };
  }, [flushSave]);

  const doRewrite = async (nextTone: Tone) => {
    setConfirmRewrite(null);
    setRewriting(true);
    setSendError(null);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      if (inFlightRef.current) await inFlightRef.current.catch(() => undefined);
      const variant = ++variantRef.current;
      const response = await api.generateDraft({
        founderId,
        tone: nextTone,
        variant,
        polish: polishAvailable ? polishEnabled : false,
      });
      const fresh = response.draft;
      draftRef.current = fresh;
      const text = { subject: fresh.subject, body: fresh.body };
      savedTextRef.current = text;
      setDraft(fresh);
      setSavedText(text);
      setSubject(fresh.subject);
      setBody(fresh.body);
      setTone(fresh.tone);
      setGenerator(fresh.generator);
      setPolishAvailable(response.polish.available);
      setSaveState('idle');
      setSaveError(null);
      toast.push(fresh.generator === 'deepseek' ? 'Reworded from the same facts — check it still sounds like you.' : 'Fresh draft ready — check it still sounds like you.', 'success');
    } catch (err) {
      toast.push(errorMessage(err), 'error');
    } finally {
      setRewriting(false);
    }
  };

  const requestRewrite = (nextTone?: Tone) => {
    if (!draft) return;
    const targetTone = nextTone ?? tone;
    const edited = draft.editedByUser || isDirty;
    if (edited) {
      setConfirmRewrite(targetTone);
      return;
    }
    void doRewrite(targetTone);
  };

  const handleSend = async () => {
    if (!draft) return;
    setSendError(null);
    if (!recipient.trim()) {
      setSendError('Enter the email address to send the test copy to.');
      return;
    }
    setSending(true);
    try {
      const saved = await flushSave();
      if (!saved.ok) {
        setSendError(saved.error ?? 'Save your edits before sending.');
        return;
      }
      const current = draftRef.current ?? draft;
      const response = await api.testSend(current.id, recipient);
      setSendResult(response);
      setSendError(null);
      toast.push(response.delivery === 'resend' ? 'Test copy sent to your inbox.' : 'Test send recorded (dry run).', response.delivery === 'resend' ? 'success' : 'info');
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  if (loading) return <PageLoading label="Writing your grounded draft…" />;

  if (loadError || !draft) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-12 sm:px-6">
        <ErrorBanner message={loadError ?? 'Could not load this draft.'} onRetry={() => void load()} />
        <a href={href.founder(founderId)} className="nav-link mt-5 inline-flex items-center gap-1.5">
          <ArrowLeft width={15} height={15} /> Back to founder profile
        </a>
      </div>
    );
  }

  const { founder, startup, grounded } = draft;
  const savedEmail = profile?.email?.trim() || null;
  const savedRecipientMatches = Boolean(savedEmail && recipient.trim().toLowerCase() === savedEmail.toLowerCase());
  const deliveryMode = meta?.features.emailDelivery ?? 'dry_run';

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a href={href.founder(founderId)} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft transition hover:text-ink">
          <ArrowLeft width={15} height={15} /> Back to {founder.name}
        </a>
        <a href={href.outreach} className="nav-link text-sm">
          Outreach tracker
        </a>
      </div>

      <header className="mt-6 animate-rise">
        <p className="eyebrow">Step 3 · Review &amp; send</p>
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-[-0.02em] text-ink sm:text-5xl">Review your note to {founder.firstName}.</h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
          Grounded in facts from your profile and {startup.name}&rsquo;s public background. Edit it until it sounds like you.
        </p>
      </header>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
        <main className="min-w-0 animate-rise">
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/50 px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <Monogram name={founder.name} seed={founder.id} size="sm" />
                <div className="min-w-0">
                  <p className="truncate font-semibold leading-tight text-ink">{founder.name}</p>
                  <p className="truncate text-xs text-ink-soft">
                    {founder.role} at {startup.name}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="chip border-line bg-paper-2">{toneLabel(tone)} tone</span>
                {generator === 'deepseek' && polishAvailable ? (
                  <span className="chip border-rust/20 bg-rust-soft text-rust-dark" title="Reworded by an LLM from the same facts, then checked against them.">
                    <Sparkles width={12} height={12} /> AI-polished
                  </span>
                ) : null}
                {draft.editedByUser ? <span className="chip border-line bg-paper-2">Edited by you</span> : null}
              </div>
            </div>

            <div className="space-y-5 px-5 py-6 sm:px-6">
              <div>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <label htmlFor="test-recipient" className="field-label mb-0">
                    Send test copy to
                  </label>
                  <span className="text-[12px] text-ink-faint">test copies only</span>
                </div>
                <input
                  id="test-recipient"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  className={cx('field-input', savedEmail && !savedRecipientMatches && 'field-input-invalid')}
                  value={recipient}
                  onChange={(event) => {
                    setRecipient(event.target.value);
                    setRecipientTouched(true);
                    setSendError(null);
                  }}
                  placeholder="you@example.com"
                  disabled={sending}
                  aria-describedby="test-recipient-hint"
                />
                <p id="test-recipient-hint" className="mt-1.5 text-[13px] leading-snug text-ink-faint">
                  {savedEmail
                    ? `Must match the email saved in your background (${savedEmail}). Founder addresses are never emailed.`
                    : 'Add your own email in your background before sending a test copy. Founder addresses are never emailed.'}
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <label htmlFor="draft-subject" className="field-label mb-0">
                    Subject
                  </label>
                  <span className="text-[12px] tabular-nums text-ink-faint">{subject.length} chars</span>
                </div>
                <input
                  id="draft-subject"
                  className="field-input font-medium"
                  value={subject}
                  onChange={(event) => {
                    setSubject(event.target.value.replace(/[\r\n]/g, ' '));
                    setSendResult(null);
                  }}
                  maxLength={160}
                  disabled={rewriting}
                  placeholder="Subject line"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <label htmlFor="draft-body" className="field-label mb-0">
                    Email
                  </label>
                  <span className="text-[12px] tabular-nums text-ink-faint">{wordCount(body)} words</span>
                </div>
                <textarea
                  id="draft-body"
                  rows={14}
                  className="field-input min-h-[320px] resize-y text-[15px] leading-relaxed"
                  value={body}
                  onChange={(event) => {
                    setBody(event.target.value);
                    setSendResult(null);
                  }}
                  disabled={rewriting}
                  placeholder="Your email…"
                />
              </div>

              {saveError ? (
                <ErrorBanner message={saveError} onRetry={() => void flushSave()} retryLabel="Retry save" />
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper/50 px-5 py-4 sm:px-6">
              <div className="min-h-[20px] text-[13px] text-ink-faint" aria-live="polite">
                {saveState === 'saving' ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Spinner className="h-3.5 w-3.5" /> Saving…
                  </span>
                ) : saveState === 'saved' && !isDirty ? (
                  <span className="inline-flex items-center gap-1.5 text-forest">
                    <Check width={13} height={13} /> Changes saved
                  </span>
                ) : saveState === 'error' ? (
                  <span className="text-danger">Couldn&rsquo;t save your latest edits</span>
                ) : isDirty ? (
                  <span>Unsaved changes…</span>
                ) : (
                  <span>Changes save automatically</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {polishAvailable ? (
                  <label className="mr-1 inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-ink-soft" title="Reword the draft with an LLM using only the same facts. Falls back to the template if anything fails.">
                    <input
                      type="checkbox"
                      checked={polishEnabled}
                      onChange={(event) => setPolishEnabled(event.target.checked)}
                      className="h-3.5 w-3.5 accent-[#c4471f]"
                      disabled={rewriting}
                    />
                    AI polish
                  </label>
                ) : null}
                <div className="inline-flex rounded-full border border-line bg-paper-2 p-0.5" role="group" aria-label="Tone">
                  {(['concise', 'warm'] as Tone[]).map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={tone === option}
                      onClick={() => {
                        if (tone !== option && !rewriting) requestRewrite(option);
                      }}
                      disabled={rewriting}
                      className={cx(
                        'rounded-full px-3 py-1.5 text-[13px] font-medium transition disabled:opacity-50',
                        tone === option ? 'bg-ink text-paper-2' : 'text-ink-soft hover:text-ink',
                      )}
                    >
                      {toneLabel(option)}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-secondary px-4 py-2 text-[13px]" onClick={() => requestRewrite()} disabled={rewriting || sending}>
                  {rewriting ? <Spinner /> : <Refresh width={14} height={14} />}
                  {rewriting ? 'Rewriting…' : 'Rewrite'}
                </button>
              </div>
            </div>
          </section>

          <section className="card mt-4 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rust-soft text-rust">
                <Mail width={18} height={18} />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-[24px] font-semibold leading-tight tracking-tight text-ink">Send a test copy to yourself</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  {founder.firstName} is never emailed. The only address Chitthi can send to is your own saved email —
                  {' '}that&rsquo;s the rule for this assignment, enforced on the server. Deliveries are capped at 10 test copies a day.
                </p>
              </div>
            </div>

            {!savedEmail ? (
              <div className="mt-4 rounded-2xl border border-amber/25 bg-amber-soft px-4 py-3 text-sm text-ink">
                <p className="font-medium">Add your own email to your background first.</p>
                <p className="mt-0.5 text-ink-soft">Everything else works without it — you just can&rsquo;t send yourself a test copy yet.</p>
                <a href={href.background} className="btn btn-secondary mt-3 px-4 py-2 text-[13px]">
                  Edit background
                </a>
              </div>
            ) : null}

            {sendError ? (
              <div className="mt-4">
                <ErrorBanner message={sendError} />
              </div>
            ) : null}

            {sendResult ? (
              <div
                role="status"
                className={cx(
                  'mt-4 rounded-2xl border px-4 py-4 text-sm',
                  sendResult.delivery === 'resend' ? 'border-forest/25 bg-forest-soft' : 'border-amber/25 bg-amber-soft',
                )}
              >
                <div className="flex items-start gap-3">
                  <span className={cx('mt-0.5 shrink-0', sendResult.delivery === 'resend' ? 'text-forest' : 'text-amber')}>
                    {sendResult.delivery === 'resend' ? <Check width={17} height={17} /> : <Info width={17} height={17} />}
                  </span>
                  <div>
                    <p className="font-semibold text-ink">{sendResult.delivery === 'resend' ? 'Test copy sent to your inbox' : 'Test send recorded (dry run)'}</p>
                    <p className="mt-1 leading-relaxed text-ink-soft">{sendResult.message}</p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                      <a href={href.outreach} className="font-semibold text-rust underline decoration-rust/40 underline-offset-4 hover:text-rust-dark">
                        View outreach tracker →
                      </a>
                      <span className="text-ink-faint">Logged as &ldquo;Test sent&rdquo;.</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13px] leading-relaxed text-ink-faint">
                {deliveryMode === 'resend'
                  ? 'Email delivery is on: a real test copy is delivered to your own address through a sandbox sender.'
                  : 'Dry-run mode here: your test send is recorded in the tracker, but no real email leaves the server.'}{' '}
                The founder is not contacted.
              </p>
              <button
                type="button"
                className="btn btn-primary shrink-0 px-6 py-3 text-[15px]"
                onClick={() => void handleSend()}
                disabled={sending || rewriting || !savedEmail || !recipient.trim()}
              >
                {sending ? <Spinner /> : <Mail width={16} height={16} />}
                {sending ? 'Sending test copy…' : sendResult ? 'Send another test copy' : 'Send test copy to myself'}
              </button>
            </div>
          </section>
        </main>

        <aside className="space-y-4 animate-rise">
          <section className="card p-5">
            <p className="eyebrow">Founder</p>
            <div className="mt-3 flex items-start gap-3">
              <Monogram name={founder.name} seed={founder.id} />
              <div className="min-w-0">
                <p className="font-display text-xl font-semibold leading-tight text-ink">{founder.name}</p>
                <p className="text-[13px] text-ink-soft">{founder.role}</p>
                <p className="mt-0.5 text-[13px] text-ink-soft">
                  {startup.name}
                  {startup.city ? ` · ${startup.city}` : ''}
                </p>
              </div>
            </div>
            <p className="mt-3 text-sm leading-snug text-ink-soft">{startup.oneLiner}</p>
            <a href={href.founder(founder.id)} className="nav-link mt-3 inline-block text-[13px]">
              View full profile →
            </a>
          </section>

          <section className="card p-5">
            <p className="eyebrow">Grounded in</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
              Every factual claim in the draft comes from these facts — nothing invented.
            </p>
            <div className="mt-4 space-y-4">
              {SOURCE_GROUPS.map((group) => {
                const facts = grounded.filter((fact) => fact.source === group.source);
                if (facts.length === 0) return null;
                return (
                  <div key={group.source}>
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{group.label}</h3>
                    <ul className="mt-2 space-y-1.5">
                      {facts.map((fact, index) => (
                        <li key={`${fact.id}-${index}`} className="flex gap-2 text-[13px] leading-snug text-ink-soft">
                          <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-rust" aria-hidden="true" />
                          <span className="min-w-0 break-words" title={fact.text}>
                            {truncate(fact.text, 240)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
            <p className="mt-4 border-t border-line pt-3 text-[12px] leading-relaxed text-ink-faint">
              Editing the text doesn&rsquo;t change the facts. Use Rewrite for a fresh version from the same evidence.
            </p>
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmRewrite !== null}
        title="Replace your edited draft?"
        description="Rewriting generates a fresh version from the same facts. Your current edits and subject line will be replaced."
        confirmLabel="Rewrite draft"
        cancelLabel="Keep my edits"
        busy={rewriting}
        onConfirm={() => {
          if (confirmRewrite) void doRewrite(confirmRewrite);
        }}
        onCancel={() => setConfirmRewrite(null)}
      />
    </div>
  );
}
