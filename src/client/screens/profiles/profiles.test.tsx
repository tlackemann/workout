import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PROFILES, PROFILE_NAME_MAX } from '../../../core/profile.ts';
import { NOW, profileSummary } from '../../test/fixtures.ts';
import { KEYS, renderAt } from '../../test/render.tsx';

const mocks = vi.hoisted(() => ({
  api: { profiles: vi.fn(), createProfile: vi.fn(), deleteProfile: vi.fn() },
  setActiveProfile: vi.fn(),
}));
const { api } = mocks;

vi.mock('../../app/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/api.ts')>();
  return { ...actual, api: { ...actual.api, ...mocks.api }, setActiveProfile: mocks.setActiveProfile };
});

const { ProfilesProvider } = await import('../../app/Profiles.tsx');
const { RouterProvider } = await import('../../app/router.tsx');
const { ProfilesScreen } = await import('./ProfilesScreen.tsx');
const { lossText } = await import('./ConfirmDeleteProfile.tsx');

const TOM = profileSummary();
const SAM = profileSummary({ id: 2, name: 'Sam', workouts: 1, stretches: 0, lastTrainedAt: NOW });
const NEW = profileSummary({ id: 3, name: 'Ann', workouts: 0, stretches: 0, lastTrainedAt: null });

const focused = (testId: string) => screen.getByTestId(testId).getAttribute('data-focused');
const nameShown = () => screen.getByTestId('profile-name').getAttribute('data-value');
const type = (keys: string) => {
  for (const k of keys) fireEvent.click(screen.getByTestId(k === ' ' ? 'key-space' : `key-${k.toLowerCase()}`));
};
/**
 * One OK press, then let the navigation library settle: it handles a key synchronously only
 * when the previous one has finished, which real key presses (separate events) always have.
 */
const ok = (init: KeyboardEventInit = {}) => act(async () => KEYS.ok(init));
/** The TV's Back: a history pop. */
const tvBack = () => act(() => void window.dispatchEvent(new PopStateEvent('popstate')));

/** The picker with the real provider (so the list reacts to adds and deletes) over a mocked server. */
async function mount(opts: { path?: string; stored?: number | null; profiles?: readonly (typeof TOM)[] } = {}) {
  window.localStorage.clear();
  if (opts.stored !== null) window.localStorage.setItem('gymtv:profile', String(opts.stored ?? 1));
  window.history.replaceState(null, '', opts.path ?? '/profiles');
  api.profiles.mockResolvedValue(opts.profiles ?? [TOM, SAM]);
  render(
    <RouterProvider>
      <ProfilesProvider>
        <ProfilesScreen />
      </ProfilesProvider>
    </RouterProvider>,
  );
  await screen.findByTestId('profiles');
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  mocks.setActiveProfile.mockReset();
});

