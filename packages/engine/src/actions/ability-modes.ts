/**
 * Modal triggered and activated abilities (CR 700.2a-b). The mode is chosen as part of
 * activating the ability, or as part of putting the triggered ability on the stack — BEFORE its
 * targets (CR 601.2b-c, 602.2b, 603.3c), and never at resolution. A mode whose targets cannot be
 * chosen cannot be chosen at all; a triggered ability with no choosable mode is removed from the
 * stack. Spells have their own announcement path (`modalSelections` in `legal.ts`).
 *
 * Once the mode is chosen, `abilityForModes` folds the chosen effects into a mode-free `Ability`,
 * so the stack entry, fizzle check and executor only ever see what was announced.
 */

import type { TargetSpec } from '../cards/definition';
import type { Ability } from '../cards/ability';
import type { ObjectId } from '@mtg/shared';

export type AbilityModes = NonNullable<Ability['modes']>;

/** Every legal mode subset by count alone (CR 700.2d), before target availability. */
export function abilityModeSelections(modes: AbilityModes): number[][] {
  const out: number[][] = [];
  if (modes.optional === true && modes.minChoices > 0) out.push([]);
  const visit = (next: number, chosen: number[]): void => {
    if (chosen.length >= modes.minChoices && chosen.length <= modes.maxChoices)
      out.push([...chosen]);
    if (chosen.length === modes.maxChoices) return;
    for (let i = next; i < modes.options.length; i++) {
      chosen.push(i);
      visit(modes.repeatable === true ? i : i + 1, chosen);
      chosen.pop();
    }
  };
  visit(0, []);
  return out;
}

/**
 * The target slots the chosen modes announce, or `undefined` when a chosen mode carries no
 * ownership metadata (a hand-authored legacy override) — those keep the historical
 * "every slot" behavior, exactly as `selectedModeTargetSlots` does for spells.
 */
export function abilityModeTargetSlots(
  modes: AbilityModes,
  selection: readonly number[],
): number[] | undefined {
  const chosen = selection.map((index) => modes.options[index]);
  if (chosen.some((option) => option?.targetSlots === undefined)) return undefined;
  return [...new Set(chosen.flatMap((option) => option?.targetSlots ?? []))].sort((a, b) => a - b);
}

/** "Target creature gets +2/+2 …; Proliferate" — the human-readable label of a selection. */
export function abilityModeLabel(modes: AbilityModes, selection: readonly number[]): string {
  if (selection.length === 0) return 'Choose no modes';
  return selection
    .map((index) => modes.options[index]?.description ?? `mode ${index + 1}`)
    .join('; ');
}

/**
 * An ability's text once its modes are announced: "When Momo leaves the battlefield, choose one — •
 * … • Scry 2" becomes "When Momo leaves the battlefield: Scry 2". The announced mode is public
 * (CR 700.2b), and the whole list would bury it in every later prompt. Text with no printed list
 * keeps its wording and names the mode after it.
 */
export function announcedDescription(text: string, modeLabel: string | undefined): string {
  if (modeLabel === undefined) return text;
  const list = /(?:^|,? )choose [^•]*—\s*\n•[\s\S]*$/i.exec(text);
  if (list === null) return `${text} [mode: ${modeLabel}]`;
  const head = text.slice(0, list.index).trim().replace(/:$/, '');
  // A full stop, as printed text has: a prompt that adds its question starts a new sentence there.
  const mode = /[.!?]["”)]*$/.test(modeLabel) ? modeLabel : `${modeLabel}.`;
  return head === '' ? mode : `${head}: ${mode}`;
}

/** The announced ability: the chosen modes' effects, with `modes` itself removed. */
export function abilityForModes(ability: Ability, selection: readonly number[]): Ability {
  const { modes, ...rest } = ability;
  if (modes === undefined) return ability;
  return {
    ...rest,
    effects: selection.flatMap((index) => modes.options[index]?.effects ?? []),
  };
}

/** Is `slot` announced under this selection? (`activeSlots` undefined: every slot is.) */
export function slotIsActive(activeSlots: readonly number[] | undefined, slot: number): boolean {
  return activeSlots === undefined || activeSlots.includes(slot);
}

/**
 * The selections whose announced targets can all be chosen (CR 700.2a-b). `optionsFor` returns
 * how many legal choices a slot has right now; a variable-count slot only needs its minimum.
 */
export function legalAbilityModeSelections(
  ability: Ability,
  optionsFor: (spec: TargetSpec, slot: number) => number | readonly ObjectId[],
): number[][] {
  const modes = ability.modes;
  if (modes === undefined) return [];
  return abilityModeSelections(modes).filter((selection) => {
    const activeSlots = abilityModeTargetSlots(modes, selection);
    const domains = new Map<number, readonly ObjectId[]>();
    const available = ability.targets.every((spec, slot) => {
      if (!slotIsActive(activeSlots, slot)) return true;
      const choices = optionsFor(spec, slot);
      if (typeof choices !== 'number') domains.set(slot, choices);
      const count = typeof choices === 'number' ? choices : choices.length;
      return spec.count !== undefined ? count >= spec.count.min : count > 0;
    });
    if (!available) return false;
    const distinctSlots = ability.targets.flatMap((spec, slot) =>
      slotIsActive(activeSlots, slot) && spec.differentPlayerTargetSlots !== undefined
        ? [slot]
        : [],
    );
    if (distinctSlots.length === 0) return true;
    const assigned = new Map<number, ObjectId>();
    const assign = (index: number): boolean => {
      if (index === distinctSlots.length) return true;
      const slot = distinctSlots[index]!;
      return (domains.get(slot) ?? []).some((id) => {
        if (
          [...assigned].some(
            ([other, chosen]) =>
              chosen === id &&
              (ability.targets[slot]?.differentPlayerTargetSlots?.includes(other) ||
                ability.targets[other]?.differentPlayerTargetSlots?.includes(slot)),
          )
        )
          return false;
        assigned.set(slot, id);
        const result = assign(index + 1);
        assigned.delete(slot);
        return result;
      });
    };
    return assign(0);
  });
}
