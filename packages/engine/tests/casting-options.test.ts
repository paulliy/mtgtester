/**
 * Ways a card may itself be cast: as though it had flash for a price or under a condition, for
 * something other than its mana cost, or with its cost reduced.
 *
 * - 118.9: an alternative cost replaces only the mana cost.
 * - 601.2b: additional and alternative costs are announced as the spell is cast.
 * - 601.3b: a condition that depends on the cast's choices is checked against those choices.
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
    readFileSync(new URL('./fixtures/casting-options-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.map((entry) => entry.card);

describe('reading the cards', () => {
  it.each(pins.map((card) => [card.name, card] as const))('%s models', (_name, card) => {
    expect(interpretCard(card).unmodeledReasons).toEqual([]);
  });

  it('near misses stay unread', () => {
    for (const text of [
      'You may cast this spell as though it had flash if you pay {U} more to cast it.\nDraw a card.',
      'You may cast this spell as though it had flash by tapping three untapped creatures you control with flying.\nDraw a card.',
      'You may cast this spell as though it had flash if X is prime.\nDraw a card.',
      "If you control a Forest, rather than pay this spell's mana cost, you may have target player gain 3 life.\nDraw a card.",
      "You may discard an Island card and two other cards rather than pay this spell's mana cost.\nDraw a card.",
      'As an additional cost to cast this spell, reveal a Dinosaur card from your graveyard or pay {1}.\nDraw a card.',
      'As an additional cost to cast this spell, you may tap any number of untapped creatures you control. This spell costs {2} less to cast for each creature tapped this way.\nDraw a card.',
    ])
      expect(
        interpretCard(
          oracle({ name: 'Near Miss', typeLine: 'Sorcery', manaCost: '{2}{U}', oracleText: text }),
        ).modeled,
        text,
      ).toBe(false);
    expect(
      interpretCard(
        oracle({
          name: 'Near Miss',
          typeLine: 'Enchantment',
          manaCost: '{U}',
          oracleText: 'Players can spend mana of any type to cast creature spells.',
        }),
      ).modeled,
    ).toBe(false);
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
  { ...creature('Lab Giant', '{2}{G}{G}', '5') },
  { ...creature('Lab Leader', '{3}{G}{W}', '3'), typeLine: 'Legendary Creature — Human' },
  spell('Lab Trinket', 'Artifact', '{1}'),
  spell('Lab Sprout', 'Sorcery', '{G}', 'You gain 3 life.'),
  spell('Lab Jolt', 'Instant', '{1}', 'You gain 3 life.'),
  spell('Lab Bolt', 'Instant', '{R}', 'Lab Bolt deals 3 damage to target creature.'),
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
const inZone = (
  player: 'P1' | 'P2',
  zone: 'battlefield' | 'hand' | 'graveyard' | 'exile' | 'library',
  facts: { has?: string[]; lacks?: string[] },
) => ({ zone: { player, zone, ...facts } });
const events = (type: string, count: number) => ({ event: { type, count } });
/** P2's fifth turn, so P1 can act only at instant speed. */
const theirTurn = { turn: { player: 'P2' as const, number: 5 } };
const throughCombat = { continue: { throughCombat: true, toPostcombatMain: true } } as const;
/** The script asks for something the game never offers. */
const refused = (card: string, spec: Play) =>
  expect(() => play(card, spec), `${card} was allowed`).toThrow(/unused step/);

