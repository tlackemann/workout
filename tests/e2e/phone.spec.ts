import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * The app on a phone: a touch screen, no keys. Runs in the `phone` project only
 * (390×664, the visible area of an iPhone in Safari). Everything here is done by tapping.
 *
 * It trains as its own profile, so it neither depends on nor disturbs what the TV specs
 * leave in the shared database.
 */
test.describe.configure({ mode: 'serial' });

const HEADERS = { 'content-type': 'application/json' };
let profileId = 0;

async function createProfile(request: APIRequestContext): Promise<number> {
  const res = await request.post('/api/profiles', { headers: HEADERS, data: { name: 'Phone' } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { data: { id: number } }).data.id;
}

test.beforeEach(async ({ context, request }) => {
  profileId = await createProfile(request);
  await context.addInitScript((id) => window.localStorage.setItem('gymtv:profile', String(id)), profileId);
});

/** A second profile left behind would open every later spec on the "Who's training?" picker. */
test.afterEach(async ({ request }) => {
  const res = await request.get('/api/profiles');
  const { data } = (await res.json()) as { data: { id: number }[] };
  for (const profile of data.filter((p) => p.id !== 1)) await request.delete(`/api/profiles/${profile.id}`, { headers: HEADERS, data: {} });
});

const player = (page: Page) => page.getByTestId('player');
const tap = (page: Page, testId: string) => page.getByTestId(testId).first().tap();
const phase = (page: Page, name: string) => expect(player(page)).toHaveAttribute('data-phase', name);

/** Nothing may be wider than the screen, and a full-screen view must not scroll. */
async function fitsWidth(page: Page): Promise<void> {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(extra, 'horizontal overflow').toBeLessThanOrEqual(0);
}

async function fitsScreen(page: Page): Promise<void> {
  await fitsWidth(page);
  const extra = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(extra, 'vertical overflow').toBeLessThanOrEqual(0);
}

/** Big enough for a thumb (Apple's 44pt minimum). */
async function thumbSized(page: Page, testId: string): Promise<void> {
  const box = await page.getByTestId(testId).first().boundingBox();
  expect(box, `${testId} is visible`).not.toBeNull();
  expect(Math.min(box!.width, box!.height), `${testId} tap target`).toBeGreaterThanOrEqual(44);
}

/**
 * Open the app the way a phone does. With a second profile around it asks who's training first
 * (this profile is the one the phone used last, so it is the one offered).
 */
async function openHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('profiles')).toBeVisible();
  await tap(page, `profile-${profileId}`);
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('home-heading')).toHaveText('What are we training, Phone?');
}

/** Plan today's workout from Home and start it, by taps. */
async function startWorkout(page: Page): Promise<void> {
  await openHome(page);
  await tap(page, 'day-push');
  await expect(page.getByTestId('preview')).toBeVisible();
  await tap(page, 'length-quick');
  await tap(page, 'phone-start');
  await expect(player(page)).toBeVisible();
}

