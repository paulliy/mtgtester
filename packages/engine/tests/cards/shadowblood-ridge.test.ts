/**
 * Shadowblood Ridge: its black mana goes on through Blood Celebrant to pay for a
 * white pip, as a scenario in ../scenarios/shadowblood-ridge.json, driven
 * through the production engine. A script that meets a decision it does not expect fails the run.
 */
import { describe, expect, it } from 'vitest';
import {
  loadScenarioFile,
  runScenario,
  scenarioFailures,
  type ScenarioRun,
} from '../scenario/runner';

const file = loadScenarioFile(new URL('../scenarios/shadowblood-ridge.json', import.meta.url));

describe('Shadowblood Ridge', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});
