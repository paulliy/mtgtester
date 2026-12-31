/**
 * What a fifth set of one-off triggered abilities do that nothing else does: have an opponent guess
 * (Master of Predicaments, Gollum), choose creatures by their powers (Sigarda's Vanguard), change
 * whom an attacker attacks (Portal Mage), rebuild a library from a graveyard (Stillness in Motion).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { CopyExceptions, Effect, EffectRef } from '../cards/ability';
import {
  allOf,
  anyOf,
  not,
  ofSubtype,
  ofType,
  selectMatches,
  type Selector,
} from '../cards/selector';
import type { Value } from '../cards/value';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { playerOption } from '../present';
import {
  applyCopyOfCard,
  discardCard,
  moveObject,
  moveObjects,
  movePermanentsToGraveyard,
  playerById,
  queueLandPlayed,
  removeFromCombat,
} from '../state/objects';
import {
  canBeSacrificed,
  cardZoneCandidate,
  isCreaturePermanent,
  landPlayLimitFor,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { permanentManaValue } from '../targets/legality';
import { bottomCards, revealCard, revealFromTopUntil } from './library-reveal';
import { searchedLibrary } from './library-search';
import {
  addCounterPlacements,
  chooseCreatureType,
  chooseEnteringAttackTarget,
  creatureTypesOf,
  dealDamageToObject,
  drawCards,
  millBatch,
  removeSomeCounters,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import { sharingCreatureType } from './trigger-forms';
import { finishVoting } from './votes';

/** Effects this module carries out. */
export type GambitEffect = Extract<
  Effect,
  {
    op:
      | 'chooseDifferentPowers'
      | 'copyCounterKindOnto'
      | 'damageControllerUnlessSacrificed'
      | 'drawHandDifferenceElse'
      | 'eachMayDiscardThenDraw'
      | 'eventPlayerUsesRandomCard'
      | 'exchangeLifeThenDrawLost'
      | 'exileTopDrainThenCast'
      | 'exileTopPlayableUntilNext'
      | 'exileTopsOfOwnerToCast'
      | 'guessHandManaValueThenCast'
      | 'guessTopKind'
      | 'kinshipPlayTop'
      | 'lookForKinless'
      | 'lookTopPutKindred'
      | 'millEachThenCopySource'
      | 'moveSourceCountersOnto'
      | 'opponentsMillThenTake'
      | 'paradePump'
      | 'playersReturnChosenType'
      | 'removeCountersThenDraw'
      | 'reselectAttacked'
      | 'restockEmptyLibrary'
      | 'revealCreatureThenDamage'
      | 'revealHandThenLose'
      | 'revealTopDifferentPowers'
      | 'revealTopThenCopy'
      | 'revealUntilManyMayPut'
      | 'sacrificeUnlessDiscardThenDestroy'
      | 'sacrificeUnlessTotalPower'
      | 'searchCurseOntoEnchantedPlayer'
      | 'searchDifferenceInLands'
      | 'searchSameTotal'
      | 'searchThenTuckSource'
      | 'secretVoteForPlayers'
      | 'tuckSpellThenRevealFree';
  }
>;

/** What the resolving ability lends: its referents, and running more of its instructions. */
export interface GambitTools {
  run: (effects: Effect[]) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  source: () => EnginePermanent | undefined;
  amount: (value: Value) => number;
  /** +n/+n until end of turn. */
  pump: (permanent: EnginePermanent, n: number) => void;
  /** The event's object's owner, as it last existed. */
  eventOwner: () => PlayerId | undefined;
  /** "… except it has this ability": the ability resolving, as a copy keeps it. */
  thisAbility: (exceptions: CopyExceptions) => CopyExceptions;
}

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const PERMANENT_CARD = not(anyOf(ofType('Instant'), ofType('Sorcery')));

const permanentWith = (ctx: GameContext, id: string | null): EnginePermanent | undefined =>
  ctx.state.battlefield.find((permanent) => permanent.id === id);

export const livingPlayer = (ctx: GameContext, id: string | null): EnginePlayerState | undefined =>
  ctx.state.players.find((one) => one.id === (id as unknown) && !one.hasLost);

export const inExile = (
  ctx: GameContext,
  moved: readonly ({ id: string } | null)[],
): EngineCardObject[] =>
  moved.flatMap((card) => {
    const exiled = ctx.state.exile.find((one) => one.id === card?.id);
    return exiled === undefined ? [] : [exiled];
  });

export const cardMatches = (
  ctx: GameContext,
  source: EffectSource,
  card: EngineCardObject,
  filter: Selector,
): boolean =>
  selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
    cardId: source.cardId,
    controllerId: source.controllerId,
  });

export const manaValueOf = (ctx: GameContext, card: EngineCardObject): number =>
  cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0;

export const creaturesOf = (ctx: GameContext, playerId: PlayerId): EnginePermanent[] =>
  ctx.state.battlefield.filter(
    (one) => one.controllerId === playerId && isCreaturePermanent(ctx, one),
  );

export function* ask(player: PlayerId, prompt: string, options: string[]): GameGen<number> {
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: options.map((description, index) => ({
      type: index === 0 ? 'accept' : 'decline',
      description,
    })),
  };
  return answer.index;
}

