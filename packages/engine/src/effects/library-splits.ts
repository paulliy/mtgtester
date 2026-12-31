/**
 * Cards from a library that two players sort between them: piles (CR 700.3), searches an opponent
 * splits (Gifts Ungiven), clashes (CR 701.30), and looking at a few cards that each go somewhere
 * different (Telling Time).
 */
import type { PlayerId } from '@mtg/shared';
import type { Effect } from '../cards/ability';
import { selectMatches, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { cardOption, counted, plainOption, presentedSource } from '../present';
import { moveObjects, playerById, spellManaValue } from '../state/objects';
import { gatherRuleStatics, getDefByOracleId, playersInApnapOrder } from '../state/queries';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';
import { offBattlefieldCandidate } from '../targets/legality';
import { chooseCard } from './choose';
import { revealCard } from './library-reveal';
import { searchedLibrary } from './library-search';
import { chooseOpponentForSharedEffect, type EffectSource } from './resolve';

const namesOf = (cards: readonly EngineCardObject[]): string =>
  cards.length === 0 ? 'no cards' : cards.map((card) => card.name).join(', ');

/**
 * "Reveal the top five cards of your library. An opponent separates those cards into two piles. Put
 * one pile into your hand and the other into your graveyard." (Fact or Fiction). A pile may be
 * empty (CR 700.3a). With `faceDown` the cards aren't revealed: whoever separates them sees them
 * all, and whoever chooses sees one pile and only how many cards the other has.
 */
export function* pilesFromTop(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: Extract<Effect, { op: 'pilesFromTop' }>,
  count: number,
): GameGen<void> {
  const cards = controller.library.slice(0, Math.max(0, count));
  if (effect.faceDown !== true) for (const card of cards) revealCard(ctx, controller.id, card);
  if (cards.length === 0) return;
  const opponent = yield* chooseOpponentForSharedEffect(
    ctx,
    source,
    controller.id,
    effect.separator === 'opponent' ? 'to separate the cards into two piles' : 'to choose a pile',
  );
  if (opponent === null) return;
  const [separator, chooser] =
    effect.separator === 'opponent' ? [opponent, controller.id] : [controller.id, opponent];
  const names =
    effect.faceDown === true ? ['face-down pile', 'face-up pile'] : ['pile 1', 'pile 2'];
  const first: EngineCardObject[] = [];
  while (first.length < cards.length) {
    const card = yield* chooseCard(ctx, {
      player: separator,
      prompt: `${source.name}: choose cards for the ${names[0] as string} (${namesOf(first)} so far). The rest are the ${names[1] as string}.`,
      cards: cards.filter((candidate) => !first.includes(candidate)),
      type: 'pile1',
      verb: `Put in ${names[0] as string}`,
      decline: { type: 'done', description: 'Finish the piles', verb: 'Done' },
    });
    if (card === null) break;
    first.push(card);
  }
  const piles = [first, cards.filter((card) => !first.includes(card))] as const;
  const shown = (index: 0 | 1): string =>
    effect.faceDown === true && index === 0
      ? `${piles[0].length} ${piles[0].length === 1 ? 'card' : 'cards'}`
      : namesOf(piles[index]);
  const outcome = yield {
    decisionType: 'general',
    player: chooser,
    prompt: `${source.name}: choose the pile that goes to ${chooser === controller.id ? 'your' : `${controller.id}'s`} hand. The other goes to the graveyard.`,
    presentationSource: presentedSource(ctx, source),
    options: ([0, 1] as const).map((index) =>
      plainOption({
        type: 'choosePile',
        description: `Choose ${effect.faceDown === true ? 'the ' : ''}${names[index] as string}: ${shown(index)}`,
        verb: `Choose ${names[index] as string}`,
      }),
    ),
  };
  const toHand = outcome.index === 1 ? 1 : 0;
  yield* moveObjects(ctx, [...piles[toHand]], { zone: 'hand' });
  yield* moveObjects(ctx, [...piles[toHand === 1 ? 0 : 1]], { zone: 'graveyard' });
}

/**
 * "Search your library for up to four cards with different names and reveal them. Target opponent
 * chooses two of those cards. Put the chosen cards into your graveyard and the rest into your
 * hand." (Gifts Ungiven). With no more cards found than the opponent chooses, all are chosen. The
 * shuffle is an effect of its own.
 */
export function* opponentSplitsSearch(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'opponentSplitsSearch' }>,
  targeted: PlayerId | null,
): GameGen<void> {
  const library = searchedLibrary(ctx, player);
  const facts = (card: EngineCardObject) => offBattlefieldCandidate(ctx, card, player.id);
  const same = (a: EngineCardObject, b: EngineCardObject): boolean =>
    effect.different === 'names'
      ? a.name === b.name
      : effect.different === 'powers' && facts(a).power === facts(b).power;
  const matches = (card: EngineCardObject, filter: Selector): boolean =>
    selectMatches(facts(card), filter, { cardId: source.cardId, controllerId: player.id });
  const found: EngineCardObject[] = [];
  while (found.length < effect.max) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: search your library for ${effect.exact === true ? '' : 'up to '}${counted(effect.max, 'card')} (${namesOf(found)} so far).`,
      cards: library
        .filter(
          (candidate) =>
            !found.includes(candidate) &&
            matches(candidate, effect.filter) &&
            !found.some((other) => same(other, candidate)),
        )
        .sort((a, b) => a.name.localeCompare(b.name) || a.cardId.localeCompare(b.cardId)),
      type: 'findCard',
      verb: 'Choose',
      // An unrestricted quantity must be found in full (CR 701.23d).
      ...(effect.exact === true
        ? {}
        : { decline: { type: 'findNothing', description: 'Find no more cards', verb: 'Done' } }),
    });
    if (card === null) break;
    found.push(card);
  }
  for (const card of found) revealCard(ctx, player.id, card);
  if (found.length === 0) return;
  const opponent =
    effect.target === undefined
      ? yield* chooseOpponentForSharedEffect(ctx, source, player.id, 'to choose from the cards')
      : targeted;
  if (opponent === null) return;
  const chosen: EngineCardObject[] = found.length <= effect.opponentChooses ? [...found] : [];
  while (chosen.length < Math.min(effect.opponentChooses, found.length)) {
    const card = yield* chooseCard(ctx, {
      player: opponent,
      prompt: `${source.name}: choose ${effect.opponentChooses === 1 ? 'a card' : `${effect.opponentChooses} cards`} to go to ${player.id}'s ${effect.chosen}.`,
      cards: found.filter((candidate) => !chosen.includes(candidate)),
      type: 'chooseFound',
      verb: 'Choose',
    });
    if (card === null) break;
    chosen.push(card);
  }
  const rest = found.filter((card) => !chosen.includes(card));
  for (const [cards, place] of [
    [chosen, effect.chosen],
    [rest, effect.others],
  ] as const) {
    // "Shuffle the chosen cards into your library": they never left it.
    if (place === 'library') continue;
    yield* moveObjects(
      ctx,
      [...cards],
      place === 'battlefieldTapped'
        ? { zone: 'battlefield', controllerId: player.id, entersTapped: true }
        : { zone: place },
    );
  }
}

