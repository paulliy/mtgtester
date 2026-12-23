/**
 * Mana multipliers (CR 106.12, 614.1a), storage lands, mill as a mana cost, spells that can't be
 * countered, phasing out by an ability, ward costs, and "can't attack or block unless" lines.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { canPay } from '../src/mana/cost';
import { manaCost } from '../src/cards/templates';
import { createGame } from '../src/state/game';
import { manaSourcesFor } from '../src/state/queries';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { copies, forest, gameConfig, oracle, spawn } from './fixtures';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/static-lines-batch9-oracle.json', import.meta.url), 'utf8'),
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
  card('Scenario Elf', 'Creature — Elf', '{G}', '', ['1', '1']),
  card('Scenario Giant', 'Creature — Giant', '{4}{G}', '', ['5', '5']),
  card('Scenario Fungus', 'Creature — Fungus', '{G}', '', ['1', '1']),
  card('Scenario Sliver', 'Creature — Sliver', '{G}', '', ['1', '1']),
  card('Scenario Drake', 'Creature — Dragon', '{U}{R}', '', ['2', '2']),
  card('Scenario Denial', 'Instant', '{U}', 'Counter target spell.'),
  card('Scenario Six', 'Sorcery', '{6}', 'You gain 6 life.'),
  card('Scenario Seven', 'Sorcery', '{7}', 'You gain 7 life.'),
  card('Scenario Three', 'Sorcery', '{3}', 'You gain 3 life.'),
  card('Scenario Four', 'Sorcery', '{4}', 'You gain 4 life.'),
  card('Scenario Blues', 'Sorcery', '{U}{U}', 'You gain 2 life.'),
  card('Scenario Blend', 'Sorcery', '{U}{R}', 'You gain 2 life.'),
  card('Scenario Reds', 'Sorcery', '{R}{R}{B}', 'You gain 3 life.'),
  card('Scenario Whites', 'Sorcery', '{W}{W}', 'You gain 2 life.'),
  card('Scenario Purge', 'Instant', '{W}', 'Destroy target creature.'),
  card('Scenario Wish', 'Artifact', '{2}', '{T}: Add one mana of any color.'),
  card('Scenario Altar', 'Artifact', '{2}', 'Sacrifice a creature: Add {C}{C}.'),
  card('Scenario Prism Dragon', 'Creature — Dragon', '{10}{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}', '', [
    '5',
    '5',
  ]),
  card('Scenario Vast Dragon', 'Creature — Dragon', '{11}{W}{W}{U}{U}{B}{B}{R}{R}{G}{G}', '', [
    '5',
    '5',
  ]),
  card('Scenario Cradle', 'Land', '', '{T}: Add {G} for each creature you control.'),
  card(
    'Scenario Orchard',
    'Land',
    '',
    '{T}: Add one mana of any color that a land an opponent controls could produce.',
  ),
  card(
    'Scenario Horde',
    'Creature — Elemental',
    '{G}',
    "Scenario Horde's power and toughness are each equal to the number of creatures you control.",
    ['*', '*'],
  ),
  card('Scenario Greens', 'Sorcery', '{G}{G}', 'You gain 2 life.'),
  card('Scenario Grove', 'Sorcery', '{G}{G}{G}', 'You gain 3 life.'),
  card('Scenario Heath', 'Land', '', '{W/B}, {T}: Add {W}{W}, {W}{B}, or {B}{B}.'),
  card(
    'Scenario Shrine',
    'Enchantment',
    '{G}',
    'Whenever you tap a land for mana, add an additional {G}.',
  ),
];

/** pin-store refuses this one (two Oracle objects), so it plays as a support card. */
const thallid = pinned('Sporecrown Thallid');
support.push(
  card('Scenario Thallid', thallid.typeLine, thallid.manaCost!, thallid.oracleText, ['2', '2']),
);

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
    'static-lines-batch9.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}
const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});
const n = (name: string, count: number): string[] => Array<string>(count).fill(name);
const battlefield = (rule: { has?: string[]; lacks?: string[] }, player = 'P1') => ({
  zone: { player, zone: 'battlefield', ...rule },
});
const life = (player: string, equals: number) => ({ life: { player, equals } });

const reads = (oracleText: string, typeLine: string, base = 'Mana Reflection'): boolean =>
  interpretCard({ ...pinned(base), oracleId: 'probe', typeLine, oracleText }).modeled;
