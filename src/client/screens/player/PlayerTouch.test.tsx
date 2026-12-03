import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionState } from '../../../core/session/types.ts';
import { activeDto } from '../../test/fixtures.ts';
import { KEYS, renderAt } from '../../test/render.tsx';

/**
 * The phone drives the player with on-screen controls instead of the remote. They are in the DOM
 * here too (jsdom applies no CSS, so "phone only" doesn't hide them): every tap must do exactly
 * what its key does.
 */
const api = vi.hoisted(() => ({ session: vi.fn(), saveState: vi.fn(), alternatives: vi.fn() }));
vi.mock('../../app/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/api.ts')>();
  return { ...actual, api: { ...actual.api, ...api } };
});

const cues = vi.hoisted(() => ({
  unlockAudio: vi.fn(),
  scheduleCountdown: vi.fn(() => () => undefined),
  chime: vi.fn(),
  configureAudio: vi.fn(),
  resumeOnVisible: vi.fn(() => () => undefined),
}));
vi.mock('../../audio/cues.ts', () => cues);

const { Player } = await import('./Player.tsx');

const phase = () => screen.getByTestId('player').getAttribute('data-phase');
const text = (testId: string) => screen.getByTestId(testId).textContent;
const tap = (testId: string) => act(() => void fireEvent.click(screen.getAllByTestId(testId)[0]!));

async function mount(dto = activeDto()) {
  api.session.mockResolvedValue(dto);
  renderAt('/play/s1', <Player id="s1" />);
  await screen.findByTestId('player');
}

