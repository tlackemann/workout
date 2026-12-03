import type { Templates } from '../../core/generator/types.ts';
import type { Library } from '../../core/library/index.ts';
import type { StretchLibrary } from '../../core/stretch/schema.ts';
import type { StretchSlot } from '../../core/stretch/types.ts';
import type { Repositories, Store } from '../repositories/index.ts';

/** What a service works with: one profile's repositories plus the shared, static parts. */
export interface Deps {
  readonly repos: Repositories;
  readonly library: Library;
  readonly templates: Templates;
  readonly stretchLibrary: StretchLibrary;
  readonly stretchTemplate: readonly StretchSlot[];
  readonly now: () => number;
  readonly newId: () => string;
  readonly newSeed: () => number;
}

/** What the app is built with: everything except a profile. Each request gets its own scoped `Deps`. */
export interface BaseDeps extends Omit<Deps, 'repos'> {
  readonly store: Store;
  /** Copy the database aside before something irreversible. Null when there is no file to copy. */
  readonly backup: (label: string) => string | null;
}

/** Hono environment of the profile-scoped routes: `c.var.deps` is that request's profile. */
export type ScopedEnv = { Variables: { deps: Deps } };

export function scopedDeps(base: BaseDeps, profileId: number): Deps {
  return {
    repos: base.store.forProfile(profileId),
    library: base.library,
    templates: base.templates,
    stretchLibrary: base.stretchLibrary,
    stretchTemplate: base.stretchTemplate,
    now: base.now,
    newId: base.newId,
    newSeed: base.newSeed,
  };
}
