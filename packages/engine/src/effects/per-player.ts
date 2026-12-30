/**
 * Instructions every player follows, or that act once for each player: "each player loses half
 * their life, then discards half the cards in their hand" (Fraying Omnipotence), "for each player,
 * choose a creature card in that player's graveyard" (Ghouls' Night Out), and forage (CR 701.61).
 */
import type { Effect } from '../cards/ability';
import type { Selector } from '../cards/selector';
import { selectMatches } from '../cards/selector';
import type { GameGen } from '../decisions';
import { noop } from '../exits';
import type { ObjectId } from '@mtg/shared';
import { plainOption, playerOption, pickOf } from '../present';
import {
  createTokenGroups,
  discardCard,
  moveObjects,
  movePermanentsToGraveyard,
} from '../state/objects';
import {
  canBeSacrificed,
  cardZoneCandidate,
  opponentsOf,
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
import { loseLife, type EffectSource } from './resolve';

const cardMatches = (
  ctx: GameContext,
  source: EffectSource,
  card: EngineCardObject,
  filter: Selector,
): boolean =>
  selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
    cardId: source.cardId,
    controllerId: source.controllerId,
  });

/** `count` different cards of `cards`, all of them when that is no choice. */
function* pickSeveral<T extends EngineCardObject | EnginePermanent>(
  ctx: GameContext,
  player: EnginePlayerState,
  cards: readonly T[],
  count: number,
  ask: { prompt: string; type: string; verb: string },
): GameGen<T[]> {
  if (cards.length <= count) return [...cards];
  const chosen: T[] = [];
  while (chosen.length < count) {
    const card = yield* chooseCard<T>(ctx, {
      player: player.id,
      prompt: `${ask.prompt}${pickOf(chosen.length, count)}`,
      cards: cards.filter((candidate) => !chosen.includes(candidate)),
      type: ask.type,
      verb: ask.verb,
    });
    if (card === null) break;
    chosen.push(card);
  }
  return chosen;
}

/**
 * "Each player loses a third of their life, then discards a third of the cards in their hand, then
 * …" (Pox): one part at a time for every player, each player's share read as that part begins.
 */
export function* eachPlayerLosesFraction(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'eachPlayerLosesFraction' }>,
): GameGen<void> {
  const share = (whole: number): number =>
    Math[effect.round === 'up' ? 'ceil' : 'floor'](Math.max(0, whole) / effect.divisor);
  const affected = (): EnginePlayerState[] =>
    playersInApnapOrder(ctx).filter(
      (player) =>
        effect.scope === undefined ||
        (effect.scope === 'you') === (player.id === source.controllerId),
    );
  for (const part of effect.parts) {
    if (part === 'life') {
      const losses = affected().map((player) => [player, share(player.life)] as const);
      for (const [player, amount] of losses) if (amount > 0) loseLife(ctx, player, amount);
      continue;
    }
    if (part === 'hand') {
      const discards: [EnginePlayerState, EngineCardObject[]][] = [];
      for (const player of affected())
        discards.push([
          player,
          yield* pickSeveral(ctx, player, player.hand, share(player.hand.length), {
            prompt: `${source.name}: choose a card to discard`,
            type: 'discard',
            verb: 'Discard',
          }),
        ]);
      for (const [player, cards] of discards)
        for (const card of cards)
          if (player.hand.includes(card)) yield* discardCard(ctx, card, player.id);
      continue;
    }
    const sacrificed: EnginePermanent[] = [];
    for (const player of affected()) {
      const pool = ctx.state.battlefield.filter(
        (perm) => perm.controllerId === player.id && matchesSelector(ctx, perm, part, source),
      );
      sacrificed.push(
        ...(yield* pickSeveral(
          ctx,
          player,
          pool.filter((perm) => canBeSacrificed(ctx, perm)),
          share(pool.length),
          {
            prompt: `${source.name}: choose a permanent to sacrifice`,
            type: 'sacrifice',
            verb: 'Sacrifice',
          },
        )),
      );
    }
    yield* movePermanentsToGraveyard(ctx, sacrificed, 'sacrifice');
  }
}

