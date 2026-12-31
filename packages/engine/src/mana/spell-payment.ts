import { playerLifeLocked } from '../state/phasing';

import type { Color, ObjectId, OracleId } from '@mtg/shared';
import type { AbilityCost } from '../cards/ability';
import type { GameGen } from '../decisions';
import { chooseCard } from '../effects/choose';
import { selectMatches } from '../cards/selector';
import { candidateOf, computeCharacteristics, matchesSelector } from '../effects/continuous';
import { evaluateValueIn } from '../effects/values';
import {
  allowanceFor,
  blightable,
  cardZoneCandidate,
  convokeSourcesFor,
  manaSourcesFor,
  spellHasConvoke,
  canBeSacrificedAsCost,
  lifeBudget,
  lossFactor,
  opponentsWhoCanGainLife,
} from '../state/queries';
import type { EnginePlayerState, GameContext } from '../state/types';
import { planPayment, planWithColors, planWithMostColors, planWithMostSnow } from './cost';
import type { ManaSource, ParsedManaCost, PaymentPlan } from './cost';
import { needsStatefulManaPayment, planStatefulManaPayment } from './stateful-payment';
import { countWork } from '../work-counters';

/** The colors a spell asks about as it resolves: "if {G}{W} was spent to cast this spell". */
export function paidColorsRead(
  definition: import('../cards/definition').CardDefinition | undefined,
): Color[] {
  return (definition?.spellAbility?.effects ?? []).flatMap((effect) =>
    effect.op === 'ifColorsSpent' ? (effect.colors as Color[]) : [],
  );
}

export interface SpellPaymentRequest {
  /** Already locked total mana cost, including reductions and additional mana costs. */
  mana: ParsedManaCost;
  costs: readonly AbilityCost[];
  sourceCardId: string;
  sourceOracleId: string;
  sourceIsCommander: boolean;
  /** The zone the spell is cast from; absent reads as the hand. */
  sourceZone?: string;
  spellDefinition?: import('../cards/definition').CardDefinition;
  /** The costs are an activated ability's (a graveyard card's), not a spell's. */
  activation?: true;
  /** With `activation`: that ability's cost contains {X} (Nexos). */
  xInCost?: true;
  x?: number;
  targetLifeTax?: number;
  energyAlternativeCost?: number;
  sources?: readonly ManaSource[];
}

export interface SpellPaymentChoice {
  costIndex: number;
  ordinal: number;
  kind:
    | 'tapOther'
    | 'sacrificeOther'
    | 'returnUnblockedAttacker'
    | 'returnPermanentToHand'
    | 'removeAnyCounterFromAmong'
    | 'blight'
    | 'discardCard'
    | 'revealCardFromHand'
    | 'exileCardFromHand'
    | 'exileOtherCardsFromGraveyard';
  objectId: ObjectId;
}

export interface SpellPaymentWitness {
  lockedCosts: AbilityCost[];
  choices: SpellPaymentChoice[];
  manaPlan: PaymentPlan;
  lifePaid: number;
  reservedObjectIds: Set<ObjectId>;
}

interface ChoiceGroup {
  costIndex: number;
  ordinal: number;
  kind: SpellPaymentChoice['kind'];
  candidates: { id: ObjectId; cardId: string }[];
  resource: 'tap' | 'consume' | 'counter' | 'reveal';
}

/**
 * Search one joint witness. Prefix choices narrow the search for later payment menus.
 * Tap resources are distinct from consumed cards: tapping for mana then sacrificing that
 * permanent is legal. A reserved sacrifice cannot be spent by a mana activation itself.
 * Costs unsupported by the spell executor return null rather than pretending to be free.
 */
