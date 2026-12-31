/**
 * Batch 84: one-off sorceries read whole (grammar/sorcery-deeds.ts). The scenario files play each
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
  creature('Scenario Twin', 'Bear', '2'),
  creature('Scenario Ogre', 'Ogre', '4', '{3}'),
  creature('Scenario Mammoth', 'Elephant', '5', '{5}'),
  creature('Scenario Elf', 'Elf', '1'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Salute', 'Instant', 'You gain 2 life.', '{0}'),
  spell(
    'Scenario Recall',
    'Instant',
    "Return target creature you control to its owner's hand.",
    '{0}',
  ),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  spell('Scenario Offering', 'Sorcery', 'Sacrifice a creature.', '{0}'),
  creature('Scenario Titan', 'Giant', '8', '{7}'),
  spell('Scenario Claim', 'Sorcery', 'Gain control of target creature until end of turn.', '{0}'),
  spell(
    'Scenario Gift',
    'Artifact',
    '{T}: Target opponent gains control of another target permanent you control. If they do, you draw a card.',
    '{0}',
  ),
  spell('Scenario Edict', 'Sorcery', 'Target player sacrifices a creature.', '{0}'),
  spell('Scenario Relic', 'Artifact', '{T}: Add {C}.', '{3}'),
  spell('Scenario Gem', 'Artifact', '{T}: Add {C}.'),
  spell('Scenario Curio', 'Artifact', '', '{0}'),
  spell('Scenario Shrine', 'Enchantment', 'Whenever you gain life, draw a card.', '{2}'),
  spell('Scenario Sprawl', 'Enchantment — Aura', 'Enchant land', '{1}'),
  spell('Scenario Blade', 'Artifact — Equipment', 'Equipped creature gets +2/+0.\nEquip {1}'),
  {
    ...spell('Scenario Sage', 'Legendary Planeswalker — Sage', '+1: You gain 1 life.', '{3}'),
    loyalty: '4',
  },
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
    'batch84.test.ts',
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

type Seat = {
  hand?: string[];
  battlefield?: unknown[];
  graveyard?: string[];
  libraryTop?: string[];
};
const stats = (card: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card, power, toughness, player },
});
const energy = (equals: number) => ({ energy: { player: 'P1', equals } });
const target = (name: string) => P1(`/^Target.*${name}/`);
const NO_MORE = P1('Choose no more targets');
const attack = (...at: string[]) => P1('Declare attackers', at);
const BEAR = 'Scenario Bear';
const OGRE = 'Scenario Ogre';
const COMBAT = { continue: { throughCombat: true } };
const END = { continue: { toEndStep: true } };

type Case = [
  title: string,
  name: string,
  mana: string[],
  seats: { P1?: Seat; P2?: Seat; P3?: Seat },
  script: unknown[],
  expected: unknown[],
  more?: Record<string, unknown>,
];

const CASES: Case[] = [
  [
    'a second Approach cast from hand wins the game',
    'Approach of the Second Sun',
    lands(['Plains', 2], ['Mountain', 12]),
    { P1: { hand: ['Approach of the Second Sun'] } },
    [cast('Approach of the Second Sun'), cast('Approach of the Second Sun')],
    [life('P1', 47), { event: { type: 'gameOver', payload: '"winner":"P1"' } }],
  ],
  [
    "Galvanic Relay's card is played on your next turn",
    'Galvanic Relay',
    lands(['Mountain', 3]),
    { P1: { libraryTop: ['Island'] } },
    [cast('Galvanic Relay'), P1('/^Play Island/')],
    [zone('P1', 'battlefield', ['Island'])],
    { continue: { throughPrecombatMains: 4 } },
  ],
  [
    'two energy do not buy back a card of mana value 3',
    'Jolted Awake',
    lands(['Plains', 1]),
    { P1: { graveyard: [OGRE] } },
    [cast('Jolted Awake'), target(OGRE)],
    [zone('P1', 'graveyard', [OGRE]), energy(2)],
  ],
  [
    'Jolted Awake needs no target for its energy',
    'Jolted Awake',
    lands(['Plains', 1]),
    {},
    [cast('Jolted Awake')],
    [energy(2)],
  ],
  [
    'paying no energy still sweeps what costs nothing',
    'Wrath of the Skies',
    lands(['Plains', 2], ['Mountain', 2]),
    { P2: { battlefield: [BEAR, 'Scenario Curio', 'Island'] } },
    [P1('/^Cast Wrath of the Skies.*X=2/'), P1('Pay no energy')],
    [zone('P2', 'battlefield', [BEAR, 'Island'], ['Scenario Curio']), energy(2)],
  ],
  [
    'paying no energy spares nothing',
    'Localized Destruction',
    lands(['Plains', 5]),
    { P1: { battlefield: ['Scenario Elf'] } },
    [cast('Localized Destruction'), P1('Pay no energy')],
    [zone('P1', 'graveyard', ['Scenario Elf']), energy(1)],
  ],
  [
    'with no convoking creature, every creature is exiled',
    'Everything Comes to Dust',
    lands(['Plains', 10]),
    { P1: {}, P2: { battlefield: ['Scenario Elf', 'Island'] } },
    [cast('Everything Comes to Dust')],
    [zone('P2', 'exile', ['Scenario Elf']), zone('P2', 'battlefield', ['Island'])],
  ],
  [
    'a convoking creature that left still counts, as it last was',
    'Everything Comes to Dust',
    lands(['Plains', 9]),
    {
      P1: { battlefield: ['Scenario Elf'], hand: ['Scenario Recall'] },
      P2: { battlefield: ['Scenario Elf', 'Scenario Ogre'] },
    },
    [cast('Everything Comes to Dust'), P1('/^Cast Scenario Recall/', ['Scenario Elf'])],
    [
      zone('P1', 'hand', ['Scenario Elf']),
      zone('P2', 'battlefield', ['Scenario Elf'], ['Scenario Ogre']),
    ],
  ],
  [
    'overloaded, it animates each noncreature artifact you control',
    'Rise and Shine',
    lands(['Island', 2], ['Mountain', 4]),
    {
      P1: { battlefield: ['Scenario Gem', 'Scenario Relic'] },
      P2: { battlefield: ['Scenario Curio'] },
    },
    [P1('/^Cast Rise and Shine.*[Oo]verload/')],
    [
      stats('Scenario Gem', 4, 4),
      stats('Scenario Relic', 4, 4),
      zone('P2', 'battlefield', ['Scenario Curio']),
    ],
  ],
  [
    'with X under 5 the artifacts are only destroyed',
    "Red Sun's Twilight",
    lands(['Mountain', 4]),
    { P2: { battlefield: ['Scenario Relic', 'Scenario Gem'] } },
    [P1("/^Cast Red Sun's Twilight.*X=2/"), target('Scenario Relic'), target('Scenario Gem')],
    [
      zone('P2', 'graveyard', ['Scenario Relic', 'Scenario Gem']),
      zone('P1', 'battlefield', [], ['Scenario Relic']),
    ],
  ],
  [
    'with X under 6 the returned cards are no creatures',
    'Dance of the Manse',
    lands(['Plains', 1], ['Island', 4]),
    { P1: { graveyard: ['Scenario Relic', 'Scenario Shrine'] } },
    [P1('/^Cast Dance of the Manse.*X=3/'), target('Scenario Relic'), target('Scenario Shrine')],
    [zone('P1', 'battlefield', ['Scenario Relic', 'Scenario Shrine'])],
  ],
  [
    'for its cheaper cost, an opponent gets a land too',
    'Verdant Mastery',
    lands(['Forest', 4]),
    { P1: { libraryTop: ['Island', 'Swamp', 'Plains', 'Mountain'] } },
    [
      P1('/^Cast Verdant Mastery.*alternate cost/'),
      P1('/Island/'),
      P1('/Swamp/'),
      P1('/Plains/'),
      P1('/Mountain/'),
      P1('/P2/'),
      P1('/Island/'),
      P1('/Swamp/'),
      P1('/Plains/'),
    ],
    [
      zone('P2', 'battlefield', ['Island']),
      zone('P1', 'battlefield', ['Swamp', 'Plains']),
      zone('P1', 'hand', ['Mountain']),
    ],
  ],
  [
    'at full price you draw X cards',
    'Ingenious Mastery',
    lands(['Island', 5]),
    { P1: { libraryTop: ['Swamp', 'Plains', 'Forest'] } },
    [P1('/^Cast Ingenious Mastery.*X=2/')],
    [zone('P1', 'hand', ['Swamp', 'Plains'], ['Forest'])],
  ],
  [
    "the destroyed permanent's controller digs",
    'Indomitable Creativity',
    lands(['Mountain', 4]),
    { P2: { battlefield: ['Scenario Gem'], libraryTop: ['Island', OGRE] } },
    [P1('/^Cast Indomitable Creativity.*X=1/')],
    [zone('P2', 'battlefield', [OGRE], ['Scenario Gem']), zone('P1', 'battlefield', [], [OGRE])],
  ],
  [
    'a discarded land card deals no damage',
    'Grab the Prize',
    lands(['Mountain', 2]),
    { P1: { hand: ['Island'], libraryTop: ['Swamp', 'Plains'] } },
    [cast('Grab the Prize')],
    [life('P2', 40), zone('P1', 'hand', ['Swamp', 'Plains']), zone('P1', 'graveyard', ['Island'])],
  ],
  [
    'a tapped creature can be destroyed, and no enchantment means no Samurai',
    'Banishing Slash',
    lands(['Plains', 2]),
    { P1: { battlefield: ['Scenario Gem'] }, P2: { battlefield: [{ card: OGRE, tapped: true }] } },
    [cast('Banishing Slash'), target(OGRE)],
    [zone('P2', 'graveyard', [OGRE]), zone('P1', 'battlefield', [], ['Samurai'])],
  ],
  [
    'with X under 6 the damage is X',
    'Shatterskull Smashing // Shatterskull, the Hammer Pass',
    lands(['Mountain', 4]),
    { P2: { battlefield: [BEAR, OGRE] } },
    [P1('/^Cast Shatterskull Smashing.*X=2/'), target(BEAR), NO_MORE],
    [zone('P2', 'graveyard', [BEAR]), zone('P2', 'battlefield', [OGRE])],
  ],
  [
    'a declined plot puts all three cards into hand',
    'Make Your Own Luck',
    lands(['Forest', 4], ['Island', 1]),
    { P1: { libraryTop: ['Swamp', BEAR, 'Plains'] } },
    [cast('Make Your Own Luck'), P1('Plot none of them')],
    [zone('P1', 'hand', ['Swamp', BEAR, 'Plains'])],
  ],
  [
    'an Aura that cannot enchant the creature stays in the graveyard',
    'Unfinished Business',
    lands(['Plains', 5]),
    { P1: { graveyard: [BEAR, 'Scenario Sprawl', 'Scenario Blade'] } },
    [P1('/^Cast/', [BEAR]), target('Scenario Sprawl'), target('Scenario Blade')],
    [zone('P1', 'graveyard', ['Scenario Sprawl']), stats(BEAR, 4, 2)],
  ],
  [
    'a creature with mana value over 3 gets no counters',
    'Turntimber Symbiosis // Turntimber, Serpentine Wood',
    lands(['Forest', 7]),
    { P1: { libraryTop: ['Scenario Mammoth'] } },
    [cast('Turntimber Symbiosis'), P1('/Scenario Mammoth/')],
    [stats('Scenario Mammoth', 5, 5)],
  ],
  [
    'an Equipment of the same mana value brings no scry',
    'Anchor to Reality',
    lands(['Island', 4]),
    { P1: { battlefield: ['Scenario Gem'], libraryTop: ['Scenario Blade'] } },
    [cast('Anchor to Reality'), P1('/Scenario Blade/')],
    [zone('P1', 'battlefield', ['Scenario Blade'])],
  ],
  [
    "aimed at a planeswalker, it burns the controller's creatures and not the player",
    'Lavalanche',
    lands(['Swamp', 1], ['Mountain', 3], ['Forest', 1]),
    { P2: { battlefield: ['Scenario Sage', BEAR] }, P3: { battlefield: ['Scenario Twin'] } },
    [P1('/^Cast Lavalanche.*X=2/', ['Scenario Sage'])],
    [
      life('P2', 40),
      zone('P2', 'graveyard', [BEAR]),
      zone('P3', 'battlefield', ['Scenario Twin']),
      { counters: { card: 'Scenario Sage', counter: 'loyalty', equals: 2, player: 'P2' } },
    ],
  ],
  [
    'the lent Equipment comes off at the end step',
    'Unexpected Request',
    lands(['Mountain', 3]),
    { P1: { battlefield: ['Scenario Blade'] }, P2: { battlefield: [OGRE] } },
    [P1('/^Cast/', [OGRE]), P1('/Scenario Blade/'), attack('__no_attack__')],
    [stats(OGRE, 4, 4), zone('P1', 'battlefield', ['Scenario Blade'])],
    { continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true } },
  ],
  [
    'a card with an Adventure counts too',
    'Candlekeep Inspiration',
    lands(['Island', 5]),
    {
      P1: {
        battlefield: [BEAR],
        graveyard: ['Brazen Borrower // Petty Theft', 'Scenario Salve', OGRE],
      },
    },
    [cast('Candlekeep Inspiration')],
    [stats(BEAR, 2, 2)],
  ],
  [
    'one land this turn makes a 1/1',
    'Emergent Sequence',
    lands(['Forest', 2]),
    { P1: { libraryTop: ['Swamp'] } },
    [cast('Emergent Sequence'), P1('/Swamp/')],
    [stats('Swamp', 1, 1)],
  ],
  [
    'nobody pays, so nobody gets Soldiers',
    'Alliance of Arms',
    lands(['Plains', 2]),
    {},
    [cast('Alliance of Arms'), P1('/^Don.t pay/')],
    [zone('P1', 'battlefield', [], ['Soldier'])],
  ],
  [
    'land cards have mana value 0',
    'Soulfire Eruption',
    lands(['Mountain', 9]),
    { P1: { libraryTop: ['Island'] } },
    [cast('Soulfire Eruption'), P1('Target P2'), NO_MORE, P1('/^Play Island/')],
    [life('P2', 40), zone('P1', 'battlefield', ['Island'])],
  ],
  [
    'all the Spawn come when nothing is played',
    'Glimpse the Impossible',
    lands(['Mountain', 3]),
    { P1: { libraryTop: ['Scenario Mammoth', OGRE, 'Scenario Twin'] } },
    [cast('Glimpse the Impossible')],
    [zone('P1', 'battlefield', ['Eldrazi Spawn', 'Eldrazi Spawn', 'Eldrazi Spawn'])],
    END,
  ],
  [
    'the hidden pile is buried and the shown one kept',
    'Abstract Performance',
    lands(['Island', 6]),
    {
      P1: { libraryTop: ['Swamp', 'Swamp', 'Swamp', 'Swamp', OGRE, 'Plains', 'Plains', 'Plains'] },
    },
    [
      cast('Abstract Performance'),
      P1('/P2/'),
      by('P2', '/^The face-down pile/'),
      P1('Cast none of them'),
    ],
    [
      zone('P1', 'graveyard', ['Swamp', 'Swamp', 'Swamp', 'Swamp']),
      zone('P1', 'hand', [OGRE, 'Plains', 'Plains', 'Plains']),
    ],
  ],
  [
    'borrowed creatures cannot be sacrificed this turn',
    'Call for Aid',
    lands(['Mountain', 5]),
    { P1: { hand: ['Scenario Offering'] }, P2: { battlefield: [BEAR] } },
    [cast('Call for Aid', 'P2'), cast('Scenario Offering')],
    [zone('P1', 'battlefield', [BEAR])],
  ],
  [
    'whoever else controls a borrowed creature can sacrifice it',
    'Call for Aid',
    lands(['Mountain', 5]),
    {
      P1: { hand: ['Scenario Edict'], battlefield: ['Scenario Gift'] },
      P2: { battlefield: [BEAR] },
    },
    [
      cast('Call for Aid', 'P2'),
      P1('Pass priority'),
      P1('/^Scenario Gift/', ['P3', BEAR]),
      P1('/^Cast Scenario Edict/', ['P3']),
    ],
    [zone('P2', 'graveyard', [BEAR])],
  ],
  [
    'a damaged creature you have taken since pays when it dies',
    'Reckless Blaze',
    lands(['Mountain', 5]),
    {
      P1: { hand: ['Scenario Claim', 'Scenario Offering', 'Scenario Salve'] },
      P2: { battlefield: ['Scenario Titan'] },
    },
    [
      cast('Reckless Blaze'),
      P1('/^Cast Scenario Claim/', ['Scenario Titan']),
      cast('Scenario Offering'),
      cast('Scenario Salve'),
    ],
    [zone('P1', 'graveyard', ['Scenario Salve']), zone('P2', 'graveyard', ['Scenario Titan'])],
  ],
  [
    'every money vote takes a permanent its voter owns',
    'Expropriate',
    lands(['Island', 9]),
    { P2: { battlefield: [OGRE] }, P3: { battlefield: ['Scenario Relic'] } },
    [
      cast('Expropriate'),
      P1('Vote for time'),
      by('P2', 'Vote for money'),
      by('P3', 'Vote for money'),
      by('P4', 'Vote for time'),
    ],
    [zone('P1', 'battlefield', [OGRE, 'Scenario Relic'])],
  ],
];

/** Plays the card refuses: the script's last step is never offered. */
const REFUSED: Case[] = [
  [
    "Galvanic Relay's card this turn",
    'Galvanic Relay',
    lands(['Mountain', 3]),
    { P1: { libraryTop: ['Island'] } },
    [cast('Galvanic Relay'), P1('/^Play Island/')],
    [],
  ],
  [
    'a second spell after Irencrag Feat',
    'Irencrag Feat',
    lands(['Mountain', 4]),
    { P1: { hand: ['Scenario Epic', 'Scenario Salute'] } },
    [cast('Irencrag Feat'), cast('Scenario Epic'), cast('Scenario Salute')],
    [],
  ],
  [
    'a creature spell after Single Combat, next turn too',
    'Single Combat',
    lands(['Plains', 6]),
    { P1: { hand: [BEAR] } },
    [cast('Single Combat'), cast(BEAR)],
    [],
    { continue: { throughPrecombatMains: 4 } },
  ],
  [
    'two cards with the same mana value',
    "Agadeem's Awakening // Agadeem, the Undercrypt",
    lands(['Swamp', 6]),
    { P1: { graveyard: [BEAR, 'Scenario Twin'] } },
    [P1("/^Cast Agadeem's Awakening.*X=3/"), target(BEAR), target('Scenario Twin')],
    [],
  ],
  [
    'creature cards over total mana value 3',
    'Call of the Death-Dweller',
    lands(['Swamp', 3]),
    { P1: { graveyard: [BEAR, OGRE] } },
    [cast('Call of the Death-Dweller'), target(BEAR), target(OGRE)],
    [],
  ],
  [
    'exchanging permanents that share no type',
    'Role Reversal',
    lands(['Island', 2], ['Mountain', 1]),
    { P1: { battlefield: [BEAR] }, P2: { battlefield: ['Scenario Relic', OGRE] } },
    [cast('Role Reversal'), target(BEAR), target('Scenario Relic')],
    [],
  ],
  [
    'an untapped creature',
    'Banishing Slash',
    lands(['Plains', 2]),
    { P2: { battlefield: [OGRE] } },
    [cast('Banishing Slash'), target(OGRE)],
    [],
  ],
  [
    'a land from a graveyard you may only cast from',
    'Mnemonic Betrayal',
    lands(['Island', 2], ['Swamp', 1]),
    { P2: { graveyard: ['Island'] } },
    [cast('Mnemonic Betrayal'), P1('/^Play Island/')],
    [],
  ],
  [
    'a plotted card on the turn it was plotted',
    'Make Your Own Luck',
    lands(['Forest', 4], ['Island', 1]),
    { P1: { libraryTop: [BEAR] } },
    [cast('Make Your Own Luck'), P1('/Scenario Bear/'), cast(BEAR)],
    [],
  ],
  [
    'a noncreature spell with Metamorphosis mana',
    'Metamorphosis',
    lands(['Forest', 1]),
    { P1: { hand: ['Scenario Salve'], battlefield: [BEAR] } },
    [cast('Metamorphosis'), P1('/[Gg]reen|.G./'), cast('Scenario Salve')],
    [],
  ],
  [
    "mana when an opponent's creature dies",
    'Reckless Blaze',
    lands(['Mountain', 5]),
    { P1: { hand: ['Scenario Salve'] }, P2: { battlefield: [BEAR] } },
    [cast('Reckless Blaze'), cast('Scenario Salve')],
    [],
  ],
  [
    'mana for a damaged creature you gave away',
    'Reckless Blaze',
    lands(['Mountain', 5]),
    {
      P1: {
        hand: ['Scenario Edict', 'Scenario Salve'],
        battlefield: ['Scenario Titan', 'Scenario Gift'],
      },
    },
    [
      cast('Reckless Blaze'),
      P1('Pass priority'),
      P1('/^Scenario Gift/', ['P3', 'Scenario Titan']),
      P1('/^Cast Scenario Edict/', ['P3']),
      cast('Scenario Salve'),
    ],
    [],
  ],
  [
    'attacking the player you borrowed from',
    'Call for Aid',
    lands(['Mountain', 5]),
    { P2: { battlefield: [BEAR] } },
    [cast('Call for Aid', 'P2'), attack('P2')],
    [],
    COMBAT,
  ],
];

const run = ([, name, mana, seats, script, expected, more]: Case): string[] =>
  play(name, {
    seats: {
      ...seats,
      P1: {
        ...seats.P1,
        hand: [name, ...(seats.P1?.hand ?? [])],
        battlefield: [...mana, ...(seats.P1?.battlefield ?? [])],
      },
    },
    script,
    expect: expected.length === 0 ? [zone('P1', 'library', [])] : expected,
    ...more,
  });

describe('batch 84', () => {
  it.each(CASES)('%s', (...entry) => {
    expect(run(entry)).toEqual([]);
  });

  it.each(REFUSED)('refuses %s', (...entry) => {
    // Only the last step goes unanswered, so everything before it was played.
    const last = entry[4].at(-1) as { choose: string };
    let message = '';
    try {
      run(entry);
    } catch (error) {
      message = String(error);
    }
    expect(
      ['1 unused step', `next step: P1 "${last.choose}"`, 'matches 0 of: P3'].filter((why) =>
        message.includes(why),
      ),
      message,
    ).toHaveLength(1);
  });
});
