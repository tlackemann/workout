import { Hono } from 'hono';
import { z } from 'zod';
import { exercisePrefSchema, migrateSettings, settingsSchema } from '../../core/settings.ts';
import { fail, ok } from '../http.ts';
import type { ScopedEnv } from '../services/deps.ts';
import { validate } from './validate.ts';

const prefParam = z.object({ id: z.string().min(1).max(64) });
/** A TV still running a bundle from before stretching saves without a stretch block: upgrade it like boot does. */
const settingsBody = z.preprocess((body) => migrateSettings(body).value, settingsSchema);

/**
 * `Settings` travels whole in both directions. Behind it, the gym half (equipment, bar and plates,
 * stacks) is shared by every profile and the rest belongs to the request's profile.
 */
export function settingsRoutes() {
  return new Hono<ScopedEnv>()
    .get('/settings', (c) => ok(c, c.var.deps.repos.settings.get()))
    .put('/settings', validate('json', settingsBody), (c) => {
      const deps = c.var.deps;
      return ok(c, deps.repos.settings.save(c.req.valid('json'), deps.now()));
    })
    .get('/prefs', (c) => ok(c, c.var.deps.repos.prefs.all()))
    .put('/exercises/:id/prefs', validate('param', prefParam), validate('json', exercisePrefSchema), (c) => {
      const { id } = c.req.valid('param');
      const deps = c.var.deps;
      if (!deps.library.has(id)) return fail(c, 404, 'Unknown exercise');
      return ok(c, deps.repos.prefs.set(id, c.req.valid('json'), deps.now()));
    })
    .get('/exercises/:id/history', validate('param', prefParam), (c) => {
      const { id } = c.req.valid('param');
      const deps = c.var.deps;
      if (!deps.library.has(id)) return fail(c, 404, 'Unknown exercise');
      return ok(c, deps.repos.setLogs.history()[id] ?? []);
    });
}
