import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { profileSummary } from '../test/fixtures.ts';
import { initialProfile, reconcileProfiles } from './Profiles.tsx';
import { readStoredProfile, writeStoredProfile } from './profileStore.ts';
import { matchRoute } from './routes.ts';

const TOM = profileSummary();
const SAM = profileSummary({ id: 2, name: 'Sam' });
const HOME = matchRoute('/');
const PLAY = matchRoute('/play/s1');

describe('initialProfile', () => {
  it('uses the only profile and never asks', () => {
    expect(initialProfile([TOM], null, HOME)).toEqual({ activeId: 1, lastUsedId: 1, asking: false });
    expect(initialProfile([TOM], 9, PLAY)).toEqual({ activeId: 1, lastUsedId: 1, asking: false });
  });

  it('asks on Home, with the last-used profile remembered for the cursor', () => {
    expect(initialProfile([TOM, SAM], 2, HOME)).toEqual({ activeId: null, lastUsedId: 2, asking: true });
    expect(initialProfile([TOM, SAM], null, HOME)).toEqual({ activeId: null, lastUsedId: null, asking: true });
  });

  it('goes straight back in on a deep link when it knows who was here', () => {
    expect(initialProfile([TOM, SAM], 2, PLAY)).toEqual({ activeId: 2, lastUsedId: 2, asking: false });
    expect(initialProfile([TOM, SAM], 2, matchRoute('/profiles'))).toEqual({ activeId: 2, lastUsedId: 2, asking: false });
  });

  it('asks on a deep link when the stored profile is unknown', () => {
    expect(initialProfile([TOM, SAM], 99, PLAY)).toEqual({ activeId: null, lastUsedId: null, asking: true });
  });

  it('has nobody to ask about when there are no profiles at all', () => {
    expect(initialProfile([], 1, HOME)).toEqual({ activeId: null, lastUsedId: null, asking: false });
  });
});

describe('reconcileProfiles', () => {
  it('keeps the choice while the profile still exists', () => {
    const state = { activeId: 2, lastUsedId: 2, asking: false };
    expect(reconcileProfiles(state, [TOM, SAM])).toEqual(state);
  });

  it('drops a profile that is gone', () => {
    const ann = profileSummary({ id: 3, name: 'Ann' });
    expect(reconcileProfiles({ activeId: 2, lastUsedId: 2, asking: false }, [TOM, ann])).toEqual({ activeId: null, lastUsedId: null, asking: false });
    expect(reconcileProfiles({ activeId: null, lastUsedId: 2, asking: true }, [TOM, ann])).toEqual({ activeId: null, lastUsedId: null, asking: true });
  });

  it('falls back to the only profile left and stops asking', () => {
    expect(reconcileProfiles({ activeId: 2, lastUsedId: 2, asking: false }, [TOM])).toEqual({ activeId: 1, lastUsedId: 1, asking: false });
    expect(reconcileProfiles({ activeId: null, lastUsedId: 2, asking: true }, [TOM])).toEqual({ activeId: 1, lastUsedId: 1, asking: false });
  });

  it('leaves the active profile alone when a different one disappears', () => {
    expect(reconcileProfiles({ activeId: 1, lastUsedId: 1, asking: true }, [TOM])).toEqual({ activeId: 1, lastUsedId: 1, asking: false });
  });
});

describe('profileStore', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('round-trips an id and clears it', () => {
    expect(readStoredProfile()).toBeNull();
    writeStoredProfile(3);
    expect(window.localStorage.getItem('gymtv:profile')).toBe('3');
    expect(readStoredProfile()).toBe(3);
    writeStoredProfile(null);
    expect(readStoredProfile()).toBeNull();
  });

  it('ignores anything that is not a positive whole number', () => {
    for (const junk of ['', 'abc', '0', '-2', '1.5', 'null']) {
      window.localStorage.setItem('gymtv:profile', junk);
      expect(readStoredProfile()).toBeNull();
    }
  });

  it('survives storage that throws (blocked or full)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(readStoredProfile()).toBeNull();
    expect(() => writeStoredProfile(1)).not.toThrow();
  });
});
