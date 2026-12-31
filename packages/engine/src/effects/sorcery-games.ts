/**
 * What one-off sorceries do with a library, a die or a coin: searches an opponent has a say in
 * (Emergent Ultimatum), luck pressed until it runs out (Dance with Calamity, Fiery Gambit), secret
 * votes (Mob Verdict), and life bid in turn (Pain's Reward).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { anyOf, not, ofType, selectMatches, type Selector } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { canPay, parseManaCost, withX } from '../mana/cost';
import { counted, plainOption } from '../present';
import { moveObject, moveObjects, movePermanentsToGraveyard, playerById } from '../state/objects';
import {
  allowanceFor,
  canBeSacrificed,
  cardZoneCandidate,
  isCreaturePermanent,
  lifeBudget,
  manaSourcesFor,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { playersInTurnOrderFrom } from '../targets/per-player';
import { permanentManaValue } from '../targets/legality';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { rollDice } from './dice';
import { bottomCards, revealCard, revealFromTopUntil } from './library-reveal';
import { searchedLibrary } from './library-search';
import { flipCoin } from './library-splits';
import {
  dealDamageToObject,
  destroySimultaneously,
  drawCards,
  gainLife,
  loseLife,
  payManaCost,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import { BASIC_LAND, chooseNumber, enterTogether, findLands, type ActTools } from './sorcery-acts';
import {
  ask,
  cardMatches,
  chooseAny,
  choosePlayerOf,
  creaturesOf,
  livingPlayer,
  manaValueOf,
  mayCastFree,
} from './trigger-gambits';
import { castVotes, finishVoting } from './votes';

/** Effects this module carries out. */
export type SorceryGameEffect = Extract<
  Effect,
  {
    op:
      | 'alternatePicks'
      | 'bidLife'
      | 'burnOrPlayTop'
      | 'castOneTheyOffer'
      | 'destroyThenBasics'
      | 'doublingCoinDuel'
      | 'exileOneOfEachType'
      | 'flipChosenTimes'
      | 'flipUntilStopped'
      | 'opponentPicksFromLibrary'
      | 'opponentsPickReturns'
      | 'pressLuckThenCast'
      | 'putLandsFromHandAndGraveyard'
      | 'returnSomeAtRandom'
      | 'revealForCreatureAndLand'
      | 'revealNamesakeOntoBattlefield'
      | 'revealRandomThenDamage'
      | 'rollAtMost'
      | 'rollDifferentResults'
      | 'rollEvensAndOdds'
      | 'searchBasicsPerPower'
      | 'searchBothOpponentSplits'
      | 'searchLibraryIntoGraveyard'
      | 'searchSharingLegendColor'
      | 'searchThenCastFree'
      | 'secretVerdict'
      | 'shuffleThenPlayTop'
      | 'temptingLandSearch'
      | 'tradeForRevealed'
      | 'tradeForCostlierArtifact'
      | 'votesDrawOrDamage'
      | 'ultimatumSearch'
      | 'wildOrFree';
  }
>;

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const PERMANENT_CARD = not(anyOf(ofType('Instant'), ofType('Sorcery')));

const inExile = (ctx: GameContext, moved: readonly ({ id: string } | null)[]): EngineCardObject[] =>
  moved.flatMap((card) => ctx.state.exile.find((one) => one.id === card?.id) ?? []);

const picked = (player: PlayerId, card: EngineCardObject) => ({ card, controllerId: player });

