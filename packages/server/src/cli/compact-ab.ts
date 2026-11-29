/**
 * Same-decision A/B for the compact tactician observation (hill-climb token idea 4).
 *
 *   bun run packages/server/src/cli/compact-ab.ts collect --out points.jsonl [--games 6] [--target 700]
 *   bun run packages/server/src/cli/compact-ab.ts ask --points points.jsonl --out answers.jsonl [--max-usd 2] [--concurrency 6]
 *   bun run packages/server/src/cli/compact-ab.ts report --points points.jsonl --answers answers.jsonl
 *
 * `collect` is free. It plays offline games with the table seat configuration, the heuristic bot
 * answering, and gives every decision to two providers per seat that differ only in
 * `tacticianCompactObservationEnabled`. Each keeps its own card glossary and strategy context, so
 * the prompts it records are the ones that seat would really have sent. A decision both
 * providers would have sent to the model is a decision point. Points are then sampled, weighted
 * toward own-turn decisions where a spell or ability can be used.
 *
 * `ask` sends each point three times to Haiku 5.5 through OpenRouter with the table's settings:
 * the full prompt, the full prompt again, then the compact prompt. Full against full measures how
 * often the model changes its mind on identical input; compact against full is the comparison.
 * Spend is capped in code: no point starts once spent plus a reserve for the calls in flight
 * reaches the cap, and `budgetedFetch` refuses any physical request past it.
 *
 * The offline strategist plans nothing, so neither arm carries live strategist guidance.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DecisionRequest, DecisionResponse, OracleCard, PlayerId } from '@mtg/shared';
import { Engine, runToCompletionAsync } from '@mtg/engine';
import { TABLE_ENGINE_LIMITS } from '../match/engine-limits';
import { buildSupportedPool } from '../cards/pool';
import { generateCommanderDeck } from '../decks/generate';
import {
  configForRole,
  loadAiConfig,
  OpenAiCompatibleClient,
  OpenAiDecisionProvider,
  RequestQueue,
  StrategyCoordinator,
  validateResponse,
  type AiConfig,
} from '../ai';
import type { AiClient } from '../ai/client';
import type { AiPrompt } from '../ai/context';
import { estimateCostUsd } from '../ai/pricing';
import { tableAiConfig } from '../ai/table-config';
import {
  compactObservationPrimer,
  compactTacticianPayload,
  type CompactObservationOptions,
} from '../ai/observation-compact';
import {
  budgetedFetch,
  offlineChatClient,
  tableSeatsOnOpenRouter,
  type Budget,
} from './ai-mode-duel';

const FIXTURE = 'packages/server/fixtures/coverage-oracle.json';
const SEATS: PlayerId[] = ['P1', 'P2', 'P3', 'P4'];
const ACTING_TYPES = new Set(['castSpell', 'activateAbility', 'playLand']);
const PASS_TYPES = new Set([
  'pass',
  'passAndYieldTurn',
  'yieldToAbility',
  'decline',
  'findNothing',
]);

export interface DecisionPoint {
  id: string;
  game: string;
  turn: number;
  seat: PlayerId;
  ownTurn: boolean;
  decisionType: string;
  /** A spell can be cast or an ability activated from this menu. */
  canAct: boolean;
  menu: Array<{ id: number; type: string; description: string }>;
  request: DecisionRequest;
  full: AiPrompt;
  compact: AiPrompt;
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

/** A client that records the prompt each request was going to send, then lets the bot answer. */
function capturing(inner: AiClient, seen: Map<string, AiPrompt>): AiClient {
  return {
    activeModel: inner.activeModel,
    setAttemptObserver() {},
    requestDecision(prompt, request, signal) {
      seen.set(request.requestId, structuredClone(prompt));
      return inner.requestDecision(prompt, request, signal);
    },
  };
}

/** A deterministic shuffle, so the sample is the same on every run. */
function seededOrder<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const next = (): number => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

