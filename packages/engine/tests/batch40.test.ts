/**
 * Batch 40 readings:
 * - Eldrazi Spawn and Scion tokens: "create a 0/1 colorless Eldrazi Spawn creature token. It has
 *   \"Sacrifice this token: Add {C}.\"" (Nest Invader) and "They have …" for several tokens
 *   (Spawning Bed). The quoted mana ability is part of the token (CR 111.4).
 * - "Exile this card from your graveyard" activated abilities, now with targets (Spectral Steel).
 *   Targets are chosen before costs are paid (CR 602.2b); "another target" excludes the card.
 * - "non-<subtype>" trigger subjects (Wildwood Scourge's "another non-Hydra creature").
 * - "that much" after "one or more +1/+1 counters are put on …" is the number of those counters
 *   put on at once (Shalai and Hallar).
 * Each feature's normal path is in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch40-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Creature — Elf', types = ['Creature']) =>
  interpretCard({
    ...pinned('Nest Invader'),
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
    subtypes: [],
    manaCost: '{G}',
  } as OracleCard);

const bear = {
  name: 'Scenario Bear',
  typeLine: 'Creature — Bear',
  manaCost: '{1}{G}',
  power: '2',
  toughness: '2',
};
const ogre = {
  name: 'Scenario Ogre',
  typeLine: 'Creature — Ogre',
  manaCost: '{2}{R}',
  power: '3',
  toughness: '3',
};
const growth = {
  name: 'Scenario Growth',
  typeLine: 'Sorcery',
  manaCost: '{G}',
  oracleText: 'Put a +1/+1 counter on target creature.',
};
const wither = {
  name: 'Scenario Wither',
  typeLine: 'Sorcery',
  manaCost: '{G}',
  oracleText: 'Put a -1/-1 counter on target creature.',
};
const blade = {
  name: 'Scenario Blade',
  typeLine: 'Artifact — Equipment',
  manaCost: '{1}',
  oracleText: 'Equipped creature gets +1/+0.\nEquip {1}',
};

/** Run one inline scenario for `card` through the production engine; return its failures. */
function play(
  card: string,
  scenario: { seats: unknown; script: unknown[]; expect: unknown[] },
  supportCards: unknown[] = [bear],
): string[] {
  const entry = {
    id: 'inline',
    title: `${card}: inline`,
    clauses: [1],
    instructions: ['inline'],
    expectedOutcome: 'inline',
    ...scenario,
  };
  const file = parseCardScenarioFile(
    { schemaVersion: 1, card, supportCards, scenarios: [entry] },
    'batch40.test.ts',
  );
  const parsed = file.scenarios[0]!;
  return scenarioFailures(runScenario(file, parsed), parsed);
}

