/**
 * Batch 72 readings:
 * - processes a player repeats: Ad Nauseam, Primal Surge, Cultivator Colossus, Mana Clash.
 * - rad counters and their own triggered ability (CR 728.1).
 * - spells whose affected player may copy them (the Chains), and damage past lethal.
 * - instructions measured by what this resolution discarded, returned, revealed or destroyed.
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
    'batch72.test.ts',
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

const rad = (player: string): number =>
  lastRun!.engine.getState().players.find(({ id }) => id === player)!.counters?.['rad'] ?? 0;
const handSize = (player: string): number =>
  lastRun!.engine.getState().players.find(({ id }) => id === player)!.hand.length;
const counters = (card: string, counter: string, equals: number, player = 'P1') => ({
  counters: { card, counter, equals, player },
});

describe('batch 72', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, reveal the top card of your library and put that card into your hand. You gain life equal to its mana value. You may repeat this process any number of times.',
      'When this creature enters, exile the top card of your library. If it\u2019s a creature card, you may put it onto the battlefield. If you do, repeat this process.',
      'When this creature enters, for each artifact, its controller sacrifices it unless they pay 2 life.',
      'When this creature enters, that player may copy this spell.',
      'When this creature enters, if this spell was cast from your graveyard, draw a card.',
      'Whenever a nonartifact permanent an opponent controls enters, you may return another permanent you control that shares a color with it to its owner\u2019s hand.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('repeated processes', () => {
    it('ad-nauseam-stops — each card costs its mana value in life', () => {
      expect(
        play('Ad Nauseam', {
          seats: {
            P1: {
              hand: ['Ad Nauseam'],
              battlefield: lands('Swamp', 5),
              libraryTop: ['Scenario Hulk', 'Forest', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Ad Nauseam'), P1('Repeat'), P1('Repeat'), P1('Stop')],
          expect: [
            life('P1', 36),
            zone('P1', 'hand', ['Scenario Hulk', 'Forest', 'Scenario Bear'], ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('primal-surge-ends — a nonpermanent card stays exiled and ends it', () => {
      expect(
        play('Primal Surge', {
          seats: {
            P1: {
              hand: ['Primal Surge'],
              battlefield: lands('Forest', 10),
              libraryTop: ['Scenario Bear', 'Forest', 'Scenario Salve', 'Scenario Ogre'],
            },
          },
          script: [
            cast('Primal Surge'),
            P1('Put it onto the battlefield'),
            P1('Put it onto the battlefield'),
          ],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre']),
            zone('P1', 'exile', ['Scenario Salve']),
          ],
        }),
      ).toEqual([]);
      expect(count('Forest')).toBe(11);
    });
    it('primal-surge-declined — a declined card stays exiled', () => {
      expect(
        play('Primal Surge', {
          seats: {
            P1: {
              hand: ['Primal Surge'],
              battlefield: lands('Forest', 10),
              libraryTop: ['Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Primal Surge'), P1('Leave it in exile')],
          expect: [
            zone('P1', 'exile', ['Scenario Bear'], ['Scenario Ogre']),
            zone('P1', 'battlefield', [], ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('cultivator-colossus-lands — a card for each land, until there is none', () => {
      expect(
        play('Cultivator Colossus', {
          seats: {
            P1: {
              hand: ['Cultivator Colossus', 'Forest', 'Island'],
              battlefield: lands('Forest', 7),
              libraryTop: ['Scenario Bear', 'Plains', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [cast('Cultivator Colossus'), P1('/Forest/'), P1('/Island/'), P1('/Plains/')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear', 'Scenario Ogre'], ['Scenario Imp', 'Plains']),
            stats('Cultivator Colossus', 10, 10),
          ],
        }),
      ).toEqual([]);
    });
    it('demonlord-belzenlok-chain — goes on after mana value 4 or more, then one damage each', () => {
      expect(
        play('Demonlord Belzenlok', {
          seats: {
            P1: {
              hand: ['Demonlord Belzenlok'],
              battlefield: lands('Swamp', 6),
              libraryTop: ['Forest', 'Scenario Colossus', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Demonlord Belzenlok')],
          expect: [
            zone('P1', 'hand', ['Scenario Colossus', 'Scenario Bear'], ['Scenario Ogre']),
            zone('P1', 'exile', ['Forest']),
            life('P1', 38),
          ],
        }),
      ).toEqual([]);
    });
    it('mana-clash-ends — the flips end when both are heads', () => {
      expect(
        play('Mana Clash', {
          seats: { P1: { hand: ['Mana Clash'], battlefield: ['Mountain'] } },
          script: [cast('Mana Clash', 'P2')],
          expect: [],
        }),
      ).toEqual([]);
      const flips = (lastRun!.engine.getState() as unknown as EngineState).eventLog
        .filter((event) => event.type === 'coinFlip')
        .map((event) => event.payload as { player: string; won: boolean });
      expect(flips.slice(-2).map(({ won }) => won)).toEqual([true, true]);
      for (let i = 0; i < flips.length - 2; i += 2)
        expect(flips[i]!.won && flips[i + 1]!.won).toBe(false);
      for (const id of ['P1', 'P2'])
        expect(lastRun!.engine.getState().players.find((each) => each.id === id)!.life).toBe(
          40 - flips.filter(({ player, won }) => player === id && !won).length,
        );
    });
  });

  describe('the affected player may copy this spell', () => {
    it('chain-of-vapor-copy — a land for a copy with a new target', () => {
      expect(
        play('Chain of Vapor', {
          seats: {
            P1: { hand: ['Chain of Vapor'], battlefield: ['Island', 'Scenario Ogre'] },
            P2: { battlefield: ['Scenario Bear', 'Forest'] },
          },
          script: [
            cast('Chain of Vapor', 'Scenario Bear'),
            P2('/Forest/'),
            P2('Copy this spell'),
            P2('/Scenario Ogre/'),
            P1('/[Dd]on.t sacrifice/'),
          ],
          expect: [
            zone('P2', 'hand', ['Scenario Bear']),
            zone('P2', 'graveyard', ['Forest']),
            zone('P1', 'hand', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('chain-lightning-paid — {R}{R} for the copy', () => {
      expect(
        play('Chain Lightning', {
          seats: {
            P1: { hand: ['Chain Lightning'], battlefield: ['Mountain'] },
            P2: { battlefield: lands('Mountain', 2) },
          },
          script: [cast('Chain Lightning', 'P2'), P2('/Pay/'), P2('Copy this spell'), P2('/P1/')],
          expect: [life('P2', 37), life('P1', 37)],
        }),
      ).toEqual([]);
    });
    it('chain-of-smog-name — a copy of a copy is still "Copy of Chain of Smog"', () => {
      const copyIt = (player: string) => ({
        player,
        prompt: 'Copy of Chain of Smog: copy this spell?',
        choose: 'Copy this spell',
      });
      expect(
        play('Chain of Smog', {
          seats: { P1: { hand: ['Chain of Smog'], battlefield: lands('Swamp', 2) } },
          script: [
            cast('Chain of Smog', 'P2'),
            P2('Copy this spell'),
            P2('/P1/'),
            copyIt('P1'),
            P1('/P2/'),
            copyIt('P2'),
            P2('/P1/'),
            P1("Don't copy it"),
          ],
          expect: [life('P1', 40)],
        }),
      ).toEqual([]);
    });
    it('chain-of-smog-back — two discards each way', () => {
      expect(
        play('Chain of Smog', {
          seats: {
            P1: {
              hand: ['Chain of Smog', 'Scenario Bear', 'Scenario Ogre'],
              battlefield: lands('Swamp', 2),
            },
            P2: { hand: ['Scenario Imp', 'Scenario Hulk'] },
          },
          script: [
            cast('Chain of Smog', 'P2'),
            P2('/Scenario Imp/'),
            P2('Copy this spell'),
            P2('/P1/'),
            P1('/Scenario Bear/'),
            P1("Don't copy it"),
          ],
          expect: [
            zone('P2', 'graveyard', ['Scenario Imp', 'Scenario Hulk']),
            zone('P1', 'graveyard', ['Scenario Bear', 'Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('damage and its excess', () => {
    it.each([
      ['Scenario Rhino', 36],
      ['Scenario Colossus', 40],
    ])('ram-through-trample — %s', (attacker, left) => {
      expect(
        play('Ram Through', {
          seats: {
            P1: { hand: ['Ram Through'], battlefield: ['Forest', 'Forest', attacker] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Ram Through', attacker, 'Scenario Bear')],
          expect: [zone('P2', 'graveyard', ['Scenario Bear']), life('P2', left)],
        }),
      ).toEqual([]);
    });
    it('gandalfs-sanction-excess — past lethal goes to its controller', () => {
      expect(
        play("Gandalf's Sanction", {
          seats: {
            P1: {
              hand: ["Gandalf's Sanction"],
              battlefield: [...lands('Mountain', 2), ...lands('Island', 2)],
              graveyard: [...Array(5).fill('Scenario Mend'), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast("Gandalf's Sanction", 'Scenario Ogre')],
          expect: [zone('P2', 'graveyard', ['Scenario Ogre']), life('P2', 38)],
        }),
      ).toEqual([]);
    });
    it('overwhelming-victory-excess — +X/+0 for the excess', () => {
      expect(
        play('Overwhelming Victory', {
          seats: {
            P1: {
              hand: ['Overwhelming Victory'],
              battlefield: [...lands('Mountain', 6), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Overwhelming Victory', 'Scenario Ogre')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Ogre']),
            stats('Scenario Bear', 4, 2),
            { keywords: { card: 'Scenario Bear', has: ['trample'], player: 'P1' } },
          ],
        }),
      ).toEqual([]);
    });
    it.each([
      ['Scenario Ogre', ['Scenario Glass'], ['Scenario Hulk']],
      ['Scenario Colossus', [], ['Scenario Hulk']],
    ])('contest-of-claws-discover — against %s', (victim, found, lacks) => {
      expect(
        play('Contest of Claws', {
          seats: {
            P1: {
              hand: ['Contest of Claws'],
              battlefield: [...lands('Forest', 2), 'Scenario Rhino'],
              libraryTop: ['Scenario Relic', 'Scenario Relic', 'Scenario Glass'],
            },
            P2: { battlefield: [victim] },
          },
          script: [
            cast('Contest of Claws', 'Scenario Rhino', victim),
            ...(found.length === 0 ? [] : [P1('/hand/')]),
          ],
          expect: [
            zone('P2', 'graveyard', [victim]),
            zone('P1', 'hand', found.length === 0 ? [] : ['Scenario Relic'], lacks),
          ],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(found.length === 0 ? 0 : 1);
    });
    it('ezuris-predation-fights — a different creature for each Beast', () => {
      expect(
        play("Ezuri's Predation", {
          seats: {
            P1: { hand: ["Ezuri's Predation"], battlefield: lands('Forest', 8) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Wall'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [cast("Ezuri's Predation")],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Wall']),
            zone('P3', 'graveyard', ['Scenario Imp']),
          ],
        }),
      ).toEqual([]);
      expect(count('Phyrexian Beast')).toBe(2);
    });
    it('jaws-of-defeat-difference — either way round', () => {
      expect(
        play('Jaws of Defeat', {
          seats: {
            P1: {
              hand: ['Scenario Lopsided'],
              battlefield: ['Jaws of Defeat', 'Forest'],
            },
          },
          script: [cast('Scenario Lopsided'), P1('/Targets for/', ['P2'])],
          expect: [life('P2', 36)],
        }),
      ).toEqual([]);
    });
  });

  describe('rad counters', () => {
    it('nuclear-fallout-x — twice -X/-X and X rad counters each', () => {
      expect(
        play('Nuclear Fallout', {
          seats: {
            P1: { hand: ['Nuclear Fallout'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Hulk', 'Scenario Wall'] },
          },
          script: [P1('/^Cast Nuclear Fallout.*X ?= ?2/')],
          expect: [zone('P2', 'graveyard', ['Scenario Hulk']), stats('Scenario Wall', 1, 1, 'P2')],
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3', 'P4'].map(rad)).toEqual([2, 2, 2, 2]);
    });
    it('radiation — a precombat main mill: 1 life and a counter for each nonland card', () => {
      expect(
        play('Contaminated Drink', {
          turn: { player: 'P4' },
          seats: {
            P1: {
              hand: ['Contaminated Drink'],
              battlefield: [...lands('Island', 3), ...lands('Swamp', 3)],
              libraryTop: [
                'Scenario Ogre',
                'Scenario Hulk',
                'Scenario Imp',
                'Scenario Wall',
                'Plains',
                'Forest',
                'Scenario Bear',
                'Scenario Glass',
              ],
            },
          },
          script: [P1('/^Cast Contaminated Drink.*X ?= ?4/')],
          continue: { throughPrecombatMains: 1 },
          expect: [
            life('P1', 39),
            zone('P1', 'graveyard', ['Forest', 'Scenario Bear'], ['Scenario Glass']),
          ],
        }),
      ).toEqual([]);
      expect(rad('P1')).toBe(1);
    });
    it('vexing-radgull-counters — two the first time, then proliferate', () => {
      expect(
        play('Vexing Radgull', {
          seats: { P1: { battlefield: ['Vexing Radgull', 'Vexing Radgull'] } },
          script: [attack('P2', 'P2'), P1('/Vexing Radgull/'), P1('Proliferate P2')],
          ...COMBAT,
          expect: [life('P2', 38)],
        }),
      ).toEqual([]);
      expect(rad('P2')).toBe(3);
    });
    it('feral-ghoul-dies — rad counters for its last power', () => {
      expect(
        play('Feral Ghoul', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: [{ card: 'Feral Ghoul', counters: { '+1/+1': 1 } }, 'Swamp'],
            },
          },
          script: [cast('Scenario Doom', 'Feral Ghoul')],
          expect: [zone('P1', 'graveyard', ['Feral Ghoul'])],
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3', 'P4'].map(rad)).toEqual([0, 3, 3, 3]);
    });
    it('acquired-mutation-attacks — the defending player gets two', () => {
      expect(
        play('Acquired Mutation', {
          seats: {
            P1: {
              battlefield: [
                'Scenario Bear',
                {
                  card: 'Acquired Mutation',
                  attachedTo: { player: 'P1', card: 'Scenario Bear' },
                },
              ],
            },
          },
          script: [attack('P3')],
          ...COMBAT,
          expect: [life('P3', 36)],
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3'].map(rad)).toEqual([0, 0, 2]);
    });
  });

  describe('discards, returns and reveals counted', () => {
    it('occult-epiphany-types — a Spirit for each card type', () => {
      expect(
        play('Occult Epiphany', {
          seats: {
            P1: {
              hand: ['Occult Epiphany', 'Scenario Robot', 'Scenario Mend'],
              battlefield: lands('Island', 4),
              libraryTop: ['Scenario Bear', 'Forest'],
            },
          },
          script: [
            P1('/^Cast Occult Epiphany.*X ?= ?2/'),
            P1('/Scenario Robot/'),
            P1('/Scenario Mend/'),
          ],
          expect: [zone('P1', 'graveyard', ['Scenario Robot', 'Scenario Mend'])],
        }),
      ).toEqual([]);
      expect(count('Spirit')).toBe(3);
    });
    it('ill-timed-explosion-greatest — the greater mana value of the two', () => {
      expect(
        play('Ill-Timed Explosion', {
          seats: {
            P1: {
              hand: ['Ill-Timed Explosion', 'Scenario Hulk', 'Scenario Mend'],
              battlefield: [...lands('Island', 2), ...lands('Mountain', 2), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Wall'] },
          },
          script: [cast('Ill-Timed Explosion'), P1('/Scenario Hulk/'), P1('/Scenario Mend/')],
          expect: [
            zone('P1', 'graveyard', ['Scenario Bear', 'Scenario Hulk']),
            zone('P2', 'graveyard', ['Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Wall']),
          ],
        }),
      ).toEqual([]);
    });
    it.each([
      ['Scenario Relic', true],
      ['Scenario Bear', false],
    ])('flood-of-tears-four — four nontoken permanents (%s)', (fourth, reward) => {
      expect(
        play('Flood of Tears', {
          seats: {
            P1: {
              hand: ['Flood of Tears'],
              battlefield: [
                ...lands('Island', 6),
                'Scenario Glass',
                'Scenario Glass',
                'Scenario Robot',
                ...(reward ? [fourth] : []),
              ],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Flood of Tears'), ...(reward ? [P1('/Scenario Relic/')] : [])],
          expect: [
            zone('P2', 'hand', ['Scenario Ogre']),
            zone('P1', 'battlefield', reward ? ['Scenario Relic'] : [], ['Scenario Robot']),
          ],
        }),
      ).toEqual([]);
    });
    it('faerie-slumber-party-opponents — two Faeries for each opponent who lost one', () => {
      expect(
        play('Faerie Slumber Party', {
          seats: {
            P1: {
              hand: ['Faerie Slumber Party'],
              battlefield: [...lands('Island', 6), 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Bear'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [cast('Faerie Slumber Party')],
          expect: [
            zone('P2', 'hand', ['Scenario Bear', 'Scenario Bear']),
            zone('P1', 'hand', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
      expect(count('Faerie')).toBe(4);
    });
    it('terastodon-elephants — an Elephant to each controller', () => {
      expect(
        play('Terastodon', {
          seats: {
            P1: { hand: ['Terastodon'], battlefield: lands('Forest', 8) },
            P2: { battlefield: ['Scenario Glass', 'Forest'] },
            P3: { battlefield: ['Scenario Relic'] },
          },
          script: [
            cast('Terastodon'),
            P1('/Scenario Glass/'),
            P1('/Scenario Relic/'),
            P1('/no more/'),
            P1('Yes'),
          ],
          expect: [zone('P2', 'graveyard', ['Scenario Glass'])],
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3'].map((id) => count('Elephant', id))).toEqual([0, 1, 1]);
    });
    it('hit-the-mother-lode-difference — tapped Treasures for the rest of ten', () => {
      expect(
        play('Hit the Mother Lode', {
          seats: {
            P1: {
              hand: ['Hit the Mother Lode'],
              battlefield: lands('Mountain', 7),
              libraryTop: ['Forest', 'Scenario Hulk'],
            },
          },
          script: [cast('Hit the Mother Lode'), P1('/hand/')],
          expect: [zone('P1', 'hand', ['Scenario Hulk'])],
        }),
      ).toEqual([]);
      expect(count('Treasure')).toBe(7);
      expect(
        lastRun!.engine
          .getState()
          .battlefield.filter(({ name }) => name === 'Treasure')
          .every(({ tapped }) => tapped),
      ).toBe(true);
    });
    it('malcolm-fourth-counter — the discarded card is cast at four counters', () => {
      for (const start of [2, 3])
        expect(
          play('Malcolm, Alluring Scoundrel', {
            seats: {
              P1: {
                hand: ['Scenario Relic'],
                battlefield: [{ card: 'Malcolm, Alluring Scoundrel', counters: { chorus: start } }],
                libraryTop: ['Forest'],
              },
            },
            script: [
              attack('P2'),
              P1('/Scenario Relic/'),
              ...(start === 3 ? [P1('Cast Scenario Relic')] : []),
            ],
            ...COMBAT,
            expect: [
              counters('Malcolm, Alluring Scoundrel', 'chorus', start + 1),
              zone('P1', start === 3 ? 'battlefield' : 'graveyard', ['Scenario Relic']),
            ],
          }),
        ).toEqual([]);
    });
  });

  describe('commanders and measures', () => {
    it('stinging-study-commander — cards and life for its mana value', () => {
      expect(
        play('Stinging Study', {
          commanders: { P1: ['Scenario Chief'] },
          seats: {
            P1: {
              hand: ['Stinging Study'],
              battlefield: lands('Swamp', 5),
            },
          },
          script: [cast('Stinging Study')],
          expect: [life('P1', 36)],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(4);
    });
    it('majestic-genesis-top — the greatest commander reveals that many', () => {
      expect(
        play('Majestic Genesis', {
          commanders: { P1: ['Scenario Chief'] },
          seats: {
            P1: {
              hand: ['Majestic Genesis'],
              battlefield: lands('Forest', 8),
              libraryTop: [
                'Scenario Bear',
                'Scenario Mend',
                'Plains',
                'Scenario Ogre',
                'Scenario Imp',
              ],
            },
          },
          script: [
            cast('Majestic Genesis'),
            P1('/Scenario Bear/'),
            P1('/Plains/'),
            P1('/Scenario Ogre/'),
          ],
          expect: [
            zone(
              'P1',
              'battlefield',
              ['Scenario Bear', 'Plains', 'Scenario Ogre'],
              ['Scenario Imp'],
            ),
          ],
        }),
      ).toEqual([]);
    });
    it('hydroid-krasis-half — half X, rounded down each time', () => {
      expect(
        play('Hydroid Krasis', {
          seats: {
            P1: {
              hand: ['Hydroid Krasis'],
              battlefield: [...lands('Forest', 3), ...lands('Island', 4)],
            },
          },
          script: [P1('/^Cast Hydroid Krasis.*X ?= ?5/')],
          expect: [life('P1', 42), counters('Hydroid Krasis', '+1/+1', 5)],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(2);
    });
    it.each([
      [['Scenario Zombie', 'Scenario Zombie'], ['Scenario Zombie'], 3],
      [[], ['Scenario Zombie', 'Scenario Zombie', 'Scenario Bear'], 2],
    ])('prophet-of-the-scarab-greater — the greater count', (battlefield, graveyard, drawn) => {
      expect(
        play('Prophet of the Scarab', {
          seats: {
            P1: {
              hand: ['Prophet of the Scarab'],
              battlefield: [...lands('Island', 2), ...lands('Swamp', 3), ...battlefield],
              graveyard,
            },
          },
          script: [cast('Prophet of the Scarab')],
          expect: [],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(drawn);
    });
    it('sandstone-oracle-difference — up to the opponent\u2019s hand', () => {
      expect(
        play('Sandstone Oracle', {
          seats: {
            P1: { hand: ['Sandstone Oracle', 'Scenario Bear'], battlefield: lands('Island', 7) },
            P3: { hand: ['Scenario Bear', 'Scenario Bear', 'Scenario Bear', 'Scenario Bear'] },
          },
          script: [cast('Sandstone Oracle'), P1('P3')],
          expect: [],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(4);
    });
    it('spry-and-mighty-difference — X from the two powers', () => {
      expect(
        play('Spry and Mighty', {
          seats: {
            P1: {
              hand: ['Spry and Mighty'],
              battlefield: [
                ...lands('Forest', 5),
                'Scenario Bear',
                'Scenario Wall',
                'Scenario Ogre',
              ],
            },
          },
          script: [cast('Spry and Mighty'), P1('/Scenario Bear/'), P1('/Scenario Wall/')],
          expect: [
            stats('Scenario Bear', 5, 5),
            stats('Scenario Wall', 8, 8),
            stats('Scenario Ogre', 3, 3),
            { keywords: { card: 'Scenario Bear', has: ['trample'], player: 'P1' } },
          ],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(3);
    });
    it('killing-wave-each — X life for each creature kept', () => {
      expect(
        play('Killing Wave', {
          seats: {
            P1: { hand: ['Killing Wave'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [
            P1('/^Cast Killing Wave.*X ?= ?3/'),
            P2('Sacrifice Scenario Bear'),
            P2('Pay 3 life'),
          ],
          expect: [
            life('P2', 37),
            zone('P2', 'graveyard', ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('great-unclean-one-less — a Demon for each opponent now below you', () => {
      expect(
        play('Great Unclean One', {
          seats: {
            P1: { battlefield: ['Great Unclean One'], life: 39 },
            P2: { life: 45 },
          },
          script: [attack('__no_attack__')],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          expect: [life('P2', 43), life('P3', 38)],
        }),
      ).toEqual([]);
      expect(count('Plaguebearer of Nurgle')).toBe(2);
    });
    it('beza-each-line — each line checks its own comparison', () => {
      expect(
        play('Beza, the Bounding Spring', {
          seats: {
            P1: {
              hand: ['Beza, the Bounding Spring'],
              battlefield: lands('Plains', 4),
              life: 20,
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Bear'] },
          },
          script: [cast('Beza, the Bounding Spring')],
          expect: [life('P1', 24), zone('P1', 'battlefield', ['Fish'], ['Treasure'])],
        }),
      ).toEqual([]);
      expect([count('Fish'), handSize('P1')]).toEqual([2, 0]);
    });
    it('oreskos-explorer-players — a Plains for each player with more lands', () => {
      expect(
        play('Oreskos Explorer', {
          seats: {
            P1: {
              hand: ['Oreskos Explorer'],
              battlefield: lands('Plains', 2),
              libraryTop: ['Plains', 'Plains', 'Plains'],
            },
            P2: { battlefield: lands('Forest', 3) },
            P3: { battlefield: lands('Forest', 3) },
          },
          script: [cast('Oreskos Explorer'), P1('/Plains/'), P1('/Plains/')],
          expect: [zone('P1', 'hand', ['Plains', 'Plains'])],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(2);
    });
    it.each([
      [2, 2],
      [0, 1],
    ])('tithe-lands — %i opposing lands', (theirs, found) => {
      expect(
        play('Tithe', {
          seats: {
            P1: { hand: ['Tithe'], battlefield: ['Plains'], libraryTop: ['Plains', 'Plains'] },
            P2: { battlefield: lands('Forest', theirs) },
          },
          script: [cast('Tithe', 'P2'), ...Array.from({ length: found }, () => P1('/Plains/'))],
          expect: [],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(found);
    });
  });

  describe('other permanents', () => {
    it('bonehoard-dracosaur-both — a land and a nonland card', () => {
      expect(
        play('Bonehoard Dracosaur', {
          seats: {
            P1: {
              battlefield: ['Bonehoard Dracosaur'],
              libraryTop: ['Forest', 'Scenario Bear'],
            },
          },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [
            zone('P1', 'exile', ['Forest', 'Scenario Bear']),
            zone('P1', 'battlefield', ['Dinosaur', 'Treasure']),
          ],
        }),
      ).toEqual([]);
    });
    it('bonehoard-dracosaur-lands — two lands make one Dinosaur', () => {
      expect(
        play('Bonehoard Dracosaur', {
          seats: {
            P1: { battlefield: ['Bonehoard Dracosaur'], libraryTop: ['Forest', 'Forest'] },
          },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P1', 'battlefield', ['Dinosaur'], ['Treasure'])],
        }),
      ).toEqual([]);
      expect(count('Dinosaur')).toBe(1);
    });
    it('simulacrum-synthesizer-three — mana value 3 or greater', () => {
      expect(
        play('Simulacrum Synthesizer', {
          seats: {
            P1: {
              hand: ['Scenario Relic', 'Scenario Glass'],
              battlefield: ['Simulacrum Synthesizer', ...lands('Island', 5)],
            },
          },
          script: [cast('Scenario Relic'), cast('Scenario Glass')],
          expect: [stats('Construct', 4, 4)],
        }),
      ).toEqual([]);
      expect(count('Construct')).toBe(1);
    });
    it('transpose-from-hand — a Wizard the first time only', () => {
      expect(
        play('Transpose', {
          seats: {
            P1: {
              hand: ['Transpose', 'Scenario Bear'],
              battlefield: lands('Swamp', 3),
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [cast('Transpose'), P1('/Scenario Bear/')],
          expect: [
            life('P1', 39),
            zone('P1', 'battlefield', ['Wizard']),
            zone('P1', 'exile', ['Transpose']),
          ],
        }),
      ).toEqual([]);
    });
    it('ancient-bronze-dragon-roll — that many counters on each target', () => {
      expect(
        play('Ancient Bronze Dragon', {
          seats: { P1: { battlefield: ['Ancient Bronze Dragon', 'Scenario Bear'] } },
          script: [
            attack('P2', '__no_attack__'),
            P1('/Ancient Bronze Dragon/'),
            P1('/Scenario Bear/'),
          ],
          ...COMBAT,
          expect: [life('P2', 33)],
        }),
      ).toEqual([]);
      const [dragon, bear] = ['Ancient Bronze Dragon', 'Scenario Bear'].map(
        (name) =>
          lastRun!.engine.getState().battlefield.find((perm) => perm.name === name)!.counters[
            '+1/+1'
          ],
      );
      expect(dragon).toBeGreaterThan(0);
      expect(bear).toBe(dragon);
    });
    it('cloudstone-curio-shared-type — another permanent of the same type', () => {
      expect(
        play('Cloudstone Curio', {
          seats: {
            P1: {
              hand: ['Scenario Bear'],
              battlefield: ['Cloudstone Curio', 'Forest', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [cast('Scenario Bear'), P1('/Scenario Ogre/')],
          expect: [
            zone('P1', 'hand', ['Scenario Ogre']),
            zone('P1', 'battlefield', ['Scenario Bear', 'Forest', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
      expect(
        play('Cloudstone Curio', {
          seats: {
            P1: {
              hand: ['Scenario Relic'],
              battlefield: ['Cloudstone Curio', ...lands('Forest', 3)],
            },
          },
          script: [cast('Scenario Relic')],
          expect: [zone('P1', 'battlefield', ['Cloudstone Curio', 'Scenario Relic'])],
        }),
      ).toEqual([]);
    });
    it('fandaniel-end-step — a sacrifice, or 2 life for each spell in your graveyard', () => {
      expect(
        play('Fandaniel, Telophoroi Ascian', {
          seats: {
            P1: {
              battlefield: ['Fandaniel, Telophoroi Ascian'],
              graveyard: ['Scenario Mend', 'Scenario Salve', 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [attack('__no_attack__'), P2('/Sacrifice/')],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          expect: [
            life('P2', 40),
            zone('P2', 'graveyard', ['Scenario Bear']),
            life('P3', 36),
            life('P4', 36),
          ],
        }),
      ).toEqual([]);
    });
    it('prize-pig-three — the counters come off and it untaps', () => {
      expect(
        play('Prize Pig', {
          seats: {
            P1: {
              hand: ['Scenario Salve'],
              battlefield: [{ card: 'Prize Pig', tapped: true }, 'Forest'],
            },
          },
          script: [cast('Scenario Salve')],
          expect: [
            counters('Prize Pig', 'ribbon', 0),
            { tapped: { card: 'Prize Pig', equals: false } },
          ],
        }),
      ).toEqual([]);
      expect(
        play('Prize Pig', {
          seats: {
            P1: {
              hand: ['Scenario Mend'],
              battlefield: [{ card: 'Prize Pig', tapped: true }, 'Forest'],
            },
          },
          script: [cast('Scenario Mend')],
          expect: [
            counters('Prize Pig', 'ribbon', 1),
            { tapped: { card: 'Prize Pig', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it.each([
      [['Scenario Assassin'], true],
      [[], false],
    ])('loyal-inventor-assassin — hand or the top of the library', (helpers, toHand) => {
      expect(
        play('Loyal Inventor', {
          seats: {
            P1: {
              hand: ['Loyal Inventor'],
              battlefield: [...lands('Island', 3), ...helpers],
              libraryTop: ['Forest', 'Scenario Glass'],
            },
          },
          script: [cast('Loyal Inventor'), P1('Yes'), P1('/Scenario Glass/')],
          expect: [zone('P1', toHand ? 'hand' : 'library', ['Scenario Glass'])],
        }),
      ).toEqual([]);
      if (!toHand)
        expect(
          lastRun!.engine.getState().players.find(({ id }) => id === 'P1')!.library[0]!.name,
        ).toBe('Scenario Glass');
    });
    it('shadow-throw — two cards, and its mana value from each opponent', () => {
      expect(
        play('Shadow, Mysterious Assassin', {
          seats: { P1: { battlefield: ['Shadow, Mysterious Assassin', 'Scenario Relic'] } },
          script: [attack('P2'), P1('/Scenario Relic/')],
          ...COMBAT,
          expect: [life('P2', 34), life('P3', 37), zone('P1', 'graveyard', ['Scenario Relic'])],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(2);
    });
    it('mistbreath-elder-upkeep — a counter for another creature, or itself', () => {
      expect(
        play('Mistbreath Elder', {
          seats: { P1: { battlefield: ['Mistbreath Elder', 'Scenario Bear'] } },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P1', 'hand', ['Scenario Bear']), counters('Mistbreath Elder', '+1/+1', 1)],
        }),
      ).toEqual([]);
      expect(
        play('Mistbreath Elder', {
          seats: { P1: { battlefield: ['Mistbreath Elder'] } },
          script: [P1('/Return/')],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P1', 'hand', ['Mistbreath Elder'])],
        }),
      ).toEqual([]);
    });
    it('raiyuu-alone — an untap and one more combat', () => {
      expect(
        play("Raiyuu, Storm's Edge", {
          seats: { P1: { battlefield: ["Raiyuu, Storm's Edge", 'Scenario Samurai'] } },
          script: [attack('P2', '__no_attack__'), attack('P2', '__no_attack__')],
          ...COMBAT,
          expect: [life('P2', 34)],
        }),
      ).toEqual([]);
    });
    it('tip-the-scales-toughness — the sacrificed creature\u2019s toughness', () => {
      expect(
        play('Tip the Scales', {
          seats: {
            P1: {
              hand: ['Tip the Scales'],
              battlefield: [...lands('Swamp', 3), 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Wall'] },
          },
          script: [cast('Tip the Scales')],
          expect: [
            zone('P1', 'graveyard', ['Scenario Ogre']),
            zone('P2', 'graveyard', ['Scenario Bear']),
            stats('Scenario Wall', 2, 2, 'P2'),
          ],
        }),
      ).toEqual([]);
    });
    it('modify-memory-neither — three cards when both are other players\u2019', () => {
      expect(
        play('Modify Memory', {
          seats: {
            P1: { hand: ['Modify Memory'], battlefield: lands('Island', 5) },
            P2: { battlefield: ['Scenario Bear'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Modify Memory'), P1('Target Scenario Bear')],
          expect: [
            zone('P2', 'battlefield', ['Scenario Ogre']),
            zone('P3', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(3);
      expect(
        play('Modify Memory', {
          seats: {
            P1: { hand: ['Modify Memory'], battlefield: [...lands('Island', 5), 'Scenario Bear'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Modify Memory'), P1('Target Scenario Bear')],
          expect: [zone('P1', 'battlefield', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
      expect(handSize('P1')).toBe(0);
    });
  });
});
