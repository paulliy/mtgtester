/**
 * Untap limits (CR 502.3), life exchange (CR 701.12c), life gain turned into loss (CR 614), an
 * opponent's instruction to sacrifice, tapped-creature statics, and removal from combat (CR 506.4).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch8-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const card = (
  name: string,
  typeLine: string,
  manaCost: string,
  oracleText = '',
  pt?: [string, string],
) => ({
  name,
  typeLine,
  manaCost,
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const support = [
  card('Scenario Bear', 'Creature — Bear', '{G}', '', ['2', '2']),
  card('Scenario Elf', 'Creature — Elf', '{G}', '', ['1', '1']),
  card('Scenario Giant', 'Creature — Giant', '{4}{G}', '', ['4', '4']),
  card('Scenario Salve', 'Sorcery', '{W}', 'You gain 3 life.'),
  card('Scenario Drain', 'Sorcery', '{B}', 'Each player loses 2 life.'),
  card('Scenario Feast', 'Sorcery', '{1}', 'Each player gains 3 life.'),
  card('Scenario Edict', 'Sorcery', '{B}', 'Each player sacrifices a creature.'),
  card('Scenario Plague', 'Enchantment', '{B}', "Players can't gain life."),
  card(
    'Scenario Boon',
    'Enchantment',
    '{W}',
    'If you would gain life, you gain twice that much life instead.',
  ),
  card('Scenario Tower', 'Land', '', '{T}: Add {C}.'),
  card('Scenario Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 1 life.'),
];

function play(card: string, scenario: Record<string, unknown>) {
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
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
    'static-lines-batch8.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}
const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const stats = (name: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: name, power, toughness, player },
});
const keywords = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  keywords: { card: name, player, ...rule },
});
const battlefield = (rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: 'battlefield', ...rule },
});
const on = (name: string, host: string, player = 'P1') => ({
  card: name,
  attachedTo: { player, card: host },
});
const life = (player: string, equals: number) => ({ life: { player, equals } });
const attack = { throughCombat: true, toPostcombatMain: true };

const reads = (oracleText: string, typeLine: string): boolean =>
  interpretCard({ ...pinned('Winter Orb'), oracleId: 'probe', typeLine, oracleText }).modeled;
const tapped = (name: string, equals: boolean, player = 'P1') => ({
  tapped: { card: name, player, equals },
});
const down = (name: string) => ({ card: name, tapped: true });
const p2 = (choose: string) => ({ player: 'P2', choose });
const nextTurn = { throughPrecombatMains: 1 };

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const enchantment = 'Enchantment';
    const limit = (what: string) =>
      `Players can't untap more than ${what} during their untap steps.`;
    expect(reads(limit('one land'), enchantment)).toBe(true);
    expect(reads(limit('one lucky land'), enchantment)).toBe(false);
    expect(reads('Tapped creatures you control have reach.', enchantment)).toBe(true);
    expect(reads('Tired creatures you control have reach.', enchantment)).toBe(false);
    expect(reads('{1}: Two target players exchange life totals.', enchantment)).toBe(true);
    expect(reads('{1}: Two target players exchange hands.', enchantment)).toBe(false);
  });
});

describe('untap limits', () => {
  it('Winter Moon holds nonbasic lands only', () => {
    expect(
      play('Winter Moon', {
        continue: nextTurn,
        seats: {
          P1: { battlefield: ['Winter Moon'] },
          P2: {
            battlefield: [
              down('Goblin Burrows'),
              down('Scenario Tower'),
              down('Forest'),
              down('Island'),
            ],
          },
        },
        script: [p2('/Goblin Burrows/')],
        expect: [
          tapped('Goblin Burrows', false, 'P2'),
          tapped('Scenario Tower', true, 'P2'),
          tapped('Forest', false, 'P2'),
          tapped('Island', false, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Smoke lets one creature untap and leaves lands alone', () => {
    expect(
      play('Smoke', {
        continue: nextTurn,
        seats: {
          P1: { battlefield: ['Smoke'] },
          P2: {
            battlefield: [down('Scenario Bear'), down('Scenario Elf'), down('Forest')],
          },
        },
        script: [p2('/Scenario Elf/')],
        expect: [
          tapped('Scenario Elf', false, 'P2'),
          tapped('Scenario Bear', true, 'P2'),
          tapped('Forest', false, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Static Orb picks two permanents, and its limit joins that of Winter Orb', () => {
    expect(
      play('Static Orb', {
        continue: nextTurn,
        seats: {
          P1: { battlefield: ['Static Orb', 'Winter Orb'] },
          P2: {
            battlefield: [
              down('Forest'),
              down('Island'),
              down('Scenario Bear'),
              down('Scenario Elf'),
            ],
          },
        },
        script: [p2('/^Static Orb: .*1 of 2/')],
        expect: [],
      }),
    ).toEqual([]);
  });

  it('Winter Orb counts neither an untapped land nor one that stays tapped', () => {
    expect(
      play('Winter Orb', {
        continue: nextTurn,
        seats: {
          P1: { battlefield: ['Winter Orb'] },
          P2: { battlefield: ['Forest', down('Island'), down('Scenario Bear')] },
        },
        script: [],
        expect: [
          tapped('Forest', false, 'P2'),
          tapped('Island', false, 'P2'),
          tapped('Scenario Bear', false, 'P2'),
        ],
      }),
    ).toEqual([]);
  });
});

describe('life totals', () => {
  it('Soul Conduit exchanges nothing when the lower player cannot gain life', () => {
    expect(
      play('Soul Conduit', {
        seats: {
          P1: {
            life: 30,
            battlefield: ['Soul Conduit', 'Scenario Plague', ...n('Swamp', 6)],
          },
        },
        script: [p1('/^Soul Conduit: /'), p1('/P1/'), p1('/P2/')],
        expect: [life('P1', 30), life('P2', 40)],
      }),
    ).toEqual([]);
  });

  it('Magus of the Mirror trades life totals with an opponent on your upkeep only', () => {
    expect(
      play('Magus of the Mirror', {
        continue: { throughUpkeeps: 4 },
        seats: { P1: { life: 9, battlefield: ['Magus of the Mirror'] } },
        script: [p1('/^Magus of the Mirror: /', ['P3'])],
        expect: [life('P1', 40), life('P3', 9)],
      }),
    ).toEqual([]);
  });

  it('Tainted Remedy leaves its controller alone, and a doubled gain is a doubled loss', () => {
    expect(
      play('Tainted Remedy', {
        seats: {
          P1: {
            battlefield: ['Tainted Remedy', 'Scenario Boon', 'Swamp'],
            hand: ['Scenario Feast'],
          },
        },
        script: [p1('/^Cast Scenario Feast/')],
        expect: [life('P1', 46), life('P2', 37)],
      }),
    ).toEqual([]);
  });

  it('Tainted Remedy does nothing to a player who cannot gain life', () => {
    expect(
      play('Tainted Remedy', {
        seats: {
          P1: {
            battlefield: ['Tainted Remedy', 'Scenario Plague', 'Swamp'],
            hand: ['Scenario Feast'],
          },
        },
        script: [p1('/^Cast Scenario Feast/')],
        expect: [life('P1', 40), life('P2', 40)],
      }),
    ).toEqual([]);
  });
});

describe('sacrifices', () => {
  it('Tajuru Preserver stops only the spells and abilities of opponents', () => {
    expect(
      play('Tajuru Preserver', {
        seats: {
          P1: { battlefield: ['Tajuru Preserver', 'Swamp'], hand: ['Scenario Edict'] },
          P2: { battlefield: ['Tajuru Preserver'] },
        },
        script: [p1('/^Cast Scenario Edict/')],
        expect: [
          battlefield({ lacks: ['Tajuru Preserver'] }),
          battlefield({ has: ['Tajuru Preserver'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Sigarda, Host of Herons lets you pay a cost by sacrificing', () => {
    expect(
      play('Sigarda, Host of Herons', {
        seats: {
          P1: { battlefield: ['Sigarda, Host of Herons', 'Scenario Altar', 'Scenario Bear'] },
        },
        script: [p1('/^Scenario Altar: /'), p1('/Scenario Bear/')],
        expect: [life('P1', 41), battlefield({ lacks: ['Scenario Bear'] })],
      }),
    ).toEqual([]);
  });
});

describe('X that was paid', () => {
  it('Defenders of Humanity makes X tokens as it enters', () => {
    expect(
      play('Defenders of Humanity', {
        seats: { P1: { battlefield: n('Plains', 5), hand: ['Defenders of Humanity'] } },
        script: [p1('/^Cast Defenders of Humanity.*X=2/')],
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: n('Astartes Warrior', 2) } },
          stats('Astartes Warrior', 2, 2),
          keywords('Astartes Warrior', { has: ['vigilance'] }),
        ],
      }),
    ).toEqual([]);
  });
});
