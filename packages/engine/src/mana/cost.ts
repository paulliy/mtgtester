/**
 * Mana cost parsing and payment (brief §5 — "Mana pool, costs, legality of payment" is
 * engine-owned). Phase 2 models the symbols that cover the fixture decks and the vast
 * majority of real cards: generic {N}, the five colors, and colorless {C}.
 *
 * Announced {X}, two-color hybrid ({W/U}), and Phyrexian ({G/P}) symbols are modeled.
 * So is snow ({S}). Two-brid ({2/W}) remains unsupported; parsing keeps those cards explicit
 * rather than substituting a different payment (brief §6.3).
 */

import type { Color, ManaCostString, ManaPool } from '@mtg/shared';
import { ALL_COLORS } from '@mtg/shared';
// Type-only, so this does not close a runtime cycle with `cards/ability.ts` (which imports
// `ParsedManaCost` from here).
import type {
  AbilityCost,
  ManaRider,
  ManaEntry,
  ManaRestriction,
  ManaHasteGrant,
  ManaSpendTrigger,
  ManaAbilitySpec,
} from '../cards/ability';
import { emptyPool, selectEntriesToSpend, selectSparing, summarize } from './pool';

export { emptyPool } from './pool';

/** A parsed, payable mana cost: generic amount plus per-symbol colored/colorless pips. */
export interface ParsedManaCost {
  generic: number;
  /** Colored pips, e.g. {G}{G} → { G: 2 }. */
  colored: Record<Color, number>;
  /** Colorless {C} pips — payable ONLY with colorless mana. */
  colorless: number;
  /**
   * Number of `{X}` symbols. Not payable on its own: the caster announces a value for X
   * (CR 601.2b) and `withX` folds `x × chosen` into `generic`. Kept separate so the announced
   * value stays visible to the spell's own effects, which is what "deals X damage" reads.
   */
  x?: number;
  /** Hybrid pips, e.g. {G/U} → [['G', 'U']]. Payable with any symbol in the tuple. */
  hybrid?: Color[][];
  /** Phyrexian pips, each payable with its color or 2 life (CR 107.4f). */
  phyrexian?: Color[];
  /** Number of {S} pips, each payable with one mana of any type from a snow source (CR 107.4h). */
  snow?: number;
  /**
   * Trinisphere on a cost with Phyrexian pips: the mana this must still come to once the pips
   * paid with life are taken out, topped up with generic mana.
   */
  minimumMana?: number;
  /** Internal casting permission: colored pips may be paid with mana of any color. */
  spendAsAnyColor?: true;
  /** "Spend only mana produced by creatures to cast this spell" (Myr Superion). */
  onlyCreatureMana?: true;
  /** "Spend only black mana on X" (Crypt Rats), until X is announced. */
  xColor?: Color;
  /** That announced X: this much of the generic cost is paid with mana of `color` alone. */
  genericFrom?: { color: Color; count: number };
}

export interface ManaCostParseResult {
  cost: ParsedManaCost | null;
  /** Symbols we cannot model ({2/W}, …); non-empty ⇒ cost is null. */
  unsupportedSymbols: string[];
}

export function emptyCost(): ParsedManaCost {
  return { generic: 0, colored: { W: 0, U: 0, B: 0, R: 0, G: 0 }, colorless: 0 };
}

const SYMBOL_RE = /\{([^}]+)\}/g;

/** Parse an oracle mana cost string. `null`/empty string parses as a zero cost. */
export function parseManaCost(cost: ManaCostString | null): ManaCostParseResult {
  const parsed = emptyCost();
  const unsupported: string[] = [];
  const costStr = cost !== null && cost !== '' ? cost.split(' // ')[0]! : '';
  if (costStr !== '') {
    for (const match of costStr.matchAll(SYMBOL_RE)) {
      const sym = match[1] as string;
      if (/^\d+$/.test(sym)) {
        parsed.generic += Number(sym);
      } else if ((ALL_COLORS as readonly string[]).includes(sym)) {
        parsed.colored[sym as Color] += 1;
      } else if (sym === 'C') {
        parsed.colorless += 1;
      } else if (sym === 'S') {
        parsed.snow = (parsed.snow ?? 0) + 1;
      } else if (sym === 'X') {
        parsed.x = (parsed.x ?? 0) + 1;
      } else if (/^[WUBRG]\/P$/.test(sym)) {
        if (!parsed.phyrexian) parsed.phyrexian = [];
        parsed.phyrexian.push(sym[0] as Color);
      } else if (sym.includes('/')) {
        const parts = sym.split('/');
        const colors = parts.map((p) => p.toUpperCase() as Color);
        if (colors.every((c) => (ALL_COLORS as readonly string[]).includes(c))) {
          if (!parsed.hybrid) parsed.hybrid = [];
          parsed.hybrid.push(colors);
        } else {
          unsupported.push(`{${sym}}`);
        }
      } else {
        unsupported.push(`{${sym}}`);
      }
    }
  }
  return unsupported.length > 0
    ? { cost: null, unsupportedSymbols: unsupported }
    : { cost: parsed, unsupportedSymbols: [] };
}

/** `cost` plus `extraGeneric` (commander tax is {2} × prior casts — brief §5.7). */
export function addGeneric(cost: ParsedManaCost, extraGeneric: number): ParsedManaCost {
  return { ...cost, colored: { ...cost.colored }, generic: cost.generic + extraGeneric };
}

/**
 * The concrete cost of a spell announced with X = `chosen` (CR 601.2b). Each `{X}` symbol
 * becomes `chosen` generic mana, and the `x` marker is dropped so nothing double-counts it.
 */
export function withX(cost: ParsedManaCost, chosen: number): ParsedManaCost {
  const { x = 0, xColor, ...rest } = cost;
  return {
    ...rest,
    colored: { ...cost.colored },
    generic: cost.generic + x * chosen,
    ...(xColor === undefined || x * chosen === 0
      ? {}
      : { genericFrom: { color: xColor, count: x * chosen } }),
  };
}

/** Cost `minus` generic mana, floored at zero (CR 601.2f — a reduction never pays you). */
export function subtractGeneric(cost: ParsedManaCost, minus: number): ParsedManaCost {
  return {
    ...cost,
    colored: { ...cost.colored },
    generic: Math.max(0, cost.generic - minus),
  };
}

/** Cost `minus` colored mana symbols, floored at zero (CR 601.2f). */
export function subtractColored(cost: ParsedManaCost, reduction: ParsedManaCost): ParsedManaCost {
  const newColored = { ...cost.colored };
  for (const c of ALL_COLORS) {
    const r = reduction.colored[c] ?? 0;
    if (r > 0) {
      newColored[c] = Math.max(0, newColored[c] - r);
    }
  }
  return {
    ...cost,
    colored: newColored,
  };
}

/**
 * A cost reduced by a whole mana cost (CR 118.7): colored and colorless mana takes off mana of its
 * own type first, and any excess takes off generic mana. A hybrid or Phyrexian symbol in `by` takes
 * off one of its colors if the cost still has it (CR 118.7d, the player's best choice).
 */
export function subtractManaCost(cost: ParsedManaCost, by: ParsedManaCost): ParsedManaCost {
  const colored = { ...cost.colored };
  let generic = by.generic;
  for (const color of ALL_COLORS) {
    const taken = Math.min(colored[color], by.colored[color]);
    colored[color] -= taken;
    generic += by.colored[color] - taken;
  }
  const colorless = Math.min(cost.colorless, by.colorless);
  generic += by.colorless - colorless;
  for (const symbol of [...(by.hybrid ?? []), ...(by.phyrexian ?? []).map((color) => [color])]) {
    const color = ALL_COLORS.find(
      (c) => (symbol as readonly string[]).includes(c) && colored[c] > 0,
    );
    if (color === undefined) generic += 1;
    else colored[color] -= 1;
  }
  return {
    ...cost,
    colored,
    colorless: cost.colorless - colorless,
    generic: Math.max(0, cost.generic - generic),
  };
}

/** Render a parsed cost back as symbols — "{2}{G}{G}" — for prompts and option descriptions. */
export function describeManaCost(cost: ParsedManaCost): string {
  const parts: string[] = [];
  if (cost.generic > 0) parts.push(`{${cost.generic}}`);
  for (const c of ALL_COLORS) parts.push(`{${c}}`.repeat(cost.colored[c]));
  parts.push('{C}'.repeat(cost.colorless));
  parts.push('{S}'.repeat(cost.snow ?? 0));
  if (cost.hybrid) {
    for (const h of cost.hybrid) parts.push(`{${h.join('/')}}`);
  }
  if (cost.phyrexian) {
    for (const color of cost.phyrexian) parts.push(`{${color}/P}`);
  }
  const out = parts.join('');
  return out === '' ? '{0}' : out;
}

/**
 * A printed mana cost in canonical text ("{1}", "{X}{R}"), for "with mana cost {0} or {1}". A
 * card with no mana cost has none (`null`, CR 202.1b), which is not the same as `{0}`.
 */
export function manaCostTextOf(cost: ParsedManaCost | null): string | null {
  if (cost === null) return null;
  const xs = '{X}'.repeat(cost.x ?? 0);
  const rest = describeManaCost(cost);
  return xs !== '' && rest === '{0}' ? xs : xs + rest;
}

/**
 * Mana value of a cost with X read as 0 (CR 202.3b's "not on the stack" case) — a permanent's
 * mana value, as opposed to a spell's while it's still resolving with an announced X (see
 * `spellManaValue` in `state/objects.ts`, which this mirrors for the X=0 case; kept here rather
 * than imported there so `effects/continuous.ts` — which needs this for `candidateOf`'s
 * `manaValueAtMost`/`manaValueAtLeast` support — doesn't have to import `state/objects.ts` and
 * create a cycle back through it).
 */
export function manaValueOf(cost: ParsedManaCost | null): number {
  if (cost === null) return 0;
  const colored = ALL_COLORS.reduce((sum, c) => sum + cost.colored[c], 0);
  return (
    cost.generic +
    colored +
    cost.colorless +
    (cost.hybrid?.length ?? 0) +
    (cost.phyrexian?.length ?? 0) +
    (cost.snow ?? 0)
  );
}

/** Airbend's "rather than its mana cost" (CR 701.65a). */
export const AIRBEND_COST: ParsedManaCost = { ...emptyCost(), generic: 2 };

export function totalPips(cost: ParsedManaCost): number {
  return (
    cost.generic +
    cost.colorless +
    ALL_COLORS.reduce((sum, c) => sum + cost.colored[c], 0) +
    (cost.hybrid?.length ?? 0) +
    (cost.phyrexian?.length ?? 0) +
    (cost.snow ?? 0)
  );
}

