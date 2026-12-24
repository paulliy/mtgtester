import { describe, expect, it } from 'vitest';
import { splitProblem } from '@mtg/shared';
import type { DecisionRequest } from './protocol';
import { allOn, initialSplit } from './splitChoice';

function request(split: Partial<DecisionRequest>): DecisionRequest {
  return split as DecisionRequest;
}

describe('initialSplit', () => {
  it('gives each blocker lethal, then the rest past them with trample', () => {
    const trample = request({
      combatDamageSplit: { amount: 6, targets: ['a', 'b', 'P2'], lethal: { a: 2, b: 3 } },
    });
    expect(initialSplit(trample)).toEqual({ a: 2, b: 3, P2: 1 });
    expect(splitProblem(trample, { combatDamageSplit: initialSplit(trample) })).toBeNull();
  });

  it('puts what is left over on the first blocker without trample', () => {
    const damage = { amount: 6, targets: ['a', 'b'], lethal: { a: 2, b: 3 } };
    expect(initialSplit(request({ combatDamageSplit: damage }))).toEqual({ a: 3, b: 3 });
  });

  it('kills in order when there is too little for every blocker', () => {
    const damage = { amount: 3, targets: ['a', 'b', 'P2'], lethal: { a: 2, b: 3 } };
    expect(initialSplit(request({ combatDamageSplit: damage }))).toEqual({ a: 2, b: 1, P2: 0 });
  });

  it('leaves mana for the player to choose', () => {
    expect(initialSplit(request({ manaSplit: { amount: 4, colors: ['R', 'G'] } }))).toEqual({
      R: 0,
      G: 0,
    });
  });
});

it('allOn gives one recipient everything and names the others', () => {
  expect(allOn('G', ['R', 'G'], 4)).toEqual({ R: 0, G: 4 });
});
