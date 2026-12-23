/**
 * Statics that discount abilities or give your spells a way to be cast better, and combat statics:
 * - "Activated abilities of creatures you control cost {2} less" with a one mana floor (Training
 *   Grounds, Heartstone, Power Artifact, Agatha) and "Cycling abilities you activate" (Fluctuator).
 * - "Sliver spells you cast have cascade" and its hand, exile, first-spell, commander and mana
 *   value forms (CR 702.85): each instance triggers separately.
 * - "Artifact spells you cast have convoke" / "nonartifact … improvise".
 * - "Each opponent's maximum hand size is reduced by N" (CR 402.2).
 * - "Assigns combat damage equal to its toughness rather than its power" (CR 510.1a).
 * - "All creatures able to block it do so" (Lure, CR 509.1c).
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/discounts-and-grants-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Cub', 'Creature — Bear', '{G}', '', ['1', '1']),
  card('Scenario Wall', 'Creature — Plant', '{G}', '', ['1', '4']),
  card('Scenario Drake', 'Creature — Drake', '{1}{U}', 'Flying', ['2', '2']),
  card('Scenario Ogre', 'Creature — Ogre', '{2}{R}', '', ['5', '2']),
  card('Scenario Brute', 'Creature — Ogre', '{2}{R}', 'Menace', ['3', '3']),
  card('Scenario Sliver', 'Creature — Sliver', '{2}', '', ['2', '2']),
  card('Scenario Sliverling', 'Creature — Sliver', '{1}', '', ['1', '1']),
  card('Scenario Titan', 'Creature — Eldrazi', '{7}', '', ['7', '7']),
  card('Scenario Trainee', 'Creature — Human', '{W}', '{3}, {T}: You gain 2 life.', ['1', '1']),
  card('Scenario Adept', 'Creature — Human', '{W}', '{G}{W}, {T}: You gain 2 life.', ['1', '1']),
  card('Scenario Font', 'Artifact', '{1}', '{3}, {T}: You gain 2 life.'),
  card('Scenario Cube', 'Artifact', '{1}', '{3}, {T}: Add {C}{C}{C}{C}{C}.'),
  card('Scenario Cycler', 'Creature — Bear', '{4}{G}', 'Cycling {2}', ['3', '3']),
  card(
    'Scenario Channeler',
    'Creature — Bear',
    '{4}{G}',
    'Channel — {2}, Discard this card: You gain 2 life.',
    ['3', '3'],
  ),
  card('Scenario Relic', 'Artifact', '{2}'),
  card('Scenario Lurker', 'Creature — Beast', '{4}{G}', 'Morph {2}{G}', ['4', '4']),
  card('Scenario Relic Golem', 'Artifact Creature — Golem', '{5}', '', ['3', '3']),
  card('Scenario Chief', 'Legendary Creature — Bear', '{2}{G}', '', ['3', '3']),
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
    'discounts-and-grants.test.ts',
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
const life = (player: string, equals: number) => ({ life: { player, equals } });
const attack = { throughCombat: true, toPostcombatMain: true };
const combat = (P1: unknown[], P2: unknown[], script: unknown[], expect: unknown[], more = {}) => ({
  continue: attack,
  seats: { P1: { battlefield: P1, ...more }, P2: { battlefield: P2 } },
  script,
  expect,
});

const n = (name: string, count: number) => Array(count).fill(name) as string[];
const onBoard = (has: string[], lacks: string[] = []) => ({
  zone: { player: 'P1', zone: 'battlefield', has, lacks },
});

const REFUSED = ['Rain of Riches', 'Dwarven Mauler'];
const MODELED = fixture.cards
  .map(({ card: pin }) => pin.name)
  .filter((name) => !REFUSED.includes(name));

describe('discounts and granted spell keywords', () => {
  it.each(MODELED)('%s parses with no unread line', (name) => {
    expect(interpretCard(pinned(name)).unmodeledReasons).toEqual([]);
  });

  it.each(REFUSED)('%s keeps its unread line explicit', (name) => {
    expect(interpretCard(pinned(name)).unmodeledReasons).not.toEqual([]);
  });

  it('discount-floor-one-mana — Training Grounds twice: {3} never drops below one mana', () => {
    const activate = (lands: string[]) => () =>
      play('Training Grounds', {
        seats: {
          P1: {
            battlefield: ['Training Grounds', 'Training Grounds', 'Scenario Trainee', ...lands],
          },
        },
        script: [p1('/^Scenario Trainee: /')],
        expect: [life('P1', 42)],
      });
    expect(activate(['Forest'])()).toEqual([]);
    expect(activate([])).toThrow(/unused step/);
  });

  it('discount-generic-only — Training Grounds: colored mana in a cost is not reduced', () => {
    expect(() =>
      play('Training Grounds', {
        seats: { P1: { battlefield: ['Training Grounds', 'Scenario Adept', 'Forest'] } },
        script: [p1('/^Scenario Adept: /')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it("heartstone-discounts-everyone — Heartstone: an opponent's Heartstone discounts your creature, their Training Grounds does not", () => {
    const withTheirs = (name: string, lands: number) => () =>
      play(name, {
        seats: {
          P1: { battlefield: ['Scenario Trainee', ...n('Forest', lands)] },
          P2: { battlefield: [name] },
        },
        script: [p1('/^Scenario Trainee: /')],
        expect: [life('P1', 42)],
      });
    expect(withTheirs('Heartstone', 2)()).toEqual([]);
    expect(withTheirs('Training Grounds', 2)).toThrow(/unused step/);
  });

  it('power-artifact-enchanted-only — Power Artifact: only the enchanted artifact is discounted, mana abilities included', () => {
    const enchanted = {
      card: 'Power Artifact',
      attachedTo: { player: 'P1', card: 'Scenario Font' },
    };
    expect(
      play('Power Artifact', {
        seats: { P1: { battlefield: ['Scenario Font', enchanted, 'Forest'] } },
        script: [p1('/^Scenario Font: /')],
        expect: [life('P1', 42)],
      }),
    ).toEqual([]);
    expect(() =>
      play('Power Artifact', {
        seats: { P1: { battlefield: ['Scenario Font', 'Scenario Trainee', enchanted, 'Forest'] } },
        script: [p1('/^Scenario Trainee: /')],
        expect: [],
      }),
    ).toThrow(/unused step/);
    const cube = (aura: boolean) => () =>
      play('Power Artifact', {
        seats: {
          P1: {
            battlefield: [
              'Scenario Cube',
              ...(aura
                ? [{ card: 'Power Artifact', attachedTo: { player: 'P1', card: 'Scenario Cube' } }]
                : []),
              'Forest',
            ],
            hand: ['Scenario Relic Golem'],
          },
        },
        script: [p1('/^Cast Scenario Relic Golem/')],
        expect: [onBoard(['Scenario Relic Golem'])],
      });
    expect(cube(true)()).toEqual([]);
    expect(cube(false)).toThrow(/unused step/);
  });

  it("agatha-reads-her-power — Agatha of the Vile Cauldron: the discount is Agatha's power", () => {
    expect(
      play('Agatha of the Vile Cauldron', {
        seats: {
          P1: {
            battlefield: [
              { card: 'Agatha of the Vile Cauldron', counters: { '+1/+1': 1 } },
              'Scenario Trainee',
              'Forest',
            ],
          },
        },
        script: [p1('/^Scenario Trainee: /')],
        expect: [life('P1', 42)],
      }),
    ).toEqual([]);
    expect(() =>
      play('Agatha of the Vile Cauldron', {
        seats: {
          P1: { battlefield: ['Agatha of the Vile Cauldron', 'Scenario Trainee', 'Forest'] },
        },
        script: [p1('/^Scenario Trainee: /')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('fluctuator-cycling-only — Fluctuator: cycling {2} is free, a channel ability is not', () => {
    expect(
      play('Fluctuator', {
        seats: {
          P1: {
            battlefield: ['Fluctuator'],
            hand: ['Scenario Cycler'],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [p1('/^Scenario Cycler: |[Cc]ycl/')],
        expect: [{ zone: { player: 'P1', zone: 'hand', has: ['Scenario Bear'] } }],
      }),
    ).toEqual([]);
    expect(() =>
      play('Fluctuator', {
        seats: { P1: { battlefield: ['Fluctuator'], hand: ['Scenario Channeler'] } },
        script: [p1('/Scenario Channeler/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('first-sliver-chains — The First Sliver: a Sliver cast by cascade cascades again', () => {
    expect(
      play('The First Sliver', {
        seats: {
          P1: {
            battlefield: ['The First Sliver', 'Island', 'Forest'],
            hand: ['Scenario Sliver'],
            libraryTop: ['Scenario Sliverling', 'Scenario Bear'],
          },
        },
        script: [
          p1('/^Cast Scenario Sliver \\(/'),
          p1('/^Cast Scenario Sliverling without paying/'),
        ],
        expect: [onBoard(['Scenario Sliver', 'Scenario Sliverling'], ['Scenario Bear'])],
      }),
    ).toEqual([]);
  });

  it("cascade-is-yours-only — The First Sliver: an opponent's Sliver spell does not cascade", () => {
    expect(
      play('The First Sliver', {
        seats: {
          P1: {
            battlefield: ['Island', 'Forest'],
            hand: ['Scenario Sliver'],
            libraryTop: ['Scenario Sliverling'],
          },
          P2: { battlefield: ['The First Sliver'] },
        },
        script: [p1('/^Cast Scenario Sliver/')],
        expect: [onBoard(['Scenario Sliver'], ['Scenario Sliverling'])],
      }),
    ).toEqual([]);
  });

  it('zhulodok-cascades-twice — Zhulodok, Void Gorger: a mana value 7 colorless spell cascades twice', () => {
    expect(
      play('Zhulodok, Void Gorger', {
        seats: {
          P1: {
            battlefield: ['Zhulodok, Void Gorger', ...n('Forest', 7)],
            hand: ['Scenario Titan'],
            libraryTop: ['Scenario Bear', 'Scenario Cub'],
          },
        },
        script: [
          p1('/^Cast Scenario Titan/'),
          p1('/Cascade/'),
          p1('/^Cast Scenario Bear without paying/'),
          p1('/^Cast Scenario Cub without paying/'),
        ],
        expect: [onBoard(['Scenario Titan', 'Scenario Bear', 'Scenario Cub'])],
      }),
    ).toEqual([]);
  });

  it('imoti-reads-mana-value — Imoti, Celebrant of Bounty: mana value 7 cascades, mana value 3 does not', () => {
    const imoti = (hand: string, lands: number, script: unknown[], expected: unknown[]) =>
      play('Imoti, Celebrant of Bounty', {
        seats: {
          P1: {
            battlefield: ['Imoti, Celebrant of Bounty', ...n('Mountain', lands)],
            hand: [hand],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [p1(`/^Cast ${hand}/`), ...script],
        expect: expected,
      });
    expect(
      imoti(
        'Scenario Titan',
        7,
        [p1('/^Cast Scenario Bear without paying/')],
        [onBoard(['Scenario Titan', 'Scenario Bear'])],
      ),
    ).toEqual([]);
    expect(imoti('Scenario Ogre', 3, [], [onBoard(['Scenario Ogre'], ['Scenario Bear'])])).toEqual(
      [],
    );
  });

  it('flamekin-commander-only — Flamekin Herald: a commander spell cascades, another spell does not', () => {
    const herald = (
      more: Record<string, unknown>,
      script: unknown[],
      has: string[],
      lacks: string[],
    ) =>
      play('Flamekin Herald', {
        ...more,
        script,
        expect: [onBoard(has, lacks)],
      });
    expect(
      herald(
        {
          commanders: { P1: ['Scenario Chief'] },
          seats: {
            P1: {
              battlefield: ['Flamekin Herald', ...n('Forest', 3)],
              libraryTop: ['Scenario Bear'],
            },
          },
        },
        [p1('/^Cast Scenario Chief/'), p1('/^Cast Scenario Bear without paying/')],
        ['Scenario Chief', 'Scenario Bear'],
        [],
      ),
    ).toEqual([]);
    expect(
      herald(
        {
          seats: {
            P1: {
              battlefield: ['Flamekin Herald', ...n('Forest', 3)],
              hand: ['Scenario Chief'],
              libraryTop: ['Scenario Bear'],
            },
          },
        },
        [p1('/^Cast Scenario Chief/')],
        ['Scenario Chief'],
        ['Scenario Bear'],
      ),
    ).toEqual([]);
  });

  it('wild-magic-hand-cast — Wild-Magic Sorcerer: a spell cast from hand does not cascade', () => {
    expect(
      play('Wild-Magic Sorcerer', {
        seats: {
          P1: {
            battlefield: ['Wild-Magic Sorcerer', ...n('Mountain', 3)],
            hand: ['Scenario Ogre'],
            libraryTop: ['Scenario Bear'],
          },
        },
        script: [p1('/^Cast Scenario Ogre/')],
        expect: [onBoard(['Scenario Ogre'], ['Scenario Bear'])],
      }),
    ).toEqual([]);
    expect(interpretCard(pinned('Wild-Magic Sorcerer')).ruleStatics).toEqual([
      { kind: 'spellsHaveCascade', firstEachTurn: true, castFrom: 'exile' },
    ]);
  });

  it('statuary-nonartifact-only — Inspiring Statuary: artifacts help cast a creature, not an artifact', () => {
    expect(
      play('Inspiring Statuary', {
        seats: {
          P1: {
            battlefield: ['Inspiring Statuary', 'Scenario Font', 'Mountain'],
            hand: ['Scenario Ogre'],
          },
        },
        script: [p1('/^Cast Scenario Ogre/')],
        expect: [onBoard(['Scenario Ogre']), { tapped: { card: 'Scenario Font', equals: true } }],
      }),
    ).toEqual([]);
    expect(() =>
      play('Inspiring Statuary', {
        seats: {
          P1: {
            battlefield: ['Inspiring Statuary', 'Scenario Font'],
            hand: ['Scenario Relic'],
          },
        },
        script: [p1('/^Cast Scenario Relic/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('statuary-face-down-spell — Inspiring Statuary: artifacts help cast a morph card face down', () => {
    expect(
      play('Inspiring Statuary', {
        seats: {
          P1: {
            battlefield: ['Inspiring Statuary', 'Scenario Font', 'Scenario Relic'],
            hand: ['Scenario Lurker'],
          },
        },
        script: [p1('/face down/')],
        expect: [
          { tapped: { card: 'Inspiring Statuary', equals: true } },
          { tapped: { card: 'Scenario Font', equals: true } },
          { tapped: { card: 'Scenario Relic', equals: true } },
          { zone: { player: 'P1', zone: 'hand', lacks: ['Scenario Lurker'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('nexus-face-down-spell — Maelstrom Nexus: a face-down first spell has cascade', () => {
    // Its mana value is 0, so cascade exiles the library, finds nothing, and puts it all back.
    expect(
      play('Maelstrom Nexus', {
        seats: {
          P1: {
            battlefield: ['Maelstrom Nexus', ...n('Mountain', 3)],
            hand: ['Scenario Lurker'],
            libraryTop: ['Scenario Relic'],
          },
        },
        script: [p1('/face down/')],
        expect: [
          { event: { type: 'triggerOnStack', payload: '/Cascade/', count: 1 } },
          { zone: { player: 'P1', zone: 'exile', lacks: ['Scenario Relic'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('jin-gitaxias-hand-size-zero — Jin-Gitaxias, Core Augur: an opponent discards the whole hand', () => {
    expect(
      play('Jin-Gitaxias, Core Augur', {
        turn: { player: 'P2' },
        continue: {
          throughNextTurn: true,
          throughCombat: true,
          toPostcombatMain: true,
          toEndStep: true,
        },
        seats: {
          P1: { battlefield: ['Jin-Gitaxias, Core Augur', 'Gnat Miser'] },
          P2: { hand: ['Scenario Bear', 'Scenario Ogre'] },
        },
        script: [p2('/^Discard Scenario Bear/')],
        expect: [
          {
            zone: { player: 'P2', zone: 'graveyard', has: ['Scenario Bear', 'Scenario Ogre'] },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('lumberknot-only-when-greater — Ancient Lumberknot: toughness counts only when it is greater', () => {
    const attackWith = (name: string, total: number) =>
      play(
        'Ancient Lumberknot',
        combat(
          ['Ancient Lumberknot', name],
          [],
          [p1('Declare attackers', ['__no_attack__', 'P2'])],
          [life('P2', total)],
        ),
      );
    expect(attackWith('Scenario Wall', 36)).toEqual([]);
    expect(attackWith('Scenario Ogre', 35)).toEqual([]);
  });

  it('gauntlets-pump-then-deal — Gauntlets of Light: the enchanted 1/4 deals 6', () => {
    expect(
      play(
        'Gauntlets of Light',
        combat(
          [
            'Scenario Wall',
            {
              card: 'Gauntlets of Light',
              attachedTo: { player: 'P1', card: 'Scenario Wall' },
            },
          ],
          [],
          [p1('Declare attackers', ['P2'])],
          [life('P2', 34)],
        ),
      ),
    ).toEqual([]);
  });

  it('lure-must-block-forced — Taunting Elf: a lone able creature has no other choice', () => {
    expect(
      play(
        'Taunting Elf',
        combat(
          ['Taunting Elf'],
          ['Scenario Bear'],
          [p1('Declare attackers', ['P2'])],
          [life('P2', 40), { zone: { player: 'P1', zone: 'graveyard', has: ['Taunting Elf'] } }],
        ),
      ),
    ).toEqual([]);
  });

  it('lure-with-menace-needs-two — Lure: one creature is not able to block a creature with menace', () => {
    const board = [
      'Scenario Brute',
      { card: 'Lure', attachedTo: { player: 'P1', card: 'Scenario Brute' } },
    ];
    expect(
      play(
        'Lure',
        combat(
          board,
          ['Scenario Bear'],
          [p1('Declare attackers', ['P2']), p2('Declare blockers', ['__no_block__'])],
          [life('P2', 37)],
        ),
      ),
    ).toEqual([]);
    expect(
      play(
        'Lure',
        combat(
          board,
          ['Scenario Wall', 'Scenario Bear'],
          [p1('Declare attackers', ['P2']), p1('/^All 3 damage to Scenario Wall/')],
          [life('P2', 40)],
        ),
      ),
    ).toEqual([]);
  });

  it('lure-counts-requirements — Lure: two on one attacker outweigh one on another', () => {
    const lure = (card: string) => ({ card: 'Lure', attachedTo: { player: 'P1', card } });
    const board = ['Scenario Bear', 'Scenario Ogre'];
    const block = (lures: ReturnType<typeof lure>[], blocks: string[]) =>
      play(
        'Lure',
        combat(
          [...board, ...lures],
          ['Scenario Wall'],
          [
            p1('Declare attackers', ['P2', 'P2']),
            ...(blocks.length > 0 ? [p2('Declare blockers', blocks)] : []),
          ],
          [life('P2', 35)],
        ),
      );
    // One requirement each: either block obeys as many as possible, so P2 is asked.
    expect(block([lure('Scenario Bear'), lure('Scenario Ogre')], ['Scenario Bear'])).toEqual([]);
    // Two against one: only the twice-enchanted Bear may be blocked, so there is no choice.
    expect(
      block([lure('Scenario Bear'), lure('Scenario Bear'), lure('Scenario Ogre')], []),
    ).toEqual([]);
  });

  it('lure-whole-declaration — Lure: the most requirements over the whole declaration decide', () => {
    const lure = (card: string) => ({ card: 'Lure', attachedTo: { player: 'P1', card } });
    const block = (lures: string[], blocks: string[][], total: number) =>
      play(
        'Lure',
        combat(
          [
            'Scenario Brute',
            'Scenario Bear',
            'Scenario Drake',
            ...lures.map((name) => lure(`Scenario ${name}`)),
          ],
          ['Scenario Wall', 'Scenario Drake'],
          [
            p1('Declare attackers', ['P2', 'P2', 'P2']),
            ...blocks.map((targets) => p2('Declare blockers', targets)),
            ...(total === 36 ? [p1('All 3 damage to Scenario Wall')] : []),
          ],
          [life('P2', total)],
        ),
      );
    // The Brute has menace. Both creatures blocking it obey four requirements; the Drake blocking
    // the attacking Drake would obey three and leave the Wall unable to block. So both must.
    const four = ['Brute', 'Brute', 'Drake', 'Drake', 'Drake'];
    expect(block(four, [], 36)).toEqual([]);
    // With a Lure on the Bear, splitting up obeys four as well, so P2 chooses which.
    const tied = [...four, 'Bear'];
    expect(block(tied, [['Scenario Bear', 'P1:Scenario Drake']], 37)).toEqual([]);
    expect(block(tied, [['Scenario Brute', 'Scenario Brute']], 36)).toEqual([]);
    // Half of each obeys only three: it is refused, asked again, then repaired. Both best
    // declarations keep one of its blocks, and the repair takes the one with both on the Brute.
    const half = ['Scenario Bear', 'Scenario Brute'];
    expect(block(tied, [half, half], 36)).toEqual([]);
  });
});
