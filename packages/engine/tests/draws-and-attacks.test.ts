/**
 * Draws replaced once, attacks everyone must make, and what a player's protection stops.
 *
 * - 107.3, 601.2f: an X only black mana pays for stays generic mana when a reduction applies.
 * - 400.7: a card that left the hand isn't the one its ability puts onto the battlefield.
 * - 614.5, 614.11: a draw replacement is used up by one draw.
 * - 702.16: protection from a player stops damage, Auras and targeting by what they control.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { priorityCheckpoint } from '../src/sba/sba';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle, pumpStrict, spawn } from './fixtures';
import { p, pod } from './pr10-helpers';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/draws-and-attacks-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

const pinned = (name: string) => pins.find((card) => card.name === name)!;

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (typeLine: string, oracleText: string) =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{U}', oracleText }))
        .modeled;
    for (const text of [
      '{1}: Lab Rat deals 1 damage to each creature. Spend only black mana on X.',
      '{X}: This creature deals X damage to each creature. Spend only black or red mana on X.',
      'You have protection from each of your opponents and from black.',
      "All creatures attack enchanted creature's controller each combat if able.",
      '{1}: The next time you would draw a card this turn, this creature deals 2 damage to any target instead.',
      '{1}: The next time an opponent would draw a card this turn, that player discards a card instead.',
      'As long as you have seven or more cards in hand, you may pay {0} rather than pay equip costs.',
      '{2}, {T}: Put this card from your hand onto the battlefield.',
      '{1}, Remove a time counter from a suspended card you own: Draw a card.',
      'Job select',
    ])
      expect(reads('Creature — Test', text), text).toBe(false);
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<
    Pick<
      CardScenario,
      'expect' | 'commanders' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'
    >
  >;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string) => ({
  ...spell(name, 'Creature — Bear', manaCost),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Giant', '{2}{G}{G}', '5'),
  { ...creature('Lab Beast', '{4}', '4'), oracleText: 'Cycling {2}' },
  { ...creature('Lab Whale', '{4}', '4'), oracleText: 'Cycling {X}{1}' },
  { ...creature('Lab Tutor', '{1}{U}', '2'), oracleText: 'Suspend 2—{U}' },
  spell('Lab Altar', 'Artifact', '{3}', 'Sacrifice a creature: Add {C}{C}.'),
  spell('Lab Mind', 'Instant', '{R}', 'Lab Mind deals 3 damage to target player.'),
  spell('Lab Study', 'Sorcery', '{U}', 'Draw three cards.'),
  spell('Lab Folly', 'Instant', '{R}', 'Discard your hand.'),
];

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'case',
          title: card,
          clauses: [1],
          instructions: ['Play the script.'],
          expectedOutcome: 'The listed facts hold.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: 'P1' | 'P2', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const tapped = (card: string) => ({ tapped: { card, equals: true } });
const events = (type: string, count: number) => ({ event: { type, count } });
/** P2's fifth turn, so P1 can act only at instant speed. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

describe('mana', () => {
  const rats = 'Crypt Rats';
  it('crypt-rats-black-only — Crypt Rats: only black mana pays for X', () => {
    const sweep = (battlefield: string[], x: number) => ({
      seats: { P1: { battlefield: [rats, ...battlefield] } },
      script: [p1(`/X=${x}$/`)],
    });
    play(rats, { ...sweep(['Swamp', 'Forest'], 1), expect: [life('P1', 39), life('P2', 39)] });
    refused(rats, sweep(['Swamp', 'Forest'], 2));
    // X is generic mana: K'rrik's life pays only for {B} symbols.
    refused(rats, sweep(["K'rrik, Son of Yawgmoth"], 1));
    // A reduction takes from X, and black mana pays for the rest.
    play(rats, { ...sweep(['Training Grounds', 'Swamp'], 3), expect: [life('P2', 37)] });
    refused(rats, sweep(['Training Grounds', 'Forest'], 3));
  });

  it('great-mound-token — The Great Mound: Vibranium is indestructible, and its mana casts artifacts only', () => {
    const vibranium = interpretCard(pinned('The Great Mound')).activatedAbilities[0]!.ability
      .effects[0]!;
    expect(vibranium).toMatchObject({
      op: 'createToken',
      tapped: true,
      spec: {
        types: ['Artifact'],
        subtypes: ['Vibranium'],
        keywords: ['indestructible'],
        manaAbilities: [
          {
            units: [['C']],
            costs: [{ kind: 'tap' }],
            restriction: { purposes: ['castSpell'], limitsSpellsOnly: true },
          },
        ],
      },
    });
  });

  const views = 'New Perspectives';
  const cycle = (card: string, others: number, lands: number, pick: string) => ({
    seats: {
      P1: {
        hand: [card, ...many('Wastes', others)],
        battlefield: [views, ...['Island', 'Swamp'].slice(0, lands)],
      },
    },
    script: [p1(pick)],
  });
  it('new-perspectives-hand — New Perspectives: the hand is counted with the cycled card, and six isn’t enough', () => {
    play(views, {
      ...cycle('Lab Beast', 6, 0, '/Cycling/'),
      expect: [inZone('P1', 'graveyard', { has: ['Lab Beast'] }), events('draw', 1)],
    });
    refused(views, cycle('Lab Beast', 5, 0, '/Cycling/'));
    play(views, { ...cycle('Lab Beast', 5, 2, '/Cycling/'), expect: [tapped('Island')] });
  });

  it('new-perspectives-x — New Perspectives: a chosen X above 0 is still paid for', () => {
    play(views, {
      ...cycle('Lab Whale', 6, 2, '/Cycling.*X=0/'),
      expect: [{ tapped: { card: 'Island', equals: false } }],
    });
    play(views, { ...cycle('Lab Whale', 6, 2, '/Cycling.*X=1/'), expect: [tapped('Island')] });
    refused(views, cycle('Lab Whale', 6, 2, '/Cycling.*X=2/'));
  });

  const retreat = 'Urban Retreat';
  it('urban-retreat-needs-tapped — Urban Retreat: an untapped creature can’t pay for it', () => {
    const enter = (battlefield: NonNullable<Play['seats']['P1']>['battlefield']) => ({
      seats: { P1: { hand: [retreat], battlefield: battlefield ?? [] } },
      script: [p1('/^Urban Retreat/')],
    });
    refused(retreat, enter(['Lab Bear', ...many('Wastes', 2)]));
    // The creature that is returned can't be sacrificed for the mana.
    const bear = { card: 'Lab Bear', tapped: true as const };
    refused(retreat, enter([bear, 'Lab Altar']));
    play(retreat, {
      ...enter([bear, 'Lab Altar', 'Lab Giant']),
      expect: [
        inZone('P1', 'battlefield', { has: [retreat] }),
        inZone('P1', 'hand', { has: ['Lab Bear'] }),
        inZone('P1', 'graveyard', { has: ['Lab Giant'] }),
      ],
    });
    // Sorcery timing.
    refused(retreat, { ...enter([bear, ...many('Wastes', 2)]), ...theirTurn });
  });

  it('urban-retreat-left-hand — Urban Retreat: nothing enters if the card left your hand', () => {
    play(retreat, {
      seats: {
        P1: {
          hand: [retreat, 'Lab Folly'],
          battlefield: [{ card: 'Lab Bear', tapped: true }, 'Mountain', ...many('Wastes', 2)],
        },
      },
      script: [p1('/^Urban Retreat/'), p1('/^Cast Lab Folly/'), p1('Discard Urban Retreat')],
      expect: [inZone('P1', 'graveyard', { has: [retreat, 'Lab Bear'] })],
    });
  });

  it('rift-elemental-permanent — Rift Elemental: a permanent’s time counter pays too, an opponent’s suspended card doesn’t', () => {
    const rift = 'Rift Elemental';
    play(rift, {
      seats: {
        P1: {
          battlefield: [rift, { card: 'Lab Bear', counters: { time: 2 } }, ...many('Mountain', 2)],
        },
      },
      script: [p1('/^Rift Elemental/')],
      expect: [
        { counters: { card: 'Lab Bear', counter: 'time', equals: 1 } },
        { stats: { card: rift, power: 3, toughness: 1 } },
      ],
    });
    refused(rift, {
      ...theirTurn,
      seats: {
        P1: { battlefield: [rift, ...many('Mountain', 2)] },
        P2: { hand: ['Lab Tutor'], battlefield: ['Island'] },
      },
      script: [p2('/^Suspend Lab Tutor/'), p1('/^Rift Elemental/')],
    });
  });
});

describe('protection from opponents', () => {
  const virtue = 'Absolute Virtue';
  it('absolute-virtue-targets — Absolute Virtue: opponents can’t target you, and you still can', () => {
    const mind = (caster: 'P1' | 'P2', target: string, protectedBy: string[]) => ({
      ...(caster === 'P2' ? theirTurn : {}),
      seats: {
        P1: {
          hand: caster === 'P1' ? ['Lab Mind'] : [],
          battlefield: [...protectedBy, 'Mountain'],
        },
        P2: { hand: caster === 'P2' ? ['Lab Mind'] : [], battlefield: ['Mountain'] },
      },
      script: [(caster === 'P1' ? p1 : p2)('/^Cast Lab Mind/', [target])],
    });
    play(virtue, { ...mind('P2', 'P1', []), expect: [life('P1', 37)] });
    expect(() => play(virtue, mind('P2', 'P1', [virtue]))).toThrow();
    play(virtue, { ...mind('P2', 'P2', [virtue]), expect: [life('P2', 37)] });
    play(virtue, { ...mind('P1', 'P1', [virtue]), expect: [life('P1', 37)] });
  });

  it('absolute-virtue-aura — Absolute Virtue: an opponent’s Aura on you is put into the graveyard', () => {
    const curse = oracle({
      name: 'Lab Curse',
      typeLine: 'Enchantment — Aura Curse',
      manaCost: '{1}{B}',
      oracleText:
        "Enchant player\nAt the beginning of enchanted player's upkeep, that player loses 1 life.",
    });
    const stays = (controller: string, withVirtue: boolean) => {
      const ctx = pod(`virtue-${controller}-${withVirtue}`);
      const aura = spawn(ctx, controller, curse);
      aura.attachedTo = p(ctx, 'P1').id;
      if (withVirtue) spawn(ctx, 'P1', pinned(virtue));
      pumpStrict(priorityCheckpoint(ctx));
      return ctx.state.battlefield.some((perm) => perm.name === 'Lab Curse');
    };
    expect(stays('P2', false)).toBe(true);
    expect(stays('P2', true)).toBe(false);
    expect(stays('P1', true)).toBe(true);
  });
});

describe('Words of Waste', () => {
  const words = 'Words of Waste';
  it('words-of-waste-each — Words of Waste: each activation replaces one draw', () => {
    play(words, {
      seats: {
        P1: { hand: ['Lab Study'], battlefield: [words, 'Island', ...many('Swamp', 2)] },
        P2: { hand: ['Lab Bear', 'Lab Giant'] },
      },
      script: [
        p1('/^Words of Waste/'),
        p1('/^Words of Waste/'),
        p1('/^Cast Lab Study/'),
        p2('Discard Lab Bear'),
      ],
      expect: [
        events('draw', 1),
        inZone('P2', 'graveyard', { has: ['Lab Bear', 'Lab Giant'] }),
        inZone('P1', 'hand', { lacks: ['Lab Study'] }),
      ],
    });
  });

  it('words-of-waste-expires — Words of Waste: it ends with the turn', () => {
    play(words, {
      seats: {
        P1: { battlefield: [words, 'Swamp'], libraryTop: ['Mountain'] },
        P2: { hand: ['Lab Giant'] },
      },
      script: [p1('/^Words of Waste/')],
      continue: { throughPrecombatMains: 5 },
      end: { turn: 9 },
      expect: [
        inZone('P1', 'hand', { has: ['Mountain'] }),
        inZone('P2', 'hand', { has: ['Lab Giant'] }),
      ],
    });
  });
});

describe('Public Enemy', () => {
  it('public-enemy-own-creatures — Public Enemy: the enchanted creature’s controller attacks freely, and no one else does', () => {
    const enemy = 'Public Enemy';
    const turnOf = (player: 'P1' | 'P2', targets: string[]): Play => {
      const spec: Play = {
        ...throughCombat,
        seats: {
          P1: {
            battlefield: [
              'Lab Giant',
              { card: enemy, attachedTo: { player: 'P2', card: 'Lab Bear' } },
            ],
          },
          P2: { battlefield: ['Lab Bear'] },
        },
        script: [(player === 'P1' ? p1 : p2)('Declare attackers', targets)],
      };
      return player === 'P2' ? { ...spec, ...theirTurn } : spec;
    };
    play(enemy, { ...turnOf('P2', ['__no_attack__']), expect: [life('P1', 40)] });
    play(enemy, { ...turnOf('P2', ['P3']), expect: [life('P1', 40)] });
    for (const targets of [['__no_attack__'], ['P3']])
      expect(() => play(enemy, turnOf('P1', targets))).toThrow();
    play(enemy, {
      ...turnOf('P1', []),
      script: [p2('Declare blockers', ['__no_block__'])],
      expect: [life('P2', 35)],
    });
  });
});

describe('counters', () => {
  const panther = 'Black Panther, Wakandan King';
  const mine = (counters: Record<string, number>, expected: Play['expect']) =>
    play(panther, {
      seats: {
        P1: { battlefield: [panther, { card: 'Forest', counters }, ...many('Wastes', 3)] },
      },
      script: [p1('/^Black Panther/', ['Forest', panther])],
      expect: expected ?? [],
    });
  it('black-panther-no-counters — Black Panther, Wakandan King: no counters moved, no life and no card', () => {
    mine({}, [life('P1', 40), events('draw', 0)]);
  });

  it('black-panther-only-p1p1 — Black Panther, Wakandan King: other counters stay on the land', () => {
    mine({ charge: 2, '+1/+1': 1 }, [
      life('P1', 41),
      events('draw', 1),
      { counters: { card: 'Forest', counter: 'charge', equals: 2 } },
      { counters: { card: 'Forest', counter: '+1/+1', equals: 0 } },
      { stats: { card: panther, power: 3, toughness: 3 } },
    ]);
  });

  it('dragonborn-either-place — Ambitious Dragonborn: the battlefield counts too, and only your own creatures', () => {
    const born = 'Ambitious Dragonborn';
    const cast = (mine: string, buried: string, size: number) =>
      play(born, {
        seats: {
          P1: {
            hand: [born],
            battlefield: [mine, ...many('Forest', 4)],
            graveyard: [buried],
          },
          P2: { battlefield: ['Lab Giant'], graveyard: ['Lab Giant'] },
        },
        script: [p1('/^Cast Ambitious Dragonborn/')],
        expect: [{ stats: { card: born, power: size, toughness: size } }],
      });
    cast('Lab Giant', 'Lab Bear', 5);
    cast('Lab Bear', 'Lab Beast', 4);
    cast('Lab Bear', 'Forest', 2);
  });
});
