import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_QUERY } from '../app/phone.ts';
import { NO_STRETCH, profileSummary, sessionDto, statsDto } from '../test/fixtures.ts';
import { renderAt } from '../test/render.tsx';

/**
 * The controls a phone gets that the TV doesn't. jsdom applies no CSS, so both sets are in the
 * DOM here; these tests check that the phone-only ones do what the remote does.
 */
const api = vi.hoisted(() => ({
  home: vi.fn(),
  sessions: vi.fn(),
  session: vi.fn(),
  alternatives: vi.fn(),
  start: vi.fn(),
  summary: vi.fn(),
  rate: vi.fn(),
  stats: vi.fn(),
  stretchList: vi.fn(),
  stretch: vi.fn(),
  startStretch: vi.fn(),
  saveSettings: vi.fn(),
}));

vi.mock('../app/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/api.ts')>();
  return { ...actual, api: { ...actual.api, ...api } };
});
vi.mock('../audio/cues.ts', () => ({ configureAudio: vi.fn(), resumeOnVisible: vi.fn(() => () => undefined) }));

const { Preview } = await import('./Preview.tsx');
const { Summary } = await import('./Summary.tsx');
const { History } = await import('./History.tsx');
const { Settings } = await import('./Settings.tsx');
const { Progress } = await import('./progress/Progress.tsx');
const { ProfilesScreen } = await import('./profiles/ProfilesScreen.tsx');
const { StretchPreview } = await import('./stretch/StretchPreview.tsx');
const { stretchDto } = await import('../test/fixtures.ts');

const phoneMode = () =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query === PHONE_QUERY, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.stretchList.mockResolvedValue([]);
});

afterEach(() => vi.unstubAllGlobals());

