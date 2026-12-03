import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RouterProvider, useRouter } from './router.tsx';
import { useAsync } from './useAsync.ts';
import { useIdleReturn } from './useIdleReturn.ts';
import { useOverlayHistory } from './useOverlayHistory.ts';
import { useNow } from '../timer/useNow.ts';

describe('router', () => {
  function Where() {
    const { route, navigate } = useRouter();
    return (
      <div>
        <span data-testid="route">{route.name}</span>
        <button onClick={() => navigate('/settings')}>go</button>
        <button onClick={() => navigate('/history', { replace: true })}>replace</button>
      </div>
    );
  }

  it('follows navigate, replace and history pops', async () => {
    window.history.replaceState(null, '', '/');
    render(<RouterProvider><Where /></RouterProvider>);
    expect(screen.getByTestId('route').textContent).toBe('home');
    act(() => screen.getByText('go').click());
    expect(screen.getByTestId('route').textContent).toBe('settings');
    act(() => screen.getByText('replace').click());
    expect(screen.getByTestId('route').textContent).toBe('history');
    window.history.replaceState(null, '', '/');
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.getByTestId('route').textContent).toBe('home');
  });

  it('throws outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useRouter())).toThrow(/RouterProvider/);
  });

  describe('back() (the phone’s back chevron)', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => <RouterProvider>{children}</RouterProvider>;

    it('steps back through screens the app itself opened', () => {
      window.history.replaceState(null, '', '/');
      const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
      const { result } = renderHook(() => useRouter(), { wrapper });
      act(() => result.current.navigate('/history'));
      act(() => result.current.back());
      expect(historyBack).toHaveBeenCalledTimes(1);
      expect(window.location.pathname).toBe('/history'); // the pop itself is the browser's job
      historyBack.mockRestore();
    });

    it('goes Home from a screen opened directly: what is behind it is not the app', () => {
      // A deep link or a reload: whatever the tab's history holds, the app pushed none of it.
      window.history.pushState(null, '', '/somewhere-else');
      window.history.pushState(null, '', '/settings');
      const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
      const { result } = renderHook(() => useRouter(), { wrapper });
      expect(result.current.route.name).toBe('settings');
      act(() => result.current.back());
      expect(historyBack).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe('/');
      expect(result.current.route.name).toBe('home');
      historyBack.mockRestore();
    });

    it('a replace stays at the same depth, so Back still leads out of it', () => {
      window.history.replaceState(null, '', '/');
      const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
      const { result } = renderHook(() => useRouter(), { wrapper });
      act(() => result.current.navigate('/progress'));
      act(() => result.current.navigate('/progress/muscles', { replace: true }));
      act(() => result.current.back());
      expect(historyBack).toHaveBeenCalledTimes(1);
      historyBack.mockRestore();
    });
  });
});

describe('useAsync', () => {
  it('loads, reports errors, reloads and accepts local updates', async () => {
    let n = 0;
    const load = vi.fn(async () => {
      n += 1;
      if (n === 2) throw new Error('nope');
      return n;
    });
    const { result } = renderHook(() => useAsync(load, []));
    await waitFor(() => expect(result.current.data).toBe(1));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toBe('nope'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toBe(3));
    act(() => result.current.setData(42));
    expect(result.current.data).toBe(42);
  });
});

describe('useOverlayHistory', () => {
  it('pushes an entry when opened and closes on a history pop', () => {
    const onClose = vi.fn();
    const push = vi.spyOn(window.history, 'pushState');
    const { rerender } = renderHook(({ open }) => useOverlayHistory(open, onClose), { initialProps: { open: false } });
    rerender({ open: true });
    expect(push).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('consumes its own entry when closed programmatically, without calling onClose', () => {
    const onClose = vi.fn();
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const { rerender } = renderHook(({ open }) => useOverlayHistory(open, onClose), { initialProps: { open: true } });
    rerender({ open: false });
    expect(back).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));
    expect(onClose).not.toHaveBeenCalled();
    back.mockRestore();
  });
});

describe('useOverlayHistory when its screen goes away', () => {
  it('gives its entry back if the sheet was still open', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const { rerender, unmount } = renderHook(({ open }) => useOverlayHistory(open, vi.fn()), { initialProps: { open: false } });
    rerender({ open: true });
    expect(window.history.state).toEqual({ overlay: true });
    unmount();
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
    window.history.replaceState(null, '', '/');
  });

  it('leaves history alone once something has navigated on top of the sheet', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const { rerender, unmount } = renderHook(({ open }) => useOverlayHistory(open, vi.fn()), { initialProps: { open: false } });
    rerender({ open: true });
    window.history.pushState(null, '', '/play/s1');
    unmount();
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
    window.history.replaceState(null, '', '/');
  });

  it('does nothing on unmount when no sheet is open', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const { unmount } = renderHook(() => useOverlayHistory(false, vi.fn()));
    unmount();
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });
});

describe('useIdleReturn', () => {
  const press = () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
  const touch = () => void window.dispatchEvent(new Event('pointerdown'));

  it('fires once nobody has pressed or touched anything for the whole wait', () => {
    vi.useFakeTimers();
    try {
      const onIdle = vi.fn();
      renderHook(() => useIdleReturn(onIdle, 1000));
      vi.advanceTimersByTime(900);
      press();
      vi.advanceTimersByTime(900);
      touch();
      vi.advanceTimersByTime(900);
      expect(onIdle).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(onIdle).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing while disabled, and starts counting afresh when enabled', () => {
    vi.useFakeTimers();
    try {
      const onIdle = vi.fn();
      const { rerender, unmount } = renderHook(({ enabled }) => useIdleReturn(onIdle, 1000, enabled), { initialProps: { enabled: false } });
      vi.advanceTimersByTime(5000);
      expect(onIdle).not.toHaveBeenCalled();
      rerender({ enabled: true });
      vi.advanceTimersByTime(900);
      expect(onIdle).not.toHaveBeenCalled();
      rerender({ enabled: false });
      vi.advanceTimersByTime(5000);
      expect(onIdle).not.toHaveBeenCalled();
      rerender({ enabled: true });
      vi.advanceTimersByTime(1100);
      expect(onIdle).toHaveBeenCalledTimes(1);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useNow', () => {
  it('ticks forward', async () => {
    const { result } = renderHook(() => useNow(10));
    const first = result.current;
    await waitFor(() => expect(result.current).toBeGreaterThan(first), { timeout: 1500 });
  });
});
