/**
 * Stack resolution (CR 608, brief §5.5). LIFO: the top (last-pushed) object resolves once
 * all players pass in succession. Target legality is rechecked on resolution; a spell or
 * ability whose targets are ALL illegal doesn't resolve — it fizzles (CR 608.2b).
 */

import type { GameGen } from '../decisions';
import { evaluateCondition } from '../cards/condition';
import { isPermanentCard } from '../cards/definition';
import {
  attackWhatTheReturnedCreatureAttacked,
  executeAbility,
  drawCards,
  optionalAbilityHasNothingToDo,
} from '../effects/resolve';
import { TREASURE } from '../cards/tokens';
import { bindTargetsX } from '../effects/targets-x';
import { captureResolutionTargets } from '../targets/resolution';
import { emit, debug } from '../log/log';
import {
  atResolutionDepth,
  createTokensThatMayDevour,
  forgetLibraryTop,
  makePermanent,
  chooseEnteringCounterTotals,
  devoursAsItEnters,
  moveObject,
  paysEntersUnlessDiscard,
  queueTriggersForEvent,
  queueTriggersForObject,
  departedPermanent,
  enterAsOthersMakeIt,
  recordEnteredHistory,
  stackObjectDepth,
  applyPermanentGains,
} from '../state/objects';
import { roomDoorOf } from '../cards/spell-faces';
import {
  findPermanent,
  getDefByOracleId,
  sagaFinalChapter,
  spellDefinitionOf,
  spellHasLifelink,
  stackSourceTraits,
} from '../state/queries';
import { evaluateValueIn } from '../effects/values';
import type {
  EngineCardObject,
  EngineObject,
  EngineStackObject,
  GameContext,
  EnginePermanent,
} from '../state/types';

/** Resolve the top object of the stack. Caller guarantees the stack is nonempty. */
export function* resolveTopOfStack(ctx: GameContext): GameGen<void> {
  const top = ctx.state.stack.at(-1);
  if (top === undefined) throw new Error('engine bug: resolveTopOfStack on empty stack');
  // A token loop's budget (`resolutionDepth`): how deep this object sits in the turn's chain.
  const depth = stackObjectDepth(ctx, top);
  yield* atResolutionDepth(ctx, depth, () => resolveTop(ctx));
}

