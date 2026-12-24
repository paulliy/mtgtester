/**
 * Venturing into the dungeon (CR 309, 701.49) and the initiative (CR 726).
 *
 * A dungeon card is brought in from outside the game, so a player's dungeon is not a card object:
 * it is the dungeon's name, the room their venture marker is on, and an id that its room abilities
 * carry as their source. Both mechanics' inherent triggered abilities are queued here, like the
 * monarch's (CR 725.2).
 */
import type { PlayerId } from '@mtg/shared';
import type { Ability, Effect } from '../cards/ability';
import { DUNGEONS, roomAbility, type Dungeon, type DungeonRoom } from '../cards/dungeons';
import type { GameGen } from '../decisions';
import { computeCharacteristics } from '../effects/continuous';
import { debug, emit } from '../log/log';
import { plainOption } from '../present';
import { gatherRuleStatics } from './queries';
import type { EnginePlayerState, GameContext } from './types';

export const THE_INITIATIVE = 'The Initiative';

/** The dungeon a player is in and the room their venture marker is on. */
export function dungeonPosition(
  player: EnginePlayerState,
): { dungeon: Dungeon; room: DungeonRoom } | undefined {
  const at = player.dungeon;
  if (at === undefined) return undefined;
  const dungeon = DUNGEONS.find((entry) => entry.name === at.name);
  const room = dungeon?.rooms.find((entry) => entry.name === at.room);
  if (dungeon === undefined || room === undefined)
    throw new Error(`engine bug: no room ${at.room} in dungeon ${at.name}`);
  return { dungeon, room };
}

/** "Room abilities of dungeons you own trigger an additional time", once for each such ability. */
function additionalRoomTriggers(ctx: GameContext, playerId: PlayerId): number {
  let copies = gatherRuleStatics(ctx).filter(
    (entry) =>
      entry.static.kind === 'roomAbilitiesTriggerAdditionalTime' && entry.controllerId === playerId,
  ).length;
  for (const perm of ctx.state.battlefield)
    if (perm.controllerId === playerId)
      copies += computeCharacteristics(ctx, perm).additionalRoomTriggers ?? 0;
  return copies;
}

/** Put the venture marker on `room` of the player's dungeon, which triggers it (CR 309.4c). */
function enterRoom(
  ctx: GameContext,
  player: EnginePlayerState,
  dungeon: Dungeon,
  room: DungeonRoom,
): void {
  const id = player.dungeon?.id ?? `dungeon-${ctx.state.nextObjectNum++}`;
  player.dungeon = { id, name: dungeon.name, room: room.name };
  emit(
    ctx,
    'ventured',
    { player: player.id, dungeon: dungeon.name, room: room.name, text: room.text },
    player.id,
  );
  const times = 1 + additionalRoomTriggers(ctx, player.id);
  for (let i = 0; i < times; i++)
    ctx.state.pendingTriggers.push({
      controllerId: player.id,
      sourceCardId: id,
      sourceOracleId: '' as never,
      sourceName: dungeon.name,
      ability: roomAbility(room),
    });
}

/** The dungeon card leaves the game, which completes it (CR 309.7). */
function completeDungeon(ctx: GameContext, player: EnginePlayerState): void {
  const at = player.dungeon;
  if (at === undefined) return;
  delete player.dungeon;
  emit(ctx, 'dungeonCompleted', { player: player.id, dungeon: at.name }, player.id);
}

/**
 * "Venture into the dungeon", or "venture into Undercity" with `named` (CR 701.49). The quality
 * matters only to a player who isn't in a dungeon: anyone else just moves on (701.49d).
 */
