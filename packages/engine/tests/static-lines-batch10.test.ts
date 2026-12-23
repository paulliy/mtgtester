/**
 * Draw replacements (CR 614.5, 614.6, 616.1), attacker limits and counted attack taxes (CR 508.1),
 * "the first creature spell you cast each turn", life totals exchanged with toughness (CR 701.12),
 * mana that shelters or hastens the spell it pays for (CR 106.6), and land-for-land removal.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch10-oracle.json', import.meta.url), 'utf8'),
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
  ...(manaCost === '' ? {} : { manaCost }),
  oracleText,
  ...(pt === undefined ? {} : { power: pt[0], toughness: pt[1] }),
});
const support = [
  card('Scenario Bear', 'Creature — Bear', '{G}', '', ['2', '2']),
  card('Scenario Cub', 'Creature — Bear', '{1}{G}', '', ['1', '1']),
  card('Scenario Ogre', 'Creature — Ogre', '{G}', '', ['3', '3']),
  card('Scenario Giant', 'Creature — Giant', '{4}{G}', '', ['5', '5']),
  card('Scenario Zealot', 'Creature — Human', '{G}', 'This creature attacks each combat if able.', [
    '2',
    '2',
  ]),
  card('Scenario Healer', 'Creature — Elf', '{G}', '{T}: You gain 3 life.', ['1', '1']),
  card('Scenario Shrine', 'Enchantment', '{W}'),
  card('Scenario Peek', 'Sorcery', '{U}', 'Draw a card.'),
  card('Scenario Study', 'Sorcery', '{U}', 'Draw three cards.'),
  card('Scenario Swell', 'Sorcery', '{G}', 'Target creature gets +2/+2 until end of turn.'),
  card('Scenario Ambusher', 'Creature — Elf', '{1}', 'Flash', ['1', '1']),
  card(
    'Scenario Troll',
    'Creature — Troll',
    '{G}',
    'Dredge 3 (If you would draw a card, you may mill three cards instead. If you do, return this card from your graveyard to your hand.)',
    ['1', '1'],
  ),
  card('Scenario Hush', 'Enchantment', '{G}', 'Flash\nCreatures lose all abilities.'),
  card('Scenario Taunt', 'Instant', '{R}', "Goad all creatures you don't control."),
  card('Scenario Flood', 'Sorcery', '{U}', 'Target player mills ten cards.'),
  card('Scenario Pact', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Denial', 'Instant', '{U}', 'Counter target spell.'),
  card('Scenario Mill', 'Land', '', '{T}: Add {C}.'),
];

/** pin-store refuses this one (two Oracle objects), so it plays as a support card. */
const insight = pinned("Teferi's Ageless Insight");
support.push(card('Scenario Insight', insight.typeLine, insight.manaCost!, insight.oracleText));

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
    'static-lines-batch10.test.ts',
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
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const zone = (name: string, rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: name, ...rule },
});
const life = (player: string, equals: number) => ({ life: { player, equals } });
const combat = { continue: { throughCombat: true, toPostcombatMain: true } };
const reads = (oracleText: string, typeLine: string): boolean =>
  interpretCard({ ...pinned('Crawlspace'), oracleId: 'probe', typeLine, oracleText }).modeled;
