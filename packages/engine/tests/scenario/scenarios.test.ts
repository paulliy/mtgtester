/**
 * Every scenario file under `tests/scenarios/` runs here (ADR 0034 decision 10): built with
 * strict invariants, driven by its script, and held to its expectations.
 */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures, type ScenarioRun } from './runner';

const directory = new URL('../scenarios/', import.meta.url);
const files = readdirSync(directory)
  .filter((name) => name.endsWith('.json'))
  .sort();

/** Text no player should ever read: an object id, a leaked field name, or a sentence joined wrong. */
const GARBLED =
  /\bo-\d+\b|undefined|\[object|manaSplit|combatDamageSplit|\b(the|a|to|of) \1\b|(?<!\.)\.\.(?!\.)|may pay [^.]*\. Pay it|\ba (?=[AEIO][a-z])|1 of 1\b/;

function garbledText(run: ScenarioRun): string[] {
  return run.answered
    .flatMap(({ request }) => [
      request.prompt,
      ...request.legalActions.map((action) => action.description),
    ])
    .filter((text) => GARBLED.test(text));
}

describe.each(files)('%s', (name) => {
  const file = loadScenarioFile(new URL(name, directory));
  it.each(file.scenarios.map((scenario) => [scenario.id, scenario] as const))(
    '%s',
    (_id, scenario) => {
      const run = runScenario(file, scenario);
      expect(scenarioFailures(run, scenario)).toEqual([]);
      expect(garbledText(run)).toEqual([]);
    },
  );
});