export function planSpellPayment(
  ctx: GameContext,
  player: EnginePlayerState,
  request: SpellPaymentRequest,
  prefix: readonly SpellPaymentChoice[] = [],
): SpellPaymentWitness | null {
  countWork('spellPaymentSearches');
  const source = { cardId: request.sourceCardId, controllerId: player.id };
  const lockedCosts: AbilityCost[] = request.costs.map((cost) =>
    cost.kind === 'payLifeValue'
      ? {
          kind: 'payLife',
          amount: evaluateValueIn(ctx, cost.amount, {
            controllerId: player.id,
            sourceCardId: request.sourceCardId,
            x: request.x ?? 0,
          }),
        }
      : cost,
  );
  let lifePaid = request.targetLifeTax ?? 0;
  if (!Number.isSafeInteger(lifePaid) || lifePaid < 0) return null;
  // The life total these payments need when they are made one after another: each payment but the
  // last also loses whatever multiplies it (Bloodletter of Aclazotz).
  const lossMultiplier = lossFactor(ctx, player.id, 'loseLife');
  let lifeNeeded = lifePaid;
  let lifeLost = lifePaid * lossMultiplier;
  // {E} paid for the spell itself can't also pay for a mana ability.
  const energyDue = lockedCosts.reduce(
    (due, cost) => due + (cost.kind === 'payEnergy' ? cost.amount : 0),
    request.energyAlternativeCost ?? 0,
  );
  if (player.energy < energyDue) return null;
  const groups: ChoiceGroup[] = [];
  /** Untapped permanents that can be returned only if this payment's mana abilities tap them. */
  const tappedByPayment = new Set<string>();
  for (const [costIndex, cost] of lockedCosts.entries()) {
    if (cost.kind === 'mana') continue;
    if (cost.kind === 'payEnergy') {
      // An activated ability pays {E} through its own source (`payNonManaCosts`).
      if (request.activation === true) return null;
      continue;
    }
    if (cost.kind === 'payLife') {
      if (!Number.isSafeInteger(cost.amount) || cost.amount < 0) return null;
      lifePaid += cost.amount;
      if (cost.amount > 0) lifeNeeded = lifeLost + cost.amount;
      lifeLost += cost.amount * lossMultiplier;
      continue;
    }
    if (cost.kind === 'opponentGainsLife') {
      // An opponent who can't gain life can't be the one (CR 119.7).
      if (request.activation === true || opponentsWhoCanGainLife(ctx, player.id).length === 0)
        return null;
      continue;
    }
    let candidates: ChoiceGroup['candidates'];
    let count = 1;
    let kind: ChoiceGroup['kind'];
    let resource: ChoiceGroup['resource'] = 'consume';
    switch (cost.kind) {
      case 'tapOther':
      case 'sacrificeOther':
        kind = cost.kind;
        resource = cost.kind === 'tapOther' ? 'tap' : 'consume';
        count = cost.kind === 'sacrificeOther' ? (cost.count ?? 1) : 1;
        candidates = ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === player.id &&
            (cost.kind !== 'tapOther' || !permanent.tapped) &&
            (cost.kind !== 'sacrificeOther' || canBeSacrificedAsCost(ctx, permanent)) &&
            matchesSelector(ctx, permanent, cost.selector, source),
        );
        break;
      case 'removeAnyCounterFromAmong':
        // The permanent may also tap for mana or be sacrificed for another part of the cost, but a
        // mana ability can't sacrifice it: those are activated before costs are paid (CR 601.2g-h).
        if (request.activation === true) return null;
        kind = cost.kind;
        resource = 'counter';
        candidates = ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === player.id &&
            Object.values(permanent.counters).some((held) => held > 0) &&
            matchesSelector(ctx, permanent, cost.selector, source),
        );
        break;
      case 'blight':
        // The creature may also tap for mana or be sacrificed for another part of the cost.
        if (request.activation === true) return null;
        if (cost.count === 0) continue;
        kind = cost.kind;
        resource = 'counter';
        candidates = blightable(ctx, player.id);
        break;
      case 'returnUnblockedAttacker':
        kind = cost.kind;
        // Sneak is payable only by the active player during their declare blockers step.
        // The blocker list stays populated when a blocker leaves combat, preserving the distinction
        // between unblocked and "was blocked".
        candidates =
          ctx.state.currentTurnPlayer === player.id && ctx.state.step === 'declareBlockers'
            ? ctx.state.battlefield.filter(
                (permanent) =>
                  permanent.controllerId === player.id &&
                  permanent.attacking !== null &&
                  permanent.blockedByOrdered.length === 0 &&
                  computeCharacteristics(ctx, permanent).types.includes('Creature'),
              )
            : [];
        break;
      case 'returnPermanentToHand':
        // An activated ability pays this through its own source (`payNonManaCosts`).
        if (request.activation === true) return null;
        kind = cost.kind;
        candidates = ctx.state.battlefield.filter((permanent) => {
          if (permanent.controllerId !== player.id) return false;
          if (matchesSelector(ctx, permanent, cost.selector, source)) return true;
          // Mana abilities are activated before costs are paid (CR 601.2g-h), so a creature tapped
          // for this very payment is tapped by the time it's returned.
          if (
            permanent.tapped ||
            !selectMatches(
              {
                ...candidateOf(ctx, permanent, computeCharacteristics(ctx, permanent)),
                tapped: true,
              },
              cost.selector,
              source,
            )
          )
            return false;
          tappedByPayment.add(permanent.cardId);
          return true;
        });
        break;
      case 'discardCard':
      case 'exileCardFromHand':
        kind = cost.kind;
        count = cost.count ?? 1;
        candidates = player.hand.filter(
          (card) =>
            card.cardId !== request.sourceCardId &&
            (cost.selector === undefined ||
              selectMatches(cardZoneCandidate(ctx, card, player.id), cost.selector, source)),
        );
        break;
      case 'revealCardFromHand':
        // Revealing it uses nothing up: the card may also be discarded for another cost.
        if (request.activation === true) return null;
        kind = cost.kind;
        resource = 'reveal';
        candidates = player.hand.filter(
          (card) =>
            card.cardId !== request.sourceCardId &&
            selectMatches(cardZoneCandidate(ctx, card, player.id), cost.selector, source),
        );
        break;
      case 'exileOtherCardsFromGraveyard':
        kind = cost.kind;
        count = cost.count;
        candidates = player.graveyard.filter((card) => card.cardId !== request.sourceCardId);
        break;
      default:
        return null;
    }
    if (!Number.isSafeInteger(count) || count < 0) return null;
    if (candidates.length < count) return null;
    for (let ordinal = 0; ordinal < count; ordinal++)
      groups.push({ costIndex, ordinal, kind, resource, candidates });
  }
  if (lifePaid > 0 && playerLifeLocked(ctx, player.id)) return null;
  const statefulMana = needsStatefulManaPayment(ctx, player, request.mana, lifeNeeded);
  if (!statefulMana && lifeNeeded > 0 && lifeNeeded > player.life) return null;
  // The caller cannot smuggle a nonexistent or duplicate assignment through a prefix.
  if (
    prefix.some(
      (choice, index) =>
        !groups.some(
          (group) =>
            group.costIndex === choice.costIndex &&
            group.ordinal === choice.ordinal &&
            group.kind === choice.kind &&
            group.candidates.some((candidate) => candidate.id === choice.objectId),
        ) ||
        prefix
          .slice(0, index)
          .some(
            (earlier) =>
              earlier.costIndex === choice.costIndex && earlier.ordinal === choice.ordinal,
          ),
    )
  )
    return null;
  const sources = request.sources ?? manaSourcesFor(ctx, player.id);
  const taps = new Set<string>();
  const consumed = new Set<string>();
  const uncountered = new Set<string>();
  const revealed = new Set<string>();
  const choices: SpellPaymentChoice[] = [];
  const allows = allowanceFor(
    ctx,
    player.id,
    request.activation === true
      ? {
          kind: 'activateAbility',
          sourceOracleId: request.sourceOracleId as OracleId,
          ...(request.xInCost === true ? { xInCost: true as const } : {}),
        }
      : {
          kind: 'castSpell',
          oracleId: request.sourceOracleId,
          isCommander: request.sourceIsCommander,
          ...(request.sourceZone === undefined ? {} : { zone: request.sourceZone }),
          ...(request.spellDefinition === undefined
            ? {}
            : { spellDefinition: request.spellDefinition }),
        },
  );
  function search(index: number): SpellPaymentWitness | null {
    const group = groups[index];
    if (group === undefined) {
      const reserved = new Set(
        ctx.state.battlefield
          .filter((p) => consumed.has(p.cardId) || taps.has(p.cardId) || uncountered.has(p.cardId))
          .map((p) => p.cardId),
      );
      const usableFrom = (
        payer: EnginePlayerState,
        currentSources: readonly ManaSource[],
        left: ReadonlySet<string>,
        tappers: ReadonlyMap<string, string>,
      ) =>
        currentSources.flatMap((manaSource): ManaSource[] => {
          if (left.has(manaSource.cardId)) return [];
          if (taps.has(manaSource.cardId) && manaSource.costs.some((cost) => cost.kind === 'tap'))
            return [];
          // A card discarded or exiled from hand for this cost cannot also make its mana.
          if (manaSource.fromHand === true && consumed.has(manaSource.cardId)) return [];
          // A graveyard card exiled for another part of the cost cannot also be delved.
          if (manaSource.delve === true && consumed.has(manaSource.cardId)) return [];
          if (
            reserved.has(manaSource.cardId) &&
            manaSource.costs.some(
              (cost) => cost.kind === 'sacrificeSelf' || cost.kind === 'exileSelf',
            )
          )
            return [];
          const sacrifices = manaSource.sacrifices?.map((candidates) =>
            candidates.filter((cardId) => !reserved.has(cardId)),
          );
          if (sacrifices?.some((candidates) => candidates.length === 0)) return [];
          const resources = manaSource.resources?.map((resource) =>
            resource.key === 'energy'
              ? {
                  ...resource,
                  available: Math.min(resource.available, payer.energy - energyDue),
                }
              : resource,
          );
          const tapCosts = tapsOnly(manaSource, tappers);
          return [
            {
              ...manaSource,
              ...(tapCosts === undefined ? {} : { taps: tapCosts }),
              ...(sacrifices === undefined ? {} : { sacrifices }),
              ...(resources === undefined ? {} : { resources }),
            },
          ];
        });
      const reservedObjectIds = new Set(
        ctx.state.battlefield.filter((p) => reserved.has(p.cardId)).map((p) => p.id),
      );
      const countsSnowMana =
        request.spellDefinition?.spellAbility !== undefined &&
        JSON.stringify(request.spellDefinition.spellAbility).includes('"snowManaSpent"');
      const paidColors = paidColorsRead(request.spellDefinition);
      const countsColors =
        request.spellDefinition !== undefined &&
        JSON.stringify([
          request.spellDefinition.spellAbility,
          request.spellDefinition.entersWithCounters,
        ]).includes('"colorsOfManaSpent"');
      const planWithout = (left: ReadonlySet<string>, tappers: ReadonlyMap<string, string>) =>
        statefulMana
          ? planStatefulManaPayment(
              ctx,
              player,
              request.mana,
              allows,
              (context, payer) =>
                usableFrom(
                  payer,
                  [
                    // The replay planner proves board activations only; a card in hand that makes
                    // mana (Spirit Guide) is not offered to it (fail closed).
                    ...manaSourcesFor(context, payer.id, true, 'payment', false),
                    // Convoke creatures and delve's graveyard cards join the final payment only (they
                    // carry `convoke`), read from the replayed board: a card a mana ability put into
                    // the graveyard during the payment may be delved (CR 601.2g-h).
                    ...(request.spellDefinition !== undefined &&
                    spellHasConvoke(context, payer.id, request.spellDefinition)
                      ? convokeSourcesFor(
                          context,
                          payer.id,
                          request.spellDefinition,
                          request.sourceCardId,
                        )
                      : []),
                  ],
                  left,
                  tappers,
                ),
              reservedObjectIds,
              lifeNeeded,
              energyDue,
            )
          : (paidColors.length > 0
              ? planWithColors(paidColors)
              : countsSnowMana
                ? planWithMostSnow
                : countsColors
                  ? planWithMostColors
                  : planPayment)(
              request.mana,
              player.manaEntries,
              usableFrom(player, sources, left, tappers),
              allows,
              lifeBudget(ctx, player, lifeNeeded),
            );
      const mustTap = groups.flatMap((entry, at) => {
        const chosen = entry.candidates.find((card) => card.id === choices[at]?.objectId);
        return entry.kind === 'returnPermanentToHand' &&
          chosen !== undefined &&
          tappedByPayment.has(chosen.cardId)
          ? [chosen.cardId]
          : [];
      });
      const manaPlan = planTapping(mustTap, sources, planWithout);
      if (manaPlan === null) return null;
      return {
        lockedCosts,
        choices: [...choices],
        manaPlan,
        lifePaid,
        reservedObjectIds,
      };
    }
    const fixed = prefix.find(
      (choice) => choice.costIndex === group.costIndex && choice.ordinal === group.ordinal,
    );
    const used = { tap: taps, consume: consumed, counter: uncountered, reveal: revealed }[
      group.resource
    ];
    for (const candidate of group.candidates) {
      if (used.has(candidate.cardId) || (fixed !== undefined && candidate.id !== fixed.objectId))
        continue;
      used.add(candidate.cardId);
      choices.push({
        costIndex: group.costIndex,
        ordinal: group.ordinal,
        kind: group.kind,
        objectId: candidate.id,
      });
      const witness = search(index + 1);
      choices.pop();
      used.delete(candidate.cardId);
      if (witness !== null) return witness;
    }
    return null;
  }
  return search(0);
}

