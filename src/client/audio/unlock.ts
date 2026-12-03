import { unlockAudio } from './cues.ts';

/** The gestures browsers accept for starting audio. On a touch screen that is the end of a tap, not its start. */
const GESTURES = ['keydown', 'click', 'touchend'] as const;

/**
 * Let the first key press or tap anywhere unlock sound, so the beeps work whichever screen
 * the session was started from (on a phone there is no key press at all). Installed once at boot.
 */
export function installAudioUnlock(target: Pick<Window, 'addEventListener'> = window): void {
  for (const type of GESTURES) target.addEventListener(type, unlockAudio, { capture: true, passive: true });
}
