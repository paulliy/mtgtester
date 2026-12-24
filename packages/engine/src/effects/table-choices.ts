/** Effects about the players around the table: the seat to your right, the top of each library. */
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption, playerOption } from '../present';
import { changeController, moveObjects } from '../state/objects';
import { playersInApnapOrder } from '../state/queries';
import type { EnginePermanent, EnginePlayerState, GameContext } from '../state/types';
import { playersInTurnOrderFrom } from '../targets/per-player';
import { revealCard } from './library-reveal';
import type { EffectSource } from './resolve';

/** "The player to your right gains control of ~": play passes to the left, so the player before. */
export function playerToRightGainsControl(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  permanent: EnginePermanent,
): void {
  const newController = playersInTurnOrderFrom(ctx, controller.id).at(-1);
  if (newController === undefined || newController === permanent.controllerId) return;
  changeController(ctx, permanent, newController);
  emit(ctx, 'gainControl', { source: source.name, target: permanent.name, newController });
}

/**
 * "Each player reveals the top card of their library. You may put the revealed cards into their
 * owners' graveyards" (Dakra Mystic). True when `controller` did.
 */
export function* mayPutTopsIntoGraveyards(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
): GameGen<boolean> {
  const revealed = playersInApnapOrder(ctx).flatMap((player) => {
    const card = player.hasLost ? undefined : player.library[0];
    if (card === undefined) return [];
    revealCard(ctx, player.id, card);
    return [card];
  });
  if (revealed.length === 0) return false;
  const outcome = yield {
    decisionType: 'general',
    player: controller.id,
    prompt: `${source.name}: put the revealed cards (${revealed.map((card) => card.name).join(', ')}) into their owners' graveyards?`,
    options: [
      plainOption({
        type: 'putIntoGraveyard',
        description: 'Put the revealed cards into their owners’ graveyards',
        verb: 'Put into graveyards',
        role: 'affirm',
      }),
      plainOption({
        type: 'decline',
        description: 'Leave them, and each player draws a card',
        verb: 'Each player draws',
        role: 'decline',
      }),
    ],
  };
  if (outcome.index !== 0) return false;
  yield* moveObjects(ctx, revealed, { zone: 'graveyard' });
  return true;
}

/** "Choose a player with the most life or tied for most life" (The Black Gate). */
export function* choosePlayerWithMostLife(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
): GameGen<EnginePlayerState> {
  const living = ctx.state.players.filter((player) => !player.hasLost);
  const most = Math.max(...living.map((player) => player.life));
  const tied = living.filter((player) => player.life === most);
  if (tied.length <= 1) return tied[0] ?? controller;
  const outcome = yield {
    decisionType: 'general',
    player: controller.id,
    prompt: `${source.name}: choose a player with the most life.`,
    options: tied.map((player) =>
      playerOption(player.id, player.id, {
        type: 'choosePlayer',
        description: player.id,
        verb: 'Choose',
      }),
    ),
  };
  return tied[outcome.index] ?? tied[0]!;
}
