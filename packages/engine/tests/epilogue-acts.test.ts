/**
 * The last one-off sorceries and creature triggers read whole (grammar/epilogue-acts.ts). The scenario files play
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
  spell('Scenario Bolt', 'Sorcery', 'Scenario Bolt deals 3 damage to any target.', '{0}'),
  creature('Scenario Otter', 'Otter', '1', '{0}'),
  creature('Scenario Bear', 'Bear', '2'),
  creature('Scenario Ogre', 'Ogre', '4', '{3}'),
  creature('Scenario Elf', 'Elf', '1'),
  creature('Scenario Captain', 'Human', '1', '{0}'),
  creature('Scenario Giant', 'Giant', '8', '{6}'),
  spell('Scenario Salve', 'Sorcery', 'You gain 3 life.'),
  spell('Scenario Epic', 'Sorcery', 'You gain 5 life.', '{5}'),
  spell('Scenario Venom', 'Sorcery', 'Target player gets a poison counter.', '{0}'),
  spell('Scenario Lesson', 'Sorcery', 'Discard a card, then draw a card.', '{0}'),
  spell(
    'Scenario Fork',
    'Sorcery',
    'Scenario Fork deals 2 damage to each of up to two target creatures.',
    '{0}',
  ),
  spell('Scenario Relic', 'Artifact', '', '{4}'),
  spell('Scenario Engine', 'Artifact', '', '{4}'),
  { ...creature('Scenario Robot', 'Robot', '2'), typeLine: 'Artifact Creature — Robot' },
  { ...creature('Scenario Medic', 'Human', '2'), oracleText: '{0}: You gain 1 life.' },
  spell('Scenario Rush', 'Sorcery', 'Creatures you control gain haste until end of turn.', '{0}'),
  spell('Scenario Banish', 'Instant', 'Exile target card from a graveyard.', '{0}'),
  creature('Scenario Wolf', 'Wolf', '3', '{2}'),
  creature('Scenario Wall', 'Wall', '6'),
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
    'epilogue-acts.test.ts',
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
const RAID = (title: string, more: Seat, script: unknown[], expected: unknown[]): Case => [
  title,
  'Arni Metalbrow',
  { P1: { ...more, battlefield: ['Arni Metalbrow', ...(more.battlefield ?? [])] } },
  script,
  expected,
  COMBAT,
];

const CASES: Case[] = [
  [
    'nobody there to block',
    'Irresistible Prey',
    { P1: { hand: ['Irresistible Prey'], battlefield: [BEAR, 'Forest'] } },
    [cast('Irresistible Prey', BEAR), attack('P2')],
    [life('P2', 38)],
    COMBAT,
  ],
  [
    'one of two creatures blocking',
    'Irresistible Prey',
    {
      P1: { hand: ['Irresistible Prey'], battlefield: [BEAR, 'Forest'] },
      P2: { battlefield: [OGRE, 'Scenario Elf'] },
    },
    [cast('Irresistible Prey', BEAR), attack('P2'), BLOCK(UNBLOCKED, BEAR)],
    [life('P2', 40), zone('P2', 'graveyard', ['Scenario Elf'])],
    COMBAT,
  ],
  [
    'only -2/-2 without void',
    'Tragic Trajectory',
    { P1: { hand: ['Tragic Trajectory'], battlefield: ['Swamp'] }, P2: { battlefield: [OGRE] } },
    [cast('Tragic Trajectory', OGRE)],
    [stats(OGRE, 2, 2, 'P2')],
  ],
  [
    'one card for discarding none',
    'Into the Night',
    {
      P1: {
        hand: ['Into the Night', 'Swamp'],
        battlefield: lands('Mountain', 4),
        libraryTop: ['Plains', 'Forest'],
      },
    },
    [cast('Into the Night'), P1('/^(?:Done|Discard no|Stop)/')],
    [zone('P1', 'hand', ['Swamp', 'Plains'], ['Forest'])],
  ],
  [
    'each player choosing without black and red mana',
    'Mythos of Snapdax',
    {
      P1: { hand: ['Mythos of Snapdax'], battlefield: [...lands('Plains', 3), 'Swamp'] },
      P2: { battlefield: [OGRE, BEAR] },
    },
    [cast('Mythos of Snapdax'), by('P2', `/${OGRE}/`)],
    [zone('P2', 'battlefield', [OGRE], [BEAR])],
  ],
  [
    'an unpaid return',
    "Edgar's Awakening",
    {
      P1: {
        hand: ['Scenario Lesson', "Edgar's Awakening"],
        battlefield: ['Swamp'],
        graveyard: [BEAR],
        libraryTop: ['Island'],
      },
    },
    [cast('Scenario Lesson'), P1("/^(?:Don't|Decline|No)/")],
    [zone('P1', 'graveyard', [BEAR, "Edgar's Awakening"])],
  ],
  [
    'a poisoned opponent',
    "Geth's Summons",
    {
      P1: {
        hand: [...lands('Scenario Venom', 3), "Geth's Summons"],
        battlefield: lands('Swamp', 4),
      },
      P2: { graveyard: [OGRE] },
      P3: { graveyard: [BEAR] },
    },
    [
      ...lands('P2', 3).map((player) => cast('Scenario Venom', player)),
      cast("Geth's Summons"),
      target(OGRE),
    ],
    [zone('P1', 'battlefield', [OGRE]), zone('P3', 'graveyard', [BEAR])],
  ],
  [
    'an artifact creature cast as the artifact',
    "Aminatou's Augury",
    {
      P1: {
        hand: ["Aminatou's Augury"],
        battlefield: lands('Island', 8),
        libraryTop: [BEAR, 'Scenario Robot', ...lands('Swamp', 6)],
      },
    },
    [
      cast("Aminatou's Augury"),
      P1('/^(?:Put no land|Decline)/'),
      cast(BEAR),
      cast('Scenario Robot'),
    ],
    [zone('P1', 'battlefield', [BEAR, 'Scenario Robot'], ['Swamp'])],
  ],
  [
    'two copies of the spell at X = 10',
    'Finale of Promise',
    {
      P1: {
        hand: ['Finale of Promise'],
        battlefield: lands('Mountain', 12),
        graveyard: ['Scenario Epic'],
      },
    },
    [P1('/^Cast Finale of Promise.*X=10/'), target('Scenario Epic'), cast('Scenario Epic')],
    [life('P1', 55), zone('P1', 'exile', ['Scenario Epic'])],
  ],
  [
    'a Wolf attacking without Tolsimir',
    "Tolsimir, Midnight's Light",
    {
      P1: { battlefield: ["Tolsimir, Midnight's Light", 'Scenario Wolf'] },
      P2: { battlefield: [BEAR] },
    },
    [attack(NO, 'P2'), BLOCK(UNBLOCKED)],
    [life('P2', 37)],
    COMBAT,
  ],
  [
    'blocks left to the defender with two others attacking',
    'Odric, Master Tactician',
    {
      P1: { battlefield: ['Odric, Master Tactician', BEAR, BEAR] },
      P2: { battlefield: [OGRE] },
    },
    [attack('P2', 'P2', 'P2'), BLOCK(UNBLOCKED)],
    [life('P2', 33)],
    COMBAT,
  ],
  [
    'no damage to opponents from a spell with two targets',
    'Imodane, the Pyrohammer',
    {
      P1: { hand: ['Scenario Fork'], battlefield: ['Imodane, the Pyrohammer'] },
      P2: { battlefield: ['Scenario Wall', 'Scenario Giant'] },
    },
    [cast('Scenario Fork'), target('Scenario Wall'), target('Scenario Giant')],
    [life('P2', 40), life('P3', 40)],
  ],
  [
    'no damage to the others when an opponent is the target',
    'Imodane, the Pyrohammer',
    { P1: { hand: ['Scenario Bolt'], battlefield: ['Imodane, the Pyrohammer'] } },
    [cast('Scenario Bolt', 'P2')],
    [life('P2', 37), life('P3', 40)],
  ],
  [
    'no card for a targeting spell',
    'Loki, God of Mischief',
    {
      P1: {
        hand: ['Scenario Bolt'],
        battlefield: ['Loki, God of Mischief'],
        libraryTop: ['Island'],
      },
    },
    [cast('Scenario Bolt', 'P2')],
    [life('P2', 37), zone('P1', 'hand', [], ['Island'])],
  ],
  RAID(
    'the new attacker bringing another',
    { hand: [BEAR, 'Scenario Otter'], battlefield: [OGRE, ...lands('Mountain', 4)] },
    [
      attack(NO, 'P2'),
      P1('/^Pay/'),
      P1(`/${BEAR}/`),
      P1('/P2/'),
      P1('/^Pay/'),
      P1('/Scenario Otter/'),
      P1('/P2/'),
    ],
    [life('P2', 33), zone('P1', 'battlefield', [BEAR, 'Scenario Otter'])],
  ),
  [
    'a tapped land from exile',
    'Lightstall Inquisitor',
    {
      P1: { hand: ['Lightstall Inquisitor'], battlefield: ['Plains'] },
      P2: { hand: ['Island'] },
    },
    [cast('Lightstall Inquisitor'), by('P2', '/^Play Island/')],
    [{ tapped: { player: 'P2', card: 'Island', equals: true } }],
    { continue: { throughPrecombatMains: 2 }, end: 'gameOver' },
  ],
  [
    'one more mana for the exiled card',
    'Lightstall Inquisitor',
    {
      P1: { hand: ['Lightstall Inquisitor'], battlefield: ['Plains'] },
      P2: { hand: [BEAR], battlefield: lands('Forest', 2) },
    },
    [cast('Lightstall Inquisitor'), by('P2', `/^Cast ${BEAR}.*\\{2\\}/`)],
    [zone('P2', 'battlefield', [BEAR])],
    { continue: { throughPrecombatMains: 2 }, end: 'gameOver' },
  ],
];

const REFUSED: Case[] = [
  [
    'a second creature from the exiled cards',
    "Aminatou's Augury",
    {
      P1: {
        hand: ["Aminatou's Augury"],
        battlefield: lands('Island', 8),
        libraryTop: [BEAR, OGRE, ...lands('Swamp', 6)],
      },
    },
    [cast("Aminatou's Augury"), P1('/^(?:Put no land|Decline)/'), cast(BEAR), cast(OGRE)],
    [],
  ],
  [
    'a spell costing more life than you have',
    'Inside Information',
    {
      P1: { hand: ['Inside Information'], battlefield: lands('Swamp', 3), life: 2 },
      P2: { libraryTop: [OGRE] },
    },
    [P1('/^Cast Inside Information.*X=1/', ['P2']), cast(OGRE)],
    [],
  ],
  [
    'a card with mana value above X',
    'Finale of Promise',
    {
      P1: {
        hand: ['Finale of Promise'],
        battlefield: lands('Mountain', 4),
        graveyard: ['Scenario Epic'],
      },
    },
    [P1('/^Cast Finale of Promise.*X=2/'), target('Scenario Epic')],
    [],
  ],
  [
    'an ability of the stolen Human',
    'Opportunistic Dragon',
    {
      P1: { hand: ['Opportunistic Dragon'], battlefield: lands('Mountain', 4) },
      P2: { battlefield: ['Scenario Medic'] },
    },
    [cast('Opportunistic Dragon'), P1('/Scenario Medic/')],
    [],
  ],
  [
    'a second artifact spell from the exiled cards',
    'Chiss-Goria, Forge Tyrant',
    {
      P1: {
        battlefield: ['Chiss-Goria, Forge Tyrant', ...lands('Mountain', 8)],
        libraryTop: ['Scenario Relic', 'Scenario Engine', ...lands('Swamp', 3)],
      },
    },
    [attack('P2'), cast('Scenario Relic'), cast('Scenario Engine')],
    [],
    POSTCOMBAT,
  ],
  RAID(
    'a card with mana value 0 for an attacker with mana value 0',
    { hand: ['Scenario Otter'], battlefield: ['Scenario Captain', ...lands('Mountain', 2)] },
    [attack(NO, 'P2'), P1('/^Pay/'), P1('/Scenario Otter/')],
    [],
  ),
];

const run = ([, name, seats, script, expected, more]: Case): string[] => {
  const expect = expected.filter((one) => !isCopies(one));
  return play(
    name,
    { seats, script, expect: expect.length === 0 ? [zone('P1', 'library', [])] : expect, ...more },
    expected.filter(isCopies).map((one) => one.copies),
  );
};

describe('last one-off cards', () => {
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

  it('finds no exiled card without flashback', () => {
    expect(() =>
      run([
        'an exiled card without flashback',
        "Sorceress's Schemes",
        {
          P1: {
            hand: ['Scenario Banish', "Sorceress's Schemes"],
            graveyard: ['Scenario Salve'],
            battlefield: lands('Mountain', 4),
          },
        },
        [cast('Scenario Banish', 'Scenario Salve'), cast("Sorceress's Schemes", 'Scenario Salve')],
        [],
      ]),
    ).toThrow(/names "Scenario Salve", which matches 0/);
  });

  it('keeps the stolen Human home', () => {
    expect(() =>
      run([
        'an attack with the stolen Human',
        'Opportunistic Dragon',
        {
          P1: {
            hand: ['Opportunistic Dragon', 'Scenario Rush'],
            battlefield: lands('Mountain', 4),
          },
          P2: { battlefield: ['Scenario Medic'] },
        },
        [cast('Opportunistic Dragon'), cast('Scenario Rush'), attack('P2', 'P2')],
        [],
        COMBAT,
      ]),
    ).toThrow(/matches 0 of: __no_attack__/);
  });
});