describe('ProfilesScreen', () => {
  it('lists everyone with what they have logged, focused on the profile in use', async () => {
    await mount();
    expect(screen.getByTestId('profile-1').textContent).toContain('Tom');
    expect(screen.getByTestId('profile-1').textContent).toContain('12 workouts');
    expect(screen.getByTestId('profile-1').textContent).toContain('In use');
    expect(screen.getByTestId('profile-2').textContent).toContain('1 workout ·');
    expect(screen.getByTestId('profile-2').textContent).not.toContain('In use');
    await waitFor(() => expect(focused('profile-1')).toBe('true'));
    expect(screen.getByTestId('key-legend').textContent).toContain('Stay as Tom');
  });

  it('says so when a profile hasn’t trained yet', async () => {
    await mount({ profiles: [TOM, NEW] });
    expect(screen.getByTestId('profile-3').textContent).toContain('No workouts yet');
  });

  it('OK chooses the focused profile and lands on Home; a held OK does nothing', async () => {
    await mount();
    act(() => void setFocus('profile-2'));
    await waitFor(() => expect(focused('profile-2')).toBe('true'));
    await ok({ repeat: true });
    expect(window.location.pathname).toBe('/profiles');

    await ok();
    expect(window.location.pathname).toBe('/');
    expect(mocks.setActiveProfile).toHaveBeenLastCalledWith(2);
    expect(window.localStorage.getItem('gymtv:profile')).toBe('2');
  });

  it('offers Delete for other profiles only, and never for the last one', async () => {
    await mount();
    expect(screen.queryByTestId('delete-profile-1')).toBeNull();
    expect(screen.getByTestId('delete-profile-2')).toBeTruthy();
  });

  it('has nothing to delete with a single profile', async () => {
    await mount({ profiles: [TOM] });
    expect(screen.queryByTestId('delete-profile-1')).toBeNull();
    expect(screen.getByTestId('key-legend').textContent).not.toContain('Delete');
  });

  it('lets any profile be deleted (but one) while nobody is in use, and has no way back', async () => {
    await mount({ path: '/', stored: null });
    expect(screen.getByTestId('delete-profile-1')).toBeTruthy();
    expect(screen.getByTestId('delete-profile-2')).toBeTruthy();
    expect(screen.getByTestId('key-legend').textContent).not.toContain('BACK');
  });

  it('deletes only after confirming: Keep is focused, Back closes, and the stakes are spelled out', async () => {
    api.deleteProfile.mockResolvedValue({ id: 2 });
    await mount();
    fireEvent.click(screen.getByTestId('delete-profile-2'));
    const sheet = await screen.findByTestId('confirm-delete-profile');
    expect(sheet.textContent).toContain('Delete Sam?');
    expect(sheet.textContent).toContain('1 workout,');
    expect(sheet.textContent).toContain('equipment settings are shared and stay');
    await waitFor(() => expect(focused('confirm-delete-profile-cancel')).toBe('true'));

    tvBack();
    expect(screen.queryByTestId('confirm-delete-profile')).toBeNull();
    await waitFor(() => expect(focused('delete-profile-2')).toBe('true'));
    expect(api.deleteProfile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('delete-profile-2'));
    fireEvent.click(await screen.findByTestId('confirm-delete-profile-yes'));
    await waitFor(() => expect(screen.queryByTestId('profile-2')).toBeNull());
    expect(api.deleteProfile).toHaveBeenCalledWith(2);
    expect(screen.queryByTestId('confirm-delete-profile')).toBeNull();
    await waitFor(() => expect(focused('profile-1')).toBe('true'));
    // Tom is the only profile now: nothing left to delete.
    expect(screen.queryByTestId('delete-profile-1')).toBeNull();
  });

  it('keeps the profile and explains when deleting fails', async () => {
    api.deleteProfile.mockRejectedValue(new Error('That is the last profile'));
    await mount();
    fireEvent.click(screen.getByTestId('delete-profile-2'));
    fireEvent.click(await screen.findByTestId('confirm-delete-profile-yes'));
    expect((await screen.findByRole('alert')).textContent).toBe('That is the last profile');
    expect(screen.getByTestId('profile-2')).toBeTruthy();
    fireEvent.click(screen.getByTestId('confirm-delete-profile-cancel'));
    expect(screen.queryByTestId('confirm-delete-profile')).toBeNull();
  });

  it('hides Add once the profile limit is reached', async () => {
    const six = Array.from({ length: MAX_PROFILES }, (_, i) => profileSummary({ id: i + 1, name: `P${i + 1}` }));
    await mount({ profiles: six });
    expect(screen.queryByTestId('add-profile')).toBeNull();
    expect(screen.getByText(/all 6 profiles/)).toBeTruthy();
  });
});

