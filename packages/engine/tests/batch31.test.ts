/**
 * Batch 31 readings:
 * - "Becomes the target of a spell or ability" (Horobi), "of a spell" (Bonecrusher Giant), "of a
 *   spell you control" (Stormchaser Drake) and "of a spell an opponent controls": who controls
 *   the targeting object and whether it is a spell (CR 115.10). "That spell's controller" after
 *   a spell-only head is the event player.
 * - A clone's quoted triggered ability ("except … it has \"When this creature becomes the target
 *   of a spell or ability, sacrifice it.\"", Phantasmal Image): part of the copy (CR 707.9b).
 * - "Damage can't be prevented this turn" (Skullcrack, Stomp) and "Combat damage can't be
 *   prevented" (Frenzied Baloth): prevention effects prevent nothing, but a shield counter is
 *   still removed (CR 615.12, its Streets of New Capenna ruling).
 * - "Players can't gain life this turn" (Skullcrack), "Players can't gain life" (Giant
 *   Cindermaw) and "Your opponents can't gain life" (Knight of Dusk's Shadow) (CR 119.7).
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
  readFileSync(new URL('./fixtures/batch31-oracle.json', import.meta.url), 'utf8'),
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
const ogre = {
  name: 'Scenario Ogre',
  typeLine: 'Creature — Ogre',
  manaCost: '{2}{R}',
  power: '3',
  toughness: '3',
};
const scorch = {
  name: 'Scenario Scorch',
  typeLine: 'Sorcery',
  manaCost: '{R}',
  oracleText: 'Scenario Scorch deals 2 damage to any target.',
};
const boost = {
  name: 'Scenario Boost',
  typeLine: 'Sorcery',
  manaCost: '{G}',
  oracleText: 'Target creature gets +2/+2 until end of turn.',
};

function runAll(card: string, scenarios: unknown[]) {
  const file = parseCardScenarioFile(
    { schemaVersion: 1, card, supportCards: [bear, ogre, scorch, boost], scenarios },
    card,
  );
  for (const entry of file.scenarios)
    expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
}

describe('batch 31', () => {
  it('batch31-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch31-refusals', () => {
    // "Of an ability" alone is not read.
    expect(
      probe('Whenever this creature becomes the target of an ability, draw a card.').modeled,
    ).toBe(false);
    // A clone's quoted mana ability is not read: it must not use the stack (CR 605.1a).
    expect(
      probe(
        'You may have this creature enter as a copy of any creature on the battlefield, except it has "{T}: Add {G}."',
      ).modeled,
    ).toBe(false);
    // A clone's quoted static ability is not read.
    expect(
      probe(
        'You may have this creature enter as a copy of any creature on the battlefield, except it has "Creatures you control get +1/+1."',
      ).modeled,
    ).toBe(false);
  });

  it('batch31-horobi-destroys-targeted-creature', () => {
    runAll("Horobi, Death's Wail", [
      {
        id: 'horobi',
        title: 'Horobi destroys a creature that becomes the target of a spell',
        clauses: [2],
        instructions: ["Cast Scenario Boost on P2's Scenario Bear."],
        expectedOutcome: 'Scenario Bear is destroyed.',
        seats: {
          P1: { hand: ['Scenario Boost'], battlefield: ["Horobi, Death's Wail", 'Forest'] },
          P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
        },
        script: [{ player: 'P1', choose: '/^Cast Scenario Boost/', targets: ['Scenario Bear'] }],
        expect: [
          { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear'] } },
          { zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Ogre'] } },
        ],
      },
    ]);
  });

  it('batch31-bonecrusher-damages-spell-controller', () => {
    runAll('Bonecrusher Giant // Stomp', [
      {
        id: 'bonecrusher',
        title: "Bonecrusher Giant deals 2 damage to the targeting spell's controller",
        clauses: [1],
        instructions: ["On P2's turn, P2 casts Scenario Scorch on your Bonecrusher Giant."],
        expectedOutcome: 'P2 loses 2 life.',
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Bonecrusher Giant // Stomp'] },
          P2: { hand: ['Scenario Scorch'], battlefield: ['Mountain'] },
        },
        script: [
          {
            player: 'P2',
            choose: '/^Cast Scenario Scorch/',
            targets: ['Bonecrusher Giant // Stomp'],
          },
        ],
        expect: [{ life: { player: 'P2', equals: 38 } }, { life: { player: 'P1', equals: 40 } }],
      },
    ]);
  });

  it('batch31-unpreventable-damage-still-removes-shield-counter', () => {
    runAll('Pyrewood Gearhulk', [
      {
        id: 'shield',
        title: 'Unpreventable damage is dealt and still removes a shield counter',
        clauses: [2],
        instructions: [
          "Cast Pyrewood Gearhulk, then Scenario Scorch on P2's Scenario Ogre with a shield counter.",
        ],
        expectedOutcome: 'The Ogre is dealt 2 damage and loses its shield counter.',
        seats: {
          P1: {
            hand: ['Pyrewood Gearhulk', 'Scenario Scorch'],
            battlefield: [
              'Mountain',
              'Mountain',
              'Mountain',
              'Forest',
              'Forest',
              'Forest',
              'Forest',
            ],
          },
          P2: { battlefield: [{ card: 'Scenario Ogre', counters: { shield: 1 } }] },
        },
        script: [
          { player: 'P1', choose: '/^Cast Pyrewood Gearhulk/' },
          { player: 'P1', choose: '/^Cast Scenario Scorch/', targets: ['Scenario Ogre'] },
        ],
        expect: [
          { counters: { card: 'Scenario Ogre', counter: 'shield', equals: 0, player: 'P2' } },
          { event: { type: 'damage', payload: '/"target":"Scenario Ogre"/', count: 1 } },
        ],
      },
    ]);
  });
});
