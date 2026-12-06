import { describe, expect, it } from 'vitest';
import { ceremonyDiceWaitMs } from './ceremony';

describe('écran de touchdown', () => {
  it('attend que le dé affiché ait fini sa lecture', () => {
    expect(ceremonyDiceWaitMs(null, 1_000)).toBe(0);
    expect(ceremonyDiceWaitMs(2_300, 1_000)).toBe(1_300);
    expect(ceremonyDiceWaitMs(2_300, 2_300)).toBe(0);
    expect(ceremonyDiceWaitMs(2_300, 2_800)).toBe(0);
  });
});