/** "Each player discards all the cards in their hand, then creates that many …" (Awaken the Erstwhile). */
export function* eachPlayerDiscardsHandForTokens(
  ctx: GameContext,
  effect: Extract<Effect, { op: 'eachPlayerDiscardsHandForTokens' }>,
): GameGen<EnginePermanent[]> {
  const discarded: { id: EnginePlayerState['id']; count: number }[] = [];
  for (const player of playersInApnapOrder(ctx)) {
    const hand = [...player.hand];
    for (const card of hand)
      if (player.hand.includes(card)) yield* discardCard(ctx, card, player.id);
    discarded.push({ id: player.id, count: hand.length });
  }
  return yield* createTokenGroups(
    ctx,
    discarded.map(({ id, count }) => ({ id, tokens: [{ spec: effect.spec, count }] })),
  );
}

/**
 * One matching card from each named graveyard, chosen by its owner or by you, all put onto the
 * battlefield together under your control. `any`: one card from among all graveyards.
 */
export function* graveyardCardsUnderYourControl(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'graveyardCardsUnderYourControl' }>,
): GameGen<void> {
  const owners =
    effect.whose === 'opponents' ? opponentsOf(ctx, source.controllerId) : playersInApnapOrder(ctx);
  const pools =
    effect.whose === 'any'
      ? [{ chooser: source.controllerId, cards: owners.flatMap((player) => player.graveyard) }]
      : owners.map((player) => ({
          chooser: effect.chooser === 'owner' ? player.id : source.controllerId,
          cards: player.graveyard,
        }));
  const chosen: EngineCardObject[] = [];
  for (const { chooser, cards } of pools) {
    const eligible = cards.filter((card) => cardMatches(ctx, source, card, effect.filter));
    const card =
      eligible.length <= 1
        ? (eligible[0] ?? null)
        : yield* chooseCard(ctx, {
            player: chooser,
            prompt: `${source.name}: choose a card in a graveyard to put onto the battlefield`,
            cards: eligible,
            type: 'chooseCard',
            verb: 'Choose',
          });
    if (card !== null) chosen.push(card);
  }
  yield* moveObjects(ctx, chosen, {
    zone: 'battlefield',
    controllerId: source.controllerId,
    ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
  });
}

/** "Return a creature card put into a graveyard this way to the battlefield under your control". */
export function* returnDestroyedCard(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'returnDestroyedCard' }>,
  destroyed: ReadonlySet<ObjectId>,
): GameGen<void> {
  const cards = ctx.state.players
    .flatMap((player) => player.graveyard)
    .filter(
      (card) =>
        card.leftBattlefieldObjectId !== undefined &&
        destroyed.has(card.leftBattlefieldObjectId) &&
        cardMatches(ctx, source, card, effect.filter),
    );
  const card =
    cards.length <= 1
      ? (cards[0] ?? null)
      : yield* chooseCard(ctx, {
          player: source.controllerId,
          prompt: `${source.name}: choose a card put into a graveyard this way`,
          cards,
          type: 'chooseCard',
          verb: 'Return',
        });
  if (card === null) return;
  const [returned] = yield* moveObjects(ctx, [card], {
    zone: 'battlefield',
    controllerId: source.controllerId,
    ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
  });
  if (effect.sacrificeAtYourNextEndStep !== true || returned?.zone !== 'battlefield') return;
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    targetId: returned.cardId,
    targetObjectId: returned.id,
    when: 'endStep',
    player: 'you',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'sacrifice', target: 'triggerObject' }],
      description: `Sacrifice ${returned.name}`,
    },
    expiry: 'onFire',
  });
}

