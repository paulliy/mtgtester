/**
 * Batch 85: one-off triggered abilities read whole (grammar/trigger-moves.ts). The scenario files play each
 * card's main line; these are the cases next to it, and the plays each card refuses.
 */
import { describe, expect, it } from 'vitest';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { mayPlayExiled } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { runScenario, scenarioFailures } from './scenario/runner';

const creature = (name: string, type: string, size: string, manaCost = '{1}') => ({
  name,
  typeLine: `Creature — ${type}`,
  manaCost,
  power: size,
  toughness: size,
});
const spell = (name: string, typeLine: string, oracleText: string, manaCost = '{1}') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const SUPPORT = [
  creature('Scenario Bear', 'Bear', '2'),
  creature('Scenario Ogre', 'Ogre', '4', '{3}'),
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Hero', 'Human Hero', '2'),
  creature('Scenario Goblin', 'Goblin', '1'),
  { ...creature('Scenario Cycler', 'Beast', '4', '{4}'), oracleText: 'Cycling {1}' },
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Salute', 'Instant', 'You gain 2 life.', '{0}'),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  spell('Scenario Finale', 'Sorcery', 'You gain 5 life.', '{10}'),
  spell('Scenario Boost', 'Sorcery', 'Put a +1/+1 counter on target creature.', '{0}'),
  spell(
    'Scenario Charm',
    'Sorcery',
    'Up to two target creatures each get +1/+1 until end of turn.',
    '{0}',
  ),
  spell(
    'Scenario Regrowth',
    'Sorcery',
    'Return target creature card from your graveyard to your hand.',
    '{0}',
  ),
  spell('Scenario Raid', 'Sorcery', 'Create a 1/1 red Goblin creature token with haste.', '{0}'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});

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
    'batch85.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

const zone = (player: string, name: string, has: string[], lacks: string[] = []) => ({
  zone: { player, zone: name, has, ...(lacks.length === 0 ? {} : { lacks }) },
});

const life = (player: string, equals: number) => ({ life: { player, equals } });

const cast = (name: string, ...targets: string[]) =>
  P1(`/^Cast ${name}/`, targets.length === 0 ? undefined : targets);

const by = (player: string, choose: string) => ({ player, choose });
const lands = (name: string, count: number) => Array.from({ length: count }, () => name);

type Seat = {
  hand?: string[];
  battlefield?: unknown[];
  graveyard?: string[];
  libraryTop?: string[];
};
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});
const target = (name: string) => P1(`/^Target.*${name}/`);
const attack = (...at: string[]) => P1('Declare attackers', at);
const BEAR = 'Scenario Bear';
const OGRE = 'Scenario Ogre';
const COMBAT = { continue: { throughCombat: true } };
const END = { continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true } };
const POSTCOMBAT = { continue: { throughCombat: true, toPostcombatMain: true } };
/** From the turn before, through your upkeep and draw step into your first main phase. */
const NEXT_TURN = { turn: { player: 'P4' }, continue: { throughPrecombatMains: 1 } };
const NO = '__no_attack__';

type Case = [
  title: string,
  name: string,
  seats: { P1?: Seat; P2?: Seat; P3?: Seat; P4?: Seat },
  script: unknown[],
  expected: unknown[],
  more?: Record<string, unknown>,
];

