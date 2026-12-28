import type { Day, SessionLength } from '../../core/days.ts';
import type { PlanItem } from '../../core/plan.ts';
import { PROFILE_HEADER, PROFILE_NOT_FOUND, type ProfileSummary } from '../../core/profile.ts';
import type { Exposure, Rating } from '../../core/progression/types.ts';
import type { SessionState } from '../../core/session/types.ts';
import type { ExercisePref, Prefs, Settings } from '../../core/settings.ts';
import type { StatsDto } from '../../core/stats/types.ts';
import type { SessionSummary } from '../../core/summary.ts';
import type { HomeDto } from '../../server/services/sessionService.ts';
import type { SessionDto } from '../../server/services/sessionDto.ts';
import type { FinishInput } from '../../server/services/stretchService.ts';
import type { StretchSessionDto } from '../../server/services/stretchDto.ts';

export type { FinishInput, HomeDto, ProfileSummary, SessionDto, StatsDto, StretchSessionDto };

/** The TV's own time zone, so days and weeks match the wall clock (the server runs in UTC). */
function tzQuery(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz ? `?tz=${encodeURIComponent(tz)}` : '';
  } catch {
    return '';
  }
}

interface Envelope<T> {
  readonly success: boolean;
  readonly data: T | null;
  readonly error: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly data: unknown;
  constructor(status: number, message: string, data: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

let activeProfileId: number | null = null;
let profileGoneHandler: (() => void) | null = null;

/** The profile every later call acts as: this device's choice, sent as a header. */
export function setActiveProfile(id: number | null): void {
  activeProfileId = id;
}

/** Run `handler` when the server says the profile a call named no longer exists. Returns an unsubscribe. */
export function onProfileGone(handler: () => void): () => void {
  profileGoneHandler = handler;
  return () => {
    if (profileGoneHandler === handler) profileGoneHandler = null;
  };
}

interface RequestOptions {
  /** Overrides the active profile: an explicit id for deferred writes, `null` for calls no profile owns. */
  readonly profileId?: number | null;
}

const NO_PROFILE: RequestOptions = { profileId: null };

function headersFor(body: unknown, profileId: number | null): Record<string, string> | undefined {
  const headers = {
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    ...(profileId === null ? {} : { [PROFILE_HEADER]: String(profileId) }),
  };
  return Object.keys(headers).length > 0 ? headers : undefined;
}

const isProfileGone = (data: unknown): boolean =>
  typeof data === 'object' && data !== null && (data as { readonly code?: unknown }).code === PROFILE_NOT_FOUND;

/**
 * How long a request may stay unanswered. A phone on a weak signal can leave one hanging
 * for minutes; cut off, it fails like any dropped connection and whoever asked retries
 * (the players save one request at a time, so a hung one would block every save behind it).
 */
export const REQUEST_TIMEOUT_MS = 10_000;

async function request<T>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  const profileId = options.profileId === undefined ? activeProfileId : options.profileId;
  // AbortSignal.timeout() would do, but the TV's WebView may predate it.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  let envelope: Envelope<T> | null;
  try {
    res = await fetch(path, {
      method,
      headers: headersFor(body, profileId),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    // Reading the body is part of the wait: a response whose body stalls is cut off too.
    envelope = (await res.json().catch((error: unknown) => {
      if (controller.signal.aborted) throw error;
      return null;
    })) as Envelope<T> | null;
  } catch {
    throw new ApiError(0, 'Can’t reach the server. Check the network.', null);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || !envelope?.success) {
    if (isProfileGone(envelope?.data)) profileGoneHandler?.();
    throw new ApiError(res.status, envelope?.error ?? `Request failed (${res.status})`, envelope?.data ?? null);
  }
  return envelope.data as T;
}

export const api = {
  home: () => request<HomeDto>('GET', '/api/sessions/home'),
  sessions: (limit = 20) => request<SessionDto[]>('GET', `/api/sessions?limit=${limit}`),
  session: (id: string) => request<SessionDto>('GET', `/api/sessions/${id}`),
  /** Finished workouts only. The empty JSON body satisfies the server's JSON-only write guard. */
  deleteSession: (id: string) => request<{ id: string }>('DELETE', `/api/sessions/${id}`, {}),
  createSession: (day: Day, length?: SessionLength) => request<SessionDto>('POST', '/api/sessions', { day, length }),
  reroll: (id: string, length?: SessionLength) => request<SessionDto>('POST', `/api/sessions/${id}/reroll`, { length }),
  alternatives: (id: string, position: number) =>
    request<PlanItem[]>('GET', `/api/sessions/${id}/items/${position}/alternatives`),
  swapPlanned: (id: string, position: number, exerciseId: string) =>
    request<SessionDto>('PUT', `/api/sessions/${id}/items/${position}`, { exerciseId }),
  start: (id: string) => request<SessionDto>('POST', `/api/sessions/${id}/start`, {}),
  saveState: (id: string, state: SessionState) => request<SessionDto>('PUT', `/api/sessions/${id}/state`, { state }),
  summary: (id: string) => request<SessionSummary>('GET', `/api/sessions/${id}/summary`),
  /** Rate one exercise of a finished workout; the answer is the summary with its "next" recomputed. */
  rate: (id: string, position: number, rating: Rating) =>
    request<SessionSummary>('PUT', `/api/sessions/${id}/items/${position}/rating`, { rating }),
  settings: () => request<Settings>('GET', '/api/settings'),
  /** `profileId` pins a deferred save to the profile it was made under, whoever is active when it goes out. */
  saveSettings: (settings: Settings, profileId?: number) =>
    request<Settings>('PUT', '/api/settings', settings, profileId === undefined ? {} : { profileId }),
  prefs: () => request<Prefs>('GET', '/api/prefs'),
  savePref: (exerciseId: string, pref: ExercisePref) =>
    request<ExercisePref>('PUT', `/api/exercises/${exerciseId}/prefs`, pref),
  history: (exerciseId: string) => request<Exposure[]>('GET', `/api/exercises/${exerciseId}/history`),
  stats: () => request<StatsDto>('GET', `/api/stats${tzQuery()}`),
  createStretch: (length?: SessionLength) => request<StretchSessionDto>('POST', '/api/stretch', { length }),
  stretch: (id: string) => request<StretchSessionDto>('GET', `/api/stretch/${id}`),
  stretchList: (limit = 20) => request<StretchSessionDto[]>('GET', `/api/stretch?limit=${limit}`),
  rerollStretch: (id: string, length?: SessionLength) => request<StretchSessionDto>('POST', `/api/stretch/${id}/reroll`, { length }),
  startStretch: (id: string) => request<StretchSessionDto>('POST', `/api/stretch/${id}/start`, {}),
  finishStretch: (id: string, outcome: FinishInput) => request<StretchSessionDto>('POST', `/api/stretch/${id}/finish`, outcome),
  deleteStretch: (id: string) => request<{ id: string }>('DELETE', `/api/stretch/${id}`, {}),
  /** Profiles themselves belong to nobody: these never carry the profile header. */
  profiles: () => request<ProfileSummary[]>('GET', '/api/profiles', undefined, NO_PROFILE),
  createProfile: (name: string, copyFrom?: number) =>
    request<ProfileSummary>('POST', '/api/profiles', { name, copyFrom }, NO_PROFILE),
  deleteProfile: (id: number) => request<{ id: number }>('DELETE', `/api/profiles/${id}`, {}, NO_PROFILE),
};

export const mediaUrl = (exerciseId: string, frame: 0 | 1) => `/api/media/${exerciseId}/${frame}`;
