/**
 * Batch 70 readings:
 * - each player loses, discards or sacrifices a share of what they have, and a number you choose.
 * - cards put onto the battlefield from each player's graveyard, or from what a spell destroyed.
 * - "up to one target creature" followed by a sentence about the creature chosen.
 * - damage triggers about the creature damaged, the source's controller, or an enchanted player.
 * - forage, and instructions each opponent may follow.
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
  creature('Scenario Wolf', 'Wolf', '3'),
  creature('Scenario Rat', 'Rat', '1', 'Infect'),
  creature('Scenario Wall', 'Wall', '5', 'Defender'),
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
    'batch70.test.ts',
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

const characteristics = (id: string) => {
  const { ctx } = lastRun!.engine as unknown as {
    ctx: Parameters<typeof computeCharacteristics>[0];
  };
  return computeCharacteristics(
    ctx,
    ctx.state.battlefield.find((each) => each.id === id)!,
  );
};

describe('batch 70', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, each player loses a quarter of their life, then discards a quarter of the cards in their hand. Round up each time.',
      'When this creature enters, tap up to two target creatures. You gain life equal to that creature\u2019s power.',
      'Whenever this creature deals combat damage to a creature, destroy that creature. Put a +1/+1 counter on it.',
      'Whenever a source deals damage to a creature you control, that source\u2019s controller sacrifices that many permanents of their choice.',
      'Whenever this creature deals combat damage to a player, return up to that many target frobs that player controls to their owner\u2019s hand.',
      'When this creature enters, you may forage. If you don\u2019t, sacrifice it.',
      'When this creature enters, you may sacrifice another creature. If you do, you gain X life and draw X cards, where X is that creature\u2019s toughness.',
      'When this creature enters, return a creature card put into a graveyard this way to your hand.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('shares of what each player has', () => {
    it('pox-thirds — life, hand, creatures, then lands, rounded up', () => {
      expect(
        play('Pox', {
          seats: {
            P1: { hand: ['Pox'], battlefield: lands('Swamp', 3) },
            P2: {
              life: 20,
              hand: ['Island', 'Plains', 'Forest', 'Mountain'],
              battlefield: [
                'Scenario Bear',
                'Scenario Ogre',
                'Scenario Imp',
                'Scenario Elf',
                'Island',
              ],
            },
          },
          script: [
            cast('Pox'),
            P2('/Island/'),
            P2('/Plains/'),
            P2('/Scenario Bear/'),
            P2('/Scenario Imp/'),
            P1('/Swamp/'),
          ],
          expect: [
            life('P1', 26),
            life('P2', 13),
            zone('P2', 'hand', ['Forest', 'Mountain'], ['Island', 'Plains']),
            zone(
              'P2',
              'battlefield',
              ['Scenario Ogre', 'Scenario Elf'],
              ['Island', 'Scenario Bear', 'Scenario Imp'],
            ),
          ],
        }),
      ).toEqual([]);
      expect(count('Swamp')).toBe(2);
    });
    it('fraying-omnipotence-halves — half of three creatures is two, rounded up', () => {
      expect(
        play('Fraying Omnipotence', {
          seats: {
            P1: { hand: ['Fraying Omnipotence'], battlefield: lands('Swamp', 5) },
            P2: {
              life: 21,
              battlefield: ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp', 'Island'],
            },
          },
          script: [cast('Fraying Omnipotence'), P2('/Scenario Bear/'), P2('/Scenario Imp/')],
          expect: [
            life('P2', 10),
            zone(
              'P2',
              'battlefield',
              ['Scenario Ogre', 'Island'],
              ['Scenario Bear', 'Scenario Imp'],
            ),
          ],
        }),
      ).toEqual([]);
    });
    it('pox-plague-rounds-down — any permanents, and one card in hand is kept', () => {
      expect(
        play('Pox Plague', {
          seats: {
            P1: { hand: ['Pox Plague'], battlefield: lands('Swamp', 5) },
            P2: {
              life: 21,
              hand: ['Plains'],
              battlefield: ['Scenario Bear', 'Scenario Ogre', 'Island'],
            },
          },
          script: [cast('Pox Plague'), P1('/Swamp/'), P1('/Swamp/'), P2('/Island/')],
          expect: [
            life('P2', 11),
            zone('P2', 'hand', ['Plains']),
            zone('P2', 'battlefield', ['Scenario Bear', 'Scenario Ogre'], ['Island']),
          ],
        }),
      ).toEqual([]);
      expect(count('Swamp')).toBe(3);
    });
    it('by-invitation-only-number — each player sacrifices the number you choose', () => {
      expect(
        play('By Invitation Only', {
          seats: {
            P1: {
              hand: ['By Invitation Only'],
              battlefield: [...lands('Plains', 5), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Imp', 'Scenario Elf'] },
          },
          script: [
            cast('By Invitation Only'),
            P1('Each player sacrifices 2 creatures'),
            P2('/Scenario Ogre/'),
            P2('/Scenario Imp/'),
          ],
          expect: [
            zone('P1', 'graveyard', ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Elf'], ['Scenario Ogre', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('awaken-the-erstwhile-counts — each player gets a Zombie for each card they discarded', () => {
      expect(
        play('Awaken the Erstwhile', {
          seats: {
            P1: { hand: ['Awaken the Erstwhile', 'Island'], battlefield: lands('Swamp', 6) },
            P2: { hand: ['Plains', 'Plains', 'Plains'] },
          },
          script: [cast('Awaken the Erstwhile')],
          expect: [zone('P1', 'graveyard', ['Island']), zone('P2', 'hand', [], ['Plains'])],
        }),
      ).toEqual([]);
      expect([count('Zombie'), count('Zombie', 'P2'), count('Zombie', 'P3')]).toEqual([1, 3, 0]);
    });
    it('phyresis-outbreak-poison — each creature shrinks by its own controller’s poison', () => {
      expect(
        play('Phyresis Outbreak', {
          seats: {
            P1: {
              hand: ['Phyresis Outbreak', 'Scenario Venom'],
              battlefield: [...lands('Swamp', 4), 'Scenario Rat'],
            },
            P2: { battlefield: ['Scenario Wall', 'Scenario Ogre'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [cast('Scenario Venom', 'P2'), cast('Phyresis Outbreak')],
          expect: [
            stats('Scenario Wall', 3, 3, 'P2'),
            stats('Scenario Ogre', 1, 1, 'P2'),
            stats('Scenario Imp', 1, 1, 'P3'),
            stats('Scenario Rat', 1, 1),
          ],
        }),
      ).toEqual([]);
    });
    it('terisiare-tokens-count — the Powerstones it just made count as artifacts', () => {
      expect(
        play("Terisiare's Devastation", {
          seats: {
            P1: { hand: ["Terisiare's Devastation"], battlefield: lands('Swamp', 6) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [P1("/^Cast Terisiare's Devastation.*X ?= ?2/")],
          expect: [
            life('P1', 38),
            zone('P2', 'graveyard', ['Scenario Bear']),
            stats('Scenario Ogre', 1, 1, 'P2'),
          ],
        }),
      ).toEqual([]);
      expect(count('Powerstone')).toBe(2);
    });
  });

  describe('cards from graveyards', () => {
    it('ghouls-night-out-each — one card from each graveyard, as black Zombies with decayed', () => {
      expect(
        play("Ghouls' Night Out", {
          seats: {
            P1: {
              hand: ["Ghouls' Night Out"],
              battlefield: lands('Swamp', 5),
              graveyard: ['Scenario Bear', 'Scenario Ogre'],
            },
            P2: { graveyard: ['Scenario Angel', 'Island'] },
          },
          script: [cast("Ghouls' Night Out"), P1('/Scenario Ogre/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre', 'Scenario Angel'], ['Scenario Bear']),
            { keywords: { card: 'Scenario Angel', player: 'P1', has: ['decayed', 'flying'] } },
          ],
        }),
      ).toEqual([]);
      const angel = lastRun!.engine
        .getState()
        .battlefield.find(({ name }) => name === 'Scenario Angel')!;
      expect(characteristics(angel.id).colors).toEqual(expect.arrayContaining(['W', 'B']));
      expect(characteristics(angel.id).subtypes).toEqual(
        expect.arrayContaining(['Angel', 'Zombie']),
      );
    });
    it('dredge-the-mire-owner-chooses — each opponent picks, and yours stays', () => {
      expect(
        play('Dredge the Mire', {
          seats: {
            P1: {
              hand: ['Dredge the Mire'],
              battlefield: lands('Swamp', 4),
              graveyard: ['Scenario Dragon'],
            },
            P2: { graveyard: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [cast('Dredge the Mire'), P2('/Scenario Bear/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre', 'Scenario Dragon']),
            zone('P1', 'graveyard', ['Scenario Dragon']),
          ],
        }),
      ).toEqual([]);
    });
    it('breach-the-multiverse-phyrexians — the milled cards can be chosen', () => {
      expect(
        play('Breach the Multiverse', {
          seats: {
            P1: {
              hand: ['Breach the Multiverse'],
              battlefield: [...lands('Swamp', 7), 'Scenario Elf'],
              libraryTop: ['Scenario Bear'],
            },
            P2: { libraryTop: ['Scenario Ogre'] },
          },
          script: [cast('Breach the Multiverse')],
          expect: [zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre'])],
        }),
      ).toEqual([]);
      const elf = lastRun!.engine
        .getState()
        .battlefield.find(({ name }) => name === 'Scenario Elf')!;
      expect(characteristics(elf.id).subtypes).toEqual(
        expect.arrayContaining(['Elf', 'Phyrexian']),
      );
    });
    it('extract-from-darkness-any — one card from any graveyard', () => {
      expect(
        play('Extract from Darkness', {
          seats: {
            P1: {
              hand: ['Extract from Darkness'],
              battlefield: [...lands('Swamp', 3), 'Island', 'Island'],
              libraryTop: ['Scenario Bear', 'Island'],
            },
            P2: { libraryTop: ['Scenario Ogre', 'Island'] },
          },
          script: [cast('Extract from Darkness'), P1('/Scenario Ogre/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('necromantic-selection-destroyed — only a creature destroyed this way', () => {
      expect(
        play('Necromantic Selection', {
          seats: {
            P1: {
              hand: ['Necromantic Selection'],
              battlefield: [...lands('Swamp', 7), 'Scenario Bear'],
              graveyard: ['Scenario Dragon'],
            },
            P2: { battlefield: ['Scenario Angel'] },
          },
          script: [cast('Necromantic Selection'), P1('/Scenario Angel/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Angel'], ['Scenario Dragon', 'Scenario Bear']),
            zone('P1', 'exile', ['Necromantic Selection']),
          ],
        }),
      ).toEqual([]);
    });
    it('zero-point-ballad-6 — six or more returns one', () => {
      expect(
        play('Zero Point Ballad', {
          seats: {
            P1: { hand: ['Zero Point Ballad'], battlefield: lands('Swamp', 7) },
            P2: { battlefield: ['Scenario Angel'] },
          },
          script: [P1('/^Cast Zero Point Ballad.*X ?= ?6/')],
          expect: [life('P1', 34), zone('P1', 'battlefield', ['Scenario Angel'])],
        }),
      ).toEqual([]);
    });
    it('zero-point-ballad-5 — five returns nothing', () => {
      expect(
        play('Zero Point Ballad', {
          seats: {
            P1: { hand: ['Zero Point Ballad'], battlefield: lands('Swamp', 6) },
            P2: { battlefield: ['Scenario Angel'] },
          },
          script: [P1('/^Cast Zero Point Ballad.*X ?= ?5/')],
          expect: [life('P1', 35), zone('P2', 'graveyard', ['Scenario Angel'])],
        }),
      ).toEqual([]);
    });
    it('black-suns-twilight-five — returns a creature card within X, tapped', () => {
      expect(
        play("Black Sun's Twilight", {
          seats: {
            P1: {
              hand: ["Black Sun's Twilight"],
              battlefield: lands('Swamp', 6),
              graveyard: ['Scenario Bear', 'Scenario Colossus'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [P1("/^Cast Black Sun's Twilight.*X ?= ?5/"), P1('Target Scenario Ogre')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Ogre']),
            zone('P1', 'graveyard', ['Scenario Colossus']),
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('rise-of-the-witch-king-another — not the creature just sacrificed', () => {
      expect(
        play('Rise of the Witch-king', {
          seats: {
            P1: {
              hand: ['Rise of the Witch-king'],
              battlefield: [...lands('Swamp', 2), 'Forest', 'Forest', 'Scenario Elf'],
              graveyard: ['Scenario Relic', 'Scenario Study'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Rise of the Witch-king'), P1('/Scenario Relic/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Relic']),
            zone('P1', 'graveyard', ['Scenario Elf', 'Scenario Study']),
            zone('P2', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('rise-of-the-witch-king-none — you sacrificed nothing', () => {
      expect(
        play('Rise of the Witch-king', {
          seats: {
            P1: {
              hand: ['Rise of the Witch-king'],
              battlefield: [...lands('Swamp', 2), 'Forest', 'Forest'],
              graveyard: ['Scenario Relic'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Rise of the Witch-king')],
          expect: [
            zone('P1', 'graveyard', ['Scenario Relic']),
            zone('P2', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('deadly-brew-hand — a permanent card back to hand', () => {
      expect(
        play('Deadly Brew', {
          seats: {
            P1: {
              hand: ['Deadly Brew'],
              battlefield: ['Swamp', 'Forest', 'Scenario Elf'],
              graveyard: ['Island'],
            },
          },
          script: [cast('Deadly Brew'), P1('/Island/')],
          expect: [zone('P1', 'hand', ['Island']), zone('P1', 'graveyard', ['Scenario Elf'])],
        }),
      ).toEqual([]);
    });
    it('skullwinder-opponent-returns — the opponent you choose picks their own card', () => {
      expect(
        play('Skullwinder', {
          seats: {
            P1: {
              hand: ['Skullwinder'],
              battlefield: lands('Forest', 3),
              graveyard: ['Scenario Bear'],
            },
            P2: { graveyard: ['Scenario Ogre', 'Scenario Imp'] },
          },
          script: [cast('Skullwinder'), P1('P2'), P2('/Scenario Imp/')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P2', 'hand', ['Scenario Imp'], ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('corpse-cur-infect — only a creature card with infect', () => {
      expect(
        play('Corpse Cur', {
          seats: {
            P1: {
              hand: ['Corpse Cur'],
              battlefield: lands('Swamp', 4),
              graveyard: ['Scenario Bear', 'Scenario Rat'],
            },
          },
          script: [cast('Corpse Cur'), P1('/^(Yes|Use|Return)/')],
          expect: [zone('P1', 'hand', ['Scenario Rat'], ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
  });

  describe('about the one target chosen', () => {
    it('brightmare-life — life equal to the tapped creature’s power', () => {
      expect(
        play('Brightmare', {
          seats: {
            P1: { hand: ['Brightmare'], battlefield: lands('Plains', 3) },
            P2: { battlefield: ['Scenario Dragon'] },
          },
          script: [cast('Brightmare'), P1('Target Scenario Dragon')],
          expect: [
            life('P1', 44),
            { tapped: { card: 'Scenario Dragon', player: 'P2', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('brightmare-none — no target, no life', () => {
      expect(
        play('Brightmare', {
          seats: {
            P1: { hand: ['Brightmare'], battlefield: lands('Plains', 3) },
            P2: { battlefield: ['Scenario Dragon'] },
          },
          script: [cast('Brightmare'), P1('Choose no more targets')],
          expect: [
            life('P1', 40),
            { tapped: { card: 'Scenario Dragon', player: 'P2', equals: false } },
          ],
        }),
      ).toEqual([]);
    });
    it('dreamdew-entrancer-yours — two cards for your own creature', () => {
      expect(
        play('Dreamdew Entrancer', {
          seats: {
            P1: {
              hand: ['Dreamdew Entrancer'],
              battlefield: ['Forest', 'Forest', 'Island', 'Island', 'Scenario Bear'],
              libraryTop: ['Plains', 'Swamp'],
            },
          },
          script: [cast('Dreamdew Entrancer'), P1('Target Scenario Bear')],
          expect: [
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 3, player: 'P1' } },
            zone('P1', 'hand', ['Plains', 'Swamp']),
          ],
        }),
      ).toEqual([]);
    });
    it('dreamdew-entrancer-theirs — no cards for an opponent’s', () => {
      expect(
        play('Dreamdew Entrancer', {
          seats: {
            P1: {
              hand: ['Dreamdew Entrancer'],
              battlefield: ['Forest', 'Forest', 'Island', 'Island'],
              libraryTop: ['Plains', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Dreamdew Entrancer'), P1('Target Scenario Bear')],
          expect: [
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 3, player: 'P2' } },
            zone('P1', 'hand', [], ['Plains', 'Swamp']),
          ],
        }),
      ).toEqual([]);
    });
    it('sunpearl-kirin-token — a returned token draws, a card does not', () => {
      expect(
        play('Sunpearl Kirin', {
          seats: {
            P1: {
              hand: ['Sunpearl Kirin', 'Scenario Snack'],
              battlefield: lands('Plains', 3),
              libraryTop: ['Island'],
            },
          },
          script: [
            cast('Scenario Snack'),
            P1('Pass priority'),
            cast('Sunpearl Kirin'),
            P1('Target Food'),
          ],
          expect: [zone('P1', 'hand', ['Island']), zone('P1', 'battlefield', [], ['Food'])],
        }),
      ).toEqual([]);
      expect(
        play('Sunpearl Kirin', {
          seats: {
            P1: {
              hand: ['Sunpearl Kirin'],
              battlefield: [...lands('Plains', 2), 'Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Sunpearl Kirin'), P1('Target Scenario Bear')],
          expect: [zone('P1', 'hand', ['Scenario Bear'], ['Island'])],
        }),
      ).toEqual([]);
    });
    it('eagle-of-deliverance-small — power 2 draws', () => {
      expect(
        play('Eagle of Deliverance', {
          seats: {
            P1: {
              hand: ['Eagle of Deliverance'],
              battlefield: [...lands('Plains', 6), 'Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Eagle of Deliverance')],
          expect: [
            {
              counters: {
                card: 'Scenario Bear',
                counter: 'indestructible',
                equals: 1,
                player: 'P1',
              },
            },
            zone('P1', 'hand', ['Island']),
          ],
        }),
      ).toEqual([]);
    });
    it('eagle-of-deliverance-big — power 3 does not', () => {
      expect(
        play('Eagle of Deliverance', {
          seats: {
            P1: {
              hand: ['Eagle of Deliverance'],
              battlefield: [...lands('Plains', 6), 'Scenario Ogre'],
              libraryTop: ['Island'],
            },
          },
          script: [cast('Eagle of Deliverance')],
          expect: [
            {
              counters: {
                card: 'Scenario Ogre',
                counter: 'indestructible',
                equals: 1,
                player: 'P1',
              },
            },
            zone('P1', 'hand', [], ['Island']),
          ],
        }),
      ).toEqual([]);
    });
    it('glamer-gifter-shape — a 4/4 of every creature type', () => {
      expect(
        play('Glamer Gifter', {
          seats: {
            P1: { hand: ['Glamer Gifter'], battlefield: [...lands('Island', 2), 'Scenario Elf'] },
          },
          script: [cast('Glamer Gifter'), P1('Target Scenario Elf')],
          expect: [stats('Scenario Elf', 4, 4)],
        }),
      ).toEqual([]);
      const elf = lastRun!.engine
        .getState()
        .battlefield.find(({ name }) => name === 'Scenario Elf')!;
      expect(characteristics(elf.id).subtypes).toEqual(
        expect.arrayContaining(['Dragon', 'Goblin']),
      );
    });
    it('hunters-bow-bite — attached, then the creature deals its power', () => {
      expect(
        play("Hunter's Bow", {
          seats: {
            P1: { hand: ["Hunter's Bow"], battlefield: [...lands('Forest', 2), 'Scenario Ogre'] },
            P2: { battlefield: ['Scenario Wall', 'Scenario Bear'] },
          },
          script: [cast("Hunter's Bow"), P1('Target Scenario Bear')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear']),
            { keywords: { card: 'Scenario Ogre', player: 'P1', has: ['reach'] } },
          ],
        }),
      ).toEqual([]);
    });
    it('phantom-blade-both — attached to one, destroys another', () => {
      expect(
        play('Phantom Blade', {
          seats: {
            P1: { hand: ['Phantom Blade'], battlefield: [...lands('Swamp', 5), 'Scenario Ogre'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Phantom Blade'), P1('Target Scenario Ogre'), P1('Target Scenario Bear')],
          expect: [stats('Scenario Ogre', 4, 4), zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('cartouche-of-strength-fights — the enchanted creature fights', () => {
      expect(
        play('Cartouche of Strength', {
          seats: {
            P1: {
              hand: ['Cartouche of Strength'],
              battlefield: [...lands('Forest', 3), 'Scenario Ogre'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Cartouche of Strength', 'Scenario Ogre'), P1('/^(Yes|Use)/')],
          expect: [stats('Scenario Ogre', 4, 4), zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('dark-salvation-counts — Zombies that player already had count too', () => {
      expect(
        play('Dark Salvation', {
          seats: {
            P1: {
              hand: ['Dark Salvation'],
              battlefield: [...lands('Swamp', 3), 'Scenario Zombie'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [P1('/^Cast Dark Salvation.*X ?= ?1/', ['P1']), P1('Target Scenario Ogre')],
          expect: [stats('Scenario Ogre', 1, 1, 'P2')],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(1);
    });
    it('moonlight-hunt-wolves — only Wolves and Werewolves deal damage', () => {
      expect(
        play('Moonlight Hunt', {
          seats: {
            P1: {
              hand: ['Moonlight Hunt'],
              battlefield: [...lands('Forest', 2), 'Scenario Wolf', 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Dragon', 'Scenario Ogre'] },
          },
          script: [cast('Moonlight Hunt', 'Scenario Ogre')],
          expect: [zone('P2', 'graveyard', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
      expect(
        play('Moonlight Hunt', {
          seats: {
            P1: {
              hand: ['Moonlight Hunt'],
              battlefield: [...lands('Forest', 2), 'Scenario Wolf', 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Dragon'] },
          },
          script: [cast('Moonlight Hunt', 'Scenario Dragon')],
          expect: [zone('P2', 'battlefield', ['Scenario Dragon'])],
        }),
      ).toEqual([]);
    });
    it('nibelheim-aflame-others — every other creature, from hand and from the graveyard', () => {
      expect(
        play('Nibelheim Aflame', {
          seats: {
            P1: {
              hand: ['Nibelheim Aflame', 'Island'],
              battlefield: [...lands('Mountain', 4), 'Scenario Ogre', 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Imp', 'Scenario Dragon'] },
          },
          script: [cast('Nibelheim Aflame', 'Scenario Ogre')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Dragon'], ['Scenario Imp']),
            zone('P1', 'hand', ['Island']),
          ],
        }),
      ).toEqual([]);
      expect(
        play('Nibelheim Aflame', {
          seats: {
            P1: {
              graveyard: ['Nibelheim Aflame'],
              hand: ['Island'],
              battlefield: [...lands('Mountain', 7), 'Scenario Ogre'],
              libraryTop: ['Plains', 'Swamp', 'Forest', 'Mountain'],
            },
          },
          script: [P1('/Nibelheim Aflame/', ['Scenario Ogre'])],
          expect: [
            zone('P1', 'graveyard', ['Island']),
            zone('P1', 'hand', ['Plains', 'Swamp', 'Forest', 'Mountain']),
            zone('P1', 'exile', ['Nibelheim Aflame']),
          ],
        }),
      ).toEqual([]);
    });
    it('self-destruct-both — its power to the other target and to itself', () => {
      expect(
        play('Self-Destruct', {
          seats: {
            P1: {
              hand: ['Self-Destruct'],
              battlefield: [...lands('Mountain', 2), 'Scenario Ogre'],
            },
          },
          script: [cast('Self-Destruct', 'Scenario Ogre', 'P2')],
          expect: [life('P2', 37), zone('P1', 'graveyard', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
  });

  describe('damage triggers', () => {
    it('reaper-of-sheoldred-poison — the source’s controller, combat or not', () => {
      expect(
        play('Reaper of Sheoldred', {
          seats: {
            P1: { hand: ['Scenario Bolt'], battlefield: ['Mountain', 'Reaper of Sheoldred'] },
          },
          script: [cast('Scenario Bolt', 'Reaper of Sheoldred')],
          expect: [{ poison: { player: 'P1', equals: 1 } }],
        }),
      ).toEqual([]);
      expect(
        play('Reaper of Sheoldred', {
          seats: {
            P1: { battlefield: ['Reaper of Sheoldred'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Elf'] },
          },
          turn: { player: 'P2' },
          script: [
            P2('Declare attackers', ['P1', 'P1']),
            P1('Declare blockers', ['Scenario Bear']),
          ],
          ...COMBAT,
          expect: [{ poison: { player: 'P2', equals: 1 } }],
        }),
      ).toEqual([]);
    });
    it('phyrexian-obliterator-sacrifices — that many permanents', () => {
      expect(
        play('Phyrexian Obliterator', {
          seats: {
            P1: { battlefield: ['Phyrexian Obliterator'] },
            P2: {
              hand: ['Scenario Bolt'],
              battlefield: ['Mountain', 'Island', 'Plains', 'Scenario Bear', 'Swamp'],
            },
          },
          turn: { player: 'P2' },
          script: [
            { ...cast('Scenario Bolt', 'Phyrexian Obliterator'), player: 'P2' },
            P2('/Mountain/'),
            P2('/Island/'),
            P2('/Plains/'),
          ],
          expect: [
            zone('P2', 'battlefield', ['Scenario Bear', 'Swamp'], ['Mountain', 'Island', 'Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('toxin-sliver-destroys — the creature a Sliver damaged', () => {
      expect(
        play('Toxin Sliver', {
          seats: {
            P1: { battlefield: ['Toxin Sliver', 'Scenario Sliver'] },
            P2: { battlefield: ['Scenario Wall'] },
          },
          script: [attack('__no_attack__', 'P2'), P2('Declare blockers', ['Scenario Sliver'])],
          ...COMBAT,
          expect: [zone('P2', 'graveyard', ['Scenario Wall'])],
        }),
      ).toEqual([]);
    });
    it('ohran-viper-end-of-combat — the creature it damaged is destroyed later', () => {
      expect(
        play('Ohran Viper', {
          seats: { P1: { battlefield: ['Ohran Viper'] }, P2: { battlefield: ['Scenario Wall'] } },
          script: [attack('P2'), P2('Declare blockers', ['Ohran Viper'])],
          ...COMBAT,
          expect: [
            zone('P2', 'graveyard', ['Scenario Wall']),
            zone('P1', 'graveyard', ['Ohran Viper']),
          ],
        }),
      ).toEqual([]);
    });
    it('creepy-doll-coin — the flip decides whether the creature dies', () => {
      expect(
        play('Creepy Doll', {
          seats: { P1: { battlefield: ['Creepy Doll'] }, P2: { battlefield: ['Scenario Wall'] } },
          script: [attack('P2'), P2('Declare blockers', ['Creepy Doll'])],
          ...COMBAT,
          expect: [zone('P1', 'battlefield', ['Creepy Doll'])],
        }),
      ).toEqual([]);
      const { battlefield, eventLog } = lastRun!.engine.getState();
      const flip = eventLog.find(({ type }) => type === 'coinFlip')!;
      const survived = battlefield.some(({ name }) => name === 'Scenario Wall');
      expect(flip.payload['won']).toBe(!survived);
    });
    it('curse-of-stalked-prey-player — only damage to the enchanted player', () => {
      expect(
        play('Curse of Stalked Prey', {
          seats: {
            P1: {
              hand: ['Curse of Stalked Prey'],
              battlefield: [...lands('Mountain', 2), 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Curse of Stalked Prey', 'P2'), attack('P2', 'P3')],
          ...COMBAT,
          expect: [stats('Scenario Bear', 3, 3), stats('Scenario Ogre', 3, 3)],
        }),
      ).toEqual([]);
    });
    it('venerable-warsinger-x — mana value up to the damage dealt', () => {
      expect(
        play('Venerable Warsinger', {
          seats: {
            P1: {
              battlefield: ['Venerable Warsinger'],
              graveyard: ['Scenario Angel', 'Scenario Colossus'],
            },
          },
          script: [attack('P2'), P1('/^(Yes|Use)/')],
          ...COMBAT,
          expect: [
            zone('P1', 'battlefield', ['Scenario Angel']),
            zone('P1', 'graveyard', ['Scenario Colossus']),
          ],
        }),
      ).toEqual([]);
    });
    it('scion-of-darkness-their-graveyard — only the damaged player’s', () => {
      expect(
        play('Scion of Darkness', {
          seats: {
            P1: { battlefield: ['Scion of Darkness'], graveyard: ['Scenario Ogre'] },
            P2: { graveyard: ['Scenario Bear'] },
            P3: { graveyard: ['Scenario Dragon'] },
          },
          script: [attack('P2'), P1('/^(Yes|Use)/')],
          ...COMBAT,
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre', 'Scenario Dragon']),
          ],
        }),
      ).toEqual([]);
    });
    it('cephalid-constable-that-many — as many as the damage', () => {
      expect(
        play('Cephalid Constable', {
          seats: {
            P1: { battlefield: [{ card: 'Cephalid Constable', counters: { '+1/+1': 1 } }] },
            P2: { battlefield: ['Scenario Bear', 'Island', 'Scenario Ogre'] },
          },
          script: [
            attack('P2'),
            P2('Declare blockers', ['__no_block__', '__no_block__']),
            P1('Target Scenario Bear'),
            P1('Target Island'),
          ],
          ...COMBAT,
          expect: [zone('P2', 'hand', ['Scenario Bear', 'Island'], ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('ferropede-removes — one counter of a kind you pick', () => {
      expect(
        play('Ferropede', {
          seats: {
            P1: { battlefield: ['Ferropede'] },
            P2: { battlefield: [{ card: 'Scenario Bear', counters: { '+1/+1': 2, stun: 1 } }] },
          },
          script: [
            attack('P2'),
            P1('/^Targets for/', ['Scenario Bear']),
            P1('/^(Yes|Use)/'),
            P1('/\\+1\\/\\+1/'),
          ],
          ...COMBAT,
          expect: [
            { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 1, player: 'P2' } },
            { counters: { card: 'Scenario Bear', counter: 'stun', equals: 1, player: 'P2' } },
          ],
        }),
      ).toEqual([]);
    });
    it('whispering-specter-poison — a card for each poison counter', () => {
      expect(
        play('Whispering Specter', {
          seats: {
            P1: { battlefield: ['Whispering Specter'] },
            P2: { hand: ['Island', 'Plains', 'Swamp'] },
          },
          script: [attack('P2'), P1('/^(Yes|Use|Sacrifice)/'), P2('/Island/')],
          ...COMBAT,
          expect: [
            zone('P2', 'hand', ['Swamp', 'Plains'], ['Island']),
            zone('P1', 'graveyard', ['Whispering Specter']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('forage and other players', () => {
    it('treetop-sentries-forage — three cards exiled, or a Food', () => {
      expect(
        play('Treetop Sentries', {
          seats: {
            P1: {
              hand: ['Treetop Sentries'],
              battlefield: lands('Forest', 4),
              graveyard: ['Island', 'Plains', 'Swamp'],
              libraryTop: ['Mountain'],
            },
          },
          script: [cast('Treetop Sentries'), P1('/^(Yes|Use)/')],
          expect: [
            zone('P1', 'exile', ['Island', 'Plains', 'Swamp']),
            zone('P1', 'hand', ['Mountain']),
          ],
        }),
      ).toEqual([]);
      expect(
        play('Treetop Sentries', {
          seats: {
            P1: {
              hand: ['Scenario Snack', 'Treetop Sentries'],
              battlefield: lands('Forest', 5),
              libraryTop: ['Mountain'],
            },
          },
          script: [cast('Scenario Snack'), cast('Treetop Sentries'), P1('/^(Yes|Use)/')],
          expect: [zone('P1', 'battlefield', [], ['Food']), zone('P1', 'hand', ['Mountain'])],
        }),
      ).toEqual([]);
    });
    it('treetop-sentries-cannot — two cards are not enough', () => {
      expect(
        play('Treetop Sentries', {
          seats: {
            P1: {
              hand: ['Treetop Sentries'],
              battlefield: lands('Forest', 4),
              graveyard: ['Island', 'Plains'],
              libraryTop: ['Mountain'],
            },
          },
          script: [cast('Treetop Sentries'), P1('/^(Yes|Use)/')],
          expect: [
            zone('P1', 'graveyard', ['Island', 'Plains']),
            zone('P1', 'hand', [], ['Mountain']),
          ],
        }),
      ).toEqual([]);
    });
    it('curious-forager-when — the target is chosen after foraging', () => {
      expect(
        play('Curious Forager', {
          seats: {
            P1: {
              hand: ['Curious Forager'],
              battlefield: lands('Forest', 3),
              graveyard: ['Island', 'Plains', 'Swamp', 'Scenario Bear'],
            },
          },
          script: [
            cast('Curious Forager'),
            P1('/^(Yes|Use)/'),
            P1('/Island/'),
            P1('/Plains/'),
            P1('/Swamp/'),
          ],
          expect: [
            zone('P1', 'exile', ['Island', 'Plains', 'Swamp']),
            zone('P1', 'hand', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('myr-custodian-scry — each opponent may scry', () => {
      expect(
        play('Myr Custodian', {
          seats: {
            P1: { hand: ['Myr Custodian'], battlefield: lands('Island', 3) },
            P2: { libraryTop: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [
            cast('Myr Custodian'),
            P1('/^Keep/'),
            P1('/^Keep/'),
            P1('/^Keep/'),
            P2('Accept'),
            P3('Decline'),
            P4('Decline'),
            P2('Put Scenario Bear on the bottom'),
          ],
          expect: [zone('P1', 'battlefield', ['Myr Custodian'])],
        }),
      ).toEqual([]);
      expect(player('P2').library[0]!.name).toBe('Scenario Ogre');
    });
    it('noble-benefactor-each — each player may search', () => {
      expect(
        play('Noble Benefactor', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Swamp', 'Noble Benefactor'],
              libraryTop: ['Scenario Ogre'],
            },
            P2: { libraryTop: ['Scenario Bear'] },
          },
          script: [
            cast('Scenario Doom', 'Noble Benefactor'),
            P1('Search your library'),
            P2('Do not search'),
            P3('Do not search'),
            P4('Do not search'),
            P1('/Scenario Ogre/'),
          ],
          expect: [zone('P1', 'hand', ['Scenario Ogre']), zone('P2', 'library', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('boldwyr-heavyweights-opponents — only opponents search', () => {
      expect(
        play('Boldwyr Heavyweights', {
          seats: {
            P1: {
              hand: ['Boldwyr Heavyweights'],
              battlefield: lands('Mountain', 4),
              libraryTop: ['Scenario Ogre'],
            },
            P2: { libraryTop: ['Scenario Bear'] },
          },
          script: [
            cast('Boldwyr Heavyweights'),
            P2('Search your library'),
            P3('Do not search'),
            P4('Do not search'),
            P2('/Scenario Bear/'),
          ],
          expect: [
            zone('P2', 'battlefield', ['Scenario Bear']),
            zone('P1', 'battlefield', ['Boldwyr Heavyweights'], ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('wheel-and-deal-chosen — only the chosen opponents, then you draw', () => {
      expect(
        play('Wheel and Deal', {
          seats: {
            P1: {
              hand: ['Wheel and Deal'],
              battlefield: lands('Island', 4),
              libraryTop: ['Plains'],
            },
            P2: { hand: ['Scenario Bear'] },
            P3: { hand: ['Scenario Ogre'] },
          },
          script: [cast('Wheel and Deal'), P1('Target P2'), P1('Choose no more targets')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear']),
            zone('P3', 'hand', ['Scenario Ogre']),
            zone('P1', 'hand', ['Plains']),
          ],
        }),
      ).toEqual([]);
      expect(player('P2').hand).toHaveLength(7);
    });
    it('paradoxical-outcome-yours — a card for each returned to your hand', () => {
      expect(
        play('Paradoxical Outcome', {
          seats: {
            P1: {
              hand: ['Paradoxical Outcome'],
              battlefield: [...lands('Island', 4), 'Scenario Bear', 'Scenario Relic'],
              libraryTop: ['Plains', 'Swamp', 'Forest'],
            },
          },
          script: [
            cast('Paradoxical Outcome'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Relic'),
          ],
          expect: [
            zone('P1', 'hand', ['Scenario Bear', 'Scenario Relic', 'Plains', 'Swamp'], ['Forest']),
          ],
        }),
      ).toEqual([]);
    });
    it('leadership-vacuum-commanders — commanders only', () => {
      expect(
        play('Leadership Vacuum', {
          commanders: { P2: ['Scenario Hero'] },
          seats: {
            P1: {
              hand: ['Leadership Vacuum'],
              battlefield: lands('Island', 3),
              libraryTop: ['Plains'],
            },
            P2: { battlefield: ['Scenario Hero', 'Scenario Bear'] },
          },
          script: [cast('Leadership Vacuum', 'P2')],
          expect: [
            zone('P2', 'battlefield', ['Scenario Bear'], ['Scenario Hero']),
            zone('P1', 'hand', ['Plains']),
          ],
        }),
      ).toEqual([]);
      expect(player('P2').commandZone.map(({ name }) => name)).toEqual(['Scenario Hero']);
    });
    it('disciple-of-freyalise-power — life and cards equal to its power', () => {
      expect(
        play('Disciple of Freyalise // Garden of Freyalise', {
          seats: {
            P1: {
              hand: ['Disciple of Freyalise // Garden of Freyalise'],
              battlefield: [...lands('Forest', 6), 'Scenario Ogre'],
              libraryTop: ['Plains', 'Swamp', 'Island', 'Mountain'],
            },
          },
          script: [cast('Disciple of Freyalise'), P1('/^(Yes|Use)/')],
          expect: [life('P1', 43), zone('P1', 'hand', ['Plains', 'Swamp', 'Island'], ['Mountain'])],
        }),
      ).toEqual([]);
    });
  });
});
