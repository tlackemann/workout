import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ProfileSummary } from '../../core/profile.ts';
import { api, onProfileGone, setActiveProfile } from './api.ts';
import { BootError, BootLoading } from './BootScreens.tsx';
import { readStoredProfile, writeStoredProfile } from './profileStore.ts';
import { matchRoute, type Route } from './routes.ts';

/** No key press for this long (outside a workout) and the app asks who's training again. */
export const PROFILE_IDLE_MS = 10 * 60_000;

export interface ProfilesValue {
  readonly profiles: readonly ProfileSummary[];
  /** Whose data the app is showing. Null until somebody is chosen. */
  readonly active: ProfileSummary | null;
  /** The profile this device used last: pre-focused in the picker. */
  readonly lastUsedId: number | null;
  /** The picker is up because the app asked (on load, after idling), not because it was opened. */
  readonly asking: boolean;
  readonly select: (id: number) => void;
  /** Force the picker (no-op with fewer than two profiles). */
  readonly ask: () => void;
  readonly create: (name: string) => Promise<ProfileSummary>;
  readonly remove: (id: number) => Promise<void>;
  /** Refetch the list: another device may have added or removed a profile. */
  readonly reload: () => Promise<void>;
}

export interface ProfileStart {
  readonly activeId: number | null;
  readonly lastUsedId: number | null;
  readonly asking: boolean;
}

interface State extends ProfileStart {
  readonly profiles: readonly ProfileSummary[];
}

/**
 * Who the app starts as.
 * - One profile: that one, and never a picker.
 * - A reload in the middle of something (a workout, a summary): straight back in as before.
 * - Otherwise ask, with the last-used profile ready under the cursor.
 */
export function initialProfile(profiles: readonly ProfileSummary[], storedId: number | null, route: Route): ProfileStart {
  const only = profiles.length === 1 ? profiles[0] : undefined;
  if (only) return { activeId: only.id, lastUsedId: only.id, asking: false };
  const known = profiles.some((p) => p.id === storedId) ? storedId : null;
  if (known !== null && route.name !== 'home') return { activeId: known, lastUsedId: known, asking: false };
  return { activeId: null, lastUsedId: known, asking: profiles.length > 1 };
}

/** Fit the current choice to a fresh list: a profile that is gone can't stay active. */
export function reconcileProfiles(state: ProfileStart, profiles: readonly ProfileSummary[]): ProfileStart {
  const keep = (id: number | null) => (profiles.some((p) => p.id === id) ? id : null);
  const activeId = keep(state.activeId);
  const only = profiles.length === 1 ? profiles[0] : undefined;
  if (activeId === null && only) return { activeId: only.id, lastUsedId: only.id, asking: false };
  return { activeId, lastUsedId: keep(state.lastUsedId), asking: state.asking && profiles.length > 1 };
}

export const ProfilesContext = createContext<ProfilesValue | null>(null);

export function ProfilesProvider({ children }: { readonly children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<State | null>(null);
  const alive = useRef(true);

  /**
   * The API client and storage follow the choice before React renders it: a screen mounting
   * for the new profile must already be fetching as that profile.
   */
  const commit = useCallback((next: State) => {
    latest.current = next;
    setActiveProfile(next.activeId);
    writeStoredProfile(next.activeId ?? next.lastUsedId);
    if (alive.current) setState(next);
  }, []);

  const load = useCallback(async () => {
    try {
      const profiles = await api.profiles();
      const current = latest.current;
      const start = current
        ? reconcileProfiles(current, profiles)
        : initialProfile(profiles, readStoredProfile(), matchRoute(window.location.pathname));
      commit({ profiles, ...start });
      if (alive.current) setError(null);
    } catch (err) {
      // After the first load a failed refresh just keeps the list we have.
      if (!latest.current && alive.current) setError(err instanceof Error ? err.message : 'Could not load profiles');
    }
  }, [commit]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  // The server no longer knows the profile this device was using (deleted elsewhere).
  useEffect(
    () =>
      onProfileGone(() => {
        const current = latest.current;
        if (current) commit({ ...current, activeId: null, asking: current.profiles.length > 1 });
        void load();
      }),
    [commit, load],
  );

  const select = useCallback(
    (id: number) => {
      const current = latest.current;
      if (!current || !current.profiles.some((p) => p.id === id)) return;
      commit({ ...current, activeId: id, lastUsedId: id, asking: false });
    },
    [commit],
  );

  const ask = useCallback(() => {
    const current = latest.current;
    if (!current || current.profiles.length < 2 || current.asking) return;
    // A sheet left open on the screen underneath gives its history entry back as it unmounts
    // (useOverlayHistory), so asking is only a state change here.
    commit({ ...current, asking: true });
  }, [commit]);

  const create = useCallback(
    async (name: string) => {
      const before = latest.current;
      const created = await api.createProfile(name, before?.activeId ?? before?.lastUsedId ?? before?.profiles[0]?.id);
      const current = latest.current;
      if (current) commit({ ...current, profiles: [...current.profiles.filter((p) => p.id !== created.id), created] });
      return created;
    },
    [commit],
  );

  const remove = useCallback(
    async (id: number) => {
      await api.deleteProfile(id);
      const current = latest.current;
      if (!current) return;
      const profiles = current.profiles.filter((p) => p.id !== id);
      commit({ profiles, ...reconcileProfiles(current, profiles) });
    },
    [commit],
  );

  const value = useMemo<ProfilesValue | null>(
    () =>
      state && {
        profiles: state.profiles,
        active: state.profiles.find((p) => p.id === state.activeId) ?? null,
        lastUsedId: state.lastUsedId,
        asking: state.asking,
        select,
        ask,
        create,
        remove,
        reload: load,
      },
    [state, select, ask, create, remove, load],
  );

  if (!value) return error ? <BootError message={error} onRetry={() => void load()} /> : <BootLoading />;
  return <ProfilesContext.Provider value={value}>{children}</ProfilesContext.Provider>;
}

export function useProfiles(): ProfilesValue {
  const ctx = useContext(ProfilesContext);
  if (!ctx) throw new Error('useProfiles must be used inside <ProfilesProvider>');
  return ctx;
}