export function* choosePlayerOf(
  player: PlayerId,
  prompt: string,
  among: readonly EnginePlayerState[],
): GameGen<EnginePlayerState | undefined> {
  if (among.length <= 1) return among[0];
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: among.map((one) =>
      playerOption(one.id, one.id, {
        type: 'choosePlayer',
        description: `Choose ${one.id}`,
        verb: 'Choose',
      }),
    ),
  };
  return among[answer.index];
}

/** Any number of these, one at a time. */
export function* chooseAny<T extends EngineCardObject | EnginePermanent>(
  ctx: GameContext,
  spec: {
    player: PlayerId;
    prompt: string;
    cards: readonly T[];
    type: string;
    verb: string;
    done: string;
    most?: number;
    /** Which are still offered once some are chosen. */
    offered?: (card: T, chosen: readonly T[]) => boolean;
  },
): GameGen<T[]> {
  const chosen: T[] = [];
  while (chosen.length < (spec.most ?? Infinity)) {
    const card: T | null = yield* chooseCard<T>(ctx, {
      player: spec.player,
      prompt: `${spec.prompt} (${chosen.length} chosen)`,
      cards: spec.cards.filter(
        (one) => !chosen.includes(one) && (spec.offered?.(one, chosen) ?? true),
      ),
      type: spec.type,
      verb: spec.verb,
      decline: { type: 'done', description: spec.done, verb: 'Done' },
    });
    if (card === null) break;
    chosen.push(card);
  }
  return chosen;
}

export function* mayCastFree(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  card: EngineCardObject,
): GameGen<void> {
  if (!freeCardIsCastable(ctx, card, player.id)) return;
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may cast ${card.name} without paying its mana cost.`,
    cards: [card],
    type: 'castFree',
    verb: 'Cast for free',
    describe: (one) => `Cast ${one.name} without paying its mana cost`,
    decline: { type: 'stopCasting', description: "Don't cast it", verb: 'Decline' },
  });
  if (chosen !== null) yield* resolveFreeCard(ctx, chosen, player.id);
}

/** Phyrexian Dreadnought: enough power is given up at once, or the source is sacrificed. */
function* sacrificeUnlessTotalPower(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  self: EnginePermanent | undefined,
  atLeast: number,
  tools: GambitTools,
): GameGen<void> {
  const power = (one: EnginePermanent): number => computeCharacteristics(ctx, one).power ?? 0;
  const creatures = creaturesOf(ctx, player.id).filter((one) => canBeSacrificed(ctx, one));
  const most = creatures.reduce((sum, one) => sum + Math.max(0, power(one)), 0);
  if (
    most >= atLeast &&
    (yield* ask(
      player.id,
      `${source.name}: sacrifice creatures with total power ${atLeast} or greater?`,
      ['Sacrifice creatures', `Sacrifice ${self?.name ?? source.name}`],
    )) === 0
  ) {
    const given: EnginePermanent[] = [];
    const total = (): number => given.reduce((sum, one) => sum + power(one), 0);
    for (;;) {
      const left = creatures.filter((one) => !given.includes(one));
      const next = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: sacrifice creatures with total power ${atLeast} or greater (${total()} so far)`,
        cards: left,
        type: 'sacrifice',
        verb: 'Sacrifice',
        ...(total() >= atLeast
          ? { decline: { type: 'done', description: 'Sacrifice no more', verb: 'Done' } }
          : {}),
      });
      if (next === null) break;
      given.push(next);
    }
    if (total() >= atLeast) {
      yield* movePermanentsToGraveyard(ctx, given, 'sacrifice');
      return;
    }
  }
  if (self !== undefined && self.controllerId === player.id)
    yield* tools.run([{ op: 'sacrifice', target: 'source' }]);
}

