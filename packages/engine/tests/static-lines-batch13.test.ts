/**
 * Buffs counted for each creature they reach (CR 613.4c); damage prevention and replacement with
 * more to it than "prevent it all" (CR 614.1a, 615.5, 615.12, 616.1); and what a permanent needs or
 * gets as it enters (CR 614.1c).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch13-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Cub', 'Creature — Bear Warrior', '{G}', '', ['1', '1']),
  card('Scenario Knight', 'Creature — Human Warrior', '{W}', '', ['2', '2']),
  card('Scenario Golem', 'Artifact Creature — Golem', '{5}', '', ['3', '5']),
  card('Scenario Shifter', 'Creature — Shapeshifter', '{G}', 'Changeling', ['1', '1']),
  card('Scenario Drake', 'Creature — Dinosaur', '{W}{U}{R}', '', ['1', '6']),
  card('Scenario Dino', 'Creature — Dinosaur', '{4}{G}', '', ['1', '6']),
  card('Scenario Zombie', 'Creature — Zombie Human', '{B}', '', ['2', '2']),
  card('Scenario Trinket', 'Artifact', '{2}'),
  card('Scenario Study', 'Sorcery', '{1}', 'Draw two cards.'),
  card('Scenario Bolt', 'Instant', '{R}', 'Scenario Bolt deals 3 damage to any target.'),
  card('Scenario Ray', 'Instant', '{1}', 'Scenario Ray deals 3 damage to any target.'),
  card(
    'Scenario Pinger',
    'Creature — Goblin',
    '{R}',
    '{T}: Scenario Pinger deals 1 damage to any target.',
    ['1', '1'],
  ),
  card('Scenario Fury', 'Instant', '{1}', "Damage can't be prevented this turn."),
  card('Scenario Reef', 'Land', '', '{T}: Add {G}. Scenario Reef deals 1 damage to you.'),
  card('Scenario Clearing', 'Sorcery', '{1}', 'Destroy target land.'),
  {
    name: 'Scenario Walker',
    typeLine: 'Legendary Planeswalker — Scenario',
    manaCost: '{3}',
    oracleText: '+1: You gain 1 life.',
    loyalty: '5',
  },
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
    'static-lines-batch13.test.ts',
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
const stats = (name: string, power: number, toughness: number, player?: string) => ({
  stats: { card: name, power, toughness, ...(player === undefined ? {} : { player }) },
});
const counters = (name: string, counter: string, equals: number) => ({
  counters: { card: name, counter, equals },
});
const on = (name: string, host: string, player = 'P1') => ({
  card: name,
  attachedTo: { player, card: host },
});
/** A board as arranged, read without anyone acting. */
const board = (seats: Record<string, unknown>, expected: unknown[]) =>
  play('Coat of Arms', { seats, script: [], expect: expected });
const reads = (oracleText: string, typeLine: string, subtypes: string[] = []): boolean =>
  interpretCard({
    ...pinned('Knowledge Is Power'),
    oracleId: 'probe',
    typeLine,
    subtypes,
    oracleText,
  }).modeled;

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const share = (what: string) => `Each creature gets +1/+1 for each other creature ${what}.`;
    expect(
      reads(share('on the battlefield that shares a creature type with it'), 'Enchantment'),
    ).toBe(true);
    expect(reads(share('on the battlefield that shares a color with it'), 'Enchantment')).toBe(
      false,
    );
    const curse =
      'If a source would deal damage to enchanted player, it deals double that damage to that player instead.';
    expect(reads(curse, 'Enchantment')).toBe(false);
    const mill = (times: string) =>
      `If damage would be dealt to you, prevent that damage and mill ${times} that many cards.`;
    expect(reads(mill('twice'), 'Enchantment')).toBe(true);
    expect(reads(mill('three times'), 'Enchantment')).toBe(false);
    const enter = (kind: string) =>
      `This enchantment enters with your choice of a ${kind} counter or a menace counter on it.`;
    expect(reads(enter('trample'), 'Enchantment')).toBe(true);
    expect(reads(enter('charge'), 'Enchantment')).toBe(false);
  });
});

