/**
 * What one-off triggered abilities printed behind a name of their own do: double the damage one
 * player takes (Lightning, Army of One), borrow a creature mid-attack (Midnight Crusader Shuttle),
 * suspend the spell just cast (Taigam, Master Opportunist), silence a creature for as long as the
 * source stays (The Wondrous Wasp).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Effect, EffectRef } from '../cards/ability';
import type { Value } from '../cards/value';
import { constant } from '../cards/value';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption, playerOption } from '../present';
import { changeController, moveObject, queueTriggersForObject } from '../state/objects';
import { cardZoneCandidate, isCreaturePermanent, opponentsOf } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { dealDamageToObject, suspendExiledCard, type EffectSource } from './resolve';

export type NamedAct = Extract<
  Effect,
  {
    op:
      | 'borrowCreatureToAttack'
      | 'castTargetFromGraveyardPaying'
      | 'damageChosenUnlessController'
      | 'doubleDamageToEventPlayerUntilYourTurn'
      | 'exileTopToPlayThenReflexive'
      | 'silenceWhileSourceRemains'
      | 'suspendCastSpell'
      | 'targetPlayerCopiesTriggerObject';
  }
>;

export interface NamedTools {
  run: (effects: Effect[]) => GameGen<unknown>;
  ref: (ref: EffectRef) => ObjectId | null;
  amount: (value: Value) => number;
  /** The permanents chosen for a counted slot that are still legal. */
  chosen: (slot: number) => EnginePermanent[];
}

const livingPlayer = (ctx: GameContext, id: string | null): EnginePlayerState | undefined =>
  ctx.state.players.find((one) => one.id === id && !one.hasLost);

const setTurnExpiry = (ctx: GameContext, playerId: PlayerId) => ({
  kind: 'untilNextTurn' as const,
  playerId,
  setTurn: ctx.state.turnNumber,
});

/** Midnight Crusader Shuttle: "you gain control of a creature of your choice that player controls". */
function* borrowCreatureToAttack(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  owner: EnginePlayerState,
): GameGen<void> {
  const chosen = yield* chooseCard(ctx, {
    player: controller.id,
    prompt: `${source.name}: gain control of a creature ${owner.id} controls until end of turn`,
    cards: ctx.state.battlefield.filter(
      (one) => one.controllerId === owner.id && isCreaturePermanent(ctx, one),
    ),
    type: 'pickPermanent',
    verb: 'Gain control',
  });
  if (chosen === null) return;
  changeController(ctx, chosen, controller.id, { kind: 'untilEndOfTurn' });
  if (chosen.controllerId !== controller.id) return;
  emit(ctx, 'gainControl', {
    source: source.name,
    target: chosen.name,
    newController: controller.id,
  });
  if (!chosen.tapped) {
    chosen.tapped = true;
    queueTriggersForObject(ctx, 'becomesTapped', chosen);
  }
  // It was never declared as an attacker (CR 508.4), and only the attacking player's creatures
  // can be attacking (CR 506.3b).
  const combat = ctx.state.combat;
  if (combat === null || combat === undefined || controller.id !== ctx.state.currentTurnPlayer)
    return;
  chosen.attacking = owner.id;
  chosen.attackingPlaneswalker = null;
  chosen.statuses.push('attacking');
  if (!combat.defendingPlayers.includes(owner.id)) combat.defendingPlayers.push(owner.id);
}

/** The Master, Gallifrey's End: "choose an opponent with the most life among your opponents". */
export function* opponentWithMostLife(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
): GameGen<EnginePlayerState[]> {
  const opponents = opponentsOf(ctx, controller.id).filter((one) => !one.hasLost);
  const most = Math.max(...opponents.map((one) => one.life));
  const tied = opponents.filter((one) => one.life === most);
  if (tied.length <= 1) return tied;
  const answer = yield {
    decisionType: 'general' as const,
    player: controller.id,
    prompt: `${source.name}: choose an opponent with the most life`,
    options: tied.map((one) =>
      playerOption(one.id, one.id, {
        type: 'choosePlayer',
        description: `Choose ${one.id}`,
        verb: 'Choose',
      }),
    ),
  };
  return tied.slice(answer.index, answer.index + 1);
}

