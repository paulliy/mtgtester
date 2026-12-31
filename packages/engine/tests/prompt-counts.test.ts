import { describe, expect, it } from 'vitest';
import { costPick, counted, pickOf } from '../src/present';

describe('counts in prompts', () => {
  it('uses the singular for one and the plural otherwise', () => {
    expect(counted(1, 'card')).toBe('1 card');
    expect(counted(0, 'card')).toBe('0 cards');
    expect(counted(3, 'counter')).toBe('3 counters');
  });

  it('numbers the picks of a cost only when it takes more than one', () => {
    expect(costPick(0, 1, 'permanent')).toBe('a permanent');
    expect(costPick(1, 3, 'permanent')).toBe('permanent 2 of 3');
    expect(pickOf(0, 1)).toBe('');
    expect(pickOf(1, 3)).toBe(' (2 of 3)');
  });
});
