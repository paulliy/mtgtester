/**
 * What a sixth set of one-off triggered abilities do that nothing else does: cards playable on the
 * turns you attacked with something (Neyali), what a vote's voters get (Erestor), coins flipped by
 * each player (Goblin Assassin), lands evened out (Scholarship Sponsor).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Effect, EffectRef } from '../cards/ability';
import {
  allOf,
  manaValueAtMost,
  not,
  OTHER,
  ofType,
  type Selector,
  YOURS,
} from '../cards/selector';
import { TREASURE } from '../cards/tokens';
import type { Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { counted, pickOf } from '../present';
import {
  attachPermanent,
  createTokenGroups,
  moveObject,
  moveObjects,
  movePermanentsToGraveyard,
  queueTriggersForEvent,
} from '../state/objects';
import {
  canBeSacrificed,
  cardZoneCandidate,
  findPermanent,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type { SelectorCandidate } from '../cards/selector';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { permanentManaValue } from '../targets/legality';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { bottomCards, revealCard, revealFromTopUntil } from './library-reveal';
import { searchedLibrary } from './library-search';
import { flipCoin } from './library-splits';
import { collectEvidence, evidenceIn } from './lone-acts';
import {
  addCounterPlacements,
  dealDamageToObject,
  destroySimultaneously,
  drawCards,
  loseLife,
  removeSomeCounters,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import { enterTogether } from './sorcery-acts';
import { ask, cardMatches, chooseAny, inExile, livingPlayer, manaValueOf } from './trigger-gambits';
import { sharingCreatureType } from './trigger-forms';

/** Effects this module carries out. */
export type MoveEffect = Extract<
  Effect,
  {
    op:
      | 'attachChosenToEventObject'
      | 'catchUpOnBasics'
      | 'convokersGetCounter'
      | 'damageRandomOpponent'
      | 'destroyOneLandEach'
      | 'destroyThenBurnController'
      | 'eachExilesFromGraveyardThen'
      | 'eachExilesTopYouPlayLesser'
      | 'eachFlipsOrSacrifices'
      | 'eventPlayerMayCheer'
      | 'eventPlayerMayDrawForTax'
      | 'exileKinThenCounters'
      | 'exileTopThenSacrificeToPlay'
      | 'exileTopsForAttackTurns'
      | 'extraUpkeepsAfterPhase'
      | 'flipUpTo'
      | 'mayCollectEvidenceThen'
      | 'mayCopyAnother'
      | 'mayTakeTopThen'
      | 'mayTapThen'
      | 'opponentsSacrificeSharingType'
      | 'revealHandLandsEnter'
      | 'revealTopMayPutChanged'
      | 'sacrificeAtRandomUntilLand'
      | 'settleVotes'
      | 'spendCountersToExile'
      | 'surveilThenTake'
      | 'takeUntilFromLibrary'
      | 'tradeGraveyardChoices'
      | 'weakerAttackerGains';
  }
>;

/** What the resolving ability lends: its referents, and running more of its instructions. */
export interface MoveTools {
  /** `as` another player: the instructions' "you"; `chosen`: their `triggerObject`. */
  run: (
    effects: Effect[],
    more?: { x?: number; as?: PlayerId; chosen?: EnginePermanent },
  ) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  amount: (value: Value) => number;
  source: () => EnginePermanent | undefined;
  /** The permanents a slot names that are still legal targets. */
  permanents: (slot: number) => EnginePermanent[];
  /** The event's object, as it last existed. */
  event: () => SelectorCandidate | undefined;
  /** The creatures tapped for convoke to cast the source. */
  convokers: () => readonly ObjectId[];
}

const LAND = ofType('Land');

const living = (ctx: GameContext): EnginePlayerState[] =>
  playersInApnapOrder(ctx).filter((one) => !one.hasLost);

export const livingOpponents = (ctx: GameContext, player: PlayerId): EnginePlayerState[] =>
  opponentsOf(ctx, player).filter((one) => !one.hasLost);

const isLand = (ctx: GameContext, permanent: EnginePermanent): boolean =>
  computeCharacteristics(ctx, permanent).types.includes('Land');

