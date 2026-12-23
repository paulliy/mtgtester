/**
 * Intervening-ifs (CR 603.4) about the event itself: the defending player, the player whose step it
 * is, or the permanent that entered or dealt damage. The general grammar in condition.ts reads only
 * the board and the ability's controller, so these need the head to know who "that player" is.
 */

import type { OracleCard } from '@mtg/shared';
import type { TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { ofType } from '../selector';
import { parseSubject } from './subject';
import { parseAmount } from './words';

export interface EventCondition {
  condition: Condition;
  /** The heads, with whatever player binding the condition reads. */
  heads: TriggerHead[];
}

const STEPS: ReadonlySet<TriggerHead['when']> = new Set([
  'upkeep',
  'drawStep',
  'endStep',
  'beginningOfCombat',
  'endOfCombat',
]);

/** One permanent per firing, so "that creature" and "that player" each name one thing. */
const single = (head: TriggerHead): head is Extract<TriggerHead, { subject: unknown }> =>
  'subject' in head && head.aggregate === undefined;

export function parseEventCondition(
  clause: string,
  heads: readonly TriggerHead[],
  card: OracleCard,
): EventCondition | null {
  return (
    parseDefendingPlayer(clause, heads, card) ??
    parseThatPlayer(clause, heads) ??
    parseThatPermanent(clause, heads, card)
  );
}

/** "If defending player controls more lands than you" (Aerial Surveyor), "is poisoned". */
function parseDefendingPlayer(
  clause: string,
  heads: readonly TriggerHead[],
  card: OracleCard,
): EventCondition | null {
  const rest = clause.match(/^defending player (.+)$/)?.[1];
  if (rest === undefined || !heads.every((head) => head.when === 'attacks' && single(head)))
    return null;
  const bound = heads.map((head) => ({ ...head, defendingPlayerIsEventPlayer: true as const }));
  const bind = (condition: Condition): EventCondition => ({
    condition,
    heads: bound as TriggerHead[],
  });
  if (rest === 'is poisoned')
    return bind({
      kind: 'playerStat',
      who: 'eventPlayer',
      stat: 'poisonCounters',
      cmp: '>=',
      n: 1,
    });
  if (rest === 'controls more lands than you')
    return bind({
      kind: 'compareValues',
      left: {
        kind: 'countPermanentsControlledByTarget',
        target: 'eventPlayer',
        selector: ofType('Land'),
      },
      cmp: '>=',
      right: {
        kind: 'plus',
        of: { kind: 'countPermanents', selector: ofType('Land'), scope: 'you' },
        n: 1,
      },
    });
  const none = rest.match(/^controls no (.+)$/);
  const selector = none === null ? null : parseSubject(none[1] as string, card);
  if (selector === null) return null;
  return bind({
    kind: 'compareValues',
    left: { kind: 'countPermanentsControlledByTarget', target: 'eventPlayer', selector },
    cmp: '==',
    right: { kind: 'const', n: 0 },
  });
}

/** "If that player has seven or more cards in hand" (Ebony Owl Netsuke): the step's player. */
function parseThatPlayer(clause: string, heads: readonly TriggerHead[]): EventCondition | null {
  const m = clause.match(/^that player has (\w+) or (more|fewer) cards in hand$/);
  const n = m === null ? null : parseAmount(m[1] as string);
  if (m === null || n === null || !heads.every((head) => STEPS.has(head.when))) return null;
  return {
    condition: { kind: 'eventPlayerHandSize', cmp: m[2] === 'more' ? '>=' : '<=', n },
    heads: [...heads],
  };
}

function parseThatPermanent(
  clause: string,
  heads: readonly TriggerHead[],
  card: OracleCard,
): EventCondition | null {
  if (!heads.every((head) => single(head) && head.subject.kind === 'permanent')) return null;
  // "If that creature entered this turn" (Samut, Vizier of Naktamun).
  if (clause === 'that creature entered this turn')
    return { condition: { kind: 'triggerObjectEnteredThisTurn' }, heads: [...heads] };
  // "Whenever a Mountain you control enters, if you control at least five other Mountains"
  // (Valakut): "other" than the one that entered.
  const others = clause.match(/^you control at least (\w+) other (.+)$/);
  if (others !== null && heads.every((head) => head.when === 'enters')) {
    const n = parseAmount(others[1] as string);
    const selector = parseSubject(others[2] as string, card);
    if (n === null || selector === null) return null;
    return {
      condition: {
        kind: 'countPermanents',
        selector,
        scope: 'you',
        cmp: '>=',
        n,
        exceptTriggerObject: true,
      },
      heads: [...heads],
    };
  }
  return null;
}