export function* resolveNamedAct(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: NamedAct,
  tools: NamedTools,
): GameGen<void> {
  switch (effect.op) {
    case 'borrowCreatureToAttack': {
      const owner = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (owner !== undefined) yield* borrowCreatureToAttack(ctx, source, controller, owner);
      return;
    }
    case 'castTargetFromGraveyardPaying': {
      const id = tools.ref(effect.target);
      const card = ctx.state.players
        .flatMap((player) => player.graveyard)
        .find((one) => one.id === id);
      if (card === undefined) return;
      const cost = 'itsManaCostAnyType' as const;
      if (!freeCardIsCastable(ctx, card, controller.id, Infinity, 0, undefined, cost)) return;
      const chosen = yield* chooseCard<EngineCardObject>(ctx, {
        player: controller.id,
        prompt: `${source.name}: you may cast ${card.name}, spending mana of any type.`,
        cards: [card],
        type: 'castPaying',
        verb: 'Cast',
        describe: (one) => `Cast ${one.name}, spending mana of any type`,
        decline: { type: 'stopCasting', description: "Don't cast it", verb: 'Decline' },
      });
      if (chosen !== null)
        yield* resolveFreeCard(
          ctx,
          chosen,
          controller.id,
          Infinity,
          0,
          undefined,
          effect.notExiled === true ? undefined : true,
          cost,
        );
      return;
    }
    case 'damageChosenUnlessController': {
      const amount = tools.amount(effect.amount);
      const [creature] = tools.chosen(effect.targetSlot);
      if (creature === undefined || amount <= 0) return;
      const answer = yield {
        decisionType: 'general' as const,
        player: creature.controllerId,
        prompt: `${source.name} deals ${amount} damage to ${creature.name} unless you have it deal that much damage to you.`,
        options: [
          plainOption({
            type: 'decline',
            description: `Let ${creature.name} be dealt ${amount} damage`,
            verb: `Let ${creature.name} take it`,
          }),
          plainOption({
            type: 'accept',
            description: `Be dealt ${amount} damage instead`,
            verb: `Take ${amount} damage`,
          }),
        ],
      };
      yield* dealDamageToObject(
        ctx,
        source,
        answer.index === 1 ? (creature.controllerId as unknown as ObjectId) : creature.id,
        amount,
      );
      return;
    }
    case 'doubleDamageToEventPlayerUntilYourTurn': {
      const player = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (player === undefined) return;
      (ctx.state.doubledDamageTo ??= []).push({
        id: `doubled-${ctx.state.nextObjectNum++}`,
        source: source.name,
        playerId: player.id,
        expires: setTurnExpiry(ctx, controller.id),
      });
      emit(ctx, 'damageDoubled', { source: source.name, player: player.id }, controller.id);
      return;
    }
    case 'exileTopToPlayThenReflexive': {
      const top = controller.library[0];
      if (top === undefined) return;
      const exiled = yield* moveObject(ctx, top, { zone: 'exile' });
      if (exiled === null || exiled.zone !== 'exile') return;
      const card = exiled as EngineCardObject;
      grantExiledPlay(ctx, controller.id, card, { until: 'endOfTurn' });
      emit(ctx, 'exile', { target: card.name, source: source.name });
      ctx.state.pendingTriggers.push({
        controllerId: controller.id,
        sourceCardId: source.cardId,
        ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
        sourceOracleId: source.oracleId,
        sourceName: source.name,
        ability: effect.then,
        scope: { x: cardZoneCandidate(ctx, card, controller.id).manaValue ?? 0 },
      });
      return;
    }
    case 'silenceWhileSourceRemains': {
      // CR 611.2b: a duration that is over before it begins does nothing.
      const here = ctx.state.battlefield.some((one) => one.id === source.id);
      const affected = tools.chosen(effect.targetSlot);
      if (!here || source.id === undefined || affected.length === 0) return;
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: source.cardId,
        description: `${affected.map((one) => one.name).join(', ')} loses all abilities while ${source.name} remains on the battlefield`,
        targetCardIds: affected.map((one) => one.cardId),
        targetObjectIds: affected.map((one) => one.id),
        kind: 'rewrite',
        rewrite: { loseAbilities: true },
        duration: 'permanent',
        whileSourceObjectId: source.id,
        timestamp: ctx.state.nextTimestamp++,
      });
      return;
    }
    case 'suspendCastSpell': {
      const index = ctx.state.stack.findIndex(
        (entry) => entry.id === effect.stackObjectId && entry.kind === 'spell',
      );
      const spell = ctx.state.stack[index];
      if (spell === undefined) return;
      ctx.state.stack.splice(index, 1);
      emit(ctx, 'exileSpell', { name: spell.description, source: source.name });
      if (spell.card === null) return;
      const exiled = yield* moveObject(ctx, spell.card, { zone: 'exile' });
      if (exiled !== null && exiled.zone === 'exile')
        suspendExiledCard(ctx, exiled as EngineCardObject, effect.timeCounters);
      return;
    }
    case 'targetPlayerCopiesTriggerObject': {
      const player = livingPlayer(ctx, tools.ref(effect.target));
      if (player === undefined) return;
      const before = new Set(ctx.state.battlefield.map((one) => one.id));
      yield* tools.run([
        {
          op: 'createTokenCopyOf',
          ref: 'triggerObject',
          count: constant(1),
          forPlayer: effect.target,
        },
      ]);
      const byOpponent = ctx.state.battlefield.some(
        (one) => one.isToken && !before.has(one.id) && one.controllerId !== controller.id,
      );
      if (byOpponent) yield* tools.run(effect.ifOpponent);
      return;
    }
  }
}