function* resolveTop(ctx: GameContext): GameGen<void> {
  const s = ctx.state;
  const top = s.stack.pop();
  if (top === undefined) throw new Error('engine bug: resolveTopOfStack on empty stack');

  debug(ctx, 'stack', `resolving: ${top.description}`, { targets: top.targets });

  // Intervening-if, second check (CR 603.4): the condition is checked again on resolution, and
  // a trigger whose condition has since become false is simply removed. Checked before the
  // "you may" prompt, because an ability that does nothing should not be offered.
  // A mode chosen as the permanent entered (Frontier Siege's Khans or Dragons) is not an
  // intervening-if: it decides which ability the permanent has, so it is checked when the ability
  // triggers and the ability resolves even if the permanent has left by then (CR 113.7a).
  const condition = top.ability?.trigger?.condition;
  const intervening = condition?.kind === 'chosenOptionIs' ? undefined : condition;
  if (
    intervening !== undefined &&
    !evaluateCondition(ctx, intervening, {
      ...top.triggerScope,
      cardId: top.sourceCardId,
      objectId: top.sourceId,
      controllerId: top.controllerId,
      ...(top.sourceFacts === undefined ? {} : { sourceFacts: top.sourceFacts }),
      ...(top.triggerObjectCardId === undefined
        ? {}
        : { triggerObjectCardId: top.triggerObjectCardId }),
      ...(top.triggerScope?.eventPlayerId === undefined
        ? {}
        : { eventPlayerId: top.triggerScope.eventPlayerId }),
    })
  ) {
    emit(ctx, 'triggerConditionFailed', { description: top.description }, top.controllerId);
    debug(ctx, 'stack', `${top.description} removed — intervening-if false on resolution`);
    return;
  }

  // Fizzle check (CR 608.2b): if the object HAD targets and every one is now illegal, it
  // doesn't resolve. Spell cards go to the graveyard. A variable-count slot chosen at zero
  // (Ureni with no opponent creatures) contributes no targets and so cannot itself fizzle
  // anything — `anyChosen` tracks whether there was ever a target to check at all. Targets are
  // indexed by slot, so an unchosen mode's slot is empty: a hole, or an explicit `undefined` once
  // a copy has spread the array (`copyTargetSpell`). Neither is a target, so neither can make an
  // otherwise targetless mode fizzle.
  if (top.unboundAbility !== undefined)
    top.ability = bindTargetsX(ctx, top.unboundAbility, {
      ...top.triggerScope,
      controllerId: top.controllerId,
      sourceCardId: top.sourceCardId,
      ...(top.sourceId === undefined ? {} : { sourceObjectId: top.sourceId }),
      ...(top.sourceFacts === undefined ? {} : { sourceFacts: top.sourceFacts }),
      ...(top.triggerObjectCardId === undefined
        ? {}
        : { triggerObjectCardId: top.triggerObjectCardId }),
    });
  const specs = top.ability?.targets ?? [];
  // Protection gained in response makes a target illegal too (CR 702.16b, 608.2b).
  const sourceTraits = stackSourceTraits(ctx, top);
  const resolutionTargets = captureResolutionTargets(
    ctx,
    specs,
    top.targets,
    top.countTargets ?? {},
    {
      controllerId: top.controllerId,
      sourceCardId: top.sourceCardId,
      sourceTraits,
      sourceKind: top.kind === 'spell' ? 'spell' : 'ability',
      ...(top.sourceFacts === undefined ? {} : { sourceFacts: top.sourceFacts }),
      ...(top.triggerScope?.eventPlayerId === undefined
        ? {}
        : { eventPlayerId: top.triggerScope.eventPlayerId }),
    },
  );
  const { anyChosen, anyLegal } = resolutionTargets;
  // CR 702.103e, 608.3b: a bestowed Aura spell whose target is illegal ceases to be bestowed and
  // resolves as the creature spell it is printed as, instead of being removed.
  if (anyChosen && !anyLegal && top.kind === 'spell' && top.alternativeCastKind === 'bestow') {
    delete top.alternativeCastKind;
    delete top.spellDefinition;
    top.targets = [];
    emit(ctx, 'bestowTargetIllegal', { description: top.description }, top.controllerId);
  } else if (
    anyChosen &&
    !anyLegal &&
    // "This ability still resolves if its target becomes illegal" (Gilded Drake).
    top.ability?.effects.some((effect) => effect.op === 'exchangeSourceOrSacrifice') !== true
  ) {
    emit(ctx, 'fizzle', { description: top.description }, top.controllerId);
    debug(ctx, 'stack', `${top.description} fizzles — all targets illegal`);
    if (top.card !== null) {
      yield* moveObject(ctx, top.card, {
        zone: top.exileOnResolution === true ? 'exile' : 'graveyard',
      });
    }
    return;
  }

  // Optional ("you may") triggered ability: the yes/no choice is made on resolution, after the
  // fizzle check — an ability whose targets are all illegal is removed without anyone choosing
  // anything (CR 608.2b).
  if (top.kind === 'triggeredAbility' && top.ability?.optional === true) {
    // "Do this only once each turn" (Ondu Spiritdancer): after a yes this turn, nothing to do.
    const doOnceKey =
      top.ability.doOnceEachTurn === true
        ? `${top.sourceFacts?.objectId ?? top.sourceId ?? top.sourceCardId}:doOnce:${top.ability.description ?? ''}`
        : undefined;
    if (doOnceKey !== undefined && s.onceEachTurnActionsTaken?.includes(doOnceKey) === true) {
      emit(ctx, 'triggerSkippedNoChoice', { description: top.description }, top.controllerId);
      return;
    }
    // Nothing to choose from (Broodcaller Scourge with no card in hand at or under the damage):
    // don't ask a question whose every answer does nothing.
    if (
      optionalAbilityHasNothingToDo(
        ctx,
        { cardId: top.sourceCardId, controllerId: top.controllerId },
        top.ability,
        { ...top.triggerScope },
      )
    ) {
      emit(ctx, 'triggerSkippedNoChoice', { description: top.description }, top.controllerId);
      return;
    }
    const outcome = yield {
      decisionType: 'optionalTrigger',
      player: top.controllerId,
      prompt: `${top.description} — use this ability?`,
      options: [
        { type: 'acceptTrigger', description: 'Yes' },
        { type: 'declineTrigger', description: 'No' },
      ],
    };
    if (outcome.index === 1) {
      emit(ctx, 'triggerDeclined', { description: top.description }, top.controllerId);
      return;
    }
    if (doOnceKey !== undefined) (s.onceEachTurnActionsTaken ??= []).push(doOnceKey);
  }

  if (top.kind === 'spell' && top.giftRecipientId !== undefined) {
    const gift = spellDefinitionOf(ctx, top).gift;
    const recipient = s.players.find(
      (player) => player.id === top.giftRecipientId && !player.hasLost,
    );
    if (recipient !== undefined) {
      if (gift === 'treasure') yield* createTokensThatMayDevour(ctx, TREASURE, 1, recipient.id);
      else if (gift === 'card') yield* drawCards(ctx, recipient, 1);
      else if (gift === 'extraTurn') {
        // Keep `extraTurnIds` aligned with the queue (see `GameState.extraTurnIds`).
        const queue = (s.extraTurns ??= []);
        const ids = (s.extraTurnIds ??= []);
        if (ids.length === queue.length) ids.unshift(`xt-${s.nextObjectNum++}`);
        queue.unshift(recipient.id);
      } else throw new Error('gift promise has no supported gift');
      emit(ctx, 'giftFulfilled', { recipient: recipient.id, gift }, top.controllerId);
    }
  }
  if (top.ability !== null) {
    // So a draw (or anything else logged) during this resolution can name what caused it.
    ctx.resolvingSource =
      top.card?.name ??
      s.battlefield.find((p) => p.id === top.sourceId || p.cardId === top.sourceCardId)?.name ??
      top.sourceFacts?.name ??
      // "Name — rules text": keep the name, not the whole ability.
      top.description.split(' — ')[0] ??
      top.description;
    ctx.resolvingControllerId = top.controllerId;
    try {
      yield* executeAbility(
        ctx,
        {
          id: top.sourceId,
          cardId: top.sourceCardId,
          name: top.card?.name ?? top.description,
          oracleId: top.sourceOracleId,
          controllerId: top.controllerId,
          resolutionTargets,
          ...(top.sourceFacts === undefined ? {} : { lastKnownFacts: top.sourceFacts }),
          ...(top.sourceTransformations === undefined
            ? {}
            : { transformationsAtStack: top.sourceTransformations }),
          ...(top.kind === 'spell' ? { resolvingStackObject: top } : {}),
          ...(top.sourceColors !== undefined ? { lastKnownColors: top.sourceColors } : {}),
          ...(top.kind === 'spell' ? { lastKnownTypes: stackSourceTraits(ctx, top).types } : {}),
          ...(top.sourceDamageKeywords !== undefined || spellHasLifelink(ctx, top)
            ? {
                lastKnownDamageKeywords: [
                  ...new Set([
                    ...(top.sourceDamageKeywords ?? []),
                    ...(spellHasLifelink(ctx, top) ? (['lifelink'] as const) : []),
                  ]),
                ],
              }
            : {}),
          ...(top.ninjutsu === undefined ? {} : { ninjutsu: top.ninjutsu }),
        },
        top.ability,
        top.targets,
        top.triggerObjectCardId,
        {
          ...top.triggerScope,
          giftPromised: top.giftRecipientId !== undefined,
          ...(top.announcedX === undefined ? {} : { x: top.announcedX }),
        },
        top.countTargets,
        top.divisionAmounts,
      );
    } finally {
      delete ctx.resolvingSource;
      delete ctx.resolvingControllerId;
    }
  }

  if (top.kind === 'triggeredAbility') noteFinalChapter(ctx, top);
  if (top.kind === 'spell') {
    const player = s.players.find((player) => player.id === top.controllerId);
    if (player !== undefined)
      (player.resolvedSpellNames ??= []).push(spellDefinitionOf(ctx, top).name);
  }

  // Destination (CR 608.3): permanent spells enter the battlefield under their caster;
  // instants/sorceries go to their owner's graveyard.
  if (top.kind === 'spell' && top.card !== null) {
    yield* finishSpellCard(ctx, top);
  } else if (top.kind === 'spell' && top.permanentSpellCopy !== undefined) {
    yield* putPermanentSpellCopyOntoBattlefield(ctx, top);
  }
  emit(ctx, 'resolved', { description: top.description }, top.controllerId);
}

