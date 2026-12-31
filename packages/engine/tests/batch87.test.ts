/**
 * Batch 87: the last one-off sorceries and their keywords (grammar/sorcery-rites.ts). The scenario
 * files play each card's main line; these are the cases next to it, and the plays each card refuses.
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
  spell('Scenario Tax', 'Artifact', 'Noncreature spells cost {1} more to cast.'),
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
  spell('Scenario Relic', 'Artifact', '{T}: Add {C}.', '{3}'),
  spell('Scenario Mill', 'Instant', 'Mill two cards.', '{0}'),
  spell('Scenario Delay', 'Sorcery', 'You gain 5 life.\nSuspend 1—{U}', '{5}'),
  { name: 'Scenario Dunes', typeLine: 'Land — Desert', oracleText: '{T}: Add {R}.' },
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
    'batch87.test.ts',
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
const target = (name: string) => P1(`/^Target.*${name}/`);
const attack = (...at: string[]) => P1('Declare attackers', at);
const BEAR = 'Scenario Bear';
const OGRE = 'Scenario Ogre';
const COMBAT = { continue: { throughCombat: true }, end: 'gameOver' };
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

const HARMONY = 'Unending Whisper';
const CASES: Case[] = [
  [
    'harmonize for its whole cost with nothing tapped',
    HARMONY,
    {
      P1: {
        graveyard: [HARMONY],
        battlefield: [BEAR, ...lands('Island', 6)],
        libraryTop: ['Swamp'],
      },
    },
    [P1(`/^Cast ${HARMONY}.*\\(harmonize\\)/`)],
    [
      zone('P1', 'hand', ['Swamp']),
      zone('P1', 'exile', [HARMONY]),
      { tapped: { card: BEAR, player: 'P1', equals: false } },
    ],
  ],
  [
    'no more than the generic mana off a harmonize cost',
    HARMONY,
    {
      P1: {
        graveyard: [HARMONY],
        battlefield: ['Scenario Giant', 'Island'],
        libraryTop: ['Swamp'],
      },
    },
    [P1(`/^Cast ${HARMONY}.*power 8/`)],
    [zone('P1', 'hand', ['Swamp']), { tapped: { card: 'Island', player: 'P1', equals: true } }],
  ],
  [
    'the rest of a harmonize reduction off a tax',
    HARMONY,
    {
      P1: {
        graveyard: [HARMONY],
        battlefield: ['Scenario Giant', 'Island'],
        libraryTop: ['Swamp'],
      },
      P2: { battlefield: ['Scenario Tax'] },
    },
    [P1(`/^Cast ${HARMONY}.*power 8/`)],
    [zone('P1', 'hand', ['Swamp']), { tapped: { card: 'Island', player: 'P1', equals: true } }],
  ],
  [
    'no land woken for the mana cost',
    'Boiling Earth',
    {
      P1: { hand: ['Boiling Earth'], battlefield: lands('Mountain', 7) },
      P2: { battlefield: [BEAR, 'Scenario Elf'] },
    },
    [P1('/^Cast Boiling Earth(?!.*awaken)/')],
    [
      zone('P2', 'battlefield', [BEAR], ['Scenario Elf']),
      zone('P1', 'graveyard', ['Boiling Earth']),
    ],
  ],
  [
    'no copy without a casualty',
    'Illicit Shipment',
    {
      P1: {
        hand: ['Illicit Shipment'],
        battlefield: [OGRE, ...lands('Swamp', 5)],
        libraryTop: ['Island'],
      },
    },
    [P1('/^Cast Illicit Shipment(?!.*casualty)/'), P1('/Island/')],
    [zone('P1', 'hand', ['Island']), zone('P1', 'battlefield', [OGRE])],
  ],
  [
    'gravestorm for tokens and noncreatures of any player',
    'Ominous Harvest',
    {
      P1: {
        hand: ['Scenario Raid', 'Scenario Crush', 'Scenario Crush', 'Ominous Harvest'],
        battlefield: lands('Swamp', 3),
      },
      P2: { battlefield: ['Scenario Gem'] },
    },
    [
      cast('Scenario Raid'),
      P1('Pass priority'),
      cast('Scenario Crush', 'Goblin'),
      P1('Pass priority'),
      cast('Scenario Crush', 'Scenario Gem'),
      cast('Ominous Harvest', 'P2'),
      P1('Target P3'),
      P1('Target P4'),
    ],
    [life('P2', 39), life('P3', 39), life('P4', 39)],
  ],
  [
    'one card without void',
    'Hymn of the Faller',
    {
      P1: {
        hand: ['Hymn of the Faller'],
        battlefield: lands('Swamp', 2),
        libraryTop: ['Island', 'Plains'],
      },
    },
    [cast('Hymn of the Faller'), P1('/^Keep/')],
    [zone('P1', 'hand', ['Island'], ['Plains'])],
  ],
  [
    'your own life without void',
    'Decode Transmissions',
    { P1: { hand: ['Decode Transmissions'], battlefield: lands('Swamp', 3) } },
    [cast('Decode Transmissions')],
    [life('P1', 38), life('P2', 40)],
  ],
  [
    'a suspended card cast as its last counter goes',
    'Wibbly-wobbly, Timey-wimey',
    {
      P1: {
        hand: ['Wibbly-wobbly, Timey-wimey', 'Scenario Delay'],
        battlefield: ['Scenario Gem', ...lands('Island', 3)],
      },
    },
    [
      P1('/^Suspend Scenario Delay/'),
      cast('Wibbly-wobbly, Timey-wimey'),
      P1('/^Remove a time/'),
      P1('/^Cast Scenario Delay/'),
    ],
    [life('P1', 45), zone('P1', 'graveyard', ['Scenario Delay'])],
  ],
  [
    'one more turn for a suspended card',
    'Wibbly-wobbly, Timey-wimey',
    {
      P1: {
        hand: ['Wibbly-wobbly, Timey-wimey', 'Scenario Delay'],
        battlefield: lands('Island', 3),
      },
    },
    [P1('/^Suspend Scenario Delay/'), cast('Wibbly-wobbly, Timey-wimey'), P1('/^Put a time/')],
    [life('P1', 40), zone('P1', 'exile', ['Scenario Delay'])],
    { continue: { throughPrecombatMains: 4 } },
  ],
  [
    'a declined paradigm copy, and one offer after two castings',
    'Germination Practicum',
    {
      P1: {
        hand: ['Germination Practicum', 'Germination Practicum'],
        battlefield: [BEAR, ...lands('Forest', 10)],
      },
    },
    [cast('Germination Practicum'), cast('Germination Practicum'), P1('/^Decline/')],
    [{ counters: { card: BEAR, player: 'P1', counter: '+1/+1', equals: 4 } }],
    { continue: { throughPrecombatMains: 4 } },
  ],
  [
    'the graveyard for a cipher spell not encoded',
    'Whispering Madness',
    {
      P1: {
        hand: ['Whispering Madness'],
        battlefield: [BEAR, ...lands('Island', 2), ...lands('Swamp', 2)],
      },
    },
    [cast('Whispering Madness'), P1("Don't encode it"), attack('P2')],
    [zone('P1', 'graveyard', ['Whispering Madness']), life('P2', 38)],
    COMBAT,
  ],
  [
    'nothing from the encoded creature once it has left',
    'Whispering Madness',
    {
      P1: {
        hand: ['Whispering Madness'],
        battlefield: [BEAR, OGRE, ...lands('Island', 2), ...lands('Swamp', 2)],
      },
    },
    [cast('Whispering Madness'), P1(`/${BEAR}/`), attack(NO, 'P2')],
    [zone('P1', 'exile', ['Whispering Madness']), life('P2', 36)],
    COMBAT,
  ],
  [
    'paid spells from a hand-cast Ignite the Future',
    'Ignite the Future',
    {
      P1: {
        hand: ['Ignite the Future'],
        battlefield: lands('Mountain', 5),
        libraryTop: ['Scenario Salve', 'Scenario Salve', 'Island'],
      },
    },
    [
      cast('Ignite the Future'),
      P1('/^Cast Scenario Salve/'),
      P1('/^Play Island/'),
      P1('/^Cast Scenario Salve/'),
    ],
    [life('P1', 46), zone('P1', 'graveyard', ['Ignite the Future'])],
  ],
  [
    'cards from the hand and library but not permanents',
    'Welcome the Dead',
    {
      P1: {
        hand: ['Welcome the Dead', 'Scenario Mill', 'Scenario Crush'],
        battlefield: [BEAR, ...lands('Swamp', 4)],
        libraryTop: ['Island', 'Plains'],
      },
    },
    [
      cast('Scenario Mill'),
      P1('Pass priority'),
      cast('Scenario Crush', BEAR),
      cast('Welcome the Dead'),
      P1('Discard Forest'),
    ],
    [copies('Zombie Druid', 3)],
  ],
  [
    'an attacker destroyed on an opponent’s turn',
    "Don't Move",
    {
      P1: { hand: ["Don't Move"], battlefield: lands('Plains', 5) },
      P2: { battlefield: [BEAR] },
    },
    [cast("Don't Move"), { ...by('P2', 'Declare attackers'), targets: ['P1'] }],
    [life('P1', 40), zone('P2', 'graveyard', [BEAR])],
    {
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
    'no Food for two black mana',
    'Foreboding Fruit',
    { P1: { hand: ['Foreboding Fruit'], battlefield: [...lands('Swamp', 2), 'Forest'] } },
    [cast('Foreboding Fruit', 'P2')],
    [life('P2', 38), zone('P1', 'battlefield', [], ['Food'])],
  ],
  [
    'one Treasure for one mana from a Desert',
    'Cataclysmic Prospecting',
    {
      P1: {
        hand: ['Cataclysmic Prospecting'],
        battlefield: [...lands('Mountain', 2), 'Scenario Dunes'],
      },
    },
    [P1('/^Cast Cataclysmic Prospecting.*X=1/')],
    [copies('Treasure', 1)],
  ],
  [
    'no reflexive destruction for exact damage',
    "Rhino's Rampage",
    {
      P1: { hand: ["Rhino's Rampage"], battlefield: ['Scenario Elf', 'Forest'] },
      P2: { battlefield: [BEAR, 'Scenario Gem'] },
    },
    [cast("Rhino's Rampage", 'Scenario Elf', BEAR)],
    [zone('P2', 'graveyard', [BEAR]), zone('P2', 'battlefield', ['Scenario Gem'])],
  ],
  [
    'one exile for one target of five',
    'Chaotic Transformation',
    {
      P1: { hand: ['Chaotic Transformation'], battlefield: lands('Mountain', 6) },
      P3: { battlefield: [BEAR], libraryTop: ['Island', OGRE] },
    },
    [cast('Chaotic Transformation'), target(BEAR), P1('Choose no more targets')],
    [zone('P3', 'battlefield', [OGRE]), zone('P3', 'exile', [BEAR])],
  ],
  [
    'only lands of the chosen type',
    'March from Velis Vel',
    {
      P1: {
        hand: ['March from Velis Vel'],
        battlefield: ['Scenario Dunes', ...lands('Island', 3), OGRE],
      },
    },
    [cast('March from Velis Vel', OGRE), P1('Choose Gate')],
    [copies(OGRE, 1), copies('Scenario Dunes', 1)],
  ],
  [
    'lands again once the turn ends',
    'March from Velis Vel',
    {
      P1: {
        hand: ['March from Velis Vel'],
        battlefield: ['Scenario Dunes', ...lands('Island', 3), OGRE],
      },
    },
    [cast('March from Velis Vel', OGRE), P1('Choose Desert'), attack(NO)],
    [copies(OGRE, 1), copies('Scenario Dunes', 1)],
    {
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
    'both cards cloaked with only two left',
    'Hide in Plain Sight',
    {
      P1: {
        hand: ['Hide in Plain Sight'],
        battlefield: lands('Forest', 4),
        libraryTop: [OGRE, BEAR, 'Island', 'Swamp', 'Plains'],
      },
    },
    [cast('Hide in Plain Sight'), P1(`/${OGRE}/`), P1(`/${BEAR}/`)],
    [zone('P1', 'library', ['Island', 'Swamp', 'Plains'], [OGRE, BEAR])],
  ],
  [
    'a declined creature left in exile',
    "Anzrag's Rampage",
    {
      P1: {
        hand: ["Anzrag's Rampage"],
        battlefield: ['Scenario Relic', ...lands('Mountain', 5)],
        libraryTop: [OGRE, BEAR],
      },
      P2: { battlefield: ['Scenario Gem'] },
    },
    [cast("Anzrag's Rampage"), P1('Put none of them')],
    [zone('P1', 'exile', [OGRE], [BEAR]), zone('P1', 'battlefield', ['Scenario Relic'], [OGRE])],
  ],
];

const REFUSED: Case[] = [
  [
    'Blatant Thievery while an opponent has nothing to target',
    'Blatant Thievery',
    {
      P1: { hand: ['Blatant Thievery'], battlefield: lands('Island', 7) },
      P2: { battlefield: [BEAR] },
      P3: { battlefield: [OGRE] },
    },
    [cast('Blatant Thievery')],
    [],
  ],
  [
    'an opponent skipped by Blatant Thievery',
    'Blatant Thievery',
    {
      P1: { hand: ['Blatant Thievery'], battlefield: lands('Island', 7) },
      P2: { battlefield: [BEAR] },
      P3: { battlefield: [OGRE] },
      P4: { battlefield: ['Scenario Relic'] },
    },
    [cast('Blatant Thievery'), P1(`/${OGRE}/`), P1('Choose no more targets')],
    [],
  ],
  [
    'a tapped creature for harmonize',
    HARMONY,
    {
      P1: {
        graveyard: [HARMONY],
        battlefield: [{ card: OGRE, tapped: true }, ...lands('Island', 6)],
      },
    },
    [P1(`/^Cast ${HARMONY}.*power 4/`)],
    [],
  ],
  [
    'a casualty with too little power',
    'Illicit Shipment',
    { P1: { hand: ['Illicit Shipment'], battlefield: [BEAR, ...lands('Swamp', 5)] } },
    [P1('/^Cast Illicit Shipment.*casualty/')],
    [],
  ],
  [
    'creatures of two players for one quarrel',
    'Breaking of the Fellowship',
    {
      P1: { hand: ['Breaking of the Fellowship'], battlefield: lands('Mountain', 2) },
      P2: { battlefield: [BEAR] },
      P3: { battlefield: [OGRE] },
    },
    [cast('Breaking of the Fellowship', BEAR, OGRE)],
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

describe('batch 87', () => {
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
