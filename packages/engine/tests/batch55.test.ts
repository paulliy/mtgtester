/**
 * Batch 55 readings:
 * - earthbend, airbend and firebending (CR 701.65, 701.66, 702.189).
 * - echo and cumulative upkeep with costs that aren't mana (CR 702.30, 702.24).
 * - Powerstones, "discover N" and "discover X", proliferate more than once and its trigger, an
 *   opponent's crime, and what happens after an amass.
 * - "exchange control of …" (CR 701.12), power, toughness and total size filters.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch55-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Whirlpool Rider'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
  } as OracleCard);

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
  creature('Scenario Bear', 'Bear'),
  creature('Scenario Ogre', 'Ogre', '3'),
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Titan', 'Giant', '6'),
  creature('Scenario Ally', 'Human Ally'),
  creature('Scenario Goblin', 'Goblin', '1'),
  { name: 'Scenario Arbor', typeLine: 'Land Creature — Dryad', power: '1', toughness: '1' },
  creature('Scenario Dino', 'Dinosaur', '3'),
  { ...creature('Scenario Lancer', 'Human', '4'), toughness: '1' },
  { ...creature('Scenario Whale', 'Whale', '4'), manaCost: '{4}' },
  spell('Scenario Trinket', 'Artifact', ''),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Quake', 'Instant', 'Destroy target land.'),
  spell('Scenario Smash', 'Instant', 'Destroy target artifact.'),
  spell('Scenario Wrench', 'Instant', 'Untap target artifact.'),
  spell('Scenario Spark', 'Instant', 'You gain 1 life.', '{R}'),
  spell('Scenario Rite', 'Sorcery', 'You gain 1 life.', '{R}'),
  spell('Scenario Growth', 'Instant', 'Target creature gets +1/+1 until end of turn.'),
  spell('Scenario Raise', 'Sorcery', 'Create a 1/1 white Soldier creature token.'),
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
    'batch55.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});

const COMBAT = { continue: { throughCombat: true } };
const END_STEP = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
};

const UPKEEP = { continue: { throughUpkeeps: 4 } };
const tokens = (name: string): number =>
  lastRun!.engine.getState().battlefield.filter((perm) => perm.name === name).length;

describe('batch 55', () => {
  it('batch55-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch55-refusals — a cost, a count or a target that cannot be read stays unread', () => {
    for (const line of [
      'Echo—Discard a card.',
      'Cumulative upkeep—Pay {1} or 1 life.',
      'Firebending X',
      'When this creature enters, earthbend X.',
      'When this creature enters, airbend target creature or spell.',
      'When this creature enters, discover X.',
      'When this creature enters, proliferate X times.',
      'When this creature enters, exchange control of target creature and target spell.',
      'When this creature enters, amass Orcs 2, then the Army you amassed wibbles.',
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  describe('earthbend', () => {
    it('haru-hidden-talent — Haru, Hidden Talent earthbends for another Ally only', () => {
      const enter = (name: string, size: number) =>
        play('Haru, Hidden Talent', {
          seats: {
            P1: {
              hand: [name],
              battlefield: ['Haru, Hidden Talent', 'Wastes'],
            },
          },
          script: [P1(`/^Cast ${name}/`)],
          expect:
            size === 0
              ? [{ event: { type: 'earthbend', count: 0 } }]
              : [stats('Wastes', size, size), { event: { type: 'earthbend', count: 1 } }],
        });
      expect(enter('Scenario Ally', 1)).toEqual([]);
      expect(enter('Scenario Bear', 0)).toEqual([]);
    });

    it('the-boulder — The Boulder, Ready to Rumble counts creatures with power 4 or greater', () => {
      expect(
        play('The Boulder, Ready to Rumble', {
          seats: {
            P1: {
              battlefield: [
                'The Boulder, Ready to Rumble',
                'Scenario Titan',
                'Scenario Ogre',
                'Wastes',
              ],
            },
          },
          script: [P1('Declare attackers', ['P2', '__no_attack__', '__no_attack__'])],
          expect: [stats('Wastes', 2, 2), life('P2', 36)],
          ...COMBAT,
        }),
      ).toEqual([]);
    });

    it("rockalanche — Rockalanche counts Forests; Bumi's Feast Lecture counts Foods twice", () => {
      expect(
        play('Rockalanche', {
          seats: { P1: { hand: ['Rockalanche'], battlefield: [...lands('Forest', 3), 'Wastes'] } },
          script: [P1('/^Cast Rockalanche/', ['Wastes'])],
          expect: [stats('Wastes', 3, 3)],
        }),
      ).toEqual([]);
      expect(
        play("Bumi's Feast Lecture", {
          seats: {
            P1: { hand: ["Bumi's Feast Lecture"], battlefield: [...lands('Forest', 2), 'Wastes'] },
          },
          script: [P1("/^Cast Bumi's Feast Lecture/", ['Wastes'])],
          expect: [stats('Wastes', 2, 2), zone('P1', 'battlefield', ['Food'])],
        }),
      ).toEqual([]);
    });

    it('cracked-earth-technique — Cracked Earth Technique can earthbend one land twice', () => {
      expect(
        play('Cracked Earth Technique', {
          seats: {
            P1: {
              hand: ['Cracked Earth Technique'],
              battlefield: [...lands('Forest', 5), 'Wastes'],
            },
          },
          script: [P1('/^Cast Cracked Earth Technique/', ['Wastes', 'Wastes'])],
          expect: [stats('Wastes', 6, 6), life('P1', 43)],
        }),
      ).toEqual([]);
    });
  });

  describe('airbend', () => {
    it('airbending-lesson-owner — only the owner may cast a card Airbending Lesson exiled', () => {
      expect(() =>
        play('Airbending Lesson', {
          seats: {
            P1: { hand: ['Airbending Lesson'], battlefield: lands('Plains', 8) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1('/^Cast Airbending Lesson/', ['Scenario Bear']), P1('/Cast Scenario Bear/')],
          expect: [],
        }),
      ).toThrow(/unused step/);
      expect(
        play('Airbending Lesson', {
          seats: {
            P1: { hand: ['Airbending Lesson'], battlefield: lands('Plains', 3) },
            P2: { battlefield: ['Scenario Bear', ...lands('Plains', 2)] },
          },
          script: [
            P1('/^Cast Airbending Lesson/', ['Scenario Bear']),
            { player: 'P2', choose: '/Cast Scenario Bear/' },
          ],
          expect: [zone('P2', 'battlefield', ['Scenario Bear'])],
          continue: { throughPrecombatMains: 1 },
        }),
      ).toEqual([]);
    });

    it('airbender-ascension-land — a land Airbender Ascension exiled cannot be played', () => {
      const airbend = (name: string, again: string) =>
        play('Airbender Ascension', {
          seats: {
            P1: { hand: ['Airbender Ascension'], battlefield: [...lands('Plains', 4), name] },
          },
          script: [P1('/^Cast Airbender Ascension/'), P1(`Target ${name}`), P1(again)],
          expect: [zone('P1', 'battlefield', [name])],
        });
      expect(airbend('Scenario Bear', '/^Cast Scenario Bear/')).toEqual([]);
      // Airbend allows a cast, and a land is never cast (CR 701.65a, 305.1).
      expect(() => airbend('Scenario Arbor', '/^Play Scenario Arbor/')).toThrow(/unused step/);
    });

    it('monk-gyatso — Monk Gyatso airbends a targeted creature out of the way', () => {
      const board = {
        P1: {
          hand: ['Scenario Growth'],
          battlefield: ['Plains', 'Monk Gyatso', 'Scenario Bear'],
        },
      };
      expect(
        play('Monk Gyatso', {
          seats: board,
          script: [P1('/^Cast Scenario Growth/', ['Scenario Bear']), P1('/^(Yes|Use|Accept)/')],
          expect: [zone('P1', 'exile', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      // "another creature": Gyatso does not save itself.
      expect(
        play('Monk Gyatso', {
          seats: board,
          script: [P1('/^Cast Scenario Growth/', ['Monk Gyatso'])],
          expect: [stats('Monk Gyatso', 4, 4)],
        }),
      ).toEqual([]);
    });

    it('airbender-ascension — Airbender Ascension blinks a creature at four quest counters', () => {
      const end = (quest: number, returns: number) =>
        play('Airbender Ascension', {
          seats: {
            P1: {
              battlefield: [
                { card: 'Airbender Ascension', counters: { quest } },
                { card: 'Scenario Bear', tapped: true },
              ],
            },
          },
          script: returns === 0 ? [] : [P1('/Scenario Bear/')],
          expect: [
            { tapped: { card: 'Scenario Bear', equals: returns === 0 } },
            // The creature that returns is one more that entered.
            {
              counters: { card: 'Airbender Ascension', counter: 'quest', equals: quest + returns },
            },
          ],
          ...END_STEP,
        });
      expect(end(4, 1)).toEqual([]);
      expect(end(3, 0)).toEqual([]);
    });
  });

  describe('firebending', () => {
    const attackWith = (name: string) =>
      play('Fire Sages', {
        seats: { P1: { hand: [name], battlefield: ['Fire Sages'] } },
        script: [P1('Declare attackers', ['P2']), P1(`/^Cast ${name}/`)],
        expect: [life('P1', 41), life('P2', 38)],
        continue: { throughCombat: true, toPostcombatMain: true },
      });
    it('fire-sages-mana-ends-with-combat — Fire Sages mana is gone after combat', () => {
      expect(attackWith('Scenario Spark')).toEqual([]);
      expect(() => attackWith('Scenario Rite')).toThrow(/unused step/);
    });

    it('sun-warriors — Sun Warriors adds one red mana for each creature you control', () => {
      const attackBeside = (others: string[]) =>
        play('Sun Warriors', {
          seats: { P1: { battlefield: ['Sun Warriors', ...others] } },
          script: [
            P1('Declare attackers', ['P2', ...others.map(() => '__no_attack__')]),
            P1('/Sun Warriors/'),
          ],
          expect: [zone('P1', 'battlefield', ['Ally'])],
          ...COMBAT,
        });
      const four = ['Scenario Bear', 'Scenario Ogre', 'Scenario Elf', 'Scenario Titan'];
      expect(attackBeside(four)).toEqual([]);
      expect(() => attackBeside(four.slice(1))).toThrow(/unused step/);
    });
  });

  describe('echo and cumulative upkeep', () => {
    it('karmic-guide — Karmic Guide returns a creature and asks for its echo cost', () => {
      expect(
        play('Karmic Guide', {
          seats: {
            P1: {
              hand: ['Karmic Guide'],
              battlefield: lands('Plains', 10),
              graveyard: ['Scenario Titan'],
            },
          },
          script: [P1('/^Cast Karmic Guide/'), P1('/^Pay/')],
          expect: [zone('P1', 'battlefield', ['Karmic Guide', 'Scenario Titan'])],
          ...UPKEEP,
        }),
      ).toEqual([]);
    });

    it('braid-of-fire — Braid of Fire adds one red mana for each age counter', () => {
      const upkeep = (choose: string, expects: unknown[]) =>
        play('Braid of Fire', {
          seats: { P1: { battlefield: [{ card: 'Braid of Fire', counters: { age: 2 } }] } },
          script: [P1(choose)],
          expect: expects,
          ...UPKEEP,
        });
      expect(
        upkeep('/^Pay/', [
          { counters: { card: 'Braid of Fire', counter: 'age', equals: 3 } },
          { event: { type: 'manaAdded', count: 1 } },
        ]),
      ).toEqual([]);
      expect(
        upkeep('Sacrifice Braid of Fire', [zone('P1', 'graveyard', ['Braid of Fire'])]),
      ).toEqual([]);
    });

    it('wall-of-shards — Wall of Shards and Sheltering Ancient help an opponent', () => {
      expect(
        play('Wall of Shards', {
          seats: { P1: { battlefield: [{ card: 'Wall of Shards', counters: { age: 1 } }] } },
          script: [P1('/^Pay/'), P1('P2 gains 1 life'), P1('P3 gains 1 life')],
          expect: [life('P2', 41), life('P3', 41), zone('P1', 'battlefield', ['Wall of Shards'])],
          ...UPKEEP,
        }),
      ).toEqual([]);
      expect(
        play('Sheltering Ancient', {
          seats: {
            P1: { battlefield: ['Sheltering Ancient'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1('/^Pay/')],
          expect: [
            stats('Scenario Bear', 3, 3, 'P2'),
            zone('P1', 'battlefield', ['Sheltering Ancient']),
          ],
          ...UPKEEP,
        }),
      ).toEqual([]);
      // No opposing creature: the cost cannot be paid.
      expect(
        play('Sheltering Ancient', {
          seats: { P1: { battlefield: ['Sheltering Ancient', 'Scenario Bear'] } },
          script: [],
          expect: [zone('P1', 'graveyard', ['Sheltering Ancient'])],
          ...UPKEEP,
        }),
      ).toEqual([]);
    });

    it('phyrexian-soulgorger-short — Phyrexian Soulgorger dies when it cannot be paid in full', () => {
      expect(
        play('Phyrexian Soulgorger', {
          seats: {
            P1: {
              battlefield: [
                { card: 'Phyrexian Soulgorger', counters: { age: 2 } },
                'Scenario Bear',
              ],
            },
          },
          script: [],
          expect: [
            zone('P1', 'graveyard', ['Phyrexian Soulgorger']),
            zone('P1', 'battlefield', ['Scenario Bear']),
          ],
          ...UPKEEP,
        }),
      ).toEqual([]);
    });
  });

  describe('Powerstones', () => {
    it('stern-lesson-powerstone — a Powerstone from Stern Lesson pays for artifacts only', () => {
      const spend = (name: string) =>
        play('Stern Lesson', {
          seats: {
            P1: {
              hand: ['Stern Lesson', 'Scenario Wrench', name],
              battlefield: lands('Island', 4),
              libraryTop: ['Forest', 'Plains'],
            },
          },
          script: [
            P1('/^Cast Stern Lesson/'),
            P1('/Forest/'),
            P1('/^Cast Scenario Wrench/', ['Powerstone']),
            P1(`/^Cast ${name}/`),
          ],
          expect: [zone('P1', 'battlefield', [name])],
        });
      expect(spend('Scenario Trinket')).toEqual([]);
      expect(() => spend('Scenario Bear')).toThrow(/unused step/);
    });

    it('slagstone-refinery — Slagstone Refinery sees a nontoken artifact leave', () => {
      const smash = (target: string, extra: unknown[], stones: number) => {
        const failures = play('Slagstone Refinery', {
          seats: {
            P1: {
              hand: ['Scenario Smash'],
              battlefield: ['Mountain', 'Slagstone Refinery', ...extra],
            },
          },
          script: [P1('/^Cast Scenario Smash/', [target])],
          expect: [],
        });
        expect(tokens('Powerstone')).toBe(stones);
        return failures;
      };
      expect(smash('Scenario Trinket', ['Scenario Trinket'], 1)).toEqual([]);
      expect(smash('Slagstone Refinery', ['Scenario Trinket'], 1)).toEqual([]);
    });

    it('sarinth-greatwurm — Sarinth Greatwurm makes a tapped Powerstone for each land', () => {
      expect(
        play('Sarinth Greatwurm', {
          seats: { P1: { hand: ['Forest'], battlefield: ['Sarinth Greatwurm'] } },
          script: [P1('/^Play Forest/')],
          expect: [{ tapped: { card: 'Powerstone', equals: true } }],
        }),
      ).toEqual([]);
    });
  });

  it('pantlaza — Pantlaza, Sun-Favored discovers the toughness, once each turn', () => {
    expect(
      play('Pantlaza, Sun-Favored', {
        seats: {
          P1: {
            hand: ['Scenario Dino'],
            battlefield: ['Forest', 'Pantlaza, Sun-Favored'],
            // Whale costs 4, more than the Dinosaur's toughness 3.
            libraryTop: ['Scenario Whale', 'Scenario Bear'],
          },
        },
        script: [
          P1('/^Cast Scenario Dino/'),
          P1('/^(Yes|Use|Accept)/'),
          P1('/^Cast Scenario Bear/'),
        ],
        expect: [zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Whale'])],
      }),
    ).toEqual([]);
  });

  it('serum-snare — Serum Snare proliferates only for mana value 3 or less', () => {
    const snare = (name: string, size: number) =>
      play('Serum Snare', {
        seats: {
          P1: {
            hand: ['Serum Snare'],
            battlefield: [
              ...lands('Island', 2),
              { card: 'Scenario Bear', counters: { '+1/+1': 1 } },
            ],
          },
          P2: { battlefield: [name] },
        },
        script: [
          P1('/^Cast Serum Snare/', [name]),
          ...(size === 4 ? [P1('Proliferate Scenario Bear')] : []),
        ],
        expect: [zone('P2', 'hand', [name]), stats('Scenario Bear', size, size)],
      });
    expect(snare('Scenario Ogre', 4)).toEqual([]);
    expect(snare('Scenario Whale', 3)).toEqual([]);
  });

  it('patrolling-peacemaker-own-crime — Patrolling Peacemaker ignores your own crimes', () => {
    expect(
      play('Patrolling Peacemaker', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Swamp', { card: 'Patrolling Peacemaker', counters: { '+1/+1': 2 } }],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Bear'])],
        expect: [
          stats('Patrolling Peacemaker', 2, 2),
          { event: { type: 'triggerOnStack', count: 0 } },
        ],
      }),
    ).toEqual([]);
  });

  describe('amass, then', () => {
    it('widespread-brutality — Widespread Brutality spares Armies', () => {
      expect(
        play('Widespread Brutality', {
          seats: {
            P1: {
              hand: ['Widespread Brutality'],
              battlefield: [...lands('Mountain', 3), 'Swamp', 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Elf'] },
          },
          script: [P1('/^Cast Widespread Brutality/')],
          expect: [
            zone('P1', 'graveyard', ['Scenario Bear']),
            zone('P2', 'graveyard', ['Scenario Elf']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
            stats('Zombie Army', 2, 2),
          ],
        }),
      ).toEqual([]);
    });

    it('surrounded-by-orcs — Surrounded by Orcs mills for the whole Army', () => {
      expect(
        play('Surrounded by Orcs', {
          seats: {
            P1: { hand: ['Surrounded by Orcs'], battlefield: lands('Island', 4) },
            P2: { libraryTop: ['Forest', 'Plains', 'Mountain', 'Scenario Bear'] },
          },
          script: [P1('/^Cast Surrounded by Orcs/', ['P2'])],
          expect: [zone('P2', 'graveyard', ['Forest', 'Plains', 'Mountain'], ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('assault-on-osgiliath — Assault on Osgiliath helps Goblins and Orcs', () => {
      expect(
        play('Assault on Osgiliath', {
          seats: {
            P1: {
              hand: ['Assault on Osgiliath'],
              battlefield: [...lands('Mountain', 5), 'Scenario Goblin', 'Scenario Bear'],
            },
          },
          script: [P1('/^Cast Assault on Osgiliath.*X ?= ?2$/')],
          expect: [
            stats('Orc Army', 2, 2),
            { keywords: { card: 'Orc Army', has: ['double strike', 'haste'] } },
            { keywords: { card: 'Scenario Goblin', has: ['double strike', 'haste'] } },
            { keywords: { card: 'Scenario Bear', lacks: ['double strike', 'haste'] } },
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('exchange control', () => {
    it('vedalken-plotter-lost-target — Vedalken Plotter exchanges nothing without both lands', () => {
      expect(
        play('Vedalken Plotter', {
          seats: {
            P1: {
              hand: ['Vedalken Plotter', 'Scenario Quake'],
              battlefield: [...lands('Island', 4), 'Wastes'],
            },
            P2: { battlefield: ['Mountain'] },
          },
          script: [
            P1('/^Cast Vedalken Plotter/'),
            P1('Targets for Vedalken Plotter', ['Wastes', 'Mountain']),
            P1('/^Cast Scenario Quake/', ['Mountain']),
          ],
          expect: [
            zone('P1', 'battlefield', ['Wastes']),
            { event: { type: 'gainControl', count: 0 } },
          ],
        }),
      ).toEqual([]);
    });

    it('eyes-everywhere — Eyes Everywhere trades itself for a permanent', () => {
      expect(
        play('Eyes Everywhere', {
          seats: {
            P1: { battlefield: [...lands('Island', 6), 'Eyes Everywhere'] },
            P2: { battlefield: ['Scenario Titan'] },
          },
          script: [P1('/Eyes Everywhere/', ['Scenario Titan'])],
          expect: [
            zone('P1', 'battlefield', ['Scenario Titan'], ['Eyes Everywhere']),
            zone('P2', 'battlefield', ['Eyes Everywhere'], ['Scenario Titan']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('size filters', () => {
    it('repel-calamity — Repel Calamity needs power or toughness 4 or greater', () => {
      const repel = (name: string) =>
        play('Repel Calamity', {
          seats: {
            P1: { hand: ['Repel Calamity'], battlefield: lands('Plains', 2) },
            P2: { battlefield: [name] },
          },
          script: [P1('/^Cast Repel Calamity/', [name])],
          expect: [zone('P2', 'graveyard', [name])],
        });
      expect(repel('Scenario Lancer')).toEqual([]);
      expect(() => repel('Scenario Ogre')).toThrow(/unused step/);
    });

    it('arnyn — Arnyn, Deathbloom Botanist sees power or toughness 1 or less', () => {
      const kill = (name: string, total: number) =>
        play('Arnyn, Deathbloom Botanist', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Swamp', 'Arnyn, Deathbloom Botanist', name],
            },
          },
          script: [
            P1('/^Cast Scenario Doom/', [name]),
            ...(total === 42 ? [P1('/Targets for Arnyn/', ['P2'])] : []),
          ],
          expect: [life('P1', total), life('P2', 80 - total)],
        });
      expect(kill('Scenario Lancer', 42)).toEqual([]);
      expect(kill('Scenario Bear', 40)).toEqual([]);
    });
  });

  it('fateful-absence — Fateful Absence gives the Clue to the controller', () => {
    expect(
      play('Fateful Absence', {
        seats: {
          P1: { hand: ['Fateful Absence'], battlefield: lands('Plains', 2) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Fateful Absence/', ['Scenario Bear'])],
        expect: [
          zone('P2', 'graveyard', ['Scenario Bear']),
          zone('P2', 'battlefield', ['Clue']),
          zone('P1', 'battlefield', [], ['Clue']),
        ],
      }),
    ).toEqual([]);
  });
});