/** `source`'s tap costs, with the first that can take its creature in `tappers` taking only that. */
function tapsOnly(
  source: ManaSource,
  tappers: ReadonlyMap<string, string>,
): ManaSource['taps'] | undefined {
  const cardId = [...tappers].find(([, tapper]) => tapper === source.cardId)?.[0];
  if (cardId === undefined || source.taps === undefined) return source.taps;
  const at = source.taps.findIndex((group) => group.includes(cardId));
  return source.taps.map((group, index) => (index === at ? [cardId] : group));
}

/**
 * A plan whose mana abilities tap every permanent of `mustTap`: with its own {T} ability, or as
 * another source's cost (Springleaf Drum). Each way to tap them is tried until one pays.
 */
function planTapping(
  mustTap: readonly string[],
  sources: readonly ManaSource[],
  planWithout: (
    left: ReadonlySet<string>,
    tappers: ReadonlyMap<string, string>,
  ) => PaymentPlan | null,
): PaymentPlan | null {
  const assign = (index: number, tappers: ReadonlyMap<string, string>): PaymentPlan | null => {
    const cardId = mustTap[index];
    if (cardId === undefined) return planTappingWith(mustTap, tappers, planWithout);
    const others = sources.filter(
      (source) => source.taps?.some((group) => group.includes(cardId)) === true,
    );
    const itself = assign(index + 1, tappers);
    if (itself !== null) return itself;
    for (const tapper of new Set(others.map((source) => source.cardId))) {
      if (tapper === cardId || [...tappers.values()].includes(tapper)) continue;
      const plan = assign(index + 1, new Map([...tappers, [cardId, tapper]]));
      if (plan !== null) return plan;
    }
    return null;
  };
  return assign(0, new Map());
}

