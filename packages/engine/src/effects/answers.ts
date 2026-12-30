/**
 * Instructions that ask other players for an answer (Vexing Devil, Dash Hopes) or take one card out
 * of a hand that was just seen (Vendilion Clique, Deep-Cavern Bat, Mindclaw Shaman).
 */
import type { ObjectId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { selectMatches, type Selector } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { discardCard, moveObject } from '../state/objects';
import {
  cardZoneCandidate,
  findPermanent,
  lifeBudget,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import {
  dealDamageToObject,
  drawCards,
  findCardInAnyGraveyard,
  payLife,
  type EffectSource,
} from './resolve';

const sourceOf = (source: EffectSource) => ({
  cardId: source.cardId,
  controllerId: source.controllerId,
  ...(source.id === undefined ? {} : { objectId: source.id }),
});

function* accepts(
  player: EnginePlayerState,
  prompt: string,
  yes: string,
  no: string,
): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt,
    options: [
      { type: 'accept', description: yes },
      { type: 'decline', description: no },
    ],
  };
  return answer.index === 0;
}

/**
 * "Any player may pay 5 life", "any opponent may have it deal 4 damage to them": each in turn order,
 * the later ones even after somebody did (Vexing Devil and Dash Hopes rulings). Whether anyone did.
 */
export function* playersMayPay(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'playersMayPayThen' }>,
): GameGen<boolean> {
  const asked =
    effect.who === 'any'
      ? playersInApnapOrder(ctx)
      : playersInApnapOrder(ctx).filter((player) =>
          opponentsOf(ctx, source.controllerId).some((opponent) => opponent.id === player.id),
        );
  const { pays } = effect;
  let done = false;
  for (const player of asked) {
    if (player.hasLost) continue;
    if (typeof pays === 'object' && 'damage' in pays) {
      if (
        yield* accepts(
          player,
          `${source.name}: have it deal ${pays.damage} damage to you?`,
          `Take ${pays.damage} damage`,
          'Decline',
        )
      ) {
        done = true;
        yield* dealDamageToObject(ctx, source, player.id, pays.damage);
      }
      continue;
    }
    // Half of a life total below 1 is nothing, and a player can always pay 0 life (CR 119.4).
    const amount = pays === 'halfLife' ? Math.max(0, Math.ceil(player.life / 2)) : pays.life;
    // A player can't pay life they don't have (CR 119.4).
    if (amount > 0 && lifeBudget(ctx, player).life < amount) continue;
    if (
      yield* accepts(
        player,
        `${source.name}: pay ${amount} life?`,
        `Pay ${amount} life`,
        "Don't pay",
      )
    ) {
      done = true;
      payLife(ctx, player, amount);
    }
  }
  return done;
}

