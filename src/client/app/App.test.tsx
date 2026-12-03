import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../core/settings.ts';
import { NO_STRETCH, NOW, profileSummary, sessionDto } from '../test/fixtures.ts';
import { KEYS } from '../test/render.tsx';

const mocks = vi.hoisted(() => ({
  api: {
    profiles: vi.fn(),
    createProfile: vi.fn(),
    deleteProfile: vi.fn(),
    settings: vi.fn(),
    prefs: vi.fn(),
    home: vi.fn(),
    sessions: vi.fn(),
    session: vi.fn(),
    stretchList: vi.fn(),
    saveSettings: vi.fn(),
  },
  setActiveProfile: vi.fn(),
  gone: { handler: null as (() => void) | null },
}));
const { api } = mocks;

vi.mock('./api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api.ts')>();
  return {
    ...actual,
    api: { ...actual.api, ...mocks.api },
    setActiveProfile: mocks.setActiveProfile,
    onProfileGone: (handler: () => void) => {
      mocks.gone.handler = handler;
      return () => {
        mocks.gone.handler = null;
      };
    },
  };
});
vi.mock('../audio/cues.ts', () => ({
  configureAudio: vi.fn(),
  resumeOnVisible: vi.fn(() => () => undefined),
  unlockAudio: vi.fn(),
  scheduleCountdown: vi.fn(() => () => undefined),
  chime: vi.fn(),
}));

const { App } = await import('./App.tsx');
const { PROFILE_IDLE_MS } = await import('./Profiles.tsx');

const TOM = profileSummary();
const SAM = profileSummary({ id: 2, name: 'Sam', workouts: 3, stretches: 0 });

/** Which profile the API client was acting as each time a profile's settings were fetched. */
let fetchedAs: unknown[];
const actingAs = () => mocks.setActiveProfile.mock.calls.at(-1)?.[0];
const focused = (testId: string) => screen.getByTestId(testId).getAttribute('data-focused');

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  mocks.setActiveProfile.mockReset();
  mocks.gone.handler = null;
  fetchedAs = [];
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  api.profiles.mockResolvedValue([TOM]);
  api.settings.mockImplementation(async () => {
    fetchedAs.push(actingAs());
    return DEFAULT_SETTINGS;
  });
  api.prefs.mockResolvedValue({});
  api.home.mockResolvedValue({ nextDay: 'push', last: null, active: null, stretch: NO_STRETCH });
  api.sessions.mockResolvedValue([]);
  api.stretchList.mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

describe('App', () => {
  it('boots a single profile straight into Home, with no picker', async () => {
    render(<App />);
    await screen.findByTestId('home');
    expect(screen.queryByTestId('profiles')).toBeNull();
    expect(screen.getByTestId('home-heading').textContent).toBe('What are we training, Tom?');
    expect(fetchedAs).toEqual([1]);
    expect(window.localStorage.getItem('gymtv:profile')).toBe('1');
  });

  it('shows a retry screen when the server is unreachable', async () => {
    api.settings.mockRejectedValueOnce(new Error('offline'));
    render(<App />);
    fireEvent.click(await screen.findByTestId('retry'));
    await screen.findByTestId('home');
  });

  it('shows the same retry screen when the profile list can’t be loaded', async () => {
    api.profiles.mockRejectedValueOnce(new Error('offline'));
    render(<App />);
    await screen.findByText('offline');
    fireEvent.click(screen.getByTestId('retry'));
    await screen.findByTestId('home');
  });

  it('renders a not-found screen with a way home', async () => {
    window.history.replaceState(null, '', '/nowhere');
    render(<App />);
    fireEvent.click(await screen.findByText('Go home'));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
  });
});

