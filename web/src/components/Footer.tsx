import { useApp } from '../state/AppContext';

export function Footer() {
  const { meta } = useApp();
  const dataset = meta?.dataset;
  return (
    <footer className="mt-20 border-t border-line/80">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-[13px] leading-relaxed text-ink-faint sm:flex-row sm:items-end sm:justify-between sm:px-6 lg:px-8">
        <div>
          <p className="font-display text-base font-semibold text-ink">Chitthi</p>
          <p>Find Indian startups worth joining. Write to the founder like a person.</p>
        </div>
        <div className="sm:text-right">
          {dataset ? (
            <p>
              {dataset.startups} startups · {dataset.founders} founders · Y Combinator, Blume Ventures &amp; Antler India
            </p>
          ) : null}
          <p>Test emails go only to your own saved address. Built for the Proofr assignment.</p>
        </div>
      </div>
    </footer>
  );
}
