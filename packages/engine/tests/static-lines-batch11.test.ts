/**
 * Alternative costs a permanent gives other spells (CR 118.9), token-creation replacements
 * (CR 614.1a, 616.1), types and creature types in every zone (CR 205.3m), Junk tokens
 * (CR 111.10t), historic cards (CR 700.6), life lost this turn and Elixir of Immortality.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch11-oracle.json', import.meta.url), 'utf8'),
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
  ...(manaCost === '' ? {} : { manaCost }),
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const support = [
  card('Scenario Bear', 'Creature — Bear', '{G}', '', ['2', '2']),
  card('Scenario Cub', 'Creature — Bear', '{1}{G}', '', ['1', '1']),
  card('Scenario Titan', 'Creature — Giant', '{9}', '', ['9', '9']),
  card('Scenario Shifter', 'Creature — Shapeshifter', '{G}', 'Changeling', ['1', '1']),
  card('Scenario Toll', 'Enchantment', '{W}', 'Spells your opponents cast cost {1} more to cast.'),
  card('Scenario Blast', 'Sorcery', '{X}{R}', 'Scenario Blast deals X damage to target player.'),
  card('Scenario Pact', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Jolt', 'Sorcery', '{1}', 'Scenario Jolt deals 7 damage to target player.'),
  card('Scenario Meal', 'Sorcery', '{1}', 'Create a Food token.'),
  card('Scenario Cookie', 'Artifact Creature — Food Golem', '{1}', 'Haste', ['1', '1']),
  card(
    'Scenario Mirror',
    'Sorcery',
    '{1}',
    "Create a token that's a copy of target creature you control.",
  ),
  card('Scenario Spore', 'Sorcery', '{1}', 'Create a 1/1 green Saproling creature token.'),
  card(
    'Scenario Captain',
    'Creature — Human',
    '{W}',
    "Whenever you attack, for each opponent, create a 1/1 white Human creature token that's tapped and attacking that player or a planeswalker they control.",
    ['2', '2'],
  ),
  card(
    'Scenario Recall',
    'Sorcery',
    '{1}',
    'Return target Dragon card from your graveyard to your hand.',
  ),
  card('Scenario Shatter', 'Instant', '{1}', 'Destroy target artifact.'),
  card('Scenario Junker', 'Sorcery', '{1}', 'Create a Junk token.'),
  card(
    'Scenario Double',
    'Enchantment',
    '{G}',
    'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.',
  ),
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
    'static-lines-batch11.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}
const step = (player: string) => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const zone = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: name, ...rule },
});
const life = (player: string, equals: number) => ({ life: { player, equals } });
const reads = (oracleText: string, typeLine: string): boolean =>
  interpretCard({ ...pinned('Xorn'), oracleId: 'probe', typeLine, oracleText }).modeled;

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const free = (what: string) =>
      `You may cast ${what} from your hand without paying their mana costs.`;
    expect(reads(free('spells'), 'Enchantment')).toBe(true);
    expect(reads(free('lucky spells'), 'Enchantment')).toBe(false);
    const tokens = (plus: string) =>
      `If you would create one or more Treasure tokens, instead create those tokens plus ${plus}.`;
    expect(reads(tokens('an additional Treasure token'), 'Creature')).toBe(true);
    expect(reads(tokens('an additional lucky token'), 'Creature')).toBe(false);
    const life = (whose: string) =>
      `Sacrifice this creature: You gain life equal to the life ${whose} lost this turn.`;
    expect(reads(life("you've"), 'Creature')).toBe(true);
    expect(reads(life('your teammates have'), 'Creature')).toBe(false);
  });
});

describe('alternative costs from another permanent', () => {
  const free = (seat: Record<string, unknown>, script: unknown[], expected: unknown[], rest = {}) =>
    play('Omniscience', {
      seats: { P1: { battlefield: ['Omniscience'], ...seat }, ...rest },
      script,
      expect: expected,
    });

  it('Omniscience: X is 0 (CR 107.3b)', () => {
    expect(
      free(
        { hand: ['Scenario Blast'] },
        [p1('/^Cast Scenario Blast/', ['P2'])],
        [life('P2', 40), zone('graveyard', { has: ['Scenario Blast'] })],
      ),
    ).toEqual([]);
  });

  it('Omniscience: a cost increase is still paid (CR 118.9d)', () => {
    const cast = (lands: string[]) =>
      free(
        { battlefield: ['Omniscience', ...lands], hand: ['Scenario Titan'] },
        [p1('/^Cast Scenario Titan/')],
        [zone('battlefield', { has: ['Scenario Titan'] })],
        { P2: { battlefield: ['Scenario Toll'] } },
      );
    expect(cast(['Island'])).toEqual([]);
    expect(() => cast([])).toThrow();
  });

  it("Omniscience: a sorcery still can't be cast on another player's turn", () => {
    expect(() =>
      play('Omniscience', {
        turn: { player: 'P2' },
        seats: { P1: { battlefield: ['Omniscience'], hand: ['Scenario Pact'] } },
        script: [p1('/^Cast Scenario Pact/')],
        expect: [life('P1', 45)],
      }),
    ).toThrow();
  });

  const foretold = (sources: number, spells: string[], time = 2) =>
    play('As Foretold', {
      seats: {
        P1: {
          battlefield: n('x', sources).map(() => ({ card: 'As Foretold', counters: { time } })),
          hand: spells,
        },
      },
      script: spells.map((spell) => p1(`/^Cast ${spell}/`)),
      expect: [zone('battlefield', { has: spells })],
    });

  it('As Foretold: one spell a turn for each of them, no larger than its counters', () => {
    expect(foretold(1, ['Scenario Cub'])).toEqual([]);
    expect(() => foretold(1, ['Scenario Cub'], 1)).toThrow();
    expect(() => foretold(1, ['Scenario Cub', 'Scenario Bear'])).toThrow();
    expect(foretold(2, ['Scenario Cub', 'Scenario Bear'])).toEqual([]);
  });
});

describe('token-creation replacements', () => {
  const make = (source: string, others: string[], spell: string, expected: unknown[]) =>
    play(source, {
      seats: { P1: { battlefield: [source, ...others, 'Forest'], hand: [spell] } },
      script: [p1(`/^Cast ${spell}/`)],
      expect: expected,
    });

  it('Xorn adds to the Treasure that Bilbo adds to a Food', () => {
    expect(
      make('Xorn', ['Bilbo, Fellow Conspirator'], 'Scenario Meal', [
        zone('battlefield', { has: ['Food', 'Treasure', 'Treasure'] }),
      ]),
    ).toEqual([]);
  });

  it('Bilbo makes a plain Food in place of a copy that is a Food (CR 111.10)', () => {
    expect(
      play('Bilbo, Fellow Conspirator', {
        seats: {
          P1: {
            battlefield: ['Bilbo, Fellow Conspirator', 'Scenario Cookie', 'Forest'],
            hand: ['Scenario Mirror'],
          },
        },
        script: [p1('/^Cast Scenario Mirror/', ['Scenario Cookie'])],
        expect: [zone('battlefield', { has: ['Food', 'Treasure'] })],
      }),
    ).toEqual([]);
  });

  it('Divine Visitation works with a doubler: two Angels', () => {
    expect(
      make('Divine Visitation', ['Scenario Double'], 'Scenario Spore', [
        zone('battlefield', { has: ['Angel', 'Angel'], lacks: ['Saproling'] }),
      ]),
    ).toEqual([]);
  });

  it('orders the replacements to tokens made for each opponent once (CR 616.1)', () => {
    const swarm = (first: string, expected: string[], lacks: string[]) =>
      play('Divine Visitation', {
        seats: {
          P1: {
            battlefield: ['Divine Visitation', 'Queen Allenal of Ruadach', 'Scenario Captain'],
          },
        },
        script: [
          p1('Declare attackers', ['__no_attack__', 'P2']),
          { ...p1(first), prompt: '/applies first to creating 3 Human/' },
          p1('/P3/'),
        ],
        continue: { throughCombat: true },
        expect: [
          zone('battlefield', { has: expected, lacks }),
          // Three Angels, the attacker, and the token that attacks P3 as well.
          life('P2', 34),
          life('P3', 40 - 4 - (lacks.includes('Soldier') ? 4 : 1)),
          life('P4', 36),
        ],
      });
    const angels = n('Angel', 3);
    expect(swarm('/^Divine Visitation/', [...angels, 'Soldier'], ['Human'])).toEqual([]);
    expect(swarm('/^Queen Allenal/', [...angels, 'Angel'], ['Soldier'])).toEqual([]);
  });

  it("an opponent's replacement does nothing for you", () => {
    expect(
      play('Divine Visitation', {
        seats: {
          P1: { battlefield: ['Forest'], hand: ['Scenario Spore'] },
          P2: { battlefield: ['Divine Visitation'] },
        },
        script: [p1('/^Cast Scenario Spore/')],
        expect: [zone('battlefield', { has: ['Saproling'], lacks: ['Angel'] })],
      }),
    ).toEqual([]);
  });
});

describe('types in every zone', () => {
  const recall = (battlefield: string[], graveyard: string) =>
    play('Maskwood Nexus', {
      seats: {
        P1: {
          battlefield: [...battlefield, 'Forest'],
          hand: ['Scenario Recall'],
          graveyard: [graveyard],
        },
      },
      script: [p1('/^Cast Scenario Recall/', [graveyard])],
      expect: [zone('hand', { has: [graveyard] })],
    });

  it('Maskwood Nexus: only creature cards gain creature types', () => {
    expect(recall(['Maskwood Nexus'], 'Scenario Bear')).toEqual([]);
    expect(() => recall([], 'Scenario Bear')).toThrow();
    expect(() => recall(['Maskwood Nexus'], 'Scenario Pact')).toThrow();
  });

  it('a changeling card is every creature type in the graveyard too (CR 702.73a)', () => {
    expect(recall([], 'Scenario Shifter')).toEqual([]);
  });
});

describe('small activated abilities', () => {
  it('a Junk token opens only at sorcery speed', () => {
    const open = (player: string) =>
      play('Junktown', {
        turn: { player },
        seats: {
          P1: { battlefield: ['Junktown', ...n('Mountain', 5)], libraryTop: ['Swamp'] },
        },
        script: [p1('/^Junktown: /'), p1('/^Junk: /')],
        expect: [zone('exile', { has: ['Swamp'] })],
      });
    expect(open('P1')).toEqual([]);
    expect(() => open('P2')).toThrow();
  });

  it('Children of Korlis counts life lost even if it was regained', () => {
    expect(
      play('Children of Korlis', {
        seats: {
          P1: {
            battlefield: ['Children of Korlis', 'Mountain', 'Mountain'],
            hand: ['Scenario Jolt', 'Scenario Pact', 'Forest'],
          },
        },
        script: [
          p1('/^Cast Scenario Jolt/', ['P1']),
          p1('/^Cast Scenario Pact/'),
          p1('/^Play Forest/'),
          p1('/^Children of Korlis: /'),
        ],
        expect: [life('P1', 45)],
      }),
    ).toEqual([]);
  });

  it('Elixir of Immortality destroyed in response is shuffled in from the graveyard', () => {
    expect(
      play('Elixir of Immortality', {
        seats: {
          P1: { battlefield: ['Elixir of Immortality', 'Island', 'Island'], graveyard: ['Forest'] },
          P2: { battlefield: ['Island'], hand: ['Scenario Shatter'] },
        },
        script: [
          p1('/^Elixir of Immortality: /'),
          p2('/^Cast Scenario Shatter/', ['Elixir of Immortality']),
        ],
        expect: [
          life('P1', 45),
          zone('graveyard', { lacks: ['Elixir of Immortality', 'Forest'] }),
          zone('library', { has: ['Elixir of Immortality', 'Forest'] }),
        ],
      }),
    ).toEqual([]);
  });
});
