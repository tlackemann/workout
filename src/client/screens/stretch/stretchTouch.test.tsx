import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinishInput } from '../../app/api.ts';
import { NOW, stretchDto, stretchPlan } from '../../test/fixtures.ts';
import { renderAt } from '../../test/render.tsx';

/** The stretch player by touch: the same intents the remote's keys call (see stretch.test.tsx for those). */
const api = vi.hoisted(() => ({ stretch: vi.fn(), finishStretch: vi.fn() }));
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

const { StretchPlayer } = await import('./StretchPlayer.tsx');

const PLAN = stretchPlan('quick');
const phase = () => screen.getByTestId('stretch-player').getAttribute('data-phase');
const step = () => Number(screen.getByTestId('stretch-player').getAttribute('data-step'));
const text = (testId: string) => screen.getByTestId(testId).textContent;
const tap = (testId: string) => act(() => void fireEvent.click(screen.getByTestId(testId)));

async function mount() {
  api.stretch.mockResolvedValue(stretchDto({ status: 'active', startedAt: NOW, plan: PLAN }));
  renderAt('/stretch/st1/play', <StretchPlayer id="st1" />);
  await screen.findByTestId('stretch-player');
}

beforeEach(() => {
  window.localStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  cues.unlockAudio.mockClear();
  api.finishStretch.mockImplementation(async (_id: string, outcome: FinishInput) =>
    stretchDto({ status: outcome.endedEarly ? 'ended_early' : 'completed', plan: PLAN, completed: outcome.completed, skipped: outcome.skipped, startedAt: NOW, endedAt: NOW + 60_000 }),
  );
});

describe('StretchPlayer, by touch', () => {
  it('the big button starts the hold, then moves on, like OK', async () => {
    await mount();
    expect(phase()).toBe('setup');
    expect(text('touch-primary')).toBe('Start now');
    tap('touch-primary');
    expect(phase()).toBe('hold');
    expect(text('touch-primary')).toBe('Next');
    const before = step();
    tap('touch-primary');
    expect(step()).toBe(before + 1);
    expect(cues.unlockAudio).toHaveBeenCalled();
  });

  it('the menu button pauses; rows and the backdrop are tappable', async () => {
    await mount();
    tap('touch-menu');
    expect(screen.getByTestId('pause-menu')).toBeTruthy();
    tap('menu-resume');
    expect(screen.queryByTestId('pause-menu')).toBeNull();

    const left = text('timer-label');
    tap('touch-menu');
    tap('menu-add15');
    expect(text('timer-label')).not.toBe(left);

    tap('touch-menu');
    tap('pause-menu'); // backdrop
    expect(screen.queryByTestId('pause-menu')).toBeNull();
  });

  it('skips a stretch from the menu', async () => {
    await mount();
    const before = text('stretch-name');
    tap('touch-menu');
    tap('menu-skipStretch');
    expect(text('stretch-name')).not.toBe(before);
  });

  it('ends the session by taps, through the confirmation', async () => {
    await mount();
    tap('touch-primary');
    tap('touch-primary');
    tap('touch-menu');
    tap('menu-end');
    tap('confirm-cancel');
    expect(screen.getByTestId('pause-menu')).toBeTruthy();
    tap('menu-end');
    tap('confirm-end-yes');
    await waitFor(() => expect(api.finishStretch).toHaveBeenCalled());
    expect(api.finishStretch.mock.calls[0]?.[1]).toMatchObject({ endedEarly: true });
    await waitFor(() => expect(window.location.pathname).toBe('/stretch/st1/done'));
  });

  it('the error screen has a way home without a remote', async () => {
    api.stretch.mockRejectedValue(new Error('boom'));
    renderAt('/stretch/st1/play', <StretchPlayer id="st1" />);
    await screen.findByText('Couldn’t load this stretch session');
    tap('player-home');
    expect(window.location.pathname).toBe('/');
  });
});