const CASES: Case[] = [
  [
    'no card for an attack without a token',
    "Neyali, Suns' Vanguard",
    { P1: { battlefield: ["Neyali, Suns' Vanguard"], libraryTop: ['Island'] } },
    [attack('P2')],
    [zone('P1', 'exile', [], ['Island']), life('P2', 37)],
    COMBAT,
  ],
  [
    'no theft from a hand no bigger than yours',
    'Robber of the Rich',
    {
      P1: { hand: ['Island'], battlefield: ['Robber of the Rich'] },
      P2: { hand: ['Plains'], libraryTop: ['Swamp'] },
    },
    [attack('P2')],
    [zone('P2', 'exile', [], ['Swamp'])],
    COMBAT,
  ],
  [
    'no counters when nothing is paid',
    'Intrepid Adversary',
    { P1: { hand: ['Intrepid Adversary'], battlefield: lands('Plains', 4) } },
    [cast('Intrepid Adversary'), P1('/^(Decline|Don.t|Pay no)/')],
    [stats('Intrepid Adversary', 3, 1)],
  ],
  [
    'one Soldier for two cycled cards',
    'Valiant Rescuer',
    {
      P1: {
        hand: ['Scenario Cycler', 'Scenario Cycler'],
        battlefield: ['Valiant Rescuer', ...lands('Mountain', 2)],
      },
    },
    [P1('/Cycling/'), P1('/Cycling/')],
    [stats('Human Soldier', 1, 1), zone('P1', 'graveyard', ['Scenario Cycler', 'Scenario Cycler'])],
  ],
  [
    'no untapping for a card without madness',
    'Anje Falkenrath',
    { P1: { hand: ['Swamp'], battlefield: ['Anje Falkenrath'], libraryTop: ['Island'] } },
    [P1('/Draw a card/')],
    [{ tapped: { card: 'Anje Falkenrath', player: 'P1', equals: true } }],
  ],
  [
    'counters Sarulf keeps',
    'Sarulf, Realm Eater',
    {
      P1: { battlefield: [{ card: 'Sarulf, Realm Eater', counters: { '+1/+1': 2 } }] },
      P2: { battlefield: [BEAR] },
    },
    [P1('No')],
    [stats('Sarulf, Realm Eater', 5, 5), zone('P2', 'battlefield', [BEAR])],
    NEXT_TURN,
  ],
  [
    'no Primo for four lands',
    'Zimone, All-Questioning',
    { P1: { hand: ['Forest'], battlefield: ['Zimone, All-Questioning', ...lands('Island', 3)] } },
    [P1('/^Play Forest/'), attack(NO)],
    [zone('P1', 'battlefield', ['Forest'], ['Primo, the Indivisible'])],
    END,
  ],
  [
    'no Primo without a new land',
    'Zimone, All-Questioning',
    { P1: { battlefield: ['Zimone, All-Questioning', ...lands('Island', 3)] } },
    [attack(NO)],
    [zone('P1', 'battlefield', [], ['Primo, the Indivisible'])],
    END,
  ],
  [
    'rent left unpaid',
    'Rent Is Due',
    { P1: { battlefield: ['Rent Is Due', BEAR, 'Scenario Elf'], libraryTop: ['Island'] } },
    [attack(NO, NO), P1('Tap nothing')],
    [zone('P1', 'graveyard', ['Rent Is Due']), zone('P1', 'hand', [], ['Island'])],
    END,
  ],
  [
    'rent one creature cannot pay',
    'Rent Is Due',
    { P1: { battlefield: ['Rent Is Due', BEAR] } },
    [attack(NO)],
    [
      zone('P1', 'graveyard', ['Rent Is Due']),
      { tapped: { card: BEAR, player: 'P1', equals: false } },
    ],
    END,
  ],
  [
    'a flood counter and a card first',
    'Bounty of the Luxa',
    { P1: { battlefield: ['Bounty of the Luxa'], libraryTop: ['Island', 'Swamp'] } },
    [],
    [
      { counters: { card: 'Bounty of the Luxa', counter: 'flood', equals: 1, player: 'P1' } },
      zone('P1', 'hand', ['Island', 'Swamp']),
    ],
    NEXT_TURN,
  ],
  [
    'a card for a Hero that attacked',
    'Avengers Assemble!',
    { P1: { battlefield: ['Avengers Assemble!', 'Scenario Hero'], libraryTop: ['Island'] } },
    [attack('P2')],
    [zone('P1', 'hand', ['Island']), life('P2', 36)],
    END,
  ],
  [
    'no card without a Hero',
    'Avengers Assemble!',
    { P1: { battlefield: ['Avengers Assemble!', BEAR], libraryTop: ['Island'] } },
    [attack('P2')],
    [zone('P1', 'hand', [], ['Island'])],
    END,
  ],
  [
    'a sorcery left on top',
    'Sidequest: Catch a Fish // Cooking Campsite',
    {
      P1: {
        battlefield: ['Sidequest: Catch a Fish // Cooking Campsite'],
        libraryTop: ['Scenario Salve'],
      },
    },
    [],
    [zone('P1', 'battlefield', [], ['Food', 'Cooking Campsite'])],
    NEXT_TURN,
  ],
  [
    'too little evidence',
    'Izoni, Center of the Web',
    { P1: { battlefield: ['Izoni, Center of the Web'], graveyard: [OGRE] } },
    [attack('P2')],
    [zone('P1', 'battlefield', [], ['Spider']), zone('P1', 'graveyard', [OGRE])],
    COMBAT,
  ],
  [
    'a card worth more than the life gained',
    'Enlightened Confidant',
    {
      P1: { hand: ['Scenario Salute'], battlefield: ['Enlightened Confidant'], libraryTop: [OGRE] },
    },
    [cast('Scenario Salute'), attack(NO), P1('/graveyard/')],
    [zone('P1', 'graveyard', [OGRE]), zone('P1', 'hand', [], [OGRE])],
    END,
  ],
  [
    'no copy for a spell with two targets',
    'Vesuvan Duplimancy',
    { P1: { hand: ['Scenario Charm'], battlefield: ['Vesuvan Duplimancy', BEAR, OGRE] } },
    [cast('Scenario Charm'), target(BEAR), target(OGRE)],
    [stats(BEAR, 3, 3), stats(OGRE, 5, 5)],
  ],
  [
    'one Insect each turn',
    "Amzu, Swarm's Hunger",
    {
      P1: {
        hand: ['Scenario Regrowth', 'Scenario Regrowth'],
        battlefield: ["Amzu, Swarm's Hunger"],
        graveyard: [OGRE, BEAR],
      },
    },
    [
      cast('Scenario Regrowth', OGRE),
      P1('/^(Yes|Use|Create|Do)/'),
      cast('Scenario Regrowth', BEAR),
    ],
    [stats('Insect', 4, 4), zone('P1', 'hand', [OGRE, BEAR])],
  ],
  [
    'only the next spell copied',
    'Flamehold Grappler',
    {
      P1: {
        hand: ['Flamehold Grappler', 'Scenario Salve', 'Scenario Salve'],
        battlefield: ['Island', 'Plains', ...lands('Mountain', 3)],
      },
    },
    [cast('Flamehold Grappler'), cast('Scenario Salve'), cast('Scenario Salve')],
    [life('P1', 49)],
  ],
  [
    'ten damage for a ten-mana spell',
    'Zaffai, Thunder Conductor',
    {
      P1: {
        hand: ['Scenario Finale'],
        battlefield: ['Zaffai, Thunder Conductor', ...lands('Mountain', 10)],
      },
    },
    [cast('Scenario Finale'), P1('/^Keep/')],
    [stats('Elemental', 4, 4), { event: { type: 'damage', payload: '"amount":10' } }],
  ],
  [
    'only a scry for a cheap spell',
    'Zaffai, Thunder Conductor',
    { P1: { hand: ['Scenario Salve'], battlefield: ['Zaffai, Thunder Conductor', 'Mountain'] } },
    [cast('Scenario Salve'), P1('/^Keep/')],
    [zone('P1', 'battlefield', [], ['Elemental'])],
  ],
  [
    'no copies without a discard',
    'Living Laser',
    { P1: { battlefield: ['Living Laser'] } },
    [attack('P2')],
    [life('P2', 36)],
    COMBAT,
  ],
  [
    'an attack on you is no stronger',
    'Gahiji, Honored One',
    {
      P1: { battlefield: [{ card: 'Gahiji, Honored One', tapped: true }] },
      P2: { battlefield: [BEAR] },
    },
    [{ ...by('P2', 'Declare attackers'), targets: ['P1'] }],
    [life('P1', 38)],
    { turn: { player: 'P2' }, ...COMBAT },
  ],
  [
    'no counter for exiled lands',
    'Augusta, Order Returned',
    { P1: { battlefield: ['Augusta, Order Returned'], graveyard: ['Island'] } },
    [attack('P2')],
    [stats('Augusta, Order Returned', 1, 3), zone('P1', 'exile', ['Island'])],
    COMBAT,
  ],
  [
    'no counter for a creature that is not a Hero',
    'Winter Soldier, Reborn Avenger',
    { P1: { battlefield: ['Winter Soldier, Reborn Avenger'], graveyard: [BEAR] } },
    [attack('P2')],
    [stats(BEAR, 2, 2)],
    COMBAT,
  ],
  [
    'no Wall for her own counter',
    'Invisible Woman, Sue Storm',
    { P1: { hand: ['Scenario Boost'], battlefield: ['Invisible Woman, Sue Storm'] } },
    [cast('Scenario Boost', 'Invisible Woman, Sue Storm')],
    [zone('P1', 'battlefield', [], ['Wall']), stats('Invisible Woman, Sue Storm', 3, 6)],
  ],
  [
    'no tax without the card',
    'Academy Loremaster',
    {
      P1: {
        hand: ['Scenario Salve'],
        battlefield: ['Academy Loremaster', 'Mountain'],
        libraryTop: ['Island', 'Swamp'],
      },
    },
    [P1('Decline'), cast('Scenario Salve')],
    [life('P1', 43), zone('P1', 'hand', ['Island'], ['Swamp'])],
    NEXT_TURN,
  ],
  [
    'no copy when declined',
    'Deepfathom Echo',
    { P1: { battlefield: ['Deepfathom Echo', OGRE], libraryTop: ['Island'] } },
    [P1('Copy nothing'), attack(NO, NO)],
    [stats('Deepfathom Echo', 4, 4)],
    COMBAT,
  ],
  [
    'no flying counter for a creature that did not help',
    'Zephyr Singer',
    {
      P1: {
        hand: ['Zephyr Singer'],
        battlefield: [...lands('Island', 3), BEAR, { card: OGRE, tapped: true }],
      },
    },
    [cast('Zephyr Singer')],
    [
      { counters: { card: BEAR, counter: 'flying', equals: 1, player: 'P1' } },
      { counters: { card: OGRE, counter: 'flying', equals: 0, player: 'P1' } },
    ],
  ],
  [
    'four counters taken from two creatures',
    'Galloping Lizrog',
    {
      P1: {
        hand: ['Galloping Lizrog'],
        battlefield: [
          'Forest',
          'Island',
          ...lands('Mountain', 3),
          { card: BEAR, counters: { '+1/+1': 2 } },
          { card: OGRE, counters: { '+1/+1': 1 } },
        ],
      },
    },
    [
      cast('Galloping Lizrog'),
      P1('/^Remove a counter.*Scenario Bear/'),
      P1('/^Remove a counter.*Scenario Ogre/'),
      P1('Remove no more'),
    ],
    [stats('Galloping Lizrog', 7, 7), stats(BEAR, 3, 3), stats(OGRE, 4, 4)],
  ],
  [
    'only their creature when you have none',
    'Dawnbreak Reclaimer',
    { P1: { battlefield: ['Dawnbreak Reclaimer'] }, P2: { graveyard: [BEAR] } },
    [attack(NO), P1('Return Scenario Bear')],
    [zone('P2', 'battlefield', [BEAR])],
    END,
  ],
  [
    'another Goblin sets off the coins',
    'Goblin Assassin',
    { P1: { hand: ['Scenario Raid'], battlefield: ['Goblin Assassin'] } },
    [cast('Scenario Raid')],
    [{ event: { type: 'coinFlip', payload: '"player":"P4"' } }],
  ],
];

