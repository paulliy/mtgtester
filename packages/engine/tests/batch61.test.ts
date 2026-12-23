/**
 * Batch 61 readings:
 * - choices several players make: sacrificing for an effect, putting cards from hand.
 * - amounts: half a count, cards exiled this way, creatures that died this turn, divided counters.
 * - returns to hand that choose or draw lots, and short one-shot instructions.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch61-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Desecration Demon'),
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
  creature('Scenario Mourner', 'Human', '1', 'Whenever a creature dies, you gain 1 life.'),
  creature('Scenario Giant', 'Giant', '5'),
  spell(
    'Scenario Census',
    'Enchantment',
    'Whenever one or more +1/+1 counters are put on another creature you control, if you control a creature with power 5 or greater, you gain 1 life.',
  ),
  creature('Scenario Citizen', 'Human', '1'),
  creature('Scenario Rogue', 'Villain', '1'),
  creature('Scenario Roc', 'Bird', '2', 'Flying'),
  creature('Scenario Schemer', 'Human', '2', '{T}: This creature connives.'),
  { ...creature('Scenario Hybrid', 'Beast', '3'), manaCost: '{R}{G}' },
  spell('Scenario Idol', 'Artifact', ''),
  spell('Scenario Shrine', 'Enchantment — Shrine', ''),
  spell('Scenario Rally', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Sweep', 'Instant', 'Destroy all creatures.'),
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
    'batch61.test.ts',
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
const COMBAT_TO_END = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
};
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

describe('batch 61', () => {
  it('batch61-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch61-refusals', () => {
    for (const text of [
      // Who sacrificed is not carried to the result.
      'At the beginning of each combat, any opponent may sacrifice a creature of their choice. If a player does, that player draws a card.',
      // Nothing was exiled to count.
      'When this creature enters, draw X cards, where X is the number of creatures exiled this way.',
      // A counter with rules of its own that the engine does not know.
      'When this creature enters, put a hone counter on a creature you control.',
      // No event player for "that player".
      'When this creature enters, that player may put a creature card from their hand onto the battlefield.',
      // The two amounts differ, which one instruction can't say.
      'When this creature enters, it deals 1 damage to each opponent and 2 damage to each creature your opponents control.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('choices of several players', () => {
    it('desecration-demon-choices — Desecration Demon grows once however many opponents sacrifice', () => {
      const run = (script: unknown[], size: number, p2Life: number) =>
        play('Desecration Demon', {
          seats: {
            P1: { battlefield: ['Desecration Demon'] },
            P2: { battlefield: ['Scenario Bear'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script,
          continue: { throughCombat: true },
          expect: [stats('Desecration Demon', size, size), life('P2', p2Life)],
        });
      const P3 = (choose: string) => ({ player: 'P3', choose });
      expect(run([P2('Sacrifice Scenario Bear'), P3('Sacrifice Scenario Ogre')], 7, 40)).toEqual(
        [],
      );
      expect(
        run([P2("Don't sacrifice"), P3("Don't sacrifice"), P1('Declare attackers', ['P2'])], 6, 34),
      ).toEqual([]);
    });

    it('Desecration Demon — the opponents sacrifice together, so each one sees the other die', () => {
      expect(
        play('Desecration Demon', {
          seats: {
            P1: { battlefield: ['Desecration Demon'] },
            P2: { battlefield: ['Scenario Mourner'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script: [
            P2('Sacrifice Scenario Mourner'),
            { player: 'P3', choose: 'Sacrifice Scenario Ogre' },
            P2('Scenario Mourner: Whenever a creature dies, you gain 1 life.'),
          ],
          continue: { throughCombat: true },
          expect: [stats('Desecration Demon', 7, 7), life('P2', 42)],
        }),
      ).toEqual([]);
    });

    it('clackbridge-troll — Clackbridge Troll gains life and draws when fed', () => {
      expect(
        play('Clackbridge Troll', {
          seats: {
            P1: { battlefield: ['Clackbridge Troll'], libraryTop: ['Island'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P2('Sacrifice Scenario Bear')],
          continue: { throughCombat: true },
          expect: [life('P1', 43), life('P2', 40), zone('P1', 'hand', ['Island'])],
        }),
      ).toEqual([]);
    });

    it('tempting-wurm — Tempting Wurm lets each opponent put any number of permanent cards', () => {
      expect(
        play('Tempting Wurm', {
          seats: {
            P1: {
              hand: ['Tempting Wurm', 'Scenario Giant'],
              battlefield: ['Forest', 'Forest'],
            },
            P2: { hand: ['Scenario Bear', 'Scenario Idol', 'Scenario Doom'] },
          },
          script: [P1('/^Cast Tempting Wurm/'), P2('/Scenario Bear/'), P2('/Scenario Idol/')],
          expect: [
            zone('P2', 'battlefield', ['Scenario Bear', 'Scenario Idol']),
            zone('P2', 'hand', ['Scenario Doom']),
            zone('P1', 'hand', ['Scenario Giant']),
          ],
        }),
      ).toEqual([]);
    });

    it('braids-conjurer-adept — Braids, Conjurer Adept offers the upkeep to that player only', () => {
      expect(
        play('Braids, Conjurer Adept', {
          seats: {
            P1: { battlefield: ['Braids, Conjurer Adept'], hand: ['Scenario Giant'] },
            P2: { hand: ['Scenario Ogre'] },
          },
          script: [P2('/Scenario Ogre/')],
          continue: { throughUpkeeps: 1 },
          expect: [
            zone('P2', 'battlefield', ['Scenario Ogre']),
            zone('P1', 'hand', ['Scenario Giant']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('divided counters', () => {
    it('storm-the-seedcore-lost-share — Storm the Seedcore loses the share of a target that left', () => {
      expect(
        play('Storm the Seedcore', {
          seats: {
            P1: {
              hand: ['Storm the Seedcore'],
              battlefield: ['Scenario Bear', 'Scenario Ogre', ...lands('Forest', 4)],
            },
            P2: { hand: ['Scenario Doom'], battlefield: ['Swamp'] },
          },
          script: [
            P1('/^Cast Storm the Seedcore/'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Ogre'),
            P1('/^1$/'),
            P2('/^Cast Scenario Doom/', ['Scenario Ogre']),
          ],
          expect: [stats('Scenario Bear', 3, 3), zone('P1', 'graveyard', ['Scenario Ogre'])],
        }),
      ).toEqual([]);
    });

    it('storm-the-seedcore-together — Storm the Seedcore puts every counter on at once', () => {
      expect(
        play('Storm the Seedcore', {
          seats: {
            P1: {
              hand: ['Storm the Seedcore'],
              battlefield: [
                'Scenario Bear',
                'Scenario Ogre',
                'Scenario Census',
                ...lands('Forest', 4),
              ],
            },
          },
          script: [
            P1('/^Cast Storm the Seedcore/'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Ogre'),
            P1('/^1$/'),
            P1('/^Scenario Census: Whenever/'),
          ],
          // The Bear's trigger already sees the 6/6 Ogre, so both creatures' triggers happen.
          expect: [stats('Scenario Bear', 3, 3), stats('Scenario Ogre', 6, 6), life('P1', 42)],
        }),
      ).toEqual([]);
    });

    it('quirion-beastcaller-dies — Quirion Beastcaller hands on the counters it had', () => {
      expect(
        play('Quirion Beastcaller', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: [
                { card: 'Quirion Beastcaller', counters: { '+1/+1': 3 } },
                'Scenario Bear',
                'Swamp',
              ],
            },
          },
          script: [
            P1('/^Cast Scenario Doom/', ['Quirion Beastcaller']),
            P1('Target Scenario Bear'),
          ],
          expect: [stats('Scenario Bear', 5, 5)],
        }),
      ).toEqual([]);
    });
  });

  describe('counting what happened', () => {
    it('grey-host-reinforcements — Grey Host Reinforcements counts only the creature cards', () => {
      expect(
        play('Grey Host Reinforcements', {
          seats: {
            P1: { hand: ['Grey Host Reinforcements'], battlefield: lands('Plains', 6) },
            P2: { graveyard: ['Scenario Bear', 'Scenario Ogre', 'Island'] },
          },
          script: [
            P1('/^Cast Grey Host Reinforcements/'),
            P1('/^Targets for Grey Host Reinforcements/', ['P2']),
          ],
          expect: [
            {
              counters: {
                card: 'Grey Host Reinforcements',
                player: 'P1',
                counter: '+1/+1',
                equals: 2,
              },
            },
            zone('P2', 'exile', ['Scenario Bear', 'Scenario Ogre', 'Island']),
          ],
        }),
      ).toEqual([]);
    });

    it('caller-of-the-claw-tokens — Caller of the Claw ignores tokens, Fresh Meat counts them', () => {
      const run = (card: string) =>
        play(card, {
          seats: {
            P1: {
              hand: ['Scenario Rally', 'Scenario Sweep', card],
              battlefield: ['Scenario Bear', ...lands('Forest', 6)],
            },
          },
          script: [
            P1('/^Cast Scenario Rally/'),
            P1('Pass priority'),
            P1('/^Cast Scenario Sweep/'),
            P1('Pass priority'),
            P1(`/^Cast ${card}/`),
          ],
          expect: [zone('P1', 'graveyard', ['Scenario Bear'])],
        });
      expect(run('Caller of the Claw')).toEqual([]);
      expect(count('Bear')).toBe(1);
      expect(run('Fresh Meat')).toEqual([]);
      expect(count('Beast')).toBe(3);
    });

    it("lilianas-standard-bearer — Liliana's Standard Bearer draws for creatures that died under your control", () => {
      expect(
        play("Liliana's Standard Bearer", {
          seats: {
            P1: {
              hand: ['Scenario Sweep', "Liliana's Standard Bearer"],
              battlefield: ['Scenario Bear', 'Scenario Ogre', ...lands('Swamp', 4)],
              libraryTop: ['Island', 'Plains', 'Mountain'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            P1('/^Cast Scenario Sweep/'),
            P1('Pass priority'),
            P1("/^Cast Liliana's Standard Bearer/"),
          ],
          expect: [zone('P1', 'hand', ['Island', 'Plains'], ['Mountain'])],
        }),
      ).toEqual([]);
    });

    it('priest-of-the-crossing — Priest of the Crossing adds a counter for each death this turn', () => {
      expect(
        play('Priest of the Crossing', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Priest of the Crossing', 'Scenario Bear', 'Scenario Ogre', 'Swamp'],
            },
          },
          script: [
            P1('/^Cast Scenario Doom/', ['Scenario Bear']),
            P1('Declare attackers', ['__no_attack__', '__no_attack__']),
          ],
          ...COMBAT_TO_END,
          expect: [stats('Scenario Ogre', 4, 4)],
        }),
      ).toEqual([]);
    });
  });

  describe('conditions about what you control', () => {
    it('dire-tactics-with-human — Dire Tactics costs no life while you control a Human', () => {
      expect(
        play('Dire Tactics', {
          seats: {
            P1: {
              hand: ['Dire Tactics'],
              battlefield: ['Scenario Citizen', 'Plains', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Giant'] },
          },
          script: [P1('/^Cast Dire Tactics/', ['Scenario Giant'])],
          expect: [life('P1', 40), zone('P2', 'exile', ['Scenario Giant'])],
        }),
      ).toEqual([]);
    });

    it("the-spots-portal-with-villain — The Spot's Portal costs no life while you control a Villain", () => {
      expect(
        play("The Spot's Portal", {
          seats: {
            P1: {
              hand: ["The Spot's Portal"],
              battlefield: ['Scenario Rogue', ...lands('Swamp', 3)],
            },
            P2: { battlefield: ['Scenario Giant'] },
          },
          script: [P1("/^Cast The Spot's Portal/", ['Scenario Giant'])],
          expect: [life('P1', 40), zone('P2', 'library', ['Scenario Giant'])],
        }),
      ).toEqual([]);
    });
  });

  describe('one-shot instructions', () => {
    it('jeskai-barricade — Jeskai Barricade returns another creature, never itself', () => {
      expect(
        play('Jeskai Barricade', {
          seats: {
            P1: {
              hand: ['Jeskai Barricade'],
              battlefield: ['Scenario Bear', 'Plains', 'Plains'],
            },
          },
          script: [P1('/^Cast Jeskai Barricade/'), P1('/^(Yes|Use)/')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'battlefield', ['Jeskai Barricade']),
          ],
        }),
      ).toEqual([]);
    });

    it('treeguard-duo — Treeguard Duo counts itself in the bonus', () => {
      expect(
        play('Treeguard Duo', {
          seats: {
            P1: {
              hand: ['Treeguard Duo'],
              battlefield: ['Scenario Bear', ...lands('Forest', 4)],
            },
          },
          script: [
            P1('/^Cast Treeguard Duo/'),
            P1('/^Targets for Treeguard Duo/', ['Scenario Bear']),
          ],
          expect: [
            stats('Scenario Bear', 4, 4),
            { keywords: { card: 'Scenario Bear', player: 'P1', has: ['vigilance'] } },
          ],
        }),
      ).toEqual([]);
    });

    it('rooftop-assassin — Rooftop Assassin destroys only a damaged creature an opponent controls', () => {
      expect(
        play('Rooftop Assassin', {
          seats: {
            P1: {
              hand: ['Rooftop Assassin', 'Scenario Shock'],
              battlefield: ['Scenario Ogre', ...lands('Swamp', 6)],
            },
            P2: { battlefield: ['Scenario Giant', 'Scenario Bear'] },
          },
          script: [
            P1('/^Cast Scenario Shock/', ['Scenario Giant']),
            P1('Pass priority'),
            P1('/^Cast Rooftop Assassin/'),
          ],
          expect: [
            zone('P2', 'graveyard', ['Scenario Giant']),
            zone('P2', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });

    it('ravnica-at-war — Ravnica at War exiles only multicolored permanents', () => {
      expect(
        play('Ravnica at War', {
          seats: {
            P1: { hand: ['Ravnica at War'], battlefield: lands('Plains', 4) },
            P2: { battlefield: ['Scenario Hybrid', 'Scenario Idol'] },
          },
          script: [P1('/^Cast Ravnica at War/')],
          expect: [
            zone('P2', 'exile', ['Scenario Hybrid']),
            zone('P2', 'battlefield', ['Scenario Idol']),
          ],
        }),
      ).toEqual([]);
    });

    it("atraxas-fall — Atraxa's Fall can't target a creature without flying", () => {
      const run = (target: string) => () =>
        play("Atraxa's Fall", {
          seats: {
            P1: { hand: ["Atraxa's Fall"], battlefield: lands('Forest', 2) },
            P2: { battlefield: ['Scenario Roc', 'Scenario Bear', 'Scenario Idol'] },
          },
          script: [P1("/^Cast Atraxa's Fall/", [target])],
          expect: [zone('P2', 'graveyard', [target])],
        });
      expect(run('Scenario Roc')()).toEqual([]);
      expect(run('Scenario Idol')()).toEqual([]);
      expect(run('Scenario Bear')).toThrow();
    });

    it("hondens — Honden of Night's Reach discards one card for each Shrine", () => {
      expect(
        play("Honden of Night's Reach", {
          seats: {
            P1: { battlefield: ["Honden of Night's Reach", 'Scenario Shrine'] },
            P2: { hand: ['Scenario Bear', 'Scenario Ogre', 'Scenario Giant'] },
          },
          script: [
            P1("/^Targets for Honden of Night's Reach/", ['P2']),
            P2('/Discard Scenario Bear/'),
            P2('/Discard Scenario Ogre/'),
          ],
          continue: { throughUpkeeps: 4 },
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Ogre']),
            zone('P2', 'hand', ['Scenario Giant']),
          ],
        }),
      ).toEqual([]);
    });

    it("praetors-counsel — Praetor's Counsel returns every card and lifts the hand limit", () => {
      expect(
        play("Praetor's Counsel", {
          seats: {
            P1: {
              hand: ["Praetor's Counsel"],
              battlefield: lands('Forest', 8),
              graveyard: [...lands('Island', 5), ...lands('Swamp', 5)],
            },
          },
          script: [P1("/^Cast Praetor's Counsel/")],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
          expect: [
            zone('P1', 'exile', ["Praetor's Counsel"]),
            zone('P1', 'hand', [...lands('Island', 5), ...lands('Swamp', 5)]),
          ],
        }),
      ).toEqual([]);
    });
  });

  it('connive-after-leaving — Iron Monger, Sadistic Tycoon sees a creature that left before it connived', () => {
    expect(
      play('Iron Monger, Sadistic Tycoon', {
        seats: {
          P1: {
            hand: ['Island', 'Scenario Doom'],
            battlefield: ['Iron Monger, Sadistic Tycoon', 'Scenario Schemer', 'Swamp'],
            libraryTop: ['Forest'],
          },
        },
        script: [
          P1('/Scenario Schemer/'),
          P1('/^Cast Scenario Doom/', ['Scenario Schemer']),
          P1('/Discard Island/'),
        ],
        expect: [stats('Iron Monger, Sadistic Tycoon', 3, 3), zone('P1', 'hand', ['Forest'])],
      }),
    ).toEqual([]);
  });

  it('beorn-and-beanstalk-wurm — Till and Tend and Plant Beans each allow one more land', () => {
    for (const [name, face] of [
      ['Beorn, Reluctant Host // Till and Tend', 'Till and Tend'],
      ['Beanstalk Wurm // Plant Beans', 'Plant Beans'],
    ] as const)
      expect(
        play(name, {
          seats: { P1: { hand: [name, 'Island', 'Swamp'], battlefield: lands('Forest', 2) } },
          script: [P1('/^Play Island/'), P1(`/^Cast ${face}/`), P1('/^Play Swamp/')],
          expect: [zone('P1', 'battlefield', ['Island', 'Swamp']), zone('P1', 'exile', [name])],
        }),
      ).toEqual([]);
  });

  it('hare-raising-counts-your-creatures — Pollen-Shield Hare // Hare Raising', () => {
    expect(
      play('Pollen-Shield Hare // Hare Raising', {
        seats: {
          P1: {
            hand: ['Pollen-Shield Hare // Hare Raising'],
            battlefield: ['Scenario Bear', 'Scenario Ogre', 'Forest'],
          },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [P1('/^Cast Hare Raising/', ['Scenario Bear'])],
        expect: [
          stats('Scenario Bear', 4, 4),
          { keywords: { card: 'Scenario Bear', player: 'P1', has: ['vigilance'] } },
          zone('P1', 'exile', ['Pollen-Shield Hare // Hare Raising']),
        ],
      }),
    ).toEqual([]);
  });
});
