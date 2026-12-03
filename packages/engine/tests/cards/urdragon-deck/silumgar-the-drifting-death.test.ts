/** Silumgar, the Drifting Death (urdragon-deck batch): scenarios in ../../scenarios/silumgar-the-drifting-death.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';

const file = loadScenarioFile(
  new URL('../../scenarios/silumgar-the-drifting-death.json', import.meta.url),
);

describe('Silumgar, the Drifting Death', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('silumgar-shrink-not-optional — the trigger asks no "you may" question', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'silumgar-attacks')!;
    const { stoppedAt } = runScenario(file, scenario, { stopAtChoice: true });
    expect(stoppedAt?.decisionType ?? 'priority').toBe('priority');
  });
});
