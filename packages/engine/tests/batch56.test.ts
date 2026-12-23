/**
 * Batch 56 readings:
 * - triggers on the damage one source deals, counters you place, permanents tapped for mana, an
 *   opponent's activated abilities and cards put into a particular player's graveyard.
 * - damage to "any target that isn't a Dinosaur", "each other opponent" and "that creature's
 *   controller"; doubling a creature's power (CR 701.10b).
 * - groups exiled until the next end step, and returning cards from every graveyard.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch56-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Harsh Mentor'),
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
  creature('Scenario Ogre', 'Ogre', '4'),
  creature('Scenario Titan', 'Giant', '6'),
  creature('Scenario Serpent', 'Serpent', '3'),
  creature('Scenario Dino', 'Dinosaur', '6'),
  { ...creature('Scenario Whale', 'Whale', '4'), manaCost: '{3}' },
  { ...creature('Scenario Mammoth', 'Elephant', '4'), manaCost: '{4}' },
  creature('Scenario Pinger', 'Goblin', '1', '{T}: This creature deals 1 damage to any target.'),
  creature('Scenario Druid', 'Elf', '1', '{T}: Add {G}.'),
  spell('Scenario Bomb', 'Artifact', '{1}, Sacrifice this artifact: You gain 1 life.'),
  spell('Scenario Trinket', 'Artifact', ''),
  spell('Scenario Smash', 'Instant', 'Destroy target artifact.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Blast', 'Instant', 'Scenario Blast deals 5 damage to any target.'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Wither', 'Sorcery', 'Put two -1/-1 counters on target creature.'),
  spell('Scenario Growth', 'Sorcery', 'Put two +1/+1 counters on target creature.'),
  spell('Scenario Raise', 'Sorcery', 'Create a 1/1 white Soldier creature token.'),
  spell('Scenario Spark', 'Instant', 'You gain 1 life.', '{G}'),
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
    'batch56.test.ts',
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
const COMBAT = { continue: { throughCombat: true } };
const NEXT_MAIN = { continue: { throughPrecombatMains: 1 } };
const END_STEP = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
};
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

describe('batch 56', () => {
  it('batch56-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch56-refusals — an amount, a source or a target that cannot be read stays unread', () => {
    for (const line of [
      'Whenever a source you control deals X or more damage to a player, draw a card.',
      "Whenever an opponent activates an ability of a commander that isn't a mana ability, draw a card.",
      'Whenever an opponent taps this creature for mana, draw a card.',
      'Whenever this creature is dealt damage, it deals 1 damage to each other opponent.',
      "Whenever this creature is dealt damage, it deals 1 damage to any target that isn't a token.",
      'When this creature enters, double its toughness until end of turn.',
      "When this creature enters, return those cards to the battlefield under their owner's control at the beginning of the next end step.",
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  describe('damage triggers', () => {
    const blast = (caster: 'P1' | 'P2', name: string, target: string) =>
      play('Dragonborn Champion', {
        seats: {
          P1: {
            battlefield: ['Dragonborn Champion', ...(caster === 'P1' ? ['Mountain'] : [])],
            hand: caster === 'P1' ? [name] : [],
            libraryTop: ['Island'],
          },
          P2: caster === 'P2' ? { hand: [name], battlefield: ['Mountain'] } : {},
        },
        script: [(caster === 'P1' ? P1 : P2)(`/^Cast ${name}/`, [target])],
        expect: [
          caster === 'P1' && name === 'Scenario Blast' && target === 'P2'
            ? zone('P1', 'hand', ['Island'])
            : zone('P1', 'hand', [], ['Island']),
        ],
        ...(caster === 'P1' ? {} : NEXT_MAIN),
      });
    it('dragonborn-champion — Dragonborn Champion needs 5 damage from your source', () => {
      expect(blast('P1', 'Scenario Blast', 'P2')).toEqual([]);
      expect(blast('P1', 'Scenario Shock', 'P2')).toEqual([]);
      expect(blast('P2', 'Scenario Blast', 'P3')).toEqual([]);
    });

    it('dissipation-field-others — Dissipation Field ignores damage to another player', () => {
      expect(
        play('Dissipation Field', {
          seats: {
            P1: { battlefield: ['Dissipation Field'] },
            P2: { battlefield: ['Scenario Pinger'] },
          },
          script: [P2('/Scenario Pinger/', ['P3'])],
          expect: [life('P3', 39), zone('P2', 'battlefield', ['Scenario Pinger'])],
          ...NEXT_MAIN,
        }),
      ).toEqual([]);
    });

    it('repercussion-lethal — Repercussion still hits the controller of a dead creature', () => {
      expect(
        play('Repercussion', {
          seats: {
            P1: { hand: ['Scenario Blast'], battlefield: ['Mountain', 'Repercussion'] },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1('/^Cast Scenario Blast/', ['Scenario Bear'])],
          expect: [life('P2', 35), zone('P2', 'graveyard', ['Scenario Bear'])],
        }),
      ).toEqual([]);
    });

    it('wrathful-raptors — Wrathful Raptors cannot aim at a Dinosaur', () => {
      const aim = (target: string) =>
        play('Wrathful Raptors', {
          seats: {
            P1: { hand: ['Scenario Shock'], battlefield: ['Mountain', 'Wrathful Raptors'] },
            P2: { battlefield: ['Scenario Dino', 'Scenario Bear'] },
          },
          script: [
            P1('/^Cast Scenario Shock/', ['Wrathful Raptors']),
            P1('Targets for Wrathful Raptors', [target]),
          ],
          expect: [zone('P2', 'graveyard', ['Scenario Bear'])],
        });
      expect(aim('Scenario Bear')).toEqual([]);
      expect(() => aim('Scenario Dino')).toThrow(/Scenario Dino/);
    });

    it('spawning-kraken — Spawning Kraken counts a Serpent but not a Bear', () => {
      const hit = (attacker: string, krakens: number) => {
        expect(
          play('Spawning Kraken', {
            seats: {
              P1: { battlefield: [{ card: 'Spawning Kraken', tapped: true }, attacker] },
            },
            script: [P1('Declare attackers', ['P2'])],
            expect: [zone('P1', 'battlefield', ['Spawning Kraken'])],
            ...COMBAT,
          }),
        ).toEqual([]);
        expect(count('Kraken')).toBe(krakens);
      };
      hit('Scenario Serpent', 1);
      hit('Scenario Bear', 0);
    });
  });

  describe('counters you place', () => {
    const wither = (caster: 'P1' | 'P2', name: string, snakes: number) => {
      const mine = { hand: [name], battlefield: ['Swamp'] };
      expect(
        play('Hapatra, Vizier of Poisons', {
          seats: {
            P1: {
              battlefield: [
                'Hapatra, Vizier of Poisons',
                ...(caster === 'P1' ? mine.battlefield : []),
              ],
              hand: caster === 'P1' ? mine.hand : [],
            },
            P2: {
              battlefield: ['Scenario Titan', ...(caster === 'P2' ? mine.battlefield : [])],
              hand: caster === 'P2' ? mine.hand : [],
            },
          },
          script: [(caster === 'P1' ? P1 : P2)(`/^Cast ${name}/`, ['Scenario Titan'])],
          expect: [zone('P2', 'battlefield', ['Scenario Titan'])],
          ...(caster === 'P1' ? {} : NEXT_MAIN),
        }),
      ).toEqual([]);
      expect(count('Snake')).toBe(snakes);
    };
    it('hapatra — Hapatra, Vizier of Poisons makes one Snake for your -1/-1 counters only', () => {
      wither('P1', 'Scenario Wither', 1);
      wither('P1', 'Scenario Growth', 0);
      wither('P2', 'Scenario Wither', 0);
    });

    it('terrasymbiosis — Terrasymbiosis draws that many cards', () => {
      expect(
        play('Terrasymbiosis', {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: ['Forest', 'Terrasymbiosis', 'Scenario Bear'],
              libraryTop: ['Island', 'Plains', 'Swamp'],
            },
          },
          script: [P1('/^Cast Scenario Growth/', ['Scenario Bear']), P1('/^(Yes|Use|Accept)/')],
          expect: [zone('P1', 'hand', ['Island', 'Plains'], ['Swamp'])],
        }),
      ).toEqual([]);
    });
  });

  it('forbidden-orchard — Forbidden Orchard gives a Spirit to an opponent', () => {
    expect(
      play('Forbidden Orchard', {
        seats: { P1: { hand: ['Scenario Spark'], battlefield: ['Forbidden Orchard'] } },
        script: [P1('/^Cast Scenario Spark/'), P1('Targets for Forbidden Orchard', ['P3'])],
        expect: [life('P1', 41), zone('P3', 'battlefield', ['Spirit'])],
      }),
    ).toEqual([]);
  });

  describe('activated abilities', () => {
    const mentor = (script: unknown[], expected: unknown[], hand: string[] = []) =>
      play('Harsh Mentor', {
        seats: {
          P1: { battlefield: ['Harsh Mentor'] },
          P2: {
            hand,
            battlefield: ['Forest', 'Scenario Pinger', 'Scenario Bomb', 'Scenario Druid'],
          },
        },
        script,
        expect: expected,
        ...NEXT_MAIN,
      });
    it('harsh-mentor — Harsh Mentor punishes abilities that are not mana abilities', () => {
      expect(mentor([P2('/Scenario Pinger/', ['P3'])], [life('P2', 38)])).toEqual([]);
      // The artifact paid itself as a cost: it is judged as it last existed.
      expect(mentor([P2('/Scenario Bomb/')], [life('P2', 39)])).toEqual([]);
      expect(mentor([P2('/^Cast Scenario Spark/')], [life('P2', 41)], ['Scenario Spark'])).toEqual(
        [],
      );
    });

    it('immolation-shaman — Immolation Shaman ignores your own abilities', () => {
      expect(
        play('Immolation Shaman', {
          seats: { P1: { battlefield: ['Immolation Shaman', 'Scenario Pinger'] } },
          script: [P1('/Scenario Pinger/', ['P2'])],
          expect: [life('P1', 40), life('P2', 39)],
        }),
      ).toEqual([]);
    });
  });

  describe('whose graveyard', () => {
    const smash = (card: string, mine: boolean, expected: unknown[]) =>
      play(card, {
        seats: {
          P1: {
            hand: ['Scenario Smash'],
            battlefield: ['Mountain', card, ...(mine ? ['Scenario Trinket'] : [])],
          },
          P2: { battlefield: mine ? [] : ['Scenario Trinket'] },
        },
        script: [P1('/^Cast Scenario Smash/', ['Scenario Trinket'])],
        expect: expected,
      });
    it('scrapheap — Scrapheap sees your graveyard only', () => {
      expect(smash('Scrapheap', true, [life('P1', 41)])).toEqual([]);
      expect(smash('Scrapheap', false, [life('P1', 40)])).toEqual([]);
    });
    it('viridian-revel-own — Viridian Revel ignores your own artifact', () => {
      expect(
        smash('Viridian Revel', true, [zone('P1', 'graveyard', ['Scenario Trinket'])]),
      ).toEqual([]);
    });
  });

  describe('double power', () => {
    it('two-handed-axe — Two-Handed Axe doubles the equipped attacker', () => {
      expect(
        play('Two-Handed Axe // Sweeping Cleave', {
          seats: {
            P1: {
              battlefield: [
                'Scenario Ogre',
                {
                  card: 'Two-Handed Axe // Sweeping Cleave',
                  attachedTo: { player: 'P1', card: 'Scenario Ogre' },
                },
              ],
            },
          },
          script: [P1('Declare attackers', ['P2'])],
          expect: [life('P2', 32)],
          ...COMBAT,
        }),
      ).toEqual([]);
    });

    it('legion-leadership — Legion Leadership doubles power and gives first strike', () => {
      expect(
        play('Legion Leadership // Legion Stronghold', {
          seats: {
            P1: {
              hand: ['Legion Leadership // Legion Stronghold'],
              battlefield: [...lands('Mountain', 2), 'Scenario Ogre'],
            },
          },
          script: [P1('/^Cast Legion Leadership/', ['Scenario Ogre'])],
          expect: [
            stats('Scenario Ogre', 8, 4),
            { keywords: { card: 'Scenario Ogre', has: ['first strike'] } },
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('exiled until the end step', () => {
    it('ghostway — Ghostway returns the cards, never a token', () => {
      expect(
        play('Ghostway', {
          seats: {
            P1: {
              hand: ['Scenario Raise', 'Ghostway'],
              battlefield: [...lands('Plains', 4), 'Scenario Bear'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [P1('/^Cast Scenario Raise/'), P1('Pass priority'), P1('/^Cast Ghostway/')],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear'], ['Soldier']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
          ...END_STEP,
        }),
      ).toEqual([]);
    });

    it('hide-on-the-ceiling — Hide on the Ceiling returns cards to their owners', () => {
      expect(
        play('Hide on the Ceiling', {
          seats: {
            P1: {
              hand: ['Hide on the Ceiling'],
              battlefield: [...lands('Island', 3), 'Scenario Trinket'],
            },
            P2: { battlefield: ['Scenario Ogre'] },
          },
          script: [P1('/^Cast Hide on the Ceiling.*X ?= ?2/'), P1('Target Scenario Trinket')],
          expect: [
            { event: { type: 'exile', count: 2 } },
            zone('P1', 'battlefield', ['Scenario Trinket'], ['Scenario Ogre']),
            zone('P2', 'battlefield', ['Scenario Ogre']),
          ],
          ...END_STEP,
        }),
      ).toEqual([]);
    });
  });

  describe('mana value up to the source power', () => {
    it('alesha — Alesha, Who Laughs at Fate counts the counter she just got', () => {
      const raid = (card: string) =>
        play('Alesha, Who Laughs at Fate', {
          seats: { P1: { battlefield: ['Alesha, Who Laughs at Fate'], graveyard: [card] } },
          script: [P1('Declare attackers', ['P2'])],
          expect: [
            card === 'Scenario Whale'
              ? zone('P1', 'battlefield', [card])
              : zone('P1', 'graveyard', [card]),
          ],
          ...END_STEP,
        });
      expect(raid('Scenario Whale')).toEqual([]);
      expect(raid('Scenario Mammoth')).toEqual([]);
    });

    it('carmen-too-big — Carmen, Cruel Skymarcher cannot return a mana value 3 card', () => {
      expect(() =>
        play('Carmen, Cruel Skymarcher', {
          seats: {
            P1: { battlefield: ['Carmen, Cruel Skymarcher'], graveyard: ['Scenario Whale'] },
          },
          script: [P1('Declare attackers', ['P2']), P1('Target Scenario Whale')],
          expect: [],
          ...COMBAT,
        }),
      ).toThrow(/unused step/);
    });
  });

  it('loyal-warhound — Loyal Warhound finds a Plains only when an opponent has more lands', () => {
    const enter = (theirs: number) =>
      play('Loyal Warhound', {
        seats: {
          P1: {
            hand: ['Loyal Warhound'],
            battlefield: lands('Plains', 2),
            libraryTop: ['Island', 'Plains'],
          },
          P2: { battlefield: lands('Forest', theirs) },
        },
        script: [P1('/^Cast Loyal Warhound/'), ...(theirs > 2 ? [P1('/^Put Plains/')] : [])],
        expect: [zone('P1', 'battlefield', ['Loyal Warhound'], ['Island'])],
      });
    expect(enter(3)).toEqual([]);
    expect(count('Plains')).toBe(3);
    expect(enter(2)).toEqual([]);
    expect(count('Plains')).toBe(2);
  });
});
