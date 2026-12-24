/** Lethal damage (CR 120.6), which Zilortha measures by a creature's power. */
import { gatherRuleStatics } from '../state/queries';
import type { EnginePermanent, GameContext } from '../state/types';

/** "Lethal damage dealt to creatures you control is determined by their power" (Zilortha). */
function byPower(ctx: GameContext, perm: EnginePermanent): boolean {
  return gatherRuleStatics(ctx).some(
    ({ static: rule, controllerId }) =>
      rule.kind === 'lethalDamageByPower' && controllerId === perm.controllerId,
  );
}

/** Whether the damage marked on `perm` is lethal. Undamaged creatures never have lethal damage. */
export function hasLethalDamage(
  ctx: GameContext,
  perm: EnginePermanent,
  pt: { power: number; toughness: number },
): boolean {
  return perm.damageMarked >= pt.toughness
    ? !byPower(ctx, perm) || perm.damageMarked >= pt.power
    : perm.damageMarked >= pt.power && byPower(ctx, perm);
}

/** How much more damage would be lethal to `perm`, before deathtouch. */
export function remainingLethalDamage(
  ctx: GameContext,
  perm: EnginePermanent,
  pt: { power: number; toughness: number },
): number {
  if (!byPower(ctx, perm)) return Math.max(0, pt.toughness - perm.damageMarked);
  // A creature with 0 or less power still needs some damage before it is destroyed.
  return Math.max(perm.damageMarked === 0 ? 1 : 0, pt.power - perm.damageMarked);
}
