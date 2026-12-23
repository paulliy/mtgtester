/**
 * One-off static and activated lines: resolution-time choices ("each player may draw", "unless its
 * controller pays"), a hand card picked by exact mana value, conditions on the top card of your
 * library and on your first turns, and costs that return or empty the source.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch19-oracle.json', import.meta.url), 'utf8'),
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
const KEEPER = '{T}: Add {G}.\nAs long as this creature is modified, it has "{T}: Add {G}{G}."';
const GATES = Array.from({ length: 10 }, (_unused, index) =>
  card(`Scenario Gate ${index + 1}`, 'Land — Gate', '', '{T}: Add {W}.'),
);

const support = [
  card('Scenario Bear', 'Creature — Bear', '{1}{G}', '', ['2', '2']),
  card('Scenario Ogre', 'Creature — Ogre', '{4}', '', ['4', '4']),
  card('Scenario Archer', 'Creature — Elf Archer', '{G}', '', ['1', '1']),
  card('Scenario Dragon', 'Creature — Dragon', '{1}{R}', '', ['3', '3']),
  card('Scenario Drake', 'Creature — Drake', '{4}{U}{R}', '', ['4', '4']),
  card('Scenario King', 'Legendary Creature — Human Noble', '{W}', '', ['3', '3']),
  card('Scenario Sprout', 'Creature — Plant', '{G}{G}', '', ['2', '2']),
  card('Scenario Keeper', 'Creature — Snake Druid', '{1}{G}', KEEPER, ['1', '1']),
  card('Scenario Tale', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Rite', 'Instant', '{1}', 'Destroy target creature.'),
  card('Scenario Fire', 'Sorcery', '{1}', 'Scenario Fire deals 3 damage to each player.'),
  card('Scenario Gizmo', 'Artifact', '{1}'),
  card('Scenario Forge', 'Artifact', '{1}', '{T}: You may discard a card. If you do, draw a card.'),
  ...GATES,
  card('Scenario Grove', 'Land — Forest Island', '', '{T}: Add {G}.'),
  card('Scenario Hall', 'Land', '', '{T}: Add {C}.'),
];

function run(card: string, scenario: Record<string, unknown>) {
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
    'static-lines-batch19.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return { played: runScenario(parsed, entry), entry };
}
function play(card: string, scenario: Record<string, unknown>) {
  const { played, entry } = run(card, scenario);
  return scenarioFailures(played, entry);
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
const combat = { throughCombat: true, toPostcombatMain: true };
const none = p1('Declare attackers', ['__no_attack__']);
/** Whether the script can be played out: a step no option matches is an error. */
const offered = (name: string, scenario: Record<string, unknown>): boolean => {
  try {
    return play(name, { expect: [], ...scenario }).length === 0;
  } catch (error) {
    if (/unused|never offered|does not answer|matches 0/.test(String(error))) return false;
    throw error;
  }
};

const stats = (name: string, power: number, toughness: number) => ({
  stats: { card: name, power, toughness },
});
const tapped = (name: string, equals: boolean, player = 'P1') => ({
  tapped: { card: name, equals, player },
});

describe('the pinned pool', () => {
  it.each(fixture.cards.map(({ card: pin }) => [pin.name, pin] as const))(
    '%s models',
    (_n, pin) => {
      expect(interpretCard(pin).unmodeledReasons).toEqual([]);
    },
  );
});