/** The counters a spell's permanent enters with, those counted as it enters (Torgal) included. */
function entryCounters(
  ctx: GameContext,
  spell: EngineStackObject,
): { withCounters?: Record<string, number> } {
  if (spell.entersWithCounters === undefined && spell.entersWithMore === undefined) return {};
  const withCounters = { ...spell.entersWithCounters };
  for (const { counter, count, controllerId, sourceCardId } of spell.entersWithMore ?? [])
    withCounters[counter] =
      (withCounters[counter] ?? 0) + evaluateValueIn(ctx, count, { controllerId, sourceCardId });
  return { withCounters };
}

/** Feather: exiled as it resolved, the card comes back at the beginning of the next end step. */
function returnAtNextEndStep(
  ctx: GameContext,
  card: EngineCardObject,
  by: NonNullable<EngineStackObject['returnsAfterResolving']>,
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: by.cardId,
    sourceOracleId: by.oracleId,
    controllerId: by.controllerId,
    when: 'endStep',
    expiry: 'onFire',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'returnCardToHand', objectId: card.id }],
      description: `Return ${card.name} to its owner's hand`,
    },
  });
}

/** Narci: the final chapter ability of a Saga has resolved (CR 714.2d). */
function noteFinalChapter(ctx: GameContext, resolved: EngineStackObject): void {
  const chapter = resolved.ability?.trigger;
  if (chapter === undefined || !('chapter' in chapter) || chapter.chapter === undefined) return;
  const saga = findPermanent(ctx, resolved.sourceId ?? '');
  const facts = resolved.sourceFacts;
  const permanent = saga ?? (facts === undefined ? undefined : departedPermanent(facts));
  if (permanent === undefined) return;
  const chapters =
    saga !== undefined
      ? sagaFinalChapter(ctx, saga)
      : Math.max(
          0,
          ...getDefByOracleId(ctx, permanent.oracleId, permanent.name).triggers.map((ability) =>
            ability.trigger !== undefined && 'chapter' in ability.trigger
              ? (ability.trigger.chapter ?? 0)
              : 0,
          ),
        );
  if (chapter.chapter === chapters)
    queueTriggersForEvent(ctx, 'finalChapterResolved', [{ permanent }]);
}