/** One card of a library, or none: a search for a stated kind of card may always fail. */
export function* findCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  what: string,
  matches: (card: EngineCardObject) => boolean,
): GameGen<EngineCardObject | null> {
  return yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: search your library for ${what}`,
    cards: searchedLibrary(ctx, player).filter(matches),
    type: 'findCard',
    verb: 'Find',
    decline: { type: 'decline', description: 'Find nothing', verb: 'Find nothing' },
  });
}

/** Cast any number of these, one after another. */
function* castAnyFree(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
): GameGen<void> {
  let left = [...cards];
  for (;;) {
    left = left.filter((card) => ctx.state.exile.includes(card));
    const card: EngineCardObject | null = yield* chooseCard<EngineCardObject>(ctx, {
      player: player.id,
      prompt: `${source.name}: cast a card without paying its mana cost?`,
      cards: left.filter((one) => freeCardIsCastable(ctx, one, player.id)),
      type: 'castFree',
      verb: 'Cast for free',
      describe: (one) => `Cast ${one.name} without paying its mana cost`,
      decline: { type: 'stopCasting', description: 'Cast no more', verb: 'Done' },
    });
    if (card === null) return;
    left = left.filter((one) => one !== card);
    yield* resolveFreeCard(ctx, card, player.id);
  }
}

/** You search, each opponent may, and you search again for each who did; then all of them shuffle. */
function* temptingLandSearch(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const land = (card: EngineCardObject): boolean => cardMatches(ctx, source, card, LAND);
  const first = yield* findCard(ctx, source, player, 'a land card', land);
  if (first !== null) yield* enterTogether(ctx, [picked(player.id, first)]);
  const searched: EnginePlayerState[] = [];
  const found: { card: EngineCardObject; controllerId: PlayerId }[] = [];
  for (const opponent of opponentsOf(ctx, player.id)) {
    const answer = yield* ask(
      opponent.id,
      `${source.name}: search for a land card? ${player.id} searches for another if you do.`,
      ['Search your library', "Don't search"],
    );
    if (answer !== 0) continue;
    searched.push(opponent);
    const card = yield* findCard(ctx, source, opponent, 'a land card', land);
    if (card !== null) found.push(picked(opponent.id, card));
  }
  yield* enterTogether(ctx, found);
  if (searched.length > 0) {
    const more = yield* findLands(ctx, source, player, LAND, searched.length);
    yield* enterTogether(
      ctx,
      more.map((card) => picked(player.id, card)),
    );
  }
  for (const one of [player, ...searched]) shuffleLibrary(ctx, one);
}

function* searchSharingLegendColor(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const colors = new Set(
    creaturesOf(ctx, player.id)
      .map((perm) => computeCharacteristics(ctx, perm))
      .filter(({ supertypes }) => supertypes.includes('Legendary'))
      .flatMap((one) => one.colors),
  );
  const card = yield* findCard(
    ctx,
    source,
    player,
    'a card that shares a color with a legendary creature you control',
    (one) => cardZoneCandidate(ctx, one, player.id).colors.some((color) => colors.has(color)),
  );
  if (card !== null) {
    revealCard(ctx, player.id, card);
    yield* moveObject(ctx, card, { zone: 'hand' });
  }
  shuffleLibrary(ctx, player);
}

/** Transmute Artifact: the sacrifice's mana value is its last on the battlefield. */
function* tradeForCostlierArtifact(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const given = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: sacrifice an artifact`,
    cards: ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === player.id &&
        computeCharacteristics(ctx, perm).types.includes('Artifact'),
    ),
    type: 'sacrifice',
    verb: 'Sacrifice',
  });
  if (given === null) return;
  const worth = permanentManaValue(ctx, given);
  yield* movePermanentsToGraveyard(ctx, [given], 'sacrifice');
  const card = yield* findCard(ctx, source, player, 'an artifact card', (one) =>
    cardMatches(ctx, source, one, ofType('Artifact')),
  );
  if (card !== null) {
    const difference = manaValueOf(ctx, card) - worth;
    const enters = difference <= 0 || (yield* mayPayGeneric(ctx, source, player, difference));
    if (enters) yield* enterTogether(ctx, [picked(player.id, card)]);
    else yield* moveObject(ctx, card, { zone: 'graveyard' });
  }
  shuffleLibrary(ctx, player);
}

function* mayPayGeneric(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  n: number,
): GameGen<boolean> {
  const { cost } = parseManaCost('{X}' as never);
  if (cost === null) return false;
  const price = withX(cost, n);
  const payable = canPay(
    price,
    player.manaEntries,
    manaSourcesFor(ctx, player.id),
    allowanceFor(ctx, player.id, { kind: 'other' }),
    lifeBudget(ctx, player),
  );
  if (!payable) return false;
  const answer = yield* ask(player.id, `${source.name}: pay {${n}}?`, [`Pay {${n}}`, "Don't pay"]);
  if (answer !== 0) return false;
  yield* payManaCost(ctx, player, price);
  return true;
}

/** Each player's votes for one of `choices`, from `first` on; votes stay secret until all are in. */
function* tally(
  ctx: GameContext,
  source: EffectSource,
  first: PlayerId,
  choicesOf: (voter: PlayerId) => readonly string[],
  secret: boolean,
): GameGen<string[]> {
  const cast: { voter: PlayerId; choice: string }[] = [];
  for (const voter of playersInTurnOrderFrom(ctx, first)) {
    const choices = choicesOf(voter);
    if (choices.length === 0) continue;
    const votes = yield* castVotes(
      ctx,
      voter,
      `${source.name}: vote for ${choices.join(' or ')}.`,
      choices.map((choice) =>
        plainOption({
          type: 'vote',
          description: `Vote for ${choice}`,
          verb: `Vote for ${choice}`,
        }),
      ),
    );
    for (const vote of votes) {
      const choice = choices[vote] as string;
      cast.push({ voter, choice });
      if (!secret) emit(ctx, 'vote', { source: source.name, voter, name: choice }, voter);
    }
  }
  if (secret)
    for (const { voter, choice } of cast)
      emit(ctx, 'vote', { source: source.name, voter, name: choice }, voter);
  finishVoting(ctx, first, cast);
  return cast.map(({ choice }) => choice);
}

