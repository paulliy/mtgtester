/** Turning a face-down permanent face up (CR 708.7), by its special action or by an effect. */
import type { PlayerId } from '@mtg/shared';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { queueTriggersForObject } from '../state/objects';
import { getDefByOracleId } from '../state/queries';
import type { EnginePermanent, GameContext } from '../state/types';
import { placeCountersOn } from './resolve';

/** `faceDownCostPaid`: it was turned up for its own morph or disguise cost, not for its mana cost. */
export function* turnPermanentFaceUp(
  ctx: GameContext,
  perm: EnginePermanent,
  playerId: PlayerId,
  faceDownCostPaid: boolean,
  /** The X paid to turn it face up (CR 107.3). */
  x?: number,
): GameGen<void> {
  // CR 708.8: it keeps its status, counters and damage, and does not enter the battlefield.
  perm.faceDown = false;
  if (x !== undefined) perm.turnedUpForX = x;
  delete perm.manifested;
  delete perm.faceDownWard;
  ctx.state.effects = ctx.state.effects.filter(
    (entry) => entry.whileFaceDown !== true || entry.targetObjectIds?.includes(perm.id) !== true,
  );
  const faceUp = getDefByOracleId(ctx, perm.oracleId, perm.name);
  perm.name = faceUp.name;
  emit(ctx, 'turnedFaceUp', { name: perm.name, cardId: perm.cardId }, playerId);
  // Megamorph (CR 702.37b): turned up for its megamorph cost, it gets a +1/+1 counter; and
  // "as it is turned face up" counters (Hooded Hydra) are there before any trigger sees it.
  if (faceUp.faceDownVariant === 'megamorph' && faceDownCostPaid)
    yield* placeCountersOn(ctx, perm, '+1/+1', 1);
  for (const [counter, count] of Object.entries(faceUp.asTurnedFaceUpCounters ?? {}))
    yield* placeCountersOn(ctx, perm, counter, count);
  queueTriggersForObject(ctx, 'turnedFaceUp', perm);
}