/**
 * Clash with an opponent (CR 701.30): both reveal their top card, then each leaves it on top or puts
 * it on the bottom. True when `player`'s card had the greater mana value; a player with no card to
 * reveal doesn't win.
 */
export function* clash(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
): GameGen<boolean> {
  const opponent = yield* chooseOpponentForSharedEffect(ctx, source, playerId, 'to clash with');
  if (opponent === null) return false;
  const revealed = playersInApnapOrder(ctx)
    .filter((player) => player.id === playerId || player.id === opponent)
    .map((player) => ({ player, card: player.library[0] }));
  const value = (id: PlayerId): number => {
    const card = revealed.find((entry) => entry.player.id === id)?.card;
    return card === undefined
      ? -1
      : spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined);
  };
  for (const { player, card } of revealed) if (card !== undefined) revealCard(ctx, player.id, card);
  const won = value(playerId) > value(opponent);
  const toBottom: { player: EnginePlayerState; card: EngineCardObject }[] = [];
  for (const { player, card } of revealed) {
    if (card === undefined) continue;
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: clash. Put ${card.name} on the top or bottom of your library?`,
      presentationSource: presentedSource(ctx, source),
      options: (['top', 'bottom'] as const).map((place) =>
        cardOption(ctx, card, {
          viewerId: player.id,
          type: place === 'top' ? 'keepOnTop' : 'putOnBottom',
          description:
            place === 'top' ? `Keep ${card.name} on top` : `Put ${card.name} on the bottom`,
          verb: place === 'top' ? 'Keep on top' : 'Put on the bottom',
        }),
      ),
    };
    if (outcome.index === 1) toBottom.push({ player, card });
  }
  for (const { player, card } of toBottom) {
    player.library.splice(player.library.indexOf(card), 1);
    player.library.push(card);
  }
  emit(ctx, 'clash', { player: playerId, opponent, won, source: source.name }, playerId);
  return won;
}

/**
 * "Look at the top three cards of your library. Put one of those cards into your hand, one on top of
 * your library, and one on the bottom of your library." (Telling Time). With too few cards, the
 * places are filled in the order written.
 */
export function* splitTopCards(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'splitTopCards' }>,
): GameGen<void> {
  const remaining = player.library.slice(0, effect.places.length);
  for (const place of effect.places) {
    const where = {
      hand: 'into your hand',
      graveyard: 'into your graveyard',
      libraryTop: 'on top of your library',
      libraryBottom: 'on the bottom of your library',
    }[place];
    const card =
      remaining.length === 1
        ? (remaining[0] as EngineCardObject)
        : yield* chooseCard(ctx, {
            player: player.id,
            prompt: `${source.name}: choose the card to put ${where}.`,
            cards: remaining,
            type: 'putFromTop',
            verb: `Put ${where}`,
          });
    if (card === null) return;
    remaining.splice(remaining.indexOf(card), 1);
    if (place === 'hand' || place === 'graveyard') yield* moveObjects(ctx, [card], { zone: place });
    else {
      player.library.splice(player.library.indexOf(card), 1);
      if (place === 'libraryTop') player.library.unshift(card);
      else player.library.push(card);
    }
  }
}

/** Any number of the player's hand cards, in the order chosen. */
/**
 * One coin flip (CR 705.2), and whether it was won. Each "If you would flip a coin, instead flip two
 * coins and ignore one" (Krark's Thumb) doubles the coins, and the player ignores all but one.
 */
export function* flipCoin(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<boolean> {
  const doublings = gatherRuleStatics(ctx).filter(
    (entry) => entry.static.kind === 'flipsTwoCoins' && entry.controllerId === player.id,
  ).length;
  const flips = Array.from({ length: 2 ** doublings }, () => ctx.rng.nextInt(2) === 0);
  const wins = flips.filter((won) => won).length;
  if (wins === flips.length || wins === 0) return wins > 0;
  const outcome = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: ${wins} of ${flips.length} coin flips won. Choose the one that counts.`,
    options: [
      plainOption({
        type: 'keepFlip',
        description: 'Keep a flip you won',
        verb: 'Win the flip',
        role: 'affirm',
      }),
      plainOption({
        type: 'keepFlip',
        description: 'Keep a flip you lost',
        verb: 'Lose the flip',
        role: 'decline',
      }),
    ],
  };
  return outcome.index === 0;
}