function* wildOrFree(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const votes = yield* tally(ctx, source, player.id, () => ['wild', 'free'], false);
  const wild = votes.filter((vote) => vote === 'wild').length;
  if (wild > 0) {
    const { hits } = revealFromTopUntil(ctx, player.id, wild, (card) =>
      cardMatches(ctx, source, card, CREATURE),
    );
    yield* enterTogether(
      ctx,
      hits.map((card) => picked(player.id, card)),
    );
    shuffleLibrary(ctx, player);
  }
  const free = votes.length - wild;
  if (free === 0) return;
  const cards = yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: put up to ${counted(free, 'permanent card')} from your hand onto the battlefield`,
    cards: player.hand.filter((card) => cardMatches(ctx, source, card, PERMANENT_CARD)),
    type: 'pickCard',
    verb: 'Put onto the battlefield',
    done: 'Put no more',
    most: free,
  });
  yield* enterTogether(
    ctx,
    cards.map((card) => picked(player.id, card)),
  );
}

function* pressLuckThenCast(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  total: number,
): GameGen<void> {
  shuffleLibrary(ctx, player);
  const exiled: EngineCardObject[] = [];
  let sum = 0;
  while (player.library.length > 0) {
    const more = yield* pressOn(
      player.id,
      `${source.name}: exile the top card of your library? Total mana value ${sum} of ${total}.`,
      'Exile the top card',
    );
    if (!more) break;
    for (const card of inExile(ctx, [
      yield* moveObject(ctx, player.library[0]!, { zone: 'exile' }),
    ])) {
      exiled.push(card);
      sum += manaValueOf(ctx, card);
    }
  }
  if (sum <= total) yield* castAnyFree(ctx, source, player, exiled);
}

function* secretVerdict(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  damage: number,
): GameGen<void> {
  const votes = yield* tally(
    ctx,
    source,
    player.id,
    (voter) =>
      playersInApnapOrder(ctx)
        .filter((one) => !one.hasLost && one.id !== voter)
        .map((one) => one.id),
    true,
  );
  const received = (id: string): number => votes.filter((vote) => vote === id).length;
  const hit = opponentsOf(ctx, player.id).flatMap((opponent) => {
    const amount = damage * received(opponent.id);
    return amount === 0
      ? []
      : [
          opponent.id as unknown as ObjectId,
          ...creaturesOf(ctx, opponent.id).map((one) => one.id),
        ].map((id) => ({ id, amount }));
  });
  for (const { id, amount } of hit) yield* dealDamageToObject(ctx, source, id, amount);
  yield* drawCards(ctx, player, received(player.id));
}

function* votesDrawOrDamage(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  damage: number,
): GameGen<void> {
  const votes = yield* tally(ctx, source, player.id, () => ['truth', 'consequences'], true);
  const truth = votes.filter((vote) => vote === 'truth').length;
  yield* drawCards(ctx, player, truth);
  const opponents = opponentsOf(ctx, player.id);
  const unlucky = opponents[opponents.length === 0 ? 0 : ctx.rng.nextInt(opponents.length)];
  const amount = damage * (votes.length - truth);
  if (unlucky !== undefined && amount > 0)
    yield* dealDamageToObject(ctx, source, unlucky.id as never, amount);
}

/**
 * An offer to go on that comes round again and again. Not `ask`: a bot always takes 'accept' over
 * 'decline', so it would never stop. It has no preference between these two.
 */
function* pressOn(player: PlayerId, prompt: string, goOn: string): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: [
      { type: 'pressOn', description: goOn },
      { type: 'stopThere', description: 'Stop' },
    ],
  };
  return answer.index === 0;
}

/** Game of Chaos: whoever gained from a flip says whether there is another, for twice as much. */
function* doublingCoinDuel(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  rival: EnginePlayerState,
): GameGen<void> {
  // Forty flips in, every further flip only makes the same totals longer to write.
  for (let stakes = 1; stakes < 2 ** 40; stakes *= 2) {
    const won = yield* flipCoin(ctx, source, player);
    const [winner, loser] = won ? [player, rival] : [rival, player];
    if (won) {
      yield* gainLife(ctx, winner, stakes);
      loseLife(ctx, loser, stakes);
    } else {
      loseLife(ctx, loser, stakes);
      yield* gainLife(ctx, winner, stakes);
    }
    const again = yield* pressOn(
      winner.id,
      `${source.name}: ${player.id} has ${player.life} life, ${rival.id} has ${rival.life}. Flip again for ${stakes * 2}?`,
      'Flip again',
    );
    if (!again) return;
  }
}

function* opponentsPickReturns(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<void> {
  const chosen: EngineCardObject[] = [];
  for (const id of playersInTurnOrderFrom(ctx, player.id)) {
    if (id === player.id) continue;
    const card = yield* chooseCard(ctx, {
      player: id,
      prompt: `${source.name}: choose a card in ${player.id}'s graveyard. It returns to the battlefield.`,
      cards: player.graveyard.filter(
        (one) => !chosen.includes(one) && cardMatches(ctx, source, one, filter),
      ),
      type: 'pickCard',
      verb: 'Choose',
    });
    if (card !== null) chosen.push(card);
  }
  yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: player.id });
}

