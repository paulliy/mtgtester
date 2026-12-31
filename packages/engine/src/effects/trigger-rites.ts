/**
 * What a few one-off triggered abilities do that nothing else does: bring an exiled creature and a
 * found land in together (Sword of Hearth and Home), turn every token into the chosen one
 * (Brudiclad), trade the tops of two libraries (Parker Luck).
 */
import type { PlayerId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { selectMatches, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { applyCopy, moveObject, moveObjects } from '../state/objects';
import { playerLifeLocked } from '../state/phasing';
import { cardZoneCandidate, opponentsOf, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { revealCard } from './library-reveal';
import { searchedLibrary } from './library-search';
import { loseLife, payLife, shuffleLibrary, type EffectSource } from './resolve';

const PERMANENT_TYPES = new Set([
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Land',
  'Planeswalker',
]);

const manaValueOf = (ctx: GameContext, card: EngineCardObject | undefined): number =>
  card === undefined ? 0 : (cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0);

const matches = (
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  card: EngineCardObject,
  filter: Selector,
): boolean =>
  selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
    cardId: source.cardId,
    controllerId: player.id,
  });

/** One card of `cards` found in a search, or none. */
const find = (
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
  what: string,
): GameGen<EngineCardObject | null> =>
  chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: search your library for ${what}.`,
    cards,
    type: 'findCard',
    verb: 'Find',
    describe: (card) => `Find ${card.name}`,
    decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
  });

/** Sword of Hearth and Home: both cards enter at once, then the library is shuffled. */
export function* exileThenSearchBoth(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  target: EnginePermanent | undefined,
  filter: Selector,
): GameGen<void> {
  const gone = target === undefined ? null : yield* moveObject(ctx, target, { zone: 'exile' });
  const found = yield* find(
    ctx,
    source,
    player,
    searchedLibrary(ctx, player).filter((card) => matches(ctx, source, player, card, filter)),
    'a basic land card',
  );
  // A token, or a commander put into the command zone instead, isn't a card in exile.
  const exiled = ctx.state.exile.find((card) => card.id === gone?.id);
  const both = [exiled, found].flatMap((card) => (card == null ? [] : [card]));
  if (both.length > 0)
    yield* moveObjects(ctx, both, { zone: 'battlefield', controllerId: player.id });
  shuffleLibrary(ctx, player);
}

/** Fishing Gear: whether the exiled top card of `owner`'s library was put onto the battlefield. */
export function* exileTopMayPut(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  owner: EnginePlayerState,
): GameGen<boolean> {
  const top = owner.library[0];
  if (top === undefined) return false;
  const moved = yield* moveObject(ctx, top, { zone: 'exile' });
  const card = ctx.state.exile.find((candidate) => candidate.id === moved?.id);
  if (
    card === undefined ||
    !cardZoneCandidate(ctx, card, card.ownerId).types.some((type) => PERMANENT_TYPES.has(type))
  )
    return false;
  const put = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: put ${card.name} onto the battlefield under your control?`,
    cards: [card],
    type: 'pickCard',
    verb: 'Put onto the battlefield',
    decline: { type: 'decline', description: `Leave ${card.name} in exile`, verb: 'Decline' },
  });
  if (put === null) return false;
  const entered = yield* moveObject(ctx, put, { zone: 'battlefield', controllerId: player.id });
  return entered?.zone === 'battlefield';
}

