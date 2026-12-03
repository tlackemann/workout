import { useEffect, useRef } from 'react';

/**
 * Gives an overlay (sheet, picker) its own history entry so the TV's Back button,
 * which arrives as a history pop, closes the overlay instead of leaving the screen.
 * Open overlays only in response to a key press (Chrome skips entries pushed without
 * user activation).
 */
export function useOverlayHistory(open: boolean, onBackClose: () => void): void {
  const pushed = useRef(false);
  const ignoreNextPop = useRef(false);
  const close = useRef(onBackClose);
  close.current = onBackClose;

  useEffect(() => {
    if (open && !pushed.current) {
      window.history.pushState({ overlay: true }, '', window.location.href);
      pushed.current = true;
    } else if (!open && pushed.current) {
      pushed.current = false;
      ignoreNextPop.current = true;
      window.history.back();
    }
  }, [open]);

  // Unmounted with the sheet still open (the screen under it went away, e.g. to the profile
  // picker): give the entry back so no dead Back press is left behind. Only while it is still
  // the current entry: a navigation that happened on top of it must not be undone.
  useEffect(
    () => () => {
      const current = window.history.state as { readonly overlay?: boolean } | null;
      if (!pushed.current || current?.overlay !== true) return;
      pushed.current = false;
      ignoreNextPop.current = true;
      window.history.back();
    },
    [],
  );

  useEffect(() => {
    const onPop = () => {
      if (ignoreNextPop.current) {
        ignoreNextPop.current = false;
        return;
      }
      if (pushed.current) {
        pushed.current = false;
        close.current();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
}
