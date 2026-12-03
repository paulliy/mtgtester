/**
 * Scion of the Ur-Dragon (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/scion-of-the-ur-dragon.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/scion-of-the-ur-dragon.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Scion of the Ur-Dragon', () => {
  it.todo('clause 1: Flying');
  it.todo('clause 1, negative: when this line must not act');
  it.todo(
    'clause 2: {2}: Search your library for a Dragon permanent card and put it into your graveyard. If you do, Scion of the Ur-Dragon becomes a copy of that card until end of turn. Then shuffle.',
  );
  it.todo('clause 2, negative: when this line must not act');
});
