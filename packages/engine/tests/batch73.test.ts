/**
 * Batch 73 readings:
 * - instructions that total something over a group: join forces, "until that player has exiled
 *   cards with total mana value 20 or greater", the power goaded, what was tapped.
 * - several coin flips by one instruction (CR 705), and each of what they earn.
 * - "whenever … blocks a creature", where the event object is the creature on the other side.
 * - follow-ups on what one instruction destroyed, exiled or discarded.
 */
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { EngineState } from '../src/state/types';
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
  creature('Scenario Rhino', 'Rhino', '6', 'Trample'),
  creature('Scenario Assassin', 'Assassin', '1'),
  spell('Scenario Curio', 'Artifact', '{T}: Add {C}.', '{0}'),
  {
    ...creature('Scenario Chief', 'Human', '3'),
    typeLine: 'Legendary Creature — Human',
    manaCost: '{4}',
  },
  { ...creature('Scenario Lopsided', 'Wall', '1'), toughness: '5' },
  creature('Scenario Samurai', 'Samurai', '2'),
  creature('Scenario Plague', 'Zombie', '1', 'When this creature enters, sacrifice it.'),
  creature('Scenario Bear', 'Bear'),
  spell('Scenario Tide', 'Enchantment', 'You have hexproof.', '{U}{U}{U}{U}{U}{U}{U}{U}{U}{U}'),
  creature('Scenario Stone', 'Golem', '2', 'Indestructible'),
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
    'batch73.test.ts',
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

const handSize = (player: string): number =>
  lastRun!.engine.getState().players.find(({ id }) => id === player)!.hand.length;
const counters = (card: string, counter: string, equals: number, player = 'P1') => ({
  counters: { card, counter, equals, player },
});

const defending = (choose: string, ...targets: string[]) => P2(choose, targets);
const tapped = (card: string, player: string, equals: boolean) => ({
  tapped: { card, player, equals },
});

