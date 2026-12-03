/** Dracogenesis (urdragon-deck batch): scenarios in ../../scenarios/dracogenesis.json. */
import { describe, expect, it } from 'vitest';
import { buildCardScenario } from '../../../src/testing/card-scenario';
import {
  loadScenarioFile,
  resolveScenarioCard,
  runScenario,
  scenarioFailures,
} from '../../scenario/runner';
import { offeredAfter } from './drive';

const file = loadScenarioFile(new URL('../../scenarios/dracogenesis.json', import.meta.url));

/**
 * P1's first priority actions with Scenario Fire Dragon as their commander in the command zone,
 * already cast `previousCasts` times, beside Dracogenesis and `wastes` Wastes.
 */
function commanderOptions(previousCasts: number, wastes: number): string[] {
  const base = file.scenarios.find((entry) => entry.id === 'draco-not-for-others')!;
  const scenario = {
    ...base,
    id: `draco-commander-${previousCasts}-${wastes}`,
    seats: {
      P1: {
        battlefield: ['Dracogenesis', 'Scenario Lever', ...Array<string>(wastes).fill('Wastes')],
      },
    },
  };
  const { engine } = buildCardScenario(file, scenario, resolveScenarioCard, {
    gameId: scenario.id,
    strictInvariants: true,
    commanders: { P1: ['Scenario Fire Dragon'] },
  });
  const p1 = engine.getState().players.find((player) => player.id === 'P1')!;
  const commander = p1.commandZone.find((card) => card.name === 'Scenario Fire Dragon');
  // The engine's command-zone objects carry their stable card id, which keys the cast count.
  if (commander === undefined || !('cardId' in commander) || typeof commander.cardId !== 'string')
    return [];
  p1.commanderCastCount[commander.cardId] = previousCasts;
  for (let count = 0; count < 50; count++) {
    const advanced = engine.advance();
    if (advanced.kind === 'gameOver') return [];
    if (advanced.kind === 'continue') continue;
    if (advanced.request.decidingPlayer === 'P1')
      return advanced.request.legalActions.map((action) => action.description);
    const pass = advanced.request.legalActions.find((action) => action.type === 'pass');
    engine.submit({
      requestId: advanced.request.requestId,
      actionId: (pass ?? advanced.request.legalActions[0]!).id,
    });
  }
  return [];
}

describe('Dracogenesis', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('draco-wurm-not-offered — with no lands, a non-Dragon spell is not castable', () => {
    const offered = offeredAfter(file, 'draco-not-for-others');
    expect(offered.some((text) => /Scenario Lever/.test(text))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scenario Wurm'))).toBe(false);
  });

  it("draco-opponents-not-offered — an opponent's Dracogenesis offers you no free cast", () => {
    const offered = offeredAfter(file, 'draco-opponents-own');
    expect(offered.some((text) => /Scenario Lever/.test(text))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scenario Fire Dragon'))).toBe(false);
  });

  it('draco-commander-free — a Dragon commander with no tax is cast for nothing', () => {
    const offered = commanderOptions(0, 0);
    expect(offered.filter((text) => text.startsWith('Cast Scenario Fire Dragon'))).toEqual([
      expect.stringMatching(/without paying its mana cost/),
    ]);
  });

  it('draco-commander-tax-still-paid — commander tax is still owed on a free cast', () => {
    // Cast once before: {2} of tax. With no lands it can't be paid; with two Wastes it can.
    expect(
      commanderOptions(1, 0).some((text) => text.startsWith('Cast Scenario Fire Dragon')),
    ).toBe(false);
    const offered = commanderOptions(1, 2).filter((text) =>
      text.startsWith('Cast Scenario Fire Dragon'),
    );
    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatch(/without paying its mana cost/);
    expect(offered[0]).toMatch(/commander tax \{2\}/);
  });
});
