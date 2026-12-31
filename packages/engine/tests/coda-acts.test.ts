/**
 * The one-off cards read whole in grammar/coda-acts.ts. The scenario files play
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
  creature('Scenario Assassin', 'Assassin', '2'),
  { ...creature('Scenario Sprite', 'Faerie', '2'), oracleText: 'Flash' },
  { ...creature('Scenario Raider', 'Goblin', '2'), oracleText: 'Haste' },
  {
    ...creature('Scenario Pinger', 'Construct', '3', '{2}'),
    oracleText: 'Flying\n{T}: This creature deals 1 damage to any target.',
  },
  spell('Scenario Crush', 'Instant', 'Destroy target permanent.', '{0}'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.', '{0}'),
  spell('Scenario Hymn', 'Sorcery', "This spell can't be countered.\nYou gain 3 life.", '{0}'),
  spell('Scenario Flash', 'Instant', 'You gain 2 life.', '{2}'),
  spell('Scenario Jolt', 'Instant', 'Scenario Jolt deals 5 damage to any target.', '{0}'),
  spell(
    'Scenario Sword',
    'Artifact — Equipment',
    'Equipped creature gets +2/+0.\nEquip {2}',
    '{0}',
  ),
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
    'coda-acts.test.ts',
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
const target = (name: string) => P1(`/^Target.*${name}/`);
const attack = (...at: string[]) => P1('Declare attackers', at);
const BEAR = 'Scenario Bear';
const OGRE = 'Scenario Ogre';
const COMBAT = { continue: { throughCombat: true }, end: 'gameOver' };
const POSTCOMBAT = { continue: { throughCombat: true, toPostcombatMain: true } };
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

const FULL = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
  end: 'gameOver',
};
const KHERU = 'Kheru Spellsnatcher';
const CHIMERA = 'Perplexing Chimera';
const ALTAIR = "Altaïr Ibn-La'Ahad";
const MOSSWOOD = 'Mosswood Dreadknight // Dread Whispers';
const ULTIMECIA = 'Ultimecia, Time Sorceress // Ultimecia, Omnipotent';
const KITESAIL = 'Kitesail Larcenist';
const TIDEBINDER = "Tishana's Tidebinder";
const ELROND = 'Elrond of the White Council';
const LEORI = 'Leori, Sparktouched Hunter';
const BANE = 'Bane of the Living';
const GANDALF = "Gandalf, Goblins' Bane // Flameshape";
const pinged = { player: 'P2', choose: '/Scenario Pinger/', targets: ['P1'] };

const CASES: Case[] = [
  [
    'a spell that cannot be countered',
    KHERU,
    { P1: { hand: [KHERU, 'Scenario Hymn'], battlefield: lands('Island', 9) } },
    [P1(`/^Cast ${KHERU} face down/`), cast('Scenario Hymn'), P1(`/^Turn ${KHERU} face up/`)],
    [life('P1', 43), zone('P1', 'graveyard', ['Scenario Hymn'])],
  ],
  [
    'no exchange when declined',
    CHIMERA,
    {
      P1: { battlefield: [CHIMERA] },
      P2: { hand: ['Scenario Sprite'], battlefield: ['Island'] },
    },
    [by('P2', '/^Cast Scenario Sprite/'), P1("Don't exchange")],
    [zone('P2', 'battlefield', ['Scenario Sprite']), zone('P1', 'battlefield', [CHIMERA])],
  ],
  [
    'new targets for an exchanged spell',
    CHIMERA,
    { P1: { battlefield: [CHIMERA] }, P2: { hand: ['Scenario Jolt'] } },
    [{ ...by('P2', '/^Cast Scenario Jolt/'), targets: ['P1'] }, P1('Exchange control'), P1('/P2/')],
    [life('P1', 40), life('P2', 35), zone('P2', 'battlefield', [CHIMERA])],
  ],
  [
    'the token gone at the next upkeep',
    'Firion, Wild Rose Warrior',
    { P1: { hand: ['Scenario Sword'], battlefield: ['Firion, Wild Rose Warrior'] } },
    [cast('Scenario Sword'), P1('/quip/', ['Firion, Wild Rose Warrior']), attack(NO)],
    [stats('Firion, Wild Rose Warrior', 3, 3), { copies: ['Scenario Sword', 1] }],
    {
      continue: {
        throughNextTurn: true,
        throughCombat: true,
        toPostcombatMain: true,
        toEndStep: true,
      },
      end: 'gameOver',
    },
  ],
  [
    'two attackers at one player',
    'Commander Liara Portyr',
    {
      P1: {
        battlefield: ['Commander Liara Portyr', BEAR, 'Mountain'],
        libraryTop: ['Scenario Flash', 'Island'],
      },
    },
    [attack('P2', 'P2'), cast('Scenario Flash')],
    [life('P1', 42), zone('P1', 'exile', [], ['Island'])],
    COMBAT,
  ],
  [
    'nothing remembered, nothing copied',
    ALTAIR,
    { P1: { battlefield: [ALTAIR], graveyard: ['Scenario Assassin'] } },
    [attack('P2'), P1('Choose no more targets')],
    [life('P2', 37), zone('P1', 'graveyard', ['Scenario Assassin'])],
    COMBAT,
  ],
  [
    'the Knight again, after its adventure',
    MOSSWOOD,
    {
      P1: {
        hand: ['Scenario Crush'],
        battlefield: [MOSSWOOD, ...lands('Swamp', 2), 'Forest', 'Forest'],
      },
    },
    [cast('Scenario Crush', MOSSWOOD), cast('Dread Whispers'), cast('Mosswood Dreadknight')],
    [zone('P1', 'battlefield', [MOSSWOOD]), life('P1', 39)],
  ],
  [
    'a choice of eight cards from nine',
    ULTIMECIA,
    {
      P1: {
        battlefield: [ULTIMECIA, ...lands('Island', 4), ...lands('Swamp', 4)],
        graveyard: [...lands('Forest', 8), 'Plains'],
      },
    },
    [attack(NO), P1('/^(?:Yes|Pay)/'), ...lands('Exile Forest', 8).map((one) => P1(one))],
    [zone('P1', 'graveyard', ['Plains'], ['Forest'])],
    FULL,
  ],
  [
    'nothing to pay for with seven cards',
    ULTIMECIA,
    {
      P1: {
        battlefield: [ULTIMECIA, ...lands('Island', 4), ...lands('Swamp', 4)],
        graveyard: lands('Forest', 7),
      },
    },
    [attack(NO)],
    [zone('P1', 'graveyard', ['Forest']), stats('Ultimecia, Time Sorceress', 4, 5)],
    FULL,
  ],
  [
    'a creature again once the Larcenist is gone',
    KITESAIL,
    {
      P1: { hand: [KITESAIL, 'Scenario Crush'], battlefield: lands('Island', 3) },
      P2: { battlefield: [OGRE] },
    },
    [cast(KITESAIL), target(OGRE), cast('Scenario Crush', KITESAIL)],
    [stats(OGRE, 4, 4, 'P2')],
  ],
  [
    'the abilities back once the Tidebinder is gone',
    TIDEBINDER,
    {
      P1: { hand: [TIDEBINDER, 'Scenario Crush'], battlefield: lands('Island', 3) },
      P2: { battlefield: ['Scenario Pinger'] },
    },
    [
      P1('Pass priority'),
      pinged,
      cast(TIDEBINDER),
      target('Scenario Pinger'),
      cast('Scenario Crush', TIDEBINDER),
    ],
    [life('P1', 40), { keywords: { card: 'Scenario Pinger', player: 'P2', has: ['flying'] } }],
  ],
  [
    'an ability left alone',
    TIDEBINDER,
    {
      P1: { hand: [TIDEBINDER], battlefield: lands('Island', 3) },
      P2: { battlefield: ['Scenario Pinger'] },
    },
    [P1('Pass priority'), pinged, cast(TIDEBINDER), P1('Choose no more targets')],
    [life('P1', 39)],
  ],
  [
    'a voter with no creature to give',
    ELROND,
    { P1: { hand: [ELROND], battlefield: lands('Forest', 4).concat('Island') } },
    [
      cast(ELROND),
      P1('Vote for aid'),
      ...['P2', 'P3', 'P4'].map((voter) => by(voter, 'Vote for fellowship')),
    ],
    [stats(ELROND, 4, 4)],
  ],
  [
    'another planeswalker type',
    LEORI,
    {
      P1: {
        battlefield: [LEORI, "Elspeth, Sun's Champion"],
        libraryTop: ['Teyo, Geometric Tactician'],
      },
    },
    [attack('P2'), P1('Choose Teyo'), P1('/Elspeth.*Soldier/')],
    [{ copies: ['Soldier', 3] }],
    POSTCOMBAT,
  ],
  [
    'turned up for nothing',
    BANE,
    {
      P1: { hand: [BANE], battlefield: lands('Swamp', 7) },
      P2: { battlefield: [BEAR] },
    },
    [P1(`/^Cast ${BANE} face down/`), P1('/face up with X = 0/')],
    [stats(BEAR, 2, 2, 'P2'), stats(BANE, 4, 3)],
  ],
];

/** Plays the card has to refuse: the script's last step must not be on offer. */
const REFUSALS: Case[] = [
  [
    'an attack on the owner of a creature Elrond took',
    ELROND,
    {
      P1: { hand: [ELROND], battlefield: lands('Forest', 4).concat('Island') },
      P2: { battlefield: ['Scenario Raider'] },
    },
    [
      cast(ELROND),
      P1('Vote for aid'),
      by('P2', 'Vote for fellowship'),
      by('P3', 'Vote for aid'),
      by('P4', 'Vote for aid'),
      attack('P2'),
    ],
    [],
    COMBAT,
  ],
  [
    'cards Flameshape hid, without a Wizard',
    GANDALF,
    {
      P1: { hand: [GANDALF], battlefield: lands('Mountain', 2), libraryTop: ['Island', 'Swamp'] },
    },
    [cast('Flameshape'), P1('/^Play Island/')],
    [],
  ],
  [
    'the creature itself from the graveyard',
    MOSSWOOD,
    {
      P1: { hand: ['Scenario Crush'], battlefield: [MOSSWOOD, ...lands('Forest', 2)] },
    },
    [cast('Scenario Crush', MOSSWOOD), cast('Mosswood Dreadknight')],
    [],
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

describe('one-off cards read last', () => {
  it.each(CASES)('%s', (...entry) => {
    expect(run(entry)).toEqual([]);
  });
});

describe('plays the batch 91 cards refuse', () => {
  it.each(REFUSALS)('%s', (...entry) => {
    expect(() => run(entry)).toThrow(/matches 0|no action|names|unused/);
  });
});
