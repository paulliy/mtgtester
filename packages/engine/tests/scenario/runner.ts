/**
 * The scenario runner (ADR 0034 decision 10): builds a scenario file's game with
 * `strictInvariants` on, drives it only through `Engine.advance`/`Engine.submit`, answers each
 * decision from the scenario's script, and checks its expectations. A priority decision the
 * script does not act in is passed; any other decision the script does not name fails, as do an
 * unused step, a halted game and an unmet expectation. Contract tests may not import this module
 * (their evidence hashes the test closure); card tests do.
 */
import { readFileSync } from 'node:fs';
import type { DecisionRequest, GameEvent, GameResult, OracleCard } from '@mtg/shared';
import type { Engine } from '../../src/engine';
import type { GameContext } from '../../src/state/types';
import {
  buildCardScenario,
  describeRequest,
  parseCardScenarioFile,
  scenarioAction,
  scenarioPattern,
  scenarioSplit,
  scenarioTargets,
  type CardResolver,
  type CardScenario,
  type CardScenarioFile,
  type ScenarioStep,
} from '../../src/testing/card-scenario';
import { pinStore } from './pin-store';

const pool = JSON.parse(
  readFileSync(new URL('../../../server/fixtures/coverage-oracle.json', import.meta.url), 'utf8'),
) as OracleCard[];

/** The first basic land of each name. The mutation runs look one up for every game they build. */
const basics = new Map(
  pool
    .filter((card) => card.isBasicLand)
    .reverse()
    .map((card) => [card.name, card]),
);

/** Pinned cards by name, then the committed pool for basics. Throws on a name neither holds. */
export function resolveScenarioCard(name: string): OracleCard {
  if (pinStore.has(name)) return pinStore.get(name);
  const basic = basics.get(name);
  if (basic !== undefined) return basic;
  throw new Error(
    `"${name}" is neither pinned nor a basic land; pin it with bun run pin-store add`,
  );
}

export function loadScenarioFile(url: URL): CardScenarioFile {
  return parseCardScenarioFile(JSON.parse(readFileSync(url, 'utf8')), url.pathname);
}

export interface ScenarioRun {
  engine: Engine;
  /** The decision the run stopped at, or null when the game ended. */
  stoppedAt: DecisionRequest | null;
  result: GameResult | null;
  /** Every decision submitted, with the step that answered it (null for a default pass). */
  answered: Array<{ request: DecisionRequest; step: ScenarioStep | null }>;
  /** The sequence of the first event after the arranged position. */
  firstSequence: number;
}

const MAX_DECISIONS = 2_000;

export { describeRequest };

/**
 * Halt a runaway loop (a mutant's self-retriggering ability) instead of hanging, with the same
 * budget `EngineOptions.maxStepWork` / `maxObjects` install. Set here, after the engine is built,
 * so `packages/engine/src` stays untouched (its tree hash pins the committed benchmark fixtures).
 * Objects are counted from the prepared position, so its cards do not count.
 */
function capEngineWork(
  engine: Engine,
  maxStepWork?: number,
  maxObjects?: number,
  maxTurnObjects?: number,
  maxTokenChainDepth?: number,
): void {
  const ctx = (engine as unknown as { ctx: GameContext }).ctx;
  ctx.budget = {
    ...(maxStepWork !== undefined && { maxStepWork }),
    ...(maxObjects !== undefined && { maxObjects }),
    ...(maxTurnObjects !== undefined && { maxTurnObjects }),
    ...(maxTokenChainDepth !== undefined && { maxTokenChainDepth }),
    stepWork: { count: 0 },
    objectsAtStart: ctx.state.nextObjectNum,
  };
}

/**
 * Play a scenario's script, passing priority between its steps. `resolve` finds cards by name
 * (default: the pin store, then basics); promotion scaffolds pass one that also knows the card
 * under review. With `stopAtChoice`, a decision
 * other than priority that arrives after the last step stops the run there (`stoppedAt`) instead
 * of failing it, so a test can assert what the engine asks next.
 */