/**
 * One unit of mana a source can produce when its mana ability is activated.
 * A basic Forest is `{ produces: ['G'] }`; a hypothetical dual would list both colors.
 * Phase 2 sources each produce a fixed number of single-choice units (Sol Ring produces
 * two `['C']` units); multi-choice production is supported by the solver already.
 */
export type ManaUnit = readonly (Color | 'C')[];

/** What an effect does to the mana an ability of a permanent makes, with its choices resolved. */
export type ProductionStep =
  | { kind: 'multiply'; factor: number }
  | { kind: 'fixed'; units: ManaUnit[] }
  | { kind: 'oneOfProducedTypes' }
  | { kind: 'chosenColor'; color: Color };

/**
 * One such effect on one source. Where the ability's own choice splits the result into
 * alternatives (one {T}, so only one is used), `alternative` says which of the `of` this one is.
 */
export interface ProductionRider {
  /** The permanent the effect comes from: once it has left, the effect no longer applies. */
  sourceCardId: string;
  step: ProductionStep;
  alternative: number;
  of: number;
}

/** A mana ability's unresolved production and the effects on it, in the order they apply. */
export interface ProductionSpec extends ManaAbilitySpec {
  riders?: ProductionRider[];
}

/**
 * An activatable mana source — a permanent whose mana ability can be paid for right now.
 * Availability (untapped? not summoning-sick?) is decided by `manaSourcesFor` before the
 * source is offered; shared resource budgets and sacrifice candidates are carried into the solve.
 */
export interface ManaSource {
  /** Stable card id of the permanent to activate. */
  cardId: string;
  /** Distinguishes repeated activations of a source from its alternative abilities. */
  activation?: number;
  /** Production needs a state-dependent read; the fixed-production witness cannot certify it. */
  stateDependentProduction?: true;
  /** Unresolved printed/granted production, evaluated after this activation pays its costs. */
  productionSpec?: ProductionSpec;
  /** One of the alternatives of "Remove X storage counters …: Add X mana", with its X fixed. */
  countersRemovedForMana?: true;
  /** Shared, finite resources consumed by this activation. */
  resources?: readonly { key: string; amount: number; available: number }[];
  /** Eligible physical cards for each sacrifice in the activation cost. */
  sacrifices?: readonly (readonly string[])[];
  /**
   * Eligible untapped cards for each "tap an untapped creature you control" in the activation
   * cost (Springleaf Drum). Each must be a distinct permanent that no source in the same payment
   * taps, or one creature would pay twice.
   */
  taps?: readonly (readonly string[])[];
  /** The units of mana produced when activated, each a choice among symbols. */
  units: ManaUnit[];
  /**
   * What activating it costs. Shared budgets and sacrifice candidates below let the solver
   * check combined payments; the caller applies these costs when activating each source.
   */
  costs: readonly AbilityCost[];
  /**
   * The MANA component of `costs`, if any — a filter land's `{W/B}`, Cabal Coffers' `{2}`.
   *
   * Unlike the rest of `costs` this one *is* the solver's business: a source that costs mana is
   * a net producer, and whether it helps depends on what else is available. See `planPayment`'s
   * second pass. Absent for the overwhelming majority of sources, which are free to activate.
   */
  manaCost?: ParsedManaCost;
  /**
   * In a plan: the mana that pays `manaCost`, where the usual choice would spend a color the
   * payment still needs (`orderForActivation`).
   */
  spends?: ReadonlyArray<Color | 'C'>;
  /**
   * CR 106.6 restriction carried by the mana this source produces — "spend this mana only to
   * cast a Dragon creature spell" (Haven of the Spirit Dragon). The solver drops the whole
   * source when the restriction disallows the payment; see `planPayment`.
   */
  restriction?: ManaRestriction;
  /** Rides onto the mana produced — "when you spend this mana to cast X, …". */
  spendTrigger?: ManaSpendTrigger;
  /** If this mana is spent to cast a spell, that spell becomes uncounterable. */
  uncounterableSpell?: true;
  uncounterableWhen?: ManaRestriction;
  /** If this mana is spent on such a spell, that spell gains haste. */
  hasteWhen?: ManaHasteGrant;
  /** Rides onto the mana produced — it survives the end-of-step drain (Klauth). */
  persistent?: boolean;
  /** "Activate only once each turn": the activation is noted on the permanent. */
  oncePerTurn?: true;
  /** Its mana comes from a snow permanent and nothing else adds to it: it can pay {S} (CR 107.4h). */
  snow?: true;
  /** A creature makes it, and nothing else adds to it (Myr Superion). */
  creature?: true;
  /** Automatic payment never activates it: only its controller does, by hand (`mana/manual.ts`). */
  handOnly?: true;
  /**
   * Convoke (CR 702.51a): an untapped creature you control, tapped to pay for {1} or one mana of
   * its color while casting a spell with convoke. Not a mana ability, so summoning sickness does
   * not matter (CR 302.6); it shares the creature's card id, so the solver never also taps the
   * creature for a mana ability.
   */
  convoke?: true;
  /**
   * Delve (CR 702.66a): a card in the caster's graveyard, exiled to pay for {1}. Always also
   * `convoke`, so the solver treats its {C} as payment that pays only a generic pip, and the
   * payment exiles the card instead of tapping anything.
   */
  delve?: true;
  /**
   * Non-mana effects the ability applies when activated — a painland's "deals 1 damage to you",
   * Ancient Tomb's 2. Carried on the SOURCE rather than re-read from the permanent, because a
   * permanent with several mana abilities has several riders and only the activated one applies;
   * `interchangeableSignature` keeps abilities with different riders in different sources.
   */
  onActivate?: readonly ManaRider[];
  /**
   * "…add two mana of any ONE color" (Ilysian Caryatid) — every unit of this source must
   * resolve to the SAME symbol. Only meaningful with more than one unit; forces the backtracker
   * rather than the single-choice fast path, because the fast path treats units independently.
   */
  linked?: true;
  /**
   * A mana ability of a card in its owner's hand, whose cost is exiling that card (Simian Spirit
   * Guide). `planPayment` uses one only when the payment fails without it.
   */
  fromHand?: true;
}

/** One mana produced by tapping a source, and which source produced it. */
export interface ProducedMana {
  cardId: string;
  activation?: number;
  symbol: Color | 'C';
}

/**
 * Can all sacrifice (or tap) costs consume distinct, still-available permanents? A bipartite
 * matching by augmenting paths: trying every assignment took factorial time to say no on a board
 * of Elves that a repeating cost (Birchlore Rangers) can tap many times over.
 */
export function sacrificesArePayable(
  groups: readonly (readonly string[])[],
  unavailable: ReadonlySet<string>,
): boolean {
  const takenBy = new Map<string, number>();
  const assign = (group: number, tried: Set<string>): boolean =>
    groups[group]!.some((id) => {
      if (unavailable.has(id) || tried.has(id)) return false;
      tried.add(id);
      const holder = takenBy.get(id);
      if (holder !== undefined && !assign(holder, tried)) return false;
      takenBy.set(id, group);
      return true;
    });
  return groups.every((_, group) => assign(group, new Set()));
}

export interface PaymentPlan {
  /**
   * Card ids of the sources to activate, in a deterministic order. Named for the {T} cost
   * every Phase 2 source had; a source with a different cost (Reckless Barbarian's "sacrifice
   * this creature") appears here too, and the caller pays whatever that source's cost is.
   */
  tapCardIds: string[];
  /**
   * The specific `ManaSource` the plan chose for each entry of `tapCardIds`, same order and
   * length.
   *
   * A permanent with several non-interchangeable mana abilities contributes several sources that
   * all share a `cardId` (Ancient Tomb's {C} and its {C}{C}), so the card id alone does not say
   * which ability was activated — and the riders, restrictions and activation cost that must be
   * applied all belong to that one ability. Recorded by the solver rather than re-derived by the
   * applier, so the two cannot disagree.
   */
  tapSources: ManaSource[];
  /** Summary of the floating mana the plan intends to consume. Informational. */
  fromPool: ManaPool;
  /**
   * Mana added to the pool by tapping `tapCardIds` — the SPECIFIC symbol chosen for each
   * produced unit (for multi-symbol sources, the choice that pays the cost). Callers must
   * add exactly this to the pool; re-deriving it from a source's first symbol mispays a
   * multi-color source (e.g. a {W}-or-{U} land used to pay {U}).
   *
   * Attributed per source, because the restriction and spend trigger a produced mana carries
   * come from the ability that made it — an unattributed count cannot say which.
   */
  produced: ProducedMana[];
  /** Life used for Phyrexian pips. */
  lifePaid?: number;
  /** Concrete mana-only cost after choosing how each Phyrexian pip is paid. */
  resolvedCost?: ParsedManaCost;
  /**
   * Life-gain replacement orders (CR 616.1) the plan depends on, by index into `tapSources`: the
   * answers, in turn, to the order decisions that source's rider asks. Set only where the plan
   * is payable under the chosen order and not under every order (a higher-gain order pays a
   * life cost the least gain cannot), so the payment makes the choice the plan proved.
   */
  lifeGainOrders?: Record<number, number[]>;
}

/**
 * Decides whether restricted mana may pay for the payment in progress (CR 106.6).
 *
 * Supplied by the caller rather than evaluated here, so this module stays free of game state:
 * answering "is this a Dragon creature spell?" needs card definitions and, for Path of Ancestry,
 * the controller's commander. See `state/queries.ts::manaRestrictionAllows`.
 *
 * The default refuses every restriction. That is the safe direction — an unmodeled purpose
 * cannot silently unlock "spend only on X" mana (brief §6.3).
 */
export type ManaAllowance = (restriction: ManaRestriction) => boolean;

const ALLOW_NOTHING: ManaAllowance = () => false;

/** The life a payment may spend: on Phyrexian pips and on mana sources that cost life. */
export interface LifeBudget {
  /** What the payer has, less any life set aside for the costs paid after the mana. */
  life: number;
  /** How much life is lost per life paid (Bloodletter of Aclazotz makes it 2). */
  factor: number;
  /** True when more life is paid after the mana, so every payment here counts at its full loss. */
  moreToPay: boolean;
  /** "For each {B} in a cost, you may pay 2 life rather than pay that mana" (K'rrik). */
  blackForLife?: true;
}

/** How many pips of `cost` the payer may pay with life instead of mana. */
export function pipsPayableWithLife(
  cost: ParsedManaCost,
  life: Pick<LifeBudget, 'blackForLife'>,
): number {
  const phyrexian = cost.phyrexian?.length ?? 0;
  if (life.blackForLife !== true) return phyrexian;
  const hybrid = (cost.hybrid ?? []).filter((colors) => colors.includes('B')).length;
  return phyrexian + cost.colored.B + hybrid;
}

