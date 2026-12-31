/**
 * What a third set of one-off triggered abilities do that nothing else does: roll a die for each
 * token or counter (Clown Car), flip until a flip is lost (Mirror March), trade places or be
 * sacrificed (Gilded Drake), give three players three gifts (Gluntch).
 */
import type { PlayerId } from '@mtg/shared';

import type { Effect, EffectRef } from '../cards/ability';
import { ofType, selectMatches, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { midSentence, playerOption } from '../present';
import {
  attachPermanent,
  canAttach,
  changeController,
  moveObject,
  moveObjects,
  movePermanentsToGraveyard,
} from '../state/objects';
import {
  canBeSacrificed,
  cardZoneCandidate,
  isCreaturePermanent,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { permanentManaValue } from '../targets/legality';
import { castOneFrom } from './borrowed-casts';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { pickAnyNumber } from './crowd';
import { rollDice } from './dice';
import { bottomCards } from './library-reveal';
import { flipCoin } from './library-splits';
import {
  applyTemporaryStay,
  enterExtrasAttacking,
  removeSomeCounters,
  type EffectSource,
} from './resolve';

/** Effects this module carries out. */
export type FeatEffect = Extract<
  Effect,
  {
    op:
      | 'attachSourceToRandomOpponent'
      | 'banNameOfTargetUntilYourNextTurn'
      | 'borrowAttackerFromHand'
      | 'changeCreatedTokens'
      | 'chooseThen'
      | 'exchangeSourceOrSacrifice'
      | 'exileAnyNumberUntilUpkeep'
      | 'exileChosenCardsTally'
      | 'exileOneOfTopThenMayCast'
      | 'exileTopThenTakeOwned'
      | 'flipUntilLoseThen'
      | 'giftThreePlayers'
      | 'lookThenSacrificeToPut'
      | 'removeFromAnyNumberThen'
      | 'rollEachDie'
      | 'sacrificeHostThenReattach'
      | 'sacrificeOthersReturnEarlier';
  }
>;

/** What the resolving ability lends: its referents, and running more of its instructions. */
export interface FeatTools {
  run: (
    effects: Effect[],
    more?: { x?: number; chosen?: EnginePermanent; as?: PlayerId },
  ) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  amount: (value: Extract<FeatEffect, { op: 'rollEachDie' }>['count']) => number;
  source: () => EnginePermanent | undefined;
  /** The still legal permanents, and the cards, chosen for one target slot. */
  permanents: (slot: number) => EnginePermanent[];
  cards: (slot: number) => string[];
  /** Tokens this resolution has created. */
  created: () => EnginePermanent[];
}

const CREATURE = ofType('Creature');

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

const manaValueOf = (ctx: GameContext, card: EngineCardObject): number =>
  cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0;

const permanentWith = (ctx: GameContext, id: string | null): EnginePermanent | undefined =>
  ctx.state.battlefield.find((permanent) => permanent.id === id);

const inExile = (ctx: GameContext, moved: readonly ({ id: string } | null)[]): EngineCardObject[] =>
  moved.flatMap((card) => {
    const exiled = ctx.state.exile.find((one) => one.id === card?.id);
    return exiled === undefined ? [] : [exiled];
  });

export function* resolveTriggerFeat(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: FeatEffect,
  tools: FeatTools,
): GameGen<void> {
  switch (effect.op) {
    case 'attachSourceToRandomOpponent': {
      // Moved without targeting, to a player other than the one it already enchants.
      const aura = tools.source();
      if (aura === undefined) return;
      const others = opponentsOf(ctx, player.id).filter(
        (opponent) => !opponent.hasLost && opponent.id !== (aura.attachedTo as string | null),
      );
      const chosen = others[ctx.rng.nextInt(Math.max(1, others.length))];
      if (chosen === undefined) return;
      aura.attachedTo = chosen.id as unknown as EnginePermanent['attachedTo'];
      aura.timestamp = ctx.state.nextTimestamp++;
      emit(ctx, 'attach', { equipment: aura.name, to: chosen.id });
      return;
    }
    case 'banNameOfTargetUntilYourNextTurn': {
      const target = permanentWith(ctx, tools.ref(effect.target));
      if (target === undefined) return;
      (ctx.state.namedSpellBans ??= []).push({
        playerId: target.ownerId,
        name: target.name,
        expires: {
          kind: 'untilNextTurn',
          playerId: player.id,
          setTurn: ctx.state.turnNumber,
        },
      });
      return;
    }
    case 'borrowAttackerFromHand': {
      const defenderId = tools.ref('eventPlayer');
      const defender = ctx.state.players.find((one) => one.id === (defenderId as unknown));
      if (defender === undefined || defender.hasLost) return;
      yield* tools.run([{ op: 'lookAtHand', target: 'eventPlayer' }]);
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may put a creature card from ${defender.id}'s hand onto the battlefield, attacking.`,
        cards: defender.hand.filter((card) => cardMatches(ctx, source, card, CREATURE)),
        type: 'pickCard',
        verb: 'Put onto the battlefield',
        decline: { type: 'decline', description: 'Put no card', verb: 'Decline' },
      });
      if (chosen === null) return;
      const entered = yield* moveObject(ctx, chosen, {
        zone: 'battlefield',
        controllerId: player.id,
        entersTapped: true,
      });
      const creature = permanentWith(ctx, entered?.id ?? null);
      if (entered === null || creature === undefined) return;
      if (player.id === ctx.state.currentTurnPlayer)
        yield* enterExtrasAttacking(ctx, player, source.name, [creature], [defender.id], true);
      applyTemporaryStay(ctx, source, entered, { atNextEndStep: 'returnToHand' });
      return;
    }
    case 'changeCreatedTokens': {
      const changed = tools
        .created()
        .filter((token) => matchesSelector(ctx, token, effect.filter, source));
      if (changed.length === 0) return;
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: source.cardId,
        description: `${changed.map((token) => token.name).join(', ')}: changed characteristics`,
        targetCardIds: changed.map((token) => token.cardId),
        targetObjectIds: changed.map((token) => token.id),
        kind: 'changeCharacteristics',
        changes: effect.changes,
        duration: 'permanent',
        timestamp: ctx.state.nextTimestamp++,
      });
      return;
    }
    case 'chooseThen': {
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: choose a permanent`,
        cards: ctx.state.battlefield.filter((permanent) =>
          matchesSelector(ctx, permanent, effect.selector, source),
        ),
        type: 'pickPermanent',
        verb: 'Choose',
      });
      if (chosen !== null) yield* tools.run(effect.then, { chosen });
      return;
    }
    case 'exchangeSourceOrSacrifice': {
      const own = tools.source();
      const [theirs] = tools.permanents(effect.targetSlot);
      if (own === undefined) return;
      if (theirs !== undefined && theirs.controllerId !== own.controllerId) {
        const [mine, other] = [own.controllerId, theirs.controllerId];
        changeController(ctx, own, other);
        changeController(ctx, theirs, mine);
        for (const [permanent, newController] of [
          [own, other],
          [theirs, mine],
        ] as const)
          emit(ctx, 'gainControl', {
            source: source.name,
            target: permanent.name,
            newController,
          });
        return;
      }
      if (own.controllerId === player.id && canBeSacrificed(ctx, own))
        yield* movePermanentsToGraveyard(ctx, [own], 'sacrifice');
      return;
    }
    case 'exileAnyNumberUntilUpkeep': {
      const candidates = ctx.state.battlefield.filter((permanent) =>
        matchesSelector(ctx, permanent, effect.selector, source),
      );
      const chosen = yield* pickAnyNumber(
        ctx,
        player.id,
        (taken: readonly EnginePermanent[]) => candidates.filter((one) => !taken.includes(one)),
        {
          prompt: `${source.name}: exile any number of permanents until your next upkeep`,
          type: 'pickPermanent',
          verb: 'Exile',
          done: 'Exile no more',
        },
      );
      if (chosen.length === 0) return;
      const exiled = inExile(ctx, yield* moveObjects(ctx, chosen, { zone: 'exile' }));
      if (exiled.length === 0) return;
      ctx.state.delayedTriggers.push({
        id: `dt-${ctx.state.nextObjectNum++}`,
        sourceCardId: source.cardId,
        sourceOracleId: source.oracleId,
        controllerId: player.id,
        when: 'upkeep',
        player: 'you',
        expiry: 'onFire',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'returnExiledCards', objectIds: exiled.map((card) => card.id) }],
          description: "Return the exiled cards to the battlefield under their owner's control",
        },
      });
      return;
    }
    case 'exileChosenCardsTally': {
      const ids = tools.cards(effect.targetSlot);
      const cards = ctx.state.players
        .flatMap((one) => one.graveyard)
        .filter((card) => ids.includes(card.id));
      if (cards.length === 0) return;
      const exiled = inExile(ctx, yield* moveObjects(ctx, cards, { zone: 'exile' }));
      const matching = exiled.filter((card) => cardMatches(ctx, source, card, effect.filter));
      if (matching.length > 0) yield* tools.run(effect.then, { x: matching.length });
      const others = exiled.length - matching.length;
      if (others > 0) yield* tools.run(effect.otherwise, { x: others });
      return;
    }
    case 'exileOneOfTopThenMayCast': {
      const looked = player.library.slice(0, Math.max(0, tools.amount(effect.count)));
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may exile one of these cards.`,
        cards: looked.filter((card) => cardMatches(ctx, source, card, effect.filter)),
        type: 'pickCard',
        verb: 'Exile',
        decline: { type: 'decline', description: 'Exile no card', verb: 'Decline' },
      });
      const exiled =
        chosen === null ? [] : inExile(ctx, [yield* moveObject(ctx, chosen, { zone: 'exile' })]);
      yield* bottomCards(
        ctx,
        looked.filter((card) => card !== chosen),
      );
      yield* castOneFrom(
        ctx,
        source,
        player,
        exiled,
        { op: 'castOneFree', from: 'yourHand' },
        Infinity,
      );
      return;
    }
    case 'exileTopThenTakeOwned': {
      const owner = ctx.state.players.find(
        (one) => one.id === (tools.ref(effect.target) as unknown),
      );
      if (owner === undefined || owner.hasLost) return;
      yield* moveObjects(ctx, owner.library.slice(0, effect.count), { zone: 'exile' });
      // A face-down card has no characteristics to be a land with (CR 406.3a, 708.2).
      const lands = ctx.state.exile.filter(
        (card) =>
          card.ownerId === owner.id &&
          card.faceDownVisibleTo === undefined &&
          cardMatches(ctx, source, card, effect.filter),
      );
      const chosen = yield* pickAnyNumber(
        ctx,
        player.id,
        (taken: readonly EngineCardObject[]) => lands.filter((one) => !taken.includes(one)),
        {
          prompt: `${source.name}: put any number of ${owner.id}'s exiled cards onto the battlefield`,
          type: 'pickCard',
          verb: 'Put onto the battlefield',
          done: 'Put no more cards',
        },
      );
      if (chosen.length > 0)
        yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: player.id });
      return;
    }
    case 'flipUntilLoseThen': {
      let won = 0;
      while (yield* flipCoin(ctx, source, player)) {
        won += 1;
        emit(ctx, 'coinFlip', { player: player.id, source: source.name, won: true }, player.id);
      }
      emit(ctx, 'coinFlip', { player: player.id, source: source.name, won: false }, player.id);
      if (won > 0) yield* tools.run(effect.then, { x: won });
      return;
    }
    case 'giftThreePlayers': {
      const chosen: PlayerId[] = [];
      for (const gift of effect.cases) {
        const left = ctx.state.players.filter((one) => !one.hasLost && !chosen.includes(one.id));
        if (left.length === 0) return;
        const answer = yield {
          decisionType: 'general' as const,
          player: player.id,
          prompt: `${source.name}: choose a player to ${midSentence(gift.description)}.`,
          options: left.map((one) =>
            playerOption(one.id, one.id, {
              type: 'choosePlayer',
              description: `${one.id}: ${gift.description}`,
              verb: 'Choose',
            }),
          ),
        };
        const receiver = left[answer.index];
        if (receiver === undefined) throw new Error('engine bug: invalid mandatory player choice');
        chosen.push(receiver.id);
        yield* tools.run(gift.effects, { as: receiver.id });
      }
      return;
    }
    case 'lookThenSacrificeToPut': {
      const looked = player.library.slice(0, effect.count);
      const seen = new Set(looked.map((card) => card.id));
      // The cards are seen before the sacrifice is decided.
      player.knownLibraryTops = [
        ...(player.knownLibraryTops ?? []).filter((entry) => !seen.has(entry.objectId)),
        ...looked.map((card) => ({ owner: player.id, objectId: card.id })),
      ];
      emit(ctx, 'lookAtLibraryTop', { player: player.id, target: player.id }, player.id);
      const given = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may sacrifice a creature. The top cards are ${looked.map((card) => card.name).join(', ')}.`,
        cards: ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === player.id &&
            isCreaturePermanent(ctx, permanent) &&
            canBeSacrificed(ctx, permanent),
        ),
        type: 'sacrifice',
        verb: 'Sacrifice',
        decline: { type: 'decline', description: "Don't sacrifice a creature", verb: 'Decline' },
      });
      let put: EngineCardObject | null = null;
      if (given !== null) {
        const most = 1 + permanentManaValue(ctx, given);
        yield* movePermanentsToGraveyard(ctx, [given], 'sacrifice');
        put = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${source.name}: you may put a creature card with mana value ${most} or less onto the battlefield.`,
          cards: looked.filter(
            (card) =>
              player.library.includes(card) &&
              cardMatches(ctx, source, card, effect.filter) &&
              manaValueOf(ctx, card) <= most,
          ),
          type: 'pickCard',
          verb: 'Put onto the battlefield',
          decline: { type: 'decline', description: 'Put no card', verb: 'Decline' },
        });
        if (put !== null)
          yield* moveObject(ctx, put, { zone: 'battlefield', controllerId: player.id });
      }
      player.knownLibraryTops = player.knownLibraryTops.filter(
        (entry) => !seen.has(entry.objectId),
      );
      yield* bottomCards(
        ctx,
        looked.filter((card) => card !== put && player.library.includes(card)),
      );
      return;
    }
    case 'removeFromAnyNumberThen': {
      const { counter } = effect;
      const candidates = ctx.state.battlefield.filter(
        (permanent) =>
          (permanent.counters[counter] ?? 0) > 0 &&
          matchesSelector(ctx, permanent, effect.selector, source),
      );
      const chosen = yield* pickAnyNumber(
        ctx,
        player.id,
        (taken: readonly EnginePermanent[]) =>
          candidates.filter(
            (one) =>
              taken.filter((other) => other === one).length <
              (effect.perCounter === true ? (one.counters[counter] ?? 0) : 1),
          ),
        {
          prompt:
            effect.perCounter === true
              ? `${source.name}: remove any number of ${counter} counters`
              : `${source.name}: remove a ${counter} counter from any number of permanents`,
          type: 'pickPermanent',
          verb: 'Remove a counter',
          done: 'Remove no more',
        },
      );
      for (const permanent of new Set(chosen))
        removeSomeCounters(
          ctx,
          permanent,
          counter,
          chosen.filter((other) => other === permanent).length,
        );
      if (chosen.length > 0) yield* tools.run(effect.then, { x: chosen.length });
      return;
    }
    case 'rollEachDie': {
      const results = rollDice(
        ctx,
        player.id,
        source.name,
        tools.amount(effect.count),
        effect.sides,
      );
      const odd = results.filter((result) => result % 2 === 1).length;
      if (odd > 0) yield* tools.run(effect.then, { x: odd });
      if (results.length > odd) yield* tools.run(effect.otherwise, { x: results.length - odd });
      return;
    }
    case 'sacrificeHostThenReattach': {
      const host = permanentWith(ctx, tools.ref('triggerObject'));
      const aura = tools.source();
      const gone =
        host !== undefined && host.controllerId === player.id && canBeSacrificed(ctx, host);
      if (gone) yield* movePermanentsToGraveyard(ctx, [host], 'sacrifice');
      if (aura === undefined || !ctx.state.battlefield.includes(aura)) return;
      const next = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: attach it to a creature you control`,
        cards: ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === player.id &&
            isCreaturePermanent(ctx, permanent) &&
            canAttach(ctx, aura, permanent),
        ),
        type: 'attach',
        verb: 'Attach',
      });
      const moved = next !== null && attachPermanent(ctx, aura, next);
      if (gone && moved) yield* tools.run(effect.then);
      return;
    }
    case 'sacrificeOthersReturnEarlier': {
      const own = tools.source();
      const others = ctx.state.battlefield.filter(
        (permanent) => permanent.id !== own?.id && isCreaturePermanent(ctx, permanent),
      );
      const before = new Set(others.map((permanent) => permanent.id));
      yield* movePermanentsToGraveyard(ctx, others, 'sacrifice');
      const back = playersInApnapOrder(ctx).flatMap((one) =>
        one.hasLost
          ? []
          : one.graveyard.filter(
              (card) =>
                cardMatches(ctx, source, card, CREATURE) &&
                (card.leftBattlefieldObjectId === undefined ||
                  !before.has(card.leftBattlefieldObjectId)),
            ),
      );
      if (back.length > 0) yield* moveObjects(ctx, back, { zone: 'battlefield' });
      return;
    }
  }
}

/** The colors a permanent has now, for "protection from each of that creature's colors". */
export const colorsOf = (
  ctx: GameContext,
  permanent: EnginePermanent | undefined,
): ReturnType<typeof computeCharacteristics>['colors'] =>
  permanent === undefined ? [] : computeCharacteristics(ctx, permanent).colors;
