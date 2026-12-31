/**
 * Batch 67 readings:
 * - piles, searches an opponent splits, clash and parley.
 * - any number of permanents sacrificed or cards discarded, and hands traded for new cards.
 * - targets with mana value X, and what follows a card returned from the graveyard.
 * - cards sorted on top of or under a library, and permanents that miss an untap step.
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
    'batch67.test.ts',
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

describe('batch 67', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'When this creature enters, reveal the top five cards of your library. An opponent separates those cards into three piles. Put one pile into your hand and the other into your graveyard.',
      'When this creature enters, clash with an opponent. If you win, frobnicate.',
      'When this creature enters, sacrifice any number of frobs. Draw a card for each permanent sacrificed this way.',
      'When this creature enters, search your library for up to four cards with different colors and reveal them. An opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle.',
      'When this creature enters, destroy target creature with mana value X or less.',
      "When this creature enters, return target creature with mana value less than or equal to the number of frobs you control to its owner's hand.",
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('piles', () => {
    it('fact-or-fiction-piles — an opponent makes the piles and you take one', () => {
      expect(
        play('Fact or Fiction', {
          seats: {
            P1: {
              hand: ['Fact or Fiction'],
              battlefield: lands('Island', 4),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Fact or Fiction'),
            P1('/^P2/'),
            P2('/Island/'),
            P2('/Forest/'),
            P2('Finish the piles'),
            P1('/^Choose pile 2/'),
          ],

          expect: [
            zone('P1', 'hand', ['Plains', 'Swamp', 'Mountain'], ['Island']),
            zone('P1', 'graveyard', ['Island', 'Forest', 'Fact or Fiction']),
            zone('P1', 'library', ['Wastes']),
          ],
        }),
      ).toEqual([]);
    });
    it('fact-or-fiction-empty — a pile can be empty', () => {
      expect(
        play('Fact or Fiction', {
          seats: {
            P1: {
              hand: ['Fact or Fiction'],
              battlefield: lands('Island', 4),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Fact or Fiction'),
            P1('/^P2/'),
            P2('Finish the piles'),
            P1('Choose pile 1: no cards'),
          ],

          expect: [zone('P1', 'graveyard', ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain'])],
        }),
      ).toEqual([]);
    });
    it('sphinx-of-uthuun-piles — Sphinx of Uthuun does it on entering', () => {
      expect(
        play('Sphinx of Uthuun', {
          seats: {
            P1: {
              hand: ['Sphinx of Uthuun'],
              battlefield: lands('Island', 7),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Sphinx of Uthuun'),
            P1('/^P3/'),
            P3('/Island/'),
            P3('Finish the piles'),
            P1('/^Choose pile 1/'),
          ],

          expect: [zone('P1', 'hand', ['Island'], ['Forest'])],
        }),
      ).toEqual([]);
    });
    it('epiphany-at-the-drownyard-x — you make the piles and an opponent chooses', () => {
      expect(
        play('Epiphany at the Drownyard', {
          seats: {
            P1: {
              hand: ['Epiphany at the Drownyard'],
              battlefield: lands('Island', 3),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            P1('/^Cast Epiphany at the Drownyard.*X ?= ?2/'),
            P1('/^P2/'),
            P1('/Island/'),
            P1('Finish the piles'),
            P2('/^Choose pile 1/'),
          ],

          expect: [
            zone('P1', 'hand', ['Island']),
            zone('P1', 'graveyard', ['Forest', 'Plains']),
            zone('P1', 'library', ['Swamp']),
          ],
        }),
      ).toEqual([]);
    });
    it('curator-of-destinies-hidden — the opponent sees only the face-up pile', () => {
      expect(
        play('Curator of Destinies', {
          seats: {
            P1: {
              hand: ['Curator of Destinies'],
              battlefield: lands('Island', 6),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Curator of Destinies'),
            P1('/^P2/'),
            P1('/Island/'),
            P1('/Forest/'),
            P1('Finish the piles'),
            P2('Choose the face-down pile: 2 cards'),
          ],

          expect: [
            zone('P1', 'hand', ['Island', 'Forest']),
            zone('P1', 'graveyard', ['Plains', 'Swamp', 'Mountain']),
          ],
        }),
      ).toEqual([]);
    });
    it('saurons-ransom-ring — an opponent looks and separates, and the Ring tempts you', () => {
      expect(
        play("Sauron's Ransom", {
          seats: {
            P1: {
              hand: ["Sauron's Ransom"],
              battlefield: ['Island', 'Island', 'Swamp', 'Scenario Bear'],
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast("Sauron's Ransom"),
            P1('/^P2/'),
            P2('/Island/'),
            P2('Finish the piles'),
            P1('Choose the face-down pile: 1 card'),
          ],

          expect: [
            zone('P1', 'hand', ['Island']),
            zone('P1', 'graveyard', ['Forest', 'Plains', 'Swamp']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('searches an opponent splits', () => {
    it('gifts-ungiven-four — the opponent buries two of four', () => {
      expect(
        play('Gifts Ungiven', {
          seats: {
            P1: {
              hand: ['Gifts Ungiven'],
              battlefield: lands('Island', 4),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Gifts Ungiven', 'P2'),
            P1('/Forest/'),
            P1('/Plains/'),
            P1('/Swamp/'),
            P1('/Mountain/'),
            P2('/Swamp/'),
            P2('/Mountain/'),
          ],

          expect: [
            zone('P1', 'graveyard', ['Swamp', 'Mountain'], ['Forest']),
            zone('P1', 'hand', ['Forest', 'Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('gifts-ungiven-two — with two found both are buried', () => {
      expect(
        play('Gifts Ungiven', {
          seats: {
            P1: {
              hand: ['Gifts Ungiven'],
              battlefield: lands('Island', 4),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Gifts Ungiven', 'P2'),
            P1('/Forest/'),
            P1('/Plains/'),
            P1('Find no more cards'),
          ],

          expect: [zone('P1', 'graveyard', ['Forest', 'Plains'])],
        }),
      ).toEqual([]);
    });
    it('intuition-three — the opponent gives you one of three', () => {
      expect(
        play('Intuition', {
          seats: {
            P1: {
              hand: ['Intuition'],
              battlefield: lands('Island', 3),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Intuition', 'P3'),
            P1('/Forest/'),
            P1('/Plains/'),
            P1('/Swamp/'),
            P3('/Plains/'),
          ],

          expect: [
            zone('P1', 'hand', ['Plains'], ['Forest']),
            zone('P1', 'graveyard', ['Forest', 'Swamp']),
          ],
        }),
      ).toEqual([]);
    });
    it('elemental-teachings-lands — the lands left over enter tapped', () => {
      expect(
        play('Elemental Teachings', {
          seats: {
            P1: {
              hand: ['Elemental Teachings'],
              battlefield: lands('Forest', 5),
              libraryTop: ['Island', 'Forest', 'Plains', 'Swamp', 'Mountain', 'Wastes'],
            },
          },
          script: [
            cast('Elemental Teachings'),
            P1('/Island/'),
            P1('/Plains/'),
            P1('/Swamp/'),
            P1('/Mountain/'),
            P1('/^P2/'),
            P2('/Swamp/'),
            P2('/Mountain/'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Island', 'Plains']),
            zone('P1', 'graveyard', ['Swamp', 'Mountain']),
            { tapped: { card: 'Plains', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('threats-undetected-powers — the powers must differ and the chosen go back', () => {
      expect(
        play('Threats Undetected', {
          seats: {
            P1: {
              hand: ['Threats Undetected'],
              battlefield: lands('Forest', 3),
              libraryTop: ['Scenario Bear', 'Scenario Imp', 'Scenario Ogre', 'Scenario Hulk'],
            },
          },
          script: [
            cast('Threats Undetected'),
            P1('/Scenario Bear/'),
            P1('/Scenario Ogre/'),
            P1('/Scenario Hulk/'),
            P1('/^P2/'),
            P2('/Scenario Ogre/'),
            P2('/Scenario Hulk/'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'library', ['Scenario Ogre', 'Scenario Hulk', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('clash and parley', () => {
    it('research-the-deep-win — winning returns the spell', () => {
      expect(
        play('Research the Deep', {
          seats: {
            P1: {
              hand: ['Research the Deep'],
              battlefield: lands('Island', 2),
              libraryTop: ['Plains', 'Scenario Hulk'],
            },
            P2: { libraryTop: ['Scenario Bear'] },
          },
          script: [
            cast('Research the Deep'),
            P1('/^P2/'),
            P1('/^Put Scenario Hulk/'),
            P2('/^Keep Scenario Bear/'),
          ],

          expect: [zone('P1', 'hand', ['Plains', 'Research the Deep'])],
        }),
      ).toEqual([]);
    });
    it('research-the-deep-tie — a tie does not win', () => {
      expect(
        play('Research the Deep', {
          seats: {
            P1: {
              hand: ['Research the Deep'],
              battlefield: lands('Island', 2),
              libraryTop: ['Plains', 'Scenario Ogre'],
            },
            P2: { libraryTop: ['Scenario Bear'] },
          },
          script: [
            cast('Research the Deep'),
            P1('/^P2/'),
            P1('/^Keep Scenario Ogre/'),
            P2('/^Put Scenario Bear/'),
          ],

          expect: [zone('P1', 'graveyard', ['Research the Deep'])],
        }),
      ).toEqual([]);
    });
    it('revive-the-fallen-win — Revive the Fallen comes back too', () => {
      expect(
        play('Revive the Fallen', {
          seats: {
            P1: {
              hand: ['Revive the Fallen'],
              battlefield: lands('Swamp', 2),
              libraryTop: ['Scenario Hulk'],
              graveyard: ['Scenario Ogre'],
            },
            P2: { libraryTop: ['Island'] },
          },
          script: [
            cast('Revive the Fallen', 'Scenario Ogre'),
            P1('/^P2/'),
            P1('/^Keep/'),
            P2('/^Keep/'),
          ],

          expect: [zone('P1', 'hand', ['Scenario Ogre', 'Revive the Fallen'])],
        }),
      ).toEqual([]);
    });
    it('hoarders-greed-repeat — the process repeats while you win', () => {
      expect(
        play("Hoarder's Greed", {
          seats: {
            P1: {
              hand: ["Hoarder's Greed"],
              battlefield: lands('Swamp', 4),
              libraryTop: ['Plains', 'Forest', 'Scenario Hulk', 'Mountain', 'Island'],
            },
            P2: { libraryTop: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [
            cast("Hoarder's Greed"),
            P1('/^P2/'),
            P1('/^Put Scenario Hulk/'),
            P2('/^Keep/'),
            P1('/^P2/'),
            P1('/^Keep/'),
            P2('/^Keep/'),
          ],

          expect: [life('P1', 36), zone('P1', 'hand', ['Plains', 'Forest', 'Mountain', 'Island'])],
        }),
      ).toEqual([]);
    });
    it('broken-ambitions-mill — winning mills the countered spell’s controller', () => {
      expect(
        play('Broken Ambitions', {
          seats: {
            P1: {
              hand: ['Broken Ambitions', 'Scenario Study'],
              battlefield: lands('Island', 3),
              libraryTop: ['Scenario Hulk'],
            },
            P2: { libraryTop: ['Forest'] },
          },
          script: [
            cast('Scenario Study'),
            P1('/^Cast Broken Ambitions.*X ?= ?1/', ['Scenario Study']),
            P1('/^P2/'),
            P1('/^Put Scenario Hulk/'),
            P2('/^Keep/'),
          ],

          expect: [zone('P1', 'graveyard', ['Scenario Study', 'Broken Ambitions'])],
        }),
      ).toEqual([]);
      expect(lastRun!.engine.getState().players[0]!.graveyard.length).toBe(6);
    });
    it('cutthroat-negotiator-parley — a Treasure for each nonland card', () => {
      expect(
        play('Cutthroat Negotiator', {
          seats: {
            P1: { battlefield: ['Cutthroat Negotiator'], libraryTop: ['Plains'] },
            P2: { libraryTop: ['Scenario Bear'] },
            P3: { libraryTop: ['Scenario Ogre'] },
            P4: { libraryTop: ['Island'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [zone('P1', 'hand', ['Plains']), zone('P2', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(
        lastRun!.engine
          .getState()
          .battlefield.filter((perm) => perm.name === 'Treasure' && perm.tapped).length,
      ).toBe(2);
    });
    it('phabine-parley — lands make Citizens and the rest a pump', () => {
      expect(
        play("Phabine, Boss's Confidant", {
          seats: {
            P1: { battlefield: ["Phabine, Boss's Confidant"], libraryTop: ['Plains'] },
            P2: { libraryTop: ['Scenario Bear'] },
            P3: { libraryTop: ['Scenario Ogre'] },
            P4: { libraryTop: ['Island'] },
          },
          script: [attack('P2', 'P2', 'P2')],
          ...COMBAT,
          expect: [life('P2', 29)],
        }),
      ).toEqual([]);
      expect(count('Citizen')).toBe(2);
    });
  });

  describe('any number given up', () => {
    it('scapeshift-lands — as many lands as were sacrificed', () => {
      expect(
        play('Scapeshift', {
          seats: {
            P1: {
              hand: ['Scapeshift'],
              battlefield: lands('Forest', 4),
              libraryTop: ['Island', 'Plains', 'Swamp'],
            },
          },
          script: [
            cast('Scapeshift'),
            P1('/^Sacrifice Forest/'),
            P1('/^Sacrifice Forest/'),
            P1('Sacrifice no more'),
            P1('/Island/'),
            P1('/Plains/'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Forest', 'Forest', 'Island', 'Plains'], ['Swamp']),
            zone('P1', 'graveyard', ['Forest', 'Forest']),
            { tapped: { card: 'Island', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('last-ditch-effort-damage — damage equal to the creatures', () => {
      expect(
        play('Last-Ditch Effort', {
          seats: {
            P1: {
              hand: ['Last-Ditch Effort'],
              battlefield: ['Mountain', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Last-Ditch Effort', 'P2'), P1('/Scenario Bear/'), P1('/Scenario Ogre/')],

          expect: [life('P2', 38), zone('P1', 'graveyard', ['Scenario Bear', 'Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('reprocess-draw — a card for each permanent', () => {
      expect(
        play('Reprocess', {
          seats: {
            P1: {
              hand: ['Reprocess'],
              battlefield: [...lands('Swamp', 4), 'Scenario Bear'],
              libraryTop: ['Island', 'Plains'],
            },
          },
          script: [
            cast('Reprocess'),
            P1('/Scenario Bear/'),
            P1('/Swamp/'),
            P1('Sacrifice no more'),
          ],

          expect: [
            zone('P1', 'hand', ['Island', 'Plains']),
            zone('P1', 'graveyard', ['Scenario Bear', 'Swamp', 'Reprocess']),
          ],
        }),
      ).toEqual([]);
    });
    it('flux-each — each player trades cards, then you draw', () => {
      expect(
        play('Flux', {
          seats: {
            P1: {
              hand: ['Flux', 'Scenario Bear'],
              battlefield: lands('Island', 3),
              libraryTop: ['Plains', 'Forest'],
            },
            P2: { hand: ['Swamp', 'Mountain'], libraryTop: ['Scenario Ogre', 'Scenario Imp'] },
          },
          script: [cast('Flux'), P1('/Scenario Bear/'), P2('/Swamp/'), P2('Discard no more cards')],

          expect: [
            zone('P1', 'hand', ['Plains', 'Forest']),
            zone('P2', 'hand', ['Mountain', 'Scenario Ogre'], ['Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('illuminate-history-seven — seven cards make a Spirit', () => {
      expect(
        play('Illuminate History', {
          seats: {
            P1: {
              hand: ['Illuminate History', 'Island', 'Plains'],
              battlefield: lands('Mountain', 4),
              graveyard: lands('Swamp', 5),
              libraryTop: ['Forest', 'Scenario Bear'],
            },
          },
          script: [cast('Illuminate History'), P1('/Island/'), P1('/Plains/')],

          expect: [
            zone('P1', 'battlefield', ['Spirit']),
            zone('P1', 'hand', ['Forest', 'Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('illuminate-history-six — six cards do not', () => {
      expect(
        play('Illuminate History', {
          seats: {
            P1: {
              hand: ['Illuminate History', 'Island', 'Plains'],
              battlefield: lands('Mountain', 4),
              graveyard: lands('Swamp', 5),
              libraryTop: ['Forest', 'Scenario Bear'],
            },
          },
          script: [cast('Illuminate History'), P1('/Island/'), P1('Discard no more cards')],

          expect: [zone('P1', 'battlefield', ['Mountain'], ['Spirit'])],
        }),
      ).toEqual([]);
    });
    it('snort-damage — only opponents who discarded are dealt damage', () => {
      expect(
        play('Snort', {
          seats: {
            P1: { hand: ['Snort', 'Island'], battlefield: lands('Mountain', 4) },
            P2: { hand: ['Plains'] },
          },
          script: [
            cast('Snort'),
            P1('/^Discard your hand/'),
            P2('/^Discard your hand/'),
            P3('Keep your hand'),
            P4('Keep your hand'),
          ],

          expect: [
            life('P1', 40),
            life('P2', 35),
            life('P3', 40),
            zone('P1', 'graveyard', ['Island', 'Snort']),
            zone('P2', 'graveyard', ['Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('ruin-grinder-dies — each player may take seven', () => {
      expect(
        play('Ruin Grinder', {
          seats: {
            P1: { hand: ['Scenario Doom', 'Island'], battlefield: ['Ruin Grinder', 'Swamp'] },
            P2: { hand: ['Plains'] },
          },
          script: [
            cast('Scenario Doom', 'Ruin Grinder'),
            P1('Keep your hand'),
            P2('/^Discard your hand/'),
            P3('Keep your hand'),
            P4('Keep your hand'),
          ],

          expect: [zone('P1', 'hand', ['Island']), zone('P2', 'graveyard', ['Plains'])],
        }),
      ).toEqual([]);
      expect(lastRun!.engine.getState().players[1]!.hand.length).toBe(7);
    });
  });

  describe('mana value X', () => {
    it('repeal-x — Repeal returns a permanent with exactly X', () => {
      expect(
        play('Repeal', {
          seats: {
            P1: { hand: ['Repeal'], battlefield: lands('Island', 4), libraryTop: ['Plains'] },
            P2: { battlefield: ['Scenario Hulk', 'Scenario Bear'] },
          },
          script: [P1('/^Cast Repeal.*X ?= ?3/', ['Scenario Hulk'])],

          expect: [
            zone('P2', 'hand', ['Scenario Hulk']),
            zone('P2', 'battlefield', ['Scenario Bear']),
            zone('P1', 'hand', ['Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('entrancing-melody-x — Entrancing Melody keeps the creature', () => {
      expect(
        play('Entrancing Melody', {
          seats: {
            P1: { hand: ['Entrancing Melody'], battlefield: lands('Island', 5) },
            P2: { battlefield: ['Scenario Hulk', 'Scenario Bear'] },
          },
          script: [P1('/^Cast Entrancing Melody.*X ?= ?1/', ['Scenario Bear'])],

          expect: [zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Hulk'])],
        }),
      ).toEqual([]);
    });
    it('blue-suns-twilight-five — at five it also makes a copy', () => {
      expect(
        play("Blue Sun's Twilight", {
          seats: {
            P1: { hand: ["Blue Sun's Twilight"], battlefield: lands('Island', 7) },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [P1("/^Cast Blue Sun's Twilight.*X ?= ?5/", ['Scenario Hulk'])],

          expect: [zone('P1', 'battlefield', ['Scenario Hulk', 'Scenario Hulk'])],
        }),
      ).toEqual([]);
    });
    it('blue-suns-twilight-three — below five it does not', () => {
      expect(
        play("Blue Sun's Twilight", {
          seats: {
            P1: { hand: ["Blue Sun's Twilight"], battlefield: lands('Island', 7) },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [P1("/^Cast Blue Sun's Twilight.*X ?= ?3/", ['Scenario Hulk'])],

          expect: [zone('P1', 'battlefield', ['Scenario Hulk'])],
        }),
      ).toEqual([]);
      expect(count('Scenario Hulk')).toBe(1);
    });
    it('dominating-vampire-count — the bound is your Vampires', () => {
      expect(
        play('Dominating Vampire', {
          seats: {
            P1: {
              hand: ['Dominating Vampire'],
              battlefield: [...lands('Mountain', 3), 'Scenario Vampire'],
            },
            P2: {
              battlefield: [
                'Scenario Hulk',
                { card: 'Scenario Bear', tapped: true },
                'Scenario Ogre',
              ],
            },
          },
          script: [cast('Dominating Vampire'), P1('/^Targets for/', ['Scenario Bear'])],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear']),
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: false } },
            { keywords: { card: 'Scenario Bear', player: 'P1', has: ['haste'] } },
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('after a card returns from the graveyard', () => {
    it('defy-death-angel — an Angel gets two counters', () => {
      expect(
        play('Defy Death', {
          seats: {
            P1: {
              hand: ['Defy Death'],
              battlefield: lands('Plains', 5),
              graveyard: ['Scenario Angel'],
            },
          },
          script: [cast('Defy Death', 'Scenario Angel')],

          expect: [stats('Scenario Angel', 4, 4)],
        }),
      ).toEqual([]);
    });
    it('defy-death-bear — a Bear gets none', () => {
      expect(
        play('Defy Death', {
          seats: {
            P1: {
              hand: ['Defy Death'],
              battlefield: lands('Plains', 5),
              graveyard: ['Scenario Bear'],
            },
          },
          script: [cast('Defy Death', 'Scenario Bear')],

          expect: [stats('Scenario Bear', 2, 2)],
        }),
      ).toEqual([]);
    });
    it('recommission-creature — a creature enters with a counter', () => {
      expect(
        play('Recommission', {
          seats: {
            P1: {
              hand: ['Recommission'],
              battlefield: lands('Plains', 2),
              graveyard: ['Scenario Bear'],
            },
          },
          script: [cast('Recommission', 'Scenario Bear')],

          expect: [stats('Scenario Bear', 3, 3)],
        }),
      ).toEqual([]);
    });
    it('recommission-artifact — an artifact does not', () => {
      expect(
        play('Recommission', {
          seats: {
            P1: {
              hand: ['Recommission'],
              battlefield: lands('Plains', 2),
              graveyard: ['Scenario Clue'],
            },
          },
          script: [cast('Recommission', 'Scenario Clue')],

          expect: [
            { counters: { card: 'Scenario Clue', player: 'P1', counter: '+1/+1', equals: 0 } },
          ],
        }),
      ).toEqual([]);
    });
    it('call-a-surprise-witness-flies — it flies', () => {
      expect(
        play('Call a Surprise Witness', {
          seats: {
            P1: {
              hand: ['Call a Surprise Witness'],
              battlefield: lands('Plains', 2),
              graveyard: ['Scenario Bear'],
            },
          },
          script: [cast('Call a Surprise Witness', 'Scenario Bear')],

          expect: [
            { keywords: { card: 'Scenario Bear', player: 'P1', has: ['flying'] } },
            { counters: { card: 'Scenario Bear', player: 'P1', counter: 'flying', equals: 1 } },
          ],
        }),
      ).toEqual([]);
    });
    it('smile-at-death-two — two small creatures come back bigger', () => {
      expect(
        play('Smile at Death', {
          seats: {
            P1: {
              battlefield: ['Smile at Death'],
              graveyard: ['Scenario Bear', 'Scenario Imp', 'Scenario Ogre'],
            },
          },
          script: [P1('/^Target Scenario Bear/'), P1('/^Target Scenario Imp/')],
          continue: { throughUpkeeps: 4 },
          expect: [
            stats('Scenario Bear', 3, 3),
            stats('Scenario Imp', 3, 3),
            zone('P1', 'graveyard', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('library order', () => {
    it('congregation-at-dawn-three — three creatures go on top in the order chosen', () => {
      expect(
        play('Congregation at Dawn', {
          seats: {
            P1: {
              hand: ['Congregation at Dawn', 'Scenario Study'],
              battlefield: [...lands('Forest', 3), 'Plains', 'Island'],
              libraryTop: ['Scenario Bear', 'Swamp', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [
            cast('Congregation at Dawn'),
            P1('/Scenario Ogre/'),
            P1('/Scenario Imp/'),
            P1('/Scenario Bear/'),
            cast('Scenario Study'),
          ],

          expect: [zone('P1', 'hand', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
      expect(
        lastRun!.engine
          .getState()
          .players[0]!.library.slice(0, 2)
          .map((card) => card.name),
      ).toEqual(['Scenario Imp', 'Scenario Bear']);
    });
    it('goblin-recruiter-any — any number of Goblins', () => {
      expect(
        play('Goblin Recruiter', {
          seats: {
            P1: {
              hand: ['Goblin Recruiter'],
              battlefield: lands('Mountain', 2),
              libraryTop: ['Island', 'Scenario Goblin', 'Scenario Goblin'],
            },
          },
          script: [cast('Goblin Recruiter'), P1('/Scenario Goblin/'), P1('/Scenario Goblin/')],

          expect: [zone('P1', 'library', ['Island'])],
        }),
      ).toEqual([]);
      expect(
        lastRun!.engine
          .getState()
          .players[0]!.library.slice(0, 2)
          .map((card) => card.name),
      ).toEqual(['Scenario Goblin', 'Scenario Goblin']);
    });
    it('long-term-plans-third — the card goes third from the top', () => {
      expect(
        play('Long-Term Plans', {
          seats: {
            P1: {
              hand: ['Long-Term Plans'],
              battlefield: lands('Island', 3),
              libraryTop: ['Scenario Bear'],
            },
          },
          script: [cast('Long-Term Plans'), P1('/Scenario Bear/')],

          expect: [zone('P1', 'library', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(lastRun!.engine.getState().players[0]!.library[2]!.name).toBe('Scenario Bear');
      expect(lastRun!.answered.map(({ request }) => request.prompt)).toContain(
        'Long-Term Plans: search your library for a card to put third from the top of your library.',
      );
    });
    it('planar-genesis-land — a land goes onto the battlefield', () => {
      expect(
        play('Planar Genesis', {
          seats: {
            P1: {
              hand: ['Planar Genesis'],
              battlefield: ['Forest', 'Island'],
              libraryTop: ['Plains', 'Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [cast('Planar Genesis'), P1('/^Put Plains/')],

          expect: [
            zone('P1', 'battlefield', ['Plains']),
            zone('P1', 'library', ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('planar-genesis-hand — or any card into your hand', () => {
      expect(
        play('Planar Genesis', {
          seats: {
            P1: {
              hand: ['Planar Genesis'],
              battlefield: ['Forest', 'Island'],
              libraryTop: ['Plains', 'Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [cast('Planar Genesis'), P1('Put none of them'), P1('/Scenario Ogre/')],

          expect: [
            zone('P1', 'hand', ['Scenario Ogre']),
            zone('P1', 'library', ['Plains', 'Scenario Bear', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('volcanic-spite-swap — a card on the bottom draws one', () => {
      expect(
        play('Volcanic Spite', {
          seats: {
            P1: {
              hand: ['Volcanic Spite', 'Island'],
              battlefield: lands('Mountain', 2),
              libraryTop: ['Plains'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Volcanic Spite', 'Scenario Bear'), P1('/Island/')],

          expect: [
            zone('P1', 'hand', ['Plains'], ['Island']),
            zone('P2', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('volcanic-spite-keep — declining draws nothing', () => {
      expect(
        play('Volcanic Spite', {
          seats: {
            P1: {
              hand: ['Volcanic Spite', 'Island'],
              battlefield: lands('Mountain', 2),
              libraryTop: ['Plains'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Volcanic Spite', 'Scenario Bear'), P1('Put no cards on the bottom')],

          expect: [zone('P1', 'hand', ['Island'], ['Plains'])],
        }),
      ).toEqual([]);
    });
    it('another-chance-mill — the milled creatures can be returned', () => {
      expect(
        play('Another Chance', {
          seats: {
            P1: {
              hand: ['Another Chance'],
              battlefield: lands('Swamp', 3),
              libraryTop: ['Scenario Bear', 'Island'],
              graveyard: ['Scenario Ogre'],
            },
          },
          script: [
            cast('Another Chance'),
            P1('/^Mill/'),
            P1('/Scenario Bear/'),
            P1('/Scenario Ogre/'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'graveyard', ['Island']),
          ],
        }),
      ).toEqual([]);
    });
    it('telling-time-places — one to hand, one on top, one on the bottom', () => {
      expect(
        play('Telling Time', {
          seats: {
            P1: {
              hand: ['Telling Time', 'Scenario Study'],
              battlefield: lands('Island', 3),
              libraryTop: ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [
            cast('Telling Time'),
            P1('/Scenario Ogre/'),
            P1('/Scenario Imp/'),
            cast('Scenario Study'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Ogre', 'Scenario Imp']),
            zone('P1', 'library', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('moment-of-truth-places — one to hand, one into the graveyard, one on the bottom', () => {
      expect(
        play('Moment of Truth', {
          seats: {
            P1: {
              hand: ['Moment of Truth'],
              battlefield: lands('Island', 2),
              libraryTop: ['Scenario Bear', 'Scenario Ogre', 'Scenario Imp'],
            },
          },
          script: [cast('Moment of Truth'), P1('/Scenario Ogre/'), P1('/Scenario Imp/')],

          expect: [
            zone('P1', 'hand', ['Scenario Ogre']),
            zone('P1', 'graveyard', ['Scenario Imp']),
            zone('P1', 'library', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('druidic-ritual-one-each — one creature and one land', () => {
      expect(
        play('Druidic Ritual', {
          seats: {
            P1: {
              hand: ['Druidic Ritual'],
              battlefield: lands('Forest', 3),
              libraryTop: ['Plains', 'Swamp', 'Island'],
              graveyard: ['Scenario Ogre', 'Mountain'],
            },
          },
          script: [
            cast('Druidic Ritual'),
            P1("Don't mill"),
            P1('/Scenario Ogre/'),
            P1('/Mountain/'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Ogre', 'Mountain']),
            zone('P1', 'library', ['Plains']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('the sacrificed creature', () => {
    it('consuming-vapors-toughness — life equal to its toughness', () => {
      expect(
        play('Consuming Vapors', {
          seats: {
            P1: { hand: ['Consuming Vapors'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Hulk'] },
          },
          script: [cast('Consuming Vapors', 'P2')],

          expect: [zone('P2', 'graveyard', ['Scenario Hulk']), life('P1', 44)],
        }),
      ).toEqual([]);
    });
    it('consuming-vapors-nothing — no creature, no life', () => {
      expect(
        play('Consuming Vapors', {
          seats: { P1: { hand: ['Consuming Vapors'], battlefield: lands('Swamp', 4) } },
          script: [cast('Consuming Vapors', 'P2')],

          expect: [life('P1', 40)],
        }),
      ).toEqual([]);
    });
    it('burnt-offering-mana — mana for its mana value', () => {
      expect(
        play('Burnt Offering', {
          seats: {
            P1: {
              hand: ['Burnt Offering', 'Scenario Hulk'],
              battlefield: ['Swamp', 'Scenario Angel'],
            },
          },
          script: [
            { ...P1('/^Cast Burnt Offering/') },
            { player: 'P1', choose: '/allowed: \\{R\\}/' },
          ],

          expect: [zone('P1', 'graveyard', ['Scenario Angel', 'Burnt Offering'])],
        }),
      ).toEqual([]);
    });
    it('eldritch-evolution-two-more — up to two more, then exiled', () => {
      expect(
        play('Eldritch Evolution', {
          seats: {
            P1: {
              hand: ['Eldritch Evolution'],
              battlefield: [...lands('Forest', 3), 'Scenario Bear'],
              libraryTop: ['Scenario Hulk', 'Scenario Colossus'],
            },
          },
          script: [cast('Eldritch Evolution'), P1('/Scenario Hulk/')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Hulk']),
            zone('P1', 'exile', ['Eldritch Evolution']),
            zone('P1', 'library', ['Scenario Colossus']),
          ],
        }),
      ).toEqual([]);
    });
    it('neoform-exact — a creature of exactly one more, with a counter', () => {
      expect(
        play('Neoform', {
          seats: {
            P1: {
              hand: ['Neoform'],
              battlefield: ['Forest', 'Island', 'Scenario Bear'],
              libraryTop: ['Grizzly Bears', 'Scenario Hulk'],
            },
          },
          script: [cast('Neoform'), P1('/Grizzly Bears/')],

          expect: [stats('Grizzly Bears', 3, 3)],
        }),
      ).toEqual([]);
    });
  });

  describe('missed untap steps', () => {
    it('bontus-last-reckoning-lands — your lands stay tapped', () => {
      expect(
        play("Bontu's Last Reckoning", {
          seats: {
            P1: { hand: ["Bontu's Last Reckoning"], battlefield: lands('Swamp', 3) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast("Bontu's Last Reckoning")],
          continue: { throughPrecombatMains: 4 },
          end: { turn: 8 },
          expect: [zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(
        lastRun!.engine
          .getState()
          .battlefield.filter((perm) => perm.name === 'Swamp' && perm.tapped).length,
      ).toBe(3);
    });
    it('breaching-leviathan-creatures — nonblue creatures stay tapped', () => {
      expect(
        play('Breaching Leviathan', {
          seats: {
            P1: { hand: ['Breaching Leviathan'], battlefield: lands('Island', 9) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Breaching Leviathan')],
          continue: { throughPrecombatMains: 1 },
          end: { turn: 5 },
          expect: [{ tapped: { card: 'Scenario Bear', player: 'P2', equals: true } }],
        }),
      ).toEqual([]);
    });
    it('ojutai-locks — the permanent misses its untap step', () => {
      expect(
        play('Ojutai, Soul of Winter', {
          seats: {
            P1: { battlefield: ['Ojutai, Soul of Winter'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [{ tapped: { card: 'Scenario Bear', player: 'P2', equals: true } }],
        }),
      ).toEqual([]);
      expect(
        lastRun!.engine.getState().battlefield.find((perm) => perm.name === 'Scenario Bear'),
      ).toMatchObject({ skipsNextUntap: true });
    });
  });
});
