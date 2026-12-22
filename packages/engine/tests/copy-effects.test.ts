/**
 * Copy effects (CR 707): permanents that enter as a copy, tapped, with counters, for a turn, or of a
 * card in a graveyard, and permanents already on the battlefield that become copies, with the
 * exceptions each copy effect states (CR 707.9).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/copy-effects-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const card = (
  name: string,
  typeLine: string,
  manaCost: string,
  oracleText = '',
  pt?: [string, string],
) => ({
  name,
  typeLine,
  manaCost,
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const support = [
  card('Scenario Bear', 'Creature — Bear', '{G}', '', ['2', '2']),
  card('Scenario Ogre', 'Creature — Ogre', '{2}{R}', '', ['5', '5']),
  card('Scenario Chief', 'Legendary Creature — Bear', '{2}{G}', '', ['3', '3']),
  card('Scenario Angel', 'Creature — Angel', '{3}{W}', 'Flying', ['4', '4']),
  card('Scenario Raptor', 'Creature — Dinosaur', '{1}{G}', 'Trample', ['6', '6']),
  card('Scenario Golem', 'Artifact Creature — Golem', '{3}', '', ['3', '3']),
  card('Scenario Crown', 'Legendary Artifact', '{1}', '{T}: You gain 2 life.'),
  card('Scenario Relic', 'Artifact', '{1}'),
  card(
    'Scenario Lurker',
    'Creature — Horror',
    '{1}{B}',
    "Scenario Lurker's power and toughness are each equal to the number of lands you control.",
    ['*', '*'],
  ),
  card(
    'Scenario Mimic',
    'Creature — Shapeshifter',
    '{3}{U}',
    'You may have Scenario Mimic enter as a copy of any creature on the battlefield, except it enters with an additional +1/+1 counter on it.',
    ['0', '0'],
  ),
  card(
    'Scenario Sentry',
    'Creature — Soldier',
    '{1}{G}',
    'Scenario Sentry enters tapped unless you control a Forest.',
    ['2', '3'],
  ),
  card(
    'Scenario Rise',
    'Sorcery',
    '{B}',
    'Return target creature card from your graveyard to the battlefield tapped.',
  ),
  card(
    'Scenario Return',
    'Sorcery',
    '{B}',
    'Return target creature card from your graveyard to the battlefield.',
  ),
  card(
    'Scenario Rebirth',
    'Sorcery',
    '{B}',
    'Return target creature card from your graveyard to the battlefield with a +1/+1 counter on it.',
  ),
  card(
    'Scenario Worker',
    'Artifact Creature — Construct',
    '{1}',
    'Scenario Worker enters with a +1/+1 counter on it.',
    ['0', '0'],
  ),
  card(
    'Scenario Scales',
    'Enchantment',
    '{G}',
    'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.',
  ),
  card(
    'Scenario Foreman',
    'Creature — Human',
    '{2}{G}',
    'Each other Construct you control enters with an additional +1/+1 counter on it.',
    ['2', '2'],
  ),
  card('Scenario Shrine', 'Enchantment', '{1}'),
  card('Scenario Altar', 'Enchantment', '{1}'),
  card('Scenario Banner', 'Enchantment', '{1}{R}', 'Creatures you control have haste.'),
  {
    name: 'Scenario Grove',
    typeLine: 'Land',
    oracleText: '{T}: Add {G}{G}.',
  },
];

function play(card: string, scenario: Record<string, unknown>) {
  const parsed = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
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
    'copy-effects.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

const step = (player: string) => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const n = (name: string, count: number) => Array(count).fill(name) as string[];
const life = (player: string, equals: number) => ({ life: { player, equals } });
const stats = (of: string, power: number, toughness: number, player = 'P1') => ({
  stats: { card: of, power, toughness, player },
});
const keywords = (of: string, has: string[], lacks: string[] = [], player = 'P1') => ({
  keywords: { card: of, has, lacks, player },
});
const attack = { throughCombat: true, toPostcombatMain: true };
const nextTurn = { throughNextTurn: true, ...attack, toEndStep: true };
const lands = (spec: Record<string, number>) =>
  Object.entries(spec).flatMap(([name, count]) => n(name, count));

const reads = (oracleText: string, typeLine = 'Creature — Shapeshifter'): boolean =>
  interpretCard({ ...pinned('Body Double'), oracleId: 'probe', typeLine, oracleText }).modeled;
const enters = 'You may have ~ enter as a copy of any creature on the battlefield';

describe('copy effects: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses copies and exceptions it does not know', () => {
    expect(reads(`${enters}.`)).toBe(true);
    for (const line of [
      `${enters}, except it has phasing-ish.`,
      `${enters}, except it has this ability.`,
      `${enters}, except its name is Bob.`,
      `${enters}, except it has "Creatures can't attack."`,
      `${enters}, except it's a Vehicle artifact with crew 3.`,
      'You may have ~ enter as a copy of any creature card in a library.',
      'You may have ~ enter as a copy of any creature card in a graveyard that was put there from the battlefield this turn.',
      '{1}: ~ becomes a copy of target creature until your next turn.',
      '{1}: ~ becomes a copy of target player.',
      '{1}: Each other creature becomes a copy of that creature until end of turn.',
    ])
      expect(reads(line), line).toBe(false);
  });
});

describe('copy effects: play', () => {
  it('Altered Ego enters with X more +1/+1 counters, only as a copy', () => {
    const cast = (choice: string, expect: unknown[]) =>
      play('Altered Ego', {
        seats: {
          P1: { battlefield: lands({ Forest: 3, Island: 3 }), hand: ['Altered Ego'] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/^Cast Altered Ego.*X=2/'), p1(choice)],
        expect,
      });
    expect(
      cast('Copy Scenario Bear', [
        stats('Scenario Bear', 4, 4),
        { counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 2, player: 'P1' } },
      ]),
    ).toEqual([]);
    expect(
      cast('Enter normally', [{ zone: { player: 'P1', zone: 'graveyard', has: ['Altered Ego'] } }]),
    ).toEqual([]);
  });

  it('Echoing Deeps copies a land card from any graveyard, tapped', () => {
    expect(
      play('Echoing Deeps', {
        seats: {
          P1: { hand: ['Echoing Deeps'] },
          P2: { graveyard: ['Scenario Grove', 'Scenario Bear'] },
        },
        script: [p1('/^Play Echoing Deeps/'), p1('Copy Scenario Grove')],
        expect: [
          { tapped: { card: 'Scenario Grove', equals: true, player: 'P1' } },
          { zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Grove'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('Auton Soldier is a nonlegendary artifact copy with myriad', () => {
    // CR 702.116a: a token attacking each other opponent. The legendary original isn't copied as
    // legendary, so P1 keeps both Chiefs.
    expect(
      play('Auton Soldier', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 6 }), 'Scenario Chief', 'Scenario Banner'],
            hand: ['Auton Soldier'],
          },
        },
        continue: attack,
        script: [
          p1('/^Cast Auton Soldier/'),
          p1('Copy Scenario Chief'),
          p1('Declare attackers', ['__no_attack__', 'P2']),
          p1('Create a copy attacking P3'),
          p1('Create a copy attacking P4'),
        ],
        expect: [life('P2', 37), life('P3', 37), life('P4', 37)],
      }),
    ).toEqual([]);
  });

  it('Cephalid Facetaker is an unblockable 1/4 copy until end of turn', () => {
    expect(
      play('Cephalid Facetaker', {
        seats: {
          P1: { battlefield: ['Cephalid Facetaker'] },
          P2: { battlefield: ['Scenario Angel'] },
        },
        continue: nextTurn,
        script: [
          p1('Yes'),
          p1('Declare attackers', ['P2']),
          p2('Declare attackers', ['__no_attack__']),
        ],
        expect: [
          life('P2', 39),
          stats('Cephalid Facetaker', 1, 4),
          keywords('Cephalid Facetaker', [], ['flying']),
          { event: { type: 'becomeCopy', count: 1 } },
        ],
      }),
    ).toEqual([]);
  });

  it('Cephalid Facetaker stays 1/4 as a copy of a creature whose ability defines its size', () => {
    // CR 707.9d: with the size given, the characteristic-defining ability isn't copied.
    expect(
      play('Cephalid Facetaker', {
        seats: {
          P1: { battlefield: ['Cephalid Facetaker'] },
          P2: { battlefield: ['Scenario Lurker', 'Island'] },
        },
        continue: { throughCombat: true, toPostcombatMain: true },
        script: [p1('Yes'), p1('Declare attackers', ['P2'])],
        expect: [
          life('P2', 39),
          stats('Scenario Lurker', 1, 4, 'P1'),
          stats('Scenario Lurker', 1, 1, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Shifting Woodland copies a card in your graveyard, with delirium only', () => {
    const board = (graveyard: string[], script: unknown[], expect: unknown[]) =>
      play('Shifting Woodland', {
        seats: {
          P1: {
            battlefield: ['Shifting Woodland', ...lands({ Forest: 4 })],
            graveyard,
          },
          P2: { graveyard: ['Scenario Ogre'] },
        },
        script,
        expect,
      });
    const four = ['Scenario Angel', 'Scenario Relic', 'Scenario Shrine', 'Scenario Grove'];
    expect(
      board(
        four,
        [p1('/^Shifting Woodland: /', ['Scenario Angel'])],
        [
          stats('Scenario Angel', 4, 4),
          { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Angel'] } },
        ],
      ),
    ).toEqual([]);
    // The other player's Ogre is not a card in your graveyard; three card types aren't delirium.
    expect(() =>
      board(four, [p1('/^Shifting Woodland: /', ['Scenario Ogre'])], [life('P1', 40)]),
    ).toThrow(/matches 0 of/);
    expect(() =>
      board(four.slice(1), [p1('/^Shifting Woodland: /', ['Scenario Relic'])], [life('P1', 40)]),
    ).toThrow(/unused step/);
  });

  it('Shuri makes one artifact a nonlegendary copy of another', () => {
    expect(
      play('Shuri, Wakandan Inventor', {
        seats: {
          P1: {
            battlefield: [
              'Shuri, Wakandan Inventor',
              'Island',
              'Scenario Banner',
              'Scenario Relic',
              { card: 'Scenario Crown', tapped: true },
            ],
          },
        },
        script: [
          p1('/^Shuri, Wakandan Inventor: /', ['Scenario Relic', 'Scenario Crown']),
          p1('/^Scenario Crown: /'),
        ],
        expect: [
          life('P1', 42),
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Scenario Relic'] } },
          { zone: { player: 'P1', zone: 'graveyard', lacks: ['Scenario Crown'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('Mirror of the Forebears copies only the chosen type', () => {
    const mirror = (target: string) =>
      play('Mirror of the Forebears', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 3 }), 'Scenario Bear', 'Scenario Ogre'],
            hand: ['Mirror of the Forebears'],
          },
        },
        script: [
          p1('/^Cast Mirror of the Forebears/'),
          p1('/Ogre/'),
          p1('/^Mirror of the Forebears: /', [target]),
        ],
        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Scenario Ogre'],
              lacks: ['Mirror of the Forebears'],
            },
          },
        ],
      });
    expect(mirror('Scenario Ogre')).toEqual([]);
    expect(() => mirror('Scenario Bear')).toThrow(/matches 0 of/);
  });

  it('Protean Thaumaturge keeps its ability and copies again', () => {
    expect(
      play('Protean Thaumaturge', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 2 }), 'Protean Thaumaturge'],
            hand: ['Scenario Shrine', 'Scenario Altar'],
          },
          P2: { battlefield: ['Scenario Bear', 'Scenario Angel'] },
        },
        script: [
          p1('/^Cast Scenario Shrine/'),
          p1('Targets for Protean Thaumaturge', ['Scenario Bear']),
          p1('Yes'),
          p1('/^Cast Scenario Altar/'),
          p1('Targets for Scenario Bear', ['Scenario Angel']),
          p1('Yes'),
        ],
        expect: [stats('Scenario Angel', 4, 4), keywords('Scenario Angel', ['flying'])],
      }),
    ).toEqual([]);
  });

  it('Protean Thaumaturge still copies after its second copy', () => {
    expect(
      play('Protean Thaumaturge', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 3, Mountain: 1 }), 'Protean Thaumaturge'],
            hand: ['Scenario Shrine', 'Scenario Altar', 'Scenario Banner'],
          },
          P2: { battlefield: ['Scenario Bear', 'Scenario Angel', 'Scenario Ogre'] },
        },
        script: [
          p1('/^Cast Scenario Shrine/'),
          p1('Targets for Protean Thaumaturge', ['Scenario Bear']),
          p1('Yes'),
          p1('/^Cast Scenario Altar/'),
          p1('Targets for Scenario Bear', ['Scenario Angel']),
          p1('Yes'),
          p1('/^Cast Scenario Banner/'),
          p1('Targets for Scenario Angel', ['Scenario Ogre']),
          p1('Yes'),
        ],
        expect: [stats('Scenario Ogre', 5, 5), keywords('Scenario Ogre', ['haste'], ['flying'])],
      }),
    ).toEqual([]);
  });

  it('Body Double as a Clone card may then copy a creature on the battlefield', () => {
    const doubled = (script: unknown[], expected: unknown[]) =>
      play('Body Double', {
        seats: {
          P1: {
            battlefield: lands({ Island: 5 }),
            hand: ['Body Double'],
            graveyard: ['Scenario Mimic'],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/^Cast Body Double/'), p1('/Copy Scenario Mimic/'), ...script],
        expect: expected,
      });
    expect(
      doubled(
        [p1('/Copy Scenario Bear/')],
        [
          stats('Scenario Bear', 3, 3),
          { counters: { card: 'Scenario Bear', player: 'P1', counter: '+1/+1', equals: 1 } },
        ],
      ),
    ).toEqual([]);
    // Declining the second copy leaves a 0/0 Scenario Mimic, which dies.
    expect(
      doubled(
        [p1('Enter normally')],
        [{ zone: { player: 'P1', zone: 'graveyard', has: ['Body Double', 'Scenario Mimic'] } }],
      ),
    ).toEqual([]);
  });

  it.each([
    { others: [], size: 2 },
    { others: ['Scenario Scales'], size: 3 },
    { others: ['Scenario Foreman'], size: 3 },
    { others: ['Scenario Foreman', 'Scenario Scales'], size: 4 },
  ])(
    'Body Double returned with a counter places it together with the copied ones ($others)',
    ({ others, size }) => {
      expect(
        play('Body Double', {
          seats: {
            P1: {
              battlefield: [...lands({ Swamp: 1 }), ...others],
              hand: ['Scenario Rebirth'],
              graveyard: ['Body Double', 'Scenario Worker'],
            },
          },
          script: [p1('/^Cast Scenario Rebirth/', ['Body Double']), p1('/Copy Scenario Worker/')],
          expect: [stats('Scenario Worker', size, size)],
        }),
      ).toEqual([]);
    },
  );

  it('Body Double returned tapped stays tapped as a copy whose own condition is met', () => {
    const returned = (tapped: boolean) =>
      play('Body Double', {
        seats: {
          P1: {
            battlefield: ['Swamp', 'Forest'],
            hand: [tapped ? 'Scenario Rise' : 'Scenario Return'],
            graveyard: ['Body Double', 'Scenario Sentry'],
          },
        },
        script: [
          p1(tapped ? '/^Cast Scenario Rise/' : '/^Cast Scenario Return/', ['Body Double']),
          p1('/Copy Scenario Sentry/'),
        ],
        expect: [
          stats('Scenario Sentry', 2, 3),
          { tapped: { card: 'Scenario Sentry', equals: tapped } },
        ],
      });
    expect(returned(true)).toEqual([]);
    expect(returned(false)).toEqual([]);
  });

  it('a lasting copy is back once an until-end-of-turn one over it ends', () => {
    // Protean Thaumaturge is a lasting copy of the Angel; Nanogene Conversion makes it a Bear for
    // the turn (CR 613.2a, 514.2).
    expect(
      play('Nanogene Conversion', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 5 }), 'Protean Thaumaturge', 'Scenario Bear'],
            hand: ['Scenario Shrine', 'Nanogene Conversion'],
          },
          P2: { battlefield: ['Scenario Angel'] },
        },
        continue: nextTurn,
        script: [
          p1('/^Cast Scenario Shrine/'),
          p1('Targets for Protean Thaumaturge', ['Scenario Angel']),
          p1('Yes'),
          p1('/^Cast Nanogene Conversion/', ['Scenario Bear']),
          p1('Declare attackers', ['P2', 'P2']),
          p2('Declare blockers', ['__no_block__']),
          p2('Declare attackers', ['__no_attack__']),
        ],
        expect: [
          life('P2', 36),
          stats('Scenario Angel', 4, 4),
          stats('Scenario Angel', 4, 4, 'P2'),
          stats('Scenario Bear', 2, 2),
        ],
      }),
    ).toEqual([]);
  });

  it('Mirrorform changes your nonland permanents for good', () => {
    expect(
      play('Mirrorform', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 6 }), 'Scenario Bear', 'Scenario Relic'],
            hand: ['Mirrorform'],
          },
          P2: { battlefield: ['Scenario Golem', 'Scenario Ogre'] },
        },
        continue: nextTurn,
        script: [
          p1('/^Cast Mirrorform/', ['Scenario Golem']),
          p1('Declare attackers', ['P2', 'P2']),
          p2('Declare blockers', ['__no_block__', '__no_block__']),
          p2('Declare attackers', ['__no_attack__', '__no_attack__']),
        ],
        expect: [
          life('P2', 34),
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Scenario Golem', 'Island'],
              lacks: ['Scenario Bear', 'Scenario Relic'],
            },
          },
          stats('Scenario Ogre', 5, 5, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Mirrorform makes a temporary copy a lasting copy of itself', () => {
    expect(
      play('Mirrorform', {
        seats: {
          P1: {
            battlefield: [...lands({ Island: 9 }), 'Mirage Mirror'],
            hand: ['Mirrorform', 'Scenario Shrine'],
          },
          P2: { battlefield: ['Scenario Golem'] },
        },
        continue: { throughPrecombatMains: 1 },
        script: [
          p1('/^Mirage Mirror: /', ['Scenario Golem']),
          // A sorcery-speed cast, so the copy has resolved by the time Mirrorform responds.
          p1('/^Cast Scenario Shrine/'),
          p1('/^Cast Mirrorform/', ['P1:Scenario Golem']),
        ],
        expect: [
          stats('Scenario Golem', 3, 3, 'P1'),
          { zone: { player: 'P1', zone: 'battlefield', lacks: ['Mirage Mirror'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('Loki, Lord of Misrule copies the chosen creature without its legendary supertype', () => {
    expect(
      play('Loki, Lord of Misrule', {
        seats: {
          P1: {
            battlefield: [
              'Island',
              'Scenario Banner',
              'Loki, Lord of Misrule',
              'Scenario Chief',
              'Scenario Bear',
            ],
          },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p1('/^Loki, Lord of Misrule: /', ['Scenario Chief'])],
        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Scenario Chief'],
              lacks: ['Loki, Lord of Misrule', 'Scenario Bear'],
            },
          },
          { zone: { player: 'P1', zone: 'graveyard', lacks: ['Scenario Chief'] } },
          stats('Scenario Bear', 2, 2, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Gigantoplasm has the X ability only as a copy', () => {
    expect(
      play('Gigantoplasm', {
        seats: {
          P1: { battlefield: lands({ Island: 11 }), hand: ['Gigantoplasm'] },
          P2: { battlefield: ['Scenario Angel'] },
        },
        script: [
          p1('/^Cast Gigantoplasm/'),
          p1('Copy Scenario Angel'),
          p1('/^Scenario Angel: .*X=7/'),
        ],
        expect: [
          stats('Scenario Angel', 7, 7),
          keywords('Scenario Angel', ['flying']),
          stats('Scenario Angel', 4, 4, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Pirated Copy draws for the original too, not for other creatures', () => {
    expect(
      play('Pirated Copy', {
        seats: {
          P1: {
            battlefield: [
              ...lands({ Island: 5 }),
              'Scenario Banner',
              'Scenario Ogre',
              'Scenario Bear',
            ],
            hand: ['Pirated Copy'],
            libraryTop: ['Scenario Relic', 'Scenario Crown', 'Scenario Altar'],
          },
        },
        continue: attack,
        script: [
          p1('/^Cast Pirated Copy/'),
          p1('Copy Scenario Ogre'),
          p1('Declare attackers', ['P2', 'P2', 'P2']),
          p1('/^Scenario Ogre: Whenever this creature or another/'),
        ],
        expect: [
          life('P2', 28),
          {
            zone: {
              player: 'P1',
              zone: 'hand',
              has: ['Scenario Relic', 'Scenario Crown'],
              lacks: ['Scenario Altar'],
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('Sunfrill Imitator keeps its own name and copies only a Dinosaur you control', () => {
    expect(
      play('Sunfrill Imitator', {
        seats: {
          P1: { battlefield: ['Sunfrill Imitator', 'Scenario Raptor', 'Scenario Bear'] },
        },
        continue: attack,
        script: [p1('Declare attackers', ['P2', '__no_attack__', '__no_attack__']), p1('Yes')],
        expect: [
          life('P2', 34),
          stats('Sunfrill Imitator', 6, 6),
          keywords('Sunfrill Imitator', ['trample']),
        ],
      }),
    ).toEqual([]);
  });

  it('Mirage Mirror still copies until end of turn', () => {
    expect(
      play('Mirage Mirror', {
        seats: {
          P1: { battlefield: [...lands({ Island: 2 }), 'Mirage Mirror'] },
          P2: { battlefield: ['Scenario Angel'] },
        },
        script: [p1('/^Mirage Mirror: /', ['Scenario Angel'])],
        expect: [stats('Scenario Angel', 4, 4)],
      }),
    ).toEqual([]);
  });
});
