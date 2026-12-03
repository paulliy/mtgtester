/** Scion of Draco (urdragon-deck batch): scenarios in ../../scenarios/scion-of-draco.json. */
import { describe, expect, it } from 'vitest';
import {
  firstDecisionOf,
  loadScenarioFile,
  runScenario,
  scenarioFailures,
} from '../../scenario/runner';
import { offeredAfter } from './drive';

const file = loadScenarioFile(new URL('../../scenarios/scion-of-draco.json', import.meta.url));

describe('Scion of Draco', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('draco-domain-counts-types-once-not-castable — four Plains and an Island leave it at {8}', () => {
    const offered = offeredAfter(file, 'draco-domain-counts-types-once');
    expect(offered.some((text) => text.startsWith('Pass priority'))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scion of Draco'))).toBe(false);
  });

  it("draco-domain-opponent-lands-not-castable — an opponent's lands give no reduction", () => {
    const offered = offeredAfter(file, 'draco-domain-opponent-lands');
    expect(offered.some((text) => text.startsWith('Pass priority'))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scion of Draco'))).toBe(false);
  });

  it.each([
    ['draco-domain-five-castable', 'draco-domain-five'],
    ['draco-domain-two-castable', 'draco-domain-two'],
  ])('%s — the reduced cost is offered', (_id, scenarioId) => {
    const scenario = file.scenarios.find((entry) => entry.id === scenarioId)!;
    const offered =
      firstDecisionOf(file, scenario, 'P1')?.legalActions.map((action) => action.description) ?? [];
    expect(offered.some((text) => text.startsWith('Cast Scion of Draco'))).toBe(true);
  });
});
