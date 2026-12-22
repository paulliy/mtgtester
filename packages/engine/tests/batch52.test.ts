/**
 * Batch 52 readings:
 * - explore (CR 701.44), incubate and the Incubator token (CR 701.53, 111.10i).
 * - poison counters by effect, and tokens with toxic or "This token can't block."
 * - "plays a land", "becomes untapped", "you put a counter on a creature this turn", and the
 *   upkeep of an enchanted creature's controller.
 * - "the number of cards in their hand minus 4", "discard …, then draw that many cards".
 * - "up to N target creatures (each) get … until end of turn".
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch52-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Cenote Scout'),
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
  creature('Scenario Treefolk', 'Treefolk', '3'),
  { ...creature('Scenario Golem', 'Golem'), typeLine: 'Artifact Creature — Golem' },
  spell('Scenario Banner', 'Enchantment', 'Creatures you control have haste.'),
  spell('Scenario Study', 'Sorcery', 'You gain 3 life.', '{2}{U}'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Twiddle', 'Instant', 'Untap target creature.'),
  spell('Scenario Growth', 'Instant', 'Put a +1/+1 counter on target creature.'),
  spell('Scenario Hike', 'Sorcery', 'You may put a land card from your hand onto the battlefield.'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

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
    'batch52.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const P2 = (choose: string, targets?: string[]) => ({ ...P1(choose, targets), player: 'P2' });
const life = (player: string, equals: number) => ({ life: { player, equals } });
const poison = (player: string, equals: number) => ({ poison: { player, equals } });
const counters = (card: string, equals: number, counter = '+1/+1') => ({
  counters: { card, counter, equals },
});
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});

describe('batch 52', () => {
  it('batch52-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch52-refusals — amounts nothing defines, and toxic beside another quoted ability', () => {
    for (const line of [
      'When this creature enters, incubate X.',
      'When this creature enters, up to one target creature gets -X/-X until end of turn.',
      'When this creature enters, incubate X, where X is its power.',
      'When this creature enters, create a 1/1 colorless Phyrexian Mite artifact creature token with toxic 1 and "Whenever this token attacks, draw a card."',
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  it('jadelight-spelunker-explores-x — Jadelight Spelunker explores X times, one card after another', () => {
    expect(
      play('Jadelight Spelunker', {
        seats: {
          P1: {
            hand: ['Jadelight Spelunker'],
            battlefield: lands('Forest', 4),
            libraryTop: ['Island', 'Scenario Bear', 'Mountain'],
          },
        },
        script: [P1('/^Cast Jadelight Spelunker.*X ?= ?2/'), P1('/graveyard/')],
        expect: [
          zone('P1', 'hand', ['Island'], ['Mountain']),
          zone('P1', 'graveyard', ['Scenario Bear']),
          counters('Jadelight Spelunker', 1),
        ],
      }),
    ).toEqual([]);
  });

  it('bloated-processor-last-known-power — Bloated Processor incubates its power as it died', () => {
    expect(
      play('Bloated Processor', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: [{ card: 'Bloated Processor', counters: { '+1/+1': 2 } }, 'Swamp'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Bloated Processor'])],
        expect: [counters('Incubator', 5)],
      }),
    ).toEqual([]);
  });

  it('chrome-host-seedshark-mana-value — Chrome Host Seedshark reads the cast spell', () => {
    expect(
      play('Chrome Host Seedshark', {
        seats: {
          P1: {
            hand: ['Scenario Study'],
            battlefield: ['Chrome Host Seedshark', ...lands('Island', 3)],
          },
        },
        script: [P1('/^Cast Scenario Study/')],
        expect: [counters('Incubator', 3), life('P1', 43)],
      }),
    ).toEqual([]);
  });

  it.each([
    [5, true],
    [1, false],
  ])("white-suns-twilight-%i — White Sun's Twilight spares its own Mites", (x, destroys) => {
    expect(
      play("White Sun's Twilight", {
        seats: {
          P1: { hand: ["White Sun's Twilight"], battlefield: lands('Plains', x + 2) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1(`/^Cast White Sun's Twilight.*X ?= ?${x}/`)],
        expect: [
          life('P1', 40 + x),
          zone('P1', 'battlefield', lands('Phyrexian Mite', x)),
          zone('P2', destroys ? 'graveyard' : 'battlefield', ['Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });

  it('basilica-shepherd-toxic-mites — combat damage from two Mites gives two poison counters', () => {
    expect(
      play('Basilica Shepherd', {
        seats: {
          P1: {
            hand: ['Basilica Shepherd'],
            battlefield: ['Scenario Banner', ...lands('Plains', 6)],
          },
        },
        script: [
          P1('/^Cast Basilica Shepherd/'),
          P1('Declare attackers', ['__no_attack__', 'P2', 'P2']),
        ],
        expect: [life('P2', 38), poison('P2', 2)],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });

  it("voracious-vermin-rat-cant-block — a Rat token that can't block is never offered as a blocker", () => {
    // Rat Out leaves only the Rat: if it could block, P1 would face a Declare blockers step.
    expect(
      play('Rat Out', {
        seats: {
          P1: { hand: ['Rat Out'], battlefield: ['Swamp'] },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [
          P1('/^Cast Rat Out/'),
          P1('Choose no more targets'),
          P2('Declare attackers', ['P1']),
        ],
        expect: [life('P1', 35), zone('P1', 'battlefield', ['Rat'])],
        continue: {
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
          throughNextTurn: true,
        },
      }),
    ).toEqual([]);
  });

  it('burgeoning-opponent-land — Burgeoning follows an opponent playing a land', () => {
    expect(
      play('Burgeoning', {
        seats: {
          P1: { hand: ['Forest'], battlefield: ['Burgeoning'] },
          P2: { hand: ['Island'] },
        },
        script: [P2('/^Play Island/'), P1('Yes'), P1('Put Forest onto the battlefield')],
        expect: [zone('P1', 'battlefield', ['Forest']), zone('P2', 'battlefield', ['Island'])],
        continue: { throughPrecombatMains: 1 },
      }),
    ).toEqual([]);
  });

  it('horn-of-greed-put-is-not-played — Horn of Greed ignores a land put onto the battlefield', () => {
    expect(
      play('Horn of Greed', {
        seats: {
          P1: {
            hand: ['Scenario Hike', 'Forest'],
            battlefield: ['Horn of Greed', 'Mountain'],
            libraryTop: ['Island'],
          },
        },
        script: [P1('/^Cast Scenario Hike/'), P1('/Forest/')],
        expect: [zone('P1', 'battlefield', ['Forest']), zone('P1', 'hand', [], ['Island'])],
      }),
    ).toEqual([]);
  });

  it('virulent-silencer-artifact-creatures — Virulent Silencer counts only artifact creatures', () => {
    expect(
      play('Virulent Silencer', {
        seats: { P1: { battlefield: ['Virulent Silencer', 'Scenario Golem', 'Scenario Bear'] } },
        script: [P1('Declare attackers', ['__no_attack__', 'P2', 'P2'])],
        expect: [life('P2', 36), poison('P2', 2)],
        continue: { throughCombat: true },
      }),
    ).toEqual([]);
  });

  it('ichor-rats-each-player — Ichor Rats gives every player a poison counter', () => {
    expect(
      play('Ichor Rats', {
        seats: { P1: { hand: ['Ichor Rats'], battlefield: lands('Swamp', 3) } },
        script: [P1('/^Cast Ichor Rats/')],
        expect: [poison('P1', 1), poison('P2', 1), poison('P3', 1), poison('P4', 1)],
      }),
    ).toEqual([]);
  });

  it('well-rested-once-each-turn — Well Rested triggers for the first untap only', () => {
    expect(
      play('Well Rested', {
        seats: {
          P1: {
            hand: ['Scenario Twiddle'],
            battlefield: [
              { card: 'Scenario Bear', tapped: true },
              { card: 'Well Rested', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              'Island',
            ],
          },
        },
        script: [P1('/^Cast Scenario Twiddle/', ['Scenario Bear'])],
        expect: [stats('Scenario Bear', 4, 4), life('P1', 42)],
      }),
    ).toEqual([]);
  });

  it('well-rested-already-untapped — untapping an untapped creature is not an event (Well Rested)', () => {
    expect(
      play('Well Rested', {
        seats: {
          P1: {
            hand: ['Scenario Twiddle'],
            battlefield: [
              'Scenario Bear',
              { card: 'Well Rested', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              'Island',
            ],
          },
        },
        script: [P1('/^Cast Scenario Twiddle/', ['Scenario Bear'])],
        expect: [stats('Scenario Bear', 2, 2), life('P1', 40)],
      }),
    ).toEqual([]);
  });

  it('king-macar-untap-step — the untap step untaps King Macar and its trigger waits for upkeep', () => {
    expect(
      play('King Macar, the Gold-Cursed', {
        seats: {
          P1: { battlefield: [{ card: 'King Macar, the Gold-Cursed', tapped: true }] },
          P2: { battlefield: ['Scenario Bear', 'Scenario Giant'] },
        },
        script: [P1('Targets for King Macar, the Gold-Cursed', ['Scenario Giant']), P1('Yes')],
        expect: [zone('P2', 'exile', ['Scenario Giant']), zone('P1', 'battlefield', ['Gold'])],
        continue: { throughPrecombatMains: 4 },
        end: { turn: 8 },
      }),
    ).toEqual([]);
  });

  it("lasting-tarfire-opponents-counter — Lasting Tarfire ignores another player's counter", () => {
    expect(
      play('Lasting Tarfire', {
        seats: {
          P1: { battlefield: ['Lasting Tarfire'] },
          P2: { hand: ['Scenario Growth'], battlefield: ['Scenario Bear', 'Forest'] },
        },
        script: [P2('/^Cast Scenario Growth/', ['Scenario Bear'])],
        expect: [stats('Scenario Bear', 3, 3, 'P2'), life('P2', 40)],
        continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
      }),
    ).toEqual([]);
  });

  it("dreamborn-muse-their-hand — Dreamborn Muse counts the upkeep player's hand", () => {
    expect(
      play('Dreamborn Muse', {
        seats: {
          P1: { hand: lands('Scenario Study', 5), battlefield: ['Dreamborn Muse'] },
          P2: { hand: ['Island', 'Island'], libraryTop: ['Plains', 'Swamp', 'Mountain'] },
        },
        script: [],
        expect: [zone('P2', 'graveyard', ['Plains', 'Swamp'], ['Mountain'])],
        continue: { throughUpkeeps: 1 },
      }),
    ).toEqual([]);
  });

  it('heartwarming-redemption-plus-one — Heartwarming Redemption draws one more, then counts the new hand', () => {
    expect(
      play('Heartwarming Redemption', {
        seats: {
          P1: {
            hand: ['Heartwarming Redemption', 'Forest'],
            battlefield: [...lands('Mountain', 2), ...lands('Plains', 2)],
            libraryTop: ['Island', 'Swamp', 'Scenario Bear'],
          },
        },
        script: [P1('/^Cast Heartwarming Redemption/')],
        expect: [zone('P1', 'hand', ['Island', 'Swamp'], ['Scenario Bear']), life('P1', 42)],
      }),
    ).toEqual([]);
  });

  it('quickbeam-two-targets — Quickbeam, Upstart Ent pumps both chosen creatures', () => {
    expect(
      play('Quickbeam, Upstart Ent', {
        seats: {
          P1: {
            hand: ['Scenario Treefolk'],
            battlefield: ['Quickbeam, Upstart Ent', 'Scenario Bear', 'Scenario Giant', 'Forest'],
          },
        },
        script: [
          P1('/^Cast Scenario Treefolk/'),
          P1('Target Scenario Bear'),
          P1('Target Scenario Giant'),
        ],
        expect: [
          stats('Scenario Bear', 4, 4),
          stats('Scenario Giant', 7, 7),
          stats('Scenario Treefolk', 3, 3),
          { keywords: { card: 'Scenario Bear', has: ['trample'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('gumdrop-poisoner-life-gained — Gumdrop Poisoner shrinks by the life gained this turn', () => {
    expect(
      play('Gumdrop Poisoner // Tempt with Treats', {
        seats: {
          P1: {
            hand: ['Scenario Study', 'Gumdrop Poisoner // Tempt with Treats'],
            battlefield: [...lands('Island', 3), ...lands('Swamp', 3)],
          },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [
          P1('/^Cast Scenario Study/'),
          P1('/^Cast Gumdrop Poisoner/'),
          P1('Target Scenario Giant'),
        ],
        expect: [stats('Scenario Giant', 2, 2, 'P2')],
      }),
    ).toEqual([]);
  });
});
