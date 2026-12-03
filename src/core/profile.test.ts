import { describe, expect, it } from 'vitest';
import { normalizeProfileName, parseProfileHeader, PROFILE_NAME_MAX, profileNameSchema, sameProfileName } from './profile.ts';

describe('profile names', () => {
  it('tidies case and spacing instead of rejecting them', () => {
    expect(normalizeProfileName('  sAM  ')).toBe('Sam');
    expect(normalizeProfileName('MARY   ann')).toBe('Mary Ann');
    expect(normalizeProfileName('   ')).toBe('');
  });

  it('accepts letters, digits and single spaces up to the limit', () => {
    expect(profileNameSchema.parse('TOM')).toBe('Tom');
    expect(profileNameSchema.parse('player 2')).toBe('Player 2');
    expect(profileNameSchema.safeParse('A'.repeat(PROFILE_NAME_MAX)).success).toBe(true);
  });

  it('rejects empty, too long and punctuated names', () => {
    expect(profileNameSchema.safeParse('').success).toBe(false);
    expect(profileNameSchema.safeParse('   ').success).toBe(false);
    expect(profileNameSchema.safeParse('A'.repeat(PROFILE_NAME_MAX + 1)).success).toBe(false);
    expect(profileNameSchema.safeParse('Tom!').success).toBe(false);
    expect(profileNameSchema.safeParse('<b>Tom</b>').success).toBe(false);
    expect(profileNameSchema.safeParse(42).success).toBe(false);
  });

  it('compares names ignoring case and spacing', () => {
    expect(sameProfileName('Tom', ' TOM ')).toBe(true);
    expect(sameProfileName('Tom', 'Tim')).toBe(false);
  });
});

describe('parseProfileHeader', () => {
  it('reads a positive integer id', () => {
    expect(parseProfileHeader('1')).toEqual({ kind: 'id', id: 1 });
    expect(parseProfileHeader('42')).toEqual({ kind: 'id', id: 42 });
  });

  it('tells a missing header from a malformed one', () => {
    expect(parseProfileHeader(undefined)).toEqual({ kind: 'missing' });
    expect(parseProfileHeader('')).toEqual({ kind: 'missing' });
    for (const bad of ['undefined', 'null', '0', '-1', '1.5', '1e3', ' 1', '99999999999999999999']) {
      expect(parseProfileHeader(bad)).toEqual({ kind: 'malformed' });
    }
  });
});
