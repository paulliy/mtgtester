/**
 * The one-off cards read whole in grammar/curtain-acts.ts. The scenario files play
 * each card's main line; these are the cases next to it, and the plays each card refuses.
 */
import { describe, expect, it } from 'vitest';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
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
  creature('Scenario Elf', 'Elf', '1', '{0}'),
  {
    ...creature('Scenario Herald', 'Human', '2', '{0}'),
    oracleText: 'When this creature enters, you gain 3 life.',
  },
  {
    ...creature('Scenario Warden', 'Cleric', '1', '{0}'),
    oracleText: 'Whenever another creature enters, you gain 1 life.',
  },
  {
    ...creature('Scenario Adept', 'Wizard', '1', '{0}'),
    oracleText: 'Whenever you cast a creature spell, you gain 1 life.',
  },
  spell('Scenario Muster', 'Sorcery', 'Create two 1/1 red Goblin creature tokens.', '{0}'),
  spell('Scenario Study', 'Sorcery', 'Draw a card.', '{0}'),
  spell('Scenario Anthem', 'Sorcery', 'You gain 5 life.', '{4}'),
  spell('Scenario Boost', 'Instant', 'Put two +1/+1 counters on target creature.', '{0}'),
];

const P1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});

/** Play one inline scenario; returns its failures (empty when every expectation held). */
function play(
  card: string,
  scenario: Record<string, unknown>,
  copies?: [permanent: string, count: number][],
): string[] {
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
    'curtain-acts.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  const done = runScenario(parsed, entry);
  const counts = (copies ?? []).flatMap(([permanent, count]) => {
    const found = done.engine.getState().battlefield.filter((one) => one.name === permanent).length;
    return found === count ? [] : [`found ${found} ${permanent}, expected ${count}`];
  });
  return [...counts, ...scenarioFailures(done, entry)];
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
  life?: number;
};
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});
const attack = (...at: string[]) => P1('Declare attackers', at);
const BEAR = 'Scenario Bear';
const OGRE = 'Scenario Ogre';
const COMBAT = { continue: { throughCombat: true }, end: 'gameOver' };
const NEXT_TURN = {
  continue: {
    throughNextTurn: true,
    throughCombat: true,
    toPostcombatMain: true,
    toEndStep: true,
  },
  end: 'gameOver',
};
const NO = '__no_attack__';

type Case = [
  title: string,
  name: string,
  seats: { P1?: Seat; P2?: Seat; P3?: Seat; P4?: Seat },
  script: unknown[],
  expected: unknown[],
  more?: Record<string, unknown>,
];

const isCopies = (one: unknown): one is { copies: [string, number] } =>
  typeof one === 'object' && one !== null && 'copies' in one;

const PROCTOR = 'Strict Proctor';
const CUTPURSE = 'Crafty Cutpurse';
const BERSERKER = 'Scorn-Blade Berserker';
const VALKYRIE = 'Boon-Bringer Valkyrie';
const CRUSHER = 'Yavimaya Steelcrusher';
const KEFNET = 'God-Eternal Kefnet';
const INCINERATOR = 'Incinerator of the Guilty';
const AMBASSADOR = 'Sphinx Ambassador';
const PERFORMER = 'Radiant Performer';
const JACE = 'Overwrite the Multiverse';

