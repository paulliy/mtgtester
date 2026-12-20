/**
 * Batch 47 readings:
 * - Myriad (CR 702.116a) granted as an ability: "another target creature you control gains haste
 *   and myriad until end of turn" (Duke Ulder Ravengard, Ironwill Forger, Mass of Mysteries,
 *   Firbolg Flutist's "It gains haste and myriad"), and statically, "Creatures you control have
 *   myriad" (Legion Loyalty) and "Equipped creature has myriad" (Blade of Selves). Each instance
 *   is its own attack trigger (CR 702.116b).
 * - "That creature doesn't untap during its controller's next untap step" (Abominable Treefolk,
 *   Skyline Cascade): the next untap step of whoever then controls it skips it, and the effect is
 *   used up by that step even if the permanent was already untapped.
 * - "Mill three cards. You may put a land card from among them into your hand. If you don't, put
 *   a +1/+1 counter on this creature." (Ainok Wayfarer, Blanchwood Prowler).
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch47-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...pinned('Ainok Wayfarer'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

function file(card: string, scenario: Record<string, unknown>, supportCards: unknown[]) {
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards,
      scenarios: [
        {
          id: 'inline',
          title: `${card}: inline`,
          clauses: [1],
          instructions: ['inline'],
          expectedOutcome: 'inline',
          ...scenario,
        },
      ],
    },
    'batch47.test.ts',
  );
  return { parsed, entry: parsed.scenarios[0]! };
}

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{G}',
  power: '2',
  toughness: '2',
};

const opsOf = (def: ReturnType<typeof interpretCard>) =>
  JSON.stringify([def.triggers, def.staticEffects, def.spellAbility]);

describe('batch 47', () => {
  it('batch47-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('duke-ulder-ravengard-myriad-grants — Duke Ulder Ravengard, Firbolg Flutist and Legion Loyalty grant myriad as an attack trigger', () => {
    for (const name of [
      'Duke Ulder Ravengard',
      'Ironwill Forger',
      'Mass of Mysteries',
      'Firbolg Flutist',
    ]) {
      const text = opsOf(interpretCard(pinned(name)));
      expect(text, name).toContain('"op":"grantAbilityUntilEot"');
      expect(text, name).toContain('"myriad":true');
    }
    for (const name of ['Legion Loyalty', 'Blade of Selves']) {
      const statics = interpretCard(pinned(name)).staticEffects;
      expect(statics, name).toHaveLength(1);
      expect(JSON.stringify(statics[0]?.op), name).toContain('"myriad":true');
      expect(statics[0]?.op.layer, name).toBe(6);
    }
  });

  it('abominable-treefolk-trigger-object-refused — Abominable Treefolk: "that creature" after a watched creature is not read', () => {
    // "Whenever a creature attacks": "that creature" could be the attacker, so only "it" reads.
    expect(
      probe(
        "Whenever a creature attacks, tap target creature. That creature doesn't untap during its controller's next untap step.",
      ).modeled,
    ).toBe(false);
    expect(
      probe(
        "Whenever a creature attacks, tap target creature. It doesn't untap during its controller's next untap step.",
      ).modeled,
    ).toBe(true);
  });

  it('skyline-cascade-used-up-when-untapped — Skyline Cascade (as Abominable Treefolk): an untapped creature uses the effect up in its next untap step', () => {
    const { parsed, entry } = file(
      'Skyline Cascade',
      {
        seats: { P1: { hand: ['Skyline Cascade'] }, P2: { battlefield: ['Scenario Bear'] } },
        script: [{ player: 'P1', choose: '/^Play Skyline Cascade/' }],
        expect: [{ tapped: { card: 'Scenario Bear', equals: false, player: 'P2' } }],
        continue: { throughPrecombatMains: 1 },
      },
      [bear],
    );
    const run = runScenario(parsed, entry);
    expect(scenarioFailures(run, entry)).toEqual([]);
    // `getState` returns the engine's own state; the public type omits these engine fields.
    const state = run.engine.getState() as unknown as {
      currentTurnPlayer: string;
      battlefield: { name: string; skipsNextUntap?: true }[];
    };
    expect(state.currentTurnPlayer).toBe('P2');
    const target = state.battlefield.find((permanent) => permanent.name === 'Scenario Bear');
    expect(target).toBeDefined();
    expect(target?.skipsNextUntap).toBeUndefined();
  });

  it('ainok-wayfarer-no-land-counter — Ainok Wayfarer: with no land milled, it gets the counter', () => {
    const { parsed, entry } = file(
      'Ainok Wayfarer',
      {
        seats: {
          P1: {
            battlefield: ['Forest', 'Forest'],
            hand: ['Ainok Wayfarer'],
            libraryTop: ['Scenario Bear', 'Scenario Bear', 'Scenario Bear'],
          },
        },
        script: [{ player: 'P1', choose: '/^Cast Ainok Wayfarer/' }],
        expect: [
          { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Bear'] } },
          { stats: { card: 'Ainok Wayfarer', power: 2, toughness: 2, player: 'P1' } },
        ],
      },
      [bear],
    );
    expect(scenarioFailures(runScenario(parsed, entry), entry)).toEqual([]);
  });

  it('corporeal-projection-overload — Corporeal Projection overloaded gives each creature you control myriad', () => {
    const { parsed, entry } = file(
      'Corporeal Projection',
      {
        seats: {
          P1: {
            battlefield: [
              'Island',
              'Island',
              'Mountain',
              'Mountain',
              'Mountain',
              'Mountain',
              'Mountain',
              'Scenario Bear',
            ],
            hand: ['Corporeal Projection'],
          },
        },
        script: [
          { player: 'P1', choose: '/^Cast Corporeal Projection.*[Oo]verload/' },
          { player: 'P1', choose: 'Declare attackers', targets: ['P2'] },
          { player: 'P1', choose: 'Create a copy attacking P3' },
          { player: 'P1', choose: 'Create a copy attacking P4' },
        ],
        expect: [
          { life: { player: 'P2', equals: 38 } },
          { life: { player: 'P3', equals: 38 } },
          { life: { player: 'P4', equals: 38 } },
        ],
        continue: { throughCombat: true, toPostcombatMain: true },
      },
      [bear],
    );
    expect(scenarioFailures(runScenario(parsed, entry), entry)).toEqual([]);
    const overload = interpretCard(pinned('Corporeal Projection')).alternativeCasts?.[0];
    expect(overload?.ability?.targets).toEqual([]);
    expect(overload?.ability?.effects.map((effect) => effect.op)).toEqual([
      'grantAbilityEachUntilEot',
    ]);
  });

  it('ainok-wayfarer-noncreature-refused — Ainok Wayfarer: "this creature" on a card that is not a creature is not read', () => {
    expect(
      probe(
        "Mill three cards. You may put a land card from among them into your hand. If you don't, put a +1/+1 counter on this creature.",
        'Sorcery',
        ['Sorcery'],
      ).modeled,
    ).toBe(false);
  });
});
