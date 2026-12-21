import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiRequestError, api, errorMessage } from '../lib/api';
import type { MetaResponse, Profile } from '../lib/types';

/** Render's free web service answers 502 while waking (and CORS-less 502/network failures look like status 0). */
const WAKE_RETRY_DELAYS_MS = [1000, 2000, 3000, 4000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000];

function isWakeError(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504);
}

interface AppContextValue {
  profile: Profile | null;
  setProfile: (profile: Profile | null) => void;
  meta: MetaResponse | null;
  loading: boolean;
  loadError: string | null;
  reload: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    setLoading(true);
    setLoadError(null);

    const load = async () => {
      let lastError: unknown;
      for (let attemptIndex = 0; attemptIndex <= WAKE_RETRY_DELAYS_MS.length; attemptIndex += 1) {
        try {
          const [profileResponse, metaResponse] = await Promise.all([api.getProfile(), api.getMeta()]);
          if (cancelled) return;
          setProfile(profileResponse.profile);
          setMeta(metaResponse);
          setLoading(false);
          return;
        } catch (error) {
          lastError = error;
          if (cancelled) return;
          if (!isWakeError(error) || attemptIndex === WAKE_RETRY_DELAYS_MS.length) break;
          await new Promise<void>((resolve) => {
            timer = window.setTimeout(resolve, WAKE_RETRY_DELAYS_MS[attemptIndex]);
          });
          if (cancelled) return;
        }
      }
      if (!cancelled) {
        setLoadError(errorMessage(lastError));
        setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  const value = useMemo(
    () => ({ profile, setProfile, meta, loading, loadError, reload }),
    [profile, meta, loading, loadError, reload],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
