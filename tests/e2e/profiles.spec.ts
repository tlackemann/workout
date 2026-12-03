import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { focusHomeLink, press, startQuickFromHome } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const TOM = 1;
const IDLE_MS = 10 * 60_000;

/**
 * Every test starts with empty localStorage, so a second profile left behind would open
 * every later spec on the "Who's training?" picker. Sweep through the API whatever happened.
 */
test.afterEach(async ({ request }) => {
  const res = await request.get('/api/profiles');
  const { data } = (await res.json()) as { data: { id: number }[] };
  for (const profile of data.filter((p) => p.id !== TOM)) await request.delete(`/api/profiles/${profile.id}`, { data: {} });
});

const focusedAttr = (page: Page, testId: string) => expect(page.getByTestId(testId)).toHaveAttribute('data-focused', 'true');

/** The workout a profile has in progress, straight from the server (null if none). */
async function activeWorkout(request: APIRequestContext, profileId: number): Promise<string | null> {
  const res = await request.get('/api/sessions/home', { headers: { 'x-profile-id': String(profileId) } });
  const { data } = (await res.json()) as { data: { active: { id: string } | null } };
  return data.active?.id ?? null;
}
const heading = (page: Page) => page.getByTestId('home-heading');
const profileRows = (page: Page) => page.locator('[data-testid^="profile-"][role="button"]');

async function noOverflow(page: Page): Promise<void> {
  const [x, y] = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
  expect(x).toBeLessThanOrEqual(0);
  expect(y).toBeLessThanOrEqual(0);
}

