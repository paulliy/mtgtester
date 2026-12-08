/**
 * "Return up to N target … cards from your graveyard to your hand / the battlefield" is a
 * variable-count target slot (CR 115.1d): choosing none is legal even when a legal card is there.
 * A trigger announces the slot (Courier Bat, Chakra Meditation, Salvation Engine); a spell or an
 * activated ability has no variable-count slot yet, so those lines fail closed instead of forcing
 * exactly one target (which returned one card where "up to two" allows two). The choose-one and
 * choose-none behavior through the normal cast path is in the Courier Bat scenario file.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';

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

  it('graveyard-up-to-spell-fails-closed — a spell or activated "up to two" is unmodeled, not one forced target', () => {
    for (const name of ['Fight On!', 'Macabre Waltz', 'Blood Fountain']) {
      const definition = interpretCard(pinned(name));
      expect(definition.modeled, name).toBe(false);
      expect(definition.unmodeledReasons.join(' '), name).toMatch(
        /up to two target creature cards/i,
      );
    }
  });
});