describe('batch 73', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, flip three coins. For each flip you lose, draw a card.',
      'When this creature enters, each opponent exiles cards from the top of their library until that player has exiled cards with total mana value 20 or less.',
      'When this creature enters, each player chooses a color. Then destroy each permanent unless it\u2019s only the color its controller chose.',
      'When this creature enters, defending player may have you draw a card. If they do, sacrifice this creature.',
      'When this creature enters, exile target creature. If that creature dies this way, draw a card.',
      'When this creature enters, search your library and graveyard for five cards and shuffle the rest.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('the creature on the other side of a block', () => {
    it('barrow-blade-both-ways — a blocker loses its abilities', () => {
      expect(
        play('Barrow-Blade', {
          seats: {
            P1: {
              battlefield: [
                'Scenario Colossus',
                { card: 'Barrow-Blade', attachedTo: { player: 'P1', card: 'Scenario Colossus' } },
              ],
            },
            P2: { battlefield: ['Scenario Drake'] },
          },
          script: [attack('P2'), defending('Declare blockers', 'Scenario Colossus')],
          expect: [zone('P2', 'graveyard', ['Scenario Drake'])],
          ...COMBAT,
        }),
      ).toEqual([]);
    });
    it('engulfing-slagwurm-each — each blocker is destroyed before damage', () => {
      expect(
        play('Engulfing Slagwurm', {
          seats: {
            P1: { battlefield: ['Engulfing Slagwurm'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Wall'] },
          },
          script: [
            attack('P2'),
            defending('Declare blockers', 'Engulfing Slagwurm', 'Engulfing Slagwurm'),
            P1('/^Engulfing Slagwurm/'),
          ],
          expect: [life('P1', 47), zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Wall'])],
          ...COMBAT,
        }),
      ).toEqual([]);
    });
  });

  describe('join forces', () => {
    it('minds-aglow-nobody — with nothing paid, nobody draws', () => {
      expect(
        play('Minds Aglow', {
          seats: { P1: { hand: ['Minds Aglow'], battlefield: ['Island'] } },
          script: [cast('Minds Aglow')],
          expect: [],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(0);
    });
    it('collective-voyage-lands — each player finds up to the total', () => {
      expect(
        play('Collective Voyage', {
          seats: {
            P1: { hand: ['Collective Voyage'], battlefield: lands('Forest', 3) },
            P2: { libraryTop: ['Island', 'Island'] },
          },
          script: [
            cast('Collective Voyage'),
            P1('Pay {2}'),
            ...['P1', 'P2', 'P3', 'P4'].flatMap((player) =>
              ['Forest', 'Plains'].map((land) => ({ player, choose: `Find ${land}` })),
            ),
          ],
          expect: ['P1', 'P2', 'P3', 'P4'].map((player) => tapped('Plains', player, true)),
        }),
      ).toEqual([]);
    });
  });

  describe('coins', () => {
    /** This seed wins one flip, so one token chooses who it attacks. */
    const GOBLINS = [P1('Attack P2')];
    const flips = () =>
      (lastRun!.engine.getState() as unknown as EngineState).eventLog.filter(
        ({ type }) => type === 'coinFlip',
      );
    it('goblin-traprunner-wins — one attacking Goblin for each flip won', () => {
      expect(
        play('Goblin Traprunner', {
          seats: { P1: { battlefield: ['Goblin Traprunner'] } },
          script: [attack('P2'), ...GOBLINS],
          expect: [],
          ...COMBAT,
        }).length,
      ).toBe(0);
      const won = flips().filter(({ payload }) => (payload as { won: boolean }).won).length;
      expect(flips()).toHaveLength(3);
      expect(count('Goblin')).toBe(won);
    });
    it('rakdos-spares-demons — tails destroys, and Demons never flip', () => {
      expect(
        play('Rakdos, the Showstopper', {
          seats: {
            P1: {
              hand: ['Rakdos, the Showstopper'],
              battlefield: [...lands('Swamp', 3), ...lands('Mountain', 3), 'Scenario Demon'],
            },
            P2: { battlefield: lands('Scenario Bear', 6) },
          },
          script: [cast('Rakdos, the Showstopper')],
          expect: [zone('P1', 'battlefield', ['Scenario Demon', 'Rakdos, the Showstopper'])],
        }),
      ).toEqual([]);
      const heads = flips().filter(({ payload }) => (payload as { won: boolean }).won).length;
      expect(flips()).toHaveLength(6);
      expect(count('Scenario Bear', 'P2')).toBe(heads);
    });
  });

  describe('what an instruction destroyed or exiled', () => {
    it('saw-in-half-exiled — a creature exiled instead of dying makes no copies', () => {
      expect(
        play('Saw in Half', {
          seats: {
            P1: { hand: ['Saw in Half'], battlefield: [...lands('Swamp', 3)] },
            P2: { battlefield: [{ card: 'Scenario Bear', counters: { finality: 1 } }] },
          },
          script: [cast('Saw in Half', 'Scenario Bear')],
          expect: [zone('P2', 'exile', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(count('Scenario Bear', 'P2')).toBe(0);
    });
    it('kellan-your-artifact — you draw only for your own artifact', () => {
      const name = 'Kellan, Inquisitive Prodigy // Tail the Suspect';
      for (const [owner, drawn] of [
        ['P1', 1],
        ['P2', 0],
      ] as const) {
        play(name, {
          seats: {
            P1: {
              battlefield: [name, ...(owner === 'P1' ? ['Scenario Relic'] : [])],
              libraryTop: ['Island'],
            },
            P2: { battlefield: owner === 'P2' ? ['Scenario Relic'] : [] },
          },
          script: [attack('P2'), P1('/Scenario Relic/')],
          expect: [zone(owner, 'graveyard', ['Scenario Relic'])],
          ...COMBAT,
        });
        expect(handSize('P1'), owner).toBe(drawn);
      }
    });
    it('garna-was-attacking — a creature that died outside combat deals damage instead', () => {
      expect(
        play('Garna, Bloodfist of Keld', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Garna, Bloodfist of Keld', 'Scenario Bear', 'Swamp'],
            },
          },
          script: [cast('Scenario Doom', 'Scenario Bear')],
          expect: [life('P2', 39), life('P3', 39), life('P4', 39)],
        }),
      ).toEqual([]);
      expect(
        play('Garna, Bloodfist of Keld', {
          seats: {
            P1: {
              battlefield: ['Garna, Bloodfist of Keld', 'Scenario Bear'],
              libraryTop: ['Island'],
            },
            P2: { battlefield: ['Scenario Wall'] },
          },
          script: [attack('__no_attack__', 'P2'), defending('Declare blockers', 'Scenario Bear')],
          expect: [zone('P1', 'hand', ['Island']), life('P2', 40)],
          ...COMBAT,
        }),
      ).toEqual([]);
    });
    it('patron-of-the-vein-exiles — the dead creature is exiled', () => {
      expect(
        play('Patron of the Vein', {
          seats: {
            P1: { hand: ['Patron of the Vein'], battlefield: lands('Swamp', 6) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Patron of the Vein')],
          expect: [zone('P2', 'exile', ['Scenario Bear']), stats('Patron of the Vein', 5, 5)],
        }),
      ).toEqual([]);
    });
    it('teferis-time-twist-artifact — a noncreature card gets no counter', () => {
      expect(
        play("Teferi's Time Twist", {
          seats: {
            P1: {
              hand: ["Teferi's Time Twist"],
              battlefield: [...lands('Island', 2), 'Scenario Glass'],
            },
          },
          script: [cast("Teferi's Time Twist", 'Scenario Glass')],
          expect: [counters('Scenario Glass', '+1/+1', 0)],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        }),
      ).toEqual([]);
    });
    it('demonic-junker-theirs-only — nothing of yours destroyed, no counters', () => {
      expect(
        play('Demonic Junker', {
          seats: {
            P1: { hand: ['Demonic Junker'], battlefield: lands('Swamp', 7) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Demonic Junker'), P1('Target Scenario Bear')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear']),
            counters('Demonic Junker', '+1/+1', 0),
          ],
        }),
      ).toEqual([]);
    });
    it('lich-knights-conquest-count — as many cards as were sacrificed', () => {
      expect(
        play("Lich-Knights' Conquest", {
          seats: {
            P1: {
              hand: ["Lich-Knights' Conquest"],
              battlefield: [...lands('Swamp', 5), 'Scenario Glass', 'Scenario Shard'],
              graveyard: ['Scenario Bear', 'Scenario Ogre', 'Scenario Hulk'],
            },
          },
          script: [
            cast("Lich-Knights' Conquest"),
            P1('/Scenario Glass/'),
            P1('/Scenario Shard/'),
            P1('/Scenario Ogre/'),
            P1('/Scenario Hulk/'),
          ],
          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre', 'Scenario Hulk'], ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('spells and libraries', () => {
    it('thassas-oracle-wins — devotion at least the library’s size wins', () => {
      expect(
        play("Thassa's Oracle", {
          seats: {
            P1: {
              hand: ["Thassa's Oracle"],
              battlefield: [...lands('Island', 2), ...lands('Scenario Tide', 12)],
            },
          },
          script: [cast("Thassa's Oracle"), P1('Put none of them')],
          expect: [{ event: { type: 'gameOver', payload: '"winner":"P1"', count: 1 } }],
        }),
      ).toEqual([]);
    });
    it('sevinnes-reclamation-from-hand — cast from hand, it makes no copy', () => {
      expect(
        play("Sevinne's Reclamation", {
          seats: {
            P1: {
              hand: ["Sevinne's Reclamation"],
              battlefield: lands('Plains', 3),
              graveyard: ['Scenario Bear', 'Scenario Glass'],
            },
          },
          script: [cast("Sevinne's Reclamation", 'Scenario Bear')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Glass']),
            zone('P1', 'graveyard', ['Scenario Glass', "Sevinne's Reclamation"]),
          ],
        }),
      ).toEqual([]);
    });
    it('rundvelt-other-card — a card that is no Goblin stays exiled', () => {
      play('Rundvelt Hordemaster', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Rundvelt Hordemaster', 'Scenario Goblin', ...lands('Swamp', 2)],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [cast('Scenario Doom', 'Scenario Goblin')],
        expect: [zone('P1', 'exile', ['Scenario Bear'])],
      });
      const { exile } = lastRun!.engine.getState() as unknown as EngineState;
      const card = exile.find(({ name }) => name === 'Scenario Bear');
      expect(card).toBeDefined();
      expect(card!.playableUntilEotBy).toBeUndefined();
    });
    it('doppelgang-two-each — X copies of each of X targets', () => {
      expect(
        play('Doppelgang', {
          seats: {
            P1: {
              hand: ['Doppelgang'],
              battlefield: [...lands('Forest', 5), ...lands('Island', 3), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Glass'] },
          },
          script: [
            P1('/^Cast Doppelgang.*X ?= ?2/'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Glass'),
          ],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Scenario Bear')).toBe(3);
      expect(count('Scenario Glass')).toBe(2);
    });
    it('day-of-black-sun-indestructible — the abilities go first', () => {
      expect(
        play('Day of Black Sun', {
          seats: {
            P1: { hand: ['Day of Black Sun'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Stone', 'Scenario Hulk'] },
          },
          script: [P1('/^Cast Day of Black Sun.*X ?= ?2/')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Stone']),
            zone('P2', 'battlefield', ['Scenario Hulk']),
          ],
        }),
      ).toEqual([]);
    });
    it('curse-of-opulence-attacker — an opponent who attacks gets one too', () => {
      expect(
        play('Curse of Opulence', {
          turn: { player: 'P3' },
          seats: {
            P1: { battlefield: [{ card: 'Curse of Opulence', enchantedPlayer: 'P2' }] },
            P3: { battlefield: ['Scenario Bear'] },
          },
          script: [{ player: 'P3', choose: 'Declare attackers', targets: ['P2'] }],
          expect: [life('P2', 38)],
          ...COMBAT,
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3', 'P4'].map((player) => count('Gold', player))).toEqual([1, 0, 1, 0]);
    });
  });

  describe('combat and end of turn', () => {
    it('shakedown-heavy-declined — it deals its damage', () => {
      expect(
        play('Shakedown Heavy', {
          seats: { P1: { battlefield: ['Shakedown Heavy'] } },
          script: [attack('P2'), P2('Decline')],
          expect: [life('P2', 34), tapped('Shakedown Heavy', 'P1', true)],
          ...COMBAT,
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(0);
    });
    it('betor-first-step-only — 10 toughness draws and does no more', () => {
      expect(
        play('Betor, Kin to All', {
          seats: {
            P1: { battlefield: ['Betor, Kin to All', 'Scenario Ogre'], libraryTop: ['Island'] },
          },
          script: [attack('__no_attack__', 'P2')],
          expect: [
            zone('P1', 'hand', ['Island']),
            tapped('Scenario Ogre', 'P1', true),
            life('P3', 40),
          ],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        }),
      ).toEqual([]);
    });
    it('captain-america-second-tap — only the first tap each turn', () => {
      play('Captain America, Living Legend', {
        seats: {
          P1: {
            hand: ['Scenario Tap', 'Scenario Tap'],
            battlefield: ['Captain America, Living Legend', 'Scenario Bear', ...lands('Island', 2)],
          },
        },
        script: [cast('Scenario Tap', 'Scenario Bear'), cast('Scenario Tap', 'Scenario Bear')],
        expect: [],
      });
      expect(
        lastRun!.engine.getState().battlefield.find(({ name }) => name === 'Scenario Bear')!.tapped,
      ).toBe(true);
    });
    it('moldgraf-monstrosity-returns — it is exiled before the two cards are picked', () => {
      expect(
        play('Moldgraf Monstrosity', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Moldgraf Monstrosity', 'Swamp'],
              graveyard: ['Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Scenario Doom', 'Moldgraf Monstrosity')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'exile', ['Moldgraf Monstrosity']),
          ],
        }),
      ).toEqual([]);
    });
    it('irreverent-gremlin-once — only once each turn', () => {
      play('Irreverent Gremlin', {
        seats: {
          P1: {
            hand: ['Scenario Bear', 'Scenario Bear', 'Forest', 'Forest'],
            battlefield: ['Irreverent Gremlin', ...lands('Mountain', 2)],
            libraryTop: ['Island', 'Plains'],
          },
        },
        script: [cast('Scenario Bear'), P1('/^(Yes|Use)/'), P1('/Forest/'), cast('Scenario Bear')],
        expect: [zone('P1', 'hand', ['Island', 'Forest'], ['Plains'])],
      });
      expect(handSize('P1')).toBe(2);
    });
  });
});