export function runScenario(
  file: CardScenarioFile,
  scenario: CardScenario,
  options: {
    stopAtChoice?: true;
    resolve?: CardResolver;
    maxStepWork?: number;
    maxObjects?: number;
    maxTurnObjects?: number;
    maxTokenChainDepth?: number;
    /** Decisions before the run gives up (default 2,000); mutation runs pass a lower cap. */
    maxDecisions?: number;
  } = {},
): ScenarioRun {
  const { engine } = buildCardScenario(file, scenario, options.resolve ?? resolveScenarioCard, {
    gameId: `scenario-${scenario.id}`,
    strictInvariants: true,
  });
  if (
    options.maxStepWork !== undefined ||
    options.maxObjects !== undefined ||
    options.maxTurnObjects !== undefined ||
    options.maxTokenChainDepth !== undefined
  )
    capEngineWork(
      engine,
      options.maxStepWork,
      options.maxObjects,
      options.maxTurnObjects,
      options.maxTokenChainDepth,
    );
  const firstSequence = engine.getState().eventLog.length;
  const end = scenario.end ?? 'script';
  const answered: ScenarioRun['answered'] = [];
  let next = 0;
  const maxDecisions = options.maxDecisions ?? MAX_DECISIONS;
  for (let count = 0; count < maxDecisions; count++) {
    const stepResult = engine.advance();
    if (stepResult.kind === 'gameOver') {
      const result = stepResult.result;
      if (result.halted)
        throw new Error(
          `${scenario.id}: the game halted${result.haltSite === undefined ? '' : ` at ${result.haltSite}`}: ${result.haltReason ?? ''}`,
        );
      if (next < scenario.script.length)
        throw new Error(
          `${scenario.id}: the game ended with ${scenario.script.length - next} unused step(s)`,
        );
      if (end !== 'gameOver' && end !== 'script')
        throw new Error(`${scenario.id}: the game ended before turn ${end.turn}`);
      return { engine, stoppedAt: null, result, answered, firstSequence };
    }
    if (stepResult.kind === 'continue') continue;
    const request = stepResult.request;
    const scriptDone = next >= scenario.script.length;
    if (scriptDone && request.decisionType === 'priority') {
      const stackEmpty = engine.getState().stack.length === 0;
      if (end === 'script' && stackEmpty)
        return { engine, stoppedAt: request, result: null, answered, firstSequence };
      if (typeof end === 'object' && request.turn >= end.turn)
        return { engine, stoppedAt: request, result: null, answered, firstSequence };
    }
    const step = scenario.script[next];
    const action = scenarioAction(request, step, engine.getState());
    if (action !== null) {
      engine.submit({
        requestId: request.requestId,
        actionId: action.id,
        ...(action.targets !== undefined || step!.targets !== undefined
          ? { targets: scenarioTargets(engine.getState(), request, action, step!) ?? [] }
          : {}),
        ...scenarioSplit(engine.getState(), request, step!),
      });
      answered.push({ request, step: step! });
      next += 1;
      continue;
    }
    const pass = request.legalActions.find((candidate) => candidate.type === 'pass');
    if (request.decisionType === 'priority' && pass !== undefined) {
      engine.submit({ requestId: request.requestId, actionId: pass.id });
      answered.push({ request, step: null });
      continue;
    }
    if (scriptDone && options.stopAtChoice === true)
      return { engine, stoppedAt: request, result: null, answered, firstSequence };
    throw new Error(
      `${scenario.id}: a decision the script does not answer${
        step === undefined ? '' : ` (next step: ${step.player} "${step.choose}")`
      }:\n${describeRequest(request)}`,
    );
  }
  throw new Error(`${scenario.id}: no end after ${maxDecisions} decisions`);
}