/** Plays each card doesn't allow: the last step has nothing to answer. */
const REFUSED: Case[] = [
  [
    'a creature card with Narset',
    'Narset, Enlightened Master',
    { P1: { battlefield: ['Narset, Enlightened Master'], libraryTop: [BEAR] } },
    [attack('P2'), cast(BEAR)],
    [],
    POSTCOMBAT,
  ],
  [
    'the card worth more in Triple Triad',
    'Triple Triad',
    { P1: { battlefield: ['Triple Triad'], libraryTop: [BEAR] }, P2: { libraryTop: [OGRE] } },
    [cast(OGRE)],
    [],
    NEXT_TURN,
  ],
  [
    'mana for two spells from an Island',
    'Koth, the Geomancer',
    {
      P1: {
        hand: ['Island', 'Scenario Goblin', 'Scenario Salve'],
        battlefield: ['Koth, the Geomancer'],
      },
    },
    [P1('/^Play Island/'), cast('Scenario Goblin'), cast('Scenario Salve')],
    [],
  ],
  [
    'the discount after two attackers',
    'Peerless Samurai',
    { P1: { hand: ['Scenario Salve'], battlefield: ['Peerless Samurai', BEAR] } },
    [attack('P2', 'P2'), cast('Scenario Salve')],
    [],
    POSTCOMBAT,
  ],
  [
    'a creature worth more than the convokers',
    'Knight-Errant of Eos',
    {
      P1: {
        hand: ['Knight-Errant of Eos'],
        battlefield: [...lands('Plains', 4), BEAR],
        libraryTop: [OGRE],
      },
    },
    [cast('Knight-Errant of Eos'), P1('/Scenario Ogre/')],
    [],
  ],
];

