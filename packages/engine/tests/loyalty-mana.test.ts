/**
 * A loyalty ability is never a mana ability (CR 605.1a): it goes on the stack, at sorcery speed,
 * once each turn. The planner used Chandra's −1 to pay for a spell already being cast (deck 8088).
 */
import { describe, expect, it } from 'vitest';

import { interpretCard } from '../src/cards/interpret';
import { oracle } from './fixtures';

const walker = (line: string) =>
  interpretCard(
    oracle({
      name: 'Test Walker',
      typeLine: 'Legendary Planeswalker — Test',
      manaCost: '{3}',
      oracleText: line,
      power: null,
      toughness: null,
      loyalty: '5',
    }),
  );

describe('loyalty abilities that add mana', () => {
  it.each([
    ['−1: Add {R}{R}.', { amount: 2, fixedSymbols: ['R', 'R'] }],
    ['+1: Add {R} or {G}.', { amount: 1, colors: ['R', 'G'] }],
    ['+2: Add two mana in any combination of colors.', { amount: 2, colors: 'any' }],
    ['−10: Add ten mana of any one color.', { amount: 10, colors: 'any', oneColor: true }],
  ])('%s', (line, { amount, ...effect }) => {
    const definition = walker(line);
    expect(definition.unmodeledReasons).toEqual([]);
    expect(definition.manaAbilities).toEqual([]);
    expect(definition.activatedAbilities).toHaveLength(1);
    const [ability] = definition.activatedAbilities;
    expect(ability).toMatchObject({ timing: 'sorcery', oncePerTurn: true });
    expect(ability!.manaAbility).toBeUndefined();
    expect(ability!.ability.effects).toEqual([
      expect.objectContaining({
        op: 'addMana',
        amount: { kind: 'const', n: amount },
        ...effect,
      }),
    ]);
  });

  it('keeps the spending limit (Sarkhan, Fireblood)', () => {
    const line =
      '+1: Add two mana in any combination of colors. Spend this mana only to cast Dragon spells.';
    const definition = walker(line);
    expect(definition.manaAbilities).toEqual([]);
    const [effect] = definition.activatedAbilities[0]!.ability.effects;
    expect(effect).toMatchObject({
      op: 'addMana',
      restriction: { purposes: ['castSpell'], filter: { kind: 'subtype', value: 'Dragon' } },
    });
  });
});
