/** Call the Spirit Dragons (urdragon-deck batch): scenarios in ../../scenarios/call-the-spirit-dragons.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';

const file = loadScenarioFile(
  new URL('../../scenarios/call-the-spirit-dragons.json', import.meta.url),
);

describe('Call the Spirit Dragons', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('spirit-win-ends-game — five Dragons with counters end the game with P1 the winner', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'spirit-five-dragons-win')!;
    let winner: string | null = null;
    try {
      winner = runScenario(file, scenario).result?.winnerSeat ?? null;
    } catch {
      winner = null;
    }
    expect(winner).toBe('P1');
  });
});
