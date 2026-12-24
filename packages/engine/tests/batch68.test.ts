/**
 * Batch 68 readings:
 * - several creatures dealing damage together, and damage to a creature's neighbours.
 * - permanents put at a named place in their owner's library, or found by name or mana value.
 * - tokens and cards counted from what was milled, and halves of libraries.
 * - "up to X target …" triggers, sums of two counts, and until-end-of-turn watchers.
 * - cards put into a graveyard this turn coming back together.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { pinStore } from './scenario/pin-store';
import { runScenario, scenarioFailures } from './scenario/runner';

const probe = (oracleText: string) =>
  interpretCard({
    ...pinStore.get('Leveler')!,
    name: 'Probe',
    oracleId: 'probe',
    typeLine: 'Creature — Bear',
    types: ['Creature'],
    subtypes: ['Bear'],
    oracleText,
  } as never);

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
  creature('Scenario Imp', 'Imp', '2', 'Flying'),
  creature('Scenario Greeter', 'Elf', '1', 'When this creature enters, you gain 1 life.'),
  creature('Scenario Drake', 'Bird Drake', '2', 'Flying'),
  creature('Scenario Dog', 'Dog', '2', 'Cycling {1}'),
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+0.\nEquip {1}'),
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Bolt', 'Instant', 'Scenario Bolt deals 3 damage to any target.'),
  spell('Scenario Tap', 'Instant', 'Tap target creature.'),
  creature('Scenario Spirit', 'Spirit', '1'),
  creature('Scenario Pinger', 'Wizard', '1', '{T}: This creature deals 1 damage to any target.'),
  creature('Scenario Shrine', 'Shrine', '1'),
  creature('Scenario Dinosaur', 'Dinosaur', '3'),
  creature('Scenario Pirate', 'Pirate', '2'),
  creature('Scenario Wizard', 'Wizard', '2'),
  { ...creature('Scenario Gold', 'Bear', '2'), manaCost: '{R}{G}' },
  spell('Scenario Steal', 'Instant', 'Gain control of target creature.'),
  spell('Scenario Mill', 'Sorcery', 'Mill three cards.'),
  spell('Scenario Wipe', 'Sorcery', 'Destroy all creatures.'),
  spell('Scenario Raze', 'Instant', 'Destroy target land.'),
  { ...creature('Scenario Angel', 'Angel', '2', 'Flying'), manaCost: '{2}{W}' },
  { ...creature('Scenario Hulk', 'Beast', '4'), manaCost: '{2}{G}' },
  { ...creature('Scenario Colossus', 'Giant', '6'), manaCost: '{5}{G}' },
  creature('Scenario Goblin', 'Goblin', '1'),
  creature('Scenario Vampire', 'Vampire', '2'),
  creature('Scenario Dragon', 'Dragon', '4', 'Flying'),
  spell('Scenario Clue', 'Artifact', '{T}: Add {C}.'),
  creature('Scenario Zombie', 'Zombie', '2'),
  creature('Scenario Elf', 'Elf', '1'),
  { ...creature('Scenario Hero', 'Human', '3'), typeLine: 'Legendary Creature — Human' },
  { ...spell('Scenario Relic', 'Artifact', '{T}: Add {C}.'), manaCost: '{3}' },
  spell('Scenario Ward', 'Enchantment', 'You have hexproof.'),
  spell(
    'Scenario Twins',
    'Sorcery',
    'Each opponent creates two 1/1 white Soldier creature tokens.',
  ),
  spell('Scenario Snack', 'Sorcery', 'Create a Food token.'),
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
    'batch68.test.ts',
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

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });
const P3 = (choose: string) => ({ ...P1(choose), player: 'P3' });
const P4 = (choose: string) => ({ ...P1(choose), player: 'P4' });
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

const attack = (...defenders: string[]) => P1('Declare attackers', defenders);
const COMBAT = { continue: { throughCombat: true } };

const player = (id: string) => lastRun!.engine.getState().players.find((each) => each.id === id)!;
const top = (id: string, n: number) =>
  player(id)
    .library.slice(0, n)
    .map((card) => card.name);

describe('batch 68', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, up to two target creatures you control each deal damage equal to their toughness to another target creature.',
      'When this creature enters, the owner of target creature puts it into their library third from the top or on the bottom.',
      'When this creature enters, exile target creature and all tokens that player controls with the same power as that permanent.',
      'When this creature enters, target opponent mills three cards, then you draw a card for each frob card put into their graveyard this way.',
      'When this creature enters, each player who controls a frob creates a 2/2 green Bear creature token.',
      'Whenever you scry, tap up to X target creatures, where X is the number of frobs revealed this way.',
      'Until end of turn, whenever a frob dies, draw a card.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('damage dealt together', () => {
    it('band-together-two — two creatures hit one', () => {
      expect(
        play('Band Together', {
          seats: {
            P1: {
              hand: ['Band Together'],
              battlefield: [...lands('Forest', 3), 'Scenario Bear', 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Colossus', 'Scenario Imp'] },
          },
          script: [
            cast('Band Together', 'Scenario Imp'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Ogre'),
          ],

          expect: [zone('P2', 'graveyard', ['Scenario Imp'])],
        }),
      ).toEqual([]);
    });
    it('friendly-rivalry-legend — a legendary partner adds its power', () => {
      expect(
        play('Friendly Rivalry', {
          seats: {
            P1: {
              hand: ['Friendly Rivalry'],
              battlefield: ['Mountain', 'Forest', 'Scenario Bear', 'Scenario Hero'],
            },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [
            cast('Friendly Rivalry', 'Scenario Bear', 'Scenario Hulk'),
            P1('Target Scenario Hero'),
          ],

          expect: [zone('P2', 'graveyard', ['Scenario Hulk'])],
        }),
      ).toEqual([]);
    });
    it('friendly-rivalry-alone — the second creature is optional', () => {
      expect(
        play('Friendly Rivalry', {
          seats: {
            P1: {
              hand: ['Friendly Rivalry'],
              battlefield: ['Mountain', 'Forest', 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [cast('Friendly Rivalry', 'Scenario Bear', 'Scenario Hulk')],

          expect: [zone('P2', 'battlefield', ['Scenario Hulk'])],
        }),
      ).toEqual([]);
    });
    it('signature-slam-modified — only modified creatures join in', () => {
      expect(
        play('Signature Slam', {
          seats: {
            P1: {
              hand: ['Signature Slam'],
              battlefield: [...lands('Forest', 3), 'Scenario Bear', 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [cast('Signature Slam', 'Scenario Bear', 'Scenario Hulk')],

          expect: [zone('P2', 'battlefield', ['Scenario Hulk']), stats('Scenario Bear', 3, 3)],
        }),
      ).toEqual([]);
    });
    it('spinning-wheel-kick-x — X targets each take its power', () => {
      expect(
        play('Spinning Wheel Kick', {
          seats: {
            P1: {
              hand: ['Spinning Wheel Kick'],
              battlefield: [...lands('Forest', 6), 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Imp', 'Scenario Dog'] },
          },
          script: [
            P1('/^Cast Spinning Wheel Kick.*X ?= ?2/', ['Scenario Ogre']),
            P1('Target Scenario Bear'),
            P1('Target Scenario Imp'),
          ],

          expect: [
            zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Imp']),
            zone('P2', 'battlefield', ['Scenario Dog']),
          ],
        }),
      ).toEqual([]);
    });
    it('fear-fire-foes-neighbours — X to it and 1 to the others there', () => {
      expect(
        play('Fear, Fire, Foes!', {
          seats: {
            P1: {
              hand: ['Fear, Fire, Foes!'],
              battlefield: [...lands('Mountain', 4), 'Scenario Goblin'],
            },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Elf'] },
          },
          script: [P1('/^Cast Fear, Fire, Foes!.*X ?= ?3/', ['Scenario Ogre'])],

          expect: [
            zone('P2', 'graveyard', ['Scenario Ogre', 'Scenario Elf']),
            zone('P1', 'battlefield', ['Scenario Goblin']),
          ],
        }),
      ).toEqual([]);
    });
    it('fear-fire-foes-target-once — the target is not hit twice', () => {
      expect(
        play('Fear, Fire, Foes!', {
          seats: {
            P1: { hand: ['Fear, Fire, Foes!'], battlefield: lands('Mountain', 2) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Elf'] },
          },
          script: [P1('/^Cast Fear, Fire, Foes!.*X ?= ?1/', ['Scenario Bear'])],

          expect: [zone('P2', 'battlefield', ['Scenario Bear'], ['Scenario Elf'])],
        }),
      ).toEqual([]);
    });
    it('burning-suns-avatar-both — an opponent and a creature', () => {
      expect(
        play("Burning Sun's Avatar", {
          seats: {
            P1: { hand: ["Burning Sun's Avatar"], battlefield: lands('Mountain', 6) },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [
            cast("Burning Sun's Avatar"),
            P1('/^Targets for/', ['P2']),
            P1('Target Scenario Ogre'),
          ],

          expect: [life('P2', 37), zone('P2', 'graveyard', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('mogg-maniac-reflects — it hits an opponent for as much', () => {
      expect(
        play('Mogg Maniac', {
          seats: { P1: { hand: ['Scenario Bolt'], battlefield: ['Mountain', 'Mogg Maniac'] } },
          script: [cast('Scenario Bolt', 'Mogg Maniac'), P1('/^Targets for/', ['P3'])],

          expect: [life('P3', 37)],
        }),
      ).toEqual([]);
    });
    it('play-with-fire-player — a damaged player lets you scry', () => {
      expect(
        play('Play with Fire', {
          seats: {
            P1: {
              hand: ['Play with Fire'],
              battlefield: ['Mountain'],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [cast('Play with Fire', 'P2'), P1('/bottom/i')],

          expect: [life('P2', 38), zone('P1', 'library', ['Plains'])],
        }),
      ).toEqual([]);
    });
    it('play-with-fire-creature — a creature does not', () => {
      expect(
        play('Play with Fire', {
          seats: {
            P1: {
              hand: ['Play with Fire'],
              battlefield: ['Mountain'],
              libraryTop: ['Island', 'Plains'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Play with Fire', 'Scenario Bear')],

          expect: [zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
  });

  describe('places in a library', () => {
    it('temporal-cleansing-second — its owner picks second from the top', () => {
      expect(
        play('Temporal Cleansing', {
          seats: {
            P1: { hand: ['Temporal Cleansing'], battlefield: lands('Island', 4) },
            P2: { battlefield: ['Scenario Bear'], libraryTop: ['Forest', 'Swamp'] },
          },
          script: [
            cast('Temporal Cleansing', 'Scenario Bear'),
            P2('Put Scenario Bear second from the top'),
          ],

          expect: [zone('P2', 'library', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(top('P2', 2)).toEqual(['Forest', 'Scenario Bear']);
    });
    it('lost-days-bottom — or the bottom, and you get a Clue', () => {
      expect(
        play('Lost Days', {
          seats: {
            P1: { hand: ['Lost Days'], battlefield: lands('Island', 5) },
            P2: { battlefield: ['Scenario Bear'], libraryTop: ['Forest', 'Swamp'] },
          },
          script: [cast('Lost Days', 'Scenario Bear'), P2('Put Scenario Bear on the bottom')],

          expect: [zone('P2', 'library', ['Scenario Bear']), zone('P1', 'battlefield', ['Clue'])],
        }),
      ).toEqual([]);
      expect(top('P2', 2)).toEqual(['Forest', 'Swamp']);
    });
    it('lost-to-legend-fourth — fourth from the top', () => {
      expect(
        play('Lost to Legend', {
          seats: {
            P1: { hand: ['Lost to Legend'], battlefield: lands('Plains', 2) },
            P2: {
              battlefield: ['Scenario Hero'],
              libraryTop: ['Forest', 'Swamp', 'Island', 'Mountain'],
            },
          },
          script: [cast('Lost to Legend', 'Scenario Hero')],

          expect: [zone('P2', 'library', ['Scenario Hero'])],
        }),
      ).toEqual([]);
      expect(top('P2', 4)).toEqual(['Forest', 'Swamp', 'Island', 'Scenario Hero']);
    });
    it('oblation-owner-draws — its owner draws two', () => {
      expect(
        play('Oblation', {
          seats: {
            P1: { hand: ['Oblation'], battlefield: lands('Plains', 3) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Oblation', 'Scenario Bear')],

          expect: [zone('P2', 'battlefield', [], ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(player('P2').hand.length).toBe(2);
    });
    it('restorative-technique-land — life, a tapped land and a counter', () => {
      expect(
        play('Restorative Technique', {
          seats: {
            P1: {
              hand: ['Restorative Technique'],
              battlefield: [...lands('Forest', 3), 'Scenario Bear'],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [cast('Restorative Technique', 'P1'), P1('Target Scenario Bear'), P1('/Plains/')],

          expect: [
            life('P1', 42),
            { tapped: { card: 'Plains', player: 'P1', equals: true } },
            stats('Scenario Bear', 3, 3),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('the same name or mana value', () => {
    it('echoing-return-names — every copy comes back', () => {
      expect(
        play('Echoing Return', {
          seats: {
            P1: {
              hand: ['Echoing Return'],
              battlefield: ['Swamp'],
              graveyard: ['Scenario Bear', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Echoing Return', 'Scenario Bear#1')],

          expect: [
            zone('P1', 'hand', ['Scenario Bear', 'Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('legions-to-ashes-tokens — its token copies go too', () => {
      expect(
        play('Legions to Ashes', {
          seats: {
            P1: {
              hand: ['Scenario Twins', 'Legions to Ashes'],
              battlefield: ['Island', 'Plains', 'Swamp', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Scenario Twins'), P1('/^Cast Legions to Ashes/', ['P2:Soldier#1'])],

          expect: [
            zone('P2', 'battlefield', ['Scenario Bear'], ['Soldier']),
            zone('P3', 'battlefield', ['Soldier', 'Soldier']),
          ],
        }),
      ).toEqual([]);
    });
    it('mists-of-lorien-value — everything with that mana value', () => {
      expect(
        play('Mists of Lórien', {
          seats: {
            P1: {
              hand: ['Mists of Lórien'],
              battlefield: [...lands('Island', 3), 'Scenario Relic'],
            },
            P2: { battlefield: ['Scenario Angel', 'Scenario Bear'] },
          },
          script: [P1('/^Cast Mists of Lórien [^—]*$/', ['Scenario Angel'])],

          expect: [
            zone('P2', 'hand', ['Scenario Angel']),
            zone('P1', 'hand', ['Scenario Relic']),
            zone('P2', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('counting what was milled', () => {
    it('dread-summons-zombies — a Zombie for each creature card', () => {
      expect(
        play('Dread Summons', {
          seats: {
            P1: {
              hand: ['Dread Summons'],
              battlefield: lands('Swamp', 4),
              libraryTop: ['Scenario Bear', 'Island'],
            },
            P2: { libraryTop: ['Scenario Ogre', 'Scenario Imp'] },
            P3: { libraryTop: ['Island', 'Island'] },
            P4: { libraryTop: ['Island', 'Island'] },
          },
          script: [P1('/^Cast Dread Summons.*X ?= ?2/')],

          expect: [zone('P2', 'graveyard', ['Scenario Ogre', 'Scenario Imp'])],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(3);
    });
    it('patient-rebuilding-lands — a card for each land', () => {
      expect(
        play('Patient Rebuilding', {
          seats: {
            P1: { battlefield: ['Patient Rebuilding'] },
            P2: { libraryTop: ['Island', 'Scenario Bear', 'Plains'] },
          },
          script: [P1('/^Targets for/', ['P2'])],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P2', 'graveyard', ['Island', 'Scenario Bear', 'Plains'])],
        }),
      ).toEqual([]);
    });
    it('singularity-rupture-half — creatures die and libraries halve', () => {
      expect(
        play('Singularity Rupture', {
          seats: {
            P1: { hand: ['Singularity Rupture'], battlefield: [...lands('Swamp', 5), 'Island'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Singularity Rupture'), P1('Target P2'), P1('Choose no more targets')],

          expect: [zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      const left = player('P2').library.length;
      const milled = player('P2').graveyard.length - 1;
      expect(milled).toBe(Math.floor((left + milled) / 2));
      expect(player('P3').graveyard).toEqual([]);
    });
    it('malboro-each — each opponent discards, loses life and exiles', () => {
      expect(
        play('Malboro', {
          seats: {
            P1: { hand: ['Malboro'], battlefield: lands('Swamp', 6) },
            P2: { hand: ['Island'], libraryTop: ['Forest', 'Plains', 'Swamp', 'Mountain'] },
          },
          script: [cast('Malboro')],

          expect: [
            life('P2', 38),
            life('P3', 38),
            zone('P2', 'graveyard', ['Island']),
            zone('P2', 'exile', ['Forest', 'Plains', 'Swamp'], ['Mountain']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('amounts and up to X targets', () => {
    it('hobbits-sting-sum — creatures plus Foods', () => {
      expect(
        play("Hobbit's Sting", {
          seats: {
            P1: {
              hand: ['Scenario Snack', "Hobbit's Sting"],
              battlefield: [...lands('Plains', 3), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Imp'] },
          },
          script: [
            cast('Scenario Snack'),
            P1('Pass priority'),
            P1("/^Cast Hobbit's Sting/", ['Scenario Imp']),
          ],

          expect: [zone('P2', 'graveyard', ['Scenario Imp'])],
        }),
      ).toEqual([]);
    });
    it('slash-of-light-sum — creatures plus Equipment', () => {
      expect(
        play('Slash of Light', {
          seats: {
            P1: {
              hand: ['Slash of Light'],
              battlefield: [...lands('Plains', 2), 'Scenario Bear', 'Scenario Blade'],
            },
            P2: { battlefield: ['Scenario Imp', 'Scenario Ogre'] },
          },
          script: [cast('Slash of Light', 'Scenario Imp')],

          expect: [zone('P2', 'graveyard', ['Scenario Imp'])],
        }),
      ).toEqual([]);
    });
    it('war-report-life — creatures plus artifacts, everyone’s', () => {
      expect(
        play('War Report', {
          seats: {
            P1: { hand: ['War Report'], battlefield: [...lands('Plains', 4), 'Scenario Bear'] },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Relic'] },
          },
          script: [cast('War Report')],

          expect: [life('P1', 43)],
        }),
      ).toEqual([]);
    });
    it('gold-rush-treasures — twice your Treasures', () => {
      expect(
        play('Gold Rush', {
          seats: {
            P1: { hand: ['Gold Rush'], battlefield: [...lands('Forest', 2), 'Scenario Bear'] },
          },
          script: [cast('Gold Rush'), P1('Target Scenario Bear')],

          expect: [zone('P1', 'battlefield', ['Treasure']), stats('Scenario Bear', 4, 4)],
        }),
      ).toEqual([]);
    });
    it('rot-hulk-opponents — up to one Zombie for each opponent', () => {
      expect(
        play('Rot Hulk', {
          seats: {
            P1: {
              hand: ['Rot Hulk'],
              battlefield: lands('Swamp', 7),
              graveyard: ['Scenario Zombie', 'Scenario Zombie', 'Scenario Bear'],
            },
          },
          script: [
            cast('Rot Hulk'),
            P1('/^Target Scenario Zombie/'),
            P1('/^Target Scenario Zombie/'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Rot Hulk', 'Scenario Zombie', 'Scenario Zombie']),
            zone('P1', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('elvish-mariner-taps — scry 1 taps up to one', () => {
      expect(
        play('Elvish Mariner', {
          seats: {
            P1: { battlefield: ['Elvish Mariner'], libraryTop: ['Island'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [attack('P3'), P1('/Keep/'), P1('Target Scenario Ogre')],
          ...COMBAT,
          expect: [
            { tapped: { card: 'Scenario Ogre', player: 'P2', equals: true } },
            { tapped: { card: 'Scenario Bear', player: 'P2', equals: false } },
          ],
        }),
      ).toEqual([]);
    });
    it('elrond-counters — a counter on up to one creature for scry 1', () => {
      expect(
        play('Elrond, Master of Healing', {
          seats: {
            P1: {
              hand: ['Play with Fire'],
              battlefield: ['Mountain', 'Elrond, Master of Healing', 'Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Play with Fire', 'P2'), P1('/Keep/'), P1('Target Scenario Bear')],

          expect: [stats('Scenario Bear', 3, 3)],
        }),
      ).toEqual([]);
    });
    it('incremental-blight-three — one, two and three counters', () => {
      expect(
        play('Incremental Blight', {
          seats: {
            P1: { hand: ['Incremental Blight'], battlefield: lands('Swamp', 5) },
            P2: { battlefield: ['Scenario Hulk', 'Scenario Bear', 'Scenario Ogre'] },
          },
          script: [cast('Incremental Blight', 'Scenario Hulk', 'Scenario Bear', 'Scenario Ogre')],

          expect: [
            stats('Scenario Hulk', 3, 3, 'P2'),
            zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('ruinous-intrusion-counters — counters equal to its mana value', () => {
      expect(
        play('Ruinous Intrusion', {
          seats: {
            P1: {
              hand: ['Ruinous Intrusion'],
              battlefield: [...lands('Forest', 4), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Relic'] },
          },
          script: [cast('Ruinous Intrusion', 'Scenario Relic', 'Scenario Bear')],

          expect: [zone('P2', 'exile', ['Scenario Relic']), stats('Scenario Bear', 5, 5)],
        }),
      ).toEqual([]);
    });
    it('gloom-ripper-elves — Elves in play and in the graveyard', () => {
      expect(
        play('Gloom Ripper', {
          seats: {
            P1: {
              hand: ['Gloom Ripper'],
              battlefield: [...lands('Swamp', 5), 'Scenario Bear'],
              graveyard: ['Scenario Elf'],
            },
            P2: { battlefield: ['Scenario Imp'] },
          },
          script: [
            cast('Gloom Ripper'),
            P1('/^Targets for/', ['Scenario Bear']),
            P1('Target Scenario Imp'),
          ],

          expect: [stats('Scenario Bear', 4, 2), zone('P2', 'graveyard', ['Scenario Imp'])],
        }),
      ).toEqual([]);
    });
    it('change-of-fortune-draw — a card for each discarded this turn', () => {
      expect(
        play('Change of Fortune', {
          seats: {
            P1: {
              hand: ['Change of Fortune', 'Island', 'Plains'],
              battlefield: lands('Mountain', 4),
              libraryTop: ['Forest', 'Swamp', 'Wastes'],
            },
          },
          script: [cast('Change of Fortune'), P1('Discard Island')],

          expect: [
            zone('P1', 'hand', ['Forest', 'Swamp'], ['Wastes']),
            zone('P1', 'graveyard', ['Island', 'Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('green-goblin-draw — the attack discard counts', () => {
      expect(
        play('Green Goblin, Revenant', {
          seats: {
            P1: {
              hand: ['Island'],
              battlefield: ['Green Goblin, Revenant'],
              libraryTop: ['Forest', 'Swamp'],
            },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Forest'], ['Swamp']), zone('P1', 'graveyard', ['Island'])],
        }),
      ).toEqual([]);
    });
  });

  describe('watching until end of turn', () => {
    it('waltz-of-rage-deaths — each death exiles a card to play', () => {
      expect(
        play('Waltz of Rage', {
          seats: {
            P1: {
              hand: ['Waltz of Rage'],
              battlefield: [...lands('Mountain', 5), 'Scenario Ogre', 'Scenario Bear'],
              libraryTop: ['Island', 'Plains'],
            },
            P2: { battlefield: ['Scenario Imp'] },
          },
          script: [cast('Waltz of Rage', 'Scenario Ogre')],

          expect: [
            zone('P1', 'graveyard', ['Scenario Bear']),
            zone('P2', 'graveyard', ['Scenario Imp']),
            zone('P1', 'exile', ['Island'], ['Plains']),
            zone('P1', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('infested-thrinax-saprolings — Saprolings equal to its power', () => {
      expect(
        play('Infested Thrinax', {
          seats: {
            P1: {
              hand: ['Infested Thrinax', 'Scenario Doom'],
              battlefield: [...lands('Forest', 3), ...lands('Swamp', 3), 'Scenario Ogre'],
            },
          },
          script: [
            cast('Infested Thrinax'),
            P1('Pass priority'),
            P1('Pass priority'),
            P1('/^Cast Scenario Doom/', ['Scenario Ogre']),
          ],

          expect: [zone('P1', 'graveyard', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
      expect(count('Saproling')).toBe(3);
    });
    it('benefactors-draught-block — a block draws a card', () => {
      expect(
        play("Benefactor's Draught", {
          seats: {
            P1: {
              hand: ["Benefactor's Draught"],
              battlefield: [...lands('Forest', 2), 'Scenario Hulk'],
              libraryTop: ['Island', 'Plains', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            cast("Benefactor's Draught"),
            attack('P2'),
            { player: 'P2', choose: 'Declare blockers', targets: ['Scenario Hulk'] },
          ],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Island', 'Plains'], ['Swamp'])],
        }),
      ).toEqual([]);
    });
  });

  describe('coming back and being found', () => {
    it('second-sunrise-returns — only what died this turn returns', () => {
      expect(
        play('Second Sunrise', {
          seats: {
            P1: {
              hand: ['Scenario Wipe', 'Second Sunrise'],
              battlefield: [...lands('Plains', 4), 'Scenario Bear'],
              graveyard: ['Scenario Imp'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Scenario Wipe'), P1('Pass priority'), P1('/^Cast Second Sunrise/')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Imp']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('gerrard-returns — Gerrard is exiled and the rest return', () => {
      expect(
        play('Gerrard, Weatherlight Hero', {
          seats: {
            P1: {
              hand: ['Scenario Wipe'],
              battlefield: ['Plains', 'Gerrard, Weatherlight Hero', 'Scenario Bear'],
              graveyard: ['Scenario Imp'],
            },
          },
          script: [cast('Scenario Wipe')],

          expect: [
            zone('P1', 'exile', ['Gerrard, Weatherlight Hero']),
            zone('P1', 'battlefield', ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('pull-through-the-weft-both — cards to hand and lands into play', () => {
      expect(
        play('Pull Through the Weft', {
          seats: {
            P1: {
              hand: ['Pull Through the Weft'],
              battlefield: lands('Forest', 5),
              graveyard: ['Scenario Bear', 'Island', 'Plains'],
            },
          },
          script: [
            cast('Pull Through the Weft'),
            P1('Target Scenario Bear'),
            P1('Target Island'),
            P1('Target Plains'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            { tapped: { card: 'Island', player: 'P1', equals: true } },
            { tapped: { card: 'Plains', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('protean-hulk-total — no more than 6 in total', () => {
      expect(
        play('Protean Hulk', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Swamp', 'Protean Hulk'],
              libraryTop: ['Scenario Angel', 'Scenario Hulk', 'Scenario Colossus', 'Scenario Bear'],
            },
          },
          script: [
            cast('Scenario Doom', 'Protean Hulk'),
            P1('/^Choose Scenario Angel/'),
            P1('/^Choose Scenario Hulk/'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Scenario Angel', 'Scenario Hulk']),
            zone('P1', 'library', ['Scenario Colossus', 'Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('defense-of-the-heart-two — two creatures when an opponent has three', () => {
      expect(
        play('Defense of the Heart', {
          seats: {
            P1: {
              battlefield: ['Defense of the Heart'],
              libraryTop: ['Scenario Colossus', 'Scenario Hulk'],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Imp', 'Scenario Dog'] },
          },
          script: [
            P1('Put Scenario Colossus onto the battlefield'),
            P1('Put Scenario Hulk onto the battlefield'),
          ],
          continue: { throughUpkeeps: 4 },
          expect: [
            zone('P1', 'graveyard', ['Defense of the Heart']),
            zone('P1', 'battlefield', ['Scenario Colossus', 'Scenario Hulk']),
          ],
        }),
      ).toEqual([]);
    });
    it('fade-from-history-bears — those with one get a Bear first', () => {
      expect(
        play('Fade from History', {
          seats: {
            P1: { hand: ['Fade from History'], battlefield: lands('Forest', 4) },
            P2: { battlefield: ['Scenario Relic'] },
            P3: { battlefield: ['Scenario Ward'] },
          },
          script: [cast('Fade from History')],

          expect: [
            zone('P2', 'battlefield', ['Bear']),
            zone('P3', 'battlefield', ['Bear']),
            zone('P2', 'graveyard', ['Scenario Relic']),
          ],
        }),
      ).toEqual([]);
      expect(count('Bear', 'P1') + count('Bear', 'P4')).toBe(0);
    });
    it('luminate-primordial-each — one creature of each opponent', () => {
      expect(
        play('Luminate Primordial', {
          seats: {
            P1: { hand: ['Luminate Primordial'], battlefield: lands('Plains', 7) },
            P2: { battlefield: ['Scenario Ogre'] },
            P3: { battlefield: ['Scenario Hulk'] },
          },
          script: [
            cast('Luminate Primordial'),
            P1('Target Scenario Ogre'),
            P1('Target Scenario Hulk'),
          ],

          expect: [
            life('P2', 43),
            life('P3', 44),
            zone('P2', 'exile', ['Scenario Ogre']),
            zone('P3', 'exile', ['Scenario Hulk']),
          ],
        }),
      ).toEqual([]);
    });
    it('rattleback-apothecary-choice — a crime grants your choice', () => {
      expect(
        play('Rattleback Apothecary', {
          seats: {
            P1: { hand: ['Scenario Bolt'], battlefield: ['Mountain', 'Rattleback Apothecary'] },
          },
          script: [cast('Scenario Bolt', 'P2'), P1('It gains lifelink')],

          expect: [
            {
              keywords: {
                card: 'Rattleback Apothecary',
                player: 'P1',
                has: ['lifelink'],
                lacks: ['menace'],
              },
            },
          ],
        }),
      ).toEqual([]);
    });
    it('sister-of-silence-counters — it counters an instant', () => {
      expect(
        play('Sister of Silence', {
          seats: {
            P1: { hand: ['Sister of Silence', 'Scenario Study'], battlefield: lands('Island', 6) },
          },
          script: [cast('Scenario Study'), P1('/^Cast Sister of Silence/')],

          expect: [
            zone('P1', 'graveyard', ['Scenario Study']),
            zone('P1', 'battlefield', ['Sister of Silence']),
          ],
        }),
      ).toEqual([]);
    });
  });
});