test('adds a profile with the remote, keeps it apart from Tom, asks who’s training, then deletes it @smoke', async ({ page, request }) => {
  await page.clock.install();
  await page.goto('/');

  // One profile: no picker, straight to Tom's Home.
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(heading(page)).toHaveText('What are we training, Tom?');
  // Other specs share this database: remember what Tom's Home looks like before anyone else exists.
  const tomResumeBars = await page.getByTestId('resume').count();
  const tomWorkout = await activeWorkout(request, TOM);

  // The last link on Home opens the picker. With one profile there is nothing to delete.
  await focusHomeLink(page, 'go-profiles');
  await press(page, 'Enter');
  await expect(page.getByTestId('profiles')).toBeVisible();
  await focusedAttr(page, `profile-${TOM}`);
  await expect(page.locator('[data-testid^="delete-profile-"]')).toHaveCount(0);

  // ▼ Add. Holding OK a moment too long opens the letter grid but types nothing.
  await press(page, 'ArrowDown');
  await focusedAttr(page, 'add-profile');
  await page.keyboard.down('Enter');
  await expect(page.getByTestId('name-entry')).toBeVisible();
  await focusedAttr(page, 'key-a');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByTestId('profile-name')).toHaveAttribute('data-value', '');
  await noOverflow(page);

  // Type A, B, C across the top row, then ▼ to the bottom row: ⌫ takes the C back off.
  await press(page, 'Enter');
  await press(page, 'ArrowRight');
  await focusedAttr(page, 'key-b');
  await press(page, 'Enter');
  await press(page, 'ArrowRight');
  await focusedAttr(page, 'key-c');
  await press(page, 'Enter');
  await expect(page.getByTestId('profile-name')).toHaveText('Abc');
  await press(page, 'ArrowDown', 3);
  await press(page, 'ArrowLeft', 2);
  await focusedAttr(page, 'key-space');
  await press(page, 'ArrowRight');
  await focusedAttr(page, 'key-backspace');
  await press(page, 'Enter');
  await expect(page.getByTestId('profile-name')).toHaveText('Ab');
  await press(page, 'ArrowRight');
  await focusedAttr(page, 'key-done');
  await press(page, 'Enter');

  // The sheet closes onto the new row. It is not chosen yet: Tom is still in use, so only "Ab" can be deleted.
  await expect(page.getByTestId('name-entry')).toBeHidden();
  const row = profileRows(page).filter({ hasText: /^Ab/ });
  await expect(row).toHaveAttribute('data-focused', 'true');
  await expect(row).toContainText('No workouts yet');
  const id = Number((await row.getAttribute('data-testid'))!.replace('profile-', ''));
  await expect(page.getByTestId(`profile-${TOM}`)).toContainText('In use');
  await expect(page.getByTestId(`delete-profile-${TOM}`)).toHaveCount(0);
  await expect(page.getByTestId(`delete-profile-${id}`)).toBeVisible();

  // OK chooses them: a Home of their own with nothing logged.
  await press(page, 'Enter');
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(heading(page)).toHaveText('What are we training, Ab?');
  await expect(page.getByTestId('resume')).toHaveCount(0);
  for (const day of ['push', 'pull', 'legs']) await expect(page.getByTestId(`day-${day}`)).toContainText('Not yet');

  // Ab starts a workout. It is Ab's alone: Tom's is whatever it was.
  await startQuickFromHome(page);
  const abWorkout = await activeWorkout(request, id);
  expect(abWorkout).not.toBeNull();
  expect(await activeWorkout(request, TOM)).toBe(tomWorkout);

  // The TV reloads on Home: with two profiles it asks, Ab ready under the cursor.
  await page.goto('/');
  await expect(page.getByTestId('profiles')).toBeVisible();
  await focusedAttr(page, `profile-${id}`);
  await noOverflow(page);

  // Tom's Home knows nothing of Ab's workout.
  await press(page, 'ArrowUp');
  await focusedAttr(page, `profile-${TOM}`);
  await press(page, 'Enter');
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(heading(page)).toHaveText('What are we training, Tom?');
  await expect(page.getByTestId('resume')).toHaveCount(tomResumeBars);

  // Left alone for ten minutes, the TV asks again. Ab's workout is still theirs to resume.
  await page.clock.fastForward(IDLE_MS + 5_000);
  await expect(page.getByTestId('profiles')).toBeVisible();
  await focusedAttr(page, `profile-${TOM}`);
  await press(page, 'ArrowDown');
  await focusedAttr(page, `profile-${id}`);
  await press(page, 'Enter');
  await expect(heading(page)).toHaveText('What are we training, Ab?');
  await expect(page.getByTestId('resume')).toBeVisible();
  expect(await activeWorkout(request, id)).toBe(abWorkout);

  // The profile in use can't be deleted: switch back to Tom first.
  await focusHomeLink(page, 'go-profiles');
  await press(page, 'Enter');
  await expect(page.getByTestId('profiles')).toBeVisible();
  await expect(page.getByTestId(`delete-profile-${id}`)).toHaveCount(0);
  await press(page, 'ArrowUp');
  await focusedAttr(page, `profile-${TOM}`);
  await press(page, 'Enter');
  await expect(heading(page)).toHaveText('What are we training, Tom?');

  // ▶ Delete asks first, defaults to keeping, and the TV's Back (a history pop) closes it.
  await focusHomeLink(page, 'go-profiles');
  await press(page, 'Enter');
  await expect(page.getByTestId('profiles')).toBeVisible();
  await press(page, 'ArrowDown');
  await focusedAttr(page, `profile-${id}`);
  await press(page, 'ArrowRight');
  await focusedAttr(page, `delete-profile-${id}`);
  await press(page, 'Enter');
  await expect(page.getByTestId('confirm-delete-profile')).toContainText('Delete Ab?');
  await focusedAttr(page, 'confirm-delete-profile-cancel');
  await page.goBack();
  await expect(page.getByTestId('confirm-delete-profile')).toBeHidden();
  await expect(page.getByTestId('profiles')).toBeVisible();
  await focusedAttr(page, `delete-profile-${id}`);

  // Delete for real: only Tom is left, with nothing to delete.
  await press(page, 'Enter');
  await press(page, 'ArrowRight');
  await focusedAttr(page, 'confirm-delete-profile-yes');
  await press(page, 'Enter');
  await expect(page.getByTestId('confirm-delete-profile')).toBeHidden();
  await expect(page.getByTestId(`profile-${id}`)).toHaveCount(0);
  await focusedAttr(page, `profile-${TOM}`);
  await expect(page.locator('[data-testid^="delete-profile-"]')).toHaveCount(0);

  // Their workout went with them; Tom's is untouched.
  expect(await activeWorkout(request, TOM)).toBe(tomWorkout);

  // Back returns Home, and a reload no longer asks.
  await press(page, 'Escape');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(heading(page)).toHaveText('What are we training, Tom?');
});