/** A plain life total is a budget nothing multiplies. */
function budgetOf(life: LifeBudget | number): LifeBudget {
  return typeof life === 'number' ? { life, factor: 1, moreToPay: false } : life;
}

/** Can these life payments, one per source, be made as part of the payment being solved? */
type LifeCheck = (sourcePayments: readonly number[]) => boolean;

/**
 * Can `budget` cover paying life for these mana sources, then `phyrexian` life in one payment?
 *
 * Each payment needs a life total at least its own size (CR 119.4), measured after the losses the
 * earlier ones caused. So every payment but the last counts at its multiplied loss, and the last
 * at what is paid. With `largestLast` the plan is put in that order (`largestLifeLast`); otherwise
 * activation costs may fix the order, so the smallest is taken to be last.
 */
function lifeCovers(
  budget: LifeBudget,
  sources: readonly number[],
  phyrexian: number,
  largestLast = false,
): boolean {
  const paid = sources.filter((amount) => amount > 0);
  const total = paid.reduce((sum, amount) => sum + amount, phyrexian);
  if (total === 0) return true;
  const lastSource = largestLast ? Math.max(...paid) : Math.min(...paid);
  const last = budget.moreToPay ? 0 : phyrexian > 0 ? phyrexian : lastSource;
  return budget.factor * (total - last) + last <= budget.life;
}

/** The life one activation of `source` pays. */
function lifePaidBy(source: ManaSource): number {
  return (source.resources ?? [])
    .filter((resource) => resource.key === 'life')
    .reduce((sum, resource) => sum + resource.amount, 0);
}

/**
 * The plan with its activations ordered so the largest life payment comes last, the order that
 * needs the least life when each payment loses a multiple of what is paid. Only for a plan whose
 * sources cost no mana, which can be activated in any order.
 */
function largestLifeLast(plan: PaymentPlan | null, budget: LifeBudget): PaymentPlan | null {
  if (plan === null || budget.factor <= 1) return plan;
  const tapSources = [...plan.tapSources].sort((a, b) => lifePaidBy(a) - lifePaidBy(b));
  return { ...plan, tapSources, tapCardIds: tapSources.map((source) => source.cardId) };
}

/** Mana, or a source of it, that may pay a cost creatures' mana alone can pay. Convoke isn't mana. */
export function creatureManaFits(
  cost: Pick<ParsedManaCost, 'onlyCreatureMana'>,
  mana: { creature?: true; convoke?: true; convoked?: true },
): boolean {
  return (
    cost.onlyCreatureMana !== true ||
    mana.creature === true ||
    mana.convoke === true ||
    mana.convoked === true
  );
}

/** Is this mana spendable on the payment in progress? Unrestricted mana always is. */
export function entryIsUsable(entry: ManaEntry, allows: ManaAllowance): boolean {
  return entry.restriction === undefined || allows(entry.restriction);
}

/**
 * Decide whether `cost` can be paid from the floating pool plus some subset of `sources`,
 * and if so return a deterministic plan (which sources to tap, what to take from the pool).
 *
 * The engine auto-pays costs: which lands to tap is engine-chosen, not an AI decision
 * (recorded as a Phase 2 scope decision — the strategic content of tap choices is
 * negligible compared to the API cost of asking). The solver is exact: it backtracks over
 * per-unit symbol choices, so multi-color sources never cause a false "cannot pay".
 *
 * **Restrictions do not enter the search.** A CR 106.6 restriction is a property of the payment
 * as a whole, not of an individual pip, so `allows` resolves each one to a single boolean up
 * front and disallowed mana is simply removed from the inputs. What remains is the problem the
 * solver already solved exactly — mana of the same symbol is interchangeable again — so the
 * pre-existing exactness argument carries over untouched instead of needing a new dimension.
 *
 * **Several sources may share a `cardId`.** One permanent with mana abilities that are not
 * interchangeable — Haven of the Spirit Dragon's plain {C} and its Dragons-only any-color —
 * offers them as ALTERNATIVES, and the solver taps at most one per permanent. That is what
 * "it can only be tapped once" means once collapsing them into a single multi-choice unit stops
 * being sound.
 *
 * **A source may cost mana to activate** — a filter land's `{W/B}`, Cabal Coffers' `{2}`. Those
 * are held out of the ordinary solve and reached for only when it fails, because they are the
 * strictly worse way to make mana and because bringing them in costs the exactness of the
 * restricted-mana argument above (see `solveWithCostly`). When one is used, the returned
 * `tapCardIds` are in an order the applier can actually execute, not merely a set that balances.
 *
 * Deterministic given identical inputs: sources are considered in the order supplied
 * (callers supply battlefield order), pool mana is preferred over tapping.
 */
export function planPayment(
  cost: ParsedManaCost,
  poolEntries: readonly ManaEntry[],
  sources: readonly ManaSource[],
  allows: ManaAllowance = ALLOW_NOTHING,
  life: LifeBudget | number = 0,
): PaymentPlan | null {
  return planPaymentWith(cost, poolEntries, sources, allows, budgetOf(life), 0);
}

/** `planPayment` once `phyrexianLife` life is already committed to Phyrexian pips. */
function planPaymentWith(
  cost: ParsedManaCost,
  poolEntries: readonly ManaEntry[],
  sources: readonly ManaSource[],
  allows: ManaAllowance,
  budget: LifeBudget,
  phyrexianLife: number,
): PaymentPlan | null {
  if ((cost.snow ?? 0) > 0)
    return planWithSnow(cost, poolEntries, sources, allows, budget, phyrexianLife);
  // K'rrik: a {B} is then a pip payable with {B} or 2 life. A hybrid pip becomes a {B} first, if
  // that's how its payer chooses to pay it, so those are chosen before.
  if (
    budget.blackForLife === true &&
    cost.colored.B > 0 &&
    (cost.hybrid?.length ?? 0) === 0 &&
    (cost.phyrexian?.length ?? 0) === 0
  ) {
    const { blackForLife: _spent, ...plain } = budget;
    const pips: Color[] = Array.from({ length: cost.colored.B }, () => 'B');
    return planPaymentWith(
      { ...cost, colored: { ...cost.colored, B: 0 }, phyrexian: pips },
      poolEntries,
      sources,
      allows,
      plain,
      phyrexianLife,
    );
  }
  // CR 119.4b: even below zero, no-life payments and Phyrexian pips paid with mana are legal.
  const covers: LifeCheck = (paid) => lifeCovers(budget, paid, phyrexianLife);
  if ((cost.phyrexian?.length ?? 0) > 0) {
    const pips = cost.phyrexian as Color[];
    // Each pip is paid with its mana or 2 life, so the choices form a binary tree, but the rest of
    // the search depends only on where it stands: the pip reached, the colored pips so far and the
    // life so far. Two pips of one color reach the same place in either order, so a failed place
    // is remembered and never searched again, and life past the total fails at once (it only
    // grows). Only failures are skipped, so the first plan found is the one found before. Without
    // this, thirty-one {W/P} pips walked 2^31 leaves and a game ran past its wall clock (fuzz-599).
    const failed = new Set<string>();
    const expand = (
      index: number,
      colored: ParsedManaCost['colored'],
      lifePaid: number,
    ): PaymentPlan | null => {
      if (!lifeCovers(budget, [], phyrexianLife + lifePaid)) return null;
      const key = `${index}|${ALL_COLORS.map((c) => colored[c]).join(',')}|${lifePaid}`;
      if (failed.has(key)) return null;
      const plan = expandAt(index, colored, lifePaid);
      if (plan === null) failed.add(key);
      return plan;
    };
    const expandAt = (
      index: number,
      colored: ParsedManaCost['colored'],
      lifePaid: number,
    ): PaymentPlan | null => {
      if (index === pips.length) {
        const resolvedCost: ParsedManaCost = {
          ...cost,
          colored,
        };
        delete resolvedCost.phyrexian;
        if (resolvedCost.minimumMana !== undefined) {
          resolvedCost.generic += Math.max(0, resolvedCost.minimumMana - totalPips(resolvedCost));
          delete resolvedCost.minimumMana;
        }
        const plan = planPaymentWith(
          resolvedCost,
          poolEntries,
          sources,
          allows,
          budget,
          phyrexianLife + lifePaid,
        );
        return plan === null
          ? null
          : {
              ...plan,
              lifePaid: (plan.lifePaid ?? 0) + lifePaid,
              resolvedCost: plan.resolvedCost ?? resolvedCost,
            };
      }
      const color = pips[index] as Color;
      const mana = expand(index + 1, { ...colored, [color]: colored[color] + 1 }, lifePaid);
      if (mana !== null) return mana;
      return expand(index + 1, colored, lifePaid + 2);
    };
    return expand(0, cost.colored, 0);
  }
  // Hybrid choices must be solved jointly with the floating pool and sources. Greedy
  // consumption loses legal payments such as {W/U}{W/B} from a W,U pool.
  if ((cost.hybrid?.length ?? 0) > 0) {
    const tried = new Set<string>();
    const expand = (index: number, colored: ParsedManaCost['colored']): PaymentPlan | null => {
      if (index === cost.hybrid!.length) {
        const key = ALL_COLORS.map((c) => colored[c]).join(',');
        if (tried.has(key)) return null;
        tried.add(key);
        return planPaymentWith(
          {
            generic: cost.generic,
            colorless: cost.colorless,
            colored,
            ...(cost.spendAsAnyColor === true ? { spendAsAnyColor: true as const } : {}),
            ...(cost.onlyCreatureMana === true ? { onlyCreatureMana: true as const } : {}),
            ...(cost.genericFrom === undefined ? {} : { genericFrom: cost.genericFrom }),
          },
          poolEntries,
          sources,
          allows,
          budget,
          phyrexianLife,
        );
      }
      // A {B} may cost life (K'rrik), so the other color comes first.
      const colors =
        budget.blackForLife === true
          ? [...cost.hybrid![index]!].sort((a, b) => Number(a === 'B') - Number(b === 'B'))
          : cost.hybrid![index]!;
      for (const color of colors) {
        const result = expand(index + 1, { ...colored, [color]: colored[color] + 1 });
        if (result !== null) return result;
      }
      return null;
    };
    return expand(0, cost.colored);
  }
  // An X that only one color pays is that many more pips of it, after what a reduction left. It is
  // still generic mana, which K'rrik's life (settled above) can't pay.
  if (cost.genericFrom !== undefined) {
    const { genericFrom, ...rest } = cost;
    const pips = Math.min(genericFrom.count, cost.generic);
    cost = {
      ...rest,
      generic: cost.generic - pips,
      colored: {
        ...cost.colored,
        [genericFrom.color]: cost.colored[genericFrom.color] + pips,
      },
    };
  }
  // This is an internal permission for the spell's colored pips only. Once alternative
  // Phyrexian and hybrid payments are selected, those pips become generic; {C} remains strict.
  // Source activation costs are paid separately by the activation-order check and keep their
  // ordinary symbols and restrictions.
  const paymentCost =
    cost.spendAsAnyColor === true
      ? {
          ...cost,
          generic: cost.generic + ALL_COLORS.reduce((sum, color) => sum + cost.colored[color], 0),
          colored: { W: 0, U: 0, B: 0, R: 0, G: 0 },
        }
      : cost;
  // Drop everything this payment may not legally spend, then solve the unrestricted problem.
  const usableEntries = poolEntries.filter(
    (e) => entryIsUsable(e, allows) && creatureManaFits(cost, e),
  );
  const usableSources = sources.filter(
    (s) => (s.restriction === undefined || allows(s.restriction)) && creatureManaFits(cost, s),
  );

  // Sources that cost mana to activate are held back for a second pass (see `solveWithCostly`):
  // the first pass is byte-identical to the payment this function has always planned, so every
  // existing card's tap choices are unchanged and a filter land is only reached for.
  const freeSources = usableSources.filter((s) => s.manaCost === undefined && s.fromHand !== true);
  const coversInOrder: LifeCheck = (paid) => lifeCovers(budget, paid, phyrexianLife, true);
  const firstPass = largestLifeLast(
    solveFrom(paymentCost, usableEntries, freeSources, coversInOrder, cost),
    budget,
  );
  if (firstPass !== null || freeSources.length === usableSources.length) return firstPass;
  const boardSources = usableSources.filter((s) => s.fromHand !== true);
  if (boardSources.length !== freeSources.length) {
    const costly = solveWithCostly(paymentCost, usableEntries, boardSources, covers, cost);
    if (costly !== null || boardSources.length === usableSources.length) return costly;
  }
  return solveWithHandSources(
    paymentCost,
    usableEntries,
    boardSources,
    usableSources.filter((s) => s.fromHand === true),
    covers,
    cost,
  );
}

