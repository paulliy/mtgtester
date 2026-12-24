/**
 * Batch 25 readings:
 * - Eerie: "Whenever an enchantment you control enters and whenever you fully unlock a Room"
 *   (CR 709.5i): the enters head plus a `fullyUnlocksRoom` player event, queued when a Room you
 *   control that had one door unlocked gets the other.
 * - Valiant: "Whenever this creature becomes the target of a spell or ability you control for the
 *   first time each turn": `targetedBy: 'yoursFirstTimeEachTurn'`, recorded on the object.
 * - "You may discard a card. If you do, draw a card." as a trigger body (`mayDiscardThenDraw`):
 *   no discard, no draw (CR 608.2c). Quicksmith Genius's compiled patch is retired for it.
 * - "Exile target …, then return it … with a +1/+1 counter on it" (Daydream): the returning
 *   object enters with the counter (CR 614.1c).
 * - With a self subject, "it gets +X/+Y until end of turn" is the source (Nettle Guard).
 * The normal cast paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { loadScenarioFile, runScenario, scenarioFailures } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch25-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

describe('batch 25', () => {
  it('batch25-parse', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.unmodeledReasons, card.name).toEqual([]);
    }
    const tamer = interpretCard(
      fixture.cards.find(({ card }) => card.name === 'Gremlin Tamer')!.card,
    );
    expect(tamer.triggers.map((ability) => ability.trigger?.when)).toEqual([
      'enters',
      'fullyUnlocksRoom',
    ]);
  });

  it('batch25-rummage-empty-hand-draws-nothing', () => {
    // With no card to discard, "if you do" is false and nothing is drawn.
    const file = loadScenarioFile(new URL('./scenarios/akki-ronin.json', import.meta.url));
    const base = file.scenarios[0]!;
    const entry = {
      ...base,
      seats: {
        ...base.seats,
        P1: { ...base.seats.P1!, hand: [] },
      },
      script: [base.script[0]!],
      expect: [
        { zone: { player: 'P1' as const, zone: 'hand' as const, lacks: ['Scenario Ogre'] } },
        { life: { player: 'P2' as const, equals: 39 } },
      ],
    };
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('batch25-rummage-prompt-says-how-many-cards', () => {
    const base = loadScenarioFile(new URL('./scenarios/akki-ronin.json', import.meta.url));
    const file = {
      ...base,
      supportCards: [
        ...base.supportCards!,
        {
          name: 'Scenario Smelter',
          typeLine: 'Artifact',
          manaCost: '{R}',
          oracleText:
            'When this artifact enters, you may discard a card. If you do, draw two cards.',
        },
      ],
    };
    const entry = {
      ...base.scenarios[0]!,
      seats: {
        P1: {
          hand: ['Scenario Smelter', 'Scenario Study'],
          libraryTop: ['Scenario Ogre', 'Scenario Bear'],
          battlefield: ['Mountain'],
        },
        P2: {},
      },
      script: [
        { player: 'P1' as const, choose: 'Cast Scenario Smelter' },
        {
          player: 'P1' as const,
          prompt: 'If you do, draw 2 cards.',
          choose: 'Discard Scenario Study',
        },
      ],
      expect: [
        {
          zone: {
            player: 'P1' as const,
            zone: 'hand' as const,
            has: ['Scenario Ogre', 'Scenario Bear'],
          },
        },
      ],
    };
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('batch25-trample-prompt-names-a-lone-blocker', () => {
    const file = loadScenarioFile(new URL('./scenarios/the-reaver-cleaver.json', import.meta.url));
    const base = file.scenarios.find((s) => s.id === 'reaver-cleaver-tramples-past-a-blocker')!;
    const entry = {
      ...base,
      script: base.script.map((step) =>
        step.split === undefined
          ? step
          : { ...step, prompt: 'is blocked by Scenario Wall: divide' },
      ),
    };
    expect(entry.script.filter((step) => step.prompt !== undefined)).toHaveLength(1);
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('batch25-daydream-only-your-creatures', () => {
    // With only an opponent's creature on the battlefield, Daydream has no legal target, so the
    // cast is never offered.
    const file = loadScenarioFile(new URL('./scenarios/daydream.json', import.meta.url));
    const base = file.scenarios[0]!;
    const entry = {
      ...base,
      seats: {
        P1: { hand: ['Daydream'], battlefield: ['Plains'] },
        P2: { battlefield: ['Scenario Bear'] },
      },
    };
    expect(() => runScenario(file, entry)).toThrow(/unused step/);
  });
});
