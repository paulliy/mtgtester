/**
 * Whole instructions of single cards: hands set aside and taken back, milling until a creature
 * turns up, doors locked or unlocked by an effect, cards suspended as a cost, and spells paid for
 * with a card or with life.
 *
 * - 107.3b: an {X} in a mana cost is 0 when another cost is paid instead.
 * - 118.9: an alternative cost replaces the mana cost only.
 * - 400.7: an object that changed zones is a new object.
 * - 514.3a: abilities that trigger in the cleanup step give players priority and another cleanup.
 * - 601.2f: a cost that counts permanents is worked out before mana abilities are activated.
 * - 614.12: an effect of a permanent on the battlefield changes how another one enters.
 * - 709.5: a Room has the text of its unlocked doors.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile, type CardScenario } from '../src/testing/card-scenario';
import { oracle } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const pins = (
  JSON.parse(
    readFileSync(new URL('./fixtures/jars-helms-and-halls-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    const reads = (oracleText: string, typeLine = 'Artifact') =>
      interpretCard(oracle({ name: 'Near Miss', typeLine, manaCost: '{2}', oracleText })).modeled;
    for (const text of [
      '{T}, Sacrifice this artifact: Each opponent exiles all cards from their hand face down and draws seven cards. At the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way.',
      '{X}, {T}: Target opponent mills a card, then repeats this process until a land card or X cards have been put into their graveyard this way, whichever comes first.',
      '{3}, {T}: Lock or unlock a door of target Room an opponent controls.',
      "{2}: Put four time counters on the exiled card. If it doesn't have suspend, it gains suspend.",
      'As an additional cost to cast this spell, sacrifice half the creatures you control, rounded up.',
      'Rather than pay the mana cost for a spell, its controller may discard a card that shares a card type with that spell.',
      "{1}, {T}: Rather than pay the mana cost of each spell you cast this turn, you may pay life equal to that spell's mana value.",
      '{T}, Sacrifice X Goats: Add X mana of any one color. Each opponent loses X life.',
      'You may cast creature spells with power 4 or greater from the top of your library. If you cast a creature spell this way, it gains flying until end of turn.',
    ])
      expect(reads(text), text).toBe(false);
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<
    Pick<
      CardScenario,
      'expect' | 'commanders' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'
    >
  >;
const spell = (name: string, typeLine: string, manaCost: string, oracleText = '') => ({
  name,
  typeLine,
  manaCost,
  oracleText,
});
const creature = (name: string, manaCost: string, size: string) => ({
  ...spell(name, 'Creature — Bear', manaCost),
  power: size,
  toughness: size,
});
const support = [
  creature('Lab Bear', '{1}', '2'),
  creature('Lab Hill', '{1}{G}', '3'),
  creature('Lab Brute', '{2}', '4'),
  { ...creature('Lab Shell', '{2}', '4'), typeLine: 'Creature — Turtle' },
  { ...creature('Lab Turtle', '{1}', '2'), typeLine: 'Creature — Turtle' },
  { ...creature('Lab Goat', '{1}', '1'), typeLine: 'Creature — Goat' },
  { ...creature('Lab Leader', '{2}', '3'), typeLine: 'Legendary Creature — Human' },
  { ...creature('Lab Colossus', '{6}{B}{B}', '8') },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Rock', 'Artifact', '{1}', '{T}: Add {G}{G}{G}.'),
  spell('Lab Tide', 'Sorcery', '{4}{U}{U}', 'You gain 3 life.'),
  spell('Lab Insight', 'Sorcery', '{U}', 'You gain 1 life.'),
  spell('Lab Sprout', 'Sorcery', '{G}', 'You gain 3 life.'),
  spell('Lab Quake', 'Instant', '{R}', 'Destroy target land.'),
  {
    ...creature('Lab Keeper', '{1}', '1'),
    oracleText:
      "{2}, Exile a nonland card from your hand: Put two time counters on the exiled card. If it doesn't have suspend, it gains suspend.",
  },
];

/** Plays a script through the production engine; every step must be used and every fact hold. */
function play(card: string, spec: Play): void {
  const file = parseCardScenarioFile(
    {
      schemaVersion: 1,
      card,
      supportCards: support,
      scenarios: [
        {
          id: 'case',
          title: card,
          clauses: [1],
          instructions: ['Play the script.'],
          expectedOutcome: 'The listed facts hold.',
          expect: [],
          ...spec,
        },
      ],
    },
    card,
  );
  const scenario = file.scenarios[0] as CardScenario;
  expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]);
}
const many = (name: string, count: number) => Array<string>(count).fill(name);
const step = (player: 'P1' | 'P2') => (choose: string, targets?: string[]) => ({
  player,
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const p1 = step('P1');
const p2 = step('P2');
const life = (player: 'P1' | 'P2' | 'P3', equals: number) => ({ life: { player, equals } });
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const onField = (...has: string[]) => inZone('P1', 'battlefield', { has });
/** P2's fifth turn. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

const stats = (card: string, power: number, toughness: number) => ({
  stats: { card, power, toughness },
});
const board = (battlefield: unknown[], hand: string[] = [], rest = {}) =>
  ({ P1: { battlefield, hand, ...rest } }) as Play['seats'];
const nextMain = (turn: number, throughPrecombatMains = turn - 4) => ({
  continue: { throughPrecombatMains },
  end: { turn },
});

describe('creature spells cast from the top of the library', () => {
  const dragon = 'Thundermane Dragon';
  const mikey = 'Mikey & Don, Party Planners';
  it('thundermane-only-big-ones — Thundermane Dragon: a creature with power 3 can’t be cast from there', () => {
    refused(dragon, {
      seats: board([dragon, ...many('Forest', 4)], [], { libraryTop: ['Lab Hill'] }),
      script: [p1('/^Cast Lab Hill/')],
      expect: [],
    });
  });

  it('thundermane-from-hand — Thundermane Dragon: a creature cast from hand has no haste', () => {
    play(dragon, {
      seats: board([dragon, ...many('Forest', 2)], ['Lab Brute']),
      script: [p1('/^Cast Lab Brute/')],
      expect: [{ keywords: { card: 'Lab Brute', lacks: ['haste'] } }],
    });
  });

  it('mikey-only-this-way — Mikey & Don, Party Planners: other tribes stay on top, and a hand cast gets no counter', () => {
    refused(mikey, {
      seats: board([mikey, 'Forest'], [], { libraryTop: ['Lab Bear'] }),
      script: [p1('/^Cast Lab Bear/')],
      expect: [],
    });
    play(mikey, {
      seats: board([mikey, 'Forest'], ['Lab Turtle']),
      script: [p1('/^Cast Lab Turtle/')],
      expect: [stats('Lab Turtle', 2, 2)],
    });
  });

  it('two-permissions-one-used — Thundermane Dragon and Mikey & Don, Party Planners: the caster picks which one applies', () => {
    const seats = board([dragon, mikey, ...many('Forest', 2)], [], { libraryTop: ['Lab Shell'] });
    play(dragon, {
      seats,
      script: [p1('/^Cast Lab Shell.*Thundermane/')],
      expect: [stats('Lab Shell', 4, 4), { keywords: { card: 'Lab Shell', has: ['haste'] } }],
    });
    play(dragon, {
      seats,
      script: [p1('/^Cast Lab Shell.*Mikey/')],
      expect: [stats('Lab Shell', 5, 5), { keywords: { card: 'Lab Shell', lacks: ['haste'] } }],
    });
  });
});

describe('cards that act on what their cost took', () => {
  it('jhoira-nonland-only — Jhoira of the Ghitu: a land can’t pay the cost', () => {
    refused('Jhoira of the Ghitu', {
      seats: board(['Jhoira of the Ghitu', ...many('Mountain', 2)], ['Forest']),
      script: [p1('/^Jhoira of the Ghitu: /')],
      expect: [],
    });
  });

  it('jhoira-counts-down — Jhoira of the Ghitu: the last counter casts the card without its mana cost', () => {
    play('Jhoira of the Ghitu', {
      seats: board(['Lab Keeper', ...many('Mountain', 2)], ['Lab Tide']),
      script: [p1('/^Lab Keeper: /'), p1('/Cast Lab Tide/')],
      expect: [life('P1', 43), inZone('P1', 'graveyard', { has: ['Lab Tide'] })],
      ...nextMain(12),
    });
  });

  it('springjack-manual-only — Springjack Pasture: the Goats are never spent by automatic payment', () => {
    refused('Springjack Pasture', {
      seats: board(['Springjack Pasture', ...many('Lab Goat', 2)], ['Lab Sprout']),
      script: [p1('/^Cast Lab Sprout/')],
      expect: [],
    });
  });
});

describe('permanents given away, returned or opened', () => {
  it('stardew-declined — Stardew Valley: the chosen player may turn the gift down', () => {
    play('Stardew Valley', {
      seats: board(['Stardew Valley', 'Lab Trinket', ...many('Wastes', 3)]),
      script: [
        p1('/^Stardew Valley: .*Choose target/', ['Lab Trinket']),
        p1('/^P2 /'),
        p2('/^Decline/'),
      ],
      expect: [onField('Lab Trinket')],
    });
  });

  it('glaciers-gone — Thawing Glaciers: destroyed first, it stays in the graveyard', () => {
    play('Thawing Glaciers', {
      seats: board(['Thawing Glaciers', 'Wastes', 'Mountain'], ['Lab Quake'], {
        libraryTop: ['Forest'],
      }),
      script: [
        p1('/^Thawing Glaciers: /'),
        p1('/^Cast Lab Quake/', ['Thawing Glaciers']),
        p1('/Forest/'),
      ],
      expect: [
        onField('Forest'),
        inZone('P1', 'graveyard', { has: ['Thawing Glaciers'] }),
        inZone('P1', 'hand', { lacks: ['Thawing Glaciers'] }),
      ],
      ...nextMain(5),
    });
  });

  it('keys-lock-a-door — Keys to the House: locking the only open door leaves a Room without a name', () => {
    play('Keys to the House', {
      seats: board(
        ['Keys to the House', ...many('Plains', 5)],
        ["Dollmaker's Shop // Porcelain Gallery"],
      ),
      script: [
        p1("/^Cast .*Dollmaker's Shop/"),
        p1('/^Keys to the House: .*Lock/', ["Dollmaker's Shop"]),
        p1("/^Lock Dollmaker's Shop/"),
      ],
      expect: [
        inZone('P1', 'battlefield', { lacks: ["Dollmaker's Shop", 'Porcelain Gallery'] }),
        inZone('P1', 'graveyard', { lacks: ["Dollmaker's Shop // Porcelain Gallery"] }),
        { event: { type: 'doorLocked', count: 1 } },
      ],
    });
  });
});

describe('Helm of Obedience', () => {
  const helm = 'Helm of Obedience';
  const seats = (libraryTop: string[], extra: string[] = []) =>
    ({
      ...board([helm, ...extra, ...many('Wastes', 3)]),
      P2: { libraryTop },
    }) as Play['seats'];
  it('helm-stops-at-x — Helm of Obedience: X noncreature cards end it, and the Helm stays', () => {
    play(helm, {
      seats: seats(['Lab Trinket', 'Lab Trinket', 'Lab Bear']),
      script: [p1('/^Helm of Obedience: .*X=2/', ['P2'])],
      expect: [
        onField(helm),
        inZone('P2', 'graveyard', { has: many('Lab Trinket', 2), lacks: ['Lab Bear'] }),
      ],
    });
  });

  it('helm-x-not-zero — Helm of Obedience: X can’t be 0', () => {
    refused(helm, {
      seats: seats(['Lab Bear']),
      script: [p1('/^Helm of Obedience: .*X=0/', ['P2'])],
      expect: [],
    });
  });

  it('helm-exiles-a-library — Helm of Obedience: with every card exiled instead, it never stops', () => {
    play(helm, {
      seats: seats(['Lab Trinket', 'Lab Bear'], ['Rest in Peace']),
      script: [p1('/^Helm of Obedience: .*X=1/', ['P2'])],
      expect: [
        onField(helm),
        inZone('P2', 'exile', { has: ['Lab Trinket', 'Lab Bear'] }),
        inZone('P2', 'library', { lacks: ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'] }),
      ],
    });
  });
});

describe('Memory Jar', () => {
  it('jar-everyone — Memory Jar: every player draws seven, and an empty hand comes back empty', () => {
    play('Memory Jar', {
      seats: { P1: { battlefield: ['Memory Jar'], hand: [] }, P2: { hand: ['Lab Sprout'] } },
      script: [p1('/^Memory Jar: /')],
      expect: [
        inZone('P2', 'exile', { has: ['Lab Sprout'] }),
        inZone('P2', 'hand', { lacks: ['Lab Sprout'] }),
        inZone('P1', 'graveyard', { has: ['Memory Jar'] }),
      ],
    });
    play('Memory Jar', {
      seats: { P1: { battlefield: ['Memory Jar'], hand: [] }, P2: { hand: ['Lab Sprout'] } },
      script: [p1('/^Memory Jar: /')],
      expect: [
        inZone('P2', 'hand', { has: ['Lab Sprout'] }),
        inZone('P2', 'exile', { lacks: ['Lab Sprout'] }),
        inZone('P1', 'hand', { lacks: ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'] }),
      ],
      ...nextMain(5),
    });
  });
});

describe('Tectonic Split', () => {
  const split = 'Tectonic Split';
  it('split-even — Tectonic Split: six lands cost three', () => {
    play(split, {
      seats: board(many('Forest', 6), [split]),
      script: [
        p1('/^Cast Tectonic Split/'),
        ...many('/^Sacrifice Forest/', 3).map((pick) => p1(pick)),
      ],
      expect: [
        inZone('P1', 'graveyard', { has: many('Forest', 3) }),
        onField(split, ...many('Forest', 3)),
      ],
    });
  });

  it('split-no-lands — Tectonic Split: with no lands there is nothing to sacrifice', () => {
    play(split, {
      seats: board(many('Lab Rock', 2), [split]),
      script: [p1('/^Cast Tectonic Split/')],
      expect: [onField(split, ...many('Lab Rock', 2))],
    });
  });
});

describe('Master Chef', () => {
  it('chef-only-commanders — Master Chef: without a commander on the battlefield nothing gets a counter', () => {
    play('Master Chef', {
      seats: board(['Master Chef', 'Forest', 'Lab Leader'], ['Lab Bear']),
      script: [p1('/^Cast Lab Bear/')],
      expect: [stats('Lab Bear', 2, 2)],
    });
  });
});

describe('spells paid for with something else', () => {
  const caster = 'Marshland Bloodcaster';
  it('bloodcaster-one-spell — Marshland Bloodcaster: only the next spell can be paid for with life', () => {
    refused(caster, {
      seats: board([caster, ...many('Swamp', 2), 'Forest'], ['Lab Sprout', 'Lab Colossus']),
      script: [
        p1('/^Marshland Bloodcaster: /'),
        p1('/^Cast Lab Sprout.*\\(\\{G\\}|^Cast Lab Sprout$/'),
        p1('/^Cast Lab Colossus/'),
      ],
      expect: [],
    });
  });

  it('bloodcaster-life-short — Marshland Bloodcaster: a player can’t pay more life than they have', () => {
    refused(caster, {
      seats: board([caster, ...many('Swamp', 2)], ['Lab Colossus'], { life: 7 }),
      script: [p1('/^Marshland Bloodcaster: /'), p1('/^Cast Lab Colossus/')],
      expect: [],
    });
  });

  const halls = 'Dream Halls';
  it('halls-needs-a-shared-color — Dream Halls: another color, a colorless spell and the spell itself can’t pay', () => {
    for (const hand of [['Lab Tide', 'Lab Sprout'], ['Lab Tide'], ['Lab Tide', 'Lab Trinket']])
      refused(halls, {
        seats: board([halls], hand),
        script: [p1('/^Cast Lab Tide/')],
        expect: [],
      });
    refused(halls, {
      seats: board([halls], ['Lab Trinket', 'Lab Brute']),
      script: [p1('/^Cast Lab Trinket/')],
      expect: [],
    });
  });

  it('halls-for-everyone — Dream Halls: an opponent can use it too', () => {
    play(halls, {
      ...theirTurn,
      seats: { P1: { battlefield: [halls] }, P2: { hand: ['Lab Tide', 'Lab Insight'] } },
      script: [p2('/^Cast Lab Tide.*discarding/')],
      expect: [life('P2', 43), inZone('P2', 'graveyard', { has: ['Lab Tide', 'Lab Insight'] })],
    });
  });
});
