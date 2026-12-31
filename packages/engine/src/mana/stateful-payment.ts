import { copyData } from '../state/copy-data';
import { getCached, setCached, shareDefinitionIds, withReadScope } from '../effects/layer-cache';
import { playerLifeLocked } from '../state/phasing';
import type { EnginePermanent, EnginePlayerState, GameContext } from '../state/types';
import type {
  LifeBudget,
  ManaAllowance,
  ManaSource,
  ManaUnit,
  ParsedManaCost,
  PaymentPlan,
  ProducedMana,
} from './cost';
import { emptyCost, planPayment } from './cost';
import { payManaCost } from '../effects/resolve';
import { UnmodeledCardError } from '../errors';
import type { PendingDecision } from '../decisions';
import { battlefieldCharacteristics } from '../effects/continuous';
import type { AbilityCost, ManaAbilitySpec, ManaEntry } from '../cards/ability';
import { activationInvariantProduction } from '../cards/mana-production';
import { pipsPayableWithLife, totalPips } from './cost';
import { resolveProduction, lifeBudget } from '../state/queries';
import {
  characteristicsFixedDuringPayment,
  counterIsInert,
  countFixedWhileNothingLeaves,
  definitionsDeparturesCanMove,
  definitionsInPlay,
  departuresCannotAddCapacity,
  gateCannotOpenDuringPayment,
  gateReadsOpponentsPoison,
  withoutIdleKeywordGrants,
  readsPower,
  leavingPermanentsKeepProduction,
  paymentLeavesLifeAlone,
  selectorOnlyFallsAsPermanentsLeave,
  stableSelector,
} from './payment-stability';
import type { Condition } from '../cards/condition';
import type { Characteristics } from '../cards/continuous-types';
import type { Selector } from '../cards/selector';
import { countWork } from '../work-counters';

const bounds = { states: 2048, activations: 32, productions: 256, lifeGainOrders: 64 };

/** A decision that only orders life-gain replacements (`replaceLifeGain`, CR 616.1). */
function onlyLifeGainOrder(decision: PendingDecision): boolean {
  return (
    decision.options.length > 0 &&
    decision.options.every((option) => option.type === 'lifeGainReplacement')
  );
}
/**
 * A copy to replay activations on. It leaves out the spectator snapshots and the debug log: no
 * rule reads them, and where nothing drains them (a bot game, a test) they grow with every event.
 * Logged events are appended and never edited, and a definition is replaced whole, never edited
 * (`ctx.defs.set`), so the copy shares both and owns only its log and map. Deep-copying all of it
 * made each searched state of a 58-turn fuzz game cost over a second.
 */
function clone(ctx: GameContext): GameContext {
  countWork('stateCopies');
  const { sequenceSnapshots: _snapshots, eventLog, ...state } = ctx.state;
  const copy: GameContext = {
    state: { ...copyData(state), eventLog: eventLog.slice() },
    defs: new Map(ctx.defs),
    debugLog: [],
    rng: ctx.rng.clone(),
  };
  // The copy starts with the original's layer results: its state is the same, and the cache is
  // checked against a digest of the copy's own state on every read, so a copy that diverges
  // recomputes. Starting cold cost a full layer pass for every state the search visits.
  shareDefinitionIds(ctx, copy);
  const layers = getCached(ctx);
  if (layers !== undefined) setCached(copy, layers);
  return copy;
}

/**
 * The most a source can produce while no activation can raise production: its units. That holds
 * for a dynamic source too (Exotic Orchard, Reflecting Pool, Mox Amber): `manaSourcesFor` has
 * already resolved its symbols in this state. They are read from permanents' characteristics,
 * exile contents, entry choices and commander identity, and a fixed-capacity activation (tap and
 * mana costs, a life gain or damage rider) changes none of them. That is the same premise the
 * count bound rests on: if an activation could change a characteristic, it could add a mana
 * ability too. Counting the dynamic source as "any type" instead let an Orchard that makes only
 * {G} pass for a white source, and the search tried every subset of the other lands to disprove
 * it. An amount, or production replaced "instead if" a condition holds, counts the same way when
 * `amountCannotRise` or `fixedCondition` says no activation can raise it. Null for production no
 * ceiling covers: any other state-dependent amount or condition, or a rider's addition.
 */
function ceilingUnits(
  source: ManaSource,
  amountCannotRise: (amount: NonNullable<ManaAbilitySpec['amount']>) => boolean,
  fixedCondition: (condition: Condition) => boolean,
  cannotStart: (condition: Condition) => boolean,
): ManaUnit[] | null {
  if (source.stateDependentProduction !== true) return source.units;
  const spec = source.productionSpec;
  if (spec === undefined) return null;
  // A rider's own bonus or multiple is fixed, but it applies to whichever alternative holds.
  if (spec.riders !== undefined && spec.conditionalUnits !== undefined) return null;
  if (spec.conditionalUnits !== undefined && !fixedCondition(spec.conditionalUnits.condition)) {
    // "Add one mana of any color; two of any one color if you control a power 4+ creature"
    // (Ilysian Caryatid) where the gate can change during the payment (a Treasure sacrificed for
    // mana can shut it): which alternative applies is not known, so bound by all of them. Each
    // position offers every symbol any alternative offers there (the units resolved now are one
    // of the alternatives), and the source makes as many units as its largest. An overestimate
    // can only prune an impossible payment. A source whose symbols are also dynamic or counted
    // has no such list.
    if (spec.amount !== undefined || spec.dynamic !== undefined) return null;
    // A condition that can only stop holding (`cannotStart`) never reaches its "instead" units
    // unless it holds now, and then they are the units resolved now: the source makes what it
    // makes now or its base units. Counting the "instead" units anyway let an Ilysian Caryatid with
    // no power 4 creature in play count as two mana, and an unpayable eleven-pip spell searched
    // every order of nine sources until the state budget halted the game (fuzz-123).
    const alternatives = cannotStart(spec.conditionalUnits.condition)
      ? [source.units, spec.units]
      : [source.units, spec.units, spec.conditionalUnits.units];
    const count = Math.max(...alternatives.map((units) => units.length));
    return Array.from({ length: count }, (_unused, position) => [
      ...new Set(alternatives.flatMap((units) => units[position] ?? [])),
    ]);
  }
  if (spec.amount !== undefined && !amountCannotRise(spec.amount)) return null;
  if (
    spec.amount === undefined &&
    spec.conditionalUnits === undefined &&
    spec.dynamic === undefined &&
    spec.riders === undefined
  )
    return null;
  return source.units;
}

/**
 * The source as the colored bound sees it: at its ceiling units. A conditional source's
 * alternatives disagree on `linked` (and an activation can flip which one applies), so its ceiling
 * must not keep the constraint of the alternative resolved now.
 */
function ceilingSource(source: ManaSource, units: ManaUnit[]): ManaSource {
  if (source.productionSpec?.conditionalUnits === undefined) return { ...source, units };
  const { linked: _linked, ...unlinked } = source;
  return { ...unlinked, units };
}

/**
 * The mana abilities a payment can activate. One that only works by hand with priority (Wall of
 * Roots, Lion's Eye Diamond) is never among the sources (`manaSourcesFor`), so its cost and
 * production say nothing about a payment. Reading them dropped every bound, and one Wall of Roots
 * beside a Treasure halted the game on an unpayable spell (random deck 7393).
 */
function paymentAbilities(chars: Characteristics): Characteristics['manaAbilities'] {
  return chars.manaAbilities.filter(
    (ability) => ability.manualOnly !== true && ability.onlyAsInstant !== true,
  );
}

export function needsStatefulManaPayment(
  ctx: GameContext,
  player: EnginePlayerState,
  cost: ParsedManaCost,
  lifeReserved: number,
): boolean {
  const charsOf = battlefieldCharacteristics(ctx);
  const abilities = ctx.state.battlefield
    .filter((p) => p.controllerId === player.id)
    .flatMap((p) => paymentAbilities(charsOf(p)));
  return (
    abilities.some((a) => !activationInvariantProduction(a)) ||
    (abilities.some((a) => (a.onActivate?.length ?? 0) > 0) &&
      (lifeReserved > 0 ||
        pipsPayableWithLife(cost, lifeBudget(ctx, player)) > 0 ||
        abilities.some((a) =>
          a.costs?.some((c) => ['payLife', 'payLifeValue', 'removeCounters'].includes(c.kind)),
        )))
  );
}

/**
 * Set `MTG_VERIFY_MANA_PLAN=1` to run every stateful payment twice, once with the capacity bound
 * as it stood before gated sources could join it, and throw if the two disagree on the plan or on
 * the error. In the style of `MTG_VERIFY_LAYER_CACHE`; fuzz runs with it on.
 */
const VERIFY_MANA_PLAN =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    'MTG_VERIFY_MANA_PLAN'
  ] === '1';

type Outcome = { plan: PaymentPlan | null } | { error: unknown };

function outcomeOf(run: () => PaymentPlan | null): Outcome {
  try {
    return { plan: run() };
  } catch (error) {
    return { error };
  }
}

