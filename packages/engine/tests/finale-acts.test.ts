/**
 * The one-off cards read whole in grammar/finale-acts.ts. The scenario files play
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
  creature('Scenario Kree', 'Kree', '2'),
  creature('Scenario Zombie', 'Zombie', '2'),
  creature('Scenario Pirate', 'Pirate', '2'),
  creature('Scenario Assassin', 'Assassin', '2'),
  creature('Scenario Elf', 'Elf', '1', '{0}'),
  spell('Scenario Gem', 'Artifact', '{T}: Add {C}.'),
  spell('Scenario Snap', 'Sorcery', "Return target permanent to its owner's hand.", '{0}'),
  spell('Scenario Sleuth', 'Sorcery', 'Investigate. Investigate.', '{0}'),
  spell('Scenario Hint', 'Sorcery', 'Create a Clue token.', '{0}'),
  spell('Scenario Boost', 'Sorcery', 'Put two +1/+1 counters on target creature.', '{0}'),
  spell('Scenario Hex', 'Sorcery', 'Put a -1/-1 counter on target creature.', '{0}'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.', '{0}'),
  spell('Scenario Crush', 'Instant', 'Destroy target permanent.', '{0}'),
  spell('Scenario Jolt', 'Sorcery', 'Scenario Jolt deals 1 damage to any target.', '{2}{R}'),
  spell(
    'Scenario Regrowth',
    'Sorcery',
    'Return target card from your graveyard to your hand.',
    '{0}',
  ),
  spell(
    'Scenario Impulse',
    'Sorcery',
    'Exile the top card of your library. You may play it this turn.',
    '{0}',
  ),
  spell('Scenario Doom', 'Sorcery', 'Target player loses 40 life.', '{0}'),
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
    'finale-acts.test.ts',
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

const BLOCK = (...of: string[]) => ({ player: 'P2', choose: 'Declare blockers', targets: of });
const UNBLOCKED = '__no_block__';
const FULL = {
  continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
  end: 'gameOver',
};
const KOS = 'Agrus Kos, Spirit of Justice';
const MARVEL = 'Captain Marvel, Apex Avenger';
const SHELOB = 'Shelob, Child of Ungoliant';
const LATHIEL = 'Lathiel, the Bounteous Dawn';
const BRASS = 'Admiral Beckett Brass';
const GALADRIEL = 'Galadriel, Elven-Queen';

const CASES: Case[] = [
  [
    'a suspected creature exiled the second time',
    KOS,
    {
      P1: {
        hand: ['Scenario Snap'],
        battlefield: [KOS, ...lands('Plains', 2), ...lands('Mountain', 2)],
      },
      P2: { battlefield: [OGRE] },
    },
    [attack('P2'), target(OGRE), cast('Scenario Snap', KOS), cast('Agrus Kos'), target(OGRE)],
    [zone('P2', 'exile', [OGRE]), life('P2', 36)],
    POSTCOMBAT,
  ],
  [
    'no Clue for a Clue nobody investigated for',
    'Erdwal Illuminator',
    { P1: { hand: ['Scenario Hint'], battlefield: ['Erdwal Illuminator'] } },
    [cast('Scenario Hint')],
    [{ copies: ['Clue', 1] }],
  ],
  [
    'one extra Clue for investigating twice',
    'Erdwal Illuminator',
    { P1: { hand: ['Scenario Sleuth'], battlefield: ['Erdwal Illuminator'] } },
    [cast('Scenario Sleuth')],
    [{ copies: ['Clue', 3] }],
  ],
  [
    'all the counters, split between two',
    LATHIEL,
    { P1: { hand: ['Scenario Salve'], battlefield: [LATHIEL, BEAR, OGRE] } },
    [cast('Scenario Salve'), attack(NO, NO, NO), target(BEAR), target(OGRE), P1('2')],
    [stats(BEAR, 4, 4), stats(OGRE, 5, 5)],
    FULL,
  ],
  [
    'one opponent hit by two Zombies',
    'Hordewing Skaab',
    {
      P1: {
        battlefield: ['Hordewing Skaab', 'Scenario Zombie'],
        libraryTop: ['Island', 'Swamp'],
      },
    },
    [attack('P2', 'P2'), P1('/^(?:Yes|Use)/')],
    [zone('P1', 'graveyard', ['Island'], ['Swamp'])],
    COMBAT,
  ],
  [
    'no win for a player nobody attacked',
    'Ramses, Assassin Lord',
    { P1: { hand: ['Scenario Doom'], battlefield: ['Ramses, Assassin Lord'] } },
    [cast('Scenario Doom', 'P2')],
    [{ event: { type: 'winGame', count: 0 } }],
  ],
  [
    'a win for an attacked player who loses later',
    'Ramses, Assassin Lord',
    {
      P1: { hand: ['Scenario Doom'], battlefield: ['Ramses, Assassin Lord'] },
      P2: { battlefield: [BEAR] },
    },
    [attack('P2'), BLOCK('Ramses, Assassin Lord'), cast('Scenario Doom', 'P2')],
    [{ event: { type: 'winGame', count: 1 } }],
    { ...POSTCOMBAT, end: 'gameOver' },
  ],
  [
    'nothing to plunder after two Pirates',
    BRASS,
    {
      P1: { battlefield: [BRASS, 'Scenario Pirate'] },
      P2: { battlefield: [OGRE] },
    },
    [attack('P2', 'P2'), BLOCK(UNBLOCKED)],
    [zone('P2', 'battlefield', [OGRE])],
    FULL,
  ],
  [
    'no plunder from three Pirates on two players',
    BRASS,
    {
      P1: { battlefield: [BRASS, ...lands('Scenario Pirate', 2)] },
      P2: { battlefield: [OGRE] },
    },
    [attack('P2', 'P2', 'P3'), BLOCK(UNBLOCKED)],
    [zone('P2', 'battlefield', [OGRE])],
    FULL,
  ],
  [
    'no counters copied from a Kree',
    MARVEL,
    { P1: { hand: ['Scenario Boost'], battlefield: [MARVEL, 'Scenario Kree'] } },
    [cast('Scenario Boost', 'Scenario Kree')],
    [stats(MARVEL, 4, 4)],
  ],
  [
    'the same kind of counter',
    MARVEL,
    { P1: { hand: ['Scenario Hex'], battlefield: [MARVEL, OGRE] } },
    [cast('Scenario Hex', OGRE), P1('/^(?:Yes|Use)/')],
    [stats(MARVEL, 3, 3), stats(OGRE, 3, 3)],
  ],
  [
    'nothing copied when declined',
    MARVEL,
    { P1: { hand: ['Scenario Boost'], battlefield: [MARVEL, OGRE] } },
    [cast('Scenario Boost', OGRE), P1('/^(?:No|Don|Decline)/')],
    [stats(MARVEL, 4, 4)],
  ],
  [
    'no Food for a creature no Spider touched',
    SHELOB,
    {
      P1: { hand: ['Scenario Crush'], battlefield: [SHELOB] },
      P2: { battlefield: [OGRE] },
    },
    [cast('Scenario Crush', OGRE)],
    [{ copies: [OGRE, 0] }],
  ],
  [
    'the Food eaten for 3 life',
    SHELOB,
    {
      P1: { battlefield: [SHELOB, ...lands('Swamp', 2)] },
      P2: { battlefield: [OGRE] },
    },
    [attack('P2'), BLOCK(SHELOB), P1(`/${OGRE}.*(?:Sacrifice|gain 3)/`)],
    [life('P1', 43), { copies: [OGRE, 0] }],
    POSTCOMBAT,
  ],
  [
    'every opponent under attack',
    'Suppressor Skyguard',
    {
      P1: { battlefield: ['Suppressor Skyguard'] },
      P2: { battlefield: [OGRE, OGRE, OGRE] },
    },
    [
      { player: 'P2', choose: 'Declare attackers', targets: ['P1', 'P3', 'P4'] },
      { player: 'P1', choose: 'Declare blockers', targets: [UNBLOCKED] },
    ],
    [life('P1', 36), life('P3', 36)],
    { ...COMBAT, turn: { player: 'P2' } },
  ],
  [
    'only a counter when the copy is declined',
    'Spirit of Resilience',
    {
      P1: {
        hand: ['Scenario Regrowth'],
        graveyard: [OGRE],
        battlefield: ['Spirit of Resilience'],
      },
    },
    [cast('Scenario Regrowth', OGRE), P1('Copy none of them')],
    [stats('Spirit of Resilience', 3, 3)],
  ],
  [
    'no land to become a copy of',
    'Spirit of Resilience',
    {
      P1: {
        hand: ['Scenario Regrowth'],
        graveyard: ['Island'],
        battlefield: ['Spirit of Resilience'],
      },
    },
    [cast('Scenario Regrowth', 'Island')],
    [stats('Spirit of Resilience', 3, 3)],
  ],
  [
    'a copied instant that stays itself',
    'Nalfeshnee',
    {
      P1: {
        hand: ['Scenario Impulse'],
        battlefield: ['Nalfeshnee'],
        libraryTop: ['Scenario Salve'],
      },
    },
    [cast('Scenario Impulse'), cast('Scenario Salve')],
    [life('P1', 46)],
  ],
  [
    'an unpaid copy',
    'Mizzix, Replica Rider',
    {
      P1: {
        hand: ['Scenario Impulse'],
        battlefield: ['Mizzix, Replica Rider', ...lands('Mountain', 2)],
        libraryTop: ['Scenario Salve'],
      },
    },
    [cast('Scenario Impulse'), cast('Scenario Salve'), P1("/^(?:Don't|Decline|No)/")],
    [life('P1', 43)],
  ],
  [
    'no coin without a sacrifice',
    'Breeches, the Blastmaker',
    {
      P1: {
        hand: ['Scenario Salve', 'Scenario Jolt'],
        battlefield: ['Breeches, the Blastmaker', 'Scenario Gem', ...lands('Mountain', 3)],
      },
    },
    [cast('Scenario Salve'), cast('Scenario Jolt', 'P2'), P1("Don't sacrifice anything")],
    [life('P2', 39), { event: { type: 'coinFlip', count: 0 } }],
  ],
  [
    'one card from a graveyard',
    'Feral Deathgorger // Dusk Sight',
    {
      P1: { hand: ['Feral Deathgorger // Dusk Sight'], battlefield: lands('Swamp', 6) },
      P2: { graveyard: [OGRE] },
      P3: { graveyard: [BEAR] },
    },
    [cast('Feral Deathgorger'), target(BEAR)],
    [zone('P3', 'exile', [BEAR]), zone('P2', 'graveyard', [OGRE])],
  ],
  [
    'a card for guidance',
    GALADRIEL,
    {
      P1: {
        hand: ['Scenario Elf'],
        battlefield: [GALADRIEL],
        libraryTop: ['Island'],
      },
    },
    [
      cast('Scenario Elf'),
      P1('Vote for guidance'),
      by('P2', 'Vote for dominion'),
      by('P3', 'Vote for dominion'),
      by('P4', 'Vote for guidance'),
      attack(NO),
    ],
    [zone('P1', 'hand', ['Island']), stats(GALADRIEL, 4, 5)],
    COMBAT,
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

describe('final one-off cards', () => {
  it.each(CASES)('%s', (...entry) => {
    expect(run(entry)).toEqual([]);
  });

  it('takes both cards from one graveyard', () => {
    expect(() =>
      run([
        'two graveyards',
        'Feral Deathgorger // Dusk Sight',
        {
          P1: { hand: ['Feral Deathgorger // Dusk Sight'], battlefield: lands('Swamp', 6) },
          P2: { graveyard: [OGRE, 'Island'] },
          P3: { graveyard: [BEAR] },
        },
        [cast('Feral Deathgorger'), target(OGRE), target(BEAR)],
        [],
      ]),
    ).toThrow(/Scenario Bear.*does not answer|does not answer.*Scenario Bear/);
  });
});
