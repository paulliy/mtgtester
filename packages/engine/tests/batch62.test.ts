/**
 * Batch 62 readings, mostly of instants and sorceries:
 * - "would die this turn, exile it instead" and "when it dies this turn".
 * - destroying all but what was chosen, and groups measured against a target's power.
 * - turns, untap steps and spells that are skipped or forbidden, and amounts counted per player.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import type { EngineState } from '../src/state/types';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch62-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Adarkar Valkyrie'),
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
  creature('Scenario Dredger', 'Zombie', '1', 'Dredge 5'),
  spell('Scenario Idol', 'Artifact', ''),
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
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
    'batch62.test.ts',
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

describe('batch 62', () => {
  it('batch62-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch62-refusals', () => {
    for (const text of [
      // Nothing named "that creature".
      'When this creature enters, if that creature would die this turn, exile it instead.',
      'When this creature enters, when that creature dies this turn, draw a card.',
      // Nothing was chosen, so there is no rest.
      'When this creature enters, destroy the rest.',
      // The delayed result may not name the dead creature or a target of its own.
      "{T}: Target creature gets +1/+0 until end of turn. When it dies this turn, return it to its owner's hand.",
      '{T}: Target creature gets +1/+0 until end of turn. When it dies this turn, destroy target land.',
      // "Under your control" is a condition the delayed trigger does not check.
      '{T}: Target creature gets +1/+0 until end of turn. When it dies under your control this turn, draw two cards.',
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('would die this turn', () => {
    it('exile-replacement-ends-with-the-turn — Anger of the Gods lets a survivor die next turn', () => {
      expect(
        play('Anger of the Gods', {
          seats: {
            P1: { hand: ['Anger of the Gods'], battlefield: lands('Mountain', 3) },
            P2: { hand: ['Scenario Doom'], battlefield: ['Scenario Giant', 'Swamp'] },
          },
          script: [cast('Anger of the Gods'), P2('/^Cast Scenario Doom/', ['Scenario Giant'])],
          continue: { throughPrecombatMains: 1 },
          end: { turn: 5 },
          expect: [zone('P2', 'graveyard', ['Scenario Giant'])],
        }),
      ).toEqual([]);
    });

    it("red-suns-zenith — Red Sun's Zenith exiles a creature and shuffles itself away", () => {
      expect(
        play("Red Sun's Zenith", {
          seats: {
            P1: { hand: ["Red Sun's Zenith"], battlefield: lands('Mountain', 3) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1("/^Cast Red Sun's Zenith.*X ?= ?2/", ['Scenario Bear'])],
          expect: [
            zone('P2', 'exile', ['Scenario Bear']),
            zone('P1', 'library', ["Red Sun's Zenith"]),
          ],
        }),
      ).toEqual([]);
    });

    it('scorching-dragonfire — Scorching Dragonfire, Combustion Technique and Spikefield Hazard exile', () => {
      for (const [name, land, target] of [
        ['Scorching Dragonfire', 'Mountain', 'Scenario Ogre'],
        ['Combustion Technique', 'Mountain', 'Scenario Bear'],
        ['Spikefield Hazard // Spikefield Cave', 'Mountain', 'Scenario Elf'],
      ] as const)
        expect(
          play(name, {
            seats: {
              P1: { hand: [name], battlefield: lands(land, 2) },
              P2: { battlefield: [target] },
            },
            script: [P1(`/^Cast ${name.split(' // ')[0]!}/`, [target])],
            expect: [zone('P2', 'exile', [target]), zone('P2', 'graveyard', [], [target])],
          }),
          name,
        ).toEqual([]);
    });
  });

  it('spikefield-battle — Spikefield Hazard also exiles a damaged battle that would die', () => {
    expect(
      play('Spikefield Hazard // Spikefield Cave', {
        seats: {
          P1: {
            hand: ['Spikefield Hazard // Spikefield Cave', 'Scenario Crush'],
            battlefield: lands('Mountain', 2),
          },
          P2: { battlefield: [{ card: 'Scenario Battle', counters: { defense: 3 } }] },
        },
        script: [
          { player: 'P2', choose: '/^P3 protects/' },
          P1('/^Cast Spikefield Hazard/', ['Scenario Battle']),
          PASS,
          cast('Scenario Crush', 'Scenario Battle'),
        ],
        expect: [
          zone('P2', 'exile', ['Scenario Battle']),
          zone('P2', 'graveyard', [], ['Scenario Battle']),
        ],
      }),
    ).toEqual([]);
  });

  it('turn-inside-out — Turn Inside Out manifests dread when the creature dies this turn', () => {
    expect(
      play('Turn Inside Out', {
        seats: {
          P1: {
            hand: ['Turn Inside Out', 'Scenario Doom'],
            battlefield: ['Scenario Bear', 'Mountain', 'Swamp'],
            libraryTop: ['Scenario Ogre', 'Island'],
          },
        },
        script: [
          cast('Turn Inside Out', 'Scenario Bear'),
          PASS,
          cast('Scenario Doom', 'Scenario Bear'),
          P1('/Manifest Scenario Ogre/'),
        ],
        expect: [zone('P1', 'graveyard', ['Scenario Bear', 'Island'], ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });

  describe('destroy the rest', () => {
    it('divine-reckoning — Divine Reckoning keeps one creature for each player', () => {
      expect(
        play('Divine Reckoning', {
          seats: {
            P1: {
              hand: ['Divine Reckoning'],
              battlefield: ['Scenario Bear', 'Scenario Ogre', ...lands('Plains', 4)],
            },
            P2: { battlefield: ['Scenario Elf', 'Scenario Giant'] },
          },
          script: [
            cast('Divine Reckoning'),
            P1('/Keep Scenario Ogre/'),
            P2('/Keep Scenario Giant/'),
          ],
          expect: [
            zone('P1', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
            zone('P2', 'battlefield', ['Scenario Giant'], ['Scenario Elf']),
          ],
        }),
      ).toEqual([]);
    });

    it('last-one-standing — Last One Standing leaves one creature', () => {
      expect(
        play('Last One Standing', {
          seats: {
            P1: {
              hand: ['Last One Standing'],
              battlefield: ['Scenario Bear', 'Scenario Bear', 'Swamp', 'Mountain', 'Mountain'],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Bear'] },
          },
          script: [cast('Last One Standing')],
          expect: [],
        }),
      ).toEqual([]);
      expect(count('Scenario Bear') + count('Scenario Bear', 'P2')).toBe(1);
    });

    it('duneblast-none — Duneblast may keep nothing', () => {
      expect(
        play('Duneblast', {
          seats: {
            P1: {
              hand: ['Duneblast'],
              battlefield: [
                ...lands('Swamp', 3),
                ...lands('Plains', 2),
                ...lands('Forest', 2),
                'Scenario Bear',
              ],
            },
          },
          script: [cast('Duneblast'), P1('Keep none')],
          expect: [zone('P1', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });
  });

  it('mandate-of-abaddon — Mandate of Abaddon destroys only lesser power', () => {
    expect(
      play('Mandate of Abaddon', {
        seats: {
          P1: {
            hand: ['Mandate of Abaddon'],
            battlefield: ['Scenario Ogre', 'Scenario Bear', ...lands('Swamp', 4)],
          },
          P2: { battlefield: ['Scenario Ogre', 'Scenario Giant', 'Scenario Elf'] },
        },
        script: [cast('Mandate of Abaddon', 'P1:Scenario Ogre')],
        expect: [
          zone('P1', 'battlefield', ['Scenario Ogre'], ['Scenario Bear']),
          zone('P2', 'battlefield', ['Scenario Ogre', 'Scenario Giant'], ['Scenario Elf']),
        ],
      }),
    ).toEqual([]);
  });

  describe('turns and spells', () => {
    it('time-stretch — Time Stretch queues two extra turns for the target', () => {
      expect(
        play('Time Stretch', {
          seats: { P1: { hand: ['Time Stretch'], battlefield: lands('Island', 10) } },
          script: [cast('Time Stretch', 'P1')],
          expect: [],
        }),
      ).toEqual([]);
      const { extraTurns, currentTurnPlayer } = lastRun!.engine.getState() as unknown as {
        extraTurns: string[];
        currentTurnPlayer: string;
      };
      expect(extraTurns).toEqual([currentTurnPlayer, currentTurnPlayer]);
    });

    it('sleep-lasts-one-untap-step — Sleep ends after that player untaps once', () => {
      expect(
        play('Sleep', {
          seats: {
            P1: { hand: ['Sleep'], battlefield: lands('Island', 4) },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Sleep', 'P2')],
          continue: { throughPrecombatMains: 5 },
          end: { turn: 9 },
          expect: [{ tapped: { card: 'Scenario Bear', equals: false, player: 'P2' } }],
        }),
      ).toEqual([]);
    });

    it('sleep-stolen-creature — Sleep also stops an extra untap in that step after the creature changes hands', () => {
      const steal = (before: unknown[]) =>
        play('Sleep', {
          seats: {
            P1: {
              hand: ['Sleep', 'Scenario Theft'],
              battlefield: [...lands('Island', 5), 'Scenario Muse'],
            },
            P2: { battlefield: [{ card: 'Scenario Bear', tapped: true }] },
          },
          script: [...before, cast('Scenario Theft', 'Scenario Bear')],
          continue: { throughPrecombatMains: 2 },
          end: { turn: 5 },
          expect: [
            {
              tapped: { card: 'Scenario Bear', equals: before.length > 0, player: 'P1' },
            },
          ],
        });
      expect(steal([cast('Sleep', 'P2')])).toEqual([]);
      // Without Sleep the same creature untaps with its new controller's permanents.
      expect(steal([])).toEqual([]);
    });

    it('sleep-keeps-other-bars — a bar on its controller outlasts the one Sleep adds', () => {
      const script = [
        cast('Scenario Frost', 'Scenario Bear'),
        cast('Sleep', 'P2'),
        cast('Scenario Theft', 'Scenario Bear'),
      ];
      for (const [steps, tapped] of [
        [script, true],
        [script.slice(1), false],
      ] as const)
        expect(
          play('Sleep', {
            seats: {
              P1: {
                hand: ['Scenario Frost', 'Sleep', 'Scenario Theft'],
                battlefield: lands('Island', 6),
              },
              P2: { battlefield: ['Scenario Bear'] },
            },
            script: steps,
            continue: { throughPrecombatMains: 4 },
            end: { turn: 8 },
            expect: [{ tapped: { card: 'Scenario Bear', equals: tapped, player: 'P1' } }],
          }),
        ).toEqual([]);
    });

    it("permission-denied-creatures — Permission Denied and Calamity's Wake still allow creature spells", () => {
      expect(
        play("Calamity's Wake", {
          seats: {
            P1: {
              hand: ["Calamity's Wake", 'Scenario Study', 'Scenario Bear'],
              battlefield: lands('Plains', 4),
              graveyard: ['Island'],
            },
          },
          script: [cast("Calamity's Wake"), PASS, cast('Scenario Bear')],
          expect: [
            zone('P1', 'exile', ["Calamity's Wake", 'Island']),
            zone('P1', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
      expect(() =>
        play("Calamity's Wake", {
          seats: {
            P1: {
              hand: ["Calamity's Wake", 'Scenario Study'],
              battlefield: lands('Plains', 4),
            },
          },
          script: [cast("Calamity's Wake"), PASS, cast('Scenario Study')],
          expect: [],
        }),
      ).toThrow();
    });
  });

  describe('amounts', () => {
    it("acidic-soil — Acidic Soil counts each player's own lands", () => {
      expect(
        play('Acidic Soil', {
          seats: {
            P1: { hand: ['Acidic Soil'], battlefield: lands('Mountain', 3) },
            P2: { battlefield: ['Island'] },
          },
          script: [cast('Acidic Soil')],
          expect: [life('P1', 37), life('P2', 39), life('P3', 40)],
        }),
      ).toEqual([]);
    });

    it('galvanic-blast-plain — Galvanic Blast deals 2 without metalcraft', () => {
      expect(
        play('Galvanic Blast', {
          seats: {
            P1: { hand: ['Galvanic Blast'], battlefield: ['Mountain', 'Scenario Idol'] },
          },
          script: [cast('Galvanic Blast', 'P2')],
          expect: [life('P2', 38)],
        }),
      ).toEqual([]);
    });

    it('gather-the-townsfolk — Gather the Townsfolk makes five at 5 life', () => {
      for (const [total, humans] of [
        [5, 5],
        [6, 2],
      ] as const) {
        expect(
          play('Gather the Townsfolk', {
            seats: {
              P1: {
                life: total,
                hand: ['Gather the Townsfolk'],
                battlefield: lands('Plains', 2),
              },
            },
            script: [cast('Gather the Townsfolk')],
            expect: [],
          }),
        ).toEqual([]);
        expect(count('Human')).toBe(humans);
      }
    });

    it('momentous-fall — Momentous Fall draws by power and gains by toughness', () => {
      expect(
        play('Momentous Fall', {
          seats: {
            P1: {
              hand: ['Momentous Fall'],
              battlefield: ['Scenario Bear', ...lands('Forest', 4)],
              libraryTop: ['Island', 'Swamp', 'Plains'],
            },
          },
          script: [cast('Momentous Fall')],
          expect: [life('P1', 42), zone('P1', 'hand', ['Island', 'Swamp'], ['Plains'])],
        }),
      ).toEqual([]);
    });

    it('sacrifice-and-inner-fire — Sacrifice and Inner Fire add counted mana', () => {
      const pool = () =>
        (
          lastRun!.engine.getState().players[0] as unknown as {
            manaPool: Record<string, number>;
          }
        ).manaPool;
      expect(
        play('Sacrifice', {
          seats: {
            P1: { hand: ['Sacrifice', 'Scenario Doom'], battlefield: ['Swamp', 'Scenario Bear'] },
          },
          script: [cast('Sacrifice')],
          expect: [],
        }),
      ).toEqual([]);
      expect(pool()['B']).toBe(1);
      expect(
        play('Inner Fire', {
          seats: {
            P1: {
              hand: ['Inner Fire', 'Scenario Doom', 'Scenario Shock', 'Forest'],
              battlefield: lands('Mountain', 4),
            },
          },
          script: [cast('Inner Fire')],
          expect: [],
        }),
      ).toEqual([]);
      expect(pool()['R']).toBe(3);
    });

    it('shatter-the-sky — Shatter the Sky draws for a creature with power 4 or greater', () => {
      expect(
        play('Shatter the Sky', {
          seats: {
            P1: {
              hand: ['Shatter the Sky'],
              battlefield: ['Scenario Ogre', ...lands('Plains', 4)],
              libraryTop: ['Swamp'],
            },
            P2: { battlefield: ['Scenario Giant'], libraryTop: ['Island'] },
          },
          script: [cast('Shatter the Sky')],
          expect: [
            zone('P2', 'hand', ['Island']),
            zone('P1', 'hand', [], ['Swamp']),
            zone('P2', 'graveyard', ['Scenario Giant']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('one-shot instructions', () => {
    it('compulsive-research-two — Compulsive Research takes two cards without a land', () => {
      expect(
        play('Compulsive Research', {
          seats: {
            P1: { hand: ['Compulsive Research'], battlefield: lands('Island', 3) },
            P2: { libraryTop: ['Scenario Bear', 'Scenario Bear', 'Scenario Bear'] },
          },
          script: [
            cast('Compulsive Research', 'P2'),
            P2('/Discard Scenario Bear/'),
            P2('/Discard Scenario Bear/'),
          ],
          expect: [
            zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Bear']),
            zone('P2', 'hand', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });

    it('reckless-rage — Reckless Rage and Rile hit the right creatures', () => {
      expect(
        play('Reckless Rage', {
          seats: {
            P1: { hand: ['Reckless Rage'], battlefield: ['Mountain', 'Scenario Ogre'] },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [cast('Reckless Rage', 'P2:Scenario Ogre', 'P1:Scenario Ogre')],
          expect: [
            zone('P2', 'graveyard', ['Scenario Ogre']),
            zone('P1', 'battlefield', ['Scenario Ogre']),
          ],
        }),
      ).toEqual([]);
      expect(
        play('Rile', {
          seats: { P1: { hand: ['Rile'], battlefield: ['Mountain', 'Scenario Bear'] } },
          script: [cast('Rile', 'Scenario Bear')],
          expect: [{ keywords: { card: 'Scenario Bear', player: 'P1', has: ['trample'] } }],
        }),
      ).toEqual([]);
    });

    it('swift-demise — Swift Demise also destroys what was damaged earlier', () => {
      expect(
        play('Swift Demise', {
          seats: {
            P1: {
              hand: ['Scenario Shock', 'Swift Demise'],
              battlefield: ['Mountain', ...lands('Swamp', 4)],
            },
            P2: { battlefield: ['Scenario Giant', 'Scenario Ogre', 'Scenario Bear'] },
          },
          script: [
            cast('Scenario Shock', 'Scenario Giant'),
            PASS,
            cast('Swift Demise', 'Scenario Ogre'),
          ],
          expect: [
            zone('P2', 'graveyard', ['Scenario Giant', 'Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });

    it('succumb-to-the-cold — Succumb to the Cold taps and stuns both', () => {
      const stun = (card: string) => ({
        counters: { card, counter: 'stun', equals: 1, player: 'P2' },
      });
      expect(
        play('Succumb to the Cold', {
          seats: {
            P1: { hand: ['Succumb to the Cold'], battlefield: lands('Island', 3) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [
            cast('Succumb to the Cold'),
            P1('Target Scenario Bear'),
            P1('Target Scenario Ogre'),
          ],
          expect: [
            stun('Scenario Bear'),
            stun('Scenario Ogre'),
            { tapped: { card: 'Scenario Bear', equals: true, player: 'P2' } },
          ],
        }),
      ).toEqual([]);
    });

    it('card-movement — Midnight Tilling, Diabolic Revelation, Revive and Atrocious Experiment', () => {
      expect(
        play('Midnight Tilling', {
          seats: {
            P1: {
              hand: ['Midnight Tilling'],
              battlefield: lands('Forest', 2),
              libraryTop: ['Scenario Study', 'Scenario Bear', 'Island', 'Swamp'],
            },
          },
          script: [cast('Midnight Tilling'), P1('/Return Scenario Bear/')],
          expect: [
            zone('P1', 'hand', ['Scenario Bear']),
            zone('P1', 'graveyard', ['Scenario Study', 'Island', 'Swamp']),
          ],
        }),
      ).toEqual([]);
      expect(
        play('Diabolic Revelation', {
          seats: {
            P1: {
              hand: ['Diabolic Revelation'],
              battlefield: lands('Swamp', 7),
              libraryTop: ['Scenario Bear', 'Scenario Ogre'],
            },
          },
          script: [
            P1('/^Cast Diabolic Revelation.*X ?= ?2/'),
            P1('/Scenario Bear/'),
            P1('/Scenario Ogre/'),
          ],
          expect: [zone('P1', 'hand', ['Scenario Bear', 'Scenario Ogre'])],
        }),
      ).toEqual([]);
      expect(
        play('Revive', {
          seats: {
            P1: {
              hand: ['Revive'],
              battlefield: lands('Forest', 2),
              graveyard: ['Scenario Elf', 'Scenario Bear'],
            },
          },
          script: [cast('Revive', 'Scenario Elf')],
          expect: [zone('P1', 'hand', ['Scenario Elf'])],
        }),
      ).toEqual([]);
      expect(
        play('Atrocious Experiment', {
          seats: {
            P1: { hand: ['Atrocious Experiment'], battlefield: lands('Swamp', 3) },
            P2: { libraryTop: ['Island', 'Forest', 'Plains', 'Swamp'] },
          },
          script: [cast('Atrocious Experiment', 'P2')],
          expect: [
            life('P2', 38),
            zone('P2', 'graveyard', ['Island', 'Forest']),
            zone('P2', 'hand', ['Plains', 'Swamp']),
          ],
        }),
      ).toEqual([]);
    });

    it('returns — Bounce Off and Slip On the Ring', () => {
      expect(
        play('Bounce Off', {
          seats: {
            P1: { hand: ['Bounce Off'], battlefield: ['Island'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [cast('Bounce Off', 'Scenario Bear')],
          expect: [zone('P2', 'hand', ['Scenario Bear'])],
        }),
      ).toEqual([]);
      expect(
        play('Slip On the Ring', {
          seats: {
            P1: {
              hand: ['Slip On the Ring'],
              battlefield: [
                { card: 'Scenario Bear', counters: { '+1/+1': 1 } },
                'Plains',
                'Plains',
              ],
            },
          },
          script: [cast('Slip On the Ring', 'Scenario Bear')],
          expect: [stats('Scenario Bear', 2, 2)],
        }),
      ).toEqual([]);
    });

    it('adventure-faces — Gaze in Wonder (Velvetwing Butterflies) taps two, Beat a Path (Bellowing Bruiser) stops two blockers', () => {
      const butterflies = 'Velvetwing Butterflies // Gaze in Wonder';
      expect(
        play(butterflies, {
          seats: {
            P1: { hand: [butterflies], battlefield: lands('Plains', 2) },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre', 'Scenario Giant'] },
          },
          script: [cast('Gaze in Wonder'), P1('Target Scenario Bear'), P1('Target Scenario Ogre')],
          expect: [
            { tapped: { card: 'Scenario Bear', player: 'P2', equals: true } },
            { tapped: { card: 'Scenario Ogre', player: 'P2', equals: true } },
            { tapped: { card: 'Scenario Giant', player: 'P2', equals: false } },
            zone('P1', 'exile', [butterflies]),
          ],
        }),
      ).toEqual([]);
      const bruiser = 'Bellowing Bruiser // Beat a Path';
      expect(
        play(bruiser, {
          seats: {
            P1: { hand: [bruiser], battlefield: ['Scenario Giant', ...lands('Mountain', 3)] },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [cast('Beat a Path'), P1('Target Scenario Bear'), P1('Target Scenario Ogre')],
          expect: [zone('P1', 'exile', [bruiser])],
        }),
      ).toEqual([]);
      const state = lastRun!.engine.getState() as unknown as EngineState;
      const stopped = (state.blockRestrictions ?? []).flatMap((entry) => entry.objectIds ?? []);
      const limited = state.battlefield
        .filter((perm) => stopped.includes(perm.id))
        .map((perm) => perm.name);
      expect(limited.sort()).toEqual(['Scenario Bear', 'Scenario Ogre']);
    });

    it('eldritch-pact — Eldritch Pact works X out before the draw, whatever dredge adds', () => {
      expect(
        play('Eldritch Pact', {
          seats: {
            P1: { hand: ['Eldritch Pact'], battlefield: lands('Swamp', 7) },
            P2: { graveyard: ['Scenario Dredger'] },
          },
          script: [cast('Eldritch Pact', 'P2'), { player: 'P2', choose: '/^Dredge 5/' }],
          expect: [life('P2', 39), zone('P2', 'hand', ['Scenario Dredger'])],
        }),
      ).toEqual([]);
    });

    it('invincible-hymn — Invincible Hymn sets your life to your library size', () => {
      expect(
        play('Invincible Hymn', {
          seats: { P1: { hand: ['Invincible Hymn'], battlefield: lands('Plains', 8) } },
          script: [cast('Invincible Hymn')],
          expect: [life('P1', 24)],
        }),
      ).toEqual([]);
    });

    it("olivias-wrath — Olivia's Wrath spares Vampires", () => {
      expect(
        play("Olivia's Wrath", {
          seats: {
            P1: {
              hand: ["Olivia's Wrath"],
              battlefield: ['Scenario Vampire', 'Scenario Vampire', ...lands('Swamp', 5)],
            },
            P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] },
          },
          script: [cast("Olivia's Wrath")],
          expect: [zone('P2', 'graveyard', ['Scenario Bear']), stats('Scenario Ogre', 1, 1, 'P2')],
        }),
      ).toEqual([]);
    });
  });
});
