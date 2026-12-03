import { useCallback, useEffect, useRef } from 'react';

type Lock = { release(): Promise<void>; addEventListener(type: 'release', listener: () => void): void };
type WakeLockApi = { request(type: 'screen'): Promise<Lock> };

const api = (): WakeLockApi | null =>
  typeof navigator === 'undefined' ? null : ((navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock ?? null);

/**
 * Keep the screen on while `active` (a workout or stretch is running): a phone would otherwise
 * dim and lock in the middle of a rest. The browser drops the lock whenever the page is hidden,
 * so it is asked for again each time the page comes back, and whenever the returned function is
 * called (do that from a tap: some browsers only grant it during a gesture).
 *
 * Needs a secure context. Where the API is missing (the TV over plain HTTP, older browsers)
 * this does nothing; the TV is kept awake by its kiosk browser instead.
 */
export function useWakeLock(active: boolean): () => void {
  const lock = useRef<Lock | null>(null);
  const wanted = useRef(false);
  const asking = useRef(false);

  const acquire = useCallback(() => {
    const wakeLock = api();
    if (!wakeLock || !wanted.current || lock.current || asking.current || document.visibilityState !== 'visible') return;
    asking.current = true;
    wakeLock
      .request('screen')
      .then((granted) => {
        if (!wanted.current) {
          void granted.release().catch(() => undefined);
          return;
        }
        lock.current = granted;
        granted.addEventListener('release', () => {
          if (lock.current === granted) lock.current = null;
        });
      })
      // Refused (battery saver, no gesture yet): the next tap or return to the page asks again.
      .catch(() => undefined)
      .finally(() => {
        asking.current = false;
      });
  }, []);

  useEffect(() => {
    wanted.current = active;
    if (!active) return undefined;
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      wanted.current = false;
      document.removeEventListener('visibilitychange', acquire);
      const held = lock.current;
      lock.current = null;
      void held?.release().catch(() => undefined);
    };
  }, [active, acquire]);

  return acquire;
}
