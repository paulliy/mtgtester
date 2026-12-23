/**
 * What players can't do: cast from some zones, off their own turn, a second spell or card, or play
 * lands; the legend rule; echo (CR 702.30a); protection from a chosen quality (CR 702.16);
 * "enchanted player controls"; and types added to every permanent.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch12-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Construct', 'Artifact Creature — Construct', '{1}', '', ['1', '1']),
  card('Scenario Cub', 'Creature — Bear', '{G}', '', ['1', '1']),
  card('Scenario Knight', 'Creature — Human Knight', '{W}', '', ['2', '2']),
  card('Scenario Pact', 'Sorcery', '{1}', 'You gain 5 life.'),
  card('Scenario Salve', 'Instant', '{1}', 'You gain 3 life.'),
  card('Scenario Ember', 'Instant', '{R}', 'Scenario Ember deals 1 damage to target creature.'),
  card('Scenario Void', 'Instant', '{1}', 'Scenario Void deals 1 damage to target creature.'),
  card('Scenario Echoes', 'Sorcery', '{1}', 'You gain 5 life.\nFlashback {1}'),
  card('Scenario Study', 'Sorcery', '{1}', 'Draw three cards.'),
  card('Scenario Gift', 'Sorcery', '{1}', 'Each player draws two cards.'),
  card(
    'Scenario Troll',
    'Creature — Troll',
    '{G}',
    'Dredge 2 (If you would draw a card, you may mill two cards instead. If you do, return this card from your graveyard to your hand.)',
    ['1', '1'],
  ),
  card(
    'Scenario Relic',
    'Artifact',
    '{1}',
    '{1}, Exile this card from your graveyard: You gain 2 life.',
  ),
  card('Scenario Echoer', 'Creature — Elf', '{G}', 'Echo {1}', ['2', '2']),
  card('Scenario Theft', 'Sorcery', '{1}', 'Gain control of target creature.'),
  card('Scenario Rust', 'Sorcery', '{1}', 'Destroy all artifacts.'),
  card('Scenario Purge', 'Sorcery', '{1}', 'Destroy all enchantments.'),
  card('Scenario King', 'Legendary Creature — Human Noble', '{W}', '', ['3', '3']),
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
    'static-lines-batch12.test.ts',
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
const reads = (oracleText: string, typeLine: string, subtypes: string[] = []): boolean =>
  interpretCard({
    ...pinned('Aggressive Mining'),
    oracleId: 'probe',
    typeLine,
    subtypes,
    oracleText,
  }).modeled;

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const cast = (where: string) => `Your opponents can't cast spells from ${where}.`;
    expect(reads(cast('anywhere other than their hands'), 'Enchantment')).toBe(true);
    expect(reads(cast('anywhere other than their libraries'), 'Enchantment')).toBe(false);
    const attached = `As long as this Equipment is attached to a creature, your opponents can't cast spells during your turn.`;
    expect(reads(attached, 'Enchantment')).toBe(false);
    const curse = 'Creatures enchanted player controls get -1/-1.';
    expect(reads(curse, 'Enchantment')).toBe(false);
  });
});

describe('where and when spells are cast', () => {
  const blocked = (run: () => unknown) => expect(run).toThrow(/unused step|matches 0/i);

  it('Drannith Magistrate: a hand card is fine, flashback and the command zone are not', () => {
    const cast = (
      p2Seat: Record<string, unknown>,
      script: unknown[],
      expected: unknown[],
      more = {},
    ) =>
      play('Drannith Magistrate', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: ['Drannith Magistrate'] },
          P2: { battlefield: n('Forest', 2), ...p2Seat },
        },
        script,
        expect: expected,
        ...more,
      });
    expect(
      cast({ hand: ['Scenario Pact'] }, [p2('/^Cast Scenario Pact/')], [life('P2', 45)]),
    ).toEqual([]);
    blocked(() =>
      cast({ graveyard: ['Scenario Echoes'] }, [p2('/^Cast Scenario Echoes/')], [life('P2', 45)]),
    );
    blocked(() =>
      cast({}, [p2('/^Cast Scenario King/')], [], { commanders: { P2: ['Scenario King'] } }),
    );
  });

  it('Drannith Magistrate: its controller casts from anywhere', () => {
    expect(
      play('Drannith Magistrate', {
        seats: {
          P1: { battlefield: ['Drannith Magistrate', 'Forest'], graveyard: ['Scenario Echoes'] },
        },
        script: [p1('/^Cast Scenario Echoes/')],
        expect: [life('P1', 45)],
      }),
    ).toEqual([]);
  });

  it('Ashes of the Abhorrent: no flashback and no graveyard abilities, for anyone', () => {
    const run = (board: string[], script: unknown[], expected: unknown[]) =>
      play('Ashes of the Abhorrent', {
        seats: {
          P1: {
            battlefield: [...board, 'Forest'],
            graveyard: ['Scenario Echoes', 'Scenario Relic'],
          },
        },
        script,
        expect: expected,
      });
    const flashback = [p1('/^Cast Scenario Echoes/')];
    const relic = [p1('/^Scenario Relic/')];
    expect(run([], flashback, [life('P1', 45)])).toEqual([]);
    expect(run([], relic, [life('P1', 42)])).toEqual([]);
    blocked(() => run(['Ashes of the Abhorrent'], flashback, [life('P1', 45)]));
    blocked(() => run(['Ashes of the Abhorrent'], relic, [life('P1', 42)]));
  });

  it("Dosan: an instant waits for its caster's own turn", () => {
    const run = (turn: string) =>
      play('Dosan the Falling Leaf', {
        turn: { player: turn },
        seats: {
          P1: { battlefield: ['Dosan the Falling Leaf'] },
          P2: { battlefield: ['Forest'], hand: ['Scenario Salve'] },
        },
        script: [p2('/^Cast Scenario Salve/')],
        expect: [life('P2', 43)],
      });
    expect(run('P2')).toEqual([]);
    blocked(() => run('P1'));
  });

  it("Conqueror's Flail: only while it is attached, and only on your turn", () => {
    const run = (attached: boolean, turn = 'P1') =>
      play("Conqueror's Flail", {
        turn: { player: turn },
        seats: {
          P1: {
            battlefield: [
              'Scenario Bear',
              attached
                ? { card: "Conqueror's Flail", attachedTo: { player: 'P1', card: 'Scenario Bear' } }
                : "Conqueror's Flail",
            ],
          },
          P2: { battlefield: ['Forest'], hand: ['Scenario Salve'] },
        },
        script: [p2('/^Cast Scenario Salve/')],
        expect: [life('P2', 43)],
      });
    expect(run(false)).toEqual([]);
    expect(run(true, 'P2')).toEqual([]);
    blocked(() => run(true));
  });

  it("Conqueror's Flail counts each color once", () => {
    const run = (board: string[], bonus: number) =>
      play("Conqueror's Flail", {
        seats: {
          P1: {
            battlefield: [
              'Scenario Bear',
              { card: "Conqueror's Flail", attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              ...board,
            ],
          },
          P2: { battlefield: ['Scenario Knight'] },
        },
        script: [],
        expect: [{ stats: { card: 'Scenario Bear', power: 2 + bonus, toughness: 2 + bonus } }],
      });
    expect(run([], 1)).toEqual([]);
    expect(run(['Scenario Cub', 'Scenario Construct'], 1)).toEqual([]);
    expect(run(['Scenario Knight'], 2)).toEqual([]);
  });

  it('Ethersworn Canonist: artifact spells are free of the limit', () => {
    const run = (spells: string[]) =>
      play('Ethersworn Canonist', {
        seats: {
          P1: { battlefield: ['Ethersworn Canonist', ...n('Forest', 3)], hand: spells },
        },
        script: spells.map((spell) => p1(`/^Cast ${spell}/`)),
        expect: [zone('battlefield', { has: spells })],
      });
    expect(run(['Scenario Bear', 'Scenario Construct', 'Scenario Relic'])).toEqual([]);
    expect(run(['Scenario Construct', 'Scenario Bear'])).toEqual([]);
    blocked(() => run(['Scenario Bear', 'Scenario Cub']));
  });

  it('Curse of Exhaustion: one spell a turn, for the enchanted player only', () => {
    const run = (enchanted: string) =>
      play('Curse of Exhaustion', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: [{ card: 'Curse of Exhaustion', enchantedPlayer: enchanted }] },
          P2: { battlefield: n('Forest', 2), hand: ['Scenario Bear', 'Scenario Cub'] },
        },
        script: [p2('/^Cast Scenario Bear/'), p2('/^Cast Scenario Cub/')],
        expect: [zone('battlefield', { has: ['Scenario Bear', 'Scenario Cub'] }, 'P2')],
      });
    expect(run('P3')).toEqual([]);
    blocked(() => run('P2'));
  });
});

describe('draws and lands', () => {
  const deck = ['Swamp', 'Mountain', 'Plains', 'Scenario Bear'];

  it('Spirit of the Labyrinth: one card each, however many are drawn', () => {
    expect(
      play('Spirit of the Labyrinth', {
        seats: {
          P1: {
            battlefield: ['Spirit of the Labyrinth', 'Forest'],
            hand: ['Scenario Gift'],
            libraryTop: deck,
          },
          P2: { libraryTop: deck },
        },
        script: [p1('/^Cast Scenario Gift/')],
        expect: ['P1', 'P2'].map((player) =>
          zone('hand', { has: ['Swamp'], lacks: ['Mountain'] }, player),
        ),
      }),
    ).toEqual([]);
  });

  it("Spirit of the Labyrinth: a draw that can't happen can't be dredged (CR 614.17b)", () => {
    expect(
      play('Spirit of the Labyrinth', {
        seats: {
          P1: {
            battlefield: ['Spirit of the Labyrinth', 'Forest'],
            hand: ['Scenario Study'],
            graveyard: ['Scenario Troll'],
            libraryTop: deck,
          },
        },
        // One dredge question: declined, the card is drawn, and there is no second.
        script: [p1('/^Cast Scenario Study/'), p1('/^Draw a card/')],
        expect: [
          zone('hand', { has: ['Swamp'], lacks: ['Scenario Troll', 'Mountain'] }),
          zone('graveyard', { has: ['Scenario Troll'] }),
        ],
      }),
    ).toEqual([]);
  });

  it("Aggressive Mining: its controller can't play lands, the others can", () => {
    const run = (player: 'P1' | 'P2') =>
      play('Aggressive Mining', {
        turn: { player },
        seats: {
          P1: { battlefield: ['Aggressive Mining'] },
          [player]: {
            hand: ['Forest'],
            ...(player === 'P1' ? { battlefield: ['Aggressive Mining'] } : {}),
          },
        },
        script: [step(player)('/^Play Forest/')],
        expect: [zone('battlefield', { has: ['Forest'] }, player)],
      });
    expect(run('P2')).toEqual([]);
    expect(() => run('P1')).toThrow();
  });

  it("Mirror Gallery: the legend rule is off for every player's permanents", () => {
    const run = (gallery: string[]) =>
      play('Mirror Gallery', {
        turn: { player: 'P2' },
        seats: {
          P1: { battlefield: gallery },
          P2: { battlefield: ['Scenario King', 'Plains'], hand: ['Scenario King'] },
        },
        script: [
          p2('/^Cast Scenario King/'),
          ...(gallery.length === 0 ? [p2('/^Keep Scenario King \\(o-100\\)/')] : []),
        ],
        expect: [
          gallery.length === 0
            ? zone('graveyard', { has: ['Scenario King'] }, 'P2')
            : zone('battlefield', { has: n('Scenario King', 2) }, 'P2'),
        ],
      });
    expect(run(['Mirror Gallery'])).toEqual([]);
    expect(run([])).toEqual([]);
  });
});

describe('echo (CR 702.30a)', () => {
  const upkeeps = (count: number) => ({ continue: { throughUpkeeps: count } });

  it('is due once, on the upkeep after it comes under your control', () => {
    const run = (choice: string, expected: unknown[]) =>
      play('Extruder', {
        ...upkeeps(4),
        seats: { P1: { battlefield: ['Forest', 'Mountain'], hand: ['Scenario Echoer'] } },
        script: [p1('/^Cast Scenario Echoer/'), ...(choice === '' ? [] : [p1(choice)])],
        expect: expected,
      });
    expect(run('/^Pay/', [zone('battlefield', { has: ['Scenario Echoer'] })])).toEqual([]);
    expect(run("/^Don't pay/", [zone('graveyard', { has: ['Scenario Echoer'] })])).toEqual([]);
  });

  it('is not due on a creature that has already been through an upkeep', () => {
    expect(
      play('Extruder', {
        ...upkeeps(4),
        seats: { P1: { battlefield: ['Scenario Echoer'] } },
        script: [],
        expect: [
          zone('battlefield', { has: ['Scenario Echoer'] }),
          { event: { type: 'unlessNotPaid', count: 0 } },
        ],
      }),
    ).toEqual([]);
  });

  it('is due again when another player takes control', () => {
    // P1's only land paid for the theft, so the echo can't be paid.
    expect(
      play('Extruder', {
        ...upkeeps(4),
        seats: {
          P1: { battlefield: ['Forest'], hand: ['Scenario Theft'] },
          P2: { battlefield: ['Scenario Echoer'] },
        },
        script: [p1('/^Cast Scenario Theft/', ['Scenario Echoer']), p1("/^Don't pay/")],
        expect: [zone('graveyard', { has: ['Scenario Echoer'] }, 'P2')],
      }),
    ).toEqual([]);
  });
});

describe('protection from a chosen quality', () => {
  const guard = (
    source: string,
    pick: string,
    spell: string,
    expected: 'bounces' | 'lands',
  ): void => {
    const run = () =>
      play(source, {
        seats: {
          P1: { battlefield: [source, 'Scenario Knight', 'Mountain'], hand: [spell] },
        },
        script: [
          p1(`/^${source.split(',')[0] as string}/`, ['Scenario Knight']),
          p1(pick),
          p1(`/^Cast ${spell}/`, ['Scenario Knight']),
        ],
        expect: [zone('graveyard', { has: [spell] })],
      });
    if (expected === 'lands') expect(run()).toEqual([]);
    else expect(run).toThrow();
  };

  it('Giver of Runes: colorless is not a color, and each color is only itself', () => {
    guard('Giver of Runes', 'Protection from colorless', 'Scenario Void', 'bounces');
    guard('Giver of Runes', 'Protection from colorless', 'Scenario Ember', 'lands');
    guard('Giver of Runes', 'Protection from R', 'Scenario Ember', 'bounces');
    guard('Giver of Runes', 'Protection from R', 'Scenario Void', 'lands');
  });

  it('Pippin: a card type covers spells of that type, whatever their color', () => {
    const pippin = 'Pippin, Guard of the Citadel';
    guard(pippin, 'Protection from instants', 'Scenario Ember', 'bounces');
    guard(pippin, 'Protection from instants', 'Scenario Void', 'bounces');
    guard(pippin, 'Protection from sorceries', 'Scenario Ember', 'lands');
  });

  it('Brave the Elements: one color, for white creatures only', () => {
    const run = (target: string) =>
      play('Brave the Elements', {
        seats: {
          P1: {
            battlefield: ['Scenario Knight', 'Scenario Bear', 'Plains', 'Mountain'],
            hand: ['Brave the Elements', 'Scenario Ember', 'Forest'],
          },
        },
        script: [
          p1('/^Cast Brave the Elements/'),
          p1('Protection from R'),
          p1('/^Play Forest/'),
          p1('/^Cast Scenario Ember/', [target]),
        ],
        expect: [zone('graveyard', { has: ['Scenario Ember'] })],
      });
    expect(run('Scenario Bear')).toEqual([]);
    expect(() => run('Scenario Knight')).toThrow();
  });

  it('Glory works only from the graveyard', () => {
    const run = (from: 'battlefield' | 'graveyard') =>
      play('Glory', {
        seats: {
          P1: {
            battlefield: [
              'Scenario Bear',
              ...n('Plains', 3),
              ...(from === 'graveyard' ? [] : ['Glory']),
            ],
            graveyard: from === 'graveyard' ? ['Glory'] : [],
          },
        },
        script: [p1('/^Glory/'), p1('Protection from R')],
        expect: [zone(from, { has: ['Glory'] })],
      });
    expect(run('graveyard')).toEqual([]);
    expect(() => run('battlefield')).toThrow();
  });

  it('Angelic Intervention: the counter needs a creature', () => {
    expect(
      play('Angelic Intervention', {
        seats: {
          P1: { battlefield: ['Scenario Bear', ...n('Plains', 2)], hand: ['Angelic Intervention'] },
        },
        script: [
          p1('/^Cast Angelic Intervention/', ['Scenario Bear']),
          p1('Protection from colorless'),
        ],
        expect: [{ counters: { card: 'Scenario Bear', counter: '+1/+1', equals: 1 } }],
      }),
    ).toEqual([]);
    const spell = interpretCard(pinned('Angelic Intervention')).spellAbility;
    expect(spell?.effects[1]).toMatchObject({
      op: 'putCounters',
      onlyIf: { kind: 'type', value: 'Creature' },
    });
  });
});

describe("the enchanted player's permanents, and everyone's", () => {
  it("Curse of Death's Hold shrinks only their creatures", () => {
    expect(
      play("Curse of Death's Hold", {
        seats: {
          P1: {
            battlefield: [
              { card: "Curse of Death's Hold", enchantedPlayer: 'P2' },
              'Scenario Knight',
            ],
          },
          P2: { battlefield: ['Scenario Bear'] },
          P3: { battlefield: ['Scenario Construct'] },
        },
        script: [],
        expect: [
          { stats: { card: 'Scenario Bear', power: 1, toughness: 1 } },
          { stats: { card: 'Scenario Knight', power: 2, toughness: 2 } },
          { stats: { card: 'Scenario Construct', power: 1, toughness: 1 } },
        ],
      }),
    ).toEqual([]);
  });

  it('Curse of the Nightly Hunt: their creatures must attack', () => {
    const run = (enchanted: string) =>
      play('Curse of the Nightly Hunt', {
        turn: { player: 'P2' },
        continue: { throughCombat: true },
        seats: {
          P1: { battlefield: [{ card: 'Curse of the Nightly Hunt', enchantedPlayer: enchanted }] },
          P2: { battlefield: ['Scenario Bear'] },
        },
        script: [p2('Declare attackers', ['__no_attack__'])],
        expect: [{ tapped: { card: 'Scenario Bear', equals: false } }],
      });
    expect(run('P3')).toEqual([]);
    expect(() => run('P2')).toThrow();
  });

  it('Enchanted Evening: lands and creatures are enchantments and keep their own types', () => {
    expect(
      play('Enchanted Evening', {
        seats: {
          P1: { battlefield: ['Enchanted Evening', 'Forest'], hand: ['Scenario Purge'] },
          P2: { battlefield: ['Scenario Bear', 'Swamp'] },
        },
        script: [p1('/^Cast Scenario Purge/')],
        expect: [
          zone('graveyard', { has: ['Forest', 'Enchanted Evening'] }),
          zone('graveyard', { has: ['Scenario Bear', 'Swamp'] }, 'P2'),
        ],
      }),
    ).toEqual([]);
  });

  it('Faeburrow Elder: grows and taps for each color among your permanents', () => {
    expect(
      play('Faeburrow Elder', {
        seats: { P1: { battlefield: ['Faeburrow Elder', 'Scenario Bear'] } },
        script: [],
        expect: [{ stats: { card: 'Faeburrow Elder', power: 2, toughness: 2 } }],
      }),
    ).toEqual([]);
  });
});
