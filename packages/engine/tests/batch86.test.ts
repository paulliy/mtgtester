/**
 * Batch 86: one-off creature triggers read whole (grammar/creature-acts.ts). The scenario files play each
 * card's main line; these are the cases next to it, and the plays each card refuses.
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
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Captain', 'Human', '1', '{0}'),
  creature('Scenario Citizen', 'Human', '1', '{0}'),
  creature('Scenario Hound', 'Dog', '2'),
  creature('Scenario Giant', 'Giant', '8', '{6}'),
  { ...creature('Scenario Wisp', 'Bat', '2'), oracleText: 'Flying' },
  { ...creature('Scenario Pinger', 'Goblin', '1'), oracleText: '{T}: You gain 1 life.' },
  {
    ...creature('Scenario Prince', 'Human', '2'),
    typeLine: 'Legendary Creature — Bat',
    oracleText: 'Flying',
  },
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +2/+0.\nEquip {1}'),
  spell('Scenario Gem', 'Artifact', '{T}: Add {C}.'),
  spell('Scenario Crush', 'Instant', 'Destroy target permanent.', '{0}'),
  spell('Scenario Growth', 'Instant', 'Target creature gets +3/+3 until end of turn.', '{0}'),
  spell('Scenario Scrub', 'Instant', 'Remove all counters from target creature.', '{0}'),
  spell('Scenario Find', 'Sorcery', 'Discover 2.', '{0}'),
  spell('Scenario Hex', 'Sorcery', 'Scenario Hex deals 1 damage to any target.', '{1}'),
  spell(
    'Scenario Curse',
    'Enchantment — Aura Curse',
    'Enchant player\nWhenever enchanted player gains life, you gain 1 life.',
  ),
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
    'batch86.test.ts',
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
};
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});
const target = (name: string) => P1(`/^Target.*${name}/`);
const attack = (...at: string[]) => P1('Declare attackers', at);
const BEAR = 'Scenario Bear';
const OGRE = 'Scenario Ogre';
const COMBAT = { continue: { throughCombat: true }, end: 'gameOver' };
const END = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
  end: 'gameOver',
};
const POSTCOMBAT = { continue: { throughCombat: true, toPostcombatMain: true } };
/** From the turn before, through your upkeep and draw step into your first main phase. */
const NEXT_TURN = {
  turn: { player: 'P4' },
  continue: { throughPrecombatMains: 1 },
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

/** How many permanents of this name the game ends with. */
const copies = (name: string, count: number) => ({ copies: [name, count] });
const isCopies = (one: unknown): one is { copies: [string, number] } =>
  typeof one === 'object' && one !== null && 'copies' in one;

const CASES: Case[] = [
  [
    'no block from a detained creature',
    'Lavinia of the Tenth',
    {
      P1: {
        hand: ['Lavinia of the Tenth'],
        battlefield: [BEAR, ...lands('Plains', 3), ...lands('Island', 2)],
      },
      P2: { battlefield: [OGRE] },
    },
    [cast('Lavinia of the Tenth'), attack('P2')],
    [life('P2', 38)],
    COMBAT,
  ],
  [
    'counters for the first Human only',
    'Torgal, A Fine Hound',
    {
      P1: {
        hand: ['Scenario Citizen', 'Scenario Captain'],
        battlefield: ['Torgal, A Fine Hound'],
      },
    },
    [cast('Scenario Citizen'), cast('Scenario Captain')],
    [stats('Scenario Citizen', 2, 2), stats('Scenario Captain', 1, 1)],
  ],
  [
    'no return for a spell on another player’s creature',
    'Feather, the Redeemed',
    {
      P1: { hand: ['Scenario Growth'], battlefield: ['Feather, the Redeemed'] },
      P2: { battlefield: [BEAR] },
    },
    [cast('Scenario Growth', BEAR), attack(NO)],
    [zone('P1', 'graveyard', ['Scenario Growth']), zone('P1', 'hand', [], ['Scenario Growth'])],
    END,
  ],
  [
    'one copy each turn',
    'Donal, Herald of Wings',
    {
      P1: {
        hand: ['Scenario Wisp', 'Scenario Wisp'],
        battlefield: ['Donal, Herald of Wings', ...lands('Island', 2)],
      },
    },
    [cast('Scenario Wisp'), P1('Yes'), cast('Scenario Wisp')],
    [copies('Scenario Wisp', 3)],
  ],
  [
    'no copy of a legendary creature',
    'Donal, Herald of Wings',
    { P1: { hand: ['Scenario Prince'], battlefield: ['Donal, Herald of Wings', 'Island'] } },
    [cast('Scenario Prince')],
    [copies('Scenario Prince', 1)],
  ],
  [
    'no tax on your own spells',
    'Unsettled Mariner',
    { P1: { hand: ['Scenario Growth'], battlefield: ['Unsettled Mariner'] } },
    [cast('Scenario Growth', 'Unsettled Mariner')],
    [stats('Unsettled Mariner', 5, 5)],
  ],
  [
    'damage once the tax is paid',
    'Unsettled Mariner',
    {
      P1: { battlefield: ['Unsettled Mariner'] },
      P2: { hand: ['Scenario Hex'], battlefield: lands('Mountain', 2) },
    },
    [{ ...by('P2', '/^Cast Scenario Hex/'), targets: ['P1'] }, by('P2', '/^Pay/')],
    [life('P1', 39)],
    { turn: { player: 'P2' } },
  ],
  [
    'the copy sacrificed when nothing is paid',
    'Satya, Aetherflux Genius',
    { P1: { battlefield: ['Satya, Aetherflux Genius', BEAR] } },
    [attack('P2', NO), target(BEAR), P1('/P2/'), P1('/^Sacrifice/')],
    [copies(BEAR, 1), { energy: { player: 'P1', equals: 2 } }],
    END,
  ],
  [
    'energy without a target',
    'Satya, Aetherflux Genius',
    { P1: { battlefield: ['Satya, Aetherflux Genius'] } },
    [attack('P2')],
    [{ energy: { player: 'P1', equals: 2 } }],
    END,
  ],
  [
    'a card and an Army for your own creature',
    "Azog, Moria's Ruin",
    {
      P1: {
        hand: ["Azog, Moria's Ruin"],
        battlefield: [OGRE, ...lands('Swamp', 3)],
        libraryTop: ['Island'],
      },
    },
    [cast("Azog, Moria's Ruin"), target(OGRE)],
    [stats('Goblin Army', 4, 4), zone('P1', 'hand', ['Island'])],
  ],
  [
    'one combat for eleven power or less',
    'Desert Were-Worm',
    { P1: { battlefield: ['Desert Were-Worm', 'Mountain', 'Scenario Giant'] } },
    [attack('P2', 'P2')],
    [life('P2', 30)],
    COMBAT,
  ],
  [
    'no protection once the Angel is gone',
    'Aegis Angel',
    {
      P1: {
        hand: ['Aegis Angel', 'Scenario Crush', 'Scenario Crush'],
        battlefield: [BEAR, ...lands('Plains', 6)],
      },
    },
    [
      cast('Aegis Angel'),
      P1('Pass priority'),
      P1('/^Targets for/', [BEAR]),
      P1('Pass priority'),
      cast('Scenario Crush', 'Aegis Angel'),
      P1('Pass priority'),
      cast('Scenario Crush', BEAR),
    ],
    [zone('P1', 'graveyard', ['Aegis Angel', BEAR])],
  ],
  [
    'the creature returned with its shield counter spent',
    'Shield Broker',
    {
      P1: { hand: ['Shield Broker', 'Scenario Crush'], battlefield: lands('Island', 5) },
      P2: { battlefield: [OGRE] },
    },
    [cast('Shield Broker'), P1('Pass priority'), P1('Pass priority'), cast('Scenario Crush', OGRE)],
    [zone('P2', 'battlefield', [OGRE])],
  ],
  [
    'no Bird for a card with one type',
    'Rendmaw, Creaking Nest',
    {
      P1: {
        hand: ['Island', 'Scenario Salve'],
        battlefield: ['Rendmaw, Creaking Nest', 'Mountain'],
      },
    },
    [P1('/^Play Island/'), cast('Scenario Salve')],
    [zone('P1', 'battlefield', ['Island'], ['Bird']), life('P1', 43)],
  ],
  [
    'no blow for Equipment already attached',
    'Thorin, Mountain-king',
    {
      P1: {
        hand: ['Thorin, Mountain-king'],
        battlefield: [
          BEAR,
          { card: 'Scenario Blade', attachedTo: { player: 'P1', card: BEAR } },
          ...lands('Mountain', 4),
        ],
      },
      P2: { battlefield: [OGRE] },
    },
    [cast('Thorin, Mountain-king'), P1('/^Targets for/', [BEAR]), target('Scenario Blade')],
    [zone('P2', 'battlefield', [OGRE])],
  ],
  [
    'no control of a creature stronger than the Army',
    'Grishnákh, Brash Instigator',
    {
      P1: { hand: ['Grishnákh, Brash Instigator'], battlefield: lands('Mountain', 3) },
      P2: { battlefield: [OGRE] },
    },
    [cast('Grishnákh, Brash Instigator')],
    [zone('P2', 'battlefield', [OGRE])],
  ],
  [
    'two counters too few for mana value 3',
    'Dimension X Pizzasaur',
    {
      P1: { hand: ['Dimension X Pizzasaur'], battlefield: lands('Swamp', 4) },
      P2: { battlefield: [OGRE] },
    },
    [cast('Dimension X Pizzasaur'), P1('/^Targets for/', ['Dimension X Pizzasaur'])],
    [zone('P2', 'battlefield', [OGRE])],
  ],
  [
    'fewer artifacts than X',
    'Rampaging War Mammoth',
    {
      P1: { hand: ['Rampaging War Mammoth'], battlefield: lands('Mountain', 5) },
      P2: { battlefield: ['Scenario Gem', 'Scenario Blade'] },
    },
    [P1('/Cycling.*X ?= ?2/'), target('Scenario Gem'), P1('Choose no more targets')],
    [zone('P2', 'battlefield', ['Scenario Blade'], ['Scenario Gem'])],
  ],
  [
    'no life for a chapter that isn’t the last',
    'Narci, Fable Singer',
    {
      P1: {
        battlefield: ['Narci, Fable Singer', { card: 'The War in Heaven', counters: { lore: 1 } }],
      },
    },
    [],
    [life('P1', 40), life('P2', 40)],
    NEXT_TURN,
  ],
  [
    'damage back for a blocked Reaver',
    'Flesh Reaver',
    { P1: { battlefield: ['Flesh Reaver'] }, P2: { battlefield: [OGRE] } },
    [attack('P2'), { ...by('P2', 'Declare blockers'), targets: ['Flesh Reaver'] }],
    [life('P1', 36), life('P2', 40)],
    COMBAT,
  ],
  [
    'the revealed card kept in hand',
    'Whiskervale Forerunner',
    {
      P1: {
        hand: ['Scenario Growth'],
        battlefield: ['Whiskervale Forerunner'],
        libraryTop: [BEAR, ...lands('Swamp', 4)],
      },
    },
    [cast('Scenario Growth', 'Whiskervale Forerunner'), P1(`/${BEAR}/`), P1('/hand/')],
    [zone('P1', 'hand', [BEAR])],
  ],
  [
    'no Insect for a counter on another player’s creature',
    'Iridescent Hornbeetle',
    {
      P1: { hand: ['Scenario Boost'], battlefield: ['Iridescent Hornbeetle'] },
      P2: { battlefield: [BEAR] },
    },
    [cast('Scenario Boost', BEAR), attack(NO)],
    [zone('P1', 'battlefield', [], ['Insect'])],
    END,
  ],
  [
    'no search for a Curse',
    'Bitterheart Witch',
    {
      P1: {
        hand: ['Scenario Crush'],
        battlefield: ['Bitterheart Witch'],
        libraryTop: ['Scenario Curse'],
      },
    },
    [cast('Scenario Crush', 'Bitterheart Witch'), P1('/^Targets for/', ['P2']), P1("Don't search")],
    [zone('P1', 'battlefield', [], ['Scenario Curse'])],
  ],
  [
    'a card for a creature on the battlefield',
    'Surrak, Elusive Hunter',
    {
      P1: { battlefield: ['Surrak, Elusive Hunter'], libraryTop: ['Island'] },
      P2: { hand: ['Scenario Hex'], battlefield: ['Mountain'] },
    },
    [{ ...by('P2', '/^Cast Scenario Hex/'), targets: ['Surrak, Elusive Hunter'] }],
    [zone('P1', 'hand', ['Island'])],
    { turn: { player: 'P2' } },
  ],
  [
    'an exile after being attacked',
    'O-Kagachi, Vengeful Kami',
    {
      P1: { battlefield: ['O-Kagachi, Vengeful Kami'] },
      P4: { battlefield: [OGRE, 'Scenario Gem'] },
    },
    [
      { ...by('P4', 'Declare attackers'), targets: ['P1'] },
      P1('Declare blockers', ['__no_block__']),
      attack('P4'),
      P1('/^Targets for/', ['Scenario Gem']),
    ],
    [zone('P4', 'battlefield', [OGRE], ['Scenario Gem']), life('P4', 34)],
    {
      turn: { player: 'P4' },
      continue: {
        throughCombat: true,
        toPostcombatMain: true,
        toEndStep: true,
        throughNextTurn: true,
      },
      end: 'gameOver',
    },
  ],
  [
    'no bounty without its counter',
    'Mathas, Fiend Seeker',
    {
      P1: { hand: ['Scenario Scrub', 'Scenario Crush'], battlefield: ['Mathas, Fiend Seeker'] },
      P2: { battlefield: [BEAR] },
    },
    [
      attack(NO),
      ...Array.from({ length: 4 }, () => P1('Pass priority')),
      cast('Scenario Scrub', BEAR),
      P1('Pass priority'),
      cast('Scenario Crush', BEAR),
    ],
    [life('P1', 40), life('P3', 40), zone('P2', 'graveyard', [BEAR])],
    END,
  ],
  [
    'an artifact kept through your next turn',
    'Treasure Nabber',
    {
      P1: { battlefield: ['Treasure Nabber'] },
      P2: { hand: ['Scenario Salve'], battlefield: ['Scenario Gem'] },
    },
    [by('P2', '/^Cast Scenario Salve/')],
    [zone('P1', 'battlefield', ['Scenario Gem'])],
    { turn: { player: 'P2' }, continue: { throughPrecombatMains: 3 }, end: 'gameOver' },
  ],
  [
    'an artifact returned after your next turn',
    'Treasure Nabber',
    {
      P1: { battlefield: ['Treasure Nabber'] },
      P2: { hand: ['Scenario Salve'], battlefield: ['Scenario Gem'] },
    },
    [by('P2', '/^Cast Scenario Salve/')],
    [zone('P2', 'battlefield', ['Scenario Gem'])],
    { turn: { player: 'P2' }, continue: { throughPrecombatMains: 4 }, end: 'gameOver' },
  ],
  [
    'one more discovery each turn',
    "Curator of Sun's Creation",
    {
      P1: {
        hand: ['Scenario Find', 'Scenario Find'],
        battlefield: ["Curator of Sun's Creation"],
        libraryTop: lands('Island', 2).concat([
          'Scenario Goblin',
          'Scenario Goblin',
          'Scenario Goblin',
          'Scenario Goblin',
        ]),
      },
    },
    [
      cast('Scenario Find'),
      cast('Scenario Goblin'),
      cast('Scenario Goblin'),
      cast('Scenario Find'),
      cast('Scenario Goblin'),
    ],
    [copies('Scenario Goblin', 3)],
  ],
  [
    'no return for a spell that lost its target',
    'Feather, the Redeemed',
    {
      P1: {
        hand: ['Scenario Growth', 'Scenario Crush'],
        battlefield: ['Feather, the Redeemed', BEAR],
      },
    },
    [cast('Scenario Growth', BEAR), P1('Pass priority'), cast('Scenario Crush', BEAR), attack(NO)],
    [zone('P1', 'graveyard', [BEAR, 'Scenario Growth'])],
    END,
  ],
  [
    'no untap step for the player Yosei locks',
    'Yosei, the Morning Star',
    {
      P1: { hand: ['Scenario Crush'], battlefield: ['Yosei, the Morning Star'] },
      P2: { battlefield: [OGRE] },
      P3: { battlefield: [{ card: BEAR, tapped: true }] },
    },
    [cast('Scenario Crush', 'Yosei, the Morning Star'), P1('/^Targets for/', ['P2']), target(OGRE)],
    [
      { tapped: { card: OGRE, player: 'P2', equals: true } },
      { tapped: { card: BEAR, player: 'P3', equals: false } },
    ],
    { continue: { throughPrecombatMains: 2 }, end: 'gameOver' },
  ],
  [
    'life for the copy, not the card revealed',
    'Jhoira, Weatherlight Corsair',
    {
      P1: { hand: ['Jhoira, Weatherlight Corsair'], battlefield: lands('Swamp', 6) },
      P2: { battlefield: ['Scenario Gem'], libraryTop: ['Sculpting Steel'] },
    },
    [cast('Jhoira, Weatherlight Corsair'), P1('/^Targets for/', ['P2']), P1('/Scenario Gem/')],
    [life('P1', 39), copies('Scenario Gem', 2)],
  ],
];

/** Plays each card doesn't allow: the last step has nothing to answer. */
const REFUSED: Case[] = [
  [
    'the exiled card once Lightning is gone',
    'Lightning, Security Sergeant',
    {
      P1: {
        hand: ['Scenario Crush'],
        battlefield: ['Lightning, Security Sergeant'],
        libraryTop: ['Island'],
      },
    },
    [
      attack('P2'),
      ...Array.from({ length: 4 }, () => P1('Pass priority')),
      cast('Scenario Crush', 'Lightning, Security Sergeant'),
      P1('/^Play Island/'),
    ],
    [],
    POSTCOMBAT,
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

describe('batch 86', () => {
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
