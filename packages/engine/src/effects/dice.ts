/** Several dice rolled together (CR 706.4), and what the results do (Luck Bobblehead). */

import type { PlayerId } from '@mtg/shared';
import { EngineInvariantError } from '../errors';
import { emit } from '../log/log';
import { queuePlayerTriggersForEvent } from '../state/objects';
import type { GameContext } from '../state/types';

/** Roll `count` dice; each face is equally likely and every result is public (CR 706.2). */
export function rollDice(
  ctx: GameContext,
  playerId: PlayerId,
  sourceName: string,
  count: number,
  sides: number,
): number[] {
  if (!Number.isInteger(sides) || sides < 2)
    throw new EngineInvariantError('dice.rollDice', `a die needs 2+ sides, got ${sides}`);
  const results: number[] = [];
  for (let i = 0; i < count; i++) {
    const result = 1 + ctx.rng.nextInt(sides);
    results.push(result);
    emit(ctx, 'dieRolled', { player: playerId, source: sourceName, sides, result }, playerId);
  }
  if (count > 0) queuePlayerTriggersForEvent(ctx, 'rollsDice', playerId);
  return results;
}
