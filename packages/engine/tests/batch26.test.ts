/**
 * Batch 26 readings:
 * - "Prevent all combat damage that would be dealt to attacking creatures you control" (Dolmen
 *   Gate), "… to and dealt by this creature" (Fog Bank), "Prevent all damage that would be dealt
 *   to creature tokens you control" (Emmara Tandris): a `preventDamage` rule static, a CR 615
 *   prevention effect read as the damage would be dealt.
 * - "Counter target spell unless its controller pays {2}. If they do, surveil 2." (Don't Make a
 *   Sound): `counterUnlessControllerPays.ifPaid`, done only if the payment was made.
 * - "Exile it at the beginning of the next end step" after creating a token (Daring Piracy): a
 *   delayed trigger per created token, remembered by object (CR 603.7).
 * - "That token gains haste until end of turn" after creating a token (Siege-Gang Lieutenant,
 *   Krenko, Baron of Tin Street): `grantCreatedTokensKeywordUntilEot`, covering every token of the
 *   creation event (a replacement's additional token included, CR 614.1c). Loyal Apprentice's
 *   hand-written override is deleted for it.
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { THOPTER_1_1_FLYING } from '../src/cards/tokens';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch26-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const card = (name: string) => fixture.cards.find((entry) => entry.card.name === name)!.card;

describe('batch 26', () => {
  it('batch26-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch26-loyal-apprentice-reads-as-its-old-override', () => {
    // The deleted override authored `{ ...THOPTER_1_1_FLYING, grantHasteUntilEot: true }` behind
    // a controls-your-commander condition; the interpreter reads the same token, then grants haste
    // to every token of the creation event (a replacement's extra token included).
    const def = interpretCard(card('Loyal Apprentice'));
    expect(def.triggers).toHaveLength(1);
    const trigger = def.triggers[0]!;
    expect(trigger.trigger).toMatchObject({
      when: 'beginningOfCombat',
      player: 'you',
      condition: { kind: 'controlsYourCommander' },
    });
    const create = trigger.effects[0] as { op: string; spec: Record<string, unknown> };
    expect(trigger.effects).toHaveLength(2);
    expect(create.op).toBe('createToken');
    expect(create.spec).toMatchObject(THOPTER_1_1_FLYING);
    expect(trigger.effects[1]).toEqual({
      op: 'grantCreatedTokensKeywordUntilEot',
      keyword: 'haste',
    });
  });

  it('batch26-fog-bank-blocks-and-survives', () => {
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Fog Bank',
        supportCards: [
          {
            name: 'Scenario Ogre',
            typeLine: 'Creature — Ogre',
            manaCost: '{2}{R}',
            power: '3',
            toughness: '3',
          },
        ],
        scenarios: [
          {
            id: 'fog-bank-blocks',
            title: 'Fog Bank: combat damage to it is prevented',
            clauses: [3],
            instructions: ["On P2's turn, P2's Scenario Ogre attacks P1; Fog Bank blocks it."],
            expectedOutcome: 'Fog Bank survives the 3 damage.',
            turn: { player: 'P2' },
            continue: { throughCombat: true },
            seats: {
              P1: { battlefield: ['Fog Bank'] },
              P2: { battlefield: ['Scenario Ogre'] },
            },
            script: [
              { player: 'P2', choose: 'Declare attackers', targets: ['P1'] },
              { player: 'P1', choose: 'Declare blockers', targets: ['Scenario Ogre'] },
            ],
            expect: [
              { zone: { player: 'P1', zone: 'battlefield', has: ['Fog Bank'] } },
              { life: { player: 'P1', equals: 40 } },
            ],
          },
        ],
      },
      'Fog Bank',
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });
  it('batch26-allenal-soldier-gains-haste-and-is-exiled', () => {
    // Queen Allenal's Soldier joins the modified creation event (CR 614.1c), so Krenko's "It
    // gains haste" and Daring Piracy's "Exile it at the beginning of the next end step" reach it.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Krenko, Baron of Tin Street',
        supportCards: [{ name: 'Scenario Bauble', typeLine: 'Artifact', manaCost: '{1}' }],
        scenarios: [
          {
            id: 'allenal-haste',
            title: 'Krenko with Queen Allenal: the Soldier has haste too',
            clauses: [2, 3],
            instructions: ['Sacrifice the Bauble to Krenko, pay {R}, and attack with the tokens.'],
            expectedOutcome: 'The Goblin (2/2) and the Soldier (1/1) both attack: P2 takes 3.',
            continue: { throughCombat: true },
            seats: {
              P1: {
                battlefield: [
                  'Krenko, Baron of Tin Street',
                  'Scenario Bauble',
                  'Mountain',
                  { card: 'Queen Allenal of Ruadach', tapped: true },
                ],
              },
              P2: {},
            },
            script: [
              { player: 'P1', choose: '/Sacrifice an artifact/' },
              { player: 'P1', choose: '/^Pay \\{R\\}/' },
              { player: 'P1', choose: 'Declare attackers', targets: ['P2', 'P2'] },
            ],
            expect: [{ life: { player: 'P2', equals: 37 } }],
          },
        ],
      },
      'Krenko, Baron of Tin Street',
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);

    const piracy = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Daring Piracy',
        scenarios: [
          {
            id: 'allenal-exile',
            title: 'Daring Piracy with Queen Allenal: the Soldier is exiled too',
            clauses: [1],
            instructions: ['Go to combat, then pass to the end step.'],
            expectedOutcome: 'Both the Pirate and the Soldier are gone after the end step.',
            continue: { throughCombat: true, toPostcombatMain: true, toEndStep: true },
            seats: {
              P1: {
                battlefield: ['Daring Piracy', { card: 'Queen Allenal of Ruadach', tapped: true }],
              },
              P2: {},
            },
            script: [
              { player: 'P1', choose: 'Declare attackers', targets: ['P2'] },
              { player: 'P1', choose: '/Exile Pirate/' },
            ],
            expect: [
              { event: { type: 'tokenCreated', payload: 'Soldier', count: 1 } },
              { zone: { player: 'P1', zone: 'battlefield', lacks: ['Pirate', 'Soldier'] } },
            ],
          },
        ],
      },
      'Daring Piracy',
    );
    const piracyEntry = piracy.scenarios[0]!;
    expect(scenarioFailures(runScenario(piracy, piracyEntry), piracyEntry)).toEqual([]);
  });

  it('batch26-uncounterable-target-still-offers-payment', () => {
    // CR 118.12a: "unless" offers an optional payment; a spell that can't be countered still lets
    // its controller pay, and Don't Make a Sound's "If they do, surveil 2" then happens.
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: "Don't Make a Sound",
        supportCards: [
          {
            name: 'Scenario Stubborn Bear',
            typeLine: 'Creature — Bear',
            manaCost: '{1}{G}',
            oracleText: "This spell can't be countered.",
            power: '2',
            toughness: '2',
          },
          {
            name: 'Scenario Page',
            typeLine: 'Sorcery',
            manaCost: '{U}',
            oracleText: 'Draw a card.',
          },
        ],
        scenarios: [
          {
            id: 'uncounterable-paid',
            title: "Don't Make a Sound: paying for a spell that can't be countered still surveils",
            clauses: [1],
            instructions: ['P2 casts the Stubborn Bear; P1 responds; P2 pays {2}; P1 surveils.'],
            expectedOutcome: 'The Bear resolves and P1 mills Scenario Page with the surveil.',
            turn: { player: 'P2' },
            seats: {
              P1: {
                hand: ["Don't Make a Sound"],
                libraryTop: ['Scenario Page'],
                battlefield: ['Island', 'Island'],
              },
              P2: {
                hand: ['Scenario Stubborn Bear'],
                battlefield: ['Forest', 'Forest', 'Forest', 'Forest'],
              },
            },
            script: [
              { player: 'P2', choose: '/^Cast Scenario Stubborn Bear/' },
              {
                player: 'P1',
                choose: "/^Cast Don't Make a Sound/",
                targets: ['Scenario Stubborn Bear'],
              },
              { player: 'P2', choose: 'Pay {2}' },
              { player: 'P1', choose: 'Put Scenario Page into your graveyard' },
              { player: 'P1', choose: 'Keep Forest on top' },
            ],
            expect: [
              { zone: { player: 'P2', zone: 'battlefield', has: ['Scenario Stubborn Bear'] } },
              { zone: { player: 'P1', zone: 'graveyard', has: ['Scenario Page'] } },
            ],
          },
        ],
      },
      "Don't Make a Sound",
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });
});
