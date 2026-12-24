/**
 * Lines a card has about how it may itself be cast: "as though it had flash" for a price or under
 * a condition, a flashback cost with its own reduction, and creatures tapped for a discount.
 */
import { parseManaCost } from '../../mana/cost';
import type { ParsedManaCost } from '../../mana/cost';
import type { AbilityCost, AlternativeCast } from '../ability';
import { parseDynamicCountValue } from './amount';
import { parseConditionClause } from './condition';
import { parseActivationCosts } from './cost';
import type { OracleCard } from '@mtg/shared';

/** `a` and `b` paid together, for costs with no pips but generic, colored and {X}. */
function plusGeneric(cost: ParsedManaCost, more: string): ParsedManaCost | null {
  const added = parseManaCost(more.toUpperCase() as never).cost;
  if (added === null || added.generic === 0) return null;
  const plain = parseManaCost(`{${added.generic}}` as never).cost;
  // Only generic mana is ever added this way.
  if (JSON.stringify(plain) !== JSON.stringify(added)) return null;
  return { ...cost, generic: cost.generic + added.generic };
}

/**
 * "You may cast this spell as though it had flash if you pay {2} more to cast it" (Rout), "… if X
 * is 3 or less" (Silver Scrutiny), "… by tapping three untapped creatures you control with flying
 * in addition to paying its other costs" (Tegwyll's Scouring), "… if it targets a commander"
 * (Timely Ward), "… if <condition>". Each is a second way to cast the spell for its own mana cost,
 * offered when the spell couldn't be cast otherwise. `targetsCommander` asks the caller to narrow
 * the spell's target once it has read it.
 */
export function parseConditionalFlash(
  lower: string,
  card: OracleCard,
): { cast: AlternativeCast; targetsCommander?: true } | null {
  const m = lower.match(/^you may cast (?:this spell|~) as though it had flash (if|by) (.+)$/);
  if (m === null || card.manaCost === null || card.manaCost === undefined) return null;
  const { cost, unsupportedSymbols } = parseManaCost(card.manaCost as never);
  if (cost === null || unsupportedSymbols.length > 0) return null;
  const base = {
    kind: 'nonMana' as const,
    mechanic: 'flash' as const,
    instantTiming: true as const,
    manaCost: cost,
    description: lower,
  };
  const how = m[2] as string;
  if (m[1] === 'by') {
    const tapping = how.match(
      /^tapping (.+) in addition to paying (?:its|this spell's) other costs$/,
    );
    const costs = tapping === null ? null : parseTappedTogether(tapping[1] as string, card);
    return costs === null ? null : { cast: { ...base, costs } };
  }
  const more = how.match(/^you pay ((?:\{[^}]+\})+) more to cast it$/);
  if (more !== null) {
    const manaCost = plusGeneric(cost, more[1] as string);
    return manaCost === null ? null : { cast: { ...base, manaCost } };
  }
  const x = how.match(/^x is (\d+) or less$/);
  if (x !== null) return cost.x === undefined ? null : { cast: { ...base, maxX: Number(x[1]) } };
  if (how === 'it targets a commander') return { cast: base, targetsCommander: true };
  const condition = parseConditionClause(how, card);
  return condition === null ? null : { cast: { ...base, condition } };
}

/** "Three untapped creatures you control with flying": one tap cost for each. */
function parseTappedTogether(what: string, card: OracleCard): AbilityCost[] | null {
  const costs = parseActivationCosts(`tap ${what}`, card);
  const [only] = costs ?? [];
  if (costs === null || costs.length !== 1 || only?.kind !== 'tapOthers') return null;
  return Array.from({ length: only.count }, () => ({
    kind: 'tapOther' as const,
    selector: only.selector,
  }));
}

/**
 * "Flashback {8}{W}{W}. This spell costs {X} less to cast this way, where X is …" (Visions of
 * Glory): the ordinary flashback line, and the amount taken off it.
 */
export function splitFlashbackDiscount(
  lower: string,
  card: OracleCard,
): { line: string; discount: NonNullable<AlternativeCast['discount']> } | null {
  const m = lower.match(
    /^(flashback (?:\{[^}]+\})+)\. this spell costs \{x\} less to cast this way, where x is (.+)$/,
  );
  if (m === null) return null;
  const discount = parseDynamicCountValue(m[2] as string, card);
  return discount === null ? null : { line: m[1] as string, discount };
}

/**
 * "As an additional cost to cast this spell, you may tap any number of untapped creatures you
 * control. This spell costs {1} less to cast for each creature tapped this way." (Explosive
 * Singularity).
 */
export function isTapCreaturesDiscount(lower: string): boolean {
  return (
    lower ===
    'as an additional cost to cast this spell, you may tap any number of untapped creatures you control. this spell costs {1} less to cast for each creature tapped this way'
  );
}
