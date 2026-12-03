import type { MiddlewareHandler } from 'hono';
import { PROFILE_HEADER } from '../core/profile.ts';
import { fail } from './http.ts';
import { scopedDeps, type BaseDeps, type ScopedEnv } from './services/deps.ts';
import { resolveProfileId } from './services/profileService.ts';

interface Window {
  readonly start: number;
  readonly count: number;
}

/** Fixed-window per-client rate limit. Generous: one TV + one phone on a LAN. */
export function rateLimit(limit: number, windowMs: number, clientKey: (c: Parameters<MiddlewareHandler>[0]) => string): MiddlewareHandler {
  const windows = new Map<string, Window>();
  return async (c, next) => {
    const key = clientKey(c);
    const now = Date.now();
    const current = windows.get(key);
    const window = !current || now - current.start >= windowMs ? { start: now, count: 0 } : current;
    if (window.count >= limit) return fail(c, 429, 'Too many requests, slow down');
    windows.set(key, { ...window, count: window.count + 1 });
    await next();
  };
}

/** Mutating API calls must be JSON: forces a CORS preflight for cross-site requests (CSRF guard). */
export const requireJson: MiddlewareHandler = async (c, next) => {
  const method = c.req.method;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const type = c.req.header('content-type') ?? '';
  if (!type.toLowerCase().startsWith('application/json')) return fail(c, 415, 'Expected application/json');
  return next();
};

/**
 * Ties the request to one profile (from the `x-profile-id` header) and hands its handlers
 * repositories that can only see that profile's data. The same URL answers differently per
 * profile, so nothing here may be cached.
 */
export function profileScope(base: BaseDeps): MiddlewareHandler<ScopedEnv> {
  return async (c, next) => {
    c.set('deps', scopedDeps(base, resolveProfileId(base, c.req.header(PROFILE_HEADER))));
    c.header('Cache-Control', 'no-store');
    await next();
  };
}