async function collectGame(seed: string, base: AiConfig): Promise<DecisionPoint[]> {
  const pool = buildSupportedPool(
    JSON.parse(readFileSync(resolve(FIXTURE), 'utf8')) as OracleCard[],
  );
  const decks = SEATS.map((_, i) => generateCommanderDeck(pool, { seed: `${seed}-seat${i + 1}` }));
  const engine = new Engine(
    {
      gameId: `compact-ab-${seed}`,
      seed,
      turnCap: 40,
      players: decks.map((d, i) => ({
        id: SEATS[i]!,
        deckId: `ab-${i + 1}`,
        commanders: [d.commander],
        cards: d.cards,
      })),
    },
    TABLE_ENGINE_LIMITS,
  );
  const queue = new RequestQueue(base);
  const arms = {
    full: { config: { ...base, tacticianCompactObservationEnabled: false }, seen: new Map() },
    compact: { config: { ...base, tacticianCompactObservationEnabled: true }, seen: new Map() },
  } as const satisfies Record<string, { config: AiConfig; seen: Map<string, AiPrompt> }>;
  const providers = new Map<
    PlayerId,
    { full: OpenAiDecisionProvider; compact: OpenAiDecisionProvider }
  >();
  const points: DecisionPoint[] = [];
  const make = (arm: keyof typeof arms): OpenAiDecisionProvider => {
    const { config, seen } = arms[arm];
    const strategist = new StrategyCoordinator(
      offlineChatClient(engine, 'strategist') as AiClient,
      queue,
      engine,
      config,
    );
    return new OpenAiDecisionProvider(
      capturing(offlineChatClient(engine, 'tactician') as AiClient, seen),
      queue,
      engine,
      config,
      undefined,
      undefined,
      strategist,
    );
  };
  await runToCompletionAsync(
    engine,
    (seat) => {
      let pair = providers.get(seat);
      if (pair === undefined) {
        pair = { full: make('full'), compact: make('compact') };
        providers.set(seat, pair);
      }
      const { full, compact } = pair;
      return {
        async decide(request: DecisionRequest): Promise<DecisionResponse> {
          const response = await full.decide(request);
          await compact.decide(request);
          const fullPrompt = arms.full.seen.get(request.requestId);
          const compactPrompt = arms.compact.seen.get(request.requestId);
          arms.full.seen.delete(request.requestId);
          arms.compact.seen.delete(request.requestId);
          if (fullPrompt !== undefined && compactPrompt !== undefined) {
            points.push({
              id: `${seed}:${request.requestId}`,
              game: seed,
              turn: request.turn,
              seat: request.decidingPlayer,
              ownTurn: request.activePlayer === request.decidingPlayer,
              decisionType: request.decisionType,
              canAct: request.legalActions.some((a) => ACTING_TYPES.has(a.type)),
              menu: request.legalActions.map((a) => ({
                id: a.id,
                type: a.type,
                description: a.description,
              })),
              request,
              full: fullPrompt,
              compact: compactPrompt,
            });
          }
          return response;
        },
      };
    },
    { maxDecisions: 20_000 },
  );
  return points;
}

