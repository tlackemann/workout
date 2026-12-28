import { DEFAULT_SETTINGS, type Settings } from '../settings.ts';

/**
 * A commercial gym's plate tree: every 5 lb total can be loaded on a bar. The defaults are the
 * home gym's (45, 25 and 10 lb plates only), where the next loadable weight is 10 to 20 lb away;
 * tests of plain double progression want the fine steps.
 */
export const FINE_PLATES: Settings['plates'] = [
  { weight: 45, pairs: 4 },
  { weight: 35, pairs: 1 },
  { weight: 25, pairs: 2 },
  { weight: 10, pairs: 2 },
  { weight: 5, pairs: 2 },
  { weight: 2.5, pairs: 2 },
];

export const FINE_SETTINGS: Settings = { ...DEFAULT_SETTINGS, plates: FINE_PLATES };