export function* finishSpellCard(ctx: GameContext, spell: EngineStackObject): GameGen<void> {
  const card = spell.card;
  if (card === null) return;
  const def = spellDefinitionOf(ctx, spell);
  if (spell.alternativeCastKind === 'adventure') {
    // `moveObject` returns a NEW object for the destination zone — `card` is stale afterward,
    // so the flag has to land on `moved`, not the pre-move reference.
    const moved = yield* moveObject(ctx, card, { zone: 'exile' });
    if (moved !== null && moved.zone !== 'battlefield') moved.onAdventure = true;
    return;
  }
  if (spell.alternativeCastKind === 'omen') {
    yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'bottom' });
    const player = ctx.state.players.find((p) => p.id === card.ownerId);
    if (player) {
      ctx.rng.shuffle(player.library);
      forgetLibraryTop(ctx, player);
    }
    return;
  }
  // Permanent spells (creatures, artifacts, enchantments, planeswalkers, battles) enter
  // the battlefield under their caster; instants/sorceries head to the graveyard (CR 608.3).
  if (isPermanentCard(def)) {
    const bestowed = spell.alternativeCastKind === 'bestow';
    const printed = ctx.defs.get(card.oracleId);
    const unlockedDoor =
      printed === undefined || spell.alternativeCastKind !== 'split' || spell.altIndex === undefined
        ? undefined
        : roomDoorOf(printed, printed.alternativeCasts?.[spell.altIndex]);
    const moved = yield* moveObject(ctx, card, {
      zone: 'battlefield',
      controllerId: spell.controllerId,
      ...(spell.alternativeCastKind === 'mdfc' ? { face: 'back' as const } : {}),
      // A Room spell cast as one door enters with that door unlocked (CR 709.5d).
      ...(unlockedDoor === undefined ? {} : { unlockedDoor }),
      ...(def.subtypes.includes('Aura') || bestowed ? { attachedTo: spell.targets[0] } : {}),
      ...entryCounters(ctx, spell),
      // Its sneak cost was paid (CR 702.190b).
      ...(spell.sneakAttack === undefined ? {} : { entersTapped: true }),
      // A bestowed Aura spell becomes a bestowed Aura (CR 702.103b).
      ...(bestowed ? { bestowed: true } : {}),
      // A face-down spell becomes a face-down permanent (CR 708.4).
      ...(spell.alternativeCastKind === 'faceDown' ? { faceDown: true } : {}),
      // Cast face down using disguise, it has ward {2} as a face-down permanent (CR 702.168a).
      ...(spell.alternativeCastKind === 'faceDown' &&
      ctx.defs.get(card.oracleId)?.faceDownVariant === 'disguise'
        ? { faceDownWard: true }
        : {}),
    });
    if (card.isCardCopy === true && moved?.zone === 'battlefield') {
      moved.isToken = true;
      delete moved.isCardCopy;
    }
    if (moved !== null && moved.zone === 'battlefield') {
      applyDash(ctx, spell, moved);
      applyWarp(ctx, spell, moved);
      for (const { keyword, playerId } of spell.gainsUntilNextTurn ?? [])
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: spell.sourceCardId,
          description: `${moved.name} has ${keyword} until ${playerId}'s next turn`,
          targetCardIds: [moved.cardId],
          targetObjectIds: [moved.id],
          kind: 'grantKeyword',
          keyword,
          duration: 'untilNextTurn',
          expires: { kind: 'untilNextTurn', playerId, setTurn: ctx.state.turnNumber },
          timestamp: ctx.state.nextTimestamp++,
        });
      if (spell.permanentGains !== undefined)
        applyPermanentGains(ctx, moved as EnginePermanent, spell.permanentGains);
      if (spell.sneakAttack !== undefined)
        attackWhatTheReturnedCreatureAttacked(ctx, moved as EnginePermanent, spell.sneakAttack);
    }
    if (spell.suspendHaste === true && moved && moved.zone === 'battlefield') {
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: spell.sourceCardId,
        description: `${moved.name} has haste (suspend)`,
        targetCardIds: [moved.cardId],
        kind: 'grantKeyword',
        keyword: 'haste',
        duration: 'permanent',
        timestamp: ctx.state.nextTimestamp++,
      });
    }
    if (spell.grantHasteOnResolution && moved && moved.zone === 'battlefield') {
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: spell.sourceCardId,
        description: `${moved.name} gains haste${spell.grantHasteOnResolution === 'permanent' ? '' : ' until end of turn'}`,
        targetCardIds: [moved.cardId],
        ...(spell.grantHasteOnResolution === 'permanent'
          ? { targetObjectIds: [moved.id], duration: 'permanent' as const }
          : {}),
        kind: 'grantKeyword',
        keyword: 'haste',
        timestamp: spell.hasteTimestamp ?? ctx.state.nextTimestamp++,
      });
    }
  } else if (spell.returnsAfterResolving !== undefined) {
    const exiled = yield* moveObject(ctx, card, { zone: 'exile' });
    if (exiled !== null && exiled.zone === 'exile')
      returnAtNextEndStep(ctx, exiled as EngineCardObject, spell.returnsAfterResolving);
  } else if (spell.exileOnResolution) {
    const exiled = yield* moveObject(ctx, card, { zone: 'exile' });
    const host = ctx.state.battlefield.find((perm) => perm.id === spell.encodeOn);
    if (exiled?.zone === 'exile' && host !== undefined) encodeOnCreature(ctx, exiled, host);
  } else if ((spell.optionalCostCounts?.buyback ?? 0) > 0) {
    // Buyback (CR 702.27a): "put this card into your hand as it resolves" — its owner's hand.
    yield* moveObject(ctx, card, { zone: 'hand' });
  } else if (spell.reboundPending) {
    const moved = yield* moveObject(ctx, card, { zone: 'exile' });
    if (moved !== null && moved.zone === 'exile') {
      moved.reboundCastBy = spell.controllerId;
      ctx.state.delayedTriggers.push({
        id: 'dt-' + ctx.state.nextObjectNum++,
        sourceCardId: moved.cardId,
        sourceOracleId: moved.oracleId,
        controllerId: spell.controllerId,
        when: 'upkeep',
        // CR 702.88a: "at the beginning of YOUR NEXT upkeep" — a later turn, so this must
        // survive every intervening cleanup, and must not fire on another player's upkeep.
        expiry: 'onFire',
        player: 'you',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'reboundCastFromExile' }],
          description: moved.name + ': Rebound',
        },
      });
    }
  } else {
    yield* moveObject(ctx, card, { zone: 'graveyard' });
  }
}

