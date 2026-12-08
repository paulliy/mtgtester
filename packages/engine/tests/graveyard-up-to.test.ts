/**
 * "Return up to N target … cards from your graveyard to your hand / the battlefield" is a
 * variable-count target slot (CR 115.1d): choosing none is legal even when a legal card is there.
 * A trigger, a spell or an activated ability announces the slot (Courier Bat, Fight On!, Blood
 * Fountain). The same slot reads "exile up to N target creatures you control, then return them"
 * (Displace) and "put a counter on each of up to N target creatures" (Protection Magic, Cryogen
 * Relic). Count slots are allocated after the ordinary slots, so a line whose ordinary target
 * comes after an "up to N" slot fails closed instead of renumbering the slots. The choose-some
 * and choose-none behavior through the normal cast path is in the Courier Bat, Fight On!,
 * Displace, Protection Magic and Blood Fountain scenario files.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { oracle } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/graveyard-up-to-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

describe('up to N target cards from your graveyard', () => {
  it('graveyard-up-to-trigger-slot — a trigger reads a 0-to-1 graveyard slot, returning each chosen card', () => {
    const cases: Array<[string, string]> = [
      ['Courier Bat', 'graveyardToHandEachChosen'],
      ['Chakra Meditation', 'graveyardToHandEachChosen'],
      ['Salvation Engine', 'reanimateEachChosen'],
    ];
    for (const [name, op] of cases) {
      const definition = interpretCard(pinned(name));
      expect(definition.modeled, name).toBe(true);
      const trigger = definition.triggers.find((candidate) =>
        candidate.effects.some((effect) => effect.op === op),
      );
      expect(trigger, `${name} has a ${op} trigger`).toBeDefined();
      expect(trigger!.targets).toHaveLength(1);
      expect(trigger!.targets[0]).toMatchObject({
        kind: 'cardInGraveyard',
        count: { min: 0, max: 1 },
      });
    }
  });

  it('graveyard-up-to-spell-and-activated-slot — a spell or activated "up to two" reads a 0-to-2 graveyard slot', () => {
    const spell = interpretCard(pinned('Fight On!'));
    expect(spell.modeled).toBe(true);
    expect(spell.spellAbility?.targets).toEqual([
      expect.objectContaining({ kind: 'cardInGraveyard', count: { min: 0, max: 2 } }),
    ]);
    expect(spell.spellAbility?.targets[0]).not.toHaveProperty('graveyardOwnerScope');
    expect(spell.spellAbility?.effects).toEqual([
      { op: 'graveyardToHandEachChosen', targetSlot: 0 },
    ]);

    const waltz = interpretCard(pinned('Macabre Waltz'));
    expect(waltz.modeled).toBe(true);
    expect(waltz.spellAbility?.targets[0]).toMatchObject({ count: { min: 0, max: 2 } });

    const fountain = interpretCard(pinned('Blood Fountain'));
    expect(fountain.modeled).toBe(true);
    const ability = fountain.activatedAbilities[0]!.ability;
    expect(ability.targets[0]).toMatchObject({
      kind: 'cardInGraveyard',
      count: { min: 0, max: 2 },
    });
    expect(ability.effects).toEqual([{ op: 'graveyardToHandEachChosen', targetSlot: 0 }]);
  });

  it('variable-count-blink-and-counters — "up to N target" blink and counter lines read count slots', () => {
    const displace = interpretCard(pinned('Displace'));
    expect(displace.modeled).toBe(true);
    expect(displace.spellAbility?.targets).toEqual([
      { kind: 'creature', count: { min: 0, max: 2 }, controller: 'you' },
    ]);
    expect(displace.spellAbility?.effects).toEqual([
      { op: 'blinkEachChosen', targetSlot: 0, returnUnder: 'owner' },
    ]);

    const shield = interpretCard(pinned('Protection Magic'));
    expect(shield.modeled).toBe(true);
    expect(shield.spellAbility?.targets).toEqual([{ kind: 'creature', count: { min: 0, max: 3 } }]);
    expect(shield.spellAbility?.effects).toEqual([
      { op: 'putCountersEachChosen', targetSlot: 0, counter: 'shield', count: 1 },
    ]);

    const relic = interpretCard(pinned('Cryogen Relic'));
    expect(relic.modeled).toBe(true);
    const stun = relic.activatedAbilities[0]!.ability;
    expect(stun.targets).toEqual([
      { kind: 'creature', count: { min: 0, max: 1 }, filter: { kind: 'tapped' } },
    ]);
    expect(stun.effects).toEqual([
      { op: 'putCountersEachChosen', targetSlot: 0, counter: 'stun', count: 1 },
    ]);
  });

  it('variable-count-ordinary-after-count-fails-closed — an ordinary target after an "up to N" slot is unmodeled', () => {
    const counters = 'Put a +1/+1 counter on each of up to two target creatures.';
    const flying = 'Target creature gains flying until end of turn.';
    const after = interpretCard(
      oracle({
        name: 'Count Then Ordinary',
        typeLine: 'Sorcery',
        oracleText: `${counters} ${flying}`,
      }),
    );
    expect(after.modeled).toBe(false);
    const activatedAfter = interpretCard(
      oracle({
        name: 'Count Then Ordinary Relic',
        typeLine: 'Artifact',
        oracleText: `{T}: ${counters} Target player draws a card.`,
      }),
    );
    expect(activatedAfter.modeled).toBe(false);

    const before = interpretCard(
      oracle({
        name: 'Ordinary Then Count',
        typeLine: 'Sorcery',
        oracleText: `${flying} ${counters}`,
      }),
    );
    expect(before.modeled).toBe(true);
    expect(before.spellAbility?.targets).toEqual([
      { kind: 'creature' },
      { kind: 'creature', count: { min: 0, max: 2 } },
    ]);
  });
});
