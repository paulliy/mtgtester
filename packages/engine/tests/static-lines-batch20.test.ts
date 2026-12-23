/**
 * Costs that scale with the game state, rules that change combat for a turn, "another Aura"
 * conditions, and one-off static and activated lines.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch20-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Bear', 'Creature — Bear', '{1}{G}', '', ['2', '2']),
  card('Scenario Wall', 'Creature — Wall', '{W}', 'Defender', ['0', '5']),
  card('Scenario Rampart', 'Creature — Wall', '{1}', 'Defender, haste', ['3', '3']),
  card('Scenario Halo', 'Enchantment — Aura', '{W}', 'Enchant creature'),
  card('Scenario Purge', 'Instant', '{1}', 'Destroy target enchantment.'),
  card('Scenario Rite', 'Sorcery', '{1}', 'Destroy target creature.'),
  card('Scenario Saga', 'Sorcery', '{4}', 'You gain 5 life.'),
  card('Scenario Tale', 'Sorcery', '{2}', 'You gain 3 life.'),
  card('Scenario Rider', 'Creature — Knight', '{1}', 'Horsemanship', ['2', '2']),
  card('Scenario Gizmo', 'Artifact', '{1}'),
  card('Scenario Snack', 'Artifact — Food', '{1}'),
  card('Scenario Rat', 'Creature — Rat', '{B}', '', ['1', '1']),
  card('Scenario Mold', 'Creature — Fungus', '{G}', '', ['1', '1']),
  card('Scenario Sprout', 'Creature — Plant', '{G}', '', ['1', '1']),
  card('Scenario King', 'Legendary Creature — Human Noble', '{1}', '', ['3', '3']),
  card('Scenario Flood', 'Sorcery', '{1}', 'You mill thirty cards.'),
  card('Scenario Peak', 'Snow Land — Mountain', '', '{T}: Add {R}.'),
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
    'static-lines-batch20.test.ts',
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

const at = (name: string, host: string) => ({
  card: name,
  attachedTo: { player: 'P1', card: host },
});

describe('costs that scale with the game state', () => {
  it('The Scarlet Witch: only spells with mana value 4 or greater cost less', () => {
    const cast = (spell: string, lands: number) =>
      offered('The Scarlet Witch', {
        seats: {
          P1: { battlefield: ['The Scarlet Witch', ...n('Mountain', lands)], hand: [spell] },
        },
        script: [p1(`/^Cast ${spell}/`)],
      });
    expect(cast('Scenario Saga', 2)).toBe(true);
    expect(cast('Scenario Saga', 1)).toBe(false);
    expect(cast('Scenario Tale', 1)).toBe(false);
  });

  it('Font of Magic: each cast of a commander from the command zone counts', () => {
    const cast = (first: string[]) =>
      offered('Font of Magic', {
        commanders: { P1: ['Scenario King'] },
        seats: {
          P1: { battlefield: ['Font of Magic', ...n('Island', 2)], hand: ['Scenario Tale'] },
        },
        script: [...first.map((choice) => p1(choice)), p1('/^Cast Scenario Tale/')],
      });
    expect(cast(['/^Cast Scenario King/'])).toBe(true);
    expect(
      offered('Font of Magic', {
        seats: { P1: { battlefield: ['Font of Magic', 'Island'], hand: ['Scenario Tale'] } },
        script: [p1('/^Cast Scenario Tale/')],
      }),
    ).toBe(false);
  });

  it('Lumbering Megasloth: one counter too few', () => {
    expect(
      offered('Lumbering Megasloth', {
        seats: {
          P1: {
            battlefield: [{ card: 'Scenario Bear', counters: { '+1/+1': 9 } }, ...n('Forest', 2)],
            hand: ['Lumbering Megasloth'],
          },
        },
        script: [p1('/^Cast Lumbering Megasloth/')],
      }),
    ).toBe(false);
  });

  it('Survey Mechan: differently named lands you control discount its ability', () => {
    const seats = (lands: string[]) => ({
      P1: { battlefield: ['Survey Mechan', ...lands], libraryTop: n('Swamp', 3) },
    });
    const script = [p1('/Survey Mechan/', ['P2', 'P1'])];
    const five = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
    expect(
      play('Survey Mechan', {
        seats: seats(five),
        script,
        expect: [life('P2', 37), life('P1', 43), zone('hand', { has: ['Swamp'] })],
      }),
    ).toEqual([]);
    expect(offered('Survey Mechan', { seats: seats(n('Plains', 8)), script })).toBe(false);
  });
});

describe('combat rules for a turn', () => {
  it('Wakestone Gargoyle: a creature with defender that arrives later can attack too', () => {
    const later = (first: { choose: string; player: string }[]) =>
      offered('Wakestone Gargoyle', {
        seats: {
          P1: {
            battlefield: ['Wakestone Gargoyle', ...n('Plains', 3)],
            hand: ['Scenario Rampart'],
          },
        },
        script: [
          ...first,
          p1('/^Cast Scenario Rampart/'),
          p1('Declare attackers', ['__no_attack__', 'P2']),
        ],
        continue: combat,
        expect: [life('P2', 37)],
      });
    expect(later([p1('/Wakestone Gargoyle/')])).toBe(true);
    expect(later([])).toBe(false);
  });

  it('Bill the Pony: damage equal to toughness', () => {
    expect(
      play('Bill the Pony', {
        seats: { P1: { battlefield: ['Bill the Pony', 'Scenario Snack'] } },
        script: [p1('/Bill the Pony/', ['Bill the Pony']), p1('Declare attackers', ['P2'])],
        continue: combat,
        expect: [life('P2', 36), stats('Bill the Pony', 1, 4)],
      }),
    ).toEqual([]);
  });

  it('Walking Bulwark: only a creature with defender can be the target', () => {
    expect(
      offered('Walking Bulwark', {
        seats: { P1: { battlefield: ['Walking Bulwark', 'Scenario Bear', ...n('Plains', 2)] } },
        script: [p1('/Walking Bulwark/', ['Scenario Bear'])],
      }),
    ).toBe(false);
  });

  it('Sun Quan, Lord of Wu: a creature with horsemanship can block', () => {
    expect(
      play('Sun Quan, Lord of Wu', {
        seats: {
          P1: { battlefield: ['Sun Quan, Lord of Wu'] },
          P2: { battlefield: ['Scenario Rider', 'Scenario Bear'] },
        },
        script: [p1('Declare attackers', ['P2']), p2('Declare blockers', ['Sun Quan, Lord of Wu'])],
        continue: combat,
        expect: [life('P2', 40), zone('graveyard', { has: ['Scenario Rider'] }, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Rolling Earthquake: spares creatures with horsemanship', () => {
    expect(
      play('Rolling Earthquake', {
        seats: {
          P1: { battlefield: n('Mountain', 3), hand: ['Rolling Earthquake'] },
          P2: { battlefield: ['Scenario Rider', 'Scenario Bear'] },
        },
        script: [p1('/^Cast Rolling Earthquake.*X ?= ?2/')],
        expect: [
          life('P1', 38),
          life('P3', 38),
          zone('battlefield', { has: ['Scenario Rider'], lacks: ['Scenario Bear'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Goro-Goro, Disciple of Ryusei: an unmodified attacker is not enough', () => {
    expect(
      offered('Goro-Goro, Disciple of Ryusei', {
        seats: {
          P1: {
            battlefield: ['Goro-Goro, Disciple of Ryusei', 'Scenario Bear', ...n('Mountain', 5)],
          },
        },
        script: [p1('Declare attackers', ['__no_attack__', 'P2']), p1('/Goro-Goro.*Dragon/')],
        continue: combat,
      }),
    ).toBe(false);
  });
});

describe('Auras', () => {
  const coronet = (battlefield: unknown[]) => ({
    seats: { P1: { battlefield: [...battlefield, ...n('Plains', 2)], hand: ['Daybreak Coronet'] } },
    script: [p1('/^Cast Daybreak Coronet/', ['Scenario Bear'])],
  });

  it('Daybreak Coronet: needs another Aura on the creature', () => {
    expect(offered('Daybreak Coronet', coronet(['Scenario Bear']))).toBe(false);
    expect(
      offered('Daybreak Coronet', coronet(['Scenario Bear', at('Scenario Halo', 'Scenario Bear')])),
    ).toBe(true);
  });

  it('Daybreak Coronet: goes to the graveyard once the other Aura is gone', () => {
    const board = [
      'Scenario Bear',
      at('Scenario Halo', 'Scenario Bear'),
      at('Daybreak Coronet', 'Scenario Bear'),
      'Plains',
    ];
    expect(
      play('Daybreak Coronet', {
        seats: { P1: { battlefield: board } },
        script: [],
        expect: [zone('battlefield', { has: ['Daybreak Coronet'] }), stats('Scenario Bear', 5, 5)],
      }),
    ).toEqual([]);
    expect(
      play('Daybreak Coronet', {
        seats: { P1: { battlefield: board, hand: ['Scenario Purge'] } },
        script: [p1('/^Cast Scenario Purge/', ['Scenario Halo'])],
        expect: [
          zone('graveyard', { has: ['Daybreak Coronet', 'Scenario Halo'] }),
          stats('Scenario Bear', 2, 2),
        ],
      }),
    ).toEqual([]);
  });

  it('Face of Divinity: the keywords need a second Aura', () => {
    const keywords = (extra: unknown[], rule: Record<string, string[]>) =>
      play('Face of Divinity', {
        seats: {
          P1: {
            battlefield: ['Scenario Bear', at('Face of Divinity', 'Scenario Bear'), ...extra],
          },
        },
        script: [],
        expect: [
          stats('Scenario Bear', 4, 4),
          { keywords: { card: 'Scenario Bear', player: 'P1', ...rule } },
        ],
      });
    expect(keywords([], { lacks: ['first strike', 'lifelink'] })).toEqual([]);
    expect(
      keywords([at('Scenario Halo', 'Scenario Bear')], { has: ['first strike', 'lifelink'] }),
    ).toEqual([]);
  });

  it('Ossification and On Thin Ice: only a basic or a snow land you control', () => {
    const cast = (aura: string, land: string) =>
      offered(aura, {
        seats: {
          P1: { battlefield: [land, ...n('Plains', 2)], hand: [aura] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1(`/^Cast ${aura}/`, [land])],
      });
    expect(cast('Ossification', 'Island')).toBe(true);
    expect(cast('Ossification', 'Scenario Peak')).toBe(false);
    expect(cast('On Thin Ice', 'Scenario Peak')).toBe(true);
    expect(cast('On Thin Ice', 'Island')).toBe(false);
  });

  it('Shielding Plax: you can still target the creature', () => {
    expect(
      offered('Shielding Plax', {
        seats: {
          P1: {
            battlefield: ['Scenario Bear', at('Shielding Plax', 'Scenario Bear'), 'Plains'],
            hand: ['Scenario Rite'],
          },
        },
        script: [p1('/^Cast Scenario Rite/', ['Scenario Bear'])],
      }),
    ).toBe(true);
  });
});

describe('one-off lines', () => {
  it('Varragoth, Bloodsky Sire: the target player searches and keeps the card on top', () => {
    const { played } = run('Varragoth, Bloodsky Sire', {
      seats: {
        P1: { battlefield: ['Varragoth, Bloodsky Sire', ...n('Swamp', 2)] },
        P2: { libraryTop: ['Island', 'Scenario Gizmo'] },
      },
      script: [p1('Declare attackers', ['P2']), p1('/Varragoth/', ['P2']), p2('/Scenario Gizmo/')],
      continue: combat,
      expect: [],
    });
    const library = played.engine.getState().players[1]!.library as { name: string }[];
    expect(library[0]!.name).toBe('Scenario Gizmo');
  });

  it('Doctor Doom, Unrivaled: an empty library wins the game', () => {
    const { played } = run('Doctor Doom, Unrivaled', {
      seats: {
        P1: { battlefield: ['Doctor Doom, Unrivaled', 'Plains'], hand: ['Scenario Flood'] },
      },
      script: [p1('/^Cast Scenario Flood/'), p1('Pass priority'), p1('/Doctor Doom/')],
      expect: [],
      end: 'gameOver',
    });
    expect(played.engine.getState().players.map((player) => player.hasLost)).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it('Quest for Renewal: three quest counters are too few', () => {
    expect(
      play('Quest for Renewal', {
        seats: {
          P1: {
            battlefield: [
              { card: 'Quest for Renewal', counters: { quest: 3 } },
              { card: 'Scenario Bear', tapped: true },
            ],
          },
        },
        script: [],
        continue: { throughPrecombatMains: 1 },
        expect: [tapped('Scenario Bear', true)],
      }),
    ).toEqual([]);
  });

  it('Rat Colony: counts other Rats only', () => {
    expect(
      play('Rat Colony', {
        seats: { P1: { battlefield: ['Rat Colony', 'Scenario Rat', 'Scenario Bear'] } },
        script: [],
        expect: [stats('Rat Colony', 3, 1)],
      }),
    ).toEqual([]);
  });

  it('Brightcap Badger // Fungus Frolic: a Fungus taps for mana and a Plant does not', () => {
    const cast = (creature: string) =>
      offered('Brightcap Badger // Fungus Frolic', {
        seats: {
          P1: {
            battlefield: ['Brightcap Badger // Fungus Frolic', creature],
            hand: ['Scenario Gizmo'],
          },
        },
        script: [p1('/^Cast Scenario Gizmo/')],
      });
    expect(cast('Scenario Mold')).toBe(true);
    expect(cast('Scenario Sprout')).toBe(false);
  });

  it('Ignis Scientia: only a creature card makes a Food', () => {
    const exile = (target: string, rule: Record<string, string[]>) =>
      play('Ignis Scientia', {
        seats: {
          P1: { battlefield: ['Ignis Scientia', 'Plains', 'Forest', 'Island'] },
          P2: { graveyard: [target] },
        },
        script: [p1('/Ignis Scientia/', [target])],
        expect: [zone('exile', { has: [target] }, 'P2'), zone('battlefield', rule)],
      });
    expect(exile('Scenario Bear', { has: ['Food'] })).toEqual([]);
    expect(exile('Scenario Gizmo', { lacks: ['Food'] })).toEqual([]);
  });

  it("Dalek Drone: the destroyed creature's controller loses life", () => {
    expect(
      play('Dalek Drone', {
        seats: {
          P1: { battlefield: n('Swamp', 5), hand: ['Dalek Drone'] },
          P3: { battlefield: ['Scenario Bear'] },
          P2: { battlefield: ['Scenario Wall'] },
        },
        script: [p1('/^Cast Dalek Drone/'), p1('/Targets for Dalek Drone/', ['Scenario Bear'])],
        expect: [
          life('P3', 37),
          life('P2', 40),
          zone('graveyard', { has: ['Scenario Bear'] }, 'P3'),
        ],
      }),
    ).toEqual([]);
  });

  it('Tel-Jilad Stylus: not a permanent another player owns', () => {
    expect(
      offered('Tel-Jilad Stylus', {
        seats: {
          P1: { battlefield: ['Tel-Jilad Stylus'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/Tel-Jilad Stylus/', ['Scenario Bear'])],
      }),
    ).toBe(false);
  });

  it('Secluded Starforge: X is at most the untapped artifacts you control', () => {
    const activate = (x: number) =>
      offered('Secluded Starforge', {
        seats: {
          P1: {
            battlefield: [
              'Secluded Starforge',
              'Scenario Bear',
              'Scenario Gizmo',
              { card: 'Scenario Gizmo', tapped: true },
              ...n('Mountain', 2),
            ],
          },
        },
        script: [p1(`/Secluded Starforge.*X=${x}/`, ['Scenario Bear'])],
      });
    expect(activate(1)).toBe(true);
    expect(activate(2)).toBe(false);
  });

  it('Leyline Axe: may begin the game on the battlefield', () => {
    expect(interpretCard(pinned('Leyline Axe')).ruleStatics).toEqual([
      { kind: 'beginOnBattlefieldFromOpeningHand' },
    ]);
  });
});
