import type { EngineCardObject } from '../state/types';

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
