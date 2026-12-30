/**
 * Batch 71 readings:
 * - spells copied by their caster, by the other players, or once for each earlier spell.
 * - token copies of what an event brought in, or of a permanent that was just exiled.
 * - targets with one limit for the whole group: total power, different names, equal toughness.
 * - combat damage prevented for or from a kind of creature.
 * - spells cast for free as something resolves.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { EngineState } from '../src/state/types';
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
  creature('Scenario Wolf', 'Wolf', '3'),
  creature('Scenario Rat', 'Rat', '1', 'Infect'),
  creature('Scenario Wall', 'Wall', '5', 'Defender'),
  creature('Scenario Hound', 'Dog', '2'),
  creature('Scenario Recruit', 'Soldier', '1'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Mend', 'Instant', 'You gain 1 life.'),
  spell('Scenario Glass', 'Artifact', '{T}: Add {C}.', '{2}'),
  spell('Scenario Horde', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
  { ...creature('Scenario Robot', 'Robot', '2'), typeLine: 'Artifact Creature — Robot' },
  spell('Scenario Venom', 'Sorcery', 'Target player gets a poison counter.'),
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
    'batch71.test.ts',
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

const characteristics = (id: string) => {
  const { ctx } = lastRun!.engine as unknown as {
    ctx: Parameters<typeof computeCharacteristics>[0];
  };
  return computeCharacteristics(
    ctx,
    ctx.state.battlefield.find((each) => each.id === id)!,
  );
};

describe('batch 71', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, copy it for each spell you\u2019ve cast before it this turn.',
      'Whenever you cast an instant spell, each opponent copies that spell.',
      'When this creature enters, exile target nonland permanent. Its controller creates a token that\u2019s a copy of it.',
      'When this creature enters, return any number of target creature cards with total toughness 10 or less from your graveyard to the battlefield.',
      'When this creature enters, prevent all combat damage that would be dealt this turn by creatures with flying.',
      'When this creature enters, prevent all damage that would be dealt this turn to creatures you control.',
      'When this creature enters, you may cast a spell from your hand with mana value less than or equal to that damage without paying its mana cost.',
      'When this creature enters, it and Zombies your opponents control gain deathtouch until end of turn.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('spells copied by someone else, or more than once', () => {
    it('thousand-year-storm-earlier — one copy for each earlier instant or sorcery', () => {
      expect(
        play('Thousand-Year Storm', {
          seats: {
            P1: {
              hand: ['Scenario Mend', 'Scenario Bear', 'Scenario Salve', 'Scenario Mend'],
              battlefield: ['Thousand-Year Storm', ...lands('Island', 4)],
            },
          },
          script: [
            cast('Scenario Salve'),
            cast('Scenario Bear'),
            cast('Scenario Mend'),
            cast('Scenario Mend'),
          ],
          // 3, then 1 twice (one earlier), then 1 three times (two earlier); the Bear counts for none.
          expect: [life('P1', 48)],
        }),
      ).toEqual([]);
    });
    it('hive-mind-others — each other player copies it, and the caster does not', () => {
      expect(
        play('Hive Mind', {
          seats: {
            P1: {
              hand: ['Scenario Salve'],
              battlefield: ['Hive Mind', ...lands('Island', 1)],
            },
          },
          script: [cast('Scenario Salve')],
          expect: [life('P1', 43), life('P2', 43), life('P3', 43), life('P4', 43)],
        }),
      ).toEqual([]);
    });
    it('bonus-round-caster — the caster copies it', () => {
      expect(
        play('Bonus Round', {
          seats: {
            P1: {
              hand: ['Bonus Round', 'Scenario Salve'],
              battlefield: lands('Mountain', 4),
            },
          },
          script: [cast('Bonus Round'), cast('Scenario Salve')],
          expect: [life('P1', 46), life('P2', 40)],
        }),
      ).toEqual([]);
    });
    it('storm-kings-thunder-x — copied X times, once only', () => {
      expect(
        play("Storm King's Thunder", {
          seats: {
            P1: {
              hand: ["Storm King's Thunder", 'Scenario Salve', 'Scenario Salve'],
              battlefield: lands('Mountain', 7),
            },
          },
          script: [
            P1("/^Cast Storm King's Thunder.*X ?= ?2/"),
            cast('Scenario Salve'),
            cast('Scenario Salve'),
          ],
          expect: [life('P1', 52)],
        }),
      ).toEqual([]);
    });
    it('sixth-doctor-copy — the copy of a legendary creature is not legendary', () => {
      expect(
        play('The Sixth Doctor', {
          seats: {
            P1: {
              hand: ['Scenario Hero'],
              battlefield: ['The Sixth Doctor', ...lands('Island', 1)],
            },
          },
          script: [cast('Scenario Hero')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Scenario Hero')).toBe(2);
      const state = lastRun!.engine.getState() as unknown as EngineState;
      const token = state.battlefield.find(
        (perm) => perm.name === 'Scenario Hero' && perm.isToken,
      )!;
      expect(characteristics(token.id).supertypes).toEqual([]);
    });
    it('double-major-copy — both stay when only one of them is legendary', () => {
      expect(
        play('Double Major', {
          seats: {
            P1: {
              hand: ['Double Major', 'Scenario Hero'],
              battlefield: ['Forest', 'Forest', 'Island', 'Island'],
            },
          },
          script: [cast('Scenario Hero'), P1('/^Cast Double Major/', ['Scenario Hero'])],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Scenario Hero')).toBe(2);
    });
    it('fork-red — the copy is red', () => {
      expect(
        play('Fork', {
          seats: {
            P1: {
              hand: ['Fork', 'Scenario Mend'],
              battlefield: lands('Mountain', 3),
            },
          },
          script: [cast('Scenario Mend'), P1('/^Cast Fork/', ['Scenario Mend'])],
          expect: [life('P1', 42)],
        }),
      ).toEqual([]);
    });
  });

  describe('token copies', () => {
    it('kambal-each — a tapped copy of each token, once each turn, and one drain', () => {
      expect(
        play('Kambal, Profiteering Mayor', {
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Kambal, Profiteering Mayor'] },
            P2: {
              hand: ['Scenario Horde', 'Scenario Horde'],
              battlefield: lands('Plains', 2),
            },
          },
          script: [P2('/^Cast Scenario Horde/'), P2('/^Cast Scenario Horde/')],
          expect: [life('P1', 41), life('P2', 39)],
        }),
      ).toEqual([]);
      expect([count('Soldier'), count('Soldier', 'P2')]).toEqual([2, 4]);
      expect(
        lastRun!.engine
          .getState()
          .battlefield.filter((perm) => perm.name === 'Soldier' && perm.controllerId === 'P1')
          .every((perm) => perm.tapped),
      ).toBe(true);
    });
    it('fractured-identity-others — everyone but its controller gets one', () => {
      expect(
        play('Fractured Identity', {
          seats: {
            P1: {
              hand: ['Fractured Identity'],
              battlefield: [...lands('Plains', 3), ...lands('Island', 2)],
            },
            P2: { battlefield: ['Scenario Greeter'] },
          },
          script: [cast('Fractured Identity', 'Scenario Greeter')],
          expect: [
            zone('P2', 'exile', ['Scenario Greeter']),
            life('P1', 41),
            life('P2', 40),
            life('P3', 41),
          ],
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3', 'P4'].map((id) => count('Scenario Greeter', id))).toEqual([
        1, 0, 1, 1,
      ]);
    });
    it('redoubled-stormsinger-attack — attacking copies, sacrificed at the end step', () => {
      const seats = {
        P1: {
          hand: ['Scenario Horde'],
          battlefield: ['Redoubled Stormsinger', ...lands('Mountain', 1)],
        },
      };
      const script = [cast('Scenario Horde'), attack('P2'), P1('/P2/'), P1('/P2/')];
      expect(
        play('Redoubled Stormsinger', { seats, script, ...COMBAT, expect: [life('P2', 35)] }),
      ).toEqual([]);
      expect(count('Soldier')).toBe(4);
      expect(
        play('Redoubled Stormsinger', {
          seats,
          script,
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Soldier')).toBe(2);
    });
    it('renewed-solidarity-type — only the tokens of the chosen type that entered this turn', () => {
      expect(
        play('Renewed Solidarity', {
          seats: {
            P1: {
              hand: [
                'Renewed Solidarity',
                'Scenario Horde',
                'Scenario Snack',
                'Scenario Recruit',
                'Scenario Bear',
              ],
              battlefield: lands('Plains', 5),
            },
          },
          script: [
            cast('Scenario Horde'),
            cast('Scenario Snack'),
            cast('Renewed Solidarity'),
            P1('Soldier'),
          ],
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Soldier')).toBe(4);
      expect(count('Food')).toBe(1);
    });
    it('bramble-sovereign-controller — the creature\u2019s controller gets the copy', () => {
      expect(
        play('Bramble Sovereign', {
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Bramble Sovereign', ...lands('Forest', 2)] },
            P2: { hand: ['Scenario Bear'], battlefield: lands('Forest', 1) },
          },
          script: [P2('/^Cast Scenario Bear/'), P1('/Pay/')],
          expect: [],
        }),
      ).toEqual([]);
      expect([count('Scenario Bear'), count('Scenario Bear', 'P2')]).toEqual([0, 2]);
    });
    it('march-of-progress-overload — a copy of each artifact creature', () => {
      expect(
        play('March of Progress', {
          seats: {
            P1: {
              hand: ['March of Progress'],
              battlefield: [
                ...lands('Island', 7),
                'Scenario Robot',
                'Scenario Robot',
                'Scenario Bear',
              ],
            },
          },
          script: [P1('/^Cast March of Progress.*[Oo]verload/')],
          expect: [],
        }),
      ).toEqual([]);
      expect([count('Scenario Robot'), count('Scenario Bear')]).toEqual([4, 1]);
    });
    it('for-the-common-good — X copies, and a life for each token', () => {
      expect(
        play('For the Common Good', {
          seats: {
            P1: {
              hand: ['Scenario Snack', 'For the Common Good'],
              battlefield: lands('Forest', 8),
            },
          },
          script: [cast('Scenario Snack'), P1('/^Cast For the Common Good.*X ?= ?2/', ['Food'])],
          expect: [life('P1', 43)],
        }),
      ).toEqual([]);
      expect(count('Food')).toBe(3);
    });
  });

  describe('group targets', () => {
    it('reunion-of-the-house-power — ten power between them', () => {
      expect(
        play('Reunion of the House', {
          seats: {
            P1: {
              hand: ['Reunion of the House'],
              battlefield: lands('Plains', 7),
              graveyard: ['Scenario Colossus', 'Scenario Hulk', 'Scenario Bear'],
            },
          },
          script: [cast('Reunion of the House'), P1('/Scenario Colossus/'), P1('/Scenario Hulk/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Colossus', 'Scenario Hulk'], ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Bear']),
            zone('P1', 'exile', ['Reunion of the House']),
          ],
        }),
      ).toEqual([]);
    });
    it('sinister-six-names — one of each name', () => {
      expect(
        play('Behold the Sinister Six!', {
          seats: {
            P1: {
              hand: ['Behold the Sinister Six!'],
              battlefield: lands('Swamp', 7),
              graveyard: ['Scenario Bear', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Behold the Sinister Six!'), P1('/Scenario Bear/'), P1('/Scenario Ogre/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('vats-toughness — only creatures with the toughness of the first', () => {
      expect(
        play('V.A.T.S.', {
          seats: {
            P1: { hand: ['V.A.T.S.'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Imp', 'Scenario Ogre'] },
          },
          script: [cast('V.A.T.S.'), P1('/Scenario Bear/'), P1('/Scenario Imp/')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Imp']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('disorder-in-the-court — two exiled, two Clues, and both back tapped', () => {
      const seats = {
        P1: {
          hand: ['Disorder in the Court'],
          battlefield: [...lands('Plains', 2), ...lands('Island', 2)],
        },
        P2: { battlefield: ['Scenario Bear', 'Scenario Imp', 'Scenario Ogre'] },
      };
      const script = [
        P1('/^Cast Disorder in the Court.*X ?= ?2/'),
        P1('/Scenario Bear/'),
        P1('/Scenario Imp/'),
      ];
      expect(
        play('Disorder in the Court', {
          seats,
          script,
          expect: [zone('P2', 'exile', ['Scenario Bear', 'Scenario Imp'])],
        }),
      ).toEqual([]);
      expect(count('Clue')).toBe(2);
      expect(
        play('Disorder in the Court', {
          seats,
          script,
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          expect: [zone('P2', 'battlefield', ['Scenario Bear', 'Scenario Imp', 'Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
  });

  describe('combat damage prevented', () => {
    it('moonmist-wolves — a Wolf still deals its damage', () => {
      expect(
        play('Moonmist', {
          seats: {
            P1: {
              hand: ['Moonmist'],
              battlefield: [...lands('Forest', 2), 'Scenario Wolf', 'Scenario Bear'],
            },
          },
          script: [cast('Moonmist'), attack('P2', 'P2')],
          ...COMBAT,
          expect: [life('P2', 37)],
        }),
      ).toEqual([]);
    });
    it('arachnogenesis-attackers — a Spider for each creature attacking you, and no damage', () => {
      expect(
        play('Arachnogenesis', {
          turn: { player: 'P2' },
          seats: {
            P1: { hand: ['Arachnogenesis'], battlefield: lands('Forest', 3) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp'] },
          },
          script: [
            { player: 'P2', choose: 'Declare attackers', targets: ['P1', 'P1', 'P3'] },
            P1('/^Cast Arachnogenesis/'),
            P1('Declare blockers', ['__no_block__', '__no_block__']),
          ],
          ...COMBAT,
          expect: [life('P1', 40), life('P3', 40)],
        }),
      ).toEqual([]);
      expect(count('Spider')).toBe(2);
    });
    it('pack-leader-dogs — the Dog survives the block and the Bear does not', () => {
      expect(
        play('Pack Leader', {
          seats: {
            P1: { battlefield: ['Pack Leader', 'Scenario Hound', 'Scenario Bear'] },
            P2: { battlefield: ['Scenario Hulk', 'Scenario Colossus'] },
          },
          script: [
            attack('P2', 'P2', 'P2'),
            P2('Declare blockers', ['Scenario Hound', 'Scenario Bear']),
          ],
          ...COMBAT,
          expect: [
            zone('P1', 'battlefield', ['Pack Leader', 'Scenario Hound'], ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Hulk', 'Scenario Colossus']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('spells cast for free', () => {
    it('electrodominance-x — X damage and a spell of that mana value or less', () => {
      expect(
        play('Electrodominance', {
          seats: {
            P1: {
              hand: ['Electrodominance', 'Scenario Glass', 'Scenario Relic'],
              battlefield: lands('Mountain', 4),
            },
          },
          script: [P1('/^Cast Electrodominance.*X ?= ?2/', ['P2']), P1('/Cast Scenario Glass/')],
          expect: [
            life('P2', 38),
            zone('P1', 'battlefield', ['Scenario Glass']),
            zone('P1', 'hand', ['Scenario Relic']),
          ],
        }),
      ).toEqual([]);
    });
    it('buster-sword-damage — bounded by the damage dealt', () => {
      expect(
        play('Buster Sword', {
          seats: {
            P1: {
              hand: ['Scenario Colossus', 'Scenario Hulk'],
              battlefield: [
                'Scenario Bear',
                { card: 'Buster Sword', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              ],
              libraryTop: ['Island'],
            },
          },
          script: [attack('P2'), P1('/Cast Scenario Hulk/')],
          ...COMBAT,
          expect: [
            life('P2', 35),
            zone('P1', 'battlefield', ['Scenario Hulk']),
            zone('P1', 'hand', ['Island', 'Scenario Colossus']),
          ],
        }),
      ).toEqual([]);
    });
    it('geode-golem-commander — the commander, and its tax is still owed', () => {
      expect(
        play('Geode Golem', {
          commanders: { P1: ['Scenario Hero'] },
          seats: { P1: { battlefield: ['Geode Golem'] } },
          script: [attack('P2'), P1('/Use|Yes/'), P1('/Cast Scenario Hero/')],
          ...COMBAT,
          expect: [life('P2', 35), zone('P1', 'battlefield', ['Scenario Hero'])],
        }),
      ).toEqual([]);
    });
    it('grima-exile — their library, and the rest goes to the bottom', () => {
      expect(
        play("Gríma, Saruman's Footman", {
          seats: {
            P1: { battlefield: ["Gríma, Saruman's Footman"] },
            P2: { libraryTop: ['Island', 'Scenario Bear', 'Scenario Salve', 'Forest'] },
          },
          script: [attack('P2'), P1('/Cast Scenario Salve/')],
          ...COMBAT,
          expect: [life('P1', 43), zone('P2', 'exile', [], ['Island', 'Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('fevered-suspicion-opponents — one nonland card from each opponent, none from you', () => {
      expect(
        play('Fevered Suspicion', {
          seats: {
            P1: {
              hand: ['Fevered Suspicion'],
              battlefield: [...lands('Swamp', 4), ...lands('Mountain', 4)],
              libraryTop: ['Scenario Bear'],
            },
            P2: { libraryTop: ['Island', 'Scenario Salve'] },
            P3: { libraryTop: ['Scenario Ogre'] },
            P4: { libraryTop: ['Scenario Imp'] },
          },
          script: [
            cast('Fevered Suspicion'),
            P1('/Cast Scenario Salve/'),
            P1('/Cast Scenario Ogre/'),
            P1('/Stop/'),
          ],
          expect: [
            life('P1', 43),
            zone('P1', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
            zone('P4', 'exile', ['Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('kellan-land-instead — a declined spell lets a land in', () => {
      expect(
        play('Kellan, the Kid', {
          commanders: { P1: ['Scenario Hero'] },
          seats: {
            P1: {
              hand: ['Scenario Bear', 'Scenario Relic', 'Island'],
              battlefield: ['Kellan, the Kid', ...lands('Plains', 1)],
            },
          },
          script: [cast('Scenario Hero'), P1('/Cast no spell/'), P1('/Island/')],
          expect: [
            zone('P1', 'battlefield', ['Island', 'Scenario Hero']),
            zone('P1', 'hand', ['Scenario Bear', 'Scenario Relic']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('instructions about one moment', () => {
    it('fangs-of-kalonia-overload — each creature you control', () => {
      expect(
        play('Fangs of Kalonia', {
          seats: {
            P1: {
              hand: ['Fangs of Kalonia'],
              battlefield: [...lands('Forest', 6), 'Scenario Bear', 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Imp'] },
          },
          script: [P1('/^Cast Fangs of Kalonia.*[Oo]verload/')],
          expect: [
            stats('Scenario Bear', 4, 4),
            stats('Scenario Ogre', 5, 5),
            stats('Scenario Imp', 2, 2, 'P2'),
          ],
        }),
      ).toEqual([]);
    });
    it('turnabout-tap — the chosen type of one player', () => {
      expect(
        play('Turnabout', {
          seats: {
            P1: { hand: ['Turnabout'], battlefield: lands('Island', 4) },
            P2: { battlefield: ['Scenario Bear', 'Forest'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Turnabout', 'P2'), P1('Tap all untapped creatures that player controls')],
          expect: [],
        }),
      ).toEqual([]);
      const tapped = lastRun!.engine
        .getState()
        .battlefield.filter((perm) => perm.tapped && perm.controllerId !== 'P1');
      expect(tapped.map((perm) => perm.name)).toEqual(['Scenario Bear']);
    });
    it('within-range-each — each opponent by the creatures attacking them', () => {
      expect(
        play('Within Range', {
          seats: {
            P1: {
              battlefield: ['Within Range', 'Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [attack('P2', 'P2', 'P3')],
          ...COMBAT,
          expect: [life('P2', 33), life('P3', 37), life('P4', 40)],
        }),
      ).toEqual([]);
    });
    it('lupari-shield-lasts — Humans, and nobody else, are indestructible into the next turn', () => {
      const name = 'Karvanista, Loyal Lupari // Lupari Shield';
      expect(
        play(name, {
          seats: {
            P1: {
              hand: [name],
              battlefield: ['Scenario Hero', 'Scenario Bear', ...lands('Forest', 2)],
            },
          },
          script: [P1('/^Cast Lupari Shield/')],
          expect: [zone('P1', 'exile', [name])],
        }),
      ).toEqual([]);
      const { battlefield } = lastRun!.engine.getState();
      const keywordsOf = (each: string) =>
        characteristics(battlefield.find((perm) => perm.name === each)!.id).keywords;
      expect([...keywordsOf('Scenario Hero')]).toContain('indestructible');
      expect([...keywordsOf('Scenario Bear')]).not.toContain('indestructible');
    });
    it('legion-loyalist-tokens — a token cannot block, a card can', () => {
      const run = (blocker: string) =>
        play('Legion Loyalist', {
          seats: {
            P1: { battlefield: ['Legion Loyalist', 'Scenario Bear', 'Scenario Ogre'] },
            P2: { battlefield: [blocker] },
          },
          script: [attack('P2', 'P2', 'P2')],
          ...COMBAT,
          expect: [life('P2', 34)],
        });
      // The Wall (a card) is not made to block, so only the restriction itself is checked here.
      expect(run('Scenario Town')).toEqual([]);
      const [restriction] =
        (lastRun!.engine.getState() as unknown as EngineState).blockRestrictions ?? [];
      expect(restriction?.attackerIds).toHaveLength(3);
      expect(restriction?.onlyBy).toEqual({ kind: 'not', of: { kind: 'isToken' } });
    });
    it('fevered-visions-hand — an opponent with four cards, never you', () => {
      const cards = lands('Scenario Colossus', 3);
      expect(
        play('Fevered Visions', {
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ['Fevered Visions'] },
            P2: { hand: cards, libraryTop: ['Forest'] },
          },
          script: [],
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          expect: [life('P2', 38)],
        }),
      ).toEqual([]);
      expect(
        play('Fevered Visions', {
          seats: { P1: { hand: cards, battlefield: ['Fevered Visions'], libraryTop: ['Forest'] } },
          script: [],
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          expect: [life('P1', 40)],
        }),
      ).toEqual([]);
    });
    it('motivated-pony-food — bigger only if a Food entered this turn', () => {
      const run = (hand: string[], total: number) =>
        play('Motivated Pony', {
          seats: {
            P1: {
              hand,
              battlefield: ['Motivated Pony', 'Scenario Bear', ...lands('Forest', 1)],
            },
          },
          script: [...hand.map((name) => cast(name)), attack('P2', 'P2')],
          ...COMBAT,
          expect: [life('P2', total)],
        });
      expect(run([], 33)).toEqual([]);
      expect(run(['Scenario Snack'], 29)).toEqual([]);
    });
    it('smugglers-share-draw — a card for each opponent who drew two', () => {
      expect(
        play("Smuggler's Share", {
          turn: { player: 'P2' },
          seats: {
            P1: { battlefield: ["Smuggler's Share"], libraryTop: ['Forest', 'Plains'] },
            P2: {
              hand: ['Scenario Study', 'Scenario Study'],
              battlefield: lands('Island', 2),
              libraryTop: ['Scenario Colossus', 'Scenario Colossus'],
            },
          },
          script: [P2('/^Cast Scenario Study/'), P2('/^Cast Scenario Study/')],
          continue: {
            throughCombat: true,
            toPostcombatMain: true,
            toEndStep: true,
            throughNextTurn: true,
          },
          expect: [zone('P1', 'hand', ['Forest'], ['Plains'])],
        }),
      ).toEqual([]);
      expect(count('Treasure')).toBe(0);
    });
    it('abundant-harvest-kind — a land or a nonland card', () => {
      const run = (kind: string, found: string, left: string) =>
        play('Abundant Harvest', {
          seats: {
            P1: {
              hand: ['Abundant Harvest'],
              battlefield: lands('Forest', 1),
              libraryTop: ['Scenario Bear', 'Island'],
            },
          },
          script: [cast('Abundant Harvest'), P1(kind)],
          expect: [zone('P1', 'hand', [found], [left])],
        });
      expect(run('Land', 'Island', 'Scenario Bear')).toEqual([]);
      expect(run('Nonland', 'Scenario Bear', 'Island')).toEqual([]);
    });
  });
});
