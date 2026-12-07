/** Ancient Copper Dragon (urdragon-deck batch): scenarios in ../../scenarios/ancient-copper-dragon.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { dieResults, permanentsNamed, playOut } from './drive';

const file = loadScenarioFile(
  new URL('../../scenarios/ancient-copper-dragon.json', import.meta.url),
);

describe('Ancient Copper Dragon', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  for (const seed of ['a', 'b', 'c'])
    it(`copper-treasures-equal-roll-${seed} — copper-hits-${seed} makes exactly the rolled number of Treasures`, () => {
      const id = `copper-hits-${seed}`;
      const run = runScenario(
        file,
        file.scenarios.find((entry) => entry.id === id)!,
      );
      const rolls = dieResults(run.engine.getState(), 20);
      expect(rolls).toHaveLength(1);
      expect(rolls[0]).toBeGreaterThanOrEqual(1);
      expect(rolls[0]).toBeLessThanOrEqual(20);
      expect(permanentsNamed(run.engine.getState(), 'P1', 'Treasure')).toBe(rolls[0]);
    });

  it('copper-rolls-once — a hit rolls exactly one d20', () => {
    expect(dieResults(playOut(file, 'copper-hits-a'), 20)).toHaveLength(1);
  });

  it('copper-trigger-not-optional — the hit asks no "you may" question', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'copper-hits-a')!;
    const { stoppedAt } = runScenario(file, scenario, { stopAtChoice: true });
    expect(stoppedAt?.decisionType ?? 'priority').toBe('priority');
  });
});
