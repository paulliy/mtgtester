/**
 * Batch 77: one-off instants and sorceries. The scenario files play each card's main line; these are
 * the cases next to it.
 */
import { describe, expect, it } from 'vitest';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const creature = (name: string, type: string, size = '2', oracleText?: string) => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost: '{1}',
  power: size,
  toughness: size,
  ...(oracleText === undefined ? {} : { oracleText }),
});
const spell = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const SUPPORT = [
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Mend', 'Instant', 'You gain 1 life.'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rummage', 'Sorcery', 'Discard a card, then draw a card.'),
  spell('Scenario Boon', 'Sorcery', 'You gain 2 life.', '{2}'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Glass', 'Artifact', '{T}: Add {C}.', '{2}'),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  creature('Scenario Bear', 'Bear'),
  { ...creature('Scenario Ogre', 'Ogre', '4'), manaCost: '{3}' },
  { ...creature('Scenario Goblin', 'Goblin', '1'), manaCost: '{R}' },
  { ...creature('Scenario Giant', 'Giant', '6'), manaCost: '{6}' },
  creature('Scenario Elf', 'Elf', '1'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

let lastRun: ReturnType<typeof runScenario> | undefined;
/** Play one inline scenario; returns its failures (empty when every expectation held). */
function play(card: string, scenario: Record<string, unknown>): string[] {
  const names = JSON.stringify(scenario);
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: SUPPORT.filter((support) => names.includes(support.name)),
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
    'batch77.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

const turn = (player: string) => ({ turn: { player } });

describe('batch 77', () => {
  it('squirming-emergence-limit — a card up to the number of permanent cards there', () => {
    expect(
      play('Squirming Emergence', {
        seats: {
          P1: {
            hand: ['Squirming Emergence'],
            battlefield: ['Island', 'Swamp', 'Forest'],
            graveyard: ['Scenario Ogre', 'Plains', 'Plains'],
          },
          P2: {},
        },
        script: [cast('Squirming Emergence', 'Scenario Ogre')],
        expect: [zone('P1', 'battlefield', ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });
  it('squirming-emergence-over-limit — not one above it', () => {
    expect(() =>
      play('Squirming Emergence', {
        seats: {
          P1: {
            hand: ['Squirming Emergence'],
            battlefield: ['Island', 'Swamp', 'Forest'],
            graveyard: ['Scenario Ogre', 'Plains'],
          },
          P2: {},
        },
        script: [cast('Squirming Emergence', 'Scenario Ogre')],
        expect: [life('P1', 40)],
      }),
    ).toThrow();
  });
  it("lay-down-arms-over-limit — one Plains can't reach mana value 3", () => {
    expect(() =>
      play('Lay Down Arms', {
        seats: {
          P1: { hand: ['Lay Down Arms'], battlefield: ['Plains'] },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [cast('Lay Down Arms', 'Scenario Ogre')],
        expect: [life('P2', 40)],
      }),
    ).toThrow();
  });
  it("desperate-measures-other-control — no cards for a creature that dies under another player's control", () => {
    expect(
      play('Desperate Measures', {
        seats: {
          P1: {
            hand: ['Desperate Measures', 'Scenario Doom'],
            battlefield: ['Swamp', 'Swamp'],
            libraryTop: ['Plains'],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [
          cast('Desperate Measures', 'Scenario Bear'),
          P1('Pass priority'),
          cast('Scenario Doom', 'Scenario Bear'),
        ],
        expect: [zone('P1', 'hand', [], ['Plains']), zone('P2', 'graveyard', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('rally-the-ancestors-upkeep — the creatures are exiled at your next upkeep', () => {
    expect(
      play('Rally the Ancestors', {
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
        seats: {
          P1: {
            hand: ['Rally the Ancestors'],
            battlefield: lands('Plains', 3),
            graveyard: ['Scenario Bear'],
          },
          P2: {},
        },
        script: [P1('/Cast Rally the Ancestors.*X ?= ?1\\b/')],
        expect: [zone('P1', 'exile', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('ever-after-zombies — black Zombies, and the spell goes under the library', () => {
    expect(
      play('Ever After', {
        seats: {
          P1: {
            hand: ['Ever After'],
            battlefield: lands('Swamp', 6),
            graveyard: ['Scenario Bear', 'Scenario Ogre'],
          },
          P2: {},
        },
        script: [cast('Ever After'), P1('/Scenario Bear/'), P1('/Scenario Ogre/')],
        expect: [
          zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
          zone('P1', 'library', ['Ever After']),
        ],
      }),
    ).toEqual([]);
  });
  it('mind-funeral-four-lands — until the fourth land', () => {
    expect(
      play('Mind Funeral', {
        seats: {
          P1: { hand: ['Mind Funeral'], battlefield: ['Swamp', 'Swamp', 'Island'] },
          P2: { libraryTop: ['Plains', 'Scenario Bear', 'Island', 'Swamp', 'Forest', 'Mountain'] },
        },
        script: [cast('Mind Funeral', 'P2')],
        expect: [
          zone(
            'P2',
            'graveyard',
            ['Plains', 'Scenario Bear', 'Island', 'Swamp', 'Forest'],
            ['Mountain'],
          ),
        ],
      }),
    ).toEqual([]);
  });
  it('teachings-of-the-archaics-one-more — two cards when they have one more', () => {
    expect(
      play('Teachings of the Archaics', {
        seats: {
          P1: {
            hand: ['Teachings of the Archaics'],
            battlefield: lands('Island', 3),
            libraryTop: ['Plains', 'Swamp', 'Forest'],
          },
          P2: { hand: ['Island'] },
        },
        script: [cast('Teachings of the Archaics')],
        expect: [zone('P1', 'hand', ['Plains', 'Swamp'], ['Forest'])],
      }),
    ).toEqual([]);
  });
  it('teachings-of-the-archaics-equal — nothing when nobody has more', () => {
    expect(
      play('Teachings of the Archaics', {
        seats: {
          P1: {
            hand: ['Teachings of the Archaics'],
            battlefield: lands('Island', 3),
            libraryTop: ['Plains'],
          },
          P2: {},
        },
        script: [cast('Teachings of the Archaics')],
        expect: [zone('P1', 'hand', [], ['Plains'])],
      }),
    ).toEqual([]);
  });
  it('increasing-ambition-hand — one card when cast from your hand', () => {
    expect(
      play('Increasing Ambition', {
        seats: {
          P1: {
            hand: ['Increasing Ambition'],
            battlefield: lands('Swamp', 5),
            libraryTop: ['Scenario Bear', 'Scenario Ogre'],
          },
          P2: {},
        },
        script: [cast('Increasing Ambition'), P1('/Scenario Ogre/')],
        expect: [zone('P1', 'hand', ['Scenario Ogre'], ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('increasing-ambition-flashback — two cards with flashback', () => {
    expect(
      play('Increasing Ambition', {
        seats: {
          P1: {
            battlefield: lands('Swamp', 8),
            graveyard: ['Increasing Ambition'],
            libraryTop: ['Scenario Bear', 'Scenario Ogre'],
          },
          P2: {},
        },
        script: [P1('/Increasing Ambition/'), P1('/Scenario Ogre/'), P1('/Scenario Bear/')],
        expect: [zone('P1', 'hand', ['Scenario Ogre', 'Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('energybending-every-land-type — Plains makes red mana this turn', () => {
    expect(
      play('Energybending', {
        seats: {
          P1: {
            hand: ['Energybending', 'Scenario Goblin'],
            battlefield: lands('Plains', 3),
            libraryTop: ['Swamp'],
          },
          P2: {},
        },
        script: [cast('Energybending'), cast('Scenario Goblin')],
        expect: [zone('P1', 'battlefield', ['Scenario Goblin']), zone('P1', 'hand', ['Swamp'])],
      }),
    ).toEqual([]);
  });
  it('traitorous-greed-mana — control until end of turn and two mana', () => {
    expect(
      play('Traitorous Greed', {
        seats: {
          P1: { hand: ['Traitorous Greed', 'Scenario Boon'], battlefield: lands('Mountain', 4) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [
          cast('Traitorous Greed', 'Scenario Bear'),
          P1('/[Gg]reen|\\{G\\}/'),
          cast('Scenario Boon'),
        ],
        expect: [life('P1', 42), zone('P1', 'battlefield', ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });
  it('memory-deluge-four — it looks at as many cards as mana was spent', () => {
    expect(
      play('Memory Deluge', {
        seats: {
          P1: {
            hand: ['Memory Deluge'],
            battlefield: lands('Island', 4),
            libraryTop: ['Plains', 'Swamp', 'Forest', 'Scenario Ogre', 'Mountain'],
          },
          P2: {},
        },
        script: [cast('Memory Deluge'), P1('/Forest/'), P1('/Scenario Ogre/')],
        expect: [zone('P1', 'hand', ['Forest', 'Scenario Ogre'], ['Mountain'])],
      }),
    ).toEqual([]);
  });
  it('counterpoint-graveyard — a spell from your graveyard, no greater than the countered one', () => {
    expect(
      play('Counterpoint', {
        ...turn('P2'),
        seats: {
          P1: {
            hand: ['Counterpoint'],
            battlefield: ['Island', 'Island', 'Island', 'Swamp', 'Swamp'],
            graveyard: ['Scenario Mend', 'Scenario Boon'],
          },
          P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'] },
        },
        script: [
          P2('/^Cast Scenario Salve/'),
          cast('Counterpoint', 'Scenario Salve'),
          P1('/Scenario Mend/'),
        ],
        expect: [life('P1', 41), life('P2', 40)],
      }),
    ).toEqual([]);
  });
  it('press-the-enemy-permanent — bounces a permanent, then a free instant', () => {
    expect(
      play('Press the Enemy', {
        seats: {
          P1: { hand: ['Press the Enemy', 'Scenario Mend'], battlefield: lands('Island', 4) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [cast('Press the Enemy', 'Scenario Bear'), P1('/^Cast Scenario Mend/')],
        expect: [zone('P2', 'hand', ['Scenario Bear']), life('P1', 41)],
      }),
    ).toEqual([]);
  });
  it("press-the-enemy-spell — returns a spell to its owner's hand", () => {
    expect(
      play('Press the Enemy', {
        ...turn('P2'),
        seats: {
          P1: { hand: ['Press the Enemy', 'Scenario Mend'], battlefield: lands('Island', 4) },
          P2: { hand: ['Scenario Salve'], battlefield: ['Swamp'] },
        },
        script: [
          P2('/^Cast Scenario Salve/'),
          cast('Press the Enemy', 'Scenario Salve'),
          P1('/^Cast Scenario Mend/'),
        ],
        expect: [zone('P2', 'hand', ['Scenario Salve']), life('P1', 41), life('P2', 40)],
      }),
    ).toEqual([]);
  });
  it('whirlwind-denial-paid — a player who pays keeps the spell', () => {
    expect(
      play('Whirlwind Denial', {
        ...turn('P2'),
        seats: {
          P1: { hand: ['Whirlwind Denial'], battlefield: lands('Island', 3) },
          P2: { hand: ['Scenario Salve'], battlefield: lands('Swamp', 5) },
        },
        script: [P2('/^Cast Scenario Salve/'), cast('Whirlwind Denial'), P2('/^Pay/')],
        expect: [life('P2', 43)],
      }),
    ).toEqual([]);
  });
  it('cosmic-rebirth-too-big — a card that costs more goes to your hand', () => {
    expect(
      play('Cosmic Rebirth', {
        seats: {
          P1: {
            hand: ['Cosmic Rebirth'],
            battlefield: ['Forest', 'Plains', 'Plains'],
            graveyard: ['Scenario Giant'],
          },
          P2: {},
        },
        script: [cast('Cosmic Rebirth', 'Scenario Giant')],
        expect: [zone('P1', 'hand', ['Scenario Giant']), life('P1', 43)],
      }),
    ).toEqual([]);
  });
  it('finale-of-revelation-ten — everything at X = 10', () => {
    expect(
      play('Finale of Revelation', {
        seats: {
          P1: {
            hand: ['Finale of Revelation'],
            battlefield: lands('Island', 12),
            graveyard: ['Scenario Bear'],
            libraryTop: lands('Plains', 11),
          },
          P2: {},
        },
        script: [P1('/Cast Finale of Revelation.*X ?= ?10\\b/'), P1('Choose none')],
        expect: [
          zone('P1', 'graveyard', [], ['Scenario Bear']),
          zone('P1', 'exile', ['Finale of Revelation']),
        ],
      }),
    ).toEqual([]);
  });
  it('dream-cache-on-top — both on top', () => {
    expect(
      play('Dream Cache', {
        seats: {
          P1: {
            hand: ['Dream Cache'],
            battlefield: lands('Island', 3),
            libraryTop: ['Plains', 'Swamp', 'Forest'],
          },
          P2: {},
        },
        script: [
          cast('Dream Cache'),
          P1('Put them on top'),
          P1('/Plains/'),
          P1('/Swamp/'),
          P1('Keep the current top order'),
        ],
        expect: [zone('P1', 'hand', ['Forest'], ['Plains', 'Swamp'])],
      }),
    ).toEqual([]);
  });
  it('coalition-victory-missing-color — no win without a creature of each color', () => {
    expect(
      play('Coalition Victory', {
        seats: {
          P1: {
            hand: ['Coalition Victory'],
            battlefield: [
              'Scenario Goblin',
              'Plains',
              'Island',
              'Swamp',
              'Mountain',
              'Forest',
              'Plains',
              'Plains',
              'Plains',
            ],
          },
          P2: {},
        },
        script: [cast('Coalition Victory')],
        expect: [zone('P1', 'graveyard', ['Coalition Victory'])],
      }),
    ).toEqual([]);
    const over = lastRun?.engine.getState().eventLog.find((event) => event.type === 'gameOver');
    expect(over?.payload).toMatchObject({ winner: null });
  });
  it('reckless-endeavor-dice — damage from one die, Treasures from the other', () => {
    expect(
      play('Reckless Endeavor', {
        seats: {
          P1: { hand: ['Reckless Endeavor'], battlefield: lands('Mountain', 7) },
          P2: { battlefield: ['Scenario Goblin'] },
        },
        script: [cast('Reckless Endeavor'), P1('/^Choose 6/')],
        expect: [
          zone('P2', 'graveyard', ['Scenario Goblin']),
          zone('P1', 'battlefield', ['Treasure']),
        ],
      }),
    ).toEqual([]);
  });
  it('arcane-endeavor-dice — cards from one die, a free spell from the other', () => {
    expect(
      play('Arcane Endeavor', {
        seats: {
          P1: { hand: ['Arcane Endeavor', 'Scenario Mend'], battlefield: lands('Island', 7) },
          P2: {},
        },
        script: [cast('Arcane Endeavor'), P1('/^Choose 6/'), P1('/^Cast Scenario Mend/')],
        expect: [life('P1', 41)],
      }),
    ).toEqual([]);
  });
  it("mind-grind-not-zero — X can't be 0", () => {
    expect(() =>
      play('Mind Grind', {
        seats: { P1: { hand: ['Mind Grind'], battlefield: ['Island', 'Swamp', 'Swamp'] }, P2: {} },
        script: [P1('/Cast Mind Grind.*X ?= ?0\\b/')],
        expect: [life('P1', 40)],
      }),
    ).toThrow();
  });
});