/**
 * `planPayment` for a spell that counts the colors of mana spent to cast it (sunburst, converge):
 * as many different colors as the payer can make go to its generic cost.
 */
export function planWithMostColors(...args: Parameters<typeof planPayment>): PaymentPlan | null {
  const [cost, ...rest] = args;
  const missing = ALL_COLORS.filter((color) => cost.colored[color] === 0);
  const picks = Array.from({ length: 2 ** missing.length }, (_, bits) =>
    missing.filter((_color, index) => (bits >> index) % 2 === 1),
  )
    .filter((colors) => colors.length > 0 && colors.length <= cost.generic)
    .sort((a, b) => b.length - a.length);
  for (const colors of picks) {
    const colored = { ...cost.colored };
    for (const color of colors) colored[color] += 1;
    const asked = { ...cost, generic: cost.generic - colors.length, colored };
    // These pips are generic mana, which K'rrik's life can't pay.
    const [pool, sources, allows, life] = rest;
    const budget = typeof life === 'object' ? { ...life } : life;
    if (typeof budget === 'object') delete budget.blackForLife;
    const plan = planPayment(asked, pool, sources, allows, budget);
    if (plan !== null) return { ...plan, resolvedCost: plan.resolvedCost ?? asked };
  }
  return planPayment(...args);
}

/**
 * `planPayment` for a spell that asks whether mana of `wanted` colors was spent to cast it (Mythos of
 * Nethroi): as many of them as the payer can make go to its hybrid pips and generic cost.
 */
export function planWithColors(wanted: readonly Color[]): typeof planPayment {
  return (...args) => {
    const [cost, pool, sources, allows, life] = args;
    const missing = wanted.filter((color) => cost.colored[color] === 0);
    const picks = Array.from({ length: 2 ** missing.length - 1 }, (_, bits) =>
      missing.filter((_color, index) => ((bits + 1) >> index) % 2 === 1),
    ).sort((a, b) => b.length - a.length);
    // These pips are generic mana, which K'rrik's life can't pay.
    const budget = typeof life === 'object' ? { ...life } : life;
    if (typeof budget === 'object') delete budget.blackForLife;
    for (const colors of picks) {
      const colored = { ...cost.colored };
      const hybrid = [...(cost.hybrid ?? [])];
      let generic = cost.generic;
      for (const color of colors) {
        colored[color] += 1;
        const pip = hybrid.findIndex((symbols) => symbols.includes(color));
        if (pip === -1) generic--;
        else hybrid.splice(pip, 1);
      }
      if (generic < 0) continue;
      const asked = { ...cost, generic, colored, hybrid };
      const plan = planPayment(asked, pool, sources, allows, budget);
      if (plan !== null) return { ...plan, resolvedCost: plan.resolvedCost ?? asked };
    }
    return planPayment(...args);
  };
}

/**
 * `planPayment` for a spell that counts the snow mana spent to cast it (Blessing of Frost): as much
 * of the generic cost as can be is paid with snow mana, exactly as {S} pips would be.
 */
export function planWithMostSnow(...args: Parameters<typeof planPayment>): PaymentPlan | null {
  const [cost, poolEntries, sources, ...limits] = args;
  const rest = [poolEntries, sources, ...limits] as const;
  // Colored pips count too, so a payment made of nothing but snow mana is the best there is.
  const allSnow = planPayment(
    cost,
    poolEntries.filter((entry) => entry.snow === true),
    sources.filter((source) => source.snow === true),
    ...limits,
  );
  if (allSnow !== null) {
    const paid = allSnow.resolvedCost ?? cost;
    return {
      ...allSnow,
      resolvedCost: { ...paid, generic: 0, snow: (paid.snow ?? 0) + paid.generic },
    };
  }
  for (let snow = cost.generic; snow > 0; snow--) {
    const asked = { ...cost, generic: cost.generic - snow, snow: (cost.snow ?? 0) + snow };
    const plan = planPayment(asked, ...rest);
    if (plan !== null) return { ...plan, resolvedCost: plan.resolvedCost ?? asked };
  }
  return planPayment(...args);
}

/**
 * A payment with {S} pips: set aside one snow mana for each (from the pool first, then from a snow
 * source that makes a single mana for free), and pay the rest with what remains. Every kind of
 * snow mana is tried for each pip, the ones that can pay for the fewest other things first.
 *
 * A snow source whose ability costs mana or makes several mana pays {S} only once its mana is in
 * the pool, so a payment that needs one is declared impossible, never mispaid.
 */
function planWithSnow(
  cost: ParsedManaCost,
  poolEntries: readonly ManaEntry[],
  sources: readonly ManaSource[],
  allows: ManaAllowance,
  budget: LifeBudget,
  phyrexianLife: number,
): PaymentPlan | null {
  const { snow = 0, ...rest } = cost;
  const entries = poolEntries.filter(
    (entry) => entry.snow === true && entryIsUsable(entry, allows),
  );
  const snowSources = sources
    .filter(
      (source) =>
        source.snow === true &&
        source.units.length === 1 &&
        source.manaCost === undefined &&
        source.resources === undefined &&
        source.sacrifices === undefined &&
        source.taps === undefined &&
        source.fromHand !== true &&
        (source.restriction === undefined || allows(source.restriction)),
    )
    .sort((a, b) => a.units[0]!.length - b.units[0]!.length);
  const kindOf = (source: ManaSource): string => {
    const { cardId, productionSpec: _productionSpec, ...facts } = source;
    // A permanent with several mana abilities is told apart: setting it aside takes them all.
    const shared = sources.filter((other) => other.cardId === cardId).length > 1;
    return JSON.stringify(shared ? [cardId, facts] : facts);
  };
  const candidates: { kind: string; entry?: ManaEntry; source?: ManaSource }[] = [
    ...entries.map((entry) => ({ kind: `pool:${JSON.stringify(entry)}`, entry })),
    ...snowSources.map((source) => ({ kind: `tap:${kindOf(source)}`, source })),
  ];
  const aside: typeof candidates = [];
  // Candidates are taken in order, and once one of a kind is passed over so are its equals.
  const choose = (from: number): PaymentPlan | null => {
    if (aside.length === snow) {
      const usedEntries = new Set(
        aside.flatMap(({ entry }) => (entry === undefined ? [] : [entry])),
      );
      const tapped = aside.flatMap(({ source }) => (source === undefined ? [] : [source]));
      const usedIds = new Set(tapped.map((source) => source.cardId));
      const plan = planPaymentWith(
        rest,
        poolEntries.filter((entry) => !usedEntries.has(entry)),
        sources.filter((source) => !usedIds.has(source.cardId)),
        allows,
        budget,
        phyrexianLife,
      );
      if (plan === null) return null;
      const fromPool = { ...plan.fromPool };
      for (const entry of usedEntries) fromPool[entry.symbol] += 1;
      return {
        ...plan,
        tapSources: [...tapped, ...plan.tapSources],
        tapCardIds: [...tapped, ...plan.tapSources].map((source) => source.cardId),
        fromPool,
        produced: [
          ...tapped.map((source) => ({
            cardId: source.cardId,
            ...(source.activation === undefined ? {} : { activation: source.activation }),
            symbol: source.units[0]![0]!,
          })),
          ...plan.produced,
        ],
        ...(plan.resolvedCost === undefined
          ? {}
          : { resolvedCost: { ...plan.resolvedCost, snow } }),
      };
    }
    const passed = new Set<string>();
    for (let i = from; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      if (passed.has(candidate.kind)) continue;
      const id = candidate.source?.cardId;
      if (id !== undefined && aside.some(({ source }) => source?.cardId === id)) continue;
      passed.add(candidate.kind);
      aside.push(candidate);
      const plan = choose(i + 1);
      if (plan !== null) return plan;
      aside.pop();
    }
    return null;
  };
  return choose(0);
}

/**
 * The last pass: add cards in hand that make mana by exiling themselves (Spirit Guides), the
 * fewest that work. A card is a real resource, so a payment never exiles one it does not need:
 * every smaller set is tried first, and the board alone has already failed.
 */
function solveWithHandSources(
  cost: ParsedManaCost,
  usableEntries: readonly ManaEntry[],
  boardSources: readonly ManaSource[],
  handSources: readonly ManaSource[],
  covers: LifeCheck,
  executionCost: ParsedManaCost,
): PaymentPlan | null {
  const costly = boardSources.some((s) => s.manaCost !== undefined);
  const solve = (extra: readonly ManaSource[]): PaymentPlan | null =>
    costly
      ? solveWithCostly(cost, usableEntries, [...boardSources, ...extra], covers, executionCost)
      : solveFrom(cost, usableEntries, [...boardSources, ...extra], covers, executionCost);
  const choose = (start: number, size: number, chosen: ManaSource[]): PaymentPlan | null => {
    if (chosen.length === size) return solve(chosen);
    for (let i = start; i < handSources.length; i++) {
      const plan = choose(i + 1, size, [...chosen, handSources[i]!]);
      if (plan !== null) return plan;
    }
    return null;
  };
  for (let size = 1; size <= handSources.length; size++) {
    const plan = choose(0, size, []);
    if (plan !== null) return plan;
  }
  return null;
}

