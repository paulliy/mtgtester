/**
 * The World Tree (batch urdragon-deck), started with card:new. Each placeholder becomes a scenario in
 * packages/engine/tests/scenarios/the-world-tree.json run through the scenario runner, for example:
 *
 *   const file = loadScenarioFile(new URL('../../scenarios/the-world-tree.json', import.meta.url));
 *   for (const scenario of file.scenarios)
 *     it(scenario.id, () => expect(scenarioFailures(runScenario(file, scenario), scenario)).toEqual([]));
 *
 * The skip lint rejects `it.todo`, so this file fails until every placeholder is replaced.
 */
import { describe, it } from 'vitest';

describe('The World Tree', () => {
  it.todo('clause 1: This land enters tapped.');
  it.todo('clause 1, negative: when this line must not act');
  it.todo('clause 2: {T}: Add {G}.');
  it.todo('clause 2, negative: when this line must not act');
  it.todo(
    'clause 3: As long as you control six or more lands, lands you control have "{T}: Add one mana of any color."',
  );
  it.todo('clause 3, negative: when this line must not act');
  it.todo(
    'clause 4: {W}{W}{U}{U}{B}{B}{R}{R}{G}{G}, {T}, Sacrifice this land: Search your library for any number of God cards, put them onto the battlefield, then shuffle.',
  );
  it.todo('clause 4, negative: when this line must not act');
});