const run = ([, name, seats, script, expected, more]: Case): string[] =>
  play(name, {
    seats,
    script,
    expect: expected.length === 0 ? [zone('P1', 'library', [])] : expected,
    ...more,
  });

describe('batch 85', () => {
  it('casts from hand for free after five won flips', () => {
    expect(
      play("Yusri, Fortune's Flame", {
        // This id's seed wins all five flips.
        id: 'five-flips-46',
        seats: { P1: { hand: ['Scenario Epic'], battlefield: ["Yusri, Fortune's Flame"] } },
        script: [attack('P2'), P1('Flip 5 coins'), cast('Scenario Epic')],
        expect: [life('P1', 45)],
        ...POSTCOMBAT,
      }),
    ).toEqual([]);
  });

  it('plays the exiled card only on turns a token attacked', () => {
    const name = "Neyali, Suns' Vanguard";
    const parsed = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: name,
        supportCards: SUPPORT.filter((support) => support.name === 'Scenario Raid'),
        scenarios: [
          {
            id: 'inline',
            title: `${name}: inline`,
            clauses: [2],
            instructions: ['inline'],
            expectedOutcome: 'inline',
            seats: {
              P1: { hand: ['Scenario Raid'], battlefield: [name], libraryTop: ['Island'] },
            },
            script: [cast('Scenario Raid'), attack(NO, 'P2')],
            expect: [zone('P1', 'exile', ['Island'])],
            ...COMBAT,
          },
        ],
      },
      'batch85.test.ts',
    );
    const state = runScenario(
      parsed,
      parsed.scenarios[0]!,
    ).engine.getState() as unknown as GameContext['state'];
    const card = state.exile[0]!;
    const ctx = { state } as GameContext;
    const you = state.players[0]!.id;
    expect(mayPlayExiled(ctx, card, you)).toBe(true);
    // A later turn, in which only a card attacked.
    state.turnHistory!.attacked = state.turnHistory!.attacked!.filter((one) => !one.isToken);
    expect(mayPlayExiled(ctx, card, you)).toBe(false);
  });

  it.each(CASES)('%s', (...entry) => {
    expect(run(entry)).toEqual([]);
  });

  it.each(REFUSED)('refuses %s', (...entry) => {
    const last = entry[3].at(-1) as { choose: string };
    let message = '';
    try {
      run(entry);
    } catch (error) {
      message = String(error);
    }
    expect(
      ['1 unused step', `next step: P1 "${last.choose}"`].filter((why) => message.includes(why)),
      message,
    ).toHaveLength(1);
  });
});
