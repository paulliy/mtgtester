/**
 * Blood Celebrant: its "{B}, Pay 1 life: Add one mana of any color" pays for
 * both colors of a spell, as a scenario in ../scenarios/blood-celebrant.json, driven
 * through the production engine. A script that meets a decision it does not expect fails the run.
 */
import { describe, expect, it } from 'vitest';
import {
  loadScenarioFile,
  runScenario,
  scenarioFailures,
  type ScenarioRun,
} from '../scenario/runner';

const file = loadScenarioFile(new URL('../scenarios/blood-celebrant.json', import.meta.url));

describe('Blood Celebrant', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});