/** "You may choose a nonland card from it. If you do, …" about a hand its controller just saw. */
export function* takeFromHand(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  owner: EnginePlayerState,
  effect: Extract<Effect, { op: 'takeFromHand' }>,
): GameGen<void> {
  if (effect.reveal === true)
    for (const card of owner.hand)
      emit(
        ctx,
        'revealCard',
        { player: owner.id, cardId: card.cardId, name: card.name, revealed: true },
        owner.id,
      );
  const matches = (card: EngineCardObject): boolean =>
    effect.filter === undefined ||
    selectMatches(cardZoneCandidate(ctx, card, owner.id), effect.filter, sourceOf(source));
  if (effect.take === 'castFree') {
    const allowed = effect.filter as Selector;
    const spellAllowed =
      (card: EngineCardObject) =>
      (definition: Parameters<typeof cardZoneCandidate>[3]): boolean =>
        selectMatches(
          cardZoneCandidate(ctx, card, owner.id, definition),
          allowed,
          sourceOf(source),
        );
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: you may cast a spell from ${owner.id}'s hand without paying its mana cost.`,
      cards: owner.hand.filter((one) =>
        freeCardIsCastable(ctx, one, player.id, Infinity, 0, spellAllowed(one)),
      ),
      type: 'castFree',
      verb: 'Cast for free',
      describe: (one) => `Cast ${one.name} without paying its mana cost`,
      decline: { type: 'decline', description: 'Cast no spell', verb: 'Done' },
    });
    if (card !== null)
      yield* resolveFreeCard(ctx, card, player.id, Infinity, 0, spellAllowed(card));
    return;
  }
  // CR 610.3a: once the source has left, "until it leaves" is already over and exiles nothing.
  const permanent = ctx.state.battlefield.find(
    (perm) => perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
  );
  if (effect.take === 'exileUntilSourceLeaves' && permanent === undefined) return;
  const verb = {
    exileUntilSourceLeaves: 'Exile',
    discardThenDraw: 'Discard',
    bottomThenDraw: 'Bottom',
  }[effect.take];
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may choose a card from ${owner.id}'s hand.`,
    cards: owner.hand.filter(matches),
    type: 'pickCard',
    verb,
    decline: { type: 'decline', description: 'Choose no card', verb: 'Done' },
  });
  if (chosen === null) return;
  if (effect.take === 'exileUntilSourceLeaves') {
    const exiled = yield* moveObject(ctx, chosen, { zone: 'exile' });
    if (exiled?.zone !== 'exile') return;
    (ctx.state.exiledUntilLeaves[source.cardId] ??= []).push({
      cardId: exiled.cardId,
      controllerId: owner.id,
      objectId: exiled.id,
      returnTo: 'hand',
    });
    return;
  }
  if (effect.take === 'discardThenDraw') yield* discardCard(ctx, chosen, owner.id);
  else {
    emit(
      ctx,
      'revealCard',
      { player: owner.id, cardId: chosen.cardId, name: chosen.name, revealed: true },
      owner.id,
    );
    yield* moveObject(ctx, chosen, { zone: 'library', libraryPosition: 'bottom' });
  }
  yield* drawCards(ctx, owner, 1);
}

/** "Exile target card from a graveyard. If a creature card is exiled this way, …": the matches. */
export function* exileCardMatching(
  ctx: GameContext,
  source: EffectSource,
  id: ObjectId | null,
  filters: readonly Selector[],
): GameGen<boolean[]> {
  const card = id === null ? undefined : findCardInAnyGraveyard(ctx, id);
  if (card === undefined) return filters.map(() => false);
  // What it was in the graveyard: a token copy or a double-faced card is its front there.
  const candidate = cardZoneCandidate(ctx, card, card.ownerId);
  emit(ctx, 'exile', { target: card.name, source: source.name });
  const exiled = yield* moveObject(ctx, card, { zone: 'exile' });
  return filters.map(
    (filter) => exiled?.zone === 'exile' && selectMatches(candidate, filter, sourceOf(source)),
  );
}

/** "That player sacrifices a creature of their choice. If the player can't, …" (Wasitora). */
export function* playerSacrificesCreature(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  creatures: Parameters<typeof chooseCard>[1]['cards'],
): GameGen<boolean> {
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: choose a creature to sacrifice.`,
    cards: creatures,
    type: 'sacrifice',
    verb: 'Sacrifice',
  });
  if (chosen === null) return false;
  yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
  return true;
}

/** "Deals damage to each of those creatures" about the attack that caused the trigger. */
export function* damageAttackGroup(
  ctx: GameContext,
  source: EffectSource,
  ids: readonly ObjectId[],
  amount: number,
): GameGen<void> {
  for (const id of ids)
    if (findPermanent(ctx, id) !== undefined) yield* dealDamageToObject(ctx, source, id, amount);
}

/** "… to that player or a planeswalker that player controls" (Curse of the Pierced Heart). */
export function* damagePlayerOrPlaneswalker(
  ctx: GameContext,
  source: EffectSource,
  chooser: EnginePlayerState,
  player: EnginePlayerState,
  amount: number,
): GameGen<void> {
  if (player.hasLost) return;
  const planeswalkers = ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === player.id &&
      computeCharacteristics(ctx, perm).types.includes('Planeswalker'),
  );
  const chosen =
    planeswalkers.length === 0
      ? null
      : yield* chooseCard(ctx, {
          player: chooser.id,
          prompt: `${source.name}: deal ${amount} damage to ${player.id} or a planeswalker they control.`,
          cards: planeswalkers,
          type: 'pickCard',
          verb: 'Damage',
          decline: {
            type: 'decline',
            description: `Deal the damage to ${player.id}`,
            verb: `Damage ${player.id}`,
          },
        });
  yield* dealDamageToObject(ctx, source, chosen === null ? player.id : chosen.id, amount);
}
