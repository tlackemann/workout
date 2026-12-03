import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../core/settings.ts';
import { api, ApiError, mediaUrl, onProfileGone, REQUEST_TIMEOUT_MS, setActiveProfile } from './api.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveProfile(null);
});

const lastCall = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)! as [string, RequestInit];
const headersOf = (init: RequestInit) => (init.headers ?? {}) as Record<string, string>;

function respond(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })));
}

describe('api client', () => {
  it('unwraps the envelope', async () => {
    respond(200, { success: true, data: { status: 'ok' }, error: null });
    await expect(api.home()).resolves.toEqual({ status: 'ok' });
  });

  it('sends JSON bodies for writes', async () => {
    respond(201, { success: true, data: { id: 'x' }, error: null });
    await api.createSession('push', 'quick');
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe('/api/sessions');
    expect(init).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(init.body)).toEqual({ day: 'push', length: 'quick' });
  });

  it('throws ApiError with status and payload on failure', async () => {
    respond(409, { success: false, data: { rev: 9 }, error: 'Stale session revision' });
    const err = await api.saveState('s1', {} as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, message: 'Stale session revision', data: { rev: 9 } });
  });

  it('turns network failures into a friendly error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(api.settings()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/reach the server/) });
  });

  it('gives up on a request that never answers, as a network failure the caller can retry', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
            }),
        ),
      );
      const pending = api.home();
      const outcome = expect(pending).rejects.toMatchObject({ status: 0, message: expect.stringContaining('reach the server') });
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves no timer behind once a request has answered', async () => {
    vi.useFakeTimers();
    try {
      respond(200, { success: true, data: { status: 'ok' }, error: null });
      await api.home();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for stats in the device time zone', async () => {
    respond(200, { success: true, data: { workouts: 0 }, error: null });
    await api.stats();
    const [url] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(url).toBe(`/api/stats?tz=${encodeURIComponent(tz)}`);
  });

  it('builds media URLs', () => {
    expect(mediaUrl('bench-press', 1)).toBe('/api/media/bench-press/1');
  });
});

describe('api client and profiles', () => {
  it('sends no profile header until somebody is chosen', async () => {
    respond(200, { success: true, data: {}, error: null });
    await api.home();
    expect(lastCall()[1].headers).toBeUndefined();
  });

  it('acts as the active profile on every call, reads and writes alike', async () => {
    respond(200, { success: true, data: {}, error: null });
    setActiveProfile(2);
    await api.home();
    expect(headersOf(lastCall()[1])).toEqual({ 'x-profile-id': '2' });
    await api.start('s1');
    expect(headersOf(lastCall()[1])).toEqual({ 'content-type': 'application/json', 'x-profile-id': '2' });
  });

  it('pins a settings save to the profile it was made under', async () => {
    respond(200, { success: true, data: DEFAULT_SETTINGS, error: null });
    setActiveProfile(2);
    await api.saveSettings(DEFAULT_SETTINGS, 1);
    expect(headersOf(lastCall()[1])['x-profile-id']).toBe('1');
    await api.saveSettings(DEFAULT_SETTINGS);
    expect(headersOf(lastCall()[1])['x-profile-id']).toBe('2');
  });

  it('lists, creates and deletes profiles without acting as anyone', async () => {
    respond(200, { success: true, data: [], error: null });
    setActiveProfile(2);
    await api.profiles();
    expect(lastCall()[0]).toBe('/api/profiles');
    expect(lastCall()[1].headers).toBeUndefined();

    await api.createProfile('Sam', 1);
    expect(lastCall()[0]).toBe('/api/profiles');
    expect(lastCall()[1]).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(lastCall()[1].body as string)).toEqual({ name: 'Sam', copyFrom: 1 });

    await api.deleteProfile(3);
    expect(lastCall()[0]).toBe('/api/profiles/3');
    // The empty JSON body satisfies the server's JSON-only write guard.
    expect(lastCall()[1]).toMatchObject({ method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' });
  });

  it('reports a profile the server no longer knows, and only that', async () => {
    const gone = vi.fn();
    const stop = onProfileGone(gone);
    setActiveProfile(7);

    respond(404, { success: false, data: null, error: 'Session not found' });
    await expect(api.session('nope')).rejects.toMatchObject({ status: 404 });
    expect(gone).not.toHaveBeenCalled();

    respond(404, { success: false, data: { code: 'profile_not_found' }, error: 'Profile not found' });
    await expect(api.home()).rejects.toMatchObject({ status: 404, message: 'Profile not found' });
    expect(gone).toHaveBeenCalledTimes(1);

    stop();
    await expect(api.home()).rejects.toBeInstanceOf(ApiError);
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

