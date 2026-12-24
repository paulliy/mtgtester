import { describe, expect, it } from 'vitest';
import { splitProblem } from './split-decision';

const trample = {
  combatDamageSplit: { amount: 6, targets: ['a', 'b', 'P2'], lethal: { a: 2, b: 3 } },
};
const mana = { manaSplit: { amount: 4, colors: ['R', 'G'] } };

describe('splitProblem', () => {
  it('takes any whole split that adds up', () => {
    expect(splitProblem(trample, { combatDamageSplit: { a: 1, b: 5 } })).toBeNull();
    expect(splitProblem(mana, { manaSplit: { R: 3, G: 1 } })).toBeNull();
    expect(splitProblem(trample, {})).toBeNull();
  });

  it('lets damage past the blockers only once each has lethal (CR 702.19b)', () => {
    expect(splitProblem(trample, { combatDamageSplit: { a: 2, b: 3, P2: 1 } })).toBeNull();
    expect(splitProblem(trample, { combatDamageSplit: { a: 2, b: 2, P2: 2 } })).toMatch(/lethal/);
  });

  it('refuses a wrong total, a wrong recipient and the wrong kind of split', () => {
    expect(splitProblem(mana, { manaSplit: { R: 3, G: 2 } })).toBe(
      'Divide exactly 4; this divides 5.',
    );
    expect(splitProblem(mana, { manaSplit: { R: 3, U: 1 } })).toMatch(/cannot go to/);
    expect(splitProblem(mana, { manaSplit: { R: 5, G: -1 } })).toMatch(/cannot go to/);
    expect(splitProblem(mana, { combatDamageSplit: { R: 4 } })).toMatch(/does not divide combat/);
    expect(splitProblem(trample, { manaSplit: { R: 6 } })).toMatch(/does not divide mana/);
    expect(splitProblem({}, { manaSplit: { R: 1 } })).toMatch(/does not divide mana/);
  });
});
