/**
 * Cards milled or exiled from a library that the same instruction goes on to use: "you mill that
 * many cards. You may put any number of … cards from among them into your hand" (Nashi), "exile the
 * top X cards of their library. You may cast any number of spells … from among them" (Kotis), and
 * searches of another player's library (Bribery).
 */
import type { Effect } from '../cards/ability';
import { selectMatches, type Selector } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { cardOption, plainOption } from '../present';
import { moveObject, moveObjects, spellManaValue } from '../state/objects';
import { cardZoneCandidate, getDefByOracleId } from '../state/queries';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';
import { chooseCard } from './choose';
import { searchedLibrary } from './library-search';
import { findObjectById, millBatch, shuffleLibrary, type EffectSource } from './resolve';

/**
 * Mill `count` cards. A milled card is found in the public zone it moved to, as the new object
 * (CR 701.17c).
 */
export function* millFound(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
): GameGen<EngineCardObject[]> {
  const found: EngineCardObject[] = [];
  for (const top of millBatch(ctx, player, count)) {
    const moved = yield* moveObject(ctx, top, { zone: 'graveyard' });
    if (
      moved !== null &&
      moved.zone !== 'library' &&
      moved.zone !== 'hand' &&
      moved.zone !== 'battlefield'
    )
      found.push(moved as EngineCardObject);
    emit(ctx, 'mill', { player: player.id, cardId: top.cardId, name: top.name }, player.id);
  }
  return found;
}

const matching = (
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
  filter: Selector,
): EngineCardObject[] =>
  cards.filter(
    (card) =>
      findObjectById(ctx, card.id) === card &&
      selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
        cardId: source.cardId,
        controllerId: player.id,
      }),
  );

/** "Mill a card. If a land card is milled this way, …" (Old Rutstein): the branches that apply. */
export function* millThen(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'millThen' }>,
  count: number,
): GameGen<Effect[]> {
  const milled = yield* millFound(ctx, player, count);
  return effect.branches
    .filter(({ filter }) => matching(ctx, source, player, milled, filter).length > 0)
    .flatMap(({ effects }) => effects);
}

/**
 * "Mill four cards. You may put a land card from among them into your hand." Returns the effects
 * that follow from what was, or was not, taken.
 */
export function* millThenTake(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'millThenReturnMilledCard' }>,
  count: number,
  /** Asked once there is a card to take: whether its price was paid. */
  pay: () => GameGen<boolean>,
): GameGen<Effect[]> {
  const eligible = matching(
    ctx,
    source,
    player,
    yield* millFound(ctx, player, count),
    effect.filter,
  );
  if (effect.mayPay !== undefined && (eligible.length === 0 || !(yield* pay()))) return [];
  const toBattlefield = effect.to === 'battlefield';
  const where = toBattlefield ? 'onto the battlefield' : 'into your hand';
  const ask = (cards: readonly EngineCardObject[], mayDecline: boolean) =>
    chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: ${toBattlefield ? 'put a card milled this way onto the battlefield' : 'return a card milled this way to your hand'}`,
      cards,
      type: toBattlefield ? 'pickCard' : 'returnToHand',
      verb: toBattlefield ? 'Put onto the battlefield' : 'Return',
      describe: (card) =>
        toBattlefield ? `Put ${card.name} onto the battlefield` : `Return ${card.name}`,
      ...(mayDecline
        ? {
            decline: {
              type: 'returnToHand',
              description: `Don't put ${effect.pick === undefined ? 'a card' : 'another card'} ${where}`,
              verb: 'Decline',
            },
          }
        : {}),
    });
  const chosen: EngineCardObject[] = [];
  if (effect.pick === 'all') chosen.push(...eligible);
  else if (effect.pick === 'any') {
    for (;;) {
      const card = yield* ask(
        eligible.filter((candidate) => !chosen.includes(candidate)),
        true,
      );
      if (card === null) break;
      chosen.push(card);
    }
  } else if (effect.oneEach !== undefined) {
    // "A Saga card and/or a land card" (Eivor): at most one for each.
    for (const kind of effect.oneEach) {
      const card = yield* ask(
        matching(ctx, source, player, eligible, kind).filter((entry) => !chosen.includes(entry)),
        effect.optional === true,
      );
      if (card !== null) chosen.push(card);
    }
  } else {
    const card = yield* ask(eligible, effect.optional === true);
    if (card !== null) chosen.push(card);
  }
  const { ifPut } = effect;
  const took =
    ifPut !== undefined && matching(ctx, source, player, chosen, ifPut.filter).length > 0;
  if (toBattlefield)
    yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: player.id });
  else for (const card of chosen) yield* moveObject(ctx, card, { zone: 'hand' });
  if (chosen.length === 0 && effect.otherwise !== undefined) return effect.otherwise;
  if (ifPut === undefined) return [];
  return took ? ifPut.then : (ifPut.else ?? []);
}

