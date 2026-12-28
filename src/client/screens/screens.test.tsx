import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rating, Target } from '../../core/progression/types.ts';
import type { SessionSummary } from '../../core/summary.ts';
import { DEFAULT_SETTINGS } from '../../core/settings.ts';
import { activeDto, NO_STRETCH, NOW, profileSummary, sessionDto, statsDto } from '../test/fixtures.ts';
import { KEYS, renderAt } from '../test/render.tsx';

const api = vi.hoisted(() => ({
  home: vi.fn(),
  sessions: vi.fn(),
  session: vi.fn(),
  createSession: vi.fn(),
  reroll: vi.fn(),
  alternatives: vi.fn(),
  swapPlanned: vi.fn(),
  start: vi.fn(),
  summary: vi.fn(),
  rate: vi.fn(),
  saveSettings: vi.fn(),
  savePref: vi.fn(),
  stats: vi.fn(),
  deleteSession: vi.fn(),
  stretchList: vi.fn(),
}));

vi.mock('../app/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/api.ts')>();
  return { ...actual, api: { ...actual.api, ...api } };
});
vi.mock('../audio/cues.ts', () => ({ configureAudio: vi.fn(), resumeOnVisible: vi.fn(() => () => undefined) }));

const { Home } = await import('./Home.tsx');
const { Preview } = await import('./Preview.tsx');
const { Summary } = await import('./Summary.tsx');
const { History } = await import('./History.tsx');
const { Settings } = await import('./Settings.tsx');
const { Progress } = await import('./progress/Progress.tsx');

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.stretchList.mockResolvedValue([]);
});

