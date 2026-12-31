import type { TargetSpec } from '../cards/ability';

/**
 * How many objects a variable-count slot takes once X is announced (CR 601.2b-c). "Destroy X
 * target artifacts" (By Force) takes exactly X of them; "up to X target" takes at most X.
 */
export function countBounds(
  spec: TargetSpec & { count: NonNullable<TargetSpec['count']> },
  x: number,
  /** How many players control one of its legal targets, for `everyController`. */
  controllers: () => number,
): { min: number; max: number } {
  if (spec.everyController === true) return { min: controllers(), max: controllers() };
  if (spec.xTargets === undefined) return spec.count;
  return { min: spec.xTargets === 'exactly' ? x : 0, max: x };
}

/** Whether an ability's slot takes a variable number of objects. */
export function isCountSlot(
  spec: TargetSpec,
): spec is TargetSpec & { count: NonNullable<TargetSpec['count']> } {
  return spec.count !== undefined;
}
