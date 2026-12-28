import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { reduce } from '../../src/core/session/reducer.ts';
import type { SessionState } from '../../src/core/session/types.ts';

/**
 * Everything around a workout, by touch alone, at a phone viewport (the `phone` project).
 * Each test trains as a profile of its own, created and removed through the API, so it neither
 * depends on nor disturbs what the TV specs leave in the shared database.
 */
test.describe.configure({ mode: 'serial' });

const TOM = 1;
const MIN_TAP = 44;

let profile = 0;

const as = (id: number) => ({ 'x-profile-id': String(id) });

async function data<T>(response: { json(): Promise<unknown> }): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}

test.beforeEach(async ({ page, request }, testInfo) => {
  const created = await request.post('/api/profiles', { data: { name: `Phone ${testInfo.workerIndex}${testInfo.retry}` } });
  profile = (await data<{ id: number }>(created)).id;
  await page.addInitScript((id) => window.localStorage.setItem('gymtv:profile', String(id)), profile);
});

/** A profile left behind would open every later spec on the "Who's training?" picker. */
test.afterEach(async ({ request }) => {
  const profiles = await data<{ id: number }[]>(await request.get('/api/profiles'));
  for (const p of profiles.filter((p) => p.id !== TOM)) await request.delete(`/api/profiles/${p.id}`, { data: {} });
});

/** Plan, start and finish a quick workout through the API (every target logged as hit). */
async function finishWorkout(request: APIRequestContext, day: 'push' | 'pull' | 'legs'): Promise<string> {
  const planned = await data<{ id: string }>(await request.post('/api/sessions', { headers: as(profile), data: { day, length: 'quick' } }));
  const started = await data<{ state: SessionState }>(await request.post(`/api/sessions/${planned.id}/start`, { headers: as(profile), data: {} }));
  let state = started.state;
  let now = Date.now();
  while (state.phase !== 'done') {
    now += 1000;
    state = reduce(state, { type: 'OK', now });
  }
  await request.put(`/api/sessions/${planned.id}/state`, { headers: as(profile), data: { state } });
  return planned.id;
}

/** Nothing may be wider than the phone: a sideways scroll means a layout that didn't reflow. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectThumbSized(target: Locator, minWidth = 0): Promise<void> {
  const box = await target.boundingBox();
  expect(box, 'control is on screen').not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(MIN_TAP);
  expect(box!.width).toBeGreaterThanOrEqual(minWidth);
}

/** Open the app as this test's profile and go to a screen the way a thumb would: from Home. */
async function openFromHome(page: Page, link?: 'go-history' | 'go-progress' | 'go-settings' | 'go-profiles'): Promise<void> {
  await page.goto('/');
  // Two profiles exist (Tom and this test's): the app asks, with this device's last profile ready.
  await expect(page.getByTestId('profiles')).toBeVisible();
  await page.getByTestId(`profile-${profile}`).tap();
  await expect(page.getByTestId('home')).toBeVisible();
  if (link) await page.getByTestId(link).tap();
}

const inViewport = (page: Page, target: Locator) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight;
  });

test('plans a workout from Home and edits it in the bottom sheet @phone', async ({ page }) => {
  await openFromHome(page);
  await expect(page.getByTestId('home-heading')).toContainText('What are we training');
  await expect(page.getByTestId('key-legend')).toBeHidden();
  await expectNoSidewaysScroll(page);
  for (const id of ['day-push', 'day-pull', 'day-legs', 'stretch-band', 'go-history', 'go-progress', 'go-settings', 'go-profiles']) {
    await expectThumbSized(page.getByTestId(id), 120);
  }
  // The three days are stacked, one per row.
  const [push, pull] = await Promise.all(['day-push', 'day-pull'].map((id) => page.getByTestId(id).boundingBox()));
  expect(pull!.y).toBeGreaterThan(push!.y + push!.height - 1);

  await page.getByTestId('day-push').tap();
  await expect(page.getByTestId('preview')).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Start is the bar at the bottom edge, not the hidden TV button at the top.
  await expect(page.getByTestId('start')).toBeHidden();
  const start = page.getByTestId('phone-start');
  await expectThumbSized(start, 300);
  expect(await inViewport(page, start)).toBe(true);
  for (const id of ['length-quick', 'length-standard', 'length-long', 'reroll', 'back']) await expectThumbSized(page.getByTestId(id));

  await page.getByTestId('length-quick').tap();
  await expect(page.getByTestId('length-quick')).toHaveClass(/border-text/);

  // A row opens its options as a sheet from the bottom; a tap on the dimmed page closes it.
  const row = page.locator('[data-testid^="row-"]').first();
  await row.tap();
  const sheet = page.getByTestId('item-sheet');
  await expect(sheet).toBeVisible();
  await expectThumbSized(page.getByTestId('action-swap'), 300);
  const panel = await sheet.locator('> div').boundingBox();
  const viewport = page.viewportSize()!;
  expect(Math.round(panel!.y + panel!.height)).toBe(viewport.height);
  expect(Math.round(panel!.width)).toBe(viewport.width);
  await page.touchscreen.tap(viewport.width / 2, 30);
  await expect(sheet).toBeHidden();

  // Swap, then back out of the list with its own button.
  await row.tap();
  await page.getByTestId('action-swap').tap();
  await expect(page.getByTestId('swap-sheet')).toBeVisible();
  await expectThumbSized(page.getByTestId('swap-cancel'), 300);
  await page.getByTestId('swap-cancel').tap();
  await expect(page.getByTestId('swap-sheet')).toBeHidden();

  // The chevron stands in for the remote's BACK.
  await page.getByTestId('back').tap();
  await expect(page.getByTestId('home')).toBeVisible();
});