/** Squee's Revenge. Past twenty flips no one wins them all, so that is the highest offered. */
function* flipChosenTimes(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  drawPerFlip: number,
): GameGen<void> {
  const times =
    (yield* chooseNumber(player.id, `${source.name}: choose how many times to flip`, 20)) ?? 0;
  for (let n = 0; n < times; n++) if (!(yield* flipCoin(ctx, source, player))) return;
  yield* drawCards(ctx, player, times * drawPerFlip);
}

function* flipUntilStopped(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'flipUntilStopped' }>,
  tools: ActTools,
): GameGen<void> {
  let won = 0;
  do {
    if (!(yield* flipCoin(ctx, source, player))) return;
    won++;
  } while (
    yield* pressOn(player.id, `${source.name}: ${won} flips won. Flip again?`, 'Flip again')
  );
  for (const [n, reward] of [effect.one, effect.two, effect.three].entries())
    if (won > n) yield* tools.run(reward);
}

/** Memories Returning: you, them, you, them, and the last is yours. */
function* alternatePicks(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  let left = player.library.slice(0, count);
  for (const card of left) revealCard(ctx, player.id, card);
  let rival: EnginePlayerState | undefined;
  for (let turn = 0; left.length > 0; turn++) {
    const mine = turn % 2 === 0;
    if (!mine)
      rival ??= yield* choosePlayerOf(
        player.id,
        `${source.name}: choose an opponent`,
        opponentsOf(ctx, player.id),
      );
    const chooser = mine ? player : rival;
    if (chooser === undefined) return;
    const card: EngineCardObject | null = yield* chooseCard<EngineCardObject>(ctx, {
      player: chooser.id,
      prompt: mine
        ? `${source.name}: put a card into your hand`
        : `${source.name}: put a card on the bottom of ${player.id}'s library`,
      cards: left,
      type: 'pickCard',
      verb: mine ? 'Put into hand' : 'Put on the bottom',
    });
    if (card === null) return;
    left = left.filter((one) => one !== card);
    yield* moveObject(
      ctx,
      card,
      mine ? { zone: 'hand' } : { zone: 'library', libraryPosition: 'bottom' },
    );
  }
}

function* shuffleThenPlayTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  ifLand: Effect[],
  tools: ActTools,
): GameGen<void> {
  shuffleLibrary(ctx, player);
  const top = player.library[0];
  if (top === undefined) return;
  revealCard(ctx, player.id, top);
  if (!cardMatches(ctx, source, top, LAND)) {
    yield* mayCastFree(ctx, source, player, top);
    return;
  }
  const answer = yield* ask(player.id, `${source.name}: put ${top.name} onto the battlefield?`, [
    `Put ${top.name} onto the battlefield`,
    'Leave it',
  ]);
  if (answer !== 0) return;
  yield* enterTogether(ctx, [picked(player.id, top)]);
  yield* tools.run(ifLand);
}

function* revealNamesake(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: reveal a card in your hand. It enters if a permanent has the same name.`,
    cards: player.hand,
    type: 'pickCard',
    verb: 'Reveal',
  });
  if (card === null) return;
  revealCard(ctx, player.id, card);
  if (
    cardMatches(ctx, source, card, PERMANENT_CARD) &&
    ctx.state.battlefield.some((perm) => perm.faceDown !== true && perm.name === card.name)
  )
    yield* enterTogether(ctx, [picked(player.id, card)]);
}

function* destroyThenBasics(
  ctx: GameContext,
  source: EffectSource,
  target: EnginePermanent,
): GameGen<void> {
  const land = computeCharacteristics(ctx, target).types.includes('Land');
  const player = playerById(ctx, target.controllerId);
  const destroyed = yield* destroySimultaneously(ctx, source, [target], false);
  const most = land && destroyed.length > 0 ? 2 : 1;
  const answer = yield* ask(
    player.id,
    `${source.name}: search for ${most === 2 ? 'up to two basic land cards' : 'a basic land card'}?`,
    ['Search your library', "Don't search"],
  );
  if (answer !== 0) return;
  const lands = yield* findLands(ctx, source, player, BASIC_LAND, most);
  yield* enterTogether(
    ctx,
    lands.map((card) => ({ ...picked(player.id, card), tapped: true })),
  );
  shuffleLibrary(ctx, player);
}

function* searchLibraryIntoGraveyard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  owner: EnginePlayerState,
  effect: Extract<Effect, { op: 'searchLibraryIntoGraveyard' }>,
): GameGen<void> {
  const wanted = (card: EngineCardObject): boolean =>
    effect.what === 'creature'
      ? cardMatches(ctx, source, card, CREATURE)
      : /(?:^|\n)flashback\b/i.test(card.oracleText);
  const found = yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: search ${owner.id}'s library for up to ${effect.count} cards`,
    cards: searchedLibrary(ctx, player, owner).filter(wanted),
    type: 'findCard',
    verb: 'Find',
    done: 'Find no more',
    most: effect.count,
  });
  yield* moveObjects(ctx, found, { zone: 'graveyard' });
  shuffleLibrary(ctx, owner);
}

