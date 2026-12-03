/** Ancient Silver Dragon (urdragon-deck batch): scenarios in ../../scenarios/ancient-silver-dragon.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { dieResults, playOut } from './drive';

const file = loadScenarioFile(
  new URL('../../scenarios/ancient-silver-dragon.json', import.meta.url),
);

describe('Ancient Silver Dragon', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  for (const seed of ['a', 'b', 'c'])
    it(`silver-draws-equal-roll-${seed} — silver-hits-${seed} draws exactly the rolled number of cards`, () => {
      const id = `silver-hits-${seed}`;
      const run = runScenario(
        file,
        file.scenarios.find((entry) => entry.id === id)!,
      );
      const state = run.engine.getState();
      const rolls = dieResults(state, 20);
      expect(rolls).toHaveLength(1);
      const drawn = state.eventLog.filter(
        (event) => event.type === 'draw' && event.payload['player'] === 'P1',
      ).length;
      expect(drawn).toBe(rolls[0]);
    });

  it('silver-no-maximum-hand-size — after a hit, P1 keeps more than seven cards for good', () => {
    const run = runScenario(
      file,
      file.scenarios.find((entry) => entry.id === 'silver-keeps-hand')!,
    );
    const state = run.engine.getState();
    const p1 = state.players.find((player) => player.id === 'P1')!;
    expect(p1.hand.length).toBeGreaterThan(7);
  });

  it('silver-rolls-once — a hit rolls exactly one d20', () => {
    expect(dieResults(playOut(file, 'silver-hits-a'), 20)).toHaveLength(1);
  });

  it('silver-trigger-not-optional — the hit asks no "you may" question', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'silver-hits-a')!;
    const { stoppedAt } = runScenario(file, scenario, { stopAtChoice: true });
    expect(stoppedAt?.decisionType ?? 'priority').toBe('priority');
  });

  it('silver-keeps-hand-for-good — after the hit, cleanup discards nothing', () => {
    const state = playOut(file, 'silver-keeps-hand');
    expect(dieResults(state, 20)).toHaveLength(1);
    const discards = state.eventLog.filter(
      (event) => event.type === 'discard' && event.payload['player'] === 'P1',
    );
    expect(discards).toHaveLength(0);
  });
});
