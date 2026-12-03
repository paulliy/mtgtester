/**
 * Sarkhan Unbroken (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/sarkhan-unbroken.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/sarkhan-unbroken.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('Sarkhan Unbroken', () => {
  it.todo('clause 1: +1: Draw a card, then add one mana of any color.');
  it.todo('clause 1, negative: when this line must not act');
  it.todo('clause 2: −2: Create a 4/4 red Dragon creature token with flying.');
  it.todo('clause 2, negative: when this line must not act');
  it.todo(
    'clause 3: −8: Search your library for any number of Dragon creature cards, put them onto the battlefield, then shuffle.',
  );
  it.todo('clause 3, negative: when this line must not act');
});