describe('Player, by touch', () => {
  beforeEach(() => {
    window.localStorage.clear();
    for (const fn of Object.values(api)) fn.mockReset();
    cues.unlockAudio.mockClear();
    api.saveState.mockImplementation(async (_id: string, state: SessionState) => activeDto({ ...state }));
  });
  afterEach(() => vi.clearAllMocks());

  it('the big button walks get-ready → work → rest → next set, like OK', async () => {
    await mount();
    expect(text('touch-primary')).toBe('Start now');
    tap('touch-primary');
    expect(phase()).toBe('work');
    expect(text('touch-primary')).toBe('Set done');
    tap('touch-primary');
    expect(phase()).toBe('rest');
    expect(text('touch-primary')).toBe('Start next set');
    tap('touch-primary');
    expect(phase()).toBe('work');
  });

  it('− / + step the weight exactly as ◀ ▶ do', async () => {
    await mount();
    tap('touch-primary');
    const start = text('load');
    act(() => KEYS.right());
    const heavierByKey = text('load');
    act(() => KEYS.left());
    expect(text('load')).toBe(start);

    tap('touch-load-more');
    expect(text('load')).toBe(heavierByKey);
    tap('touch-load-less');
    expect(text('load')).toBe(start);
    // The value itself is unchanged markup: the buttons add no text to it.
    expect(text('load')).toMatch(/^\d+(\.\d+)? lb$/);
  });

  it('while resting, − / + correct the logged reps and weight', async () => {
    await mount();
    tap('touch-primary');
    tap('touch-primary');
    const reps = Number(text('log-reps'));
    tap('touch-reps-less');
    expect(text('log-reps')).toBe(String(reps - 1));
    tap('touch-reps-more');
    tap('touch-reps-more');
    expect(text('log-reps')).toBe(String(reps + 1));

    const load = text('log-load');
    tap('touch-load-more');
    expect(text('log-load')).not.toBe(load);
    tap('touch-load-less');
    expect(text('log-load')).toBe(load);
  });

  it('the reps buttons do nothing outside a rest (there is nothing logged yet)', async () => {
    await mount();
    tap('touch-primary');
    expect(screen.queryByTestId('touch-reps-less')).toBeNull();
    expect(screen.queryByTestId('log-panel')).toBeNull();
  });

  it('a bodyweight exercise has no weight buttons', async () => {
    const dto = activeDto();
    const item = dto.plan.items[0]!;
    const bodyweight = { ...dto, plan: { ...dto.plan, items: [{ ...item, exerciseId: 'pushup' }, ...dto.plan.items.slice(1)] } };
    await mount({ ...bodyweight, state: { ...bodyweight.state!, plan: bodyweight.plan } });
    expect(screen.queryByTestId('touch-load-more')).toBeNull();
    expect(screen.getByTestId('touch-primary')).toBeTruthy();
  });

  it('the menu button pauses; rows are picked by tapping them', async () => {
    await mount();
    tap('touch-menu');
    expect(screen.getByTestId('pause-menu')).toBeTruthy();
    tap('menu-resume');
    expect(screen.queryByTestId('pause-menu')).toBeNull();

    tap('touch-primary');
    tap('touch-primary');
    const left = text('timer-label');
    tap('touch-menu');
    tap('menu-add30');
    expect(screen.queryByTestId('pause-menu')).toBeNull();
    expect(text('timer-label')).not.toBe(left);
  });

  it('tapping outside the menu resumes, like BACK', async () => {
    await mount();
    tap('touch-menu');
    tap('pause-menu'); // the dimmed backdrop
    expect(screen.queryByTestId('pause-menu')).toBeNull();
    expect(phase()).toBe('intro');
  });

  it('a tap inside the sheet (not on a row) leaves it open', async () => {
    await mount();
    tap('touch-menu');
    act(() => void fireEvent.click(screen.getByText('Paused')));
    expect(screen.getByTestId('pause-menu')).toBeTruthy();
  });

  it('ends early by taps, through the confirmation', async () => {
    await mount();
    tap('touch-primary');
    tap('touch-menu');
    tap('menu-end');
    expect(screen.getByTestId('confirm-end')).toBeTruthy();
    tap('confirm-cancel');
    expect(screen.getByTestId('pause-menu')).toBeTruthy();
    tap('menu-end');
    tap('confirm-end-yes');
    expect(screen.getByText('Workout complete')).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe('/summary/s1'));
    expect(api.saveState.mock.calls.at(-1)?.[1]).toMatchObject({ phase: 'done', endedEarly: true });
  });

  it('swaps by tapping an alternative, and "keep this exercise" goes back to the menu', async () => {
    const dto = activeDto();
    const current = dto.plan.items[0]!;
    api.alternatives.mockResolvedValue([{ ...current, exerciseId: 'machine-chest-press', sets: current.sets.filter((s) => s.kind === 'working') }]);
    await mount(dto);
    tap('touch-menu');
    tap('menu-swap');
    await screen.findByTestId('swap-machine-chest-press');
    tap('swap-back');
    expect(screen.getByTestId('pause-menu')).toBeTruthy();

    tap('menu-swap');
    await screen.findByTestId('swap-machine-chest-press');
    tap('swap-machine-chest-press');
    expect(text('exercise-name')).toBe('Machine Chest Press');
    expect(phase()).toBe('intro');
  });

  it('every tap is a gesture: it unlocks sound', async () => {
    await mount();
    tap('touch-primary');
    expect(cues.unlockAudio).toHaveBeenCalled();
  });

  it('a tap arms the Back guard, so a swipe back opens the menu instead of leaving', async () => {
    await mount();
    // Use up the two entries pushed on load (pause, resume)...
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.queryByTestId('pause-menu')).toBeNull();
    // ...a tap tops them up again.
    act(() => void window.dispatchEvent(new Event('pointerup')));
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.getByTestId('pause-menu')).toBeTruthy();
    expect(window.location.pathname).toBe('/play/s1');
  });

  it('the error screen has a way home without a remote', async () => {
    api.session.mockRejectedValue(new Error('boom'));
    renderAt('/play/s1', <Player id="s1" />);
    await screen.findByText('Couldn’t load this workout');
    tap('player-home');
    expect(window.location.pathname).toBe('/');
  });
});

describe('Player keeps the screen awake', () => {
  const release = vi.fn(async () => undefined);
  const request = vi.fn(async () => ({ release, addEventListener: vi.fn() }));

  beforeEach(() => {
    window.localStorage.clear();
    for (const fn of Object.values(api)) fn.mockReset();
    api.saveState.mockImplementation(async (_id: string, state: SessionState) => activeDto({ ...state }));
    request.mockClear();
    release.mockClear();
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('asks for the screen lock while a workout runs and gives it back on leaving', async () => {
    api.session.mockResolvedValue(activeDto());
    const view = renderAt('/play/s1', <Player id="s1" />);
    await screen.findByTestId('player');
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
    view.unmount();
    await waitFor(() => expect(release).toHaveBeenCalled());
  });

  it('does not ask before the workout has loaded', async () => {
    api.session.mockReturnValue(new Promise(() => undefined));
    renderAt('/play/s1', <Player id="s1" />);
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
  });
});