function* opponentPicksFromLibrary(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  kinds: readonly Selector[],
): GameGen<void> {
  for (const card of player.library) revealCard(ctx, player.id, card);
  const rival = yield* choosePlayerOf(
    player.id,
    `${source.name}: choose the opponent who picks your cards`,
    opponentsOf(ctx, player.id),
  );
  if (rival === undefined) return;
  const chosen: EngineCardObject[] = [];
  for (const kind of kinds) {
    const card = yield* chooseCard(ctx, {
      player: rival.id,
      prompt: `${source.name}: choose a card from ${player.id}'s library for their hand`,
      cards: player.library.filter(
        (one) => !chosen.includes(one) && cardMatches(ctx, source, one, kind),
      ),
      type: 'pickCard',
      verb: 'Choose',
    });
    if (card !== null) chosen.push(card);
  }
  yield* moveObjects(ctx, chosen, { zone: 'hand' });
  shuffleLibrary(ctx, player);
}

function* returnSomeAtRandom(
  ctx: GameContext,
  player: EnginePlayerState,
  ids: readonly ObjectId[],
  count: number,
): GameGen<void> {
  const cards = player.graveyard.filter((card) => ids.includes(card.id));
  ctx.rng.shuffle(cards);
  yield* moveObjects(ctx, cards.slice(0, count), {
    zone: 'battlefield',
    controllerId: player.id,
  });
  yield* moveObjects(ctx, cards.slice(count), { zone: 'library', libraryPosition: 'bottom' });
}

/** Pain's Reward, Illicit Auction: raised in turn until the high bid goes all the way round. */
function* bidLife(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'bidLife' }>,
  tools: ActTools,
): GameGen<void> {
  // Bidding isn't paying, so a bid may pass every life total: there is always a higher one on
  // offer, up to a ceiling far past anyone's life that only keeps the auction finite.
  const wealth = Math.max(0, ...ctx.state.players.map((one) => one.life));
  const ceiling = wealth + 100;
  let high = { by: player.id, bid: 0 };
  if (effect.opening === 'any')
    high.bid =
      (yield* chooseNumber(
        player.id,
        `${source.name}: open the bidding with how much life?`,
        wealth + 10,
      )) ?? 0;
  const order = playersInTurnOrderFrom(ctx, player.id);
  for (let at = 1; order[at % order.length] !== high.by; at++) {
    const bidder = order[at % order.length] as PlayerId;
    if (high.bid >= ceiling) continue;
    const bid = yield* chooseNumber(
      bidder,
      `${source.name}: ${high.by} bids ${high.bid} life. Top it?`,
      Math.min(ceiling, Math.max(wealth, high.bid) + 10),
      high.bid + 1,
      "Don't bid",
    );
    if (bid !== null) high = { by: bidder, bid };
  }
  emit(ctx, 'highBid', { player: high.by, amount: high.bid, source: source.name }, high.by);
  if (high.bid > 0) loseLife(ctx, playerById(ctx, high.by), high.bid);
  yield* tools.run(effect.then, { as: high.by });
}

function* burnOrPlayTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  target: string | null,
): GameGen<void> {
  const top = player.library[0];
  if (top === undefined) return;
  const [card] = inExile(ctx, [yield* moveObject(ctx, top, { zone: 'exile' })]);
  if (card === undefined) return;
  const amount = manaValueOf(ctx, card);
  const creature = ctx.state.battlefield.find((perm) => perm.id === target);
  if (
    creature !== undefined &&
    (yield* ask(player.id, `${source.name}: you exiled ${card.name}`, [
      `Deal ${amount} damage to ${creature.name}`,
      `You may play ${card.name} this turn`,
    ])) === 0
  ) {
    if (amount > 0) yield* dealDamageToObject(ctx, source, creature.id, amount);
    return;
  }
  grantExiledPlay(ctx, player.id, card, { until: 'endOfTurn' });
}