/** Seven different cards on top, so a hand names exactly how many were drawn. */
const deck = ['Swamp', 'Mountain', 'Plains', 'Scenario Bear', 'Scenario Cub', 'Scenario Ogre'];

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const draw = (instead: string) => `If you would draw a card, ${instead}.`;
    expect(reads(draw('draw two cards instead'), 'Enchantment')).toBe(true);
    expect(reads(draw('draw two lucky cards instead'), 'Enchantment')).toBe(false);
    expect(reads('No more than two creatures can attack you each combat.', 'Artifact')).toBe(true);
    expect(reads('No more than two Goblins can attack you each combat.', 'Artifact')).toBe(false);
    const first = (what: string) => `The first creature spell you cast each turn ${what}.`;
    expect(reads(first('costs {2} less to cast'), 'Enchantment')).toBe(true);
    expect(reads(first('costs {2} less to copy'), 'Enchantment')).toBe(false);
    const mana = (rider: string) =>
      `{T}: Add {C}. If that mana is spent on a creature spell, ${rider}.`;
    expect(reads(mana('it gains haste'), 'Land')).toBe(true);
    expect(reads(mana('it gains luck'), 'Land')).toBe(false);
    const trade = (whose: string) =>
      `{T}: Exchange ${whose} life total with this creature's toughness.`;
    expect(reads(trade('your'), 'Creature')).toBe(true);
    expect(reads(trade("each player's"), 'Creature')).toBe(false);
  });
});

