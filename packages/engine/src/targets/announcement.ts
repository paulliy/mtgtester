import type { ObjectId, PlayerId } from '@mtg/shared';
import type { Ability } from '../cards/ability';
import { controlledLimit } from '../effects/loose-ends';
import { evaluateValueIn } from '../effects/values';
import type { GameContext } from '../state/types';
import type { TargetContext } from './context';
import { countBounds, isCountSlot } from './count-bounds';
import { dividedOver } from './division';
import { controllersOf, targetCandidates, withinGroupLimits } from './legality';

export type CountedTargetChoices = Readonly<Record<number, readonly ObjectId[]>>;

const livingOpponents = (ctx: GameContext, playerId: PlayerId): number =>
  ctx.state.turnOrder.filter((id) => id !== playerId).length;

/**
 * Prove the still-required count minima and a whole payment completion together. Each count
 * slot is one targeting occurrence: duplicates are forbidden inside it, not across clauses.
 */
export function countTargetsCanComplete(
  ctx: GameContext,
  ability: Ability,
  context: TargetContext & { x?: number },
  prefix: CountedTargetChoices = {},
  activeSlots?: readonly number[],
  payable: (chosen: CountedTargetChoices) => boolean = () => true,
  lockedSlots: readonly number[] = [],
): boolean {
  const slots = ability.targets.flatMap((spec, slot) =>
    !isCountSlot(spec) || (activeSlots !== undefined && !activeSlots.includes(slot))
      ? []
      : [{ spec, slot }],
  );
  const choices: Record<number, readonly ObjectId[]> = {};
  function search(index: number): boolean {
    const entry = slots[index];
    if (entry === undefined) return payable(choices);
    const { spec, slot } = entry;
    const candidates = targetCandidates(ctx, spec, { ...context, phase: 'announcement' });
    const counted = countBounds(spec, context.x ?? 0, () => controllersOf(ctx, candidates));
    // "For each opponent, … target permanent that player controls" (Blatant Thievery) requires a
    // target from every one of them, or the spell can't be cast (CR 601.2c).
    const bounds =
      spec.oneFromEach === true
        ? { ...counted, min: livingOpponents(ctx, context.controllerId) }
        : counted;
    const picked = [...(prefix[slot] ?? [])];
    const division = dividedOver(ability, slot);
    const maximum = Math.min(
      bounds.max,
      controlledLimit(ctx, spec, context.chosenTargets, context.controllerId),
      division !== undefined
        ? evaluateValueIn(ctx, division.total, {
            controllerId: context.controllerId,
            ...(context.sourceCardId === undefined ? {} : { sourceCardId: context.sourceCardId }),
            x: context.x ?? 0,
          })
        : Infinity,
    );
    if (
      picked.length > maximum ||
      new Set(picked).size !== picked.length ||
      picked.some((id) => !candidates.includes(id))
    )
      return false;
    if (
      (spec.totalManaValueAtMost !== undefined ||
        spec.shareCreatureType === true ||
        spec.totalPowerAtMost !== undefined ||
        spec.differentNames === true ||
        spec.equalToughness === true ||
        spec.differentManaValues === true ||
        spec.sharePermanentType === true ||
        spec.differentOwners === true ||
        spec.sameOwner === true ||
        spec.differentControllers === true) &&
      picked.some(
        (id, offset) => !withinGroupLimits(ctx, spec, picked.slice(0, offset), [id]).includes(id),
      )
    )
      return false;
    function add(next: number): boolean {
      if (picked.length >= bounds.min) {
        choices[slot] = [...picked];
        const result = search(index + 1);
        delete choices[slot];
        if (result) return true;
      }
      if (lockedSlots.includes(slot)) return false;
      if (picked.length >= maximum) return false;
      for (let i = next; i < candidates.length; i++) {
        // Too few candidates left to reach the minimum (X targets with X past the board).
        if (picked.length + candidates.length - i < bounds.min) return false;
        const id = candidates[i]!;
        if (picked.includes(id) || !withinGroupLimits(ctx, spec, picked, [id]).includes(id))
          continue;
        picked.push(id);
        if (add(i + 1)) return true;
        picked.pop();
      }
      return false;
    }
    return add(0);
  }
  return search(0);
}

export interface TargetMenu {
  slot: number;
  options: ObjectId[];
}

/** A menu's Cartesian target responses must all admit a full targeting/payment completion. */
export function legalTargetMenus(
  ctx: GameContext,
  ability: Ability,
  context: TargetContext & { x?: number },
  activeSlots?: readonly number[],
  payable: (ordinary: readonly ObjectId[], counted: CountedTargetChoices) => boolean = () => true,
): TargetMenu[][] {
  const slots = ability.targets.flatMap((spec, slot) =>
    spec.count !== undefined || (activeSlots !== undefined && !activeSlots.includes(slot))
      ? []
      : [{ spec, slot }],
  );
  const valid: ObjectId[][] = [];
  const ordinary: ObjectId[] = [];
  function search(index: number): void {
    const entry = slots[index];
    if (entry === undefined) {
      if (
        countTargetsCanComplete(
          ctx,
          ability,
          { ...context, chosenTargets: ordinary },
          {},
          activeSlots,
          (counted) => payable(ordinary, counted),
        )
      )
        valid.push([...ordinary]);
      return;
    }
    for (const id of targetCandidates(ctx, entry.spec, {
      ...context,
      chosenTargets: ordinary,
      phase: 'announcement',
    })) {
      ordinary[entry.slot] = id;
      search(index + 1);
    }
    delete ordinary[entry.slot];
  }
  search(0);
  if (valid.length === 0) return [];
  const menu = slots.map(({ slot }) => ({
    slot,
    options: [...new Set(valid.map((targets) => targets[slot]!))],
  }));
  if (valid.length === menu.reduce((size, slot) => size * slot.options.length, 1)) return [menu];
  // Dependent domains and collective taxes cannot be expressed as independent choices. Each
  // smaller menu fixes one valid assignment; no illegal cross-product is advertised.
  return valid.map((targets) => slots.map(({ slot }) => ({ slot, options: [targets[slot]!] })));
}