test('scrolls a long History and deletes a workout @phone', async ({ page, request }) => {
  const days = ['push', 'pull', 'legs'] as const;
  for (let i = 0; i < 9; i++) await finishWorkout(request, days[i % 3]!);

  await openFromHome(page, 'go-history');
  await expect(page.getByTestId('history')).toBeVisible();
  const rows = page.locator('[data-testid^="session-"]');
  await expect(rows).toHaveCount(9);
  await expectNoSidewaysScroll(page);

  // More rows than fit: the page itself scrolls (on the TV the list follows focus instead).
  expect(await inViewport(page, rows.last())).toBe(false);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => inViewport(page, rows.last())).toBe(true);

  const remove = page.locator('[data-testid^="delete-"]').last();
  await expectThumbSized(remove, MIN_TAP);
  await remove.tap();
  await expect(page.getByTestId('confirm-delete')).toBeVisible();
  await expectThumbSized(page.getByTestId('confirm-delete-cancel'), 120);
  await expectThumbSized(page.getByTestId('confirm-delete-yes'), 120);
  await page.getByTestId('confirm-delete-yes').tap();
  await expect(page.getByTestId('confirm-delete')).toBeHidden();
  await expect(rows).toHaveCount(8);

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByTestId('back').tap();
  await expect(page.getByTestId('home')).toBeVisible();
});

test('rates an exercise on the Summary with a tap, and the next target answers @phone', async ({ page, request }) => {
  const id = await finishWorkout(request, 'push');
  await openFromHome(page, 'go-history');
  await page.getByTestId(`session-${id}`).tap();
  await expect(page.getByTestId('summary')).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Three buttons under each exercise; nothing is pressed until you say so.
  const stepBack = page.locator('button[data-testid^="rate-"][data-testid$="-back"]').first();
  const exerciseId = (await stepBack.getAttribute('data-testid'))!.replace(/^rate-|-back$/g, '');
  const button = (rating: 'back' | 'hold' | 'good') => page.getByTestId(`rate-${exerciseId}-${rating}`);
  const next = page.getByTestId(`next-${exerciseId}`);
  for (const rating of ['back', 'hold', 'good'] as const) {
    await expect(button(rating)).toHaveAttribute('aria-pressed', 'false');
    await expectThumbSized(button(rating), 90);
  }
  const before = await next.textContent();

  await button('hold').tap();
  await expect(button('hold')).toHaveAttribute('aria-pressed', 'true');
  await expect(next).toContainText('(hold)');
  await button('back').tap();
  await expect(button('back')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('hold')).toHaveAttribute('aria-pressed', 'false');
  await expect(next).toContainText('(step back)');

  // Saved on the server: the exercise's history carries it, and a reload shows it again.
  const history = await data<{ rating: string | null }[]>(await request.get(`/api/exercises/${exerciseId}/history`, { headers: as(profile) }));
  expect(history[0]?.rating).toBe('back');
  await page.reload();
  await expect(page.getByTestId('profiles').or(page.getByTestId('summary'))).toBeVisible();
  if (await page.getByTestId('profiles').isVisible()) await page.getByTestId(`profile-${profile}`).tap();
  await expect(button('back')).toHaveAttribute('aria-pressed', 'true');

  // Good puts the usual progression back; Done is still one tap away.
  await button('good').tap();
  await expect(next).toHaveText(before!);
  await page.getByTestId('summary-done').tap();
  await expect(page.getByTestId('home')).toBeVisible();
});

