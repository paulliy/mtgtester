/** Scion of the Ur-Dragon (urdragon-deck batch): scenarios in ../../scenarios/scion-of-the-ur-dragon.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { offeredAfter } from './drive';

const file = loadScenarioFile(
  new URL('../../scenarios/scion-of-the-ur-dragon.json', import.meta.url),
);

describe('Scion of the Ur-Dragon', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('scion-offers-only-dragon-permanents — a Dragon instant and a non-Dragon are never offered', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'scion-copies-dragon')!;
    // A broken definition that throws reads as "nothing offered", a failed assertion.
    let offered = '';
    try {
      const { stoppedAt } = runScenario(
        file,
        { ...scenario, script: scenario.script.slice(0, 1), expect: [] },
        { stopAtChoice: true },
      );
      offered = (stoppedAt?.legalActions ?? []).map((action) => action.description).join(' | ');
    } catch {
      offered = '';
    }
    expect(offered).toMatch(/Scenario Fire Dragon/);
    expect(offered).not.toMatch(/Dragon Breath|Wurm/);
  });

  it('scion-copy-has-no-search — while a copy, the search ability is not offered', () => {
    const offered = offeredAfter(file, 'scion-copy-loses-ability');
    expect(offered.some((text) => /Scenario Lever/.test(text))).toBe(true);
    expect(offered.some((text) => /Search your library/.test(text))).toBe(false);
  });
});
