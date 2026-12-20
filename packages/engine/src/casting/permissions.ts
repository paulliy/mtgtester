import type { CardDefinition } from '../cards/definition';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';

/** CR 903.8: ordinary command-zone casting permission belongs to the designated owner. */
export function mayCastCommanderFromCommand(
  player: EnginePlayerState,
  card: EngineCardObject,
): boolean {
  return (
    card.zone === 'command' &&
    card.ownerId === player.id &&
    card.isCommander &&
    player.commanderCardIds.includes(card.cardId)
  );
}

/**
 * A graveyard card that "gains flashback until end of turn" with "the flashback cost equal to its
 * mana cost" (Snapcaster Mage, Past in Flames; CR 702.34a): its definition gains that one
 * graveyard alternative cost, exiled as it leaves the stack like any flashback spell. A card with
 * no mana cost has no flashback cost to pay, so it gains nothing castable.
 */
export function withTemporaryFlashback(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
): CardDefinition {
  if (
    card.zone !== 'graveyard' ||
    ctx.state.temporaryFlashback?.[card.cardId] !== true ||
    def.manaCost === null
  )
    return def;
  return {
    ...def,
    alternativeCasts: [
      ...(def.alternativeCasts ?? []),
      {
        kind: 'nonMana',
        from: 'graveyard',
        manaCost: def.manaCost,
        exileOnResolution: true,
        description: 'Flashback (its mana cost, until end of turn)',
      },
    ],
  };
}
