/**
 * Batch 24 readings:
 * - "Counter target spell. Its controller can't cast spells this turn." (Render Silent) and
 *   "… ~ deals 2 damage to that spell's controller" (Ionize): the countered spell's controller,
 *   last known (CR 608.2h). The prohibition binds that player only, until the turn ends.
 * - "Enchanted creature gets +2/+2, has vigilance, and can't attack you or planeswalkers you
 *   control" (the Vows): an anthem on the enchanted creature plus an attack restriction about
 *   attacks on the Aura's controller (CR 508.1c).
 * - "Destroy all creatures with no counters on them" (Damning Verdict, any counter kind) and
 *   "Destroy all creatures you don't control. They can't be regenerated." (Plague Wind).
 * The normal cast paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { loadScenarioFile, runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch24-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{1}{G}',
  power: '2',
  toughness: '2',
};

describe('batch 24', () => {
  it('batch24-parse', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.unmodeledReasons, card.name).toEqual([]);
    }
    // The adventure face of Fang Dragon reads the same "you don't control" mass subject.
    const fang = (
      JSON.parse(
        readFileSync(
          new URL('./fixtures/selected-spell-faces-oracle.json', import.meta.url),
          'utf8',
        ),
      ) as { cards: { card: OracleCard }[] }
    ).cards.find(({ card }) => card.name === 'Fang Dragon // Forktail Sweep')!.card;
    const sweep = interpretCard(fang);
    expect(sweep.modeled).toBe(true);
    expect(JSON.stringify(sweep.alternativeCasts)).toContain(
      '"op":"damageEach","selector":{"kind":"allOf","of":[{"kind":"not","of":{"kind":"controller","who":"you"}},{"kind":"type","value":"Creature"}]}',
    );
  });

  it('batch24-render-silent-blocks-later-sorcery', () => {
    // After Render Silent resolves, P2 (whose spell it countered) can't cast the sorcery that
    // was castable before: the extra script step is never offered.
    const file = loadScenarioFile(new URL('./scenarios/render-silent.json', import.meta.url));
    const base = file.scenarios[0]!;
    const entry = {
      ...base,
      script: [...base.script, { player: 'P2' as const, choose: '/^Cast Scenario Study/' }],
    };
    expect(() => runScenario(file, entry)).toThrow(/unused step/);
  });

  it('batch24-vow-restricts-attacks-on-its-controller', () => {
    const file = loadScenarioFile(new URL('./scenarios/vow-of-duty.json', import.meta.url));
    const base = file.scenarios[1]!;
    const entry = {
      ...base,
      script: [
        base.script[0]!,
        { player: 'P2' as const, choose: 'Declare attackers', targets: ['P1'] },
      ],
    };
    expect(() => runScenario(file, entry)).toThrow(/names "P1", which matches 0 of/);
  });

  it('batch24-ionize-damages-spell-controller', () => {
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Ionize',
        supportCards: [bear],
        scenarios: [
          {
            id: 'ionize-counters-and-burns',
            title: "Ionize: counters the spell and deals 2 damage to that spell's controller",
            clauses: [1],
            instructions: ['P2 casts Scenario Bear; P1 responds with Ionize targeting it.'],
            expectedOutcome: 'Scenario Bear is countered and P2 goes to 38.',
            turn: { player: 'P2' },
            seats: {
              P1: { hand: ['Ionize'], battlefield: ['Island', 'Mountain', 'Mountain'] },
              P2: { hand: ['Scenario Bear'], battlefield: ['Forest', 'Forest'] },
            },
            script: [
              { player: 'P2', choose: '/^Cast Scenario Bear/' },
              { player: 'P1', choose: '/^Cast Ionize/', targets: ['Scenario Bear'] },
            ],
            expect: [
              { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear'] } },
              { life: { player: 'P2', equals: 38 } },
              { life: { player: 'P1', equals: 40 } },
            ],
          },
        ],
      },
      'Ionize',
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('batch24-plague-wind-spares-yours', () => {
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Plague Wind',
        supportCards: [bear],
        scenarios: [
          {
            id: 'plague-wind-destroys-only-others',
            title: "Plague Wind: destroys only creatures you don't control",
            clauses: [1],
            instructions: ['Cast Plague Wind. P1, P2 and P3 each control a Scenario Bear.'],
            expectedOutcome: "P2's and P3's Bears die; P1's survives.",
            seats: {
              P1: {
                hand: ['Plague Wind'],
                battlefield: [
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Swamp',
                  'Scenario Bear',
                ],
              },
              P2: { battlefield: ['Scenario Bear'] },
              P3: { battlefield: ['Scenario Bear'] },
            },
            script: [{ player: 'P1', choose: '/^Cast Plague Wind/' }],
            expect: [
              { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear'] } },
              { zone: { player: 'P3', zone: 'graveyard', has: ['Scenario Bear'] } },
              { zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Bear'] } },
            ],
          },
        ],
      },
      'Plague Wind',
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });
});
