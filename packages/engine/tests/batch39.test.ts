/**
 * Batch 39 readings:
 * - "Create a number of tapped Treasure tokens equal to the amount of excess damage dealt to that
 *   creature this way" (Hell to Pay), "If excess damage was dealt to a permanent this way, create
 *   that many tapped Treasure tokens" (Bottle-Cap Blast): excess damage is the damage beyond
 *   what was lethal (CR 120.4a, 120.10): for a creature, toughness minus damage already marked
 *   (1 with deathtouch); for a planeswalker or battle, its loyalty or defense; from any source the
 *   instruction names (Windswift Slice). Damage to a player is never excess.
 * - "Whenever one or more +1/+1 counters are put on another creature you control, …" (Enduring
 *   Scalelord).
 * - "Whenever you cast an instant, sorcery, or Wizard spell, …" (Rockslide Sorcerer).
 * - "Tap an untapped Gate you control" (Heap Gate) and "Tap three untapped Elves you control"
 *   (Heritage Druid) costs: an untapped permanent other than one the {T} cost taps; without
 *   {T}, summoning-sick creatures and the source itself can pay (CR 302.6).
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch39-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Sorcery', types = ['Sorcery']) =>
  interpretCard({
    ...pinned('Hell to Pay'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    subtypes: [],
    manaCost: '{R}',
  } as OracleCard);

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{1}{G}',
  power: '2',
  toughness: '2',
};
const walker = {
  name: 'Scenario Walker',
  typeLine: 'Planeswalker — Test',
  manaCost: '{2}',
  loyalty: '3',
};
const ogre = {
  name: 'Scenario Ogre',
  typeLine: 'Creature — Ogre',
  manaCost: '{2}{R}',
  power: '3',
  toughness: '3',
};
const battle = {
  name: 'Scenario Battle',
  typeLine: 'Battle — Siege',
  manaCost: '{2}',
  defense: '3',
};
const growth = {
  name: 'Scenario Growth',
  typeLine: 'Sorcery',
  manaCost: '{G}',
  oracleText: 'Put a +1/+1 counter on target creature.',
};
const spark = {
  name: 'Scenario Spark',
  typeLine: 'Instant',
  manaCost: '{R}',
  oracleText: 'Scenario Spark deals 1 damage to target creature.',
};
const elf = {
  name: 'Scenario Elf',
  typeLine: 'Creature — Elf',
  manaCost: '{G}',
  power: '1',
  toughness: '1',
};
const gate = { name: 'Scenario Gate', typeLine: 'Land — Gate', oracleText: '{T}: Add {C}.' };

/** Run one inline scenario for `card` through the production engine; return its failures. */
function play(
  card: string,
  scenario: { seats: unknown; script: unknown[]; expect: unknown[] },
  supportCards: unknown[] = [bear],
): string[] {
  const entry = {
    id: 'inline',
    title: `${card}: inline`,
    clauses: [1],
    instructions: ['inline'],
    expectedOutcome: 'inline',
    ...scenario,
  };
  const file = parseCardScenarioFile(
    { schemaVersion: 1, card, supportCards, scenarios: [entry] },
    'batch39.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

const mountains = (n: number) => Array.from({ length: n }, () => 'Mountain');

describe('batch 39', () => {
  it('batch39-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('hell-to-pay-counts-damage-already-marked — a 2/2 with 1 damage takes X=3, so 2 is excess', () => {
    expect(
      play(
        'Hell to Pay',
        {
          seats: {
            P1: { hand: ['Scenario Spark', 'Hell to Pay'], battlefield: mountains(5) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Spark/', targets: ['Scenario Bear'] },
            {
              player: 'P1',
              choose: '/^Cast Hell to Pay .* with X=3$/',
              targets: ['Scenario Bear'],
            },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'battlefield', has: ['Treasure', 'Treasure'] } },
            { event: { type: 'tokenCreated', count: 2 } },
          ],
        },
        [bear, spark],
      ),
    ).toEqual([]);
  });

  it('hell-to-pay-treasures-enter-tapped — the Treasures it makes are tapped', () => {
    expect(
      play('Hell to Pay', {
        seats: {
          P1: { hand: ['Hell to Pay'], battlefield: mountains(4) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [
          { player: 'P1', choose: '/^Cast Hell to Pay .* with X=3$/', targets: ['Scenario Bear'] },
        ],
        expect: [{ tapped: { card: 'Treasure', player: 'P1', equals: true } }],
      }),
    ).toEqual([]);
  });

  it('bottle-cap-blast-player-damage-is-not-excess — 5 damage to a player makes no Treasure', () => {
    expect(
      play('Bottle-Cap Blast', {
        seats: { P1: { hand: ['Bottle-Cap Blast'], battlefield: mountains(5) } },
        script: [{ player: 'P1', choose: '/^Cast Bottle-Cap Blast/', targets: ['P2'] }],
        expect: [
          { life: { player: 'P2', equals: 35 } },
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Treasure'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('bottle-cap-blast-planeswalker-excess-is-beyond-loyalty — 5 damage to a 3-loyalty planeswalker makes 2 Treasures', () => {
    expect(
      play(
        'Bottle-Cap Blast',
        {
          seats: {
            P1: { hand: ['Bottle-Cap Blast'], battlefield: mountains(5) },
            P2: { battlefield: ['Scenario Walker'] },
          },
          script: [
            { player: 'P1', choose: '/^Cast Bottle-Cap Blast/', targets: ['Scenario Walker'] },
          ],
          expect: [
            { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Walker'] } },
            { event: { type: 'tokenCreated', count: 2 } },
          ],
        },
        [walker],
      ),
    ).toEqual([]);
  });

  it('bottle-cap-blast-creature-excess — 5 damage to a 2/2 makes 3 Treasures', () => {
    expect(
      play('Bottle-Cap Blast', {
        seats: {
          P1: { hand: ['Bottle-Cap Blast'], battlefield: mountains(5) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [{ player: 'P1', choose: '/^Cast Bottle-Cap Blast/', targets: ['Scenario Bear'] }],
        expect: [{ event: { type: 'tokenCreated', count: 3 } }],
      }),
    ).toEqual([]);
  });

  it('windswift-slice-counts-excess-from-another-source — the excess damage your creature deals this way makes Elf Warriors', () => {
    expect(
      play(
        'Windswift Slice',
        {
          seats: {
            P1: {
              hand: ['Windswift Slice'],
              battlefield: ['Scenario Ogre', 'Forest', 'Forest', 'Forest'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            {
              player: 'P1',
              choose: '/^Cast Windswift Slice/',
              targets: ['Scenario Ogre', 'Scenario Bear'],
            },
          ],
          expect: [
            { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear'] } },
            { zone: { player: 'P1', zone: 'battlefield', has: ['Elf Warrior'] } },
            { event: { type: 'tokenCreated', count: 1 } },
          ],
        },
        [bear, ogre],
      ),
    ).toEqual([]);
  });

  it('bottle-cap-blast-battle-excess-is-beyond-defense — 5 damage to a battle with 3 defense makes 2 Treasures', () => {
    expect(
      play(
        'Bottle-Cap Blast',
        {
          seats: {
            P1: { hand: ['Bottle-Cap Blast'], battlefield: mountains(5) },
            P2: { battlefield: ['Scenario Battle'] },
          },
          script: [
            { player: 'P2', choose: '/^P3 protects/' },
            { player: 'P1', choose: '/^Cast Bottle-Cap Blast/', targets: ['Scenario Battle'] },
          ],
          expect: [{ event: { type: 'tokenCreated', count: 2 } }],
        },
        [battle],
      ),
    ).toEqual([]);
  });

  it('enduring-scalelord-opponents-creature-no-trigger — a counter on an opponent’s creature does not trigger Enduring Scalelord', () => {
    expect(
      play(
        'Enduring Scalelord',
        {
          seats: {
            P1: { hand: ['Scenario Growth'], battlefield: ['Enduring Scalelord', 'Forest'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [{ player: 'P1', choose: '/^Cast Scenario Growth/', targets: ['Scenario Bear'] }],
          expect: [
            { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 1, player: 'P2' } },
            {
              counters: { card: 'Enduring Scalelord', counter: '+1/+1', equals: 0, player: 'P1' },
            },
          ],
        },
        [bear, growth],
      ),
    ).toEqual([]);
  });

  it('enduring-scalelord-may-decline — declining leaves Enduring Scalelord without a counter', () => {
    expect(
      play(
        'Enduring Scalelord',
        {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: ['Enduring Scalelord', 'Scenario Bear', 'Forest'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Growth/', targets: ['Scenario Bear'] },
            { player: 'P1', choose: 'No' },
          ],
          expect: [
            {
              counters: { card: 'Enduring Scalelord', counter: '+1/+1', equals: 0, player: 'P1' },
            },
          ],
        },
        [bear, growth],
      ),
    ).toEqual([]);
  });

  it('rockslide-sorcerer-sorcery-triggers — casting a sorcery deals 1 damage too', () => {
    expect(
      play(
        'Rockslide Sorcerer',
        {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: ['Rockslide Sorcerer', 'Scenario Bear', 'Forest'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Growth/', targets: ['Scenario Bear'] },
            { player: 'P1', choose: '/^Targets for Rockslide Sorcerer/', targets: ['P2'] },
          ],
          expect: [{ life: { player: 'P2', equals: 39 } }],
        },
        [bear, growth],
      ),
    ).toEqual([]);
  });

  it('heap-gate-cannot-tap-itself-for-the-gate-cost — with no other Gate, the Treasure ability is not offered', () => {
    expect(() =>
      play(
        'Heap Gate',
        {
          seats: { P1: { battlefield: ['Heap Gate', 'Plains', 'Plains'] } },
          script: [{ player: 'P1', choose: '/Create a Treasure token/' }],
          expect: [],
        },
        [gate],
      ),
    ).toThrow(/unused step/);
  });

  it('heritage-druid-taps-summoning-sick-elves-and-itself — three new Elves, Heritage Druid among them, pay its cost', () => {
    expect(
      play(
        'Heritage Druid',
        {
          seats: {
            P1: {
              hand: ['Heritage Druid', 'Scenario Elf', 'Scenario Elf', 'Scenario Bear'],
              battlefield: ['Forest', 'Forest', 'Forest'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Heritage Druid/' },
            { player: 'P1', choose: '/^Cast Scenario Elf/' },
            { player: 'P1', choose: '/^Cast Scenario Elf/' },
            { player: 'P1', choose: '/^Cast Scenario Bear/' },
            { player: 'P1', choose: 'Tap Heritage Druid' },
            { player: 'P1', choose: 'Tap Scenario Elf' },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Bear'] } },
            { tapped: { card: 'Heritage Druid', player: 'P1', equals: true } },
          ],
        },
        [bear, elf],
      ),
    ).toEqual([]);
  });

  it('batch39-refusals — shapes Hell to Pay, Enduring Scalelord, Rockslide Sorcerer and Heap Gate do not cover stay unread', () => {
    for (const [text, typeLine, types] of [
      // Excess damage with no damage before it, or counted for something other than tokens.
      [
        'Draw a card. Create a number of Treasure tokens equal to the amount of excess damage dealt this way.',
        'Sorcery',
        ['Sorcery'],
      ],
      [
        'Probe deals 3 damage to target creature. If excess damage was dealt to a permanent this way, draw that many cards.',
        'Sorcery',
        ['Sorcery'],
      ],
      // A counter type the trigger head can't name.
      [
        'Whenever one or more counters of any kind are put on another creature you control, draw a card.',
        'Creature — Dragon',
        ['Creature'],
      ],
      // Four card types in one cast filter.
      [
        'Whenever you cast an instant, sorcery, artifact, or Wizard spell, draw a card.',
        'Creature — Human',
        ['Creature'],
      ],
      // Tapping more than ten.
      ['Tap eleven untapped Elves you control: Add {G}.', 'Creature — Elf', ['Creature']],
    ] as const) {
      expect(probe(text, typeLine, [...types]).unmodeledReasons, text).not.toEqual([]);
    }
  });

  it('batch39-ir', () => {
    expect(interpretCard(pinned('Hell to Pay')).spellAbility?.effects[1]).toMatchObject({
      op: 'createToken',
      count: { kind: 'excessDamageDealtThisWay' },
      tapped: true,
    });
    expect(interpretCard(pinned('Bottle-Cap Blast')).spellAbility?.effects[1]).toMatchObject({
      op: 'createToken',
      count: { kind: 'excessDamageDealtThisWay' },
      tapped: true,
    });
    expect(interpretCard(pinned('Enduring Scalelord')).triggers[0]?.trigger).toEqual({
      when: 'countersPut',
      subject: {
        kind: 'permanent',
        selector: {
          kind: 'allOf',
          of: [
            { kind: 'other' },
            { kind: 'controller', who: 'you' },
            { kind: 'type', value: 'Creature' },
          ],
        },
      },
      counter: '+1/+1',
    });
    expect(interpretCard(pinned('Heritage Druid')).manaAbilities[0]?.costs).toEqual([
      {
        kind: 'tapOthers',
        selector: {
          kind: 'allOf',
          of: [
            { kind: 'subtype', value: 'Elf' },
            { kind: 'controller', who: 'you' },
          ],
        },
        count: 3,
        allowSelf: true,
      },
    ]);
  });
});