/** The creature's own ability, whoever controls it later, for as long as both stay (CR 702.99c). */
function encodeOnCreature(ctx: GameContext, card: EngineObject, host: EnginePermanent): void {
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: card.cardId,
    description: `${card.name} is encoded on ${host.name}`,
    targetCardIds: [host.cardId],
    targetObjectIds: [host.id],
    kind: 'grantAbility',
    ability: {
      kind: 'triggered',
      trigger: { when: 'dealsCombatDamageToPlayer', subject: { kind: 'self' } },
      targets: [],
      effects: [{ op: 'castCopyOfExiled', objectId: card.id }],
      description: `Whenever this creature deals combat damage to a player, you may copy ${card.name}, and you may cast the copy without paying its mana cost.`,
    },
    duration: 'permanent',
    timestamp: ctx.state.nextTimestamp++,
  });
  emit(ctx, 'encoded', { name: card.name, target: host.name }, host.controllerId);
}

/**
 * Dash (CR 702.109a): haste for as long as this object stays, and back to its owner's hand at the
 * beginning of the next end step, whoever's turn that is. A new object (CR 400.7) after a flicker
 * is neither hasty nor returned. A copy of a dashed spell is dashed too (CR 707.10).
 */
function applyDash(ctx: GameContext, spell: EngineStackObject, moved: EngineObject): void {
  if (spell.dashed !== true) return;
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: spell.sourceCardId,
    description: `${moved.name} was dashed: it has haste`,
    targetCardIds: [moved.cardId],
    targetObjectIds: [moved.id],
    kind: 'grantKeyword',
    keyword: 'haste',
    duration: 'permanent',
    timestamp: ctx.state.nextTimestamp++,
  });
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: moved.cardId,
    sourceOracleId: moved.oracleId,
    controllerId: spell.controllerId,
    targetId: moved.cardId,
    targetObjectId: moved.id,
    when: 'endStep',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'returnToHand', target: 'triggerObject' }],
      description: `Dash: return ${moved.name} to its owner's hand`,
    },
    expiry: 'onFire',
  });
}