/**
 * The second pass: solve again with mana-costing sources in play, then put the activations in an
 * order that can actually be executed.
 *
 * **Restricted mana is dropped wholesale here**, pool entries and sources alike. Whether a
 * CR 106.6 restriction lets its mana pay for *activating a mana ability* is a different question
 * from whether it may pay for the spell this payment is for, and the solver's exactness argument
 * rests on every remaining mana being interchangeable. Rather than add that dimension for a
 * combination no real board reaches — restricted mana and a filter land in one payment — this
 * fails closed: the payment is declared impossible, never mispaid.
 */
function solveWithCostly(
  cost: ParsedManaCost,
  usableEntries: readonly ManaEntry[],
  usableSources: readonly ManaSource[],
  covers: LifeCheck,
  executionCost: ParsedManaCost = cost,
): PaymentPlan | null {
  const entries = usableEntries.filter((e) => e.restriction === undefined);
  const sources = usableSources.filter((s) => s.restriction === undefined);
  const plan = solveFrom(cost, entries, sources, covers, executionCost);
  if (plan !== null) return plan;
  // The search takes sources in order, and a free source that covers nothing of `cost` is passed
  // over before a later source's activation cost is known. A Plains that could only pay the {1} of
  // Dreadship Reef needs the Reef to come first, so try once more with those sources in front.
  const costlyFirst = [
    ...sources.filter((s) => s.manaCost !== undefined),
    ...sources.filter((s) => s.manaCost === undefined),
  ];
  const reordered = costlyFirst.every((source, index) => source === sources[index])
    ? null
    : solveFrom(cost, entries, costlyFirst, covers, executionCost);
  // Last, sources that only change what color is needed: "{1}, {T}: Add one mana of any color"
  // makes no more mana than it spends, so the passes above decline it, yet a Forest and that land
  // do pay {W}. Asked only when nothing else pays, so no other payment's tap choices change.
  const generic =
    reordered ?? solveFrom(cost, entries, costlyFirst, covers, executionCost, 'generic');
  const costly = costlyFirst.filter((s) => s.manaCost !== undefined);
  if (generic !== null || costly.length === 0) return generic;
  // Cabal Coffers paid with {2} for the one {B} that is needed leaves more to pay than before.
  const mayOweMore = (s: ManaSource): boolean =>
    specificPips(s.manaCost) > 0 || totalPips(s.manaCost!) > 1;
  if (entries.length === 0 && !costly.some(mayOweMore)) return null;
  // Three kinds of payment are left: that one, and two more. An ability paid with colored mana ("{B}, Pay 1 life: Add one
  // mana of any color") trades one color for another and leaves no more of the need generic. And
  // floating mana can pay for an activation, which the passes above never try: they spend it on
  // `cost` alone. Here each floating mana is a free source, taken out of the plan again below.
  const floating = entries.map((entry, index): ManaSource => ({
    cardId: `${FLOATING}${index}`,
    units: [[entry.symbol]],
    costs: [],
    ...(entry.snow === true ? { snow: true } : {}),
    ...(entry.creature === true ? { creature: true } : {}),
  }));
  const free = [...floating, ...costlyFirst.filter((s) => s.manaCost === undefined)];
  const abilities = new Map<string, ManaSource[]>();
  for (const source of costly) {
    const ability = JSON.stringify({ ...source, activation: undefined });
    abilities.set(ability, [...(abilities.get(ability) ?? []), source]);
  }
  // A source can pay for the activation of one listed before it, never of one listed after it. So
  // the other order is tried too: {1} into {R}, then "{R}, {T}: Add {G}{B}". A chain that needs one
  // ability both before and after another is not found, and the payment is declared impossible.
  const orders = [[...costly, ...free]];
  if (abilities.size > 1) orders.push([...[...abilities.values()].reverse().flat(), ...free]);
  // Trading may cost life, so the fewest activations that pay are used. Each pip that needs a
  // particular mana starts at most one chain of trades, which never gains by using a repeating
  // ability twice; an ability used once may also be there for the mana it adds.
  const most = Math.min(
    costly.length,
    specificPips(cost) * abilities.size + costly.filter((s) => s.activation === undefined).length,
  );
  for (let trades = 1; trades <= most; trades++) {
    for (const order of orders) {
      const plan = solveFrom(cost, [], order, covers, executionCost, trades);
      if (plan !== null) return withoutFloating(plan);
    }
  }
  return null;
}

/** The card id of a floating mana that stands in for a source (`solveWithCostly`). */
const FLOATING = 'floating-mana-';

/** `plan` with its floating mana counted as paid from the pool, not as sources. */
function withoutFloating(plan: PaymentPlan): PaymentPlan {
  const floats = (made: { cardId: string }): boolean => made.cardId.startsWith(FLOATING);
  const fromPool = { ...plan.fromPool };
  for (const made of plan.produced.filter(floats)) fromPool[made.symbol] += 1;
  return {
    ...plan,
    tapSources: plan.tapSources.filter((source) => !floats(source)),
    tapCardIds: plan.tapCardIds.filter((cardId) => !floats({ cardId })),
    produced: plan.produced.filter((made) => !floats(made)),
    fromPool,
  };
}

/** The pips only some mana can pay: colored, hybrid and {C}. */
function specificPips(cost: ParsedManaCost | undefined): number {
  return cost === undefined ? 0 : totalPips(cost) - cost.generic;
}

/**
 * The mana component of an activation cost, or undefined when activating costs no mana.
 *
 * `{0}` answers undefined too: a zero cost and no cost are the same source, and keeping them
 * distinct would push a free ability onto `planPayment`'s slower second pass for nothing.
 */
export function manaCostComponent(costs: readonly AbilityCost[]): ParsedManaCost | undefined {
  let total: ParsedManaCost | undefined;
  for (const cost of costs) {
    if (cost.kind !== 'mana') continue;
    total = total === undefined ? cost.cost : addCosts(total, cost.cost);
  }
  return total !== undefined && totalPips(total) > 0 ? total : undefined;
}

/** `a` plus `b`, pip for pip. `{X}` is not representable in an activation cost and is dropped. */
function addCosts(a: ParsedManaCost, b: ParsedManaCost): ParsedManaCost {
  const colored = { ...a.colored };
  for (const c of ALL_COLORS) colored[c] += b.colored[c];
  const hybrid = [...(a.hybrid ?? []), ...(b.hybrid ?? [])];
  const phyrexian = [...(a.phyrexian ?? []), ...(b.phyrexian ?? [])];
  return {
    generic: a.generic + b.generic,
    colored,
    colorless: a.colorless + b.colorless,
    ...(hybrid.length > 0 ? { hybrid } : {}),
    ...(phyrexian.length > 0 ? { phyrexian } : {}),
    ...((a.snow ?? 0) + (b.snow ?? 0) > 0 ? { snow: (a.snow ?? 0) + (b.snow ?? 0) } : {}),
    ...(a.spendAsAnyColor === true || b.spendAsAnyColor === true
      ? { spendAsAnyColor: true as const }
      : {}),
  };
}

/** Does activating this source tap its own permanent, so that it cannot also pay a tap cost? */
function spendsOwnTap(source: ManaSource): boolean {
  return source.convoke === true || source.costs.some((c) => c.kind === 'tap');
}

/**
 * Put a plan's activations in an order that can be executed, and verify it end to end.
 *
 * The solver's arithmetic is a *bag* argument — total production covers the cost plus every
 * activation cost — which says nothing about timing, and you cannot spend mana you have not made
 * yet. Free sources always go first (they only add). The mana-costing ones are then ordered by
 * search, and the whole sequence is replayed with `selectEntriesToSpend`, the same function
 * `payManaCost` will use, so the plan the applier receives is one it is known to be able to
 * execute — including the final payment of `cost` from what is left.
 *
 * Returns null when no order works, which is the fail-closed direction: the source is simply not
 * offered.
 */
