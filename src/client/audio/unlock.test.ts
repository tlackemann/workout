import { beforeEach, describe, expect, it, vi } from 'vitest';

const cues = vi.hoisted(() => ({ unlockAudio: vi.fn() }));
vi.mock('./cues.ts', () => cues);

const { installAudioUnlock } = await import('./unlock.ts');

describe('installAudioUnlock', () => {
  beforeEach(() => cues.unlockAudio.mockClear());

  it('unlocks sound on a key press, and on the end of a tap', () => {
    const target = new EventTarget();
    installAudioUnlock(target as unknown as Window);
    for (const type of ['keydown', 'click', 'touchend']) {
      cues.unlockAudio.mockClear();
      target.dispatchEvent(new Event(type));
      expect(cues.unlockAudio, type).toHaveBeenCalledTimes(1);
    }
  });

  it('ignores the start of a touch: browsers do not count it as a gesture', () => {
    const target = new EventTarget();
    installAudioUnlock(target as unknown as Window);
    for (const type of ['touchstart', 'pointerdown', 'scroll']) target.dispatchEvent(new Event(type));
    expect(cues.unlockAudio).not.toHaveBeenCalled();
  });
});