/**
 * "Exile the top X cards of their library. You may cast any number of spells with mana value X or
 * less from among them without paying their mana costs" / "… then put a creature card from among
 * them onto the battlefield under your control" (Lord of the Void).
 */
export function* exileTopThenUse(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  owner: EnginePlayerState,
  effect: Extract<Effect, { op: 'exileTopThenUse' }>,
  count: number,
  maxManaValue: number,
): GameGen<void> {
  const moved = yield* moveObjects(ctx, owner.library.slice(0, Math.max(0, count)), {
    zone: 'exile',
  });
  const exiled = moved.filter((card): card is EngineCardObject => card?.zone === 'exile');
  const usable = (): EngineCardObject[] =>
    matching(ctx, source, controller, exiled, effect.filter).filter((card) =>
      ctx.state.exile.includes(card),
    );
  if (effect.use === 'battlefield') {
    const card = yield* chooseCard(ctx, {
      player: controller.id,
      prompt: `${source.name}: put a card from among them onto the battlefield under your control.`,
      cards: usable(),
      type: 'pickCard',
      verb: 'Put onto the battlefield',
      describe: (card) => `Put ${card.name} onto the battlefield`,
    });
    if (card !== null)
      yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: controller.id });
    return;
  }
  // Each spell is cast, onto the stack, before the next is chosen (CR 608.2g).
  for (;;) {
    const eligible = usable().filter(
      (card) =>
        spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined) <=
          maxManaValue && freeCardIsCastable(ctx, card, controller.id),
    );
    if (eligible.length === 0) break;
    const outcome = yield {
      decisionType: 'general',
      player: controller.id,
      prompt: `${source.name}: cast any number of the exiled spells without paying their mana costs. Choose one or Done.`,
      options: [
        ...eligible.map((card) =>
          cardOption(ctx, card, {
            type: 'castFree',
            description: `Cast ${card.name} without paying its mana cost`,
            verb: 'Cast for free',
          }),
        ),
        plainOption({ type: 'decline', description: 'Cast no more spells', verb: 'Done' }),
      ],
    };
    const chosen = eligible[outcome.index];
    if (chosen === undefined) break;
    yield* resolveFreeCard(ctx, chosen, controller.id);
  }
  if (effect.restToGraveyard === true)
    yield* moveObjects(
      ctx,
      exiled.filter((card) => ctx.state.exile.includes(card)),
      { zone: 'graveyard' },
    );
}

/**
 * "Search target opponent's library for a creature card and put that card onto the battlefield under
 * your control. Then that player shuffles." (Bribery): a stated quality, so finding nothing is
 * allowed (CR 701.23b).
 */
export function* searchOpponentLibrary(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  owner: EnginePlayerState,
  filter: Selector,
): GameGen<void> {
  const card = yield* chooseCard(ctx, {
    player: controller.id,
    prompt: `${source.name}: search ${owner.id}'s library for a card to put onto the battlefield.`,
    cards: matching(ctx, source, controller, searchedLibrary(ctx, controller, owner), filter),
    type: 'findCard',
    verb: 'Put onto the battlefield',
    describe: (card) => `Put ${card.name} onto the battlefield`,
    decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
  });
  if (card !== null)
    yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: controller.id });
  shuffleLibrary(ctx, owner);
}
