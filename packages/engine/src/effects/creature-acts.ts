/**
 * What the ninth set of one-off creature triggers do that nothing else does: detaining (Lavinia),
 * Birds goaded for the rest of the game (Rendmaw), abilities that last as long as a counter does
 * (Mathas) or as long as their source is yours (Aegis Angel).
 */
import type { ObjectId } from '@mtg/shared';

import type { Effect, EffectRef } from '../cards/ability';
import { eventObjectScope } from '../cards/source-identity';
import type { Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { counterCount } from '../state/counters';
import {
  attachPermanent,
  createTokenGroups,
  moveObject,
  movePermanentsToGraveyard,
} from '../state/objects';
import { findPermanent, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
  UntilEotEffect,
} from '../state/types';
import { permanentManaValue } from '../targets/legality';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { bottomCards, revealCard } from './library-reveal';
import {
  addGoadRequirement,
  destroySimultaneously,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import { ask, cardMatches, livingPlayer } from './trigger-gambits';

/** Effects this module carries out. */
export type CreatureActEffect = Extract<
  Effect,
  {
    op:
      | 'additionalEndStep'
      | 'attachChosenThenReflexive'
      | 'destroyThenAmass'
      | 'detainEach'
      | 'eachPlayerGetsGoadedToken'
      | 'exileCreatedWhenSourceLeaves'
      | 'exileTopPlayableWhileControlled'
      | 'grantAbilityWhileCounter'
      | 'grantKeywordWhileYouControl'
      | 'moreCountersOnCastSpell'
      | 'returnAfterResolving'
      | 'returnCardToHand'
      | 'revealToHandOrBattlefield'
      | 'sacrificeCreatedUnlessEnergy'
      | 'sacrificeUnlessEnergy'
      | 'shuffleExiledIntoLibrary'
      | 'takeManifestLeftover';
  }
>;

/** What the resolving ability lends: its referents, and running more of its instructions. */
export interface CreatureActTools {
  run: (effects: Effect[], more?: { as?: string }) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  amount: (value: Value) => number;
  source: () => EnginePermanent | undefined;
  /** The permanents a slot names that are still legal targets. */
  permanents: (slot: number) => EnginePermanent[];
  created: () => EnginePermanent[];
  /** The cards of the event, when it is about cards. */
  eventGroup: readonly string[];
}

/** A delayed ability of this one. */
function delay(
  ctx: GameContext,
  source: EffectSource,
  when: 'endStep' | 'leavesBattlefield',
  effects: Effect[],
  description: string,
  target?: EnginePermanent,
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    when,
    expiry: 'onFire',
    ability: { kind: 'triggered', targets: [], effects, description },
    ...(target === undefined ? {} : { targetId: target.cardId, targetObjectId: target.id }),
  });
}

/** An effect on one object that lasts as long as `bounds` says. */
export function lasting(
  ctx: GameContext,
  source: EffectSource,
  perm: EnginePermanent,
  description: string,
  what: Partial<UntilEotEffect> & Pick<UntilEotEffect, 'kind'>,
): void {
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: source.cardId,
    description,
    targetCardIds: [perm.cardId],
    targetObjectIds: [perm.id],
    duration: 'permanent',
    timestamp: ctx.state.nextTimestamp++,
    ...what,
  } as UntilEotEffect);
}

const isLive = (ctx: GameContext, perm: EnginePermanent): boolean =>
  ctx.state.battlefield.includes(perm);

/** CR 701.29a: no attacking, no blocking, no activating, until the controller's next turn. */
function detain(
  ctx: GameContext,
  source: EffectSource,
  affected: readonly EnginePermanent[],
): void {
  if (affected.length === 0) return;
  const common = {
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    expires: {
      kind: 'untilNextTurn' as const,
      playerId: source.controllerId,
      setTurn: ctx.state.turnNumber,
    },
  };
  const objectIds = affected.map((perm) => perm.id);
  (ctx.state.attackRequirements ??= []).push({
    ...common,
    id: `ar-${ctx.state.nextObjectNum++}`,
    affects: { kind: 'objects', objectIds },
    requirements: [],
    restrictions: [{ kind: 'cantAttackExcept', objectIds: [] }],
  });
  (ctx.state.blockRestrictions ??= []).push({
    ...common,
    id: `br-${ctx.state.nextObjectNum++}`,
    objectIds,
    detained: true,
  });
  emit(ctx, 'detained', { source: source.name, targets: affected.map((perm) => perm.name) });
}

