/**
 * Batch 33 readings:
 * - Connive N on a target ("target creature you control connives X, where X is …", Raffine,
 *   Spymaster's Vault, Scorpion): the target's controller draws N, discards N, and the target
 *   gets a +1/+1 counter per nonland card discarded (CR 701.50a, e). X needs a "where X is".
 * - "You may have that player lose 1 life" (Blood Seeker): the player verb made optional.
 * - A singular colored permanent ("if you control a red permanent", Kederekt Parasite).
 * - "Put a +1/+1 counter on that creature" after a trigger whose object is the creature
 *   (Exsanguinator Cavalry), refused when an earlier sentence targeted one.
 * - A colored trigger subject ("another red creature you control enters", the Denizens).
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch33-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...fixture.cards[0]!.card,
    name: 'Probe',
    oracleId: 'probe',
    manaCost: '{2}',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

describe('batch 33', () => {
  it('batch33-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch33-refusals', () => {
    // Connive X with nothing defining X stays unparsed.
    expect(probe('{T}: Target creature you control connives X.').modeled).toBe(false);
    // Only a creature can connive here: a noncreature target clause is refused.
    expect(probe('{T}: Target artifact you control connives.').modeled).toBe(false);
    // An untargeted activated ability that adds mana is a mana ability (CR 605.1a): one whose
    // count a mana ability can't evaluate stays unparsed instead of using the stack.
    expect(
      probe('{2}, {T}: Add {B} for each black creature card in your graveyard.', 'Land', ['Land'])
        .modeled,
    ).toBe(false);
    // "That creature" after a targeting sentence could name the target, so it is refused.
    expect(
      probe(
        'Whenever a creature you control attacks, tap target creature an opponent controls. Put a +1/+1 counter on that creature.',
      ).modeled,
    ).toBe(false);
  });

  it('batch33-connive-x-ir', () => {
    const def = interpretCard(fixture.cards[1]!.card);
    const ability = def.activatedAbilities?.find((a) =>
      a.ability.effects.some((e) => e.op === 'connive'),
    );
    expect(ability?.ability.effects).toEqual([
      { op: 'connive', target: 0, count: { kind: 'creaturesDiedThisTurn' } },
    ]);
  });
});
