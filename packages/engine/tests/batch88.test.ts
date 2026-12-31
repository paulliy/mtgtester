/**
 * Batch 88: one-off creature triggers read whole (grammar/creature-feats.ts). The scenario files play each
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
  spell(
    'Scenario Onslaught',
    'Sorcery',
    'After this main phase, there is an additional combat phase followed by an additional main phase.\nUntap all creatures that attacked this turn.',
    '{0}',
  ),
  spell('Scenario Drain', 'Sorcery', 'Each opponent loses 1 life.', '{0}'),
  spell('Scenario Snap', 'Instant', "Return target creature to its owner's hand.", '{0}'),
  spell('Scenario Bolt', 'Sorcery', 'Scenario Bolt deals 3 damage to any target.', '{0}'),
  creature('Scenario Otter', 'Otter', '1', '{0}'),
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
    'batch88.test.ts',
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
const END = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
  end: 'gameOver',
};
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

/** How many permanents of this name the game ends with. */
const copies = (name: string, count: number) => ({ copies: [name, count] });
const isCopies = (one: unknown): one is { copies: [string, number] } =>
  typeof one === 'object' && one !== null && 'copies' in one;

const CASES: Case[] = [
  [
    'a different opponent in the next combat',
    'Territorial Hellkite',
    {
      P1: { hand: ['Scenario Onslaught', 'Scenario Drain'], battlefield: ['Territorial Hellkite'] },
      P3: { life: 1 },
      P4: { life: 1 },
    },
    // With one opponent left, the second combat leaves nobody to choose.
    [cast('Scenario Drain'), cast('Scenario Onslaught')],
    [life('P2', 33), { tapped: { player: 'P1', card: 'Territorial Hellkite', equals: true } }],
    POSTCOMBAT,
  ],
  [
    'Soldiers when that player did attack you',
    'Faramir, Prince of Ithilien',
    {
      P1: { battlefield: ['Faramir, Prince of Ithilien'], libraryTop: ['Island'] },
      P2: { battlefield: [BEAR] },
    },
    [
      attack(NO),
      P1('/P2/'),
      { player: 'P2', choose: 'Declare attackers', targets: ['P1'] },
      P1('/^No block|Declare blockers/', ['__no_block__']),
    ],
    [copies('Human Soldier', 3), zone('P1', 'hand', [], ['Island'])],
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
    'counters only for what was sacrificed',
    'Gluttonous Hellkite',
    {
      P1: {
        hand: ['Gluttonous Hellkite'],
        battlefield: [...lands('Swamp', 3), ...lands('Mountain', 3), 'Forest'],
      },
      P2: { battlefield: [OGRE] },
      P3: { battlefield: ['Scenario Gem'] },
    },
    [P1('/^Cast Gluttonous Hellkite.*X ?= ?2/')],
    [stats('Gluttonous Hellkite', 5, 5), zone('P3', 'battlefield', ['Scenario Gem'])],
  ],
  [
    'a Clue when the guess is right',
    'The Seventh Doctor',
    { P1: { hand: [OGRE], battlefield: ['The Seventh Doctor'] } },
    [attack('P2'), by('P2', '/^Greater than 0/')],
    [copies('Clue', 1), zone('P1', 'hand', [OGRE])],
    COMBAT,
  ],
  [
    'a Clue with no card to choose',
    'The Seventh Doctor',
    { P1: { battlefield: ['The Seventh Doctor'] } },
    [attack('P2')],
    [copies('Clue', 1)],
    COMBAT,
  ],
  [
    'a guess against the artifacts you control',
    'The Seventh Doctor',
    { P1: { hand: [BEAR], battlefield: ['The Seventh Doctor', 'Scenario Gem'] } },
    [attack('P2'), by('P2', '/^Greater than 1/'), P1('/^Cast Scenario Bear/')],
    [zone('P1', 'battlefield', [BEAR]), copies('Clue', 0)],
    COMBAT,
  ],
  [
    'no ordinary creature card cast',
    'Scarlet Witch, Chaotic Avenger',
    { P1: { battlefield: ['Scarlet Witch, Chaotic Avenger'], libraryTop: [OGRE, BEAR] } },
    [attack('P2')],
    [zone('P1', 'exile', [OGRE, BEAR])],
    COMBAT,
  ],
  [
    'no copy of a single exiled card',
    'Mysterious Stranger',
    {
      P1: {
        hand: ['Mysterious Stranger'],
        battlefield: lands('Mountain', 4),
        graveyard: ['Scenario Salve', 'Scenario Hex'],
      },
    },
    [cast('Mysterious Stranger'), target('Scenario Salve')],
    [
      life('P1', 40),
      zone('P1', 'exile', ['Scenario Salve']),
      zone('P1', 'graveyard', ['Scenario Hex']),
    ],
  ],
  [
    'storm for the next spell only',
    'Crackling Spellslinger',
    {
      P1: {
        hand: ['Crackling Spellslinger', 'Scenario Salve', 'Scenario Salve'],
        battlefield: lands('Mountain', 7),
      },
    },
    [cast('Crackling Spellslinger'), cast('Scenario Salve'), cast('Scenario Salve')],
    // Two copies' worth of the first (itself and one), then one plain spell.
    [life('P1', 49)],
  ],
  [
    'no copy of the only spell',
    'Sage of the Skies',
    { P1: { hand: ['Sage of the Skies'], battlefield: lands('Plains', 3) } },
    [cast('Sage of the Skies')],
    [copies('Sage of the Skies', 1)],
  ],
  [
    'no damage for cards that were played',
    "Dragonhawk, Fate's Tempest",
    { P1: { battlefield: ["Dragonhawk, Fate's Tempest"], libraryTop: ['Island'] } },
    [attack('P2'), P1('/^Play Island/')],
    [life('P2', 35), life('P3', 40)],
    END,
  ],
  [
    'no Rats for undamaged Rats',
    'Tangled Colony',
    { P1: { hand: ['Scenario Crush'], battlefield: ['Tangled Colony'] } },
    [cast('Scenario Crush', 'Tangled Colony')],
    [copies('Rat', 0), zone('P1', 'graveyard', ['Tangled Colony'])],
  ],
  [
    'every hit that turn becomes counters',
    'Gatta and Luzzu',
    {
      P1: {
        hand: ['Gatta and Luzzu', 'Scenario Bolt', 'Scenario Bolt'],
        battlefield: [BEAR, ...lands('Plains', 3)],
      },
    },
    [
      cast('Gatta and Luzzu'),
      P1('/^Targets for/', [BEAR]),
      cast('Scenario Bolt', BEAR),
      cast('Scenario Bolt', BEAR),
    ],
    [stats(BEAR, 8, 8)],
  ],
  [
    'the first instant after a sorcery, and the first other Otter',
    'Alania, Divergent Storm',
    {
      P1: {
        hand: ['Scenario Salve', 'Scenario Salute', 'Scenario Otter'],
        battlefield: ['Alania, Divergent Storm', 'Island'],
      },
    },
    [
      cast('Scenario Salve'),
      P1('/^Targets for/', ['P2']),
      P1('Yes'),
      cast('Scenario Salute'),
      P1('/^Targets for/', ['P2']),
      P1('Yes'),
      cast('Scenario Otter'),
      P1('/^Targets for/', ['P2']),
      P1('Yes'),
    ],
    [life('P1', 50), copies('Scenario Otter', 2)],
  ],
  [
    'no choice without a nonland permanent of an opponent',
    'Bladegriff Prototype',
    { P1: { battlefield: ['Bladegriff Prototype'] }, P3: { battlefield: ['Island'] } },
    [attack('P2')],
    [life('P2', 37), zone('P3', 'battlefield', ['Island'])],
    COMBAT,
  ],
  [
    'into the library the first time',
    'Yidaro, Wandering Monster',
    { P1: { hand: ['Yidaro, Wandering Monster'], battlefield: lands('Mountain', 2) } },
    [P1('/Cycling/')],
    [
      zone('P1', 'graveyard', [], ['Yidaro, Wandering Monster']),
      copies('Yidaro, Wandering Monster', 0),
    ],
  ],
  [
    'no Ally when the gift is kept',
    'Iroh, Tea Master',
    { P1: { battlefield: ['Iroh, Tea Master'] } },
    [P1('/^Targets for/', ['P2', 'Iroh, Tea Master']), P1('/^No/'), attack(NO)],
    [copies('Ally', 0), zone('P1', 'battlefield', ['Iroh, Tea Master'])],
    COMBAT,
  ],
  [
    'the full price without a creature to tap',
    'Songcrafter Mage',
    {
      P1: {
        hand: ['Songcrafter Mage'],
        battlefield: ['Forest', 'Island', ...lands('Mountain', 2)],
        graveyard: ['Scenario Salve'],
      },
    },
    [cast('Songcrafter Mage'), P1('/^Cast Scenario Salve(?!.*power)/')],
    [life('P1', 43), zone('P1', 'exile', ['Scenario Salve'])],
  ],
];

