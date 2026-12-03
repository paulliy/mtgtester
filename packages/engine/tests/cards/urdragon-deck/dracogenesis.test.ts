/**
 * Dracogenesis (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/dracogenesis.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/dracogenesis.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Dracogenesis', () => {
  it.todo('clause 1: You may cast Dragon spells without paying their mana costs.');
  it.todo('clause 1, negative: when this line must not act');
});
