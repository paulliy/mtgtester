/**
 * Shared driver for the urdragon-deck card tests: arrange a scenario, play its script by hand,
 * then read the next decision a seat is asked. The scenario runner fails a script step that is not
 * offered; these helpers let a test assert that an action is NOT offered, and read state the
 * runner's expectations do not cover. They never throw on a game that ends early: a test then
 * sees no actions, which fails an assertion instead of crashing (`mutate-cards` counts only
 * failed assertions as kills).
 */
import type { DecisionRequest, GameState } from '@mtg/shared';
import {
  buildCardScenario,
  scenarioAction,
  scenarioTargets,
  type CardScenarioFile,
} from '../../../src/testing/card-scenario';
import { resolveScenarioCard } from '../../scenario/runner';

export interface Driven {
  /** The decision `seat` is asked after the script, or null when the game ended first. */
  next: DecisionRequest | null;
  state: GameState;
}

function matches(description: string, pattern: string): boolean {
  const regex = pattern.match(/^\/(.*)\/([a-z]*)$/);
  return regex === null
    ? description.includes(pattern)
    : new RegExp(regex[1] as string, regex[2]).test(description);
}

/**
 * Play scenario `id`'s script (choosing each step's action by pattern, targets by the runner's
 * default), passing priority for other seats, then stop at `seat`'s next decision.
 */
export function driveScenario(file: CardScenarioFile, id: string, seat = 'P1'): Driven {
  const scenario = file.scenarios.find((entry) => entry.id === id);
  if (scenario === undefined) throw new Error(`no scenario ${id}`);
  const { engine } = buildCardScenario(file, scenario, resolveScenarioCard, {
    gameId: `drive-${id}`,
    strictInvariants: true,
  });
  let step = 0;
  for (let count = 0; count < 500; count++) {
    const advanced = engine.advance();
    if (advanced.kind === 'gameOver') return { next: null, state: engine.getState() };
    if (advanced.kind === 'continue') continue;
    const request = advanced.request;
    const scripted = scenario.script[step];
    if (scripted !== undefined && request.decidingPlayer === scripted.player) {
      const action = request.legalActions.find((candidate) =>
        matches(candidate.description, scripted.choose),
      );
      if (action !== undefined) {
        step += 1;
        engine.submit({ requestId: request.requestId, actionId: action.id });
        continue;
      }
    }
    if (step >= scenario.script.length && request.decidingPlayer === seat)
      return { next: request, state: engine.getState() };
    const pass = request.legalActions.find((candidate) => candidate.type === 'pass');
    engine.submit({
      requestId: request.requestId,
      actionId: (pass ?? request.legalActions[0]!).id,
    });
  }
  return { next: null, state: engine.getState() };
}

/** The action descriptions of `seat`'s next decision after scenario `id`'s script. */
export function offeredAfter(file: CardScenarioFile, id: string, seat = 'P1'): string[] {
  return driveScenario(file, id, seat).next?.legalActions.map((action) => action.description) ?? [];
}

/** Every `dieRolled` result in the game's event log for dice with `sides` faces, in order. */
export function dieResults(state: GameState, sides: number): number[] {
  return state.eventLog
    .filter((event) => event.type === 'dieRolled' && event.payload['sides'] === sides)
    .map((event) => event.payload['result'] as number);
}

/** How many permanents named `name` the seat controls. */
export function permanentsNamed(state: GameState, seat: string, name: string): number {
  return state.battlefield.filter(
    (permanent) => permanent.controllerId === seat && permanent.name === name,
  ).length;
}

/**
 * Play scenario `id` to the end of the game: its script first, then every other decision with
 * its pass (or first) option. Returns the final state and never throws for a halted or early
 * game, so a test asserts on what happened.
 */
export function playOut(file: CardScenarioFile, id: string): GameState {
  const scenario = file.scenarios.find((entry) => entry.id === id);
  if (scenario === undefined) throw new Error(`no scenario ${id}`);
  const { engine } = buildCardScenario(file, scenario, resolveScenarioCard, {
    gameId: `play-out-${id}`,
    strictInvariants: true,
  });
  let step = 0;
  for (let count = 0; count < 2000; count++) {
    let advanced;
    try {
      advanced = engine.advance();
    } catch {
      break;
    }
    if (advanced.kind === 'gameOver') break;
    if (advanced.kind === 'continue') continue;
    const request = advanced.request;
    const scripted = scenario.script[step];
    const action = scripted === undefined ? null : scenarioAction(request, scripted);
    if (action !== null && scripted !== undefined) {
      step += 1;
      engine.submit({
        requestId: request.requestId,
        actionId: action.id,
        ...(action.targets !== undefined || scripted.targets !== undefined
          ? { targets: scenarioTargets(engine.getState(), request, action, scripted) ?? [] }
          : {}),
      });
      continue;
    }
    const pass = request.legalActions.find((candidate) => candidate.type === 'pass');
    engine.submit({
      requestId: request.requestId,
      actionId: (pass ?? request.legalActions[0]!).id,
    });
  }
  return engine.getState();
}
