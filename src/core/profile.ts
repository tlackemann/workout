import { z } from 'zod';

/** Request header naming the profile a call acts as. */
export const PROFILE_HEADER = 'x-profile-id';
export const PROFILE_NAME_MAX = 12;
export const MAX_PROFILES = 6;
/** The profile that owns everything logged before profiles existed. */
export const FIRST_PROFILE_ID = 1;

/** `data.code` on the error envelope when a request can't be tied to a profile. */
export const PROFILE_NOT_FOUND = 'profile_not_found';
export const PROFILE_REQUIRED = 'profile_required';

export interface Profile {
  readonly id: number;
  readonly name: string;
  readonly createdAt: number;
}

/** A profile plus what the picker shows about it. */
export interface ProfileSummary extends Profile {
  /** Finished lifting workouts. */
  readonly workouts: number;
  /** Finished stretch sessions. */
  readonly stretches: number;
  /** When they last finished a workout or a stretch session. */
  readonly lastTrainedAt: number | null;
}

const titleCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** "  sAM   smith " → "Sam Smith". The TV's letter grid only types capitals, so case is tidied, never rejected. */
export function normalizeProfileName(raw: string): string {
  return raw.trim().split(/\s+/).filter(Boolean).map(titleCase).join(' ');
}

const NAME_PATTERN = /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;
/** Upper bound on what is worth normalizing at all. */
const RAW_NAME_MAX = 64;

export const profileNameSchema = z
  .string()
  .max(RAW_NAME_MAX, 'That name is too long')
  .transform(normalizeProfileName)
  .pipe(
    z
      .string()
      .min(1, 'Enter a name')
      .max(PROFILE_NAME_MAX, `Names can be up to ${PROFILE_NAME_MAX} characters`)
      .regex(NAME_PATTERN, 'Use letters, numbers and spaces'),
  );

export const sameProfileName = (a: string, b: string): boolean =>
  normalizeProfileName(a).toLowerCase() === normalizeProfileName(b).toLowerCase();

export type ProfileHeader =
  | { readonly kind: 'missing' }
  | { readonly kind: 'malformed' }
  | { readonly kind: 'id'; readonly id: number };

const HEADER_PATTERN = /^[1-9]\d{0,8}$/;

/** A header that is present but isn't a plain positive integer is an error, never "no header". */
export function parseProfileHeader(value: string | undefined): ProfileHeader {
  if (value === undefined || value === '') return { kind: 'missing' };
  return HEADER_PATTERN.test(value) ? { kind: 'id', id: Number(value) } : { kind: 'malformed' };
}
