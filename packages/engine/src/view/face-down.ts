import type { ObjectId } from '@mtg/shared';

import type { EngineCardObject, GameContext } from '../state/types';

/** Its controller may, and so may a player who has looked at it (CR 708.5, Spy Network). */
export function faceDownPermanentVisibleTo(
  ctx: GameContext,
  permanent: { id: ObjectId; controller: string },
  playerId: string | undefined,
): boolean {
  return (
    permanent.controller === playerId ||
    ctx.state.players
      .find(({ id }) => id === playerId)
      ?.knownFaceDownIds?.includes(permanent.id) === true
  );
}

/**
 * May this player look at this face-down exiled card (CR 406.3)? The players an effect names
 * ("you may cast that card", Gonti) when it names any, otherwise its owner (hideaway, foretell).
 */
export function faceDownExileVisibleTo(card: EngineCardObject, playerId: string): boolean {
  return card.faceDownVisibleTo !== undefined
    ? card.faceDownVisibleTo.includes(playerId)
    : card.ownerId === playerId;
}

/**
 * A card exiled face down (CR 406.3). `moveObject` sets the flag; foretold and hideaway cards are
 * also recognized directly, so a path that marks one without the flag still fails closed.
 */
export function isExiledFaceDown(card: EngineCardObject | undefined): boolean {
  return (
    card !== undefined &&
    (card.exiledFaceDown === true ||
      card.foretold !== undefined ||
      card.attachedToCardId !== undefined)
  );
}
