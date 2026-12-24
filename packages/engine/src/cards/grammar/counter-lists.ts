/**
 * Several kinds of counters placed by one instruction: "Put a +1/+1 counter, a reach counter, and
 * a deathtouch counter on target creature." (Gift of the Viper), and a card returned "with a
 * hexproof counter and an indestructible counter on it" (Perennation).
 */

import { KEYWORD_COUNTERS } from '../../state/counters';
import type { Effect, TargetSpec } from '../ability';

import { parseCardFilterPhrase, parseTargetClause, type SlotAllocator } from './subject';
import { parseAmount } from './words';
import type { OracleCard } from '@mtg/shared';

interface CounterGroup {
  counter: string;
  count: number;
}

/** "a +1/+1 counter and a lifelink counter": only counters whose rules the engine knows. */
export function parseCounterList(text: string): CounterGroup[] | null {
  const groups: CounterGroup[] = [];
  for (const part of text.split(/,? and |, /)) {
    const m = part.match(/^(\w+) (?:additional )?([+-]\d+\/[+-]\d+|[a-z ]+) counters?$/);
    const count = m === null ? null : parseAmount(m[1] as string);
    const counter = m?.[2];
    if (count === null || counter === undefined || count < 1) return null;
    if (!/^[+-]1\/[+-]1$/.test(counter) && KEYWORD_COUNTERS[counter] === undefined) return null;
    if (groups.some((group) => group.counter === counter)) return null;
    groups.push({ counter, count });
  }
  return groups;
}

export function parseCounterListSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const put = s.match(/^put (.+ counters?) on target (.+)$/);
  if (put !== null) {
    const groups = parseCounterList(put[1] as string);
    const clause = parseTargetClause(put[2] as string);
    if (groups === null || clause === null) return null;
    const target = alloc(clause.kind, clause.filter, clause.controller);
    return groups.map((group) => ({ op: 'putCounters', target, ...group }));
  }
  const back = s.match(
    /^return target (.+?) card from (your|a) graveyard to the battlefield with (.+ counters?) on it$/,
  );
  if (back === null) return null;
  const filter = parseCardFilterPhrase(back[1] as string, card);
  const entersWith = parseCounterList(back[3] as string);
  if (filter === null || entersWith === null) return null;
  const whose: TargetSpec['graveyardOwnerScope'] = back[2] === 'your' ? undefined : 'any';
  return [
    {
      op: 'graveyardToBattlefield',
      target: alloc('cardInGraveyard', filter, undefined, whose),
      entersWith,
    },
  ];
}