/** Whiskervale Forerunner. */
function* revealToHandOrBattlefield(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'revealToHandOrBattlefield' }>,
): GameGen<void> {
  const seen = player.library.slice(0, effect.count);
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may reveal one of these cards`,
    cards: seen.filter((one) => cardMatches(ctx, source, one, effect.filter)),
    type: 'revealCard',
    verb: 'Reveal',
    decline: { type: 'decline', description: 'Reveal none of them', verb: 'Decline' },
  });
  if (card !== null) {
    revealCard(ctx, player.id, card);
    const enters =
      ctx.state.currentTurnPlayer === player.id &&
      (yield* ask(player.id, `${source.name}: put ${card.name} onto the battlefield?`, [
        'Put it onto the battlefield',
        'Put it into your hand',
      ])) === 0;
    yield* moveObject(
      ctx,
      card,
      enters ? { zone: 'battlefield', controllerId: player.id } : { zone: 'hand' },
    );
  }
  yield* bottomCards(
    ctx,
    seen.filter((one) => player.library.includes(one)),
  );
}

export function* resolveCreatureAct(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: CreatureActEffect,
  tools: CreatureActTools,
): GameGen<void> {
  const permanent = (ref: EffectRef): EnginePermanent | undefined => {
    const id = tools.ref(ref);
    return id === null ? undefined : findPermanent(ctx, id);
  };
  switch (effect.op) {
    case 'additionalEndStep':
      if (ctx.state.phase === 'ending' && ctx.state.endStepsThisTurn === 1)
        ctx.state.additionalEndSteps = (ctx.state.additionalEndSteps ?? 0) + 1;
      return;
    case 'attachChosenThenReflexive': {
      const host = permanent(effect.target);
      if (host === undefined) return;
      const before = new Map(
        tools.permanents(effect.targetSlot).map((perm) => [perm, perm.attachedTo]),
      );
      for (const perm of before.keys()) attachPermanent(ctx, perm, host);
      // One already attached to it doesn't become attached (CR 701.3b).
      if ([...before].some(([perm, was]) => was !== host.id && perm.attachedTo === host.id))
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId as never,
          sourceName: source.name,
          ability: effect.then,
          triggerObjectCardId: host.cardId,
          scope: eventObjectScope(ctx, host),
        });
      return;
    }
    case 'destroyThenAmass': {
      const [creature] = tools.permanents(effect.targetSlot);
      if (creature === undefined) return;
      // As it last existed on the battlefield (CR 608.2h), destroyed or not.
      const power = Math.max(0, computeCharacteristics(ctx, creature).power ?? 0);
      const theirs = creature.controllerId;
      yield* destroySimultaneously(ctx, source, [creature], false);
      if (livingPlayer(ctx, theirs) !== undefined)
        yield* tools.run(
          [{ op: 'amass', subtype: effect.subtype, count: { kind: 'const', n: power } }],
          { as: theirs },
        );
      if (theirs === player.id) yield* tools.run(effect.ifYours);
      return;
    }
    case 'detainEach':
      detain(
        ctx,
        source,
        ctx.state.battlefield.filter((perm) => matchesSelector(ctx, perm, effect.selector, source)),
      );
      return;
    case 'eachPlayerGetsGoadedToken': {
      const made = yield* createTokenGroups(
        ctx,
        playersInApnapOrder(ctx)
          .filter((one) => !one.hasLost)
          .map((one) => ({ id: one.id, tokens: [{ spec: effect.spec, count: 1 }] })),
        true,
      );
      for (const token of made)
        if (computeCharacteristics(ctx, token).types.includes('Creature'))
          addGoadRequirement(ctx, token, player.id, true);
      return;
    }
    case 'exileCreatedWhenSourceLeaves': {
      const made = tools.created();
      const here = tools.source();
      if (made.length === 0 || here === undefined) return;
      delay(
        ctx,
        source,
        'leavesBattlefield',
        [{ op: 'removeCreatedObjects', objectIds: made.map((perm) => perm.id), how: 'exile' }],
        'Exile those tokens',
        here,
      );
      return;
    }
    case 'exileTopPlayableWhileControlled': {
      const [top] = player.library;
      if (top === undefined) return;
      const moved = yield* moveObject(ctx, top, { zone: 'exile' });
      const here = tools.source();
      // A duration that is over before it begins does nothing (CR 611.2b).
      if (moved?.zone !== 'exile' || here?.controllerId !== player.id) return;
      const card = moved as EngineCardObject;
      grantExiledPlay(ctx, player.id, card, { until: 'whileExiled' });
      card.playableWhileControlling = here.id;
      return;
    }
    case 'grantAbilityWhileCounter': {
      const perm = permanent(effect.target);
      if (perm !== undefined && counterCount(perm.counters, effect.counter) > 0)
        lasting(ctx, source, perm, `${perm.name} has "${effect.ability.description ?? ''}"`, {
          kind: 'grantAbility',
          ability: effect.ability,
          whileCounter: effect.counter,
        });
      return;
    }
    case 'grantKeywordWhileYouControl': {
      const perm = permanent(effect.target);
      const here = tools.source();
      if (perm !== undefined && here?.controllerId === player.id)
        lasting(ctx, source, perm, `${perm.name} has ${effect.keyword}`, {
          kind: 'grantKeyword',
          keyword: effect.keyword,
          whileSourceObjectId: here.id,
          whileSourceControllerId: player.id,
        });
      return;
    }
    case 'moreCountersOnCastSpell': {
      const spell = ctx.state.stack.find((entry) => entry.id === effect.stackObjectId);
      if (spell !== undefined)
        (spell.entersWithMore ??= []).push({
          counter: effect.counter,
          count: effect.count,
          controllerId: player.id,
          sourceCardId: source.cardId,
        });
      return;
    }
    case 'returnAfterResolving': {
      const spell = ctx.state.stack.find((entry) => entry.id === effect.stackObjectId);
      // One replacement exiles it, whoever's (CR 614.5); the others then find nothing to replace.
      if (spell !== undefined)
        spell.returnsAfterResolving ??= {
          controllerId: player.id,
          cardId: source.cardId,
          oracleId: source.oracleId as never,
        };
      return;
    }
    case 'returnCardToHand': {
      const card = ctx.state.exile.find((one) => one.id === effect.objectId);
      if (card !== undefined) yield* moveObject(ctx, card, { zone: 'hand' });
      return;
    }
    case 'revealToHandOrBattlefield':
      yield* revealToHandOrBattlefield(ctx, source, player, effect);
      return;
    case 'sacrificeCreatedUnlessEnergy': {
      const objectIds = tools.created().map((perm) => perm.id);
      if (objectIds.length > 0)
        delay(
          ctx,
          source,
          'endStep',
          [{ op: 'sacrificeUnlessEnergy', objectIds }],
          'Sacrifice that token unless you pay energy equal to its mana value',
        );
      return;
    }
    case 'sacrificeUnlessEnergy': {
      const kept: EnginePermanent[] = [];
      const tokens = ctx.state.battlefield.filter(
        (perm) => effect.objectIds.includes(perm.id) && perm.controllerId === player.id,
      );
      for (const token of tokens) {
        const price = permanentManaValue(ctx, token);
        if (player.energy < price) continue;
        const answer = yield* ask(
          player.id,
          `${source.name}: pay ${price} energy, or sacrifice ${token.name}`,
          [`Pay ${price} energy`, `Sacrifice ${token.name}`],
        );
        if (answer !== 0) continue;
        kept.push(token);
        if (price === 0) continue;
        player.energy -= price;
        emit(ctx, 'energy', { amount: -price, total: player.energy }, player.id);
      }
      yield* movePermanentsToGraveyard(
        ctx,
        tokens.filter((token) => !kept.includes(token) && isLive(ctx, token)),
        'sacrifice',
      );
      return;
    }
    case 'shuffleExiledIntoLibrary': {
      const id = tools.ref(effect.target);
      const card = ctx.state.exile.find((one) => one.id === id);
      const owner = card === undefined ? undefined : livingPlayer(ctx, card.ownerId);
      if (card === undefined || owner === undefined) return;
      yield* moveObject(ctx, card, { zone: 'library' });
      shuffleLibrary(ctx, owner);
      return;
    }
    case 'takeManifestLeftover': {
      const card = player.graveyard.find((one) => tools.eventGroup.includes(one.id as ObjectId));
      if (card !== undefined) yield* moveObject(ctx, card, { zone: 'hand' });
    }
  }
}