const REFUSED: Case[] = [
  [
    'a card dreamt of once Intet has left',
    'Intet, the Dreamer',
    {
      P1: {
        hand: ['Scenario Snap'],
        battlefield: ['Intet, the Dreamer', ...lands('Island', 4)],
        libraryTop: [BEAR],
      },
    },
    [attack('P2'), P1('/^Pay/'), cast('Scenario Snap', 'Intet, the Dreamer'), cast(BEAR)],
    [life('P2', 34)],
    POSTCOMBAT,
  ],
  [
    'a foretold card on the turn it was exiled',
    'Ethereal Valkyrie',
    {
      P1: {
        hand: ['Ethereal Valkyrie'],
        battlefield: [...lands('Plains', 5), ...lands('Island', 3)],
        libraryTop: [BEAR],
      },
    },
    [cast('Ethereal Valkyrie'), cast(BEAR)],
    [life('P1', 40)],
  ],
  [
    'a copy of the second sorcery',
    'Alania, Divergent Storm',
    {
      P1: {
        hand: ['Scenario Salve', 'Scenario Salve'],
        battlefield: ['Alania, Divergent Storm', ...lands('Island', 2)],
      },
    },
    [
      cast('Scenario Salve'),
      P1('/^Targets for/', ['P2']),
      P1('Yes'),
      cast('Scenario Salve'),
      P1('/^Targets for/', ['P2']),
    ],
    [life('P1', 49)],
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

describe('batch 88', () => {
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

  it('makes the land a creature only while it has the counter', () => {
    expect(() =>
      run([
        'a creature spell on a land without its counter',
        'Liege of the Tangle',
        {
          P1: {
            hand: ['Scenario Scrub', 'Scenario Growth'],
            battlefield: ['Liege of the Tangle', 'Forest'],
          },
        },
        [
          attack('P2'),
          target('Forest'),
          P1('Pass priority'),
          cast('Scenario Scrub', 'Forest'),
          P1('Pass priority'),
          cast('Scenario Growth', 'Forest'),
        ],
        [life('P2', 32)],
        POSTCOMBAT,
      ]),
    ).toThrow(/Scenario Growth.*names "Forest", which matches 0/);
  });
});