/** "Reveal any number of artifact cards in your hand" (Metalworker): how many were revealed. */
export function* revealAnyFromHand(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<number> {
  const matching = player.hand.filter((card) =>
    selectMatches(offBattlefieldCandidate(ctx, card, player.id), filter, {
      cardId: source.cardId,
      controllerId: player.id,
    }),
  );
  const shown: EngineCardObject[] = [];
  while (shown.length < matching.length) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: reveal any number of cards (${shown.length} chosen).`,
      cards: matching.filter((candidate) => !shown.includes(candidate)),
      type: 'reveal',
      verb: 'Reveal',
      decline: { type: 'done', description: 'Reveal no more cards', verb: 'Done' },
    });
    if (card === null) break;
    shown.push(card);
  }
  for (const card of shown) revealCard(ctx, player.id, card);
  return shown.length;
}

export function* chooseAnyFromHand(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
  verb: 'discard' | 'exile' = 'discard',
): GameGen<EngineCardObject[]> {
  const Verb = verb === 'discard' ? 'Discard' : 'Exile';
  const chosen: EngineCardObject[] = [];
  for (;;) {
    const card = yield* chooseCard(ctx, {
      player: playerId,
      prompt: `${source.name}: ${verb} any number of cards (${chosen.length} chosen).`,
      cards: playerById(ctx, playerId).hand.filter((candidate) => !chosen.includes(candidate)),
      type: verb,
      verb: Verb,
      decline: { type: 'done', description: `${Verb} no more cards`, verb: 'Done' },
    });
    if (card === null) return chosen;
    chosen.push(card);
  }
}