function* castOneTheyOffer(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  owner: EnginePlayerState,
  count: number,
): GameGen<void> {
  const offered: EngineCardObject[] = [];
  while (offered.length < count) {
    const card = yield* chooseCard(ctx, {
      player: owner.id,
      prompt: `${source.name}: choose cards from your hand to show ${player.id} (${offered.length} of ${count})`,
      cards: owner.hand.filter((one) => !offered.includes(one)),
      type: 'pickCard',
      verb: 'Choose',
    });
    if (card === null) break;
    offered.push(card);
  }
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may cast one of these without paying its mana cost`,
    cards: offered.filter((one) => freeCardIsCastable(ctx, one, player.id)),
    type: 'castFree',
    verb: 'Cast for free',
    describe: (one) => `Cast ${one.name} without paying its mana cost`,
    decline: { type: 'stopCasting', description: "Don't cast one", verb: 'Decline' },
  });
  if (card !== null) yield* resolveFreeCard(ctx, card, player.id);
}

function* revealForCreatureAndLand(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  x: number,
  fieldFrom: number,
): GameGen<void> {
  const cards = player.library.slice(0, x + 1);
  for (const card of cards) revealCard(ctx, player.id, card);
  const chosen: EngineCardObject[] = [];
  for (const [kind, what] of [
    [CREATURE, 'creature'],
    [LAND, 'land'],
  ] as const) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose a ${what} card`,
      cards: cards.filter((one) => !chosen.includes(one) && cardMatches(ctx, source, one, kind)),
      type: 'pickCard',
      verb: 'Choose',
      decline: { type: 'decline', description: `No ${what} card`, verb: 'Decline' },
    });
    if (card !== null) chosen.push(card);
  }
  const entering: EngineCardObject[] = [];
  if (x >= fieldFrom)
    for (const card of chosen)
      if (
        (yield* ask(player.id, `${source.name}: where does ${card.name} go?`, [
          'Onto the battlefield',
          'Into your hand',
        ])) === 0
      )
        entering.push(card);
  yield* enterTogether(
    ctx,
    entering.map((card) => picked(player.id, card)),
  );
  yield* moveObjects(
    ctx,
    chosen.filter((card) => !entering.includes(card)),
    { zone: 'hand' },
  );
  yield* bottomCards(
    ctx,
    cards.filter((card) => player.library.includes(card)),
  );
}

function* tradeForRevealed(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  selector: Selector,
  count: number,
): GameGen<void> {
  const mine = ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === player.id &&
      matchesSelector(ctx, perm, selector, source) &&
      canBeSacrificed(ctx, perm),
  );
  const given: EnginePermanent[] = [];
  while (given.length < Math.min(count, mine.length)) {
    const next = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: sacrifice ${count} (${given.length} chosen)`,
      cards: mine.filter((perm) => !given.includes(perm)),
      type: 'sacrifice',
      verb: 'Sacrifice',
    });
    if (next === null) break;
    given.push(next);
  }
  yield* movePermanentsToGraveyard(ctx, given, 'sacrifice');
  if (given.length === 0) return;
  const { hits, rest } = revealFromTopUntil(
    ctx,
    player.id,
    given.length,
    (card) => cardMatches(ctx, source, card, CREATURE) && cardMatches(ctx, source, card, selector),
  );
  yield* enterTogether(
    ctx,
    hits.map((card) => picked(player.id, card)),
  );
  yield* bottomCards(ctx, rest);
}

/** Up to `most` cards no two of which share a name. */
function* chooseDifferentNames(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
  most: number,
): GameGen<EngineCardObject[]> {
  return yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: find up to ${counted(most, 'card')} with different names`,
    cards,
    type: 'findCard',
    verb: 'Find',
    done: 'Find no more',
    most,
    offered: (card, chosen) => !chosen.some((one) => one.name === card.name),
  });
}

/** An opponent picks `count` of these to go into their owner's library. */
function* opponentShufflesIn(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
  count: number,
): GameGen<EngineCardObject[]> {
  const rival =
    cards.length <= count
      ? undefined
      : yield* choosePlayerOf(
          player.id,
          `${source.name}: choose the opponent who picks cards to shuffle away`,
          opponentsOf(ctx, player.id),
        );
  if (rival === undefined) return cards.length <= count ? [...cards] : [];
  const chosen: EngineCardObject[] = [];
  while (chosen.length < count) {
    const card = yield* chooseCard(ctx, {
      player: rival.id,
      prompt: `${source.name}: choose a card to shuffle into ${player.id}'s library (${chosen.length} of ${count})`,
      cards: cards.filter((one) => !chosen.includes(one)),
      type: 'pickCard',
      verb: 'Shuffle in',
    });
    if (card === null) break;
    chosen.push(card);
  }
  return chosen;
}

function* ultimatumSearch(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const found = yield* chooseDifferentNames(
    ctx,
    source,
    player,
    searchedLibrary(ctx, player).filter(
      (card) => cardZoneCandidate(ctx, card, player.id).colors.length === 1,
    ),
    3,
  );
  const exiled = inExile(ctx, yield* moveObjects(ctx, found, { zone: 'exile' }));
  const returned = yield* opponentShufflesIn(ctx, source, player, exiled, 1);
  yield* moveObjects(ctx, returned, { zone: 'library' });
  shuffleLibrary(ctx, player);
  yield* castAnyFree(
    ctx,
    source,
    player,
    exiled.filter((card) => !returned.includes(card)),
  );
}

