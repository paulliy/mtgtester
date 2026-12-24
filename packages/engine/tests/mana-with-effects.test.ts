/**
 * Mana abilities that do more than add mana for their controller, and the other cards read with
 * them.
 *
 * - 605.1a, 605.3b: an activated ability that could add mana, has no target and isn't a loyalty
 *   ability is a mana ability: it resolves at once, without the stack.
 * - 702.61b: while a spell with split second is on the stack, only mana abilities can be activated.
 * - 705.2: a player who ignores a coin flip keeps the other one.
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
    readFileSync(new URL('./fixtures/mana-with-effects-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'Exile a creature you control: Add X mana of any one color, where X is 1 plus the exiled creature’s power. Spend this mana only to cast creature spells.',
      '{T}: Reveal any number of artifact cards in your hand. Add {C} for each opponent.',
      '{T}: An opponent of your choice loses {C}.',
      'Creature spells your opponents control have split second.',
      'If you would flip a coin, instead flip three coins and ignore one.',
      '{T}: Manifest a card from an opponent’s hand.',
      'Each creature you control that you’ve put one or more -1/-1 counters on this turn has hexproof.',
    ].map((line) => line.replace(/’/g, "'")))
      expect(
        interpretCard(oracle({ name: 'Near Miss', typeLine: 'Artifact', oracleText: text }))
          .modeled,
        text,
      ).toBe(false);
  });
});

type Play = Pick<CardScenario, 'seats' | 'script'> &
  Partial<Pick<CardScenario, 'expect' | 'continue' | 'turn' | 'end' | 'seed' | 'manualMana'>>;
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
  creature('Lab Ogre', '{3}', '4'),
  creature('Lab Giant', '{4}', '5'),
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Cog', 'Artifact', '{1}'),
  spell('Lab Gain', 'Sorcery', '{1}', 'You gain 3 life.'),
  spell('Lab Feast', 'Sorcery', '{4}', 'You gain 3 life.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Training', 'Sorcery', '{1}', 'Put a +1/+1 counter on each creature you control.'),
  spell('Lab Blessing', 'Sorcery', '{1}', 'Put a +1/+1 counter on target creature.'),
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
const life = (player: 'P1' | 'P2', equals: number) => ({ life: { player, equals } });
const battlefield = (facts: { has?: string[]; lacks?: string[] }) => ({
  zone: { player: 'P1' as const, zone: 'battlefield' as const, ...facts },
});
const byHand = { manualMana: ['P1' as const] };

describe('mana abilities with effects', () => {
  it('food-chain-creatures-only — Food Chain: the mana can’t pay for a noncreature spell', () => {
    const cast = (name: string) => () =>
      play('Food Chain', {
        ...byHand,
        seats: { P1: { hand: [name], battlefield: ['Food Chain', 'Lab Ogre'] } },
        script: [p1('/^Food Chain/'), p1('/Add 4 .G./'), p1(`/^Cast ${name}/`)],
      });
    expect(cast('Lab Giant')).not.toThrow();
    expect(cast('Lab Feast')).toThrow();
  });

  it('metalworker-reveals — Metalworker: nothing revealed makes nothing', () => {
    const reveal = (...picks: string[]) =>
      play('Metalworker', {
        ...byHand,
        seats: { P1: { hand: ['Lab Trinket', 'Lab Gain'], battlefield: ['Metalworker'] } },
        script: [p1('/^Metalworker/'), ...picks.map((pick) => p1(pick)), p1('/^Cast Lab Gain/')],
        expect: [life('P1', 43)],
      });
    expect(() => reveal('/Lab Trinket/')).not.toThrow();
    expect(() => reveal('/Reveal no more/')).toThrow();
    // Only artifact cards can be revealed.
    expect(() => reveal('/Reveal Lab Gain|^Lab Gain/')).toThrow();
  });

  it('doubling-cube-restrictions — Doubling Cube: the new mana carries no restriction', () => {
    // Food Chain's four creature-only mana become eight, and four of those cast a sorcery.
    play('Doubling Cube', {
      ...byHand,
      seats: {
        P1: {
          hand: ['Lab Feast'],
          battlefield: ['Doubling Cube', 'Food Chain', 'Lab Ogre', ...many('Forest', 3)],
        },
      },
      script: [
        ...many('/^Forest/', 3).map((choose) => p1(choose)),
        p1('/^Food Chain/'),
        p1('/Add 4 .G./'),
        p1('/^Doubling Cube/'),
        p1('/^Cast Lab Feast/'),
      ],
      expect: [life('P1', 43)],
    });
  });

  it('resolves without the stack, also under split second', () => {
    // Lab Gain has split second, so only a mana ability can be activated before it resolves.
    const during = (choose: string, permanent: string) => () =>
      play('Samut, Tyrant of Naktamun', {
        ...byHand,
        seats: {
          P1: {
            hand: ['Lab Gain'],
            battlefield: ['Samut, Tyrant of Naktamun', 'Forest', 'Island', permanent],
          },
        },
        script: [p1('/^Forest/'), p1('/^Cast Lab Gain/'), p1(choose), p1('/Add 3 .G./')],
        expect: [battlefield({ lacks: ['Samut, Tyrant of Naktamun'] }), life('P1', 43)],
      });
    expect(during('/^Food Chain/', 'Food Chain')).not.toThrow();
    expect(during('/^Scroll of Fate/', 'Scroll of Fate')).toThrow(/unused step/);
  });

  it('is offered only to a player who makes mana by hand', () => {
    expect(() =>
      play('Food Chain', {
        seats: { P1: { battlefield: ['Food Chain', 'Lab Ogre'] } },
        script: [p1('/^Food Chain/')],
      }),
    ).toThrow(/unused step/);
  });
});

describe('Samut, Tyrant of Naktamun', () => {
  it('samut-split-second — Samut, Tyrant of Naktamun: no response to an instant or sorcery, but one to a creature spell', () => {
    const answer = (name: string) => () =>
      play('Samut, Tyrant of Naktamun', {
        seats: {
          P1: {
            hand: [name],
            battlefield: ['Samut, Tyrant of Naktamun', 'Forest'],
          },
          P2: { hand: ['Counterspell'], battlefield: ['Island', 'Island'] },
        },
        script: [p1(`/^Cast ${name}/`), p2('/^Cast Counterspell/', [name])],
      });
    expect(answer('Lab Bear')).not.toThrow();
    expect(answer('Lab Gain')).toThrow();
    expect(answer('Lab Jolt')).toThrow();
  });
});

describe("Krark's Thumb", () => {
  const flip = (thumbs: number, seed: string, ...picks: string[]) =>
    play('The Gold Saucer', {
      seed,
      seats: {
        P1: {
          battlefield: ['The Gold Saucer', 'Forest', 'Forest', ...many("Krark's Thumb", thumbs)],
        },
      },
      script: [p1('/^The Gold Saucer: \\{2\\}/'), ...picks.map((pick) => p1(pick))],
      expect: [
        battlefield(
          picks[0] === '/Keep a flip you won/' ? { has: ['Treasure'] } : { lacks: ['Treasure'] },
        ),
      ],
    });
  it("krarks-thumb-flips — Krark's Thumb: two alike leave nothing to pick, and the player may keep a loss", () => {
    const works = (run: () => void): boolean => {
      try {
        run();
        return true;
      } catch {
        return false;
      }
    };
    const seeds = Array.from({ length: 12 }, (_, i) => `thumb-${i}`);
    const asked = seeds.filter((seed) => works(() => flip(1, seed, '/Keep a flip you won/')));
    // One flip in two is split; a split can be kept either way, and without the Thumb nobody asks.
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.length).toBeLessThan(seeds.length);
    for (const seed of asked) {
      flip(1, seed, '/Keep a flip you lost/');
      expect(works(() => flip(0, seed, '/Keep a flip you won/'))).toBe(false);
    }
  });
});

describe("Mm'menon, the Right Hand", () => {
  it("mmmenon-not-from-hand — Mm'menon, the Right Hand: the mana can’t pay for a spell cast from hand", () => {
    const cast = (where: 'hand' | 'libraryTop') => () =>
      play("Mm'menon, the Right Hand", {
        seats: {
          P1: {
            [where]: ['Lab Cog'],
            battlefield: ["Mm'menon, the Right Hand", 'Lab Trinket'],
          },
        },
        script: [p1('/^Cast Lab Cog/')],
        expect: [battlefield({ has: ['Lab Cog'] })],
      });
    expect(cast('libraryTop')).not.toThrow();
    expect(cast('hand')).toThrow();
  });
});

describe('Kid Loki', () => {
  const hexproof = (card: string, has: boolean) => ({
    keywords: { card, ...(has ? { has: ['hexproof'] } : { lacks: ['hexproof'] }) },
  });
  it('kid-loki-hexproof — Kid Loki: only your own counters, and only this turn', () => {
    const seats = {
      P1: { hand: ['Lab Training'], battlefield: ['Kid Loki', 'Lab Bear', 'Forest'] },
    };
    play('Kid Loki', {
      seats,
      script: [p1('/^Cast Lab Training/')],
      expect: [hexproof('Kid Loki', true), hexproof('Lab Bear', true)],
    });
    play('Kid Loki', {
      seats,
      script: [p1('/^Cast Lab Training/')],
      continue: { throughPrecombatMains: 1 },
      end: { turn: 5 },
      expect: [hexproof('Kid Loki', false), hexproof('Lab Bear', false)],
    });
    play('Kid Loki', {
      turn: { player: 'P2', number: 5 },
      seats: {
        P1: { battlefield: ['Kid Loki', 'Lab Bear'] },
        P2: { hand: ['Lab Blessing'], battlefield: ['Forest'] },
      },
      script: [p2('/^Cast Lab Blessing/', ['Lab Bear'])],
      expect: [
        { stats: { card: 'Lab Bear', power: 3, toughness: 3 } },
        hexproof('Lab Bear', false),
      ],
    });
  });
});
