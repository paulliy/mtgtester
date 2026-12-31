/**
 * What the tenth set of one-off creature triggers do that nothing else does: attacking an opponent
 * picked at random (Territorial Hellkite), cards hidden in exile (Scarlet Witch, Intet, Ethereal
 * Valkyrie), a cast spell that feeds on sacrifices (Gluttonous Hellkite).
 */

import type { Ability, Effect, EffectRef } from '../cards/ability';
import type { Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { subtractGeneric } from '../mana/cost';
import { moveObject, moveObjects } from '../state/objects';
import { findPermanent, getDefByOracleId } from '../state/queries';
import type {
  DelayedTrigger,
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { castExiledCopies, castOneFrom, grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import { lasting } from './creature-acts';
import { turnPermanentFaceUp } from './face-up';
import {
  addCounterPlacements,
  shuffleLibrary,
  suspendExiledCard,
  type EffectSource,
} from './resolve';
import { choosePlayerOf, inExile, livingPlayer } from './trigger-gambits';
import { livingOpponents } from './trigger-moves';

/** Effects this module carries out. */
export type CreatureFeatEffect = Extract<
  Effect,
  {
    op:
      | 'attackRandomOpponent'
      | 'burnPerExiled'
      | 'changeChosenWhileCounter'
      | 'exileChosenThenCastRandomCopy'
      | 'exileFromHandForetold'
      | 'exileTopHiddenFreeWhileHere'
      | 'exileTopsHiddenThenCastOne'
      | 'exileTopsPlayOrBurn'
      | 'giveAwayThenReflexive'
      | 'grantHarmonizeUntilEot'
      | 'mayTurnOneFaceUp'
      | 'sacrificesFeedCastSpell'
      | 'shieldIntoCounters'
      | 'shuffleCycledOrEnter'
      | 'suspendSourceThenChosen'
      | 'watchOpponentsNextTurn';
  }
>;

/** What the resolving ability lends: its referents, and running more of its instructions. */
export interface CreatureFeatTools {
  run: (effects: Effect[]) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  amount: (value: Value) => number;
  source: () => EnginePermanent | undefined;
  /** The source, or how it last was: what it exiled (CR 607.2a). */
  linkedSource: () => { exiledWithIds?: string[] } | undefined;
  /** The permanents, and the graveyard cards, a slot names that are still legal targets. */
  permanents: (slot: number) => EnginePermanent[];
  cards: (slot: number) => EngineCardObject[];
}

function delay(
  ctx: GameContext,
  source: EffectSource,
  effects: Effect[],
  description: string,
  more: Partial<DelayedTrigger>,
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    when: 'endStep',
    expiry: 'onFire',
    ability: { kind: 'triggered', targets: [], effects, description },
    ...more,
  });
}

/** Exile cards face down, for `player` alone to look at (CR 406.3). */
export function* hide(
  ctx: GameContext,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
): GameGen<EngineCardObject[]> {
  const hidden = inExile(
    ctx,
    yield* moveObjects(ctx, [...cards], { zone: 'exile', faceDown: true }),
  );
  for (const card of hidden) card.faceDownVisibleTo = [player.id];
  return hidden;
}

function attackRandomOpponent(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  self: EnginePermanent | undefined,
  notTwice: boolean,
): boolean {
  const spared =
    self === undefined || !notTwice
      ? []
      : (ctx.state.combatAttacks?.[player.id]?.before ?? [])
          .filter(({ attackerId }) => attackerId === self.id)
          .map(({ playerId }) => playerId);
  const among = livingOpponents(ctx, player.id).filter((one) => !spared.includes(one.id));
  const chosen = among[ctx.rng.nextInt(Math.max(1, among.length))];
  if (chosen === undefined) return false;
  emit(ctx, 'randomTarget', { source: source.name, target: chosen.id }, player.id);
  const combatId = ctx.state.currentCombatId;
  if (self !== undefined && combatId !== undefined)
    (ctx.state.attackRequirements ??= []).push({
      id: `ar-${ctx.state.nextObjectNum++}`,
      controllerId: player.id,
      sourceCardId: source.cardId,
      affects: { kind: 'objects', objectIds: [self.id] },
      requirements: [{ kind: 'player', playerId: chosen.id }],
      expires: { kind: 'combat', combatId },
    });
  return true;
}

/** Put an ability that triggered as this one resolved where triggers wait (CR 603.12). */
function reflexive(ctx: GameContext, source: EffectSource, ability: Ability): void {
  ctx.state.pendingTriggers.push({
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
    sourceOracleId: source.oracleId as never,
    sourceName: source.name,
    ability,
  });
}

export function* resolveCreatureFeat(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: CreatureFeatEffect,
  tools: CreatureFeatTools,
): GameGen<void> {
  switch (effect.op) {
    case 'attackRandomOpponent': {
      const attacks = attackRandomOpponent(
        ctx,
        source,
        player,
        tools.source(),
        effect.notTwice === true,
      );
      if (!attacks && effect.notTwice === true)
        yield* tools.run([{ op: 'tapTarget', target: 'source' }]);
      return;
    }
    case 'burnPerExiled': {
      const left = ctx.state.exile.filter((card) => effect.objectIds.includes(card.id)).length;
      if (left > 0)
        yield* tools.run([
          { op: 'eachOpponentDamage', amount: { kind: 'const', n: left * effect.damageEach } },
        ]);
      return;
    }
    case 'changeChosenWhileCounter': {
      const chosen = tools.permanents(effect.targetSlot);
      yield* addCounterPlacements(
        ctx,
        source,
        chosen.map((perm) => ({
          perm,
          counter: effect.counter,
          count: 1,
          placingPlayerId: player.id,
        })),
      );
      for (const perm of chosen)
        if (ctx.state.battlefield.includes(perm) && (perm.counters[effect.counter] ?? 0) > 0)
          lasting(ctx, source, perm, `${source.name}: ${perm.name} changed`, {
            kind: 'changeCharacteristics',
            changes: effect.changes,
            whileCounter: effect.counter,
          });
      return;
    }
    case 'exileChosenThenCastRandomCopy': {
      const exiled = inExile(
        ctx,
        yield* moveObjects(ctx, tools.cards(effect.targetSlot), { zone: 'exile' }),
      );
      if (exiled.length < effect.atLeast) return;
      const lucky = exiled[ctx.rng.nextInt(exiled.length)] as EngineCardObject;
      emit(ctx, 'randomTarget', { source: source.name, target: lucky.name }, player.id);
      yield* castExiledCopies(ctx, source, player, [lucky]);
      return;
    }
    case 'exileFromHandForetold': {
      const card = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: exile a card from your hand face down. It becomes foretold`,
        cards: player.hand,
        type: 'exileFaceDown',
        verb: 'Exile face down',
      });
      if (card === null) return;
      const { manaCost } = getDefByOracleId(ctx, card.oracleId, card.name);
      const [moved] = inExile(ctx, [
        yield* moveObject(ctx, card, { zone: 'exile', faceDown: true }),
      ]);
      if (moved === undefined) return;
      moved.faceDownVisibleTo = [moved.ownerId];
      // A card with no mana cost has no foretell cost to pay (CR 118.6).
      if (manaCost !== null)
        moved.foretold = {
          turn: ctx.state.turnNumber,
          cost: subtractGeneric(manaCost, effect.reduction),
        };
      emit(ctx, 'foretold', { player: player.id }, player.id);
      return;
    }
    case 'exileTopHiddenFreeWhileHere': {
      const [card] = yield* hide(ctx, player, player.library.slice(0, 1));
      const here = tools.source();
      // A duration that is over before it begins does nothing (CR 611.2b).
      if (card === undefined || here === undefined) return;
      grantExiledPlay(ctx, player.id, card, { until: 'whileExiled', free: true });
      card.playableWhileInPlay = here.id;
      return;
    }
    case 'exileTopsHiddenThenCastOne': {
      const hidden = yield* hide(ctx, player, player.library.slice(0, effect.count));
      const linked = new Set([
        ...(tools.linkedSource()?.exiledWithIds ?? []),
        ...hidden.map((card) => card.id),
      ]);
      const here = tools.source();
      if (here !== undefined) here.exiledWithIds = [...linked];
      yield* castOneFrom(
        ctx,
        source,
        player,
        ctx.state.exile.filter((card) => linked.has(card.id)),
        { filter: effect.filter },
        Infinity,
      );
      return;
    }
    case 'exileTopsPlayOrBurn': {
      const exiled = inExile(
        ctx,
        yield* moveObjects(ctx, player.library.slice(0, Math.max(0, tools.amount(effect.count))), {
          zone: 'exile',
        }),
      );
      if (exiled.length === 0) return;
      for (const card of exiled)
        grantExiledPlay(ctx, player.id, card, { until: 'yourNextEndStep' });
      delay(
        ctx,
        source,
        [
          {
            op: 'burnPerExiled',
            objectIds: exiled.map((card) => card.id),
            damageEach: effect.damageEach,
          },
        ],
        `${source.name} deals ${effect.damageEach} damage to each opponent for each of those cards still exiled`,
        { stepPlayerId: player.id },
      );
      return;
    }
    case 'giveAwayThenReflexive': {
      const to = livingPlayer(ctx, tools.ref(effect.newController));
      const given = findPermanent(ctx, tools.ref(effect.target) ?? '');
      if (to === undefined || given === undefined || typeof effect.newController !== 'number')
        return;
      yield* tools.run([
        {
          op: 'gainControlTarget',
          target: effect.target,
          recipient: { targetPlayer: effect.newController },
        },
      ]);
      if (given.controllerId === to.id) reflexive(ctx, source, effect.then);
      return;
    }
    case 'grantHarmonizeUntilEot': {
      const id = tools.ref(effect.target);
      const card = ctx.state.players
        .flatMap((one) => one.graveyard)
        .find((one) => one.id === (id as unknown));
      if (card === undefined) return;
      const { manaCost } = getDefByOracleId(ctx, card.oracleId, card.name);
      if (manaCost === null) return;
      const casts = (ctx.state.temporaryGraveyardCasts ??= {});
      casts[card.cardId] = [
        ...(casts[card.cardId] ?? []).filter(({ mechanic }) => mechanic !== 'harmonize'),
        {
          kind: 'nonMana',
          from: 'graveyard',
          mechanic: 'harmonize',
          manaCost,
          exileOnResolution: true,
          description: 'harmonize',
        },
      ];
      return;
    }
    case 'mayTurnOneFaceUp': {
      // An instant or sorcery card stays face down (CR 701.40g).
      const hidden = ctx.state.battlefield.filter((perm) => {
        if (perm.controllerId !== player.id || !perm.faceDown) return false;
        const { types } = getDefByOracleId(ctx, perm.oracleId, perm.name);
        return !types.includes('Instant') && !types.includes('Sorcery');
      });
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may turn a permanent you control face up`,
        cards: hidden,
        type: 'turnFaceUp',
        verb: 'Turn face up',
        describe: (perm) => `Turn ${getDefByOracleId(ctx, perm.oracleId, perm.name).name} face up`,
        decline: { type: 'decline', description: 'Turn nothing face up', verb: 'Decline' },
      });
      if (chosen !== null) yield* turnPermanentFaceUp(ctx, chosen, player.id, false);
      return;
    }
    case 'sacrificesFeedCastSpell': {
      const before = ctx.state.battlefield.filter((perm) =>
        computeCharacteristics(ctx, perm).types.includes('Creature'),
      );
      yield* tools.run([{ op: 'sacrificeEachPlayer', count: effect.count, filter: 'creature' }]);
      const n = before.filter((perm) => !ctx.state.battlefield.includes(perm)).length;
      const spell = ctx.state.stack.find((entry) => entry.id === effect.stackObjectId);
      if (spell !== undefined && n > 0)
        (spell.entersWithMore ??= []).push({
          counter: effect.counter,
          count: { kind: 'const', n: n * effect.perSacrifice },
          controllerId: player.id,
          sourceCardId: source.cardId,
        });
      return;
    }
    case 'shieldIntoCounters': {
      const perm = findPermanent(ctx, tools.ref(effect.target) ?? '');
      if (perm === undefined) return;
      const { resolvingStackObject: _entry, resolutionTargets: _targets, ...effectSource } = source;
      ctx.state.damageShields.push({
        id: `shield-${ctx.state.nextObjectNum++}`,
        effectSource,
        object: { id: perm.id, dealtTo: true, dealtBy: false },
        controllerId: player.id,
        intoCounters: effect.counter,
      });
      return;
    }
    case 'shuffleCycledOrEnter': {
      const card = player.graveyard.find((one) => one.id === (source.id as unknown));
      if (card === undefined) return;
      if ((player.cycledThisGame?.[card.name] ?? 0) >= effect.cycledTimes) {
        yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: player.id });
        return;
      }
      yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'top' });
      shuffleLibrary(ctx, player);
      return;
    }
    case 'suspendSourceThenChosen': {
      // Only the card this very permanent became in its owner's graveyard (CR 400.7e).
      const departed = source.id;
      const card = ctx.state.players
        .flatMap((one) => one.graveyard)
        .find(
          (one) =>
            departed !== undefined &&
            one.cardId === source.cardId &&
            one.leftBattlefieldObjectId === departed,
        );
      if (card === undefined) return;
      const own = inExile(ctx, [yield* moveObject(ctx, card, { zone: 'exile' })]);
      if (own.length === 0) return;
      for (const one of own) suspendExiledCard(ctx, one, effect.timeCounters);
      for (const perm of tools.permanents(effect.targetSlot))
        for (const one of inExile(ctx, [yield* moveObject(ctx, perm, { zone: 'exile' })]))
          if (!one.isToken) suspendExiledCard(ctx, one, effect.timeCounters);
      return;
    }
    case 'watchOpponentsNextTurn': {
      const chosen = yield* choosePlayerOf(
        player.id,
        `${source.name}: choose an opponent`,
        livingOpponents(ctx, player.id),
      );
      if (chosen === undefined) return;
      delay(
        ctx,
        source,
        [
          {
            op: 'conditionalEffect',
            condition: { kind: 'eventPlayerAttackedYouLastTurn', thisTurn: true },
            then: effect.ifAttacked,
            else: effect.ifSpared,
          },
        ],
        `${source.name}: by whether ${chosen.id} attacked you this turn`,
        { stepPlayerId: chosen.id, affectedPlayerId: chosen.id },
      );
      return;
    }
  }
}