/**
 * Warp (CR 702.185a): the permanent this spell becomes is exiled at the beginning of the next end
 * step, whoever's turn that is. A copy of a warped spell is warped too (CR 707.10).
 */
function applyWarp(ctx: GameContext, spell: EngineStackObject, moved: EngineObject): void {
  if (spell.warped !== true) return;
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: moved.cardId,
    sourceOracleId: moved.oracleId,
    controllerId: spell.controllerId,
    targetId: moved.cardId,
    targetObjectId: moved.id,
    when: 'endStep',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'exile', target: 'triggerObject', warp: true }],
      description: `Warp: exile ${moved.name}; its owner may cast it on a later turn`,
    },
    expiry: 'onFire',
  });
}

/**
 * "The copy gains haste and 'At the beginning of the end step, sacrifice this permanent'": gained,
 * not copied, so a copy of the token has neither (CR 707.2).
 */
function gainFleeting(
  ctx: GameContext,
  spell: EngineStackObject,
  perm: EnginePermanent,
  until: 'endStep' | 'yourEndStep',
): void {
  const gains = {
    sourceId: spell.sourceCardId,
    targetCardIds: [perm.cardId],
    targetObjectIds: [perm.id],
    duration: 'permanent' as const,
  };
  ctx.state.effects.push(
    {
      ...gains,
      id: `eff-${ctx.state.nextObjectNum++}`,
      description: `${perm.name} gains haste`,
      kind: 'grantKeyword',
      keyword: 'haste',
      timestamp: ctx.state.nextTimestamp++,
    },
    {
      ...gains,
      id: `eff-${ctx.state.nextObjectNum++}`,
      description: `${perm.name} is sacrificed at the end step`,
      kind: 'grantAbility',
      ability: {
        kind: 'triggered',
        trigger: { when: 'endStep', player: until === 'yourEndStep' ? 'you' : 'each' },
        targets: [],
        effects: [{ op: 'sacrifice', target: 'source' }],
        description: `At the beginning of ${until === 'yourEndStep' ? 'your' : 'the'} end step, sacrifice this permanent.`,
      },
      timestamp: ctx.state.nextTimestamp++,
    },
  );
}

