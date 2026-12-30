/**
 * Whole instructions of single cards that move cards for everyone or for a chosen player: Memory
 * Jar's hands set aside, Helm of Obedience's milling, Jhoira of the Ghitu's suspended card, and
 * doors locked or unlocked by an effect (Keys to the House).
 */
import type { Effect } from '../cards/ability';
import type { RoomDoor } from '../cards/spell-faces';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import {
  lockRoomDoor,
  moveObject,
  moveObjects,
  queuePlayerTriggersForEvent,
  unlockRoomDoor,
} from '../state/objects';
import { cardZoneCandidate, getDefByOracleId, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { millFound } from './library-takes';
import { discardCards, drawCards, type EffectSource } from './resolve';

/**
 * "Each player exiles all cards from their hand face down and draws seven cards. At the beginning of
 * the next end step, each player discards their hand and returns to their hand each card they
 * exiled this way" (Memory Jar). The delayed trigger remembers the exiled objects, so a card that
 * left exile in between isn't returned (CR 400.7).
 */
export function* setHandsAside(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'setHandsAside' }>,
): GameGen<void> {
  const players = playersInApnapOrder(ctx).filter((player) => !player.hasLost);
  const hands = players.flatMap((player) => player.hand);
  const exiled = yield* moveObjects(ctx, hands, { zone: 'exile', faceDown: true });
  for (const player of players)
    emit(ctx, 'exile', { target: 'their hand, face down', source: source.name }, player.id);
  for (const player of players) yield* drawCards(ctx, player, effect.draw);
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    when: 'endStep',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [
        {
          op: 'takeHandsBack',
          objectIds: exiled.flatMap((card) => (card?.zone === 'exile' ? [card.id] : [])),
        },
      ],
      description: `${source.name}: discard your hand and take back the exiled cards`,
    },
    expiry: 'onFire',
  });
}

/** The delayed half of `setHandsAside`. */
export function* takeHandsBack(
  ctx: GameContext,
  effect: Extract<Effect, { op: 'takeHandsBack' }>,
): GameGen<void> {
  for (const player of playersInApnapOrder(ctx))
    // The whole hand: there's nothing to choose.
    if (!player.hasLost)
      yield* discardCards(ctx, player, player.hand.length, undefined, () => true);
  yield* moveObjects(
    ctx,
    ctx.state.exile.filter((card) => effect.objectIds.includes(card.id)),
    { zone: 'hand' },
  );
}

/**
 * "Target opponent mills a card, then repeats this process until a creature card or X cards have
 * been put into their graveyard this way, whichever comes first. If one or more creature cards were
 * put into that graveyard this way, sacrifice this artifact and put one of them onto the
 * battlefield under your control" (Helm of Obedience). A card that a replacement sends elsewhere
 * wasn't put into the graveyard, so it stops nothing: the process then ends with the library.
 */
export function* millForCreature(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  atMost: number,
): GameGen<void> {
  const buried: EngineCardObject[] = [];
  const creatures = (): EngineCardObject[] =>
    buried.filter(
      (card) =>
        card.zone === 'graveyard' &&
        cardZoneCandidate(ctx, card, card.ownerId).types.includes('Creature'),
    );
  while (buried.length < atMost && creatures().length === 0 && player.library.length > 0)
    for (const card of yield* millFound(ctx, player, 1))
      if (card.zone === 'graveyard') buried.push(card);
  const found = creatures();
  if (found.length === 0) return;
  const self = ctx.state.battlefield.find((perm) => perm.id === source.id);
  if (self !== undefined && self.controllerId === source.controllerId)
    yield* moveObject(ctx, self, { zone: 'graveyard', reason: 'sacrifice' });
  const chosen =
    found.length === 1
      ? (found[0] as EngineCardObject)
      : yield* chooseCard(ctx, {
          player: source.controllerId,
          prompt: `${source.name}: choose a creature card to put onto the battlefield.`,
          cards: found,
          type: 'pickCard',
          verb: 'Put onto the battlefield',
        });
  if (chosen !== null)
    yield* moveObject(ctx, chosen, { zone: 'battlefield', controllerId: source.controllerId });
}

/**
 * "Lock or unlock a door of target Room you control" (Keys to the House, CR 709.5g-h): one door
 * gets or loses its unlocked designation. A face-down Room has no doors to choose.
 */
export function* turnRoomDoor(
  ctx: GameContext,
  source: EffectSource,
  room: EnginePermanent,
): GameGen<void> {
  const doors = getDefByOracleId(ctx, room.oracleId, room.name).roomDoors;
  if (doors === undefined || room.faceDown === true) return;
  const isOpen = (door: RoomDoor): boolean => room.unlockedDoors?.includes(door) === true;
  const sides = ['left', 'right'] as const;
  const outcome = yield {
    decisionType: 'general' as const,
    player: source.controllerId,
    prompt: `${source.name}: choose a door to lock or unlock.`,
    options: sides.map((door, index) => {
      const verb = `${isOpen(door) ? 'Lock' : 'Unlock'} ${doors[index]!.name}`;
      return plainOption({ type: 'chooseOption', description: verb, verb });
    }),
  };
  const door = sides[outcome.index] as RoomDoor;
  const { name } = doors[outcome.index]!;
  if (isOpen(door)) {
    lockRoomDoor(ctx, room, door);
    emit(ctx, 'doorLocked', { name, cardId: room.cardId }, source.controllerId);
    return;
  }
  const hadOneDoor = room.unlockedDoors?.length === 1;
  unlockRoomDoor(ctx, room, door);
  emit(ctx, 'doorUnlocked', { name, cardId: room.cardId }, source.controllerId);
  if (hadOneDoor) queuePlayerTriggersForEvent(ctx, 'fullyUnlocksRoom', source.controllerId);
}
