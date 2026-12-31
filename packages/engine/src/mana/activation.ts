import type { OracleId } from '@mtg/shared';
import type { AbilityCost } from '../cards/definition';
import { computeCharacteristics, matchesSelector } from '../effects/continuous';
import {
  allowanceFor,
  costSource,
  crewPower,
  manaSourcesFor,
  paymentAidOf,
  paymentAidSources,
  sacrificeCandidateAllowed,
  selfMayTap,
  lifeBudget,
  activationPurpose,
} from '../state/queries';
import type { EnginePermanent, EnginePlayerState, GameContext } from '../state/types';
import { planPayment, type ManaSource, type ParsedManaCost } from './cost';

/**
 * The mana sources a payment may use when `reserved` permanents are spoken for by another part
 * of the same cost (Ashnod's Altar paying for Canoptek Wraith's "{3} and sacrifice it" may not
 * sacrifice the Wraith). A reserved permanent leaves every source's sacrifice candidates, a
 * source left with no candidate for one of its sacrifices is dropped, and a source that would
 * sacrifice a reserved permanent itself is dropped. The planner then keeps the sacrifices
 * distinct (`sacrificesArePayable`).
 */
export function withoutReserved(
  ctx: GameContext,
  sources: readonly ManaSource[],
  reserved: ReadonlySet<string>,
): ManaSource[] {
  if (reserved.size === 0) return [...sources];
  const reservedCards = new Set(
    ctx.state.battlefield.filter((p) => reserved.has(p.id)).map((p) => p.cardId),
  );
  return sources.flatMap((source) => {
    if (
      reservedCards.has(source.cardId) &&
      source.costs.some((cost) => cost.kind === 'sacrificeSelf')
    ) {
      return [];
    }
    if (source.sacrifices === undefined) return [source];
    const sacrifices = source.sacrifices.map((group) =>
      group.filter((id) => !reservedCards.has(id)),
    );
    return sacrifices.some((group) => group.length === 0) ? [] : [{ ...source, sacrifices }];
  });
}

interface ActivationPlan {
  /** Mana sources the payment may use once the tap and sacrifice costs are assigned. */
  sources: ReturnType<typeof manaSourcesFor>;
  /** What the ability's own costs keep away from the mana payment. */
  reservation: ActivationReservation;
}

export interface ActivationReservation {
  /** Object ids no mana ability may sacrifice: this cost taps them or takes them away itself. */
  objectIds: ReadonlySet<string>;
  /** Card ids this cost still has to tap; no mana ability may tap them either. */
  tappedCardIds: readonly string[];
}

/**
 * Find one assignment of an activated ability's tap and sacrifice costs to distinct permanents
 * that still leaves `mana` payable. A mana source that sacrifices something (Illuminor Szeras,
 * Ashnod's Altar) must not take a permanent the ability's own sacrifice needs, so the sacrifices
 * are reserved before the mana solver runs, exactly as the payment will reserve them.
 */
