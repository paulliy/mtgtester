/**
 * Batch 66 readings:
 * - one target for each opponent, and two controlled by different players.
 * - what follows a creature exiled and returned.
 * - copies of activated abilities.
 * - searches by several players, and cards put into a graveyard together that go on to the
 *   battlefield.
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
    'batch66.test.ts',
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
const PASS = P1('Pass priority');

const YES = P1('/^Yes/');
const attack = (...defenders: string[]) => P1('Declare attackers', defenders);
const COMBAT = { continue: { throughCombat: true } };
const END_STEP = { continue: { toEndStep: true } };

describe('batch 66', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'Whenever an ability of equipped creature is activated, copy that ability.',
      'When this creature dies, each player may search their library for up to two frobnicated cards, put them onto the battlefield, then shuffle.',
      'When this creature enters, for each opponent, gain control of up to one target creature that player controls. Untap those creatures.',
      "At the beginning of your end step, target opponent may sacrifice two frobs of their choice. If they don't, you draw two cards.",
      'Whenever this creature attacks, put them onto the battlefield tapped.',
      "When this creature enters, each other player draws a card and each of that player's opponents may draw a card.",
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('one target for each player', () => {
    it('mass-mutiny-each — Mass Mutiny takes one creature from each opponent', () => {
      expect(
        play('Mass Mutiny', {
          seats: {
            P1: { hand: ['Mass Mutiny'], battlefield: lands('Mountain', 5) },
            P2: { battlefield: [{ card: 'Scenario Bear', tapped: true }, 'Scenario Ogre'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [cast('Mass Mutiny'), P1('Target Scenario Bear'), P1('Target Scenario Imp')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Imp']),
            zone('P2', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: false } },
            { keywords: { card: 'Scenario Bear', player: 'P1', has: ['haste'] } },
          ],
        }),
      ).toEqual([]);
    });
    it('mass-mutiny-returns — Mass Mutiny gives them back at end of turn', () => {
      expect(
        play('Mass Mutiny', {
          seats: {
            P1: { hand: ['Mass Mutiny'], battlefield: lands('Mountain', 5) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Mass Mutiny'), P1('Target Scenario Bear')],
          continue: { throughPrecombatMains: 1 },
          end: { turn: 5 },
          expect: [zone('P2', 'battlefield', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('molten-primordial-each — Molten Primordial takes one creature from each opponent', () => {
      expect(
        play('Molten Primordial', {
          seats: {
            P1: { hand: ['Molten Primordial'], battlefield: lands('Mountain', 7) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [
            cast('Molten Primordial'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Imp'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Imp']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it("windgraces-judgment-any — Windgrace's Judgment destroys one permanent for each opponent chosen", () => {
      expect(
        play("Windgrace's Judgment", {
          seats: {
            P1: { hand: ["Windgrace's Judgment"], battlefield: [...lands('Swamp', 4), 'Forest'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [
            cast("Windgrace's Judgment"),
            P1('Target Scenario Ogre'),
            P1('Target Scenario Imp'),
          ],

          expect: [
            zone('P2', 'graveyard', ['Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Bear']),
            zone('P3', 'graveyard', ['Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it("elminsters-simulacrum-each — Elminster's Simulacrum copies one creature for each opponent", () => {
      expect(
        play("Elminster's Simulacrum", {
          seats: {
            P1: { hand: ["Elminster's Simulacrum"], battlefield: lands('Island', 6) },
            P2: { battlefield: ['Scenario Bear'] },
            P3: { battlefield: ['Scenario Imp'] },
          },
          script: [
            cast("Elminster's Simulacrum"),
            P1('Target Scenario Bear'),
            P1('Target Scenario Imp'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Imp']),
            zone('P2', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
    it('run-away-together-pair — Run Away Together returns two creatures of different players', () => {
      expect(
        play('Run Away Together', {
          seats: {
            P1: {
              hand: ['Run Away Together'],
              battlefield: ['Scenario Bear', ...lands('Island', 2)],
            },
            P2: { battlefield: ['Scenario Ogre', 'Scenario Imp'] },
          },
          script: [
            cast('Run Away Together'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Ogre'),
          ],

          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P2', 'hand', ['Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
    it('run-away-together-stolen — Run Away Together does nothing once one player controls both', () => {
      expect(
        play('Run Away Together', {
          seats: {
            P1: {
              hand: ['Run Away Together', 'Scenario Steal'],
              battlefield: ['Scenario Bear', ...lands('Island', 3)],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [
            cast('Run Away Together'),
            P1('Target Scenario Bear'),
            cast('Scenario Steal', 'Scenario Ogre'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'graveyard', ['Run Away Together']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('after a creature is exiled and returned', () => {
    it('essence-flux-spirit — Essence Flux puts a counter on the returned Spirit', () => {
      expect(
        play('Essence Flux', {
          seats: { P1: { hand: ['Essence Flux'], battlefield: ['Scenario Spirit', 'Island'] } },
          script: [cast('Essence Flux', 'Scenario Spirit')],

          expect: [stats('Scenario Spirit', 2, 2)],
        }),
      ).toEqual([]);
    });
    it('essence-flux-other — Essence Flux puts none on a Bear', () => {
      expect(
        play('Essence Flux', {
          seats: { P1: { hand: ['Essence Flux'], battlefield: ['Scenario Bear', 'Island'] } },
          script: [cast('Essence Flux', 'Scenario Bear')],

          expect: [stats('Scenario Bear', 2, 2)],
        }),
      ).toEqual([]);
    });
    it("sirens-ruse-pirate — Siren's Ruse draws for a Pirate", () => {
      expect(
        play("Siren's Ruse", {
          seats: {
            P1: {
              hand: ["Siren's Ruse"],
              battlefield: ['Scenario Pirate', ...lands('Island', 2)],
              libraryTop: ['Plains'],
            },
          },
          script: [cast("Siren's Ruse", 'Scenario Pirate')],

          expect: [zone('P1', 'battlefield', ['Scenario Pirate']), zone('P1', 'hand', ['Plains'])],
        }),
      ).toEqual([]);
    });
    it('splash-portal-bird — Splash Portal draws for a Bird', () => {
      expect(
        play('Splash Portal', {
          seats: {
            P1: {
              hand: ['Splash Portal'],
              battlefield: ['Scenario Drake', 'Island'],
              libraryTop: ['Plains'],
            },
          },
          script: [cast('Splash Portal', 'Scenario Drake')],

          expect: [zone('P1', 'hand', ['Plains'])],
        }),
      ).toEqual([]);
    });
    it('splash-portal-bear — Splash Portal draws nothing for a Bear', () => {
      expect(
        play('Splash Portal', {
          seats: {
            P1: {
              hand: ['Splash Portal'],
              battlefield: ['Scenario Bear', 'Island'],
              libraryTop: ['Plains'],
            },
          },
          script: [cast('Splash Portal', 'Scenario Bear')],

          expect: [zone('P1', 'library', ['Plains'])],
        }),
      ).toEqual([]);
    });
    it("justiciars-portal-strike — Justiciar's Portal gives first strike to the returned creature", () => {
      expect(
        play("Justiciar's Portal", {
          seats: {
            P1: {
              hand: ["Justiciar's Portal"],
              battlefield: ['Scenario Bear', ...lands('Plains', 2)],
            },
          },
          script: [cast("Justiciar's Portal", 'Scenario Bear')],

          expect: [{ keywords: { card: 'Scenario Bear', player: 'P1', has: ['first strike'] } }],
        }),
      ).toEqual([]);
    });
  });

  describe('copies of activated abilities', () => {
    it('rings-of-brighthearth-copy — Rings of Brighthearth copies an ability for {2}', () => {
      expect(
        play('Rings of Brighthearth', {
          seats: {
            P1: {
              battlefield: ['Rings of Brighthearth', 'Scenario Pinger', ...lands('Island', 2)],
            },
          },
          script: [P1('/^Scenario Pinger: /', ['P2']), P1('/^Pay /'), P1('/P3/')],

          expect: [life('P2', 39), life('P3', 39)],
        }),
      ).toEqual([]);
    });
    it('rings-of-brighthearth-decline — Rings of Brighthearth copies nothing unpaid', () => {
      expect(
        play('Rings of Brighthearth', {
          seats: {
            P1: {
              battlefield: ['Rings of Brighthearth', 'Scenario Pinger', ...lands('Island', 2)],
            },
          },
          script: [P1('/^Scenario Pinger: /', ['P2']), P1('/^(Do not|Don|Decline)/')],

          expect: [life('P2', 39), life('P3', 40)],
        }),
      ).toEqual([]);
    });
    it("illusionists-bracers-copy — Illusionist's Bracers copies the equipped creature's ability", () => {
      expect(
        play("Illusionist's Bracers", {
          seats: {
            P1: {
              battlefield: [
                'Scenario Pinger',
                {
                  card: "Illusionist's Bracers",
                  attachedTo: { player: 'P1', card: 'Scenario Pinger' },
                },
              ],
            },
          },
          script: [P1('/^Scenario Pinger: /', ['P2']), P1('/P3/')],

          expect: [life('P2', 39), life('P3', 39)],
        }),
      ).toEqual([]);
    });
    it("illusionists-bracers-other — Illusionist's Bracers ignores another creature", () => {
      expect(
        play("Illusionist's Bracers", {
          seats: {
            P1: {
              battlefield: [
                'Scenario Pinger',
                'Scenario Bear',
                {
                  card: "Illusionist's Bracers",
                  attachedTo: { player: 'P1', card: 'Scenario Bear' },
                },
              ],
            },
          },
          script: [P1('/^Scenario Pinger: /', ['P2'])],

          expect: [life('P2', 39)],
        }),
      ).toEqual([]);
    });
  });

  describe('searches and draws by several players', () => {
    it('veteran-explorer-two — Veteran Explorer lets each player find two basics', () => {
      expect(
        play('Veteran Explorer', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Veteran Explorer', 'Swamp'],
              libraryTop: ['Forest', 'Plains'],
            },
            P2: { libraryTop: ['Island', 'Mountain'] },
          },
          script: [
            cast('Scenario Doom', 'Veteran Explorer'),
            P1('Search your library'),
            P2('Search your library'),
            P3('Do not search'),
            P4('Do not search'),
            P1('/Forest/'),
            P1('/Plains/'),
            P2('/Island/'),
            P2('/Mountain/'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Swamp', 'Forest', 'Plains']),
            zone('P2', 'battlefield', ['Island', 'Mountain']),
          ],
        }),
      ).toEqual([]);
    });
    it('magmatic-hellkite-stun — Magmatic Hellkite gives the land a stun counter', () => {
      expect(
        play('Magmatic Hellkite', {
          seats: {
            P1: { hand: ['Magmatic Hellkite'], battlefield: lands('Mountain', 4) },
            P2: { battlefield: ['Command Tower'], libraryTop: ['Island'] },
          },
          script: [cast('Magmatic Hellkite'), P2('/Island/')],

          expect: [
            zone('P2', 'graveyard', ['Command Tower']),
            { tapped: { card: 'Island', player: 'P2', equals: true } },
            { counters: { card: 'Island', player: 'P2', counter: 'stun', equals: 1 } },
          ],
        }),
      ).toEqual([]);
    });
    it('white-orchid-phantom-search — White Orchid Phantom lets the controller search', () => {
      expect(
        play('White Orchid Phantom', {
          seats: {
            P1: { hand: ['White Orchid Phantom'], battlefield: lands('Plains', 2) },
            P2: { battlefield: ['Command Tower'], libraryTop: ['Island'] },
          },
          script: [
            cast('White Orchid Phantom'),
            P1('Target Command Tower'),
            P2('Search your library'),
            P2('/Island/'),
          ],

          expect: [
            zone('P2', 'graveyard', ['Command Tower']),
            { tapped: { card: 'Island', player: 'P2', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('pattern-of-rebirth-search — Pattern of Rebirth finds a creature', () => {
      expect(
        play('Pattern of Rebirth', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: [
                'Scenario Bear',
                { card: 'Pattern of Rebirth', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
                'Swamp',
              ],
              libraryTop: ['Scenario Ogre'],
            },
          },
          script: [
            cast('Scenario Doom', 'Scenario Bear'),
            P1('Search your library'),
            P1('/Scenario Ogre/'),
          ],

          expect: [zone('P1', 'battlefield', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('zenith-chronicler-others — Zenith Chronicler draws for each other player', () => {
      expect(
        play('Zenith Chronicler', {
          seats: {
            P1: {
              hand: ['Scenario Gold'],
              battlefield: ['Zenith Chronicler', 'Mountain', 'Forest'],
              libraryTop: ['Plains'],
            },
            P2: { libraryTop: ['Island'] },
            P3: { libraryTop: ['Swamp'] },
          },
          script: [cast('Scenario Gold')],

          expect: [
            zone('P1', 'library', ['Plains']),
            zone('P2', 'hand', ['Island']),
            zone('P3', 'hand', ['Swamp']),
          ],
        }),
      ).toEqual([]);
    });
    it('heartwood-storyteller-opponents — Heartwood Storyteller asks only the opponents', () => {
      expect(
        play('Heartwood Storyteller', {
          seats: {
            P1: {
              hand: ['Scenario Study'],
              battlefield: ['Heartwood Storyteller', 'Island'],
              libraryTop: ['Plains', 'Forest'],
            },
            P2: { libraryTop: ['Island'] },
            P3: { libraryTop: ['Swamp'] },
          },
          script: [cast('Scenario Study'), P2('Draw a card'), P3('Do not draw'), P4('Do not draw')],

          expect: [
            zone('P2', 'hand', ['Island']),
            zone('P3', 'library', ['Swamp']),
            zone('P1', 'hand', ['Plains'], ['Forest']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('cards going on from a graveyard', () => {
    it('hedge-shredder-lands — Hedge Shredder puts every milled land onto the battlefield', () => {
      expect(
        play('Hedge Shredder', {
          seats: {
            P1: {
              hand: ['Scenario Mill'],
              battlefield: ['Hedge Shredder', 'Swamp'],
              libraryTop: ['Forest', 'Scenario Bear', 'Plains'],
            },
          },
          script: [cast('Scenario Mill')],

          expect: [
            zone('P1', 'battlefield', ['Forest', 'Plains']),
            zone('P1', 'graveyard', ['Scenario Bear']),
            { tapped: { card: 'Forest', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('colossal-grave-reaver-one — Colossal Grave-Reaver puts one creature onto the battlefield', () => {
      expect(
        play('Colossal Grave-Reaver', {
          seats: {
            P1: {
              hand: ['Scenario Mill'],
              battlefield: ['Colossal Grave-Reaver', 'Swamp'],
              libraryTop: ['Scenario Ogre', 'Scenario Bear', 'Plains'],
            },
          },
          script: [cast('Scenario Mill'), P1('/Scenario Ogre/')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Bear', 'Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it("faiths-reward-returns — Faith's Reward returns what died this turn", () => {
      expect(
        play("Faith's Reward", {
          seats: {
            P1: {
              hand: ["Faith's Reward", 'Scenario Wipe'],
              battlefield: ['Scenario Bear', ...lands('Plains', 5)],
              graveyard: ['Scenario Ogre'],
            },
          },
          script: [cast('Scenario Wipe'), PASS, cast("Faith's Reward")],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre']),
            zone('P1', 'graveyard', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('thrilling-encore-all — Thrilling Encore takes every creature that died', () => {
      expect(
        play('Thrilling Encore', {
          seats: {
            P1: {
              hand: ['Thrilling Encore', 'Scenario Wipe'],
              battlefield: ['Scenario Bear', ...lands('Swamp', 6)],
            },
            P2: { battlefield: ['Scenario Ogre'], graveyard: ['Scenario Imp'] },
          },
          script: [cast('Scenario Wipe'), PASS, cast('Thrilling Encore')],

          expect: [zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre'], ['Scenario Imp'])],
        }),
      ).toEqual([]);
    });
    it('garna-the-bloodflame-hand — Garna returns the creatures of this turn to hand', () => {
      expect(
        play('Garna, the Bloodflame', {
          seats: {
            P1: {
              hand: ['Garna, the Bloodflame', 'Scenario Mill'],
              battlefield: [...lands('Swamp', 4), ...lands('Mountain', 2)],
              libraryTop: ['Scenario Bear', 'Island', 'Plains'],
              graveyard: ['Scenario Ogre'],
            },
          },
          script: [cast('Scenario Mill'), PASS, cast('Garna, the Bloodflame')],

          expect: [zone('P1', 'hand', ['Scenario Bear'], ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });
    it('deadbridge-chant-creature — Deadbridge Chant puts a creature onto the battlefield', () => {
      expect(
        play('Deadbridge Chant', {
          seats: { P1: { battlefield: ['Deadbridge Chant'], graveyard: ['Scenario Bear'] } },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P1', 'battlefield', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('deadbridge-chant-land — Deadbridge Chant puts another card into your hand', () => {
      expect(
        play('Deadbridge Chant', {
          seats: { P1: { battlefield: ['Deadbridge Chant'], graveyard: ['Island'] } },
          script: [],
          continue: { throughUpkeeps: 4 },
          expect: [zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });
  });

  describe('amounts and choices', () => {
    it('shared-animosity-count — Shared Animosity counts creatures that share a type', () => {
      expect(
        play('Shared Animosity', {
          seats: {
            P1: {
              battlefield: ['Shared Animosity', 'Scenario Bear', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [attack('P2', 'P2', 'P2'), P1('/^Shared Animosity/'), P1('/^Shared Animosity/')],
          ...COMBAT,
          expect: [life('P2', 31)],
        }),
      ).toEqual([]);
    });
    it('corpse-augur-count — Corpse Augur counts the creature cards in one graveyard', () => {
      expect(
        play('Corpse Augur', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Corpse Augur', 'Swamp'],
              libraryTop: ['Plains', 'Island', 'Forest'],
            },
            P2: { graveyard: ['Scenario Bear', 'Scenario Ogre', 'Swamp'] },
          },
          script: [cast('Scenario Doom', 'Corpse Augur'), P1('/^Targets for/', ['P2'])],

          expect: [life('P1', 38), zone('P1', 'hand', ['Plains', 'Island'], ['Forest'])],
        }),
      ).toEqual([]);
    });
    it('the-mouth-of-sauron-army — The Mouth of Sauron counts instants and sorceries', () => {
      expect(
        play('The Mouth of Sauron', {
          seats: {
            P1: {
              hand: ['The Mouth of Sauron'],
              battlefield: [...lands('Island', 3), ...lands('Swamp', 2)],
            },
            P2: {
              libraryTop: ['Scenario Study', 'Scenario Snack', 'Island'],
              graveyard: ['Scenario Bear'],
            },
          },
          script: [cast('The Mouth of Sauron'), P1('/^Targets for/', ['P2'])],

          expect: [
            zone('P2', 'graveyard', ['Scenario Study', 'Scenario Snack', 'Island']),
            stats('Orc Army', 2, 2),
          ],
        }),
      ).toEqual([]);
    });
    it('go-shintai-bound — Go-Shintai destroys only within its bound', () => {
      expect(
        play('Go-Shintai of Hidden Cruelty', {
          seats: {
            P1: { battlefield: ['Go-Shintai of Hidden Cruelty', 'Scenario Shrine', 'Swamp'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [P1('/^Pay /'), P1('/^Targets for/', ['Scenario Bear'])],
          ...END_STEP,
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('rakdos-patron-of-chaos-sacrifice — Rakdos takes two permanents', () => {
      expect(
        play('Rakdos, Patron of Chaos', {
          seats: {
            P1: { battlefield: ['Rakdos, Patron of Chaos'], libraryTop: ['Plains', 'Island'] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Island'] },
          },
          script: [
            P1('/^Targets for/', ['P2']),
            P2('Sacrifice 2 permanents'),
            P2('/Scenario Bear/'),
          ],
          ...END_STEP,
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'library', ['Plains', 'Island']),
          ],
        }),
      ).toEqual([]);
    });
    it('rakdos-patron-of-chaos-draw — Rakdos draws when they have too few', () => {
      expect(
        play('Rakdos, Patron of Chaos', {
          seats: {
            P1: { battlefield: ['Rakdos, Patron of Chaos'], libraryTop: ['Plains', 'Island'] },
            P2: { battlefield: ['Scenario Bear', 'Island'] },
          },
          script: [P1('/^Targets for/', ['P2'])],
          ...END_STEP,
          expect: [
            zone('P2', 'battlefield', ['Scenario Bear']),
            zone('P1', 'hand', ['Plains', 'Island']),
          ],
        }),
      ).toEqual([]);
    });
    it('archon-of-cruelty-enters — Archon of Cruelty does it all to one opponent', () => {
      expect(
        play('Archon of Cruelty', {
          seats: {
            P1: {
              hand: ['Archon of Cruelty'],
              battlefield: lands('Swamp', 8),
              libraryTop: ['Plains'],
            },
            P2: { hand: ['Island'], battlefield: ['Scenario Bear'] },
          },
          script: [cast('Archon of Cruelty'), P1('/^Targets for/', ['P2'])],

          expect: [
            zone('P2', 'graveyard', ['Scenario Bear', 'Island']),
            life('P2', 37),
            life('P1', 43),
            zone('P1', 'hand', ['Plains']),
          ],
        }),
      ).toEqual([]);
    });
    it('gishath-dinosaurs — Gishath reveals seven cards', () => {
      expect(
        play("Gishath, Sun's Avatar", {
          seats: {
            P1: {
              battlefield: ["Gishath, Sun's Avatar"],
              libraryTop: ['Scenario Dinosaur', 'Island', 'Scenario Bear', 'Scenario Dinosaur'],
            },
          },
          script: [attack('P2'), P1('/Scenario Dinosaur/'), P1('/Scenario Dinosaur/')],
          ...COMBAT,
          expect: [
            zone(
              'P1',
              'battlefield',
              ['Scenario Dinosaur', 'Scenario Dinosaur'],
              ['Scenario Bear'],
            ),
          ],
        }),
      ).toEqual([]);
    });
    it('genesis-hydra-x — Genesis Hydra looks at X cards', () => {
      expect(
        play('Genesis Hydra', {
          seats: {
            P1: {
              hand: ['Genesis Hydra'],
              battlefield: lands('Forest', 5),
              libraryTop: ['Island', 'Scenario Ogre', 'Plains', 'Scenario Bear'],
            },
          },
          script: [P1('/^Cast Genesis Hydra.*X ?= ?3/'), P1('/Scenario Ogre/')],

          expect: [zone('P1', 'battlefield', ['Scenario Ogre']), stats('Genesis Hydra', 3, 3)],
        }),
      ).toEqual([]);
    });
    it('clone-legion-copies — Clone Legion copies every creature of one player', () => {
      expect(
        play('Clone Legion', {
          seats: {
            P1: { hand: ['Clone Legion'], battlefield: lands('Island', 9) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Island'] },
          },
          script: [cast('Clone Legion', 'P2')],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it("teferis-puzzle-box-cycle — Teferi's Puzzle Box replaces the hand", () => {
      expect(
        play("Teferi's Puzzle Box", {
          seats: {
            P1: { battlefield: ["Teferi's Puzzle Box"] },
            P2: { hand: ['Scenario Bear'], libraryTop: ['Island', 'Swamp', 'Plains', 'Forest'] },
          },
          script: [P2('Keep the current bottom order')],
          continue: { throughPrecombatMains: 2 },
          end: { turn: 5 },
          expect: [zone('P2', 'hand', ['Swamp', 'Plains'], ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
    it('selfless-safewright-type — Selfless Safewright protects the chosen type', () => {
      expect(
        play('Selfless Safewright', {
          seats: {
            P1: {
              hand: ['Selfless Safewright'],
              battlefield: ['Scenario Bear', 'Scenario Ogre', ...lands('Forest', 5)],
            },
          },
          script: [cast('Selfless Safewright'), P1('/Bear/')],

          expect: [
            {
              keywords: {
                card: 'Scenario Bear',
                player: 'P1',
                has: ['hexproof', 'indestructible'],
              },
            },
            {
              keywords: {
                card: 'Scenario Ogre',
                player: 'P1',
                lacks: ['hexproof', 'indestructible'],
              },
            },
          ],
        }),
      ).toEqual([]);
    });
    it('cyclone-summoner-spares — Cyclone Summoner spares Giants, Wizards and lands', () => {
      expect(
        play('Cyclone Summoner', {
          seats: {
            P1: {
              hand: ['Cyclone Summoner'],
              battlefield: ['Scenario Bear', 'Scenario Wizard', ...lands('Island', 7)],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Cyclone Summoner')],

          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'battlefield', ['Cyclone Summoner', 'Scenario Wizard', 'Island']),
            zone('P2', 'hand', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('coercive-recruiter-pirate — Coercive Recruiter makes a Pirate of what it takes', () => {
      expect(
        play('Coercive Recruiter', {
          seats: {
            P1: { hand: ['Coercive Recruiter'], battlefield: lands('Mountain', 5) },
            P2: { battlefield: [{ card: 'Scenario Bear', tapped: true }] },
          },
          script: [cast('Coercive Recruiter'), P1('/^Targets for/', ['Scenario Bear'])],

          expect: [
            zone('P1', 'battlefield', ['Scenario Bear']),
            { keywords: { card: 'Scenario Bear', player: 'P1', has: ['haste'] } },
            { tapped: { card: 'Scenario Bear', player: 'P1', equals: false } },
          ],
        }),
      ).toEqual([]);
    });
    it('mary-read-discards — Mary Read and Anne Bonny sees an Island discarded', () => {
      expect(
        play('Mary Read and Anne Bonny', {
          seats: {
            P1: {
              hand: ['Island', 'Forest'],
              battlefield: ['Mary Read and Anne Bonny'],
              libraryTop: ['Plains'],
            },
          },
          script: [P1('/^Mary Read/'), P1('/Island/')],

          expect: [
            zone('P1', 'battlefield', ['Treasure']),
            { tapped: { card: 'Treasure', player: 'P1', equals: true } },
          ],
        }),
      ).toEqual([]);
    });
    it('thrilling-discovery-two — Thrilling Discovery discards two to draw three', () => {
      expect(
        play('Thrilling Discovery', {
          seats: {
            P1: {
              hand: ['Thrilling Discovery', 'Island', 'Forest'],
              battlefield: ['Mountain', 'Plains'],
              libraryTop: ['Swamp', 'Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [cast('Thrilling Discovery'), P1('/Island/')],

          expect: [
            life('P1', 42),
            zone('P1', 'graveyard', ['Island', 'Forest']),
            zone('P1', 'hand', ['Swamp', 'Scenario Bear', 'Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });
    it('planar-engineering-four — Planar Engineering trades two lands for four', () => {
      expect(
        play('Planar Engineering', {
          seats: {
            P1: {
              hand: ['Planar Engineering'],
              battlefield: lands('Forest', 4),
              libraryTop: ['Island', 'Swamp', 'Plains', 'Mountain'],
            },
          },
          script: [
            cast('Planar Engineering'),
            P1('/Forest/'),
            P1('/Forest/'),
            P1('/Island/'),
            P1('/Swamp/'),
            P1('/Plains/'),
            P1('/Mountain/'),
          ],

          expect: [
            zone('P1', 'battlefield', [
              'Forest',
              'Forest',
              'Island',
              'Swamp',
              'Plains',
              'Mountain',
            ]),
            zone('P1', 'graveyard', ['Forest', 'Forest']),
          ],
        }),
      ).toEqual([]);
    });
    it('rosie-cotton-other — Rosie Cotton puts the counter on another creature', () => {
      expect(
        play('Rosie Cotton of South Lane', {
          seats: {
            P1: {
              hand: ['Scenario Snack'],
              battlefield: ['Rosie Cotton of South Lane', 'Scenario Bear', 'Plains'],
            },
          },
          script: [cast('Scenario Snack')],

          expect: [stats('Scenario Bear', 3, 3), stats('Rosie Cotton of South Lane', 1, 1)],
        }),
      ).toEqual([]);
    });
    it("koma-world-eater-coils — Koma makes four Koma's Coils", () => {
      expect(
        play('Koma, World-Eater', {
          seats: { P1: { battlefield: ['Koma, World-Eater'] } },
          script: [attack('P2')],
          ...COMBAT,
          expect: [life('P2', 32)],
        }),
      ).toEqual([]);
      expect(count("Koma's Coil")).toBe(4);
    });
  });
});