function orderForActivation(
  cost: ParsedManaCost,
  poolEntries: readonly ManaEntry[],
  plan: PaymentPlan,
): PaymentPlan | null {
  const producedBy = (source: ManaSource): ManaEntry[] =>
    plan.produced
      .filter((p) => p.cardId === source.cardId && p.activation === source.activation)
      .map(({ symbol }) => ({
        symbol,
        ...(source.convoke === true ? { convoked: true as const } : {}),
      }));
  const order: ManaSource[] = [];
  // A source the plan taps for its own {T} (or for convoke) may not pay a tap cost too. One without
  // a {T} may, its own cost included (CR 602.5a, `allowSelf`): Heritage Druid is an Elf that both it
  // and Birchlore Rangers can tap, and works tapped.
  const plannedIds = new Set(plan.tapSources.filter(spendsOwnTap).map((s) => s.cardId));
  const search = (
    available: readonly ManaEntry[],
    remaining: readonly ManaSource[],
    removed: ReadonlySet<string>,
    tapped: ReadonlySet<string>,
  ): boolean => {
    if (remaining.length === 0) return selectEntriesToSpend(available, cost) !== null;
    // CR 601.2g-h: activate mana abilities before paying the spell's costs. Convoke cannot
    // tap a creature first and then sacrifice that same creature to make mana for this cast.
    const manaAbilitiesRemain = remaining.some((source) => source.convoke !== true);
    const candidates = remaining
      .filter((source) => !manaAbilitiesRemain || source.convoke !== true)
      .sort((a, b) => (a.sacrifices?.length ?? 0) - (b.sacrifices?.length ?? 0));
    for (const source of candidates) {
      if (removed.has(source.cardId)) continue;
      const rest = remaining.filter((s) => s !== source);
      const payable = available.filter((entry) => entry.convoked !== true);
      const usual =
        source.manaCost === undefined ? [] : selectEntriesToSpend(payable, source.manaCost);
      if (usual === null) continue;
      const symbolsOf = (entries: readonly ManaEntry[]): Array<Color | 'C'> =>
        entries.map((entry) => entry.symbol).sort();
      const sparing =
        source.manaCost === undefined || source.manaCost.generic === 0
          ? null
          : selectSparing(payable, source.manaCost, [
              cost,
              ...rest.flatMap((s) => (s.manaCost === undefined ? [] : [s.manaCost])),
            ]);
      const ways: Array<{ spent: readonly ManaEntry[]; activated: ManaSource }> = [
        { spent: usual, activated: source },
      ];
      if (sparing !== null && symbolsOf(sparing).join() !== symbolsOf(usual).join())
        ways.push({ spent: sparing, activated: { ...source, spends: symbolsOf(sparing) } });
      const afterSelf = new Set(removed);
      if (source.costs.some((c) => c.kind === 'sacrificeSelf' || c.kind === 'exileSelf'))
        afterSelf.add(source.cardId);
      const chooseTap = (
        index: number,
        gone: ReadonlySet<string>,
        tappedNow: ReadonlySet<string>,
      ): boolean => {
        if (index === (source.taps?.length ?? 0)) {
          for (const { spent, activated } of ways) {
            order.push(activated);
            const next = available.filter((e) => !spent.includes(e));
            if (search([...next, ...producedBy(source)], rest, gone, tappedNow)) return true;
            order.pop();
          }
          return false;
        }
        for (const id of source.taps![index]!) {
          if (gone.has(id) || tappedNow.has(id) || plannedIds.has(id)) continue;
          if (chooseTap(index + 1, gone, new Set([...tappedNow, id]))) return true;
        }
        return false;
      };
      const choose = (index: number, gone: ReadonlySet<string>): boolean => {
        if (index === (source.sacrifices?.length ?? 0)) return chooseTap(0, gone, tapped);
        for (const id of source.sacrifices![index]!) {
          if (gone.has(id) || rest.some((s) => s.cardId === id)) continue;
          if (choose(index + 1, new Set([...gone, id]))) return true;
        }
        return false;
      };
      if (choose(0, afterSelf)) return true;
    }
    return false;
  };
  // Tap costs first, as a matching (no ordering can rescue a plan without enough distinct
  // untapped candidates), so an infeasible plan never reaches the ordering search below.
  const tapDemands = plan.tapSources.flatMap((source) =>
    (source.taps ?? []).map((group) => group.filter((id) => !plannedIds.has(id))),
  );
  if (!sacrificesArePayable(tapDemands, new Set())) return null;
  // A source with no mana cost, sacrifice, tap cost or self-removal only adds mana, so
  // activating it first never hurts; only the others need their order searched. Searching every
  // order of every source made one failing plan cost n! on a board of mana creatures.
  const plain = (source: ManaSource): boolean =>
    source.convoke !== true &&
    source.manaCost === undefined &&
    source.sacrifices === undefined &&
    source.taps === undefined &&
    !source.costs.some((c) => c.kind === 'sacrificeSelf' || c.kind === 'exileSelf');
  const first = plan.tapSources.filter(plain);
  order.push(...first);
  const afterFirst = [...poolEntries, ...first.flatMap(producedBy)];
  if (
    !search(
      afterFirst,
      plan.tapSources
        .filter((source) => !plain(source))
        .sort((a, b) => Number(a.convoke === true) - Number(b.convoke === true)),
      new Set(),
      new Set(),
    )
  )
    return null;
  return { ...plan, tapSources: order, tapCardIds: order.map((s) => s.cardId) };
}

/** Below this many sources, looking for equivalent alternatives costs more than trying them. */
const EQUIVALENT_ALTERNATIVES_FROM = 32;

/**
 * `sources` without the alternatives that no part of this payment can tell from an earlier one.
 *
 * A doubled "X mana in any combination of colors" (Mana Reflection beside Crucible of the Spirit
 * Dragon) is one alternative for each set of colors it can make, thousands of them. Mana of a color
 * past everything the payment asks of that color can only pay generic costs, as any mana can, so
 * two alternatives that make as much mana and agree on each color up to that point pay for exactly
 * the same things. The first of each class is kept, so the first plan found is the same one.
 */
