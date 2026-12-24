import type { ObjectId } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import type { LegalAction } from './protocol';
import { collapseTargetVariants, openTargetSlots, variantFor } from './targetVariants';

const id = (name: string): ObjectId => name as ObjectId;

/** One action per legal pair, as the engine offers dependent targets. */
function pair(actionId: number, first: string, second: string, data = {}): LegalAction {
  const targets = [
    { slot: 0, description: 'first', options: [id(first)] },
    { slot: 1, description: 'second', options: [id(second)] },
  ];
  return {
    id: actionId,
    type: 'activateAbility',
    description: 'Move a counter',
    targets,
    data,
    interaction: { kind: 'source', sourceId: id('grounds'), abilityIndex: 1, targetSlots: targets },
  } as LegalAction;
}

const PAIRS = [pair(1, 'bear', 'forest'), pair(2, 'bear', 'gem'), pair(3, 'gem', 'bear')];

describe('target variants', () => {
  it('shows actions that differ only in their targets as one', () => {
    expect(collapseTargetVariants(PAIRS)).toEqual([PAIRS[0]]);
  });

  it('keeps actions apart when anything else differs', () => {
    const other = pair(4, 'bear', 'forest', { x: 2 });
    const plain = { id: 5, type: 'castSpell', description: 'Cast' } as LegalAction;
    const again = { ...plain, id: 6 };
    expect(collapseTargetVariants([...PAIRS, other, plain, again])).toEqual([
      PAIRS[0],
      other,
      plain,
      again,
    ]);
  });

  it('offers every first target, then only the second targets that go with it', () => {
    const [head] = PAIRS as [LegalAction];
    expect(openTargetSlots(head, PAIRS, {}).map(({ options }) => options)).toEqual([
      ['bear', 'gem'],
      ['forest', 'gem', 'bear'],
    ]);
    expect(openTargetSlots(head, PAIRS, { 0: id('bear') })[1]?.options).toEqual(['forest', 'gem']);
    expect(openTargetSlots(head, PAIRS, { 1: id('bear') })[0]?.options).toEqual(['gem']);
  });

  it('submits the action the engine offered for the chosen targets', () => {
    const [head] = PAIRS as [LegalAction];
    expect(variantFor(head, PAIRS, { 0: id('gem'), 1: id('bear') }).id).toBe(3);
    expect(variantFor(head, PAIRS, { 0: id('bear'), 1: id('gem') }).id).toBe(2);
  });
});