describe('draw replacements', () => {
  const drawn = (count: number) =>
    zone('hand', { has: deck.slice(0, count), lacks: deck.slice(count) });

  it('Thought Reflection doubles every card of a larger draw', () => {
    expect(
      play('Thought Reflection', {
        seats: {
          P1: {
            battlefield: ['Thought Reflection', 'Island'],
            hand: ['Scenario Study'],
            libraryTop: deck,
          },
        },
        script: [p1('/^Cast Scenario Study/')],
        expect: [drawn(6)],
      }),
    ).toEqual([]);
  });

  it('a second doubler makes four cards, each applying once', () => {
    expect(
      play('Thought Reflection', {
        seats: {
          P1: {
            battlefield: ['Thought Reflection', 'Scenario Insight', 'Island'],
            hand: ['Scenario Peek'],
            libraryTop: deck,
          },
        },
        script: [p1('/^Cast Scenario Peek/'), p1('/^Apply Thought Reflection/')],
        expect: [drawn(4)],
      }),
    ).toEqual([]);
  });

  it("Teferi's Ageless Insight spares the first card of your draw step", () => {
    const turn = (battlefield: string[]) =>
      play('Thought Reflection', {
        turn: { player: 'P4' },
        continue: { throughPrecombatMains: 1 },
        seats: { P1: { battlefield, libraryTop: deck } },
        script: [],
        expect: [drawn(battlefield.includes('Thought Reflection') ? 2 : 1)],
      });
    expect(turn(['Scenario Insight'])).toEqual([]);
    expect(turn(['Thought Reflection'])).toEqual([]);
  });

  it('Notion Thief then doubles for its controller through Thought Reflection', () => {
    expect(
      play('Notion Thief', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Notion Thief', 'Thought Reflection'], libraryTop: deck },
          P2: {
            battlefield: ['Island'],
            hand: ['Scenario Peek'],
            libraryTop: ['Scenario Giant'],
          },
        },
        script: [p2('/^Cast Scenario Peek/')],
        expect: [drawn(2), zone('hand', { lacks: ['Scenario Giant'] }, 'P2')],
      }),
    ).toEqual([]);
  });

  it('Notion Thief: the player who would draw may dredge first (CR 616.1)', () => {
    const drawOrDredge = (choice: RegExp, expected: unknown[]) =>
      play('Notion Thief', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Notion Thief'], libraryTop: deck },
          P2: {
            battlefield: ['Island'],
            hand: ['Scenario Peek'],
            graveyard: ['Scenario Troll'],
            libraryTop: deck,
          },
        },
        script: [p2('/^Cast Scenario Peek/'), p2(String(choice))],
        expect: expected,
      });
    expect(
      drawOrDredge(/^Dredge 3/, [
        zone('hand', { has: ['Scenario Troll'] }, 'P2'),
        zone('graveyard', { has: deck.slice(0, 3) }, 'P2'),
        drawn(0),
      ]),
    ).toEqual([]);
    expect(
      drawOrDredge(/^Draw a card/, [
        zone('graveyard', { has: ['Scenario Troll'] }, 'P2'),
        zone('hand', { lacks: deck }, 'P2'),
        drawn(1),
      ]),
    ).toEqual([]);
  });

  it('Thought Reflection: dredging replaces the draw before it is doubled (CR 616.1)', () => {
    expect(
      play('Thought Reflection', {
        seats: {
          P1: {
            battlefield: ['Thought Reflection', 'Island'],
            hand: ['Scenario Peek'],
            graveyard: ['Scenario Troll'],
            libraryTop: deck,
          },
        },
        script: [p1('/^Cast Scenario Peek/'), p1('/^Dredge 3/')],
        expect: [
          zone('hand', { has: ['Scenario Troll'], lacks: deck }),
          zone('graveyard', { has: deck.slice(0, 3), lacks: deck.slice(3) }),
        ],
      }),
    ).toEqual([]);
  });

  it('two Notion Thieves: a draw sent back to its player still counts as drawn', () => {
    // Cut a Deal: P2 and P3 each lose their draw to the other's thief and get it straight back, so
    // P1 draws for both. Those two draws and P4's all pass from P2's thief to P3's.
    const thief = { battlefield: ['Notion Thief'], libraryTop: deck };
    expect(
      play('Notion Thief', {
        seats: {
          P1: { battlefield: n('Plains', 3), hand: ['Cut a Deal'] },
          P2: thief,
          P3: thief,
        },
        script: [
          p1('/^Cast Cut a Deal/'),
          ...['P4', 'P1', 'P1'].map((player) => step(player)('/Notion Thief/')),
        ],
        expect: [
          zone('hand', { has: deck.slice(0, 1), lacks: deck.slice(1) }, 'P2'),
          zone('hand', { has: deck.slice(0, 4), lacks: deck.slice(4) }, 'P3'),
        ],
      }),
    ).toEqual([]);
  });

  it('Out of the Tombs may replace the draw before Notion Thief does (CR 616.1)', () => {
    const run = (pick: string, expected: unknown[]) =>
      play('Notion Thief', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Notion Thief', 'Forest'], libraryTop: deck },
          P2: {
            battlefield: ['Out of the Tombs', ...n('Island', 4)],
            hand: ['Scenario Flood', 'Scenario Flood', 'Scenario Flood', 'Scenario Peek'],
            graveyard: ['Scenario Bear'],
          },
        },
        script: [
          ...n('flood', 3).map(() => p2('/^Cast Scenario Flood/', ['P2'])),
          p2('/^Cast Scenario Peek/'),
          p2(pick),
        ],
        expect: expected,
      });
    expect(
      run('/Out of the Tombs/', [zone('battlefield', { has: ['Scenario Bear'] }, 'P2'), drawn(0)]),
    ).toEqual([]);
    expect(
      run('/Notion Thief/', [zone('graveyard', { has: ['Scenario Bear'] }, 'P2'), drawn(1)]),
    ).toEqual([]);
  });

  it('Laboratory Maniac does nothing for an opponent with an empty library', () => {
    expect(
      play('Laboratory Maniac', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Laboratory Maniac'] },
          P2: {
            battlefield: n('Island', 4),
            hand: [...n('Scenario Flood', 3), 'Scenario Peek'],
          },
        },
        script: [
          ...n('flood', 3).map(() => p2('/^Cast Scenario Flood/', ['P2'])),
          p2('/^Cast Scenario Peek/'),
        ],
        expect: [{ event: { type: 'playerEliminated', payload: 'P2' } }],
      }),
    ).toEqual([]);
  });
});