function withoutEquivalentAlternatives(
  sources: readonly ManaSource[],
  cost: ParsedManaCost,
): readonly ManaSource[] {
  if (sources.length < EQUIVALENT_ALTERNATIVES_FROM) return sources;
  const asked = emptyPool();
  for (const part of [cost, ...sources.map((source) => source.manaCost)]) {
    if (part === undefined) continue;
    if ((part.hybrid?.length ?? 0) > 0 || (part.phyrexian?.length ?? 0) > 0) return sources;
    if (part.spendAsAnyColor === true) return sources;
    for (const color of ALL_COLORS) asked[color] += part.colored[color];
    asked.C += part.colorless;
  }
  const seen = new Set<string>();
  return sources.filter((source) => {
    if (source.convoke === true || source.units.some((unit) => unit.length !== 1)) return true;
    const made = emptyPool();
    for (const unit of source.units) made[unit[0]!]++;
    const { units, productionSpec: _productionSpec, ...rest } = source;
    const useful = (['C', ...ALL_COLORS] as const).map((sym) => Math.min(made[sym], asked[sym]));
    const key = `${units.length}|${useful.join(',')}|${JSON.stringify(rest)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The exact solve over a fixed set of usable entries and sources. */
function solveFrom(
  cost: ParsedManaCost,
  usableEntries: readonly ManaEntry[],
  allSources: readonly ManaSource[],
  covers: LifeCheck,
  executionCost: ParsedManaCost = cost,
  /**
   * Also use a source that spends as much mana as it makes: with 'generic', to turn generic mana
   * into a color; with a number, to turn any mana into another, activating at most that many
   * sources that cost mana.
   */
  fixing?: 'generic' | number,
): PaymentPlan | null {
  const usableSources = withoutEquivalentAlternatives(allSources, executionCost);
  // Work on a mutable remaining-cost copy. Strategy: satisfy colored + {C} pips first
  // (they are the constrained ones), then generic from whatever remains.
  const remaining: ParsedManaCost = {
    generic: cost.generic,
    colored: { ...cost.colored },
    colorless: cost.colorless,
    ...(cost.hybrid ? { hybrid: [...cost.hybrid] } : {}),
  };
  const poolLeft: ManaPool = summarize(usableEntries);
  const fromPool = emptyPool();

  // 1. Pay what we can from the floating pool: colored pips, then hybrid pips, then {C}, then generic
  for (const c of ALL_COLORS) {
    const take = Math.min(remaining.colored[c], poolLeft[c]);
    remaining.colored[c] -= take;
    poolLeft[c] -= take;
    fromPool[c] += take;
  }
  if (remaining.hybrid && remaining.hybrid.length > 0) {
    const stillNeeded: Color[][] = [];
    for (const h of remaining.hybrid) {
      const availableColor = h.find((c) => poolLeft[c] > 0);
      if (availableColor !== undefined) {
        poolLeft[availableColor] -= 1;
        fromPool[availableColor] += 1;
      } else {
        stillNeeded.push(h);
      }
    }
    remaining.hybrid = stillNeeded;
  }
  {
    const take = Math.min(remaining.colorless, poolLeft.C);
    remaining.colorless -= take;
    poolLeft.C -= take;
    fromPool.C += take;
  }
  for (const sym of ['C', ...ALL_COLORS] as const) {
    if (remaining.generic === 0) break;
    const take = Math.min(remaining.generic, poolLeft[sym]);
    remaining.generic -= take;
    poolLeft[sym] -= take;
    fromPool[sym] += take;
  }

  // 2. Cover the rest by tapping sources.
  const need = remaining;
  if (totalPips(need) === 0) return { tapCardIds: [], tapSources: [], fromPool, produced: [] };

  const hasAlternatives = new Set(usableSources.map((s) => s.cardId)).size !== usableSources.length;
  const hasHybrid = (cost.hybrid?.length ?? 0) > 0;
  // A source that costs mana breaks the fast path's credit accounting, which assumes tapping a
  // source is pure gain. Those only ever reach here on `planPayment`'s second pass, so the fast
  // path still covers every payment it covered before.
  const hasCostly = usableSources.some((s) => s.manaCost !== undefined);
  if (
    !hasHybrid &&
    !hasAlternatives &&
    !hasCostly &&
    !usableSources.some(
      (s) =>
        s.convoke === true ||
        s.resources !== undefined ||
        s.sacrifices !== undefined ||
        s.taps !== undefined,
    ) &&
    usableSources.every((s) => s.units.every((u) => u.length === 1))
  ) {
    return planSingleChoice(need, usableSources, fromPool);
  }

  // Backtracking over sources: for each source decide tap / don't tap; for each unit of
  // a tapped source decide which symbol it produces and which pip it covers (or floats).
  // Source counts are small (≤ dozens of lands), and we prune on total production. The
  // `produced` accumulator records the symbol actually chosen for each unit of every tapped
  // source (pushes are undone on backtrack), so callers add exactly what was chosen.
  let orderedPlan: PaymentPlan | null = null;
  const chosen: ManaSource[] = [];
  const produced: ProducedMana[] = [];

  // A permanent's alternative abilities (a creature that taps for mana AND convokes) share one
  // (cardId, activation) group, and `solveAt` taps at most one entry per group. Every bound below
  // therefore counts a group once, at its best entry, which can only over-estimate what the
  // search can still produce. Linked production and mana costs are still counted at face value,
  // which only weakens pruning and cannot reject a legal payment.
  const groupKey = (s: ManaSource): string => `${s.cardId}\u0000${s.activation ?? ''}`;
  const groupIds = new Map<string, number>();
  const groupOf = usableSources.map((s) => {
    const key = groupKey(s);
    let id = groupIds.get(key);
    if (id === undefined) groupIds.set(key, (id = groupIds.size));
    return id;
  });
  const groupBest = Array.from({ length: groupIds.size }, () => emptyPool());
  const suffix = Array.from({ length: usableSources.length + 1 }, () => emptyPool());
  for (let i = usableSources.length - 1; i >= 0; i--) {
    Object.assign(suffix[i]!, suffix[i + 1]!);
    const best = groupBest[groupOf[i]!]!;
    const here = emptyPool();
    for (const unit of usableSources[i]!.units) {
      for (const symbol of new Set(unit)) here[symbol]++;
    }
    for (const symbol of ['C', ...ALL_COLORS] as const) {
      if (here[symbol] > best[symbol]) {
        suffix[i]![symbol] += here[symbol] - best[symbol];
        best[symbol] = here[symbol];
      }
    }
  }
  // Failed states, remembered. Whether `solve` can finish depends only on where it starts, what
  // is still needed, and which multi-ability permanents are already tapped, and a failed attempt
  // undoes its `chosen`/`produced` pushes. Without this, a payment that cannot be made revisits
  // the same dead ends exponentially: every symbol of an any-color unit covers a generic pip the
  // same way, so a dozen Treasures against a large cost never return. Only failures are cached,
  // so the first plan found, and therefore every tap choice, is unchanged.
  const sharedIds = new Set(
    usableSources.map((s) => s.cardId).filter((id, i, ids) => ids.indexOf(id) !== i),
  );
  // A sacrifice can take any chosen source's permanent, so there every chosen source counts. Life,
  // energy and counters are spent only by the sources that ask for them: counting the lands too
  // made every set of twelve lands a state of its own.
  const hasSacrifices = usableSources.some((s) => s.sacrifices !== undefined);
  // Tap costs on mana sources (Springleaf Drum) make a plan's success depend on which tap-cost
  // sources it uses and on which of their candidates it already taps for mana. Candidates that the
  // same groups can tap are interchangeable ("an untapped creature you control"; the Elves among
  // them, for Heritage Druid), so the key counts how many of each kind the plan uses, those
  // that spend their own tap apart from those that only sacrifice themselves (Wild Cantor can still
  // be tapped first); keying on every chosen source instead made the search exponential in mana
  // creatures. A candidate that has
  // a tap cost of its own is told apart by `tapSources`.
  const tapGroups = usableSources.flatMap((s) => [...(s.taps ?? [])]);
  const tapUniverse = new Set(tapGroups.flat());
  const tapKind = new Map<string, string>();
  for (const id of tapUniverse) {
    tapKind.set(id, tapGroups.map((group) => (group.includes(id) ? '1' : '0')).join(''));
  }
  const tapKey = (): string => {
    if (tapGroups.length === 0) return '';
    const tapSources = chosen
      .filter((s) => s.taps !== undefined)
      .map((s) => `${usableSources.indexOf(s)}`)
      .join(',');
    const used = new Map<string, number>();
    for (const source of chosen) {
      const group = tapKind.get(source.cardId);
      if (group === undefined) continue;
      const kind = `${group}${spendsOwnTap(source) ? 't' : ''}`;
      used.set(kind, (used.get(kind) ?? 0) + 1);
    }
    return `|t${tapSources}|${[...used]
      .map(([kind, count]) => `${kind}:${count}`)
      .sort()
      .join(',')}`;
  };

  // A source that repeats by tapping other permanents (Heritage Druid) shares them with every other
  // such source and with their own {T}, which the bounds by group below cannot see: 18 Elves would
  // count for far more than 18 mana, and the search would try every split to pay {20}.
  const hasTapCost = (s: ManaSource): boolean => s.costs.some((c) => c.kind === 'tap');
  const repeatsByTapping = usableSources.map((s) => s.taps !== undefined && !hasTapCost(s));
  const shared = new Set(
    usableSources.flatMap((s, i) => (repeatsByTapping[i] ? s.taps!.flat() : [])),
  );
  /**
   * The most mana (of `symbol`, if given) the sources from `srcIdx` on can still make, when each
   * permanent a repeating source can tap is spent once: on its own {T}, or as one of the `taps` of
   * the source that makes the most for each permanent it taps.
   */
  const mostFromSharedTaps = (srcIdx: number, symbol?: Color | 'C'): number => {
    const unitsOf = (s: ManaSource): number =>
      symbol === undefined ? s.units.length : s.units.filter((u) => u.includes(symbol)).length;
    const worth = new Map<string, number>([...shared].map((id) => [id, 0]));
    const groups = new Map<number, number>();
    for (let i = srcIdx; i < usableSources.length; i++) {
      const s = usableSources[i]!;
      const units = unitsOf(s);
      if (repeatsByTapping[i]) {
        for (const id of new Set(s.taps!.flat()))
          worth.set(id, Math.max(worth.get(id)!, units / s.taps!.length));
      } else if (shared.has(s.cardId) && hasTapCost(s)) {
        worth.set(s.cardId, Math.max(worth.get(s.cardId)!, units));
      } else {
        groups.set(groupOf[i]!, Math.max(groups.get(groupOf[i]!) ?? 0, units));
      }
    }
    // What the chosen sources have spent: their own permanents, and for tap costs whichever
    // candidates are worth least.
    let spent = 0;
    for (const s of chosen) {
      if (hasTapCost(s)) worth.delete(s.cardId);
      if (s.taps?.every((group) => group.every((id) => shared.has(id)))) spent += s.taps.length;
    }
    const left = [...worth.values()].sort((x, y) => x - y).slice(spent);
    // Thirds do not add up exactly (Heritage Druid makes one mana for each Elf, as 3 / 3).
    return [...left, ...groups.values()].reduce((sum, units) => sum + units, 1e-6);
  };
  // The next activation of the ability listed just before it, alike in everything but its number.
  // "{B}, Pay 1 life: Add one mana of any color" is listed once for each life point, and trying
  // every set of 28 of them against an unpayable commander took five seconds (random deck 5204).
  const repeatsPrevious = usableSources.map((s, i) => {
    const before = usableSources[i - 1];
    if (before === undefined || (s.activation ?? 0) === 0) return false;
    if (before.cardId !== s.cardId || before.activation !== s.activation! - 1) return false;
    return JSON.stringify({ ...before, activation: s.activation }) === JSON.stringify(s);
  });
  const failed = new Set<string>();
  const convokePaymentKey = (): string =>
    executionCost.spendAsAnyColor === true
      ? '|convoke:' +
        ['C', ...ALL_COLORS]
          .map(
            (symbol) =>
              produced.filter(
                (entry) =>
                  entry.symbol === symbol &&
                  chosen.some(
                    (source) =>
                      source.convoke === true &&
                      source.cardId === entry.cardId &&
                      source.activation === entry.activation,
                  ),
              ).length,
          )
          .join(',')
      : '';
  const stateKey = (srcIdx: number, need2: ParsedManaCost): string =>
    `${srcIdx}|${needKey(need2)}|${typeof fixing === 'number' ? costlyChosen() : ''}|${chosen
      .filter((s) => hasSacrifices || s.resources !== undefined || sharedIds.has(s.cardId))
      .map((s) => `${usableSources.indexOf(s)}`)
      .join(',')}${tapKey()}${convokePaymentKey()}`;

  // When activating the sources needs no particular order and no other permanents, a plan that
  // covers every pip always works, so needing less is never worse. Then one unit of a symbol is
  // best spent on that symbol's own pip, next on a generic pip, and floats only when it can pay
  // for neither: once the better use has failed, the worse ones are not tried. Only failures are
  // skipped, so the first plan found is unchanged. Without this, a source making twenty mana
  // tried every way to split them between colored pips, generic pips and floating.
  const orderFree =
    !hasHybrid &&
    executionCost.spendAsAnyColor !== true &&
    usableSources.every(
      (s) =>
        s.manaCost === undefined &&
        s.sacrifices === undefined &&
        s.taps === undefined &&
        s.convoke !== true,
    );

  const costlyChosen = (): number => chosen.filter((s) => s.manaCost !== undefined).length;
  /** Is a source that breaks even worth using: does the need it leaves have a use for it? */
  const tradesPips = (before: ParsedManaCost, after: ParsedManaCost): boolean => {
    if (fixing === undefined) return false;
    if (fixing === 'generic') return after.generic > before.generic;
    // Turning generic need into a particular mana never helps, so some particular pip must go.
    return (
      ALL_COLORS.some((color) => after.colored[color] < before.colored[color]) ||
      after.colorless < before.colorless ||
      (after.hybrid ?? []).length < (before.hybrid ?? []).length
    );
  };

  const solve = (srcIdx: number, need2: ParsedManaCost): boolean => {
    if (totalPips(need2) === 0) {
      // Relaxed-color arithmetic is only an optimistic search bound. Validate the
      // original pips against actual mana and strictly color-matched convokers.
      if (
        executionCost.spendAsAnyColor === true &&
        selectEntriesToSpend(
          [
            ...usableEntries,
            ...produced.map((entry) => ({
              symbol: entry.symbol,
              ...(chosen.some(
                (source) =>
                  source.convoke === true &&
                  source.cardId === entry.cardId &&
                  source.activation === entry.activation,
              )
                ? { convoked: true as const }
                : {}),
            })),
          ],
          executionCost,
        ) === null
      )
        return false;
      orderedPlan = orderForActivation(executionCost, usableEntries, {
        tapSources: [...chosen],
        tapCardIds: chosen.map((s) => s.cardId),
        fromPool,
        produced: [...produced],
      });
      return orderedPlan !== null;
    }
    if (srcIdx >= usableSources.length) return false;
    const key = stateKey(srcIdx, need2);
    if (failed.has(key)) return false;
    if (solveAt(srcIdx, need2)) return true;
    failed.add(key);
    return false;
  };
  const solveAt = (srcIdx: number, need2: ParsedManaCost): boolean => {
    for (const color of ALL_COLORS) {
      if (need2.colored[color] > suffix[srcIdx]![color]) return false;
    }
    if (need2.colorless > suffix[srcIdx]!.C) return false;
    // Prune: remaining sources cannot produce enough units.
    // Each (cardId, activation) group counts once, at its largest remaining entry, and not at all
    // once one of its entries is tapped.
    const tappedGroups = new Set(chosen.map((s) => groupIds.get(groupKey(s))));
    const groupMax = new Map<number, number>();
    let unitsLeft = 0;
    for (let i = srcIdx; i < usableSources.length; i++) {
      const group = groupOf[i]!;
      if (tappedGroups.has(group)) continue;
      const units = (usableSources[i] as ManaSource).units.length;
      const before = groupMax.get(group) ?? 0;
      if (units > before) {
        groupMax.set(group, units);
        unitsLeft += units - before;
      }
    }
    if (unitsLeft < totalPips(need2)) return false;
    if (shared.size > 0) {
      if (mostFromSharedTaps(srcIdx) < totalPips(need2)) return false;
      for (const symbol of ['C', ...ALL_COLORS] as const) {
        const pips = symbol === 'C' ? need2.colorless : need2.colored[symbol];
        if (pips > 0 && mostFromSharedTaps(srcIdx, symbol) < pips) return false;
      }
    }

    const src = usableSources[srcIdx] as ManaSource;
    // Activations of one repeating ability are the same, so the second is tried only after the first.
    if (repeatsPrevious[srcIdx] && !chosen.includes(usableSources[srcIdx - 1]!))
      return solve(srcIdx + 1, need2);
    if (typeof fixing === 'number' && src.manaCost !== undefined && costlyChosen() >= fixing)
      return solve(srcIdx + 1, need2);
    // Alternatives of one permanent share a cardId; it can only be tapped once.
    if (chosen.some((s) => s.cardId === src.cardId && s.activation === src.activation))
      return solve(srcIdx + 1, need2);

    // Option A: tap this source. Assign each unit to a pip (or let it float). A tapped
    // source produces ALL its units, so each unit adds a symbol to `produced`.
    //
    // `forced`, once set, is the symbol every remaining unit of a LINKED source must also
    // produce (Ilysian Caryatid's "two mana of any ONE color") — set from whatever the first
    // unit chose, and never cleared for the rest of this source's units.
    const assignUnits = (
      unitIdx: number,
      needNow: ParsedManaCost,
      forced?: Color | 'C',
    ): boolean => {
      if (unitIdx >= src.units.length) {
        // Its own activation cost is owed only now: mana it makes can't have paid for making it.
        // Counting that as a payment gave plans no order could run, and a failed one hid the real
        // payment behind the same remembered state.
        const owed = src.manaCost === undefined ? needNow : addCosts(needNow, src.manaCost);
        const gained = totalPips(need2) - totalPips(owed);
        // Cabal Coffers may owe {2} for the one {B} that is needed, and the rest of its mana floats.
        // The number of activations is limited then, so that ends too.
        if (gained < 0 && typeof fixing !== 'number') return false;
        if (gained <= 0 && !tradesPips(need2, owed)) return false;
        return solve(srcIdx + 1, owed);
      }
      const unit = src.units[unitIdx] as ManaUnit;
      const candidates = forced === undefined ? unit : unit.filter((s) => s === forced);
      const attempt = (sym: Color | 'C', next: ParsedManaCost): boolean => {
        produced.push({
          cardId: src.cardId,
          symbol: sym,
          ...(src.activation !== undefined ? { activation: src.activation } : {}),
        });
        if (assignUnits(unitIdx + 1, next, src.linked === true ? sym : forced)) return true;
        produced.pop();
        return false;
      };
      let floatWorse = false;
      for (const sym of candidates) {
        // Cover a colored pip / a hybrid pip / a {C} pip / a generic pip with this symbol.
        if (sym !== 'C' && needNow.colored[sym] > 0) {
          const next = { ...needNow, colored: { ...needNow.colored } };
          next.colored[sym] -= 1;
          if (attempt(sym, next)) return true;
          if (orderFree) {
            floatWorse ||= src.linked !== true || sym === candidates[0];
            continue;
          }
        }
        if (sym !== 'C' && needNow.hybrid && needNow.hybrid.length > 0) {
          const hIdx = needNow.hybrid.findIndex((h) => h.includes(sym as Color));
          if (hIdx !== -1) {
            const nextHybrid = [...needNow.hybrid];
            nextHybrid.splice(hIdx, 1);
            const next = { ...needNow, colored: { ...needNow.colored }, hybrid: nextHybrid };
            if (attempt(sym, next)) return true;
          }
        }
        if (sym === 'C' && src.convoke !== true && needNow.colorless > 0) {
          const next = { ...needNow, colored: { ...needNow.colored } };
          next.colorless -= 1;
          if (attempt('C', next)) return true;
          if (orderFree) {
            floatWorse ||= src.linked !== true || sym === candidates[0];
            continue;
          }
        }
        if (needNow.generic > 0) {
          const next = { ...needNow, colored: { ...needNow.colored } };
          next.generic -= 1;
          if (attempt(sym, next)) return true;
          if (orderFree) floatWorse ||= src.linked !== true || sym === candidates[0];
        }
      }
      if (floatWorse) return false;
      // Let this unit float (produce surplus): it still yields mana — record its first
      // (candidate, so a linked unit floats the forced color) symbol so `produced` matches
      // what tapping actually adds to the pool.
      return src.convoke === true
        ? false
        : attempt((candidates[0] ?? unit[0]) as Color | 'C', needNow);
    };

    chosen.push(src);
    const used = new Map<string, number>();
    const lifePayments: number[] = [];
    let resourcesAvailable = true;
    for (const source of chosen) {
      for (const resource of source.resources ?? []) {
        const amount = (used.get(resource.key) ?? 0) + resource.amount;
        used.set(resource.key, amount);
        if (resource.key === 'life') lifePayments.push(resource.amount);
        if (amount > resource.available) resourcesAvailable = false;
      }
    }
    if (!covers(lifePayments)) resourcesAvailable = false;
    if (!resourcesAvailable) {
      chosen.pop();
      return solve(srcIdx + 1, need2);
    }
    // A source that costs mana to activate adds its own cost to what still has to be found:
    // the payment as a whole must cover `cost` PLUS every activation cost it pays along the
    // way. `assignUnits`'s terminal test compares the two totals, so
    // a source that does not net-reduce the need is pruned. Under `fixing`, one that breaks
    // even, or under a limit on activations even owes more, stays if it is a useful trade
    // (`tradesPips`).
    if (assignUnits(0, need2)) return true;
    chosen.pop();

    // Option B: skip this source.
    return solve(srcIdx + 1, need2);
  };

  if (!solve(0, need)) return null;
  return orderedPlan;
}

/**
 * A cost's pips as a string, for remembering solver states. Hybrid pips keep their order, because
 * the solver tries them in order.
 */
function needKey(need: ParsedManaCost): string {
  const colored = ALL_COLORS.map((c) => need.colored[c]).join(',');
  const hybrid = (need.hybrid ?? []).map((h) => h.join('')).join('/');
  return `${need.generic};${colored};${need.colorless};${hybrid}`;
}

/**
 * Exact plan when every unit is single-choice (all Phase 2 sources). Greedy with credit
 * tracking: tapping a source credits ALL its production; surplus from covering one pip
 * counts toward the others and toward generic. Exact for sources whose units are all the
 * same symbol (basics, {C}{C} rocks — the only kind the Phase 2 interpreter emits).
 */
function planSingleChoice(
  need: ParsedManaCost,
  sources: readonly ManaSource[],
  fromPool: ManaPool,
): PaymentPlan | null {
  interface Prod {
    source: ManaSource;
    counts: Record<Color | 'C', number>;
    total: number;
  }
  const prods: Prod[] = sources.map((source) => {
    const counts: Record<Color | 'C', number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
    for (const unit of source.units) counts[unit[0] as Color | 'C'] += 1;
    return { source, counts, total: source.units.length };
  });

  const tapped = new Set<Prod>();
  const credit: Record<Color | 'C', number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const tap = (p: Prod): void => {
    tapped.add(p);
    for (const sym of ['W', 'U', 'B', 'R', 'G', 'C'] as const) credit[sym] += p.counts[sym];
  };

  // Colored pips, then {C} pips: consume credit, tapping more sources as needed —
  // smallest producers of the needed symbol first, to keep flexible sources free.
  const cover = (sym: Color | 'C', pips: number): boolean => {
    let left = pips;
    const consume = (): void => {
      const take = Math.min(left, credit[sym]);
      credit[sym] -= take;
      left -= take;
    };
    consume();
    while (left > 0) {
      const pick = prods
        .filter((p) => !tapped.has(p) && p.counts[sym] > 0)
        .sort((a, b) => a.total - b.total)[0];
      if (pick === undefined) return false;
      tap(pick);
      consume();
    }
    return true;
  };
  for (const c of ALL_COLORS) {
    if (!cover(c, need.colored[c])) return null;
  }
  if (!cover('C', need.colorless)) return null;

  // Generic: leftover credit of any symbol first, then untapped sources in battlefield
  // order (deterministic).
  let genericLeft = need.generic;
  for (const sym of ['C', 'W', 'U', 'B', 'R', 'G'] as const) {
    const take = Math.min(genericLeft, credit[sym]);
    credit[sym] -= take;
    genericLeft -= take;
  }
  for (const p of prods) {
    if (genericLeft <= 0) break;
    if (tapped.has(p)) continue;
    tap(p);
    genericLeft -= Math.min(genericLeft, p.total);
  }
  if (genericLeft > 0) return null;

  // Preserve the caller-supplied (battlefield) order for determinism. A tapped source
  // produces all its units; `produced` lists every one, attributed to the source that made it.
  const tappedProds = prods.filter((p) => tapped.has(p));
  const produced: ProducedMana[] = [];
  for (const p of tappedProds) {
    for (const unit of p.source.units) {
      produced.push({ cardId: p.source.cardId, symbol: unit[0] as Color | 'C' });
    }
  }
  const tapCardIds = tappedProds.map((p) => p.source.cardId);
  return { tapCardIds, tapSources: tappedProds.map((p) => p.source), fromPool, produced };
}

/** True iff `cost` is payable from the floating pool + `sources`, for this payment's purpose. */
export function canPay(
  cost: ParsedManaCost,
  poolEntries: readonly ManaEntry[],
  sources: readonly ManaSource[],
  allows: ManaAllowance = ALLOW_NOTHING,
  life: LifeBudget | number = 0,
): boolean {
  return planPayment(cost, poolEntries, sources, allows, life) !== null;
}

/** The colors of a mana cost's symbols (CR 105.2, 202.2): a split half's or door's own colors. */
export function colorsOfManaCost(cost: ParsedManaCost | null): Color[] {
  if (cost === null) return [];
  const present = new Set<Color>();
  for (const color of ['W', 'U', 'B', 'R', 'G'] as const)
    if (cost.colored[color] > 0) present.add(color);
  for (const pair of cost.hybrid ?? []) for (const color of pair) present.add(color);
  for (const color of cost.phyrexian ?? []) present.add(color);
  return (['W', 'U', 'B', 'R', 'G'] as const).filter((color) => present.has(color));
}

/** Two mana costs added together: a split card's combined cost (CR 709.4b). */
export function combinedManaCost(a: ParsedManaCost, b: ParsedManaCost): ParsedManaCost {
  const colored = { ...a.colored };
  for (const color of ['W', 'U', 'B', 'R', 'G'] as const) colored[color] += b.colored[color];
  const x = (a.x ?? 0) + (b.x ?? 0);
  const hybrid = [...(a.hybrid ?? []), ...(b.hybrid ?? [])];
  const phyrexian = [...(a.phyrexian ?? []), ...(b.phyrexian ?? [])];
  return {
    generic: a.generic + b.generic,
    colored,
    colorless: a.colorless + b.colorless,
    ...(x > 0 ? { x } : {}),
    ...(hybrid.length > 0 ? { hybrid } : {}),
    ...(phyrexian.length > 0 ? { phyrexian } : {}),
    ...((a.snow ?? 0) + (b.snow ?? 0) > 0 ? { snow: (a.snow ?? 0) + (b.snow ?? 0) } : {}),
  };
}

/**
 * "Mana of any type can be spent to cast that spell" (Gonti, Lord of Luxury): every colored,
 * colorless and hybrid pip may be paid by any mana, which is exactly a generic pip. Phyrexian pips
 * keep their life alternative. Restrictions on the mana and the record of what was spent are
 * unchanged, since the same mana entries pay.
 */
export function anyTypeCost(cost: ParsedManaCost): ParsedManaCost {
  const colored = ALL_COLORS.reduce((sum, color) => sum + cost.colored[color], 0);
  const { hybrid: _hybrid, ...rest } = cost;
  return {
    ...rest,
    generic: cost.generic + colored + cost.colorless + (cost.hybrid?.length ?? 0),
    colorless: 0,
    colored: { W: 0, U: 0, B: 0, R: 0, G: 0 },
  };
}
