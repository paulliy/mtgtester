/**
 * Activation costs that read X (CR 107.3a, 602.2b): "Sacrifice X Treasures" (Grim Hireling),
 * "Tap X untapped Knights you control" (Aryel) and "Sacrifice an artifact with mana value X"
 * (Scrap Welder). X is announced as the ability is activated, so `costsAtX` turns the printed
 * costs into the ones to pay for one X.
 */

import type { AbilityCost } from './ability';
import { bindAnnouncedX, readsAnnouncedX } from './selector';

/** "Remove X time counters from this artifact" (Hourglass of the Lost). */
const removesX = (cost: AbilityCost): boolean =>
  cost.kind === 'removeCounters' && typeof cost.count !== 'number' && cost.count.kind === 'xValue';

const countIsX = (cost: AbilityCost): boolean =>
  cost.kind === 'tapXOthers' ||
  ((cost.kind === 'sacrificeOther' || cost.kind === 'removeCountersFromAmong') &&
    cost.countIsX === true) ||
  removesX(cost);

/** Whether a cost takes X permanents or counters. */
export function costsCountX(costs: readonly AbilityCost[]): boolean {
  return costs.some(countIsX);
}

/** Whether a cost takes a card or permanent "with mana value X". */
export function costsMatchX(costs: readonly AbilityCost[]): boolean {
  return costs.some((cost) => readsAnnouncedX(cost));
}

/** Whether activating announces an X, by a mana cost with {X} in it or by another cost. */
export function costsAnnounceX(costs: readonly AbilityCost[]): boolean {
  return (
    costsCountX(costs) ||
    costsMatchX(costs) ||
    costs.some((cost) => cost.kind === 'mana' && (cost.cost.x ?? 0) > 0)
  );
}

/** The costs that don't depend on X, which can be judged before it is announced. */
export function costsBeforeX(costs: readonly AbilityCost[]): readonly AbilityCost[] {
  return costs.filter((cost) => !countIsX(cost) && !readsAnnouncedX(cost));
}

/** `costs` with X announced. Sacrificing zero permanents is no cost at all. */
export function costsAtX(costs: readonly AbilityCost[], x: number): readonly AbilityCost[] {
  if (!costsCountX(costs) && !costsMatchX(costs)) return costs;
  return costs.flatMap((cost): AbilityCost[] => {
    if (cost.kind === 'removeCounters' && removesX(cost)) return [{ ...cost, count: x }];
    if (cost.kind === 'removeCountersFromAmong' && cost.countIsX === true) {
      const { countIsX: _x, ...fixed } = cost;
      return x === 0 ? [] : [{ ...fixed, count: x }];
    }
    if (cost.kind !== 'sacrificeOther' || cost.countIsX !== true) return [bindAnnouncedX(cost, x)];
    const { countIsX: _announced, ...fixed } = bindAnnouncedX(cost, x);
    return x === 0 ? [] : [{ ...fixed, count: x }];
  });
}