describe('Preview on a phone', () => {
  it('starts from the bar at the bottom', async () => {
    const planned = sessionDto();
    api.session.mockResolvedValue(planned);
    api.start.mockResolvedValue({ ...planned, status: 'active' });
    renderAt('/preview/s1', <Preview id="s1" />);
    await screen.findByTestId('preview');
    fireEvent.click(screen.getByTestId('phone-start'));
    await waitFor(() => expect(window.location.pathname).toBe('/play/s1'));
    expect(api.start).toHaveBeenCalledWith('s1');
  });

  it('won’t start a plan with nothing in it', async () => {
    const planned = sessionDto();
    api.session.mockResolvedValue({ ...planned, plan: { ...planned.plan, items: [] } });
    renderAt('/preview/s1', <Preview id="s1" />);
    await screen.findByTestId('preview');
    expect((screen.getByTestId('phone-start') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('phone-start').textContent).toBe('Nothing to do');
  });

  it('closes the exercise sheet with a tap outside it, and the swap list with its own button', async () => {
    const planned = sessionDto();
    api.session.mockResolvedValue(planned);
    api.alternatives.mockResolvedValue([]);
    renderAt('/preview/s1', <Preview id="s1" />);
    await screen.findByTestId('preview');
    const row = `row-${planned.plan.items[0]!.exerciseId}`;

    fireEvent.click(screen.getByTestId(row));
    fireEvent.click(await screen.findByTestId('item-sheet'));
    expect(screen.queryByTestId('item-sheet')).toBeNull();

    fireEvent.click(screen.getByTestId(row));
    fireEvent.click(await screen.findByTestId('action-swap'));
    await screen.findByTestId('swap-sheet');
    fireEvent.click(screen.getByTestId('swap-cancel'));
    expect(screen.queryByTestId('swap-sheet')).toBeNull();
  });

  it('keeps the sheet open for taps inside it', async () => {
    const planned = sessionDto();
    api.session.mockResolvedValue(planned);
    renderAt('/preview/s1', <Preview id="s1" />);
    await screen.findByTestId('preview');
    fireEvent.click(screen.getByTestId(`row-${planned.plan.items[0]!.exerciseId}`));
    const sheet = await screen.findByTestId('item-sheet');
    fireEvent.click(sheet.querySelector('h2')!);
    expect(screen.getByTestId('item-sheet')).toBeTruthy();
  });

  it('offers a way out when the plan can’t be loaded', async () => {
    api.session.mockRejectedValue(new Error('Session not found'));
    // Rendered straight at its URL (as after a reload): there is no screen behind it, so out means Home.
    renderAt('/preview/gone', <Preview id="gone" />);
    fireEvent.click(await screen.findByTestId('phone-back'));
    expect(window.location.pathname).toBe('/');
  });
});

describe('Stretch preview on a phone', () => {
  it('starts from the bar at the bottom', async () => {
    const planned = stretchDto();
    api.stretch.mockResolvedValue(planned);
    api.startStretch.mockResolvedValue({ ...planned, status: 'active' });
    renderAt(`/stretch/${planned.id}`, <StretchPreview id={planned.id} />);
    await screen.findByTestId('stretch-preview');
    fireEvent.click(screen.getByTestId('phone-stretch-start'));
    await waitFor(() => expect(window.location.pathname).toBe(`/stretch/${planned.id}/play`));
  });
});

describe('screens a phone has to be able to leave', () => {
  it('History, Settings and Progress carry the header’s back control', async () => {
    // Each is rendered straight at its URL here, so Back has no earlier screen and goes Home.
    // (Stepping back through screens the app opened is covered with the router, in hooks.test.tsx.)
    api.sessions.mockResolvedValue([sessionDto({ status: 'completed' })]);
    const history = renderAt('/history', <History />);
    fireEvent.click(await screen.findByTestId('back'));
    expect(window.location.pathname).toBe('/');
    history.unmount();

    const settings = renderAt('/settings', <Settings />);
    fireEvent.click(screen.getByTestId('back'));
    expect(window.location.pathname).toBe('/');
    settings.unmount();

    api.stats.mockResolvedValue(statsDto());
    renderAt('/progress', <Progress tab="lifts" />);
    fireEvent.click(await screen.findByTestId('back'));
    expect(window.location.pathname).toBe('/');
  });

  it('Summary rates an exercise with a tap on one of three buttons', async () => {
    const set = { position: 2, setIndex: 0, exerciseId: 'bench-press', kind: 'working', reps: 8, load: 135, targetReps: 8, targetLoad: 135, repMin: 5, repMax: 8, plannedSets: 4, loggedAt: 1 };
    const summaryOf = (rating: string | null, reps: number, reason: string) => ({
      durationSec: 3000,
      volume: 9600,
      workingSets: 4,
      skippedSets: 0,
      exercises: [{ exerciseId: 'bench-press', position: 2, bestE1rm: 170, isPr: false, rating, sets: [set], next: { load: 135, reps: [reps, reps, reps, reps], reason, promote: false, lastLoad: 135, goal: { load: 155, reps: 11 } } }],
    });
    api.session.mockResolvedValue(sessionDto({ status: 'completed', endedAt: 2, startedAt: 1 }));
    api.summary.mockResolvedValue(summaryOf(null, 9, 'add_reps'));
    api.rate.mockResolvedValue(summaryOf('back', 7, 'back'));
    renderAt('/summary/s1', <Summary id="s1" />);

    const buttons = ['back', 'hold', 'good'].map((rating) => `rate-bench-press-${rating}`);
    await screen.findByTestId(buttons[0]!);
    // Unrated: nothing is pressed yet.
    for (const id of buttons) expect(screen.getByTestId(id).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('rate-bench-press-back'));
    expect(api.rate).toHaveBeenCalledWith('s1', 2, 'back');
    await waitFor(() => expect(screen.getByTestId('next-bench-press').textContent).toContain('Next: 4 × 7 @ 135 (step back)'));
    expect(buttons.map((id) => screen.getByTestId(id).getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    // A tap on a rating is not a tap on Done.
    expect(window.location.pathname).toBe('/summary/s1');
  });

  it('Summary sends a failed load home', async () => {
    api.session.mockRejectedValue(new Error('Session not found'));
    api.summary.mockRejectedValue(new Error('Session not found'));
    renderAt('/summary/gone', <Summary id="gone" />);
    fireEvent.click(await screen.findByTestId('phone-back'));
    expect(window.location.pathname).toBe('/');
  });

  it('the picker only offers Back when there is a profile to go back to', async () => {
    const forced = renderAt('/', <ProfilesScreen />, { profiles: { asking: true } });
    expect(screen.queryByTestId('back')).toBeNull();
    forced.unmount();
    renderAt('/profiles', <ProfilesScreen />);
    expect(screen.getByTestId('back')).toBeTruthy();
  });

  it('name entry can be cancelled without a remote', async () => {
    renderAt('/profiles', <ProfilesScreen />, { profiles: { profiles: [profileSummary()] } });
    fireEvent.click(screen.getByTestId('add-profile'));
    await screen.findByTestId('name-entry');
    fireEvent.click(screen.getByTestId('name-cancel'));
    expect(screen.queryByTestId('name-entry')).toBeNull();
  });
});

describe('Settings on a phone', () => {
  it('names the station on its "max" row, which no longer sits beside the plate row', () => {
    renderAt('/settings', <Settings />);
    const rows = Array.from(screen.getByTestId('settings').querySelectorAll('[role="button"]')).map((el) => el.textContent ?? '');
    expect(rows.some((text) => text.startsWith('Chest press: plate'))).toBe(true);
    expect(rows.some((text) => text.startsWith('Chest press: max'))).toBe(true);
  });
});

describe('Progress on a phone', () => {
  it('picks the lift with the system picker', async () => {
    api.stats.mockResolvedValue(statsDto());
    renderAt('/progress', <Progress tab="lifts" />);
    await screen.findByTestId('progress');
    const select = screen.getByTestId('lift-select') as HTMLSelectElement;
    expect(select.value).toBe('bench-press');
    expect(Array.from(select.options).map((o) => o.textContent)).toContain('Bent-Over Row');
    fireEvent.change(select, { target: { value: 'barbell-row' } });
    expect(screen.getByTestId('lift-title').textContent).toBe('Bent-Over Row');
    // The TV's list and the picker stay in step.
    fireEvent.click(screen.getByTestId('lift-bench-press'));
    expect(select.value).toBe('bench-press');
  });

  it('shows the latest quarter of the calendar instead of half a year', async () => {
    api.stats.mockResolvedValue(statsDto());
    const tv = renderAt('/progress/consistency', <Progress tab="consistency" />);
    const full = (await screen.findByTestId('weekly-chart')).querySelectorAll('[data-week]').length;
    expect(screen.getByTestId('progress-consistency').textContent).toContain(`Last ${full} weeks`);
    tv.unmount();

    phoneMode();
    renderAt('/progress/consistency', <Progress tab="consistency" />);
    const chart = await screen.findByTestId('weekly-chart');
    expect(chart.querySelectorAll('[data-week]')).toHaveLength(13);
    expect(screen.getByTestId('progress-consistency').textContent).toContain('Last 13 weeks');
    expect(full).toBeGreaterThan(13);
  });
});

describe('Home', () => {
  it('still reaches every destination by tap', async () => {
    const { Home } = await import('./Home.tsx');
    api.home.mockResolvedValue({ nextDay: 'push', last: null, active: null, stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([]);
    renderAt('/', <Home />);
    await screen.findByTestId('home');
    for (const [link, path] of [['go-history', '/history'], ['go-progress', '/progress'], ['go-settings', '/settings'], ['go-profiles', '/profiles']] as const) {
      fireEvent.click(screen.getByTestId(link));
      expect(window.location.pathname).toBe(path);
    }
  });
});