/** Each opponent, by whether they voted for a choice the player did, or for one they didn't. */
function* settleVotes(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'settleVotes' }>,
  tools: MoveTools,
): GameGen<void> {
  const votes = ctx.state.finishedVotes?.[tools.amount({ kind: 'damageDealt' })] ?? [];
  const yours = new Set(
    votes.filter((vote) => vote.voter === player.id).map((vote) => vote.choice),
  );
  const voted = (id: PlayerId, shared: boolean): boolean =>
    votes.some((vote) => vote.voter === id && yours.has(vote.choice) === shared);
  const opponents = playersInApnapOrder(ctx).filter((one) =>
    livingOpponents(ctx, player.id).includes(one),
  );
  const alike = opponents.filter((one) => voted(one.id, true));
  const others = opponents.filter((one) => voted(one.id, false));
  switch (effect.verdict) {
    case 'othersLoseLife':
      for (const one of others) loseLife(ctx, one, effect.amount ?? 0);
      return;
    case 'treasuresAndScry':
      if (alike.length > 0)
        yield* createTokenGroups(
          ctx,
          alike.map((one) => ({ id: one.id, tokens: [{ spec: TREASURE, count: 1 }] })),
        );
      if (others.length > 0) yield* tools.run([{ op: 'scry', count: others.length }]);
      return;
    case 'allMayScry':
      for (const one of living(ctx))
        if (
          (one === player || alike.includes(one)) &&
          (yield* ask(one.id, `${source.name}: scry ${effect.amount ?? 0}?`, [
            `Scry ${effect.amount ?? 0}`,
            "Don't scry",
          ])) === 0
        )
          yield* tools.run([{ op: 'scry', count: effect.amount ?? 0 }], { as: one.id });
  }
}

/** Scholarship Sponsor: measured once, found by each player, and put down together. */
function* catchUpOnBasics(ctx: GameContext, source: EffectSource, filter: Selector): GameGen<void> {
  const lands = new Map(
    living(ctx).map((one) => [
      one.id,
      ctx.state.battlefield.filter((perm) => perm.controllerId === one.id && isLand(ctx, perm))
        .length,
    ]),
  );
  const most = Math.max(0, ...lands.values());
  const searching = living(ctx).filter((one) => (lands.get(one.id) ?? 0) < most);
  const found: { by: EnginePlayerState; cards: EngineCardObject[] }[] = [];
  for (const one of searching)
    found.push({
      by: one,
      cards: yield* chooseAny(ctx, {
        player: one.id,
        prompt: `${source.name}: find up to ${counted(most - (lands.get(one.id) ?? 0), 'basic land card')}`,
        cards: searchedLibrary(ctx, one).filter((card) => cardMatches(ctx, source, card, filter)),
        type: 'findCard',
        verb: 'Find',
        done: 'Find no more',
        most: most - (lands.get(one.id) ?? 0),
      }),
    });
  for (const { by, cards } of found) {
    if (cards.length > 0)
      yield* moveObjects(ctx, cards, {
        zone: 'battlefield',
        controllerId: by.id,
        entersTapped: true,
      });
    shuffleLibrary(ctx, by);
  }
}