/** Brudiclad: the chosen token's copiable values, on each other token the player controls. */
export function* tokensCopyChosenToken(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const tokens = ctx.state.battlefield.filter(
    (permanent) => permanent.isToken && permanent.controllerId === player.id,
  );
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may choose a token. Each other token you control becomes a copy of it.`,
    cards: tokens,
    type: 'pickPermanent',
    verb: 'Choose',
    decline: { type: 'decline', description: 'Choose no token', verb: 'Decline' },
  });
  if (chosen === null) return;
  for (const token of tokens) if (token.id !== chosen.id) applyCopy(ctx, token, chosen, {});
}

/** Doomsday Excruciator: everything above the bottom `keep` cards of each library, face down. */
export function* exileLibrariesDownTo(ctx: GameContext, keep: number): GameGen<void> {
  const cards = playersInApnapOrder(ctx).flatMap((player) =>
    player.hasLost ? [] : player.library.slice(0, Math.max(0, player.library.length - keep)),
  );
  if (cards.length === 0) return;
  const moved = yield* moveObjects(ctx, cards, { zone: 'exile', faceDown: true });
  // Nobody may look at them, their owners included (CR 406.3).
  for (const card of moved) if (card?.zone === 'exile') card.faceDownVisibleTo = [];
}

/** For each opponent in turn order: they pay life to exile your top card, or you take it. */
export function* opponentsPayLifeOrYouTake(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const opponents = new Set(opponentsOf(ctx, player.id).map((one) => one.id));
  for (const opponent of playersInApnapOrder(ctx)) {
    if (!opponents.has(opponent.id) || opponent.hasLost) continue;
    const top = player.library[0];
    if (top === undefined) return;
    revealCard(ctx, player.id, top);
    const cost = manaValueOf(ctx, top);
    const payable = cost === 0 || (cost <= opponent.life && !playerLifeLocked(ctx, opponent.id));
    const answer = payable
      ? yield {
          decisionType: 'general' as const,
          player: opponent.id,
          prompt: `${source.name}: pay ${cost} life to exile ${top.name}? Otherwise ${player.id} puts it into their hand.`,
          options: [
            { type: 'payLife', description: `Pay ${cost} life` },
            { type: 'decline', description: 'Decline' },
          ],
        }
      : { index: 1 };
    if (answer.index === 0) payLife(ctx, opponent, cost);
    yield* moveObject(ctx, top, { zone: answer.index === 0 ? 'exile' : 'hand' });
  }
}

/** Parker Luck: each of two players loses life for the other's top card, then takes their own. */
export function* tradeRevealedTops(ctx: GameContext, ids: readonly string[]): GameGen<void> {
  const revealed = ids.flatMap((id) => {
    const player = ctx.state.players.find((one) => one.id === (id as PlayerId) && !one.hasLost);
    return player === undefined ? [] : [{ player, top: player.library[0] }];
  });
  for (const { player, top } of revealed) if (top !== undefined) revealCard(ctx, player.id, top);
  for (const { player } of revealed) {
    const other = revealed.find((entry) => entry.player !== player);
    const loss = manaValueOf(ctx, other?.top);
    if (loss > 0) loseLife(ctx, player, loss);
  }
  for (const { top } of revealed)
    if (top !== undefined) yield* moveObject(ctx, top, { zone: 'hand' });
}

/** Guidelight Pathmaker: onto the battlefield, or into the hand. */
export function* searchBattlefieldOrHand(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'searchBattlefieldOrHand' }>,
): GameGen<void> {
  const found = yield* find(
    ctx,
    source,
    player,
    searchedLibrary(ctx, player).filter((card) =>
      matches(ctx, source, player, card, effect.filter),
    ),
    'a card',
  );
  if (found !== null) {
    revealCard(ctx, player.id, found);
    yield* moveObject(
      ctx,
      found,
      matches(ctx, source, player, found, effect.battlefieldIf)
        ? { zone: 'battlefield', controllerId: player.id }
        : { zone: 'hand' },
    );
  }
  shuffleLibrary(ctx, player);
}

/** Lotuslight Dancers: a different card for each filter, all put into the graveyard at once. */
export function* searchOneEachToGraveyard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filters: readonly Selector[],
): GameGen<void> {
  const cards = searchedLibrary(ctx, player);
  const found: EngineCardObject[] = [];
  for (const [index, filter] of filters.entries()) {
    const card = yield* find(
      ctx,
      source,
      player,
      cards.filter((one) => !found.includes(one) && matches(ctx, source, player, one, filter)),
      `a card (${index + 1} of ${filters.length})`,
    );
    if (card !== null) found.push(card);
  }
  if (found.length > 0) yield* moveObjects(ctx, found, { zone: 'graveyard' });
  shuffleLibrary(ctx, player);
}
