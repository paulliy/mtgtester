/**
 * Combat rules an effect sets until end of turn: a creature that assigns combat damage equal to
 * its toughness (Bill the Pony), and creatures that can attack as though they didn't have defender
 * (Wakestone Gargoyle). Walking Bulwark gives one creature both, and haste.
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { KEYWORD_SET } from './words';
import type { KeywordAbility } from '../ability';

import { parseMassSubject, parseTargetClause, type SlotAllocator } from './subject';

const BY_TOUGHNESS = /^assigns combat damage equal to its toughness rather than its power$/;
const NO_DEFENDER = /^can attack (?:this turn )?as though it didn't have defender$/;

export function parseCombatRuleSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const mass = s.match(/^(.+) can attack this turn as though they didn't have defender$/);
  if (mass !== null) {
    const selector = parseMassSubject(mass[1] as string, card);
    return selector === null
      ? null
      : [{ op: 'combatRuleUntilEot', rule: 'ignoreDefender', selector }];
  }
  const m =
    s.match(
      /^until end of turn, target (.+?) ((?:gains|assigns combat damage|can attack as though) .+)$/,
    ) ?? s.match(/^target (.+?) (can attack this turn as though it didn't have defender)$/);
  if (m === null) return null;
  const rules: ((target: number) => Effect)[] = [];
  for (const part of (m[2] as string).split(/, and |, | and /)) {
    const keyword = part.match(/^gains (.+)$/)?.[1];
    if (keyword !== undefined) {
      if (!KEYWORD_SET.has(keyword)) return null;
      rules.push((target) => ({
        op: 'grantKeywordUntilEot',
        target,
        keyword: keyword as KeywordAbility,
      }));
    } else if (BY_TOUGHNESS.test(part))
      rules.push((target) => ({ op: 'combatRuleUntilEot', rule: 'damageByToughness', target }));
    else if (NO_DEFENDER.test(part))
      rules.push((target) => ({ op: 'combatRuleUntilEot', rule: 'ignoreDefender', target }));
    else return null;
  }
  // A bare "gains haste" is the ordinary grant's own sentence.
  if (rules.length === 1 && (m[2] as string).startsWith('gains')) return null;
  const clause = parseTargetClause(m[1] as string);
  if (clause === null || clause.kind !== 'creature') return null;
  const target = alloc(clause.kind, clause.filter, clause.controller);
  return rules.map((rule) => rule(target));
}
