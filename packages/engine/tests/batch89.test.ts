/** Batches 89 and 90: a creature that was an Equipment comes off its host; one read finds ids. */
import { describe, expect, it } from 'vitest';
import { quotedCounts } from '../src/mana/stateful-payment';
import type { GameContext } from '../src/state/types';
import { loadScenarioFile, runScenario } from './scenario/runner';

const SCENARIOS = new URL('./scenarios/saheeli-sublime-artificer.json', import.meta.url);

describe('batch 89', () => {
  it('a Drone that was a copy of an Equipment is attached to nothing afterwards (CR 704.5p)', () => {
    const file = loadScenarioFile(SCENARIOS);
    const { engine } = runScenario(file, file.scenarios[0]!);
    const { battlefield } = (engine as unknown as { ctx: GameContext }).ctx.state;
    expect(battlefield.find((permanent) => permanent.name === 'Scenario Drone')).toMatchObject({
      attachedTo: null,
    });
  });
});

describe('batch 90', () => {
  it('counts quoted ids in one read, and only whole ones', () => {
    const text = JSON.stringify({
      a: ['o-1', 'o-12', 'o-1'],
      'o-1': 'says "o-12" aloud',
      note: 'o-1 unquoted',
    });
    const counts = quotedCounts(text, new Set(['o-1', 'o-12', 'o-9']));
    expect(counts.get('o-1')).toBe(3);
    expect(counts.get('o-12')).toBe(1);
    expect(counts.get('o-9')).toBeUndefined();
  });
});