/**
 * "If you sacrificed a creature this way, you may return another permanent card from your graveyard
 * to the battlefield" (Rise of the Witch-king): another card than those sacrificed.
 */
export function* mayReturnAnotherCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  to: { zone: 'hand' | 'battlefield'; filter: Selector },
  sacrificed: readonly EnginePermanent[],
): GameGen<void> {
  const gone = new Set(sacrificed.map((perm) => perm.id));
  const where = to.zone === 'hand' ? 'to your hand' : 'to the battlefield';
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may return another card from your graveyard ${where}`,
    cards: player.graveyard.filter(
      (candidate) =>
        (candidate.leftBattlefieldObjectId === undefined ||
          !gone.has(candidate.leftBattlefieldObjectId)) &&
        cardMatches(ctx, source, candidate, to.filter),
    ),
    type: 'chooseCard',
    verb: 'Return',
    decline: { type: 'decline', description: "Don't return a card", verb: 'Decline' },
  });
  if (card === null) return;
  yield* moveObjects(ctx, [card], { zone: to.zone });
}

/**
 * Forage: exile three cards from your graveyard or sacrifice a Food (CR 701.61a). Returns whether
 * the player did; with neither possible, they did not.
 */
export function* forage(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<boolean> {
  const foods = ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === player.id &&
      matchesSelector(ctx, perm, { kind: 'subtype', value: 'Food' }, source) &&
      canBeSacrificed(ctx, perm),
  );
  const ways: ('exile' | 'sacrifice')[] = [
    ...(player.graveyard.length >= 3 ? (['exile'] as const) : []),
    ...(foods.length > 0 ? (['sacrifice'] as const) : []),
  ];
  if (ways.length === 0) {
    noop(ctx, 'forage', 'nothingQualifies');
    return false;
  }
  let way = ways[0];
  if (ways.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: choose how to forage`,
      options: ways.map((one) =>
        plainOption({
          type: 'forage',
          description:
            one === 'exile' ? 'Exile three cards from your graveyard' : 'Sacrifice a Food',
          verb: one === 'exile' ? 'Exile three cards' : 'Sacrifice a Food',
          role: 'affirm',
        }),
      ),
    };
    way = ways[outcome.index];
  }
  if (way === undefined) return false;
  if (way === 'sacrifice') {
    const food = yield* pickSeveral(ctx, player, foods, 1, {
      prompt: `${source.name}: choose a Food to sacrifice`,
      type: 'sacrifice',
      verb: 'Sacrifice',
    });
    yield* movePermanentsToGraveyard(ctx, food, 'sacrifice');
    return true;
  }
  const cards = yield* pickSeveral(ctx, player, player.graveyard, 3, {
    prompt: `${source.name}: choose a card to exile from your graveyard`,
    type: 'chooseCard',
    verb: 'Exile',
  });
  yield* moveObjects(ctx, cards, { zone: 'exile' });
  return true;
}

/** "Then choose an opponent. That player returns a card from their graveyard to their hand." */
export function* chosenOpponentReturnsCard(ctx: GameContext, source: EffectSource): GameGen<void> {
  const opponents = opponentsOf(ctx, source.controllerId);
  if (opponents.length === 0) return;
  let opponent = opponents[0]!;
  if (opponents.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: source.controllerId,
      prompt: `${source.name}: choose an opponent`,
      options: opponents.map(({ id }) =>
        playerOption(id, id, {
          type: 'choosePlayer',
          description: id,
          payload: id,
          verb: 'Choose',
        }),
      ),
    };
    opponent = opponents[outcome.index] ?? opponent;
  }
  const card = yield* chooseCard(ctx, {
    player: opponent.id,
    prompt: `${source.name}: return a card from your graveyard to your hand`,
    cards: opponent.graveyard,
    type: 'returnToHand',
    verb: 'Return',
  });
  if (card !== null) yield* moveObjects(ctx, [card], { zone: 'hand' });
}
