import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../../core/settings.ts';

const api = vi.hoisted(() => ({ saveSettings: vi.fn(), savePref: vi.fn() }));
vi.mock('./api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api.ts')>();
  return { ...actual, api: { ...actual.api, ...api } };
});
vi.mock('../audio/cues.ts', () => ({ configureAudio: vi.fn() }));

const { AppDataProvider, useAppData } = await import('./AppData.tsx');

function Probe() {
  const { settings, updateSettings, saveError } = useAppData();
  return (
    <div>
      <button data-testid="bump" onClick={() => updateSettings({ ...settings, changeoverSec: settings.changeoverSec + 15 })}>
        {settings.changeoverSec}
      </button>
      <span data-testid="save-error">{saveError ?? ''}</span>
    </div>
  );
}

const provider = (profileId: number) => (
  <AppDataProvider key={profileId} profileId={profileId} initial={{ settings: DEFAULT_SETTINGS, prefs: {} }}>
    <Probe />
  </AppDataProvider>
);

const saved = (call: number) => api.saveSettings.mock.calls[call] as [Settings, number];

describe('AppDataProvider settings saves', () => {
  beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
    api.saveSettings.mockImplementation(async (s: Settings) => s);
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('debounces a burst into one save, under the profile it belongs to', async () => {
    render(provider(1));
    fireEvent.click(screen.getByTestId('bump'));
    fireEvent.click(screen.getByTestId('bump'));
    expect(screen.getByTestId('bump').textContent).toBe('60');
    expect(api.saveSettings).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
    expect(saved(0)[0].changeoverSec).toBe(60);
    expect(saved(0)[1]).toBe(1);
  });

  it('sends a change still waiting in the debounce when the provider goes away', () => {
    const view = render(provider(1));
    fireEvent.click(screen.getByTestId('bump'));
    view.unmount();
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
    expect(saved(0)[0].changeoverSec).toBe(45);
    expect(saved(0)[1]).toBe(1);
  });

  it('never writes one profile’s change under the next profile', async () => {
    const view = render(provider(1));
    fireEvent.click(screen.getByTestId('bump'));
    view.rerender(provider(2));
    // The old profile's change went out as profile 1; the timer it left behind does nothing more.
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
    expect(saved(0)[1]).toBe(1);
    expect(screen.getByTestId('bump').textContent).toBe('30');

    fireEvent.click(screen.getByTestId('bump'));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(api.saveSettings).toHaveBeenCalledTimes(2);
    expect(saved(1)[1]).toBe(2);
  });

  it('saves nothing on unmount when nothing is waiting', async () => {
    const view = render(provider(1));
    fireEvent.click(screen.getByTestId('bump'));
    await act(() => vi.advanceTimersByTimeAsync(500));
    view.unmount();
    expect(api.saveSettings).toHaveBeenCalledTimes(1);
  });

  it('reports a failed save and clears it once a save works', async () => {
    vi.useRealTimers();
    api.saveSettings.mockRejectedValueOnce(new Error('Server is grumpy'));
    render(provider(1));
    fireEvent.click(screen.getByTestId('bump'));
    await waitFor(() => expect(screen.getByTestId('save-error').textContent).toBe('Server is grumpy'), { timeout: 2000 });
    fireEvent.click(screen.getByTestId('bump'));
    await waitFor(() => expect(screen.getByTestId('save-error').textContent).toBe(''), { timeout: 2000 });
  });
});