describe('attack limits and taxes', () => {
  const attackCrawlspace = (creatures: string[], targets: string[][], expected: unknown[]) =>
    play('Crawlspace', {
      ...combat,
      seats: { P1: { battlefield: creatures }, P2: { battlefield: ['Crawlspace'] } },
      script: targets.map((choice) => p1('Declare attackers', choice)),
      expect: expected,
    });

  it('Crawlspace: a declaration that stays illegal is repaired, keeping the strongest', () => {
    const three = ['P2', 'P2', 'P2'];
    expect(
      attackCrawlspace(
        ['Scenario Cub', 'Scenario Bear', 'Scenario Ogre'],
        [three, three],
        [life('P2', 35), { tapped: { card: 'Scenario Cub', equals: false } }],
      ),
    ).toEqual([]);
  });

  it('Crawlspace: a creature that must attack may stay home only when there is no room', () => {
    const zealots = n('Scenario Zealot', 3);
    // Every opponent but P2 is open, so all three have to attack somebody.
    expect(
      attackCrawlspace(
        zealots,
        [
          ['P2', 'P2', '__no_attack__'],
          ['P2', 'P2', 'P3'],
        ],
        [life('P2', 36), life('P3', 38)],
      ),
    ).toEqual([]);
  });

  it('Crawlspace: a creature that must attack takes the place of one that need not', () => {
    const six = [...n('Scenario Bear', 6), 'Scenario Zealot'];
    const full = ['P2', 'P2', 'P3', 'P3', 'P4', 'P4'];
    const attack = (second: string[]) =>
      play('Crawlspace', {
        ...combat,
        seats: {
          P1: { battlefield: six },
          ...Object.fromEntries(
            ['P2', 'P3', 'P4'].map((p) => [p, { battlefield: ['Crawlspace'] }]),
          ),
        },
        script: [[...full, '__no_attack__'], second].map((c) => p1('Declare attackers', c)),
        expect: [
          { tapped: { card: 'Scenario Zealot', equals: true } },
          ...['P2', 'P3', 'P4'].map((p) => life(p, 36)),
        ],
      });
    expect(attack(['__no_attack__', ...full.slice(1), 'P2'])).toEqual([]);
    // Declared the same way again, the engine makes the swap itself.
    expect(attack([...full, '__no_attack__'])).toEqual([]);
  });

  it('Crawlspace: with every better place taken, a goaded creature attacks its goader', () => {
    const four = ['P2', 'P2', 'P4', 'P4'];
    const attack = (fifth: string, second: string[]) =>
      play('Crawlspace', {
        ...combat,
        seats: {
          P1: { battlefield: n('Scenario Bear', 5) },
          P2: { battlefield: ['Crawlspace'] },
          P3: { battlefield: ['Mountain'], hand: ['Scenario Taunt'] },
          P4: { battlefield: ['Crawlspace'] },
        },
        script: [
          step('P3')('/^Cast Scenario Taunt/'),
          p1('Declare attackers', [...four, fifth]),
          ...(second.length === 0 ? [] : [p1('Declare attackers', second)]),
        ],
        expect: [life('P2', 36), life('P3', 38), life('P4', 36)],
      });
    // Attacking P3 obeys "attacks if able" though not "a player other than P3" (CR 701.15b).
    expect(attack('P3', [])).toEqual([]);
    expect(attack('__no_attack__', [...four, 'P3'])).toEqual([]);
    expect(attack('__no_attack__', [...four, '__no_attack__'])).toEqual([]);
    // Room at a better target has to be used.
    expect(
      play('Crawlspace', {
        ...combat,
        seats: {
          P1: { battlefield: n('Scenario Bear', 3) },
          P2: { battlefield: ['Crawlspace'] },
          P3: { battlefield: ['Mountain'], hand: ['Scenario Taunt'] },
        },
        script: [
          step('P3')('/^Cast Scenario Taunt/'),
          p1('Declare attackers', ['P2', 'P2', 'P3']),
          p1('Declare attackers', ['P2', 'P2', 'P4']),
        ],
        expect: [life('P2', 36), life('P3', 40), life('P4', 38)],
      }),
    ).toEqual([]);
  });

  it('Sphere of Safety counts enchantments as attackers are declared', () => {
    const attack = (lands: number) =>
      play('Sphere of Safety', {
        ...combat,
        seats: {
          P1: { battlefield: ['Scenario Bear', ...n('Forest', lands)] },
          P2: { battlefield: ['Sphere of Safety', 'Scenario Shrine', 'Scenario Shrine'] },
        },
        script: [p1('Declare attackers', ['P2'])],
        expect: [life('P2', 38)],
      });
    expect(attack(3)).toEqual([]);
    expect(() => attack(2)).toThrow();
  });

  it('Collective Restraint counts basic land types', () => {
    const attack = (lands: number) =>
      play('Collective Restraint', {
        ...combat,
        seats: {
          P1: { battlefield: ['Scenario Bear', ...n('Forest', lands)] },
          P2: { battlefield: ['Collective Restraint', 'Island', 'Island', 'Swamp'] },
        },
        script: [p1('Declare attackers', ['P2'])],
        expect: [life('P2', 38)],
      });
    expect(attack(2)).toEqual([]);
    expect(() => attack(1)).toThrow();
  });
});