/** The scenario's expectations that do not hold at the end of the run. */
export function scenarioFailures(run: ScenarioRun, scenario: CardScenario): string[] {
  const state = run.engine.getState();
  const player = (id: string) => state.players.find((candidate) => candidate.id === id)!;
  const failures: string[] = [];
  const onePermanent = (name: string, controller?: string) => {
    const found = state.battlefield.filter(
      (perm) =>
        perm.name === name && (controller === undefined || perm.controllerId === controller),
    );
    if (found.length !== 1) {
      failures.push(
        `expected one ${name} on ${controller === undefined ? 'the' : `${controller}'s`} battlefield, found ${found.length}`,
      );
      return undefined;
    }
    return found[0];
  };
  const events: GameEvent[] = state.eventLog.slice(run.firstSequence);
  for (const expectation of scenario.expect) {
    if ('life' in expectation) {
      const life = player(expectation.life.player).life;
      if (life !== expectation.life.equals)
        failures.push(
          `${expectation.life.player} life is ${life}, expected ${expectation.life.equals}`,
        );
    } else if ('energy' in expectation) {
      const energy = player(expectation.energy.player).energy;
      if (energy !== expectation.energy.equals)
        failures.push(
          `${expectation.energy.player} energy is ${energy}, expected ${expectation.energy.equals}`,
        );
    } else if ('poison' in expectation) {
      const poison = player(expectation.poison.player).poisonCounters;
      if (poison !== expectation.poison.equals)
        failures.push(
          `${expectation.poison.player} poison counters: ${poison}, expected ${expectation.poison.equals}`,
        );
    } else if ('zone' in expectation) {
      const { player: id, zone, has = [], lacks = [] } = expectation.zone;
      const names =
        zone === 'battlefield'
          ? state.battlefield.filter((perm) => perm.controllerId === id).map((perm) => perm.name)
          : zone === 'exile'
            ? state.exile.filter((object) => object.ownerId === id).map((object) => object.name)
            : player(id)[zone].map((object) => object.name);
      const remaining = [...names];
      for (const name of has) {
        const index = remaining.indexOf(name);
        if (index === -1)
          failures.push(`${id}'s ${zone} lacks ${name} (has: ${names.join(', ') || 'nothing'})`);
        else remaining.splice(index, 1);
      }
      for (const name of lacks)
        if (names.includes(name)) failures.push(`${id}'s ${zone} has ${name}`);
    } else if ('counters' in expectation) {
      const { card, counter, equals, player: controller } = expectation.counters;
      const permanent = onePermanent(card, controller);
      const actual = permanent?.counters[counter] ?? 0;
      if (permanent !== undefined && actual !== equals)
        failures.push(`${card} has ${actual} ${counter} counter(s), expected ${equals}`);
    } else if ('keywords' in expectation) {
      const { card, has = [], lacks = [], player: controller } = expectation.keywords;
      const permanent = onePermanent(card, controller);
      if (permanent !== undefined) {
        const view = run.engine
          .view(permanent.controllerId)
          .battlefield.find((candidate) => candidate.id === permanent.id);
        const keywords = view?.keywords ?? [];
        for (const keyword of has)
          if (!keywords.includes(keyword)) failures.push(`${card} lacks ${keyword}`);
        for (const keyword of lacks)
          if (keywords.includes(keyword)) failures.push(`${card} has ${keyword}`);
      }
    } else if ('stats' in expectation) {
      const { card, power, toughness, player: controller } = expectation.stats;
      const permanent = onePermanent(card, controller);
      if (permanent !== undefined) {
        const view = run.engine
          .view(permanent.controllerId)
          .battlefield.find((candidate) => candidate.id === permanent.id);
        if (power !== undefined && view?.power !== power)
          failures.push(`${card} has power ${view?.power ?? 'none'}, expected ${power}`);
        if (toughness !== undefined && view?.toughness !== toughness)
          failures.push(
            `${card} has toughness ${view?.toughness ?? 'none'}, expected ${toughness}`,
          );
      }
    } else if ('tapped' in expectation) {
      const permanent = onePermanent(expectation.tapped.card, expectation.tapped.player);
      if (permanent !== undefined && permanent.tapped !== expectation.tapped.equals)
        failures.push(`${expectation.tapped.card} is ${permanent.tapped ? '' : 'un'}tapped`);
    } else {
      const { type, payload, count } = expectation.event;
      const matches = payload === undefined ? () => true : scenarioPattern(payload);
      const found = events.filter(
        (event) => event.type === type && matches(JSON.stringify(event.payload)),
      );
      if (count === undefined ? found.length === 0 : found.length !== count)
        failures.push(
          `expected ${count ?? 'some'} ${type} event(s)${payload === undefined ? '' : ` matching ${payload}`}, found ${found.length}`,
        );
    }
  }
  return failures;
}

