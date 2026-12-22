/**
 * Activation costs beyond {T}, mana and a plain sacrifice:
 * - "Return a land you control to its owner's hand" (Meloku, Quirion Ranger, Master Transmuter).
 *   Mana abilities are activated before costs are paid (CR 602.2b, 601.2g-h), so the returned land
 *   may first be tapped for mana toward the same activation.
 * - "Exile a creature card from your graveyard" / "Exile two cards from your graveyard".
 * - "Remove a counter from a … you control": any kind of counter.
 * - "Put a -1/-1 counter on this creature" (Devoted Druid), "Put a verse counter on ~" (Yisan).
 * - Wider sacrifices ("another creature or artifact", "a Forest or Plains", "of the chosen type")
 *   and "Remove three quest counters from this enchantment and sacrifice it".
 * No mana ability, spell or flashback cost reads these: nothing else can pay them.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/activation-costs-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...pinned('Devoted Druid'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

const support = [
  {
    name: 'Scenario Bear',
    typeLine: 'Creature — Bear',
    manaCost: '{G}',
    power: '2',
    toughness: '2',
  },
  { name: 'Scenario Elf', typeLine: 'Creature — Elf', manaCost: '{G}', power: '1', toughness: '1' },
  { name: 'Scenario Relic', typeLine: 'Artifact', manaCost: '{1}' },
  {
    name: 'Scenario Doubler',
    typeLine: 'Enchantment',
    manaCost: '{4}{G}',
    oracleText:
      'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.',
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
    'activation-costs.test.ts',
  );
  const entry = parsed.scenarios[0]!;
  return scenarioFailures(runScenario(parsed, entry), entry);
}

const p1 = (choose: string, targets?: string[]) => ({
  player: 'P1',
  choose,
  ...(targets === undefined ? {} : { targets }),
});

const MODELED = fixture.cards
  .map(({ card }) => card.name)
  .filter((name) => !['Wall of Roots', 'Night Soil'].includes(name));

describe('activation costs', () => {
  it.each(MODELED)('%s parses with no unread line', (name) => {
    expect(interpretCard(pinned(name)).unmodeledReasons).toEqual([]);
  });

  it('return-land-already-tapped-for-mana — Meloku the Clouded Mirror: the only land pays {1} and is then returned', () => {
    expect(
      play('Meloku the Clouded Mirror', {
        seats: { P1: { battlefield: ['Meloku the Clouded Mirror', 'Forest'] } },
        script: [p1('/^Meloku the Clouded Mirror: .*Return a land/')],
        expect: [
          { zone: { player: 'P1', zone: 'hand', has: ['Forest'] } },
          { zone: { player: 'P1', zone: 'battlefield', has: ['Illusion'], lacks: ['Forest'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('return-cost-needs-a-land — Meloku the Clouded Mirror: with no land the ability is not offered', () => {
    expect(() =>
      play('Meloku the Clouded Mirror', {
        seats: {
          P1: { battlefield: ['Meloku the Clouded Mirror'] },
          P2: { battlefield: ['Forest'] },
        },
        script: [p1('/^Meloku the Clouded Mirror: .*Return a land/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('return-cost-names-a-subtype — Wirewood Symbiote returns an Elf only, once each turn', () => {
    const seats = {
      P1: {
        battlefield: [
          'Wirewood Symbiote',
          'Scenario Elf',
          'Scenario Elf',
          { card: 'Scenario Bear', tapped: true },
        ],
      },
    };
    const untap = p1('/^Wirewood Symbiote: .*Return an Elf/', ['Scenario Bear']);
    expect(
      play('Wirewood Symbiote', {
        seats,
        script: [untap, p1('Return Scenario Elf')],
        expect: [
          { tapped: { card: 'Scenario Bear', equals: false } },
          { zone: { player: 'P1', zone: 'hand', has: ['Scenario Elf'] } },
        ],
      }),
    ).toEqual([]);
    expect(() =>
      play('Wirewood Symbiote', {
        seats,
        script: [untap, p1('Return Scenario Elf'), untap],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('return-cost-may-take-the-source — Master Transmuter may return itself and put itself back', () => {
    expect(
      play('Master Transmuter', {
        seats: { P1: { battlefield: ['Island', 'Master Transmuter'] } },
        script: [
          p1('/^Master Transmuter: .*Return an artifact/'),
          p1('/Put Master Transmuter|Master Transmuter onto/'),
        ],
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: ['Master Transmuter'] } },
          { tapped: { card: 'Master Transmuter', equals: false } },
        ],
      }),
    ).toEqual([]);
  });

  it('exile-cost-needs-enough-cards — Bearscape exiles two cards; Moorland Haunt needs a creature card', () => {
    const bearscape = p1('/^Bearscape: .*Exile two cards/');
    expect(
      play('Bearscape', {
        seats: {
          P1: {
            battlefield: ['Bearscape', 'Forest', 'Forest'],
            graveyard: ['Scenario Relic', 'Scenario Bear'],
          },
        },
        script: [bearscape, p1('Exile Scenario Bear')],
        expect: [
          { zone: { player: 'P1', zone: 'exile', has: ['Scenario Relic', 'Scenario Bear'] } },
          { zone: { player: 'P1', zone: 'battlefield', has: ['Bear'] } },
        ],
      }),
    ).toEqual([]);
    expect(() =>
      play('Bearscape', {
        seats: {
          P1: { battlefield: ['Bearscape', 'Forest', 'Forest'], graveyard: ['Scenario Bear'] },
        },
        script: [bearscape],
        expect: [],
      }),
    ).toThrow(/unused step/);
    expect(() =>
      play('Moorland Haunt', {
        seats: {
          P1: {
            battlefield: ['Moorland Haunt', 'Plains', 'Island'],
            graveyard: ['Scenario Relic'],
          },
          P2: { graveyard: ['Scenario Bear'] },
        },
        script: [p1('/^Moorland Haunt: .*Exile a creature card/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it("any-counter-not-from-a-land — O'aka, Traveling Merchant: a land's or an opponent's counter does not pay", () => {
    expect(() =>
      play("O'aka, Traveling Merchant", {
        seats: {
          P1: {
            battlefield: ["O'aka, Traveling Merchant", { card: 'Forest', counters: { charge: 1 } }],
          },
          P2: { battlefield: [{ card: 'Scenario Bear', counters: { '+1/+1': 1 } }] },
        },
        script: [p1("/^O'aka, Traveling Merchant: .*Remove a counter/")],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('counter-cost-paid-before-responses — Devoted Druid: a cost is not an effect, so an effect-only doubler adds nothing', () => {
    expect(
      play('Devoted Druid', {
        seats: {
          P1: { battlefield: ['Scenario Doubler', { card: 'Devoted Druid', tapped: true }] },
        },
        script: [p1('/^Devoted Druid: .*Untap/')],
        expect: [
          { counters: { card: 'Devoted Druid', counter: '-1/-1', equals: 1 } },
          { tapped: { card: 'Devoted Druid', equals: false } },
        ],
      }),
    ).toEqual([]);
  });

  it('counter-cost-counts-for-the-search — Yisan, the Wanderer Bard finds mana value one with its first verse counter', () => {
    expect(
      play('Yisan, the Wanderer Bard', {
        seats: {
          P1: {
            battlefield: ['Yisan, the Wanderer Bard', 'Forest', 'Forest', 'Forest'],
            libraryTop: ['Scenario Bear', 'Devoted Druid'],
          },
        },
        script: [p1('/^Yisan, the Wanderer Bard: .*verse counter/'), p1('/Scenario Bear/')],
        expect: [
          { zone: { player: 'P1', zone: 'battlefield', has: ['Scenario Bear'] } },
          { counters: { card: 'Yisan, the Wanderer Bard', counter: 'verse', equals: 1 } },
        ],
      }),
    ).toEqual([]);
  });

  it('sacrifice-another-never-itself — Stormclaw Rager alone cannot be activated', () => {
    expect(() =>
      play('Stormclaw Rager', {
        seats: { P1: { battlefield: ['Stormclaw Rager', 'Swamp'] } },
        script: [p1('/^Stormclaw Rager: .*Sacrifice another/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('sacrifice-of-the-chosen-type — Etchings of the Chosen sacrifices a creature of the type it named', () => {
    expect(
      play('Etchings of the Chosen', {
        seats: {
          P1: {
            battlefield: ['Plains', 'Swamp', 'Plains', 'Plains', 'Scenario Elf', 'Scenario Bear'],
            hand: ['Etchings of the Chosen'],
          },
        },
        script: [
          p1('/^Cast Etchings/'),
          p1('/^(Choose |Name )?Elf$/'),
          p1('/^Etchings of the Chosen: .*Sacrifice a creature/', ['Scenario Bear']),
        ],
        expect: [
          { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Elf'] } },
          { keywords: { card: 'Scenario Bear', has: ['indestructible'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('sacrifice-either-land-type — Knight of the Reliquary sacrifices a Forest or a Plains, never an Island', () => {
    expect(
      play('Knight of the Reliquary', {
        seats: {
          P1: {
            battlefield: ['Knight of the Reliquary', 'Island', 'Plains'],
            libraryTop: ['Mountain'],
          },
        },
        script: [p1('/^Knight of the Reliquary: .*Sacrifice a Forest/'), p1('/Mountain/')],
        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Island', 'Mountain'],
              lacks: ['Plains'],
            },
          },
          { stats: { card: 'Knight of the Reliquary', power: 3, toughness: 3 } },
        ],
      }),
    ).toEqual([]);
  });

  it('three-counters-needed — Khalni Heart Expedition: two quest counters do not pay', () => {
    expect(() =>
      play('Khalni Heart Expedition', {
        seats: {
          P1: { battlefield: [{ card: 'Khalni Heart Expedition', counters: { quest: 2 } }] },
        },
        script: [p1('/^Khalni Heart Expedition: .*Remove three/')],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('costs-refused-elsewhere — Wall of Roots and Night Soil stay unread, as do these costs on spells', () => {
    expect(interpretCard(pinned('Wall of Roots')).modeled).toBe(false);
    expect(interpretCard(pinned('Night Soil')).modeled).toBe(false);
    expect(probe('{T}, Exile a card from your graveyard: Add {G}.').modeled).toBe(false);
    for (const cost of [
      "return a land you control to its owner's hand",
      'exile a creature card from your graveyard',
      'remove a counter from a creature you control',
    ])
      expect(
        probe(`As an additional cost to cast this spell, ${cost}.\nDraw a card.`, 'Sorcery', [
          'Sorcery',
        ]).modeled,
        cost,
      ).toBe(false);
  });
});
