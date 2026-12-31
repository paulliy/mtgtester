/**
 * Tokens that are copies of a card just exiled or discarded (Ardyn, God-Pharaoh's Gift, Hashaton),
 * and group instructions made of several players' parts (Sadistic Shell Game, Oversimplify).
 */
import type { PlayerId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { ofType, selectMatches } from '../cards/selector';
import { cardCostObject, type CostObject } from '../cards/source-identity';
import type { GameGen } from '../decisions';
import { createTokensForPlayers, moveObject, movePermanentsTogether } from '../state/objects';
import {
  cardZoneCandidate,
  effectivePT,
  findObjectByCardId,
  findPermanent,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { matchesSelector } from './continuous';
import { addCounterPlacements, findCardInAnyGraveyard, type EffectSource } from './resolve';

/**
 * The card a `copyCardToken` copies, exiled first unless it was discarded. Null when there is none:
 * the exile was declined or impossible, so "if you do" does nothing.
 */
export function* cardToCopy(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'copyCardToken' }>,
  chosen: { target: string | undefined; discarded: string | undefined },
): GameGen<CostObject | null> {
  if (effect.from === 'discarded') {
    // "That card", wherever the discard or a later effect put it.
    const card =
      chosen.discarded === undefined ? undefined : findObjectByCardId(ctx, chosen.discarded);
    return card === undefined
      ? null
      : cardCostObject(card, cardZoneCandidate(ctx, card, card.ownerId));
  }
  let card: EngineCardObject | null | undefined;
  if (effect.from === 'target') {
    // "Choose up to one target creature card exiled this way" (Espers to Magicite) stays in exile.
    const exiled = ctx.state.exile.find((entry) => entry.id === chosen.target);
    if (exiled !== undefined)
      return cardCostObject(exiled, cardZoneCandidate(ctx, exiled, exiled.ownerId));
    card = chosen.target === undefined ? null : findCardInAnyGraveyard(ctx, chosen.target);
  } else {
    const zone = effect.from === 'hand' ? player.hand : player.graveyard;
    card = yield* chooseCard<EngineCardObject>(ctx, {
      player: player.id,
      prompt: `${source.name}: ${effect.optional === true ? 'you may choose' : 'choose'} a card in your ${effect.from} to exile`,
      cards: zone.filter((candidate) =>
        selectMatches(cardZoneCandidate(ctx, candidate, player.id), effect.selector!, {
          cardId: source.cardId,
          controllerId: source.controllerId,
        }),
      ),
      type: 'pickCard',
      verb: 'Exile',
      ...(effect.optional === true
        ? { decline: { type: 'decline', description: 'Exile nothing', verb: 'Decline' } }
        : {}),
    });
  }
  if (card === null || card === undefined) return null;
  const copied = cardCostObject(card, cardZoneCandidate(ctx, card, card.ownerId));
  const moved = yield* moveObject(ctx, card, { zone: 'exile' });
  return moved?.zone === 'exile' ? copied : null;
}

/**
 * "Starting with the next opponent in turn order, each player chooses a creature you don't control"
 * (Sadistic Shell Game): one after another, each seeing the choices before theirs. Several players
 * may choose the same one.
 */
export function* eachPlayerChooses(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'eachPlayerChoosesThenDestroy' }>,
): GameGen<EnginePermanent[]> {
  const order = ctx.state.turnOrder;
  const start = order.indexOf(source.controllerId as PlayerId) + 1;
  const picked = new Set<EnginePermanent>();
  for (let turn = 0; turn < order.length; turn++) {
    const id = order[(start + turn) % order.length];
    const player = ctx.state.players.find((seat) => seat.id === id);
    if (player === undefined || player.hasLost) continue;
    const pick = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: choose a creature to be destroyed`,
      cards: ctx.state.battlefield.filter((permanent) =>
        matchesSelector(ctx, permanent, effect.selector, source),
      ),
      type: 'pickCard',
      verb: 'Choose',
    });
    if (pick !== null) picked.add(pick);
  }
  return [...picked];
}

/**
 * Oversimplify: exile all creatures, then each player creates a token with +1/+1 counters equal to
 * the total power of the creatures they controlled that were exiled (as they last were).
 */
export function* exileCreaturesForTokens(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'exileCreaturesForTokens' }>,
): GameGen<void> {
  const creatures = ctx.state.battlefield
    .filter((permanent) => matchesSelector(ctx, permanent, ofType('Creature'), source))
    .map((creature) => ({ creature, power: effectivePT(ctx, creature).power }));
  const controllers = creatures.map(({ creature }) => creature.controllerId);
  yield* movePermanentsTogether(
    ctx,
    creatures.map(({ creature }) => creature),
    { zone: 'exile' },
  );
  const totals = new Map<PlayerId, number>();
  creatures.forEach(({ creature, power }, index) => {
    const controllerId = controllers[index] as PlayerId;
    if (findPermanent(ctx, creature.id) === undefined)
      totals.set(controllerId, (totals.get(controllerId) ?? 0) + power);
  });
  const created = yield* createTokensForPlayers(
    ctx,
    effect.spec,
    1,
    playersInApnapOrder(ctx)
      .filter((player) => !player.hasLost)
      .map((player) => player.id),
  );
  // Each player puts the counters on their own token, all at once.
  yield* addCounterPlacements(
    ctx,
    source,
    created.map((perm) => ({
      perm,
      counter: '+1/+1',
      count: Math.max(0, totals.get(perm.controllerId) ?? 0),
      placingPlayerId: perm.controllerId,
    })),
  );
}
