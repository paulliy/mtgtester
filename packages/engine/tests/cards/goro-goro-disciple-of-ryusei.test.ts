/**
 * Goro-Goro, Disciple of Ryusei (scaling costs, combat rules and Aura conditions batch): its clauses as scenarios in ../scenarios/goro-goro-disciple-of-ryusei.json, driven through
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
  new URL('../scenarios/goro-goro-disciple-of-ryusei.json', import.meta.url),
);

describe('Goro-Goro, Disciple of Ryusei', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});
