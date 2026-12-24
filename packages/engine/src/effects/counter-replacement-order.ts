/**
 * Ordering counter-placement replacements (CR 616.1). "That many plus one" (Hardened Scales) and
 * "twice that many" (Doubling Season) give different totals depending on which applies first,
 * and the affected permanent's controller chooses the order, no matter who controls the sources
 * (Hardened Scales ruling, 2023-09-01). Each replacement applies once (CR 616.1f).
 */

import type { PlayerId } from '@mtg/shared';
import type { GameGen } from '../decisions';
import { optionAt } from '../decisions';
import { cardOption, plainOption } from '../present';
import { applyCounterReplacementOrder, type CounterReplacement } from '../state/queries';
import type { GameContext } from '../state/types';

function counterReplacementLabel(ctx: GameContext, replacement: CounterReplacement): string {
  const source = ctx.state.battlefield.find((perm) => perm.cardId === replacement.sourceCardId);
  const name = source?.name ?? replacement.sourceCardId;
  const parts: string[] = [];
  if (replacement.multiplier !== 1)
    parts.push(
      replacement.multiplier === 2
        ? 'twice that many'
        : `${replacement.multiplier} times that many`,
    );
  const { addition } = replacement;
  const signed = addition < 0 ? `minus ${-addition}` : `plus ${addition}`;
  if (addition !== 0) parts.push(parts.length === 0 ? `that many ${signed}` : signed);
  return `${name}: ${parts.join(' ')}`;
}

/**
 * The number of `counter` counters actually put on a permanent when `amount` would be, after
 * `replacements` apply. When the order changes the total, `chooserId` (the affected permanent's
 * controller) chooses which applies first, and the rest are re-checked after each one.
 */
export function* chooseCounterReplacementOrder(
  ctx: GameContext,
  chooserId: PlayerId,
  targetName: string,
  counter: string,
  amount: number,
  replacements: readonly CounterReplacement[],
): GameGen<number> {
  if (amount <= 0) return amount;
  if (replacements.some((replacement) => replacement.multiplier === 0)) return 0;
  let pending = [...replacements];
  while (pending.length > 0 && amount > 0) {
    let next = pending[0]!;
    if (pending.length > 1) {
      const finals = new Set(
        pending.map((first) =>
          applyCounterReplacementOrder(amount, [
            first,
            ...pending.filter((other) => other !== first),
          ]),
        ),
      );
      if (finals.size > 1) {
        const outcome = yield {
          decisionType: 'general',
          player: chooserId,
          prompt: `Choose which effect applies first to putting ${amount} ${counter} counter${amount === 1 ? '' : 's'} on ${targetName}`,
          options: pending.map((replacement) => {
            const source = ctx.state.battlefield.find(
              (perm) => perm.cardId === replacement.sourceCardId,
            );
            const description = counterReplacementLabel(ctx, replacement);
            return source !== undefined
              ? cardOption(ctx, source, {
                  type: 'counterReplacement',
                  description,
                  verb: 'Apply first',
                })
              : plainOption({ type: 'counterReplacement', description, verb: description });
          }),
        };
        next = optionAt(pending, outcome, 'counterReplacementOrder');
      }
    }
    amount = applyCounterReplacementOrder(amount, [next]);
    pending = pending.filter((replacement) => replacement !== next);
  }
  return amount;
}
