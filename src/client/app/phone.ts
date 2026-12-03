import { useSyncExternalStore } from 'react';

/**
 * Phone mode: narrow viewports, plus phones turned sideways. A TV can never match.
 * Layout is switched in CSS (`phone:` in styles/index.css, same query); this is for the few
 * things only script can do, like sizing a chart to the column it is in.
 */
export const PHONE_QUERY = '(max-width: 640px), (pointer: coarse) and (max-height: 500px)';

const media = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null;

export const isPhone = (): boolean => media()?.matches ?? false;

function subscribe(onChange: () => void): () => void {
  const query = media();
  if (!query) return () => undefined;
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True while the app is laid out for a phone (re-renders when the window crosses over, e.g. on rotation). */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
