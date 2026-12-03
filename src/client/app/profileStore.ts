/** Which profile this device used last. Per device on purpose: the TV and a phone can differ. */
const KEY = 'gymtv:profile';

export function readStoredProfile(): number | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    const id = raw === null ? NaN : Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Storage can be full or blocked: then the picker simply asks again next time. */
export function writeStoredProfile(id: number | null): void {
  try {
    if (id === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(id));
  } catch {
    // Nothing to do: the choice still holds for this page load.
  }
}
