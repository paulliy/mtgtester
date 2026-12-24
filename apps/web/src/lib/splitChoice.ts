import type { DecisionRequest } from './protocol';

export type Split = Record<string, number>;

/**
 * The split a splitter opens with. Combat damage starts as the usual play: lethal to each blocker
 * in turn, then the rest past them (trample) or on the first blocker. Mana starts empty, because
 * no color is the usual one.
 */
export function initialSplit(request: DecisionRequest): Split {
  const damage = request.combatDamageSplit;
  if (damage === undefined)
    return Object.fromEntries((request.manaSplit?.colors ?? []).map((color) => [color, 0]));
  const { amount, targets, lethal = {} } = damage;
  let left = amount;
  const split: Split = {};
  for (const id of targets) {
    split[id] = Math.min(left, lethal[id] ?? 0);
    left -= split[id];
  }
  const rest = targets.find((id) => !Object.hasOwn(lethal, id)) ?? targets[0];
  if (rest !== undefined) split[rest] = (split[rest] ?? 0) + left;
  return split;
}

/** Everything on one recipient. */
export function allOn(id: string, recipients: readonly string[], amount: number): Split {
  return Object.fromEntries(recipients.map((other) => [other, other === id ? amount : 0]));
}