function* searchBothOpponentSplits(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  max: number,
): GameGen<void> {
  const found = yield* chooseDifferentNames(
    ctx,
    source,
    player,
    [...searchedLibrary(ctx, player), ...player.graveyard].filter(
      (card) => cardMatches(ctx, source, card, CREATURE) && manaValueOf(ctx, card) <= max,
    ),
    4,
  );
  for (const card of found) revealCard(ctx, player.id, card);
  const returned = yield* opponentShufflesIn(ctx, source, player, found, 2);
  yield* moveObjects(
    ctx,
    returned.filter((card) => card.zone === 'graveyard'),
    { zone: 'library' },
  );
  shuffleLibrary(ctx, player);
  yield* moveObjects(
    ctx,
    found.filter((card) => !returned.includes(card)),
    { zone: 'battlefield', controllerId: player.id },
  );
}

const CARD_TYPES = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Instant',
  'Kindred',
  'Land',
  'Planeswalker',
  'Sorcery',
];

function* exileOneOfEachType(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const cards = player.library.slice(0, count);
  for (const card of cards) revealCard(ctx, player.id, card);
  const chosen: EngineCardObject[] = [];
  for (const type of CARD_TYPES) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: exile a card of the type ${type} (${chosen.length} chosen)`,
      cards: cards.filter(
        (one) => !chosen.includes(one) && cardMatches(ctx, source, one, ofType(type)),
      ),
      type: 'pickCard',
      verb: 'Exile',
      decline: { type: 'decline', description: `No ${type}`, verb: 'Decline' },
    });
    if (card !== null) chosen.push(card);
  }
  const exiled = inExile(ctx, yield* moveObjects(ctx, chosen, { zone: 'exile' }));
  yield* moveObjects(
    ctx,
    cards.filter((card) => !chosen.includes(card)),
    { zone: 'graveyard' },
  );
  if (exiled.length >= 4) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: you may cast one of these without paying its mana cost`,
      cards: exiled.filter((one) => freeCardIsCastable(ctx, one, player.id)),
      type: 'castFree',
      verb: 'Cast for free',
      describe: (one) => `Cast ${one.name} without paying its mana cost`,
      decline: { type: 'stopCasting', description: "Don't cast one", verb: 'Decline' },
    });
    if (card !== null) yield* resolveFreeCard(ctx, card, player.id);
  }
  yield* moveObjects(
    ctx,
    exiled.filter((card) => ctx.state.exile.includes(card)),
    { zone: 'hand' },
  );
}

function* searchThenCastFree(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
  max: number,
): GameGen<void> {
  const card = yield* findCard(
    ctx,
    source,
    player,
    `a card with mana value ${max} or less`,
    (one) =>
      selectMatches(cardZoneCandidate(ctx, one, player.id), filter, source) &&
      manaValueOf(ctx, one) <= max,
  );
  const [exiled] =
    card === null ? [] : inExile(ctx, [yield* moveObject(ctx, card, { zone: 'exile' })]);
  shuffleLibrary(ctx, player);
  if (exiled !== undefined) yield* mayCastFree(ctx, source, player, exiled);
}

