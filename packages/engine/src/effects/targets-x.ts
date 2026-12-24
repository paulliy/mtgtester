/** The X in a triggered ability's own target restriction (`Ability.targetsX`). */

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
