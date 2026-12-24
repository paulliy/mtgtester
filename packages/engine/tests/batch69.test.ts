/**
 * Batch 69 readings:
 * - "look at the top …" and "mill …" that put cards onto the battlefield attacking, one of each
 *   named kind, or as many as you like, with something else when none was taken.
 * - spells cast free from the top of a library, and an opponent's library searched for you.
 * - enters untapped, becomes untapped, attacks you, and "no mana was spent" triggers.
 * - a destroyed, exiled or sacrificed creature whose numbers a later sentence reads.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { computeCharacteristics } from '../src/effects/continuous';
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
  creature('Scenario Saint', 'Human', '2'),
  creature('Scenario Demon', 'Demon', '4', 'Flying'),
  creature('Scenario Sliver', 'Sliver', '2'),
  creature('Scenario Squirrel', 'Squirrel', '1'),
  creature('Scenario Dwarf', 'Dwarf', '2'),
  { ...creature('Scenario Leaf', 'Bear', '3'), manaCost: '{G}' },
  { ...spell('Scenario Shard', 'Artifact', '{T}: Add {C}.'), manaCost: '{2}' },
  spell('Scenario Free', 'Instant', 'You gain 2 life.', '{0}'),
  { ...spell('Scenario Saga', 'Enchantment — Saga', 'I, II — You gain 1 life.'), manaCost: '{2}' },
  { name: 'Scenario Town', typeLine: 'Land — Town', oracleText: '{T}: Add {C}.' },
  spell('Scenario Untap', 'Instant', 'Untap target permanent.'),
  spell('Scenario Shatter', 'Instant', 'Destroy target enchantment.'),
  spell('Scenario Big', 'Sorcery', 'Draw a card.', '{2}{U}'),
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
    'batch69.test.ts',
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
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

const attack = (...defenders: string[]) => P1('Declare attackers', defenders);
const COMBAT = { continue: { throughCombat: true } };

const player = (id: string) => lastRun!.engine.getState().players.find((each) => each.id === id)!;

const typesOf = (id: string): string[] => {
  const ctx = lastRun!.engine as unknown as { ctx: Parameters<typeof computeCharacteristics>[0] };
  const perm = ctx.ctx.state.battlefield.find((each) => each.id === id)!;
  return computeCharacteristics(ctx.ctx, perm).types;
};

describe('batch 69', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, look at the top four cards of your library. You may put a creature card from among them onto the battlefield attacking. Put the rest on the bottom of your library in a random order.',
      'When this creature enters, look at the top four cards of your library. You may put a land card from among them into your hand. It gains haste until end of turn. Put the rest on the bottom of your library in a random order.',
      'When this creature enters, mill three cards. You may put all land cards from among them into your hand.',
      'When this creature enters, mill three cards. If a frob card is milled this way, draw a card.',
      'Whenever this creature attacks while you control another frob, draw a card.',
      'Whenever a player casts a spell, if two mana was spent to cast it, counter that spell.',
      'When this creature enters, target opponent exiles the top X cards of their library. You may cast any number of spells with mana value X or less from among them without paying their mana costs.',
      'When this creature enters, search target opponent’s library for a frob card and put that card onto the battlefield under your control. Then that player shuffles.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('taking cards from the top', () => {
    it('winota-attacking — a Human joins the attack', () => {
      expect(
        play('Winota, Joiner of Forces', {
          seats: {
            P1: {
              battlefield: ['Winota, Joiner of Forces', 'Scenario Bear'],
              libraryTop: ['Island', 'Scenario Saint', 'Plains'],
            },
          },
          script: [attack('P2', 'P2'), P1('/Scenario Saint/'), P1('Attack P2')],
          ...COMBAT,
          expect: [
            life('P2', 32),
            { tapped: { card: 'Scenario Saint', player: 'P1', equals: true } },
            { keywords: { card: 'Scenario Saint', player: 'P1', has: ['indestructible'] } },
          ],
        }),
      ).toEqual([]);
    });
    it('jet-attacking — only mana value 3 or less', () => {
      expect(
        play('Jet, Rebel Leader', {
          seats: {
            P1: {
              battlefield: ['Jet, Rebel Leader'],
              libraryTop: ['Scenario Colossus', 'Scenario Bear'],
            },
          },
          script: [attack('P2'), P1('/Scenario Bear/'), P1('Attack P3')],
          ...COMBAT,
          expect: [
            life('P3', 38),
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Colossus']),
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('arthur-returns — it goes back to hand after combat', () => {
      expect(
        play('Arthur, Marigold Knight', {
          seats: {
            P1: {
              battlefield: ['Arthur, Marigold Knight', 'Scenario Bear'],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [attack('P2', 'P2'), P1('/Scenario Ogre/'), P1('Attack P2')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('arthur-alone — it needs another attacker', () => {
      expect(
        play('Arthur, Marigold Knight', {
          seats: {
            P1: { battlefield: ['Arthur, Marigold Knight'], libraryTop: ['Scenario Ogre'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [zone('P1', 'library', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('kaalia-one-each — one of each kind', () => {
      expect(
        play('Kaalia, Zenith Seeker', {
          seats: {
            P1: {
              hand: ['Kaalia, Zenith Seeker'],
              battlefield: ['Plains', 'Swamp', 'Mountain'],
              libraryTop: ['Scenario Angel', 'Scenario Demon', 'Scenario Dragon', 'Scenario Bear'],
            },
          },
          script: [
            cast('Kaalia, Zenith Seeker'),
            P1('/Scenario Angel/'),
            P1('/Scenario Demon/'),
            P1('/Scenario Dragon/'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Angel', 'Scenario Demon', 'Scenario Dragon']),
            zone('P1', 'library', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('harper-recruiter-kinds — a Rogue and no Bear', () => {
      expect(
        play('Harper Recruiter', {
          seats: {
            P1: {
              battlefield: ['Harper Recruiter'],
              libraryTop: ['Scenario Wizard', 'Scenario Bear', 'Island', 'Plains'],
            },
          },
          script: [attack('P2'), P1('/Scenario Wizard/')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Scenario Wizard'], ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('ancient-stirrings-colorless — a colorless card', () => {
      expect(
        play('Ancient Stirrings', {
          seats: {
            P1: {
              hand: ['Ancient Stirrings'],
              battlefield: ['Forest'],
              libraryTop: ['Scenario Relic', 'Scenario Leaf'],
            },
          },
          script: [
            cast('Ancient Stirrings'),
            P1('/Scenario Relic/'),
            P1('Keep the current bottom order'),
          ],

          expect: [zone('P1', 'hand', ['Scenario Relic'])],
        }),
      ).toEqual([]);
    });
    it('for-the-ancestors-type — every card of the chosen type', () => {
      expect(
        play('For the Ancestors', {
          seats: {
            P1: {
              hand: ['For the Ancestors'],
              battlefield: lands('Forest', 4),
              libraryTop: ['Scenario Elf', 'Scenario Bear', 'Scenario Greeter', 'Scenario Ogre'],
            },
          },
          script: [
            cast('For the Ancestors'),
            P1('/Elf/'),
            P1('/Scenario Elf/'),
            P1('/Scenario Greeter/'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Elf', 'Scenario Greeter']),
            zone('P1', 'library', ['Scenario Bear', 'Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('contagious-vorrac-none — no land taken proliferates', () => {
      expect(
        play('Contagious Vorrac', {
          seats: {
            P1: {
              hand: ['Contagious Vorrac'],
              battlefield: lands('Forest', 3),
              libraryTop: ['Island', 'Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
            P2: { battlefield: [{ card: 'Scenario Ogre', counters: { '+1/+1': 1 } }] },
          },
          script: [
            cast('Contagious Vorrac'),
            P1('/^(Decline|Don|Put none|Take nothing|No card|Find nothing)/'),
            P1('Proliferate Scenario Ogre'),
          ],

          expect: [zone('P1', 'library', ['Island']), stats('Scenario Ogre', 5, 5, 'P2')],
        }),
      ).toEqual([]);
    });
    it('contagious-vorrac-land — a land goes to hand', () => {
      expect(
        play('Contagious Vorrac', {
          seats: {
            P1: {
              hand: ['Contagious Vorrac'],
              battlefield: lands('Forest', 3),
              libraryTop: ['Island', 'Scenario Bear'],
            },
          },
          script: [cast('Contagious Vorrac'), P1('/Island/')],

          expect: [zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('through-the-forest-gate-lands — any number of lands and 8 life', () => {
      expect(
        play('Through the Forest Gate', {
          seats: {
            P1: {
              hand: ['Through the Forest Gate'],
              battlefield: lands('Forest', 8),
              libraryTop: ['Island', 'Scenario Bear', 'Plains'],
            },
          },
          script: [
            cast('Through the Forest Gate'),
            P1('/Island/'),
            P1('/Plains/'),
            P1('/^(Done|Decline|No more|Don|Choose no|Put no)/'),
          ],

          expect: [
            life('P1', 48),
            { tapped: { card: 'Island', player: 'P1', equals: true } },
            { tapped: { card: 'Plains', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('hatchery-spider-undergrowth — X is the creature cards in the graveyard', () => {
      expect(
        play('Hatchery Spider', {
          seats: {
            P1: {
              hand: ['Hatchery Spider'],
              battlefield: lands('Forest', 7),
              graveyard: ['Scenario Bear', 'Scenario Ogre'],
              libraryTop: ['Island', 'Scenario Leaf', 'Scenario Hulk'],
            },
          },
          script: [cast('Hatchery Spider'), P1('/Scenario Leaf/')],

          expect: [
            zone('P1', 'battlefield', ['Hatchery Spider', 'Scenario Leaf']),
            zone('P1', 'library', ['Scenario Hulk']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('taking cards that were milled', () => {
    it('barrowgoyf-mills — a creature card comes to hand', () => {
      expect(
        play('Barrowgoyf', {
          seats: {
            P1: {
              battlefield: ['Barrowgoyf'],
              graveyard: ['Scenario Bear', 'Island'],
              libraryTop: ['Scenario Ogre', 'Plains', 'Swamp'],
            },
          },
          script: [attack('P2'), P1('/^(Yes|Mill|Do it|Use)/'), P1('/Scenario Ogre/')],
          ...COMBAT,
          expect: [
            life('P2', 38),
            zone('P1', 'hand', ['Scenario Ogre']),
            zone('P1', 'graveyard', ['Plains'], ['Swamp']),
          ],
        }),
      ).toEqual([]);
    });
    it('nashi-any-number — legendary and enchantment cards', () => {
      expect(
        play('Nashi, Searcher in the Dark', {
          seats: {
            P1: {
              battlefield: ['Nashi, Searcher in the Dark'],
              libraryTop: ['Scenario Hero', 'Scenario Ward'],
            },
          },
          script: [attack('P2'), P1('/Scenario Hero/'), P1('/Scenario Ward/')],
          ...COMBAT,
          expect: [
            zone('P1', 'hand', ['Scenario Hero', 'Scenario Ward']),
            stats('Nashi, Searcher in the Dark', 2, 2),
          ],
        }),
      ).toEqual([]);
    });
    it('nashi-none — none taken grows it', () => {
      expect(
        play('Nashi, Searcher in the Dark', {
          seats: {
            P1: { battlefield: ['Nashi, Searcher in the Dark'], libraryTop: ['Island', 'Plains'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [
            zone('P1', 'graveyard', ['Island', 'Plains']),
            stats('Nashi, Searcher in the Dark', 3, 3),
          ],
        }),
      ).toEqual([]);
    });
    it('eivor-saga-and-land — a Saga and a land enter', () => {
      expect(
        play('Eivor, Wolf-Kissed', {
          seats: {
            P1: {
              battlefield: ['Eivor, Wolf-Kissed'],
              libraryTop: ['Scenario Saga', 'Island', 'Plains'],
            },
          },
          script: [attack('P2'), P1('/Scenario Saga/'), P1('/Island/')],
          ...COMBAT,
          expect: [
            zone('P1', 'battlefield', ['Scenario Saga', 'Island'], ['Plains']),
            zone('P1', 'graveyard', ['Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('town-greeter-town — a Town gains 2 life', () => {
      expect(
        play('Town Greeter', {
          seats: {
            P1: {
              hand: ['Town Greeter'],
              battlefield: lands('Forest', 2),
              libraryTop: ['Scenario Town', 'Island', 'Scenario Bear', 'Plains'],
            },
          },
          script: [cast('Town Greeter'), P1('/Scenario Town/')],

          expect: [life('P1', 42), zone('P1', 'hand', ['Scenario Town'])],
        }),
      ).toEqual([]);
    });
    it('town-greeter-land — another land does not', () => {
      expect(
        play('Town Greeter', {
          seats: {
            P1: {
              hand: ['Town Greeter'],
              battlefield: lands('Forest', 2),
              libraryTop: ['Scenario Town', 'Island', 'Scenario Bear', 'Plains'],
            },
          },
          script: [cast('Town Greeter'), P1('/Island/')],

          expect: [life('P1', 40), zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('cache-grab-returned — a Squirrel card returned makes a Food', () => {
      expect(
        play('Cache Grab', {
          seats: {
            P1: {
              hand: ['Cache Grab'],
              battlefield: lands('Forest', 2),
              libraryTop: ['Scenario Squirrel', 'Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [cast('Cache Grab'), P1('/Scenario Squirrel/')],

          expect: [zone('P1', 'hand', ['Scenario Squirrel']), zone('P1', 'battlefield', ['Food'])],
        }),
      ).toEqual([]);
    });
    it('cache-grab-controlled — so does controlling one, whatever returned', () => {
      expect(
        play('Cache Grab', {
          seats: {
            P1: {
              hand: ['Cache Grab'],
              battlefield: [...lands('Forest', 2), 'Scenario Squirrel'],
              libraryTop: ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp', 'Island'],
            },
          },
          script: [cast('Cache Grab'), P1('/Scenario Bear/')],

          expect: [zone('P1', 'battlefield', ['Food'])],
        }),
      ).toEqual([]);
    });
    it('cache-grab-neither — neither makes none', () => {
      expect(
        play('Cache Grab', {
          seats: {
            P1: {
              hand: ['Cache Grab'],
              battlefield: lands('Forest', 2),
              libraryTop: ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp', 'Island'],
            },
          },
          script: [cast('Cache Grab'), P1('/Scenario Bear/')],

          expect: [zone('P1', 'hand', ['Scenario Bear']), zone('P1', 'battlefield', [], ['Food'])],
        }),
      ).toEqual([]);
    });
    it('gleam-of-death-all — every milled instant and sorcery', () => {
      expect(
        play('Glamdring, Foe-hammer // Gleam of Death', {
          seats: {
            P1: {
              hand: ['Glamdring, Foe-hammer // Gleam of Death'],
              battlefield: lands('Island', 8),
              libraryTop: ['Scenario Study', 'Scenario Wipe', 'Scenario Bear'],
            },
          },
          script: [cast('Gleam of Death')],

          expect: [
            zone('P1', 'hand', ['Scenario Study', 'Scenario Wipe']),
            zone('P1', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('old-rutstein-land — a land makes a Treasure', () => {
      expect(
        play('Old Rutstein', {
          seats: {
            P1: {
              hand: ['Old Rutstein'],
              battlefield: ['Swamp', 'Forest', 'Forest'],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [cast('Old Rutstein')],

          expect: [
            zone('P1', 'graveyard', ['Island'], ['Plains']),
            zone('P1', 'battlefield', ['Treasure'], ['Insect', 'Blood']),
          ],
        }),
      ).toEqual([]);
    });
    it('old-rutstein-upkeep — the upkeep reads the next card', () => {
      expect(
        play('Old Rutstein', {
          seats: {
            P1: { battlefield: ['Old Rutstein'], libraryTop: ['Scenario Relic', 'Plains'] },
          },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P1', 'battlefield', ['Blood'], ['Treasure', 'Insect'])],
        }),
      ).toEqual([]);
    });
    it('renegade-reaper-angel — an Angel gains 4 life', () => {
      expect(
        play('Renegade Reaper', {
          seats: {
            P1: {
              hand: ['Renegade Reaper'],
              battlefield: lands('Swamp', 3),
              libraryTop: ['Scenario Angel', 'Island', 'Plains', 'Swamp'],
            },
          },
          script: [cast('Renegade Reaper')],

          expect: [life('P1', 44)],
        }),
      ).toEqual([]);
    });
    it('renegade-reaper-none — no Angel gains nothing', () => {
      expect(
        play('Renegade Reaper', {
          seats: {
            P1: {
              hand: ['Renegade Reaper'],
              battlefield: lands('Swamp', 3),
              libraryTop: ['Scenario Bear', 'Island', 'Plains', 'Swamp'],
            },
          },
          script: [cast('Renegade Reaper')],

          expect: [life('P1', 40)],
        }),
      ).toEqual([]);
    });
  });

  describe('using another library', () => {
    it('kotis-casts — free spells no larger than the damage', () => {
      expect(
        play('Kotis, the Fangkeeper', {
          seats: {
            P1: { battlefield: ['Kotis, the Fangkeeper'] },
            P2: { libraryTop: ['Scenario Study', 'Scenario Colossus', 'Island'] },
          },
          script: [attack('P2'), P1('/Scenario Study/')],
          ...COMBAT,
          expect: [
            zone('P2', 'exile', ['Scenario Colossus']),
            zone('P2', 'graveyard', ['Scenario Study']),
          ],
        }),
      ).toEqual([]);
    });
    it('villainous-wealth-x — X cards and mana value X or less', () => {
      expect(
        play('Villainous Wealth', {
          seats: {
            P1: {
              hand: ['Villainous Wealth'],
              battlefield: ['Swamp', 'Forest', 'Island', 'Swamp', 'Swamp'],
            },
            P2: { libraryTop: ['Scenario Bear', 'Scenario Colossus', 'Scenario Ogre'] },
          },
          script: [P1('/^Cast Villainous Wealth.*X ?= ?2/', ['P2']), P1('/Scenario Bear/')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear']),
            zone('P2', 'exile', ['Scenario Colossus']),
            zone('P2', 'library', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('epic-experiment-rest — the rest go to the graveyard', () => {
      expect(
        play('Epic Experiment', {
          seats: {
            P1: {
              hand: ['Epic Experiment'],
              battlefield: ['Island', 'Mountain', ...lands('Mountain', 3)],
              libraryTop: ['Scenario Free', 'Scenario Bear', 'Island'],
            },
          },
          script: [P1('/^Cast Epic Experiment.*X ?= ?3/'), P1('/Scenario Free/')],

          expect: [
            life('P1', 42),
            zone('P1', 'graveyard', ['Scenario Bear', 'Island', 'Scenario Free']),
          ],
        }),
      ).toEqual([]);
    });
    it('lord-of-the-void-creature — a creature of theirs is yours', () => {
      expect(
        play('Lord of the Void', {
          seats: {
            P1: { battlefield: ['Lord of the Void'] },
            P2: { libraryTop: ['Island', 'Scenario Bear', 'Scenario Ogre'] },
          },
          script: [attack('P2'), P1('/Scenario Ogre/')],
          ...COMBAT,
          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre']),
            zone('P2', 'exile', ['Island', 'Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('bribery-creature — a creature from their library', () => {
      expect(
        play('Bribery', {
          seats: {
            P1: { hand: ['Bribery'], battlefield: lands('Island', 5) },
            P2: { libraryTop: ['Island', 'Scenario Colossus'] },
          },
          script: [cast('Bribery', 'P2'), P1('/Scenario Colossus/')],

          expect: [zone('P1', 'battlefield', ['Scenario Colossus'])],
        }),
      ).toEqual([]);
    });
    it('acquire-artifact — an artifact from their library', () => {
      expect(
        play('Acquire', {
          seats: {
            P1: { hand: ['Acquire'], battlefield: lands('Island', 5) },
            P2: { libraryTop: ['Scenario Colossus', 'Scenario Relic'] },
          },
          script: [cast('Acquire', 'P2'), P1('/Scenario Relic/')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Relic']),
            zone('P2', 'library', ['Scenario Colossus']),
          ],
        }),
      ).toEqual([]);
    });
    it('cunning-rhetoric-exiles — an attack on you exiles their card', () => {
      expect(
        play('Cunning Rhetoric', {
          seats: {
            P1: { battlefield: ['Cunning Rhetoric'] },
            P2: { battlefield: ['Scenario Bear'], libraryTop: ['Island', 'Plains'] },
          },
          script: [{ player: 'P2', choose: 'Declare attackers', targets: ['P1'] }],
          turn: { player: 'P2' },
          ...COMBAT,
          expect: [zone('P2', 'exile', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('tower-winder-graveyard — Command Tower from the graveyard', () => {
      expect(
        play('Tower Winder', {
          seats: {
            P1: {
              hand: ['Tower Winder'],
              battlefield: lands('Forest', 2),
              graveyard: ['Command Tower'],
            },
          },
          script: [cast('Tower Winder'), P1('Search your graveyard'), P1('/Command Tower/')],

          expect: [zone('P1', 'hand', ['Command Tower'])],
        }),
      ).toEqual([]);
    });
    it('delivery-moogle-library — a small artifact from the library', () => {
      expect(
        play('Delivery Moogle', {
          seats: {
            P1: {
              hand: ['Delivery Moogle'],
              battlefield: lands('Plains', 4),
              libraryTop: ['Scenario Relic', 'Scenario Shard'],
            },
          },
          script: [cast('Delivery Moogle'), P1('/^Search your library$/'), P1('/Scenario Shard/')],

          expect: [
            zone('P1', 'hand', ['Scenario Shard']),
            zone('P1', 'library', ['Scenario Relic']),
          ],
        }),
      ).toEqual([]);
    });
    it('peer-into-the-abyss-half — half a library and half a life', () => {
      expect(
        play('Peer into the Abyss', {
          seats: { P1: { hand: ['Peer into the Abyss'], battlefield: lands('Swamp', 7) } },
          script: [cast('Peer into the Abyss', 'P2')],

          expect: [life('P2', 20)],
        }),
      ).toEqual([]);
      const { hand, library } = player('P2');
      expect(hand.length).toBe(Math.ceil((hand.length + library.length) / 2));
    });
  });

  describe('events', () => {
    it('mesmeric-orb-mills — each untapped permanent mills its controller', () => {
      expect(
        play('Mesmeric Orb', {
          seats: {
            P1: { hand: ['Scenario Untap'], battlefield: ['Island', 'Mesmeric Orb'] },
            P2: {
              battlefield: [{ card: 'Scenario Bear', tapped: true }],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [cast('Scenario Untap', 'Scenario Bear')],

          expect: [zone('P2', 'graveyard', ['Island'], ['Plains'])],
        }),
      ).toEqual([]);
    });
    it('charismatic-conqueror-declines — keeping it untapped gives you a Vampire', () => {
      expect(
        play('Charismatic Conqueror', {
          seats: {
            P1: { hand: ['Scenario Bear'], battlefield: ['Forest'] },
            P2: { battlefield: ['Charismatic Conqueror'] },
          },
          script: [cast('Scenario Bear'), P1('/^(Don|Decline|Do not|Keep)/')],

          expect: [
            zone('P2', 'battlefield', ['Vampire']),
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: false } },
          ],
        }),
      ).toEqual([]);
    });
    it('charismatic-conqueror-taps — tapping it gives none', () => {
      expect(
        play('Charismatic Conqueror', {
          seats: {
            P1: { hand: ['Scenario Bear'], battlefield: ['Forest'] },
            P2: { battlefield: ['Charismatic Conqueror'] },
          },
          script: [cast('Scenario Bear'), P1('/^Tap/')],

          expect: [
            zone('P2', 'battlefield', [], ['Vampire']),
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('szarel-counters — its power in counters on another creature', () => {
      expect(
        play('Szarel, Genesis Shepherd', {
          seats: {
            P1: {
              battlefield: [
                'Szarel, Genesis Shepherd',
                'Scenario Bear',
                'Vexing Bauble',
                'Mountain',
              ],
            },
          },
          script: [P1('/Sacrifice.*[Dd]raw a card/'), P1('Target Scenario Bear')],

          expect: [stats('Scenario Bear', 4, 4)],
        }),
      ).toEqual([]);
    });
    it('pugnacious-hammerskull-alone — alone it is stunned', () => {
      expect(
        play('Pugnacious Hammerskull', {
          seats: { P1: { battlefield: ['Pugnacious Hammerskull'] } },
          script: [attack('P2')],
          ...COMBAT,
          expect: [
            {
              counters: {
                card: 'Pugnacious Hammerskull',
                counter: 'stun',
                equals: 1,
                player: 'P1',
              },
            },
          ],
        }),
      ).toEqual([]);
    });
    it('pugnacious-hammerskull-pack — with another Dinosaur it is not', () => {
      expect(
        play('Pugnacious Hammerskull', {
          seats: { P1: { battlefield: ['Pugnacious Hammerskull', 'Scenario Dinosaur'] } },
          script: [attack('P2', '__no_attack__')],
          ...COMBAT,
          expect: [
            {
              counters: {
                card: 'Pugnacious Hammerskull',
                counter: 'stun',
                equals: 0,
                player: 'P1',
              },
            },
          ],
        }),
      ).toEqual([]);
    });
    it('vexing-bauble-free — a free spell is countered', () => {
      expect(
        play('Vexing Bauble', {
          seats: { P1: { hand: ['Scenario Free'], battlefield: ['Vexing Bauble'] } },
          script: [cast('Scenario Free')],

          expect: [life('P1', 40), zone('P1', 'graveyard', ['Scenario Free'])],
        }),
      ).toEqual([]);
    });
    it('vexing-bauble-paid — a paid one is not', () => {
      expect(
        play('Vexing Bauble', {
          seats: { P1: { hand: ['Scenario Snack'], battlefield: ['Vexing Bauble', 'Island'] } },
          script: [cast('Scenario Snack')],

          expect: [zone('P1', 'battlefield', ['Food'])],
        }),
      ).toEqual([]);
    });
    it('diffusion-sliver-taxes — the spell is countered unless they pay', () => {
      expect(
        play('Diffusion Sliver', {
          seats: {
            P1: { hand: ['Scenario Doom'], battlefield: ['Swamp'] },
            P2: { battlefield: ['Diffusion Sliver', 'Scenario Sliver'] },
          },
          script: [cast('Scenario Doom', 'Scenario Sliver')],

          expect: [
            zone('P2', 'battlefield', ['Scenario Sliver']),
            zone('P1', 'graveyard', ['Scenario Doom']),
          ],
        }),
      ).toEqual([]);
    });
    it('lulu-stuns — an attacker is stunned', () => {
      expect(
        play('Lulu, Stern Guardian', {
          seats: {
            P1: { battlefield: ['Lulu, Stern Guardian'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            { player: 'P2', choose: 'Declare attackers', targets: ['P1'] },
            P1('Declare blockers', ['__no_block__']),
          ],
          turn: { player: 'P2' },
          ...COMBAT,
          expect: [
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 1, player: 'P2' } },
          ],
        }),
      ).toEqual([]);
    });
    it('guardian-project-new — a new name draws', () => {
      expect(
        play('Guardian Project', {
          seats: {
            P1: {
              hand: ['Scenario Bear'],
              battlefield: ['Guardian Project', 'Forest', 'Scenario Ogre'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Scenario Bear')],

          expect: [zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('guardian-project-graveyard — a name in the graveyard does not', () => {
      expect(
        play('Guardian Project', {
          seats: {
            P1: {
              hand: ['Scenario Bear'],
              battlefield: ['Guardian Project', 'Forest'],
              graveyard: ['Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Scenario Bear')],

          expect: [zone('P1', 'library', ['Island'])],
        }),
      ).toEqual([]);
    });
    it('hoard-hauler-treasures — a Treasure for each of their artifacts', () => {
      expect(
        play('Hoard Hauler', {
          seats: {
            P1: { battlefield: ['Hoard Hauler', 'Scenario Ogre'] },
            P2: { battlefield: ['Scenario Relic', 'Scenario Clue', 'Scenario Bear'] },
          },
          script: [P1('/Crew 3/'), attack('P2'), P2('Declare blockers', ['__no_block__'])],
          ...COMBAT,
          expect: [zone('P1', 'battlefield', ['Treasure', 'Treasure'])],
        }),
      ).toEqual([]);
      expect(count('Treasure')).toBe(2);
    });
    it('vorinclex-locks — a land tapped for mana stays tapped', () => {
      expect(
        play('Vorinclex, Voice of Hunger', {
          seats: {
            P1: { battlefield: ['Vorinclex, Voice of Hunger'] },
            P2: { hand: ['Scenario Snack'], battlefield: ['Forest'] },
          },
          script: [{ player: 'P2', choose: '/^Cast Scenario Snack/' }],
          turn: { player: 'P2' },
          expect: [zone('P2', 'battlefield', ['Food'])],
        }),
      ).toEqual([]);
      const forest = lastRun!.engine
        .getState()
        .battlefield.find((perm) => perm.name === 'Forest') as unknown as {
        tapped: boolean;
        skipsNextUntap?: boolean;
      };
      expect([forest.tapped, forest.skipsNextUntap]).toEqual([true, true]);
    });
    it('beamtown-beatstick-treasure — equipped damage makes a Treasure', () => {
      expect(
        play('Beamtown Beatstick', {
          seats: {
            P1: { battlefield: ['Beamtown Beatstick', 'Scenario Bear', 'Mountain', 'Mountain'] },
          },
          script: [P1('/Equip/', ['Scenario Bear']), attack('P2')],
          ...COMBAT,
          expect: [life('P2', 37), zone('P1', 'battlefield', ['Treasure'])],
        }),
      ).toEqual([]);
    });
    it('thorin-dwarf — a Dwarf makes two Treasures', () => {
      expect(
        play("Thorin, Company's Leader", {
          seats: { P1: { battlefield: ["Thorin, Company's Leader", 'Scenario Dwarf'] } },
          script: [P1('Declare attackers', ['__no_attack__', 'P2'])],
          ...COMBAT,
          expect: [life('P2', 38)],
        }),
      ).toEqual([]);
      expect(count('Treasure')).toBe(2);
    });
    it('furnace-reins-treasure — the borrowed creature makes one', () => {
      expect(
        play('Furnace Reins', {
          seats: {
            P1: { hand: ['Furnace Reins'], battlefield: lands('Mountain', 3) },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Furnace Reins', 'Scenario Ogre'), attack('P2')],
          ...COMBAT,
          expect: [life('P2', 37), zone('P1', 'battlefield', ['Treasure'])],
        }),
      ).toEqual([]);
    });
    it('sokka-two — two attackers draw a card', () => {
      expect(
        play('Sokka, Lateral Strategist', {
          seats: {
            P1: {
              battlefield: ['Sokka, Lateral Strategist', 'Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [attack('P2', 'P2')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });
  });

  describe('creatures that left', () => {
    it('noxious-gearhulk-life — life equal to its toughness', () => {
      expect(
        play('Noxious Gearhulk', {
          seats: {
            P1: { hand: ['Noxious Gearhulk'], battlefield: lands('Swamp', 6) },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [cast('Noxious Gearhulk'), P1('/^(Yes|Use|Destroy)/')],

          expect: [life('P1', 44), zone('P2', 'graveyard', ['Scenario Hulk'])],
        }),
      ).toEqual([]);
    });
    it('ziatora-power — its power as damage and three Treasures', () => {
      expect(
        play('Ziatora, the Incinerator', {
          seats: { P1: { battlefield: ['Ziatora, the Incinerator', 'Scenario Hulk'] } },
          script: [P1('/Scenario Hulk/'), P1('/^Targets for/', ['P2'])],
          continue: { toEndStep: true },
          expect: [life('P2', 36), zone('P1', 'graveyard', ['Scenario Hulk'])],
        }),
      ).toEqual([]);
      expect(count('Treasure')).toBe(3);
    });
    it('nightmare-shepherd-copy — a 1/1 copy that is also a Nightmare', () => {
      expect(
        play('Nightmare Shepherd', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Swamp', 'Nightmare Shepherd', 'Scenario Hulk'],
            },
          },
          script: [cast('Scenario Doom', 'Scenario Hulk'), P1('/^(Yes|Use|Exile)/')],

          expect: [zone('P1', 'exile', ['Scenario Hulk']), stats('Scenario Hulk', 1, 1)],
        }),
      ).toEqual([]);
    });
    it('marauding-raptor-dinosaur — a Dinosaur dealt damage grows it', () => {
      expect(
        play('Marauding Raptor', {
          seats: {
            P1: { hand: ['Scenario Dinosaur'], battlefield: ['Mountain', 'Marauding Raptor'] },
          },
          script: [cast('Scenario Dinosaur')],

          expect: [stats('Marauding Raptor', 4, 3)],
        }),
      ).toEqual([]);
    });
    it('marauding-raptor-other — another creature does not', () => {
      expect(
        play('Marauding Raptor', {
          seats: { P1: { hand: ['Scenario Ogre'], battlefield: ['Mountain', 'Marauding Raptor'] } },
          script: [cast('Scenario Ogre')],

          expect: [stats('Marauding Raptor', 2, 3)],
        }),
      ).toEqual([]);
    });
    it('enduring-vitality-returns — it returns as only an enchantment', () => {
      expect(
        play('Enduring Vitality', {
          seats: { P1: { hand: ['Scenario Doom'], battlefield: ['Swamp', 'Enduring Vitality'] } },
          script: [cast('Scenario Doom', 'Enduring Vitality')],

          expect: [zone('P1', 'battlefield', ['Enduring Vitality'])],
        }),
      ).toEqual([]);
      const back = lastRun!.engine
        .getState()
        .battlefield.find((perm) => perm.name === 'Enduring Vitality')!;
      expect(typesOf(back.id)).toEqual(['Enchantment']);
    });
    it('enduring-curiosity-stays-gone — a second death as an enchantment is final', () => {
      expect(
        play('Enduring Curiosity', {
          seats: {
            P1: {
              hand: ['Scenario Doom', 'Scenario Shatter'],
              battlefield: ['Swamp', 'Swamp', 'Enduring Curiosity'],
            },
          },
          script: [
            cast('Scenario Doom', 'Enduring Curiosity'),
            P1('Pass priority'),
            cast('Scenario Shatter', 'Enduring Curiosity'),
          ],

          expect: [zone('P1', 'graveyard', ['Enduring Curiosity'])],
        }),
      ).toEqual([]);
    });
    it('volcanic-vision-damage — damage equal to the returned card', () => {
      expect(
        play('Volcanic Vision', {
          seats: {
            P1: {
              hand: ['Volcanic Vision'],
              battlefield: lands('Mountain', 7),
              graveyard: ['Scenario Big'],
            },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Hulk'] },
          },
          script: [cast('Volcanic Vision', 'Scenario Big')],

          expect: [
            zone('P1', 'hand', ['Scenario Big']),
            zone('P1', 'exile', ['Volcanic Vision']),
            zone('P2', 'graveyard', ['Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Hulk']),
          ],
        }),
      ).toEqual([]);
    });
    it('expel-the-interlopers-number — power 3 or greater', () => {
      expect(
        play('Expel the Interlopers', {
          seats: {
            P1: { hand: ['Expel the Interlopers'], battlefield: lands('Plains', 5) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Scenario Hulk'] },
          },
          script: [cast('Expel the Interlopers'), P1('3')],

          expect: [
            zone('P2', 'graveyard', ['Scenario Ogre', 'Scenario Hulk']),
            zone('P2', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('wash-out-green — only the chosen color', () => {
      expect(
        play('Wash Out', {
          seats: {
            P1: { hand: ['Wash Out'], battlefield: lands('Island', 4) },
            P2: { battlefield: ['Scenario Hulk', 'Scenario Angel'] },
            P3: { battlefield: ['Scenario Leaf'] },
          },
          script: [cast('Wash Out'), P1('Green')],

          expect: [
            zone('P2', 'hand', ['Scenario Hulk']),
            zone('P3', 'hand', ['Scenario Leaf']),
            zone('P2', 'battlefield', ['Scenario Angel']),
          ],
        }),
      ).toEqual([]);
    });
    it('settle-the-wreckage-lands — a basic land for each attacker', () => {
      expect(
        play('Settle the Wreckage', {
          seats: {
            P1: { hand: ['Settle the Wreckage'], battlefield: lands('Plains', 4) },
            P2: {
              battlefield: ['Scenario Bear', 'Scenario Ogre'],
              libraryTop: ['Forest', 'Scenario Imp', 'Island'],
            },
          },
          script: [
            { player: 'P2', choose: 'Declare attackers', targets: ['P1', 'P1'] },
            cast('Settle the Wreckage', 'P2'),
            { player: 'P2', choose: 'Search your library' },
            { player: 'P2', choose: '/Forest/' },
            { player: 'P2', choose: '/Island/' },
          ],
          turn: { player: 'P2' },
          ...COMBAT,
          expect: [
            zone('P2', 'exile', ['Scenario Bear', 'Scenario Ogre']),
            { tapped: { card: 'Forest', player: 'P2', equals: true } },
            { tapped: { card: 'Island', player: 'P2', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
  });
});