describe('the first creature spell each turn', () => {
  const cast = (source: string, lands: number, hand: string[], player = 'P1') =>
    play(source, {
      turn: { player },
      seats: { P1: { battlefield: [source, ...n('Forest', lands)], hand } },
      script: hand.map((name) => p1(`/^Cast ${name}/`)),
      expect: [zone('battlefield', { has: hand })],
    });

  it('Radagast of Rhosgobel: a second creature has neither the discount nor flash', () => {
    expect(cast('Radagast of Rhosgobel', 6, ['Scenario Bear', 'Scenario Giant'])).toEqual([]);
    expect(() => cast('Radagast of Rhosgobel', 5, ['Scenario Bear', 'Scenario Giant'])).toThrow();
    expect(cast('Radagast of Rhosgobel', 1, ['Scenario Bear'], 'P2')).toEqual([]);
    expect(() =>
      cast('Radagast of Rhosgobel', 2, ['Scenario Bear', 'Scenario Ogre'], 'P2'),
    ).toThrow();
  });

  it('Shadow in the Warp: a discount without flash', () => {
    expect(cast('Shadow in the Warp', 3, ['Scenario Giant'])).toEqual([]);
    expect(() => cast('Shadow in the Warp', 2, ['Scenario Giant'])).toThrow();
    expect(() => cast('Shadow in the Warp', 5, ['Scenario Giant'], 'P2')).toThrow();
  });

  it('Shadow in the Warp: only the first noncreature spell of an opponent costs them 2 life', () => {
    expect(
      play('Shadow in the Warp', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Shadow in the Warp'] },
          P2: {
            battlefield: ['Forest', 'Island', 'Island'],
            hand: ['Scenario Bear', 'Scenario Peek', 'Scenario Study'],
          },
        },
        script: [
          p2('/^Cast Scenario Bear/'),
          p2('/^Cast Scenario Peek/'),
          p2('/^Cast Scenario Study/'),
        ],
        expect: [life('P2', 38)],
      }),
    ).toEqual([]);
  });
});

describe('life totals and toughness', () => {
  it('Tree of Redemption exchanges with its own controller, and a later bonus adds on', () => {
    expect(
      play('Tree of Redemption', {
        seats: {
          P1: {
            life: 5,
            battlefield: ['Tree of Redemption', 'Forest'],
            hand: ['Scenario Swell'],
          },
        },
        script: [
          p1('/^Tree of Redemption: /'),
          p1('/^Cast Scenario Swell/', ['Tree of Redemption']),
        ],
        expect: [life('P1', 13), { stats: { card: 'Tree of Redemption', power: 2, toughness: 7 } }],
      }),
    ).toEqual([]);
  });

  it('Tree of Perdition: counters are part of the toughness and still apply after', () => {
    expect(
      play('Tree of Perdition', {
        seats: {
          P1: { battlefield: [{ card: 'Tree of Perdition', counters: { '+1/+1': 2 } }] },
          P2: { life: 20 },
        },
        script: [p1('/^Tree of Perdition: /', ['P2'])],
        expect: [life('P2', 15), { stats: { card: 'Tree of Perdition', power: 2, toughness: 22 } }],
      }),
    ).toEqual([]);
  });
});

