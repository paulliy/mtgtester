/**
 * Batch 63 readings, mostly choices that several players make:
 * - tempting offers, "loses 3 life unless …" and damage any player may take.
 * - creature types, odd or even, and what each player keeps.
 * - counts taken from other players, attachments, revealed cards and this turn's tokens.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { EngineState } from '../src/state/types';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch63-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Priest of the Blessed Graf'),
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
  creature('Scenario Giant', 'Giant', '5'),
  { ...creature('Scenario Elf', 'Elf', '1'), manaCost: '{G}' },
  creature('Scenario Vampire', 'Vampire'),
  creature('Scenario Rogue', 'Rogue'),
  { ...creature('Scenario Hybrid', 'Beast'), manaCost: '{R}{G}' },
  creature('Scenario Seer', 'Wizard', '1', '{0}: Draw a card.'),
  { ...creature('Scenario Mammoth', 'Elephant', '4'), manaCost: '{3}{G}' },
  creature('Scenario Dredger', 'Zombie', '1', 'Dredge 5'),
  spell('Scenario Idol', 'Artifact', ''),
  spell(
    'Scenario Greeter',
    'Enchantment',
    'Whenever one or more creatures enter, you gain 1 life.',
  ),
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rally', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Theft', 'Sorcery', 'Gain control of target creature.'),
  spell(
    'Scenario Muse',
    'Enchantment',
    "Untap all permanents you control during each other player's untap step.",
  ),
  spell(
    'Scenario Frost',
    'Sorcery',
    "Tap target creature. It doesn't untap during its controller's next untap step.",
  ),
  spell('Scenario Crush', 'Instant', 'Destroy target permanent.'),
  { ...spell('Scenario Battle', 'Battle — Siege', '', '{2}'), defense: '3' },
  { name: 'Scenario Grove', typeLine: 'Land', oracleText: '{T}: Add {G}.' },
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
    'batch63.test.ts',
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
const PASS = P1('Pass priority');

const P3 = (choose: string) => ({ ...P1(choose), player: 'P3' });
const P4 = (choose: string) => ({ ...P1(choose), player: 'P4' });
const END_STEP = { toEndStep: true };

describe('batch 63', () => {
  it('batch63-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch63-refusals', () => {
    for (const text of [
      // Nobody was offered anything, so nobody "does".
      'When this creature enters, for each opponent who does, create a Treasure token.',
      'When this creature enters, if no one does, draw three cards.',
      // Nothing was put anywhere.
      'When this creature enters, return them to the battlefield tapped.',
      // The sacrificed creature is only named by its power and toughness.
      'At the beginning of your end step, you may sacrifice a creature. If you do, exile it.',
      // An offer nobody else can carry out alone.
      'When this creature enters, each opponent may shuffle their library. For each opponent who does, draw a card.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('offers and ways out', () => {
    it('tempt-with-bunnies — both halves of the reward count each opponent who accepts', () => {
      expect(
        play('Tempt with Bunnies', {
          seats: {
            P1: { hand: ['Tempt with Bunnies'], battlefield: lands('Plains', 3) },
            P2: { libraryTop: ['Swamp'] },
          },
          script: [cast('Tempt with Bunnies'), P2('Accept'), P3('Accept'), P4('Decline')],
          expect: [zone('P2', 'hand', ['Swamp']), zone('P4', 'battlefield', [], ['Rabbit'])],
        }),
      ).toEqual([]);
      expect([count('Rabbit'), count('Rabbit', 'P2'), count('Rabbit', 'P3')]).toEqual([3, 1, 1]);
      expect(lastRun!.engine.getState().players[0]!.hand).toHaveLength(3);
    });

    it('tempt-with-bunnies-refused — with no takers there is no reward', () => {
      expect(
        play('Tempt with Bunnies', {
          seats: { P1: { hand: ['Tempt with Bunnies'], battlefield: lands('Plains', 3) } },
          script: [cast('Tempt with Bunnies'), P2('Decline'), P3('Decline'), P4('Decline')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Rabbit')).toBe(1);
    });

    it('tempt-offer-one-event — the opponents who accept create their tokens at the same time', () => {
      expect(
        play('Tempt with Bunnies', {
          seats: {
            P1: {
              hand: ['Tempt with Bunnies'],
              battlefield: [...lands('Plains', 3), 'Scenario Greeter'],
            },
          },
          script: [
            cast('Tempt with Bunnies'),
            P2('Accept'),
            P3('Accept'),
            P4('Accept'),
            P1('/^Scenario Greeter/'),
            P1('/^Scenario Greeter/'),
          ],
          // The first Rabbit, the three offered ones, then the reward: three events, not five.
          expect: [life('P1', 43)],
        }),
      ).toEqual([]);
    });

    it('tempting-contract — Tempting Contract makes a Treasure for each opponent who takes one', () => {
      expect(
        play('Tempting Contract', {
          seats: { P1: { battlefield: ['Tempting Contract'] } },
          script: [P2('Accept'), P3('Decline'), P4('Accept')],
          continue: { throughUpkeeps: 4 },
          expect: [],
        }),
      ).toEqual([]);
      expect(['P1', 'P2', 'P3', 'P4'].map((player) => count('Treasure', player))).toEqual([
        2, 1, 0, 1,
      ]);
    });

    it('browbeat-taken — Browbeat draws nothing once a player takes the damage', () => {
      expect(
        play('Browbeat', {
          seats: {
            P1: { hand: ['Browbeat'], battlefield: lands('Mountain', 3), libraryTop: ['Swamp'] },
          },
          script: [
            cast('Browbeat', 'P1'),
            P1('Decline'),
            P2('Take 5 damage'),
            P3('Decline'),
            P4('Decline'),
          ],
          expect: [zone('P1', 'hand', [], ['Swamp']), life('P2', 35), life('P1', 40)],
        }),
      ).toEqual([]);
    });

    it('indulgent-tormentor — Indulgent Tormentor draws only when the opponent gives nothing up', () => {
      for (const [choice, p2Life, drawn] of [
        ['Pay 3 life', 37, false],
        ["Don't", 40, true],
      ] as const) {
        expect(
          play('Indulgent Tormentor', {
            seats: {
              P1: { battlefield: ['Indulgent Tormentor'], libraryTop: ['Swamp'] },
              P2: { battlefield: ['Scenario Bear'] },
            },
            script: [P1('/Indulgent Tormentor/', ['P2']), P2(choice)],
            continue: { throughUpkeeps: 4 },
            expect: [
              life('P2', p2Life),
              zone('P2', 'battlefield', ['Scenario Bear']),
              drawn ? zone('P1', 'hand', ['Swamp']) : zone('P1', 'hand', [], ['Swamp']),
            ],
          }),
        ).toEqual([]);
      }
    });
  });

  describe('chosen types and kinds', () => {
    it('patriarchs-bidding — every chosen type returns for everyone', () => {
      expect(
        play("Patriarch's Bidding", {
          seats: {
            P1: {
              hand: ["Patriarch's Bidding"],
              battlefield: lands('Swamp', 5),
              graveyard: ['Scenario Bear', 'Scenario Ogre', 'Scenario Elf'],
            },
            P2: { graveyard: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [cast("Patriarch's Bidding"), P1('Bear'), P2('Ogre'), P3('Bear'), P4('Bear')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre'], ['Scenario Elf']),
            zone('P2', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
    });

    it('bloodline-bidding — Bloodline Bidding returns only your cards of the type', () => {
      expect(
        play('Bloodline Bidding', {
          seats: {
            P1: {
              hand: ['Bloodline Bidding'],
              battlefield: lands('Swamp', 8),
              graveyard: ['Scenario Bear', 'Scenario Ogre'],
            },
            P2: { graveyard: ['Scenario Bear'] },
          },
          script: [cast('Bloodline Bidding'), P1('Bear')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre']),
            zone('P2', 'battlefield', [], ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });

    it('kindred-summons — Kindred Summons finds as many as you control', () => {
      expect(
        play('Kindred Summons', {
          seats: {
            P1: {
              hand: ['Kindred Summons'],
              battlefield: ['Scenario Bear', 'Scenario Bear', ...lands('Forest', 7)],
              libraryTop: ['Scenario Bear', 'Scenario Ogre', 'Scenario Bear', 'Scenario Bear'],
            },
          },
          script: [cast('Kindred Summons'), P1('Bear')],
          expect: [zone('P1', 'battlefield', [], ['Scenario Ogre'])],
        }),
      ).toEqual([]);
      expect(count('Scenario Bear')).toBe(4);
    });

    it('pact-of-the-serpent — Pact of the Serpent counts the type once, for both halves', () => {
      expect(
        play('Pact of the Serpent', {
          seats: {
            P1: { hand: ['Pact of the Serpent'], battlefield: lands('Swamp', 3) },
            P2: {
              battlefield: ['Scenario Bear', 'Scenario Bear', 'Scenario Ogre'],
              libraryTop: ['Island', 'Plains', 'Mountain'],
            },
          },
          script: [cast('Pact of the Serpent', 'P2'), P1('Bear')],
          expect: [life('P2', 38), zone('P2', 'hand', ['Island', 'Plains'], ['Mountain'])],
        }),
      ).toEqual([]);
    });

    it('peer-pressure-tied — Peer Pressure does nothing when another player ties', () => {
      expect(
        play('Peer Pressure', {
          seats: {
            P1: { hand: ['Peer Pressure'], battlefield: ['Scenario Bear', ...lands('Island', 4)] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Peer Pressure'), P1('Bear')],
          expect: [zone('P2', 'battlefield', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('winding-way — Winding Way takes lands or creatures', () => {
      expect(
        play('Winding Way', {
          seats: {
            P1: {
              hand: ['Winding Way'],
              battlefield: lands('Forest', 2),
              libraryTop: ['Scenario Bear', 'Island', 'Scenario Ogre', 'Swamp'],
            },
          },
          script: [cast('Winding Way'), P1('/creature/i')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'graveyard', ['Island', 'Swamp']),
          ],
        }),
      ).toEqual([]);
    });

    it('mutinous-massacre — Mutinous Massacre takes the creatures of the other parity', () => {
      expect(
        play('Mutinous Massacre', {
          seats: {
            P1: {
              hand: ['Mutinous Massacre'],
              battlefield: [...lands('Swamp', 5), ...lands('Mountain', 2)],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Mammoth'] },
          },
          script: [cast('Mutinous Massacre'), P1('/odd/i')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear']),
            zone('P1', 'battlefield', ['Scenario Mammoth']),
          ],
        }),
      ).toEqual([]);
    });

    it('catastrophe — Catastrophe destroys lands or creatures, not both', () => {
      expect(
        play('Catastrophe', {
          seats: {
            P1: { hand: ['Catastrophe'], battlefield: lands('Plains', 6) },
            P2: { battlefield: ['Scenario Bear', 'Island'] },
          },
          script: [cast('Catastrophe'), P1('/creature/i')],
          expect: [zone('P2', 'battlefield', ['Island'], ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('catastrophe-land-creature — choosing lands still stops a land creature regenerating', () => {
      const run = (mode: string) =>
        play('Catastrophe', {
          seats: {
            P1: {
              hand: ['Catastrophe'],
              battlefield: ['Dryad Arbor', 'Yavimaya Hollow', 'Forest', ...lands('Plains', 6)],
            },
          },
          script: [
            P1('/Yavimaya Hollow.*Regenerate/', ['Dryad Arbor']),
            cast('Catastrophe'),
            P1(mode),
          ],
          expect: [zone('P1', 'graveyard', ['Dryad Arbor'])],
        });
      expect(run('/land/i')).toEqual([]);
      expect(run('/creature/i')).toEqual([]);
    });
  });

  describe('sweeps and what follows them', () => {
    it('deadly-tempest — each player loses life for their own creatures', () => {
      expect(
        play('Deadly Tempest', {
          seats: {
            P1: { hand: ['Deadly Tempest'], battlefield: ['Scenario Bear', ...lands('Swamp', 6)] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [cast('Deadly Tempest')],
          expect: [life('P1', 39), life('P2', 38), life('P3', 40)],
        }),
      ).toEqual([]);
    });

    it('curse-of-thirst — Curse of Thirst counts every Curse on the player', () => {
      expect(
        play('Curse of Thirst', {
          seats: {
            P1: { hand: ['Curse of Thirst', 'Curse of Thirst'], battlefield: lands('Swamp', 10) },
          },
          script: [
            cast('Curse of Thirst', 'P2'),
            cast('Curse of Thirst', 'P2'),
            P1('/Curse of Thirst/'),
          ],
          continue: { throughUpkeeps: 1 },
          expect: [life('P2', 36), life('P3', 40)],
        }),
      ).toEqual([]);
    });

    it('breathe-your-last — Breathe Your Last counts the colors of what it destroyed', () => {
      expect(
        play('Breathe Your Last', {
          seats: {
            P1: { hand: ['Breathe Your Last'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Hybrid'] },
          },
          script: [cast('Breathe Your Last', 'Scenario Hybrid')],
          expect: [life('P1', 42), zone('P2', 'graveyard', ['Scenario Hybrid'])],
        }),
      ).toEqual([]);
    });

    it('deny-the-witch — Deny the Witch counters an ability, and its controller loses life', () => {
      expect(
        play('Deny the Witch', {
          seats: {
            P1: {
              hand: ['Deny the Witch'],
              battlefield: [
                'Scenario Bear',
                'Scenario Bear',
                ...lands('Island', 2),
                ...lands('Swamp', 3),
                ...lands('Plains', 2),
              ],
            },
            P2: { battlefield: ['Scenario Seer'], libraryTop: ['Forest'] },
          },
          script: [
            P2('/Scenario Seer/'),
            P1('/^Cast Deny the Witch/', ['Scenario Seer — {0}: Draw a card.']),
          ],
          expect: [life('P2', 38), zone('P2', 'hand', [], ['Forest'])],
        }),
      ).toEqual([]);
    });

    it('syphon-flesh — Syphon Flesh makes a Zombie for each creature sacrificed', () => {
      expect(
        play('Syphon Flesh', {
          seats: {
            P1: { hand: ['Syphon Flesh'], battlefield: ['Scenario Elf', ...lands('Swamp', 5)] },
            P2: { battlefield: ['Scenario Bear'] },
            P3: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Syphon Flesh')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Elf', 'Zombie', 'Zombie']),
            zone('P2', 'graveyard', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
      expect(count('Zombie')).toBe(2);
    });

    it('descend-upon-the-sinful — the Angel needs delirium', () => {
      for (const [graveyard, angels] of [
        [['Scenario Bear', 'Scenario Idol', 'Island', 'Scenario Study'], 1],
        [['Scenario Bear', 'Scenario Idol', 'Island'], 0],
      ] as const) {
        expect(
          play('Descend upon the Sinful', {
            seats: {
              P1: {
                hand: ['Descend upon the Sinful'],
                battlefield: lands('Plains', 6),
                graveyard,
              },
              P2: { battlefield: ['Scenario Ogre'] },
            },
            script: [cast('Descend upon the Sinful')],
            expect: [zone('P2', 'exile', ['Scenario Ogre'])],
          }),
        ).toEqual([]);
        expect(count('Angel')).toBe(angels);
      }
    });

    it('finale-of-eternity — Finale of Eternity returns creatures only at X 10 or more', () => {
      for (const [x, returns] of [
        [2, false],
        [10, true],
      ] as const)
        expect(
          play('Finale of Eternity', {
            seats: {
              P1: {
                hand: ['Finale of Eternity'],
                battlefield: lands('Swamp', x + 2),
                graveyard: ['Scenario Elf'],
              },
              P2: { battlefield: ['Scenario Bear'] },
            },
            script: [P1(`/^Cast Finale of Eternity.*X ?= ?${x}/`), P1('Target Scenario Bear')],
            expect: [
              zone('P2', 'graveyard', ['Scenario Bear']),
              returns
                ? zone('P1', 'battlefield', ['Scenario Elf'])
                : zone('P1', 'graveyard', ['Scenario Elf']),
            ],
          }),
        ).toEqual([]);
    });

    it('desertion-noncreature — Desertion only counters a spell of another type', () => {
      expect(
        play('Desertion', {
          seats: {
            P1: { hand: ['Desertion'], battlefield: lands('Island', 5) },
            P2: { hand: ['Scenario Study'], battlefield: lands('Island', 1) },
          },
          script: [P2('/^Cast Scenario Study/'), cast('Desertion', 'Scenario Study')],
          expect: [zone('P2', 'graveyard', ['Scenario Study'])],
        }),
      ).toEqual([]);
    });
  });

  describe('graveyards, copies and tokens', () => {
    it('grim-return — Grim Return takes a creature that died this turn from any graveyard', () => {
      expect(
        play('Grim Return', {
          seats: {
            P1: { hand: ['Scenario Doom', 'Grim Return'], battlefield: lands('Swamp', 4) },
            P2: { battlefield: ['Scenario Bear'], graveyard: ['Scenario Ogre'] },
          },
          script: [cast('Scenario Doom', 'Scenario Bear'), cast('Grim Return', 'Scenario Bear')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear']),
            zone('P2', 'graveyard', ['Scenario Ogre'], ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });

    it('increasing-vengeance — Increasing Vengeance copies once, or twice from the graveyard', () => {
      for (const [from, drawn] of [
        ['hand', 2],
        ['graveyard', 3],
      ] as const) {
        expect(
          play('Increasing Vengeance', {
            seats: {
              P1: {
                hand: ['Scenario Study', ...(from === 'hand' ? ['Increasing Vengeance'] : [])],
                ...(from === 'graveyard' ? { graveyard: ['Increasing Vengeance'] } : {}),
                battlefield: lands('Mountain', 6),
              },
            },
            script: [cast('Scenario Study'), cast('Increasing Vengeance', 'Scenario Study')],
            expect: [],
          }),
        ).toEqual([]);
        expect(lastRun!.engine.getState().players[0]!.hand).toHaveLength(drawn);
      }
    });

    it('increasing-devotion — Increasing Devotion makes five, or ten from the graveyard', () => {
      for (const [from, made] of [
        ['hand', 5],
        ['graveyard', 10],
      ] as const) {
        expect(
          play('Increasing Devotion', {
            seats: { P1: { [from]: ['Increasing Devotion'], battlefield: lands('Plains', 9) } },
            script: [cast('Increasing Devotion')],
            expect: [],
          }),
        ).toEqual([]);
        expect(count('Human')).toBe(made);
      }
    });

    it('otterball-antics-from-hand — Otterball Antics adds no counter from hand', () => {
      expect(
        play('Otterball Antics', {
          seats: { P1: { hand: ['Otterball Antics'], battlefield: lands('Island', 2) } },
          script: [cast('Otterball Antics')],
          expect: [stats('Otter', 1, 1)],
        }),
      ).toEqual([]);
    });

    it('jeskai-revelation — the Monks of Jeskai Revelation have prowess', () => {
      expect(
        play('Jeskai Revelation', {
          seats: {
            P1: {
              hand: ['Jeskai Revelation', 'Scenario Study'],
              battlefield: [...lands('Island', 6), 'Mountain', 'Plains'],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [
            P1('/^Cast Jeskai Revelation/', ['Scenario Bear', 'P2']),
            PASS,
            cast('Scenario Study'),
            // Two prowess triggers to order.
            P1('/Monk: Prowess/'),
          ],
          expect: [life('P1', 44), life('P2', 36), zone('P2', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(count('Monk')).toBe(2);
    });

    it('thalisse — Thalisse, Reverent Medium counts this turn’s tokens', () => {
      expect(
        play('Thalisse, Reverent Medium', {
          seats: {
            P1: {
              battlefield: ['Thalisse, Reverent Medium', ...lands('Plains', 1)],
              hand: ['Scenario Rally'],
            },
          },
          script: [cast('Scenario Rally')],
          continue: END_STEP,
          expect: [],
        }),
      ).toEqual([]);
      expect([count('Soldier'), count('Spirit')]).toEqual([2, 2]);
    });

    it('thalisse-spell-copy — a copied creature spell’s token was not created (CR 608.3f)', () => {
      expect(
        play('Thalisse, Reverent Medium', {
          seats: {
            P1: {
              battlefield: ['Thalisse, Reverent Medium', 'Double Down', 'Island'],
              hand: ['Scenario Rogue'],
            },
          },
          script: [cast('Scenario Rogue')],
          continue: END_STEP,
          expect: [{ event: { type: 'spellCopied', count: 1 } }],
        }),
      ).toEqual([]);
      expect([count('Scenario Rogue'), count('Spirit')]).toEqual([2, 0]);
    });

    it('fae-offering-one-event — its three tokens are one creation for Stridehangar Automaton', () => {
      expect(
        play('Fae Offering', {
          seats: {
            P1: {
              battlefield: ['Fae Offering', 'Stridehangar Automaton', ...lands('Island', 2)],
              hand: ['Scenario Bear', 'Scenario Idol'],
            },
          },
          script: [cast('Scenario Bear'), cast('Scenario Idol')],
          continue: END_STEP,
          expect: [],
        }),
      ).toEqual([]);
      expect(['Clue', 'Food', 'Treasure', 'Thopter'].map((name) => count(name))).toEqual([
        1, 1, 1, 1,
      ]);
    });

    it('priest-of-the-blessed-graf-even — Priest of the Blessed Graf makes none when nobody has more', () => {
      expect(
        play('Priest of the Blessed Graf', {
          seats: {
            P1: { battlefield: ['Priest of the Blessed Graf', 'Plains'] },
            P2: { battlefield: ['Island'] },
          },
          script: [],
          continue: END_STEP,
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Spirit')).toBe(0);
    });

    it('mind-into-matter — Mind into Matter allows a permanent of mana value X or less', () => {
      expect(
        play('Mind into Matter', {
          seats: {
            P1: {
              hand: ['Mind into Matter', 'Scenario Bear'],
              battlefield: [...lands('Forest', 2), 'Island'],
            },
          },
          script: [P1('/^Cast Mind into Matter.*X ?= ?1/'), P1('/Scenario Bear/')],
          expect: [{ tapped: { card: 'Scenario Bear', equals: true, player: 'P1' } }],
        }),
      ).toEqual([]);
    });

    it('enter-the-infinite-limit — the maximum comes back on your next turn', () => {
      expect(
        play('Enter the Infinite', {
          seats: {
            P1: {
              hand: ['Enter the Infinite'],
              battlefield: lands('Island', 12),
              libraryTop: ['Swamp'],
            },
          },
          script: [cast('Enter the Infinite'), P1('/Swamp/')],
          expect: [],
        }),
      ).toEqual([]);
      const { players } = lastRun!.engine.getState() as unknown as EngineState;
      expect(players[0]!.noMaximumHandSizeUntilNextTurn).toBe(true);
      expect(players[0]!.library).toHaveLength(1);
    });
  });
});
