import { useEffect, useRef } from 'react';

const ACTIVITY = ['keydown', 'pointerdown'] as const;

/**
 * Call `onIdle` once nobody has pressed a key (or touched the screen) for `ms`.
 * Finished screens drift back Home; with several profiles the app asks who's training again.
 */
export function useIdleReturn(onIdle: () => void, ms: number, enabled = true): void {
  const latest = useRef(onIdle);
  latest.current = onIdle;
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = window.setTimeout(() => latest.current(), ms);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => latest.current(), ms);
    };
    for (const type of ACTIVITY) window.addEventListener(type, reset);
    return () => {
      window.clearTimeout(timer);
      for (const type of ACTIVITY) window.removeEventListener(type, reset);
    };
  }, [ms, enabled]);
}
