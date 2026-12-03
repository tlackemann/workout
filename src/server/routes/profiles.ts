import { Hono } from 'hono';
import { z } from 'zod';
import { profileNameSchema } from '../../core/profile.ts';
import { ok } from '../http.ts';
import type { BaseDeps } from '../services/deps.ts';
import * as svc from '../services/profileService.ts';
import { validate } from './validate.ts';

const profileId = z.coerce.number().int().positive();
const createBody = z.object({ name: profileNameSchema, copyFrom: profileId.optional() });
const idParam = z.object({ id: profileId });

/** The profiles themselves. Not scoped: this is what a client calls before it has picked one. */
export function profileRoutes(base: BaseDeps) {
  return new Hono()
    .get('/', (c) => ok(c, svc.list(base)))
    .post('/', validate('json', createBody), (c) => ok(c, svc.create(base, c.req.valid('json')), 201))
    .delete('/:id', validate('param', idParam), (c) => ok(c, svc.remove(base, c.req.valid('param').id)));
}
