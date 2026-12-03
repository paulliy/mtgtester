/**
 * Call the Spirit Dragons (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/call-the-spirit-dragons.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/call-the-spirit-dragons.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Call the Spirit Dragons', () => {
  it.todo('clause 1: Dragons you control have indestructible.');
  it.todo('clause 1, negative: when this line must not act');
  it.todo(
    'clause 2: At the beginning of your upkeep, for each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1 counters on five Dragons this way, you win the game.',
  );
  it.todo('clause 2, negative: when this line must not act');
});
