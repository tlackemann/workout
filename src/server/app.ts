import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { HttpError, fail, ok } from './http.ts';
import { profileScope, rateLimit, requireJson } from './middleware.ts';
import { mediaRoutes, type MediaDirs } from './routes/media.ts';
import { profileRoutes } from './routes/profiles.ts';
import { sessionRoutes } from './routes/sessions.ts';
import { settingsRoutes } from './routes/settings.ts';
import { statsRoutes } from './routes/stats.ts';
import { stretchRoutes } from './routes/stretch.ts';
import type { BaseDeps, ScopedEnv } from './services/deps.ts';

export interface AppOptions {
  readonly media: MediaDirs;
  readonly rateLimit?: { readonly limit: number; readonly windowMs: number };
  readonly clientKey?: (c: Parameters<Parameters<Hono['use']>[1]>[0]) => string;
  readonly log?: (message: string, error: unknown) => void;
  /** Built SPA to serve (production). Every non-API path falls back to index.html. */
  readonly staticDir?: string | null;
}

const DEFAULT_RATE = { limit: 1200, windowMs: 60_000 };

export function createApp(base: BaseDeps, options: AppOptions) {
  const rate = options.rateLimit ?? DEFAULT_RATE;

  // Everything that belongs to one profile. Its handlers get repositories scoped to the
  // request's profile and have no other way to reach the database.
  const scoped = new Hono<ScopedEnv>()
    .use(profileScope(base))
    .route('/sessions', sessionRoutes())
    .route('/stretch', stretchRoutes())
    .route('/stats', statsRoutes())
    .route('/', settingsRoutes());

  const api = new Hono()
    .use(rateLimit(rate.limit, rate.windowMs, options.clientKey ?? (() => 'local')))
    .use(requireJson)
    .get('/health', (c) => ok(c, { status: 'ok', time: base.now() }))
    .route('/profiles', profileRoutes(base))
    .route('/media', mediaRoutes(base, options.media))
    // Mounted last: its scope middleware matches every path below /api, and must never run
    // for the unscoped routes above (a device holding a deleted profile's id still has to be
    // able to list profiles and load images).
    .route('/', scoped);

  const app = new Hono()
    .route('/api', api)
    // Unknown API paths must 404 as JSON, never fall through to the SPA shell.
    .all('/api/*', (c) => fail(c, 404, 'Not found'));

  if (options.staticDir) {
    app.use('/*', serveStatic({ root: options.staticDir }));
    app.get('*', serveStatic({ path: join(options.staticDir, 'index.html') }));
  }

  return app
    .notFound((c) => fail(c, 404, 'Not found'))
    .onError((err, c) => {
      if (err instanceof HttpError) return fail(c, err.status, err.message, err.data);
      options.log?.(`Unhandled error on ${c.req.method} ${c.req.path}`, err);
      return fail(c, 500, 'Something went wrong on the server');
    });
}

export type App = ReturnType<typeof createApp>;
