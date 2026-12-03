import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { indexLibrary, type Library } from '../../core/library/index.ts';
import { librarySchema } from '../../core/library/schema.ts';
import type { ExercisePref, Prefs, Settings } from '../../core/settings.ts';
import { indexStretches, stretchLibrarySchema, type StretchLibrary } from '../../core/stretch/schema.ts';
import { LIBRARY } from '../../data/library.ts';
import { STRETCHES } from '../../data/stretches.ts';
import { configureAudio } from '../audio/cues.ts';
import { api } from './api.ts';

interface AppDataValue {
  readonly library: Library;
  readonly stretches: StretchLibrary;
  readonly settings: Settings;
  readonly prefs: Prefs;
  readonly updateSettings: (next: Settings) => void;
  readonly updatePref: (exerciseId: string, pref: ExercisePref) => Promise<void>;
  readonly saveError: string | null;
}

const AppDataContext = createContext<AppDataValue | null>(null);
const library = indexLibrary(librarySchema.parse(LIBRARY));
const stretches = indexStretches(stretchLibrarySchema.parse(STRETCHES));
const SAVE_DEBOUNCE_MS = 400;

/**
 * One profile's settings and exercise prefs. Mount it with `key={profileId}`: switching profile
 * must start from that profile's data, never carry the previous one's state over.
 */
export function AppDataProvider(props: {
  /** Whose data this is. Deferred saves name it explicitly, whoever is active when they go out. */
  readonly profileId: number;
  readonly initial: { readonly settings: Settings; readonly prefs: Prefs };
  readonly children: ReactNode;
}) {
  const { profileId } = props;
  const [settings, setSettings] = useState(props.initial.settings);
  const [prefs, setPrefs] = useState(props.initial.prefs);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef(0);
  const pending = useRef<Settings | null>(null);
  const mounted = useRef(true);

  useEffect(() => configureAudio(settings.audio), [settings.audio]);

  /** Send the newest unsaved settings now, under this provider's profile. */
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    api
      .saveSettings(next, profileId)
      .then(() => {
        if (mounted.current) setSaveError(null);
      })
      .catch((err: unknown) => {
        if (mounted.current) setSaveError(err instanceof Error ? err.message : 'Could not save settings');
      });
  }, [profileId]);

  // Leaving (profile switch, picker) must not strand a change in the debounce timer.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      flush();
    };
  }, [flush]);

  /** Optimistic update; the server write is debounced so held steppers don't spam it. */
  const updateSettings = useCallback(
    (next: Settings) => {
      setSettings(next);
      pending.current = next;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SAVE_DEBOUNCE_MS);
    },
    [flush],
  );

  const updatePref = useCallback(async (exerciseId: string, pref: ExercisePref) => {
    const saved = await api.savePref(exerciseId, pref);
    setPrefs((current) => ({ ...current, [exerciseId]: saved }));
  }, []);

  const value = useMemo(
    () => ({ library, stretches, settings, prefs, updateSettings, updatePref, saveError }),
    [settings, prefs, updateSettings, updatePref, saveError],
  );
  return <AppDataContext.Provider value={value}>{props.children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside <AppDataProvider>');
  return ctx;
}