describe('casting as though it had flash', () => {
  it('timely-ward-only-commander — Timely Ward: on another turn only a commander is a legal target', () => {
    const at = (name: string) => ({
      commanders: { P1: ['Lab Leader'] },
      seats: {
        P1: {
          hand: ['Timely Ward'],
          battlefield: ['Lab Leader', 'Lab Bear', ...many('Plains', 3)],
        },
      },
      script: [p1('/^Cast Timely Ward/', [name])],
    });
    const warded = (name: string) => ({
      expect: [{ keywords: { card: name, has: ['indestructible'] } }],
    });
    play('Timely Ward', { ...theirTurn, ...at('Lab Leader'), ...warded('Lab Leader') });
    expect(() => play('Timely Ward', { ...theirTurn, ...at('Lab Bear') })).toThrow();
    // In your own main phase it's an ordinary Aura.
    play('Timely Ward', { ...at('Lab Bear'), ...warded('Lab Bear') });
  });

  it('saproling-symbiosis-main-phase — Saproling Symbiosis: in your main phase it costs only its mana cost', () => {
    const lands = (count: number) => ({
      seats: {
        P1: {
          hand: ['Saproling Symbiosis'],
          battlefield: ['Lab Bear', ...many('Forest', count)],
        },
      },
      script: [p1('/^Cast Saproling Symbiosis/')],
      expect: [events('tokenCreated', 1)],
    });
    play('Saproling Symbiosis', lands(4));
    // With mana to spare there's still only one way to cast it, so nobody overpays.
    play('Saproling Symbiosis', lands(6));
    refused('Saproling Symbiosis', { ...theirTurn, ...lands(5) });
  });

  it('rout-five-lands — Rout: five lands aren’t enough on another turn', () => {
    const lands = (count: number) => ({
      seats: { P1: { hand: ['Rout'], battlefield: ['Lab Bear', ...many('Plains', count)] } },
      script: [p1('/^Cast Rout/')],
      expect: [inZone('P1', 'graveyard', { has: ['Lab Bear', 'Rout'] })],
    });
    play('Rout', lands(5));
    refused('Rout', { ...theirTurn, ...lands(5) });
    refused('Rout', { ...theirTurn, ...lands(6) });
    play('Rout', { ...theirTurn, ...lands(7) });
  });

  it('silver-scrutiny-x-limit — Silver Scrutiny: X stops at 3 on another turn, and not in your main phase', () => {
    const drawing = (x: number) => ({
      seats: {
        P1: {
          hand: ['Silver Scrutiny'],
          battlefield: many('Island', 7),
          libraryTop: ['Forest', 'Swamp', 'Plains', 'Mountain'],
        },
      },
      script: [p1(`/^Cast Silver Scrutiny.*X ?= ?${x}/`)],
      expect: [inZone('P1', 'hand', { has: ['Forest', 'Swamp', 'Plains', 'Mountain'] })],
    });
    play('Silver Scrutiny', drawing(4));
    refused('Silver Scrutiny', { ...theirTurn, ...drawing(4) });
  });

  it("tegwylls-scouring-ground — Tegwyll's Scouring: creatures without flying can't be tapped for it", () => {
    const creatures = (names: string[]) => ({
      seats: {
        P1: { hand: ["Tegwyll's Scouring"], battlefield: [...names, ...many('Swamp', 6)] },
      },
      script: [p1("/^Cast Tegwyll's Scouring/")],
      expect: [events('tokenCreated', 3)],
    });
    refused("Tegwyll's Scouring", { ...theirTurn, ...creatures(many('Lab Bear', 3)) });
    // At sorcery speed it asks for nothing but its mana.
    play("Tegwyll's Scouring", creatures([]));
  });
});

describe('alternative costs', () => {
  it('daze-pay-one — Daze: the spell resolves when its controller pays {1}', () => {
    play('Daze', {
      ...theirTurn,
      seats: {
        P1: { hand: ['Daze'], battlefield: ['Island'] },
        P2: { hand: ['Lab Bear'], battlefield: many('Forest', 2) },
      },
      script: [p2('/^Cast Lab Bear/'), p1('/^Cast Daze/', ['Lab Bear']), p2('/^[Pp]ay/')],
      expect: [
        inZone('P2', 'battlefield', { has: ['Lab Bear'] }),
        inZone('P1', 'hand', { has: ['Island'] }),
      ],
    });
  });

  it('invigorate-needs-forest — Invigorate: without a Forest the free way isn’t offered', () => {
    refused('Invigorate', {
      seats: { P1: { hand: ['Invigorate'], battlefield: ['Lab Bear', 'Plains'] } },
      script: [p1('/^Cast Invigorate/', ['Lab Bear'])],
    });
  });

  it('foil-needs-two-cards — Foil: an Island alone isn’t enough', () => {
    const holding = (cards: string[], ...discards: ReturnType<typeof p1>[]) => ({
      ...theirTurn,
      seats: {
        P1: { hand: ['Foil', ...cards] },
        P2: { hand: ['Lab Bear'], battlefield: ['Forest'] },
      },
      script: [p2('/^Cast Lab Bear/'), p1('/^Cast Foil/', ['Lab Bear']), ...discards],
      expect: [inZone('P2', 'graveyard', { has: ['Lab Bear'] })],
    });
    refused('Foil', holding(['Island']));
    refused('Foil', holding(['Lab Trinket', 'Forest']));
    // The other card may be an Island too.
    play('Foil', holding(['Island', 'Island'], p1('/Discard Island/')));
  });

  it('gush-needs-two-islands — Gush: one Island isn’t enough', () => {
    refused('Gush', {
      seats: { P1: { hand: ['Gush'], battlefield: ['Island', 'Forest'] } },
      script: [p1('/^Cast Gush/')],
    });
  });

  it("admirals-order-raid — Admiral's Order: without an attack it costs its full {1}{U}{U}", () => {
    const lands = (count: number) => ({
      ...theirTurn,
      seats: {
        P1: { hand: ["Admiral's Order"], battlefield: many('Island', count) },
        P2: { hand: ['Lab Jolt'], battlefield: ['Forest'] },
      },
      script: [p2('/^Cast Lab Jolt/'), p1("/^Cast Admiral's Order/", ['Lab Jolt'])],
      expect: [life('P2', 40)],
    });
    refused("Admiral's Order", lands(1));
    play("Admiral's Order", lands(3));
  });

  it('abolish-needs-plains — Abolish: another land card isn’t enough', () => {
    refused('Abolish', {
      seats: { P1: { hand: ['Abolish', 'Forest'] }, P2: { battlefield: ['Lab Trinket'] } },
      script: [p1('/^Cast Abolish/', ['Lab Trinket'])],
    });
  });
});

