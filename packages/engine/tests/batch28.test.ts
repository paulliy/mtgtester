/**
 * Batch 28 readings:
 * - "As long as <condition>, <static>" (Thraben Doomsayer, Shimmer Dragon, Quest for the Goblin
 *   Lord, Angelic Field Marshal): each static carries the condition, checked whenever the layer
 *   system gathers static effects (CR 611.3a). A body that starts with a pronoun bound by the
 *   condition ("it has hexproof", Champion's Helm) stays unparsed.
 * - "~ can't attack or block unless <condition>" (Rhonas, Topiary Stomper, Bontu): a restriction of
 *   the creature itself, read as attackers or blockers are declared (CR 508.1c, 509.1b).
 * - Pump keyword lists and a fronted "Until end of turn," (Overprotect, Armor of Shadows).
 * - "You may sacrifice another creature. When you do, …" (Cavalier of Night, CR 603.12) and
 *   "… If you do, …" (High-Society Hunter).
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
  readFileSync(new URL('./fixtures/batch28-oracle.json', import.meta.url), 'utf8'),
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

describe('batch 28', () => {
  it('batch28-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch28-refusals', () => {
    // "it" names no creature the condition mentions, so the reading can't bind it.
    expect(
      probe('As long as you control an artifact, it has hexproof.', 'Artifact — Equipment', [
        'Artifact',
      ]).modeled,
    ).toBe(false);
    // "Other" than the Mountain that entered (Valakut), not other than the source.
    expect(
      probe(
        'Whenever a Mountain you control enters, if you control at least five other Mountains, you may have this land deal 3 damage to any target.',
        'Land',
        ['Land'],
      ).triggers[0]?.trigger?.condition,
    ).toMatchObject({ kind: 'countPermanents', n: 5, exceptTriggerObject: true });
    // A condition about whom it attacks is a different rule.
    expect(probe("~ can't attack unless defending player controls an Island.").modeled).toBe(false);
    // The follow-up reads the sacrificed creature; without one named, "that creature" binds nothing.
    expect(
      probe(
        "When this creature enters, you may discard a card. If you do, you gain X life and draw X cards, where X is that creature's power.",
      ).modeled,
    ).toBe(false);
  });

  it('batch28-conditional-static-rechecked', () => {
    // At 6 life the Bear is 2/2; losing 1 life turns Thraben Doomsayer's fateful hour on.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Thraben Doomsayer',
        supportCards: [
          bear,
          {
            name: 'Scenario Pact',
            typeLine: 'Sorcery',
            manaCost: '{W}',
            oracleText: 'You lose 1 life.',
          },
        ],
        scenarios: [
          {
            id: 'falls-to-five',
            title: 'Thraben Doomsayer: dropping to 5 life turns the bonus on',
            clauses: [2],
            instructions: ['At 6 life, cast Scenario Pact to lose 1 life.'],
            expectedOutcome: 'Scenario Bear becomes 4/4.',
            seats: {
              P1: {
                life: 6,
                hand: ['Scenario Pact'],
                battlefield: ['Thraben Doomsayer', 'Scenario Bear', 'Plains'],
              },
            },
            script: [{ player: 'P1', choose: '/^Cast Scenario Pact/' }],
            expect: [
              { life: { player: 'P1', equals: 5 } },
              { stats: { card: 'Scenario Bear', power: 4, toughness: 4, player: 'P1' } },
            ],
          },
        ],
      },
      'Thraben Doomsayer',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });

  it('batch28-rhonas-attacks-only-with-a-big-friend', () => {
    // With Scenario Brute (4/4) Rhonas may attack; with only a 3-power Ogre it is not even offered
    // as an attacker (one attacker slot, the Ogre's).
    const brute = {
      name: 'Scenario Brute',
      typeLine: 'Creature — Giant',
      manaCost: '{3}{G}',
      power: '4',
      toughness: '4',
    };
    const ogre = {
      name: 'Scenario Ogre',
      typeLine: 'Creature — Ogre',
      manaCost: '{2}{R}',
      power: '3',
      toughness: '3',
    };
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Rhonas the Indomitable',
        supportCards: [brute, ogre],
        scenarios: [
          {
            id: 'with-brute',
            title: 'Rhonas attacks while you control Scenario Brute',
            clauses: [2],
            instructions: ['Attack P2 with Rhonas only.'],
            expectedOutcome: 'P2 takes 5.',
            seats: { P1: { battlefield: ['Rhonas the Indomitable', 'Scenario Brute'] }, P2: {} },
            script: [
              { player: 'P1', choose: 'Declare attackers', targets: ['P2', '__no_attack__'] },
            ],
            expect: [{ life: { player: 'P2', equals: 35 } }],
            continue: { throughCombat: true },
          },
          {
            id: 'with-ogre-only',
            title: "Rhonas can't attack with only a 3-power creature beside it",
            clauses: [2],
            instructions: ["Declare no attack with the Ogre; Rhonas isn't offered."],
            expectedOutcome: 'P2 stays at 40.',
            seats: { P1: { battlefield: ['Rhonas the Indomitable', 'Scenario Ogre'] }, P2: {} },
            script: [{ player: 'P1', choose: 'Declare attackers', targets: ['__no_attack__'] }],
            expect: [{ life: { player: 'P2', equals: 40 } }],
            continue: { throughCombat: true },
          },
        ],
      },
      'Rhonas the Indomitable',
    );
    for (const entry of file.scenarios)
      expect(scenarioFailures(runScenario(file, entry), entry), entry.id).toEqual([]);
  });
});
