import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type MiddlewareHandler } from 'hono';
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

/** Vite names built files by content hash, so they can be cached for good. */
const HASHED_ASSETS = '/assets/';
const CACHE_FOREVER = 'public, max-age=31536000, immutable';
/** May be kept, but must be checked with the server before each use. */
const REVALIDATE = 'no-cache';
const CACHE_A_DAY = 'public, max-age=86400';

/**
 * The app shell names the hashed bundles of one build. A browser (a phone's Home Screen app
 * above all) that reuses an old shell after a deploy asks for bundles that no longer exist,
 * and shows a blank page. So the shell and the manifest are always revalidated.
 */
function cacheControlFor(path: string, contentType: string): string {
  if (path.startsWith(HASHED_ASSETS)) return CACHE_FOREVER;
  // Every app route answers with the shell, so go by what was served, not by the URL.
  if (contentType.includes('text/html') || path.endsWith('.webmanifest')) return REVALIDATE;
  return CACHE_A_DAY;
}

/** Stamps whatever the static handlers after it served. (Their own `onFound` hook runs too late to add a header.) */
const staticCaching: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.res.status === 200 || c.res.status === 206) {
    c.res.headers.set('Cache-Control', cacheControlFor(c.req.path, c.res.headers.get('content-type') ?? ''));
  }
};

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
    app.use('/*', staticCaching);
    app.use('/*', serveStatic({ root: options.staticDir }));
    // A bundle that isn't there is a 404. Answering with the shell (as for app routes) would hand
    // the browser HTML where it asked for script, and hide that its shell is out of date.
    app.get(`${HASHED_ASSETS}*`, (c) => fail(c, 404, 'Not found'));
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