describe('batch 40', () => {
  it('batch40-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('spectral-steel-cannot-target-itself — alone in the graveyard, its ability is not offered', () => {
    expect(() =>
      play('Spectral Steel', {
        seats: { P1: { graveyard: ['Spectral Steel'], battlefield: ['Plains', 'Plains'] } },
        script: [{ player: 'P1', choose: '/Return another target Aura or Equipment card/' }],
        expect: [],
      }),
    ).toThrow(/unused step/);
  });

  it('spectral-steel-returns-equipment — an Equipment card is a legal target too', () => {
    expect(
      play(
        'Spectral Steel',
        {
          seats: {
            P1: {
              graveyard: ['Spectral Steel', 'Scenario Blade'],
              battlefield: ['Plains', 'Plains'],
            },
          },
          script: [
            {
              player: 'P1',
              choose: '/Return another target Aura or Equipment card/',
              targets: ['Scenario Blade'],
            },
          ],
          expect: [
            { zone: { player: 'P1', zone: 'hand', has: ['Scenario Blade'] } },
            { zone: { player: 'P1', zone: 'exile', has: ['Spectral Steel'] } },
          ],
        },
        [blade],
      ),
    ).toEqual([]);
  });

  it('spectral-steel-needs-its-mana — with one Plains, the {1}{W} ability is not offered', () => {
    expect(() =>
      play(
        'Spectral Steel',
        {
          seats: {
            P1: { graveyard: ['Spectral Steel', 'Scenario Blade'], battlefield: ['Plains'] },
          },
          script: [{ player: 'P1', choose: '/Return another target Aura or Equipment card/' }],
          expect: [],
        },
        [blade],
      ),
    ).toThrow(/unused step/);
  });

  it('wildwood-scourge-counter-on-itself-no-trigger — a counter on Wildwood Scourge itself does not trigger it', () => {
    expect(
      play(
        'Wildwood Scourge',
        {
          seats: {
            P1: {
              hand: ['Scenario Growth'],
              battlefield: [{ card: 'Wildwood Scourge', counters: { '+1/+1': 1 } }, 'Forest'],
            },
          },
          script: [
            { player: 'P1', choose: '/^Cast Scenario Growth/', targets: ['Wildwood Scourge'] },
          ],
          expect: [
            { counters: { card: 'Wildwood Scourge', counter: '+1/+1', equals: 2, player: 'P1' } },
          ],
        },
        [growth],
      ),
    ).toEqual([]);
  });

  it('shalai-and-hallar-minus-counters-no-trigger — a -1/-1 counter on your creature does not trigger Shalai and Hallar', () => {
    expect(
      play(
        'Shalai and Hallar',
        {
          seats: {
            P1: {
              hand: ['Scenario Wither'],
              battlefield: ['Shalai and Hallar', 'Scenario Ogre', 'Forest'],
            },
          },
          script: [{ player: 'P1', choose: '/^Cast Scenario Wither/', targets: ['Scenario Ogre'] }],
          expect: [
            { counters: { card: 'Scenario Ogre', counter: '-1/-1', equals: 1, player: 'P1' } },
            { life: { player: 'P2', equals: 40 } },
            { life: { player: 'P3', equals: 40 } },
            { life: { player: 'P4', equals: 40 } },
          ],
        },
        [wither, ogre],
      ),
    ).toEqual([]);
  });

  it('spawning-bed-makes-three-scions — the land makes three Eldrazi Scions that each sacrifice for {C}', () => {
    expect(
      play('Spawning Bed', {
        seats: {
          P1: {
            battlefield: [
              'Spawning Bed',
              'Wastes',
              'Wastes',
              'Wastes',
              'Wastes',
              'Wastes',
              'Wastes',
            ],
          },
        },
        script: [{ player: 'P1', choose: '/Create three 1\\/1 colorless Eldrazi Scion/' }],
        expect: [
          {
            zone: {
              player: 'P1',
              zone: 'battlefield',
              has: ['Eldrazi Scion', 'Eldrazi Scion', 'Eldrazi Scion'],
            },
          },
          { zone: { player: 'P1', zone: 'graveyard', has: ['Spawning Bed'] } },
        ],
      }),
    ).toEqual([]);
  });

  it('batch40-refusals — shapes Nest Invader, Spectral Steel, Wildwood Scourge and Shalai and Hallar do not cover stay unread', () => {
    for (const text of [
      // A quoted token ability other than "Sacrifice this token: Add {C}."
      'When this creature enters, create a 0/1 colorless Eldrazi Spawn creature token. It has "Sacrifice this token: Add {C}{C}."',
      // A graveyard ability with a {T} cost or an "only once each turn" limit.
      '{2}, {T}, Exile this card from your graveyard: Draw a card.',
      'Exile this card from your graveyard: Draw a card. Activate only once each turn.',
      // A "non-" word that is not a creature type.
      'Whenever another non-Blorp creature you control dies, draw a card.',
      // "that much" with no counter kind to count.
      'Whenever one or more counters are put on a creature you control, this creature deals that much damage to any target.',
    ]) {
      expect(probe(text).unmodeledReasons, text).not.toEqual([]);
    }
  });

  it('batch40-ir', () => {
    expect(interpretCard(pinned('Nest Invader')).triggers[0]?.effects[0]).toMatchObject({
      op: 'createToken',
      spec: {
        name: 'Eldrazi Spawn',
        subtypes: ['Eldrazi', 'Spawn'],
        power: 0,
        toughness: 1,
        manaAbilities: [{ costs: [{ kind: 'sacrificeSelf' }], units: [['C']] }],
      },
    });
    expect(interpretCard(pinned('Spectral Steel')).activatedAbilities[0]).toMatchObject({
      zone: 'graveyard',
      costs: [{ kind: 'mana' }, { kind: 'exileSelfFromGraveyard' }],
    });
    expect(interpretCard(pinned('Wildwood Scourge')).triggers[0]?.trigger).toMatchObject({
      when: 'countersPut',
      counter: '+1/+1',
    });
    expect(
      JSON.stringify(interpretCard(pinned('Wildwood Scourge')).triggers[0]?.trigger),
    ).toContain('{"kind":"not","of":{"kind":"subtype","value":"Hydra"}}');
    expect(interpretCard(pinned('Shalai and Hallar')).triggers[0]?.effects[0]).toMatchObject({
      amount: { kind: 'damageDealt' },
    });
  });
});
