import { describe, expect, it } from 'vitest';
import { outNote } from './outNote';

describe('outNote', () => {
  it('names what took a player out, whatever their life total says', () => {
    const seat = { life: 14, poisonCounters: 10 };
    expect(outNote({ ...seat, lossReason: 'emptyLibraryDraw' })).toBe(
      'Lost drawing from an empty library.',
    );
    expect(outNote({ ...seat, lossReason: 'poisonCounters' })).toBe('Lost to 10 poison counters.');
    expect(outNote({ ...seat, lossReason: 'commanderDamage' })).toBe(
      'Lost to 21 commander damage.',
    );
    expect(outNote({ ...seat, life: -3, lossReason: 'lifeZeroOrLess' })).toBe('Lost at −3 life.');
    expect(outNote({ ...seat, lossReason: 'other' })).toBe('Out of the game.');
  });
});