test('runs a workout with one thumb: sets, weight, reps, the pause menu, ending early @phone', async ({ page }) => {
  await page.clock.install();
  await startWorkout(page);

  // Get ready: the remote's hints are gone, the controls are on the screen and thumb-sized.
  await phase(page, 'intro');
  await expect(page.getByTestId('key-legend')).toBeHidden();
  await expect(page.getByTestId('touch-primary')).toHaveText('Start now');
  for (const id of ['touch-primary', 'touch-menu', 'touch-load-less', 'touch-load-more']) await thumbSized(page, id);
  await fitsScreen(page);

  // Start now, then put weight on the bar.
  await tap(page, 'touch-primary');
  await phase(page, 'work');
  await expect(page.getByTestId('touch-primary')).toHaveText('Set done');
  const load = page.getByTestId('load');
  const before = await load.textContent();
  await tap(page, 'touch-load-more');
  await expect(load).not.toHaveText(before!);
  const heavier = await load.textContent();
  await tap(page, 'touch-load-less');
  await expect(load).toHaveText(before!);
  await tap(page, 'touch-load-more');
  await expect(load).toHaveText(heavier!);
  await fitsScreen(page);

  // Set done: resting. The photo steps aside for the log; one rep short, corrected with −.
  await tap(page, 'touch-primary');
  await phase(page, 'rest');
  await expect(page.getByTestId('touch-primary')).toHaveText('Start next set');
  await expect(page.getByTestId('log-load')).toHaveText(heavier!);
  const reps = Number(await page.getByTestId('log-reps').textContent());
  await thumbSized(page, 'touch-reps-less');
  await tap(page, 'touch-reps-less');
  await expect(page.getByTestId('log-reps')).toHaveText(String(reps - 1));
  await fitsScreen(page);

  // The menu button pauses. +30 s is a tap on its row; a tap outside the sheet resumes.
  await tap(page, 'touch-menu');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await thumbSized(page, 'menu-add30');
  await tap(page, 'menu-add30');
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await tap(page, 'touch-menu');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await page.touchscreen.tap(195, 60);
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await phase(page, 'rest');

  // Rest runs out on its own and the next set starts, as on the TV.
  for (let i = 0; i < 40 && (await player(page).getAttribute('data-phase')) === 'rest'; i++) {
    await page.clock.fastForward(5_000);
    await page.waitForTimeout(30);
  }
  await phase(page, 'work');

  // Swap sheet: opens from the menu, and "keep this exercise" backs out of it.
  await tap(page, 'touch-menu');
  await tap(page, 'menu-swap');
  await expect(page.getByTestId('swap-picker')).toBeVisible();
  await expect(page.getByTestId('swap-back')).toBeVisible();
  await tap(page, 'swap-back');
  await expect(page.getByTestId('pause-menu')).toBeVisible();

  // End early: asks first, and the answer is a tap.
  await tap(page, 'menu-end');
  await expect(page.getByTestId('confirm-end')).toBeVisible();
  await tap(page, 'confirm-cancel');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await tap(page, 'menu-end');
  await tap(page, 'confirm-end-yes');
  await expect(page.getByTestId('summary')).toBeVisible();
  await fitsWidth(page);
  // Only a warm-up set was logged before ending: there is nothing to rate.
  await expect(page.locator('button[data-testid^="rate-"]')).toHaveCount(0);
});

test('a reload mid-workout comes back paused, and Resume is a tap @phone', async ({ page }) => {
  await startWorkout(page);
  await tap(page, 'touch-primary');
  await phase(page, 'work');
  await tap(page, 'touch-primary');
  await phase(page, 'rest');
  await page.waitForTimeout(700); // let the debounced save land

  await page.reload();
  await expect(player(page)).toBeVisible();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await tap(page, 'menu-resume');
  await expect(page.getByTestId('pause-menu')).toBeHidden();
  await phase(page, 'rest');

  // Leaving through the browser's Back (the swipe) opens the menu instead of dropping the workout.
  await page.goBack();
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await expect(page).toHaveURL(/\/play\//);
  await tap(page, 'menu-end');
  await tap(page, 'confirm-end-yes');
  await expect(page.getByTestId('summary')).toBeVisible();
});

test('runs a stretch session by taps @phone', async ({ page }) => {
  await page.clock.install();
  await openHome(page);
  await tap(page, 'stretch-band');
  await expect(page.getByTestId('stretch-preview')).toBeVisible();
  await tap(page, 'phone-stretch-start');
  const stretch = page.getByTestId('stretch-player');
  await expect(stretch).toHaveAttribute('data-phase', 'setup');
  await expect(page.getByTestId('touch-primary')).toHaveText('Start now');
  await thumbSized(page, 'touch-primary');
  await fitsScreen(page);

  await tap(page, 'touch-primary');
  await expect(stretch).toHaveAttribute('data-phase', 'hold');
  await expect(page.getByTestId('touch-primary')).toHaveText('Next');
  await fitsScreen(page);
  const step = await stretch.getAttribute('data-step');
  await tap(page, 'touch-primary');
  await expect(stretch).not.toHaveAttribute('data-step', step!);

  await tap(page, 'touch-menu');
  await expect(page.getByTestId('pause-menu')).toBeVisible();
  await tap(page, 'menu-end');
  await tap(page, 'confirm-end-yes');
  await expect(page.getByTestId('stretch-done')).toBeVisible();
  await fitsWidth(page);
});