const counters = (name: string, equals: number) => ({
  counters: { card: name, counter: 'storage', equals },
});
const stored = (name: string, storage: number) => ({ card: name, counters: { storage } });
const combat = { continue: { throughCombat: true, toPostcombatMain: true } };

/** Cast one spell from this board; true when the engine offers and pays for it. */
function castable(spell: string, board: unknown[]): boolean {
  try {
    return (
      play('Mana Reflection', {
        seats: { P1: { battlefield: board, hand: [spell] } },
        script: [p1(`/^Cast ${spell}/`)],
        expect: [{ zone: { player: 'P1', zone: 'hand', lacks: [spell] } }],
      }).length === 0
    );
  } catch (error) {
    if (String(error).includes('unused step')) return false;
    throw error;
  }
}

describe('static lines: grammar', () => {
  it.each(fixture.cards.map((entry) => [entry.card.name, entry.card] as const))(
    '%s is fully read',
    (_name, source) => {
      expect(interpretCard(source).unmodeledReasons).toEqual([]);
    },
  );

  it('refuses near misses', () => {
    const doubled = (what: string) =>
      `If you tap ${what} for mana, it produces twice as much of that mana instead.`;
    expect(reads(doubled('a permanent'), 'Enchantment')).toBe(true);
    expect(reads(doubled('a lucky land'), 'Enchantment')).toBe(false);
    const storage = (counter: string) =>
      `{T}, Remove any number of storage counters from this land: Add {C} for each ${counter} counter removed this way.`;
    expect(reads(storage('storage'), 'Land')).toBe(true);
    expect(reads(storage('charge'), 'Land')).toBe(false);
    const ward = (cost: string) => `Ward—${cost}.`;
    expect(reads(ward('Sacrifice a creature'), 'Creature')).toBe(true);
    expect(reads(ward('Sacrifice a lucky creature'), 'Creature')).toBe(false);
    expect(reads('{1}: Enchanted creature phases out.', 'Enchantment — Aura', 'Vanishing')).toBe(
      true,
    );
    expect(reads('{1}: Enchanted creature fades out.', 'Enchantment — Aura', 'Vanishing')).toBe(
      false,
    );
  });
});

describe('mana multipliers', () => {
  it('Nyxbloom Ancient triples, and Mana Reflection doubles that', () => {
    expect(castable('Scenario Three', ['Nyxbloom Ancient', 'Forest'])).toBe(true);
    expect(castable('Scenario Four', ['Nyxbloom Ancient', 'Forest'])).toBe(false);
    expect(castable('Scenario Six', ['Nyxbloom Ancient', 'Mana Reflection', 'Forest'])).toBe(true);
    expect(castable('Scenario Seven', ['Nyxbloom Ancient', 'Mana Reflection', 'Forest'])).toBe(
      false,
    );
  });

  it('Mana Reflection repeats the color chosen for one mana of any color', () => {
    expect(castable('Scenario Blues', ['Mana Reflection', 'Scenario Wish'])).toBe(true);
    expect(castable('Scenario Blend', ['Mana Reflection', 'Scenario Wish'])).toBe(false);
  });

  it('Mana Reflection doubles a land that counts creatures', () => {
    const board = ['Mana Reflection', 'Scenario Cradle', 'Scenario Bear'];
    expect(castable('Scenario Greens', board)).toBe(true);
    expect(castable('Scenario Grove', board)).toBe(false);
    expect(castable('Scenario Six', [...board, 'Nyxbloom Ancient'])).toBe(true);
  });

  it('a triggered bonus adds one mana to a land that counts creatures', () => {
    const board = ['Scenario Shrine', 'Scenario Cradle', 'Scenario Bear'];
    expect(castable('Scenario Greens', board)).toBe(true);
    expect(castable('Scenario Grove', board)).toBe(false);
    // Doubled first, then one more: three.
    expect(castable('Scenario Grove', [...board, 'Mana Reflection'])).toBe(true);
    expect(castable('Scenario Four', [...board, 'Mana Reflection'])).toBe(false);
    // With no creature the land makes no mana, so nothing is added (CR 106.12a).
    expect(castable('Scenario Bear', ['Scenario Shrine', 'Scenario Cradle'])).toBe(false);
  });

  it('Mana Reflection doubles ten storage counters in any combination of colors', () => {
    // 1,001 sets of colors for ten counters alone; trying every way to assign them never ended.
    const cast = (spell: string) =>
      play('Mana Reflection', {
        seats: {
          P1: {
            battlefield: ['Mana Reflection', stored('Crucible of the Spirit Dragon', 10)],
            hand: [spell],
          },
        },
        script: [p1(`/^Cast ${spell}/`)],
        expect: [battlefield({ has: [spell] })],
      });
    expect(cast('Scenario Prism Dragon')).toEqual([]);
    expect(() => cast('Scenario Vast Dragon')).toThrow(/unused step/);
  });

  it('Mana Reflection leaves a triggered bonus and an ability without a tap alone', () => {
    // Forest makes {G}{G}, and the Shrine adds one more {G}: three, not four.
    const board = ['Mana Reflection', 'Scenario Shrine', 'Forest'];
    expect(castable('Scenario Three', board)).toBe(true);
    expect(castable('Scenario Four', board)).toBe(false);
    expect(castable('Scenario Three', ['Mana Reflection', 'Scenario Altar', 'Scenario Bear'])).toBe(
      false,
    );
  });

  it('Virtue of Strength // Garenbrig Growth triples basic lands only', () => {
    const virtue = 'Virtue of Strength // Garenbrig Growth';
    expect(castable('Scenario Three', [virtue, 'Forest'])).toBe(true);
    expect(castable('Scenario Three', [virtue, 'Molten Slagheap'])).toBe(false);
  });

  it("Mana Reflection does nothing for an opponent's lands", () => {
    expect(() =>
      play('Mana Reflection', {
        seats: {
          P1: { battlefield: ['Forest'], hand: ['Scenario Blues'] },
          P2: { battlefield: ['Mana Reflection'] },
        },
        script: [p1('/^Cast Scenario Blues/')],
        expect: [life('P1', 40)],
      }),
    ).toThrow(/unused step/);
  });
});

