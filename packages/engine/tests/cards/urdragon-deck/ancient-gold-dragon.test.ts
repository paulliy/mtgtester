/**
 * Ancient Gold Dragon (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/ancient-gold-dragon.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/ancient-gold-dragon.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Ancient Gold Dragon', () => {
  it.todo('clause 1: Flying');
  it.todo('clause 1, negative: when this line must not act');
  it.todo(
    'clause 2: Whenever this creature deals combat damage to a player, roll a d20. You create a number of 1/1 blue Faerie Dragon creature tokens with flying equal to the result.',
  );
  it.todo('clause 2, negative: when this line must not act');
});