async function collect(argv: string[]): Promise<void> {
  const out = arg(argv, '--out') ?? 'compact-ab-points.jsonl';
  const games = Number(arg(argv, '--games') ?? 6);
  const target = Number(arg(argv, '--target') ?? 700);
  // The table seats, laid out as the OpenRouter arm sends them. Built from an empty environment so
  // the points are the same wherever they are collected; the offline clients answer, so no key is
  // used. The Messages API arm sends these same prompts.
  const base = tableSeatsOnOpenRouter(loadAiConfig({}));
  const all: DecisionPoint[] = [];
  for (let g = 1; g <= games; g++) {
    const points = await collectGame(`compact-ab-${g}`, base);
    console.log(`game ${g}: ${points.length} model-bound decisions`);
    all.push(...points);
  }
  // Weighting: up to 60% own-turn points with a spell or ability on the menu, the rest spread
  // over everything else, each group in a fixed shuffled order.
  const priority = seededOrder(
    all.filter((p) => p.ownTurn && p.canAct),
    'priority',
  );
  const rest = seededOrder(
    all.filter((p) => !(p.ownTurn && p.canAct)),
    'rest',
  );
  const fromPriority = Math.min(priority.length, Math.round(target * 0.6));
  const fromRest = Math.min(rest.length, target - fromPriority);
  const chosen = seededOrder(
    [
      ...priority.slice(0, fromPriority),
      ...rest.slice(0, fromRest),
      ...priority.slice(fromPriority, fromPriority + target - fromPriority - fromRest),
    ],
    'ask-order',
  );
  writeFileSync(out, chosen.map((p) => JSON.stringify(p)).join('\n') + '\n');
  const counts: Record<string, number> = {};
  for (const p of chosen) {
    const key = `${p.decisionType}${p.ownTurn ? ' own' : ' opp'}${p.canAct ? ' canAct' : ''}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  console.log(`${all.length} decisions collected, ${chosen.length} sampled into ${out}`);
  console.log(counts);
}

export interface AnswerLine {
  point: string;
  /** `full1`, `full2`, `compact`, or an ablation arm (`ABLATION_ARMS`). */
  arm: string;
  actionId?: number;
  targets?: unknown;
  valid: boolean;
  error?: string;
  promptTokens?: number;
  costUsd?: number;
}

/**
 * The full prompt with one or more compaction rewrites applied, built the way `assemblePrompt`
 * builds the compact one: the observation (the last user message) rewritten, and the primer
 * clauses for those rewrites added to the first system message.
 */
export function variantPrompt(full: AiPrompt, options: CompactObservationOptions): AiPrompt {
  const messages = full.messages.map((m) => ({ ...m }));
  const observation = messages.findLastIndex((m) => m.role === 'user');
  const payload = JSON.parse(messages[observation]!.content) as Record<string, unknown>;
  messages[observation]!.content = JSON.stringify(compactTacticianPayload(payload, options));
  messages[0]!.content += compactObservationPrimer(options);
  return { ...full, messages };
}

const ONLY: Record<string, CompactObservationOptions> = {
  group: { groupBattlefield: true },
  trim: { trimPermanents: true },
  actions: { trimActions: true },
  log: { filterLog: true },
  graveyard: { graveyardNames: true },
};
const NONE: Required<CompactObservationOptions> = {
  groupBattlefield: false,
  trimPermanents: false,
  trimActions: false,
  filterLog: false,
  graveyardNames: false,
};

const SINGLE_REWRITE_ARMS: Record<string, (p: DecisionPoint) => AiPrompt> = Object.fromEntries(
  Object.entries(ONLY).map(([name, only]) => [
    name,
    (p: DecisionPoint) => variantPrompt(p.full, { ...NONE, ...only }),
  ]),
);

/** Ablation arms: a fresh full call (drift check), then each rewrite on its own. */
export const ABLATION_ARMS: Record<string, (p: DecisionPoint) => AiPrompt> = {
  full3: (p) => p.full,
  ...SINGLE_REWRITE_ARMS,
};

/**
 * Ablation arms with their own baseline (`--in-run-baseline`), for a run on another road to the
 * model, whose answers must not be compared with the A/B's: two full calls, each rewrite on its
 * own, then all of them.
 */
export const IN_RUN_ABLATION_ARMS: Record<string, (p: DecisionPoint) => AiPrompt> = {
  full1: (p) => p.full,
  full2: (p) => p.full,
  ...SINGLE_REWRITE_ARMS,
  compact: (p) => p.compact,
};

const AB_ARMS: Record<string, (p: DecisionPoint) => AiPrompt> = {
  full1: (p) => p.full,
  full2: (p) => p.full,
  compact: (p) => p.compact,
};

async function ask(argv: string[], ablate = false): Promise<void> {
  const arms = !ablate
    ? AB_ARMS
    : argv.includes('--in-run-baseline')
      ? IN_RUN_ABLATION_ARMS
      : ABLATION_ARMS;
  const pointsPath = arg(argv, '--points') ?? 'compact-ab-points.jsonl';
  const out = arg(argv, '--out') ?? 'compact-ab-answers.jsonl';
  const maxUsd = Number(arg(argv, '--max-usd') ?? 2);
  const concurrency = Number(arg(argv, '--concurrency') ?? 6);
  // What one point (three calls) may cost at most, held back while it is in flight.
  const reservePerPoint = Number(arg(argv, '--reserve-usd') ?? 0.01);
  // `--own-priority`: only own-turn priority decisions with a spell or ability on the menu.
  const ownPriority = argv.includes('--own-priority');
  let points = readFileSync(pointsPath, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as DecisionPoint)
    .filter((p) => !ownPriority || (p.decisionType === 'priority' && p.ownTurn && p.canAct));
  // `--skip file`: point ids already answered, one per line. Every id must be among the points,
  // which also proves the points were collected the same way as before.
  const skipPath = arg(argv, '--skip');
  if (skipPath !== undefined) {
    const skip = new Set(
      readFileSync(skipPath, 'utf8')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== ''),
    );
    const known = new Set(points.map((p) => p.id));
    const missing = [...skip].filter((id) => !known.has(id));
    if (missing.length > 0) {
      throw new Error(`${missing.length} skipped ids are not among the points, e.g. ${missing[0]}`);
    }
    points = points.filter((p) => !skip.has(p.id));
  }
  // `--via anthropic`: the table's own road, the Messages API with ANTHROPIC_API_KEY. It reports
  // tokens but no price, so each attempt is priced from `pricing.ts` to hold the cap.
  const via = arg(argv, '--via') ?? 'openrouter';
  if (via !== 'openrouter' && via !== 'anthropic')
    throw new Error('--via must be openrouter or anthropic');
  const base =
    via === 'anthropic'
      ? tableAiConfig(process.env['ANTHROPIC_API_KEY'] ?? '')
      : tableSeatsOnOpenRouter(loadAiConfig(process.env));
  if (!base.apiKey) throw new Error(`No ${via} key in the environment`);
  const budget: Budget = {
    maxUsd,
    maxCalls: points.length * Object.keys(arms).length * 2,
    spentUsd: 0,
    calls: 0,
    capped: false,
  };
  const client = new OpenAiCompatibleClient(
    configForRole(base, 'tactician'),
    budgetedFetch(budget),
  );
  // Every attempt's price, accepted or not: as OpenRouter reported it, or from the price table
  // for the Messages API.
  let unpriced = 0;
  client.setAttemptObserver((attempt) => {
    const cost =
      attempt.usage.costUsd ??
      (base.apiFormat === 'anthropic'
        ? estimateCostUsd(attempt.requestedModel, attempt.usage)
        : undefined);
    if (typeof cost === 'number') budget.spentUsd += cost;
    else unpriced++;
  });
  writeFileSync(out, '');
  console.log(
    `Model ${base.tactician.models.join(', ')} at ${base.baseUrl}; ${points.length} points, cap $${maxUsd}`,
  );

  const one = async (point: DecisionPoint, arm: string): Promise<AnswerLine> => {
    // A fresh request id per arm, so nothing keyed on it (logs, OpenRouter's routing) links them.
    const request = { ...point.request, requestId: `${point.request.requestId}-${arm}` };
    const prompt = arms[arm]!(point);
    try {
      const result = await client.requestDecision(prompt, request);
      const response = { ...result.response, requestId: point.request.requestId };
      const error = validateResponse(response, point.request);
      return {
        point: point.id,
        arm,
        actionId: response.actionId,
        ...(response.targets !== undefined && { targets: response.targets }),
        valid: error === null,
        ...(error !== null && { error }),
        promptTokens: result.meta.promptTokens,
        ...(result.meta.costUsd !== undefined && { costUsd: result.meta.costUsd }),
      };
    } catch (error) {
      return { point: point.id, arm, valid: false, error: (error as Error).message.slice(0, 200) };
    }
  };

  let next = 0;
  let inFlight = 0;
  let finished = 0;
  let stopped = false;
  let authFailed = false;
  const worker = async (): Promise<void> => {
    while (next < points.length) {
      if (budget.spentUsd + (inFlight + 1) * reservePerPoint >= maxUsd) {
        stopped = true;
        return;
      }
      const point = points[next++]!;
      inFlight++;
      try {
        const answers: AnswerLine[] = [];
        for (const arm of Object.keys(arms)) answers.push(await one(point, arm));
        appendFileSync(out, answers.map((a) => JSON.stringify(a)).join('\n') + '\n');
        // A refused key fails every call the same way: stop instead of sending the rest.
        if (answers.every((a) => !a.valid && /HTTP 40[13]\b/.test(a.error ?? ''))) {
          authFailed = true;
          next = points.length;
        }
        finished++;
        if (finished % 25 === 0) {
          console.log(`${finished} points, $${budget.spentUsd.toFixed(4)} spent`);
        }
      } finally {
        inFlight--;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const settlement = await client.settleUnknownCosts();
  console.log(
    `${finished} of ${points.length} points finished; $${budget.spentUsd.toFixed(4)} reported, ` +
      `+$${settlement.settledUsd.toFixed(4)} settled for ${unpriced} unpriced attempts` +
      `${finished < points.length && (stopped || budget.capped) ? ' (stopped at the spend cap)' : ''}`,
  );
  if (authFailed) {
    console.error('The API refused the key (HTTP 401/403); stopped.');
    process.exitCode = 1;
  }
}

function sameAnswer(a: AnswerLine, b: AnswerLine): boolean {
  return (
    a.actionId === b.actionId &&
    JSON.stringify(a.targets ?? null) === JSON.stringify(b.targets ?? null)
  );
}

function report(argv: string[]): void {
  const points = new Map(
    readFileSync(arg(argv, '--points') ?? 'compact-ab-points.jsonl', 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((l) => JSON.parse(l) as DecisionPoint)
      .map((p) => [p.id, p]),
  );
  const byPoint = new Map<string, Partial<Record<AnswerLine['arm'], AnswerLine>>>();
  for (const line of readFileSync(
    arg(argv, '--answers') ?? 'compact-ab-answers.jsonl',
    'utf8',
  ).split('\n')) {
    if (line.trim() === '') continue;
    const a = JSON.parse(line) as AnswerLine;
    (byPoint.get(a.point) ?? byPoint.set(a.point, {}).get(a.point)!)[a.arm] = a;
  }
  // The menu entries that do nothing now: pass priority, let an ability resolve, decline a
  // "may", find nothing.
  const isPass = (p: DecisionPoint, id: number | undefined): boolean => {
    const action = p.menu.find((m) => m.id === id);
    return action !== undefined && PASS_TYPES.has(action.type);
  };
  type Row = {
    n: number;
    ff: number;
    fc: number;
    invalid: Record<string, number>;
    cPassFAct: number;
    cActFPass: number;
    f2PassF1Act: number;
    f2ActF1Pass: number;
  };
  const rows = new Map<string, Row>();
  const row = (key: string): Row =>
    rows.get(key) ??
    rows
      .set(key, {
        n: 0,
        ff: 0,
        fc: 0,
        invalid: {},
        cPassFAct: 0,
        cActFPass: 0,
        f2PassF1Act: 0,
        f2ActF1Pass: 0,
      })
      .get(key)!;
  let tokens = { full: 0, compact: 0, n: 0 };
  for (const [id, arms] of byPoint) {
    const p = points.get(id);
    const { full1, full2, compact } = arms;
    if (p === undefined || full1 === undefined || full2 === undefined || compact === undefined)
      continue;
    for (const key of [
      'ALL',
      `${p.decisionType} ${p.ownTurn ? 'own' : 'opp'}${p.canAct ? ' canAct' : ''}`,
    ]) {
      const r = row(key);
      for (const a of [full1, full2, compact])
        if (!a.valid) r.invalid[a.arm] = (r.invalid[a.arm] ?? 0) + 1;
      if (!full1.valid || !full2.valid || !compact.valid) continue;
      r.n++;
      if (!sameAnswer(full1, full2)) r.ff++;
      if (!sameAnswer(full2, compact)) r.fc++;
      if (isPass(p, compact.actionId) && !isPass(p, full2.actionId)) r.cPassFAct++;
      if (!isPass(p, compact.actionId) && isPass(p, full2.actionId)) r.cActFPass++;
      if (isPass(p, full2.actionId) && !isPass(p, full1.actionId)) r.f2PassF1Act++;
      if (!isPass(p, full2.actionId) && isPass(p, full1.actionId)) r.f2ActF1Pass++;
    }
    if (full1.promptTokens !== undefined && compact.promptTokens !== undefined) {
      tokens = {
        full: tokens.full + full1.promptTokens,
        compact: tokens.compact + compact.promptTokens,
        n: tokens.n + 1,
      };
    }
  }
  const pct = (a: number, n: number): string => (n === 0 ? '-' : `${((100 * a) / n).toFixed(1)}%`);
  console.log(
    'group | n | full vs full differ | compact vs full differ | compact passes, full acts | compact acts, full passes | (full2 passes, full1 acts) | (full2 acts, full1 passes) | invalid',
  );
  for (const [key, r] of [...rows].sort((a, b) =>
    a[0] === 'ALL' ? -1 : b[0] === 'ALL' ? 1 : b[1].n - a[1].n,
  )) {
    console.log(
      `${key} | ${r.n} | ${r.ff} (${pct(r.ff, r.n)}) | ${r.fc} (${pct(r.fc, r.n)}) | ${r.cPassFAct} | ${r.cActFPass} | ${r.f2PassF1Act} | ${r.f2ActF1Pass} | ${JSON.stringify(r.invalid)}`,
    );
  }
  if (tokens.n > 0) {
    console.log(
      `prompt tokens per call: full ${Math.round(tokens.full / tokens.n)}, compact ${Math.round(tokens.compact / tokens.n)} over ${tokens.n} points`,
    );
  }
}

function readPoints(path: string): DecisionPoint[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as DecisionPoint);
}

/** Every rewrite on must rebuild the compact prompt the provider built, byte for byte. */
function check(argv: string[]): void {
  const points = readPoints(arg(argv, '--points') ?? 'compact-ab-points.jsonl');
  const off = points.filter(
    (p) =>
      JSON.stringify(variantPrompt(p.full, {}).messages) !== JSON.stringify(p.compact.messages),
  );
  const none = points.filter(
    (p) => JSON.stringify(variantPrompt(p.full, NONE).messages) !== JSON.stringify(p.full.messages),
  );
  console.log(
    `${points.length} points: all-on differs from the provider's compact prompt on ${off.length}, all-off differs from full on ${none.length}`,
  );
  if (off.length > 0 || none.length > 0) process.exitCode = 1;
}

