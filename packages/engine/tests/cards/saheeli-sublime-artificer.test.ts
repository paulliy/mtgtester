/**
 * Saheeli, Sublime Artificer: an artifact creature that was an Equipment for a turn comes off its
 * host (CR 704.5p), as a scenario in ../scenarios/saheeli-sublime-artificer.json, driven through the
 * production engine. A script that meets a decision it does not expect fails the run.
 */
import { describe, expect, it } from 'vitest';
import {
  loadScenarioFile,
  runScenario,
  scenarioFailures,
  type ScenarioRun,
} from '../scenario/runner';

const file = loadScenarioFile(
  new URL('../scenarios/saheeli-sublime-artificer.json', import.meta.url),
);

describe('Saheeli, Sublime Artificer', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    let run: ScenarioRun | undefined;
    expect(() => {
      run = runScenario(file, entry);
    }).not.toThrow();
    expect(scenarioFailures(run!, entry)).toEqual([]);
  });
});