describe('land abilities', () => {
  it('Hall of the Bandit Lord hastens the spell it paid for, not an older one on the stack', () => {
    expect(
      play('Hall of the Bandit Lord', {
        seats: {
          P1: {
            battlefield: ['Hall of the Bandit Lord', 'Forest'],
            hand: ['Scenario Bear', 'Scenario Ambusher'],
          },
        },
        script: [p1('/^Cast Scenario Bear/'), p1('/^Cast Scenario Ambusher/')],
        expect: [
          life('P1', 37),
          { keywords: { card: 'Scenario Ambusher', player: 'P1', has: ['haste'] } },
          { keywords: { card: 'Scenario Bear', player: 'P1', lacks: ['haste'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('Hall of the Bandit Lord: haste starts as the mana is spent (CR 613.7)', () => {
    const run = (first: string, second: string, rule: Record<string, unknown>) =>
      play('Hall of the Bandit Lord', {
        seats: {
          P1: {
            battlefield: ['Hall of the Bandit Lord', 'Forest'],
            hand: ['Scenario Ambusher', 'Scenario Hush'],
          },
        },
        script: [p1(`/^Cast ${first}/`), p1(`/^Cast ${second}/`)],
        expect: [life('P1', 37), { keywords: { card: 'Scenario Ambusher', ...rule } }],
      });
    // Scenario Hush resolves while the creature spell waits, so its ability loss is newer.
    expect(run('Scenario Ambusher', 'Scenario Hush', { lacks: ['haste'] })).toEqual([]);
  });

  it("Thousand-Year Elixir does nothing for an opponent's creatures", () => {
    const heal = (owner: string) =>
      play('Thousand-Year Elixir', {
        turn: { player: 'P2' },
        seats: {
          [owner]: { battlefield: ['Thousand-Year Elixir'] },
          ...(owner === 'P2'
            ? {
                P2: {
                  battlefield: ['Thousand-Year Elixir', 'Forest'],
                  hand: ['Scenario Healer'],
                },
              }
            : { P2: { battlefield: ['Forest'], hand: ['Scenario Healer'] } }),
        },
        script: [p2('/^Cast Scenario Healer/'), p2('/^Scenario Healer: /')],
        expect: [life('P2', 43)],
      });
    expect(heal('P2')).toEqual([]);
    expect(() => heal('P1')).toThrow();
  });

  const strike = (source: string, script: unknown[], expected: unknown[], target = 'Mill') =>
    play(source, {
      seats: {
        P1: { battlefield: [source, 'Island', 'Island'] },
        P2: { battlefield: ['Forest', 'Scenario Mill'] },
      },
      script: [p1(`/^${source}: /`, [target === 'Mill' ? 'Scenario Mill' : target]), ...script],
      expect: expected,
    });

  it('Volatile Fault leaves you a Treasure and lets that player search', () => {
    expect(
      strike(
        'Volatile Fault',
        [p2('/Swamp/')],
        [
          zone('battlefield', { has: ['Swamp'], lacks: ['Scenario Mill'] }, 'P2'),
          zone('battlefield', { has: ['Treasure'], lacks: ['Volatile Fault'] }),
        ],
      ),
    ).toEqual([]);
  });

  it('Demolition Field: a basic land is no target, and your own search is optional', () => {
    expect(
      strike(
        'Demolition Field',
        [p2('/Swamp/'), p1("/^Don't search/")],
        [zone('battlefield', { lacks: ['Plains', 'Swamp', 'Demolition Field'] })],
      ),
    ).toEqual([]);
    expect(() => strike('Demolition Field', [], [], 'Forest')).toThrow();
  });
});
