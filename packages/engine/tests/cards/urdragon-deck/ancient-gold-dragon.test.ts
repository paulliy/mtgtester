/** Ancient Gold Dragon (urdragon-deck batch): scenarios in ../../scenarios/ancient-gold-dragon.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { FAERIE_DRAGON_1_1_FLYING } from '../../../src/cards/tokens';
import { dieResults, permanentsNamed, playOut } from './drive';

const file = loadScenarioFile(new URL('../../scenarios/ancient-gold-dragon.json', import.meta.url));

describe('Ancient Gold Dragon', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  for (const seed of ['a', 'b', 'c'])
    it(`gold-faerie-dragons-equal-roll-${seed} — gold-hits-${seed} makes exactly the rolled number of Faerie Dragons`, () => {
      const id = `gold-hits-${seed}`;
      const run = runScenario(
        file,
        file.scenarios.find((entry) => entry.id === id)!,
      );
      const rolls = dieResults(run.engine.getState(), 20);
      expect(rolls).toHaveLength(1);
      expect(rolls[0]).toBeGreaterThanOrEqual(1);
      expect(rolls[0]).toBeLessThanOrEqual(20);
      expect(permanentsNamed(run.engine.getState(), 'P1', 'Faerie Dragon')).toBe(rolls[0]);
    });

  it('gold-faerie-dragon-token — each token is a 1/1 blue Faerie Dragon with flying', () => {
    const run = runScenario(
      file,
      file.scenarios.find((entry) => entry.id === 'gold-hits-a')!,
    );
    const tokens = run.engine
      .view('P1')
      .battlefield.filter((view) => view.name === 'Faerie Dragon');
    expect(tokens.length).toBeGreaterThan(0);
    for (const token of tokens) {
      expect(token.typeLine).toBe('Creature — Faerie Dragon');
      expect(token.power).toBe(1);
      expect(token.toughness).toBe(1);
      expect(token.keywords).toContain('flying');
    }
    // Views carry no color; the token's color is its catalog spec's, which this pins.
    expect(FAERIE_DRAGON_1_1_FLYING.colors).toEqual(['U']);
  });

  it('gold-rolls-once — a hit rolls exactly one d20', () => {
    expect(dieResults(playOut(file, 'gold-hits-a'), 20)).toHaveLength(1);
  });

  it('gold-trigger-not-optional — the hit asks no "you may" question', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'gold-hits-a')!;
    const { stoppedAt } = runScenario(file, scenario, { stopAtChoice: true });
    expect(stoppedAt?.decisionType ?? 'priority').toBe('priority');
  });
});