/** Krenko's Buzzcrusher: the lands are chosen, not targeted, and destroyed together. */
function* destroyOneLandEach(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<void> {
  const chosen: EnginePermanent[] = [];
  for (const one of living(ctx)) {
    const land = yield* chooseCard<EnginePermanent>(ctx, {
      player: player.id,
      prompt: `${source.name}: destroy a nonbasic land ${one.id} controls?`,
      cards: ctx.state.battlefield.filter(
        (perm) =>
          perm.controllerId === one.id &&
          isLand(ctx, perm) &&
          !computeCharacteristics(ctx, perm).supertypes.includes('Basic'),
      ),
      type: 'pickPermanent',
      verb: 'Destroy',
      decline: { type: 'decline', description: 'Destroy none of these', verb: 'Decline' },
    });
    if (land !== null) chosen.push(land);
  }
  for (const { controllerId } of yield* destroySimultaneously(ctx, source, chosen, false)) {
    const owner = livingPlayer(ctx, controllerId);
    if (
      owner === undefined ||
      (yield* ask(owner.id, `${source.name}: search your library for a basic land card?`, [
        'Search',
        "Don't search",
      ])) !== 0
    )
      continue;
    const found = yield* chooseCard(ctx, {
      player: owner.id,
      prompt: `${source.name}: find a basic land card`,
      cards: searchedLibrary(ctx, owner).filter((card) => cardMatches(ctx, source, card, filter)),
      type: 'findCard',
      verb: 'Find',
      decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
    });
    if (found !== null)
      yield* moveObject(ctx, found, {
        zone: 'battlefield',
        controllerId: owner.id,
        entersTapped: true,
      });
    shuffleLibrary(ctx, owner);
  }
}

/** One card, exiled from the top of a library. */
function* exileTops(
  ctx: GameContext,
  owner: EnginePlayerState,
  count: number,
): GameGen<EngineCardObject[]> {
  return inExile(
    ctx,
    yield* moveObjects(ctx, owner.library.slice(0, Math.max(0, count)), { zone: 'exile' }),
  );
}

export function* resolveTriggerMove(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: MoveEffect,
  tools: MoveTools,
): GameGen<void> {
  switch (effect.op) {
    case 'attachChosenToEventObject': {
      const host = findPermanent(ctx, tools.ref(effect.onto ?? 'triggerObject') ?? '');
      if (host === undefined) return;
      for (const gear of tools.permanents(effect.targetSlot)) attachPermanent(ctx, gear, host);
      return;
    }
    case 'catchUpOnBasics':
      yield* catchUpOnBasics(ctx, source, effect.filter);
      return;
    case 'convokersGetCounter': {
      const convokers = tools.convokers();
      yield* addCounterPlacements(
        ctx,
        source,
        ctx.state.battlefield
          .filter((perm) => convokers.includes(perm.id))
          .map((perm) => ({
            perm,
            counter: effect.counter,
            count: 1,
            placingPlayerId: player.id,
          })),
      );
      return;
    }
    case 'damageRandomOpponent': {
      const opponents = livingOpponents(ctx, player.id);
      const chosen = opponents[ctx.rng.nextInt(Math.max(1, opponents.length))];
      if (chosen !== undefined)
        yield* dealDamageToObject(ctx, source, chosen.id, tools.amount(effect.amount));
      return;
    }
    case 'destroyOneLandEach':
      yield* destroyOneLandEach(ctx, source, player, effect.filter);
      return;
    case 'destroyThenBurnController': {
      const target = findPermanent(ctx, tools.ref(effect.target) ?? '');
      if (target === undefined) return;
      const destroyed = yield* destroySimultaneously(ctx, source, [target], false);
      const amount = tools.amount(effect.amount);
      for (const { buried, controllerId } of destroyed)
        if (buried) yield* dealDamageToObject(ctx, source, controllerId, amount);
      return;
    }
    case 'eachExilesFromGraveyardThen': {
      const chosen: EngineCardObject[] = [];
      for (const one of living(ctx)) {
        const card = yield* chooseCard(ctx, {
          player: one.id,
          prompt: `${source.name}: exile a card from your graveyard`,
          cards: one.graveyard,
          type: 'exile',
          verb: 'Exile',
        });
        if (card !== null) chosen.push(card);
      }
      const exiled = inExile(ctx, yield* moveObjects(ctx, chosen, { zone: 'exile' }));
      const x = exiled.filter((card) => cardMatches(ctx, source, card, effect.counted)).length;
      if (x > 0) yield* tools.run([{ op: 'reflexiveTrigger', then: effect.then }], { x });
      return;
    }
    case 'eachExilesTopYouPlayLesser': {
      const tops = living(ctx).flatMap((one) => one.library.slice(0, 1));
      const exiled = inExile(ctx, yield* moveObjects(ctx, tops, { zone: 'exile' }));
      const yours = exiled.find((card) => card.ownerId === player.id);
      if (yours === undefined) return;
      const worth = manaValueOf(ctx, yours);
      for (const card of exiled)
        if (card === yours || manaValueOf(ctx, card) < worth)
          grantExiledPlay(ctx, player.id, card, { until: 'endOfTurn', free: true });
      return;
    }
    case 'eachFlipsOrSacrifices': {
      const tails: EnginePlayerState[] = [];
      for (const one of living(ctx)) {
        const heads = yield* flipCoin(ctx, source, one);
        emit(ctx, 'coinFlip', { player: one.id, source: source.name, won: heads }, one.id);
        if (!heads) tails.push(one);
      }
      const given: EnginePermanent[] = [];
      for (const one of tails) {
        const pick = yield* chooseCard<EnginePermanent>(ctx, {
          player: one.id,
          prompt: `${source.name}: sacrifice a creature`,
          cards: ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === one.id &&
              canBeSacrificed(ctx, perm) &&
              matchesSelector(ctx, perm, effect.selector, source),
          ),
          type: 'sacrifice',
          verb: 'Sacrifice',
        });
        if (pick !== null) given.push(pick);
      }
      yield* movePermanentsToGraveyard(ctx, given, 'sacrifice');
      return;
    }
    case 'eventPlayerMayCheer': {
      const cheering = livingPlayer(ctx, tools.ref('eventPlayer'));
      const self = tools.source();
      if (
        cheering === undefined ||
        self === undefined ||
        (yield* ask(cheering.id, `${source.name}: put a ${effect.counter} counter on it?`, [
          `Put a ${effect.counter} counter on ${self.name}`,
          'Decline',
        ])) !== 0
      )
        return;
      const placed = yield* addCounterPlacements(ctx, source, [
        { perm: self, counter: effect.counter, count: 1, placingPlayerId: cheering.id },
      ]);
      const n = Object.values(self.counters).reduce((sum, count) => sum + count, 0);
      if ((placed.get(self.id) ?? 0) > 0 && n > 0)
        yield* tools.run([
          { op: 'addMana', amount: { kind: 'const', n }, colors: ['C'], player: 'eventPlayer' },
        ]);
      return;
    }
    case 'eventPlayerMayDrawForTax': {
      const drawing = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (
        drawing === undefined ||
        (yield* ask(
          drawing.id,
          `${source.name}: draw an additional card? Spells you cast this turn will cost {${effect.tax}} more.`,
          ['Draw a card', 'Decline'],
        )) !== 0 ||
        (yield* drawCards(ctx, drawing, 1)) === 0
      )
        return;
      yield* tools.run(
        [
          {
            op: 'thisTurnAbility',
            abilities: [],
            ruleStatics: [{ kind: 'spellCostIncrease', amount: effect.tax, yoursOnly: true }],
          },
        ],
        { as: drawing.id },
      );
      return;
    }
    case 'exileKinThenCounters': {
      const card = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may exile another creature card from your graveyard`,
        cards: player.graveyard.filter(
          (one) =>
            one.cardId !== source.cardId && cardMatches(ctx, source, one, ofType('Creature')),
        ),
        type: 'exile',
        verb: 'Exile',
        decline: { type: 'decline', description: 'Exile nothing', verb: 'Decline' },
      });
      if (card === null) return;
      const [exiled] = inExile(ctx, [yield* moveObject(ctx, card, { zone: 'exile' })]);
      const types = cardZoneCandidate(ctx, exiled ?? card, card.ownerId).subtypes;
      yield* tools.run([
        {
          op: 'reflexiveTrigger',
          then: {
            kind: 'triggered',
            targets: [],
            effects: [
              {
                op: 'putCountersEach',
                selector: sharingCreatureType(allOf(ofType('Creature'), YOURS, OTHER), types),
                counter: effect.counter,
                count: { kind: 'const', n: 1 },
              },
            ],
            description: `Put a ${effect.counter} counter on each other creature you control that shares a creature type with ${card.name}`,
          },
        },
      ]);
      return;
    }
    case 'exileTopThenSacrificeToPlay': {
      const owner = livingPlayer(ctx, tools.ref('eventPlayer'));
      const [card] = owner === undefined ? [] : yield* exileTops(ctx, owner, 1);
      const given = yield* chooseCard<EnginePermanent>(ctx, {
        player: player.id,
        prompt: `${source.name}: sacrifice another creature or artifact${card === undefined ? '' : ` to play ${card.name} this turn`}?`,
        cards: ctx.state.battlefield.filter(
          (perm) =>
            canBeSacrificed(ctx, perm) && matchesSelector(ctx, perm, effect.selector, source),
        ),
        type: 'sacrifice',
        verb: 'Sacrifice',
        decline: { type: 'decline', description: 'Sacrifice nothing', verb: 'Decline' },
      });
      if (given === null) return;
      yield* movePermanentsToGraveyard(ctx, [given], 'sacrifice');
      if (card !== undefined && ctx.state.exile.includes(card))
        grantExiledPlay(ctx, player.id, card, { until: 'endOfTurn', spend: 'anyType' });
      return;
    }
    case 'exileTopsForAttackTurns': {
      const owner =
        effect.library === 'eventPlayer' ? livingPlayer(ctx, tools.ref('eventPlayer')) : player;
      if (owner === undefined) return;
      for (const card of yield* exileTops(ctx, owner, tools.amount(effect.count))) {
        grantExiledPlay(ctx, player.id, card, {
          until: 'whileExiled',
          ...(effect.castOnly === true ? { castOnly: true } : {}),
          ...(effect.spend === undefined ? {} : { spend: effect.spend }),
        });
        card.playableIfAttackedWith = effect.attackedWith;
      }
      return;
    }
    case 'extraUpkeepsAfterPhase': {
      const upkeeps = tools.amount(effect.count);
      if (upkeeps > 0)
        ctx.state.extraCombats.unshift({
          id: `ec-${ctx.state.nextObjectNum++}`,
          after: ctx.state.phase,
          beginning: true,
          upkeeps,
          controllerId: player.id,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          sourceName: source.name,
        });
      return;
    }
    case 'flipUpTo': {
      const flips =
        (yield* ask(
          player.id,
          `${source.name}: flip how many coins?`,
          Array.from({ length: effect.most }, (_, index) => `Flip ${counted(index + 1, 'coin')}`),
        )) + 1;
      let won = 0;
      for (let flip = 0; flip < flips; flip++) {
        const win = yield* flipCoin(ctx, source, player);
        emit(ctx, 'coinFlip', { player: player.id, source: source.name, won: win }, player.id);
        if (win) won += 1;
      }
      yield* drawCards(ctx, player, won);
      for (let lost = 0; lost < flips - won; lost++)
        yield* dealDamageToObject(ctx, source, player.id, effect.damagePerLoss);
      if (won === effect.most) yield* tools.run(effect.ifAllWon);
      return;
    }
    case 'mayCollectEvidenceThen':
      if (
        evidenceIn(ctx, player.graveyard) < effect.amount ||
        (yield* ask(player.id, `${source.name}: collect evidence ${effect.amount}?`, [
          `Collect evidence ${effect.amount}`,
          'Decline',
        ])) !== 0
      )
        return;
      yield* collectEvidence(ctx, source, player, effect.amount);
      yield* tools.run(effect.then);
      return;
    case 'mayCopyAnother': {
      if (tools.source() === undefined) return;
      const chosen = yield* chooseCard<EnginePermanent>(ctx, {
        player: player.id,
        prompt: `${source.name}: become a copy of another creature you control until end of turn?`,
        cards: ctx.state.battlefield.filter((perm) =>
          matchesSelector(ctx, perm, effect.selector, source),
        ),
        type: 'pickPermanent',
        verb: 'Copy',
        decline: { type: 'decline', description: 'Copy nothing', verb: 'Decline' },
      });
      if (chosen !== null)
        yield* tools.run([{ op: 'becomeCopyOf', ref: 'triggerObject', untilEot: true }], {
          chosen,
        });
      return;
    }
    case 'mayTakeTopThen': {
      const top = player.library[0];
      if (top === undefined) return;
      player.knownLibraryTops = [
        ...(player.knownLibraryTops ?? []).filter((entry) => entry.owner !== player.id),
        { owner: player.id, objectId: top.id },
      ];
      // The look is private (CR 701.20a): the event names no card.
      emit(ctx, 'lookAtLibraryTop', { player: player.id, target: player.id }, player.id);
      if (
        !cardMatches(ctx, source, top, effect.filter) ||
        (yield* ask(player.id, `${source.name}: reveal ${top.name} and put it into your hand?`, [
          `Put ${top.name} into your hand`,
          'Leave it on top',
        ])) !== 0
      )
        return;
      revealCard(ctx, player.id, top);
      const moved = yield* moveObject(ctx, top, { zone: 'hand' });
      if (moved?.zone === 'hand') yield* tools.run(effect.then);
      return;
    }
    case 'mayTapThen': {
      const tapped: EnginePermanent[] = [];
      const able = ctx.state.battlefield.filter(
        (perm) => !perm.tapped && matchesSelector(ctx, perm, effect.selector, source),
      );
      while (able.length >= effect.count && tapped.length < effect.count) {
        const next = yield* chooseCard<EnginePermanent>(ctx, {
          player: player.id,
          prompt: `${source.name}: choose an untapped permanent to tap${pickOf(tapped.length, effect.count)}`,
          cards: able.filter((perm) => !tapped.includes(perm)),
          type: 'tapPermanent',
          verb: 'Tap',
          ...(tapped.length === 0
            ? { decline: { type: 'decline', description: 'Tap nothing', verb: 'Decline' } }
            : {}),
        });
        if (next === null) break;
        tapped.push(next);
      }
      if (tapped.length < effect.count) {
        yield* tools.run(effect.otherwise);
        return;
      }
      for (const perm of tapped) perm.tapped = true;
      queueTriggersForEvent(
        ctx,
        'becomesTapped',
        tapped.map((permanent) => ({ permanent })),
      );
      yield* tools.run(effect.then);
      return;
    }
    case 'opponentsSacrificeSharingType': {
      const types = tools.event()?.types ?? [];
      const given: EnginePermanent[] = [];
      for (const one of living(ctx)) {
        if (!livingOpponents(ctx, player.id).includes(one)) continue;
        const pick = yield* chooseCard<EnginePermanent>(ctx, {
          player: one.id,
          prompt: `${source.name}: sacrifice a permanent that's ${types.join(' or ').toLowerCase()}`,
          cards: ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === one.id &&
              canBeSacrificed(ctx, perm) &&
              computeCharacteristics(ctx, perm).types.some((type) => types.includes(type)),
          ),
          type: 'sacrifice',
          verb: 'Sacrifice',
        });
        if (pick !== null) given.push(pick);
      }
      yield* movePermanentsToGraveyard(ctx, given, 'sacrifice');
      return;
    }
    case 'revealHandLandsEnter': {
      for (const card of player.hand) revealCard(ctx, player.id, card);
      const lands = player.hand.filter((card) => cardMatches(ctx, source, card, LAND));
      if (lands.length > 0)
        yield* moveObjects(ctx, lands, { zone: 'battlefield', controllerId: player.id });
      return;
    }
    case 'revealTopMayPutChanged': {
      const top = player.library[0];
      if (top === undefined) return;
      revealCard(ctx, player.id, top);
      if (
        !cardMatches(ctx, source, top, effect.filter) ||
        (yield* ask(player.id, `${source.name}: put ${top.name} onto the battlefield?`, [
          `Put ${top.name} onto the battlefield`,
          'Leave it on top',
        ])) !== 0
      )
        return;
      yield* moveObject(ctx, top, {
        zone: 'battlefield',
        controllerId: player.id,
        withCounters: { [effect.counter]: 1 },
        becomes: effect.changes,
      });
      return;
    }
    case 'sacrificeAtRandomUntilLand': {
      const victim = livingPlayer(ctx, tools.ref(effect.target));
      if (victim === undefined) return;
      for (;;) {
        const able = ctx.state.battlefield.filter(
          (perm) => perm.controllerId === victim.id && canBeSacrificed(ctx, perm),
        );
        const chosen = able[ctx.rng.nextInt(Math.max(1, able.length))];
        if (chosen === undefined) return;
        const land = isLand(ctx, chosen);
        yield* movePermanentsToGraveyard(ctx, [chosen], 'sacrifice');
        if (land || ctx.state.battlefield.includes(chosen)) return;
      }
    }
    case 'settleVotes':
      yield* settleVotes(ctx, source, player, effect, tools);
      return;
    case 'spendCountersToExile': {
      const self = tools.source();
      const n = self?.counters[effect.counter] ?? 0;
      if (self === undefined || n === 0) return;
      removeSomeCounters(ctx, self, effect.counter, n);
      yield* tools.run([
        { op: 'exileEach', selector: allOf(not(LAND), OTHER, manaValueAtMost(n)) },
      ]);
      return;
    }
    case 'surveilThenTake': {
      const before = new Set(player.graveyard.map((card) => card.id));
      yield* tools.run([{ op: 'surveil', count: { kind: 'const', n: 1 } }]);
      const most = tools.amount(effect.maxManaValue);
      for (const card of [...player.graveyard])
        if (!before.has(card.id) && manaValueOf(ctx, card) <= most)
          yield* moveObject(ctx, card, { zone: 'hand' });
      return;
    }
    case 'takeUntilFromLibrary': {
      const owner = livingPlayer(ctx, tools.ref(effect.target));
      if (owner === undefined) return;
      const { hits, rest } = revealFromTopUntil(ctx, owner.id, 1, (card) =>
        cardMatches(ctx, source, card, effect.filter),
      );
      for (const hit of hits) {
        const entered = yield* moveObject(ctx, hit, {
          zone: 'battlefield',
          controllerId: player.id,
        });
        // The permanent's own mana value: it may have entered as a copy (CR 707.2).
        const permanent = entered === null ? undefined : findPermanent(ctx, entered.id);
        if (permanent !== undefined) loseLife(ctx, player, permanentManaValue(ctx, permanent));
      }
      yield* bottomCards(ctx, rest);
      return;
    }
    case 'tradeGraveyardChoices': {
      const pick = (by: EnginePlayerState, cards: readonly EngineCardObject[], whose: string) =>
        chooseCard(ctx, {
          player: by.id,
          prompt: `${source.name}: choose a creature card in ${whose} graveyard`,
          cards: cards.filter((card) => cardMatches(ctx, source, card, effect.filter)),
          type: 'pickCard',
          verb: 'Choose',
        });
      const theirs = yield* pick(
        player,
        livingOpponents(ctx, player.id).flatMap((one) => one.graveyard),
        "an opponent's",
      );
      const rival = livingPlayer(ctx, theirs?.ownerId ?? null);
      if (theirs === null || rival === undefined) return;
      const yours = yield* pick(rival, player.graveyard, `${player.id}'s`);
      const both = [theirs, yours].flatMap((card) => (card === null ? [] : [card]));
      const names = both.map((card) => card.name).join(' and ');
      if (
        (yield* ask(player.id, `${source.name}: return ${names} to the battlefield?`, [
          `Return ${names}`,
          'Leave them',
        ])) !== 0
      )
        return;
      yield* enterTogether(
        ctx,
        both.map((card) => ({ card, controllerId: card.ownerId })),
      );
      return;
    }
    case 'weakerAttackerGains': {
      const than = findPermanent(ctx, tools.ref(effect.target) ?? '');
      if (than === undefined) return;
      const power = (perm: EnginePermanent): number => computeCharacteristics(ctx, perm).power ?? 0;
      const chosen = yield* chooseCard<EnginePermanent>(ctx, {
        player: player.id,
        prompt: `${source.name}: choose another attacking creature with lesser power, which gains ${effect.keyword}`,
        cards: ctx.state.battlefield.filter(
          (perm) => perm.attacking !== null && perm !== than && power(perm) < power(than),
        ),
        type: 'pickPermanent',
        verb: 'Choose',
      });
      if (chosen !== null)
        yield* tools.run(
          [{ op: 'grantKeywordUntilEot', target: 'triggerObject', keyword: effect.keyword }],
          { chosen },
        );
      return;
    }
  }
}