function describeOutcome(outcome: Outcome): string {
  if ('plan' in outcome) return JSON.stringify(outcome.plan);
  const { error } = outcome;
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** `staticSolve`'s answer when the board is not a static payment. */
const handBack = Symbol('hand back to the search');

/**
 * How many times each of `ids` stands quoted in the JSON `text`, read once whatever their number:
 * a board of 300 tokens has 600 ids to look for in a state of several megabytes.
 */
export function quotedCounts(text: string, ids: ReadonlySet<string>): Map<string, number> {
  const counts = new Map<string, number>();
  let longest = 0;
  for (const id of ids) longest = Math.max(longest, id.length);
  let open = text.indexOf('"');
  while (open >= 0) {
    const close = text.indexOf('"', open + 1);
    if (close < 0) break;
    if (close - open - 1 <= longest) {
      const id = text.slice(open + 1, close);
      if (ids.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    open = close;
  }
  return counts;
}

/**
 * Classes of interchangeable permanents among `cardIds`, by card id: two permanents share a class
 * when nothing in the game can tell them apart. Their state is identical once their own ids and
 * timestamps are set aside, their definition has no static ability (whose timestamp order could
 * matter), and nothing else in the game state names either one: no effect, Aura, stack object,
 * trigger, combat assignment or choice. Activating one of them then leads to a game the same as
 * activating the other, up to which id is which, so a search that has tried one need not try the
 * other: it finds the same first plan, without the work of failing again. Thirty-six Treasures
 * are one choice instead of thirty-six (fuzz-26, fuzz-218). A permanent with no partner, or one
 * something names, has no class. The event log is history, not a reference, and is left out.
 */
export function interchangeablePermanents(
  ctx: GameContext,
  cardIds: readonly string[],
): Map<string, string> {
  const wanted = new Set(cardIds);
  const groups = new Map<string, { cardId: string; text: string; id: string }[]>();
  for (const perm of ctx.state.battlefield) {
    if (!wanted.has(perm.cardId)) continue;
    const def = ctx.defs.get(perm.oracleId);
    if (def === undefined || def.staticEffects.length > 0 || (def.ruleStatics?.length ?? 0) > 0)
      continue;
    const text = JSON.stringify(perm, (key, value: unknown) =>
      key === 'timestamp' || key === 'counterTimestamps' ? undefined : value,
    );
    const masked = text
      .split(`"${perm.id}"`)
      .join('"#self-object"')
      .split(`"${perm.cardId}"`)
      .join('"#self-card"');
    const group = groups.get(masked) ?? [];
    group.push({ cardId: perm.cardId, text, id: perm.id });
    groups.set(masked, group);
  }
  const classes = new Map<string, string>();
  const paired = [...groups].filter(([, group]) => group.length >= 2);
  if (paired.length === 0) return classes;
  const inState = quotedCounts(
    JSON.stringify({ ...ctx.state, eventLog: [], sequenceSnapshots: undefined }),
    new Set(paired.flatMap(([, group]) => group.flatMap((member) => [member.id, member.cardId]))),
  );
  for (const [masked, group] of paired) {
    for (const member of group) {
      const ids = new Set([member.id, member.cardId]);
      const inItself = quotedCounts(member.text, ids);
      if ([...ids].every((id) => inState.get(id) === inItself.get(id)))
        classes.set(member.cardId, masked);
    }
  }
  // A class needs two members: one whose partners are all referenced stands alone.
  const sizes = new Map<string, number>();
  for (const key of classes.values()) sizes.set(key, (sizes.get(key) ?? 0) + 1);
  for (const [cardId, key] of classes) if (sizes.get(key)! < 2) classes.delete(cardId);
  return classes;
}

/**
 * A source whose activation only taps its permanent and adds the mana chosen for it: a `{T}` cost
 * and nothing else, no rider, no convoke, nothing it consumes. Activating one changes the game
 * only by that tap, the pool, and triggers that wait for the stack, so under fixed capacity the
 * sources left afterwards are the same ones minus every ability of the tapped permanent.
 */
export function tapOnlySource(source: ManaSource): boolean {
  return (
    source.costs.length === 1 &&
    source.costs[0]!.kind === 'tap' &&
    source.manaCost === undefined &&
    (source.onActivate?.length ?? 0) === 0 &&
    source.convoke !== true &&
    source.sacrifices === undefined &&
    source.taps === undefined &&
    source.resources === undefined &&
    (source.stateDependentProduction !== true || source.productionSpec !== undefined)
  );
}

/**
 * A source that pays by sacrificing and makes a fixed amount of mana (Ashnod's Altar, Phyrexian
 * Altar, Illuminor Szeras once its victim is pinned). Its production is already resolved and no
 * activation of it can raise what another source makes, so the final payment solves it exactly,
 * victims included, instead of the search replaying it: a replay would have to name the victim,
 * and the victim is the player's choice (the plan carries the source unpinned, and paying asks).
 */
export function sacrificeSource(source: ManaSource): boolean {
  return (
    source.sacrifices !== undefined &&
    source.convoke !== true &&
    source.productionSpec === undefined &&
    source.stateDependentProduction !== true &&
    source.costs.every(
      (cost) => cost.kind === 'tap' || cost.kind === 'mana' || cost.kind === 'sacrificeOther',
    )
  );
}

/**
 * A source that pays by sacrificing itself and nothing else (a Treasure, Lotus Petal): `{T}` and
 * sacrifice-self costs only, a fixed production, no rider. Like a tap-only source, activating it
 * changes the game only by its own leaving and the pool.
 */
export function selfSacrificeSource(source: ManaSource): boolean {
  return (
    source.costs.some((cost) => cost.kind === 'sacrificeSelf') &&
    source.costs.every((cost) => cost.kind === 'tap' || cost.kind === 'sacrificeSelf') &&
    source.manaCost === undefined &&
    (source.onActivate?.length ?? 0) === 0 &&
    source.convoke !== true &&
    source.sacrifices === undefined &&
    source.taps === undefined &&
    source.resources === undefined &&
    source.stateDependentProduction !== true
  );
}

/**
 * A source that taps and pays mana to make a fixed production (a filter land's "{B/R}, {T}: Add
 * {B}{B}", Signets): the mana it spends comes from the same payment, which `planPayment` already
 * sequences (`solveWithCostly`), and activating it changes nothing else.
 */
export function manaCostTapSource(source: ManaSource): boolean {
  return (
    source.manaCost !== undefined &&
    source.costs.some((cost) => cost.kind === 'tap') &&
    source.costs.every((cost) => cost.kind === 'tap' || cost.kind === 'mana') &&
    (source.onActivate?.length ?? 0) === 0 &&
    source.convoke !== true &&
    source.sacrifices === undefined &&
    source.taps === undefined &&
    source.resources === undefined &&
    (source.stateDependentProduction !== true || source.productionSpec !== undefined)
  );
}

/**
 * A source that pays by tapping its own permanent and another untapped one ("{T}, Tap an untapped
 * creature you control: Add one mana of any color", Jaspera Sentinel, Holdout Settlement) and
 * makes a fixed amount of mana. Like `sacrificeSource`, the final payment solves it exactly: its
 * `taps` groups name the eligible creatures, and `planPayment` gives each source its own
 * distinct one that no other source of the payment taps for its cost or its mana, which a replay
 * would have to pin to one creature. It has a `{T}` of its own (so it makes its mana once, like
 * every source the capacity argument counts), no rider, no mana cost (the final solver sets
 * restricted pool mana aside for sources that cost mana, `solveWithCostly`, so it is not exact
 * there), and exactly one tapOther group per `tapOther` cost; `tapOthers`, `tapXOthers` and
 * crew-style costs stay outside.
 */
export function tapOtherSource(source: ManaSource): boolean {
  const tapOthers = source.costs.filter((cost) => cost.kind === 'tapOther').length;
  return (
    tapOthers > 0 &&
    source.taps !== undefined &&
    source.taps.length === tapOthers &&
    source.costs.some((cost) => cost.kind === 'tap') &&
    source.costs.every((cost) => cost.kind === 'tap' || cost.kind === 'tapOther') &&
    source.manaCost === undefined &&
    source.convoke !== true &&
    source.sacrifices === undefined &&
    source.resources === undefined &&
    source.fromHand !== true &&
    (source.onActivate?.length ?? 0) === 0 &&
    source.productionSpec === undefined &&
    source.stateDependentProduction !== true
  );
}

/**
 * A source with no {T} that repeats by tapping other untapped permanents ("Tap three untapped Elves
 * you control: Add {G}{G}{G}", Heritage Druid) for a fixed production, with no rider and no other
 * cost. `manaSourcesFor` lists it once per activation the board allows, and `planPayment` gives
 * every activation its own distinct permanents, so the static solve settles it exactly: tapping is
 * all that happens. The searches would have to replay it, so it stays outside their phases.
 */
export function tapRepeatSource(source: ManaSource): boolean {
  return (
    source.taps !== undefined &&
    source.costs.length > 0 &&
    source.costs.every((cost) => cost.kind === 'tapOther' || cost.kind === 'tapOthers') &&
    source.manaCost === undefined &&
    source.convoke !== true &&
    source.sacrifices === undefined &&
    source.resources === undefined &&
    source.fromHand !== true &&
    (source.onActivate?.length ?? 0) === 0 &&
    source.productionSpec === undefined &&
    source.stateDependentProduction !== true
  );
}

/**
 * Whether `planPayment` can miss a payment from these sources and this pool: its pass for sources
 * that cost mana to activate sets restricted mana aside (see `solveWithCostly`), so where both are
 * present its "no" proves nothing. A creature-only Ancient Ziggurat and a Signet pay {2}{U}{U}
 * that it rejects (found by Codex review). Neither the static solve nor the colored capacity bound
 * may then stand in for the search.
 */
function staticSolverIncomplete(
  sources: readonly ManaSource[],
  pool: readonly { restriction?: unknown }[],
): boolean {
  return (
    sources.some((source) => source.manaCost !== undefined) &&
    (sources.some((source) => source.restriction !== undefined) ||
      pool.some((entry) => entry.restriction !== undefined))
  );
}

/**
 * Dynamic production that reads nothing a payer's own permanent leaving could change: the
 * opponents' lands, the commander's identity, a color chosen on entry, cards exiled with it.
 */
const BOARD_BLIND_DYNAMIC: ReadonlySet<string> = new Set([
  'opponentLandColors',
  'commanderIdentity',
  'chosenColor',
  'exiledWithSourceColors',
]);

/** Costs of a permanent's mana ability that leave the permanent itself on the battlefield. */
const STAYING_COST_KINDS: ReadonlySet<AbilityCost['kind']> = new Set<AbilityCost['kind']>([
  'tap',
  'mana',
  'payLife',
  'payEnergy',
  'exertSelf',
  'tapOther',
  'sacrificeOther',
]);

/**
 * "{2}: Add one mana of any color" (Energy Refractor) or "{1}{G}: Add one mana of any color"
 * (Nomadic Elf): no {T}, so it repeats, and its whole price is mana that no life can pay. Returns
 * how much mana that is, or null for any other ability. {B} is left out because K'rrik lets life
 * pay it, and so are hybrid and Phyrexian symbols.
 */
function converterPrice(costs: readonly AbilityCost[] | undefined): number | null {
  if (costs === undefined || costs.length !== 1 || costs[0]!.kind !== 'mana') return null;
  const { cost } = costs[0]!;
  const { W, U, B, R, G } = cost.colored;
  const plain = cost.generic + cost.colorless + (cost.snow ?? 0) + W + U + R + G;
  return B === 0 && totalPips(cost) === plain ? plain : null;
}

/** The states one retry for a payment with fewer sacrifices may spend (`withFewerSacrifices`). */
const FEWER_SACRIFICES_STATES = 32;

/** Costs the search pays by replaying the activation on a copy of the game. */
const REPLAYED_COST_KINDS: ReadonlySet<AbilityCost['kind']> = new Set<AbilityCost['kind']>([
  'tap',
  'mana',
  'payLife',
  'payLifeValue',
  'payEnergy',
  'exertSelf',
  'mill',
  'removeCounters',
  'sacrificeSelf',
  'exileSelf',
]);

/** A source the search can replay; any other puts the payment outside its scope. */
const replayable = (source: ManaSource): boolean =>
  !(source.stateDependentProduction && source.productionSpec === undefined) &&
  source.costs.every((cost) => REPLAYED_COST_KINDS.has(cost.kind));

/** A selector that matches nothing but creatures. */
function requiresCreature(selector: Selector): boolean {
  if (selector.kind === 'allOf') return selector.of.some(requiresCreature);
  return selector.kind === 'type' && selector.value === 'Creature';
}

/** Actual activation replay, including post-cost production, with no strategic cost decisions. */
export function planStatefulManaPayment(
  ctx: GameContext,
  player: EnginePlayerState,
  cost: ParsedManaCost,
  allows: ManaAllowance,
  sourcesFor: (ctx: GameContext, player: EnginePlayerState) => readonly ManaSource[],
  reservedObjectIds: ReadonlySet<string>,
  lifeReserved: number,
  energyReserved: number,
): PaymentPlan | null {
  const trace: { staticSolve?: boolean } = {};
  const run = (current: boolean) =>
    searchPayment(
      ctx,
      player,
      cost,
      allows,
      sourcesFor,
      reservedObjectIds,
      lifeReserved,
      energyReserved,
      current,
      current ? trace : undefined,
    );
  if (!VERIFY_MANA_PLAN) return run(true);
  // Without the premise the current search drops the bound the old one trusted, so it may find a
  // payment the old one wrongly ruled out; there is nothing to compare against.
  if (!characteristicsFixedDuringPayment(definitionsInPlay(ctx))) return run(true);
  const legacy = outcomeOf(() => run(false));
  const current = outcomeOf(() => run(true));
  // The static solve picks its own plan; what must agree is whether the cost can be paid at all.
  // Where the old search ran out of budget it gave no answer to compare: the current one answers
  // boards it halted on (a Treasure pile, a counted amount under the bound).
  const settled = (outcome: Outcome): string =>
    'plan' in outcome
      ? outcome.plan === null
        ? 'unpayable'
        : 'payable'
      : describeOutcome(outcome);
  const [was, now] = trace.staticSolve
    ? [settled(legacy), settled(current)]
    : [describeOutcome(legacy), describeOutcome(current)];
  const legacyHalted =
    'error' in legacy &&
    legacy.error instanceof UnmodeledCardError &&
    !('error' in current && current.error instanceof UnmodeledCardError);
  if (was !== now && !legacyHalted)
    throw new Error(
      `engine bug: mana plan verification failed for ${player.id}: before ${was}, now ${now}`,
    );
  if ('error' in current) throw current.error;
  return current.plan;
}

/**
 * The search behind `planStatefulManaPayment`. `current` false runs it as it was before the gated
 * bound and the static solve; the verify mode and the agreement tests compare the two.
 */
export function searchPayment(
  ctx: GameContext,
  player: EnginePlayerState,
  cost: ParsedManaCost,
  allows: ManaAllowance,
  sourcesFor: (ctx: GameContext, player: EnginePlayerState) => readonly ManaSource[],
  reservedObjectIds: ReadonlySet<string>,
  lifeReserved: number,
  energyReserved: number,
  /** The bound with gated sources and the static solve; false is the search as it was. */
  current: boolean,
  /** Set when the static solve below answered (`staticSolve`). */
  trace?: { staticSolve?: boolean },
): PaymentPlan | null {
  let states = 0;
  let outsideScope = false;
  /** Second phase: sacrifice sources join the final payment (see `sacrificeSource`). */
  let withSacrifice = false;
  /** Third phase: tapOther sources join the final payment (see `tapOtherSource`). */
  let withTapOther = false;
  /** The states this search may spend; `withFewerSacrifices` lowers it. */
  let stateBudget = bounds.states;
  /** The most activations of one sacrifice source on offer (see `withFewerSacrifices`). */
  let sacrificeCap = Infinity;
  const capped = (list: readonly ManaSource[]): readonly ManaSource[] => {
    if (sacrificeCap === Infinity) return list;
    const offered = new Map<string, number>();
    return list.filter((source) => {
      if (!sacrificeSource(source)) return true;
      const count = (offered.get(source.cardId) ?? 0) + 1;
      offered.set(source.cardId, count);
      return count <= sacrificeCap;
    });
  };
  /** A source a later phase leaves to the final payment instead of replaying. */
  const leftToFinal = (source: ManaSource): boolean =>
    (withSacrifice && (sacrificeSource(source) || signetSource(source))) ||
    (withTapOther && tapOtherSource(source));
  /**
   * "{1}, {T}: Add {G}{U}" beside a sacrifice source: only the final payment can feed it the
   * Altar's mana, because sacrifice mana is never replayed. Its activation taps it and moves mana,
   * so waiting for the final payment changes nothing else. Mox Opal, Simic Signet and Ashnod's
   * Altar halted on a payable {1}{U}.
   */
  const signetSource = (source: ManaSource): boolean =>
    manaCostTapSource(source) && source.productionSpec === undefined;
  /**
   * A replayed candidate does more than tap, pay mana, pay life or pay energy: it takes a
   * permanent off the battlefield ("Sacrifice this:", Treasure, Wild Cantor) or removes counters.
   * The final payment pays every tapOther cost after the replayed activations, so it never tries
   * "tap it for the cost, then sacrifice it", nor activating a tapOther source before a departure
   * or a lost counter closes its gate or changes a static.
   */
  const replayedChangesBoard = (candidates: readonly ManaSource[]): boolean =>
    candidates.some((source) =>
      source.costs.some(
        (cost) =>
          cost.kind !== 'tap' &&
          cost.kind !== 'mana' &&
          cost.kind !== 'exertSelf' &&
          cost.kind !== 'payLife' &&
          cost.kind !== 'payEnergy',
      ),
    );
  /** Thrown from the search once `provablyImpossible` holds: the answer is "not payable". */
  const rootImpossible = {};
  /** The depth bound cut a branch that still had sources to try, in some phase. */
  let depthPruned = false;
  /** Searched states, by the activations that were left when they were searched. */
  const seen = new Map<string, number>();
  /** The activation limit, and whether it cut a branch short. */
  const limit = bounds.activations;
  let cut = false;
  const unsupported = (reason: string): never => {
    throw new UnmodeledCardError(
      'mana payment',
      [reason],
      'proving a changing-resource casting payment',
    );
  };
  const sources: ManaSource[] = [];
  const produced: ProducedMana[] = [];
  /** Per entry of `sources`: the life-gain orders its activation must use, if any. */
  const orders: (number[] | undefined)[] = [];
  // A capacity bound is sound only when no activation can enable another source or increase
  // production. Ignore colors, restrictions, and activation mana costs: that overestimates
  // capacity, so it can only prune an impossible payment. Phyrexian pips may use life instead.
  // A dynamic source (Exotic Orchard) changes which symbols it makes, not how many: it counts at
  // its kind's most (`ceilingUnits`). A gated source ("activate only if you control a Dragon")
  // joins the bound when its gate cannot open during the payment: open now, it is already among
  // the sources and counts at its ceiling; shut now, it stays shut and adds nothing.
  const charsOf = battlefieldCharacteristics(ctx);
  const ownCharacteristics = ctx.state.battlefield
    .filter((permanent) => permanent.controllerId === player.id)
    .map(charsOf);
  const ownAbilities = ownCharacteristics.flatMap(paymentAbilities);
  const payerBudget = lifeBudget(ctx, player, lifeReserved);
  /** Pips a payment may leave to life, so no mana need be found for them. */
  const lifePips = pipsPayableWithLife(cost, payerBudget);
  const characteristicsFixed = characteristicsFixedDuringPayment(
    withoutIdleKeywordGrants(definitionsInPlay(ctx), ownAbilities),
    current &&
      lifeReserved === 0 &&
      payerBudget.blackForLife !== true &&
      paymentLeavesLifeAlone(cost, ownAbilities),
  );
  const premise = current && characteristicsFixed;
  const gatedBound = premise;
  // "Sacrifice a creature: Add {B}{B}" (Ashnod's Altar) or "{T}, Sacrifice another creature" is a
  // fixed-capacity cost too, once nothing in play can give production back when a permanent leaves.
  // Its victim is the player's choice, so the search never makes it (see `outsideScope` below);
  // the bound only has to know that no sacrifice can make another source produce more.
  const isCreature = (permanent: EnginePermanent): boolean =>
    charsOf(permanent).types.includes('Creature');
  // Every sacrifice the payer's mana abilities ask for is of a creature (Phyrexian Altar), so what
  // is not one stays, unless its own mana ability takes it off the battlefield (a Treasure).
  const onlyCreaturesSacrificed = ownAbilities.every((ability) =>
    (ability.costs ?? []).every(
      (cost) => cost.kind !== 'sacrificeOther' || requiresCreature(cost.selector),
    ),
  );
  const departing = definitionsDeparturesCanMove(
    ctx,
    player.id,
    isCreature,
    (permanent) =>
      onlyCreaturesSacrificed &&
      !isCreature(permanent) &&
      paymentAbilities(charsOf(permanent)).every((ability) =>
        (ability.costs ?? []).every((cost) => STAYING_COST_KINDS.has(cost.kind)),
      ),
  );
  // Mox Opal's "three or more artifacts" reads no power, so an anthem beside it moves no gate.
  const powerGated = ownAbilities.some((ability) => readsPower(ability.condition));
  const leavingBound =
    characteristicsFixed && leavingPermanentsKeepProduction(departing, powerGated);
  const sacrificeBound =
    leavingBound &&
    ownAbilities.some((ability) => ability.costs?.some((cost) => cost.kind === 'sacrificeOther'));
  // A source that sacrifices itself (a Treasure, Lotus Petal) is activated once and counted once.
  // Its leaving must give no other source more production: nothing strips what a departure would
  // give back (`leavingBound`), and no static reads a count, a zone or a graveyard that a departure
  // changes (`departuresCannotAddCapacity`). Without it, one Treasure on the board dropped the
  // bound, and seven Treasures searched every order and color trying to pay nine pips before the
  // state budget halted the game (fuzz-173); an unpayable spell on the menu cost about a tenth of
  // a second each.
  const selfSacrificeBounded = leavingBound && departuresCannotAddCapacity(departing, powerGated);
  // A count of permanents ("X is the number of other creatures you control", Brigid, Doun's Mind)
  // stays what it is now when no mana ability sacrifices anything and the count does not read
  // tapped status: under the premise nothing else an activation does can enter, leave or change a
  // counted permanent. Without this one Brigid dropped the bound, and an unpayable {4}{W}{G} from
  // five sources searched every order and color until the state budget halted the game (fuzz-200).
  const nothingLeaves = !ownAbilities.some((ability) =>
    ability.costs?.some((cost) => cost.kind === 'sacrificeSelf' || cost.kind === 'sacrificeOther'),
  );
  const needsTap = (ability: Pick<ManaAbilitySpec, 'costs'>): boolean =>
    ability.costs === undefined || ability.costs.some((cost) => cost.kind === 'tap');
  const readsOwnCounters = (amount: ManaAbilitySpec['amount']): boolean =>
    amount !== undefined &&
    (amount.kind === 'plus' ? readsOwnCounters(amount.of) : amount.kind === 'countersOnSelf');
  /**
   * The payer's mana abilities, without the amounts a counter put on a source by its own rider
   * cannot move. "{T}: Put a charge counter on this. Add X mana, where X is the number of charge
   * counters on this" (Empowered Autogenerator) reads only the permanent the rider has just
   * tapped, so where both the reader and every ability that puts the counter need a {T}, no
   * activation left in the payment reads it. Without this one Autogenerator at the table dropped
   * every bound, and Relic of Legends beside it halted the game (random deck 3017).
   */
  const readersOfCounter = (counter: string): ManaAbilitySpec[] =>
    ownAbilities.every(
      (ability) =>
        needsTap(ability) ||
        !(ability.onActivate ?? []).some(
          (effect) => effect.op === 'putCounters' && effect.counter === counter,
        ),
    )
      ? ownAbilities.map((ability) => {
          if (!needsTap(ability) || !readsOwnCounters(ability.amount)) return ability;
          const { amount: _amount, ...rest } = ability;
          return rest;
        })
      : ownAbilities;
  /**
   * A rider that only puts counters nothing in this payment reads on its own source, or gives life
   * to the opponents, whose life no payment of this player's spends or reads, and a trigger that
   * waits for the next spell cast (Brass Infiniscope).
   */
  const inertRider = (effect: NonNullable<ManaSource['onActivate']>[number]): boolean =>
    premise &&
    (effect.op === 'eachOpponentGainsLife' ||
      effect.op === 'nextCastThisTurn' ||
      (effect.op === 'putCounters' &&
        counterIsInert(effect.counter, definitionsInPlay(ctx), readersOfCounter(effect.counter))));
  // A source's own power ("add an amount of {G} equal to its power", Marwyn) is as fixed under the
  // same premise, unless a cost takes counters off a permanent or a rider puts some on.
  const countersStay = !ownAbilities.some(
    (ability) =>
      ability.costs?.some((cost) => cost.kind.startsWith('removeCounter')) ||
      ability.onActivate?.some((effect) => effect.op === 'putCounters' && !inertRider(effect)),
  );
  /**
   * A gate no payment opens: a board count, or counters on the source itself ("20+ | ...", The
   * Eternity Elevator) while no cost or rider moves a counter, which cannot close either. Without
   * the second, one Elevator at the table dropped every bound, and Relic of Legends beside it
   * halted the game (random deck 3657).
   */
  const gateOnOwnCounters = (condition: Condition): boolean =>
    condition.kind === 'hasCounters' && condition.selector.kind === 'self' && countersStay;
  const gateStaysShut = (condition: Condition): boolean =>
    gateCannotOpenDuringPayment(condition) || gateOnOwnCounters(condition);
  const fixedAmount = (amount: NonNullable<ManaAbilitySpec['amount']>): boolean =>
    premise &&
    // "Add {C} for each charge counter on this" (Everflowing Chalice): nothing that leaves takes
    // counters off another permanent. Without this one Chalice dropped every bound, and beside a
    // Springleaf Drum an unpayable spell halted the game.
    ((amount.kind === 'plus' && fixedAmount(amount.of)) ||
      (amount.kind === 'countersOnSelf' && countersStay) ||
      (nothingLeaves &&
        ((amount.kind === 'countPermanents' && stableSelector(amount.selector)) ||
          // "Your devotion to that color" (Nyx Lotus) reads the printed mana costs of the
          // permanents the payer controls (CR 700.5), which only one leaving can change.
          amount.kind === 'devotionTo' ||
          (amount.kind === 'powerOfSource' && countersStay))));
  // "Add {G}{G} instead if you control ..." the same way: its condition is fixed with the count.
  const fixedCondition = (condition: Condition): boolean =>
    premise && nothingLeaves && countFixedWhileNothingLeaves(condition);
  // "Two mana of any one color instead if you control a creature with power 4 or greater" (Ilysian
  // Caryatid) can only stop holding during a payment that may sacrifice (a Treasure): an `>=` count
  // over a stable selector (`gateCannotOpenDuringPayment`) moves only when a permanent enters, a
  // characteristic a selector reads changes, or a permanent leaves. Under the bounds that call this
  // (`boundedCapacity`, `tapBound`) every cost and rider only taps, pays mana, life or energy, or
  // sacrifices, so nothing enters; `premise` keeps a tap, a mana payment or a life payment from
  // changing a characteristic; and a departure lowers the count by the permanent that leaves and
  // raises no other permanent's power, type or abilities, because nothing that leaves can end an
  // effect that holds one back (`leavingPermanentsKeepProduction` with power counted) and no static
  // in play reads a count, a zone or a graveyard a departure moves (`departuresCannotAddCapacity`
  // with power counted). The selector must also be one whose matches only shrink as effects end
  // (`selectorOnlyFallsAsPermanentsLeave`: not `powerAtMost`, not a negation), and no permanent may
  // be controlled only while another is on the battlefield, since that control ends with it.
  // So a condition false now stays false.
  const nothingComesBack =
    premise &&
    !ctx.state.battlefield.some((permanent) =>
      (permanent.controlChanges ?? []).some(
        (change) =>
          change.duration.kind === 'whileSourceOnBattlefield' ||
          change.duration.kind === 'whileAttachedSource' ||
          change.duration.kind === 'whileCounter',
      ),
    );
  // Power counts in both only for a selector that reads it: "the number of Elves" (Wirewood
  // Channeler) stays a ceiling beside "gets +1/+1 for each Equipment you control" (Bearded Axe).
  // Without this one Axe at the table dropped the bound, and an unpayable {6} from five Islands and
  // a Terrarion took 20 seconds (random deck 2208).
  const departuresLowerCounts = (selector: Selector): boolean => {
    const power = readsPower(selector);
    return (
      nothingComesBack &&
      leavingPermanentsKeepProduction(departing, power) &&
      departuresCannotAddCapacity(departing, power)
    );
  };
  const conditionCannotStart = (condition: Condition): boolean =>
    gateCannotOpenDuringPayment(condition) &&
    condition.kind === 'countPermanents' &&
    departuresLowerCounts(condition.selector) &&
    selectorOnlyFallsAsPermanentsLeave(condition.selector);
  // A counted amount falls the same way: "X is the number of other creatures you control" beside a
  // Treasure is not fixed (the Treasure may be a creature), but no departure raises it, so what it
  // makes now is still its ceiling. Without this one Treasure next to Brigid dropped the bound, and
  // {12}{W} from twelve mana searched until the state budget halted the game (fuzz-1024). Only the
  // bounds may use it; the static solve needs the exact amount (`fixedAmount`).
  // Devotion falls with any departure whatever the statics in play do, since it reads printed mana
  // costs: it can rise only if a departure gave the payer a permanent back (random deck 19: Nyx
  // Lotus beside Phyrexian Altar).
  const amountCannotRise = (amount: NonNullable<ManaAbilitySpec['amount']>): boolean =>
    fixedAmount(amount) ||
    (nothingComesBack && amount.kind === 'devotionTo') ||
    (amount.kind === 'countPermanents' &&
      departuresLowerCounts(amount.selector) &&
      stableSelector(amount.selector) &&
      selectorOnlyFallsAsPermanentsLeave(amount.selector));
  // Under fixed capacity the only cost that touches energy pays it and the only riders gain life or
  // deal damage to the controller, so energy never rises and life rises only through a life-gain
  // rider or a damage rider from a lifelink source (with infect it gives poison, not life loss). A
  // reservation the payer cannot meet now then stays unmet in every state, and the search would
  // only try every subset of activations proving so (fuzz-11: {2}{B} and 32 life at 29 life,
  // sixteen lands, halted after a minute).
  const lifeCanRise = ownCharacteristics.some((chars) =>
    paymentAbilities(chars).some((ability) =>
      (ability.onActivate ?? []).some(
        (effect) =>
          effect.op === 'gainLife' ||
          (effect.op === 'damageController' && chars.keywords.includes('lifelink')),
      ),
    ),
  );
  // "{T}, Pay 1 life: Add one mana of any color" (Spire of Industry, Mana Confluence) is fixed
  // capacity too, while no life can come back (`!lifeCanRise`). Paying life only lowers the life
  // total (a negative or unsafe amount is no payment: `payLife` throws), so it never raises
  // production, never opens a gate (a gate that reads life is excluded by `PAYMENT_STATE_KINDS`,
  // and `gateCannotOpenDuringPayment` admits only board counts), and never makes a life
  // reservation easier to meet. A source the payer cannot afford now is not listed, and with no
  // way to gain life it stays unaffordable, so leaving it out of the ceiling is exact. With a
  // life-gain rider it is not: a source hidden now (pay 2 at 1 life) can appear after the gain,
  // so there the cost keeps the bound off. `payLifeValue` stays outside: its amount is evaluated
  // from the state when it is paid, and nothing here proves that value is never negative or that
  // reading it is inert.
  // "{T}, Pay {E}: Add one mana of any color" (Solar Transformer) is fixed capacity for the same
  // reason, with energy for life: no cost or rider here gives energy back (the riders gain life
  // or deal damage), so it only falls. It never raises production or opens a gate
  // (`energyAvailable` is in `PAYMENT_STATE_KINDS`, so no gate or static in play reads it), and a
  // source the payer cannot afford now is not listed and stays unaffordable; counting it would
  // only overestimate.
  // "{T}, Remove two charge counters from this: Add {C}{C}" (Weather Maker): the counters leave the
  // permanent that has just tapped and none come back (a rider that puts one is not inert beside a
  // cost that removes it), so an ability short of counters now stays short. It is fixed while
  // nothing else reads that counter; a cost with no {T} (Gemstone Array) repeats and is refused by
  // `needsActivation`. Without this one Weather Maker dropped the bound, and an unpayable {6} from
  // five mana took 35 seconds (random deck 3826).
  const removesOnlyItsOwn = (counter: string): boolean =>
    premise &&
    counterIsInert(
      counter,
      definitionsInPlay(ctx),
      ownAbilities.map(({ costs, ...ability }) => ({
        ...ability,
        ...(costs === undefined
          ? {}
          : {
              costs: costs.filter((c) => !(c.kind === 'removeCounters' && needsTap({ costs }))),
            }),
      })),
    );
  const keepsCapacity = (cost: AbilityCost): boolean =>
    cost.kind === 'tap' ||
    (cost.kind === 'removeCounters' &&
      typeof cost.count === 'number' &&
      removesOnlyItsOwn(cost.counter)) ||
    cost.kind === 'mana' ||
    // Exerting only changes the next untap step, which no payment reaches.
    cost.kind === 'exertSelf' ||
    (cost.kind === 'payEnergy' && Number.isSafeInteger(cost.amount) && cost.amount >= 0) ||
    (cost.kind === 'payLife' &&
      !lifeCanRise &&
      Number.isSafeInteger(cost.amount) &&
      cost.amount >= 0) ||
    (sacrificeBound && cost.kind === 'sacrificeOther') ||
    (selfSacrificeBounded && cost.kind === 'sacrificeSelf');
  /**
   * Whether every mana ability of the payer's permanents has fixed capacity. `strict` also
   * requires each counted or conditional amount to be fixed (`fixedCondition`), which the static solve needs
   * because it reads production once, at the root. The capacity bound does not: under the premise
   * it counts a conditional source at every alternative it can make (`ceilingUnits`).
   */
  const capacityHolds = (
    strict: boolean,
    keeps: (cost: AbilityCost) => boolean,
    needsActivation: (cost: AbilityCost) => boolean,
    gatesHold: boolean,
  ): boolean =>
    ownAbilities.every(
      (ability) =>
        (ability.amount === undefined ||
          (strict ? fixedAmount(ability.amount) : amountCannotRise(ability.amount))) &&
        (ability.conditionalUnits === undefined ||
          (!strict && premise && ability.amount === undefined && ability.dynamic === undefined) ||
          fixedCondition(ability.conditionalUnits.condition)) &&
        (ability.condition === undefined || (gatesHold && gateStaysShut(ability.condition))) &&
        (ability.costs === undefined ||
          (ability.costs.some(needsActivation) && ability.costs.every(keeps)) ||
          // Each use pays at least what it makes, checked on the listed source in `visit`.
          (!strict && converterPrice(ability.costs) !== null)) &&
        (ability.onActivate ?? []).every(
          (effect) =>
            effect.op === 'gainLife' || effect.op === 'damageController' || inertRider(effect),
        ),
    );
  const keepsActivation = (cost: AbilityCost): boolean =>
    cost.kind === 'tap' ||
    (sacrificeBound && cost.kind === 'sacrificeOther') ||
    (selfSacrificeBounded && cost.kind === 'sacrificeSelf');
  const fixedCapacity = capacityHolds(true, keepsCapacity, keepsActivation, gatedBound);
  /** The same, for the capacity bound (see `capacityHolds`). */
  const boundedCapacity = capacityHolds(false, keepsCapacity, keepsActivation, gatedBound);
  // The same capacity with a tapOther cost allowed, for the third search only (`withTapOther`). The
  // cost taps another untapped permanent, which makes no mana and gives no source anything back
  // (`premise`), so a source with it still pays out once per card, at its ceiling, and the count
  // and colored bounds stay overestimates. The colored bound drops its `taps` groups (see `visit`).
  const boundedCapacityWithTaps = capacityHolds(
    false,
    (cost) => cost.kind === 'tapOther' || keepsCapacity(cost),
    keepsActivation,
    gatedBound,
  );
  // The premise of the impossibility proof (`provablyImpossible`): every ability needs a `{T}`,
  // and its other costs only tap, pay mana, energy or life, or sacrifice the source itself, or tap
  // another untapped permanent ("{T}, Tap an untapped creature you control: Add one mana of any
  // color", Jaspera Sentinel). A sacrifice of another permanent (Ashnod's Altar) is not here: it
  // repeats, one activation per victim, and the proof counts one activation per card.
  const tapBound =
    premise &&
    capacityHolds(
      false,
      (cost) => cost.kind === 'tapOther' || (cost.kind !== 'sacrificeOther' && keepsCapacity(cost)),
      (cost) => cost.kind === 'tap',
      gatedBound,
    );
  // The premise for leaving tapOther sources to the final payment (see the invariants block above
  // `heldBudget`). Tapping takes no permanent off the battlefield, so, unlike a sacrifice, it
  // needs no `leavingPermanentsKeepProduction`; it needs only that a tap changes nothing a source
  // reads, which `premise` gives for statics and this gives for the gates of the payer's own mana
  // abilities: a gate that can neither open nor, being a count over a stable selector, close by a
  // tap. The same holds for what a source makes: a counted amount or a conditional "instead" must
  // be a count over a stable selector too ("{G}{G} instead if you control a tapped creature" would
  // make more once the deferred tapOther cost taps a creature, an order the final payment never
  // tries). A source's own power or counters do not change by a tap either, while no cost or rider
  // moves counters (`countersStay`). Dynamic production (`DynamicManaKind`) reads colors, lands and choices, never tapped
  // status, and `premise` keeps a tap from changing a color.
  const tapOtherBound =
    premise &&
    ownAbilities.every(
      (ability) =>
        (ability.condition === undefined || gateStaysShut(ability.condition)) &&
        (ability.conditionalUnits === undefined ||
          countFixedWhileNothingLeaves(ability.conditionalUnits.condition)) &&
        (ability.amount === undefined ||
          (ability.amount.kind === 'countPermanents' && stableSelector(ability.amount.selector)) ||
          ability.amount.kind === 'devotionTo' ||
          ((ability.amount.kind === 'powerOfSource' || readsOwnCounters(ability.amount)) &&
            countersStay)),
    );
  // The life the colored bound lets a pay-life source spend: what the payer has beyond the spell's
  // own life (no life comes back when this bound runs). The solver reads a `payLife` cost against
  // this total, and its default of 0 would call every such source unpayable.
  const lifeCeiling = (state: GameContext, payer: EnginePlayerState): LifeBudget =>
    lifeBudget(state, payer, lifeReserved);
  /**
   * A source's symbol choices, those the cost still needs first: the colored pips it asks for
   * beyond what the pool already holds. A depth-first search that tried each source's first
   * symbol first paid {B} from an Exotic Orchard and four Treasures by making U, W, W, W and only
   * then B, and on 36 Treasures went 32 deep making W over a {U} one Treasure pays (fuzz-26).
   * Order only: every choice is still tried, so whether a plan exists does not change.
   */
  /** How many of `units` pay a colored pip the cost still needs beyond what `pool` holds. */
  const usefulUnits =
    (pool: readonly ManaEntry[]) =>
    (units: readonly { symbol: string }[]): number => {
      const left = new Map<string, number>(
        Object.entries(cost.colored).filter(([, count]) => count > 0),
      );
      for (const entry of pool)
        if (left.has(entry.symbol)) left.set(entry.symbol, left.get(entry.symbol)! - 1);
      let count = 0;
      for (const { symbol } of units)
        if ((left.get(symbol) ?? 0) > 0) {
          left.set(symbol, left.get(symbol)! - 1);
          count++;
        }
      return count;
    };
  const byNeed = <T extends readonly { symbol: string }[]>(
    choices: readonly T[],
    pool: readonly ManaEntry[],
  ): T[] => {
    const useful = usefulUnits(pool);
    return [...choices].sort((a, b) => useful(b) - useful(a));
  };
  const productions = (source: ManaSource, activation: number): ProducedMana[][] => {
    let choices: ProducedMana[][] = [[]];
    for (const unit of source.units) {
      choices = choices.flatMap((prefix) =>
        unit
          .filter(
            (symbol) =>
              source.linked !== true || prefix.length === 0 || prefix[0]!.symbol === symbol,
          )
          .map((symbol) => [...prefix, { cardId: source.cardId, activation, symbol }]),
      );
      if (choices.length > bounds.productions) unsupported('mana symbol choice budget exceeded');
    }
    return choices;
  };
  /**
   * Replay one activation on a copy of `snapshot`. A life-gain rider may ask its controller to
   * order life-gain replacements (CR 616.1, a "plus 1" and a "twice"); every order is replayed,
   * and one copy is kept per resulting life total, least life first. The orders differ only in
   * the life gained, and more life never makes a payment fail, so a plan proven from the least
   * holds whatever order the player chooses as the payment is made: it carries no answers. A
   * higher total can pay a life cost the least cannot (Toxic Deluge after a bigger gain), so it
   * stays a branch, and a plan through it carries the answers that reach it. Any other decision
   * is outside the scope.
   */
  const runActivation = (
    snapshot: GameContext,
    single: PaymentPlan,
  ):
    | { next: GameContext; nextPlayer: EnginePlayerState; answers?: number[] }[]
    | 'outside'
    | 'unpayable' => {
    const outcomes: { next: GameContext; nextPlayer: EnginePlayerState; answers: number[] }[] = [];
    const pending: number[][] = [[]];
    let runs = 0;
    while (pending.length > 0) {
      const answers = pending.pop()!;
      if (++runs > bounds.lifeGainOrders)
        unsupported('life-gain replacement order budget exceeded');
      const next = clone(snapshot);
      const nextPlayer = next.state.players.find((p) => p.id === player.id)!;
      const activation = payManaCost(
        next,
        nextPlayer,
        emptyCost(),
        { kind: 'other' },
        [],
        reservedObjectIds,
        single,
      );
      try {
        let used = 0;
        let step = activation.next();
        while (!step.done) {
          const decision = step.value;
          if (!onlyLifeGainOrder(decision)) {
            activation.return(undefined as never);
            return 'outside';
          }
          let index: number;
          if (used < answers.length) index = answers[used]!;
          else {
            for (let other = decision.options.length - 1; other >= 1; other--)
              pending.push([...answers.slice(0, used), other]);
            answers.push(0);
            index = 0;
          }
          used += 1;
          step = activation.next({ index, targets: new Map() });
        }
      } catch (error) {
        if (error instanceof UnmodeledCardError) throw error;
        if (
          error instanceof Error &&
          (error.message === 'life cost became unpayable' ||
            error.message.endsWith("'s own mana cost became unpayable") ||
            error.message === 'engine bug: counter cost became unpayable' ||
            error.message === 'engine bug: energy cost became unpayable')
        )
          return 'unpayable';
        throw error;
      }
      if (!outcomes.some((outcome) => outcome.nextPlayer.life === nextPlayer.life))
        outcomes.push({ next, nextPlayer, answers });
    }
    outcomes.sort((a, b) => a.nextPlayer.life - b.nextPlayer.life);
    return outcomes.map((outcome, index) =>
      index === 0 ? { next: outcome.next, nextPlayer: outcome.nextPlayer } : outcome,
    );
  };
  const visit = (snapshot: GameContext): PaymentPlan | null => {
    countWork('manaPlannerStates');
    const payer = snapshot.state.players.find((p) => p.id === player.id)!;
    const availableSources = capped(sourcesFor(snapshot, payer));
    if (
      (lifeReserved === 0 ||
        (!playerLifeLocked(snapshot, payer.id) && payer.life >= lifeReserved)) &&
      payer.energy >= energyReserved
    ) {
      const final = planPayment(
        cost,
        payer.manaEntries,
        availableSources.filter((source) => source.convoke === true || leftToFinal(source)),
        allows,
        lifeBudget(snapshot, payer, lifeReserved),
      );
      if (final) {
        const lifeGainOrders: Record<number, number[]> = {};
        for (const [index, answers] of orders.entries())
          if (answers !== undefined) lifeGainOrders[index] = answers;
        return {
          ...final,
          tapSources: [...sources, ...final.tapSources],
          tapCardIds: [...sources.map((s) => s.cardId), ...final.tapCardIds],
          produced: [...produced, ...final.produced],
          ...(Object.keys(lifeGainOrders).length > 0 ? { lifeGainOrders } : {}),
        };
      }
    }
    if (
      boundedCapacity &&
      (payer.energy < energyReserved ||
        (lifeReserved > 0 &&
          !lifeCanRise &&
          (playerLifeLocked(snapshot, payer.id) || payer.life < lifeReserved)))
    )
      return null;
    const key = JSON.stringify([
      snapshot.state.players.map((p) => [
        p.id,
        p.life,
        p.energy,
        p.manaEntries.map((entry) => JSON.stringify(entry)).sort(),
        p.graveyard,
        p.commandZone,
      ]),
      snapshot.state.battlefield,
      snapshot.state.exile,
    ]);
    // Depth-aware: a state already searched with at least as many activations left has no plan
    // within this limit. One reached before with fewer left may still have one now.
    const left = limit - sources.length;
    if ((seen.get(key) ?? -1) >= left) return null;
    seen.set(key, left);
    const candidates = availableSources.filter(
      (source) => source.convoke !== true && !leftToFinal(source),
    );
    // Sacrifice mana is only spent in the final payment, after every replayed activation. Two
    // things the search cannot order or tell apart then stay outside its scope: a source that costs
    // mana to activate, which could need that mana first, and a permanent that has both a replayed
    // ability and a sacrifice ability (Phyrexian Tower), whose activations would share an index.
    if (
      (withSacrifice || withTapOther) &&
      (candidates.some(
        (source) =>
          source.manaCost !== undefined ||
          (withSacrifice &&
            availableSources.some(
              (other) => sacrificeSource(other) && other.cardId === source.cardId,
            )),
      ) ||
        // The final payment orders a Signet itself, but sets restricted mana aside to do it, so a
        // "no" from it is not a proof.
        (withSacrifice && availableSources.some(signetSource)))
    )
      outsideScope = true;
    // Phase 3 covers only payments whose replayed activations tap, pay mana, life or energy (see
    // `replayedChangesBoard`): a departure or a lost counter could come after a deferred tapOther
    // activation in a legal order the final payment never tries. Sacrifice sources stay candidates
    // there, outside the scope of `visit`.
    if (withTapOther && replayedChangesBoard(candidates)) outsideScope = true;
    // The bound with tapOther costs holds in every phase: it is about the game, not about which
    // sources a phase replays (see the invariants above `heldBudget`). It only cuts states from
    // which no payment exists, so the first plan a search finds is the same; before, the first two
    // phases had no bound on such a board and an unpayable {1}{G} from twelve colorless lands, a
    // tap-a-creature white source and an Ashnod's Altar spent all their states (S5).
    const bounded =
      (boundedCapacity || (premise && boundedCapacityWithTaps)) && (premise || !current);
    const ceilings = bounded
      ? availableSources.map((source) =>
          ceilingUnits(source, amountCannotRise, fixedCondition, conditionCannotStart),
        )
      : [];
    // A converter ("{2}: Add one mana of any color") never leaves more mana than it found, however
    // often it runs, so it adds nothing to the capacity. One made to give more than it takes (a
    // cost reduction) has no bound. Without this one Energy Refractor dropped every bound, and an
    // unpayable spell with 20 permanents in play took 15 seconds (random deck 3331).
    const prices = bounded
      ? availableSources.map((source, index) => {
          const price = converterPrice(source.costs);
          return price !== null && price < (ceilings[index]?.length ?? 0) ? NaN : price;
        })
      : [];
    if (
      bounded &&
      ceilings.every((units) => units !== null) &&
      !prices.some((price) => Number.isNaN(price))
    ) {
      /** The sources that `counts` picks cannot pay, in any order. */
      const falls = (counts: (source: ManaSource) => boolean): boolean => {
        // Alternative abilities of one permanent count at the most any one makes. A sacrifice source
        // with no {T} is different: each copy `manaSourcesFor` lists is one more creature it can
        // sacrifice (or one more group it can tap, Heritage Druid), so its copies add up.
        const alternatives = new Map<string, number>();
        const repeats = new Map<string, number>();
        for (const [index, source] of availableSources.entries()) {
          if (prices[index] !== null || !counts(source)) continue;
          const units = ceilings[index]!.length;
          if (
            (source.sacrifices !== undefined || source.taps !== undefined) &&
            !source.costs.some((c) => c.kind === 'tap')
          )
            repeats.set(source.cardId, (repeats.get(source.cardId) ?? 0) + units);
          else
            alternatives.set(source.cardId, Math.max(alternatives.get(source.cardId) ?? 0, units));
        }
        const capacity =
          [...alternatives.values()].reduce((sum, count) => sum + count, 0) +
          [...repeats.values()].reduce((sum, count) => sum + count, 0);
        const converters = availableSources.flatMap((source, index) =>
          prices[index] === null || !counts(source)
            ? []
            : [{ price: prices[index]!, makes: ceilings[index]!.length }],
        );
        // A colored pip that the pool and the other sources cannot make must come out of a converter,
        // and each use loses the difference between its price and what it makes.
        let lost = 0;
        // Where mana of any color pays the pip (Grenzo's exiled cards), none has to be converted.
        if (converters.length > 0 && lifePips === 0 && cost.spendAsAnyColor !== true) {
          let missing = 0;
          for (const [color, needed] of Object.entries(cost.colored)) {
            let able = payer.manaEntries.filter((entry) => entry.symbol === color).length;
            for (const [index, units] of ceilings.entries())
              if (prices[index] === null && counts(availableSources[index]!))
                able += units!.filter((unit) => (unit as readonly string[]).includes(color)).length;
            missing += Math.max(0, needed - able);
          }
          const uses = Math.ceil(missing / Math.max(1, ...converters.map(({ makes }) => makes)));
          lost = uses * Math.min(...converters.map(({ price, makes }) => price - makes));
        }
        if (payer.manaEntries.length + capacity < totalPips(cost) - lifePips + lost) return true;
        // The same bound with colors: each source at its ceiling, a dynamic one making any type.
        // Nothing an activation does can beat that, so if the static solver cannot pay from it,
        // no order of activations can, and the search would only exhaust its budget proving so.
        return (
          lifePips === 0 &&
          converters.length === 0 &&
          !staticSolverIncomplete(availableSources, payer.manaEntries) &&
          planPayment(
            cost,
            payer.manaEntries,
            availableSources.flatMap((source, index) => {
              if (!counts(source)) return [];
              // A tapOther source's creature to tap is dropped from the bound: an overestimate.
              const { taps: _taps, ...withoutTaps } = ceilingSource(source, ceilings[index]!);
              return [withoutTaps];
            }),
            allows,
            lifeCeiling(snapshot, payer),
          ) === null
        );
      };
      if (falls(() => true)) return null;
      // Nor can this phase pay when what it can replay or leave to the final payment falls short:
      // only a source outside its scope could make up the difference. A later phase that covers that
      // source starts sooner, with the answer unchanged. Without this, eight Islands, Nyx Lotus and
      // a Phyrexian Altar tried every set of lands, 768 states, before the phase that sacrifices
      // paid {8}{U}{U}{U} in eight: 40 seconds for one choice (random deck 3401).
      const inScope = (source: ManaSource): boolean =>
        source.convoke === true || leftToFinal(source) || replayable(source);
      if (!availableSources.every(inScope) && falls(inScope)) {
        outsideScope = true;
        return null;
      }
    }
    if (++states > stateBudget) {
      if (provablyImpossible()) throw rootImpossible;
      unsupported('mana activation state budget exceeded');
    }
    // The iteration's activation limit (see `attempt`): stop this branch, and note that a longer
    // plan could still exist.
    if (sources.length >= limit) {
      if (candidates.length) cut = true;
      return null;
    }
    const deduplicated = new Set<string>();
    // Only worth the state's serialization when two candidates could share a class.
    const classOf =
      candidates.length > 1
        ? interchangeablePermanents(
            snapshot,
            candidates.map((candidate) => candidate.cardId),
          )
        : new Map<string, string>();
    // Sources that can make a color the cost still needs go first (see `byNeed`); order only.
    const needed = new Set(
      Object.entries(cost.colored)
        .filter(([, count]) => count > 0)
        .map(([color]) => color),
    );
    const helps = (source: ManaSource): number =>
      usefulUnits(payer.manaEntries)(
        source.units.map((unit) => ({
          symbol: unit.find((symbol) => needed.has(symbol)) ?? unit[0] ?? 'C',
        })),
      );
    const ordered = candidates
      .map((candidate, index) => ({ candidate, index, helps: helps(candidate) }))
      .sort((a, b) => b.helps - a.helps || a.index - b.index)
      .map(({ candidate }) => candidate);
    for (const candidate of ordered) {
      const { activation: _activation, ...signature } = candidate;
      const sourceKey = JSON.stringify(signature);
      if (deduplicated.has(sourceKey)) continue;
      deduplicated.add(sourceKey);
      // The same ability of an interchangeable permanent already tried at this step.
      const permanentClass = classOf.get(candidate.cardId);
      if (permanentClass !== undefined) {
        const { cardId: _cardId, ...ability } = signature;
        const classKey = `${permanentClass}\n${JSON.stringify(ability)}`;
        if (deduplicated.has(classKey)) continue;
        deduplicated.add(classKey);
      }
      if (!replayable(candidate)) {
        outsideScope = true;
        continue;
      }
      const source = { ...candidate, activation: sources.length };
      const { linked: _linked, ...sourceWithoutLink } = source;
      const choicesFor = (production: Pick<ManaAbilitySpec, 'units' | 'linked'>) =>
        productions(
          {
            ...sourceWithoutLink,
            units: production.units,
            ...(production.linked === true ? { linked: true as const } : {}),
          },
          source.activation,
        );
      // A source without a production spec makes exactly its own units: `payManaCost` hands the
      // probe the source itself. The probe's other outcomes (a decision, an unpayable cost, an
      // error) come from paying the costs, which the activation below repeats on its own copy
      // with the same result, so the probe and its copy of the game are skipped. If the symbol
      // choices overflow their budget, the probe still runs first, keeping the original order.
      let knownChoices: ProducedMana[][] | undefined;
      if (source.productionSpec === undefined) {
        try {
          knownChoices = choicesFor(source);
        } catch {
          knownChoices = undefined;
        }
        // With no choice the activation never runs, so only the probe could see a decision.
        if (knownChoices?.length === 0) knownChoices = undefined;
      }
      let currentProduction: Pick<ManaAbilitySpec, 'units' | 'linked'> | undefined =
        knownChoices === undefined ? undefined : source;
      const probeComplete = {};
      if (knownChoices === undefined) {
        const probe = clone(snapshot);
        const probing = payManaCost(
          probe,
          probe.state.players.find((p) => p.id === player.id)!,
          emptyCost(),
          { kind: 'other' },
          [],
          reservedObjectIds,
          {
            tapSources: [source],
            tapCardIds: [source.cardId],
            produced: [],
            fromPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
          },
          (production) => {
            currentProduction = production;
            throw probeComplete;
          },
        );
        try {
          // The probe wants only the production; a life-gain replacement order (any answer
          // gives the same production) is answered with the first option.
          let step = probing.next();
          while (!step.done && onlyLifeGainOrder(step.value))
            step = probing.next({ index: 0, targets: new Map() });
          if (!step.done) {
            outsideScope = true;
            probing.return(undefined as never);
            continue;
          }
        } catch (error) {
          if (error !== probeComplete) {
            if (
              error instanceof Error &&
              (error.message === 'life cost became unpayable' ||
                error.message.endsWith("'s own mana cost became unpayable") ||
                error.message === 'engine bug: counter cost became unpayable' ||
                error.message === 'engine bug: energy cost became unpayable')
            )
              continue;
            throw error;
          }
        }
      }
      if (currentProduction === undefined)
        throw new Error('mana production probe did not reach production');
      for (const units of byNeed(
        knownChoices ?? choicesFor(currentProduction),
        payer.manaEntries,
      )) {
        const single: PaymentPlan = {
          tapSources: [source],
          tapCardIds: [source.cardId],
          produced: units,
          fromPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
        };
        const ran = runActivation(snapshot, single);
        if (ran === 'outside') {
          outsideScope = true;
          continue;
        }
        if (ran === 'unpayable') continue;
        for (const { next, nextPlayer, answers } of ran) {
          if (nextPlayer.energy < energyReserved) continue;
          sources.push(source);
          orders.push(answers);
          produced.push(...units);
          const found = visit(next);
          produced.splice(produced.length - units.length, units.length);
          orders.pop();
          sources.pop();
          if (found) return found;
        }
      }
    }
    return null;
  };
  // One depth-first pass to `bounds.activations`. A payment that would need more halts. (Deepening
  // one activation at a time found the fewest activations, but re-searched every shallower depth
  // against the same state budget, and a payment needing five or six activations on a board the
  // static solve cannot take halted before it got there: fuzz-199, 206, 211, 227, 235.)
  const attempt = (): PaymentPlan | null => {
    countWork('manaPlannerSearches');
    cut = false;
    seen.clear();
    const result = visit(clone(ctx));
    // The depth bound proves nothing by itself: it is a halt only if no phase pays or proves.
    if (result === null && cut) depthPruned = true;
    return result;
  };
  /**
   * The cost cannot be paid from the sources listed now, whatever the search could still try. It
   * runs only where the search would otherwise halt (a budget, a source it cannot replay), so a
   * payment the search finds is found as it always was; a proof here turns a halt into "not
   * payable". Soundness, in three steps:
   * 1. The premise is `tapBound`: every ability of the payer's permanents needs a `{T}`, its other
   *    costs only tap another permanent, pay mana, energy or life, or sacrifice the source, and
   *    its riders only gain life or damage the controller. No activation then adds a permanent,
   *    changes a characteristic, opens a gate or raises a counted amount (`premise`), and tapping
   *    a permanent can only take a source away (a static that reads tapped status is excluded by
   *    `premise`). So a source not listed now never appears, and a listed one makes at most its
   *    ceiling (`ceilingUnits`).
   * 2. Every ability has a `{T}` and nothing in the payment untaps, so a card is activated at most
   *    once; a card with several abilities (Holdout Settlement) counts at the most any one makes.
   *    A source with no `{T}` and a sacrifice of other permanents (Ashnod's Altar) repeats and
   *    fails the premise, so a board with one is never proven here.
   * 3. Pool plus the sum of those maxima is an upper bound on the mana the payer can ever have.
   *    A tapOther source's `taps` requirement is dropped from the colored check (an
   *    overestimate), and each source counts at its ceiling symbols, so the static solver failing
   *    means no order of activations could succeed (where the solver can be trusted to be
   *    complete: `staticSolverIncomplete`). A missed proof costs a halt, as before; a wrong one
   *    would hide a castable spell, so any source or ceiling the argument does not cover (a
   *    source with no `{T}`, a counted amount no ceiling bounds) leaves the halt in place.
   */
  let impossibleProof: boolean | undefined;
  const provablyImpossible = (): boolean => {
    if (impossibleProof !== undefined) return impossibleProof;
    impossibleProof = false;
    if (!tapBound) return false;
    const payer = ctx.state.players.find((p) => p.id === player.id)!;
    const listed = sourcesFor(ctx, payer);
    if (listed.some((source) => !source.costs.some((c) => c.kind === 'tap'))) return false;
    const ceilings = listed.map((source) =>
      ceilingUnits(source, amountCannotRise, fixedCondition, conditionCannotStart),
    );
    if (ceilings.some((units) => units === null)) return false;
    const mostPerCard = new Map<string, number>();
    for (const [index, source] of listed.entries())
      mostPerCard.set(
        source.cardId,
        Math.max(mostPerCard.get(source.cardId) ?? 0, ceilings[index]!.length),
      );
    const capacity = [...mostPerCard.values()].reduce((sum, count) => sum + count, 0);
    const pips = totalPips(cost) - lifePips;
    if (payer.manaEntries.length + capacity < pips) return (impossibleProof = true);
    if (
      lifePips === 0 &&
      !staticSolverIncomplete(listed, payer.manaEntries) &&
      planPayment(
        cost,
        payer.manaEntries,
        listed.map((source, index) => {
          const { taps: _taps, ...withoutTaps } = ceilingSource(source, ceilings[index]!);
          return withoutTaps;
        }),
        allows,
        lifeCeiling(ctx, payer),
      ) === null
    )
      return (impossibleProof = true);
    return false;
  };
  /**
   * Under the premise, a board whose every source only taps, taps and pays mana (a filter land), or
   * taps and sacrifices itself for a fixed production, is the ordinary static payment: activating one changes nothing but the pool
   * and that one permanent, and nothing left reads it (`selfSacrificeBounded`; a dynamic source counts
   * only when what it reads is not the payer's own board). `planPayment` solves it exactly, in the
   * keep-value order `manaSourcesFor` gives, as it does when no source on the board is dynamic.
   * Replaying the activations one by one cannot add a payment, and it branched on every color of
   * every Treasure: {4}{W}{U}{B}{R}{G} from ten Treasures halted on the state budget (fuzz-173,
   * fuzz-218), and a filter land kept it searching every order (fuzz-131, fuzz-144).
   *
   * `extended` (S4, S5) also admits sources that tap another creature (`tapOtherSource`, under
   * `tapOtherBound`) and sources that sacrifice other permanents (`sacrificeSource`, under
   * `sacrificeBound`), and runs only where the ordinary solve handed back. Before it, such a board
   * went to the searches, which replay at most `bounds.activations` sources: a 34-pip cost from 38
   * sources with a Holdout Settlement spent 2048 states in two phases each and halted (fuzz-407), and
   * twelve lands, a tapOther white source and an Ashnod's Altar against {12}{W} ran all three
   * phases out of states. The stages try the board without those sources, then with the tapOther
   * ones, then with the sacrifice ones too, so a creature is tapped or sacrificed only when the
   * cost needs it, as the searches' phases do.
   *
   * A plan it finds is a legal payment. Under `premise` no activation changes a characteristic, so
   * every source makes what `manaSourcesFor` resolved now (dynamic production is checked again
   * below, and with a sacrifice only board-blind kinds are kept). A tapOther cost taps a creature
   * that then makes no mana: `planPayment` gives each `taps` group a distinct creature that no
   * planned source uses (`plannedIds`), and `tapOtherBound` says a tap moves no gate, counted amount
   * or conditional "instead" of the payer's abilities. A sacrifice removes a permanent:
   * `planPayment` gives each sacrifice a distinct victim that no later source of the plan needs,
   * `sacrificeBound` and `selfSacrificeBounded` say no departure gives any source more or other
   * production, and no ability may then be gated at all, since a departure can close a `>=` gate
   * and the solver does not order around one. `extendedCapacity` admits only costs and riders of
   * these kinds, with every counted amount and condition fixed (`fixedCondition` already needs a
   * board with no sacrifice ability). `orderForActivation` orders and checks the plan, and when it
   * is applied `payAbilityCosts` asks the player which creature to tap or sacrifice among those
   * that leave the rest payable, as in the searches' later phases.
   *
   * Its "no" is a proof when every source needs a `{T}` (so no sacrifice-other source, which
   * repeats without one): then a creature tapped for a tapOther cost can activate nothing, a
   * creature activated for mana cannot be tapped for a cost, and the board is the ordinary static
   * payment plus tapOther costs, which `planPayment` matches exactly (the searches' third phase
   * relies on the same, see the invariants below). Two kinds with no `{T}` keep it exact, because
   * `plannedIds` leaves their own permanents free to be tapped: a source that only taps others
   * (`tapRepeatSource`) removes nothing, and one that sacrifices itself (Wild Cantor) can be tapped
   * for a Sentinel's cost first, an order `orderForActivation` tries. Any other source with no
   * `{T}` hands a "no" back to the searches.
   */
  const tapsOthers = (cost: AbilityCost): boolean =>
    cost.kind === 'tapOther' || cost.kind === 'tapOthers';
  const extendedCapacity = capacityHolds(
    true,
    (cost) => (tapOtherBound && tapsOthers(cost)) || keepsCapacity(cost),
    (cost) =>
      (tapOtherBound && tapsOthers(cost)) ||
      converterPrice([cost]) !== null ||
      keepsActivation(cost),
    gatedBound,
  );
  /**
   * An ability that turns mana into other mana with no {T} (Nomadic Elf, Energy Refractor). The
   * extended solve looks for a payment that leaves it alone: one is legal whatever else is in play,
   * and finding none proves nothing. Before, a Nomadic Elf in play halted its own {1}{G} from two
   * Druids tapped for Seton, Krosan Protector (mana deck 8027).
   */
  const convertsInPlay = ownAbilities.some(
    (ability) =>
      ability.costs?.some((cost) => cost.kind === 'mana') === true &&
      !ability.costs.some((cost) => cost.kind === 'tap'),
  );
  const staticSolve = (extended = false): PaymentPlan | null | typeof handBack => {
    if (!premise || !(extended ? extendedCapacity : fixedCapacity)) return handBack;
    const payer = ctx.state.players.find((p) => p.id === player.id)!;
    const listedSources = sourcesFor(ctx, payer);
    const rootSources = extended
      ? listedSources.filter((source) => converterPrice(source.costs) === null)
      : listedSources;
    // A life rider (a painland's damage, a life-gain land) matters to a payment only through a
    // life total it must keep or spend: with no life reserved and no Phyrexian pip, the ordinary
    // payment ignores it too (`needsStatefulManaPayment`), and `payManaCost` still applies it.
    const lifeBlind = lifeReserved === 0 && lifePips === 0;
    // An inert counter matters to no payment.
    const bare = (source: ManaSource): ManaSource =>
      (source.onActivate ?? []).every(
        (effect) =>
          inertRider(effect) ||
          (lifeBlind && (effect.op === 'gainLife' || effect.op === 'damageController')),
      )
        ? { ...source, onActivate: [] }
        : source;
    // A convoke creature taps for one symbol of its colors; the final payment already solves it.
    if (
      !rootSources.every((source) => {
        const shape = bare(source);
        return (
          shape.convoke === true ||
          tapOnlySource(shape) ||
          selfSacrificeSource(shape) ||
          manaCostTapSource(shape) ||
          (extended && tapOtherBound && (tapOtherSource(shape) || tapRepeatSource(shape))) ||
          (extended && sacrificeBound && sacrificeSource(shape))
        );
      })
    )
      return handBack;
    if (staticSolverIncomplete(rootSources, payer.manaEntries)) return handBack;
    // Tapping removes nothing; a sacrifice needs nothing in play to read the permanent leaving.
    const sacrificing = rootSources.some(
      (source) => selfSacrificeSource(source) || (extended && sacrificeSource(source)),
    );
    if (sacrificing && !selfSacrificeBounded) return handBack;
    // The extended solve does not order activations around a gate a departure could close
    // ("activate only if you control three or more artifacts" after a Treasure is sacrificed). A
    // gate on the source's own counters stays as it is whatever leaves: without that, The Eternity
    // Elevator in play halted {1}{U} from Simic Signet and Ashnod's Altar (random deck 6188).
    if (
      extended &&
      sacrificing &&
      ownAbilities.some(
        (ability) =>
          ability.condition !== undefined &&
          !gateOnOwnCounters(ability.condition) &&
          !gateReadsOpponentsPoison(ability.condition),
      )
    )
      return handBack;
    const permanentOf = new Map(ctx.state.battlefield.map((p) => [p.cardId, p]));
    // "Any color among legendary creatures and planeswalkers you control" (Mox Amber) can change once
    // a Treasure is gone. A plan is still exact where the source only taps: `orderForActivation`
    // activates such sources before anything leaves, when they make what they make now. A "no" is
    // not a proof, since a departure could change the colors. Without this one Mox Amber sent
    // every payment beside a Treasure to the searches, which replay at most `bounds.activations`
    // sources: {34} from 140 Treasures never came back (league game repeat93-26).
    let movesWithBoard = false;
    // Re-deriving each source's production only reads the board, so one read scope digests it
    // once rather than once per characteristics query.
    const productionDiffers = withReadScope(ctx, () => {
      for (const source of rootSources) {
        if (source.convoke === true || source.productionSpec === undefined) continue;
        if (sacrificing && !BOARD_BLIND_DYNAMIC.has(source.productionSpec.dynamic ?? '')) {
          if (!tapOnlySource(bare(source))) return true;
          movesWithBoard = true;
        }
        const perm = permanentOf.get(source.cardId);
        if (perm === undefined) return true;
        const production = resolveProduction(ctx, source.productionSpec, perm);
        if (
          JSON.stringify(production.units) !== JSON.stringify(source.units) ||
          (production.linked === true) !== (source.linked === true)
        )
          return true;
      }
      return false;
    });
    if (productionDiffers) return handBack;
    const lifeLocked = playerLifeLocked(ctx, payer.id);
    if (
      payer.energy < energyReserved ||
      (lifeReserved > 0 && (lifeLocked || payer.life < lifeReserved))
    )
      return null;
    const solve = (stage: readonly ManaSource[]): PaymentPlan | null =>
      planPayment(cost, payer.manaEntries, stage, allows, lifeBudget(ctx, payer, lifeReserved));
    if (!extended) {
      const plan = solve(rootSources);
      if (plan === null && movesWithBoard) return handBack;
      if (trace) trace.staticSolve = true;
      return plan;
    }
    // Tap another creature only where the board cannot pay without it, and sacrifice one only
    // where neither can: the same preference the searches keep by running in phases.
    const taps = (source: ManaSource): boolean =>
      tapOtherSource(bare(source)) || tapRepeatSource(bare(source));
    const stages = [
      rootSources.filter((source) => !taps(source) && !sacrificeSource(source)),
      rootSources.filter((source) => !sacrificeSource(source)),
      rootSources,
    ];
    for (const [index, stage] of stages.entries()) {
      if (index > 0 && stage.length === stages[index - 1]!.length) continue;
      const plan = solve(stage);
      if (plan !== null) {
        if (trace) trace.staticSolve = true;
        return plan;
      }
    }
    if (
      movesWithBoard ||
      convertsInPlay ||
      !rootSources.every(
        (source) =>
          tapRepeatSource(bare(source)) ||
          selfSacrificeSource(bare(source)) ||
          source.costs.some((c) => c.kind === 'tap'),
      )
    )
      return handBack;
    if (trace) trace.staticSolve = true;
    return null;
  };
  const solved = staticSolve();
  if (solved !== handBack) return solved;
  const extendedSolved = staticSolve(true);
  if (extendedSolved !== handBack) return extendedSolved;
  /**
   * Invariants of the three searches (bug 15). Phase 1 is the search as it always was and runs
   * first. A later phase runs only when phase 1 found no plan and stopped at a source it cannot
   * replay (`outsideScope`) or at its state budget (`heldBudget`), so a payment phase 1 finds is
   * found exactly as before; every later change can only turn a halt into a plan or a proof.
   *
   * Phase 2 (`withSacrifice`, needs `sacrificeBound`) and phase 3 (`withTapOther`, needs
   * `tapOtherBound`) leave a source to the final `planPayment` instead of replaying it. That is
   * sound when, for every source left to the final payment, (a) the amount and symbols it makes
   * are already resolved and no activation of the payment can change them, (b) no activation
   * changes whether another source is listed, and (c) the final solver is exact for the cost:
   *   - (a) A left-over source has no `productionSpec`, is not state dependent, has no rider and
   *     no convoke, so its units are what `manaSourcesFor` read. `premise` says no static in play
   *     reads tapped status, life or energy, and no activation changes a characteristic, so a tap,
   *     a mana payment or a life payment changes no source's production. `tapOtherBound` adds that
   *     every gate on the payer's own mana abilities is a board count over a stable selector,
   *     which a tap cannot move either way. A sacrifice can move a gate or a count, which is why
   *     `sacrificeBound` also needs `leavingPermanentsKeepProduction`; tapping takes no permanent
   *     off the battlefield, so phase 3 needs no such premise of its own.
   *   - (b) A replayed activation runs on a copy, so the state the final payment is solved in has
   *     its permanents tapped, its pool and its life, and the sources are listed again there: a
   *     tapOther source whose own permanent a replayed source tapped is not listed, and one
   *     whose tap candidates were tapped has them dropped from its `taps` groups. Tapping for the
   *     cost of a left-over source is never replayed, so no replayed activation can have used a
   *     creature the final payment still needs: the final payment owns every cost of its sources.
   *     A departure is different: "tap it for the cost, then sacrifice it", or "activate the
   *     tapOther source, then sacrifice the creature its gate counts", are orders the final
   *     payment never sees, nor is "activate it before a counter is removed". So phase 3 leaves no
   *     sacrifice source to the final payment and halts (`outsideScope`) when a replayed
   *     candidate does more than tap or pay mana, life or energy (`replayedChangesBoard`): it
   *     covers only payments in which taps are all that happen to the board.
   *   - (c) `planPayment` models `taps` groups: each tapOther cost gets a distinct untapped
   *     creature that no source of the same payment taps for mana or for another cost (the
   *     `plannedIds` check; a creature that taps for its own cost does not also tap for mana), and
   *     each sacrifice a distinct victim. When the plan is applied, `payAbilityCosts` asks the
   *     player which creature to tap or sacrifice, offering only those that leave the rest of the
   *     plan payable, so the victim is the player's choice and the plan's `tapCardIds` and
   *     `produced` entries stay those of the sources it lists.
   * So a plan found in a later phase is a legal payment. A phase that finds nothing is no proof
   * unless it ended with neither `outsideScope` nor `depthPruned`: then every activation order of
   * the replayed sources was tried against an exact final solve, which covers every payment (a
   * payment's left-over sources are solved together, and its replayed ones are tried in each
   * order), and the answer is "not payable". Anything else halts as before. A source the phases do
   * not cover (a tapOther source with a rider, `tapOthers` where the static solve handed back, `tapXOthers`, a cost with no `{T}`, a
   * production spec) stays a candidate, sets `outsideScope`, and halts.
   *
   * `heldBudget`: phase 1 running out of states is no answer, so where a later phase may pay it is
   * held rather than thrown; the later phase gets a fresh count (`states`, `seen`, and the
   * replayed stacks are reset) and the held halt is thrown if no phase pays or proves.
   *
   * Phase 3 prunes with `boundedCapacityWithTaps`, the capacity argument of `boundedCapacity`
   * with a tapOther cost allowed: such a cost taps a permanent that is not a source of this
   * activation, so the source still pays out once per card at its ceiling, and the colored bound
   * drops the `taps` groups, which can only overestimate.
   */
  // The first search running out of states proves nothing, and it can do so only because the
  // sources the second phase leaves to the final payment multiply its branches (fuzz-495: ten lands
  // and an Ashnod's Altar, 14 mana, 2048 states spent before the second phase ran). Where such a
  // source exists and its phase may run, a state-budget halt is held, the second phase gets a fresh
  // count, and the held halt is thrown only if neither phase pays. The search above is untouched,
  // so a payment it finds, or a halt on any other budget, is as before.
  let heldBudget: unknown;
  const attemptOrImpossible = (): PaymentPlan | null => {
    try {
      return attempt();
    } catch (error) {
      if (error === rootImpossible) return null;
      throw error;
    }
  };
  /** Restart the search with `enable` changing which sources it leaves to the final payment. */
  const laterPhase = (enable: () => void): PaymentPlan | null => {
    states = 0;
    outsideScope = false;
    seen.clear();
    enable();
    return attemptOrImpossible();
  };
  const isStateBudget = (error: UnmodeledCardError): boolean =>
    error.reasons.includes('mana activation state budget exceeded');
  /** Some listed source is one a later phase would hand to the final payment. */
  const laterPhaseMayPay = (): boolean => {
    const payer = ctx.state.players.find((p) => p.id === player.id)!;
    return sourcesFor(ctx, payer).some(
      (source) =>
        (sacrificeBound && sacrificeSource(source)) || (tapOtherBound && tapOtherSource(source)),
    );
  };
  /**
   * `found`, or a payment that gives up fewer permanents. The second phase tries the final payment
   * after each replayed source and takes the first that balances, so an Ashnod's Altar paid {7}{U}
   * with four Islands and two creatures while two more Islands stood untapped. Offering fewer
   * activations of each sacrifice source finds the better payment, or fails at the capacity bound.
   * Whatever a retry fails on, `found` is still a legal payment, so a small budget is enough.
   */
  const withFewerSacrifices = (found: PaymentPlan): PaymentPlan => {
    const count = (plan: PaymentPlan): number => plan.tapSources.filter(sacrificeSource).length;
    let best = found;
    stateBudget = Math.min(bounds.states, FEWER_SACRIFICES_STATES);
    for (let most = count(best) - 1; most > 0; most = count(best) - 1) {
      sacrificeCap = most;
      sources.length = 0;
      produced.length = 0;
      orders.length = 0;
      let plan: PaymentPlan | null;
      try {
        plan = laterPhase(() => {});
      } catch (error) {
        if (!(error instanceof UnmodeledCardError)) throw error;
        break;
      }
      if (plan === null || count(plan) > most) break;
      best = plan;
    }
    sacrificeCap = Infinity;
    stateBudget = bounds.states;
    return best;
  };
  let result: PaymentPlan | null;
  try {
    result = attemptOrImpossible();
  } catch (error) {
    if (!(error instanceof UnmodeledCardError && isStateBudget(error) && laterPhaseMayPay()))
      throw error;
    heldBudget = error;
    result = null;
    sources.length = 0;
    produced.length = 0;
    orders.length = 0;
  }
  if (result === null && impossibleProof === true) return null;
  // A cast that only a sacrifice can pay for stopped the search above at the sacrifice source
  // (`outsideScope`). Where nothing in play can give production back when a permanent leaves, solve
  // those sources with the final payment instead. The first search runs unchanged and comes first,
  // so a cast it could already pay is paid the same way, and no creature is sacrificed that did
  // not have to be.
  if (result === null && (outsideScope || heldBudget !== undefined) && sacrificeBound) {
    result = laterPhase(() => {
      withSacrifice = true;
    });
    if (result !== null) result = withFewerSacrifices(result);
  }
  // A cast that needs "tap an untapped creature you control" (a tapOther source) is solved the same
  // way, by a third search that leaves those sources to the final payment too. It comes last, after
  // the two searches that never saw such a source, so a cast they could pay is paid as before.
  if (result === null && (outsideScope || heldBudget !== undefined) && tapOtherBound) {
    result = laterPhase(() => {
      withSacrifice = false;
      withTapOther = true;
    });
  }
  if (result === null && impossibleProof === true) return null;
  if (!result && (depthPruned || outsideScope) && provablyImpossible()) return null;
  if (!result && heldBudget !== undefined && (depthPruned || outsideScope)) throw heldBudget;
  if (!result && depthPruned) unsupported('mana activation depth budget exceeded');
  if (!result && outsideScope)
    unsupported(
      'payment requires a static production rider or strategic activation-cost continuation outside the proven scope',
    );
  return result;
}