describe('App with several profiles', () => {
  beforeEach(() => api.profiles.mockResolvedValue([TOM, SAM]));

  it('asks who’s training on load, with the last-used profile ready, before fetching anyone’s data', async () => {
    window.localStorage.setItem('gymtv:profile', '2');
    render(<App />);
    await screen.findByTestId('profiles');
    await waitFor(() => expect(focused('profile-2')).toBe('true'));
    expect(api.settings).not.toHaveBeenCalled();
    expect(actingAs()).toBeNull();

    act(() => KEYS.ok());
    await screen.findByTestId('home');
    expect(screen.getByTestId('home-heading').textContent).toBe('What are we training, Sam?');
    expect(fetchedAs).toEqual([2]);
    expect(window.location.pathname).toBe('/');
  });

  it('asks when nobody has used this device before', async () => {
    render(<App />);
    await screen.findByTestId('profiles');
    await waitFor(() => expect(focused('profile-1')).toBe('true'));
    fireEvent.click(screen.getByTestId('profile-1'));
    await screen.findByTestId('home');
    expect(window.localStorage.getItem('gymtv:profile')).toBe('1');
  });

  it('goes straight back in on a reload in the middle of something', async () => {
    window.localStorage.setItem('gymtv:profile', '2');
    window.history.replaceState(null, '', '/settings');
    render(<App />);
    await screen.findByTestId('settings');
    expect(screen.queryByTestId('profiles')).toBeNull();
    expect(fetchedAs).toEqual([2]);
  });

  it('asks on a deep link when it doesn’t know who was using the device', async () => {
    window.localStorage.setItem('gymtv:profile', '99');
    window.history.replaceState(null, '', '/settings');
    render(<App />);
    await screen.findByTestId('profiles');
    expect(window.localStorage.getItem('gymtv:profile')).toBeNull();
    fireEvent.click(screen.getByTestId('profile-1'));
    await screen.findByTestId('home');
  });

  it('switches from Home: the picker opens as a screen, Back keeps the profile, choosing reloads as the other one', async () => {
    window.localStorage.setItem('gymtv:profile', '1');
    window.history.replaceState(null, '', '/history');
    render(<App />);
    await screen.findByTestId('history');
    act(() => window.history.pushState(null, '', '/'));
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    fireEvent.click(await screen.findByTestId('go-profiles'));
    await screen.findByTestId('profiles');
    expect(window.location.pathname).toBe('/profiles');
    expect(screen.getByTestId('profile-1').textContent).toContain('In use');

    act(() => KEYS.back());
    await screen.findByTestId('home');
    expect(screen.getByTestId('home-heading').textContent).toContain('Tom');

    fireEvent.click(screen.getByTestId('go-profiles'));
    fireEvent.click(await screen.findByTestId('profile-2'));
    await waitFor(() => expect(screen.getByTestId('home-heading').textContent).toContain('Sam'));
    expect(fetchedAs).toEqual([1, 1, 2]);
    expect(window.location.pathname).toBe('/');
  });

  it('asks again after ten idle minutes, but not while keys are being pressed', async () => {
    window.localStorage.setItem('gymtv:profile', '1');
    window.history.replaceState(null, '', '/history');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await screen.findByTestId('history');

    await act(() => vi.advanceTimersByTimeAsync(PROFILE_IDLE_MS - 1000));
    act(() => KEYS.down());
    await act(() => vi.advanceTimersByTimeAsync(PROFILE_IDLE_MS - 1000));
    expect(screen.queryByTestId('profiles')).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId('profiles')).toBeTruthy();
    expect(window.location.pathname).toBe('/history');
    // Asked, not opened: Back has nowhere to go, and choosing lands on Home.
    act(() => KEYS.back());
    expect(screen.getByTestId('profiles')).toBeTruthy();
    fireEvent.click(screen.getByTestId('profile-1'));
    await screen.findByTestId('home');
    expect(window.location.pathname).toBe('/');
  });

  it('gives an open sheet its history entry back before asking', async () => {
    window.localStorage.setItem('gymtv:profile', '1');
    window.history.replaceState(null, '', '/history');
    api.sessions.mockResolvedValue([sessionDto({ status: 'completed', endedAt: NOW })]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    fireEvent.click(await screen.findByTestId('delete-s1'));
    await screen.findByTestId('confirm-delete');
    expect(window.history.state).toEqual({ overlay: true });

    const back = vi.spyOn(window.history, 'back');
    await act(() => vi.advanceTimersByTimeAsync(PROFILE_IDLE_MS + 1000));
    expect(screen.getByTestId('profiles')).toBeTruthy();
    expect(screen.queryByTestId('confirm-delete')).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(window.history.state).toBeNull());
    back.mockRestore();
  });

  it('Back closes a sheet on the picker it was asked with, and nothing more', async () => {
    render(<App />);
    await screen.findByTestId('profiles');
    fireEvent.click(screen.getByTestId('add-profile'));
    await screen.findByTestId('name-entry');

    act(() => KEYS.back());
    await waitFor(() => expect(screen.queryByTestId('name-entry')).toBeNull());
    expect(screen.getByTestId('profiles')).toBeTruthy();
    expect(window.location.pathname).toBe('/');

    const back = vi.spyOn(window.history, 'back');
    act(() => KEYS.back());
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it('never asks in the middle of a workout', async () => {
    window.localStorage.setItem('gymtv:profile', '1');
    window.history.replaceState(null, '', '/play/s1');
    api.session.mockRejectedValue(new Error('still loading'));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await screen.findByText('Couldn’t load this workout');
    await act(() => vi.advanceTimersByTimeAsync(PROFILE_IDLE_MS * 3));
    expect(screen.queryByTestId('profiles')).toBeNull();
  });

  it('never asks while there is only one profile', async () => {
    api.profiles.mockResolvedValue([TOM]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await screen.findByTestId('home');
    await act(() => vi.advanceTimersByTimeAsync(PROFILE_IDLE_MS * 3));
    expect(screen.queryByTestId('profiles')).toBeNull();
  });

  it('returns to the picker when the server says this device’s profile is gone', async () => {
    window.localStorage.setItem('gymtv:profile', '2');
    window.history.replaceState(null, '', '/settings');
    render(<App />);
    await screen.findByTestId('settings');

    api.profiles.mockResolvedValue([TOM, profileSummary({ id: 3, name: 'Ann' })]);
    act(() => mocks.gone.handler?.());
    await screen.findByTestId('profiles');
    await waitFor(() => expect(screen.queryByTestId('profile-2')).toBeNull());
    expect(actingAs()).toBeNull();
    expect(window.localStorage.getItem('gymtv:profile')).toBeNull();
  });

  it('falls back to the only profile left when the other one is deleted elsewhere', async () => {
    window.localStorage.setItem('gymtv:profile', '2');
    window.history.replaceState(null, '', '/settings');
    render(<App />);
    await screen.findByTestId('settings');

    api.profiles.mockResolvedValue([TOM]);
    act(() => mocks.gone.handler?.());
    await waitFor(() => expect(fetchedAs).toEqual([2, 1]));
    await screen.findByTestId('settings');
    expect(window.localStorage.getItem('gymtv:profile')).toBe('1');
  });
});
