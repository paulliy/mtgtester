/**
 * Batch 51 readings:
 * - "X target …" and "up to X target …": the announced X sizes the target slot (CR 601.2c).
 * - "twice X", "five times X" amounts.
 * - "you may pay {X}. If you do / When you do, …" with X chosen as the ability resolves.
 * - "do A. If you do, B" and the reflexive "do A. When you do, B" (CR 603.12).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch51-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string) =>
  interpretCard({
    ...pinned('Undead Butler'),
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
  creature('Scenario Rogue', 'Rogue'),
  {
    name: 'Scenario Butler',
    typeLine: 'Creature — Zombie',
    manaCost: '{1}{B}',
    power: '1',
    toughness: '2',
    // Undead Butler's dies trigger; the card itself has two pinned Oracle objects.
    oracleText:
      'When this creature dies, you may exile it. When you do, return target creature card from your graveyard to your hand.',
  },
  { name: 'Scenario Relic', typeLine: 'Artifact', manaCost: '{1}' },
  { name: 'Scenario Shrine', typeLine: 'Enchantment', manaCost: '{1}' },
  spell('Scenario Study', 'Instant', 'You gain 3 life.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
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
    'batch51.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

describe('batch 51', () => {
  it('batch51-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch51-refusals — an X nothing announces stays unread', () => {
    for (const line of [
      // A trigger announces no X.
      'When this creature enters, destroy X target artifacts.',
      'When this creature enters, put twice X +1/+1 counters on it.',
      // Neither does an activation without {X} in its cost.
      '{2}, {T}: Untap X target lands.',
    ])
      expect(probe(line).modeled, line).toBe(false);
  });

  it('distorting-wake-x-targets — Distorting Wake returns exactly X permanents', () => {
    expect(
      play('Distorting Wake', {
        seats: {
          P1: { hand: ['Distorting Wake'], battlefield: lands('Island', 5) },
          P2: { battlefield: ['Scenario Bear', 'Scenario Relic', 'Scenario Shrine'] },
        },
        script: [
          P1('/^Cast Distorting Wake.*X ?= ?2/'),
          P1('Target Scenario Bear'),
          P1('Target Scenario Shrine'),
        ],
        expect: [
          zone('P2', 'hand', ['Scenario Bear', 'Scenario Shrine']),
          zone('P2', 'battlefield', ['Scenario Relic'], ['Scenario Bear', 'Scenario Shrine']),
        ],
      }),
    ).toEqual([]);
  });

  it('distorting-wake-too-few-targets — Distorting Wake cannot announce more X than there are targets', () => {
    expect(() =>
      play('Distorting Wake', {
        seats: {
          P1: { hand: ['Distorting Wake'], battlefield: lands('Island', 5) },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('/^Cast Distorting Wake.*X ?= ?2/')],
        expect: [zone('P2', 'battlefield', ['Scenario Bear'])],
      }),
    ).toThrow(/unused step/);
  });

  it('return-to-the-ranks-mana-value — Return to the Ranks takes only small creature cards', () => {
    expect(
      play('Return to the Ranks', {
        seats: {
          P1: {
            hand: ['Return to the Ranks'],
            battlefield: lands('Plains', 4),
            graveyard: ['Scenario Bear', 'Scenario Rogue', 'Scenario Butler', 'Dream Eater'],
          },
        },
        script: [
          P1('/^Cast Return to the Ranks.*X ?= ?2/'),
          P1('Target Scenario Bear'),
          P1('Target Scenario Rogue'),
        ],
        expect: [
          zone('P1', 'battlefield', ['Scenario Bear', 'Scenario Rogue']),
          zone('P1', 'graveyard', ['Scenario Butler', 'Dream Eater']),
        ],
      }),
    ).toEqual([]);
  });

  it('back-in-town-outlaws — Back in Town returns an outlaw and not a Bear', () => {
    // The Rogue is the only legal target, so the engine takes it without asking.
    expect(
      play('Back in Town', {
        seats: {
          P1: {
            hand: ['Back in Town'],
            battlefield: lands('Swamp', 4),
            graveyard: ['Scenario Bear', 'Scenario Rogue'],
          },
        },
        script: [P1('/^Cast Back in Town.*X ?= ?1/')],
        expect: [
          zone('P1', 'battlefield', ['Scenario Rogue']),
          zone('P1', 'graveyard', ['Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });

  it('divergent-equation-up-to-x — Divergent Equation may take fewer than X, then exiles itself', () => {
    expect(
      play('Divergent Equation', {
        seats: {
          P1: {
            hand: ['Divergent Equation'],
            battlefield: lands('Island', 5),
            graveyard: ['Scenario Study', 'Scenario Doom', 'Scenario Bear'],
          },
        },
        script: [
          P1('/^Cast Divergent Equation.*X ?= ?2/'),
          P1('Target Scenario Study'),
          P1('Choose no more targets'),
        ],
        expect: [
          zone('P1', 'hand', ['Scenario Study']),
          zone('P1', 'graveyard', ['Scenario Doom', 'Scenario Bear'], ['Divergent Equation']),
          zone('P1', 'exile', ['Divergent Equation']),
        ],
      }),
    ).toEqual([]);
  });

  it('curse-of-the-swine-each-controller — Curse of the Swine gives each controller a Boar', () => {
    expect(
      play('Curse of the Swine', {
        seats: {
          P1: {
            hand: ['Curse of the Swine'],
            battlefield: [...lands('Island', 4), 'Scenario Rogue'],
          },
          P2: { battlefield: ['Scenario Giant', 'Scenario Bear'] },
        },
        script: [
          P1('/^Cast Curse of the Swine.*X ?= ?2/'),
          P1('Target Scenario Rogue'),
          P1('Target Scenario Giant'),
        ],
        expect: [
          zone('P1', 'exile', ['Scenario Rogue']),
          zone('P1', 'battlefield', ['Boar']),
          zone('P2', 'battlefield', ['Boar', 'Scenario Bear'], ['Scenario Giant']),
        ],
      }),
    ).toEqual([]);
  });

  it('crackle-with-power-five-times-x — Crackle with Power deals ten to each of two targets', () => {
    expect(
      play('Crackle with Power', {
        seats: { P1: { hand: ['Crackle with Power'], battlefield: lands('Mountain', 8) } },
        script: [P1('/^Cast Crackle with Power.*X ?= ?2/'), P1('Target P2'), P1('Target P3')],
        expect: [
          { life: { player: 'P2', equals: 30 } },
          { life: { player: 'P3', equals: 30 } },
          { life: { player: 'P4', equals: 40 } },
        ],
      }),
    ).toEqual([]);
  });

  it('procrastinate-twice-x — Procrastinate puts twice X stun counters on the creature', () => {
    expect(
      play('Procrastinate', {
        seats: {
          P1: { hand: ['Procrastinate'], battlefield: lands('Island', 3) },
          P2: { battlefield: ['Scenario Giant'] },
        },
        script: [P1('/^Cast Procrastinate.*X ?= ?2/', ['Scenario Giant'])],
        expect: [
          { tapped: { card: 'Scenario Giant', player: 'P2', equals: true } },
          { counters: { card: 'Scenario Giant', player: 'P2', counter: 'stun', equals: 4 } },
        ],
      }),
    ).toEqual([]);
  });

  it('well-of-lost-dreams-capped — Well of Lost Dreams caps X at the life gained', () => {
    const run = (x: number) =>
      play('Well of Lost Dreams', {
        seats: {
          P1: {
            hand: ['Scenario Study'],
            battlefield: ['Well of Lost Dreams', ...lands('Island', 6)],
            libraryTop: ['Scenario Bear', 'Scenario Rogue', 'Scenario Relic', 'Scenario Shrine'],
          },
        },
        script: [P1('/^Cast Scenario Study/'), P1(`/^Pay X=${x}/`)],
        expect: [
          zone(
            'P1',
            'hand',
            ['Scenario Bear', 'Scenario Rogue', 'Scenario Relic'],
            ['Scenario Shrine'],
          ),
        ],
      });
    expect(run(3)).toEqual([]);
    expect(() => run(4)).toThrow(/does not answer/);
  });

  it('decree-of-justice-cycled — Decree of Justice makes X Soldiers when cycled', () => {
    expect(
      play('Decree of Justice', {
        seats: { P1: { hand: ['Decree of Justice'], battlefield: lands('Plains', 5) } },
        script: [P1('/^Cycle Decree of Justice|Decree of Justice.*[Cc]ycl/'), P1('/^Pay X=2/')],
        expect: [zone('P1', 'battlefield', ['Soldier', 'Soldier'], ['Angel'])],
      }),
    ).toEqual([]);
  });

  it("undead-butler-when-you-do — Undead Butler's wording returns a creature card only if exiled", () => {
    const run = (answer: string, expected: unknown[]) =>
      play('Dream Eater', {
        seats: {
          P1: {
            hand: ['Scenario Doom'],
            battlefield: ['Scenario Butler', 'Swamp'],
            graveyard: ['Scenario Bear'],
          },
        },
        script: [P1('/^Cast Scenario Doom/', ['Scenario Butler']), P1(answer)],
        expect: expected,
      });
    expect(
      run('Yes', [zone('P1', 'exile', ['Scenario Butler']), zone('P1', 'hand', ['Scenario Bear'])]),
    ).toEqual([]);
    expect(run('No', [zone('P1', 'graveyard', ['Scenario Butler', 'Scenario Bear'])])).toEqual([]);
  });

  it('dream-eater-surveil-then-may — Dream Eater surveils, then may return a permanent', () => {
    const run = (answer: string[], expected: unknown[]) =>
      play('Dream Eater', {
        seats: {
          P1: { hand: ['Dream Eater'], battlefield: lands('Island', 6) },
          P2: { battlefield: ['Scenario Relic'] },
        },
        script: [P1('/^Cast Dream Eater/'), ...answer.map((choice) => P1(choice))],
        expect: expected,
      });
    const surveil = [
      ...Array.from({ length: 4 }, () => '/^Keep .* on top/'),
      'Keep the current top order',
    ];
    expect(run([...surveil, 'Yes'], [zone('P2', 'hand', ['Scenario Relic'])])).toEqual([]);
    expect(run([...surveil, 'No'], [zone('P2', 'battlefield', ['Scenario Relic'])])).toEqual([]);
  });

  it('fire-nation-drill-tap — The Fire Nation Drill taps, then destroys power 4 or less', () => {
    expect(
      play('The Fire Nation Drill', {
        seats: {
          P1: { hand: ['The Fire Nation Drill'], battlefield: lands('Swamp', 4) },
          P2: { battlefield: ['Scenario Bear', 'Scenario Giant'] },
        },
        script: [P1('/^Cast The Fire Nation Drill/'), P1('Yes')],
        expect: [
          { tapped: { card: 'The Fire Nation Drill', player: 'P1', equals: true } },
          zone('P2', 'graveyard', ['Scenario Bear']),
          zone('P2', 'battlefield', ['Scenario Giant']),
        ],
      }),
    ).toEqual([]);
  });

  it('noosegraf-mob-out-of-counters — Noosegraf Mob makes a Zombie only for a counter removed', () => {
    expect(
      play('Noosegraf Mob', {
        seats: {
          P1: {
            hand: ['Scenario Study'],
            battlefield: [{ card: 'Noosegraf Mob', counters: { '+1/+1': 2 } }, 'Island'],
          },
        },
        script: [P1('/^Cast Scenario Study/')],
        expect: [
          zone('P1', 'battlefield', ['Zombie']),
          { counters: { card: 'Noosegraf Mob', player: 'P1', counter: '+1/+1', equals: 1 } },
        ],
      }),
    ).toEqual([]);
  });

  it('sigil-of-sleep-that-player — Sigil of Sleep returns a creature of the damaged player', () => {
    expect(
      play('Sigil of Sleep', {
        seats: {
          P1: {
            battlefield: [
              'Scenario Rogue',
              { card: 'Sigil of Sleep', attachedTo: { player: 'P1', card: 'Scenario Rogue' } },
            ],
          },
          P2: { battlefield: [{ card: 'Scenario Giant', tapped: true }] },
          P3: { battlefield: ['Scenario Bear'] },
        },
        script: [P1('Declare attackers', ['P2'])],
        continue: { throughCombat: true },
        expect: [
          zone('P2', 'hand', ['Scenario Giant']),
          zone('P3', 'battlefield', ['Scenario Bear']),
        ],
      }),
    ).toEqual([]);
  });

  it('ishgard-faith-and-grief — Ishgard, the Holy See: the Adventure returns two cards, then the land is played from exile', () => {
    expect(
      play('Ishgard, the Holy See // Faith & Grief', {
        seats: {
          P1: {
            hand: ['Ishgard, the Holy See // Faith & Grief'],
            battlefield: lands('Plains', 5),
            graveyard: ['Scenario Relic', 'Scenario Shrine', 'Scenario Bear'],
          },
        },
        script: [
          P1('/^Cast Faith & Grief/'),
          P1('Target Scenario Relic'),
          P1('Target Scenario Shrine'),
          P1('/^Play Ishgard/'),
        ],
        expect: [
          zone('P1', 'hand', ['Scenario Relic', 'Scenario Shrine']),
          zone('P1', 'graveyard', ['Scenario Bear']),
          zone('P1', 'battlefield', ['Ishgard, the Holy See // Faith & Grief']),
        ],
      }),
    ).toEqual([]);
  });
});
