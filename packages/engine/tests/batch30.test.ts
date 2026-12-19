/**
 * Batch 30 readings:
 * - "For each opponent, … up to one target … that player controls" in a triggered ability (Grasp
 *   of Fate, Tri-Sentinel, Lich's Relic): one optional slot per opponent, each limited to that
 *   player's permanents, chosen as the ability goes on the stack (CR 603.3d). A spell or
 *   activated ability with it stays unparsed: only a trigger expands the slots.
 * - "~ deals N damage to (each of) up to N target …" and "exile up to one target … until this
 *   enchantment leaves the battlefield" (CR 610.3).
 * - "Whenever a creature you control is dealt damage" and "that much"/"that many" after any
 *   dealt-damage head (Rite of Passage, Hornet Nest).
 * - "If you control a creature with the greatest power among creatures on the battlefield" and
 *   "the creature with the greatest toughness or tied for the greatest toughness" (High Score,
 *   Abzan Beastmaster, Padeem): ties count, compared on the real values.
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch30-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...fixture.cards[0]!.card,
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{1}{G}',
  power: '2',
  toughness: '2',
};
const wall = {
  name: 'Scenario Wall',
  typeLine: 'Creature — Wall',
  manaCost: '{1}{W}',
  power: '0',
  toughness: '1',
};

describe('batch 30', () => {
  it('batch30-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch30-refusals', () => {
    // A spell never expands per-player slots, so it stays unparsed.
    expect(
      probe(
        'For each opponent, destroy up to one target creature that player controls.',
        'Sorcery',
        ['Sorcery'],
      ).modeled,
    ).toBe(false);
    // "That player" a second time would need the slot's player, which the reading can't bind.
    expect(
      probe(
        'When this creature enters, for each opponent, exile up to one target creature that player controls and that player gains 2 life.',
      ).modeled,
    ).toBe(false);
    // Only the greatest of one card type, compared among that type.
    expect(
      probe(
        'At the beginning of your upkeep, draw a card if you control a creature with the greatest power among artifacts on the battlefield.',
      ).modeled,
    ).toBe(false);
  });

  it('batch30-greatest-toughness-ties-count', () => {
    // Abzan Beastmaster (toughness 1) ties P2's Scenario Wall (toughness 1): it draws. Against
    // P2's Scenario Bear (toughness 2) it doesn't.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Abzan Beastmaster',
        supportCards: [bear, wall],
        scenarios: [
          {
            id: 'tied',
            title: 'Abzan Beastmaster draws when tied for the greatest toughness',
            clauses: [1],
            instructions: ['Pass to your next upkeep, before its draw step.'],
            expectedOutcome: 'You draw a card in your upkeep.',
            seats: {
              P1: { battlefield: ['Abzan Beastmaster'], libraryTop: ['Scenario Bear'] },
              P2: { battlefield: ['Scenario Wall'] },
            },
            script: [],
            expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Bear'] } }],
            continue: { throughUpkeeps: 4 },
          },
          {
            id: 'outclassed',
            title: "Abzan Beastmaster doesn't draw against a tougher creature",
            clauses: [1],
            instructions: ['Pass to your next upkeep, before its draw step.'],
            expectedOutcome: 'You draw nothing in your upkeep.',
            seats: {
              P1: { battlefield: ['Abzan Beastmaster'], libraryTop: ['Scenario Wall'] },
              P2: { battlefield: ['Scenario Bear'] },
            },
            script: [],
            expect: [{ zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Wall'] } }],
            continue: { throughUpkeeps: 4 },
          },
        ],
      },
      'Abzan Beastmaster',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
});
