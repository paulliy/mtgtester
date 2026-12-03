/**
 * Scion of Draco (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/scion-of-draco.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/scion-of-draco.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Scion of Draco', () => {
  it.todo(
    'clause 1: Domain — This spell costs {2} less to cast for each basic land type among lands you control.',
  );
  it.todo('clause 1, negative: when this line must not act');
  it.todo('clause 2: Flying');
  it.todo('clause 2, negative: when this line must not act');
  it.todo(
    "clause 3: Each creature you control has vigilance if it's white, hexproof if it's blue, lifelink if it's black, first strike if it's red, and trample if it's green.",
  );
  it.todo('clause 3, negative: when this line must not act');
});
