/**
 * Batch 59 readings:
 * - skipped untap steps, combat phases and turns.
 * - "you may pay that much life. If you do, …" and "you may have it deal …".
 * - the defending player, the caster and each player acting on their own cards.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch59-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Goblin Arsonist'),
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
  creature('Scenario Hero', 'Human', '3'),
  spell('Scenario Flash', 'Instant', 'You gain 1 life.'),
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
  { name: 'Scenario Hoard', typeLine: 'Artifact — Treasure', manaCost: '{1}' },
  spell('Scenario Link', 'Enchantment', 'Creatures you control have lifelink.'),
  spell('Scenario Plague', 'Enchantment', 'Creatures you control have infect.'),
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
    'batch59.test.ts',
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

describe('batch 59', () => {
  it('batch59-parse', () => {
    for (const { card: input } of fixture.cards)
      expect(interpretCard(input).unmodeledReasons, input.name).toEqual([]);
  });

  it('batch59-refusals', () => {
    for (const text of [
      // "That player" is another target of the same ability, which a target can't be limited by.
      'When this creature dies, target player skips their next untap step. Destroy up to five target permanents that player controls.',
      // A creature that is not the attacker has no defending player.
      'When this creature enters, defending player mills half their library, rounded up.',
      // Nobody is named, so "that player" is nobody.
      "When this creature enters, that player returns a land they control to its owner's hand.",
    ])
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
  });

  describe('skipped steps, phases and turns', () => {
    const turnPlayer = () =>
      (lastRun!.engine.getState() as unknown as { currentTurnPlayer: string }).currentTurnPlayer;

    it('eater-of-days-two-turns — Eater of Days skips your next two turns', () => {
      const failures = play('Eater of Days', {
        seats: {
          P1: { hand: ['Eater of Days'], battlefield: lands('Plains', 4) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Eater of Days/')],
        continue: { throughPrecombatMains: 7 },
        end: { turn: 11 },
        expect: [{ event: { type: 'skipped', count: 2 } }],
      });
      expect(failures).toEqual([]);
      expect(turnPlayer()).toBe('P2');
    });

    it('brine-elemental-untap — Brine Elemental makes each opponent skip an untap step', () => {
      const failures = play('Brine Elemental', {
        seats: {
          P1: { hand: ['Brine Elemental'], battlefield: lands('Island', 10) },
          P2: { battlefield: [{ card: 'Forest', tapped: true }] },
        },
        script: [P1('/^Cast .*face down/i'), P1('/^Turn .*face up/i')],
        ...NEXT_MAIN,
        expect: [{ tapped: { card: 'Forest', player: 'P2', equals: true } }],
      });
      expect(failures).toEqual([]);
    });

    it('blinding-angel-combat — Blinding Angel makes the damaged player skip a combat phase', () => {
      const failures = play('Blinding Angel', {
        seats: { P1: { battlefield: ['Blinding Angel'] } },
        script: [P1('Declare attackers', ['P2'])],
        continue: { throughCombat: true },
        expect: [life('P2', 38), { event: { type: 'willSkip', count: 1 } }],
      });
      expect(failures).toEqual([]);
    });
  });

  describe('optional costs and damage', () => {
    it('niv-mizzet-declines — Niv-Mizzet, Ghost Counsel draws nothing when you keep the life', () => {
      expect(
        play('Niv-Mizzet, Ghost Counsel', {
          seats: {
            P1: {
              hand: ['Scenario Gain'],
              battlefield: ['Niv-Mizzet, Ghost Counsel', 'Plains'],
              libraryTop: ['Island'],
            },
          },
          script: [P1('/^Cast Scenario Gain/'), P1("/^(Decline|Don't)/")],
          expect: [life('P1', 41), zone('P1', 'hand', [], ['Island'])],
        }),
      ).toEqual([]);
    });

    it("mask-of-griselbrand-pays-power — Mask of Griselbrand pays the dead creature's power", () => {
      expect(
        play('Mask of Griselbrand', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: [
                'Swamp',
                'Scenario Hero',
                {
                  card: 'Mask of Griselbrand',
                  attachedTo: { player: 'P1', card: 'Scenario Hero' },
                },
              ],
              libraryTop: ['Island', 'Plains', 'Forest', 'Mountain'],
            },
          },
          script: [P1('/^Cast Scenario Doom/', ['Scenario Hero']), P1('/^Pay/')],
          expect: [
            life('P1', 37),
            zone('P1', 'hand', ['Island', 'Plains', 'Forest'], ['Mountain']),
          ],
        }),
      ).toEqual([]);
    });

    it("mask-of-griselbrand-too-little-life — Mask of Griselbrand offers nothing you can't pay", () => {
      expect(
        play('Mask of Griselbrand', {
          seats: {
            P1: {
              life: 2,
              hand: ['Scenario Doom'],
              battlefield: [
                'Swamp',
                'Scenario Hero',
                {
                  card: 'Mask of Griselbrand',
                  attachedTo: { player: 'P1', card: 'Scenario Hero' },
                },
              ],
              libraryTop: ['Island'],
            },
          },
          script: [P1('/^Cast Scenario Doom/', ['Scenario Hero'])],
          expect: [life('P1', 2), zone('P1', 'hand', [], ['Island'])],
        }),
      ).toEqual([]);
    });

    it('goblin-arsonist-dies — Goblin Arsonist deals its damage only if you say so', () => {
      const go = (answer: string) =>
        play('Goblin Arsonist', {
          seats: { P1: { hand: ['Scenario Doom'], battlefield: ['Goblin Arsonist', 'Swamp'] } },
          script: [
            P1('/^Cast Scenario Doom/', ['Goblin Arsonist']),
            P1('Targets for Goblin Arsonist', ['P2']),
            P1(answer),
          ],
          expect: [life('P2', answer.includes('Yes') ? 39 : 40)],
        });
      expect(go('/^(Yes|Use|Accept)/')).toEqual([]);
      expect(go("/^(No|Decline|Don't)/")).toEqual([]);
    });
  });

  describe('players acting on their own cards', () => {
    it('price-of-glory-own-turn — Price of Glory spares lands tapped on your own turn', () => {
      expect(
        play('Price of Glory', {
          seats: { P1: { hand: ['Scenario Gain'], battlefield: ['Price of Glory', 'Island'] } },
          script: [P1('/^Cast Scenario Gain/')],
          expect: [zone('P1', 'battlefield', ['Island'])],
        }),
      ).toEqual([]);
    });

    it("scytheclaw-raptor-own-turn — Scytheclaw Raptor ignores a spell on its caster's turn", () => {
      expect(
        play('Scytheclaw Raptor', {
          seats: { P1: { hand: ['Scenario Gain'], battlefield: ['Scytheclaw Raptor', 'Island'] } },
          script: [P1('/^Cast Scenario Gain/')],
          expect: [life('P1', 41)],
        }),
      ).toEqual([]);
    });

    it('burning-earth-basic — Burning Earth ignores basic lands', () => {
      expect(
        play('Burning Earth', {
          seats: { P1: { hand: ['Scenario Gain'], battlefield: ['Burning Earth', 'Island'] } },
          script: [P1('/^Cast Scenario Gain/')],
          expect: [life('P1', 41)],
        }),
      ).toEqual([]);
    });

    it('fecundity-decline — Fecundity lets the controller decline', () => {
      expect(
        play('Fecundity', {
          seats: {
            P1: { hand: ['Scenario Doom'], battlefield: ['Fecundity', 'Swamp'] },
            P2: { battlefield: ['Scenario Bear'], libraryTop: ['Island'] },
          },
          script: [P1('/^Cast Scenario Doom/', ['Scenario Bear']), P2("Don't")],
          expect: [zone('P2', 'hand', [], ['Island'])],
        }),
      ).toEqual([]);
    });

    it("yaroks-fenlurker-each-opponent — Yarok's Fenlurker has each opponent exile a card of their choice", () => {
      expect(
        play("Yarok's Fenlurker", {
          seats: {
            P1: { hand: ["Yarok's Fenlurker", 'Island'], battlefield: lands('Swamp', 2) },
            P2: { hand: ['Forest', 'Mountain'] },
            P3: { hand: ['Plains'] },
          },
          script: [P1("/^Cast Yarok's Fenlurker/"), P2('Exile Mountain')],
          expect: [
            zone('P2', 'exile', ['Mountain']),
            zone('P2', 'hand', ['Forest']),
            zone('P3', 'exile', ['Plains']),
            zone('P1', 'hand', ['Island']),
          ],
        }),
      ).toEqual([]);
    });

    it('ancestral-statue-returns — Ancestral Statue returns a nonland permanent you control', () => {
      expect(
        play('Ancestral Statue', {
          seats: {
            P1: {
              hand: ['Ancestral Statue'],
              battlefield: ['Scenario Trinket', ...lands('Plains', 4)],
            },
          },
          script: [P1('/^Cast Ancestral Statue/'), P1('/Return Scenario Trinket/')],
          expect: [
            zone('P1', 'hand', ['Scenario Trinket'], ['Plains']),
            zone('P1', 'battlefield', ['Ancestral Statue']),
          ],
        }),
      ).toEqual([]);
    });

    it('rampage-of-the-valkyries-others — Rampage of the Valkyries spares its controller', () => {
      expect(
        play('Rampage of the Valkyries', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Rampage of the Valkyries', 'Blinding Angel', 'Scenario Bear', 'Swamp'],
            },
            P2: { battlefield: ['Scenario Wolf'] },
          },
          script: [P1('/^Cast Scenario Doom/', ['Blinding Angel'])],
          expect: [
            zone('P2', 'graveyard', ['Scenario Wolf']),
            zone('P1', 'battlefield', ['Scenario Bear']),
          ],
        }),
      ).toEqual([]);
    });
  });

  describe('counts and conditions', () => {
    it('biovisionary-three — Biovisionary needs a fourth', () => {
      expect(
        play('Biovisionary', {
          seats: { P1: { battlefield: [...lands('Biovisionary', 3), 'Scenario Bear'] } },
          script: [P1('Declare attackers', lands('__no_attack__', 4))],
          ...COMBAT_TO_END,
          expect: [life('P2', 40)],
        }),
      ).toEqual([]);
    });

    it('resolute-archangel-above — Resolute Archangel leaves a higher life total alone', () => {
      expect(
        play('Resolute Archangel', {
          seats: {
            P1: { life: 45, hand: ['Resolute Archangel'], battlefield: lands('Plains', 7) },
          },
          script: [P1('/^Cast Resolute Archangel/')],
          expect: [life('P1', 45)],
        }),
      ).toEqual([]);
    });

    it('sanctum-of-calm-waters-shrines — Sanctum of Calm Waters draws for each Shrine, then discards', () => {
      expect(
        play('Sanctum of Calm Waters', {
          seats: {
            P1: {
              battlefield: ['Sanctum of Calm Waters'],
              hand: ['Swamp'],
              libraryTop: ['Island', 'Mountain'],
            },
          },
          script: [P1('/^(Yes|Use|Accept)/'), P1('Discard Swamp')],
          continue: { throughPrecombatMains: 4 },
          end: { turn: 8 },
          expect: [zone('P1', 'hand', ['Island', 'Mountain']), zone('P1', 'graveyard', ['Swamp'])],
        }),
      ).toEqual([]);
    });

    it("orchard-warden-toughness — Orchard Warden gains the entering Treefolk's toughness", () => {
      expect(
        play('Orchard Warden', {
          seats: {
            P1: {
              hand: ['Orchard Warden'],
              battlefield: ['Orchard Warden', ...lands('Forest', 6)],
            },
          },
          script: [P1('/^Cast Orchard Warden/'), P1('/^(Yes|Use|Accept)/')],
          expect: [life('P1', 46)],
        }),
      ).toEqual([]);
    });

    it('ghost-spider-attackers — Ghost-Spider, Gwen Stacy counts every attacking creature', () => {
      expect(
        play('Ghost-Spider, Gwen Stacy', {
          seats: { P1: { battlefield: ['Ghost-Spider, Gwen Stacy', 'Scenario Bear'] } },
          script: [P1('Declare attackers', ['P2', 'P3'])],
          continue: { throughCombat: true },
          expect: [life('P2', 34), life('P3', 38)],
        }),
      ).toEqual([]);
    });

    it('gempalm-incinerator-goblins — Gempalm Incinerator counts Goblins when cycled', () => {
      expect(
        play('Gempalm Incinerator', {
          seats: {
            P1: {
              hand: ['Gempalm Incinerator'],
              battlefield: ['Goblin Arsonist', 'Scenario Aimer', 'Mountain', 'Mountain'],
            },
            P2: { battlefield: ['Scenario Wolf'] },
          },
          script: [
            P1('/Gempalm Incinerator.*(Cycling|Discard)/i'),
            P1('Targets for Gempalm Incinerator', ['Scenario Wolf']),
            P1('/^(Yes|Use|Accept)/'),
          ],
          expect: [zone('P2', 'graveyard', ['Scenario Wolf'])],
        }),
      ).toEqual([]);
    });

    it("hawkeyes-bow-taps — Hawkeye's Bow damages each opponent when its bearer taps", () => {
      expect(
        play("Hawkeye's Bow", {
          seats: {
            P1: {
              battlefield: [
                'Scenario Thief',
                {
                  card: "Hawkeye's Bow",
                  attachedTo: { player: 'P1', card: 'Scenario Thief' },
                },
              ],
            },
            P2: { battlefield: ['Scenario Bear'] },
          },
          script: [P1('/Scenario Thief.*Tap target/', ['Scenario Bear'])],
          expect: [life('P1', 40), life('P2', 39), life('P3', 39), life('P4', 39)],
        }),
      ).toEqual([]);
    });

    it('promise-of-bunrei-spirits — Promise of Bunrei becomes four Spirits', () => {
      expect(
        play('Promise of Bunrei', {
          seats: {
            P1: {
              hand: ['Scenario Doom'],
              battlefield: ['Promise of Bunrei', 'Scenario Bear', 'Swamp'],
            },
          },
          script: [P1('/^Cast Scenario Doom/', ['Scenario Bear'])],
          expect: [zone('P1', 'graveyard', ['Promise of Bunrei'])],
        }),
      ).toEqual([]);
      expect(count('Spirit')).toBe(4);
    });

    it('tivash-demon — Tivash, Gloom Summoner makes a Demon as big as the life you gained', () => {
      expect(
        play('Tivash, Gloom Summoner', {
          seats: {
            P1: {
              hand: ['Scenario Gain'],
              battlefield: ['Tivash, Gloom Summoner', 'Swamp'],
            },
          },
          script: [
            P1('/^Cast Scenario Gain/'),
            P1('Declare attackers', ['__no_attack__']),
            P1('/^Pay/'),
          ],
          ...COMBAT_TO_END,
          expect: [life('P1', 40), stats('Demon', 1, 1)],
        }),
      ).toEqual([]);
    });
  });

  describe('damage a permanent deals to its own controller', () => {
    const upkeepWith = (enchantment: string, expect_: unknown[]) =>
      play('Black Market Tycoon', {
        continue: { throughUpkeeps: 4 },
        seats: {
          P1: {
            battlefield: ['Black Market Tycoon', 'Scenario Hoard', enchantment],
          },
        },
        script: [P1('/Create a Treasure token/')],
        expect: expect_,
      });

    it('black-market-tycoon-lifelink — Black Market Tycoon with lifelink gains the life back', () => {
      expect(upkeepWith('Scenario Link', [life('P1', 40)])).toEqual([]);
    });

    it('black-market-tycoon-infect — Black Market Tycoon with infect gives poison counters', () => {
      expect(
        upkeepWith('Scenario Plague', [life('P1', 40), { poison: { player: 'P1', equals: 4 } }]),
      ).toEqual([]);
    });
  });
});
