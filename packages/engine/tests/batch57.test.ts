/**
 * Batch 57 readings: events a trigger can name.
 * - mana spent on spells (expend, CR 700.14), dice rolled, noncombat damage to a player.
 * - lands and spells played, by kind and by the zone they came from.
 * - cards crossing your graveyard during your turn, and permanents that leave without dying.
 * - historic, modified and equipped creatures, and creatures with counters on them.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch57-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Wizened Mentor'),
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
  { ...creature('Scenario Regent', 'Human'), typeLine: 'Legendary Creature — Human' },
  creature('Scenario Pinger', 'Goblin', '1', '{T}: This creature deals 1 damage to any target.'),
  creature('Scenario Druid', 'Elf', '1', '{T}: Add {G}.'),
  { ...creature('Scenario Whelp', 'Drake', '1'), toughness: '2' },
  spell('Scenario Trinket', 'Artifact', ''),
  spell('Scenario Machine', 'Artifact', '{4}: You gain 1 life.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Recall', 'Instant', "Return target creature to its owner's hand."),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell(
    'Scenario Raise',
    'Instant',
    'Return target creature card from your graveyard to the battlefield.',
  ),
  spell('Scenario Two', 'Sorcery', 'You gain 1 life.', '{2}'),
  spell('Scenario Three', 'Sorcery', 'You gain 1 life.', '{3}'),
  spell(
    'Scenario Glimpse',
    'Sorcery',
    'Exile the top card of your library. You may play that card this turn.',
  ),
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+0.\nEquip {1}'),
  { name: 'Scenario Keep', typeLine: 'Legendary Land', oracleText: '{T}: Add {G}.' },
  spell('Scenario Purge', 'Sorcery', 'Exile target card from a graveyard.'),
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
    'batch57.test.ts',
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
const count = (name: string, player = 'P1'): number =>
  lastRun!.engine
    .getState()
    .battlefield.filter((perm) => perm.name === name && perm.controllerId === player).length;

describe('batch 57', () => {
  it('batch57-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch57-refusals — an event the engine cannot see exactly stays unread', () => {
    for (const line of [
      'Whenever you expend X, draw a card.',
      'Whenever you roll a 6, draw a card.',
      'Whenever you play a land from your hand, draw a card.',
      'Whenever one or more creature cards are put into your graveyard from anywhere, draw a card.',
      'Whenever this creature leaves the battlefield without attacking, draw a card.',
      'Whenever you discard one or more cards, draw a card.',
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  it('marit-lage — Marit Lage keeps its printed capitals', () => {
    const def = probe(
      'When this creature enters, create Marit Lage, a legendary 20/20 black Avatar creature token with flying and indestructible.',
    );
    expect(JSON.stringify(def.triggers)).toContain('"name":"Marit Lage"');
  });

  describe('expend', () => {
    it('teapot-slinger-short — three mana is not four, and a fifth is not a second fourth', () => {
      const cast = (hand: string[]) =>
        play('Teapot Slinger', {
          seats: { P1: { hand, battlefield: ['Teapot Slinger', ...lands('Island', 7)] } },
          script: hand.map((name) => P1(`/^Cast ${name}/`)),
          expect: [life('P2', hand.length === 1 ? 40 : 38)],
        });
      expect(cast(['Scenario Three'])).toEqual([]);
      expect(cast(['Scenario Two', 'Scenario Three', 'Scenario Two'])).toEqual([]);
    });

    it('teapot-slinger-ability — mana spent on an ability is not spent to cast a spell', () => {
      expect(
        play('Teapot Slinger', {
          seats: {
            P1: { battlefield: ['Teapot Slinger', 'Scenario Machine', ...lands('Island', 4)] },
          },
          script: [P1('/Scenario Machine/')],
          expect: [life('P1', 41), life('P2', 40)],
        }),
      ).toEqual([]);
    });
  });

  it('chandras-spitfire-combat — combat damage and your own damage do not count', () => {
    expect(
      play("Chandra's Spitfire", {
        seats: {
          P1: { battlefield: ["Chandra's Spitfire", 'Mountain'], hand: ['Scenario Shock'] },
        },
        script: [P1('/^Cast Scenario Shock/', ['P1'])],
        expect: [life('P1', 38), stats("Chandra's Spitfire", 1, 3)],
      }),
    ).toEqual([]);
  });

  it('wizened-mentor-mana — a mana ability does not trigger Wizened Mentor', () => {
    const use = (card: string, script: unknown[]) =>
      play('Wizened Mentor', {
        seats: {
          P1: { battlefield: ['Wizened Mentor'] },
          P2: { battlefield: [card, 'Forest'], hand: ['Scenario Two'] },
        },
        script,
        expect: [],
        ...NEXT_MAIN,
      });
    expect(use('Scenario Druid', [P2('/^Cast Scenario Two/')])).toEqual([]);
    expect(count('Zombie')).toBe(0);
  });

  describe('cards crossing your graveyard', () => {
    it('kishla-skimmer-other-turn — Kishla Skimmer waits for your turn and triggers once', () => {
      const seat = {
        battlefield: ['Kishla Skimmer', 'Swamp', 'Swamp'],
        graveyard: ['Scenario Bear', 'Scenario Ogre'],
        libraryTop: ['Island', 'Mountain'],
      };
      expect(
        play('Kishla Skimmer', {
          seats: { P1: { ...seat, hand: ['Scenario Raise', 'Scenario Raise'] } },
          script: [
            P1('/^Cast Scenario Raise/', ['Scenario Bear']),
            P1('/^Cast Scenario Raise/', ['Scenario Ogre']),
          ],
          expect: [
            zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Ogre']),
            zone('P1', 'hand', ['Island'], ['Mountain']),
          ],
        }),
      ).toEqual([]);
      expect(
        play('Kishla Skimmer', {
          seats: { P1: seat, P2: { hand: ['Scenario Purge'], battlefield: ['Island'] } },
          script: [P2('/^Cast Scenario Purge/', ['Scenario Bear'])],
          expect: [
            zone('P1', 'graveyard', ['Scenario Ogre'], ['Scenario Bear']),
            zone('P1', 'hand', [], ['Island']),
          ],
          ...NEXT_MAIN,
        }),
      ).toEqual([]);
    });

    it('quintorius — Quintorius, Field Historian makes one Spirit for a card that leaves', () => {
      expect(
        play('Quintorius, Field Historian', {
          seats: {
            P1: {
              battlefield: ['Quintorius, Field Historian', 'Swamp'],
              hand: ['Scenario Raise'],
              graveyard: ['Scenario Bear'],
            },
          },
          script: [P1('/^Cast Scenario Raise/', ['Scenario Bear'])],
          expect: [stats('Spirit', 4, 2)],
        }),
      ).toEqual([]);
      expect(count('Spirit')).toBe(1);
    });
  });

  describe('lands and spells played', () => {
    it('city-of-traitors-itself — City of Traitors survives its own land drop', () => {
      expect(
        play('City of Traitors', {
          seats: { P1: { hand: ['City of Traitors'] } },
          script: [P1('Play City of Traitors')],
          expect: [zone('P1', 'battlefield', ['City of Traitors'])],
        }),
      ).toEqual([]);
    });

    // A hideaway card is played while an ability resolves, not as a priority action.
    it('hideaway-land-play — Pia Nalaar, Consul of Revival and City of Traitors see a land played from hideaway', () => {
      const failures = play('Pia Nalaar, Consul of Revival', {
        seats: {
          P1: {
            hand: ['Rabble Rousing'],
            battlefield: [
              'Pia Nalaar, Consul of Revival',
              'City of Traitors',
              ...lands('Plains', 5),
              ...lands('Scenario Bear', 8),
            ],
            libraryTop: ['Forest', ...lands('Scenario Trinket', 4)],
          },
        },
        script: [
          P1('/^Cast Rabble Rousing/'),
          P1('/Forest/'),
          P1('Declare attackers', ['P2', ...lands('__no_attack__', 8)]),
          P1('Play Forest'),
          P1('/^Pia Nalaar/'),
        ],
        continue: { throughCombat: true },
        expect: [zone('P1', 'battlefield', ['Forest', 'Citizen', 'Thopter'], ['City of Traitors'])],
      });
      expect(failures).toEqual([]);
      expect(count('Thopter')).toBe(1);
    });

    it('shanid-lands — Shanid, Sleepers’ Scourge sees a legendary land, not a basic', () => {
      const drop = (land: string) =>
        play("Shanid, Sleepers' Scourge", {
          seats: { P1: { hand: [land], battlefield: ["Shanid, Sleepers' Scourge"] } },
          script: [P1(`Play ${land}`)],
          expect: [life('P1', land === 'Scenario Keep' ? 39 : 40)],
        });
      expect(drop('Scenario Keep')).toEqual([]);
      expect(drop('Forest')).toEqual([]);
    });

    it('pia-nalaar-hand — Pia Nalaar, Consul of Revival ignores a land from hand', () => {
      const go = (exiled: string, script: unknown[]) => {
        const failures = play('Pia Nalaar, Consul of Revival', {
          seats: {
            P1: {
              hand: ['Scenario Glimpse', 'Forest'],
              battlefield: ['Pia Nalaar, Consul of Revival', ...lands('Mountain', 3)],
              libraryTop: [exiled],
            },
          },
          script,
          expect: [],
        });
        expect(failures).toEqual([]);
        return count('Thopter');
      };
      expect(go('Island', [P1('Play Forest')])).toBe(0);
      expect(
        go('Scenario Trinket', [P1('/^Cast Scenario Glimpse/'), P1('/^Cast Scenario Trinket/')]),
      ).toBe(1);
    });
  });

  it('cityscape-leveler-attack — Cityscape Leveler destroys again when it attacks', () => {
    expect(
      play('Cityscape Leveler', {
        seats: {
          P1: { battlefield: ['Cityscape Leveler'] },
          P2: { battlefield: ['Scenario Trinket'] },
        },
        script: [P1('Declare attackers', ['P2']), P1('Target Scenario Trinket')],
        expect: [zone('P2', 'battlefield', ['Powerstone'], ['Scenario Trinket'])],
        ...COMBAT,
      }),
    ).toEqual([]);
  });

  it('ironsoul-together — Ironsoul Enforcer returns nothing when two creatures attack', () => {
    expect(
      play('Ironsoul Enforcer', {
        seats: {
          P1: {
            battlefield: ['Ironsoul Enforcer', 'Scenario Bear'],
            graveyard: ['Scenario Trinket'],
          },
        },
        script: [P1('Declare attackers', ['P2', 'P2'])],
        expect: [zone('P1', 'graveyard', ['Scenario Trinket'])],
        ...COMBAT,
      }),
    ).toEqual([]);
  });

  it('ironsoul-commander — Ironsoul Enforcer that is a commander itself triggers once, not twice', () => {
    expect(
      play('Ironsoul Enforcer', {
        commanders: { P1: ['Ironsoul Enforcer'] },
        seats: {
          P1: {
            battlefield: ['Ironsoul Enforcer'],
            graveyard: ['Scenario Trinket', 'Ruby Medallion'],
          },
        },
        script: [
          P1('Declare attackers', ['P2']),
          P1('Targets for Ironsoul Enforcer', ['Scenario Trinket']),
        ],
        expect: [
          zone('P1', 'battlefield', ['Scenario Trinket']),
          zone('P1', 'graveyard', ['Ruby Medallion']),
        ],
        ...COMBAT,
      }),
    ).toEqual([]);
  });

  it('three-tree-scribe-dies — dying is not leaving "without dying"; its own departure counts', () => {
    const remove = (spellName: string, target: string) =>
      play('Three Tree Scribe', {
        seats: {
          P1: {
            battlefield: ['Three Tree Scribe', 'Scenario Bear', 'Island'],
            hand: [spellName],
          },
        },
        script: [P1(`/^Cast ${spellName}/`, [target])],
        expect: [
          target === 'Scenario Bear'
            ? stats('Three Tree Scribe', 2, 3)
            : stats('Scenario Bear', 3, 3),
        ],
      });
    expect(remove('Scenario Doom', 'Scenario Bear')).toEqual([]);
    expect(remove('Scenario Recall', 'Three Tree Scribe')).toEqual([]);
  });

  describe('which creatures count', () => {
    const swing = (card: string, attacker: unknown, extra: Record<string, unknown> = {}) =>
      play(card, {
        seats: {
          P1: {
            battlefield: [{ card, tapped: true }, attacker],
            libraryTop: ['Island'],
            ...extra,
          },
        },
        script: [P1('Declare attackers', ['P2'])],
        expect: [],
        ...COMBAT,
      });
    const drew = () => lastRun!.engine.getState().players[0]!.hand.length > 0;

    it('haliya-no-counter — Haliya, Ascendant Cadet needs a counter on the creature', () => {
      expect(swing('Haliya, Ascendant Cadet', 'Scenario Bear')).toEqual([]);
      expect(drew()).toBe(false);
    });

    it('sp-dr-modified — SP//dr, Piloted by Peni counts Equipment, not an unmodified creature', () => {
      expect(swing('SP//dr, Piloted by Peni', 'Scenario Bear')).toEqual([]);
      expect(drew()).toBe(false);
      expect(
        play('SP//dr, Piloted by Peni', {
          seats: {
            P1: {
              battlefield: [
                { card: 'SP//dr, Piloted by Peni', tapped: true },
                'Scenario Bear',
                { card: 'Scenario Blade', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              ],
              libraryTop: ['Island'],
            },
          },
          script: [P1('Declare attackers', ['P2'])],
          expect: [zone('P1', 'hand', ['Island'])],
          ...COMBAT,
        }),
      ).toEqual([]);
    });

    it('aya-artifact — Aya of Alexandria: a plain creature is not historic', () => {
      expect(swing('Aya of Alexandria', 'Scenario Bear')).toEqual([]);
      expect(count('Assassin')).toBe(0);
      expect(swing('Aya of Alexandria', 'Scenario Regent')).toEqual([]);
      expect(count('Assassin')).toBe(1);
    });
  });

  it('symmetry-matrix-unequal — Symmetry Matrix asks nothing for a 1/2', () => {
    expect(
      play('Symmetry Matrix', {
        seats: {
          P1: {
            battlefield: ['Symmetry Matrix', ...lands('Forest', 2)],
            hand: ['Scenario Whelp'],
            libraryTop: ['Island'],
          },
        },
        script: [P1('/^Cast Scenario Whelp/')],
        expect: [zone('P1', 'hand', [], ['Island'])],
      }),
    ).toEqual([]);
  });

  it('stone-haven-unequipped — Stone Haven Outfitter ignores an unequipped creature', () => {
    expect(
      play('Stone Haven Outfitter', {
        seats: {
          P1: {
            battlefield: ['Stone Haven Outfitter', 'Scenario Bear', 'Swamp'],
            hand: ['Scenario Doom'],
            libraryTop: ['Island'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Bear'])],
        expect: [zone('P1', 'hand', [], ['Island'])],
      }),
    ).toEqual([]);
  });

  it('eomer — Éomer, Marshal of Rohan sees an attacking legend die, once', () => {
    expect(
      play('Éomer, Marshal of Rohan', {
        seats: {
          P1: {
            battlefield: [{ card: 'Éomer, Marshal of Rohan', tapped: true }, 'Scenario Regent'],
          },
          P2: { battlefield: ['Scenario Ogre'] },
        },
        script: [
          P1('Declare attackers', ['P2']),
          P2('Declare blockers', ['Scenario Regent']),
          // The extra combat phase: Éomer is untapped and attacks.
          P1('Declare attackers', ['P2']),
          P2('Declare blockers', ['__no_block__']),
        ],
        expect: [zone('P1', 'graveyard', ['Scenario Regent']), life('P2', 36)],
        ...COMBAT,
      }),
    ).toEqual([]);
  });
});