function planActivation(
  ctx: GameContext,
  player: EnginePlayerState,
  source: EnginePermanent,
  costs: readonly AbilityCost[],
  mana: ParsedManaCost,
  x: number,
  unavailable: readonly string[],
  tappedAlready: ReadonlySet<string>,
): ActivationPlan | null {
  // A cost that takes cards from the hand (Pack Rat's discard) is paid before the mana here, so a
  // hand mana source (Simian Spirit Guide) could be that card or leave too few to pay it. Fail
  // closed: such an activation is priced and paid from the board alone.
  const takesFromHand = costs.some(
    (c) =>
      c.kind === 'discardCard' ||
      c.kind === 'discardHand' ||
      c.kind === 'exileCardFromHand' ||
      c.kind === 'handCardToLibraryTop',
  );
  const sources = [
    ...manaSourcesFor(ctx, player.id),
    ...paymentAidSources(ctx, player.id, paymentAidOf(costs)),
  ].filter((s) => !takesFromHand || s.fromHand !== true);
  const excluded = new Set(unavailable);
  if (costs.some((c) => c.kind === 'tap' || c.kind === 'sacrificeSelf' || c.kind === 'exileSelf'))
    excluded.add(source.cardId);
  const taps = costs.filter((c) =>
    ['tapOther', 'tapOthers', 'tapXOthers', 'tapCreaturesTotalPower'].includes(c.kind),
  );
  // A permanent returned to hand or exiled as a cost is kept away from the mana payment exactly as a
  // sacrificed one is: both are chosen after the mana is made, and each leaves the battlefield.
  const sacrifices = costs.filter(
    (
      c,
    ): c is Extract<
      AbilityCost,
      { kind: 'sacrificeOther' | 'returnPermanentToHand' | 'exilePermanent' }
    > =>
      c.kind === 'sacrificeOther' ||
      c.kind === 'returnPermanentToHand' ||
      c.kind === 'exilePermanent',
  );
  const tapCandidates = ctx.state.battlefield.filter(
    (p) => p.controllerId === player.id && !p.tapped,
  );
  const allows = allowanceFor(ctx, player.id, {
    ...activationPurpose(source.oracleId, costs),
    // The X of these costs may already be announced.
    ...(x > 0 ? { xInCost: true as const } : {}),
  });
  const scope = costSource(source);
  // "{1}, Sacrifice this creature" (Nettle Guard): it leaves for this cost, so no other part of it
  // may take it. Phyrexian Altar did, and the one card reached the graveyard twice.
  const reserved = new Set<string>(
    costs.some((c) => c.kind === 'sacrificeSelf' || c.kind === 'exileSelf') ? [source.id] : [],
  );
  // "{1}, {T}": mana abilities come before any cost is paid (CR 601.2g), so a source sacrificed for
  // mana is gone when it has to tap. Its own cost may still sacrifice it once it is tapped.
  const tapsSource = costs.some((c) => c.kind === 'tap');
  // The same goes for a permanent another part of the cost taps (The Shire beside Phyrexian Altar).
  const plannedTaps: EnginePermanent[] = [];

  function leaf(): ActivationPlan | null {
    // A mana source's own tap cost (Springleaf Drum) may not tap a permanent the ability's tap
    // costs already take.
    const objectIds = new Set([
      ...reserved,
      ...tappedAlready,
      ...plannedTaps.map((p) => p.id),
      ...(tapsSource ? [source.id] : []),
    ]);
    const usable = withoutReserved(
      ctx,
      sources.flatMap((s) => {
        if (excluded.has(s.cardId)) return [];
        if (s.taps === undefined) return [s];
        const taps = s.taps.map((group) => group.filter((id) => !excluded.has(id)));
        return taps.some((group) => group.length === 0) ? [] : [{ ...s, taps }];
      }),
      objectIds,
    );
    return planPayment(mana, player.manaEntries, usable, allows, lifeBudget(ctx, player)) === null
      ? null
      : {
          sources: usable,
          reservation: { objectIds, tappedCardIds: plannedTaps.map((p) => p.cardId) },
        };
  }

  // Sacrifices come after taps. A permanent tapped for one part of this cost may still be
  // sacrificed for another, just not for its mana, so `reserved` leaves the planned taps out;
  // each sacrifice takes a distinct permanent.
  function visitSacrifice(index: number): ActivationPlan | null {
    const cost = sacrifices[index];
    if (cost === undefined) return leaf();
    const options = ctx.state.battlefield.filter(
      (p) =>
        p.controllerId === player.id &&
        !reserved.has(p.id) &&
        (cost.kind !== 'sacrificeOther' || sacrificeCandidateAllowed(ctx, cost, source, p)) &&
        matchesSelector(ctx, p, cost.selector, scope),
    );
    function choose(start: number, remaining: number): ActivationPlan | null {
      if (remaining <= 0) return visitSacrifice(index + 1);
      for (let i = start; i < options.length; i++) {
        const p = options[i]!;
        reserved.add(p.id);
        const result = choose(i + 1, remaining - 1);
        reserved.delete(p.id);
        if (result !== null) return result;
      }
      return null;
    }
    return choose(0, cost.kind === 'sacrificeOther' ? (cost.count ?? 1) : 1);
  }

  function visitTap(index: number): ActivationPlan | null {
    const cost = taps[index];
    if (cost === undefined) return visitSacrifice(0);
    const crew = cost.kind === 'tapCreaturesTotalPower';
    const required =
      cost.kind === 'tapOthers'
        ? cost.count
        : cost.kind === 'tapXOthers'
          ? x
          : crew
            ? cost.minPower
            : 1;
    const options = tapCandidates.filter(
      (p) =>
        !excluded.has(p.cardId) &&
        (p.id !== source.id || selfMayTap(cost, costs)) &&
        (crew
          ? computeCharacteristics(ctx, p).types.includes('Creature')
          : 'selector' in cost && matchesSelector(ctx, p, cost.selector, scope)),
    );
    function choose(start: number, remaining: number): ActivationPlan | null {
      if (remaining <= 0) return visitTap(index + 1);
      for (let i = start; i < options.length; i++) {
        const p = options[i]!;
        const value = crew ? Math.max(0, crewPower(ctx, p)) : 1;
        if (value === 0) continue;
        excluded.add(p.cardId);
        plannedTaps.push(p);
        const result = choose(i + 1, remaining - value);
        plannedTaps.pop();
        excluded.delete(p.cardId);
        if (result !== null) return result;
      }
      return null;
    }
    return choose(0, required);
  }
  return visitTap(0);
}