describe('storage lands', () => {
  it("Molten Slagheap's own {C} may pay for its counters", () => {
    expect(
      play('Molten Slagheap', {
        seats: {
          P1: { battlefield: [stored('Molten Slagheap', 3)], hand: ['Scenario Reds'] },
        },
        script: [p1('/^Cast Scenario Reds/')],
        expect: [life('P1', 43), counters('Molten Slagheap', 0)],
      }),
    ).toEqual([]);
  });

  it('Calciform Pools and Saltcrusted Steppe need a counter for each mana', () => {
    expect(castable('Scenario Whites', [stored('Calciform Pools', 2)])).toBe(true);
    expect(castable('Scenario Whites', [stored('Calciform Pools', 1)])).toBe(false);
    expect(castable('Scenario Whites', [stored('Saltcrusted Steppe', 2)])).toBe(true);
    expect(castable('Scenario Blues', [stored('Saltcrusted Steppe', 2)])).toBe(false);
  });

  it('Mage-Ring Network taps for all its counters and spends no more than it needs', () => {
    expect(
      play('Mage-Ring Network', {
        seats: {
          P1: { battlefield: [stored('Mage-Ring Network', 5)], hand: ['Scenario Three'] },
        },
        script: [p1('/^Cast Scenario Three/')],
        expect: [life('P1', 43), counters('Mage-Ring Network', 2)],
      }),
    ).toEqual([]);
    expect(castable('Scenario Six', [stored('Mage-Ring Network', 5)])).toBe(false);
  });

  it('Crucible of the Spirit Dragon stores mana for Dragons only', () => {
    const board = [stored('Crucible of the Spirit Dragon', 2)];
    expect(castable('Scenario Drake', board)).toBe(true);
    expect(castable('Scenario Blend', board)).toBe(false);
  });

  it('a land after a source that costs mana still pays that cost', () => {
    expect(castable('Scenario Whites', ['Swamp', 'Scenario Heath'])).toBe(true);
    expect(castable('Scenario Whites', ['Forest', 'Scenario Heath'])).toBe(false);
  });
});