/**
 * Each ablation arm against the A/B's two full answers on the same points. Pass, pass-and-yield
 * and yield count as one answer. A rate is the mean of the arm's disagreement with full1 and with
 * full2, so it compares directly with full1 against full2.
 */
function ablationReport(argv: string[]): void {
  const points = new Map(
    readPoints(arg(argv, '--points') ?? 'compact-ab-points.jsonl').map((p) => [p.id, p]),
  );
  const byPoint = new Map<string, Record<string, AnswerLine>>();
  // `--ablation` is left out when the answers hold their own baseline (`--in-run-baseline`).
  const answersPath = arg(argv, '--answers');
  if (answersPath === undefined) throw new Error('--answers is required');
  for (const path of [answersPath, arg(argv, '--ablation')]) {
    if (path === undefined) continue;
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (line.trim() === '') continue;
      const a = JSON.parse(line) as AnswerLine;
      (byPoint.get(a.point) ?? byPoint.set(a.point, {}).get(a.point)!)[a.arm] = a;
    }
  }
  const yields = new Set(['pass', 'passAndYieldTurn', 'yieldToAbility']);
  const key = (p: DecisionPoint, a: AnswerLine): string => {
    const type = p.menu.find((m) => m.id === a.actionId)?.type;
    return type !== undefined && yields.has(type)
      ? 'pass'
      : `${a.actionId}:${JSON.stringify(a.targets ?? null)}`;
  };
  const arms = ['full2', ...Object.keys(ABLATION_ARMS), 'compact'];
  const rewrites = Object.keys(SINGLE_REWRITE_ARMS);
  const stats = Object.fromEntries(
    arms.map((arm) => [arm, { n: 0, differ: 0, passVsAct: 0, actVsPass: 0, saved: 0, base: 0 }]),
  );
  for (const [id, answers] of byPoint) {
    const p = points.get(id);
    const { full1, full2, full3 } = answers;
    // A point the ablation answered: every arm is then measured on the same decisions. With an
    // in-run baseline there is no full3, and token savings are measured against full1.
    if (p === undefined || full1?.valid !== true || full2?.valid !== true) continue;
    if (!rewrites.some((arm) => answers[arm]?.valid === true)) continue;
    const reference = full3 ?? full1;
    for (const arm of arms) {
      const a = answers[arm];
      if (a?.valid !== true) continue;
      const s = stats[arm]!;
      const refs = arm === 'full2' ? [full1] : [full1, full2];
      s.n += refs.length;
      for (const ref of refs) {
        const [mine, theirs] = [key(p, a), key(p, ref)];
        if (mine !== theirs) s.differ++;
        if (mine === 'pass' && theirs !== 'pass') s.passVsAct++;
        if (mine !== 'pass' && theirs === 'pass') s.actVsPass++;
      }
      if (reference.promptTokens !== undefined && a.promptTokens !== undefined && arm !== 'full2') {
        s.base += reference.promptTokens;
        s.saved += reference.promptTokens - a.promptTokens;
      }
    }
  }
  console.log(
    'arm | comparisons | differ from full | 95% interval | passes where full acts | acts where full passes | prompt tokens saved',
  );
  for (const arm of arms) {
    const s = stats[arm]!;
    if (s.n === 0) continue;
    const rate = s.n === 0 ? 0 : s.differ / s.n;
    // Wilson interval on the comparisons (the two per point are not independent, so it is optimistic).
    const z = 1.96;
    const centre = (rate + (z * z) / (2 * s.n)) / (1 + (z * z) / s.n);
    const half =
      (z * Math.sqrt((rate * (1 - rate)) / s.n + (z * z) / (4 * s.n * s.n))) / (1 + (z * z) / s.n);
    console.log(
      `${arm === 'full2' ? 'full2 (noise)' : arm} | ${s.n} | ${(100 * rate).toFixed(1)}% | ${(100 * (centre - half)).toFixed(1)}-${(100 * (centre + half)).toFixed(1)}% | ${s.passVsAct} | ${s.actVsPass} | ${s.base === 0 ? '-' : `${((100 * s.saved) / s.base).toFixed(1)}%`}`,
    );
  }
}

const [command, ...rest] = process.argv.slice(2);
const run =
  command === 'collect'
    ? collect(rest)
    : command === 'ask'
      ? ask(rest)
      : command === 'ablate'
        ? ask(rest, true)
        : command === 'check'
          ? Promise.resolve(check(rest))
          : command === 'report'
            ? Promise.resolve(report(rest))
            : command === 'ablation-report'
              ? Promise.resolve(ablationReport(rest))
              : Promise.reject(
                  new Error('usage: compact-ab collect|ask|ablate|check|report|ablation-report'),
                );
run.catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
