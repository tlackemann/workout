import {
  MAX_PROFILES,
  parseProfileHeader,
  PROFILE_NOT_FOUND,
  PROFILE_REQUIRED,
  sameProfileName,
  type Profile,
  type ProfileSummary,
} from '../../core/profile.ts';
import { splitSettings } from '../../core/settings.ts';
import { HttpError } from '../http.ts';
import type { Store } from '../repositories/index.ts';
import type { BaseDeps } from './deps.ts';

function summarize(store: Store, profile: Profile): ProfileSummary {
  const repos = store.forProfile(profile.id);
  const workouts = repos.sessions.finishedFacts();
  const stretchEnds = repos.stretch.finishedEndTimes();
  const trained = [...workouts.map((w) => w.endedAt ?? w.startedAt ?? w.createdAt), ...stretchEnds];
  return {
    id: profile.id,
    name: profile.name,
    createdAt: profile.createdAt,
    workouts: workouts.length,
    stretches: stretchEnds.length,
    lastTrainedAt: trained.length > 0 ? Math.max(...trained) : null,
  };
}

/** Oldest first, each with what the picker shows about it. */
export function list(base: BaseDeps): ProfileSummary[] {
  return base.store.profiles.list().map((profile) => summarize(base.store, profile));
}

export interface CreateProfileInput {
  /** Already normalized by `profileNameSchema`. */
  readonly name: string;
  /** Start from this profile's personal settings (timers, sound, main lifts). The gym is shared anyway. */
  readonly copyFrom?: number;
}

/** A new profile: empty history, no favourites or bans, optionally someone else's personal settings. */
export function create(base: BaseDeps, input: CreateProfileInput): ProfileSummary {
  return base.store.transaction((store) => {
    const existing = store.profiles.list();
    const taken = existing.find((p) => sameProfileName(p.name, input.name));
    if (taken) throw new HttpError(409, `There’s already a profile called ${taken.name}`);
    if (existing.length >= MAX_PROFILES) throw new HttpError(409, `You can have up to ${MAX_PROFILES} profiles`);

    const now = base.now();
    const profile = store.profiles.create(input.name, now);
    const source = input.copyFrom === undefined ? null : store.profiles.findById(input.copyFrom);
    if (source) {
      const { personal } = splitSettings(store.forProfile(source.id).settings.get());
      store.forProfile(profile.id).settings.savePersonal(personal, now);
    }
    return summarize(store, profile);
  });
}

/**
 * Delete a profile and everything it owns (settings, favourites, workouts and their sets,
 * stretch sessions). The shared gym settings stay. The database is copied aside first:
 * this is the one action in the app that can erase months of training.
 */
export function remove(base: BaseDeps, id: number): { readonly id: number } {
  const profile = base.store.profiles.findById(id);
  if (!profile) throw new HttpError(404, 'Profile not found');
  if (base.store.profiles.count() <= 1) throw new HttpError(409, 'The last profile can’t be deleted');
  base.backup(`before-deleting-${profile.name}`);
  base.store.profiles.remove(id);
  return { id };
}

/**
 * Which profile a request acts as.
 * - A known id: that profile.
 * - No header: only unambiguous while a single profile exists (a TV still running the bundle from
 *   before profiles keeps working until a second one is added). Otherwise refused, never guessed.
 * - A header that isn't an id is a client bug, not "no header".
 */
export function resolveProfileId(base: BaseDeps, header: string | undefined): number {
  const parsed = parseProfileHeader(header);
  if (parsed.kind === 'malformed') throw new HttpError(400, 'Invalid profile id');
  if (parsed.kind === 'id') {
    if (!base.store.profiles.findById(parsed.id)) throw new HttpError(404, 'Profile not found', { code: PROFILE_NOT_FOUND });
    return parsed.id;
  }
  const all = base.store.profiles.list();
  const only = all.length === 1 ? all[0] : undefined;
  if (!only) throw new HttpError(400, 'Choose a profile first', { code: PROFILE_REQUIRED });
  return only.id;
}
