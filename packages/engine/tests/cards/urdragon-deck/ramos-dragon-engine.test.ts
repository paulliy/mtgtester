/** Ramos, Dragon Engine (urdragon-deck batch): scenarios in ../../scenarios/ramos-dragon-engine.json. */
import { describe, expect, it } from 'vitest';
import { buildCardScenario } from '../../../src/testing/card-scenario';
import {
  loadScenarioFile,
  resolveScenarioCard,
  runScenario,
  scenarioFailures,
} from '../../scenario/runner';

const file = loadScenarioFile(new URL('../../scenarios/ramos-dragon-engine.json', import.meta.url));

/** P1's priority actions, in order: before and after activating Ramos's mana ability once. */
function offeredAroundActivation(): {
  before: string[];
  after: string[];
  pool: Record<string, number>;
} {
  const scenario = file.scenarios.find((entry) => entry.id === 'ramos-mana-once-each-turn')!;
  const { engine } = buildCardScenario(file, scenario, resolveScenarioCard, {
    gameId: 'ramos-once-each-turn',
    strictInvariants: true,
  });
  const nextPriority = () => {
    for (;;) {
      const step = engine.advance();
      if (step.kind === 'gameOver') return null;
      if (step.kind === 'continue') continue;
      if (step.request.decidingPlayer === 'P1') return step.request;
      const pass = step.request.legalActions.find((action) => action.type === 'pass')!;
      engine.submit({ requestId: step.request.requestId, actionId: pass.id });
    }
  };
  const first = nextPriority()!;
  const before = first.legalActions.map((action) => action.description);
  const ramos = first.legalActions.find((action) =>
    action.description.startsWith('Ramos, Dragon Engine: Remove five'),
  )!;
  engine.submit({ requestId: first.requestId, actionId: ramos.id });
  // The mana is still in the pool at P1's next priority: Scenario Ember Study is castable. If the
  // game ended instead, the pool reads empty, which the mana test reports as a failed assertion.
  const after = nextPriority()?.legalActions.map((action) => action.description) ?? [];
  const pool = { ...engine.getState().players.find((player) => player.id === 'P1')!.manaPool };
  return { before, after, pool };
}

describe('Ramos, Dragon Engine', () => {
  it.each(file.scenarios.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });

  it('ramos-mana-not-offered-twice — with five counters left, the mana ability is gone for the turn', () => {
    const { before, after } = offeredAroundActivation();
    const isRamos = (text: string) => text.startsWith('Ramos, Dragon Engine: Remove five');
    expect(before.some(isRamos)).toBe(true);
    expect(after.some(isRamos)).toBe(false);
  });

  it('ramos-mana-adds-two-of-each — the ability adds exactly {W}{W}{U}{U}{B}{B}{R}{R}{G}{G}', () => {
    expect(offeredAroundActivation().pool).toEqual({ W: 2, U: 2, B: 2, R: 2, G: 2, C: 0 });
  });

  it('ramos-trigger-asks-nothing — the counters are not a "you may"', () => {
    const scenario = file.scenarios.find((entry) => entry.id === 'ramos-two-colors')!;
    const run = runScenario(file, scenario, { stopAtChoice: true });
    expect(run.stoppedAt?.decisionType ?? 'priority').toBe('priority');
  });
});
