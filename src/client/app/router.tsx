import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { matchRoute, type Route } from './routes.ts';

interface RouterValue {
  readonly route: Route;
  readonly navigate: (to: string, options?: { readonly replace?: boolean }) => void;
  readonly back: () => void;
}

const RouterContext = createContext<RouterValue | null>(null);

/**
 * How many screens deep into the app the current history entry is. Kept in the entry itself,
 * so it survives a reload and reads right again after Back. An entry the app didn't push
 * (the first one, or a sheet's) has none: depth 0.
 */
const depthNow = (): number => {
  const state = window.history.state as { readonly depth?: unknown } | null;
  return typeof state?.depth === 'number' ? state.depth : 0;
};

/**
 * Minimal History-API router. Every screen is a real URL so the TV's Back button
 * (delivered as a history pop, not a keydown) walks back through screens naturally.
 */
export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string, options?: { readonly replace?: boolean }) => {
    const depth = depthNow();
    if (options?.replace) window.history.replaceState({ depth }, '', to);
    else window.history.pushState({ depth: depth + 1 }, '', to);
    // On a phone the page scrolls: a new screen starts at its top, not where the last one was left.
    document.documentElement.scrollTop = 0;
    setPath(to);
  }, []);

  /**
   * Back one screen (the phone's back chevron). Only as far as the app itself navigated:
   * on a screen opened directly (a deep link, a reload) the entry before it is another site
   * or nothing at all, so there it goes Home instead.
   */
  const back = useCallback(() => {
    if (depthNow() > 0) window.history.back();
    else navigate('/', { replace: true });
  }, [navigate]);

  const value = useMemo(() => ({ route: matchRoute(path), navigate, back }), [path, navigate, back]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used inside <RouterProvider>');
  return ctx;
}