/**
 * The plan for one choice of `tappers`. A plan that pays without tapping one of `mustTap` is
 * retried with its other sources left out, one at a time, for as long as it still pays.
 */
function planTappingWith(
  mustTap: readonly string[],
  tappers: ReadonlyMap<string, string>,
  planWithout: (
    left: ReadonlySet<string>,
    tappers: ReadonlyMap<string, string>,
  ) => PaymentPlan | null,
): PaymentPlan | null {
  const left = new Set<string>();
  const needed = new Set(mustTap.map((cardId) => tappers.get(cardId) ?? cardId));
  let plan = planWithout(left, tappers);
  const tapsAll = (paid: PaymentPlan): boolean =>
    mustTap.every((cardId) => {
      const tapper = tappers.get(cardId);
      return paid.tapSources.some((entry) =>
        tapper === undefined
          ? entry.cardId === cardId &&
            entry.convoke === undefined &&
            entry.costs.some((cost) => cost.kind === 'tap')
          : entry.cardId === tapper &&
            entry.taps?.some((group) => group.length === 1 && group[0] === cardId) === true,
      );
    });
  while (plan !== null && !tapsAll(plan)) {
    const next = plan.tapCardIds.find((cardId) => !needed.has(cardId));
    if (next === undefined) return null;
    const without: PaymentPlan | null = planWithout(new Set([...left, next]), tappers);
    // A source the payment can't do without stays.
    if (without === null) needed.add(next);
    else {
      left.add(next);
      plan = without;
    }
  }
  return plan;
}

