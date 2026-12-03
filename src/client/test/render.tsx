import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { AppDataProvider } from '../app/AppData.tsx';
import { ProfilesContext, type ProfilesValue } from '../app/Profiles.tsx';
import { RouterProvider } from '../app/router.tsx';
import { DEFAULT_SETTINGS, type Prefs, type Settings } from '../../core/settings.ts';
import { profileSummary } from './fixtures.ts';

const TOM = profileSummary();

/** A fixed profile context for screen tests: Tom is training, and nothing here talks to a server. */
export function profilesValue(overrides: Partial<ProfilesValue> = {}): ProfilesValue {
  return {
    profiles: [TOM],
    active: TOM,
    lastUsedId: TOM.id,
    asking: false,
    select: () => undefined,
    ask: () => undefined,
    create: async () => TOM,
    remove: async () => undefined,
    reload: async () => undefined,
    ...overrides,
  };
}

/** Render a screen inside the app's providers at a given URL. */
export function renderAt(
  path: string,
  ui: ReactElement,
  opts: { settings?: Settings; prefs?: Prefs; profiles?: Partial<ProfilesValue> } = {},
) {
  const profiles = profilesValue(opts.profiles);
  window.history.replaceState(null, '', path);
  return render(
    <RouterProvider>
      <ProfilesContext.Provider value={profiles}>
        <AppDataProvider profileId={profiles.active?.id ?? TOM.id} initial={{ settings: opts.settings ?? DEFAULT_SETTINGS, prefs: opts.prefs ?? {} }}>
          {ui}
        </AppDataProvider>
      </ProfilesContext.Provider>
    </RouterProvider>,
  );
}

export function key(k: string, keyCode: number, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'keyCode', { value: keyCode });
  window.dispatchEvent(event);
}

export const KEYS = {
  ok: (init: KeyboardEventInit = {}) => key('Enter', 13, init),
  back: () => key('Escape', 27),
  up: () => key('ArrowUp', 38),
  down: () => key('ArrowDown', 40),
  left: () => key('ArrowLeft', 37),
  right: () => key('ArrowRight', 39),
};
