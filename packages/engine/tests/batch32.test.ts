/**
 * Batch 32 readings:
 * - "Whenever ~ attacks for the first time each turn" (Aurelia, Fear of Missing Out): only the
 *   subject's first declaration as an attacker this turn, part of the attack event.
 * - "After this phase, there is an additional combat phase" (CR 500.8), and "untap all creatures
 *   that attacked this turn" (Relentless Assault).
 * - "Goad each creature that player controls" (Marisi): the event player's creatures (CR 701.15).
 * - "Blue creatures you control can't be blocked" (Deepchannel Mentor): a layer 6 evasion over a
 *   mass subject; a subject read from power stays unparsed.
 * - Two-card-type trigger subjects ("an artifact or creature you control", "another creature or
 *   planeswalker you control"): one permanent of either type, one event.
 * The normal paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario } from './scenario/runner';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch32-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...fixture.cards[0]!.card,
    name: 'Probe',
    oracleId: 'probe',
    oracleText,
    typeLine,
    types,
  } as OracleCard);

describe('batch 32', () => {
  it('batch32-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('batch32-refusals', () => {
    // A layer 6 evasion whose subject is read from power (a layer 7 value) needs dependency
    // ordering, so it stays unparsed.
    expect(probe("Creatures you control with power 1 or less can't be blocked.").modeled).toBe(
      false,
    );
  });

  it("batch32-marisi-goaded-creature-can't-attack-you", () => {
    // Marisi, Breaker of the Coil: P2's goaded Scenario Ogre is offered only P3 and P4 as
    // defenders, never P1, the goading player (CR 701.15b).
    const raw = JSON.parse(
      readFileSync(new URL('./scenarios/marisi-breaker-of-the-coil.json', import.meta.url), 'utf8'),
    );
    const file = parseCardScenarioFile(raw, raw.card);
    const entry = file.scenarios[0]!;
    const attackP1 = {
      ...entry,
      script: entry.script.map((step) =>
        step.player === 'P2' && step.choose === 'Declare attackers'
          ? { ...step, targets: ['P1'] }
          : step,
      ),
    };
    expect(() => runScenario(file, attackP1)).toThrow(/matches 0 of: P3, P4/);
  });
});