/** Select cost assignments while every resource is still present, offering only completions. */
export function* chooseSpellPayment(
  ctx: GameContext,
  player: EnginePlayerState,
  request: SpellPaymentRequest,
): GameGen<SpellPaymentWitness> {
  let witness = planSpellPayment(ctx, player, request);
  if (witness === null) throw new Error('spell total cost is not jointly payable');
  const prefix: SpellPaymentChoice[] = [];
  for (const group of witness.choices) {
    const kind = group.kind;
    const pool =
      kind === 'tapOther' ||
      kind === 'sacrificeOther' ||
      kind === 'returnUnblockedAttacker' ||
      kind === 'returnPermanentToHand' ||
      kind === 'removeAnyCounterFromAmong' ||
      kind === 'blight'
        ? ctx.state.battlefield
        : kind === 'exileOtherCardsFromGraveyard'
          ? player.graveyard
          : player.hand;
    const candidates = pool.filter(
      (card) =>
        planSpellPayment(ctx, player, request, [...prefix, { ...group, objectId: card.id }]) !==
        null,
    );
    // Exactly as many candidates as sacrifices this cost still owes: every one goes, so there is
    // nothing to choose (Dread Return's flashback with exactly three creatures).
    const owed = witness.choices.filter(
      (other) =>
        other.costIndex === group.costIndex &&
        !prefix.some(
          (made) => made.costIndex === other.costIndex && made.ordinal === other.ordinal,
        ),
    ).length;
    if (kind === 'sacrificeOther' && candidates.length === owed && candidates[0] !== undefined) {
      prefix.push({ ...group, objectId: candidates[0].id });
      continue;
    }
    const verb =
      kind === 'tapOther'
        ? 'Tap'
        : kind === 'sacrificeOther'
          ? 'Sacrifice'
          : kind === 'returnUnblockedAttacker' || kind === 'returnPermanentToHand'
            ? 'Return to hand'
            : kind === 'removeAnyCounterFromAmong'
              ? 'Remove a counter from'
              : kind === 'blight'
                ? 'Blight'
                : kind === 'discardCard'
                  ? 'Discard'
                  : kind === 'revealCardFromHand'
                    ? 'Reveal'
                    : 'Exile';
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${player.id}: choose a card to ${verb.toLowerCase()} as ${request.activation === true ? 'an activation' : 'a spell'} cost.`,
      cards: candidates,
      type: kind === 'tapOther' ? 'tapCost' : verb.toLowerCase(),
      verb,
    });
    if (chosen === null) throw new Error('invalid prepared spell cost choice');
    prefix.push({ ...group, objectId: chosen.id });
  }
  witness = planSpellPayment(ctx, player, request, prefix);
  if (witness === null) throw new Error('prepared spell cost became unpayable before payment');
  return witness;
}