export function* resolveSorceryGame(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: SorceryGameEffect,
  tools: ActTools,
): GameGen<void> {
  const targeted = 'target' in effect ? tools.ref(effect.target) : null;
  const rival = livingPlayer(ctx, targeted);
  switch (effect.op) {
    case 'alternatePicks':
      yield* alternatePicks(ctx, source, player, effect.count);
      break;
    case 'bidLife':
      yield* bidLife(ctx, source, player, effect, tools);
      break;
    case 'burnOrPlayTop':
      yield* burnOrPlayTop(ctx, source, player, targeted);
      break;
    case 'castOneTheyOffer':
      if (rival !== undefined)
        yield* castOneTheyOffer(ctx, source, player, rival, tools.amount(effect.count));
      break;
    case 'destroyThenBasics': {
      const target = ctx.state.battlefield.find((perm) => perm.id === targeted);
      if (target !== undefined) yield* destroyThenBasics(ctx, source, target);
      break;
    }
    case 'doublingCoinDuel':
      if (rival !== undefined) yield* doublingCoinDuel(ctx, source, player, rival);
      break;
    case 'exileOneOfEachType':
      yield* exileOneOfEachType(ctx, source, player, tools.amount(effect.count));
      break;
    case 'flipChosenTimes':
      yield* flipChosenTimes(ctx, source, player, effect.drawPerFlip);
      break;
    case 'flipUntilStopped':
      yield* flipUntilStopped(ctx, source, player, effect, tools);
      break;
    case 'opponentPicksFromLibrary':
      yield* opponentPicksFromLibrary(ctx, source, player, effect.kinds);
      break;
    case 'opponentsPickReturns':
      yield* opponentsPickReturns(ctx, source, player, effect.filter);
      break;
    case 'pressLuckThenCast':
      yield* pressLuckThenCast(ctx, source, player, effect.totalAtMost);
      break;
    case 'putLandsFromHandAndGraveyard': {
      const count = tools.amount(effect.count);
      const lands = yield* chooseAny(ctx, {
        player: player.id,
        prompt: `${source.name}: put up to ${counted(count, 'land card')} onto the battlefield tapped`,
        cards: [...player.hand, ...player.graveyard].filter((card) =>
          cardMatches(ctx, source, card, LAND),
        ),
        type: 'pickCard',
        verb: 'Put onto the battlefield',
        done: 'Put no more',
        most: count,
      });
      yield* moveObjects(ctx, lands, {
        zone: 'battlefield',
        controllerId: player.id,
        entersTapped: true,
      });
      break;
    }
    case 'returnSomeAtRandom':
      yield* returnSomeAtRandom(ctx, player, tools.chosen(effect.targetSlot), effect.count);
      break;
    case 'revealForCreatureAndLand':
      yield* revealForCreatureAndLand(
        ctx,
        source,
        player,
        tools.amount(effect.x),
        effect.fieldFrom,
      );
      break;
    case 'revealNamesakeOntoBattlefield':
      yield* revealNamesake(ctx, source, player);
      break;
    case 'revealRandomThenDamage': {
      if (rival === undefined || rival.hand.length === 0) break;
      const card = rival.hand[ctx.rng.nextInt(rival.hand.length)]!;
      revealCard(ctx, rival.id, card);
      const amount = manaValueOf(ctx, card);
      if (amount > 0) yield* dealDamageToObject(ctx, source, rival.id as never, amount);
      break;
    }
    case 'rollAtMost': {
      const [rolled = Infinity] = rollDice(ctx, player.id, source.name, 1, effect.sides);
      if (rolled <= tools.amount(effect.rollLimit)) yield* tools.run(effect.then);
      break;
    }
    case 'rollDifferentResults': {
      const rolls = rollDice(ctx, player.id, source.name, effect.count, effect.sides);
      for (let n = new Set(rolls).size; n > 0; n--) yield* tools.run(effect.then);
      break;
    }
    case 'rollEvensAndOdds': {
      const rolls = rollDice(ctx, player.id, source.name, tools.amount(effect.count), effect.sides);
      const evens = rolls.filter((roll) => roll % 2 === 0).length;
      for (let n = 0; n < evens; n++) yield* tools.run(effect.even);
      for (let n = evens; n < rolls.length; n++) yield* tools.run(effect.odd);
      break;
    }
    case 'searchBasicsPerPower': {
      const powers = new Set(
        ctx.state.battlefield
          .filter((perm) => perm.controllerId === player.id && isCreaturePermanent(ctx, perm))
          .map((perm) => computeCharacteristics(ctx, perm).power ?? 0),
      );
      const lands = yield* findLands(ctx, source, player, BASIC_LAND, powers.size);
      yield* enterTogether(
        ctx,
        lands.map((card) => ({ ...picked(player.id, card), tapped: true })),
      );
      shuffleLibrary(ctx, player);
      break;
    }
    case 'searchBothOpponentSplits':
      yield* searchBothOpponentSplits(ctx, source, player, tools.amount(effect.maxManaValue));
      break;
    case 'searchLibraryIntoGraveyard':
      if (rival !== undefined)
        yield* searchLibraryIntoGraveyard(ctx, source, player, rival, effect);
      break;
    case 'searchSharingLegendColor':
      yield* searchSharingLegendColor(ctx, source, player);
      break;
    case 'searchThenCastFree':
      yield* searchThenCastFree(
        ctx,
        source,
        player,
        effect.filter,
        tools.amount(effect.maxManaValue),
      );
      break;
    case 'secretVerdict':
      yield* secretVerdict(ctx, source, player, effect.damage);
      break;
    case 'shuffleThenPlayTop':
      yield* shuffleThenPlayTop(ctx, source, player, effect.ifLand, tools);
      break;
    case 'temptingLandSearch':
      yield* temptingLandSearch(ctx, source, player);
      break;
    case 'tradeForRevealed':
      yield* tradeForRevealed(ctx, source, player, effect.selector, tools.amount(effect.count));
      break;
    case 'tradeForCostlierArtifact':
      yield* tradeForCostlierArtifact(ctx, source, player);
      break;
    case 'votesDrawOrDamage':
      yield* votesDrawOrDamage(ctx, source, player, effect.damage);
      break;
    case 'ultimatumSearch':
      yield* ultimatumSearch(ctx, source, player);
      break;
    case 'wildOrFree':
      yield* wildOrFree(ctx, source, player);
      break;
  }
}