/**
 * A copy of a permanent spell becomes a token as it resolves (CR 608.3f, 707.10f) — not
 * "created", so no token-creation trigger or replacement applies. An Aura copy enters attached
 * to its target (CR 303.4f), as the spell it copies would.
 */
function* putPermanentSpellCopyOntoBattlefield(
  ctx: GameContext,
  spell: EngineStackObject,
): GameGen<void> {
  const selected = spellDefinitionOf(ctx, spell);
  // A token copying a spell has the chosen spell's characteristics, with no unchosen faces.
  const copyOracleId = `spell-copy:${spell.id}`;
  const { alternativeCasts: _alternatives, backFace: _back, ...singleFace } = selected;
  const def = { ...singleFace, oracleId: copyOracleId };
  ctx.defs.set(copyOracleId, def);
  const entering: EngineCardObject = {
    id: `o-${ctx.state.nextObjectNum++}`,
    cardId: spell.sourceCardId,
    oracleId: copyOracleId,
    ownerId: spell.controllerId,
    name: def.name,
    typeLine: def.typeLine,
    oracleText: spell.permanentSpellCopy?.oracleText ?? '',
    manaCost: spell.permanentSpellCopy?.manaCost ?? null,
    isToken: true,
    isCommander: false,
    zone: 'battlefield',
    // A copy copies the choices made for the spell, its X and kicker counts among them (CR
    // 707.10), so "enters with a counter for each time it was kicked" counts the copy's too.
    ...(spell.announcedX === undefined ? {} : { announcedX: spell.announcedX }),
    ...(spell.optionalCostCounts === undefined
      ? {}
      : { optionalCostCounts: { ...spell.optionalCostCounts } }),
    // A copy of an evoked permanent spell is evoked too (CR 707.10, 702.74a).
    ...(spell.evoked === true ? { evoked: true } : {}),
    ...(spell.impended === true ? { impended: true } : {}),
    // One of an escaped spell "escapes with" its counters.
    ...(spell.escaped === true ? { escaped: true } : {}),
  };
  // Its own entry replacements apply as it would enter (Mox Diamond's discard, CR 614.1c). Put
  // anywhere else instead, a copy of a spell ceases to exist (CR 707.10a).
  if (!(yield* paysEntersUnlessDiscard(ctx, entering, spell.controllerId))) return;
  const devoured = yield* devoursAsItEnters(ctx, entering, spell.controllerId);
  const counterTotals = yield* chooseEnteringCounterTotals(
    ctx,
    entering,
    spell.controllerId,
    false,
    devoured,
  );
  const perm = makePermanent(
    ctx,
    entering,
    spell.controllerId,
    // A copy of a spell whose sneak cost was paid enters tapped too (CR 702.190b, 707.10).
    spell.sneakAttack === undefined ? undefined : true,
    false,
    devoured,
    counterTotals === undefined ? undefined : { totals: counterTotals },
  );
  if (def.subtypes.includes('Aura')) perm.attachedTo = spell.targets[0] ?? null;
  // A copy of a bestowed Aura spell is one too (CR 702.103c), and becomes a bestowed Aura.
  if (spell.alternativeCastKind === 'bestow') {
    perm.attachedTo = spell.targets[0] ?? null;
    perm.bestowed = true;
  }
  // zone-mutation: a resolving copy of a permanent spell becomes a token (CR 608.3f), created like createToken: makePermanent applies its entry replacements
  ctx.state.battlefield.push(perm);
  enterAsOthersMakeIt(ctx, perm);
  recordEnteredHistory(ctx, perm);
  applyDash(ctx, spell, perm);
  applyWarp(ctx, spell, perm);
  if (spell.fleeting !== undefined) gainFleeting(ctx, spell, perm, spell.fleeting);
  if (spell.sneakAttack !== undefined)
    attackWhatTheReturnedCreatureAttacked(ctx, perm, spell.sneakAttack);
  emit(
    ctx,
    'permanentSpellCopyResolved',
    { name: def.name, cardId: perm.cardId },
    spell.controllerId,
  );
  queueTriggersForObject(ctx, 'enters', perm);
}
