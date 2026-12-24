import type { ObjectId, TargetSlot } from '@mtg/shared';
import type { LegalAction } from './protocol';

/**
 * When one target limits another ("two target players", a card in the graveyard of another
 * target's controller), the engine offers one action per legal set of targets instead of one
 * action with independent menus. Those actions look alike, so the table shows them as one and
 * narrows each target's options by the targets already chosen. This is layout only: every set of
 * targets it can end on is one the engine offered.
 */

/** The targets an action asks for, wherever its interaction carries them. */
export function slotsOf(action: LegalAction): readonly TargetSlot[] {
  const { interaction } = action;
  return interaction?.kind === 'attack' || interaction?.kind === 'block'
    ? (action.targets ?? [])
    : ((interaction !== undefined && 'targetSlots' in interaction
        ? interaction.targetSlots
        : undefined) ??
        action.targets ??
        []);
}

/** An action's `priceFamily` in the decision's presentation, when its targets set its price. */
export type PriceFamilyOf = (action: LegalAction) => string | undefined;

/**
 * Everything about an action except its id and which targets it admits. "Spells your opponents
 * cast that target a creature you control cost {2} more" (Kasmina) makes one action for each
 * price, whose descriptions differ in it, so their family stands in for the description.
 */
function variantKey(action: LegalAction, familyOf: PriceFamilyOf): string {
  const { id: _id, targets: _targets, interaction, description, ...others } = action;
  const rest = { ...others, description: familyOf(action) ?? description };
  const { targetSlots: _slots, ...where } = { targetSlots: undefined, ...interaction };
  return JSON.stringify([rest, where, slotsOf(action).map(({ slot }) => slot)]);
}

function variantsOf(
  action: LegalAction,
  all: readonly LegalAction[],
  familyOf: PriceFamilyOf,
): readonly LegalAction[] {
  if (slotsOf(action).length === 0) return [action];
  const key = variantKey(action, familyOf);
  return all.filter((candidate) => variantKey(candidate, familyOf) === key);
}

/** `actions` with each family of target variants reduced to its first member. */
export function collapseTargetVariants(
  actions: readonly LegalAction[],
  familyOf: PriceFamilyOf,
): LegalAction[] {
  const seen = new Set<string>();
  return actions.filter((action) => {
    if (slotsOf(action).length === 0) return true;
    const key = variantKey(action, familyOf);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type Chosen = Readonly<Record<number, ObjectId>>;

const admits = (action: LegalAction, chosen: Chosen, except?: number): boolean =>
  slotsOf(action).every(
    ({ slot, options }) =>
      slot === except || chosen[slot] === undefined || options.includes(chosen[slot]),
  );

/** The targets left to offer for `action`, given those already chosen. */
export function openTargetSlots(
  action: LegalAction,
  all: readonly LegalAction[],
  chosen: Chosen,
  familyOf: PriceFamilyOf,
): readonly TargetSlot[] {
  const variants = variantsOf(action, all, familyOf);
  if (variants.length < 2) return slotsOf(action);
  return slotsOf(action).map((own) => ({
    ...own,
    options: [
      ...new Set(
        variants
          .filter((variant) => admits(variant, chosen, own.slot))
          .flatMap((variant) => slotsOf(variant).find(({ slot }) => slot === own.slot)!.options),
      ),
    ],
  }));
}

/** The offered action that admits exactly the chosen targets. */
export function variantFor(
  action: LegalAction,
  all: readonly LegalAction[],
  chosen: Chosen,
  familyOf: PriceFamilyOf,
): LegalAction {
  return variantsOf(action, all, familyOf).find((variant) => admits(variant, chosen)) ?? action;
}