describe('mill as a mana cost', () => {
  it('counts the extra cards Bruvac mills against the library', () => {
    const bruvacLike = oracle({
      name: 'Scenario Bruvac',
      typeLine: 'Creature — Human',
      oracleText:
        'If an opponent would mill one or more cards, they mill twice that many cards instead.',
    });
    const makes = (library: number, bruvac: boolean) => {
      const ctx = createGame(
        gameConfig([{ cards: copies(20, forest) }, { cards: copies(20, forest) }]),
      );
      for (const name of ['Millikin', 'Deranged Assistant']) spawn(ctx, 'P1', pinned(name));
      if (bruvac) spawn(ctx, 'P2', bruvacLike);
      ctx.state.players[0]!.library.splice(library);
      const sources = manaSourcesFor(ctx, 'P1');
      return [1, 2].filter((amount) => canPay(manaCost(`{${amount}}`), [], sources));
    };
    expect(makes(2, false)).toEqual([1, 2]);
    expect(makes(1, false)).toEqual([1]);
    // The first mills two of three, and one card is enough to pay for the second (CR 701.17b).
    expect(makes(3, true)).toEqual([1, 2]);
    expect(makes(2, true)).toEqual([1]);
    expect(makes(1, true)).toEqual([1]);
    expect(makes(0, true)).toEqual([]);
  });

  it('Deranged Assistant mills one card for one mana', () => {
    expect(
      play('Deranged Assistant', {
        seats: {
          P1: {
            battlefield: ['Deranged Assistant', 'Forest', 'Forest'],
            hand: ['Scenario Three'],
            libraryTop: ['Island', 'Plains'],
          },
        },
        script: [p1('/^Cast Scenario Three/')],
        expect: [
          life('P1', 43),
          { zone: { player: 'P1', zone: 'graveyard', has: ['Island'], lacks: ['Plains'] } },
        ],
      }),
    ).toEqual([]);
  });
});

describe("spells that can't be countered", () => {
  const answered = (name: string, spell: string, lands: string[]) => (caster: 'P1' | 'P3') =>
    play(name, {
      ...(caster === 'P1' ? {} : { turn: { player: 'P3' } }),
      seats: {
        P1: {
          battlefield: [name, ...(caster === 'P1' ? lands : [])],
          hand: caster === 'P1' ? [spell] : [],
        },
        P2: { battlefield: ['Island'], hand: ['Scenario Denial'] },
        P3: caster === 'P3' ? { battlefield: lands, hand: [spell] } : {},
      },
      script: [
        { player: caster, choose: `/^Cast ${spell}/` },
        { player: 'P2', choose: '/^Cast Scenario Denial/', targets: [spell] },
      ],
      expect: [battlefield({ has: [spell] }, caster)],
    });

  it('Spellbreaker Behemoth covers your creature spells with power 5 or greater', () => {
    const giant = answered('Spellbreaker Behemoth', 'Scenario Giant', n('Forest', 5));
    expect(giant('P1')).toEqual([]);
    expect(giant('P3')).not.toEqual([]);
    expect(answered('Spellbreaker Behemoth', 'Scenario Bear', ['Forest'])('P1')).not.toEqual([]);
  });

  it('Spellbreaker Behemoth reads a power that counts creatures', () => {
    const horde = (bears: number) =>
      answered('Spellbreaker Behemoth', 'Scenario Horde', ['Forest', ...n('Scenario Bear', bears)])(
        'P1',
      );
    // The Behemoth is a creature too: five in all, then four.
    expect(horde(4)).toEqual([]);
    expect(horde(3)).not.toEqual([]);
  });

  it("Root Sliver covers every player's Sliver spells", () => {
    const sliver = answered('Root Sliver', 'Scenario Sliver', ['Forest']);
    expect(sliver('P1')).toEqual([]);
    expect(sliver('P3')).toEqual([]);
    expect(answered('Root Sliver', 'Scenario Bear', ['Forest'])('P1')).not.toEqual([]);
  });

  it('Mistrise Village protects one spell, not the one after it', () => {
    expect(
      play('Mistrise Village', {
        seats: {
          P1: {
            battlefield: ['Mistrise Village', 'Island', 'Forest', 'Forest'],
            hand: ['Scenario Bear', 'Scenario Elf'],
          },
          P2: { battlefield: ['Island'], hand: ['Scenario Denial'] },
        },
        script: [
          p1('/^Mistrise Village: /'),
          p1('/^Cast Scenario Bear/'),
          p1('/^Cast Scenario Elf/'),
          { player: 'P2', choose: '/^Cast Scenario Denial/', targets: ['Scenario Elf'] },
        ],
        expect: [battlefield({ has: ['Scenario Bear'], lacks: ['Scenario Elf'] })],
      }),
    ).toEqual([]);
  });
});

