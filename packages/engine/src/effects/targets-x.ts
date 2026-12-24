/** Numbers in an ability's own target restrictions (`Ability.targetsX`, `TargetSpec.atMost`). */

import type { Ability } from '../cards/ability';
import { bindAnnouncedX } from '../cards/selector';
import type { ValueScope } from '../cards/value';
import type { GameContext } from '../state/types';
import { evaluateValueIn } from './values';

/** `ability` with "mana value X or less" in its targets fixed at what X is now. */
export function bindTargetsX(ctx: GameContext, ability: Ability, scope: ValueScope): Ability {
  if (ability.targetsX === undefined) return ability;
  const x = evaluateValueIn(ctx, ability.targetsX, scope);
  const targets = ability.targets.map((target) => {
    const { xTargets, ...spec } = bindAnnouncedX(target, x);
    // "Up to X target Zombie cards, where X is the number of opponents you have" (Rot Hulk).
    return xTargets === undefined
      ? spec
      : { ...spec, count: { min: xTargets === 'exactly' ? x : 0, max: x } };
  });
  return { ...ability, targets };
}

/**
 * `ability` with the bounds its targets are chosen by fixed as it is activated: the announced X
 * (CR 107.3a), "power less than or equal to the number of creatures you control", which is
 * checked again on resolution (Beguiler of Wills), and "up to X target creatures", which isn't.
 */
export function bindActivationTargets(
  ctx: GameContext,
  ability: Ability,
  x: number,
  scope: ValueScope,
): Ability {
  // An ability's targets read one X: its own, or the one announced.
  const bound =
    ability.targetsX === undefined ? bindAnnouncedX(ability, x) : bindTargetsX(ctx, ability, scope);
  if (!bound.targets.some((target) => target.atMost !== undefined)) return bound;
  return {
    ...bound,
    targets: bound.targets.map(({ atMost, ...target }) =>
      atMost === undefined
        ? target
        : { ...target, count: { min: 0, max: evaluateValueIn(ctx, atMost, scope) } },
    ),
  };
}
