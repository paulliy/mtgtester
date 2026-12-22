/**
 * Batch 53 readings:
 * - "the top X cards", "any number of" and "up to N" picks, "all … revealed this way".
 * - token copies with a size, a color, creature types or a quoted ability of their own, "tapped
 *   and attacking" copies, and copies of a target token or of the departed source.
 * - counters on the tokens just created; "if it wasn't cast"; "if you controlled that artifact";
 *   "two or more creatures attack a player"; damage to "that land's controller".
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch53-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Goblin Ringleader'),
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
  creature('Scenario Giant', 'Giant', '5'),
  creature('Scenario Mimic', 'Shapeshifter', '1'),
  creature('Scenario Horror', 'Eldrazi', '1'),
  { ...creature('Scenario Golem', 'Golem'), typeLine: 'Artifact Creature — Golem' },
  { ...creature('Scenario Baron', 'Human', '3'), typeLine: 'Legendary Creature — Human' },
  { ...creature('Scenario Rogue', 'Villain', '3'), typeLine: 'Legendary Creature — Villain' },
  {
    ...creature('Scenario Ooze', 'Ooze'),
    power: '*',
    toughness: '*',
    oracleText:
      "Scenario Ooze's power and toughness are each equal to the number of lands you control.",
  },
  creature('Scenario Shifter', 'Shapeshifter', '3', 'Changeling'),
  spell('Scenario Trinket', 'Artifact', ''),
  spell('Scenario Relic', 'Artifact', ''),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell(
    'Scenario Raise',
    'Sorcery',
    'Return target creature card from your graveyard to the battlefield.',
  ),
  spell('Scenario Study', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Banner', 'Enchantment', 'Nightmare creatures you control get +2/+0.'),
  spell('Scenario Den', 'Enchantment', 'Bear creatures you control get +0/+1.'),
  spell(
    'Scenario Haunt',
    'Enchantment',
    "Whenever another nontoken creature you control dies, create a token that's a copy of that creature, except it's a Nightmare in addition to its other types.",
  ),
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
    'batch53.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  lastRun = runScenario(parsed, entry);
  return scenarioFailures(lastRun, entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });
const life = (player: string, equals: number) => ({ life: { player, equals } });
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});

const UPKEEP = { continue: { throughUpkeeps: 1 } };
const COMBAT = { continue: { throughCombat: true } };
const END_STEP = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
};

describe('batch 53', () => {
  it('batch53-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch53-refusals — an X nothing defines, and exceptions a copy cannot carry', () => {
    for (const line of [
      'When this creature enters, look at the top X cards of your library. Put one of those cards into your hand and the rest on the bottom of your library in a random order.',
      'When this creature enters, look at the top four cards of your library. Put all Goblin cards revealed this way into your hand and the rest on the bottom of your library in any order.',
      'When this creature enters, reveal the top four cards of your library. You may put any number of creature cards with mana value X or less from among them onto the battlefield. Put the rest into your graveyard.',
      "When this creature enters, create a token that's a copy of target creature you control, except it's a 4/4 artifact creature.",
      "When this creature enters, create a token that's a copy of target creature you control, except it's a 4/4 green Wibble.",
      'When this creature enters, draw a card. If you controlled that creature, draw a card.',
      "When this creature enters, it deals 2 damage to that land's controller.",
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  it("kamahls-druidic-vow — Kamahl's Druidic Vow takes lands and legendary permanents of mana value X or less", () => {
    expect(
      play("Kamahl's Druidic Vow", {
        seats: {
          P1: {
            hand: ["Kamahl's Druidic Vow"],
            battlefield: ['Scenario Baron', ...lands('Forest', 5)],
            libraryTop: ['Island', 'Scenario Bear', 'Scenario Rogue', 'Mountain'],
          },
        },
        script: [P1('/^Cast Kamahl.*X ?= ?3/'), P1('/Island/'), P1('/Scenario Rogue/')],
        expect: [
          zone('P1', 'battlefield', ['Island', 'Scenario Rogue'], ['Scenario Bear']),
          zone('P1', 'graveyard', ['Scenario Bear'], ['Mountain']),
        ],
      }),
    ).toEqual([]);
  });

  it('reality-heist-up-to-two — Reality Heist stops after two artifact cards', () => {
    expect(
      play('Reality Heist', {
        seats: {
          P1: {
            hand: ['Reality Heist'],
            battlefield: lands('Island', 7),
            libraryTop: ['Scenario Relic', 'Scenario Golem', 'Scenario Trinket', 'Scenario Bear'],
          },
        },
        script: [P1('/^Cast Reality Heist/'), P1('/Scenario Golem/'), P1('/Scenario Trinket/')],
        expect: [
          zone(
            'P1',
            'hand',
            ['Scenario Golem', 'Scenario Trinket'],
            ['Scenario Relic', 'Scenario Bear'],
          ),
        ],
      }),
    ).toEqual([]);
  });

  it('reality-heist-declines — Reality Heist may take no card at all', () => {
    expect(
      play('Reality Heist', {
        seats: {
          P1: {
            hand: ['Reality Heist'],
            battlefield: lands('Island', 7),
            libraryTop: ['Scenario Relic', 'Scenario Golem', 'Scenario Trinket'],
          },
        },
        script: [P1('/^Cast Reality Heist/'), P1('/^Choose no more cards/')],
        expect: [zone('P1', 'hand', [], ['Scenario Relic', 'Scenario Golem', 'Scenario Trinket'])],
      }),
    ).toEqual([]);
  });

  it('seismic-sense-counts-lands — Seismic Sense looks as deep as your lands', () => {
    expect(
      play('Seismic Sense', {
        seats: {
          P1: {
            hand: ['Seismic Sense'],
            battlefield: lands('Forest', 2),
            libraryTop: ['Scenario Study', 'Scenario Bear', 'Island'],
          },
        },
        script: [P1('/^Cast Seismic Sense/'), P1('/Scenario Bear/')],
        expect: [zone('P1', 'hand', ['Scenario Bear'], ['Island'])],
      }),
    ).toEqual([]);
  });

  it('mulch-takes-every-land — Mulch', () => {
    expect(
      play('Mulch', {
        seats: {
          P1: {
            hand: ['Mulch'],
            battlefield: lands('Forest', 2),
            libraryTop: ['Island', 'Scenario Bear', 'Mountain', 'Scenario Study'],
          },
        },
        script: [P1('/^Cast Mulch/')],
        expect: [
          zone('P1', 'hand', ['Island', 'Mountain']),
          zone('P1', 'graveyard', ['Scenario Bear', 'Scenario Study', 'Mulch']),
        ],
      }),
    ).toEqual([]);
  });

  it('necrosynthesis-last-known-power — Necrosynthesis looks at as many cards as the dead creature had power', () => {
    expect(
      play('Necrosynthesis', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: [
              'Island',
              'Scenario Bear',
              { card: 'Necrosynthesis', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
            ],
            libraryTop: ['Forest', 'Plains', 'Mountain'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Bear']), P1('/Plains/')],
        expect: [zone('P1', 'hand', ['Plains'], ['Mountain', 'Forest'])],
      }),
    ).toEqual([]);
  });

  it('croaking-counterpart-drops-a-defined-size — a copy with its own size ignores the copied characteristic-defining ability (CR 707.9d)', () => {
    expect(
      play('Croaking Counterpart', {
        seats: {
          P1: {
            hand: ['Croaking Counterpart'],
            battlefield: ['Forest', 'Island', 'Island'],
          },
          P2: { battlefield: ['Scenario Ooze', ...lands('Forest', 4)] },
        },
        script: [P1('/^Cast Croaking Counterpart/', ['Scenario Ooze'])],
        expect: [stats('Scenario Ooze', 1, 1), stats('Scenario Ooze', 4, 4, 'P2')],
      }),
    ).toEqual([]);
  });

  it('preston-the-vanisher-only-an-illusion — a copy with its own creature type is no longer every creature type (CR 707.9d)', () => {
    // Ratadrabik gives other Zombies vigilance: the changeling is one, its Illusion copy is not.
    const setup = {
      seats: {
        P1: {
          hand: ['Scenario Raise'],
          battlefield: ['Preston, the Vanisher', 'Ratadrabik of Urborg', 'Swamp'],
          graveyard: ['Scenario Shifter'],
        },
      },
      script: [P1('/^Cast Scenario Raise/', ['Scenario Shifter'])],
    };
    const run = play('Preston, the Vanisher', {
      ...setup,
      expect: [zone('P1', 'battlefield', ['Scenario Shifter', 'Scenario Shifter'])],
    });
    expect(run).toEqual([]);
    const state = lastRun!.engine.getState();
    const shifters = state.battlefield.filter((perm) => perm.name === 'Scenario Shifter');
    const copy = shifters.find((perm) => perm.oracleId.startsWith('token:'));
    expect(copy?.oracleId).toContain('Illusion');
    expect(copy?.oracleId).not.toContain('addAllCreatureTypes');
  });

  it('croaking-counterpart-both-faces — a copy of a double-faced creature is a 1/1 too (CR 707.8a)', () => {
    const etali = 'Etali, Primal Conqueror // Etali, Primal Sickness';
    expect(
      play('Croaking Counterpart', {
        seats: {
          P1: { hand: ['Croaking Counterpart'], battlefield: ['Forest', 'Island', 'Island'] },
          P2: { battlefield: [etali] },
        },
        script: [P1('/^Cast Croaking Counterpart/', ['Etali, Primal Conqueror'])],
        expect: [stats('Etali, Primal Conqueror', 1, 1)],
      }),
    ).toEqual([]);
  });

  it('ratadrabik-of-urborg-zombie — Ratadrabik of Urborg copies a dying legend as a 2/2 Zombie with vigilance', () => {
    expect(
      play('Ratadrabik of Urborg', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Island', 'Ratadrabik of Urborg', 'Scenario Baron'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Baron'])],
        expect: [
          stats('Scenario Baron', 2, 2),
          zone('P1', 'graveyard', ['Scenario Baron']),
          { keywords: { card: 'Scenario Baron', has: ['vigilance'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('heat-shimmer-exiles-the-copy — Heat Shimmer', () => {
    expect(
      play('Heat Shimmer', {
        seats: {
          P1: { hand: ['Heat Shimmer'], battlefield: lands('Mountain', 3) },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [P1('/^Cast Heat Shimmer/', ['Scenario Giant']), P1('Declare attackers', ['P3'])],
        expect: [
          life('P3', 35),
          zone('P1', 'battlefield', [], ['Scenario Giant']),
          zone('P2', 'battlefield', ['Scenario Giant']),
        ],
        ...END_STEP,
      }),
    ).toEqual([]);
  });

  it('loki-the-deceiver-attacking-copy — Loki, the Deceiver makes a copy that is already attacking', () => {
    expect(
      play('Loki, the Deceiver', {
        seats: {
          P1: {
            battlefield: [{ card: 'Loki, the Deceiver' }, { card: 'Scenario Rogue', tapped: true }],
            libraryTop: ['Island'],
          },
        },
        script: [P1('Declare attackers', ['P2']), P1('Attack P2')],
        expect: [
          // Loki and the 3/3 copy both connect; one or more Villains draw one card.
          zone('P1', 'hand', ['Island']),
          zone('P1', 'battlefield', ['Scenario Rogue', 'Scenario Rogue']),
        ],
        ...COMBAT,
      }),
    ).toEqual([]);
  });

  it("loki-the-deceiver-replacement-token-attacks — Queen Allenal's Soldier joins Loki, the Deceiver's attack", () => {
    // The added Soldier is part of the same creation event (CR 614.1c), so it attacks too.
    const attack = (extra: { card: string; tapped: boolean }[], attacks: number, life40: number) =>
      play('Loki, the Deceiver', {
        seats: {
          P1: {
            battlefield: [
              { card: 'Loki, the Deceiver' },
              { card: 'Scenario Rogue', tapped: true },
              ...extra,
            ],
            libraryTop: ['Island'],
          },
        },
        script: [
          P1('Declare attackers', ['P2']),
          ...Array.from({ length: attacks }, () => P1('Attack P2')),
        ],
        expect: [life('P2', life40)],
        ...COMBAT,
      });
    expect(attack([], 1, 33)).toEqual([]);
    expect(attack([{ card: 'Queen Allenal of Ruadach', tapped: true }], 2, 32)).toEqual([]);
  });

  it('urza-prince-of-kroog-soldier — Urza, Prince of Kroog copies an artifact as a 1/1 Soldier creature', () => {
    expect(
      play('Urza, Prince of Kroog', {
        seats: {
          P1: {
            battlefield: ['Urza, Prince of Kroog', 'Scenario Golem', ...lands('Island', 6)],
          },
          P2: { battlefield: [] },
        },
        script: [P1('/copy of target artifact/', ['Scenario Golem'])],
        expect: [zone('P1', 'battlefield', ['Scenario Golem', 'Scenario Golem'])],
      }),
    ).toEqual([]);
  });

  it('applied-geometry-counters-go-on-the-token — Applied Geometry leaves the copied permanent alone', () => {
    expect(
      play('Applied Geometry', {
        seats: {
          P1: {
            hand: ['Applied Geometry'],
            battlefield: ['Scenario Trinket', ...lands('Forest', 2), ...lands('Island', 2)],
          },
        },
        script: [P1('/^Cast Applied Geometry/', ['Scenario Trinket'])],
        expect: [zone('P1', 'battlefield', ['Scenario Trinket', 'Scenario Trinket'])],
      }),
    ).toEqual([]);
  });

  it('devastating-onslaught-x-copies — Devastating Onslaught makes X copies and sacrifices them', () => {
    expect(
      play('Devastating Onslaught', {
        seats: {
          P1: {
            hand: ['Devastating Onslaught'],
            battlefield: [{ card: 'Scenario Giant', tapped: true }, ...lands('Mountain', 5)],
          },
        },
        script: [
          P1('/^Cast Devastating Onslaught.*X ?= ?2/', ['Scenario Giant']),
          P1('Declare attackers', ['P2', 'P3']),
        ],
        expect: [life('P2', 35), life('P3', 35), stats('Scenario Giant', 5, 5)],
        ...END_STEP,
      }),
    ).toEqual([]);
  });

  it('unlicensed-disintegration-needs-an-artifact — Unlicensed Disintegration', () => {
    for (const [extra, left] of [
      [['Scenario Trinket'], 37],
      [[], 40],
    ] as const)
      expect(
        play('Unlicensed Disintegration', {
          seats: {
            P1: {
              hand: ['Unlicensed Disintegration'],
              battlefield: ['Swamp', 'Mountain', 'Swamp', ...extra],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1('/^Cast Unlicensed Disintegration/', ['Scenario Bear'])],
          expect: [life('P2', left), life('P1', 40), zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
  });

  it('zo-zu-the-punisher-hits-the-lands-controller — Zo-Zu the Punisher deals 2 damage to the player whose land it is', () => {
    expect(
      play('Zo-Zu the Punisher', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Zo-Zu the Punisher'] },
          P2: { hand: ['Forest'] },
        },
        script: [P2('/^Play Forest/')],
        expect: [life('P2', 38), life('P1', 40)],
      }),
    ).toEqual([]);
  });

  it('horrific-assault-with-an-eldrazi — Horrific Assault gains life only with an Eldrazi', () => {
    for (const [mine, left] of [
      ['Scenario Horror', 43],
      ['Scenario Mimic', 40],
    ] as const)
      expect(
        play('Horrific Assault', {
          seats: {
            P1: { hand: ['Horrific Assault'], battlefield: ['Forest', mine] },
            P2: { battlefield: ['Scenario Giant'] },
          },
          script: [P1('/^Cast Horrific Assault/', [mine, 'Scenario Giant'])],
          expect: [life('P1', left)],
        }),
      ).toEqual([]);
  });

  it('followed-footsteps-upkeep — Followed Footsteps copies the enchanted creature for its own controller', () => {
    expect(
      play('Followed Footsteps', {
        turn: { player: 'P4' },
        seats: {
          P1: {
            battlefield: [
              { card: 'Followed Footsteps', attachedTo: { player: 'P2', card: 'Scenario Giant' } },
            ],
          },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [],
        expect: [stats('Scenario Giant', 5, 5), stats('Scenario Giant', 5, 5, 'P2')],
        ...UPKEEP,
      }),
    ).toEqual([]);
  });

  it('body-of-research-library-size — Body of Research counts your library as it resolves', () => {
    expect(
      play('Body of Research', {
        seats: {
          P1: {
            hand: ['Body of Research'],
            battlefield: [...lands('Forest', 3), ...lands('Island', 3)],
          },
        },
        script: [P1('/^Cast Body of Research/')],
        expect: [stats('Fractal', 24, 24)],
      }),
    ).toEqual([]);
  });

  it('vaultborn-tyrant-token-stays-dead — the token copy of Vaultborn Tyrant makes no further copy', () => {
    expect(
      play('Vaultborn Tyrant', {
        seats: {
          P1: {
            hand: ['Scenario Doom', 'Scenario Doom'],
            battlefield: ['Vaultborn Tyrant', 'Swamp', 'Swamp'],
          },
        },
        script: [
          P1('/^Cast Scenario Doom/', ['Vaultborn Tyrant']),
          P1('Pass priority'),
          P1('/^Cast Scenario Doom/', ['Vaultborn Tyrant']),
        ],
        expect: [
          zone('P1', 'battlefield', [], ['Vaultborn Tyrant']),
          zone('P1', 'graveyard', ['Vaultborn Tyrant']),
        ],
      }),
    ).toEqual([]);
  });

  it('copy-adds-a-creature-type — a copy of a creature that died keeps its types and adds Nightmare', () => {
    expect(
      play('Goblin Ringleader', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: [
              'Island',
              'Scenario Haunt',
              'Scenario Bear',
              'Scenario Banner',
              'Scenario Den',
            ],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Bear'])],
        expect: [
          zone('P1', 'battlefield', ['Scenario Bear']),
          zone('P1', 'graveyard', ['Scenario Bear']),
          stats('Scenario Bear', 4, 3),
        ],
      }),
    ).toEqual([]);
  });

  it('seek-the-heart-finds-a-legendary-creature — The Arkenstone // Seek the Heart', () => {
    expect(
      play('The Arkenstone // Seek the Heart', {
        seats: {
          P1: {
            hand: ['The Arkenstone // Seek the Heart'],
            battlefield: lands('Plains', 3),
            libraryTop: ['Scenario Bear', 'Scenario Baron', 'Scenario Trinket'],
          },
        },
        script: [P1('/Seek the Heart/'), P1('/Scenario Baron/')],
        expect: [
          zone('P1', 'hand', ['Scenario Baron'], ['Scenario Bear']),
          zone('P1', 'exile', ['The Arkenstone // Seek the Heart']),
        ],
      }),
    ).toEqual([]);
  });

  it('lasting-fayth-counts-your-lands — Zanarkand, Ancient Metropolis // Lasting Fayth', () => {
    expect(
      play('Zanarkand, Ancient Metropolis // Lasting Fayth', {
        seats: {
          P1: {
            hand: ['Zanarkand, Ancient Metropolis // Lasting Fayth'],
            battlefield: lands('Forest', 6),
          },
          P2: { battlefield: ['Island'] },
        },
        script: [P1('/^Cast Lasting Fayth/')],
        expect: [
          stats('Hero', 7, 7),
          zone('P1', 'exile', ['Zanarkand, Ancient Metropolis // Lasting Fayth']),
        ],
      }),
    ).toEqual([]);
  });
});
