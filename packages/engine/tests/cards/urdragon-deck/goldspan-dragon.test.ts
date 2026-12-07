/** Goldspan Dragon (urdragon-deck batch): scenarios in ../../scenarios/goldspan-dragon.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { offeredAfter } from './drive';

const file = loadScenarioFile(new URL('../../scenarios/goldspan-dragon.json', import.meta.url));

describe('Goldspan Dragon', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('goldspan-treasure-one-color-not-castable — {R}{G} is not offered with one Treasure', () => {
    const offered = offeredAfter(file, 'goldspan-treasure-one-color');
    expect(offered.some((text) => text.startsWith('Pass priority'))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scenario Split Embers'))).toBe(false);
  });

  it('goldspan-treasure-two-mana-castable — {R}{R} is offered with one Treasure', () => {
    const offered = offeredAfter(file, 'goldspan-treasure-one-color-control');
    expect(offered.some((text) => text.startsWith('Cast Scenario Twin Embers'))).toBe(true);
  });

  it("goldspan-opponent-treasure-not-castable — P2's Treasure can't pay {R}{R}", () => {
    const offered = offeredAfter(file, 'goldspan-opponent-treasure', 'P2');
    expect(offered.some((text) => text.startsWith('Pass priority'))).toBe(true);
    expect(offered.some((text) => text.startsWith('Cast Scenario Twin Embers'))).toBe(false);
  });

  /** Without a "you may" the run ends (null) or stops at priority; with one it stops there. */
  const asksNothing = (id: string) => {
    const scenario = file.scenarios.find((entry) => entry.id === id)!;
    const { stoppedAt } = runScenario(file, scenario, { stopAtChoice: true });
    expect(stoppedAt?.decisionType ?? 'priority').toBe('priority');
  };

  it('goldspan-attack-treasure-not-optional — attacking asks no "you may" question', () =>
    asksNothing('goldspan-attacks'));

  it('goldspan-target-treasure-not-optional — being targeted asks no "you may" question', () =>
    asksNothing('goldspan-own-spell-targets'));
});
