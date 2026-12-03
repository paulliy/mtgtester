/**
 * Silumgar, the Drifting Death (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/silumgar-the-drifting-death.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/silumgar-the-drifting-death.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Silumgar, the Drifting Death', () => {
  it.todo('clause 1: Flying, hexproof');
  it.todo('clause 1, negative: when this line must not act');
  it.todo(
    'clause 2: Whenever a Dragon you control attacks, creatures defending player controls get -1/-1 until end of turn.',
  );
  it.todo('clause 2, negative: when this line must not act');
});
