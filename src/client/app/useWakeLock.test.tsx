import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWakeLock } from './useWakeLock.ts';

interface FakeLock {
  readonly release: ReturnType<typeof vi.fn>;
  readonly addEventListener: (type: 'release', listener: () => void) => void;
  /** What the browser does when the page is hidden. */
  drop(): void;
}

function fakeLock(): FakeLock {
  let onRelease: (() => void) | null = null;
  return {
    release: vi.fn(async () => undefined),
    addEventListener: (_type, listener) => {
      onRelease = listener;
    },
    drop: () => onRelease?.(),
  };
}

const locks: FakeLock[] = [];
const request = vi.fn(async () => {
  const lock = fakeLock();
  locks.push(lock);
  return lock;
});

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

beforeEach(() => {
  locks.length = 0;
  request.mockClear();
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'wakeLock');
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('useWakeLock', () => {
  it('holds a screen lock while active and releases it when no longer', async () => {
    const hook = renderHook(({ active }) => useWakeLock(active), { initialProps: { active: true } });
    await waitFor(() => expect(locks).toHaveLength(1));
    expect(request).toHaveBeenCalledWith('screen');
    hook.rerender({ active: false });
    expect(locks[0]!.release).toHaveBeenCalled();
  });

  it('asks nothing while inactive', async () => {
    renderHook(() => useWakeLock(false));
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
  });

  it('asks again when the page comes back (the browser drops the lock while hidden)', async () => {
    renderHook(() => useWakeLock(true));
    await waitFor(() => expect(locks).toHaveLength(1));
    locks[0]!.drop();
    setVisibility('hidden');
    expect(request).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await waitFor(() => expect(locks).toHaveLength(2));
  });

  it('does not stack locks: one is enough', async () => {
    const hook = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(locks).toHaveLength(1));
    act(() => hook.result.current());
    act(() => hook.result.current());
    setVisibility('visible');
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('the returned function retries after a refusal (call it from a tap)', async () => {
    request.mockRejectedValueOnce(new DOMException('NotAllowedError'));
    const hook = renderHook(() => useWakeLock(true));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(locks).toHaveLength(0);
    act(() => hook.result.current());
    await waitFor(() => expect(locks).toHaveLength(1));
  });

  it('releases a lock that arrives after it stopped being wanted', async () => {
    let grant: (lock: FakeLock) => void = () => undefined;
    request.mockImplementationOnce(() => new Promise<FakeLock>((resolve) => { grant = resolve; }));
    const hook = renderHook(({ active }) => useWakeLock(active), { initialProps: { active: true } });
    hook.rerender({ active: false });
    const late = fakeLock();
    await act(async () => grant(late));
    expect(late.release).toHaveBeenCalled();
  });

  it('is a no-op where the API is missing (the TV over plain HTTP)', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    const hook = renderHook(() => useWakeLock(true));
    expect(() => hook.result.current()).not.toThrow();
    hook.unmount();
  });
});
