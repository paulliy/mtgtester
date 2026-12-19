/**
 * Batch 29 readings:
 * - Spell filters "multicolored", "monocolored", "colorless" and "legendary" in cast triggers
 *   (Hero of Precinct One, Tome of the Guildpact, Reki): a multicolored object has two or more
 *   colors (CR 105.2b), a colorless one none (CR 105.2c).
 * - "Create … tokens that are tapped and attacking" and "create a tapped and attacking X/X …"
 *   (Leonin Warleader, General Kreat, Ghalta and Mavren): put onto the battlefield attacking, never
 *   declared as attackers (CR 508.4), each token's controller choosing whom it attacks.
 * - "When this creature dies, you may exile it. If you do, …" (Academy Rector, Greenwarden of
 *   Murasa, Arena Rector): only the card this creature became in the graveyard (CR 400.7) is
 *   exiled, and the rest happens only if it was.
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
  readFileSync(new URL('./fixtures/batch29-oracle.json', import.meta.url), 'utf8'),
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

const ogre = {
  name: 'Scenario Ogre',
  typeLine: 'Creature — Ogre',
  manaCost: '{2}{R}',
  power: '3',
  toughness: '3',
};

describe('batch 29', () => {
  it('batch29-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch29-refusals', () => {
    // "it" after the exile would name the exiled card, which the follow-up can't bind.
    expect(
      probe(
        'When this creature dies, you may exile it. If you do, return it to the battlefield under your control.',
      ).modeled,
    ).toBe(false);
    // Only a dies trigger leaves a card in the graveyard to exile.
    expect(
      probe('When this creature enters, you may exile it. If you do, draw two cards.').modeled,
    ).toBe(false);
  });

  it('batch29-legendary-spell-filter', () => {
    // Reki draws for a legendary spell and not for a nonlegendary one.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Reki, the History of Kamigawa',
        supportCards: [
          {
            name: 'Scenario Legend',
            typeLine: 'Legendary Creature — Human',
            manaCost: '{2}{W}',
            power: '2',
            toughness: '2',
          },
          ogre,
        ],
        scenarios: [
          {
            id: 'legendary',
            title: 'Reki draws for a legendary spell',
            clauses: [1],
            instructions: ['Cast Scenario Legend.'],
            expectedOutcome: 'You draw a card.',
            seats: {
              P1: {
                hand: ['Scenario Legend'],
                battlefield: ['Reki, the History of Kamigawa', 'Plains', 'Plains', 'Plains'],
                libraryTop: ['Scenario Ogre'],
              },
            },
            script: [{ player: 'P1', choose: '/^Cast Scenario Legend/' }],
            expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Ogre'] } }],
          },
          {
            id: 'nonlegendary',
            title: "Reki doesn't draw for a nonlegendary spell",
            clauses: [1],
            instructions: ['Cast Scenario Ogre.'],
            expectedOutcome: 'You draw nothing.',
            seats: {
              P1: {
                hand: ['Scenario Ogre'],
                battlefield: ['Reki, the History of Kamigawa', 'Mountain', 'Mountain', 'Mountain'],
              },
            },
            script: [{ player: 'P1', choose: '/^Cast Scenario Ogre/' }],
            expect: [{ event: { type: 'draw', count: 0 } }],
          },
        ],
      },
      'Reki, the History of Kamigawa',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });

  it('batch29-ghalta-x-token', () => {
    // X is the greatest power among the OTHER attackers: Scenario Ogre's 3, not Ghalta's 12.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Ghalta and Mavren',
        supportCards: [ogre],
        scenarios: [
          {
            id: 'dinosaur',
            title: 'Ghalta and Mavren makes a 3/3 Dinosaur tapped and attacking',
            clauses: [3],
            instructions: [
              'Attack P2 with Ghalta and Mavren and Scenario Ogre; choose the Dinosaur.',
            ],
            expectedOutcome: 'P2 takes 12 + 3 + 3 = 18.',
            seats: { P1: { battlefield: ['Ghalta and Mavren', 'Scenario Ogre'] }, P2: {} },
            script: [
              { player: 'P1', choose: 'Declare attackers', targets: ['P2', 'P2'] },
              { player: 'P1', choose: '/tapped and attacking/' },
              { player: 'P1', choose: 'Attack P2' },
            ],
            expect: [
              { stats: { card: 'Dinosaur', power: 3, toughness: 3, player: 'P1' } },
              { life: { player: 'P2', equals: 22 } },
            ],
            continue: { throughCombat: true },
          },
        ],
      },
      'Ghalta and Mavren',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
});