describe('phasing out by an ability', () => {
  it('Vanishing takes the creature out from under a removal spell', () => {
    expect(
      play('Vanishing', {
        seats: {
          P1: {
            battlefield: [
              'Scenario Bear',
              { card: 'Vanishing', attachedTo: { player: 'P1', card: 'Scenario Bear' } },
              ...n('Island', 2),
            ],
          },
          P2: { battlefield: ['Plains'], hand: ['Scenario Purge'] },
        },
        script: [
          { player: 'P2', choose: '/^Cast Scenario Purge/', targets: ['Scenario Bear'] },
          p1('/^Vanishing: /'),
        ],
        expect: [
          battlefield({ lacks: ['Scenario Bear', 'Vanishing'] }),
          { zone: { player: 'P1', zone: 'graveyard', lacks: ['Scenario Bear', 'Vanishing'] } },
        ],
      }),
    ).toEqual([]);
  });
});

describe('ward costs', () => {
  it("Sigarda does not stop her controller from sacrificing for Vein Ripper's ward", () => {
    const targets = (player: string) => ({
      player: 'P2',
      choose: 'Targets for Vein Ripper',
      targets: [player],
    });
    expect(
      play('Vein Ripper', {
        seats: {
          P1: {
            battlefield: ['Plains', 'Sigarda, Host of Herons', 'Scenario Bear'],
            hand: ['Scenario Purge'],
          },
          P2: { battlefield: ['Vein Ripper'] },
        },
        script: [
          p1('/^Cast Scenario Purge/', ['Vein Ripper']),
          p1('/^Sacrifice a creature/'),
          p1('/Scenario Bear/'),
          targets('P1'),
          targets('P1'),
        ],
        expect: [
          { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Bear'] } },
          { zone: { player: 'P2', zone: 'graveyard', has: ['Vein Ripper'] } },
          battlefield({ has: ['Sigarda, Host of Herons'] }),
        ],
      }),
    ).toEqual([]);
  });
});

describe("can't attack or block unless", () => {
  const attacks = (name: string, seats: Record<string, unknown>, damage: number) => {
    const run = () =>
      play(name, {
        ...combat,
        seats,
        script: [p1('Declare attackers', ['P2'])],
        expect: [life('P2', 40 - damage)],
      });
    return run;
  };

  it('Lupine Prototype waits for a player with no cards in hand', () => {
    const everyone = (p3: string[]) => ({
      P1: { battlefield: ['Lupine Prototype'], hand: ['Forest'] },
      P2: { hand: ['Forest'] },
      P3: { hand: p3 },
      P4: { hand: ['Forest'] },
    });
    expect(attacks('Lupine Prototype', everyone([]), 5)()).toEqual([]);
    expect(attacks('Lupine Prototype', everyone(['Forest']), 5)).toThrow(/unused step/);
  });

  it('Technodrome waits for 6 power', () => {
    const board = (count: number) => ({
      P1: { battlefield: [{ card: 'Technodrome', counters: { '+1/+1': count } }] },
    });
    expect(attacks('Technodrome', board(3), 6)()).toEqual([]);
    expect(attacks('Technodrome', board(2), 5)).toThrow(/unused step/);
  });
});

describe('creature-type and evasion subjects', () => {
  it('Sporecrown Thallid grows other Fungi you control', () => {
    expect(
      play('Mana Reflection', {
        seats: {
          P1: { battlefield: ['Scenario Thallid', 'Scenario Fungus', 'Scenario Elf'] },
          P2: { battlefield: ['Scenario Fungus'] },
        },
        script: [],
        expect: [
          { stats: { card: 'Scenario Fungus', power: 2, toughness: 2, player: 'P1' } },
          { stats: { card: 'Scenario Elf', power: 1, toughness: 1 } },
          { stats: { card: 'Scenario Thallid', power: 2, toughness: 2 } },
          { stats: { card: 'Scenario Fungus', power: 1, toughness: 1, player: 'P2' } },
        ],
      }),
    ).toEqual([]);
  });
});
