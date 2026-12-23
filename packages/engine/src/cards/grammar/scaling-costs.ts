/**
 * Cost reductions for the spells you cast that scale with a counted amount: "Instant and sorcery
 * spells you cast cost {X} less to cast, where X is equipped creature's power" (Glamdring) and
 * "… cost {1} less to cast for each time you've cast a commander from the command zone this game"
 * (Font of Magic).
 */

import type { OracleCard } from '@mtg/shared';
import type { RuleStatic } from '../rule-statics';
import type { Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseForEachCount } from './amount-forms';
import { ANY_SPELL, parseSpellFilter } from './subject';

/** The amount in "where X is …". */
function whereXIs(text: string, card: OracleCard): Value | null {
  // The creature this is attached to, 0 with none.
  if (
    text === "equipped creature's power" &&
    card.subtypes.some((subtype) => subtype === 'Equipment')
  )
    return { kind: 'totalPowerAmong', selector: { kind: 'attachedToSource' }, scope: 'all' };
  return parseDynamicCountValue(text, card);
}

export function parseScalingCostReduction(lower: string, card: OracleCard): RuleStatic[] | null {
  const m = lower.match(
    /^(.*?spells) you cast( with mana value \d+ or (?:less|greater))? cost \{(x|\d+)\} less to cast(?:, where x is (.+)| for each (.+))$/,
  );
  if (m === null) return null;
  const [, noun, bound, per, where, each] = m;
  const filter = parseSpellFilter(
    bound === undefined
      ? (noun as string)
      : `${(noun as string).replace(/spells$/, 'spell')}${bound}`,
    card,
  );
  if (filter === null) return null;
  let amount: Value | null;
  if (per === 'x') amount = where === undefined ? null : whereXIs(where, card);
  else {
    const count = each === undefined ? null : parseForEachCount(each, card);
    amount = count === null || per === '1' ? count : { kind: 'times', of: count, n: Number(per) };
  }
  if (amount === null) return null;
  return [{ kind: 'costReduction', amount, ...(filter === ANY_SPELL ? {} : { filter }) }];
}
