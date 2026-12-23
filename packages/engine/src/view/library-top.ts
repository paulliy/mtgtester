import { gatherRuleStatics } from '../state/queries';
import type { EngineCardObject, GameContext } from '../state/types';

/** Only identities a current rules effect allows this player to see. */
export function visibleLibraryTops(
  ctx: GameContext,
  viewerId: string,
): { player: string; card: EngineCardObject }[] {
  const statics = gatherRuleStatics(ctx);
  const viewer = ctx.state.players.find((player) => player.id === viewerId);
  return ctx.state.players.flatMap((player) => {
    const top = player.library[0];
    const visible = statics.some(
      (entry) =>
        entry.controllerId === player.id &&
        (entry.static.kind === 'revealTopLibrary' ||
          (entry.static.kind === 'lookTopLibrary' && player.id === viewerId)),
    );
    const looked = viewer?.knownLibraryTops?.some(
      (entry) => entry.owner === player.id && entry.objectId === top?.id,
    );
    return top !== undefined && (visible || looked === true)
      ? [{ player: player.id, card: top }]
      : [];
  });
}
