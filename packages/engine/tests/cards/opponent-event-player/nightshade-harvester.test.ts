/** Nightshade Harvester: "that player" is the opponent who controls the permanent. Scenarios in ../../scenarios/nightshade-harvester.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';

const file = loadScenarioFile(
  new URL('../../scenarios/nightshade-harvester.json', import.meta.url),
);

describe('Nightshade Harvester', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });
});
