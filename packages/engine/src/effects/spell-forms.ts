/**
 * What one-off instants and sorceries do to the stack, to hands and to graveyards (Summary
 * Dismissal, Worldfire, Seasons Past, Dream Cache, Cosmic Rebirth, Lidless Gaze).
 */
import type { ObjectId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { createTokenGroups, moveObject, moveObjects } from '../state/objects';
import { cardZoneCandidate, opponentsOf, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { rollDice } from './dice';
import {
  counterStackObject,
  counterUnlessPays,
  findCardInAnyGraveyard,
  putFromHandOnLibraryTop,
  type EffectSource,
} from './resolve';

/** "Roll two d6 and choose one result": the chosen one, then the other. */
export function* rollTwoChooseOne(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  sides: number,
): GameGen<{ chosen: number; other: number }> {
  const [first = 1, second = 1] = rollDice(ctx, player.id, source.name, 2, sides);
  if (first === second) return { chosen: first, other: second };
  const answer = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: you rolled ${first} and ${second}. Choose one result.`,
    options: [
      { type: 'chooseResult', description: `Choose ${first} (the other is ${second})` },
      { type: 'chooseResult', description: `Choose ${second} (the other is ${first})` },
    ],
  };
  return answer.index === 1 ? { chosen: second, other: first } : { chosen: first, other: second };
}

/** Exile or counter everything named on the stack, then make a token for each one countered. */
export function* clearStack(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'clearStack' }>,
): GameGen<EnginePermanent[]> {
  const theirs = new Set(opponentsOf(ctx, player.id).map((opponent) => opponent.id));
  const own = source.resolvingStackObject?.id;
  // The top of the stack first: what is there as this resolves, never this spell itself.
  const ids = ctx.state.stack
    .filter(
      (entry) =>
        entry.id !== own &&
        (effect.whose === 'all' || theirs.has(entry.controllerId)) &&
        (effect.spellsOnly !== true || entry.kind === 'spell'),
    )
    .map((entry) => entry.id)
    .reverse();
  let countered = 0;
  for (const id of ids) {
    const entry = ctx.state.stack.find((one) => one.id === id);
    if (entry === undefined) continue;
    if (effect.exileSpells === true && entry.kind === 'spell') {
      // Exiling isn't countering: a spell that can't be countered goes too.
      ctx.state.stack.splice(ctx.state.stack.indexOf(entry), 1);
      emit(ctx, 'exile', { target: entry.description, source: source.name });
      if (entry.card !== null) yield* moveObject(ctx, entry.card, { zone: 'exile' });
      continue;
    }
    if (effect.unlessPays === undefined) yield* counterStackObject(ctx, source, id);
    else yield* counterUnlessPays(ctx, source, id, { kind: 'mana', cost: effect.unlessPays });
    if (!ctx.state.stack.some((one) => one.id === id)) countered++;
  }
  if (effect.tokenEach === undefined || countered === 0) return [];
  return yield* createTokenGroups(ctx, [
    { id: player.id, tokens: [{ spec: effect.tokenEach, count: countered }] },
  ]);
}

/** The creature card put into the graveyard last: the order of a graveyard is kept (CR 404.2). */
export function topCreatureCard(
  ctx: GameContext,
  player: EnginePlayerState,
): EngineCardObject | undefined {
  return player.graveyard.findLast((card) =>
    cardZoneCandidate(ctx, card, player.id).types.includes('Creature'),
  );
}

/** "Return any number of cards with different mana values from your graveyard to your hand." */
export function* returnDifferentManaValues(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const manaValue = (card: EngineCardObject): number =>
    cardZoneCandidate(ctx, card, player.id).manaValue ?? 0;
  const chosen: EngineCardObject[] = [];
  for (;;) {
    const taken = new Set(chosen.map(manaValue));
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: return any number of cards with different mana values. Choose one or Done.`,
      cards: player.graveyard.filter((one) => !taken.has(manaValue(one))),
      type: 'pickCard',
      verb: 'Return',
      describe: (one) => `Return ${one.name} (mana value ${manaValue(one)})`,
      decline: { type: 'decline', description: 'Return no more cards', verb: 'Done' },
    });
    if (card === null) break;
    chosen.push(card);
  }
  yield* moveObjects(ctx, chosen, { zone: 'hand' });
}

/** Worldfire: every hand and graveyard at once. */
export function* exileHandsAndGraveyards(ctx: GameContext): GameGen<void> {
  yield* moveObjects(
    ctx,
    ctx.state.players.flatMap((player) => [...player.hand, ...player.graveyard]),
    { zone: 'exile' },
  );
}

/** Dream Cache: both cards on top, or both on the bottom, in the order their owner likes. */
export function* handCardsTopOrBottom(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  if (player.hand.length === 0) return;
  const where = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: put ${count} cards from your hand on top of your library or on the bottom?`,
    options: [
      { type: 'top', description: 'Put them on top' },
      { type: 'bottom', description: 'Put them on the bottom' },
    ],
  };
  if (where.index === 0) {
    yield* putFromHandOnLibraryTop(ctx, source, player, count, true);
    return;
  }
  for (let left = Math.min(count, player.hand.length); left > 0; left--) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: put a card from your hand on the bottom (${left} left).`,
      cards: player.hand,
      type: 'putFromHand',
      verb: 'Put on bottom',
    });
    if (card === null) return;
    yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'bottom' });
  }
}

/** Cosmic Rebirth: onto the battlefield if it is cheap enough and you want it, else to your hand. */
export function* battlefieldOrHand(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  id: ObjectId | null,
  maxManaValue: number,
): GameGen<void> {
  const card = id === null ? undefined : findCardInAnyGraveyard(ctx, id);
  if (card === undefined) return;
  let put = false;
  if ((cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0) <= maxManaValue) {
    const answer = yield {
      decisionType: 'general' as const,
      player: player.id,
      prompt: `${source.name}: put ${card.name} onto the battlefield?`,
      options: [
        { type: 'accept', description: `Put ${card.name} onto the battlefield` },
        { type: 'decline', description: `Put ${card.name} into your hand` },
      ],
    };
    put = answer.index === 0;
  }
  if (put) yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: player.id });
  // An Aura with nothing to enchant stays where it was, so it wasn't put onto the battlefield.
  if (findCardInAnyGraveyard(ctx, card.id) !== undefined)
    yield* moveObject(ctx, card, { zone: 'hand' });
}

/** "Exile the top card of each player's library", then let you play those cards. */
export function* exileTopsToPlay(
  ctx: GameContext,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'exileTopsToPlay' }>,
): GameGen<void> {
  const tops = playersInApnapOrder(ctx).flatMap((one) =>
    one.hasLost ? [] : one.library.slice(0, 1),
  );
  const exiled = yield* moveObjects(ctx, tops, { zone: 'exile' });
  for (const card of exiled)
    if (card !== null && card.zone === 'exile')
      grantExiledPlay(ctx, player.id, card as EngineCardObject, effect);
}
