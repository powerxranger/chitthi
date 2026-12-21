import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState, ErrorBanner, Spinner } from './components/Feedback';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Mail } from './components/icons';
import { href, navigate, useRoute } from './lib/router';
import { BackgroundPage } from './pages/BackgroundPage';
import { FounderPage } from './pages/FounderPage';
import { MatchesPage } from './pages/MatchesPage';
import { OutreachPage } from './pages/OutreachPage';
import { ReviewPage } from './pages/ReviewPage';
import { AppProvider, useApp } from './state/AppContext';
import { ToastProvider } from './state/ToastContext';

function Splash({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (error) return;
    const timer = window.setTimeout(() => setSlow(true), 2500);
    return () => window.clearTimeout(timer);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rust text-paper-2">
          <Mail width={17} height={17} />
        </span>
        <span className="font-display text-[28px] font-semibold leading-none tracking-tight text-ink">
          Chitthi<span className="text-rust">.</span>
        </span>
      </div>
      {error ? (
        <div className="mt-8 w-full max-w-md space-y-4">
          <ErrorBanner message={error} onRetry={onRetry} />
          <p className="text-sm leading-relaxed text-ink-soft">
            The free server sleeps when idle. A retry usually wakes it up.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-7 flex items-center gap-2 text-sm text-ink-soft" role="status" aria-live="polite">
            <Spinner className="h-4 w-4 text-rust" /> Opening your workspace…
          </div>
          {slow ? (
            <p className="mt-3 max-w-sm text-[13px] leading-relaxed text-ink-faint">
              Still waking up the free server — the first load can take up to a minute or two. Thanks for waiting.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function NotFoundPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-16 sm:px-6">
      <EmptyState
        title="That page doesn't exist."
        action={
          <a href={href.matches} className="btn btn-primary">
            Back to matches
          </a>
        }
      >
        Check the address, or head back to your matches and pick a founder.
      </EmptyState>
    </div>
  );
}

function Shell() {
  const { profile, loading, loadError, reload } = useApp();
  const route = useRoute();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  useEffect(() => {
    if (loading || loadError) return;
    if (!profile && route.name !== 'background') navigate(href.background);
  }, [loading, loadError, profile, route.name]);

  if (loading || loadError) return <Splash error={loadError} onRetry={reload} />;

  let page: ReactNode;
  if (!profile && route.name !== 'background') {
    page = <BackgroundPage />;
  } else {
    switch (route.name) {
      case 'background':
        page = <BackgroundPage />;
        break;
      case 'matches':
        page = <MatchesPage />;
        break;
      case 'founder':
        page = <FounderPage founderId={route.id} />;
        break;
      case 'review':
        page = <ReviewPage founderId={route.founderId} />;
        break;
      case 'outreach':
        page = <OutreachPage />;
        break;
      default:
        page = <NotFoundPage />;
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">{page}</main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </ToastProvider>
  );
}