/**
 * Reserve distinct permanents for tap costs before asking the mana solver to spend them.
 * `unavailable` card ids may not be tapped, for the cost or for mana; `tappedAlready` object ids
 * were tapped for this same cost, so no mana ability may sacrifice them.
 */
export function activationManaSources(
  ctx: GameContext,
  player: EnginePlayerState,
  source: EnginePermanent,
  costs: readonly AbilityCost[],
  mana: ParsedManaCost,
  x = 0,
  unavailable: readonly string[] = [],
  tappedAlready: ReadonlySet<string> = new Set(),
): ReturnType<typeof manaSourcesFor> | null {
  return (
    planActivation(ctx, player, source, costs, mana, x, unavailable, tappedAlready)?.sources ?? null
  );
}

/**
 * The permanents to keep away from the mana payment so the ability's own tap and sacrifice costs
 * can still be paid after it: the reservation `activationManaSources` priced the activation with.
 */
export function activationReservation(
  ctx: GameContext,
  player: EnginePlayerState,
  source: EnginePermanent,
  costs: readonly AbilityCost[],
  mana: ParsedManaCost,
  x = 0,
): ActivationReservation | null {
  return planActivation(ctx, player, source, costs, mana, x, [], new Set())?.reservation ?? null;
}

/**
 * What a hand card's ability may return to hand as its cost (Urban Retreat's tapped creature): each
 * choice leaves the mana payable without a mana ability sacrificing it first. Null with no such cost.
 */
export function handReturnChoices(
  ctx: GameContext,
  player: EnginePlayerState,
  card: { cardId: string; oracleId: OracleId },
  costs: readonly AbilityCost[],
  mana: ParsedManaCost,
): EnginePermanent[] | null {
  const cost = costs.find((entry) => entry.kind === 'returnPermanentToHand');
  if (cost === undefined) return null;
  const source = { cardId: card.cardId, controllerId: player.id };
  const allows = allowanceFor(ctx, player.id, activationPurpose(card.oracleId, costs));
  return ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === player.id &&
      matchesSelector(ctx, perm, cost.selector, source) &&
      planPayment(
        mana,
        player.manaEntries,
        withoutReserved(ctx, manaSourcesFor(ctx, player.id), new Set([perm.id])),
        allows,
        lifeBudget(ctx, player),
      ) !== null,
  );
}
