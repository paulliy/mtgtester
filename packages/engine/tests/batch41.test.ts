/**
 * Batch 41 readings:
 * - "You may cast target instant card [with mana value N or less] from your graveyard without
 *   paying its mana cost. If that spell would be put into your graveyard, exile it instead."
 *   (Torrential Gearhulk, Goblin Dark-Dwellers): cast while the trigger resolves (CR 608.2g).
 * - "… gains flashback until end of turn. The flashback cost is equal to its mana cost." for a
 *   target card (Snapcaster Mage) or each instant and sorcery card (Past in Flames), CR 702.34:
 *   the card is exiled as it leaves the stack, and the grant ends at cleanup or when the card
 *   leaves the graveyard (CR 400.7).
 * - "Target player mills half their library, rounded down/up" (Traumatize, Fleet Swallower).
 * - Heroic: "Whenever you cast a spell that targets this creature" (Hero of Iroas), any of the
 *   spell's announced targets, "up to N" ones included.
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch41-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Creature — Elf', types = ['Creature']) =>
  interpretCard({
    ...pinned('Hero of Iroas'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    subtypes: [],
    manaCost: '{G}',
  } as OracleCard);

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{1}{G}',
  power: '2',
  toughness: '2',
};
const bolt = {
  name: 'Scenario Bolt',
  typeLine: 'Instant',
  manaCost: '{R}',
  oracleText: 'Scenario Bolt deals 3 damage to any target.',
};
const balm = {
  name: 'Scenario Balm',
  typeLine: 'Instant',
  manaCost: '{W}',
  oracleText: 'You gain 3 life.',
};
const big = {
  name: 'Scenario Big Balm',
  typeLine: 'Instant',
  manaCost: '{3}{W}',
  oracleText: 'You gain 3 life.',
};
const jab = {
  name: 'Scenario Jab',
  typeLine: 'Sorcery',
  manaCost: '{R}',
  oracleText: 'Scenario Jab deals 1 damage to any target.\nRetrace',
};
const relic = { name: 'Scenario Relic', typeLine: 'Artifact', manaCost: '{1}' };
const sparks = {
  name: 'Scenario Sparks',
  typeLine: 'Sorcery',
  manaCost: '{R}',
  oracleText: 'Scenario Sparks deals 1 damage to each of up to two target creatures.',
};

/** Run one inline scenario for `card` through the production engine; return its failures. */
function play(
  card: string,
  scenario: { seats: unknown; script: unknown[]; expect: unknown[]; continue?: unknown },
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
    'batch41.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

const mountains = (n: number) => Array.from({ length: n }, () => 'Mountain');
const islands = (n: number) => Array.from({ length: n }, () => 'Island');

describe('batch 41', () => {
  it('batch41-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('torrential-gearhulk-may-decline — declining leaves the instant in the graveyard', () => {
    expect(
      play(
        'Torrential Gearhulk',
        {
          seats: {
            P1: {
              hand: ['Torrential Gearhulk'],
              graveyard: ['Scenario Balm'],
              battlefield: islands(6),
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Torrential Gearhulk/' },
            { player: 'P1', choose: 'No' },
          ],
          expect: [
            { life: { player: 'P1', equals: 40 } },
            { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Balm'] } },
          ],
        },
        [balm],
      ),
    ).toEqual([]);
  });

  it('goblin-dark-dwellers-mana-value-bound — a mana value 4 instant is not a legal target', () => {
    expect(() =>
      play(
        'Goblin Dark-Dwellers',
        {
          seats: {
            P1: {
              hand: ['Goblin Dark-Dwellers'],
              graveyard: ['Scenario Big Balm'],
              battlefield: mountains(5),
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Goblin Dark-Dwellers/' },
            { player: 'P1', choose: 'Yes' },
          ],
          expect: [],
        },
        [big],
      ),
    ).toThrow(/unused step/);
  });

  it('goblin-dark-dwellers-casts-free — a mana value 1 instant is cast free and exiled', () => {
    expect(
      play(
        'Goblin Dark-Dwellers',
        {
          seats: {
            P1: {
              hand: ['Goblin Dark-Dwellers'],
              graveyard: ['Scenario Balm'],
              battlefield: mountains(5),
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Goblin Dark-Dwellers/' },
            { player: 'P1', choose: 'Yes' },
          ],
          expect: [
            { life: { player: 'P1', equals: 43 } },
            { zone: { player: 'P1', zone: 'exile', has: ['Scenario Balm'] } },
          ],
        },
        [balm],
      ),
    ).toEqual([]);
  });

  it('snapcaster-mage-flashback-ends-at-end-of-turn — on your next turn the instant has no flashback', () => {
    expect(() =>
      play(
        'Snapcaster Mage',
        {
          seats: {
            P1: {
              hand: ['Snapcaster Mage'],
              graveyard: ['Scenario Bolt'],
              battlefield: ['Island', 'Island', { card: 'Mountain', tapped: true }],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Snapcaster Mage/' },
            { player: 'P1', choose: '/Cast Scenario Bolt/', targets: ['P2'] },
          ],
          continue: { throughPrecombatMains: 4 },
          expect: [],
        },
        [bolt],
      ),
    ).toThrow(/unused step/);
  });

  it('snapcaster-mage-split-card-halves — a split card is cast from the graveyard as one half, for that half’s cost, then exiled', () => {
    expect(
      play(
        'Snapcaster Mage',
        {
          seats: {
            P1: {
              hand: ['Snapcaster Mage'],
              graveyard: ['Wear // Tear'],
              battlefield: ['Island', 'Island', 'Mountain', 'Mountain'],
            },
            P2: { battlefield: ['Scenario Relic'] },
          },
          script: [
            { player: 'P1', choose: '/^Cast Snapcaster Mage/' },
            { player: 'P1', choose: '/Cast Wear .* as Wear/', targets: ['Scenario Relic'] },
          ],
          expect: [
            { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Relic'] } },
            { zone: { player: 'P1', zone: 'exile', has: ['Wear // Tear'] } },
          ],
        },
        [relic],
      ),
    ).toEqual([]);
  });

  it('snapcaster-mage-split-card-never-fused — flashback does not offer the fused cast', () => {
    expect(() =>
      play(
        'Snapcaster Mage',
        {
          seats: {
            P1: {
              hand: ['Snapcaster Mage'],
              graveyard: ['Wear // Tear'],
              battlefield: ['Island', 'Island', 'Mountain', 'Mountain', 'Plains'],
            },
            P2: { battlefield: ['Scenario Relic'] },
          },
          script: [
            { player: 'P1', choose: '/^Cast Snapcaster Mage/' },
            { player: 'P1', choose: '/Cast Wear .* fused/' },
          ],
          expect: [],
        },
        [relic],
      ),
    ).toThrow(/unused step/);
  });

  it('snapcaster-mage-flashback-ends-when-cast-another-way — retraced back to the graveyard, it is a new card with no flashback', () => {
    expect(() =>
      play(
        'Snapcaster Mage',
        {
          seats: {
            P1: {
              hand: ['Snapcaster Mage', 'Mountain'],
              graveyard: ['Scenario Jab'],
              battlefield: ['Island', 'Island', 'Mountain', 'Mountain'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Snapcaster Mage/' },
            { player: 'P1', choose: '/Cast Scenario Jab.*retrace/i', targets: ['P2'] },
            { player: 'P1', choose: '/Cast Scenario Jab/', targets: ['P3'] },
          ],
          expect: [],
        },
        [jab],
      ),
    ).toThrow(/unused step/);
  });

  it('past-in-flames-each-instant-and-sorcery — both graveyard instants are cast with flashback and exiled', () => {
    expect(
      play(
        'Past in Flames',
        {
          seats: {
            P1: {
              hand: ['Past in Flames'],
              graveyard: ['Scenario Bolt', 'Scenario Balm'],
              battlefield: [...mountains(5), 'Plains'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Past in Flames/' },
            { player: 'P1', choose: '/Cast Scenario Bolt/', targets: ['P2'] },
            { player: 'P1', choose: '/Cast Scenario Balm/' },
          ],
          expect: [
            { life: { player: 'P2', equals: 37 } },
            { life: { player: 'P1', equals: 43 } },
            { zone: { player: 'P1', zone: 'exile', has: ['Scenario Bolt', 'Scenario Balm'] } },
          ],
        },
        [bolt, balm],
      ),
    ).toEqual([]);
  });

  it('past-in-flames-not-creature-cards — a creature card in the graveyard gets no flashback', () => {
    expect(() =>
      play(
        'Past in Flames',
        {
          seats: {
            P1: {
              hand: ['Past in Flames'],
              graveyard: ['Scenario Bear'],
              battlefield: [...mountains(4), 'Forest', 'Forest'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Past in Flames/' },
            { player: 'P1', choose: '/Cast Scenario Bear/' },
          ],
          expect: [],
        },
        [bear],
      ),
    ).toThrow(/unused step/);
  });

  it('fleet-swallower-rounds-up — an odd library mills one more than Traumatize would', () => {
    expect(
      play('Fleet Swallower', {
        seats: { P1: { battlefield: ['Fleet Swallower'] }, P2: { libraryTop: ['Island'] } },
        script: [
          { player: 'P1', choose: 'Declare attackers', targets: ['P2'] },
          { player: 'P1', choose: '/^Targets for Fleet Swallower/', targets: ['P2'] },
        ],
        continue: { throughCombat: true },
        // P2's library holds 25 cards: rounded up is 13 (Traumatize would mill 12).
        expect: [{ event: { type: 'mill', count: 13 } }],
      }),
    ).toEqual([]);
  });

  it('traumatize-rounds-down — the same 25-card library loses 12 cards', () => {
    expect(
      play('Traumatize', {
        seats: {
          P1: { hand: ['Traumatize'], battlefield: islands(5) },
          P2: { libraryTop: ['Island'] },
        },
        script: [{ player: 'P1', choose: '/^Cast Traumatize/', targets: ['P2'] }],
        expect: [{ event: { type: 'mill', count: 12 } }],
      }),
    ).toEqual([]);
  });

  it('hero-of-iroas-up-to-two-targets — an "up to two" target that includes it triggers heroic', () => {
    expect(
      play(
        'Hero of Iroas',
        {
          seats: {
            P1: {
              hand: ['Scenario Sparks'],
              battlefield: ['Hero of Iroas', 'Scenario Bear', 'Mountain'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Sparks/' },
            { player: 'P1', choose: 'Target Scenario Bear' },
            { player: 'P1', choose: 'Target Hero of Iroas' },
          ],
          expect: [
            { counters: { card: 'Hero of Iroas', counter: '+1/+1', equals: 1, player: 'P1' } },
            { zone: { player: 'P1', zone: 'graveyard', lacks: ['Hero of Iroas'] } },
          ],
        },
        [bear, sparks],
      ),
    ).toEqual([]);
  });

  it('batch41-refusals — shapes Torrential Gearhulk, Snapcaster Mage, Traumatize and Hero of Iroas do not cover stay unread', () => {
    for (const [text, typeLine, types] of [
      // A permanent card cast from the graveyard needs another rider (Scholar of the Lost Trove).
      [
        'When this creature enters, you may cast target artifact card from your graveyard without paying its mana cost.',
        'Creature — Human',
        ['Creature'],
      ],
      // Flashback with a cost other than its mana cost.
      [
        'When this creature enters, target instant card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost plus {2}.',
        'Creature — Human',
        ['Creature'],
      ],
      // A graveyard other than yours.
      [
        "When this creature enters, target instant card in an opponent's graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.",
        'Creature — Human',
        ['Creature'],
      ],
      // Mill a third.
      ['Target player mills a third of their library, rounded down.', 'Sorcery', ['Sorcery']],
      // "targets another creature".
      [
        'Whenever you cast a spell that targets another creature you control, draw a card.',
        'Creature — Human',
        ['Creature'],
      ],
    ] as const) {
      expect(probe(text, typeLine, [...types]).unmodeledReasons, text).not.toEqual([]);
    }
  });

  it('batch41-ir', () => {
    expect(interpretCard(pinned('Torrential Gearhulk')).triggers[0]).toMatchObject({
      optional: true,
      targets: [{ kind: 'cardInGraveyard', filter: { kind: 'type', value: 'Instant' } }],
      effects: [{ op: 'castTargetFromGraveyardFree', target: 0, exileInstead: true }],
    });
    expect(interpretCard(pinned('Snapcaster Mage')).triggers[0]?.effects).toEqual([
      { op: 'grantFlashbackUntilEot', target: 0 },
    ]);
    expect(interpretCard(pinned('Past in Flames')).spellAbility?.effects[0]).toMatchObject({
      op: 'grantFlashbackUntilEotEach',
    });
    expect(interpretCard(pinned('Traumatize')).spellAbility?.effects).toEqual([
      { op: 'millHalfLibraryTargetPlayer', target: 0, round: 'down' },
    ]);
    expect(interpretCard(pinned('Hero of Iroas')).triggers[0]?.trigger).toEqual({
      when: 'castsSpell',
      caster: 'you',
      targetFilter: { kind: 'self' },
    });
  });
});
