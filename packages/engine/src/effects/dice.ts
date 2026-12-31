/** Several dice rolled together (CR 706.4), and what the results do (Luck Bobblehead). */

import type { PlayerId } from '@mtg/shared';
import { EngineInvariantError } from '../errors';
import { emit } from '../log/log';
import { queuePlayerTriggersForEvent } from '../state/objects';
import { gatherRuleStatics } from '../state/queries';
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
  if (count <= 0) return [];
  // "Roll that many dice plus one and ignore the lowest roll" (Pixie Guide): an ignored roll never
  // happened (CR 706.6), so the log only says it was ignored.
  const extra = gatherRuleStatics(ctx).filter(
    (entry) => entry.static.kind === 'rollsExtraDie' && entry.controllerId === playerId,
  ).length;
  const rolls = Array.from({ length: count + extra }, () => 1 + ctx.rng.nextInt(sides));
  const ignored = new Set<number>();
  for (let i = 0; i < extra; i++) {
    const kept = rolls.flatMap((roll, index) => (ignored.has(index) ? [] : [{ roll, index }]));
    ignored.add(kept.reduce((low, each) => (each.roll < low.roll ? each : low)).index);
  }
  for (const [index, result] of rolls.entries())
    emit(
      ctx,
      'dieRolled',
      {
        player: playerId,
        source: sourceName,
        sides,
        result,
        ...(ignored.has(index) ? { ignored: true } : {}),
      },
      playerId,
    );
  const kept = rolls.filter((_, index) => !ignored.has(index));
  queuePlayerTriggersForEvent(
    ctx,
    'rollsDice',
    playerId,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { naturals: kept },
  );
  for (const result of kept)
    queuePlayerTriggersForEvent(
      ctx,
      'rollsDice',
      playerId,
      result,
      undefined,
      undefined,
      undefined,
      undefined,
      { naturals: [result], eachDie: true },
    );
  return kept;
}
