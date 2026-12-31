/**
 * Instructions of instants that trade one thing for another: creatures for the next ones in a
 * library (Chaos Mutation, Synthetic Destiny), a loss for seven cards (Stunning Reversal), a host
 * for its attachments (Fumble), and piles, votes and face-down cards.
 */
import type { ObjectId, PlayerId } from '@mtg/shared';
import type { Effect, EffectRef } from '../cards/ability';
import { ofType, selectMatches, type Selector } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { cardOption, plainOption } from '../present';
import {
  attachPermanent,
  canAttach,
  changeController,
  moveObject,
  moveObjects,
  movePermanentsTogether,
  playerById,
  queueTriggersForObject,
  spellManaValue,
} from '../state/objects';
import {
  cardZoneCandidate,
  findPermanent,
  getDefByOracleId,
  playersInApnapOrder,
  spellDefinitionOf,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import { pickAnyNumber } from './crowd';
import { rollDice } from './dice';
import { turnPermanentFaceUp } from './face-up';
import { bottomCards, revealCard, revealFromTopUntil } from './library-reveal';
import {
  addCounters,
  chooseOpponentForSharedEffect,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import { castVotes, finishVoting } from './votes';

type InstantTrade = Extract<
  Effect,
  {
    op:
      | 'swapForRevealed'
      | 'exileEachRevealLater'
      | 'replaceNextGameLoss'
      | 'rollToReturnCards'
      | 'turnTargetFaceUp'
      | 'returnWithCostCardAtUpkeep'
      | 'bounceKeepingAttachments'
      | 'twoFaceDownPiles'
      | 'secretVoteToStun'
      | 'mayAttachEach'
      | 'castSeveralFree'
      | 'exileEachChosenCloakTops'
      | 'cloakTargetAmongTops'
      | 'eventPlayerShufflesOwnCreature';
  }
>;

interface Tools {
  target: (ref: EffectRef) => ObjectId | null;
  chosen: (slot: number) => EnginePermanent[];
  matching: (selector: Selector) => EnginePermanent[];
  destroy: (permanents: EnginePermanent[]) => GameGen<unknown>;
  eventPlayer: () => PlayerId | null;
  costCardId: string | undefined;
}

const namesOf = (cards: readonly { name: string }[]): string =>
  cards.length === 0 ? 'nothing' : cards.map((card) => card.name).join(', ');

/** Put face down onto the battlefield as a 2/2 with ward {2} (CR 701.58a). */
export const CLOAKED = { faceDown: true, manifested: true, faceDownWard: true } as const;

/** Exile these permanents together; the ones that really went to exile, tokens included. */
export function* exileTogether(
  ctx: GameContext,
  source: EffectSource,
  permanents: EnginePermanent[],
): GameGen<EnginePermanent[]> {
  for (const perm of permanents) emit(ctx, 'exile', { target: perm.name, source: source.name });
  yield* movePermanentsTogether(ctx, permanents, { zone: 'exile' });
  return permanents.filter(
    (perm) =>
      findPermanent(ctx, perm.id) === undefined &&
      (perm.isToken || ctx.state.exile.some((card) => card.cardId === perm.cardId)),
  );
}

export function* resolveInstantTrade(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: InstantTrade,
  tools: Tools,
): GameGen<void> {
  const permanentAt = (ref: EffectRef): EnginePermanent | undefined => {
    const id = tools.target(ref);
    return id === null ? undefined : findPermanent(ctx, id);
  };
  switch (effect.op) {
    case 'swapForRevealed': {
      const single = effect.target === undefined ? undefined : permanentAt(effect.target);
      const leaving = [
        ...(single === undefined ? [] : [single]),
        ...(effect.targetSlot === undefined ? [] : tools.chosen(effect.targetSlot)),
      ];
      // Who controlled each, and what it was, before anything leaves (CR 608.2h).
      const facts = new Map(
        leaving.map((perm) => [
          perm.id,
          { player: perm.controllerId, types: computeCharacteristics(ctx, perm).types },
        ]),
      );
      // The library is revealed even if the permanent couldn't be destroyed; "for each creature
      // exiled this way" counts only the ones that were.
      let gone = leaving;
      if (effect.how === 'destroy') yield* tools.destroy(leaving);
      else gone = yield* exileTogether(ctx, source, leaving);
      for (const player of playersInApnapOrder(ctx))
        for (const perm of gone) {
          const was = facts.get(perm.id);
          if (was === undefined || was.player !== player.id) continue;
          const { hits, rest } = revealFromTopUntil(ctx, player.id, 1, (card) => {
            const candidate = cardZoneCandidate(ctx, card, player.id);
            return (
              selectMatches(candidate, effect.find, {
                cardId: source.cardId,
                controllerId: player.id,
              }) &&
              (effect.sharesCardType !== true ||
                candidate.types.some((type) => was.types.includes(type)))
            );
          });
          yield* moveObjects(ctx, hits, { zone: 'battlefield', controllerId: player.id });
          yield* bottomCards(ctx, rest);
        }
      return;
    }
    case 'exileEachRevealLater': {
      const gone = yield* exileTogether(ctx, source, tools.matching(effect.selector));
      if (gone.length === 0) return;
      ctx.state.delayedTriggers.push({
        id: `dt-${ctx.state.nextObjectNum++}`,
        sourceCardId: source.cardId,
        sourceOracleId: source.oracleId as never,
        controllerId: source.controllerId,
        when: 'endStep',
        expiry: 'onFire',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'revealUntil',
              who: 'you',
              filter: effect.find,
              count: { kind: 'const', n: gone.length },
              hit: 'battlefield',
              rest: 'shuffle',
            },
          ],
          description: `${source.name}: reveal cards until you reveal ${gone.length} creature ${gone.length === 1 ? 'card' : 'cards'}`,
        },
      });
      return;
    }
    case 'replaceNextGameLoss':
      (ctx.state.gameLossReplacements ??= []).push({
        playerId: controller.id,
        source: source.name,
        draw: effect.draw,
        life: effect.becomesLife,
      });
      return;
    case 'rollToReturnCards': {
      const total = rollDice(ctx, controller.id, source.name, effect.dice, effect.sides).reduce(
        (sum, roll) => sum + roll,
        0,
      );
      const valueOf = (card: EngineCardObject): number =>
        cardZoneCandidate(ctx, card, controller.id).manaValue ?? 0;
      const left = (chosen: readonly EngineCardObject[]): number =>
        chosen.reduce((sum, card) => sum - valueOf(card), total);
      const chosen = yield* pickAnyNumber(
        ctx,
        controller.id,
        (taken: readonly EngineCardObject[]) =>
          controller.graveyard.filter(
            (card) => !taken.includes(card) && valueOf(card) <= left(taken),
          ),
        {
          prompt: `${source.name}: you rolled ${total}. Return any number of cards with total mana value ${total} or less to your hand`,
          type: 'returnToHand',
          verb: 'Return',
          done: 'Return no more',
        },
      );
      yield* moveObjects(ctx, [...chosen], { zone: 'hand' });
      return;
    }
    case 'turnTargetFaceUp': {
      const perm = permanentAt(effect.target);
      if (perm?.faceDown !== true) return;
      // An instant or sorcery card stays face down (CR 701.40g).
      const { types } = getDefByOracleId(ctx, perm.oracleId, perm.name);
      if (types.includes('Instant') || types.includes('Sorcery')) return;
      yield* turnPermanentFaceUp(ctx, perm, controller.id, false);
      return;
    }
    case 'returnWithCostCardAtUpkeep': {
      const chosen = tools.target(effect.target);
      const cards = ctx.state.players
        .flatMap((player) => player.graveyard)
        .filter((card) => card.id === chosen || card.cardId === tools.costCardId);
      ctx.state.delayedTriggers.push({
        id: `dt-${ctx.state.nextObjectNum++}`,
        sourceCardId: source.cardId,
        sourceOracleId: source.oracleId as never,
        controllerId: source.controllerId,
        when: 'upkeep',
        player: 'you',
        expiry: 'onFire',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'returnExiledCards',
              objectIds: cards.map((card) => card.id),
              fromGraveyard: true,
            },
          ],
          description: `Return ${namesOf(cards)} to the battlefield under your control`,
        },
      });
      return;
    }
    case 'bounceKeepingAttachments': {
      const host = permanentAt(effect.target);
      if (host === undefined) return;
      const attached = ctx.state.battlefield.filter((perm) => {
        if (perm.attachedTo !== host.id) return false;
        const { subtypes } = computeCharacteristics(ctx, perm);
        return subtypes.includes('Aura') || subtypes.includes('Equipment');
      });
      emit(ctx, 'returnToHand', { target: host.name });
      yield* moveObject(ctx, host, { zone: 'hand' });
      const taken = attached.flatMap((perm) => findPermanent(ctx, perm.id) ?? []);
      for (const perm of taken) {
        if (perm.controllerId === controller.id) continue;
        changeController(ctx, perm, controller.id);
        emit(ctx, 'gainControl', {
          source: source.name,
          target: perm.name,
          newController: controller.id,
        });
      }
      const next = yield* chooseCard(ctx, {
        player: controller.id,
        prompt: `${source.name}: attach ${namesOf(taken)} to which creature?`,
        cards: tools
          .matching(ofType('Creature'))
          .filter(
            (perm) => perm.id !== host.id && taken.some((each) => canAttach(ctx, each, perm)),
          ),
        type: 'pickPermanent',
        verb: 'Attach to',
      });
      if (next !== null) for (const perm of taken) attachPermanent(ctx, perm, next);
      return;
    }
    case 'twoFaceDownPiles': {
      const piles: EngineCardObject[][] = [];
      for (let pile = 0; pile < 2; pile++) {
        const moved = yield* moveObjects(ctx, controller.library.slice(0, effect.count), {
          zone: 'exile',
          faceDown: true,
        });
        const cards = moved.flatMap((card) =>
          card?.zone === 'exile' ? [card as EngineCardObject] : [],
        );
        for (const card of cards) card.faceDownVisibleTo = [controller.id];
        piles.push(cards);
      }
      if (piles.every((pile) => pile.length === 0)) return;
      const shown = yield {
        decisionType: 'general',
        player: controller.id,
        prompt: `${source.name}: turn which pile face up?`,
        options: piles.map((pile, index) =>
          plainOption({
            type: 'choosePile',
            description: `Turn pile ${index + 1} face up: ${namesOf(pile)}`,
            verb: `Turn pile ${index + 1} face up`,
          }),
        ),
      };
      for (const card of piles[shown.index] ?? []) {
        delete card.exiledFaceDown;
        delete card.faceDownVisibleTo;
        revealCard(ctx, controller.id, card);
      }
      const opponent = yield* chooseOpponentForSharedEffect(
        ctx,
        source,
        controller.id,
        'to choose a pile',
      );
      if (opponent === null) return;
      const picked = yield {
        decisionType: 'general',
        player: opponent,
        prompt: `${source.name}: choose the pile that goes to ${controller.id}'s hand. The other goes to their graveyard.`,
        options: piles.map((pile, index) => {
          const which = index === shown.index ? 'face-up pile' : 'face-down pile';
          return plainOption({
            type: 'choosePile',
            description: `Choose the ${which}: ${index === shown.index ? namesOf(pile) : `${pile.length} ${pile.length === 1 ? 'card' : 'cards'}`}`,
            verb: `Choose ${which}`,
          });
        }),
      };
      const [first = [], second = []] = piles;
      yield* moveObjects(ctx, picked.index === 0 ? first : second, { zone: 'hand' });
      yield* moveObjects(ctx, picked.index === 0 ? second : first, { zone: 'graveyard' });
      return;
    }
    case 'secretVoteToStun': {
      const candidates = tools.matching(effect.selector);
      if (candidates.length === 0) return;
      const order = playersInApnapOrder(ctx).filter((player) => !player.hasLost);
      const start = order.findIndex((player) => player.id === controller.id);
      const cast: { voter: PlayerId; perm: EnginePermanent }[] = [];
      for (const voter of [...order.slice(start), ...order.slice(0, start)]) {
        const votes = yield* castVotes(
          ctx,
          voter.id,
          `${source.name}: secretly vote for a creature ${controller.id} doesn't control.`,
          candidates.map((perm) =>
            cardOption(ctx, perm, {
              viewerId: voter.id,
              type: 'chooseCard',
              description: `Vote for ${perm.name}`,
              verb: 'Vote',
            }),
          ),
        );
        for (const vote of votes) cast.push({ voter: voter.id, perm: candidates[vote]! });
      }
      finishVoting(
        ctx,
        controller.id,
        cast.map(({ voter, perm }) => ({ voter, choice: perm.id })),
      );
      // The votes are revealed together, once every player has voted.
      for (const { voter, perm } of cast)
        emit(
          ctx,
          'vote',
          { source: source.name, voter, objectId: perm.id, name: perm.name },
          voter,
        );
      for (const perm of candidates) {
        const votes = cast.filter((vote) => vote.perm === perm).length;
        if (votes === 0) continue;
        yield* addCounters(ctx, source, perm, 'stun', votes);
        if (perm.tapped) continue;
        perm.tapped = true;
        queueTriggersForObject(ctx, 'becomesTapped', perm);
      }
      return;
    }
    case 'mayAttachEach':
      for (const { id } of tools.matching(effect.selector)) {
        const item = findPermanent(ctx, id);
        if (item === undefined) continue;
        const host = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: attach ${item.name} to which creature?`,
          cards: tools
            .matching(effect.hosts)
            .filter((perm) => perm.id !== item.attachedTo && canAttach(ctx, item, perm)),
          type: 'pickPermanent',
          verb: 'Attach to',
          decline: {
            type: 'decline',
            description: `Leave ${item.name} where it is`,
            verb: 'Leave it',
          },
        });
        if (host !== null) attachPermanent(ctx, item, host);
      }
      return;
    case 'castSeveralFree': {
      let left = effect.totalManaValue;
      for (let spell = 0; spell < effect.most; spell++) {
        const allowed =
          (card: EngineCardObject) => (definition: ReturnType<typeof getDefByOracleId>) =>
            selectMatches(cardZoneCandidate(ctx, card, controller.id, definition), effect.filter, {
              cardId: source.cardId,
              controllerId: controller.id,
            });
        const card = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may cast up to ${effect.most - spell} more with total mana value ${left} or less.`,
          cards: [...controller.graveyard, ...controller.hand].filter((one) =>
            freeCardIsCastable(ctx, one, controller.id, left + 1, 0, allowed(one)),
          ),
          type: 'castFree',
          verb: 'Cast for free',
          describe: (one) => `Cast ${one.name} without paying its mana cost`,
          decline: { type: 'stopCasting', description: 'Cast no more spells', verb: 'Done' },
        });
        if (card === null) return;
        const { cardId } = card;
        yield* resolveFreeCard(ctx, card, controller.id, left + 1, 0, allowed(card), true);
        const entry = ctx.state.stack.find((one) => one.card?.cardId === cardId);
        if (entry !== undefined)
          left -= spellManaValue(spellDefinitionOf(ctx, entry), entry.announcedX);
      }
      return;
    }
    case 'exileEachChosenCloakTops': {
      const gone = yield* exileTogether(ctx, source, tools.chosen(effect.targetSlot));
      for (const player of playersInApnapOrder(ctx))
        for (const perm of gone) {
          const top = player.library[0];
          if (perm.controllerId === player.id && top !== undefined)
            yield* moveObject(ctx, top, {
              zone: 'battlefield',
              controllerId: player.id,
              ...CLOAKED,
            });
        }
      return;
    }
    case 'cloakTargetAmongTops': {
      const perm = permanentAt(effect.target);
      if (perm === undefined) return;
      const tops = controller.library.slice(0, effect.count);
      const moved = [
        yield* moveObject(ctx, perm, { zone: 'exile', faceDown: true }),
        ...(yield* moveObjects(ctx, tops, { zone: 'exile', faceDown: true })),
      ];
      const pile = moved.flatMap((card) =>
        card?.zone === 'exile' ? [card as EngineCardObject] : [],
      );
      for (const card of pile) card.faceDownVisibleTo = [];
      ctx.rng.shuffle(pile);
      yield* moveObjects(ctx, pile, {
        zone: 'battlefield',
        controllerId: controller.id,
        entersTapped: true,
        ...CLOAKED,
      });
      return;
    }
    case 'eventPlayerShufflesOwnCreature': {
      const id = tools.eventPlayer();
      if (id === null) return;
      const player = playerById(ctx, id);
      const perm = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: shuffle which creature you own into your library?`,
        cards: tools.matching(ofType('Creature')).filter((each) => each.ownerId === player.id),
        type: 'pickPermanent',
        verb: 'Shuffle in',
      });
      if (perm === null) return;
      yield* moveObject(ctx, perm, { zone: 'library', libraryPosition: 'top' });
      shuffleLibrary(ctx, player);
    }
  }
}

/** Starts noting what noncombat damage is dealt to; the result ends it and says what was. */
export function watchDamage(
  ctx: GameContext,
): () => { permanents: Set<ObjectId>; players: PlayerId[] } {
  const earlier = ctx.damagedThisWay;
  const permanents = (ctx.damagedThisWay = new Set<ObjectId>());
  const before = { ...ctx.state.damageDealtToPlayersThisTurn };
  return () => {
    if (earlier === undefined) delete ctx.damagedThisWay;
    else {
      ctx.damagedThisWay = earlier;
      for (const id of permanents) earlier.add(id);
    }
    const players = ctx.state.players.filter(
      ({ id }) => (ctx.state.damageDealtToPlayersThisTurn[id] ?? 0) > (before[id] ?? 0),
    );
    return { permanents, players: players.map(({ id }) => id) };
  };
}

/** Aurelia's Fury: the creatures dealt damage become tapped, and the players are quieted. */
export function stunDamaged(
  ctx: GameContext,
  damaged: { permanents: Set<ObjectId>; players: PlayerId[] },
): void {
  for (const id of damaged.permanents) {
    const perm = findPermanent(ctx, id);
    if (perm === undefined || perm.tapped) continue;
    if (!computeCharacteristics(ctx, perm).types.includes('Creature')) continue;
    perm.tapped = true;
    queueTriggersForObject(ctx, 'becomesTapped', perm);
  }
  if (damaged.players.length === 0) return;
  const quiet = { ...(ctx.state.noncreatureSpellsProhibitedPlayers ?? {}) };
  for (const id of damaged.players) quiet[id] = ctx.state.turnNumber;
  ctx.state.noncreatureSpellsProhibitedPlayers = quiet;
  emit(ctx, 'spellCastingProhibited', {
    turn: ctx.state.turnNumber,
    players: damaged.players,
    noncreature: true,
  });
}
