/**
 * Activated and static abilities quoted on a token ("… Dragon creature token with "{R}: This token
 * gets +1/+0 until end of turn.""). The lines are read by the card-level parsers in `interpret.ts`,
 * which sit above this grammar, so they register their reader here instead of being imported.
 */
import type { OracleCard } from '@mtg/shared';
import type { TokenSpec } from '../ability';

export type TokenAbilities = Pick<
  TokenSpec,
  'activatedAbilities' | 'staticEffects' | 'ruleStatics' | 'manaAbilities'
>;
type Reader = (text: string, card: OracleCard) => TokenAbilities | null;

let reader: Reader | null = null;

export function setTokenAbilityReader(read: Reader): void {
  reader = read;
}

/** The quoted ability with the token itself as "~", or null when it isn't one of these. */
export function readTokenAbility(quoted: string, card: OracleCard): TokenAbilities | null {
  // A quote that names the card that makes the token is about that card, which the token can't
  // point to (Gutter Grime); the normalizer has already written both as "~".
  const shortName = card.name.split(/,| \/\/ /)[0] as string;
  const printed = card.oracleText.match(/"[^"]*"/g) ?? [];
  if (printed.some((text) => text.includes(shortName))) return null;
  const text = quoted.replace(/\bthis (?:token|creature)\b/gi, '~').replace(/[.,]$/, '');
  const read = reader === null ? null : reader(text, card);
  // An untargeted ability that adds mana is a mana ability (CR 605.1a): as an activated ability it
  // would use the stack.
  const usesStack = read?.activatedAbilities?.some(
    ({ ability }) =>
      ability.targets.length === 0 && ability.effects.some((effect) => effect.op === 'addMana'),
  );
  return usesStack === true ? null : read;
}
