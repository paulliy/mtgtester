/**
 * Batch 27 readings:
 * - "You gain life equal to the damage dealt this way" (Creeping Bloodsucker, Corrupt): the
 *   `damageDealtThisWay` value, the noncombat damage this resolution's source actually dealt in
 *   its earlier instructions (CR 608.2h), and "deals damage to T equal to V" (Corrupt).
 * - "Put X +1/+1 counters on each creature you control, where X is this creature's power"
 *   (Ouroboroid): a counter count of X where X is bound, read once (CR 608.2h).
 * - "That player draws an additional card" (Spiteful Visions): an ordinary draw (CR 504.1).
 * - "Each player sacrifices a nontoken creature of their choice" (Accursed Marauder) and "… a
 *   creature or planeswalker …" (Demon's Disciple): filtered edicts.
 * - "Whenever this creature blocks" / "a creature you control with defender blocks" (Shield Sphere,
 *   Perimeter Captain), "with toughness 4 or greater" trigger subjects (Ulvenwald Observer).
 * - "a basic land card from your hand" (Elvish Pioneer).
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
  readFileSync(new URL('./fixtures/batch27-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

describe('batch 27', () => {
  it('batch27-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch27-damage-dealt-this-way-needs-earlier-damage', () => {
    // Without an earlier damage instruction there is nothing "dealt this way": refused.
    const def = interpretCard({
      ...fixture.cards[0]!.card,
      name: 'Probe',
      oracleText: 'You gain life equal to the damage dealt this way.',
      typeLine: 'Sorcery',
      types: ['Sorcery'],
    } as OracleCard);
    expect(def.modeled).toBe(false);
  });

  it('batch27-rampart-architect-defender-dies-last-known', () => {
    // A creature with defender that dies is matched by its last-known keywords (CR 603.10a).
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Rampart Architect',
        supportCards: [
          {
            name: 'Scenario Smite',
            typeLine: 'Instant',
            manaCost: '{B}',
            oracleText: 'Destroy target creature.',
          },
          {
            name: 'Scenario Wall',
            typeLine: 'Creature — Wall',
            manaCost: '{1}{W}',
            oracleText: 'Defender',
            power: '0',
            toughness: '4',
          },
          {
            name: 'Scenario Bear',
            typeLine: 'Creature — Bear',
            manaCost: '{1}{G}',
            power: '2',
            toughness: '2',
          },
        ],
        scenarios: [
          {
            id: 'wall-dies',
            title:
              'Rampart Architect: your defender creature dies, so you may search for a basic land',
            clauses: [2],
            instructions: [
              'Rampart Architect: your defender creature dies, so you may search for a basic land',
            ],
            expectedOutcome:
              'Rampart Architect: your defender creature dies, so you may search for a basic land',
            seats: {
              P1: {
                hand: ['Scenario Smite'],
                libraryTop: ['Forest'],
                battlefield: ['Rampart Architect', 'Scenario Wall', 'Swamp'],
              },
            },
            script: [
              { player: 'P1', choose: '/^Cast Scenario Smite/', targets: ['Scenario Wall'] },
              { player: 'P1', choose: 'Yes' },
              { player: 'P1', choose: '/Forest/' },
            ],
            expect: [
              { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Wall'] } },
              { tapped: { card: 'Forest', equals: true, player: 'P1' } },
            ],
          },
          {
            id: 'bear-dies',
            title: 'Rampart Architect: a creature without defender dying does nothing',
            clauses: [2],
            instructions: ['Rampart Architect: a creature without defender dying does nothing'],
            expectedOutcome: 'Rampart Architect: a creature without defender dying does nothing',
            seats: {
              P1: {
                hand: ['Scenario Smite'],
                libraryTop: ['Forest'],
                battlefield: ['Rampart Architect', 'Scenario Bear', 'Swamp'],
              },
            },
            script: [
              { player: 'P1', choose: '/^Cast Scenario Smite/', targets: ['Scenario Bear'] },
            ],
            expect: [{ zone: { player: 'P1', zone: 'battlefield', lacks: ['Forest'] } }],
          },
        ],
      },
      'Rampart Architect',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
  it('batch27-ulvenwald-observer-toughness-dies', () => {
    // A creature with toughness 4 or greater dying draws; a smaller one does not.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Ulvenwald Observer',
        supportCards: [
          {
            name: 'Scenario Smite',
            typeLine: 'Instant',
            manaCost: '{B}',
            oracleText: 'Destroy target creature.',
          },
          {
            name: 'Scenario Tower',
            typeLine: 'Creature — Golem',
            manaCost: '{3}',
            power: '1',
            toughness: '4',
          },
          {
            name: 'Scenario Bear',
            typeLine: 'Creature — Bear',
            manaCost: '{1}{G}',
            power: '2',
            toughness: '2',
          },
          {
            name: 'Scenario Page',
            typeLine: 'Sorcery',
            manaCost: '{U}',
            oracleText: 'Draw a card.',
          },
        ],
        scenarios: [
          {
            id: 'tower-dies',
            title: 'Ulvenwald Observer: a toughness-4 creature you control dies, so you draw',
            clauses: [1],
            instructions: [
              'Ulvenwald Observer: a toughness-4 creature you control dies, so you draw',
            ],
            expectedOutcome:
              'Ulvenwald Observer: a toughness-4 creature you control dies, so you draw',
            seats: {
              P1: {
                hand: ['Scenario Smite'],
                libraryTop: ['Scenario Page'],
                battlefield: ['Ulvenwald Observer', 'Scenario Tower', 'Swamp'],
              },
            },
            script: [
              { player: 'P1', choose: '/^Cast Scenario Smite/', targets: ['Scenario Tower'] },
            ],
            expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Page'] } }],
          },
          {
            id: 'bear-dies',
            title: 'Ulvenwald Observer: a toughness-2 creature dying draws nothing',
            clauses: [1],
            instructions: ['Ulvenwald Observer: a toughness-2 creature dying draws nothing'],
            expectedOutcome: 'Ulvenwald Observer: a toughness-2 creature dying draws nothing',
            seats: {
              P1: {
                hand: ['Scenario Smite'],
                libraryTop: ['Scenario Page'],
                battlefield: ['Ulvenwald Observer', 'Scenario Bear', 'Swamp'],
              },
            },
            script: [
              { player: 'P1', choose: '/^Cast Scenario Smite/', targets: ['Scenario Bear'] },
            ],
            expect: [{ zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Page'] } }],
          },
        ],
      },
      'Ulvenwald Observer',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
  it('batch27-corrupt-gains-only-damage-dealt', () => {
    // Corrupt gains life equal to the damage actually dealt: none when it is prevented.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Corrupt',
        supportCards: [
          {
            name: 'Scenario Guardian',
            typeLine: 'Creature — Knight',
            manaCost: '{1}{W}',
            oracleText: 'Prevent all damage that would be dealt to creatures you control.',
            power: '2',
            toughness: '2',
          },
          {
            name: 'Scenario Bear',
            typeLine: 'Creature — Bear',
            manaCost: '{1}{G}',
            power: '2',
            toughness: '2',
          },
        ],
        scenarios: [
          {
            id: 'dealt',
            title: 'Corrupt: 6 damage to a creature with 6 Swamps, and you gain 6',
            clauses: [1, 2],
            instructions: ['Corrupt: 6 damage to a creature with 6 Swamps, and you gain 6'],
            expectedOutcome: 'Corrupt: 6 damage to a creature with 6 Swamps, and you gain 6',
            seats: {
              P1: {
                hand: ['Corrupt'],
                battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'],
              },
              P2: { battlefield: ['Scenario Bear'] },
            },
            script: [{ player: 'P1', choose: '/^Cast Corrupt/', targets: ['Scenario Bear'] }],
            expect: [
              { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear'] } },
              { life: { player: 'P1', equals: 46 } },
            ],
          },
          {
            id: 'prevented',
            title: 'Corrupt: the damage to the creature is prevented, so you gain nothing',
            clauses: [1, 2],
            instructions: ['Corrupt: the damage to the creature is prevented, so you gain nothing'],
            expectedOutcome:
              'Corrupt: the damage to the creature is prevented, so you gain nothing',
            seats: {
              P1: {
                hand: ['Corrupt'],
                battlefield: ['Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp', 'Swamp'],
              },
              P2: { battlefield: ['Scenario Guardian', 'Scenario Bear'] },
            },
            script: [{ player: 'P1', choose: '/^Cast Corrupt/', targets: ['Scenario Bear'] }],
            expect: [
              { zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Bear'] } },
              { life: { player: 'P1', equals: 40 } },
            ],
          },
        ],
      },
      'Corrupt',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
  it('batch27-shield-sphere-blocks', () => {
    // Shield Sphere gets a -0/-1 counter when it blocks.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Shield Sphere',
        supportCards: [
          {
            name: 'Scenario Bear',
            typeLine: 'Creature — Bear',
            manaCost: '{1}{G}',
            power: '2',
            toughness: '2',
          },
        ],
        scenarios: [
          {
            id: 'blocks',
            title: 'Shield Sphere blocks and gets a -0/-1 counter',
            clauses: [2],
            instructions: ['Shield Sphere blocks and gets a -0/-1 counter'],
            expectedOutcome: 'Shield Sphere blocks and gets a -0/-1 counter',
            turn: { player: 'P2' },
            continue: { throughCombat: true },
            seats: {
              P1: { battlefield: ['Shield Sphere'] },
              P2: { battlefield: ['Scenario Bear'] },
            },
            script: [
              { player: 'P2', choose: 'Declare attackers', targets: ['P1'] },
              { player: 'P1', choose: 'Declare blockers', targets: ['Scenario Bear'] },
            ],
            expect: [
              { counters: { card: 'Shield Sphere', counter: '-0/-1', equals: 1, player: 'P1' } },
            ],
          },
        ],
      },
      'Shield Sphere',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
});