describe('buffs counted for each creature they reach', () => {
  it('Coat of Arms: counts creatures, not shared types, and every player’s', () => {
    expect(
      board(
        {
          P1: { battlefield: ['Coat of Arms', 'Scenario Cub', 'Scenario Golem'] },
          P2: { battlefield: ['Scenario Bear', 'Scenario Knight'] },
        },
        // The Cub is a Bear and a Warrior: one Bear, one Warrior. The others share one type with it.
        [
          stats('Scenario Cub', 3, 3),
          stats('Scenario Golem', 3, 5),
          stats('Scenario Bear', 3, 3, 'P2'),
          stats('Scenario Knight', 3, 3, 'P2'),
        ],
      ),
    ).toEqual([]);
  });

  it('Coat of Arms: a changeling shares a type with everything that has one', () => {
    expect(
      board(
        {
          P1: {
            battlefield: ['Coat of Arms', 'Scenario Shifter', 'Scenario Bear', 'Scenario Golem'],
          },
        },
        [
          stats('Scenario Shifter', 3, 3),
          stats('Scenario Bear', 3, 3),
          stats('Scenario Golem', 4, 6),
        ],
      ),
    ).toEqual([]);
  });

  it('Alpha Status counts every creature, Stoneforge Masterwork only yours', () => {
    const run = (attachment: string) => (power: number, toughness: number) =>
      board(
        {
          P1: { battlefield: ['Scenario Cub', 'Scenario Bear', on(attachment, 'Scenario Cub')] },
          P2: { battlefield: ['Scenario Knight'] },
        },
        [stats('Scenario Cub', power, toughness)],
      );
    expect(run('Alpha Status')(5, 5)).toEqual([]);
    expect(run('Stoneforge Masterwork')(2, 2)).toEqual([]);
  });

  it('Knight of New Alara: one for each color, nothing for a single color', () => {
    expect(
      board({ P1: { battlefield: ['Knight of New Alara', 'Scenario Drake', 'Scenario Bear'] } }, [
        stats('Scenario Drake', 4, 9),
        stats('Scenario Bear', 2, 2),
        stats('Knight of New Alara', 2, 2),
      ]),
    ).toEqual([]);
  });

  it('Kyler and Hancock count every kind of counter on themselves', () => {
    const mixed = { '+1/+1': 1, charge: 2 };
    expect(
      board(
        {
          P1: {
            battlefield: [
              { card: 'Kyler, Sigardian Emissary', counters: mixed },
              { card: 'Hancock, Ghoulish Mayor', counters: { charge: 1 } },
              'Scenario Knight',
              'Scenario Zombie',
            ],
          },
        },
        [
          stats('Scenario Knight', 5, 5),
          // A Zombie Human gets both.
          stats('Scenario Zombie', 6, 6),
          stats('Kyler, Sigardian Emissary', 3, 3),
        ],
      ),
    ).toEqual([]);
  });

  it('Emissary Escort: the greatest mana value among your other artifacts', () => {
    const run = (mine: string[], power: number) =>
      board(
        {
          P1: { battlefield: ['Emissary Escort', ...mine] },
          P2: { battlefield: ['Scenario Golem'] },
        },
        [{ stats: { card: 'Emissary Escort', power } }],
      );
    expect(run([], 0)).toEqual([]);
    expect(run(['Scenario Trinket'], 2)).toEqual([]);
    expect(run(['Scenario Trinket', 'Scenario Golem'], 5)).toEqual([]);
  });

  it('Knowledge Is Power: grows with your draws this turn', () => {
    expect(
      play('Knowledge Is Power', {
        seats: {
          P1: {
            battlefield: ['Knowledge Is Power', 'Scenario Bear', 'Forest'],
            hand: ['Scenario Study'],
          },
          P2: { battlefield: ['Scenario Cub'] },
        },
        script: [p1('/^Cast Scenario Study/')],
        expect: [stats('Scenario Bear', 4, 4), stats('Scenario Cub', 1, 1, 'P2')],
      }),
    ).toEqual([]);
  });
});

