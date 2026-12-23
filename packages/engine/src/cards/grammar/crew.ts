/**
 * "This creature crews Vehicles as though its power were 2 greater" (Hotshot Mechanic, Pilot
 * tokens), "using its toughness rather than its power" (Giant Ox): CR 702.122c's crewing power.
 */
import type { RuleStatic } from '../rule-statics';
import { parseAmount } from './words';

export function parseCrewPower(text: string): RuleStatic | null {
  const m = text
    .toLowerCase()
    .replace(/\.$/, '')
    .match(
      /^(?:~|this (?:creature|token)) (saddles mounts and )?crews vehicles (?:as though its power were (\w+) greater|(using its toughness rather than its power))$/,
    );
  if (m === null) return null;
  const saddles = m[1] === undefined ? {} : { saddlesToo: true as const };
  if (m[3] !== undefined) return { kind: 'crewPower', byToughness: true, ...saddles };
  const plus = parseAmount(m[2] as string);
  return plus === null ? null : { kind: 'crewPower', plus, ...saddles };
}