export function* ventureIntoDungeon(
  ctx: GameContext,
  player: EnginePlayerState,
  sourceName: string,
  named?: string,
): GameGen<void> {
  if (player.hasLost) return;
  const at = dungeonPosition(player);
  if (at !== undefined && at.room.leadsTo.length > 0) {
    const next = at.dungeon.rooms.filter((room) => at.room.leadsTo.includes(room.name));
    let index = 0;
    if (next.length > 1)
      index = (yield {
        decisionType: 'general',
        player: player.id,
        prompt: `${sourceName}: choose the next room of ${at.dungeon.name}.`,
        options: next.map((room) =>
          plainOption({
            type: 'chooseOption',
            description: `${room.name}: ${room.text}`,
            verb: `${room.name}: ${room.text}`,
          }),
        ),
      }).index;
    enterRoom(ctx, player, at.dungeon, next[index] as DungeonRoom);
    return;
  }
  // Venturing from the bottommost room completes that dungeon first (CR 701.49c).
  completeDungeon(ctx, player);
  const choices = DUNGEONS.filter((dungeon) =>
    named === undefined ? dungeon.onlyByName !== true : dungeon.name === named,
  );
  let index = 0;
  if (choices.length > 1)
    index = (yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${sourceName}: choose a dungeon to enter.`,
      options: choices.map((dungeon) =>
        plainOption({
          type: 'chooseOption',
          description: `${dungeon.name} (${(dungeon.rooms[0] as DungeonRoom).name}: ${(dungeon.rooms[0] as DungeonRoom).text})`,
          verb: `Enter ${dungeon.name}`,
        }),
      ),
    }).index;
  const dungeon = choices[index];
  if (dungeon === undefined) throw new Error(`engine bug: no dungeon named ${named}`);
  enterRoom(ctx, player, dungeon, dungeon.rooms[0] as DungeonRoom);
}

/**
 * CR 309.6: a dungeon whose venture marker is on the bottommost room leaves the game once no room
 * ability of it is waiting to go on the stack or still on it.
 */
export function removeFinishedDungeons(ctx: GameContext): boolean {
  let acted = false;
  for (const player of ctx.state.players) {
    const at = player.dungeon;
    if (at === undefined || (dungeonPosition(player)?.room.leadsTo.length ?? 0) > 0) continue;
    if (
      ctx.state.pendingTriggers.some((trigger) => trigger.sourceCardId === at.id) ||
      ctx.state.stack.some((entry) => entry.sourceCardId === at.id)
    )
      continue;
    completeDungeon(ctx, player);
    acted = true;
  }
  return acted;
}

function queueInitiativeTrigger(
  ctx: GameContext,
  controllerId: PlayerId,
  effect: Effect,
  description: string,
  eventPlayerId?: PlayerId,
): void {
  const ability: Ability = { kind: 'triggered', targets: [], effects: [effect], description };
  ctx.state.pendingTriggers.push({
    controllerId,
    sourceCardId: 'initiative',
    sourceOracleId: '' as never,
    sourceName: THE_INITIATIVE,
    ability,
    ...(eventPlayerId === undefined ? {} : { scope: { eventPlayerId } }),
  });
  debug(ctx, 'stack', `initiative trigger queued: ${controllerId}: ${description}`);
}

const VENTURE_INTO_UNDERCITY: Effect = { op: 'ventureIntoDungeon', dungeon: 'Undercity' };

/** A player takes the initiative, which triggers even if they already had it (CR 726.5). */
export function takeInitiative(ctx: GameContext, playerId: PlayerId): void {
  ctx.state.initiativePlayerId = playerId;
  emit(ctx, 'initiative', { player: playerId }, playerId);
  queueInitiativeTrigger(
    ctx,
    playerId,
    VENTURE_INTO_UNDERCITY,
    'Whenever you take the initiative, venture into Undercity',
  );
}

/** "At the beginning of the upkeep of the player who has the initiative" (CR 726.2). */
export function queueInitiativeUpkeepTrigger(ctx: GameContext): void {
  const holder = ctx.state.initiativePlayerId;
  if (holder === undefined || holder !== ctx.state.currentTurnPlayer) return;
  queueInitiativeTrigger(
    ctx,
    holder,
    VENTURE_INTO_UNDERCITY,
    'At the beginning of your upkeep, venture into Undercity',
  );
}

/**
 * "Whenever one or more creatures a player controls deal combat damage to the player who has the
 * initiative, the controller of those creatures takes the initiative": one trigger for each such
 * controller, controlled by the player who had it (CR 726.2).
 */
export function queueInitiativeDamageTriggers(
  ctx: GameContext,
  holder: PlayerId,
  controllers: Iterable<PlayerId>,
): void {
  for (const controllerId of controllers)
    queueInitiativeTrigger(
      ctx,
      holder,
      { op: 'takeInitiative', player: 'eventPlayer' },
      `${controllerId}'s creatures dealt combat damage to you, so ${controllerId} takes the initiative`,
      controllerId,
    );
}