const CASES: Case[] = [
  [
    'a paid tax lets the ability resolve',
    PROCTOR,
    { P1: { hand: ['Scenario Herald'], battlefield: [PROCTOR, ...lands('Mountain', 2)] } },
    [cast('Scenario Herald'), P1('/^Pay/')],
    [life('P1', 43)],
  ],
  [
    "another permanent's enters trigger is taxed too",
    PROCTOR,
    {
      P1: {
        hand: ['Scenario Bear'],
        battlefield: [PROCTOR, 'Scenario Warden', ...lands('Mountain', 3)],
      },
    },
    [cast(BEAR), P1('/^Let Scenario Warden/')],
    [life('P1', 40)],
  ],
  [
    'a cast trigger is not taxed',
    PROCTOR,
    { P1: { hand: [BEAR], battlefield: [PROCTOR, 'Scenario Adept', 'Mountain'] } },
    [cast(BEAR)],
    [life('P1', 41)],
  ],
  [
    'your own tokens stay yours',
    CUTPURSE,
    {
      P1: { hand: [CUTPURSE, 'Scenario Muster'], battlefield: lands('Island', 4) },
    },
    [cast(CUTPURSE), cast('Scenario Muster')],
    [{ copies: ['Goblin', 2] }, zone('P1', 'battlefield', ['Goblin', 'Goblin'])],
  ],
  [
    'only tokens made this turn are taken',
    CUTPURSE,
    {
      P1: { hand: [CUTPURSE], battlefield: lands('Island', 4) },
      P2: { hand: ['Scenario Muster'] },
    },
    [cast(CUTPURSE), by('P2', '/^Cast Scenario Muster/')],
    [zone('P2', 'battlefield', ['Goblin', 'Goblin'])],
    NEXT_TURN,
  ],
  [
    'a counter on itself grants nothing',
    VALKYRIE,
    { P1: { hand: [VALKYRIE], battlefield: [BEAR, ...lands('Plains', 5)] } },
    [cast(VALKYRIE), P1('/^Targets for/', [VALKYRIE])],
    [
      stats(VALKYRIE, 5, 5),
      { keywords: { card: BEAR, player: 'P1', lacks: ['flying', 'lifelink'] } },
    ],
  ],
  [
    'the granted ability sacrifices the creature that has it',
    BERSERKER,
    {
      P1: {
        hand: [BERSERKER],
        battlefield: [OGRE, 'Swamp', 'Mountain'],
        libraryTop: ['Island'],
      },
    },
    [cast(BERSERKER), P1('/^Targets for/', [OGRE]), P1('/Scenario Ogre.*[Dd]raw/')],
    [zone('P1', 'graveyard', [OGRE], [BERSERKER]), zone('P1', 'hand', ['Island'])],
  ],
  [
    'enlisting is optional',
    CRUSHER,
    { P1: { battlefield: [CRUSHER, OGRE] } },
    [attack('P2', NO), P1("Don't enlist")],
    [life('P2', 38), { tapped: { card: OGRE, player: 'P1', equals: false } }],
    COMBAT,
  ],
  [
    'a creature that just entered cannot be enlisted',
    CRUSHER,
    { P1: { hand: ['Scenario Elf'], battlefield: [CRUSHER] } },
    [cast('Scenario Elf'), attack('P2')],
    [life('P2', 38)],
    COMBAT,
  ],
  [
    'an attacking creature cannot be enlisted',
    CRUSHER,
    { P1: { battlefield: [CRUSHER, OGRE] } },
    [attack('P2', 'P2')],
    [life('P2', 34)],
    COMBAT,
  ],
  [
    'only the first card drawn each turn',
    KEFNET,
    {
      P1: {
        hand: ['Scenario Study', 'Scenario Study'],
        battlefield: [KEFNET],
        libraryTop: ['Island', 'Scenario Anthem'],
      },
    },
    [cast('Scenario Study'), cast('Scenario Study')],
    [life('P1', 40), zone('P1', 'hand', ['Island', 'Scenario Anthem'])],
  ],
  [
    'an uncast copy ceases to exist',
    KEFNET,
    {
      P1: {
        hand: ['Scenario Study'],
        battlefield: [KEFNET, ...lands('Mountain', 2)],
        libraryTop: ['Scenario Anthem'],
      },
    },
    [cast('Scenario Study'), P1('/^Reveal/'), P1("Don't cast it")],
    [life('P1', 40), zone('P1', 'hand', ['Scenario Anthem'])],
  ],
  [
    'no evidence, no fire',
    INCINERATOR,
    { P1: { battlefield: [INCINERATOR], graveyard: [OGRE] }, P2: { battlefield: [BEAR] } },
    [attack('P2'), P1("Don't collect evidence")],
    [zone('P2', 'battlefield', [BEAR]), zone('P1', 'graveyard', [OGRE])],
    COMBAT,
  ],
  [
    'a named creature stays in the library',
    AMBASSADOR,
    { P1: { battlefield: [AMBASSADOR] }, P2: { libraryTop: [OGRE, BEAR] } },
    [attack('P2'), P1('/Scenario Ogre/'), by('P2', '/Scenario Ogre/')],
    [zone('P2', 'library', [OGRE]), zone('P1', 'battlefield', [AMBASSADOR], [OGRE])],
    COMBAT,
  ],
  [
    'the owner can name a card they do not have',
    AMBASSADOR,
    { P1: { battlefield: [AMBASSADOR] }, P2: { libraryTop: [OGRE] } },
    [
      attack('P2'),
      P1('/Scenario Ogre/'),
      by('P2', 'Name some other card'),
      P1('/^Put Scenario Ogre/'),
    ],
    [zone('P1', 'battlefield', [OGRE])],
    COMBAT,
  ],
  [
    'copies only for what the spell could target',
    PERFORMER,
    {
      P1: { hand: [PERFORMER, 'Scenario Boost'], battlefield: [BEAR, ...lands('Mountain', 5)] },
      P2: { battlefield: [OGRE] },
    },
    [cast('Scenario Boost', BEAR), cast(PERFORMER), P1('Keep this order')],
    [stats(BEAR, 4, 4), stats(OGRE, 6, 6, 'P2'), stats(PERFORMER, 4, 4)],
  ],
  [
    'an empty board leaves no Jace',
    JACE,
    { P1: { hand: [JACE], battlefield: lands('Swamp', 6) } },
    [cast(JACE)],
    [{ copies: ['Jace', 0] }],
  ],
];

const run = ([, name, seats, script, expected, more]: Case): string[] => {
  const expect = expected.filter((one) => !isCopies(one));
  return play(
    name,
    { seats, script, expect: expect.length === 0 ? [zone('P1', 'library', [])] : expect, ...more },
    expected.filter(isCopies).map((one) => one.copies),
  );
};

describe('curtain one-off cards', () => {
  it.each(CASES)('%s', (...entry) => {
    expect(run(entry)).toEqual([]);
  });
});