/** Boreas Charger: as many Plains as the chosen opponent is ahead by. */
function* searchDifferenceInLands(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<void> {
  const lands = (id: PlayerId): number =>
    ctx.state.battlefield.filter(
      (one) => one.controllerId === id && computeCharacteristics(ctx, one).types.includes('Land'),
    ).length;
  const mine = lands(player.id);
  const chosen = yield* choosePlayerOf(
    player.id,
    `${source.name}: choose an opponent who controls more lands than you`,
    opponentsOf(ctx, player.id).filter((one) => !one.hasLost && lands(one.id) > mine),
  );
  if (chosen === undefined) return;
  const found = yield* chooseAny(ctx, {
    player: player.id,
    prompt: `${source.name}: find Plains cards`,
    cards: searchedLibrary(ctx, player).filter((card) => cardMatches(ctx, source, card, filter)),
    type: 'findCard',
    verb: 'Find',
    done: 'Find no more',
    most: lands(chosen.id) - mine,
  });
  for (const card of found) revealCard(ctx, player.id, card);
  const entering = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: which card goes onto the battlefield tapped?`,
    cards: found,
    type: 'pickCard',
    verb: 'Put onto the battlefield',
  });
  if (entering !== null)
    yield* moveObject(ctx, entering, {
      zone: 'battlefield',
      controllerId: player.id,
      entersTapped: true,
    });
  yield* moveObjects(
    ctx,
    found.filter((card) => card !== entering),
    { zone: 'hand' },
  );
  shuffleLibrary(ctx, player);
}

/** Círdan: everyone votes before any vote is shown, then everyone draws, then the unloved put. */
function* secretVoteForPlayers(ctx: GameContext, source: EffectSource): GameGen<void> {
  const voters = playersInApnapOrder(ctx).filter((one) => !one.hasLost);
  const votes = new Map<PlayerId, number>();
  const cast: { by: PlayerId; choice: PlayerId }[] = [];
  for (const voter of voters) {
    const choice = yield* choosePlayerOf(
      voter.id,
      `${source.name}: vote secretly for a player, who will draw a card`,
      voters,
    );
    if (choice === undefined) continue;
    cast.push({ by: voter.id, choice: choice.id });
    votes.set(choice.id, (votes.get(choice.id) ?? 0) + 1);
  }
  for (const { by, choice } of cast) emit(ctx, 'vote', { player: by, choice }, by);
  finishVoting(
    ctx,
    source.controllerId,
    cast.map(({ by, choice }) => ({ voter: by, choice })),
  );
  for (const voter of voters) yield* drawCards(ctx, voter, votes.get(voter.id) ?? 0);
  const entering: { card: EngineCardObject; controllerId: PlayerId }[] = [];
  for (const voter of voters) {
    if ((votes.get(voter.id) ?? 0) > 0) continue;
    const card = yield* chooseCard(ctx, {
      player: voter.id,
      prompt: `${source.name}: you may put a permanent card from your hand onto the battlefield`,
      cards: voter.hand.filter((one) => cardMatches(ctx, source, one, PERMANENT_CARD)),
      type: 'pickCard',
      verb: 'Put onto the battlefield',
      decline: { type: 'decline', description: 'Put nothing', verb: 'Decline' },
    });
    if (card !== null) entering.push({ card, controllerId: voter.id });
  }
  for (const { card, controllerId } of entering)
    yield* moveObject(ctx, card, { zone: 'battlefield', controllerId });
}

/** The top card, and what it does when it shares a creature type with the source (kinship). */
function* kinshipPlayTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  self: EnginePermanent | undefined,
): GameGen<void> {
  const top = player.library[0];
  if (top === undefined || self === undefined) return;
  player.knownLibraryTops = [
    ...(player.knownLibraryTops ?? []).filter((entry) => entry.owner !== player.id),
    { owner: player.id, objectId: top.id },
  ];
  // The look is private (CR 701.20a): the event names no card.
  emit(ctx, 'lookAtLibraryTop', { player: player.id, target: player.id }, player.id);
  if (!cardMatches(ctx, source, top, sharingCreatureType(allOf(), creatureTypesOf(ctx, self))))
    return;
  const isLand = cardMatches(ctx, source, top, LAND);
  if (
    (yield* ask(player.id, `${source.name}: reveal ${top.name}?`, [
      'Reveal it',
      "Don't reveal it",
    ])) !== 0
  )
    return;
  revealCard(ctx, player.id, top);
  if (!isLand) {
    yield* mayCastFree(ctx, source, player, top);
    return;
  }
  if (
    ctx.state.currentTurnPlayer !== player.id ||
    player.landsPlayedThisTurn >= landPlayLimitFor(ctx, player.id) ||
    (yield* ask(player.id, `${source.name}: play ${top.name}?`, [
      `Play ${top.name}`,
      "Don't play it",
    ])) !== 0
  )
    return;
  player.landsPlayedThisTurn++;
  emit(ctx, 'playLand', { player: player.id, name: top.name, cardId: top.cardId }, player.id);
  const played = yield* moveObject(ctx, top, {
    zone: 'battlefield',
    controllerId: player.id,
    played: true,
  });
  queueLandPlayed(ctx, player.id, played, 'library');
}

export function* resolveTriggerGambit(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: GambitEffect,
  tools: GambitTools,
): GameGen<void> {
  switch (effect.op) {
    case 'chooseDifferentPowers': {
      const power = (one: EnginePermanent): number => computeCharacteristics(ctx, one).power ?? 0;
      const chosen = yield* chooseAny(ctx, {
        player: player.id,
        prompt: `${source.name}: choose any number of creatures with different powers`,
        cards: ctx.state.battlefield.filter((one) => isCreaturePermanent(ctx, one)),
        type: 'pickPermanent',
        verb: 'Choose',
        done: 'Choose no more creatures',
        offered: (one, already) => already.every((other) => power(other) !== power(one)),
      });
      if (chosen.length === 0) return;
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: source.cardId,
        description: `The chosen creatures have ${effect.keyword} until end of turn`,
        targetCardIds: chosen.map((one) => one.cardId),
        kind: 'grantKeyword',
        keyword: effect.keyword,
        timestamp: ctx.state.nextTimestamp++,
      });
      return;
    }
    case 'copyCounterKindOnto': {
      const kinds = new Set(
        ctx.state.battlefield
          .filter((one) => one.controllerId === player.id)
          .flatMap((one) =>
            Object.keys(one.counters).filter((kind) => (one.counters[kind] ?? 0) > 0),
          ),
      );
      const offered = [...kinds].sort();
      if (offered.length === 0) return;
      const picked =
        offered.length === 1
          ? 0
          : yield* ask(
              player.id,
              `${source.name}: choose a counter on a permanent you control`,
              offered.map((kind) => `Choose a ${kind} counter`),
            );
      const kind = offered[picked] ?? (offered[0] as string);
      const target = permanentWith(ctx, tools.ref(effect.target));
      if (target === undefined || (target.counters[kind] ?? 0) > 0) return;
      yield* addCounterPlacements(ctx, source, [
        { perm: target, counter: kind, count: 1, placingPlayerId: player.id },
      ]);
      return;
    }
    case 'damageControllerUnlessSacrificed': {
      const target = permanentWith(ctx, tools.ref(effect.target));
      const controller = livingPlayer(ctx, target?.controllerId ?? null);
      if (target === undefined || controller === undefined) return;
      const amount = permanentManaValue(ctx, target);
      if (
        canBeSacrificed(ctx, target) &&
        (yield* ask(
          controller.id,
          `${source.name}: sacrifice ${target.name}? Otherwise it deals ${amount} damage to you.`,
          [`Sacrifice ${target.name}`, `Take ${amount} damage`],
        )) === 0
      ) {
        yield* movePermanentsToGraveyard(ctx, [target], 'sacrifice');
        return;
      }
      yield* dealDamageToObject(ctx, sourceOf(target), controller.id, amount);
      return;
    }
    case 'drawHandDifferenceElse': {
      const defender = livingPlayer(ctx, tools.ref('eventPlayer'));
      const difference = (defender?.hand.length ?? 0) - player.hand.length;
      const drawn = difference > 0 ? yield* drawCards(ctx, player, difference) : 0;
      if (drawn === 0) yield* tools.run(effect.otherwise);
      return;
    }
    case 'eachMayDiscardThenDraw': {
      const given: { by: EnginePlayerState; card: EngineCardObject }[] = [];
      for (const each of playersInApnapOrder(ctx)) {
        if (each.hasLost) continue;
        const card = yield* chooseCard(ctx, {
          player: each.id,
          prompt: `${source.name}: you may discard a card, then draw a card`,
          cards: each.hand,
          type: 'discard',
          verb: 'Discard',
          decline: { type: 'decline', description: 'Discard nothing', verb: 'Decline' },
        });
        if (card !== null) given.push({ by: each, card });
      }
      const creature = given.map(({ card }) => cardMatches(ctx, source, card, CREATURE));
      for (const { by, card } of given) yield* discardCard(ctx, card, by.id);
      for (const { by } of given) yield* drawCards(ctx, by, 1);
      if (creature.includes(true)) yield* tools.run(effect.ifCreature);
      if (creature.includes(false)) yield* tools.run(effect.ifOther);
      return;
    }
    case 'eventPlayerUsesRandomCard': {
      const owner = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (owner === undefined || owner.hand.length === 0) return;
      const card = owner.hand[ctx.rng.nextInt(owner.hand.length)] as EngineCardObject;
      revealCard(ctx, owner.id, card);
      if (cardMatches(ctx, source, card, LAND))
        yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: owner.id });
      else if (freeCardIsCastable(ctx, card, owner.id)) yield* resolveFreeCard(ctx, card, owner.id);
      return;
    }
    case 'exchangeLifeThenDrawLost': {
      const before = player.life;
      yield* tools.run([{ op: 'exchangeLifeTotals', target: effect.target }]);
      if (player.life < before) yield* drawCards(ctx, player, before - player.life);
      return;
    }
    case 'exileTopDrainThenCast': {
      const top = player.library[0];
      if (top === undefined) return;
      const [card] = inExile(ctx, [yield* moveObject(ctx, top, { zone: 'exile' })]);
      if (card === undefined) return;
      const life = manaValueOf(ctx, card);
      yield* tools.run([
        { op: 'loseLifeTarget', target: effect.target, amount: { kind: 'const', n: life } },
      ]);
      if (cardMatches(ctx, source, card, effect.filter))
        yield* mayCastFree(ctx, source, player, card);
      return;
    }
    case 'exileTopPlayableUntilNext': {
      const top = player.library[0];
      if (top === undefined) return;
      const [card] = inExile(ctx, [yield* moveObject(ctx, top, { zone: 'exile' })]);
      if (card === undefined) return;
      const holder = tools.source();
      const earlier = new Set(holder?.exiledWithIds ?? []);
      for (const one of ctx.state.exile)
        if (earlier.has(one.id) && one.playableUntilEotBy === player.id) {
          delete one.playableUntilEotBy;
          delete one.playableWhileExiled;
        }
      if (holder !== undefined) holder.exiledWithIds = [...earlier, card.id];
      grantExiledPlay(ctx, player.id, card, { until: 'whileExiled' });
      return;
    }
    case 'exileTopsOfOwnerToCast': {
      const owner = livingPlayer(ctx, tools.eventOwner() ?? null);
      const count = Math.max(0, tools.amount(effect.count));
      if (owner === undefined || count === 0) return;
      const exiled = inExile(
        ctx,
        yield* moveObjects(ctx, owner.library.slice(0, count), { zone: 'exile' }),
      );
      for (const card of exiled)
        grantExiledPlay(ctx, player.id, card, {
          until: 'whileExiled',
          castOnly: true,
          spend: 'anyType',
        });
      return;
    }
    case 'guessHandManaValueThenCast': {
      const guesser = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (guesser === undefined) return;
      const card = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: choose a card for ${guesser.id} to guess about`,
        cards: player.hand,
        type: 'pickCard',
        verb: 'Choose',
      });
      const over = typeof effect.over === 'number' ? effect.over : tools.amount(effect.over);
      let cast = false;
      if (card !== null) {
        const guess = yield* ask(
          guesser.id,
          `${source.name}: is the mana value of the card ${player.id} chose greater than ${over}?`,
          [`Greater than ${over}`, `${over} or less`],
        );
        if ((guess === 0) !== manaValueOf(ctx, card) > over) {
          yield* mayCastFree(ctx, source, player, card);
          cast = !player.hand.includes(card);
        }
      }
      if (!cast) yield* tools.run(effect.ifNotCast ?? []);
      return;
    }
    case 'guessTopKind': {
      const kinds = ['land', 'nonland'];
      const kind = yield* ask(
        player.id,
        `${source.name}: choose land or nonland`,
        kinds.map((one) => `Choose ${one}`),
      );
      const guesser = yield* choosePlayerOf(
        player.id,
        `${source.name}: choose an opponent to guess`,
        opponentsOf(ctx, player.id).filter((one) => !one.hasLost),
      );
      const top = player.library[0];
      if (guesser === undefined) return;
      const saysYes =
        (yield* ask(
          guesser.id,
          `${source.name}: is the top card of ${player.id}'s library a ${kinds[kind]} card?`,
          [`It is a ${kinds[kind]} card`, `It isn't a ${kinds[kind]} card`],
        )) === 0;
      if (top !== undefined) revealCard(ctx, player.id, top);
      const isKind = top !== undefined && cardMatches(ctx, source, top, LAND) === (kind === 0);
      const self = tools.source();
      if (saysYes === isKind) {
        if (self !== undefined) removeFromCombat(ctx, self);
        return;
      }
      yield* drawCards(ctx, player, 1);
      yield* tools.run([{ op: 'cantBeBlockedUntilEot', target: 'source' }]);
      return;
    }
    case 'kinshipPlayTop':
      yield* kinshipPlayTop(ctx, source, player, tools.source());
      return;
    case 'lookForKinless': {
      const types = new Set(
        creaturesOf(ctx, player.id).flatMap((one) => creatureTypesOf(ctx, one)),
      );
      yield* tools.run([
        {
          op: 'lookAtTopN',
          count: Math.max(0, tools.amount(effect.count)),
          mayPut: {
            filter: allOf(CREATURE, not(anyOf(...[...types].map(ofSubtype)))),
            destination: { zone: 'hand' },
          },
          rest: 'bottomRandom',
        },
      ]);
      return;
    }
    case 'lookTopPutKindred': {
      const host = permanentWith(ctx, tools.source()?.attachedTo ?? null);
      if (
        (yield* ask(player.id, `${source.name}: look at the top ${effect.count} cards?`, [
          'Look at them',
          "Don't look",
        ])) !== 0
      )
        return;
      yield* tools.run([
        {
          op: 'lookAtTopN',
          count: effect.count,
          mayPut: {
            filter: sharingCreatureType(
              CREATURE,
              host === undefined ? [] : creatureTypesOf(ctx, host),
            ),
            destination: { zone: 'battlefield' },
          },
          rest: 'bottomAnyOrder',
        },
      ]);
      return;
    }
    case 'millEachThenCopySource': {
      const milled: EngineCardObject[] = [];
      for (const each of playersInApnapOrder(ctx)) {
        if (each.hasLost) continue;
        for (const card of millBatch(ctx, each, effect.count)) {
          const moved = yield* moveObject(ctx, card, { zone: 'graveyard' });
          emit(ctx, 'mill', { player: each.id, cardId: card.cardId, name: card.name }, each.id);
          const landed = each.graveyard.find((one) => one.id === moved?.id);
          if (landed !== undefined) milled.push(landed);
        }
      }
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may exile a creature card milled this way and become a copy of it`,
        cards: milled.filter((card) => cardMatches(ctx, source, card, CREATURE)),
        type: 'pickCard',
        verb: 'Exile',
        decline: { type: 'decline', description: 'Exile nothing', verb: 'Decline' },
      });
      if (chosen === null) return;
      const [exiled] = inExile(ctx, [yield* moveObject(ctx, chosen, { zone: 'exile' })]);
      const self = tools.source();
      if (exiled === undefined || self === undefined) return;
      applyCopyOfCard(ctx, self, exiled, tools.thisAbility({ hasThisAbility: true }));
      emit(ctx, 'becomeCopy', { source: source.name, target: exiled.name, untilEot: false });
      return;
    }
    case 'moveSourceCountersOnto': {
      const target = permanentWith(ctx, tools.ref(effect.target));
      const self = tools.source();
      const most = self?.counters[effect.counter] ?? 0;
      if (target === undefined || self === undefined || most === 0) return;
      const moved = yield* ask(
        player.id,
        `${source.name}: move how many ${effect.counter} counters onto ${target.name}?`,
        Array.from({ length: most + 1 }, (_, index) => `Move ${most - index}`),
      );
      const count = most - moved;
      if (count <= 0) return;
      removeSomeCounters(ctx, self, effect.counter, count);
      yield* addCounterPlacements(ctx, source, [
        { perm: target, counter: effect.counter, count, placingPlayerId: player.id },
      ]);
      return;
    }
    case 'opponentsMillThenTake': {
      const count = Math.max(0, tools.amount(effect.count));
      const taken: EngineCardObject[] = [];
      for (const each of opponentsOf(ctx, player.id)) {
        if (each.hasLost) continue;
        for (const card of millBatch(ctx, each, count)) {
          const moved = yield* moveObject(ctx, card, { zone: 'graveyard' });
          emit(ctx, 'mill', { player: each.id, cardId: card.cardId, name: card.name }, each.id);
          const landed = each.graveyard.find((one) => one.id === moved?.id);
          if (landed !== undefined && cardMatches(ctx, source, landed, CREATURE))
            taken.push(landed);
        }
      }
      yield* moveObjects(ctx, taken, {
        zone: 'battlefield',
        controllerId: player.id,
        faceDown: true,
        becomes: effect.changes,
      });
      return;
    }
    case 'paradePump': {
      const line: EnginePermanent[] = [];
      const all = creaturesOf(ctx, player.id);
      while (line.length < all.length) {
        const left = all.filter((one) => !line.includes(one));
        const next =
          left.length === 1
            ? (left[0] as EnginePermanent)
            : yield* chooseCard(ctx, {
                player: player.id,
                prompt: `${source.name}: choose the next creature, which gets +${line.length}/+${line.length}`,
                cards: left,
                type: 'pickPermanent',
                verb: 'Choose',
              });
        if (next === null) break;
        line.push(next);
      }
      for (const [place, creature] of line.entries()) if (place > 0) tools.pump(creature, place);
      return;
    }
    case 'playersReturnChosenType': {
      const returning: EngineCardObject[] = [];
      for (const each of playersInApnapOrder(ctx)) {
        if (each.hasLost) continue;
        const type = yield* chooseCreatureType(ctx, source, each.id, true);
        if (type === undefined) continue;
        returning.push(
          ...(yield* chooseAny(ctx, {
            player: each.id,
            prompt: `${source.name}: return ${type} cards from your graveyard to your hand`,
            cards: each.graveyard.filter((card) => cardMatches(ctx, source, card, ofSubtype(type))),
            type: 'pickCard',
            verb: 'Return',
            done: 'Return no more',
          })),
        );
      }
      yield* moveObjects(ctx, returning, { zone: 'hand' });
      return;
    }
    case 'removeCountersThenDraw': {
      let removed = 0;
      while (removed < effect.max) {
        const from = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${source.name}: you may remove a ${effect.counter} counter (${removed} of ${effect.max}), then draw that many cards`,
          cards: ctx.state.battlefield.filter((one) => (one.counters[effect.counter] ?? 0) > 0),
          type: 'pickPermanent',
          verb: 'Choose',
          decline: { type: 'done', description: 'Remove no more counters', verb: 'Done' },
        });
        if (from === null) break;
        removeSomeCounters(ctx, from, effect.counter, 1);
        removed += 1;
      }
      yield* drawCards(ctx, player, removed);
      return;
    }
    case 'reselectAttacked': {
      const attackers =
        effect.target === undefined
          ? ctx.state.battlefield.filter((one) => one.attacking !== null)
          : [permanentWith(ctx, tools.ref(effect.target))];
      const combat = ctx.state.combat;
      for (const attacker of attackers) {
        if (attacker === undefined || attacker.attacking === null || !combat) continue;
        // It can't attack its controller or their permanents, and everyone else is a choice.
        const choice = yield* chooseEnteringAttackTarget(
          ctx,
          player,
          source.name,
          ctx.state.players
            .filter((one) => !one.hasLost && one.id !== attacker.controllerId)
            .map((one) => one.id),
          true,
          attacker.name,
        );
        attacker.attacking = choice.defenderId;
        attacker.attackingPlaneswalker = choice.planeswalkerId;
        if (!combat.defendingPlayers.includes(choice.defenderId)) {
          combat.defendingPlayers.push(choice.defenderId);
          playerById(ctx, choice.defenderId).yieldUntilEndOfTurn = false;
        }
      }
      return;
    }
    case 'restockEmptyLibrary': {
      if (player.library.length > 0) return;
      const self = tools.source();
      if (self !== undefined) yield* moveObject(ctx, self, { zone: 'exile' });
      const wanted = Math.min(effect.count, player.graveyard.length);
      const chosen: EngineCardObject[] = [];
      while (chosen.length < wanted) {
        const card = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${source.name}: put a card on top of your library (the last one ends up on top, ${chosen.length} of ${wanted})`,
          cards: player.graveyard.filter((one) => !chosen.includes(one)),
          type: 'pickCard',
          verb: 'Put on top',
        });
        if (card === null) break;
        chosen.push(card);
      }
      for (const card of chosen)
        yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'top' });
      return;
    }
    case 'revealCreatureThenDamage': {
      const { hits } = revealFromTopUntil(ctx, player.id, 1, (card) =>
        cardMatches(ctx, source, card, CREATURE),
      );
      const hit = hits[0];
      if (hit !== undefined) {
        const entered = permanentWith(
          ctx,
          (yield* moveObject(ctx, hit, { zone: 'battlefield', controllerId: player.id }))?.id ??
            null,
        );
        shuffleLibrary(ctx, player);
        if (entered === undefined || !matchesSelector(ctx, entered, effect.damageIf, source))
          return;
        const power = Math.max(0, computeCharacteristics(ctx, entered).power ?? 0);
        for (const opponent of opponentsOf(ctx, player.id))
          if (!opponent.hasLost)
            yield* dealDamageToObject(ctx, sourceOf(entered), opponent.id, power);
        return;
      }
      shuffleLibrary(ctx, player);
      return;
    }
    case 'revealHandThenLose': {
      for (const card of player.hand) revealCard(ctx, player.id, card);
      if (new Set(player.hand.map((card) => manaValueOf(ctx, card))).size >= effect.different)
        yield* tools.run([{ op: 'loseGame', target: 'eventPlayer' }]);
      return;
    }
    case 'revealTopDifferentPowers': {
      const top = player.library.slice(0, Math.max(0, tools.amount(effect.count)));
      for (const card of top) revealCard(ctx, player.id, card);
      const power = (card: EngineCardObject): number =>
        cardZoneCandidate(ctx, card, card.ownerId).power ?? 0;
      const chosen = yield* chooseAny(ctx, {
        player: player.id,
        prompt: `${source.name}: put cards with different powers into your hand`,
        cards: top.filter((card) => cardMatches(ctx, source, card, effect.filter)),
        type: 'pickCard',
        verb: 'Put into hand',
        done: 'Take no more cards',
        offered: (card, already) => already.every((other) => power(other) !== power(card)),
      });
      yield* moveObjects(ctx, chosen, { zone: 'hand' });
      yield* bottomCards(
        ctx,
        top.filter((card) => !chosen.includes(card)),
      );
      return;
    }
    case 'revealTopThenCopy': {
      const top = player.library[0];
      if (top === undefined) return;
      const copiesOthers = effect.becomers !== undefined;
      if (
        !copiesOthers &&
        (yield* ask(player.id, `${source.name}: reveal the top card of your library?`, [
          'Reveal it',
          "Don't reveal it",
        ])) !== 0
      )
        return;
      revealCard(ctx, player.id, top);
      if (cardMatches(ctx, source, top, CREATURE)) {
        const self = tools.source();
        const becomers =
          effect.becomers === undefined
            ? self === undefined
              ? []
              : [self]
            : ctx.state.battlefield.filter((one) =>
                matchesSelector(ctx, one, effect.becomers as Selector, source),
              );
        if (
          becomers.length > 0 &&
          (!copiesOthers ||
            (yield* ask(
              player.id,
              `${source.name}: have your other creatures become copies of ${top.name} until end of turn?`,
              ['Become copies', "Don't change them"],
            )) === 0)
        )
          for (const copier of becomers) {
            const { name } = copier;
            applyCopyOfCard(ctx, copier, top, {
              untilEot: true,
              ...(copiesOthers ? {} : { addKeywords: ['flying' as const] }),
            });
            emit(ctx, 'becomeCopy', { source: name, target: top.name, untilEot: true });
          }
      }
      if (
        copiesOthers &&
        (yield* ask(player.id, `${source.name}: put ${top.name} on the bottom of your library?`, [
          'Put it on the bottom',
          'Keep it on top',
        ])) === 0
      )
        yield* bottomCards(ctx, [top]);
      return;
    }
    case 'revealUntilManyMayPut': {
      const { hits, rest } = revealFromTopUntil(
        ctx,
        player.id,
        tools.amount(effect.count),
        (card) => cardMatches(ctx, source, card, PERMANENT_CARD),
      );
      const chosen = yield* chooseAny(ctx, {
        player: player.id,
        prompt: `${source.name}: put permanent cards onto the battlefield`,
        cards: hits,
        type: 'pickCard',
        verb: 'Put onto the battlefield',
        done: 'Put no more cards',
      });
      yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: player.id });
      yield* bottomCards(ctx, [...hits.filter((card) => !chosen.includes(card)), ...rest]);
      return;
    }
    case 'sacrificeUnlessDiscardThenDestroy': {
      const self = tools.source()?.name ?? 'it';
      const card = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: discard a card, or sacrifice ${self}`,
        cards: player.hand,
        type: 'discard',
        verb: 'Discard',
        decline: { type: 'decline', description: `Sacrifice ${self}`, verb: 'Sacrifice' },
      });
      if (card === null) {
        yield* tools.run([{ op: 'sacrifice', target: 'source' }]);
        return;
      }
      const n = manaValueOf(ctx, card);
      yield* discardCard(ctx, card, player.id);
      yield* tools.run([
        {
          op: 'reflexiveTrigger',
          then: {
            kind: 'triggered',
            targets: [
              {
                kind: 'permanent',
                controller: 'opponent',
                filter: allOf(not(LAND), { kind: 'manaValueAtMost', n }),
              },
            ],
            effects: [{ op: 'destroy', target: 0 }],
            description: `Destroy target nonland permanent an opponent controls with mana value ${n} or less`,
          },
        },
      ]);
      return;
    }
    case 'sacrificeUnlessTotalPower':
      yield* sacrificeUnlessTotalPower(ctx, source, player, tools.source(), effect.atLeast, tools);
      return;
    case 'searchCurseOntoEnchantedPlayer': {
      // Destroyed in response, it still knows whom it enchanted (CR 608.2h).
      const here = tools.source();
      const cursed = livingPlayer(
        ctx,
        effect.player !== undefined
          ? (tools.ref(effect.player) as ObjectId | null)
          : here === undefined
            ? (source.lastKnownFacts?.attachedToObjectId ?? null)
            : here.attachedTo,
      );
      if (
        (yield* ask(player.id, `${source.name}: search your library for a Curse card?`, [
          'Search',
          "Don't search",
        ])) !== 0
      )
        return;
      // Curse of Misfortunes looks for a new name; Bitterheart Witch takes any Curse.
      const names = new Set(
        effect.player !== undefined
          ? []
          : ctx.state.battlefield
              .filter(
                (one) =>
                  one.attachedTo === cursed?.id &&
                  matchesSelector(ctx, one, ofSubtype('Curse'), source),
              )
              .map((one) => one.name),
      );
      const found = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: find a Curse card`,
        cards:
          cursed === undefined
            ? []
            : searchedLibrary(ctx, player).filter(
                (card) =>
                  cardMatches(ctx, source, card, ofSubtype('Curse')) && !names.has(card.name),
              ),
        type: 'findCard',
        verb: 'Find',
        decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
      });
      if (found !== null && cursed !== undefined)
        yield* moveObject(ctx, found, {
          zone: 'battlefield',
          controllerId: player.id,
          attachedTo: cursed.id,
        });
      shuffleLibrary(ctx, player);
      return;
    }
    case 'searchDifferenceInLands':
      yield* searchDifferenceInLands(ctx, source, player, effect.filter);
      return;
    case 'searchSameTotal': {
      const total = tools.amount(effect.total);
      if (
        (yield* ask(
          player.id,
          `${source.name}: search your library for a creature card with total power and toughness ${total}?`,
          ['Search', "Don't search"],
        )) !== 0
      )
        return;
      const found = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: find a creature card with total power and toughness ${total}`,
        cards: searchedLibrary(ctx, player).filter((card) => {
          const { power, toughness } = cardZoneCandidate(ctx, card, card.ownerId);
          return (
            cardMatches(ctx, source, card, CREATURE) && (power ?? 0) + (toughness ?? 0) === total
          );
        }),
        type: 'findCard',
        verb: 'Find',
        decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
      });
      if (found !== null)
        yield* moveObject(ctx, found, { zone: 'battlefield', controllerId: player.id });
      shuffleLibrary(ctx, player);
      return;
    }
    case 'searchThenTuckSource': {
      if (
        (yield* ask(player.id, `${source.name}: search your library for a basic land card?`, [
          'Search',
          "Don't search",
        ])) !== 0
      )
        return;
      const found = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: find a basic land card`,
        cards: searchedLibrary(ctx, player).filter((card) =>
          cardMatches(ctx, source, card, effect.filter),
        ),
        type: 'findCard',
        verb: 'Find',
        decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
      });
      if (found !== null)
        yield* moveObject(ctx, found, {
          zone: 'battlefield',
          controllerId: player.id,
          entersTapped: true,
        });
      const self = tools.source();
      if (self !== undefined)
        yield* moveObject(ctx, self, { zone: 'library', libraryPosition: 'bottom' });
      shuffleLibrary(ctx, player);
      return;
    }
    case 'secretVoteForPlayers':
      yield* secretVoteForPlayers(ctx, source);
      return;
    case 'tuckSpellThenRevealFree': {
      const index = ctx.state.stack.findIndex(
        (entry) => entry.id === effect.stackObjectId && entry.kind === 'spell',
      );
      const spell = ctx.state.stack[index];
      if (
        spell === undefined ||
        (yield* ask(
          player.id,
          `${source.name}: put ${spell.description} on the bottom of its owner's library?`,
          ['Put it on the bottom', 'Leave it on the stack'],
        )) !== 0
      )
        return;
      ctx.state.stack.splice(index, 1);
      if (spell.card !== null)
        yield* moveObject(ctx, spell.card, { zone: 'library', libraryPosition: 'bottom' });
      const { hits, rest } = revealFromTopUntil(
        ctx,
        player.id,
        1,
        (card) => !cardMatches(ctx, source, card, LAND),
      );
      for (const hit of hits) yield* mayCastFree(ctx, source, player, hit);
      yield* bottomCards(ctx, [...rest, ...hits]);
      return;
    }
  }
}

/** Damage a permanent deals itself, rather than the source of the ability. */
function sourceOf(permanent: EnginePermanent): EffectSource {
  return {
    id: permanent.id,
    cardId: permanent.cardId,
    oracleId: permanent.oracleId,
    name: permanent.name,
    controllerId: permanent.controllerId,
  };
}
