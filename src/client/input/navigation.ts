import { init, setKeyMap } from '@noriginmedia/norigin-spatial-navigation';

let initialised = false;
let lastKeyRepeat = false;

/**
 * Whether the key press being handled is an auto-repeat of a held key. Read from the
 * keydown event itself: the navigation library only counts key-ups, which not every TV sends.
 */
export const isRepeatedKey = (): boolean => lastKeyRepeat;

/** Spatial (D-pad) focus for menu screens. Arrows 37–40, OK = Enter (13) or DPAD_CENTER (23). */
export function initNavigation(): void {
  if (initialised) return;
  initialised = true;
  // Registered before the library's own listener (and on capture) so the flag is set first.
  const noteRepeat = (e: KeyboardEvent) => {
    lastKeyRepeat = e.repeat;
  };
  window.addEventListener('keydown', noteRepeat, true);
  // No key throttling: it drops an OK pressed right after an arrow.
  init({ debug: false, visualDebug: false });
  setKeyMap({ left: [37], up: [38], right: [39], down: [40], enter: [13, 23] });
}
