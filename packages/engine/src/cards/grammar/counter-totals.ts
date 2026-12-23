/**
 * Counters counted across permanents: "for each +1/+1 counter on creatures you control" (Deepwood
 * Denizen), "for each counter among players and permanents" (Lumbering Megasloth).
 */

import type { OracleCard } from '@mtg/shared';
import type { Value } from '../value';

import { parseMassSubject } from './subject';

/** "+1/+1 counter on creatures you control", "counter among players and permanents". */
export function parseCounterTotal(noun: string, card: OracleCard): Value | null {
  if (/^counters? among players and permanents$/.test(noun))
    return {
      kind: 'countersAmong',
      selector: { kind: 'allOf', of: [] },
      scope: 'all',
      players: true,
    };
  const m = noun.match(/^([+-]\d+\/[+-]\d+) counters? (?:on|among) (.+ you control)$/);
  const selector = m === null ? null : parseMassSubject(m[2] as string, card);
  return m === null || selector === null
    ? null
    : { kind: 'countersAmong', counter: m[1] as string, selector, scope: 'you' };
}
