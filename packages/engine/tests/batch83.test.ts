/**
 * Batch 83: one-off sorceries read whole. The scenario files play each card's main line; these are
 * the cases next to it.
 */
import { describe, expect, it } from 'vitest';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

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
  spell('Scenario Smelt', 'Sorcery', 'Sacrifice an artifact.'),
  spell(
    'Scenario Curse',
    'Enchantment — Aura Curse',
    'Enchant player\nWhenever enchanted player gains life, you gain 1 life.',
  ),
  spell('Scenario Shrine', 'Enchantment', 'Whenever you gain life, draw a card.', '{2}'),
  { ...spell('Scenario Vale', 'Land', '{T}: Add {C}.', '{0}') },
  { ...spell('Scenario Citadel', 'Land', 'Indestructible\n{T}: Add {C}.', '{0}') },

  spell(
    'Scenario Mantle',
    'Enchantment — Aura',
    'Enchant creature\nEnchanted creature gets +2/+2.',
  ),
  creature('Scenario Vampire', 'Vampire'),
  creature('Scenario Ambusher', 'Rogue', '2', 'Flash'),
  { ...creature('Scenario Colossus', 'Giant', '7'), manaCost: '{5}{G}' },
  spell('Scenario Rite', 'Enchantment', 'You have hexproof.'),
  spell('Scenario Study', 'Instant', 'Draw a card.'),
  spell('Scenario Mend', 'Instant', 'You gain 1 life.'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Doom', 'Instant', 'Destroy target creature.'),
  spell('Scenario Rummage', 'Sorcery', 'Discard a card, then draw a card.'),
  spell('Scenario Boon', 'Sorcery', 'You gain 2 life.', '{2}'),
  spell('Scenario Shock', 'Instant', 'Scenario Shock deals 2 damage to any target.'),
  spell('Scenario Glass', 'Artifact', '{T}: Add {C}.', '{2}'),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  creature('Scenario Bear', 'Bear'),
  { ...creature('Scenario Ogre', 'Ogre', '4'), manaCost: '{3}' },
  { ...creature('Scenario Goblin', 'Goblin', '1'), manaCost: '{R}' },
  { ...creature('Scenario Giant', 'Giant', '6'), manaCost: '{6}' },
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Zombie', 'Zombie'),
  creature('Scenario Human', 'Human'),
  creature('Scenario Faerie', 'Faerie', '1', 'Flying'),
  creature('Scenario Samurai', 'Samurai'),
  spell('Scenario Gain', 'Instant', 'You gain 7 life.'),
  spell('Scenario Surge', 'Sorcery', 'You gain X life.', '{X}{1}'),
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +1/+0.\nEquip {1}'),
  spell('Scenario Shatter', 'Instant', 'Destroy target artifact.'),
  spell('Scenario Tithe', 'Sorcery', 'Sacrifice a land.'),
  spell('Scenario Horde', 'Sorcery', 'Create two 1/1 white Soldier creature tokens.'),
  { ...creature('Scenario Chief', 'Human', '3'), typeLine: 'Legendary Creature — Human' },
  spell(
    'Scenario Growth',
    'Sorcery',
    'Search your library for a basic land card, put it onto the battlefield, then shuffle.',
  ),
  spell('Scenario Oath', 'Enchantment', 'Creatures you control have vigilance.'),
  creature('Scenario Wall', 'Wall', '1', 'Defender'),
  creature('Scenario Myr', 'Myr', '1'),
  { ...spell('Scenario Buggy', 'Artifact — Vehicle', 'Crew 1', '{2}'), power: '3', toughness: '3' },
  spell('Scenario Theft', 'Sorcery', 'Gain control of target artifact.'),
  spell('Scenario Gold', 'Instant', 'You gain 1 life.', '{W}{U}'),
  spell('Scenario Break', 'Instant', 'Destroy target enchantment.'),
  creature('Scenario Warrior', 'Warrior'),
  creature(
    'Scenario Assassin',
    'Assassin',
    '1',
    "Whenever Scenario Assassin deals combat damage to a player, exile target creature that player controls and put a hit counter on that card. That player loses the game if they own three or more exiled cards with hit counters on them. Scenario Assassin's owner shuffles Scenario Assassin into their library.",
  ),
  creature(
    'Scenario Slayer',
    'Assassin',
    '1',
    "Whenever Scenario Slayer deals combat damage to a player, exile target creature that player controls and put a hit counter on that card. That player loses the game if they own three or more exiled cards with hit counters on them. Scenario Slayer's owner shuffles Scenario Slayer into their library.",
  ),
  spell('Scenario Temptation', 'Sorcery', 'The Ring tempts you.'),
  spell('Scenario Grind', 'Sorcery', 'Mill a card.'),
  spell('Scenario Verdure', 'Sorcery', 'You gain 3 life.', '{G}'),
  spell('Scenario Reaping', 'Instant', 'Scenario Reaping deals 2 damage to target creature.'),
  spell('Scenario Drain', 'Sorcery', "You gain X life. X can't be 0.", '{X}{B}'),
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
    'batch83.test.ts',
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

const lands = (...groups: [string, number][]) =>
  groups.flatMap(([name, count]) => Array.from({ length: count }, () => name));
const by = (player: string, choose: string) => ({ player, choose });
const card = (name: string, plusOnes: number) => ({ card: name, counters: { '+1/+1': plusOnes } });

type Seat = {
  hand?: string[];
  battlefield?: unknown[];
  graveyard?: string[];
  libraryTop?: string[];
};
const CASES: [
  title: string,
  name: string,
  mana: string[],
  seats: { P1?: Seat; P2?: Seat; P3?: Seat },
  script: unknown[],
  expected: unknown[],
  more?: Record<string, unknown>,
][] = [
  [
    'nobody takes the tempting offer, so you find one land',
    'Tempt with Discovery',
    lands(['Forest', 4]),
    { P1: { libraryTop: ['Island', 'Swamp'] } },
    [P1('/^Cast/'), P1('/Island/'), ...['P2', 'P3', 'P4'].map((p) => by(p, "Don't search"))],
    [zone('P1', 'battlefield', ['Island'], ['Swamp'])],
  ],
  [
    'when all numbers are the same, everyone is hit and nobody draws',
    'Wheel of Misfortune',
    lands(['Mountain', 3]),
    { P1: { hand: ['Island'] } },
    [P1('/^Cast/'), ...['P1', 'P2', 'P3', 'P4'].map((p) => by(p, '/^Choose 2$/'))],
    [life('P1', 38), life('P2', 38), life('P4', 38), zone('P1', 'hand', ['Island'])],
  ],
  [
    'fame costs nothing to a player with no creatures',
    'Seize the Spotlight',
    lands(['Mountain', 3]),
    { P1: { libraryTop: ['Island'] } },
    [P1('/^Cast/'), by('P2', '/^Fame/'), by('P3', '/^Fame/'), by('P4', '/^Fame/')],
    [zone('P1', 'hand', [], ['Island']), zone('P1', 'battlefield', [], ['Treasure'])],
  ],
  [
    'four silent opponents share the smallest punishment',
    "Prisoner's Dilemma",
    lands(['Mountain', 5]),
    {},
    [P1('/^Cast/'), ...['P2', 'P3', 'P4'].map((p) => by(p, 'Silence'))],
    [life('P1', 40), life('P2', 36), life('P3', 36), life('P4', 36)],
  ],
  [
    'opponents who all snitch are all punished',
    "Prisoner's Dilemma",
    lands(['Mountain', 5]),
    {},
    [P1('/^Cast/'), ...['P2', 'P3', 'P4'].map((p) => by(p, 'Snitch'))],
    [life('P2', 32), life('P3', 32), life('P4', 32)],
  ],
  [
    'an Aura with no creature to enchant stays in the graveyard',
    'Retether',
    lands(['Plains', 4]),
    { P1: { graveyard: ['Scenario Mantle'] } },
    [P1('/^Cast/')],
    [zone('P1', 'graveyard', ['Scenario Mantle'])],
  ],
  [
    'a costlier artifact you cannot pay for goes to the graveyard',
    'Transmute Artifact',
    lands(['Island', 2]),
    { P1: { battlefield: ['Scenario Blade'], libraryTop: ['Scenario Glass'] } },
    [P1('/^Cast/'), P1('/Scenario Glass/')],
    [zone('P1', 'graveyard', ['Scenario Blade', 'Scenario Glass'])],
  ],
  [
    'an artifact that costs no more just enters',
    'Transmute Artifact',
    lands(['Island', 2]),
    { P1: { battlefield: ['Scenario Glass'], libraryTop: ['Scenario Blade'] } },
    [P1('/^Cast/'), P1('/Scenario Blade/')],
    [zone('P1', 'battlefield', ['Scenario Blade'], ['Scenario Glass'])],
  ],
  [
    'four free votes reveal nothing',
    "Selvala's Stampede",
    lands(['Forest', 6]),
    { P1: { hand: ['Scenario Bear', 'Scenario Salve'], libraryTop: ['Scenario Ogre'] } },
    [
      cast("Selvala's Stampede"),
      ...['P1', 'P2', 'P3', 'P4'].map((p) => by(p, 'Vote for free')),
      P1('/Scenario Bear/'),
    ],
    [
      zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre']),
      zone('P1', 'hand', ['Scenario Salve']),
    ],
  ],
  [
    'three cards of mana value 5 are too much, so none is cast',
    'Dance with Calamity',
    lands(['Mountain', 8]),
    { P1: { libraryTop: Array.from({ length: 24 }, () => 'Scenario Epic') } },
    [P1('/^Cast/'), ...Array.from({ length: 3 }, () => P1('Exile the top card')), P1('Stop')],
    [life('P1', 40), zone('P1', 'exile', ['Scenario Epic', 'Scenario Epic', 'Scenario Epic'])],
  ],
  [
    'two cards of mana value 5 can both be cast',
    'Dance with Calamity',
    lands(['Mountain', 8]),
    { P1: { libraryTop: Array.from({ length: 24 }, () => 'Scenario Epic') } },
    [
      P1('/^Cast/'),
      P1('Exile the top card'),
      P1('Exile the top card'),
      P1('Stop'),
      P1('/Cast Scenario Epic/'),
      P1('/Cast Scenario Epic/'),
    ],
    [life('P1', 50)],
  ],
  [
    'an empty pile can be the one that is chosen',
    'Make an Example',
    lands(['Swamp', 4]),
    { P2: { battlefield: ['Scenario Bear', 'Scenario Ogre'] } },
    [P1('/^Cast/'), by('P2', 'The rest are the second pile'), P1('Pile 1: no creatures')],
    [zone('P2', 'battlefield', ['Scenario Bear', 'Scenario Ogre'])],
  ],
  [
    'two colors of mana find nothing that costs three',
    'Bring to Light',
    lands(['Forest', 3], ['Island', 2]),
    { P1: { libraryTop: ['Scenario Ogre', 'Scenario Bear'] } },
    [P1('/^Cast/'), P1('/Scenario Bear/'), P1('/Cast Scenario Bear/')],
    [zone('P1', 'battlefield', ['Scenario Bear'], ['Scenario Ogre'])],
  ],
  [
    'no lands when every chosen permanent was exiled',
    'Disorienting Choice',
    lands(['Forest', 4]),
    { P1: { libraryTop: ['Island'] }, P2: { battlefield: ['Scenario Glass'] } },
    [P1('/^Cast/'), P1('/^Target.*Scenario Glass/'), by('P2', '/^Exile/')],
    [zone('P1', 'battlefield', [], ['Island']), zone('P2', 'exile', ['Scenario Glass'])],
  ],
  [
    'every friend searches, you among the foes',
    "Pir's Whim",
    lands(['Forest', 4]),
    { P1: { battlefield: ['Scenario Glass'] }, P2: { libraryTop: ['Island'] } },
    [
      P1('/^Cast/'),
      P1('Foe: P1'),
      P1('Friend: P2'),
      P1('Foe: P3'),
      P1('Foe: P4'),
      by('P2', '/Island/'),
    ],
    [zone('P1', 'graveyard', ['Scenario Glass']), zone('P2', 'battlefield', ['Island'])],
  ],
  [
    'one creature is kept for each player',
    'Winnowing',
    lands(['Plains', 6]),
    {
      P1: { battlefield: ['Scenario Elf', 'Scenario Bear'] },
      P2: { battlefield: ['Scenario Ogre', 'Scenario Goblin'] },
    },
    [P1('/^Cast/'), P1('/Scenario Elf/'), P1('/Scenario Goblin/')],
    [
      zone('P1', 'battlefield', ['Scenario Elf'], ['Scenario Bear']),
      zone('P2', 'battlefield', ['Scenario Goblin'], ['Scenario Ogre']),
    ],
  ],
  [
    'removing no counters draws nothing',
    "Eventide's Shadow",
    lands(['Swamp', 5]),
    { P1: { battlefield: [card('Scenario Bear', 2)], libraryTop: ['Island'] } },
    [P1('/^Cast/'), P1('Remove no more')],
    [life('P1', 40), zone('P1', 'hand', [], ['Island'])],
  ],
  [
    'a player with each kind sacrifices instead of losing life',
    'Invoke Despair',
    lands(['Swamp', 5]),
    {
      P1: { libraryTop: ['Island', 'Plains'] },
      P2: { battlefield: ['Scenario Bear', 'Scenario Shrine'] },
    },
    [cast('Invoke Despair', 'P2')],
    [
      life('P2', 38),
      zone('P2', 'graveyard', ['Scenario Bear', 'Scenario Shrine']),
      zone('P1', 'hand', ['Island'], ['Plains']),
    ],
  ],
  [
    'a nonland card on top is cast for free',
    'Unexpected Results',
    lands(['Forest', 2], ['Island', 2]),
    { P1: { libraryTop: Array.from({ length: 24 }, () => 'Scenario Epic') } },
    [cast('Unexpected Results'), P1('/Cast Scenario Epic/')],
    [life('P1', 45), zone('P1', 'graveyard', ['Unexpected Results', 'Scenario Epic'])],
  ],
  [
    'a card with no namesake stays in hand',
    'Retraced Image',
    lands(['Island', 1]),
    { P1: { hand: ['Scenario Bear'] }, P2: { battlefield: ['Scenario Ogre'] } },
    [cast('Retraced Image')],
    [zone('P1', 'hand', ['Scenario Bear'])],
  ],
  [
    'a destroyed artifact is worth one basic land',
    'Dire-Strain Rampage',
    lands(['Mountain', 2], ['Forest', 1]),
    { P2: { battlefield: ['Scenario Glass'], libraryTop: ['Island', 'Swamp'] } },
    [
      cast('Dire-Strain Rampage', 'Scenario Glass'),
      by('P2', 'Search your library'),
      by('P2', '/Island/'),
    ],
    [zone('P2', 'battlefield', ['Island'], ['Scenario Glass', 'Swamp'])],
  ],
  [
    'a land that is not destroyed is worth one basic land too',
    'Dire-Strain Rampage',
    lands(['Mountain', 2], ['Forest', 1]),
    { P2: { battlefield: ['Scenario Citadel'], libraryTop: ['Island', 'Swamp'] } },
    [
      cast('Dire-Strain Rampage', 'Scenario Citadel'),
      by('P2', 'Search your library'),
      by('P2', '/Island/'),
    ],
    [zone('P2', 'battlefield', ['Island', 'Scenario Citadel'], ['Swamp'])],
  ],
  [
    'Vehicles and Equipment both count, and one Dwarf goes without',
    'Reckless Crew',
    lands(['Mountain', 4]),
    { P1: { battlefield: ['Scenario Blade', 'Scenario Buggy'] } },
    [P1('/^Cast/'), P1('Attach nothing'), P1('/Scenario Blade/')],
    [zone('P1', 'battlefield', ['Dwarf Berserker', 'Dwarf Berserker'])],
  ],
  [
    'one Equipment may go from Dwarf to Dwarf',
    'Reckless Crew',
    lands(['Mountain', 4]),
    { P1: { battlefield: ['Scenario Blade', 'Scenario Buggy'] } },
    [P1('/^Cast/'), P1('/Scenario Blade/'), P1('/Scenario Blade/')],
    [zone('P1', 'battlefield', ['Dwarf Berserker', 'Dwarf Berserker'])],
  ],
  [
    'each player orders what is left for the bottom',
    'Warp World',
    lands(['Mountain', 8]),
    { P1: { libraryTop: Array.from({ length: 24 }, () => 'Scenario Mend') } },
    [P1('/^Cast/'), P1('Place next')],
    [zone('P1', 'graveyard', ['Warp World'])],
  ],
  [
    'you may take the life instead',
    'Choice of Damnations',
    lands(['Swamp', 6]),
    { P2: { battlefield: ['Scenario Bear'] } },
    [cast('Choice of Damnations', 'P2'), by('P2', '/^Choose 7$/'), P1('/loses 7 life/')],
    [life('P2', 33), zone('P2', 'battlefield', ['Scenario Bear'])],
  ],
  [
    'a player may decline to search',
    'From the Ashes',
    lands(['Mountain', 4]),
    { P2: { battlefield: ['Scenario Vale'], libraryTop: ['Island'] } },
    [P1('/^Cast/'), by('P2', "Don't search")],
    [zone('P2', 'battlefield', [], ['Island', 'Scenario Vale'])],
  ],
  [
    'an empty hand reveals nothing',
    'Ignite Memories',
    lands(['Mountain', 5]),
    {},
    [cast('Ignite Memories', 'P2')],
    [life('P2', 40)],
  ],
  [
    'an opening bid of 0 that stands costs nothing',
    "Pain's Reward",
    lands(['Swamp', 3]),
    { P1: { libraryTop: lands(['Island', 4]) } },
    [P1('/^Cast/'), P1('/^Choose 0$/'), ...['P2', 'P3', 'P4'].map((p) => by(p, "Don't bid"))],
    [life('P1', 40), zone('P1', 'hand', lands(['Island', 4]))],
  ],
  [
    'a bid may pass every life total, and still be topped',
    'Illicit Auction',
    lands(['Mountain', 5]),
    { P1: { battlefield: ['Scenario Bear'] } },
    [
      cast('Illicit Auction', 'Scenario Bear'),
      by('P2', '/^Choose 45$/'),
      by('P3', '/^Choose 46$/'),
      by('P4', "Don't bid"),
      P1("Don't bid"),
      by('P2', "Don't bid"),
    ],
    // P3 loses 46 life and the game, so the Bear goes back to its owner.
    [life('P2', 40), zone('P1', 'battlefield', ['Scenario Bear'])],
  ],
  [
    'an opponent who outbids you gets your creature',
    'Illicit Auction',
    lands(['Mountain', 5]),
    { P1: { battlefield: ['Scenario Bear'] } },
    [
      cast('Illicit Auction', 'Scenario Bear'),
      by('P2', "Don't bid"),
      by('P3', '/^Choose 4$/'),
      by('P4', "Don't bid"),
      P1("Don't bid"),
      by('P2', "Don't bid"),
    ],
    [life('P3', 36), zone('P3', 'battlefield', ['Scenario Bear'])],
  ],
  [
    'the exiled card can be played instead',
    'Spark of Creativity',
    lands(['Mountain', 1]),
    { P1: { libraryTop: ['Island'] }, P2: { battlefield: ['Scenario Bear'] } },
    [
      cast('Spark of Creativity', 'Scenario Bear'),
      P1('/^You may play Island/'),
      P1('/^Play Island/'),
    ],
    [zone('P1', 'battlefield', ['Island']), zone('P2', 'battlefield', ['Scenario Bear'])],
  ],
  [
    'with X below 5 both cards go to hand',
    "Green Sun's Twilight",
    lands(['Forest', 3]),
    { P1: { libraryTop: ['Scenario Bear', 'Island', 'Scenario Ogre'] } },
    [P1("/^Cast Green Sun's Twilight.*X=2/"), P1('/Scenario Bear/'), P1('/Island/')],
    [zone('P1', 'hand', ['Scenario Bear', 'Island']), zone('P1', 'library', ['Scenario Ogre'])],
  ],
  [
    'only as many Zombies come as were sacrificed',
    'Empty the Laboratory',
    lands(['Island', 4]),
    {
      P1: { battlefield: ['Scenario Zombie'], libraryTop: ['Scenario Zombie', 'Scenario Zombie'] },
    },
    [P1('/^Cast Empty the Laboratory.*X=2/')],
    [
      zone('P1', 'graveyard', ['Scenario Zombie']),
      zone('P1', 'battlefield', ['Scenario Zombie']),
      zone('P1', 'library', ['Scenario Zombie']),
    ],
  ],
  [
    'a single card found is the one shuffled away',
    'Emergent Ultimatum',
    lands(['Swamp', 2], ['Forest', 3], ['Island', 2]),
    { P1: { libraryTop: ['Scenario Goblin'] } },
    [P1('/^Cast/'), P1('/Scenario Goblin/')],
    [zone('P1', 'library', ['Scenario Goblin']), zone('P1', 'exile', ['Emergent Ultimatum'])],
  ],
  [
    'three card types are not enough for a free spell',
    'Portent of Calamity',
    lands(['Island', 4]),
    { P1: { libraryTop: ['Scenario Bear', 'Scenario Salve', 'Island'] } },
    [
      P1('/^Cast Portent of Calamity.*X=3/'),
      P1('/Scenario Bear/'),
      P1('/Island/'),
      P1('/Scenario Salve/'),
    ],
    [life('P1', 40), zone('P1', 'hand', ['Scenario Bear', 'Scenario Salve', 'Island'])],
  ],
];

/** Each run of a scenario with another id has other luck. */
function luck(
  name: string,
  mana: string[],
  seats: { P1?: Seat; P2?: Seat },
  script: unknown[],
  expected: unknown[],
): number {
  let hits = 0;
  for (let n = 0; n < 24; n++) {
    try {
      const failures = play(name, {
        id: `luck-${n}`,
        seats: { ...seats, P1: { ...seats.P1, hand: [name], battlefield: mana } },
        script,
        expect: expected,
      });
      if (failures.length === 0) hits++;
    } catch {
      // The flips went another way, so the script had a step left over or one missing.
    }
  }
  return hits;
}

describe('batch 83', () => {
  it.each(CASES)('%s', (_title, name, mana, seats, script, expected, more) => {
    const mine = seats.P1 ?? {};
    expect(
      play(name, {
        seats: {
          P2: {},
          ...seats,
          P1: {
            ...mine,
            hand: [name, ...(mine.hand ?? [])],
            battlefield: [...mana, ...(mine.battlefield ?? [])],
          },
        },
        script,
        expect: expected,
        ...more,
      }),
    ).toEqual([]);
  });

  it.each([true, false])(
    'a later copy of Mox Diamond still wants a land card (has one: %s)',
    (land) => {
      expect(
        play('Esoteric Duplicator', {
          seats: {
            P1: {
              hand: ['Scenario Smelt', ...(land ? ['Plains', 'Island'] : [])],
              battlefield: ['Esoteric Duplicator', 'Mox Diamond', ...lands(['Mountain', 3])],
            },
            P2: {},
          },
          script: [
            ...(land ? [P1('Play Plains')] : []),
            cast('Scenario Smelt'),
            P1('/Mox Diamond/'),
            P1('/^Pay/'),
            ...(land ? [P1('/^Discard Island/')] : []),
          ],
          expect: [
            zone('P1', 'battlefield', land ? ['Mox Diamond'] : [], land ? [] : ['Mox Diamond']),
            zone('P1', 'graveyard', land ? ['Island'] : []),
          ],
          continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
        }),
      ).toEqual([]);
    },
  );

  it('Curse of Misfortunes still finds a Curse when it is destroyed in response', () => {
    expect(
      play('Curse of Misfortunes', {
        seats: {
          P1: {
            hand: ['Curse of Misfortunes', 'Scenario Break'],
            battlefield: lands(['Swamp', 6]),
            libraryTop: ['Island', 'Scenario Curse'],
          },
          P2: {},
        },
        script: [
          cast('Curse of Misfortunes', 'P2'),
          ...Array.from({ length: 4 }, () => P1('Pass priority')),
          cast('Scenario Break', 'Curse of Misfortunes'),
          P1('Search'),
          P1('/Scenario Curse/'),
        ],
        expect: [
          zone('P1', 'battlefield', ['Scenario Curse']),
          zone('P1', 'graveyard', ['Curse of Misfortunes']),
        ],
        continue: { throughUpkeeps: 4 },
      }),
    ).toEqual([]);
  });

  it("Fiery Gambit's rewards add up, and a lost flip takes them all", () => {
    const mana = lands(['Mountain', 3]);
    const seats = { P1: {}, P2: { battlefield: ['Scenario Ogre'] } };
    const start = cast('Fiery Gambit', 'Scenario Ogre');
    // Stopping after one win: 3 damage to a 4/4, and no more.
    expect(
      luck(
        'Fiery Gambit',
        mana,
        seats,
        [start, P1('Stop')],
        [life('P2', 40), zone('P2', 'battlefield', ['Scenario Ogre'])],
      ),
    ).toBeGreaterThan(0);
    // Two wins reach each opponent; three draw nine cards.
    expect(
      luck(
        'Fiery Gambit',
        mana,
        seats,
        [start, P1('Flip again'), P1('Stop')],
        [life('P2', 34), life('P4', 34), zone('P1', 'hand', [], ['Forest'])],
      ),
    ).toBeGreaterThan(0);
    // A win and then a loss: nothing happens.
    expect(
      luck('Fiery Gambit', mana, seats, [start, P1('Flip again')], [life('P2', 40)]),
    ).toBeGreaterThan(0);
  });

  it("Squee's Revenge draws only when every flip is won", () => {
    const mana = lands(['Mountain', 2], ['Island', 1]);
    const seats = { P1: { libraryTop: lands(['Plains', 4]) } };
    const script = [cast("Squee's Revenge"), P1('/^Choose 2$/')];
    const won = luck("Squee's Revenge", mana, seats, script, [
      zone('P1', 'hand', lands(['Plains', 4])),
    ]);
    const lost = luck("Squee's Revenge", mana, seats, script, [zone('P1', 'hand', [], ['Plains'])]);
    expect(won).toBeGreaterThan(0);
    expect(lost).toBeGreaterThan(won);
    expect(won + lost).toBe(24);
  });

  it('Game of Chaos doubles the stakes with each flip', () => {
    const mana = lands(['Mountain', 3]);
    const script = [cast('Game of Chaos', 'P2'), P1('Flip again'), P1('Stop')];
    expect(
      luck('Game of Chaos', mana, { P1: {} }, script, [life('P1', 43), life('P2', 37)]),
    ).toBeGreaterThan(0);
  });

  it('Clowning Around and Truth or Consequences follow the dice and the votes', () => {
    const two = lands(['Plains', 2]);
    const cast2 = [cast('Clowning Around')];
    const extra = luck('Clowning Around', two, { P1: {} }, cast2, [
      zone('P1', 'battlefield', lands(['Clown Robot', 3])),
    ]);
    expect(extra).toBeGreaterThan(0);
    expect(extra).toBeLessThan(24);
    const votes = ['P1', 'P2', 'P3', 'P4'].map((p) => by(p, 'Vote for consequences'));
    const hits = ['P2', 'P3', 'P4'].map((p) =>
      luck(
        'Truth or Consequences',
        lands(['Mountain', 3], ['Island', 1]),
        { P1: {} },
        [cast('Truth or Consequences'), ...votes],
        [life(p, 28), life('P1', 40)],
      ),
    );
    expect(hits.reduce((sum, n) => sum + n, 0)).toBe(24);
  });
});