describe('adding a profile', () => {
  async function openEntry() {
    await mount();
    fireEvent.click(screen.getByTestId('add-profile'));
    await screen.findByTestId('name-entry');
    await waitFor(() => expect(focused('key-a')).toBe('true'));
  }

  it('types with OK on the focused key, ignoring the held press that opened the sheet', async () => {
    await openEntry();
    await ok({ repeat: true });
    await ok({ repeat: true });
    expect(nameShown()).toBe('');
    await ok();
    expect(nameShown()).toBe('A');
    await ok();
    expect(nameShown()).toBe('Aa');
  });

  it('builds a tidy name: capitals become Title Case, one space between words, ⌫ removes, the length is capped', async () => {
    await openEntry();
    type(' ');
    expect(nameShown()).toBe('');
    type('MARY  ANN');
    expect(nameShown()).toBe('Mary Ann');
    fireEvent.click(screen.getByTestId('key-backspace'));
    fireEvent.click(screen.getByTestId('key-backspace'));
    expect(nameShown()).toBe('Mary A');
    type('BCDEFGHIJKLMNOP');
    expect(nameShown()?.length).toBe(PROFILE_NAME_MAX);
  });

  it('creates the profile from the one in use, closes, and leaves the new row focused but not chosen', async () => {
    api.createProfile.mockResolvedValue(NEW);
    await openEntry();
    type('ANN');
    fireEvent.click(screen.getByTestId('key-done'));

    await screen.findByTestId('profile-3');
    expect(api.createProfile).toHaveBeenCalledWith('Ann', 1);
    expect(screen.queryByTestId('name-entry')).toBeNull();
    await waitFor(() => expect(focused('profile-3')).toBe('true'));
    expect(window.location.pathname).toBe('/profiles');
    expect(mocks.setActiveProfile).toHaveBeenLastCalledWith(1);
  });

  it('refuses an empty name and a name already taken, without calling the server', async () => {
    await openEntry();
    fireEvent.click(screen.getByTestId('key-done'));
    expect(screen.getByRole('alert').textContent).toBe('Enter a name');
    type('TOM');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByTestId('key-done'));
    expect(screen.getByRole('alert').textContent).toBe('There’s already a profile called Tom');
    expect(api.createProfile).not.toHaveBeenCalled();
  });

  it('shows the server’s reason when it refuses, and keeps what was typed', async () => {
    api.createProfile.mockRejectedValue(new Error('There are already 6 profiles'));
    await openEntry();
    type('ANN');
    fireEvent.click(screen.getByTestId('key-done'));
    expect((await screen.findByRole('alert')).textContent).toBe('There are already 6 profiles');
    expect(nameShown()).toBe('Ann');
    expect(screen.queryByTestId('profile-3')).toBeNull();
  });

  it('Back cancels and returns focus to Add', async () => {
    await openEntry();
    type('AN');
    tvBack();
    expect(screen.queryByTestId('name-entry')).toBeNull();
    await waitFor(() => expect(focused('add-profile')).toBe('true'));
    expect(api.createProfile).not.toHaveBeenCalled();
  });
});

describe('lossText', () => {
  it('counts what goes with the profile', () => {
    expect(lossText(profileSummary({ workouts: 12, stretches: 3 }))).toMatch(/^12 workouts and 3 stretch sessions, their progress/);
    expect(lossText(profileSummary({ workouts: 1, stretches: 1 }))).toMatch(/^1 workout and 1 stretch session,/);
    expect(lossText(profileSummary({ workouts: 0, stretches: 2 }))).toMatch(/^2 stretch sessions,/);
    expect(lossText(profileSummary({ workouts: 0, stretches: 0 }))).toMatch(/^Their history,/);
  });
});

describe('ProfilesScreen in a screen test wrapper', () => {
  it('renders from a fixed profile context too', () => {
    const select = vi.fn();
    renderAt('/profiles', <ProfilesScreen />, { profiles: { profiles: [TOM, SAM], select } });
    fireEvent.click(screen.getByTestId('profile-2'));
    expect(select).toHaveBeenCalledWith(2);
    expect(window.location.pathname).toBe('/');
  });
});
