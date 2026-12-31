/**
 * Golden Guardian // Gold-Forge Garrison (transformed returns and single activated and static lines): its clauses as scenarios in ../scenarios/golden-guardian-gold-forge-garrison.json, driven through
 * the production engine. A script that meets a decision it does not expect fails the run, and the
 * run is asserted, so that fails the test on an `expect`.
 */
import { describe, expect, it } from 'vitest';
import {
  loadScenarioFile,
  runScenario,
  scenarioFailures,
  type ScenarioRun,
} from '../scenario/runner';

const file = loadScenarioFile(
  new URL('../scenarios/golden-guardian-gold-forge-garrison.json', import.meta.url),
);

describe('Golden Guardian // Gold-Forge Garrison', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});
