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
 *   Krenko, Baron of Tin Street): the token spec's `grantHasteUntilEot`. Loyal Apprentice's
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
    // a controls-your-commander condition; the interpreter reads the same.
    const def = interpretCard(card('Loyal Apprentice'));
    expect(def.triggers).toHaveLength(1);
    const trigger = def.triggers[0]!;
    expect(trigger.trigger).toMatchObject({
      when: 'beginningOfCombat',
      player: 'you',
      condition: { kind: 'controlsYourCommander' },
    });
    const create = trigger.effects[0] as { op: string; spec: Record<string, unknown> };
    expect(trigger.effects).toHaveLength(1);
    expect(create.op).toBe('createToken');
    expect(create.spec).toMatchObject({ ...THOPTER_1_1_FLYING, grantHasteUntilEot: true });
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
});