describe('choices made as an ability resolves', () => {
  it('Kwain, Itinerant Meddler: only players who drew gain life', () => {
    expect(
      play('Kwain, Itinerant Meddler', {
        seats: { P1: { battlefield: ['Kwain, Itinerant Meddler'] } },
        script: [
          p1('/Kwain/'),
          p1('Do not draw'),
          p2('Draw a card'),
          step('P3')('Do not draw'),
          step('P4')('Draw a card'),
        ],
        expect: [life('P1', 40), life('P2', 41), life('P3', 40), life('P4', 41)],
      }),
    ).toEqual([]);
  });

  it("Erratic Portal: a controller without mana can't pay", () => {
    expect(
      play('Erratic Portal', {
        seats: {
          P1: { battlefield: ['Erratic Portal', 'Island'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/Erratic Portal/', ['Scenario Bear'])],
        expect: [zone('hand', { has: ['Scenario Bear'] }, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Temur Sabertooth: declining, or having no other creature, gives nothing', () => {
    const dies = (others: string[], decline: unknown[]) =>
      play('Temur Sabertooth', {
        seats: {
          P1: { battlefield: ['Temur Sabertooth', ...others, ...n('Forest', 2)] },
          P2: { battlefield: ['Swamp'], hand: ['Scenario Rite'] },
        },
        turn: { player: 'P2' },
        script: [
          p2('/^Cast Scenario Rite/', ['Temur Sabertooth']),
          p1('/Temur Sabertooth/'),
          ...decline,
        ],
        expect: [zone('graveyard', { has: ['Temur Sabertooth'] })],
      });
    expect(dies(['Scenario Bear'], [p1('Choose nothing')])).toEqual([]);
    expect(dies([], [])).toEqual([]);
  });

  it('Aether Vial: with no counters it finds no creature with a mana value', () => {
    expect(
      play('Aether Vial', {
        seats: { P1: { battlefield: ['Aether Vial'], hand: ['Scenario Archer'] } },
        script: [p1('/Aether Vial/')],
        expect: [zone('hand', { has: ['Scenario Archer'] }), tapped('Aether Vial', true)],
      }),
    ).toEqual([]);
  });

  it('Dragon Arch: only a multicolored creature card', () => {
    expect(
      play('Dragon Arch', {
        seats: {
          P1: {
            battlefield: ['Dragon Arch', ...n('Island', 2)],
            hand: ['Scenario Drake', 'Scenario Dragon'],
          },
        },
        script: [p1('/Dragon Arch/'), p1('/Scenario Drake/')],
        expect: [
          zone('battlefield', { has: ['Scenario Drake'] }),
          zone('hand', { has: ['Scenario Dragon'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Sarkhan, Fireblood: discard to draw, or decline (its first ability on an artifact)', () => {
    const plus = (script: unknown[], hand: { has?: string[]; lacks?: string[] }) =>
      play('Dragon Arch', {
        seats: {
          P1: {
            battlefield: ['Scenario Forge'],
            hand: ['Forest'],
            libraryTop: ['Island'],
          },
        },
        script: [p1('/Scenario Forge/'), ...script],
        expect: [zone('hand', hand)],
      });
    expect(plus([p1('/Forest/')], { has: ['Island'], lacks: ['Forest'] })).toEqual([]);
    expect(plus([p1("/^(Don't|Do not|Decline)/")], { has: ['Forest'], lacks: ['Island'] })).toEqual(
      [],
    );
  });

  it('Port of Karfell: a creature card milled just now may be the one returned, tapped', () => {
    expect(
      play('Port of Karfell', {
        seats: {
          P1: {
            battlefield: ['Port of Karfell', ...n('Island', 4), ...n('Swamp', 2)],
            libraryTop: ['Island', 'Scenario Bear', 'Island', 'Island'],
            graveyard: ['Scenario Ogre'],
          },
        },
        script: [p1('/Port of Karfell/'), p1('/Scenario Bear/')],
        expect: [
          tapped('Scenario Bear', true),
          zone('graveyard', { has: ['Scenario Ogre', 'Port of Karfell'] }),
        ],
      }),
    ).toEqual([]);
  });

  it('Glowspore Shaman and Sequestered Stash: put a card back on top', () => {
    expect(
      play('Glowspore Shaman', {
        seats: {
          P1: {
            battlefield: ['Swamp', 'Forest'],
            hand: ['Glowspore Shaman'],
            libraryTop: ['Scenario Hall', 'Scenario Bear', 'Scenario Ogre'],
          },
        },
        script: [p1('/^Cast Glowspore Shaman/'), p1('/Scenario Hall/')],
        expect: [
          zone('graveyard', { has: ['Scenario Bear', 'Scenario Ogre'], lacks: ['Scenario Hall'] }),
          zone('library', { has: ['Scenario Hall'] }),
        ],
      }),
    ).toEqual([]);
    expect(
      play('Sequestered Stash', {
        seats: {
          P1: {
            battlefield: ['Sequestered Stash', ...n('Island', 4)],
            graveyard: ['Scenario Gizmo'],
          },
        },
        script: [p1('/Sequestered Stash/'), p1("/^(Don't|Do not|Decline)/")],
        expect: [zone('graveyard', { has: ['Scenario Gizmo', 'Sequestered Stash'] })],
      }),
    ).toEqual([]);
  });
});

describe('targets', () => {
  it("Conjurer's Bauble: a card on the bottom, or no target at all", () => {
    const bauble = (script: unknown[], rest: { has?: string[]; lacks?: string[] }) =>
      play("Conjurer's Bauble", {
        seats: {
          P1: {
            battlefield: ["Conjurer's Bauble"],
            graveyard: ['Scenario Bear'],
            libraryTop: ['Island'],
          },
        },
        script: [p1("/Conjurer's Bauble/"), ...script],
        expect: [zone('graveyard', rest), zone('hand', { has: ['Island'] })],
      });
    expect(bauble([p1('/Scenario Bear/')], { lacks: ['Scenario Bear'] })).toEqual([]);
    expect(bauble([p1('/no (more )?target/i')], { has: ['Scenario Bear'] })).toEqual([]);
  });

  it('Clever Conjurer: untaps any permanent but one named Clever Conjurer', () => {
    const untap = (target: string) => ({
      seats: { P1: { battlefield: ['Clever Conjurer', { card: 'Scenario Ogre', tapped: true }] } },
      script: [p1('/Clever Conjurer/', [target])],
    });
    expect(
      play('Clever Conjurer', {
        ...untap('Scenario Ogre'),
        expect: [tapped('Scenario Ogre', false), tapped('Clever Conjurer', true)],
      }),
    ).toEqual([]);
    expect(offered('Clever Conjurer', untap('Clever Conjurer'))).toBe(false);
  });

  it('Bounty Agent: a legendary creature, and nothing nonlegendary', () => {
    const shoot = (target: string) => ({
      seats: {
        P1: { battlefield: ['Bounty Agent'] },
        P2: { battlefield: ['Scenario King', 'Scenario Bear'] },
      },
      script: [p1('/Bounty Agent/', [target])],
    });
    expect(
      play('Bounty Agent', {
        ...shoot('Scenario King'),
        expect: [zone('graveyard', { has: ['Scenario King'] }, 'P2')],
      }),
    ).toEqual([]);
    expect(offered('Bounty Agent', shoot('Scenario Bear'))).toBe(false);
  });

  it('Skycoach Waypoint: a creature with a prepare spell becomes prepared', () => {
    expect(
      play('Skycoach Waypoint', {
        seats: {
          P1: {
            battlefield: [
              'Skycoach Waypoint',
              'Eiganjo Dynastorian // Replenish',
              ...n('Plains', 3),
            ],
          },
        },
        script: [p1('/Skycoach Waypoint/', ['Eiganjo Dynastorian'])],
        expect: [zone('exile', { has: ['Replenish'] })],
      }),
    ).toEqual([]);
  });

  it("Keening Stone: mills as many cards as the player's graveyard holds", () => {
    expect(
      play('Keening Stone', {
        seats: {
          P1: { battlefield: ['Keening Stone', ...n('Island', 5)] },
          P2: {
            graveyard: ['Scenario Bear', 'Scenario Ogre'],
            libraryTop: ['Scenario Hall', 'Scenario Gizmo', 'Scenario King'],
          },
        },
        script: [p1('/Keening Stone/', ['P2'])],
        expect: [
          zone(
            'graveyard',
            { has: ['Scenario Hall', 'Scenario Gizmo'], lacks: ['Scenario King'] },
            'P2',
          ),
        ],
      }),
    ).toEqual([]);
  });

  it('Tainted Sigil: the life every player lost this turn', () => {
    expect(
      play('Tainted Sigil', {
        seats: {
          P1: {
            battlefield: ['Tainted Sigil', ...n('Mountain', 2)],
            hand: ['Scenario Fire', 'Scenario Tale'],
          },
        },
        // Scenario Tale, a sorcery, waits for Scenario Fire to resolve: 40 - 3 + 12 + 5.
        script: [p1('/^Cast Scenario Fire/'), p1('/^Cast Scenario Tale/'), p1('/Tainted Sigil/')],
        expect: [life('P1', 54), life('P2', 37)],
      }),
    ).toEqual([]);
  });

  it('Mausoleum Wanderer: a controller who pays its power keeps the spell', () => {
    expect(
      play('Mausoleum Wanderer', {
        seats: {
          P1: { battlefield: ['Mausoleum Wanderer'] },
          P2: { battlefield: n('Mountain', 2), hand: ['Scenario Tale'] },
        },
        turn: { player: 'P2' },
        script: [
          p2('/^Cast Scenario Tale/'),
          p1('/Mausoleum Wanderer/', ['Scenario Tale']),
          p2('/^Pay/'),
        ],
        expect: [life('P2', 45)],
      }),
    ).toEqual([]);
  });
});

describe('costs and conditions', () => {
  it('Glen Elendra Guardian: removes its own counter to counter a noncreature spell', () => {
    const guard = (counters: Record<string, number>) => ({
      seats: {
        P1: { battlefield: [{ card: 'Glen Elendra Guardian', counters }, ...n('Island', 2)] },
        P2: { battlefield: ['Mountain'], hand: ['Scenario Tale'], libraryTop: ['Forest'] },
      },
      turn: { player: 'P2' },
      script: [p2('/^Cast Scenario Tale/'), p1('/Glen Elendra Guardian/', ['Scenario Tale'])],
    });
    expect(
      play('Glen Elendra Guardian', {
        ...guard({ '-1/-1': 1 }),
        expect: [
          life('P2', 40),
          zone('hand', { has: ['Forest'] }, 'P2'),
          stats('Glen Elendra Guardian', 3, 4),
        ],
      }),
    ).toEqual([]);
    expect(offered('Glen Elendra Guardian', guard({}))).toBe(false);
  });

  it('Hall of Oracles: a counter only after an instant or sorcery spell', () => {
    const counter = (script: unknown[]) => ({
      seats: {
        P1: {
          battlefield: ['Hall of Oracles', 'Mountain', 'Scenario Bear'],
          hand: ['Scenario Tale'],
        },
      },
      script: [...script, p1('/Hall of Oracles/', ['Scenario Bear'])],
    });
    expect(
      play('Hall of Oracles', {
        ...counter([p1('/^Cast Scenario Tale/')]),
        expect: [stats('Scenario Bear', 3, 3)],
      }),
    ).toEqual([]);
    expect(offered('Hall of Oracles', counter([]))).toBe(false);
  });

  it('Perilous Forays: a nonbasic land with a basic land type', () => {
    expect(
      play('Perilous Forays', {
        seats: {
          P1: {
            battlefield: ['Perilous Forays', 'Scenario Bear', 'Mountain'],
            libraryTop: ['Scenario Hall', 'Scenario Grove'],
          },
        },
        script: [p1('/Perilous Forays/'), p1('/Scenario Grove/')],
        expect: [tapped('Scenario Grove', true), zone('graveyard', { has: ['Scenario Bear'] })],
      }),
    ).toEqual([]);
  });

  it("Starting Town: untapped on its controller's third turn, tapped on the fourth", () => {
    const town = (turn: number, equals: boolean) =>
      play('Starting Town', {
        seats: { P1: { hand: ['Starting Town'] } },
        turn: { player: 'P1', number: turn },
        script: [p1('/^Play Starting Town/')],
        expect: [tapped('Starting Town', equals)],
      });
    // Four players: turn 9 is P1's third and turn 13 its fourth.
    expect(town(9, false)).toEqual([]);
    expect(town(13, true)).toEqual([]);
  });

  it("Maze's End: ten Gates with different names win the game, and nine don't", () => {
    const search = (others: string[], end: Record<string, unknown>) =>
      run("Maze's End", {
        seats: {
          P1: {
            battlefield: ["Maze's End", ...n('Plains', 3), ...others],
            libraryTop: ['Scenario Gate 10'],
          },
        },
        script: [p1("/Maze's End.*[Ss]earch/"), p1('/Scenario Gate 10/')],
        expect: [],
        ...end,
      }).played;
    const names = GATES.map((gate) => gate.name);
    const won = search(names.slice(0, 9), { end: 'gameOver' });
    expect(won.engine.getState().players.map((player) => player.hasLost)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    const repeated = search([...names.slice(0, 8), names[0] as string], {});
    expect(repeated.engine.getState().players.map((player) => player.hasLost)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('Orochi Merge-Keeper: the second ability needs a modification', () => {
    const sprout = (counters: Record<string, number>) => ({
      seats: {
        P1: { battlefield: [{ card: 'Scenario Keeper', counters }], hand: ['Scenario Sprout'] },
      },
      script: [p1('/^Cast Scenario Sprout/')],
    });
    expect(KEEPER).toBe(pinned('Orochi Merge-Keeper').oracleText.replace(/ \(.+\)$/, ''));
    expect(offered('Dragon Arch', sprout({ '+1/+1': 1 }))).toBe(true);
    expect(offered('Dragon Arch', sprout({}))).toBe(false);
  });

  it("Thranduil's Company: no additional land without another Elf", () => {
    expect(
      offered("Thranduil's Company", {
        seats: { P1: { battlefield: ["Thranduil's Company"], hand: ['Forest', 'Island'] } },
        script: [p1('/^Play Forest/'), p1('/^Play Island/')],
      }),
    ).toBe(false);
  });

  it('Ensnaring Bridge: an empty hand stops every creature with power', () => {
    expect(
      offered('Ensnaring Bridge', {
        seats: { P1: { battlefield: ['Ensnaring Bridge', 'Scenario Bear'] } },
        script: [p1('Declare attackers', ['P2'])],
        continue: combat,
      }),
    ).toBe(false);
  });
});