/**
 * The first decision other than priority the engine asks after the script's last step, or null
 * when the run ends without one: what a negative test reads ("the block is refused", "the trigger
 * asks nothing").
 */
export function choiceAfterScript(
  file: CardScenarioFile,
  scenario: CardScenario,
): DecisionRequest | null {
  const { stoppedAt } = runScenario(file, scenario, { stopAtChoice: true });
  return stoppedAt === null || stoppedAt.decisionType === 'priority' ? null : stoppedAt;
}

/**
 * The first decision `player` is asked, other seats passing priority until then, or null when
 * the run ends first: what a timing test reads ("on P2's turn, P1 may cast it").
 */
export function firstDecisionOf(
  file: CardScenarioFile,
  scenario: CardScenario,
  player: string,
): DecisionRequest | null {
  const { engine } = buildCardScenario(file, scenario, resolveScenarioCard, {
    gameId: `scenario-${scenario.id}-first`,
    strictInvariants: true,
  });
  for (let count = 0; count < MAX_DECISIONS; count++) {
    const step = engine.advance();
    if (step.kind === 'gameOver') return null;
    if (step.kind === 'continue') continue;
    const request = step.request;
    if (request.decidingPlayer === player) return request;
    const pass = request.legalActions.find((candidate) => candidate.type === 'pass');
    if (pass === undefined) throw new Error(`${scenario.id}: ${describeRequest(request)}`);
    engine.submit({ requestId: request.requestId, actionId: pass.id });
  }
  throw new Error(`${scenario.id}: ${player} was never asked`);
}

/**
 * The names a scenario's first matching action would offer per target slot, at the first
 * decision of `player`: what a negative test reads ("you can't target your own creature").
 */
export function offeredTargetNames(
  file: CardScenarioFile,
  scenario: CardScenario,
  player: string,
  choose: string,
): string[][] {
  const { engine } = buildCardScenario(file, scenario, resolveScenarioCard, {
    gameId: `scenario-${scenario.id}-offer`,
    strictInvariants: true,
  });
  for (let count = 0; count < MAX_DECISIONS; count++) {
    const step = engine.advance();
    if (step.kind === 'gameOver') throw new Error(`${scenario.id}: the game ended first`);
    if (step.kind === 'continue') continue;
    const request = step.request;
    if (request.decidingPlayer !== player) {
      const pass = request.legalActions.find((candidate) => candidate.type === 'pass');
      if (pass === undefined) throw new Error(`${scenario.id}: ${describeRequest(request)}`);
      engine.submit({ requestId: request.requestId, actionId: pass.id });
      continue;
    }
    const matches = scenarioPattern(choose);
    const action = request.legalActions.find((candidate) => matches(candidate.description));
    if (action === undefined)
      throw new Error(`${scenario.id}: no "${choose}" in:\n${describeRequest(request)}`);
    const state = engine.getState();
    const nameOf = (id: string) =>
      state.battlefield.find((perm) => perm.id === id)?.name ??
      state.players.find((seat) => seat.id === id)?.id ??
      id;
    return (action.targets ?? []).map((slot) => slot.options.map(nameOf));
  }
  throw new Error(`${scenario.id}: ${player} was never asked`);
}