describe('damage prevented and more', () => {
  const bolt = (
    name: string,
    target: string,
    seats: { P1?: Record<string, unknown>; P2?: Record<string, unknown> },
    expected: unknown[],
    before: unknown[] = [],
  ) =>
    play(name, {
      turn: { player: 'P2' },
      seats: {
        P1: seats.P1 ?? {},
        P2: {
          battlefield: n('Mountain', 3),
          hand: ['Scenario Bolt', 'Scenario Fury', 'Swamp'],
          ...seats.P2,
        },
      },
      script: [...before, p2('/^Cast Scenario Bolt/', [target])],
      expect: expected,
    });

  it('Blessed Sanctuary: noncombat damage to you and your creatures, not to others', () => {
    const P1 = { battlefield: ['Blessed Sanctuary', 'Scenario Bear', 'Scenario Walker'] };
    expect(bolt('Blessed Sanctuary', 'P1', { P1 }, [life('P1', 40)])).toEqual([]);
    expect(
      bolt('Blessed Sanctuary', 'Scenario Bear', { P1 }, [
        zone('battlefield', { has: ['Scenario Bear'] }),
      ]),
    ).toEqual([]);
    expect(
      bolt('Blessed Sanctuary', 'Scenario Walker', { P1 }, [
        counters('Scenario Walker', 'loyalty', 2),
      ]),
    ).toEqual([]);
    expect(bolt('Blessed Sanctuary', 'P3', { P1 }, [life('P3', 37)])).toEqual([]);
  });

  it('Blessed Sanctuary: combat damage is still dealt', () => {
    expect(
      play('Blessed Sanctuary', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Blessed Sanctuary'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p2('Declare attackers', ['P1'])],
        continue: { throughCombat: true, toPostcombatMain: true },
        expect: [life('P1', 38)],
      }),
    ).toEqual([]);
  });

  it('Djeru prevents 1, Temple Altisaur all but 1 and never for itself', () => {
    expect(
      bolt(
        'Djeru, With Eyes Open',
        'Scenario Walker',
        { P1: { battlefield: ['Djeru, With Eyes Open', 'Scenario Walker'] } },
        [counters('Scenario Walker', 'loyalty', 3)],
      ),
    ).toEqual([]);
    const P1 = { battlefield: ['Temple Altisaur', 'Scenario Dino'] };
    const dealt = (amount: number) => [
      { event: { type: 'damage', payload: `/"amount":${amount}/`, count: 1 } },
    ];
    expect(bolt('Temple Altisaur', 'Scenario Dino', { P1 }, dealt(1))).toEqual([]);
    expect(bolt('Temple Altisaur', 'Temple Altisaur', { P1 }, dealt(3))).toEqual([]);
  });

  it('Angel of Suffering: mills twice the damage instead of losing life', () => {
    const P1 = { battlefield: ['Angel of Suffering'], libraryTop: n('Island', 6) };
    expect(
      bolt('Angel of Suffering', 'P1', { P1 }, [
        life('P1', 40),
        zone('graveyard', { has: n('Island', 6) }),
      ]),
    ).toEqual([]);
  });

  it('Angel of Suffering: unpreventable damage is dealt and still mills (CR 615.12)', () => {
    const P1 = { battlefield: ['Angel of Suffering'], libraryTop: n('Island', 6) };
    expect(
      bolt(
        'Angel of Suffering',
        'P1',
        { P1 },
        [life('P1', 37), zone('graveyard', { has: n('Island', 6) })],
        [p2('/^Cast Scenario Fury/'), p2('/^Play Swamp/')],
      ),
    ).toEqual([]);
  });

  it('Angel of Suffering: a painful land mills instead, and the spell is still paid for', () => {
    expect(
      play('Angel of Suffering', {
        seats: {
          P1: {
            battlefield: ['Angel of Suffering', 'Scenario Reef'],
            hand: ['Scenario Cub'],
            libraryTop: n('Swamp', 2),
          },
        },
        script: [p1('/^Cast Scenario Cub/')],
        expect: [
          life('P1', 40),
          zone('graveyard', { has: n('Swamp', 2) }),
          zone('battlefield', { has: ['Scenario Cub'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('The Mindskinner: every opponent mills what one of them would have been dealt', () => {
    expect(
      play('The Mindskinner', {
        seats: {
          P1: { battlefield: ['The Mindskinner', 'Forest'], hand: ['Scenario Ray'] },
          P2: { libraryTop: n('Island', 3) },
          P3: { libraryTop: n('Island', 3) },
        },
        script: [p1('/^Cast Scenario Ray/', ['P2'])],
        expect: [
          life('P2', 40),
          zone('graveyard', { has: n('Island', 3) }, 'P2'),
          zone('graveyard', { has: n('Island', 3) }, 'P3'),
          zone('graveyard', { has: ['Scenario Ray'], lacks: ['Plains'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('The Mindskinner: damage to you and to creatures is dealt', () => {
    expect(
      bolt('The Mindskinner', 'P1', { P1: { battlefield: ['The Mindskinner'] } }, [life('P1', 37)]),
    ).toEqual([]);
  });

  it('Panther Habit: that many counters on the equipped creature, none on another', () => {
    const P1 = {
      battlefield: ['Scenario Bear', 'Scenario Golem', on('Panther Habit', 'Scenario Bear')],
    };
    expect(bolt('Panther Habit', 'Scenario Bear', { P1 }, [stats('Scenario Bear', 5, 5)])).toEqual(
      [],
    );
    expect(
      bolt('Panther Habit', 'Scenario Golem', { P1 }, [stats('Scenario Golem', 3, 5)]),
    ).toEqual([]);
  });

  it('Ironscale Hydra: one counter for each creature that would deal it combat damage', () => {
    expect(
      play('Ironscale Hydra', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Ironscale Hydra'] },
          P2: { battlefield: ['Scenario Golem'] },
        },
        script: [p2('Declare attackers', ['P1']), p1('Declare blockers', ['Scenario Golem'])],
        continue: { throughCombat: true, toPostcombatMain: true },
        expect: [stats('Ironscale Hydra', 6, 6), life('P1', 40)],
      }),
    ).toEqual([]);
    expect(
      bolt('Ironscale Hydra', 'Ironscale Hydra', { P1: { battlefield: ['Ironscale Hydra'] } }, [
        stats('Ironscale Hydra', 5, 5),
        { event: { type: 'damage', payload: '/"amount":3/', count: 1 } },
      ]),
    ).toEqual([]);
  });
});

describe('damage replaced', () => {
  const mine = (
    name: string,
    seats: Record<string, unknown>,
    script: unknown[],
    expected: unknown[],
  ) => play(name, { seats, script, expect: expected });

  it('Curse of Bloodletting: doubles for the enchanted player only, whoever deals it', () => {
    const run = (target: string, total: number) =>
      mine(
        'Curse of Bloodletting',
        {
          P1: {
            battlefield: [{ card: 'Curse of Bloodletting', enchantedPlayer: 'P2' }, 'Mountain'],
            hand: ['Scenario Bolt'],
          },
        },
        [p1('/^Cast Scenario Bolt/', [target])],
        [life(target, total)],
      );
    expect(run('P2', 34)).toEqual([]);
    expect(run('P3', 37)).toEqual([]);
  });

  it('Fire Servant: a red instant or sorcery spell, not a colorless one or an ability', () => {
    const run = (hand: string[], choose: string, total: number) =>
      mine(
        'Fire Servant',
        {
          P1: { battlefield: ['Fire Servant', 'Mountain', 'Scenario Pinger'], hand },
        },
        [p1(choose, ['P2'])],
        [life('P2', total)],
      );
    expect(run(['Scenario Bolt'], '/^Cast Scenario Bolt/', 34)).toEqual([]);
    expect(run(['Scenario Ray'], '/^Cast Scenario Ray/', 37)).toEqual([]);
    expect(run([], '/^Scenario Pinger/', 39)).toEqual([]);
  });

  it('Fated Firepower: adds its fire counters, and nothing without them', () => {
    const run = (fire: number, target: string, total: number) =>
      mine(
        'Fated Firepower',
        {
          P1: {
            battlefield: [{ card: 'Fated Firepower', counters: { fire } }, 'Mountain'],
            hand: ['Scenario Bolt'],
          },
        },
        [p1('/^Cast Scenario Bolt/', [target])],
        [life(target, total)],
      );
    expect(run(2, 'P2', 35)).toEqual([]);
    expect(run(0, 'P2', 37)).toEqual([]);
    expect(run(2, 'P1', 37)).toEqual([]);
  });

  it('Hawkeye: noncombat damage only, by his power as it is dealt', () => {
    expect(
      mine(
        'Hawkeye, Young Avenger',
        {
          P1: {
            battlefield: [{ card: 'Hawkeye, Young Avenger', counters: { '+1/+1': 1 } }, 'Mountain'],
            hand: ['Scenario Bolt'],
          },
        },
        [p1('/^Cast Scenario Bolt/', ['P2'])],
        [life('P2', 40 - 3 - (Number(pinned('Hawkeye, Young Avenger').power) + 1))],
      ),
    ).toEqual([]);
  });

  it('Collective Inferno: sources of the chosen type, a permanent of another type left alone', () => {
    const run = (type: string, total: number) =>
      mine(
        'Collective Inferno',
        {
          P1: {
            battlefield: [...n('Mountain', 6), 'Scenario Pinger', 'Scenario Bear'],
            hand: ['Collective Inferno', 'Swamp'],
          },
        },
        [
          p1('/^Cast Collective Inferno/'),
          { ...p1(type), prompt: '/choose a creature type/' },
          p1('/^Play Swamp/'),
          p1('/^Scenario Pinger/', ['P2']),
        ],
        [life('P2', total)],
      );
    expect(run('Goblin', 38)).toEqual([]);
    expect(run('Bear', 39)).toEqual([]);
  });
});

describe('as it enters', () => {
  const land = (name: string, battlefield: unknown[], script: unknown[], expected: unknown[]) =>
    play(name, {
      seats: { P1: { battlefield, hand: [name] } },
      script: [p1(`/^Play ${name}/`), ...script],
      expect: expected,
    });

  it('Lotus Vale: two untapped lands, or it never enters', () => {
    expect(
      land(
        'Lotus Vale',
        ['Forest', 'Swamp', 'Island'],
        [p1('Sacrifice Forest'), p1('Sacrifice Swamp')],
        [
          zone('battlefield', { has: ['Lotus Vale', 'Island'], lacks: ['Forest', 'Swamp'] }),
          zone('graveyard', { has: ['Forest', 'Swamp'], lacks: ['Lotus Vale'] }),
        ],
      ),
    ).toEqual([]);
    expect(
      land(
        'Lotus Vale',
        ['Forest', 'Swamp'],
        [p1('Sacrifice nothing')],
        [
          zone('battlefield', { has: ['Forest', 'Swamp'] }),
          zone('graveyard', { has: ['Lotus Vale'] }),
        ],
      ),
    ).toEqual([]);
  });

  it('Scorched Ruins: a tapped land does not count, so one untapped land saves nothing', () => {
    expect(
      land(
        'Scorched Ruins',
        ['Forest', { card: 'Swamp', tapped: true }],
        [],
        [
          zone('battlefield', { has: ['Forest', 'Swamp'] }),
          zone('graveyard', { has: ['Scorched Ruins'] }),
        ],
      ),
    ).toEqual([]);
  });

  it('Lake of the Dead: a Swamp, tapped or not', () => {
    expect(
      land(
        'Lake of the Dead',
        ['Forest', { card: 'Swamp', tapped: true }],
        [p1('Sacrifice Swamp')],
        [zone('battlefield', { has: ['Lake of the Dead', 'Forest'], lacks: ['Swamp'] })],
      ),
    ).toEqual([]);
    expect(
      land('Lake of the Dead', ['Forest'], [], [zone('graveyard', { has: ['Lake of the Dead'] })]),
    ).toEqual([]);
  });

  it('Ascendant Packleader: judged without itself, as it enters', () => {
    const run = (other: string, power: number) =>
      play('Ascendant Packleader', {
        seats: { P1: { battlefield: ['Forest', other], hand: ['Ascendant Packleader'] } },
        script: [p1('/^Cast Ascendant Packleader/')],
        expect: [stats('Ascendant Packleader', power, 1 + power - 2)],
      });
    expect(run('Scenario Golem', 3)).toEqual([]);
    expect(run('Scenario Trinket', 2)).toEqual([]);
  });

  it('Narnam Renegade: only after a permanent of yours left this turn', () => {
    const run = (left: boolean, power: number) =>
      play('Narnam Renegade', {
        seats: {
          P1: {
            battlefield: ['Forest', 'Forest', 'Swamp'],
            hand: ['Narnam Renegade', 'Scenario Clearing', 'Island'],
          },
        },
        script: [
          ...(left ? [p1('/^Cast Scenario Clearing/', ['Swamp'])] : []),
          p1('/^Cast Narnam Renegade/'),
        ],
        expect: [{ stats: { card: 'Narnam Renegade', power } }],
      });
    expect(run(true, 2)).toEqual([]);
    expect(run(false, 1)).toEqual([]);
  });

  it('Ferocious Tigorilla: the counter chosen gives the keyword', () => {
    const run = (kind: string, other: string) =>
      play('Ferocious Tigorilla', {
        seats: { P1: { battlefield: n('Mountain', 4), hand: ['Ferocious Tigorilla'] } },
        script: [p1('/^Cast Ferocious Tigorilla/'), p1(`${kind} counter`)],
        expect: [
          { keywords: { card: 'Ferocious Tigorilla', has: [kind], lacks: [other] } },
          counters('Ferocious Tigorilla', kind, 1),
        ],
      });
    expect(run('trample', 'menace')).toEqual([]);
    expect(run('menace', 'trample')).toEqual([]);
  });
});
