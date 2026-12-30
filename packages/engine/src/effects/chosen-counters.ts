/** Removing counters of any kinds from one permanent, chosen one at a time (Hex Parasite). */

import type { PlayerId } from '@mtg/shared';
import type { GameGen } from '../decisions';
import { counted, plainOption } from '../present';
import type { EnginePermanent, GameContext } from '../state/types';
import type { EffectSource } from './resolve';
import { removeSomeCounters } from './resolve';

/** Remove up to `most` counters from `permanent`; returns how many its controller removed. */
export function* removeUpToCounters(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
  permanent: EnginePermanent,
  most: number,
): GameGen<number> {
  const chosen: Record<string, number> = {};
  let removed = 0;
  while (removed < most) {
    const kinds = Object.entries(permanent.counters)
      .filter(([kind, count]) => count > (chosen[kind] ?? 0))
      .map(([kind]) => kind);
    if (kinds.length === 0) break;
    const outcome = yield {
      decisionType: 'general',
      player: playerId,
      prompt: `${source.name}: remove up to ${counted(most, 'counter')} from ${permanent.name} (${removed} so far).`,
      options: [
        ...kinds.map((kind) =>
          plainOption({
            type: 'removeCounter',
            description: `Remove a ${kind} counter from ${permanent.name}`,
            verb: `Remove a ${kind} counter`,
          }),
        ),
        plainOption({
          type: 'decline',
          description: 'Remove no more counters',
          verb: 'Done',
          role: 'decline',
        }),
      ],
    };
    const kind = kinds[outcome.index];
    if (kind === undefined) break;
    chosen[kind] = (chosen[kind] ?? 0) + 1;
    removed += 1;
  }
  for (const [kind, count] of Object.entries(chosen))
    removeSomeCounters(ctx, permanent, kind, count);
  return removed;
}
