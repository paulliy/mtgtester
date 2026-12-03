/** The World Tree (urdragon-deck batch): scenarios in ../../scenarios/the-world-tree.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { offeredAfter } from './drive';

const file = loadScenarioFile(new URL('../../scenarios/the-world-tree.json', import.meta.url));

describe('The World Tree', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('tree-green-only — alone, it pays {G} but not {R}', () => {
    const offered = offeredAfter(
      file,
      // The same seats as tree-taps-for-green, read before anything is cast.
      'tree-taps-for-green-offers',
    );
    expect(offered.some((text) => text.startsWith('Cast Scenario Sapling'))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scenario Ember'))).toBe(false);
  });

  it('tree-no-grant-below-six — with five lands, red is not available', () => {
    const offered = offeredAfter(file, 'tree-five-lands-no-grant');
    expect(offered.some((text) => /Scenario Lever/.test(text))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scenario Ember'))).toBe(false);
  });

  it('tree-search-needs-full-cost — with nine other lands, the search is not offered', () => {
    const offered = offeredAfter(file, 'tree-nine-other-lands');
    expect(offered.some((text) => /Scenario Lever/.test(text))).toBe(true);
    expect(offered.some((text) => /God cards/.test(text))).toBe(false);
  });

  it('tree-search-offers-only-gods — the search never offers a non-God card', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'tree-finds-gods')!;
    const { stoppedAt } = runScenario(
      file,
      { ...scenario, script: scenario.script.slice(0, 1), expect: [] },
      { stopAtChoice: true },
    );
    const offered = stoppedAt?.legalActions.map((action) => action.description) ?? [];
    expect(offered.filter((text) => text.startsWith('Choose '))).toEqual([
      'Choose Scenario Sea God to put onto the battlefield',
      'Choose Scenario Sky God to put onto the battlefield',
    ]);
  });
});
