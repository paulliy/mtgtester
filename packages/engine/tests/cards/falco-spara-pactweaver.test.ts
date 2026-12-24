/**
 * Falco Spara, Pactweaver (power and toughness that follow a value or switch, entering as something else, and casting from exile or the top of the library): its clauses as scenarios in ../scenarios/falco-spara-pactweaver.json, driven through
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

const file = loadScenarioFile(new URL('../scenarios/falco-spara-pactweaver.json', import.meta.url));

describe('Falco Spara, Pactweaver', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});
