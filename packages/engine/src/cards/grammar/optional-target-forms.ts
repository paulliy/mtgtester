/**
 * Sentences whose subject is "up to one target …", tried after the general readings: "up to one other
 * target artifact you control becomes an artifact creature … until end of turn" (Synthesizer
 * Labship), and "put your choice of a +1/+1 counter or two charge counters on up to one other target
 * artifact" (Inspirit). The body is read about the one chosen; with nothing chosen, nothing happens.
 */
import type { Effect } from '../ability';
import { allOf, OTHER } from '../selector';
import { parseCharacteristicPredicates } from './characteristics';
import { parseTargetClause, type CountSlotAllocator } from './subject';
import { parseAmount } from './words';

interface OptionalTargetOptions {
  allocCount?: CountSlotAllocator;
}

/** The slot of "[other ]target <phrase>", up to one of them. */
function upToOne(phrase: string, other: boolean, allocCount: CountSlotAllocator): number | null {
  const clause = parseTargetClause(phrase);
  if (clause === null) return null;
  const filter = !other
    ? clause.filter
    : clause.filter === undefined
      ? OTHER
      : allOf(OTHER, clause.filter);
  return allocCount(clause.kind, { min: 0, max: 1 }, clause.controller, filter);
}

export function parseOptionalTargetSentence(
  s: string,
  opts: OptionalTargetOptions,
): Effect[] | null {
  const { allocCount } = opts;
  if (allocCount === undefined) return null;
  const changes = s.match(
    /^up to one (other )?target (artifact|creature)( you control)? ((?:loses all abilities and )?becomes .+)$/,
  );
  if (changes !== null) {
    // Without "until end of turn" it lasts for as long as the creature does (Lizard, Connors's
    // Curse).
    const lasting = !(changes[4] as string).endsWith(' until end of turn');
    const becomes = parseCharacteristicPredicates(
      (changes[4] as string).replace(/ until end of turn$/, ''),
    );
    if (becomes === null) return null;
    const targetSlot = upToOne(
      `${changes[2] as string}${changes[3] ?? ''}`,
      changes[1] !== undefined,
      allocCount,
    );
    return targetSlot === null
      ? null
      : [
          {
            op: 'forEachChosen',
            targetSlot,
            then: [
              {
                op: 'changeCharacteristics',
                target: 'triggerObject',
                changes: becomes,
                ...(lasting ? { duration: 'permanent' as const } : {}),
              },
            ],
          },
        ];
  }

  const counters = s.match(
    /^put your choice of (an?|two|three) (\+1\/\+1|[a-z]+) counters? or (an?|two|three) (\+1\/\+1|[a-z]+) counters? on up to one (other )?target (artifact|creature)( you control)?$/,
  );
  if (counters !== null) {
    const kinds = [
      [counters[1], counters[2]],
      [counters[3], counters[4]],
    ].map(([amount, counter]) => ({
      count: /^an?$/.test(amount as string) ? 1 : parseAmount(amount as string),
      counter: counter as string,
    }));
    const targetSlot = upToOne(
      `${counters[6] as string}${counters[7] ?? ''}`,
      counters[5] !== undefined,
      allocCount,
    );
    if (targetSlot === null) return null;
    const options: { effects: Effect[]; description: string }[] = [];
    for (const { count, counter } of kinds) {
      if (typeof count !== 'number') return null;
      options.push({
        effects: [{ op: 'putCounters', target: 'triggerObject', counter, count }],
        description: count === 1 ? `One ${counter} counter` : `${count} ${counter} counters`,
      });
    }
    return [{ op: 'forEachChosen', targetSlot, then: [{ op: 'chooseOne', options }] }];
  }
  return null;
}
