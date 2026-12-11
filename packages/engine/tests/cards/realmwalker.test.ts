/**
 * Realmwalker (card coverage batch 12): its clauses as scenarios in
 * ../scenarios/realmwalker.json, driven through the production engine. A script that meets a decision it
 * does not expect fails the run, and the run is asserted, so that fails the test on an `expect`.
 */
import { describe, expect, it } from 'vitest';
import {
  loadScenarioFile,
  runScenario,
  scenarioFailures,
  type ScenarioRun,
} from '../scenario/runner';

const file = loadScenarioFile(new URL('../scenarios/realmwalker.json', import.meta.url));

describe('Realmwalker', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});

describe('Realmwalker: a card of another type is not offered from the top', () => {
  it('realmwalker-other-type-stays: no "Cast Scenario Bear" action exists after naming Shapeshifter', () => {
    const entry = file.scenarios.find(
      (scenario) => scenario.id === 'realmwalker-other-type-stays',
    )!;
    const attempt = {
      ...entry,
      script: [...entry.script, { player: 'P1' as const, choose: '/^Cast Scenario Bear/' }],
    };
    expect(() => runScenario(file, attempt)).toThrow(/ended with 1 unused step/);
  });
});
