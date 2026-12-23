/**
 * Batch 58 readings:
 * - an opponent searching their library, a spell countered, an instant or sorcery's target.
 * - different powers and names, cards and poison counted per opponent, spells cast this turn.
 * - "for as long as you control ~" and "A if C. Otherwise, B".
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch58-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Wojek Investigator'),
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
  creature('Scenario Runt', 'Elf', '1'),
  creature('Scenario Ogre', 'Ogre', '4'),
  creature('Scenario Wolf', 'Wolf'),
  creature('Scenario Aimer', 'Goblin', '1', '{T}: This creature deals 1 damage to any target.'),
  creature('Scenario Thief', 'Rogue', '1', '{T}: Tap target creature.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Steal', 'Sorcery', 'Gain control of target creature.'),
  spell('Scenario Growth', 'Sorcery', 'Put a +1/+1 counter on target creature.'),
  spell('Scenario Wither', 'Sorcery', 'Put two -1/-1 counters on target creature.'),
  spell(
    'Scenario Harvest',
    'Sorcery',
    'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.',
  ),
  spell('Scenario Denial', 'Instant', 'Counter target spell.'),
  spell('Scenario Venom', 'Sorcery', 'Each opponent gets a poison counter.'),
  spell('Scenario Gain', 'Sorcery', 'You gain 1 life.'),
  spell('Scenario Halo', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature gets +1/+1.'),
  spell('Scenario Trinket', 'Artifact', ''),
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
    'batch58.test.ts',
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
const NEXT_MAIN = { continue: { throughPrecombatMains: 1 } };
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

describe('batch 58', () => {
  it('batch58-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch58-refusals — a wording the engine cannot follow exactly stays unread', () => {
    for (const line of [
      "Whenever you search an opponent's library, draw a card.",
      'Whenever a spell or ability an opponent controls counters a spell, draw a card.',
      'Whenever a creature you control becomes the target of an instant or sorcery spell you control, draw a card.',
      'When this creature enters, gain control of target creature for as long as that creature is tapped.',
      'Whenever you cast a spell that has a kicker, draw a card.',
      "Whenever you gain life, draw a card for each spell they've cast this turn.",
      'At the beginning of your upkeep, if you control three or more creatures with different colors, draw a card.',
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  describe('different names and powers', () => {
    it('field-of-the-dead-duplicate — Field of the Dead counts a repeated name once', () => {
      expect(
        play('Field of the Dead', {
          seats: {
            P1: {
              hand: ['Forest'],
              battlefield: ['Field of the Dead', 'Plains', 'Island', 'Swamp', 'Mountain', 'Forest'],
            },
          },
          script: [P1('Play Forest')],
          expect: [zone('P1', 'battlefield', [], ['Zombie'])],
        }),
      ).toEqual([]);
    });

    it('redemption-choir-two-powers — Redemption Choir needs a third power', () => {
      expect(
        play('Redemption Choir', {
          seats: {
            P1: {
              hand: ['Redemption Choir'],
              battlefield: ['Scenario Bear', 'Scenario Bear', ...lands('Plains', 4)],
              graveyard: ['Scenario Trinket'],
            },
          },
          script: [P1('/^Cast Redemption Choir/')],
          expect: [zone('P1', 'graveyard', ['Scenario Trinket'])],
        }),
      ).toEqual([]);
    });
  });

  describe('searches and counters', () => {
    it('archivist-own-search — Archivist of Oghma ignores your own search', () => {
      expect(
        play('Archivist of Oghma', {
          seats: {
            P1: {
              hand: ['Scenario Harvest'],
              battlefield: ['Archivist of Oghma', 'Plains'],
              libraryTop: ['Island'],
            },
          },
          script: [P1('/^Cast Scenario Harvest/'), P1('/Island/')],
          expect: [life('P1', 40)],
        }),
      ).toEqual([]);
    });

    it('archivist-fails-to-find — a search that finds nothing is still a search for Archivist of Oghma', () => {
      expect(
        play('Archivist of Oghma', {
          seats: {
            P1: { battlefield: ['Archivist of Oghma'] },
            P2: { hand: ['Scenario Harvest'], battlefield: ['Forest'], libraryTop: ['Island'] },
          },
          script: [P2('/^Cast Scenario Harvest/'), P2('/nothing|Fail/i')],
          expect: [life('P1', 41)],
          ...NEXT_MAIN,
        }),
      ).toEqual([]);
    });

    it('archivist-path-to-exile — Archivist of Oghma ignores the search Path to Exile was declined', () => {
      const path = (answer: string, total: number, landed: boolean) =>
        expect(
          play('Archivist of Oghma', {
            seats: {
              P1: { hand: ['Path to Exile'], battlefield: ['Archivist of Oghma', 'Plains'] },
              P2: { battlefield: ['Scenario Bear'], libraryTop: ['Island'] },
            },
            script: [P1('/^Cast Path to Exile/', ['Scenario Bear']), P2(answer)],
            expect: [
              life('P1', total),
              zone('P2', 'exile', ['Scenario Bear']),
              landed
                ? zone('P2', 'battlefield', ['Island'])
                : zone('P2', 'battlefield', [], ['Island']),
            ],
          }),
          answer,
        ).toEqual([]);
      path('No search', 40, false);
      path('Find Island', 41, true);
      // Searching and failing to find is still a search (CR 701.23b).
      path('Find none', 41, false);
    });

    it('archivist-winds-of-abandon — Archivist of Oghma triggers once for a player who fetches two lands with Winds of Abandon', () => {
      expect(
        play('Archivist of Oghma', {
          seats: {
            P1: {
              hand: ['Winds of Abandon'],
              battlefield: ['Archivist of Oghma', ...lands('Plains', 6)],
            },
            P2: {
              battlefield: ['Scenario Bear', 'Scenario Wolf'],
              libraryTop: ['Island', 'Swamp'],
            },
          },
          script: [P1('/^Cast Winds of Abandon.*overload/i'), P2('Find Island'), P2('Find Swamp')],
          expect: [life('P1', 41), zone('P2', 'battlefield', ['Island', 'Swamp'])],
        }),
      ).toEqual([]);
    });

    it('ob-nixilis-search — Ob Nixilis, Unshackled costs the searching player a creature and 10 life', () => {
      expect(
        play('Ob Nixilis, Unshackled', {
          seats: {
            P1: { battlefield: ['Ob Nixilis, Unshackled'] },
            P2: {
              hand: ['Scenario Harvest'],
              battlefield: ['Forest', 'Scenario Bear'],
              libraryTop: ['Island'],
            },
          },
          script: [P2('/^Cast Scenario Harvest/'), P2('/Put Forest/')],
          expect: [
            life('P2', 30),
            life('P3', 40),
            zone('P2', 'graveyard', ['Scenario Bear']),
            stats('Ob Nixilis, Unshackled', 5, 5),
          ],
          ...NEXT_MAIN,
        }),
      ).toEqual([]);
    });

    it("baral-opponent-counters — an opponent's counterspell does not trigger Baral, Chief of Compliance", () => {
      expect(
        play('Baral, Chief of Compliance', {
          seats: {
            P1: {
              hand: ['Scenario Gain'],
              battlefield: ['Baral, Chief of Compliance', 'Island'],
              libraryTop: ['Forest'],
            },
            P2: { hand: ['Scenario Denial'], battlefield: ['Island'] },
          },
          script: [P1('/^Cast Scenario Gain/'), P2('/^Cast Scenario Denial/', ['Scenario Gain'])],
          expect: [life('P1', 40), zone('P1', 'hand', [], ['Forest'])],
        }),
      ).toEqual([]);
    });
  });

  describe('for as long as you control it', () => {
    const silumgar = (hand: string[], script: unknown[], expected: unknown[]) =>
      play('Dragonlord Silumgar', {
        seats: {
          P1: {
            hand: ['Dragonlord Silumgar', ...hand],
            battlefield: [...lands('Island', 5), ...lands('Swamp', 4)],
          },
          P2: { battlefield: ['Scenario Ogre'], hand: ['Scenario Steal'] },
        },
        script: [
          P1('/^Cast Dragonlord Silumgar/'),
          P1('Targets for Dragonlord Silumgar', ['Scenario Ogre']),
          ...script,
        ],
        expect: expected,
      });

    it('silumgar-dies — the creature goes back when Dragonlord Silumgar dies', () => {
      expect(
        silumgar(
          ['Scenario Doom'],
          [P1('/^Cast Scenario Doom/', ['Dragonlord Silumgar'])],
          [zone('P2', 'battlefield', ['Scenario Ogre'])],
        ),
      ).toEqual([]);
    });

    it('silumgar-stolen — the creature goes back when another player takes Dragonlord Silumgar', () => {
      expect(
        play('Dragonlord Silumgar', {
          seats: {
            P1: {
              hand: ['Dragonlord Silumgar'],
              battlefield: [...lands('Island', 3), ...lands('Swamp', 3)],
            },
            P2: {
              battlefield: ['Scenario Ogre', 'Island', 'Island'],
              hand: ['Scenario Steal'],
            },
          },
          script: [
            P1('/^Cast Dragonlord Silumgar/'),
            P1('Targets for Dragonlord Silumgar', ['Scenario Ogre']),
            P2('/^Cast Scenario Steal/', ['Dragonlord Silumgar']),
          ],
          expect: [zone('P2', 'battlefield', ['Scenario Ogre', 'Dragonlord Silumgar'])],
          ...NEXT_MAIN,
        }),
      ).toEqual([]);
    });

    it("willbreaker-takes — Willbreaker takes an opponent's creature your ability targets, not your own", () => {
      const aim = (target: string) =>
        play('Willbreaker', {
          seats: {
            P1: { battlefield: ['Willbreaker', 'Scenario Thief', 'Scenario Bear'] },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [P1('/Scenario Thief/', [target])],
          expect: [
            zone(target === 'Scenario Ogre' ? 'P1' : 'P2', 'battlefield', ['Scenario Ogre']),
          ],
        });
      expect(aim('Scenario Ogre')).toEqual([]);
      expect(aim('Scenario Bear')).toEqual([]);
    });
  });

  describe('targets of an instant or sorcery', () => {
    it('wild-defiance-aura — an Aura spell or an ability does not trigger Wild Defiance', () => {
      expect(
        play('Wild Defiance', {
          seats: {
            P1: {
              hand: ['Scenario Halo'],
              battlefield: ['Wild Defiance', 'Scenario Bear', 'Forest'],
            },
          },
          script: [P1('/^Cast Scenario Halo/', ['Scenario Bear'])],
          expect: [stats('Scenario Bear', 3, 3)],
        }),
      ).toEqual([]);
      expect(
        play('Wild Defiance', {
          seats: { P1: { battlefield: ['Wild Defiance', 'Scenario Bear', 'Scenario Thief'] } },
          script: [P1('/Scenario Thief/', ['Scenario Bear'])],
          expect: [stats('Scenario Bear', 2, 2)],
        }),
      ).toEqual([]);
    });

    it('silverfur-partisan-wolf — Silverfur Partisan watches Wolves only', () => {
      const grow = (target: string) =>
        play('Silverfur Partisan', {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: ['Silverfur Partisan', 'Scenario Wolf', 'Scenario Bear', 'Forest'],
            },
          },
          script: [P1('/^Cast Scenario Growth/', [target])],
          expect: [],
        });
      expect(grow('Scenario Wolf')).toEqual([]);
      expect(count('Wolf')).toBe(1);
      expect(grow('Scenario Bear')).toEqual([]);
      expect(count('Wolf')).toBe(0);
    });
  });

  describe('counts', () => {
    it('oversold-cemetery-three — Oversold Cemetery needs a fourth creature card', () => {
      expect(
        play('Oversold Cemetery', {
          seats: {
            P1: {
              battlefield: ['Oversold Cemetery'],
              graveyard: ['Scenario Bear', 'Scenario Ogre', 'Scenario Runt', 'Scenario Trinket'],
            },
          },
          script: [],
          expect: [zone('P1', 'graveyard', ['Scenario Bear', 'Scenario Ogre', 'Scenario Runt'])],
          continue: { throughUpkeeps: 4 },
        }),
      ).toEqual([]);
    });

    it('magebane-lizard-creature — Magebane Lizard counts noncreature spells only', () => {
      expect(
        play('Magebane Lizard', {
          seats: {
            P1: {
              hand: ['Scenario Gain', 'Scenario Bear', 'Scenario Gain'],
              battlefield: ['Magebane Lizard', ...lands('Forest', 3)],
            },
          },
          script: [
            P1('/^Cast Scenario Gain/'),
            P1('/^Cast Scenario Bear/'),
            P1('/^Cast Scenario Gain/'),
          ],
          expect: [life('P1', 39), life('P2', 40)],
        }),
      ).toEqual([]);
    });

    it('phyrexian-atlas-poison — Phyrexian Atlas drains opponents once they have three poison counters', () => {
      const tapWithPoison = (n: number) =>
        play('Phyrexian Atlas', {
          seats: {
            P1: {
              battlefield: ['Phyrexian Atlas', ...lands('Swamp', n)],
              hand: [...lands('Scenario Venom', n), 'Scenario Gain'],
            },
          },
          script: [
            ...Array.from({ length: n }, () => P1('/^Cast Scenario Venom/')),
            P1('/^Cast Scenario Gain/'),
          ],
          expect: [life('P1', 41), life('P2', n >= 3 ? 39 : 40), life('P3', n >= 3 ? 39 : 40)],
        });
      expect(tapWithPoison(3)).toEqual([]);
      expect(tapWithPoison(2)).toEqual([]);
    });

    it('wojek-investigator-hands — Wojek Investigator counts opponents with more cards than you', () => {
      expect(
        play('Wojek Investigator', {
          seats: {
            P1: { battlefield: ['Wojek Investigator'], hand: ['Scenario Denial'] },
            P2: { hand: ['Scenario Denial'] },
            P3: { hand: ['Scenario Denial', 'Scenario Denial', 'Scenario Denial'] },
          },
          script: [],
          expect: [],
          continue: { throughUpkeeps: 4 },
        }),
      ).toEqual([]);
      // P3 holds more cards than you; P2 holds as many, and P4 none.
      expect(count('Clue')).toBe(1);
    });
  });

  it('cosmos-elixir-otherwise — Cosmos Elixir gains life at the starting total, and draws no card', () => {
    expect(
      play('Cosmos Elixir', {
        seats: { P1: { battlefield: ['Cosmos Elixir'], libraryTop: ['Island'] } },
        script: [],
        expect: [life('P1', 42), zone('P1', 'hand', [], ['Island'])],
        ...COMBAT_TO_END,
      }),
    ).toEqual([]);
  });

  it('blowfly-infestation-clean — Blowfly Infestation ignores a creature without a -1/-1 counter', () => {
    expect(
      play('Blowfly Infestation', {
        seats: {
          P1: { hand: ['Scenario Doom'], battlefield: ['Blowfly Infestation', 'Swamp'] },
          P2: { battlefield: ['Scenario Bear', 'Scenario Runt'] },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Bear'])],
        expect: [zone('P2', 'battlefield', ['Scenario Runt'])],
      }),
    ).toEqual([]);
  });

  it('edgewall-innkeeper-plain — a creature without an Adventure draws nothing for Edgewall Innkeeper', () => {
    expect(
      play('Edgewall Innkeeper', {
        seats: {
          P1: {
            hand: ['Scenario Bear'],
            battlefield: ['Edgewall Innkeeper', 'Forest'],
            libraryTop: ['Island'],
          },
        },
        script: [P1('/^Cast Scenario Bear/')],
        expect: [zone('P1', 'hand', [], ['Island'])],
      }),
    ).toEqual([]);
  });

  it('gargos-ability — an ability that targets your creature does not make Gargos, Vicious Watcher fight', () => {
    expect(
      play('Gargos, Vicious Watcher', {
        seats: {
          P1: { battlefield: ['Gargos, Vicious Watcher', 'Scenario Thief', 'Scenario Bear'] },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [P1('/Scenario Thief/', ['Scenario Bear'])],
        expect: [zone('P2', 'battlefield', ['Scenario Ogre'])],
      }),
    ).toEqual([]);
  });

  it('geode-rager-goads — Geode Rager goads only the targeted player’s creatures', () => {
    expect(
      play('Geode Rager', {
        seats: {
          P1: { hand: ['Forest'], battlefield: ['Geode Rager'] },
          P2: { battlefield: ['Scenario Bear'] },
          P3: { battlefield: ['Scenario Ogre'] },
        },
        script: [P1('Play Forest'), P1('Targets for Geode Rager', ['P2'])],
        expect: [],
      }),
    ).toEqual([]);
    const goaded = lastRun!.engine
      .getState()
      .battlefield.filter((perm) => (perm as { goadedBy?: unknown[] }).goadedBy !== undefined)
      .map((perm) => perm.name);
    expect(goaded).toEqual(['Scenario Bear']);
  });
});