describe('other costs', () => {
  it('vizier-creatures-only — Vizier of the Menagerie: other spells still need their own colors', () => {
    const casting = (name: string, from: 'hand' | 'libraryTop') => ({
      seats: {
        P1: {
          battlefield: ['Vizier of the Menagerie', ...many('Island', 4)],
          [from]: [name],
        },
      },
      script: [p1(`/^Cast ${name}/`)],
    });
    play('Vizier of the Menagerie', casting('Lab Giant', 'hand'));
    refused('Vizier of the Menagerie', casting('Lab Sprout', 'hand'));
    refused('Vizier of the Menagerie', casting('Lab Trinket', 'libraryTop'));
  });

  it('thunderherd-migration-no-dinosaur — Thunderherd Migration: with no Dinosaur card it costs {1} more', () => {
    const lands = (count: number) => ({
      seats: {
        P1: {
          hand: ['Thunderherd Migration', 'Lab Bear'],
          battlefield: many('Forest', count),
          libraryTop: ['Mountain'],
        },
      },
      script: [p1('/^Cast Thunderherd Migration/'), p1('/Mountain/')],
      expect: [inZone('P1', 'battlefield', { has: ['Mountain'] })],
    });
    refused('Thunderherd Migration', lands(2));
    play('Thunderherd Migration', lands(3));
  });

  it('explosive-singularity-generic — Explosive Singularity: tapped creatures never pay for {R}', () => {
    const paying = (bears: number, mountains: number) => ({
      seats: {
        P1: {
          hand: ['Explosive Singularity'],
          battlefield: [...many('Lab Bear', bears), ...many('Mountain', mountains)],
        },
      },
      script: [p1('/^Cast Explosive Singularity/', ['P2'])],
      expect: [life('P2', 30)],
    });
    play('Explosive Singularity', paying(8, 2));
    refused('Explosive Singularity', paying(9, 1));
  });

  it('rowdy-research-every-attacker — Rowdy Research: attackers count for every player, even once they are gone', () => {
    // P1's only attacker dies in combat.
    const own = (lands: number) => ({
      seats: {
        P1: { hand: ['Rowdy Research'], battlefield: ['Lab Bear', ...many('Island', lands)] },
        P2: { hand: ['Lab Bolt'], battlefield: ['Mountain'] },
      },
      script: [
        p1('Declare attackers', ['P2']),
        p2('/^Cast Lab Bolt/', ['Lab Bear']),
        p1('/^Cast Rowdy Research/'),
      ],
      ...throughCombat,
      expect: [inZone('P1', 'graveyard', { has: ['Lab Bear', 'Rowdy Research'] })],
    });
    play('Rowdy Research', own(6));
    refused('Rowdy Research', own(5));
    // P2's attackers count on their turn.
    play('Rowdy Research', {
      ...theirTurn,
      seats: {
        P1: { hand: ['Rowdy Research'], battlefield: many('Island', 5) },
        P2: { battlefield: many('Lab Bear', 2) },
      },
      script: [p2('Declare attackers', ['P1', 'P1']), p1('/^Cast Rowdy Research/')],
      ...throughCombat,
      expect: [inZone('P1', 'graveyard', { has: ['Rowdy Research'] })],
    });
  });
});

describe('a commander’s mana value', () => {
  it('majestic-genesis-command-zone — Majestic Genesis: a commander in the command zone counts', () => {
    const top = ['Lab Trinket', 'Forest', 'Lab Jolt', 'Lab Bear', 'Plains', 'Mountain'];
    play('Majestic Genesis', {
      commanders: { P1: ['Lab Leader'] },
      seats: {
        P1: { hand: ['Majestic Genesis'], battlefield: many('Forest', 8), libraryTop: top },
      },
      // Five cards, so Mountain, the sixth, isn't there to take.
      script: [
        p1('/^Cast Majestic Genesis/'),
        p1('/Lab Trinket/'),
        p1('/Lab Bear/'),
        p1('/Plains/'),
        p1('/^(?!.*Forest)(Done|Finish|Stop|Choose no more)/'),
      ],
      expect: [
        inZone('P1', 'battlefield', { has: ['Lab Trinket', 'Lab Bear', 'Plains'] }),
        inZone('P1', 'library', { has: ['Mountain', 'Lab Jolt', 'Forest'] }),
      ],
    });
  });

  it('visions-of-glory-no-commander — Visions of Glory: without a commander the flashback costs its full {8}{W}{W}', () => {
    const lands = (count: number) => ({
      seats: {
        P1: {
          graveyard: ['Visions of Glory'],
          battlefield: ['Lab Bear', ...many('Plains', count)],
        },
      },
      script: [p1('/^Cast Visions of Glory/')],
      expect: [events('tokenCreated', 1), inZone('P1', 'exile', { has: ['Visions of Glory'] })],
    });
    play('Visions of Glory', lands(10));
    refused('Visions of Glory', lands(9));
  });
});