test('changes settings with the on-screen steppers and toggles @phone', async ({ page, request }) => {
  await openFromHome(page, 'go-settings');
  await expect(page.getByTestId('settings')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expect(page.getByTestId('settings-personal')).toBeVisible();

  const hold = page.getByTestId('setting-stretch-hold');
  const [minus, plus] = [hold.locator('[role="button"]').first(), hold.locator('[role="button"]').last()];
  await expectThumbSized(plus, MIN_TAP);
  await expectThumbSized(minus, MIN_TAP);
  await expect(hold).toContainText('30 s');
  await plus.tap();
  await expect(hold).toContainText('45 s');

  const sound = page.getByTestId('setting-sound');
  await expectThumbSized(sound, 300);
  await expect(sound).toContainText('On');
  await sound.tap();
  await expect(sound).toContainText('Off');

  // A choice row stacks its label over a full-width control.
  const length = page.getByTestId('setting-length');
  await expect(length).toContainText('Standard');
  await length.locator('[role="button"]').last().tap();
  await expect(length).toContainText('Long');

  // The gym half is further down the same scrolling page; its machine rows sit one per line.
  const gym = page.getByTestId('settings-gym');
  await gym.scrollIntoViewIfNeeded();
  await expect(gym).toBeVisible();
  await expectNoSidewaysScroll(page);

  await expect
    .poll(async () => {
      const saved = await data<{ stretch: { holdSec: number }; audio: { enabled: boolean }; defaultLength: string }>(
        await request.get('/api/settings', { headers: as(profile) }),
      );
      return [saved.stretch.holdSec, saved.audio.enabled, saved.defaultLength];
    })
    .toEqual([45, false, 'long']);
});

test('reads Progress in one column, with charts drawn for the phone @phone', async ({ page, request }) => {
  for (const day of ['push', 'pull', 'push', 'pull'] as const) await finishWorkout(request, day);

  await openFromHome(page, 'go-progress');
  await expect(page.getByTestId('progress')).toBeVisible();
  const width = page.viewportSize()!.width;
  const fits = async (testId: string) => {
    const box = await page.getByTestId(testId).first().boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
  };

  // Lifts: the system picker replaces the TV's focus list, and the chart is as wide as the column.
  await expectNoSidewaysScroll(page);
  await expect(page.locator('[data-testid^="lift-"][role="button"]').first()).toBeHidden();
  const picker = page.getByTestId('lift-select');
  await expectThumbSized(picker, 300);
  // The two main push lifts were trained twice, so each has a trend to draw.
  for (const lift of ['Bench Press', 'Military Press']) {
    await picker.selectOption({ label: lift });
    await expect(page.getByRole('img', { name: `${lift} progress` })).toBeVisible();
    await fits('line-chart');
  }
  await expect(page.getByTestId('lift-detail')).toContainText('Sessions');

  for (const tab of ['consistency', 'sessions', 'muscles', 'lifts'] as const) await expectThumbSized(page.getByTestId(`tab-${tab}`));

  await page.getByTestId('tab-consistency').tap();
  await expect(page.getByTestId('weekly-chart')).toBeVisible();
  await expect(page.getByTestId('weekly-chart').locator('[data-week]')).toHaveCount(13);
  await expect(page.getByTestId('progress-consistency')).toContainText('Last 13 weeks');
  await fits('weekly-chart');
  await expectNoSidewaysScroll(page);

  await page.getByTestId('tab-sessions').tap();
  await expect(page.getByTestId('sessions-duration')).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.getByTestId('tab-muscles').tap();
  await expect(page.getByTestId('hbar-chart')).toBeVisible();
  await fits('hbar-chart');
  await expectNoSidewaysScroll(page);
});

test('adds and deletes a profile with the letter grid @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('profiles')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectThumbSized(page.getByTestId(`profile-${profile}`), 200);
  await expectThumbSized(page.getByTestId('add-profile'), 300);
  // Asked by the app, there is nothing to go back to yet.
  await expect(page.getByTestId('back')).toHaveCount(0);
  await page.getByTestId(`profile-${profile}`).tap();
  await expect(page.getByTestId('home')).toBeVisible();

  // Opened from Home, the picker can be left again.
  await page.getByTestId('go-profiles').tap();
  await expect(page.getByTestId('back')).toBeVisible();
  await expect(page.getByTestId(`profile-${profile}`)).toContainText('In use');

  await page.getByTestId('add-profile').tap();
  await expect(page.getByTestId('name-entry')).toBeVisible();
  for (const key of ['key-a', 'key-z', 'key-space', 'key-backspace', 'key-done']) await expectThumbSized(page.getByTestId(key), MIN_TAP);

  // Cancel, then do it for real.
  await page.getByTestId('name-cancel').tap();
  await expect(page.getByTestId('name-entry')).toBeHidden();
  await page.getByTestId('add-profile').tap();
  for (const key of ['key-z', 'key-o', 'key-e', 'key-x']) await page.getByTestId(key).tap();
  await page.getByTestId('key-backspace').tap();
  await expect(page.getByTestId('profile-name')).toHaveAttribute('data-value', 'Zoe');
  await page.getByTestId('key-done').tap();
  await expect(page.getByTestId('name-entry')).toBeHidden();

  const added = page.locator('[data-testid^="profile-"][role="button"]').filter({ hasText: /^Zoe/ });
  await expect(added).toContainText('No workouts yet');
  const id = Number((await added.getAttribute('data-testid'))!.replace('profile-', ''));

  const remove = page.getByTestId(`delete-profile-${id}`);
  await expectThumbSized(remove, MIN_TAP);
  await remove.tap();
  await expect(page.getByTestId('confirm-delete-profile')).toContainText('Delete Zoe?');
  // A tap on the dimmed page keeps the profile, like "Keep Zoe".
  await page.touchscreen.tap(page.viewportSize()!.width / 2, 30);
  await expect(page.getByTestId('confirm-delete-profile')).toBeHidden();
  await remove.tap();
  await page.getByTestId('confirm-delete-profile-yes').tap();
  await expect(page.getByTestId(`profile-${id}`)).toHaveCount(0);

  await page.getByTestId('back').tap();
  await expect(page.getByTestId('home')).toBeVisible();
});
