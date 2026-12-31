/**
 * Static abilities that change how players do something with the table's own procedures: search a
 * library, vote, roll dice, or work out lethal damage. Each is one printed sentence matched whole.
 */
import { parseManaCost } from '../../mana/cost';
import type { RuleStatic } from '../rule-statics';
import { parseAmount } from './words';

/** The rules `lower` states, or null when it isn't one of these sentences. */
export function parseTableRule(lower: string): RuleStatic[] | null {
  // Leonin Arbiter.
  const tax = lower.match(
    /^players can't search libraries\. any player may pay ((?:\{[^}]+\})+) for that player to ignore this effect until end of turn$/,
  );
  if (tax !== null) {
    const { cost } = parseManaCost(tax[1] as string);
    return cost === null ? null : [{ kind: 'playersCantSearch', ignoreCost: cost }];
  }
  // Aven Mindcensor.
  const top = lower.match(
    /^if an opponent would search a library, that player searches the top (\w+) cards of that library instead$/,
  );
  if (top !== null) {
    const cards = parseAmount(top[1] as string);
    return cards === null ? null : [{ kind: 'opponentsSearchTop', cards }];
  }
  if (lower === 'while voting, you get an additional vote') return [{ kind: 'additionalVote' }];
  if (lower === 'while voting, you may vote an additional time')
    return [{ kind: 'additionalVote', optional: true }];
  // Pixie Guide, without its ability word.
  if (
    lower.replace(/^grant an advantage — /, '') ===
    'if you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll'
  )
    return [{ kind: 'rollsExtraDie' }];
  // Ichor Elixir.
  if (
    lower ===
    'if you would roll one or more planar dice, instead roll that many planar dice plus one and ignore one'
  )
    return [{ kind: 'rollsExtraPlanarDie' }];
  // Zilortha, Strength Incarnate.
  if (
    lower ===
    'lethal damage dealt to creatures you control is determined by their power rather than their toughness'
  )
    return [{ kind: 'lethalDamageByPower' }];
  return null;
}
