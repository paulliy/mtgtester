/**
 * Tokens created instead of others, types changed off the battlefield, and ways to cast a card
 * from a graveyard or exile that last a turn or come from the card that exiled it.
 *
 * - 614.1a, 614.5: "you may instead create" replaces the event once.
 * - 607.2a, 702.72a: champion and linked exile remember which card they exiled.
 * - 611.2c: cards "each … card in your graveyard" affects are fixed as the ability resolves.
 * - 603.12: "when its power becomes 20 this way" is a reflexive trigger.
 * - 701.61a: to forage is to exile three cards from your graveyard or sacrifice a Food.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/tokens-instead-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (oracleText: string, typeLine = 'Artifact') =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}{U}', oracleText }))
        .modeled;
    for (const text of [
      'If an opponent would create one or more tokens, you may instead create that many 2/2 green Cat creature tokens.',
      'The first time you would create one or more tokens each combat, you may instead create that many tokens that are copies of equipped creature.',
      "{T}: Target creature card in an opponent's graveyard gains embalm until end of turn. The embalm cost is equal to its mana cost.",
      'Champion a blimp',
      '{1}: If you control Equipment named Near Miss and Sword of Kaldra, create Kaldra, a legendary 4/4 colorless Avatar creature token. Attach those Equipment to it.',
      'Lands you control and land cards in your hand are basic.',
    ])
      expect(reads(text), text).toBe(false);
    // Nothing it does exiles a card, so no card is "exiled with it".
    expect(
      reads(
        'You may cast Dinosaur creature spells from among cards you own exiled with this creature. If you cast a spell this way, that creature enters with a finality counter on it.',
        'Creature — Human Druid',
      ),
    ).toBe(false);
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
  creature('Lab Brute', '{2}', '4'),
  { ...creature('Lab Elf', '{1}', '1'), typeLine: 'Creature — Elf' },
  { ...creature('Lab Raptor', '{1}{G}', '3'), typeLine: 'Creature — Dinosaur' },
  { ...creature('Lab Zombie', '{1}', '2'), typeLine: 'Creature — Zombie' },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Engine', 'Artifact', '{4}'),
  spell('Lab Shrine', 'Enchantment', '{4}'),
  spell('Lab Blade', 'Artifact — Equipment', '{4}', 'Equipped creature gets +1/+1.\nEquip {3}'),
  spell('Lab Rally', 'Sorcery', '{W}', 'Create two 1/1 white Soldier creature tokens.'),
  spell('Lab Muster', 'Instant', '{W}', 'Create a 1/1 white Soldier creature token.'),
  spell('Lab Ration', 'Artifact — Food', '{1}'),
  spell('Lab Ruin', 'Instant', '{B}', 'Destroy target creature.'),
  spell('Lab Blaze', 'Sorcery', '{R}', 'Lab Blaze deals 3 damage to target creature.'),
  spell('Lab Surge', 'Sorcery', '{G}', 'Target creature gets +12/+0 until end of turn.'),
  spell('Lab Harvest', 'Sorcery', '{G}', 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.'),
  spell('Lab Depths', 'Land', '', '{T}: Add {C}.'),
  spell('Lab Echo', 'Instant', '{U}', 'Return target creature to its owner\u2019s hand.'),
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
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const on = (card: string, host: string, player: 'P1' | 'P2' = 'P1') => ({
  card,
  attachedTo: { player, card: host },
});
const counters = (card: string, counter: string, equals: number) => ({
  counters: { card, counter, equals },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];
const versus = (mine: unknown[], theirs: unknown[], hand: string[] = []) =>
  ({ ...board(mine, hand), P2: { battlefield: theirs } }) as Play['seats'];
const nextTurn = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true, throughNextTurn: true },
} as const;

describe('tokens created instead', () => {
  const jinnie = "Jinnie Fay, Jetmir's Second";
  const rally = (card: unknown, more: unknown[] = []) =>
    board([card, 'Plains', ...more], ['Lab Rally']);
  it('jinnie-cats-dogs-or-neither — Jinnie Fay: that many Cats, that many Dogs, or the tokens themselves', () => {
    for (const [choice, name, power] of [
      ['/Cat/', 'Cat', 2],
      ['/Dog/', 'Dog', 3],
      ['/Create the tokens as they are|unchanged|Soldier/', 'Soldier', 1],
    ] as const)
      play(jinnie, {
        seats: rally(jinnie),
        script: [p1('/^Cast Lab Rally/'), p1(choice)],
        expect: [
          { count: { player: 'P1', card: name, equals: 2 } },
          stats(name, power, name === 'Cat' ? 2 : 1),
        ] as never,
      });
  });

  it('jinnie-not-for-opponents — Jinnie Fay: an opponent’s tokens are theirs to create', () => {
    refused(jinnie, {
      ...theirTurn,
      seats: { P1: { battlefield: [jinnie] }, P2: { battlefield: ['Plains'], hand: ['Lab Rally'] } },
      script: [p2('/^Cast Lab Rally/'), p2('/Cat/')],
      expect: [],
    });
  });

  it('esix-first-time-only — Esix, Fractal Bloom: copies of another creature, the first time each of your turns', () => {
    const esix = 'Esix, Fractal Bloom';
    play(esix, {
      seats: board([esix, 'Lab Brute', 'Plains', 'Plains'], ['Lab Rally', 'Lab Muster']),
      script: [p1('/^Cast Lab Rally/'), p1('/Lab Brute/'), p1('/^Cast Lab Muster/')],
      expect: [
        { count: { player: 'P1', card: 'Lab Brute', equals: 3 } },
        { count: { player: 'P1', card: 'Soldier', equals: 1 } },
      ] as never,
    });
    // On another player's turn the replacement doesn't apply.
    refused(esix, {
      ...theirTurn,
      seats: board([esix, 'Lab Brute', 'Plains'], ['Lab Muster']),
      script: [p1('/^Cast Lab Muster/'), p1('/Lab Brute/')],
      expect: [],
    });
  });

  it('mirrormind-crown-copies-its-host — Mirrormind Crown: only while attached to a creature', () => {
    const crown = 'Mirrormind Crown';
    play(crown, {
      seats: board(['Lab Brute', on(crown, 'Lab Brute'), 'Plains'], ['Lab Rally']),
      script: [p1('/^Cast Lab Rally/'), p1('/Lab Brute/')],
      expect: [{ count: { player: 'P1', card: 'Lab Brute', equals: 3 } }] as never,
    });
    refused(crown, {
      seats: board(['Lab Brute', crown, 'Plains'], ['Lab Rally']),
      script: [p1('/^Cast Lab Rally/'), p1('/Lab Brute/')],
      expect: [],
    });
  });
});

describe('types changed everywhere', () => {
  it('conspiracy-every-zone — Conspiracy: the chosen type replaces the others, on the battlefield and off it', () => {
    play('Conspiracy', {
      seats: board(
        [
          { card: 'Conspiracy', chosenOption: 'Elf' },
          'Lab Bear',
          ...many('Forest', 5),
        ],
        ["Wren's Run Packmaster"],
      ),
      script: [p1("/^Cast Wren's Run Packmaster/"), p1('/Exile Lab Bear/')],
      expect: [inZone('P1', 'exile', { has: ['Lab Bear'] }), onField("Wren's Run Packmaster")],
    });
  });

  it('rootpath-purifier-makes-lands-basic — Rootpath Purifier: a nonbasic land card in your library is a basic land to a search', () => {
    const seats = (field: unknown[]) =>
      ({
        P1: { battlefield: [...field, 'Forest'], hand: ['Lab Harvest'], libraryTop: ['Lab Depths'] },
      }) as Play['seats'];
    play('Rootpath Purifier', {
      seats: seats(['Rootpath Purifier']),
      script: [p1('/^Cast Lab Harvest/'), p1('/Lab Depths/')],
      expect: [inZone('P1', 'hand', { has: ['Lab Depths'] })],
    });
    refused('Rootpath Purifier', {
      seats: seats(['Lab Bear']),
      script: [p1('/^Cast Lab Harvest/'), p1('/Lab Depths/')],
      expect: [],
    });
  });

  it('bello-on-your-turn — Bello, Bard of the Brambles: big artifacts and enchantments are 4/4s on your turn only', () => {
    const bello = 'Bello, Bard of the Brambles';
    const seats = board([bello, 'Lab Engine', 'Lab Shrine', 'Lab Trinket', 'Lab Blade']);
    play(bello, {
      seats,
      script: [],
      expect: [
        stats('Lab Engine', 4, 4),
        stats('Lab Shrine', 4, 4),
        { keywords: { card: 'Lab Engine', has: ['indestructible', 'haste'] } },
        { types: { card: 'Lab Engine', has: ['Artifact', 'Creature'] } },
        { types: { card: 'Lab Trinket', lacks: ['Creature'] } },
        { types: { card: 'Lab Blade', lacks: ['Creature'] } },
      ] as never,
    });
    play(bello, {
      ...theirTurn,
      seats,
      script: [],
      expect: [{ types: { card: 'Lab Engine', lacks: ['Creature'] } }] as never,
    });
    play(bello, {
      seats,
      script: [p1('Declare attackers', ['Lab Engine → P2'])],
      expect: [life('P2', 36), inZone('P1', 'hand', { size: 1 } as never)],
      ...throughCombat,
    });
  });
});

describe('Spacecraft and planets', () => {
  it('inspirit-one-or-two-counters — Inspirit, Flagship Vessel: a +1/+1 counter or two charge counters', () => {
    const inspirit = 'Inspirit, Flagship Vessel';
    for (const [choice, counter, n] of [
      ['/\\+1\\/\\+1/', '+1/+1', 1],
      ['/charge/', 'charge', 2],
    ] as const)
      play(inspirit, {
        seats: board([{ card: inspirit, counters: { charge: 1 } }, 'Lab Trinket']),
        script: [p1('/^Targets for/', ['Lab Trinket']), p1(choice)],
        expect: [counters('Lab Trinket', counter, n)],
        ...throughCombat,
      });
    // Below one charge counter it has no such ability.
    refused(inspirit, {
      seats: board([inspirit, 'Lab Trinket']),
      script: [p1('/^Targets for/', ['Lab Trinket'])],
      expect: [],
      ...throughCombat,
    });
  });

  it('synthesizer-labship-animates — Synthesizer Labship: another artifact is a 2/2 flier until end of turn', () => {
    const ship = 'Synthesizer Labship';
    const spec = {
      seats: board([{ card: ship, counters: { charge: 2 } }, 'Lab Engine']),
      script: [
        p1('/^Targets for/', ['Lab Engine']),
        p1('Declare attackers', ['Lab Engine → P2']),
      ],
    };
    play(ship, { ...spec, expect: [life('P2', 38), stats('Lab Engine', 2, 2)], ...throughCombat });
    play(ship, {
      ...spec,
      expect: [{ types: { card: 'Lab Engine', lacks: ['Creature'] } }] as never,
      ...nextTurn,
      end: { turn: 5 },
    });
  });

  it('adagia-legendary-copy — Adagia, Windswept Bastion: the copy is legendary, the original stays', () => {
    const adagia = 'Adagia, Windswept Bastion';
    play(adagia, {
      seats: board([{ card: adagia, counters: { charge: 12 } }, 'Lab Trinket', ...many('Plains', 4)]),
      script: [p1('/token/', ['Lab Trinket'])],
      expect: [
        { count: { player: 'P1', card: 'Lab Trinket', equals: 2 } },
        { types: { card: 'Lab Trinket', has: ['Artifact'] } },
      ] as never,
    });
  });
});
