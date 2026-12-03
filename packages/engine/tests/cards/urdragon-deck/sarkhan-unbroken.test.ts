/** Sarkhan Unbroken (urdragon-deck batch): scenarios in ../../scenarios/sarkhan-unbroken.json. */
import { describe, expect, it } from 'vitest';
import { loadScenarioFile, runScenario, scenarioFailures } from '../../scenario/runner';
import { offeredAfter } from './drive';

const file = loadScenarioFile(new URL('../../scenarios/sarkhan-unbroken.json', import.meta.url));
const loyaltyActions = (offered: string[]) =>
  offered.filter((text) => /Sarkhan Unbroken/.test(text) && /[+−]\d:/.test(text));

describe('Sarkhan Unbroken', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('sarkhan-one-loyalty-ability-per-turn — after +1, neither −2 nor −8 is offered', () => {
    const offered = offeredAfter(file, 'sarkhan-after-plus-one');
    expect(offered.some((text) => /Scenario Lever/.test(text))).toBe(true);
    expect(loyaltyActions(offered)).toEqual([]);
  });

  it('sarkhan-minus-abilities-need-loyalty — with 1 loyalty only +1 is offered', () => {
    const offered = loyaltyActions(offeredAfter(file, 'sarkhan-low-loyalty'));
    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatch(/\+1: Draw a card/);
  });

  it('sarkhan-ultimate-needs-eight — with 7 loyalty, +1 and −2 are offered but not −8', () => {
    const offered = loyaltyActions(offeredAfter(file, 'sarkhan-seven-loyalty'));
    expect(offered).toHaveLength(2);
    expect(offered.join(' | ')).not.toMatch(/−8/);
  });

  it('sarkhan-ultimate-offers-only-dragon-creatures — the search never offers a non-Dragon or noncreature card', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'sarkhan-ultimate')!;
    const { stoppedAt } = runScenario(
      file,
      { ...scenario, script: scenario.script.slice(0, 1), expect: [] },
      { stopAtChoice: true },
    );
    const offered = stoppedAt?.legalActions.map((action) => action.description) ?? [];
    expect(offered.filter((text) => text.startsWith('Choose '))).toEqual([
      'Choose Scenario Blue Dragon to put onto the battlefield',
      'Choose Scenario Green Dragon to put onto the battlefield',
      'Choose Scenario Red Dragon to put onto the battlefield',
    ]);
  });

  it('sarkhan-plus-one-adds-one-mana — the +1 leaves exactly one red mana in the pool', () => {
    // The script ends at P1's next priority with an empty stack, still in the main phase, so
    // the mana is still in the pool.
    const scenario = file.scenarios.find((entry) => entry.id === 'sarkhan-plus-one')!;
    const pool = runScenario(file, scenario)
      .engine.getState()
      .players.find((player) => player.id === 'P1')!.manaPool;
    expect(pool).toEqual({ W: 0, U: 0, B: 0, R: 1, G: 0, C: 0 });
  });
});
