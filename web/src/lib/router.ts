import { useEffect, useState } from 'react';

export type Route =
  | { name: 'background' }
  | { name: 'matches' }
  | { name: 'founder'; id: string }
  | { name: 'review'; founderId: string }
  | { name: 'outreach' }
  | { name: 'notFound' };

export const href = {
  background: '#/background',
  matches: '#/matches',
  founder: (id: string) => `#/founder/${encodeURIComponent(id)}`,
  review: (founderId: string) => `#/review/${encodeURIComponent(founderId)}`,
  outreach: '#/outreach',
};

const LAST_REVIEW_KEY = 'chitthi_last_review';

export function rememberReview(founderId: string): void {
  try {
    window.localStorage.setItem(LAST_REVIEW_KEY, founderId);
  } catch {
    /* storage unavailable */
  }
}

export function lastReviewFounder(): string | null {
  try {
    return window.localStorage.getItem(LAST_REVIEW_KEY);
  } catch {
    return null;
  }
}

export function parseHash(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (!clean || clean === 'background') return { name: 'background' };
  const [segment, ...rest] = clean.split('/');
  let id = '';
  try {
    id = decodeURIComponent(rest.join('/'));
  } catch {
    id = rest.join('/');
  }
  if (segment === 'matches' && rest.length === 0) return { name: 'matches' };
  if (segment === 'outreach' && rest.length === 0) return { name: 'outreach' };
  if (segment === 'founder' && id) return { name: 'founder', id };
  if (segment === 'review' && id) return { name: 'review', founderId: id };
  return { name: 'notFound' };
}

export function navigate(to: string): void {
  if (window.location.hash === to) return;
  window.location.hash = to;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