describe('Home', () => {
  it('shows the three days and plans the chosen one', async () => {
    api.home.mockResolvedValue({ nextDay: 'pull', last: { day: 'push', endedAt: NOW }, active: null, stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([sessionDto({ status: 'completed', endedAt: NOW })]);
    api.createSession.mockResolvedValue(sessionDto({ id: 'new1', day: 'pull' }));
    renderAt('/', <Home />);
    await screen.findByTestId('home');
    expect(screen.getByTestId('day-pull').textContent).toContain('Next up');
    expect(screen.getByTestId('day-push').textContent).toContain('Bench Press');
    fireEvent.click(screen.getByTestId('day-pull'));
    await waitFor(() => expect(window.location.pathname).toBe('/preview/new1'));
    expect(api.createSession).toHaveBeenCalledWith('pull', 'standard');
  });

  it('offers to resume an active workout', async () => {
    api.home.mockResolvedValue({ nextDay: 'push', last: null, active: activeDto(), stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([]);
    renderAt('/', <Home />);
    fireEvent.click(await screen.findByTestId('resume'));
    expect(window.location.pathname).toBe('/play/s1');
  });

  it('reports planning failures', async () => {
    api.home.mockResolvedValue({ nextDay: 'push', last: null, active: null, stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([]);
    api.createSession.mockRejectedValue(new Error('Server is grumpy'));
    renderAt('/', <Home />);
    fireEvent.click(await screen.findByTestId('day-legs'));
    await screen.findByText('Server is grumpy');
  });

  it('navigates to history and settings', async () => {
    api.home.mockResolvedValue({ nextDay: 'push', last: null, active: null, stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([]);
    renderAt('/', <Home />);
    fireEvent.click(await screen.findByTestId('go-settings'));
    expect(window.location.pathname).toBe('/settings');
  });
});

describe('Home with profiles', () => {
  beforeEach(() => {
    api.home.mockResolvedValue({ nextDay: 'push', last: null, active: null, stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([]);
  });

  it('greets the profile in use and refreshes the profile list', async () => {
    const reload = vi.fn(async () => undefined);
    renderAt('/', <Home />, { profiles: { reload } });
    await screen.findByTestId('home');
    expect(screen.getByTestId('home-heading').textContent).toBe('What are we training, Tom?');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('puts the profile switch last in the link row and opens the picker', async () => {
    renderAt('/', <Home />, { profiles: { active: profileSummary({ id: 2, name: 'Sam' }) } });
    await screen.findByTestId('home');
    const links = Array.from(document.querySelectorAll('[data-testid^="go-"]')).map((el) => el.getAttribute('data-testid'));
    expect(links).toEqual(['go-history', 'go-progress', 'go-settings', 'go-profiles']);
    expect(screen.getByTestId('go-profiles').textContent).toBe('Sam · Switch');
    fireEvent.click(screen.getByTestId('go-profiles'));
    expect(window.location.pathname).toBe('/profiles');
  });

  it('ignores an OK still held from choosing a profile, then plans on a fresh press', async () => {
    api.createSession.mockResolvedValue(sessionDto({ id: 'new1' }));
    renderAt('/', <Home />);
    await waitFor(() => expect(screen.getByTestId('day-push').getAttribute('data-focused')).toBe('true'));
    await act(async () => KEYS.ok({ repeat: true }));
    expect(api.createSession).not.toHaveBeenCalled();
    await act(async () => KEYS.ok());
    await waitFor(() => expect(window.location.pathname).toBe('/preview/new1'));
    expect(api.createSession).toHaveBeenCalledTimes(1);
  });
});

describe('Preview', () => {
  it('lists the plan, rerolls lengths and starts', async () => {
    const planned = sessionDto();
    api.session.mockResolvedValue(planned);
    api.reroll.mockResolvedValue({ ...planned, length: 'long' });
    api.start.mockResolvedValue({ ...planned, status: 'active' });
    renderAt('/preview/s1', <Preview id="s1" />);
    await screen.findByTestId('preview');
    expect(screen.getByTestId('row-bench-press')).toBeTruthy();

    fireEvent.click(screen.getByTestId('length-long'));
    await waitFor(() => expect(api.reroll).toHaveBeenCalledWith('s1', 'long'));
    fireEvent.click(screen.getByTestId('reroll'));
    await waitFor(() => expect(api.reroll).toHaveBeenCalledWith('s1'));

    fireEvent.click(screen.getByTestId('start'));
    await waitFor(() => expect(window.location.pathname).toBe('/play/s1'));
  });

  it('swaps, favourites and bans through the row sheet', async () => {
    const planned = sessionDto();
    const second = planned.plan.items[1]!;
    const alt = { ...second, exerciseId: 'machine-shoulder-press' };
    api.session.mockResolvedValue(planned);
    api.alternatives.mockResolvedValue([alt]);
    api.swapPlanned.mockResolvedValue({ ...planned, plan: { ...planned.plan, items: planned.plan.items.map((i) => (i.position === second.position ? alt : i)) } });
    api.savePref.mockImplementation(async (_id: string, pref: unknown) => pref);
    renderAt('/preview/s1', <Preview id="s1" />);
    await screen.findByTestId('preview');

    fireEvent.click(screen.getByTestId(`row-${second.exerciseId}`));
    fireEvent.click(await screen.findByTestId('action-swap'));
    fireEvent.click(await screen.findByTestId('alt-machine-shoulder-press'));
    await screen.findByTestId('row-machine-shoulder-press');
    expect(api.swapPlanned).toHaveBeenCalledWith('s1', second.position, 'machine-shoulder-press');

    fireEvent.click(screen.getByTestId('row-machine-shoulder-press'));
    fireEvent.click(await screen.findByTestId('action-favorite'));
    await waitFor(() => expect(api.savePref).toHaveBeenCalledWith('machine-shoulder-press', { favorite: true, banned: false, startLoad: null }));

    fireEvent.click(screen.getByTestId('row-bench-press'));
    fireEvent.click(await screen.findByTestId('action-ban'));
    await waitFor(() => expect(api.savePref).toHaveBeenCalledWith('bench-press', { favorite: false, banned: true, startLoad: null }));

    fireEvent.click(screen.getByTestId('row-bench-press'));
    fireEvent.click(await screen.findByTestId('action-cancel'));
    await waitFor(() => expect(screen.queryByTestId('item-sheet')).toBeNull());
  });

  it('redirects a started session to the player', async () => {
    api.session.mockResolvedValue(activeDto());
    renderAt('/preview/s1', <Preview id="s1" />);
    await waitFor(() => expect(window.location.pathname).toBe('/play/s1'));
  });
});

describe('Summary', () => {
  const benchSet = (kind: 'warmup' | 'working', setIndex: number) =>
    ({ position: 0, setIndex, exerciseId: 'bench-press', kind, reps: 8, load: 135, targetReps: 8, targetLoad: 135, repMin: 5, repMax: 8, plannedSets: 4, loggedAt: NOW }) as const;
  const target = (overrides: Partial<Target> = {}): Target => ({
    load: 135,
    reps: [9, 9, 9, 9],
    reason: 'add_reps',
    promote: false,
    lastLoad: 135,
    goal: { load: 155, reps: 11 },
    ...overrides,
  });
  /** A finished workout of one exercise: bench press, 135 × 8. */
  const summaryOf = (rating: Rating | null, next: Target, sets = [benchSet('working', 1)]): SessionSummary => ({
    durationSec: 3000,
    volume: 9600,
    workingSets: 12,
    skippedSets: 0,
    exercises: [{ exerciseId: 'bench-press', position: 0, bestE1rm: 170, isPr: true, rating, next, sets }],
  });
  const HELD = target({ reps: [8, 8, 8, 8], reason: 'hold' });
  const EASED = target({ reps: [7, 7, 7, 7], reason: 'back' });
  const pill = () => screen.getByTestId('rating-bench-press');
  const nextLine = () => screen.getByTestId('next-bench-press').textContent;

  async function openSummary(summary: SessionSummary) {
    api.session.mockResolvedValue(sessionDto({ status: 'completed', endedAt: NOW, startedAt: NOW - 3_000_000 }));
    api.summary.mockResolvedValue(summary);
    renderAt('/summary/s1', <Summary id="s1" />);
    await screen.findByTestId('summary');
  }
  /** One remote key press. The navigation library handles keys from a queue, so wait for it to drain. */
  const press = (key: () => void) => act(async () => key());
  /** Move D-pad focus onto the bench press row (jsdom has no layout for ▲ to find it by). */
  async function focusRow() {
    // setFocus answers with a promise, so the act around it has to be awaited.
    await act(async () => {
      await setFocus('rate-0');
    });
    await waitFor(() => expect(screen.getByTestId('rate-bench-press').getAttribute('data-focused')).toBe('true'));
  }

  it('shows totals, PRs and next targets', async () => {
    await openSummary(summaryOf(null, target({ load: 140, reps: [5, 5, 5, 5], reason: 'progress', goal: null })));
    expect(screen.getByText('PR')).toBeTruthy();
    expect(screen.getByTestId('summary-list').textContent).toContain('Next: 4 × 5 @ 140 ↑');
    expect(screen.getByText('9,600 lb')).toBeTruthy();
    fireEvent.click(screen.getByTestId('summary-done'));
    expect(window.location.pathname).toBe('/');
  });

  it('says what the reps are building toward', async () => {
    await openSummary(summaryOf(null, target()));
    expect(nextLine()).toBe('Next: 4 × 9 @ 135155 after 4 × 11');
  });

  it('starts on Done with every exercise unrated, so OK still goes Home', async () => {
    await openSummary(summaryOf(null, target()));
    await waitFor(() => expect(screen.getByTestId('summary-done').getAttribute('data-focused')).toBe('true'));
    expect(pill().getAttribute('data-rating')).toBe('none');
    expect(pill().textContent).toBe('Good');
    await act(async () => KEYS.ok());
    expect(window.location.pathname).toBe('/');
    expect(api.rate).not.toHaveBeenCalled();
  });

  it('rates the focused exercise with ◀ ▶ and shows what that does to the next workout', async () => {
    await openSummary(summaryOf(null, target()));
    await focusRow();
    expect(screen.getByTestId('key-legend').textContent).toContain('Step back · Hold · Good');

    api.rate.mockResolvedValueOnce(summaryOf('hold', HELD));
    await press(KEYS.left);
    expect(api.rate).toHaveBeenLastCalledWith('s1', 0, 'hold');
    await waitFor(() => expect(nextLine()).toContain('Next: 4 × 8 @ 135 (hold)'));
    expect(pill().textContent).toBe('Hold');
    expect(pill().getAttribute('data-rating')).toBe('hold');

    api.rate.mockResolvedValueOnce(summaryOf('back', EASED));
    await press(KEYS.left);
    expect(api.rate).toHaveBeenLastCalledWith('s1', 0, 'back');
    await waitFor(() => expect(nextLine()).toContain('Next: 4 × 7 @ 135 (step back)'));
    expect(pill().textContent).toBe('Step back');

    // Step back is the end of the scale: another ◀ changes nothing, and the row keeps the focus.
    await press(KEYS.left);
    expect(api.rate).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('rate-bench-press').getAttribute('data-focused')).toBe('true');

    api.rate.mockResolvedValueOnce(summaryOf('hold', HELD));
    await press(KEYS.right);
    expect(api.rate).toHaveBeenLastCalledWith('s1', 0, 'hold');
    await waitFor(() => expect(pill().textContent).toBe('Hold'));
  });

  it('▶ on an unrated exercise says Good out loud, once', async () => {
    await openSummary(summaryOf(null, target()));
    await focusRow();
    api.rate.mockResolvedValueOnce(summaryOf('good', target()));
    await press(KEYS.right);
    expect(api.rate).toHaveBeenLastCalledWith('s1', 0, 'good');
    await waitFor(() => expect(pill().getAttribute('data-rating')).toBe('good'));
    await press(KEYS.right);
    expect(api.rate).toHaveBeenCalledTimes(1);
  });

  it('counts a second ◀ from the first, before the server has answered', async () => {
    await openSummary(summaryOf(null, target()));
    await focusRow();
    let answerFirst: (summary: SessionSummary) => void = () => undefined;
    api.rate.mockImplementationOnce(() => new Promise<SessionSummary>((resolve) => (answerFirst = resolve)));
    api.rate.mockResolvedValueOnce(summaryOf('back', EASED));
    await press(KEYS.left);
    expect(pill().textContent).toBe('Hold');
    await press(KEYS.left);
    expect(api.rate.mock.calls.map((call) => call[2])).toEqual(['hold', 'back']);
    await waitFor(() => expect(nextLine()).toContain('(step back)'));
    // The first answer arrives late: it must not put "Hold" back.
    await act(async () => answerFirst(summaryOf('hold', HELD)));
    expect(pill().textContent).toBe('Step back');
    expect(nextLine()).toContain('(step back)');
  });

  it('puts the rating back and says so when it could not be saved', async () => {
    await openSummary(summaryOf(null, target()));
    await focusRow();
    let fail: (error: Error) => void = () => undefined;
    api.rate.mockImplementationOnce(() => new Promise<SessionSummary>((_resolve, reject) => (fail = reject)));
    await press(KEYS.left);
    // Shown at once, while the save is still on its way.
    expect(pill().textContent).toBe('Hold');
    await act(async () => fail(new Error('Can’t reach the server. Check the network.')));
    expect((await screen.findByRole('alert')).textContent).toBe('Can’t reach the server. Check the network.');
    expect(pill().getAttribute('data-rating')).toBe('none');
    expect(nextLine()).toContain('Next: 4 × 9 @ 135');
  });

  it('offers no rating for an exercise that only got its warm-ups', async () => {
    await openSummary(summaryOf(null, target(), [benchSet('warmup', 0)]));
    expect(screen.queryByTestId('rating-bench-press')).toBeNull();
    expect(screen.queryByTestId('rate-bench-press')).toBeNull();
    expect(screen.getByTestId('summary-list').textContent).toContain('Bench Press');
  });
});

describe('History', () => {
  it('lists finished sessions and opens a summary', async () => {
    api.sessions.mockResolvedValue([sessionDto({ id: 'old1', status: 'ended_early', startedAt: NOW - 1_800_000, endedAt: NOW })]);
    renderAt('/history', <History />);
    await screen.findByTestId('history');
    expect(screen.getByText('Ended early')).toBeTruthy();
    fireEvent.click(screen.getByText('Push'));
    expect(window.location.pathname).toBe('/summary/old1');
  });

  it('has an empty state', async () => {
    api.sessions.mockResolvedValue([]);
    renderAt('/history', <History />);
    await screen.findByText('No finished workouts yet.');
  });

  it('deletes a workout only after confirming', async () => {
    api.sessions.mockResolvedValue([
      sessionDto({ id: 'a1', status: 'completed', endedAt: NOW }),
      sessionDto({ id: 'b2', day: 'legs', status: 'completed', endedAt: NOW - 86_400_000 }),
    ]);
    api.deleteSession.mockResolvedValue({ id: 'a1' });
    renderAt('/history', <History />);
    await screen.findByTestId('history');

    // Cancelling keeps it.
    fireEvent.click(screen.getByTestId('delete-a1'));
    expect((await screen.findByTestId('confirm-delete')).textContent).toContain('Push');
    fireEvent.click(screen.getByTestId('confirm-delete-cancel'));
    await waitFor(() => expect(screen.queryByTestId('confirm-delete')).toBeNull());
    expect(api.deleteSession).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('delete-a1'));
    fireEvent.click(await screen.findByTestId('confirm-delete-yes'));
    await waitFor(() => expect(screen.queryByTestId('session-a1')).toBeNull());
    expect(api.deleteSession).toHaveBeenCalledWith('a1');
    expect(screen.getByTestId('session-b2')).toBeTruthy();
    expect(screen.queryByTestId('confirm-delete')).toBeNull();
    expect(window.location.pathname).toBe('/history');
  });

  it('keeps the workout and explains when deleting fails', async () => {
    api.sessions.mockResolvedValue([sessionDto({ id: 'a1', status: 'completed', endedAt: NOW })]);
    api.deleteSession.mockRejectedValue(new Error('Only finished workouts can be deleted'));
    renderAt('/history', <History />);
    fireEvent.click(await screen.findByTestId('delete-a1'));
    fireEvent.click(await screen.findByTestId('confirm-delete-yes'));
    expect((await screen.findByRole('alert')).textContent).toBe('Only finished workouts can be deleted');
    expect(screen.getByTestId('session-a1')).toBeTruthy();
  });

  it('shows the empty state once the last workout is deleted', async () => {
    api.sessions.mockResolvedValue([sessionDto({ id: 'a1', status: 'completed', endedAt: NOW })]);
    api.deleteSession.mockResolvedValue({ id: 'a1' });
    renderAt('/history', <History />);
    fireEvent.click(await screen.findByTestId('delete-a1'));
    fireEvent.click(await screen.findByTestId('confirm-delete-yes'));
    await screen.findByText('No finished workouts yet.');
  });
});

describe('Progress', () => {
  it('opens from Home', async () => {
    api.home.mockResolvedValue({ nextDay: 'push', last: null, active: null, stretch: NO_STRETCH });
    api.sessions.mockResolvedValue([]);
    renderAt('/', <Home />);
    fireEvent.click(await screen.findByTestId('go-progress'));
    expect(window.location.pathname).toBe('/progress');
  });

  it('shows lift progress, follows the selected lift and marks retired exercises', async () => {
    api.stats.mockResolvedValue(statsDto());
    renderAt('/progress', <Progress tab="lifts" />);
    await screen.findByTestId('progress');
    expect(screen.getByTestId('lift-title').textContent).toBe('Bench Press');
    expect(screen.getByTestId('line-chart')).toBeTruthy();
    expect(screen.getAllByTestId('pr-mark').length).toBe(2); // 145 and 155 beat everything before them
    expect(screen.getByTestId('lift-leg-press').textContent).toContain('Retired');
    fireEvent.click(screen.getByTestId('lift-barbell-row'));
    expect(screen.getByTestId('lift-title').textContent).toBe('Bent-Over Row');
    expect(screen.getByText(/trend starts after the next one/)).toBeTruthy();
  });

  it('switches views in place without adding history entries', async () => {
    api.stats.mockResolvedValue(statsDto());
    renderAt('/progress', <Progress tab="lifts" />);
    await screen.findByTestId('progress');
    const depth = window.history.length;
    fireEvent.click(screen.getByTestId('tab-muscles'));
    expect(window.location.pathname).toBe('/progress/muscles');
    expect(window.history.length).toBe(depth);
  });

  it('renders the consistency, sessions and muscles views', async () => {
    api.stats.mockResolvedValue(statsDto());
    const { unmount } = renderAt('/progress/consistency', <Progress tab="consistency" />);
    await screen.findByTestId('weekly-chart');
    expect(screen.getByTestId('streak').textContent).toMatch(/week/);
    unmount();

    renderAt('/progress/sessions', <Progress tab="sessions" />);
    await screen.findByTestId('sessions-duration');
    expect(screen.getByTestId('sessions-volume')).toBeTruthy();
    expect(screen.getAllByText('Push').length).toBeGreaterThan(0);
  });

  it('notes retired exercises in muscle balance', async () => {
    api.stats.mockResolvedValue(statsDto());
    renderAt('/progress/muscles', <Progress tab="muscles" />);
    await screen.findByTestId('hbar-chart');
    expect(screen.getByTestId('muscles-unmapped').textContent).toContain('Leg Press');
  });

  it('has empty and error states', async () => {
    api.stats.mockResolvedValue({ ...statsDto(), workouts: 0 });
    const { unmount } = renderAt('/progress', <Progress tab="lifts" />);
    await screen.findByText('No finished workouts yet');
    unmount();

    api.stats.mockRejectedValue(new Error('Can’t reach the server.'));
    renderAt('/progress', <Progress tab="lifts" />);
    await screen.findByText('Can’t reach the server.');
    expect(screen.getByTestId('progress-retry')).toBeTruthy();
  });
});

describe('Settings', () => {
  it('toggles equipment and steps values, saving (debounced) to the server', async () => {
    api.saveSettings.mockImplementation(async (s: unknown) => s);
    renderAt('/settings', <Settings />);
    const dumbbells = screen.getByTestId('equip-dumbbells');
    expect(dumbbells.textContent).toContain('Off');
    fireEvent.click(dumbbells);
    expect(screen.getByTestId('equip-dumbbells').textContent).toContain('On');

    const lengthRow = screen.getByTestId('setting-length');
    fireEvent.click(lengthRow.querySelectorAll('[role="button"]')[1]!);
    expect(screen.getByTestId('setting-length').textContent).toContain('Long');

    fireEvent.click(screen.getByTestId('setting-sound'));
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalled(), { timeout: 2000 });
    const saved = api.saveSettings.mock.calls.at(-1)?.[0] as typeof DEFAULT_SETTINGS;
    expect(saved.equipment).toContain('dumbbells');
    expect(saved.defaultLength).toBe('long');
    expect(saved.audio.enabled).toBe(false);
  });

  it('separates this profile’s settings from the gym everyone shares', () => {
    renderAt('/settings', <Settings />);
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const personal = screen.getByTestId('settings-personal');
    const gym = screen.getByTestId('settings-gym');
    expect(personal.textContent).toContain('Tom’s settings');
    expect(gym.textContent).toContain('shared by every profile');
    for (const id of ['setting-length', 'setting-stretch-hold', 'setting-sound']) {
      expect(follows(personal, screen.getByTestId(id))).toBe(true);
      expect(follows(screen.getByTestId(id), gym)).toBe(true);
    }
    // The gym side: equipment, and the dumbbell step (it says which dumbbells exist).
    for (const id of ['equip-barbell', 'equip-foam_roller', 'setting-dumbbell-step']) expect(follows(gym, screen.getByTestId(id))).toBe(true);
    expect(follows(screen.getByText('Progression'), gym)).toBe(true);
    expect(follows(screen.getByText('Main lifts'), gym)).toBe(true);
    expect(follows(gym, screen.getByText('Bar & plates'))).toBe(true);
    expect(follows(gym, screen.getByText('MX 4800 stacks'))).toBe(true);
  });

  it('names whoever’s settings these are', () => {
    renderAt('/settings', <Settings />, { profiles: { active: profileSummary({ id: 2, name: 'Chris' }) } });
    expect(screen.getByTestId('settings-personal').textContent).toContain('Chris’ settings');
  });

  it('BACK-free: keyboard arrows on a focused stepper are handled by spatial nav (no crash)', () => {
    renderAt('/settings', <Settings />);
    act(() => KEYS.right());
    expect(screen.getByTestId('settings')).toBeTruthy();
  });
});
