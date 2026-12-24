/**
 * Batch 65 readings:
 * - Role tokens, creatures back at the next end step, and copies made for one turn.
 * - "Until end of turn, … gains "…"" quoted abilities.
 * - votes that count each vote, villainous choices, and "Otherwise" after an optional sacrifice.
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
    'batch65.test.ts',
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

describe('batch 65', () => {
  it('refuses the wordings next to the ones it reads', () => {
    for (const text of [
      'Until end of turn, target creature gains "Whenever you frobnicate, draw a card."',
      'Starting with you, each player votes for alpha or beta. For each alpha vote, frobnicate.',
      'Each opponent faces a villainous choice — You frobnicate, or that player discards a card.',
      'You may sacrifice two Foods. If you do, frobnicate. Otherwise, draw a card.',
      'Create a Frobnicated Role token attached to target creature you control.',
      'Whenever you cast a noncreature spell that targets a creature, it gets +1/+1 until end of turn.',
      'Each opponent faces a villainous choice — You draw a card.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('votes', () => {
    it('travel-through-caradhras-split — Travel Through Caradhras does both parts', () => {
      expect(
        play('Travel Through Caradhras', {
          seats: {
            P1: {
              hand: ['Travel Through Caradhras'],
              battlefield: [...lands('Forest', 6)],
              graveyard: ['Scenario Bear'],
              libraryTop: ['Island', 'Swamp', 'Plains'],
            },
          },
          script: [
            cast('Travel Through Caradhras'),
            P1('Vote for Redhorn Pass'),
            P2('Vote for Redhorn Pass'),
            P3('Vote for Redhorn Pass'),
            P4('Vote for Mines of Moria'),
            P1('/Island/'),
            P1('/Swamp/'),
            P1('/Plains/'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Island', 'Swamp', 'Plains']),
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'exile', ['Travel Through Caradhras']),
          ],
        }),
      ).toEqual([]);
    });

    it('emissary-green-votes — Emissary Green makes Treasures and adds counters', () => {
      expect(
        play('Emissary Green', {
          seats: { P1: { battlefield: ['Emissary Green', 'Scenario Bear'] } },
          script: [
            attack('P2', '__no_attack__'),
            P1('Vote for profit'),
            P2('Vote for security'),
            P3('Vote for security'),
            P4('Vote for security'),
          ],
          ...COMBAT,
          expect: [stats('Scenario Bear', 5, 5), life('P2', 34)],
        }),
      ).toEqual([]);
      expect(count('Treasure')).toBe(2);
    });

    it('magister-of-worth-tie — Magister of Worth destroys on a tie', () => {
      expect(
        play('Magister of Worth', {
          seats: {
            P1: {
              hand: ['Magister of Worth'],
              battlefield: ['Scenario Bear', ...lands('Plains', 3), ...lands('Swamp', 3)],
            },
            P2: { battlefield: ['Scenario Ogre'], graveyard: ['Scenario Imp'] },
          },
          script: [
            cast('Magister of Worth'),
            P1('Vote for grace'),
            P2('Vote for grace'),
            P3('Vote for condemnation'),
            P4('Vote for condemnation'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Magister of Worth'], ['Scenario Bear']),
            zone('P2', 'graveyard', ['Scenario Ogre', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });

    it('magister-of-worth-grace — Magister of Worth returns every creature card', () => {
      expect(
        play('Magister of Worth', {
          seats: {
            P1: {
              hand: ['Magister of Worth'],
              battlefield: [...lands('Plains', 3), ...lands('Swamp', 3)],
              graveyard: ['Scenario Bear', 'Island'],
            },
            P2: { battlefield: ['Scenario Ogre'], graveyard: ['Scenario Imp'] },
          },
          script: [
            cast('Magister of Worth'),
            P1('Vote for grace'),
            P2('Vote for grace'),
            P3('Vote for grace'),
            P4('Vote for condemnation'),
          ],

          expect: [
            zone('P1', 'battlefield', ['Magister of Worth', 'Scenario Bear']),
            zone('P1', 'graveyard', ['Island']),
            zone('P2', 'battlefield', ['Scenario Ogre', 'Scenario Imp']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('villainous choices', () => {
    it("great-intelligences-plan-discard — Great Intelligence's Plan makes them discard", () => {
      expect(
        play("Great Intelligence's Plan", {
          seats: {
            P1: {
              hand: ["Great Intelligence's Plan"],
              battlefield: [...lands('Island', 3), ...lands('Swamp', 3)],
            },
            P2: { hand: ['Island', 'Swamp', 'Forest'] },
          },
          script: [
            cast("Great Intelligence's Plan", 'P2'),
            P2('/^They discard/'),
            P2('Discard Island'),
            P2('Discard Swamp'),
          ],

          expect: [zone('P2', 'graveyard', ['Island', 'Swamp', 'Forest'])],
        }),
      ).toEqual([]);
    });

    it('davros-dalek-creator-choices — Davros, Dalek Creator asks only who lost 3 life', () => {
      expect(
        play('Davros, Dalek Creator', {
          seats: {
            P1: { battlefield: ['Davros, Dalek Creator'], libraryTop: ['Swamp'] },
            P2: { hand: ['Island'] },
            P3: { hand: ['Forest'] },
          },
          script: [attack('P2'), P2('/^You draw a card/')],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          expect: [
            life('P2', 37),
            zone('P1', 'hand', ['Swamp']),
            zone('P2', 'hand', ['Island']),
            zone('P3', 'hand', ['Forest']),
          ],
        }),
      ).toEqual([]);
      expect(count('Dalek')).toBe(1);
    });

    it('davros-dalek-creator-quiet — Davros, Dalek Creator does nothing when nobody lost 3 life', () => {
      expect(
        play('Davros, Dalek Creator', {
          seats: { P1: { battlefield: ['Davros, Dalek Creator'] }, P2: { hand: ['Island'] } },
          script: [],
          ...END_STEP,
          expect: [zone('P2', 'hand', ['Island'])],
        }),
      ).toEqual([]);
      expect(count('Dalek')).toBe(0);
    });

    it('sycorax-commander-each — Sycorax Commander asks each opponent', () => {
      expect(
        play('Sycorax Commander', {
          seats: {
            P1: {
              hand: ['Sycorax Commander'],
              battlefield: [...lands('Swamp', 2), ...lands('Mountain', 2)],
            },
            P2: { hand: ['Island', 'Island', 'Island'], libraryTop: ['Forest', 'Plains', 'Swamp'] },
            P3: { hand: ['Swamp', 'Swamp'] },
          },
          script: [
            cast('Sycorax Commander'),
            P2('/discards? all/'),
            P2('Discard Island'),
            P2('Discard Island'),
            P3('/deals damage/'),
            P4('/deals damage/'),
          ],

          expect: [
            zone('P2', 'hand', ['Forest', 'Plains'], ['Swamp', 'Island']),
            life('P2', 40),
            life('P3', 38),
            life('P4', 40),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('quoted abilities', () => {
    it('rabid-attack-each — Rabid Attack gives each chosen creature its own trigger', () => {
      expect(
        play('Rabid Attack', {
          seats: {
            P1: {
              hand: ['Rabid Attack', 'Scenario Doom'],
              battlefield: ['Scenario Bear', 'Scenario Ogre', ...lands('Swamp', 3)],
              libraryTop: ['Island'],
            },
          },
          script: [
            cast('Rabid Attack'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Ogre'),
            PASS,
            cast('Scenario Doom', 'Scenario Bear'),
          ],

          expect: [stats('Scenario Ogre', 4, 3), zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });

    it("legolas-quick-reflexes-tapped — Legolas's Quick Reflexes deals damage when it becomes tapped", () => {
      expect(
        play("Legolas's Quick Reflexes", {
          seats: {
            P1: {
              hand: ["Legolas's Quick Reflexes", 'Scenario Tap'],
              battlefield: ['Scenario Ogre', ...lands('Forest', 2)],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            cast("Legolas's Quick Reflexes", 'Scenario Ogre'),

            cast('Scenario Tap', 'Scenario Ogre'),
            P1('Target Scenario Bear'),
          ],

          expect: [zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
  });

  describe('for one turn', () => {
    it('rionya-fire-dancer-copies — Rionya, Fire Dancer counts the spells cast this turn', () => {
      expect(
        play('Rionya, Fire Dancer', {
          seats: {
            P1: {
              hand: ['Scenario Study'],
              libraryTop: ['Scenario Doom'],
              battlefield: ['Rionya, Fire Dancer', 'Scenario Bear', 'Island'],
            },
          },
          script: [cast('Scenario Study'), attack('P2', 'P2', 'P2', 'P2')],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          expect: [life('P2', 31)],
        }),
      ).toEqual([]);
      expect(count('Scenario Bear')).toBe(1);
    });

    it('salvation-swan-flying-counter — Salvation Swan returns it with a flying counter', () => {
      expect(
        play('Salvation Swan', {
          seats: {
            P1: { hand: ['Salvation Swan'], battlefield: ['Scenario Bear', ...lands('Plains', 4)] },
          },
          script: [cast('Salvation Swan'), P1('Target Scenario Bear')],
          ...END_STEP,
          expect: [{ keywords: { card: 'Scenario Bear', player: 'P1', has: ['flying'] } }],
        }),
      ).toEqual([]);
    });

    it('astral-slide-cycles — Astral Slide exiles a creature until the next end step', () => {
      expect(
        play('Astral Slide', {
          seats: {
            P1: {
              hand: ['Scenario Dog'],
              libraryTop: ['Scenario Doom'],
              battlefield: ['Astral Slide', 'Scenario Greeter', 'Plains'],
            },
          },
          script: [P1('/Cycl.*Scenario Dog|Scenario Dog.*[Cc]ycl/'), YES],
          ...END_STEP,
          expect: [life('P1', 41), zone('P1', 'battlefield', ['Scenario Greeter'])],
        }),
      ).toEqual([]);
    });

    it('determined-iteration-no-token — Determined Iteration does nothing without a creature token', () => {
      expect(
        play('Determined Iteration', {
          seats: { P1: { battlefield: ['Determined Iteration', 'Scenario Bear'] } },
          script: [attack('P2')],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          expect: [life('P2', 38)],
        }),
      ).toEqual([]);
      expect(count('Scenario Bear')).toBe(1);
    });

    it('bleeding-effect-graveyard — Bleeding Effect reads keywords in your graveyard', () => {
      expect(
        play('Bleeding Effect', {
          seats: {
            P1: { battlefield: ['Bleeding Effect', 'Scenario Bear'], graveyard: ['Scenario Imp'] },
            P2: { graveyard: ['Scenario Bear'] },
          },
          script: [attack('P2')],
          ...COMBAT,
          expect: [
            {
              keywords: {
                card: 'Scenario Bear',
                player: 'P1',
                has: ['flying'],
                lacks: ['trample'],
              },
            },
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('Role tokens', () => {
    it('role-adventures — Price of Beauty and Guard Change attach their Role', () => {
      for (const [name, face, land, size] of [
        ['Conceited Witch // Price of Beauty', 'Price of Beauty', 'Swamp', 3],
        ['Ferocious Werefox // Guard Change', 'Guard Change', 'Forest', 3],
      ] as const)
        expect(
          play(name, {
            seats: { P1: { hand: [name], battlefield: ['Scenario Bear', ...lands(land, 2)] } },
            script: [P1(`/^Cast ${face}/`, ['Scenario Bear'])],
            expect: [stats('Scenario Bear', size, size), zone('P1', 'exile', [name])],
          }),
        ).toEqual([]);
    });

    it('newest-role-stays — a second Role from the same player replaces the first', () => {
      expect(
        play('Monstrous Rage', {
          seats: {
            P1: {
              hand: ['Monstrous Rage', 'Royal Treatment'],
              battlefield: ['Scenario Bear', 'Mountain', 'Forest'],
            },
          },
          script: [
            cast('Monstrous Rage', 'Scenario Bear'),
            PASS,
            cast('Royal Treatment', 'Scenario Bear'),
          ],

          expect: [stats('Scenario Bear', 5, 3)],
        }),
      ).toEqual([]);
      expect([count('Monster'), count('Royal')]).toEqual([0, 1]);
    });

    it('spellbook-vendor-pays — Spellbook Vendor attaches a Sorcerer Role when paid', () => {
      expect(
        play('Spellbook Vendor', {
          seats: { P1: { battlefield: ['Spellbook Vendor', 'Plains'] } },
          script: [P1('/^Pay /'), attack('P2'), P1('/on top/')],
          ...COMBAT,
          expect: [life('P2', 37)],
        }),
      ).toEqual([]);
      expect(count('Sorcerer')).toBe(1);
    });
  });

  describe('or otherwise', () => {
    it('giant-opportunity-giant — Giant Opportunity makes the Giant for two Foods', () => {
      expect(
        play('Giant Opportunity', {
          seats: {
            P1: {
              hand: ['Scenario Snack', 'Scenario Snack', 'Giant Opportunity'],
              battlefield: [...lands('Forest', 5)],
            },
          },
          script: [
            cast('Scenario Snack'),
            cast('Scenario Snack'),
            cast('Giant Opportunity'),
            P1('Sacrifice Food'),
            P1('Sacrifice Food'),
          ],

          expect: [stats('Giant', 7, 7)],
        }),
      ).toEqual([]);
      expect(count('Food')).toBe(0);
    });

    it('giant-opportunity-declines — Giant Opportunity makes three Foods when you decline', () => {
      expect(
        play('Giant Opportunity', {
          seats: {
            P1: {
              hand: ['Scenario Snack', 'Scenario Snack', 'Giant Opportunity'],
              battlefield: [...lands('Forest', 5)],
            },
          },
          script: [
            cast('Scenario Snack'),
            cast('Scenario Snack'),
            cast('Giant Opportunity'),
            P1("Don't sacrifice"),
          ],

          expect: [],
        }),
      ).toEqual([]);
      expect([count('Food'), count('Giant')]).toEqual([5, 0]);
    });

    it("pippins-bravery-no-food — Pippin's Bravery gives +2/+2 without a Food", () => {
      expect(
        play("Pippin's Bravery", {
          seats: { P1: { hand: ["Pippin's Bravery"], battlefield: ['Scenario Bear', 'Forest'] } },
          script: [cast("Pippin's Bravery", 'Scenario Bear')],

          expect: [stats('Scenario Bear', 4, 4)],
        }),
      ).toEqual([]);
    });

    it('mole-module-mills — Mole Module puts a milled permanent card onto the battlefield', () => {
      expect(
        play('Mole Module', {
          seats: {
            P1: {
              battlefield: ['Mole Module', 'Scenario Bear'],
              libraryTop: ['Scenario Study', 'Scenario Ogre', 'Scenario Bolt', 'Scenario Doom'],
            },
          },
          script: [P1('/^Mole Module: /'), attack('P2'), P1('/Scenario Ogre/')],
          ...COMBAT,
          expect: [
            life('P2', 34),
            zone('P1', 'battlefield', ['Scenario Ogre']),
            zone('P1', 'graveyard', ['Scenario Study', 'Scenario Bolt', 'Scenario Doom']),
          ],
        }),
      ).toEqual([]);
    });

    it('kona-untapped — Kona, Rescue Beastie does nothing while untapped', () => {
      expect(
        play('Kona, Rescue Beastie', {
          seats: { P1: { hand: ['Scenario Bear'], battlefield: ['Kona, Rescue Beastie'] } },
          script: [attack('__no_attack__')],
          continue: { throughCombat: true, toPostcombatMain: true },
          expect: [zone('P1', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('stirring-hopesinger-player — Stirring Hopesinger ignores a spell that targets a player', () => {
      expect(
        play('Stirring Hopesinger', {
          seats: {
            P1: { hand: ['Scenario Bolt'], battlefield: ['Stirring Hopesinger', 'Mountain'] },
          },
          script: [cast('Scenario Bolt', 'P2')],

          expect: [stats('Stirring Hopesinger', 1, 3)],
        }),
      ).toEqual([]);
    });
  });
});
