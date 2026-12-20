import { emailDeliveryLabel, formatDate } from '../lib/format';
import type { MetaResponse } from '../lib/types';
import { Modal } from './Modal';

export function DataMethodDialog({
  open,
  onClose,
  meta,
}: {
  open: boolean;
  onClose: () => void;
  meta: MetaResponse | null;
}) {
  const dataset = meta?.dataset;
  const maxAccelerator = Math.max(1, ...(dataset?.byAccelerator.map((item) => item.startups) ?? [1]));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Data & method"
      maxWidth="max-w-xl"
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      {dataset ? (
        <div className="space-y-6 text-sm leading-relaxed text-ink-soft">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Startups" value={String(dataset.startups)} />
            <Stat label="Founders" value={String(dataset.founders)} />
            <Stat label="Email candidates" value={String(dataset.foundersWithEmailCandidate)} />
            <Stat label="Data fetched" value={formatDate(dataset.latestFetch)} />
          </div>

          <section>
            <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-ink">Where the pool comes from</h3>
            <p>
              A curated snapshot of active, India-located startups from public directories: Y Combinator company pages, Blume
              Ventures&rsquo; portfolio and Antler India profiles. Each startup and founder links to its public source.
            </p>
            <ul className="mt-3 space-y-2">
              {dataset.byAccelerator.map((item) => (
                <li key={item.name} className="flex items-center gap-3">
                  <span className="w-36 shrink-0 text-[13px] text-ink">{item.name}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper-3">
                    <span className="block h-full rounded-full bg-rust" style={{ width: `${Math.max(4, Math.round((item.startups / maxAccelerator) * 100))}%` }} />
                  </span>
                  <span className="w-8 text-right text-[13px] font-semibold tabular-nums text-ink">{item.startups}</span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-ink">Founder emails</h3>
            <p>
              Email candidates are pattern guesses (like <code className="rounded bg-paper-3 px-1 py-0.5 text-[12px]">first@…</code>) built
              from a founder&rsquo;s public name and company domain, only where the domain publishes a mail server (MX) record. They
              are shown as <strong className="font-semibold text-ink">unverified</strong> and are never used as send-to addresses here.
              Checking a candidate needs a mailbox handshake (SMTP RCPT check) or a verification provider.
            </p>
          </section>

          <section>
            <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-ink">Sending policy in this demo</h3>
            <p>{meta.demoPolicy}</p>
            <dl className="mt-3 space-y-1.5 rounded-xl border border-line bg-paper px-4 py-3">
              <div className="flex justify-between gap-4">
                <dt>Test email delivery</dt>
                <dd className="text-right font-medium text-ink">{emailDeliveryLabel(meta.features.emailDelivery)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Wording</dt>
                <dd className="text-right font-medium text-ink">
                  {meta.features.aiPolish ? 'Template, with optional AI polish validated against facts' : 'Grounded template only (AI polish not configured)'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Outreach outcomes</dt>
                <dd className="text-right font-medium text-ink">Logged by you — not synced from a mailbox</dd>
              </div>
            </dl>
          </section>
        </div>
      ) : (
        <p className="text-sm text-ink-soft">Loading dataset details…</p>
      )}
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper px-3 py-3">
      <div className="font-display text-2xl font-semibold leading-none text-ink">{value}</div>
      <div className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">{label}</div>
    </div>
  );
}
