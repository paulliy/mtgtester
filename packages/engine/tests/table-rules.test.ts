/**
 * Static abilities that change the table's own procedures (searching, voting, rolling dice,
 * lethal damage), and the other cards read with them.
 *
 * - 101.3: a player who can't search does as much of the rest as possible.
 * - 116.2d: paying to ignore a static ability is a special action.
 * - 613.8: an effect that changes what another applies to is applied first (Kwende).
 * - 701.38: a player with several votes casts them all at their turn to vote.
 * - 706.6: an ignored roll never happened.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/table-rules-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      "Players can't search libraries. Any player may sacrifice a creature for that player to ignore this effect until end of turn.",
      "Your opponents can't search libraries. Any player may pay {2} for that player to ignore this effect until end of turn.",
      'If an opponent would search a library, that player mills four cards instead.',
      'While voting, each opponent gets an additional vote.',
      'If you would roll one or more dice, instead roll that many dice plus one and ignore the highest roll.',
      'Lethal damage dealt to creatures is determined by their mana value rather than their toughness.',
      'Creatures with no abilities have flying.',
      'As long as this card is in your graveyard, lands you control enter tapped.',
      '{T}: Roll a d4 and create a number of Treasure tokens equal to the result. The player to your left gains control of this artifact.',
    ])
      expect(
        interpretCard(oracle({ name: 'Near Miss', typeLine: 'Artifact', oracleText: text }))
          .modeled,
        text,
      ).toBe(false);
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<Pick<CardScenario, 'expect' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'>>;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string) => ({
  ...spell(name, 'Creature — Bear', manaCost),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Ogre', '{3}', '4'),
  { ...creature('Lab Brawler', '{1}', '5'), toughness: '1' },
  { ...creature('Lab Wall', '{1}', '1'), toughness: '5' },
  { ...creature('Lab Wisp', '{1}', '1'), oracleText: 'Flying' },
  spell(
    'Lab Seek',
    'Sorcery',
    '{G}',
    'Search your library for a creature card, reveal it, put it into your hand, then shuffle.',
  ),
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to target creature.'),
  spell('Lab Edge', 'Enchantment', '{1}', 'Creatures you control have first strike.'),
  spell('Lab Lift', 'Sorcery', '{1}', 'Target creature gains flying until end of turn.'),
  spell('Lab Hush', 'Sorcery', '{1}', 'Target creature loses all abilities until end of turn.'),
  { ...creature('Lab Fencer', '{1}', '2'), oracleText: 'First strike' },
  spell('Lab Parry', 'Sorcery', '{1}', 'Target creature gains first strike until end of turn.'),
  spell('Lab Sprout', 'Sorcery', '{G}', 'You gain 3 life.'),
];

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'case',
          title: card,
          clauses: [1],
          instructions: ['Play the script.'],
          expectedOutcome: 'The listed facts hold.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: 'P1' | 'P2', equals: number) => ({ life: { player, equals } });
const battlefield = (facts: { has?: string[]; lacks?: string[] }) => ({
  zone: { player: 'P1' as const, zone: 'battlefield' as const, ...facts },
});
const p2Permanents = (facts: { has?: string[]; lacks?: string[] }) => ({
  zone: { player: 'P2' as const, zone: 'battlefield' as const, ...facts },
});
const hand = (player: 'P1' | 'P2', facts: { has?: string[]; lacks?: string[] }) => ({
  zone: { player, zone: 'hand' as const, ...facts },
});
const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const events = (type: string, count: number, payload?: string) => ({
  event: { type, count, ...(payload === undefined ? {} : { payload }) },
});

describe('searching', () => {
  it('leonin-arbiter-each-player — Leonin Arbiter: paying lasts for that player and this turn only', () => {
    // P1 paid on their own turn 4. On P2's turn 5, P2 still can't search.
    const seats = {
      P1: {
        hand: ['Lab Seek'],
        battlefield: ['Leonin Arbiter', ...many('Forest', 3)],
        libraryTop: ['Lab Bear', 'Lab Ogre'],
      },
      P2: { hand: ['Lab Seek'], battlefield: ['Forest'], libraryTop: ['Island', 'Lab Bear'] },
    };
    play('Leonin Arbiter', {
      seats,
      script: [
        p1('/^Cast Lab Seek/'),
        p1('/ignore Leonin Arbiter/'),
        p1('/Lab Bear/'),
        p2('/^Cast Lab Seek/'),
      ],
      continue: { throughPrecombatMains: 1 },
      end: { turn: 5 },
      expect: [
        hand('P1', { has: ['Lab Bear'] }),
        hand('P2', { lacks: ['Lab Seek', 'Lab Bear'] }),
        events('searchTaxPaid', 1),
      ],
    });
    // The payment isn't offered twice.
    expect(() =>
      play('Leonin Arbiter', {
        seats: { P1: { ...seats.P1, battlefield: ['Leonin Arbiter', ...many('Forest', 5)] } },
        script: [
          p1('/^Cast Lab Seek/'),
          p1('/ignore Leonin Arbiter/'),
          p1('/ignore Leonin Arbiter/'),
        ],
      }),
    ).toThrow();
  });

  it('aven-mindcensor-opponents — Aven Mindcensor: your own search still sees the whole library', () => {
    play('Aven Mindcensor', {
      seats: {
        P1: {
          hand: ['Lab Seek'],
          battlefield: ['Aven Mindcensor', 'Forest'],
          libraryTop: [...many('Island', 6), 'Lab Bear'],
        },
      },
      script: [p1('/^Cast Lab Seek/'), p1('/Lab Bear/')],
      expect: [hand('P1', { has: ['Lab Bear'] })],
    });
  });
});

describe('voting', () => {
  const plea = (card: string, own: string[], others: string[], turns: number, votes: number) =>
    play(card, {
      seats: {
        P1: { hand: ['Plea for Power'], battlefield: [card, ...many('Island', 4)] },
        P2: {},
        P3: {},
        P4: {},
      },
      script: [
        p1('/^Cast Plea for Power/'),
        ...own.map((vote) => p1(vote)),
        ...others.map((vote, n) => ({
          player: (['P2', 'P3', 'P4'] as const)[n]!,
          choose: `Vote for ${vote}`,
        })),
      ],
      expect: [events('extraTurn', turns), events('vote', votes)],
    });

  it('ballot-broker-optional — Ballot Broker: the extra vote may be declined', () => {
    // Two votes each: the tie goes to knowledge.
    plea(
      'Ballot Broker',
      ['Vote for time', "Don't vote again"],
      ['time', 'knowledge', 'knowledge'],
      0,
      4,
    );
  });

  it("bragos-representative-split — Brago's Representative: the two votes may differ", () => {
    plea(
      "Brago's Representative",
      ['Vote for time', 'Vote for knowledge'],
      ['time', 'time', 'knowledge'],
      1,
      5,
    );
    // It isn't optional.
    expect(() =>
      plea("Brago's Representative", ['Vote for time', "Don't vote again"], [], 0, 1),
    ).toThrow();
  });
});

describe('dice', () => {
  it('pixie-guide-keeps-highest — Pixie Guide: the lowest roll is ignored, and only for its controller', () => {
    const purse = "Bucknard's Everfull Purse";
    play('Pixie Guide', {
      seats: { P1: { battlefield: [...many('Pixie Guide', 2), purse, 'Island'] } },
      script: [p1(`/^${purse}/`)],
      // Two Guides: three dice, two of them ignored.
      expect: [events('dieRolled', 3), events('dieRolled', 2, '"ignored":true')],
    });
    play('Pixie Guide', {
      turn: { player: 'P2', number: 5 },
      seats: { P1: { battlefield: ['Pixie Guide'] }, P2: { battlefield: [purse, 'Island'] } },
      script: [p2(`/^${purse}/`)],
      expect: [events('dieRolled', 1)],
    });
  });
});

describe('creatures', () => {
  it('kwende-order — Kwende, Pride of Femeref: first strike given by another card counts too', () => {
    // Kwende is older than Lab Edge in one game and newer in the other (CR 613.8).
    for (const order of [
      ['Kwende, Pride of Femeref', 'Lab Edge'],
      ['Lab Edge', 'Kwende, Pride of Femeref'],
    ])
      play('Kwende, Pride of Femeref', {
        seats: { P1: { battlefield: [...order, 'Lab Bear'] } },
        script: [],
        expect: [{ keywords: { card: 'Lab Bear', has: ['first strike', 'double strike'] } }],
      });
    // A creature that only has first strike for the turn counts, and one that loses it doesn't.
    for (const [card, has] of [
      ['Lab Parry', true],
      ['Lab Hush', false],
    ] as const)
      play('Kwende, Pride of Femeref', {
        seats: {
          P1: {
            hand: [card],
            battlefield: ['Kwende, Pride of Femeref', 'Lab Fencer', 'Lab Bear', 'Island'],
          },
        },
        script: [p1(`/^Cast ${card}/`, [has ? 'Lab Bear' : 'Lab Fencer'])],
        expect: [
          {
            keywords: has
              ? { card: 'Lab Bear', has: ['double strike'] }
              : { card: 'Lab Fencer', lacks: ['first strike', 'double strike'] },
          },
        ],
      });
  });

  it('zilortha-by-power — Zilortha, Strength Incarnate: low power dies sooner, and only your creatures count', () => {
    const zilortha = 'Zilortha, Strength Incarnate';
    const bolt = (seat: 'P1' | 'P2', name: string, survives: boolean) =>
      play(zilortha, {
        seats: {
          P1: {
            hand: ['Lab Bolt'],
            battlefield: [zilortha, 'Mountain', ...(seat === 'P1' ? [name] : [])],
          },
          P2: { battlefield: seat === 'P2' ? [name] : [] },
        },
        script: [p1('/^Cast Lab Bolt/', [name])],
        expect: [
          (seat === 'P1' ? battlefield : p2Permanents)(
            survives ? { has: [name] } : { lacks: [name] },
          ),
        ],
      });
    bolt('P1', 'Lab Brawler', true); // 5/1
    bolt('P1', 'Lab Wall', false); // 1/5
    bolt('P2', 'Lab Brawler', false);
    bolt('P2', 'Lab Wall', true);
  });

  it('muraganda-petroglyphs-gained — Muraganda Petroglyphs: a gained ability ends the bonus, and losing all abilities starts it', () => {
    const cast = (card: string, target: string, ...size: [number, number]) =>
      play('Muraganda Petroglyphs', {
        seats: {
          P1: {
            hand: [card],
            battlefield: ['Muraganda Petroglyphs', 'Lab Bear', 'Lab Wisp', 'Island'],
          },
        },
        script: [p1(`/^Cast ${card}/`, [target])],
        expect: [stats(target, ...size)],
      });
    cast('Lab Lift', 'Lab Bear', 2, 2);
    cast('Lab Hush', 'Lab Wisp', 3, 3);
    cast('Lab Hush', 'Lab Bear', 4, 4);
  });
});

describe('lands', () => {
  it('riftstone-portal-graveyard — Riftstone Portal: on the battlefield it gives nothing', () => {
    const cast = (zone: 'graveyard' | 'battlefield') => () =>
      play('Riftstone Portal', {
        seats: {
          P1: {
            hand: ['Lab Sprout'],
            battlefield: ['Island', ...(zone === 'battlefield' ? ['Riftstone Portal'] : [])],
            graveyard: zone === 'graveyard' ? ['Riftstone Portal'] : [],
          },
        },
        script: [p1('/^Cast Lab Sprout/')],
        expect: [life('P1', 43)],
      });
    expect(cast('graveyard')).not.toThrow();
    expect(cast('battlefield')).toThrow();
  });

  it('isolated-watchtower-two-more — Isolated Watchtower: one more land isn’t enough', () => {
    const activate = (theirs: number) => () =>
      play('Isolated Watchtower', {
        seats: {
          P1: {
            battlefield: ['Isolated Watchtower', 'Island', 'Island'],
            libraryTop: ['Lab Bear'],
          },
          P2: { battlefield: many('Mountain', theirs) },
        },
        script: [p1('/^Isolated Watchtower/'), p1('/Keep/'), p1("/Don't|[Dd]ecline/")],
        expect: [battlefield({ lacks: ['Lab Bear'] })],
      });
    expect(activate(5)).not.toThrow();
    expect(activate(4)).toThrow();
  });

  it("black-gate-most-life — The Black Gate: only the chosen player's creatures can’t block", () => {
    // Everyone has 40 life, and P1 chooses P2.
    const attack = (seat: 'P2' | 'P3') => () =>
      play('The Black Gate', {
        seats: {
          P1: { battlefield: ['The Black Gate', 'Lab Bear', 'Swamp', 'Swamp'] },
          P2: { battlefield: ['Lab Wall'] },
          P3: { battlefield: ['Lab Wall'] },
        },
        script: [
          p1('/^The Black Gate/', ['Lab Bear']),
          p1('/^P2/'),
          p1('Declare attackers', [seat]),
          { player: seat, choose: 'Declare blockers', targets: ['Lab Bear'] },
        ],
        continue: { throughCombat: true, toPostcombatMain: true },
        expect: [],
      });
    expect(attack('P3')).not.toThrow();
    expect(attack('P2')).toThrow();
  });
});
