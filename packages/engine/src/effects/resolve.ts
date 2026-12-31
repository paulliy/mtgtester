import { embalmAbility } from '../cards/grammar/zone-grants';
import {
  castCardCopies,
  castChosenFree,
  castOneFrom,
  castTopCard,
  chooseGraveyardCast,
  exileOneOfTopToPlay,
  exileToPlay,
  exileUntilThenCast,
  grantExiledPlay,
} from './borrowed-casts';
import {
  damageAttackGroup,
  damagePlayerOrPlaneswalker,
  exileCardMatching,
  playersMayPay,
  playerSacrificesCreature,
  takeFromHand,
} from './answers';
import {
  battlefieldOrHand,
  clearStack,
  exileHandsAndGraveyards,
  exileTopsToPlay,
  handCardsTopOrBottom,
  returnDifferentManaValues,
  rollTwoChooseOne,
  topCreatureCard,
} from './spell-forms';
import {
  chooseOneEachThenRandom,
  chosenByThemReturns,
  giveUp,
  opponentTapsCreature,
  putRandomMissingCounter,
  revealTopOpponentsMayBin,
  sharingCreatureType,
  takesDamage,
} from './trigger-forms';
import {
  exileLibrariesDownTo,
  exileThenSearchBoth,
  exileTopMayPut,
  opponentsPayLifeOrYouTake,
  searchBattlefieldOrHand,
  searchOneEachToGraveyard,
  tokensCopyChosenToken,
  tradeRevealedTops,
} from './trigger-rites';
import { resolveTriggerDeed } from './trigger-deeds';
import { resolveTriggerGambit } from './trigger-gambits';
import { resolveCreatureAct } from './creature-acts';
import { resolveCreatureFeat } from './creature-feats';
import { resolveCodaAct } from './coda-acts';
import { offerFirstDrawReveal, resolveCurtainAct } from './curtain-acts';
import { resolveFinaleAct } from './finale-acts';
import { resolveEpilogueAct } from './epilogue-acts';
import { resolveTriggerMove } from './trigger-moves';
import { resolveSorceryAct, type ActTools } from './sorcery-acts';
import { resolveSorceryBoard } from './sorcery-boards';
import { resolveSorceryCast } from './sorcery-casts';
import { resolveSorceryRite } from './sorcery-rites';
import { resolveSorceryGame } from './sorcery-games';
import { colorsOf, resolveTriggerFeat } from './trigger-feats';
import { PROTECTED_CARD_TYPES, type ProtectionQuality } from '../cards/continuous-types';
import { playersInTurnOrderFrom } from '../targets/per-player';
import { withReadScope } from './layer-cache';
import { targetingSourceFields } from '../targets/context';
import type { TargetingSource } from '../targets/context';
import { copyData } from '../state/copy-data';
import { enterOp, noop } from '../exits';
import { offBattlefieldSupertypes, offBattlefieldTypes } from '../state/off-battlefield-types';
import {
  CITIZEN_1_1_GREEN_WHITE,
  creatureToken,
  HUMAN_SOLDIER_1_1_WHITE,
  INKLING_2_1_FLYING,
  SERVO_1_1,
  TOKEN_OPS_ACTING_FIRST,
  TREASURE,
} from '../cards/tokens';
import {
  discover,
  revealCard,
  revealFromTopUntil,
  revealUntilAura,
  exileEachUntilNonlandAndCast,
  exileTopCountingColor,
  lookAtTopCastOneFree,
  resolveRipple,
  revealCreatureOrBottom,
  bottomCards,
  revealTopPutOntoBattlefield,
} from './library-reveal';
import {
  chooseAnyFromHand,
  flipCoin,
  revealAnyFromHand,
  clash,
  opponentSplitsSearch,
  pilesFromTop,
  splitTopCards,
} from './library-splits';
import {
  chosenOpponentReturnsCard,
  eachPlayerDiscardsHandForTokens,
  eachPlayerLosesFraction,
  forage,
  graveyardCardsUnderYourControl,
  mayReturnAnotherCard,
  returnDestroyedCard,
} from './per-player';
import { searchableLibrary, searchedLibrary } from './library-search';
import { remainingLethalDamage } from './lethal-damage';
import { castVotes, finishVoting, type Vote } from './votes';
import {
  choosePlayerWithMostLife,
  mayPutTopsIntoGraveyards,
  playerToRightGainsControl,
} from './table-choices';
import {
  acceptsChain,
  choosePair,
  commanderManaValue,
  drawUpToOpponentsHand,
  flipUntilBothHeads,
  givePlayerCounters,
  radiation,
  repeatProcess,
  sacrificeEachUnlessLifePaid,
  tokensFightEach,
} from './repeats';
import {
  attachAnyNumberTo,
  exileAllButChosenColors,
  exileHandThenDraw,
  keepCardsOnLibrary,
  opponentsExileUntilTotal,
  paysAnyAmount,
  returnFromGraveyard,
  revealCreatureForLife,
  sacrificeLeastPower,
  tapAnyNumber,
} from './crowd';
import { cardToCopy, eachPlayerChooses, exileCreaturesForTokens } from './echo';
import { exileTopThenUse, millThen, millThenTake, searchOpponentLibrary } from './library-takes';
import { lookAtLibraryAndCast } from './library-cast';
import {
  playerLifeGainLocked,
  playerLifeLocked,
  phaseOutControlledPermanents,
  phaseOutPermanents,
} from '../state/phasing';
import { returnToOwnerLibraryChoices } from './owner-library-choices';
import {
  counterCount,
  setCounterCount,
  expireCounterBoundAttackRestrictions,
} from '../state/counters';
import {
  type BackFace,
  type CardDefinition,
  isPermanentCard,
  PERMANENT_CARD_TYPES,
} from '../cards/definition';
import type { ObjectFacts } from '../cards/source-identity';
import {
  eventObjectFacts,
  eventObjectState,
  eventObjectScope,
  cardCostObject,
  copiedStandIn,
  captureObjectFacts,
  lastKnownCopiable,
  lastKnownTargetCopiable,
  permanentCostObject,
  type CostObject,
  sourceObjectFacts,
  sourceObjectState,
  targetObjectFacts,
} from '../cards/source-identity';
import { assertDelayedTriggerEvent } from '../cards/trigger-contracts';
import {
  applyCopyException,
  queueAbilityCopy,
  queueReplicateCopy,
  queueSpellCopy,
} from '../stack/copy';
import { chooseReplicateTargets } from '../stack/replicate-targets';
import { aimAt, orderCopies, type AimedTargets } from '../stack/aimed-copies';
import {
  allStackTargets,
  changeSingleStackTarget,
  changeStackTargetTo,
  chooseNewStackTargets,
} from '../stack/retarget';
import {
  queueStackPutTriggers,
  createPreparedCopy,
  creatureTypeChoicesFor,
  newObjectId,
  stackAbilitySnapshot,
  exertPermanent,
  untapPermanent,
  chooseKeywordCost,
  enchantableHosts,
  noteUnattached,
} from '../state/objects';
import {
  costSource,
  suspendedCardsOf,
  blightable,
  graveyardCostCards,
  removableCounters,
  findObjectByCardId,
  gatherRuleStatics,
  lifeGainProhibited,
  spellCandidate,
  spellDefinitionOf,
  lifeBudget,
  lossFactor,
  opponentsWhoCanGainLife,
} from '../state/queries';
import type { ProtectionSource } from '../state/queries';
import { chooseCounterReplacementOrder } from './counter-replacement-order';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import { offBattlefieldCandidate, permanentManaValue, targetIsLegal } from '../targets/legality';
import { captureResolutionTargets, type ResolutionTargets } from '../targets/resolution';
import { assertNever } from '../utils/assert-never';
import { assertManaRiders } from '../cards/mana-riders';
import { CREATURE_TYPE_BY_LOWER, CREATURE_TYPES } from '../cards/creature-types';
/**
 * Effect resolution (brief §6.2): applying the mechanical outcome of `EffectSpec`s, plus
 * the shared damage/draw/life primitives used by combat and turn-based actions.
 */

import type { Color, ObjectId, PlayerId } from '@mtg/shared';
import { ALL_COLORS } from '@mtg/shared';
import { abilityModeSelections } from '../actions/ability-modes';
import type { RuleStatic } from '../cards/rule-statics';
import type {
  CopyAdditions,
  AttackRequirementSpec,
  CharacteristicChange,
  CopyExceptions,
  ManaRider,
  StackAbilitySnapshot,
  TemporaryStay,
  TokenCopyFields,
  TokenSpec,
  WardCost,
  MassLimits,
} from '../cards/ability';
import type {
  Ability,
  ActivatedAbility,
  AbilityCost,
  Effect,
  EffectRef,
  SearchDestination,
  Selector,
  TargetKind,
  TargetSpec,
} from '../cards/definition';
import { queueBecomesTargetedTriggers, queueWardTriggers } from '../actions/apply';
import {
  evaluateCondition,
  isChoiceCondition,
  resolveCondition,
  STARTING_LIFE,
} from '../cards/condition';
import {
  allOf,
  anyOf,
  bindAnnouncedX,
  manaValueAtLeast,
  manaValueAtMost,
  ofSubtype,
  ofSupertype,
  ofType,
  selectMatches,
  selectorReadsSourcePower,
  type SelectorSource,
  YOURS,
} from '../cards/selector';
import type { GameGen } from '../decisions';
import { optionAt } from '../decisions';
import { EngineInvariantError, UnmodeledCardError } from '../errors';
import {
  candidateOf,
  computeCharacteristics,
  matchesSelector,
  readsAffectedObject,
  selectPermanents,
} from './continuous';
import { mayCastCommanderFromCommand } from '../casting/permissions';
import { evaluateValueIn } from './values';
import type { Value, ValueScope } from '../cards/value';
import { evaluateValue } from '../cards/value';
import {
  addGeneric,
  canPay,
  describeManaCost,
  emptyCost,
  creatureManaFits,
  entryIsUsable,
  manaCostTextOf,
  planPayment,
  sacrificesArePayable,
  totalPips,
  withX,
} from '../mana/cost';
import { withoutReserved } from '../mana/activation';
import type { ParsedManaCost, PaymentPlan } from '../mana/cost';
import { miracleCostsOf } from '../state/zone-grants';
import type { SpellPaymentChoice } from '../mana/spell-payment';
import { addMana, drainPool, entriesOf, removeMana, selectEntriesToSpend } from '../mana/pool';
import type {
  GainControlIRDuration,
  ManaEntry,
  PaymentPurpose,
  SameNameAlso,
} from '../cards/ability';
import { debug, emit } from '../log/log';
import { takeInitiative, ventureIntoDungeon } from '../state/dungeons';
import { isRingBearer, THE_RING } from '../state/ring';
import {
  cardOption,
  costPick,
  counted,
  plainOption,
  playerOption,
  presentedSource,
  valueOption,
  pickOf,
} from '../present';
import { millForCreature, setHandsAside, takeHandsBack, turnRoomDoor } from './table-acts';
import { phaseOutAnyOf, resolveInstantAct } from './instant-acts';
import { resolveBargain } from './bargains';
import { resolveClosingAct } from './closing-acts';
import { bindPaidSpell, resolveFinalAct } from './final-acts';
import { forPaidPurpose, lookAtFaceDownCreatures } from './loose-ends';
import { resolveLastAct } from './last-acts';
import { noteCrew, resolveRelicAct } from './relic-acts';
import { opponentWithMostLife, resolveNamedAct } from './named-acts';
import { queueSourceDamage } from './source-damage';
import { resolveInstantTrade, stunDamaged, watchDamage } from './instant-trades';
import {
  castFromGraveyardAsOnlySpell,
  collectEvidence,
  evidenceIn,
  exileThenReturnNowOrLater,
  passOnCountersAndEquipment,
  putBeneathLibraryTop,
  putCascadedLand,
  returnCraftedSource,
  revealOneToBattlefield,
} from './lone-acts';
import { chooseCard, type ChooseCardSpec } from './choose';
import { chooseDamageSource, runDamageModifiers } from './damage-modifiers';
import { removeUpToCounters } from './chosen-counters';
import { rollDice } from './dice';
import { hasDamageLifeFloor, replaceGameLoss } from './game-loss';
import type { DamageEvent, DamageResult, PendingFollowUp } from './damage-modifiers';
import {
  additionalTypedTriggerCopies,
  queueSpellCopyTriggers,
  discardCard,
  queueVanishingSacrifice,
  applyCopy,
  applyCopyOfCard,
  endCopyEffect,
  removeEveryCounter,
  type ApplyCopyOptions,
  chooseTokenReplacementOrder,
  planTokenCreation,
  attachPermanent,
  forgetLibraryTop,
  replaceDestruction,
  removeFromCombat,
  createToken,
  changeController,
  refreshControlEffects,
  copiableDefinition,
  createTokensThatMayDevour,
  tokenCreatorNow,
  paysEntersUnlessDiscard,
  createTokenGroups,
  incubate,
  createTokensForPlayers,
  canAttach,
  moveObject,
  noteCounterPut,
  moveObjects,
  movePermanentsToGraveyard,
  movePermanentsTogether,
  playerById,
  noteManaSpent,
  queueLandPlayed,
  queuePlayerTriggersForEvent,
  liveKnownHandCard,
  noteInvestigated,
  notePutsCounters,
  queueTriggersForEvent,
  recordDamageDealer,
  departedPermanent,
  queueTriggersForObject,
  removeFromCurrentZone,
  spellManaValue,
  type CopyTokenSpec,
  tokenSpecCopying,
  transformPermanent,
} from '../state/objects';
import {
  allowanceFor,
  cardZoneCandidate,
  counterReplacementsFor,
  tokenCreationMultiplierFor,
  crewPower,
  effectivePT,
  findPermanent,
  getDefByOracleId,
  landPlayLimitFor,
  hasKeyword,
  hasProtectionFrom,
  isCreaturePermanent,
  manaRestrictionAllows,
  manaSourcesFor,
  opponentsOf,
  playersInApnapOrder,
  sourceTraitsOf,
  targetingFromDefinition,
  spellProtectedFromCounter,
  requireModeled,
  castingSpellsBlockedFor,
  drawsLeftThisTurn,
  convokeSourcesFor,
  paymentAidSources,
  spellHasConvoke,
  sacrificeCandidateAllowed,
  canBeSacrificed,
  canBeSacrificedAsCost,
  payingCosts,
  selfMayTap,
  resolveProduction,
  playerCantLose,
  playerCantWin,
  sagaFinalChapter,
} from '../state/queries';
import type {
  AttackedDefender,
  ControlChangeDuration,
  AttackRequirementEntry,
  AttackRequirementRule,
  DamageKeyword,
  EngineCardObject,
  EngineObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
  NinjutsuEntry,
  PendingTrigger,
} from '../state/types';

/** Tokens on the battlefield now that were not there before (by object id). */
function tokensCreatedSince(ctx: GameContext, before: ReadonlySet<string>): EnginePermanent[] {
  return ctx.state.battlefield.filter(
    (permanent) => permanent.isToken && !before.has(permanent.id),
  );
}

/**
 * A replacement's extra token (Queen Allenal's Soldier) joins a "tapped and attacking" creation
 * event, so the event's entry instructions apply to it too: it enters tapped (if the others did)
 * and attacking one of the event's defending players (Queen Allenal ruling; CR 508.4).
 */
export function* enterExtrasAttacking(
  ctx: GameContext,
  controller: EnginePlayerState,
  sourceName: string,
  extras: readonly EnginePermanent[],
  defenderIds: readonly PlayerId[],
  tapped: boolean,
): GameGen<void> {
  const combat = ctx.state.combat;
  if (combat === null || combat === undefined || defenderIds.length === 0) return;
  for (const token of extras) {
    if (!computeCharacteristics(ctx, token).types.includes('Creature')) continue;
    // Taken as it was created (Crafty Cutpurse), it's tapped but not attacking (CR 508.4a).
    if (token.controllerId !== controller.id) {
      if (tapped) token.tapped = true;
      continue;
    }
    const choice = yield* chooseEnteringAttackTarget(
      ctx,
      controller,
      sourceName,
      defenderIds,
      true,
      token.isToken ? 'the token' : token.name,
    );
    if (tapped) token.tapped = true;
    token.attacking = choice.defenderId;
    token.attackingPlaneswalker = choice.planeswalkerId;
    token.statuses.push('attacking');
    queueTriggersForObject(ctx, 'entersAttacking', token);
    if (!combat.defendingPlayers.includes(choice.defenderId)) {
      combat.defendingPlayers.push(choice.defenderId);
      playerById(ctx, choice.defenderId).yieldUntilEndOfTurn = false;
    }
  }
}

/**
 * A card put onto the battlefield attacking (Alesha, Preeminent Captain): it attacks a player or
 * planeswalker its controller chooses, though it was never declared as an attacker (CR 508.4). If
 * its controller isn't the attacking player, or combat is over, it just enters (CR 508.4a, 506.3b).
 */
function* entersAttacking(
  ctx: GameContext,
  controller: EnginePlayerState,
  sourceName: string,
  entered: EngineObject | null,
): GameGen<void> {
  const perm = entered === null ? undefined : findPermanent(ctx, entered.id);
  if (perm === undefined || controller.id !== ctx.state.currentTurnPlayer) return;
  const defenders = opponentsOf(ctx, controller.id)
    .filter((player) => !player.hasLost)
    .map((player) => player.id);
  yield* enterExtrasAttacking(ctx, controller, sourceName, [perm], defenders, false);
}

/**
 * One delayed trigger that sacrifices or exiles a group of tokens one effect created (mobilize's
 * "Sacrifice them at the beginning of the next end step", myriad's "exile the tokens at end of
 * combat"): a single stack object for the group, as printed.
 */
const pickCount = (count: number | Value | undefined): number | undefined =>
  typeof count === 'number' ? count : undefined;

export function pushGroupRemoval(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  tokens: readonly EnginePermanent[],
  how: 'sacrifice' | 'exile',
  when: 'endStep' | 'endOfCombat',
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId,
    controllerId,
    when,
    expiry: 'endStep',
    ability: {
      kind: 'triggered',
      targets: [],
      // Each token once, however many lists named it.
      effects: [
        {
          op: 'removeCreatedObjects',
          objectIds: [...new Set(tokens.map((token) => token.id))],
          how,
        },
      ],
      description:
        how === 'sacrifice'
          ? 'Sacrifice the tokens at the beginning of the next end step'
          : 'Exile the tokens at end of combat',
    },
  });
}

/**
 * The cards a mill of `count` takes: fixed before any of them moves (CR 701.17a), so a card that
 * shuffles itself back instead (Darksteel Colossus) does not change which cards the rest take.
 */
export function millBatch(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
): EngineCardObject[] {
  const cards = Math.max(0, Math.ceil(count)) * lossFactor(ctx, player.id, 'mill');
  return player.library.slice(0, cards);
}

function* millCards(ctx: GameContext, player: EnginePlayerState, count: number): GameGen<void> {
  for (const top of millBatch(ctx, player, count)) {
    yield* moveObject(ctx, top, { zone: 'graveyard' });
    emit(ctx, 'mill', { player: player.id, cardId: top.cardId, name: top.name }, player.id);
  }
}

/** Every modifier of one damage event (CR 616.1), with what a prevention does besides preventing. */
function applyDamageModifiers(ctx: GameContext, event: DamageEvent): GameGen<DamageResult> {
  return runDamageModifiers(ctx, event, (followUp, amount) =>
    runPreventionFollowUp(ctx, followUp, amount),
  );
}

/** Remove up to `count` counters of one kind from a permanent. */
export function removeSomeCounters(
  ctx: GameContext,
  permanent: EnginePermanent,
  counter: string,
  count: number,
): void {
  const present = counterCount(permanent.counters, counter);
  const removed = Math.min(present, count);
  if (removed <= 0) return;
  if (removed === present) delete permanent.counters[counter];
  else setCounterCount(permanent.counters, counter, present - removed);
  expireCounterBoundAttackRestrictions(permanent);
  if (counter === 'time') queueVanishingSacrifice(ctx, permanent, present);
  emit(ctx, 'removeCounter', { target: permanent.name, counter, count: removed });
}

const PREVENTED_DAMAGE_BACK: Ability = {
  kind: 'triggered',
  targets: [{ kind: 'anyTarget', filter: { kind: 'not', of: { kind: 'self' } } }],
  effects: [{ op: 'dealDamage', target: 0, amount: { kind: 'damageDealt' } }],
  description: 'When damage is prevented this way, it deals that much damage to any other target.',
};

/** "When damage is prevented this way" triggers waiting for the rest of their batch of damage. */
const PREVENTED_IN_BATCH = new WeakMap<object, Map<EnginePermanent, PendingTrigger>>();

/** "Prevent that damage and mill twice that many cards" (Angel of Suffering): CR 615.5. */
function* runPreventionFollowUp(
  ctx: GameContext,
  { effect, sourceCardId, recipient, batch }: PendingFollowUp,
  amount: number,
): GameGen<void> {
  const permanent = ctx.state.battlefield.find((perm) => perm.cardId === sourceCardId);
  if (permanent === undefined) return;
  if (effect.do === 'removePlusOneCounters') {
    if (recipient.kind !== 'permanent') return;
    const shielded = recipient.permanent;
    const removed = Math.min(
      counterCount(shielded.counters, '+1/+1'),
      effect.count === 'prevented' ? amount : effect.count,
    );
    if (removed === 0) return;
    removeSomeCounters(ctx, shielded, '+1/+1', removed);
    if (effect.thenRadEach === true)
      givePlayerCounters(ctx, permanentSource(permanent), playersInApnapOrder(ctx), 'rad', removed);
    return;
  }
  if (effect.do === 'triggerPreventedDamage') {
    // Damage prevented at the same time triggers it once, for the total.
    const waiting = batch === undefined ? undefined : PREVENTED_IN_BATCH.get(batch)?.get(permanent);
    if (waiting !== undefined) {
      waiting.scope = { ...waiting.scope, damageDealt: (waiting.scope?.damageDealt ?? 0) + amount };
      return;
    }
    const trigger: PendingTrigger = {
      controllerId: permanent.controllerId,
      sourceCardId: permanent.cardId,
      sourceObjectId: permanent.id,
      sourceOracleId: permanent.oracleId,
      sourceName: permanent.name,
      ability: PREVENTED_DAMAGE_BACK,
      scope: { damageDealt: amount },
    };
    ctx.state.pendingTriggers.push(trigger);
    if (batch !== undefined) {
      const waitingHere =
        PREVENTED_IN_BATCH.get(batch) ?? new Map<EnginePermanent, PendingTrigger>();
      PREVENTED_IN_BATCH.set(batch, waitingHere.set(permanent, trigger));
    }
    return;
  }
  if (effect.do === 'plusOneCounters') {
    if (recipient.kind === 'permanent')
      yield* addCounters(
        ctx,
        permanentSource(permanent),
        recipient.permanent,
        '+1/+1',
        effect.count === 'prevented' ? amount : effect.count,
      );
    return;
  }
  const millers =
    effect.who === 'you'
      ? [playerById(ctx, permanent.controllerId)]
      : playersInApnapOrder(ctx).filter((player) => player.id !== permanent.controllerId);
  for (const player of millers) yield* millCards(ctx, player, amount * effect.times);
}

function* destroyPermanent(
  ctx: GameContext,
  source: EffectSource,
  perm: EnginePermanent,
  cantRegenerate = false,
): GameGen<boolean> {
  if (hasKeyword(ctx, perm, 'indestructible')) {
    debug(ctx, 'effect', `${perm.name} is indestructible — destroy has no effect`);
    emit(ctx, 'destroyPrevented', { target: perm.name, source: source.name });
    return false;
  }
  if (yield* replaceDestruction(ctx, perm, cantRegenerate)) {
    debug(ctx, 'effect', `${perm.name} is not destroyed: a replacement applied instead`);
    return false;
  }
  emit(ctx, 'destroy', { target: perm.name, source: source.name });
  queueTriggersForEvent(ctx, 'destroyed', [{ permanent: perm, playerId: source.controllerId }]);
  yield* moveObject(ctx, perm, { zone: 'graveyard' });
  return true;
}

/**
 * The target and every other battlefield permanent (or creature) sharing its name, read now. A
 * face-down permanent has no name (CR 708.2a), so it neither shares one nor lends its own.
 */
function sameNameGroup(
  ctx: GameContext,
  perm: EnginePermanent,
  also: SameNameAlso | undefined,
): EnginePermanent[] {
  if (also === undefined || perm.faceDown === true) return [perm];
  const nameOf = (one: EnginePermanent) => computeCharacteristics(ctx, one).name ?? one.name;
  return [
    perm,
    ...ctx.state.battlefield.filter(
      (other) =>
        other !== perm &&
        other.faceDown !== true &&
        nameOf(other) === nameOf(perm) &&
        (also === 'permanents' || isCreaturePermanent(ctx, other)),
    ),
  ];
}

/**
 * Destroys these permanents as one event (CR 701.7): indestructibility is read before any of
 * them leaves, and death watchers see one simultaneous departure. Returns what each destroyed
 * one was as it left, for "destroyed this way".
 */
export function* destroySimultaneously(
  ctx: GameContext,
  source: EffectSource,
  affected: readonly EnginePermanent[],
  cantRegenerate: boolean | 'creatures',
): GameGen<
  { id: string; controllerId: string; token: boolean; creature: boolean; buried: boolean }[]
> {
  // Read before anything leaves, as indestructible is.
  const noShield = new Set(
    affected
      .filter((perm) =>
        cantRegenerate === 'creatures' ? isCreaturePermanent(ctx, perm) : cantRegenerate,
      )
      .map((perm) => perm.id),
  );
  const protectedIds = new Set(
    affected.filter((perm) => hasKeyword(ctx, perm, 'indestructible')).map((perm) => perm.id),
  );
  const destroyed: EnginePermanent[] = [];
  for (const perm of affected) {
    // An umbra armor replacement earlier in this loop may already have destroyed it.
    if (!ctx.state.battlefield.includes(perm)) continue;
    if (protectedIds.has(perm.id)) {
      emit(ctx, 'destroyPrevented', { target: perm.name, source: source.name });
    } else if (!(yield* replaceDestruction(ctx, perm, noShield.has(perm.id)))) {
      emit(ctx, 'destroy', { target: perm.name, source: source.name });
      destroyed.push(perm);
    }
  }
  // An umbra armor replacement later in the loop may already have destroyed one of these.
  const moving = destroyed.filter((perm) => ctx.state.battlefield.includes(perm));
  const facts = moving.map((perm) => ({
    id: perm.id,
    controllerId: perm.controllerId,
    token: perm.isToken,
    creature: computeCharacteristics(ctx, perm).types.includes('Creature'),
  }));
  const buried = new Set<string>();
  queueTriggersForEvent(
    ctx,
    'destroyed',
    moving.map((permanent) => ({ permanent, playerId: source.controllerId })),
  );
  yield* movePermanentsToGraveyard(ctx, moving, undefined, buried);
  return facts.map((fact) => ({ ...fact, buried: buried.has(fact.id) }));
}

/** Any engine object with this stable object id, in whatever zone it currently occupies. */
export function findObjectById(ctx: GameContext, id: ObjectId): EngineObject | undefined {
  const foundStack = ctx.state.stack.find((object) => object.id === id);
  if (foundStack !== undefined) return foundStack as unknown as EngineObject;
  const zones: EngineObject[][] = [ctx.state.battlefield, ctx.state.exile];
  for (const player of ctx.state.players) {
    zones.push(player.hand, player.library, player.graveyard, player.commandZone);
  }
  for (const zone of zones) {
    const found = zone.find((object) => object.id === id);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * A card currently sitting in ANY player's graveyard, by object id — not just the ability
 * controller's own (Reanimate: "target creature card from A graveyard" offers candidates from
 * every graveyard at the targeting step, so resolution has to look in all of them too).
 *
 * Deliberately narrower than `findObjectById`: if the card left the graveyard between
 * announcement and resolution (CR 608.2b), the correct outcome is "target is gone, do nothing" —
 * not finding it in whatever OTHER zone it ended up in and acting on it there. `ref()` already
 * re-checks the target's legality before this ever runs, so returning `undefined` here is the
 * expected "gone" case, not a bug.
 */
export function findCardInAnyGraveyard(
  ctx: GameContext,
  id: ObjectId,
): EngineCardObject | undefined {
  for (const player of ctx.state.players) {
    const found = player.graveyard.find((c) => c.id === id);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Apply CR 701.15a/d: one player contributes at most one active goad requirement. */
export function addGoadRequirement(
  ctx: GameContext,
  perm: EnginePermanent,
  goaderId: PlayerId,
  permanent = false,
): void {
  const existing = perm.goadedBy ?? [];
  const same = existing.find((requirement) => requirement.goaderId === goaderId);
  if (same !== undefined) {
    // A goad that lasts for the rest of the game replaces one that would have expired.
    if (permanent && same.permanent !== true) same.permanent = true;
    return;
  }
  perm.goadedBy = [
    ...existing,
    {
      goaderId,
      appliedTurn: ctx.state.turnNumber,
      ...(permanent ? { permanent: true as const } : {}),
    },
  ];
}

/**
 * Locate a physical card by `cardId`, in whatever non-stack zone it currently occupies.
 * Legacy unpinned callers exclude stack entries: an ability sharing `sourceCardId` must not
 * be mistaken for its source card. Exact bindings use `findObjectById` instead.
 */
function findPhysicalObjectByCardId(ctx: GameContext, cardId: string): EngineObject | undefined {
  const zones: EngineObject[][] = [ctx.state.battlefield, ctx.state.exile];
  for (const player of ctx.state.players) {
    zones.push(player.hand, player.library, player.graveyard, player.commandZone);
  }
  for (const zone of zones) {
    const found = zone.find((object) => object.cardId === cardId);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Identity of whatever is dealing damage / causing an effect, for logging + rules. */
export interface EffectSource {
  lastKnownFacts?: ObjectFacts;
  /** Target legality captured before this resolution's first instruction. */
  resolutionTargets?: ResolutionTargets;
  /** The source incarnation, when resolving an ability of a permanent. */
  id?: ObjectId;
  /** The source's transform count as the ability went on the stack (CR 701.27f). */
  transformationsAtStack?: number;
  cardId: string;
  name: string;
  oracleId: string;
  controllerId: PlayerId;
  /** Present only while a spell itself is resolving; permits self-replacement destinations. */
  resolvingStackObject?: EngineStackObject;
  /** The source's colors as its ability went on the stack — protection's last known information. */
  lastKnownColors?: readonly Color[];
  /**
   * The source's card types for protection from a card type: a resolving spell's selected face,
   * or a departed trigger object's types as it last existed (CR 113.7a).
   */
  lastKnownTypes?: readonly string[];
  /** The source's damage keywords as it left the battlefield — LKI for damage it deals after. */
  lastKnownDamageKeywords?: readonly DamageKeyword[];
  /** A ninjutsu ability's revealed card and the defender its returned attacker attacked. */
  ninjutsu?: NinjutsuEntry;
}

/**
 * An effect source's colors and card types for protection (CR 702.16): current while it is on
 * the battlefield, otherwise what it had as its ability went on the stack or as it left.
 */
export function effectSourceTraits(ctx: GameContext, source: EffectSource): ProtectionSource {
  return sourceTraitsOf(ctx, source.cardId, source.oracleId, {
    ...(source.lastKnownColors === undefined ? {} : { colors: source.lastKnownColors }),
    ...(source.lastKnownFacts === undefined
      ? {}
      : {
          types: source.lastKnownFacts.candidate.types,
          subtypes: source.lastKnownFacts.candidate.subtypes,
        }),
    ...(source.lastKnownTypes === undefined ? {} : { types: source.lastKnownTypes }),
  });
}

/**
 * Lifelink's gain for damage `source` dealt (CR 702.15b). While simultaneous damage is being
 * dealt across several instructions, it is summed per source and gained once as that damage
 * finishes (CR 120.3f, 119.9); otherwise it is gained now.
 */
function* gainLifeFromLifelink(
  ctx: GameContext,
  source: EffectSource,
  amount: number,
): GameGen<void> {
  const batch = ctx.lifelinkBatch;
  if (batch === undefined) {
    yield* gainLife(ctx, playerById(ctx, source.controllerId), amount);
    return;
  }
  const key = source.id ?? source.cardId;
  const entry = batch.get(key);
  if (entry === undefined) batch.set(key, { controllerId: source.controllerId, amount });
  else entry.amount += amount;
}

/**
 * Instructions that deal damage to several recipients at once (CR 120.3f): a run of them shares
 * one lifelink batch, so each source gains life once for all of it.
 */
const SIMULTANEOUS_DAMAGE_OPS: ReadonlySet<Effect['op']> = new Set<Effect['op']>([
  'damageEach',
  'damageEachPlayer',
  'damageEachPlayerHalfLife',
  'damageEachOtherOpponent',
  'eachOpponentDamage',
  'dealDamageEachChosen',
  'dealDamageDivided',
  'damageEachCreatureController',
]);

/** Gain each source's summed lifelink from a finished simultaneous-damage batch, once each. */
function* flushLifelinkBatch(
  ctx: GameContext,
  batch: Map<string, { controllerId: PlayerId; amount: number }>,
): GameGen<void> {
  for (const { controllerId, amount } of batch.values())
    yield* gainLife(ctx, playerById(ctx, controllerId), amount);
}

/**
 * Note noncombat damage a permanent source dealt, for "whenever this creature deals damage"
 * (`dealsDamage`). Inside a run of simultaneous damage it is summed per source and queued once as
 * the run finishes (CR 603.2c, 120.3f); otherwise this hit is its own event. Combat damage is
 * summed by the combat damage step itself.
 */
/**
 * Excess noncombat damage dealt to a creature, planeswalker or battle (CR 120.10), whatever its
 * source: an instruction can name another damage source (Windswift Slice's "target creature you
 * control deals damage …"), and the resolving ability still counts that damage as dealt this way.
 */
function noteExcessDamageDealt(ctx: GameContext, excess: number): void {
  if (excess <= 0) return;
  ctx.noncombatExcessDamageTotal = (ctx.noncombatExcessDamageTotal ?? 0) + excess;
}

function noteNoncombatDamageDealt(ctx: GameContext, source: EffectSource, amount: number): void {
  if (amount <= 0) return;
  ctx.noncombatDamageBySourceCard ??= new Map();
  ctx.noncombatDamageBySourceCard.set(
    source.cardId,
    (ctx.noncombatDamageBySourceCard.get(source.cardId) ?? 0) + amount,
  );
  const permanent = ctx.state.battlefield.find(
    (entry) =>
      entry.cardId === source.cardId && (source.id === undefined || entry.id === source.id),
  );
  if (permanent === undefined) return;
  const batch = ctx.damageDealtBatch;
  if (batch === undefined) {
    queueTriggersForEvent(ctx, 'dealsDamage', [{ permanent, amount }]);
    return;
  }
  const entry = batch.get(permanent.id);
  if (entry === undefined) batch.set(permanent.id, { permanent, amount });
  else entry.amount += amount;
}

/** Queue one `dealsDamage` event per source for a finished run of simultaneous damage. */
function flushDamageDealtBatch(
  ctx: GameContext,
  batch: Map<ObjectId, { permanent: EnginePermanent; amount: number }>,
): void {
  if (batch.size > 0) queueTriggersForEvent(ctx, 'dealsDamage', [...batch.values()]);
}

/** Whether the source of damage has wither, or had it as it last existed (CR 702.80c). */
function sourceHasWither(ctx: GameContext, source: EffectSource): boolean {
  const permanent = ctx.state.battlefield.find(
    (entry) =>
      entry.cardId === source.cardId && (source.id === undefined || entry.id === source.id),
  );
  return permanent === undefined
    ? source.lastKnownDamageKeywords?.includes('wither') === true
    : hasKeyword(ctx, permanent, 'wither');
}

/** Add to what this source has dealt this turn, for the player who controls it (Dragon Cultist). */
function noteDamageBySource(
  ctx: GameContext,
  source: EffectSource,
  amount: number,
  hit: { permanentId: ObjectId; playerId?: undefined } | { playerId: PlayerId },
): void {
  const byPlayer = ((ctx.state.turnHistory ??= {}).damageBySource ??= {});
  const own = (byPlayer[source.controllerId] ??= {});
  // A spell and a permanent of the same card are different objects, so different sources.
  const key = source.id ?? source.resolvingStackObject?.id ?? source.cardId;
  own[key] = (own[key] ?? 0) + amount;
  const event = ctx.combatDamageEvent ?? ctx.damageDealtBatch;
  queueSourceDamage(ctx, source, key, amount, hit, event);
}

/** Deal non-combat or combat damage from `source` to a creature. */
export function* dealDamageToCreature(
  ctx: GameContext,
  source: EffectSource,
  target: EnginePermanent,
  amount: number,
  opts: {
    combat: boolean;
    sourceHasDeathtouch: boolean;
    sourceHasLifelink: boolean;
    sourceHasInfect?: boolean;
    /** The source's colors and types, for protection (CR 702.16). Omitted ⇒ none applies. */
    sourceTraits?: ProtectionSource;
    /**
     * Simultaneous combat damage (CR 510.2) is one event for "is dealt damage" (CR 603.2c): the
     * caller passes a map, the amount dealt is added to it, and it queues the trigger once per
     * creature with the total after every assignment. Omitted ⇒ this hit queues its own trigger.
     */
    dealtTotals?: Map<EnginePermanent, number>;
    /** Redirected damage (Pariah): every modifier already applied, this creature's included. */
    preparedAmount?: true;
  },
): GameGen<void> {
  if (amount <= 0) return;
  // Replacement and prevention effects (CR 616.1): the combat shield, protection (CR 702.16 — the
  // D in DEBT, so no damage is marked and no lifelink is gained), Guard Gomazoa, and the damage
  // doublers and halvers, ordered by the damaged permanent's controller when the order matters.
  if (opts.preparedAmount !== true) {
    const adjusted = yield* applyDamageModifiers(ctx, {
      source,
      recipient: { kind: 'permanent', permanent: target },
      amount,
      combat: opts.combat,
      ...(opts.sourceTraits !== undefined ? { sourceTraits: opts.sourceTraits } : {}),
      ...(opts.dealtTotals !== undefined ? { batch: opts.dealtTotals } : {}),
    });
    amount = adjusted.amount;
    if (adjusted.redirectedTo !== undefined) {
      yield* dealRedirectedDamage(ctx, source, adjusted.redirectedTo, amount, {
        combat: opts.combat,
        sourceHasLifelink: opts.sourceHasLifelink,
        ...(opts.dealtTotals === undefined ? {} : { dealtTotals: opts.dealtTotals }),
      });
      return;
    }
  }
  if (amount <= 0) return;
  // Excess damage this turn (Rith, Liberated Primeval) — the amount by which this single hit
  // exceeded what was needed to reduce the target to 0 toughness, accounting for damage already
  // marked. Tracked by the DAMAGED permanent's controller, regardless of who dealt it.
  const remainingToughness = remainingLethalDamage(ctx, target, effectivePT(ctx, target));
  const neededToKill = target.damagedByDeathtouch
    ? 0
    : opts.sourceHasDeathtouch
      ? Math.min(1, remainingToughness)
      : remainingToughness;
  if (amount > neededToKill) {
    ctx.state.excessDamageControllerIds.push(target.controllerId);
    if (!opts.combat) noteExcessDamageDealt(ctx, amount - neededToKill);
  }
  target.damageTaken =
    amount + (target.dealtDamageTurn === ctx.state.turnNumber ? (target.damageTaken ?? 0) : 0);
  target.dealtDamageTurn = ctx.state.turnNumber;
  noteDamageBySource(ctx, source, amount, { permanentId: target.id });
  if (!opts.combat) ctx.damagedThisWay?.add(target.id);
  if (amount > neededToKill)
    ctx.excessDealt?.set(target.id, (ctx.excessDealt.get(target.id) ?? 0) + amount - neededToKill);
  if (source.id !== undefined && target.damagedByThisTurn?.includes(source.id) !== true)
    (target.damagedByThisTurn ??= []).push(source.id);
  if (source.id !== undefined)
    recordDamageDealer(ctx, findPermanent(ctx, source.id), { permanent: target });
  // Infect and wither (CR 702.90c, 702.80a) deal damage to a creature as -1/-1 counters.
  if (opts.sourceHasInfect === true || sourceHasWither(ctx, source))
    yield* addCounters(ctx, source, target, '-1/-1', amount);
  else target.damageMarked += amount;
  if (opts.sourceHasDeathtouch) target.damagedByDeathtouch = true;
  if (opts.sourceHasLifelink) yield* gainLifeFromLifelink(ctx, source, amount);
  // CR 702.90e: infect still counts as "dealt damage" for triggers even though it marks
  // -1/-1 counters instead of damage.
  if (opts.dealtTotals !== undefined)
    opts.dealtTotals.set(target, (opts.dealtTotals.get(target) ?? 0) + amount);
  else
    queueTriggersForEvent(ctx, 'dealtDamage', [
      {
        permanent: target,
        amount,
        excess: Math.max(0, amount - neededToKill),
        ...(opts.combat ? {} : { noncombat: true as const }),
      },
    ]);
  // A combat step queues its own hits, one for each source, once they have all been dealt.
  if (!opts.combat) {
    queueTriggersForEvent(ctx, 'dealtDamageBySource', [
      { permanent: target, amount, playerId: source.controllerId },
    ]);
  }
  if (!opts.combat) noteNoncombatDamageDealt(ctx, source, amount);
  emit(ctx, 'damage', {
    source: source.name,
    sourceCardId: source.cardId,
    target: target.name,
    targetCardId: target.cardId,
    amount,
    combat: opts.combat,
  });
}

/**
 * Deal damage from `source` to a player. Tracks commander combat damage (brief §5.7). Returns the
 * damage actually dealt — 0 when it was prevented — for "deals damage to a player" consequences.
 */
export function* dealDamageToPlayer(
  ctx: GameContext,
  source: EffectSource,
  target: EnginePlayerState,
  amount: number,
  opts: {
    combat: boolean;
    sourceIsCommander: boolean;
    sourceHasLifelink: boolean;
    sourceHasInfect?: boolean;
    /** Total toxic value of a combat-damage source (CR 702.164c). */
    sourceToxic?: number;
    /** Internal simultaneous player-damage batch: modifiers were planned before any life changed. */
    preparedAmount?: true;
    deferredObservations?: (() => GameGen<void>)[];
    /** Combat only, for damage redirected to a creature: see `dealDamageToCreature`. */
    dealtTotals?: Map<EnginePermanent, number>;
    /** Combat only: told how much redirected damage was dealt, for the source's own totals. */
    onRedirected?: (dealt: number) => void;
  },
): GameGen<number> {
  if (amount <= 0) return 0;
  // Replacement and prevention effects (CR 616.1): the combat shield, the damage doublers and
  // halvers, ordered by the damaged player when the order matters.
  if (opts.preparedAmount !== true) {
    const adjusted = yield* applyDamageModifiers(ctx, {
      source,
      recipient: { kind: 'player', player: target },
      amount,
      combat: opts.combat,
      // Read only if the damage is redirected to a permanent with protection.
      sourceTraits: effectSourceTraits(ctx, source),
    });
    amount = adjusted.amount;
    if (adjusted.redirectedTo !== undefined) {
      const dealt = yield* dealRedirectedDamage(ctx, source, adjusted.redirectedTo, amount, {
        combat: opts.combat,
        sourceHasLifelink: opts.sourceHasLifelink,
        ...(opts.dealtTotals === undefined ? {} : { dealtTotals: opts.dealtTotals }),
      });
      opts.onRedirected?.(dealt);
      return 0;
    }
  }
  if (amount <= 0) return 0;
  if (opts.sourceHasInfect === true) {
    target.poisonCounters += amount;
    notePutsCounters(ctx, source.controllerId as PlayerId, target.id, amount);
    emit(
      ctx,
      'counters',
      {
        source: source.name,
        target: target.id,
        counter: 'poison',
        added: amount,
        total: target.poisonCounters,
      },
      source.controllerId,
    );
  } else {
    const before = target.life;
    // The life the damage makes the player lose (CR 120.3a) can be multiplied; the damage isn't.
    const lost = amount * lossFactor(ctx, target.id, 'loseLife');
    // Angel's Grace: damage that would reduce the total below 1 reduces it to 1 instead. A total
    // already below 1 is left alone; the replacement never raises it.
    target.life = playerLifeLocked(ctx, target.id)
      ? before
      : ctx.state.lifeFloorPlayers[target.id] === true || hasDamageLifeFloor(ctx, target.id)
        ? Math.min(before, Math.max(1, before - lost))
        : before - lost;
    // CR 120.3: damage dealt to a player causes that player to lose that much life. Cards that
    // ask who "lost life this turn" (Gev, Scaled Scorch) must see damage, not just `loseLife`.
    // The infect branch above is deliberately excluded: it gives poison counters instead.
    noteLifeLost(ctx, target.id, before - target.life);
  }
  // Toxic (CR 702.164c): combat damage dealt to a player by a source with toxic also gives that
  // player poison counters equal to its total toxic value, in addition to the damage's results.
  if (opts.combat && (opts.sourceToxic ?? 0) > 0) {
    const toxic = opts.sourceToxic as number;
    target.poisonCounters += toxic;
    notePutsCounters(ctx, source.controllerId as PlayerId, target.id, toxic);
    emit(
      ctx,
      'counters',
      {
        source: source.name,
        target: target.id,
        counter: 'poison',
        added: toxic,
        total: target.poisonCounters,
      },
      source.controllerId,
    );
  }
  noteDamageBySource(ctx, source, amount, { playerId: target.id });
  ctx.state.damageDealtToPlayersThisTurn[target.id] =
    (ctx.state.damageDealtToPlayersThisTurn[target.id] ?? 0) + amount;
  // "…whose controller was dealt combat damage by this creature this turn" (Steel Hellkite) —
  // by SOURCE, unlike the total above, and combat damage only.
  if (opts.combat) {
    const bySource = ctx.state.combatDamagePlayersBySource[source.cardId] ?? [];
    if (!bySource.includes(target.id)) {
      ctx.state.combatDamagePlayersBySource[source.cardId] = [...bySource, target.id];
    }
  }
  if (source.id !== undefined) {
    const byObject = ((ctx.state.turnHistory ??= {}).damagedPlayers ??= {});
    if (byObject[source.id]?.includes(target.id) !== true)
      byObject[source.id] = [...(byObject[source.id] ?? []), target.id];
  }
  if (opts.combat) {
    const taken = ((ctx.state.turnHistory ??= {}).combatDamageToPlayers ??= {});
    taken[target.id] = (taken[target.id] ?? 0) + amount;
    // Read once for all the records below: each read walks the whole board, and 896 attacking
    // Squirrels took half a minute to deal their damage (random deck 8012).
    const dealer = ctx.state.battlefield.find((permanent) => permanent.id === source.id);
    const facts = dealer === undefined ? undefined : computeCharacteristics(ctx, dealer);
    if (facts?.types.includes('Creature') && facts.supertypes.includes('Legendary'))
      ((ctx.state.turnHistory ??= {}).combatDamagedByLegendaryCreature ??= {})[target.id] = true;
    recordDamageDealer(ctx, dealer, { combatPlayerId: target.id });
    // Freerunning (CR 702.173a) and prowl (CR 702.76a) read the source as it dealt the damage.
    if (facts !== undefined) {
      const types = facts.subtypes.filter((subtype) => CREATURE_TYPES.includes(subtype));
      const seen = ((ctx.state.turnHistory ??= {}).combatDamageCreatureTypes ??= {});
      seen[source.controllerId] = [
        ...new Set([...(seen[source.controllerId] ?? []), ...types]),
      ].sort();
    }
    if (
      opts.sourceIsCommander ||
      (facts?.types.includes('Creature') && facts.subtypes.includes('Assassin'))
    )
      ((ctx.state.turnHistory ??= {}).assassinOrCommanderDamagedPlayer ??= {})[
        source.controllerId
      ] = true;
  }
  // 21+ combat damage from the same commander eliminates — COMBAT damage only (§5.7).
  if (opts.combat && opts.sourceIsCommander) {
    target.commanderDamageTaken[source.cardId] =
      (target.commanderDamageTaken[source.cardId] ?? 0) + amount;
  }
  const observe = function* (): GameGen<void> {
    if (opts.sourceHasLifelink) yield* gainLifeFromLifelink(ctx, source, amount);
    emit(ctx, 'damage', {
      source: source.name,
      sourceCardId: source.cardId,
      controller: source.controllerId,
      target: target.id,
      amount,
      combat: opts.combat,
      commanderDamage: opts.combat && opts.sourceIsCommander,
    });
    // "Whenever a source ... deals damage to you" watches damage actually dealt, once per source's
    // damage event, infect included (CR 702.90b).
    const damagingPermanent = ctx.state.battlefield.find((permanent) => permanent.id === source.id);
    queuePlayerTriggersForEvent(
      ctx,
      'playerDealtDamage',
      target.id,
      amount,
      source.controllerId,
      undefined,
      opts.combat,
      damagingPermanent,
    );
    // "Whenever this creature deals damage to an opponent" needs damage actually dealt (after every
    // modifier), so it is queued here, only for a source still on the battlefield.
    // Whose opponent the player is depends on the watching ability's controller (Curiosity on
    // an opponent's creature), so the dispatcher compares the player with each watcher.
    if (damagingPermanent !== undefined) {
      const hit = [
        {
          permanent: damagingPermanent,
          amount,
          playerId: target.id,
          ...(opts.combat ? { combatDamageToPlayer: true as const } : {}),
        },
      ];
      queueTriggersForEvent(ctx, 'dealsDamageToOpponent', hit);
      queueTriggersForEvent(ctx, 'dealsDamageToPlayer', hit);
    }
    if (!opts.combat) noteNoncombatDamageDealt(ctx, source, amount);
  };
  if (opts.deferredObservations === undefined) yield* observe();
  else opts.deferredObservations.push(observe);
  return amount;
}

/**
 * Damage that would have been dealt to a player and is dealt to `target` instead (Pariah, CR
 * 614.9), after every modifier. The source's abilities apply as they would to any damage it deals
 * to that permanent. Returns the damage dealt.
 */
function* dealRedirectedDamage(
  ctx: GameContext,
  source: EffectSource,
  target: EnginePermanent,
  amount: number,
  opts: {
    combat: boolean;
    sourceHasLifelink: boolean;
    dealtTotals?: Map<EnginePermanent, number>;
  },
): GameGen<number> {
  if (amount <= 0) return 0;
  const permanent = ctx.state.battlefield.find(
    (entry) =>
      entry.cardId === source.cardId && (source.id === undefined || entry.id === source.id),
  );
  const sourceHas = (keyword: DamageKeyword): boolean =>
    permanent === undefined
      ? source.lastKnownDamageKeywords?.includes(keyword) === true
      : hasKeyword(ctx, permanent, keyword);
  // A planeswalker loses that much loyalty instead (CR 120.3c).
  const { types } = computeCharacteristics(ctx, target);
  if (types.includes('Planeswalker') && !types.includes('Creature'))
    return yield* dealDamageToLoyaltyOrDefense(ctx, source, target, 'loyalty', amount, {
      combat: opts.combat,
      sourceHasLifelink: opts.sourceHasLifelink,
      sourceTraits: effectSourceTraits(ctx, source),
      preparedAmount: true,
    });
  yield* dealDamageToCreature(ctx, source, target, amount, {
    combat: opts.combat,
    sourceHasDeathtouch: sourceHas('deathtouch'),
    sourceHasLifelink: opts.sourceHasLifelink,
    sourceHasInfect: sourceHas('infect'),
    preparedAmount: true,
    ...(opts.dealtTotals === undefined ? {} : { dealtTotals: opts.dealtTotals }),
  });
  return amount;
}

/** One source deals varying amounts to several players as a single damage event. */
function* dealDamageToPlayersTogether(
  ctx: GameContext,
  source: EffectSource,
  hits: { player: EnginePlayerState; amount: number }[],
): GameGen<void> {
  const plans: { player: EnginePlayerState; amount: number; redirectedTo?: EnginePermanent }[] = [];
  for (const hit of hits) {
    if (hit.amount <= 0 || hit.player.hasLost) continue;
    const adjusted = yield* applyDamageModifiers(ctx, {
      source,
      recipient: { kind: 'player', player: hit.player },
      amount: hit.amount,
      combat: false,
      sourceTraits: effectSourceTraits(ctx, source),
    });
    plans.push({ ...adjusted, player: hit.player });
  }
  const observations: (() => GameGen<void>)[] = [];
  // The source on the battlefield, found as dealDamageToObject finds it: by card, and by object
  // when the source names one.
  const permanent = ctx.state.battlefield.find(
    (entry) =>
      entry.cardId === source.cardId && (source.id === undefined || entry.id === source.id),
  );
  const lifelink =
    permanent === undefined
      ? source.lastKnownDamageKeywords?.includes('lifelink') === true
      : hasKeyword(ctx, permanent, 'lifelink');
  const infect =
    permanent === undefined
      ? source.lastKnownDamageKeywords?.includes('infect') === true
      : hasKeyword(ctx, permanent, 'infect');
  let total = 0;
  for (const plan of plans)
    total +=
      plan.redirectedTo !== undefined
        ? yield* dealRedirectedDamage(ctx, source, plan.redirectedTo, plan.amount, {
            combat: false,
            sourceHasLifelink: false,
          })
        : yield* dealDamageToPlayer(ctx, source, plan.player, plan.amount, {
            combat: false,
            sourceIsCommander: false,
            sourceHasLifelink: false,
            sourceHasInfect: infect,
            preparedAmount: true,
            deferredObservations: observations,
          });
  if (lifelink) yield* gainLifeFromLifelink(ctx, source, total);
  for (const observe of observations) yield* observe();
}

/**
 * Damage to a planeswalker removes that many loyalty counters, and damage to a battle that many
 * defense counters, instead of marking damage (CR 120.3c/h). Runs through the damage modifier
 * pipeline like every damage event, so combat damage can be prevented, doubled or halved here too.
 * Returns the damage actually dealt.
 */
function* dealDamageToLoyaltyOrDefense(
  ctx: GameContext,
  source: EffectSource,
  perm: EnginePermanent,
  counterKind: 'loyalty' | 'defense',
  amount: number,
  opts: {
    combat: boolean;
    sourceHasLifelink: boolean;
    sourceTraits: ProtectionSource;
    /** Redirected damage: every modifier already applied. */
    preparedAmount?: true;
  },
): GameGen<number> {
  if (amount <= 0) return 0;
  if (opts.preparedAmount !== true) {
    const adjusted = yield* applyDamageModifiers(ctx, {
      source,
      recipient: { kind: 'permanent', permanent: perm },
      amount,
      combat: opts.combat,
      sourceTraits: opts.sourceTraits,
    });
    amount = adjusted.amount;
    if (adjusted.redirectedTo !== undefined)
      return yield* dealRedirectedDamage(ctx, source, adjusted.redirectedTo, amount, {
        combat: opts.combat,
        sourceHasLifelink: opts.sourceHasLifelink,
      });
  }
  if (amount <= 0) return 0;
  const have = counterCount(perm.counters, counterKind);
  if (counterKind === 'loyalty' && amount > have)
    ctx.state.excessDamageControllerIds.push(perm.controllerId);
  noteDamageBySource(ctx, source, amount, { permanentId: perm.id });
  // Beyond its loyalty or defense before the damage (CR 120.10).
  if (amount > have && !opts.combat) noteExcessDamageDealt(ctx, amount - have);
  if (!opts.combat) ctx.damagedThisWay?.add(perm.id);
  setCounterCount(perm.counters, counterKind, Math.max(0, have - amount));
  // Lifelink applies to damage dealt to any object or player (CR 702.15b).
  if (opts.sourceHasLifelink) yield* gainLifeFromLifelink(ctx, source, amount);
  if (!opts.combat) noteNoncombatDamageDealt(ctx, source, amount);
  emit(ctx, 'damage', {
    source: source.name,
    sourceCardId: source.cardId,
    target: perm.name,
    targetCardId: perm.cardId,
    amount,
    combat: opts.combat,
  });
  return amount;
}

/** Combat damage from `source` to the planeswalker it is attacking (CR 120.3c, 510.2). */
export function* dealCombatDamageToPlaneswalker(
  ctx: GameContext,
  source: EffectSource,
  perm: EnginePermanent,
  amount: number,
  opts: { sourceHasLifelink: boolean; sourceTraits: ProtectionSource },
): GameGen<number> {
  return yield* dealDamageToLoyaltyOrDefense(ctx, source, perm, 'loyalty', amount, {
    combat: true,
    ...opts,
  });
}

/**
 * Where a creature put onto the battlefield attacking attacks (CR 508.4): its controller chooses
 * one of `defenderIds`, or (when the text allows) a planeswalker one of them controls. Asks only
 * when there is more than one choice.
 */
export function* chooseEnteringAttackTarget(
  ctx: GameContext,
  controller: EnginePlayerState,
  sourceName: string,
  defenderIds: readonly PlayerId[],
  allowPlaneswalkers: boolean,
  attacker = 'the token',
): GameGen<{ defenderId: PlayerId; planeswalkerId: ObjectId | null }> {
  const choices: { defenderId: PlayerId; planeswalker: EnginePermanent | null }[] =
    defenderIds.flatMap((defenderId) => [
      { defenderId, planeswalker: null },
      ...(allowPlaneswalkers
        ? ctx.state.battlefield
            .filter(
              (p) =>
                p.controllerId === defenderId &&
                computeCharacteristics(ctx, p).types.includes('Planeswalker'),
            )
            .map((planeswalker) => ({ defenderId, planeswalker }))
        : []),
    ]);
  let chosen = choices[0] as (typeof choices)[number];
  if (choices.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: controller.id,
      prompt: `${sourceName}: choose who ${attacker} attacks`,
      options: choices.map(({ defenderId, planeswalker }) =>
        planeswalker === null
          ? playerOption(defenderId, defenderId, {
              type: 'choosePlayer',
              description: `Attack ${defenderId}`,
              payload: defenderId,
              verb: 'Attack',
            })
          : cardOption(ctx, planeswalker, {
              viewerId: controller.id,
              type: 'choosePlaneswalker',
              description: `Attack ${planeswalker.name}`,
              payload: planeswalker.id,
              verb: 'Attack',
            }),
      ),
    };
    chosen = optionAt(choices, outcome, 'resolve.chooseEnteringAttackTarget');
  }
  return { defenderId: chosen.defenderId, planeswalkerId: chosen.planeswalker?.id ?? null };
}

/** Deal non-combat damage from `source` to whichever kind of object `id` names. */
export function* dealDamageToObject(
  ctx: GameContext,
  source: EffectSource,
  id: ObjectId,
  amount: number,
): GameGen<void> {
  const sourcePermanent = ctx.state.battlefield.find(
    (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
  );
  // A source that has left deals damage with its last known abilities (CR 113.7a): a Mordant
  // Dragon that had deathtouch as it left still destroys.
  const sourceHas = (kw: DamageKeyword): boolean =>
    sourcePermanent !== undefined
      ? hasKeyword(ctx, sourcePermanent, kw)
      : (source.lastKnownDamageKeywords?.includes(kw) ?? false);
  const sourceHasInfect = sourceHas('infect');
  const sourceHasLifelink = sourceHas('lifelink');
  const sourceHasDeathtouch = sourceHas('deathtouch');
  // Protection (CR 702.16e) prevents damage from a protected-from source, noncombat included.
  const sourceTraits = effectSourceTraits(ctx, source);
  const targetPlayer = ctx.state.players.find((p) => p.id === id);
  if (targetPlayer !== undefined) {
    yield* dealDamageToPlayer(ctx, source, targetPlayer, amount, {
      combat: false,
      sourceIsCommander: false,
      sourceHasLifelink,
      sourceHasInfect,
    });
    return;
  }
  const perm = findPermanent(ctx, id);
  if (perm === undefined) return;
  // CR 120.3c/h: damage to a planeswalker removes that many loyalty counters, and damage to a
  // battle that many defense counters, instead of marking damage — neither has toughness.
  const permTypes = computeCharacteristics(ctx, perm).types;
  const counterKind = permTypes.includes('Planeswalker')
    ? 'loyalty'
    : permTypes.includes('Battle') && !permTypes.includes('Creature')
      ? 'defense'
      : null;
  if (counterKind !== null) {
    yield* dealDamageToLoyaltyOrDefense(ctx, source, perm, counterKind, amount, {
      combat: false,
      sourceHasLifelink,
      sourceTraits,
    });
    return;
  }
  yield* dealDamageToCreature(ctx, source, perm, amount, {
    combat: false,
    sourceHasDeathtouch,
    sourceHasLifelink,
    sourceHasInfect,
    sourceTraits,
  });
}

export function* gainLife(
  ctx: GameContext,
  player: EnginePlayerState,
  amount: number,
): GameGen<void> {
  yield* gainLifeForPlayers(ctx, [{ player, amount }]);
}

/**
 * Simultaneous gains update every life total before any trigger observes the event. Each gain is
 * replaced first by its player's life-gain replacements (Rhox Faithmender, CR 614.1a), so
 * "whenever you gain life" sees the final amount once.
 */
function* gainLifeForPlayers(
  ctx: GameContext,
  grants: readonly { player: EnginePlayerState; amount: number }[],
): GameGen<void> {
  const gains: { player: EnginePlayerState; amount: number }[] = [];
  const losses: { player: EnginePlayerState; amount: number }[] = [];
  for (const { player, amount } of grants) {
    if (amount <= 0 || playerLifeGainLocked(ctx, player.id) || lifeGainProhibited(ctx, player.id))
      continue;
    const replaced = yield* replaceLifeGain(ctx, player, amount);
    if (replaced > 0) gains.push({ player, amount: replaced });
    else if (replaced < 0) losses.push({ player, amount: -replaced });
  }
  for (const { player, amount } of losses) loseLife(ctx, player, amount);
  // A gain is the turn's first when nothing was gained earlier this turn (Vanguard Seraph).
  const first = new Set(
    gains
      .filter(({ player }) => (ctx.state.lifeGainedThisTurn[player.id] ?? 0) === 0)
      .map(({ player }) => player.id),
  );
  for (const { player, amount } of gains) {
    player.life += amount;
    ctx.state.lifeGainedThisTurn[player.id] =
      (ctx.state.lifeGainedThisTurn[player.id] ?? 0) + amount;
  }
  for (const { player, amount } of gains) {
    emit(ctx, 'lifeGain', { player: player.id, amount, life: player.life });
    queuePlayerTriggersForEvent(
      ctx,
      'gainsLife',
      player.id,
      amount,
      undefined,
      first.has(player.id),
    );
  }
}

/**
 * Apply `player`'s life-gain replacements to one gain (CR 616.1): each applies once; when the
 * order changes the result ("plus 1" and "twice that much"), the player chooses which applies
 * first, and the rest are re-checked after each one. A negative result is a loss of that much life
 * (Tainted Remedy), which no life-gain replacement applies to any more.
 */
function* replaceLifeGain(
  ctx: GameContext,
  player: EnginePlayerState,
  amount: number,
): GameGen<number> {
  const replacements: {
    id: string;
    label: string;
    source: EnginePermanent | undefined;
    apply: (n: number) => number;
  }[] = [];
  const perCard = new Map<string, number>();
  for (const entry of gatherRuleStatics(ctx)) {
    if (
      entry.static.kind === 'opponentLifeGainBecomesLoss' &&
      entry.controllerId !== player.id &&
      // With one applied there is no gain left for a second one.
      !replacements.some((replacement) => replacement.apply(1) < 0)
    ) {
      const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
      replacements.push({
        id: `${entry.sourceCardId}:loss`,
        source,
        label: `${source?.name ?? entry.sourceCardId}: lose that much life instead`,
        apply: (gain) => -gain,
      });
      continue;
    }
    if (entry.static.kind !== 'lifeGainReplacement' || entry.controllerId !== player.id) continue;
    const n = perCard.get(entry.sourceCardId) ?? 0;
    perCard.set(entry.sourceCardId, n + 1);
    const factor = entry.static.factor ?? 1;
    const plus = entry.static.plus ?? 0;
    const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
    const name = source?.name ?? entry.sourceCardId;
    replacements.push({
      id: `${entry.sourceCardId}:${n}`,
      source,
      label:
        plus > 0
          ? `${name}: gain that much life plus ${plus}`
          : `${name}: gain ${factor === 2 ? 'twice' : `${factor} times`} that much life`,
      apply: (gain) => gain * factor + plus,
    });
  }
  let pending = replacements;
  while (pending.length > 0 && amount > 0) {
    let next = pending[0]!;
    if (pending.length > 1) {
      const finals = new Set(
        pending.map((first) =>
          [first, ...pending.filter((other) => other !== first)].reduce(
            (gain, replacement) => (gain < 0 ? gain : replacement.apply(gain)),
            amount,
          ),
        ),
      );
      if (finals.size > 1) {
        const outcome = yield {
          decisionType: 'general',
          player: player.id,
          prompt: `Choose which effect applies first to gaining ${amount} life`,
          // The viewer shows each option under its source card, so the buttons can be told apart.
          options: pending.map((replacement) =>
            replacement.source !== undefined
              ? cardOption(ctx, replacement.source, {
                  type: 'lifeGainReplacement',
                  description: replacement.label,
                  verb: 'Apply first',
                })
              : plainOption({
                  type: 'lifeGainReplacement',
                  description: replacement.label,
                  verb: replacement.label,
                }),
          ),
        };
        next = optionAt(pending, outcome, 'resolve.replaceLifeGain');
      }
    }
    amount = next.apply(amount);
    pending = pending.filter((replacement) => replacement !== next);
  }
  return amount;
}

export function loseLife(ctx: GameContext, player: EnginePlayerState, amount: number): void {
  if (amount <= 0 || playerLifeLocked(ctx, player.id)) return;
  amount *= lossFactor(ctx, player.id, 'loseLife');
  // Angel's Grace's floor is for damage only (applyDamageToPlayer); life loss goes below 1.
  player.life -= amount;
  noteLifeLost(ctx, player.id, amount);
  emit(ctx, 'lifeLoss', { player: player.id, amount, life: player.life });
}

/**
 * Record one life-loss event (CR 119.3) and queue "whenever you lose life" triggers. The
 * first-loss flag is read before this loss is recorded, so it names the turn's first loss.
 */
function noteLifeLost(ctx: GameContext, playerId: PlayerId, amount: number): void {
  if (amount <= 0) return;
  const first = (ctx.state.lifeLostThisTurn[playerId] ?? 0) === 0;
  ctx.state.lifeLostThisTurn[playerId] = (ctx.state.lifeLostThisTurn[playerId] ?? 0) + amount;
  queuePlayerTriggersForEvent(ctx, 'losesLife', playerId, amount, undefined, first);
}

/** CR 119.4 / 119.4b: positive life payments need enough life; zero is always payable. */
export function payLife(ctx: GameContext, player: EnginePlayerState, amount: number): void {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new Error('life cost became unpayable');
  }
  if (amount === 0) return;
  if (amount > player.life || playerLifeLocked(ctx, player.id))
    throw new Error('life cost became unpayable');
  if (ctx.costLifePaid !== undefined) ctx.costLifePaid.amount += amount;
  // Paying life is losing it (CR 119.4), so the loss can be multiplied; the amount paid isn't.
  queuePlayerTriggersForEvent(ctx, 'paysLife', player.id, amount);
  amount *= lossFactor(ctx, player.id, 'loseLife');
  player.life -= amount;
  noteLifeLost(ctx, player.id, amount);
  emit(ctx, 'lifeLoss', { player: player.id, amount, life: player.life });
}

/**
 * Draw cards. Drawing from an empty library sets the loss flag checked at the next SBA
 * check, not an immediate loss (brief §5.6). A generator: a drawn commander (one shuffled
 * into the library) triggers the CR 903.9b hand-replacement choice inside `moveObject`.
 *
 * Returns the number of cards ACTUALLY drawn: one per card whose move to hand led to the
 * `draw` event. A draw instruction that did not move a card to hand — the empty-library
 * flag, or the empty-library replacement putting a graveyard creature back — is not a
 * draw, so callers such as "draw for each opponent who drew a card this way" must not
 * count it (CR 608.2h reads what actually happened).
 */
function drawSourceLabel(ctx: GameContext): { source?: string } {
  if (ctx.resolvingSource !== undefined) return { source: ctx.resolvingSource };
  if (ctx.state.step === 'draw') return { source: 'draw step' };
  return {};
}

export function* drawCards(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
  /** Draw replacements that already modified this event; none applies to it twice (CR 614.5). */
  applied: ReadonlySet<string> = ctx.drawReplacementsApplied ?? new Set(),
): GameGen<number> {
  let drawnCount = 0;
  // A draw that can't happen can't be replaced either (CR 614.17b): no dredge, no Notion Thief.
  if (drawsLeftThisTurn(ctx, player.id) === 0) return 0;
  if (count >= 2) {
    const whole = yield* chooseDrawReplacement(ctx, player, count, applied);
    if (whole !== null) return yield* applyDrawReplacement(ctx, player, whole, applied);
  }
  for (let i = 0; i < count; i++) {
    if (drawsLeftThisTurn(ctx, player.id) === 0) break;
    // Dredge (CR 702.52a): a dredge card in the drawer's graveyard may replace this draw. It is
    // not a draw, so nothing below (the draw event, the counts, "whenever you draw") happens.
    // The drawing player picks among everything that would replace the draw (CR 616.1), so dredge is
    // offered before an effect that would double the draw or take it away (Notion Thief).
    const stepFirst = isFirstDrawOfDrawStep(ctx, player);
    if (yield* replaceDrawWithDredge(ctx, player)) {
      noteDrawEvent(player, stepFirst);
      continue;
    }
    const replacement = yield* chooseDrawReplacement(ctx, player, 1, applied);
    if (replacement !== null) {
      const before = player.drawEventsThisTurn?.all ?? 0;
      drawnCount += yield* applyDrawReplacement(ctx, player, replacement, applied);
      // The draw that replaced it, if any, already counted as this event.
      if ((player.drawEventsThisTurn?.all ?? 0) === before) noteDrawEvent(player, stepFirst);
      continue;
    }
    noteDrawEvent(player, stepFirst);
    const top = player.library[0];
    if (top === undefined) {
      player.attemptedDrawFromEmptyLibrary = true;
      emit(ctx, 'drawFromEmptyLibrary', { player: player.id });
      debug(ctx, 'engine', `${player.id} attempted to draw from an empty library`);
      continue;
    }
    const drawn = yield* moveObject(ctx, top, { zone: 'hand' });
    if (drawn?.zone !== 'hand') continue;
    (drawn as EngineCardObject).drawnOnTurn = ctx.state.turnNumber;
    // The count is banked exactly when this successful emitted draw exists: the card moved
    // to hand and the `draw` event below is about to record it.
    drawnCount += 1;
    emit(
      ctx,
      'draw',
      {
        player: player.id,
        cardId: top.cardId,
        name: top.name,
        isLand: getDefByOracleId(ctx, top.oracleId, top.name).types.includes('Land'),
        // Where the draw came from, for the log: what is resolving, else the draw step itself.
        // Nothing rules-relevant reads it.
        ...drawSourceLabel(ctx),
      },
      player.id,
    );
    player.cardsDrawnThisTurn += 1;
    player.cardsDrawnThisDrawStep += 1;
    queuePlayerTriggersForEvent(ctx, 'drawsCard', player.id);
    // Opening-hand draws (turn 0) happen before any turn, so none is a turn's first draw.
    if (player.cardsDrawnThisTurn === 1 && ctx.state.turnNumber > 0) {
      yield* offerMiracleReveal(ctx, player, drawn);
      const copiers = gatherRuleStatics(ctx).flatMap((entry) =>
        entry.static.kind === 'copyFirstDrawEachTurn' && entry.controllerId === player.id
          ? ctx.state.battlefield.filter((perm) => perm.cardId === entry.sourceCardId)
          : [],
      );
      if (copiers.length > 0) yield* offerFirstDrawReveal(ctx, player, drawn, copiers);
    }
  }
  return drawnCount;
}

/** Is the next card `player` draws the first one of their own draw step? */
function isFirstDrawOfDrawStep(ctx: GameContext, player: EnginePlayerState): boolean {
  return (
    ctx.state.step === 'draw' &&
    ctx.state.currentTurnPlayer === player.id &&
    player.cardsDrawnThisDrawStep === 0
  );
}

/** Count one draw that happened or was replaced (`drawEventsThisTurn`). */
function noteDrawEvent(player: EnginePlayerState, stepFirst: boolean): void {
  const seen = player.drawEventsThisTurn ?? { all: 0, afterDrawStepFirst: 0 };
  player.drawEventsThisTurn = {
    all: seen.all + 1,
    afterDrawStepFirst: seen.afterDrawStepFirst + (stepFirst ? 0 : 1),
  };
}

interface DrawReplacement {
  /** The static's own permanent and kind, stable while one draw event is being replaced. */
  id: string;
  permanent: Pick<EnginePermanent, 'id' | 'cardId' | 'name' | 'oracleId'>;
  controllerId: PlayerId;
  /** "The next time you would draw a card this turn" (Words of Waste): what happens instead. */
  once?: Effect[];
  /** Absent for Out of the Tombs, which returns a creature card instead of drawing. */
  rule?: Extract<RuleStatic, { kind: 'drawReplacement' }>;
}

/** The replacements that apply to `player` drawing `count` cards (one instruction) or one card. */
function drawReplacementsFor(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
  applied: ReadonlySet<string>,
): DrawReplacement[] {
  // "The first one they draw in each of their draw steps" is not replaced.
  const firstInDrawStep = isFirstDrawOfDrawStep(ctx, player);
  const replacements = gatherRuleStatics(ctx).flatMap((entry): DrawReplacement[] => {
    const rule = entry.static;
    if (rule.kind !== 'drawReplacement') return [];
    if (rule.who !== 'any' && (rule.who === 'you') !== (entry.controllerId === player.id))
      return [];
    if (
      count >= 2 ? rule.minimum === undefined || count < rule.minimum : rule.minimum !== undefined
    )
      return [];
    if (rule.exceptFirstInDrawStep === true && firstInDrawStep) return [];
    if (
      rule.duringYourDrawStep === true &&
      !(ctx.state.step === 'draw' && ctx.state.currentTurnPlayer === entry.controllerId)
    )
      return [];
    if (rule.firstEachTurn === true) {
      const seen = player.drawEventsThisTurn;
      const earlier =
        (rule.exceptFirstInDrawStep === true ? seen?.afterDrawStepFirst : seen?.all) ?? 0;
      if (earlier > 0) return [];
    }
    if (rule.emptyLibraryWins === true && player.library.length > 0) return [];
    const permanent = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
    if (permanent === undefined) return [];
    const id = `${permanent.id}|${JSON.stringify(rule)}`;
    return applied.has(id) ? [] : [{ id, permanent, controllerId: entry.controllerId, rule }];
  });
  // "If you would draw a card while your library has no cards in it" (Out of the Tombs).
  if (count === 1 && player.library.length === 0)
    for (const permanent of ctx.state.battlefield)
      if (
        permanent.controllerId === player.id &&
        ctx.defs.get(permanent.oracleId)?.emptyLibraryCreatureReplacement === true &&
        !applied.has(permanent.id)
      )
        replacements.push({ id: permanent.id, permanent, controllerId: player.id });
  if (count === 1) {
    // Activating one twice makes two equal replacements: only the first is worth offering.
    const offered = new Set<string>();
    for (const next of player.nextDrawsReplaced ?? []) {
      if (applied.has(next.id) || offered.has(next.source.id)) continue;
      offered.add(next.source.id);
      replacements.push({
        id: next.id,
        permanent: next.source,
        controllerId: player.id,
        once: next.instead,
      });
    }
  }
  return replacements;
}

/**
 * The replacement `player` applies to drawing `count` cards or a single card, or null with none.
 * When several apply, the drawing player picks the order (CR 616.1).
 */
function* chooseDrawReplacement(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
  applied: ReadonlySet<string>,
): GameGen<DrawReplacement | null> {
  const options = drawReplacementsFor(ctx, player, count, applied);
  // "You may instead" (Abundance): with nothing else to apply, the draw can stay as it is.
  const mayDecline = options.every(({ rule }) => rule?.optional === true);
  if (options.length === 0 || (options.length === 1 && !mayDecline)) return options[0] ?? null;
  const only = options.length === 1 ? options[0] : undefined;
  const outcome = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt:
      only === undefined
        ? 'You would draw a card: choose the replacement to apply first'
        : `You would draw a card: apply ${only.permanent.name} instead?`,
    options: [
      ...options.map(({ permanent }) =>
        plainOption({
          type: 'drawReplacement',
          description: `Apply ${permanent.name}`,
          // Several are picked on the board; a single one is a plain yes beside "Draw the card".
          ...(only === undefined
            ? { payload: permanent.id, verb: 'Apply' }
            : { verb: `Apply ${permanent.name}`, role: 'affirm' as const }),
        }),
      ),
      ...(mayDecline
        ? [
            plainOption({
              type: 'decline',
              description: 'Draw the card',
              verb: 'Draw the card',
              role: 'decline',
            }),
          ]
        : []),
    ],
  };
  if (outcome.index === options.length && mayDecline) return null;
  return optionAt(options, outcome, 'resolve.chooseDrawReplacement');
}

/** Choose what a protection effect protects from: a color, or whatever else it offers. */
function* chooseProtection(
  playerId: PlayerId,
  prompt: string,
  qualities: readonly ProtectionQuality[],
): GameGen<ProtectionQuality> {
  const outcome = yield {
    decisionType: 'general' as const,
    player: playerId,
    prompt,
    options: qualities.map((quality) => ({
      type: 'chooseColor',
      description: `Protection from ${quality}`,
      payload: quality,
      interaction: { kind: 'choice' as const },
    })),
  };
  const chosen = qualities[outcome.index];
  if (chosen === undefined) throw new Error('engine bug: invalid protection choice');
  return chosen;
}

/** "Choose a color" as an effect resolves (CR 105.4). */
function* chooseColor(ctx: GameContext, playerId: PlayerId, source: EffectSource): GameGen<Color> {
  const outcome = yield {
    decisionType: 'general' as const,
    player: playerId,
    prompt: `${source.name}: choose a color.`,
    options: COLOR_NAMES.map(([color, name]) => ({
      type: 'chooseColor',
      description: name,
      payload: color,
      interaction: { kind: 'choice' as const },
    })),
  };
  const [color, name] = optionAt(COLOR_NAMES, outcome, 'resolve.chooseColor');
  emit(ctx, 'chooseColor', { source: source.name, color: name }, playerId);
  return color;
}

/** Those permanents gain protection from `from` until end of turn (CR 702.16, 611.2c). */
function grantProtection(
  ctx: GameContext,
  source: EffectSource,
  affected: EnginePermanent[],
  from: readonly ProtectionQuality[],
): void {
  if (affected.length === 0) return;
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: source.cardId,
    description: describeMassEffect(affected, `gain protection from ${from.join(' and ')}`),
    targetCardIds: affected.map((perm) => perm.cardId),
    kind: 'grantProtection',
    protectionFrom: [...from],
    timestamp: ctx.state.nextTimestamp++,
  });
}

/** Take a time counter off a suspended card; losing the last one lets its owner play it. */
export function removeSuspendCounter(ctx: GameContext, card: EngineCardObject): void {
  const ownerId = card.ownerId;
  card.timeCounters = (card.timeCounters ?? 0) - 1;
  emit(
    ctx,
    'suspendTimeCounterRemoved',
    { player: ownerId, name: card.name, counters: card.timeCounters },
    ownerId,
  );
  if (card.timeCounters > 0) return;
  // "When the last time counter is removed from this card" triggers now and goes on the stack the
  // next time a player would receive priority (CR 603.3).
  ctx.state.pendingTriggers.push({
    controllerId: ownerId,
    sourceCardId: card.cardId,
    sourceOracleId: card.oracleId,
    sourceName: card.name,
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'suspendPlay' }],
      description: 'Suspend — play it without paying its mana cost',
    },
    scope: { triggerObjectId: card.id },
  });
}

/** Out of the Tombs: "instead return a creature card … If you can't, you lose the game." */
function* returnCreatureInsteadOfDrawing(
  ctx: GameContext,
  player: EnginePlayerState,
  permanent: DrawReplacement['permanent'],
): GameGen<void> {
  const creatures = player.graveyard.filter((card) =>
    getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Creature'),
  );
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${permanent.name}: return a creature from your graveyard instead of drawing`,
    cards: creatures,
    type: 'returnToBattlefield',
    verb: 'Return',
  });
  // "If you can't, you lose the game": a creature card must be returned when there is one.
  if (chosen === null) {
    if (!playerCantLose(ctx, player.id) && !(yield* replaceGameLoss(ctx, player)))
      player.hasLost = true;
  } else yield* moveObject(ctx, chosen, { zone: 'battlefield', controllerId: player.id });
}

/** Carry out a replaced draw; returns how many cards `player` drew. */
function* applyDrawReplacement(
  ctx: GameContext,
  player: EnginePlayerState,
  replacement: DrawReplacement,
  applied: ReadonlySet<string>,
): GameGen<number> {
  const { rule, permanent, once } = replacement;
  const next = new Set([...applied, replacement.id]);
  // The drawing player follows instructions in place of the draw, as if they were theirs.
  const follow = (effects: Effect[]) =>
    executeAbility(
      { ...ctx, drawReplacementsApplied: next },
      {
        id: permanent.id,
        cardId: permanent.cardId,
        name: permanent.name,
        oracleId: permanent.oracleId,
        controllerId: player.id,
      },
      { kind: 'activated', targets: [], effects },
      [],
    );
  if (once !== undefined) {
    debug(ctx, 'effect', `${permanent.name} replaces ${player.id}'s draw`);
    player.nextDrawsReplaced = (player.nextDrawsReplaced ?? []).filter(
      (entry) => entry.id !== replacement.id,
    );
    const drawnBefore = player.cardsDrawnThisTurn;
    yield* follow(once);
    return player.cardsDrawnThisTurn - drawnBefore;
  }
  if (rule === undefined) {
    // Out of the Tombs: the card returned to the battlefield is not a draw, so nothing was drawn.
    yield* returnCreatureInsteadOfDrawing(ctx, player, permanent);
    return 0;
  }
  if (rule.emptyLibraryWins === true) {
    // The draw is replaced even when the player can't win, so an empty library costs nothing.
    winTheGame(ctx, player, { ...permanent, controllerId: replacement.controllerId });
    return 0;
  }
  debug(ctx, 'effect', `${permanent.name} replaces ${player.id}'s draw`);
  // Read off the player's own tally: a draw can be sent back to them by another replacement (two
  // opponents who each have Notion Thief).
  const before = player.cardsDrawnThisTurn;
  if (rule.instead !== undefined) {
    // "Look at the top two cards … Then draw a card".
    yield* follow(rule.instead);
    return player.cardsDrawnThisTurn - before;
  }
  // Players who draw together do so in turn order from the active player (CR 121.2b).
  for (const drawer of playersInApnapOrder(ctx)) {
    if (drawer.hasLost) continue;
    if (drawer.id === player.id && rule.drawerDraws > 0)
      yield* drawCards(ctx, drawer, rule.drawerDraws, next);
    else if (drawer.id === replacement.controllerId && rule.controllerDraws > 0)
      yield* drawCards(ctx, drawer, rule.controllerDraws, next);
  }
  return player.cardsDrawnThisTurn - before;
}

/**
 * Miracle (CR 702.94a): "You may reveal this card from your hand as you draw it if it's the first
 * card you've drawn this turn. When you reveal this card this way, you may cast it by paying
 * [cost] rather than its mana cost." Revealing is the draw's own choice; the cast waits for the
 * trigger (`miracleCast`).
 */
function* offerMiracleReveal(
  ctx: GameContext,
  player: EnginePlayerState,
  drawn: EngineCardObject,
): GameGen<void> {
  if (!player.hand.includes(drawn)) return;
  const cost = yield* chooseKeywordCost(drawn, player.id, 'miracle', miracleCostsOf(ctx, drawn));
  if (cost === undefined) return;
  const outcome = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${drawn.name}: reveal it for its miracle?`,
    options: [
      {
        type: 'revealMiracle',
        description: `Reveal ${drawn.name} (miracle ${manaCostTextOf(cost)})`,
      },
      { type: 'decline', description: `Don't reveal ${drawn.name}` },
    ],
  };
  if (outcome.index !== 0) return;
  emit(ctx, 'miracleRevealed', { player: player.id, name: drawn.name }, player.id);
  ctx.state.pendingTriggers.push({
    controllerId: player.id,
    sourceCardId: drawn.cardId,
    sourceOracleId: drawn.oracleId,
    sourceName: drawn.name,
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'miracleCast', cost }],
      description: `Miracle ${manaCostTextOf(cost)} — cast it for its miracle cost`,
    },
    scope: { triggerObjectId: drawn.id },
  });
}

/**
 * Dredge N (CR 702.52a): "As long as you have at least N cards in your library, if you would draw
 * a card, you may instead mill N cards and return this card from your graveyard to your hand." A
 * player with fewer than N cards in library can't use it (CR 702.52b). Each eligible card is one
 * replacement effect, so the drawing player picks at most one of them, or draws (CR 616.1).
 * Returns true when the draw was replaced.
 */
function* replaceDrawWithDredge(ctx: GameContext, player: EnginePlayerState): GameGen<boolean> {
  // A plain lookup: a card with no definition (a test stub) has no dredge either.
  const dredgeOf = (card: EngineCardObject): number | undefined =>
    ctx.defs.get(card.oracleId)?.dredge;
  const eligible = player.graveyard.filter((card) => {
    const n = dredgeOf(card);
    return n !== undefined && player.library.length >= n;
  });
  if (eligible.length === 0) return false;
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: 'You would draw a card: dredge instead?',
    cards: eligible,
    type: 'dredge',
    verb: 'Dredge',
    describe: (card) =>
      `Dredge ${dredgeOf(card)}: mill ${dredgeOf(card)}, return ${card.name} to your hand`,
    decline: { type: 'drawInstead', description: 'Draw a card', verb: 'Draw' },
  });
  if (chosen === null) return false;
  const n = dredgeOf(chosen) ?? 0;
  emit(ctx, 'dredge', { player: player.id, name: chosen.name, count: n }, player.id);
  yield* millCards(ctx, player, n);
  // The dredge card returns even if the mill moved other cards (it stayed in the graveyard).
  if (player.graveyard.includes(chosen)) yield* moveObject(ctx, chosen, { zone: 'hand' });
  return true;
}

/** Discard N cards, one controller choice at a time (CR 701.8a). */
export function* discardCards(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
  excludeCardId?: string,
  canDiscard?: (card: EngineCardObject, ordinal: number) => boolean,
  cause: 'effect' | 'cost' = 'effect',
  /** Only these cards may be chosen ("discard a creature card"); the choice is still asked. */
  eligible?: (card: EngineCardObject) => boolean,
): GameGen<{ card: EngineCardObject; characteristicsKnown: boolean }[]> {
  const discarded: { card: EngineCardObject; characteristicsKnown: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const cards = player.hand.filter(
      (card) =>
        card.cardId !== excludeCardId &&
        (canDiscard?.(card, i) ?? true) &&
        (eligible?.(card) ?? true),
    );
    if (cards.length === 0) {
      if (canDiscard !== undefined || eligible !== undefined)
        throw new Error('prepared discard cost became unpayable');
      break;
    }
    const chosen =
      canDiscard === undefined
        ? yield* chooseCard(ctx, {
            player: player.id,
            prompt: `Discard a card${pickOf(i, count)}.`,
            cards,
            type: 'discard',
            verb: 'Discard',
          })
        : (cards[0] ?? null);
    if (chosen === null) throw new Error('engine bug: discard choice was not in hand');
    const card = chosen as EngineCardObject;
    const characteristicsKnown = yield* discardCard(ctx, card, player.id, cause);
    discarded.push({ card, characteristicsKnown });
  }
  return discarded;
}

/** Put a chosen set of hand cards on top of the library (CR 701.7). */
export function* putFromHandOnLibraryTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
  anyOrder: boolean,
): GameGen<void> {
  const selected: EngineCardObject[] = [];
  const limit = Math.min(Math.max(0, count), player.hand.length);
  for (let i = 0; i < limit; i++) {
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `Put a card from your hand on top${pickOf(i, limit)}.`,
      cards: player.hand,
      type: 'putFromHand',
      verb: 'Put on top',
    });
    if (chosen === null) break;
    const moved = yield* moveObject(ctx, chosen as EngineCardObject, {
      zone: 'library',
      libraryPosition: 'bottom',
    });
    if (moved !== null) selected.push(moved as EngineCardObject);
  }
  if (selected.length === 0) return;
  for (const card of selected) removeFromCurrentZone(ctx, card);
  const ordered = anyOrder
    ? yield* orderForLibrary(ctx, source, player, selected, 'top')
    : selected;
  player.library.unshift(...ordered);
}

/**
 * Valakut Awakening: choose any number of cards in hand, put them on the bottom of the library in
 * an order of the player's choosing (CR 401.4), then draw that many plus `extra`. The choice is
 * made one card at a time with a "done" option, so every subset — including none — is reachable.
 */
function* putAnyFromHandOnBottomThenDraw(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  extra: number,
  max = Infinity,
): GameGen<void> {
  const selected: EngineCardObject[] = [];
  while (selected.length < max) {
    const remaining = player.hand.filter((card) => !selected.includes(card));
    if (remaining.length === 0) break;
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: put a card from your hand on the bottom of your library (${selected.length} chosen).`,
      cards: remaining,
      type: 'putFromHand',
      verb: 'Put on bottom',
      decline: {
        type: 'decline',
        description: selected.length === 0 ? 'Put no cards on the bottom' : 'Done choosing cards',
        verb: selected.length === 0 ? 'Put none' : 'Done',
      },
    });
    if (chosen === null) break;
    selected.push(chosen as EngineCardObject);
  }
  if (selected.length > 0) {
    const ordered = yield* orderForLibrary(ctx, source, player, selected, 'bottom');
    for (const card of ordered) {
      yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'bottom' });
    }
  }
  yield* drawCards(ctx, player, selected.length + extra);
}

/** Discard cards chosen by the game's seeded PRNG (CR 701.8a). */
function* discardAtRandomCards(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
): GameGen<EngineCardObject[]> {
  const given: EngineCardObject[] = [];
  for (let i = 0; i < count; i++) {
    if (player.hand.length === 0) break;
    const card = player.hand[ctx.rng.nextInt(player.hand.length)];
    if (card === undefined) break;
    given.push(card);
    yield* discardCard(ctx, card, player.id);
  }
  return given;
}

/**
 * Ninjutsu and Sneak (CR 702.49c, 702.190b): `permanent`, just put onto the battlefield tapped,
 * attacks what the returned creature attacked. It is never an attacking creature if combat is
 * over, its controller is not the attacking player (CR 506.3b), it is not a creature (CR 506.3a),
 * or that player or planeswalker is gone or no longer a defending one (CR 508.4a).
 */
export function attackWhatTheReturnedCreatureAttacked(
  ctx: GameContext,
  permanent: EnginePermanent,
  attacked: AttackedDefender,
): void {
  const combat = ctx.state.combat;
  const defender = ctx.state.players.find((player) => player.id === attacked.defenderId);
  const walker =
    attacked.planeswalkerId === null
      ? undefined
      : ctx.state.battlefield.find((candidate) => candidate.id === attacked.planeswalkerId);
  const walkerStands =
    attacked.planeswalkerId === null ||
    (walker !== undefined &&
      walker.controllerId === attacked.defenderId &&
      computeCharacteristics(ctx, walker).types.includes('Planeswalker'));
  if (
    combat === null ||
    combat === undefined ||
    permanent.controllerId !== ctx.state.currentTurnPlayer ||
    !computeCharacteristics(ctx, permanent).types.includes('Creature') ||
    defender === undefined ||
    defender.hasLost ||
    !walkerStands
  )
    return;
  // Put onto the battlefield after blockers, it is unblocked (CR 508.4d).
  permanent.attacking = attacked.defenderId;
  permanent.attackingPlaneswalker = attacked.planeswalkerId;
  permanent.statuses.push('attacking');
  queueTriggersForObject(ctx, 'entersAttacking', permanent);
  if (!combat.defendingPlayers.includes(attacked.defenderId))
    combat.defendingPlayers.push(attacked.defenderId);
}

/** Pay "remove a counter": `playerId` picks one of `options`, a counter on one permanent. */
function* removeAnyCounterAsCost(
  ctx: GameContext,
  playerId: PlayerId,
  options: ReturnType<typeof removableCounters>,
  prompt: string,
): GameGen<void> {
  if (options.length === 0) throw new Error('engine bug: counter cost became unpayable');
  const outcome = yield {
    decisionType: 'general',
    player: playerId,
    prompt,
    options: options.map(({ permanent, counter }) => ({
      type: 'removeCounterCost',
      description: `Remove a ${counter} counter from ${permanent.name}`,
      payload: permanent.id,
    })),
  };
  const chosen = options[outcome.index];
  if (chosen === undefined) throw new Error('engine bug: counter cost choice was invalid');
  const { permanent, counter } = chosen;
  const before = counterCount(permanent.counters, counter);
  setCounterCount(permanent.counters, counter, before - 1);
  expireCounterBoundAttackRestrictions(permanent);
  if (counter === 'time') queueVanishingSacrifice(ctx, permanent, before);
  emit(
    ctx,
    'counters',
    {
      target: permanent.name,
      targetCardId: permanent.cardId,
      counter,
      added: -1,
      total: before - 1,
    },
    playerId,
  );
}

/**
 * Pay the non-mana components of a spell's additional casting cost. Mana components are folded
 * into the normal payment plan before this generator is called.
 */
export function paySpellAdditionalCosts(
  ...args: Parameters<typeof paySpellAdditionalCostsNow>
): GameGen<CostPaymentFacts> {
  return payingCosts(args[0], paySpellAdditionalCostsNow(...args));
}

function* paySpellAdditionalCostsNow(
  ctx: GameContext,
  player: EnginePlayerState,
  costs: readonly AbilityCost[],
  sourceCardId: string,
  _sourceInHand: boolean,
  announcedX = 0,
  preparedChoices?: readonly SpellPaymentChoice[],
): GameGen<CostPaymentFacts> {
  let returnedAttacker: AttackedDefender | undefined;
  let sacrificed: SacrificedFacts | undefined;
  let costObject: CostObject | undefined;
  let sacrificedCardId: string | undefined;
  function* pickCost<T extends EngineCardObject | EnginePermanent>(
    spec: ChooseCardSpec<T>,
  ): GameGen<T | null> {
    if (preparedChoices !== undefined) return spec.cards[0] ?? null;
    return yield* chooseCard(ctx, spec);
  }
  const assigned = (objectId: ObjectId, costIndex: number, ordinal = 0): boolean =>
    preparedChoices === undefined ||
    preparedChoices.some(
      (choice) =>
        choice.costIndex === costIndex &&
        choice.ordinal === ordinal &&
        choice.objectId === objectId,
    );
  const orderedCosts = [...costs.entries()];
  // CR 601.2h permits costs in any order. Tap a shared permanent, or take its counter, before
  // sacrificing it.
  const early = (cost: AbilityCost): number =>
    Number(['tapOther', 'removeAnyCounterFromAmong', 'blight'].includes(cost.kind));
  if (preparedChoices !== undefined) orderedCosts.sort((a, b) => early(b[1]) - early(a[1]));
  for (const [costIndex, cost] of orderedCosts) {
    switch (cost.kind) {
      case 'returnUnblockedAttacker': {
        if (ctx.state.currentTurnPlayer !== player.id || ctx.state.step !== 'declareBlockers')
          throw new Error('Sneak requires your declare blockers step');
        const cards = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === player.id &&
            perm.attacking !== null &&
            perm.blockedByOrdered.length === 0 &&
            computeCharacteristics(ctx, perm).types.includes('Creature') &&
            assigned(perm.id, costIndex),
        );
        const chosen = yield* pickCost({
          player: player.id,
          cards,
          type: 'returnSneakCost',
          verb: 'Return to hand',
          prompt: 'Return an unblocked attacker you control to its owner’s hand as the Sneak cost.',
        });
        if (chosen === null || chosen.attacking === null)
          throw new Error('Sneak return cost is not payable');
        returnedAttacker = {
          defenderId: chosen.attacking,
          planeswalkerId: chosen.attackingPlaneswalker,
        };
        yield* moveObject(ctx, chosen, { zone: 'hand' });
        break;
      }
      case 'returnPermanentToHand': {
        // Web-slinging (CR 702.188a). The joint payment has chosen the permanent.
        if (preparedChoices === undefined)
          throw new Error('engine bug: a return cost was paid without assignments');
        const returned = ctx.state.battlefield.find((perm) => assigned(perm.id, costIndex));
        if (returned === undefined) throw new Error('engine bug: return cost became unpayable');
        emit(ctx, 'returnToHand', { target: returned.name });
        yield* moveObject(ctx, returned, { zone: 'hand' });
        break;
      }
      case 'blight': {
        if (cost.count === 0) break;
        const blighted = ctx.state.battlefield.find((perm) => assigned(perm.id, costIndex));
        if (preparedChoices === undefined || blighted === undefined)
          throw new Error('engine bug: a blight cost was paid without assignments');
        yield* addCounterPlacements(
          ctx,
          {
            cardId: sourceCardId,
            name: 'Blight',
            oracleId: blighted.oracleId,
            controllerId: player.id,
          },
          [{ perm: blighted, counter: '-1/-1', count: cost.count, placingPlayerId: player.id }],
          true,
        );
        break;
      }
      case 'payEnergy':
        player.energy -= cost.amount;
        emit(ctx, 'energy', { amount: -cost.amount, total: player.energy }, player.id);
        break;
      case 'opponentGainsLife': {
        const able = opponentsWhoCanGainLife(ctx, player.id);
        const picked =
          able.length <= 1
            ? 0
            : (yield {
                decisionType: 'general',
                player: player.id,
                prompt: `${player.id}: choose an opponent to gain ${cost.amount} life as a spell cost.`,
                options: able.map((opponent) =>
                  playerOption(opponent.id, opponent.id, {
                    type: 'choosePlayer',
                    description: `${opponent.id} gains ${cost.amount} life`,
                    verb: 'Choose',
                  }),
                ),
              }).index;
        const gains = able[picked];
        if (gains === undefined) throw new Error('engine bug: life-gain cost became unpayable');
        yield* gainLife(ctx, gains, cost.amount);
        break;
      }
      case 'revealCardFromHand': {
        const shown = player.hand.find((card) => assigned(card.id, costIndex));
        if (preparedChoices === undefined || shown === undefined)
          throw new Error('engine bug: a reveal cost was paid without assignments');
        revealCard(ctx, player.id, shown);
        break;
      }

      case 'discardCard': {
        // A filtered discard (retrace's land card) must follow the joint payment's assignment.
        if (cost.selector !== undefined && preparedChoices === undefined)
          throw new Error('engine bug: a filtered discard cost was paid without assignments');
        const held = [...player.hand];
        yield* discardCards(
          ctx,
          player,
          cost.count ?? 1,
          sourceCardId,
          preparedChoices === undefined
            ? undefined
            : (card, ordinal) => assigned(card.id, costIndex, ordinal),
          'cost',
        );
        // "If the discarded card wasn't a land card" (Grab the Prize): the one it took.
        const [gone, ...more] = held.filter((card) => !player.hand.includes(card));
        if (gone !== undefined && more.length === 0)
          costObject ??= cardCostObject(gone, cardZoneCandidate(ctx, gone, player.id));
        break;
      }
      case 'exileOtherCardsFromGraveyard': {
        for (let i = 0; i < cost.count; i++) {
          const options = player.graveyard.filter(
            (card) => card.cardId !== sourceCardId && assigned(card.id, costIndex, i),
          );
          if (options.length === 0)
            throw new Error('engine bug: exile-from-graveyard cost became unpayable');
          const chosen = yield* pickCost({
            player: player.id,
            prompt:
              player.id +
              ': choose a card to exile from your graveyard as a spell cost (' +
              (i + 1) +
              ' of ' +
              cost.count +
              ').',
            cards: options,
            type: 'exile',
            verb: 'Exile',
          });
          if (chosen === null)
            throw new Error('engine bug: exile-from-graveyard choice was invalid');
          const card = chosen as EngineCardObject;
          emit(
            ctx,
            'exile',
            { player: player.id, name: card.name, cardId: card.cardId },
            player.id,
          );
          yield* moveObject(ctx, card, { zone: 'exile' });
        }
        break;
      }
      case 'exileCardFromHand': {
        const count = cost.count ?? 1;
        for (let i = 0; i < count; i++) {
          const options = player.hand.filter(
            (card) =>
              card.cardId !== sourceCardId &&
              assigned(card.id, costIndex, i) &&
              selectMatches(cardZoneCandidate(ctx, card, player.id), cost.selector, {
                cardId: sourceCardId,
                controllerId: player.id,
              }),
          );
          if (options.length === 0)
            throw new Error('engine bug: exile-from-hand cost became unpayable');
          const chosen = yield* pickCost({
            player: player.id,
            prompt: player.id + ': choose a card to exile from hand as a spell cost.',
            cards: options,
            type: 'exile',
            verb: 'Exile',
          });
          if (chosen === null) throw new Error('engine bug: exile-from-hand choice was invalid');
          const card = chosen as EngineCardObject;
          emit(
            ctx,
            'exile',
            { player: player.id, name: card.name, cardId: card.cardId },
            player.id,
          );
          yield* moveObject(ctx, card, { zone: 'exile' });
        }
        break;
      }
      case 'payLife':
        payLife(ctx, player, cost.amount);
        break;
      case 'payLifeValue':
        payLife(
          ctx,
          player,
          evaluateValueIn(ctx, cost.amount, {
            controllerId: player.id,
            sourceCardId,
            x: announcedX,
          }),
        );
        break;
      case 'tapOther': {
        const options = ctx.state.battlefield.filter(
          (candidate) =>
            candidate.controllerId === player.id &&
            !candidate.tapped &&
            assigned(candidate.id, costIndex) &&
            matchesSelector(ctx, candidate, cost.selector, {
              cardId: sourceCardId,
              controllerId: player.id,
            }),
        );
        if (options.length === 0)
          throw new Error('engine bug: spell additional tap cost became unpayable');
        const chosen = yield* pickCost({
          player: player.id,
          prompt: player.id + ': choose a permanent to tap as a spell cost.',
          cards: options,
          type: 'tapCost',
          verb: 'Tap',
        });
        if (chosen === null) throw new Error('engine bug: spell additional tap choice was invalid');
        const permanent = chosen as EnginePermanent;
        permanent.tapped = true;
        queueTriggersForObject(ctx, 'becomesTapped', permanent);
        emit(ctx, 'tap', { name: permanent.name, cardId: permanent.cardId }, player.id);
        break;
      }
      case 'sacrificeOther': {
        const count = cost.count ?? 1;
        for (let i = 0; i < count; i++) {
          const options = ctx.state.battlefield.filter(
            (candidate) =>
              candidate.controllerId === player.id &&
              assigned(candidate.id, costIndex, i) &&
              matchesSelector(ctx, candidate, cost.selector, {
                cardId: sourceCardId,
                controllerId: player.id,
              }),
          );
          if (options.length === 0)
            throw new Error('engine bug: spell additional sacrifice cost became unpayable');
          const chosen = yield* pickCost({
            player: player.id,
            prompt:
              player.id +
              ': choose a permanent to sacrifice as a spell cost (' +
              (i + 1) +
              ' of ' +
              count +
              ').',
            cards: options,
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (chosen === null)
            throw new Error('engine bug: spell additional sacrifice choice was invalid');
          const permanent = chosen as EnginePermanent;
          // Its last known power and toughness, for "the sacrificed creature's power" (CR 608.2h).
          // The spell's own cost comes before an added casualty cost, so the first one stands.
          if (count === 1) {
            sacrificed ??= sacrificedFactsOf(ctx, permanent);
            sacrificedCardId ??= permanent.cardId;
          }
          emit(ctx, 'sacrifice', { name: permanent.name, cardId: permanent.cardId }, player.id);
          yield* moveObject(ctx, permanent, { zone: 'graveyard', reason: 'sacrifice' });
        }
        break;
      }
      case 'removeAnyCounterFromAmong': {
        const holder = ctx.state.battlefield.find((candidate) => assigned(candidate.id, costIndex));
        if (holder === undefined)
          throw new Error('engine bug: spell additional counter cost became unpayable');
        yield* removeAnyCounterAsCost(
          ctx,
          player.id,
          removableCounters(ctx, holder, { kind: 'self' }),
          `${player.id}: choose a counter to remove as a spell cost.`,
        );
        break;
      }
      case 'mana':
        break;
      default:
        throw new Error('engine bug: unsupported spell additional cost ' + cost.kind);
    }
  }
  return {
    ...sacrificedFacts(sacrificed),
    ...(sacrificedCardId === undefined ? {} : { sacrificedCardId }),
    ...(costObject === undefined ? {} : { costObject }),
    ...(returnedAttacker === undefined ? {} : { returnedAttacker }),
  };
}
/**
 * Is `target` (an object id or player id) still a legal target (CR 608.2b)?
 *
 * Shares `permanentMatchesKind` with `computeTargetOptions` deliberately: these two encode the
 * same rules at two different moments, and any drift between them means the engine offers a
 * target it will then refuse to act on.
 */
export function isTargetStillLegal(
  ctx: GameContext,
  targetId: ObjectId,
  spec: TargetKind | TargetSpec,
  spellControllerId: PlayerId,
  source?: TargetingSource,
  eventPlayerId?: PlayerId,
  sourceCardId = '',
  chosenTargets?: readonly ObjectId[],
): boolean {
  return targetIsLegal(ctx, spec, targetId, {
    controllerId: spellControllerId,
    sourceCardId,
    phase: 'resolution',
    ...targetingSourceFields(source),
    ...(eventPlayerId === undefined ? {} : { eventPlayerId }),
    ...(chosenTargets === undefined ? {} : { chosenTargets }),
  });
}

/**
 * Can `entry` be countered right now? Two independent sources, both DEBT-style — "still a legal
 * target, but the consequence is prevented":
 *
 * - `Ability.cantBeCountered` is fixed at cast time (Last March of the Ents), baked onto the
 *   `Ability` the spell carries.
 * - `spellProtectedFromCounter` is a STATE-DEPENDENT rule (Rhythm of the Wild's "creature spells
 *   you control can't be countered"), re-checked here rather than at cast time because its
 *   source could have left the battlefield since. Only spells qualify — an activated or
 *   triggered ability is never a "spell" the printed template could mean.
 */
function protectedFromCounter(
  ctx: GameContext,
  entry: EngineStackObject,
  by: EffectSource,
): boolean {
  if (entry.cantBeCountered === true || entry.ability?.cantBeCountered === true) return true;
  if (entry.kind !== 'spell') return false;
  return spellProtectedFromCounter(
    ctx,
    entry.controllerId,
    entry.sourceOracleId,
    spellDefinitionOf(ctx, entry),
    entry.announcedX,
    by.resolvingStackObject?.kind === 'spell'
      ? spellDefinitionOf(ctx, by.resolvingStackObject).colors
      : undefined,
  );
}

const signed = (n: number): string => `${n >= 0 ? '+' : ''}${n}`;

/**
 * "Double the number of each kind of counter you have": every player counter kind, energy and
 * poison as well as the named ones such as experience (CR 122.1, 122.8). Each kind that grows is
 * logged as proliferate logs it.
 */
function doubleEachPlayerCounter(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  actorId: PlayerId,
): void {
  const logCounter = (counter: string, added: number, total: number) =>
    emit(
      ctx,
      'counters',
      { source: source.name, target: player.id, counter, added, total },
      actorId,
    );
  const energy = player.energy;
  if (energy > 0) {
    player.energy = energy * 2;
    notePutsCounters(ctx, actorId, player.id, energy);
    emit(ctx, 'energy', { player: player.id, amount: energy, total: player.energy }, actorId);
  }
  const poison = player.poisonCounters;
  if (poison > 0) {
    player.poisonCounters = poison * 2;
    notePutsCounters(ctx, actorId, player.id, poison);
    logCounter('poison', poison, player.poisonCounters);
  }
  const named = player.counters ?? {};
  for (const [kind, have] of Object.entries(named)) {
    if (have <= 0) continue;
    named[kind] = have * 2;
    notePutsCounters(ctx, actorId, player.id, have);
    logCounter(kind, have, have * 2);
  }
}

/**
 * One requested counter placement in a simultaneous batch (Agitator Ant, CR 608.2d): several
 * placements planned together against the ONE pre-placement board state, applied together, and
 * observed together by one `countersPut` event — not a loop of `addCounters` calls, which would
 * let a later placement's trigger observe an earlier placement's counters.
 */
interface CounterPlacement {
  perm: EnginePermanent;
  counter: string;
  count: number;
  /** Whose "put counters this way" event each placement is (`countersPut` rows' `playerId`). */
  placingPlayerId: PlayerId;
}

/**
 * Place every requested batch of counters as one simultaneous event (CR 608.2d): plan ALL
 * positive requested amounts and their replacements from the PRE-placement state, capture the
 * before-counts and expire counter-bound attack restrictions correctly, then apply every
 * mutation and timestamp BEFORE any `countersPut` trigger observes anything, one counters log
 * per placement, ONE batched `countersPut` event whose rows name each actual placer, and then
 * the existing counter-threshold triggers read against the batch's before/final values.
 *
 * Returns the amounts ACTUALLY placed per selected permanent: zero for a nonpositive request,
 * zero for a placement fully replaced to zero (which still logs its 0, like the single path,
 * but is never a row of the batched event — no counters were put).
 */
export function* addCounterPlacements(
  ctx: GameContext,
  source: EffectSource,
  placements: readonly CounterPlacement[],
  asCost = false,
): GameGen<Map<ObjectId, number>> {
  const planned: {
    placement: CounterPlacement;
    before: number;
    adjustedCount: number;
  }[] = [];
  // Planning reads only pre-placement state: replacements were consulted before any placement
  // in this batch moved anything (they are counters "put ... this way", one batch).
  for (const placement of placements) {
    if (placement.count <= 0) continue;
    expireCounterBoundAttackRestrictions(placement.perm);
    planned.push({
      placement,
      before: counterCount(placement.perm.counters, placement.counter),
      // The affected permanent's controller orders the replacements (CR 616.1).
      adjustedCount: yield* chooseCounterReplacementOrder(
        ctx,
        placement.perm.controllerId,
        placement.perm.name,
        placement.counter,
        placement.count,
        counterReplacementsFor(ctx, placement.perm, placement.counter, asCost),
      ),
    });
  }
  for (const { placement, adjustedCount } of planned) {
    if (adjustedCount <= 0) continue;
    setCounterCount(
      placement.perm.counters,
      placement.counter,
      counterCount(placement.perm.counters, placement.counter) + adjustedCount,
    );
    placement.perm.counterTimestamps ??= {};
    setCounterCount(placement.perm.counterTimestamps, placement.counter, ctx.state.nextTimestamp++);
    noteCounterPut(ctx, placement.perm.id);
  }
  for (const { placement, adjustedCount } of planned) {
    emit(ctx, 'counters', {
      source: source.name,
      target: placement.perm.name,
      targetCardId: placement.perm.cardId,
      counter: placement.counter,
      added: adjustedCount,
      total: counterCount(placement.perm.counters, placement.counter),
    });
  }
  const actual = new Map<ObjectId, number>();
  for (const placement of placements) actual.set(placement.perm.id, 0);
  // One batched event: aggregate "one or more counters are put" triggers read every placement.
  queueTriggersForEvent(
    ctx,
    'countersPut',
    planned
      .filter(({ adjustedCount }) => adjustedCount > 0)
      .map(({ placement, before, adjustedCount }) => {
        actual.set(placement.perm.id, adjustedCount);
        return {
          permanent: placement.perm,
          playerId: placement.placingPlayerId,
          counterKinds: [placement.counter],
          counterCounts: {
            [placement.counter]: {
              before,
              after: counterCount(placement.perm.counters, placement.counter),
            },
          },
        };
      }),
  );
  for (const { placement, before, adjustedCount } of planned) {
    if (adjustedCount <= 0) continue;
    const def = ctx.defs.get(placement.perm.oracleId);
    for (const threshold of def?.counterThresholdTriggers ?? []) {
      const final = counterCount(placement.perm.counters, placement.counter);
      if (
        threshold.counter !== placement.counter ||
        before >= threshold.threshold ||
        final < threshold.threshold
      )
        continue;
      const copies = 1 + additionalTypedTriggerCopies(ctx, placement.perm);
      for (let copy = 0; copy < copies; copy++) {
        ctx.state.pendingTriggers.push({
          controllerId: placement.perm.controllerId,
          sourceCardId: placement.perm.cardId,
          sourceObjectId: placement.perm.id,
          sourceOracleId: placement.perm.oracleId,
          sourceName: placement.perm.name,
          ability: threshold.ability,
        });
      }
    }
  }
  return actual;
}

/**
 * CR 714.3c: as its controller's precombat main phase begins, each Saga with a chapter ability
 * gets a lore counter. A turn-based action, not an ability, so the controller places it.
 */
export function* addSagaLoreCounters(ctx: GameContext, playerId: PlayerId): GameGen<void> {
  const sagas = withReadScope(ctx, () =>
    ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === playerId &&
        computeCharacteristics(ctx, perm).subtypes.includes('Saga') &&
        sagaFinalChapter(ctx, perm) > 0,
    ),
  );
  for (const saga of sagas) {
    yield* addCounterPlacements(
      ctx,
      {
        cardId: saga.cardId,
        id: saga.id,
        name: saga.name,
        oracleId: saga.oracleId,
        controllerId: playerId,
      },
      [{ perm: saga, counter: 'lore', count: 1, placingPlayerId: playerId }],
    );
  }
}

/** Counters a permanent puts on itself outside an ability's resolution (turning face up). */
export function* placeCountersOn(
  ctx: GameContext,
  perm: EnginePermanent,
  counter: string,
  count: number,
): GameGen<number> {
  return yield* addCounters(
    ctx,
    {
      cardId: perm.cardId,
      name: perm.name,
      oracleId: perm.oracleId,
      controllerId: perm.controllerId,
    },
    perm,
    counter,
    count,
  );
}

/**
 * What an "unless you pay" prompt says is at stake. A keyword's own label (Echo {1}{R}) or a Pact's
 * name doesn't say, so the two costly outcomes are spelled out.
 */
function unpaidOutcome(then: readonly Effect[]): string {
  const only = then.length === 1 ? then[0] : undefined;
  if (only?.op === 'loseGame') return 'or lose the game';
  if (only?.op === 'sacrifice' && only.target === 'source') return 'or sacrifice it';
  return 'to stop its effect';
}

/** "1 +1/+1 counter", "3 charge counters". */
function countersLabel(count: number, kind: string): string {
  return `${count} ${kind} counter${count === 1 ? '' : 's'}`;
}

/**
 * Put counters on a permanent. `+1/+1` and `-1/-1` feed layer 7c through `perm.counters`, so
 * effective P/T follows immediately; pairs of them annihilate at the next SBA check (CR 704.5r).
 * A single placement is the one-placement case of the simultaneous batch, with the ability's
 * controller as the placing player; the return value stays "counters actually placed".
 */
export function* addCounters(
  ctx: GameContext,
  source: EffectSource,
  perm: EnginePermanent,
  counter: string,
  count: number,
): GameGen<number> {
  const actual = yield* addCounterPlacements(ctx, source, [
    { perm, counter, count, placingPlayerId: source.controllerId },
  ]);
  return actual.get(perm.id) ?? 0;
}

/**
 * One instruction that puts counters on several permanents puts them all at once, so each
 * "whenever counters are put" ability sees the finished board (CR 603.2, 603.4).
 */
function* putCountersTogether(
  ctx: GameContext,
  source: EffectSource,
  permanents: readonly EnginePermanent[],
  counter: string,
  countFor: (perm: EnginePermanent) => number,
): GameGen<void> {
  yield* addCounterPlacements(
    ctx,
    source,
    permanents.map((perm) => ({
      perm,
      counter,
      count: countFor(perm),
      placingPlayerId: source.controllerId,
    })),
  );
}

/**
 * "Each player may put N <counter> counters on a creature they control. Goad each creature that
 * had counters put on it this way." — the whole clause is one resolution in APNAP order
 * (CR 101.4): the ACTIVE player starts, not the ability's controller.
 *
 * Every choice is collected before any counter moves (CR 608.2d): "each player may" is one
 * instruction, so no player's choice can see what another player's choice received. The
 * choices are each player's own, made public as they are made; a player with no creature is
 * not asked. A player who declines puts nothing. The goad is always applied by the ability's
 * controller (CR 701.15a), never by the chooser merely for choosing, and only on creatures
 * that actually received counters: a placement
 * fully replaced to zero put none.
 */
function* eachPlayerMayPutCountersAndGoad(
  ctx: GameContext,
  source: EffectSource,
  goaderId: PlayerId,
  effect: Extract<Effect, { op: 'eachPlayerMayPutCountersAndGoad' }>,
  count: number,
): GameGen<void> {
  const choices: { playerId: PlayerId; perm: EnginePermanent }[] = [];
  for (const player of playersInApnapOrder(ctx)) {
    // "on a creature they control": each player picks among the creatures THEY control as this
    // instruction resolves — no target slots, so hexproof and shroud do not distinguish
    // anything; and a player controlling no creature is not prompted at all.
    const creatures = ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === player.id &&
        computeCharacteristics(ctx, perm).types.includes('Creature'),
    );
    if (creatures.length === 0) continue;
    const picked = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: put ${countersLabel(count, effect.counter)} on a creature you control, or put none.`,
      cards: creatures,
      type: 'putCounters',
      verb: 'Choose',
      describe: (perm) => `Put ${countersLabel(count, effect.counter)} on ${perm.name}`,
      decline: { type: 'decline', description: 'Put no counters', verb: 'Decline' },
    });
    // The choice is public the moment it is made (druidPurification's precedent), with the
    // chooser as the acting player. No raw card payload: the standard picker reads the choice
    // back by index, which keeps the option reachable for hidden-zone picks too.
    emit(
      ctx,
      'permanentChoice',
      { source: source.name, name: picked?.name ?? null, objectId: picked?.id ?? null },
      player.id,
    );
    if (picked !== null) choices.push({ playerId: player.id, perm: picked });
  }
  // All choices are frozen before the batch, and each frozen object is rechecked on the
  // battlefield as the batch is assembled: a creature that left the battlefield between the
  // choice and the counters is a new object (CR 400.7) and receives nothing.
  const placements: CounterPlacement[] = [];
  for (const { playerId, perm } of choices) {
    const current = findPermanent(ctx, perm.id);
    if (current === undefined) continue;
    placements.push({
      perm: current,
      counter: effect.counter,
      count,
      placingPlayerId: playerId,
    });
  }
  const placed = yield* addCounterPlacements(ctx, source, placements);
  for (const { perm } of choices) {
    if ((placed.get(perm.id) ?? 0) <= 0) continue;
    const goaded = findPermanent(ctx, perm.id);
    if (goaded === undefined) continue;
    addGoadRequirement(ctx, goaded, goaderId);
    emit(ctx, 'goad', { target: goaded.name, source: source.name });
  }
}

/**
 * The permanents a selector-scoped until-end-of-turn effect applies to, fixed once here.
 *
 * CR 611.2c: a continuous effect created by a resolving spell or ability determines its set of
 * affected objects at resolution, and that set never changes afterwards — unlike a static
 * ability, which re-derives its set on every layer pass. A creature that enters after Overrun
 * resolves is not pumped; one that leaves and returns comes back as a new object and is not
 * pumped either. The engine gets this for free by storing card ids rather than the selector.
 */
function affectedBy(
  ctx: GameContext,
  source: EffectSource,
  selector: Selector,
  eventPlayerId?: PlayerId,
): EnginePermanent[] {
  // "Of the chosen type": what the source chose, also after it has left (CR 608.2h).
  const chosenOption =
    ctx.state.battlefield.find((perm) => perm.id === source.id)?.chosenOption ??
    source.lastKnownFacts?.chosenOption;
  return selectPermanents(ctx, selector, {
    ...(chosenOption === undefined ? {} : { chosenOption }),
    cardId:
      source.id !== undefined && !ctx.state.battlefield.some((p) => p.id === source.id)
        ? ''
        : source.cardId,
    controllerId: source.controllerId,
    ...(eventPlayerId !== undefined ? { eventPlayerId } : {}),
    ...(selectorReadsSourcePower(selector) ? sourcePowerNow(ctx, source) : {}),
  });
}

/** The source's power, last known once it has left (CR 608.2h), for `selectorReadsSourcePower`. */
function sourcePowerNow(ctx: GameContext, source: EffectSource): { sourcePower?: number } {
  const power = sourceObjectFacts(ctx, {
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
    ...(source.lastKnownFacts === undefined ? {} : { sourceFacts: source.lastKnownFacts }),
  })?.power;
  return power === undefined ? {} : { sourcePower: power };
}

/** "Grizzly Bears, Llanowar Elves get +3/+3 until end of turn" — the locked-in set, by name. */
function describeMassEffect(affected: EnginePermanent[], clause: string): string {
  return `${affected.map((p) => p.name).join(', ')} ${clause} until end of turn`;
}

/** A public resolution choice, independent of player targeting restrictions. */
export function* chooseOpponentForSharedEffect(
  ctx: GameContext,
  source: EffectSource,
  chooserId: PlayerId,
  purpose: string,
): GameGen<PlayerId | null> {
  const eligible = opponentsOf(ctx, chooserId);
  if (eligible.length === 0) return null;
  const outcome = yield {
    decisionType: 'general',
    player: chooserId,
    prompt: `${source.name}: choose an opponent ${purpose}`,
    options: eligible.map((player) =>
      playerOption(player.id, player.id, {
        type: 'choosePlayer',
        description: `${player.id} ${purpose}`,
        verb: 'Choose',
      }),
    ),
  };
  const chosen = eligible[outcome.index];
  if (chosen === undefined) throw new Error('engine bug: invalid mandatory opponent choice');
  emit(ctx, 'chooseOpponent', { source: source.name, player: chosen.id }, chooserId);
  return chosen.id;
}

/**
 * "An opponent gains control of …" (Wishclaw Talisman) — the recipient is not a target but a
 * choice made as the effect resolves (CR 608.2d: the ability's controller chooses, the same
 * player who cast the spell in a spell's case). The eligible set is the LIVING opponents of that
 * controller, not of the permanent: an earlier control change on the permanent cannot rewrite who
 * is asked. Nothing about the choice is a targeting restriction, so a player with hexproof or
 * shroud is still offered; a player who has left the game is not eligible.
 *
 * Returns null when no opponent is left — the caller performs nothing, and the rest of the
 * resolution (already done, e.g. the search and shuffle) stands (CR 608.2h).
 */
function* chooseOpponentRecipient(
  ctx: GameContext,
  source: EffectSource,
  chooserId: PlayerId,
  permanentName: string,
): GameGen<PlayerId | null> {
  const eligible = ctx.state.players.filter((player) => !player.hasLost && player.id !== chooserId);
  if (eligible.length === 0) return null;
  const outcome = yield {
    decisionType: 'general',
    player: chooserId,
    prompt: `${source.name}: choose an opponent to gain control of ${permanentName}`,
    options: eligible.map((player) =>
      playerOption(player.id, player.id, {
        type: 'choosePlayer',
        description: `${player.id} gains control of ${permanentName}`,
        verb: 'Give control to',
      }),
    ),
  };
  return eligible[outcome.index]?.id ?? null;
}

/**
 * Resolve a control-change duration at runtime. The source-bound IR value stays declarative
 * ('whileSourceOnBattlefield') and becomes the source's exact ObjectId here: an effect whose
 * source is not ON the battlefield when its duration starts gives no effect at all (CR 611.2b),
 * and a later blink incarnation carries a new id that no recorded effect ever tracks (CR 400.7).
 */
function resolveControlChangeDuration(
  ctx: GameContext,
  source: EffectSource,
  ir: GainControlIRDuration | undefined,
): ControlChangeDuration | null {
  switch (ir) {
    case 'untilEndOfTurn':
      return { kind: 'untilEndOfTurn' };
    case 'whileSourceOnBattlefield': {
      const id = source.id ?? source.lastKnownFacts?.objectId;
      return id !== undefined && ctx.state.battlefield.some((p) => p.id === id)
        ? { kind: 'whileSourceOnBattlefield', sourceObjectId: id }
        : null;
    }
    case 'whileYouControlSource': {
      const id = source.id ?? source.lastKnownFacts?.objectId;
      return id !== undefined &&
        ctx.state.battlefield.some((p) => p.id === id && p.controllerId === source.controllerId)
        ? {
            kind: 'whileSourceOnBattlefield',
            sourceObjectId: id,
            sourceControllerId: source.controllerId,
          }
        : null;
    }
    case 'untilEndOfYourNextTurn':
      return {
        kind: 'untilEndOfNextTurn',
        playerId: source.controllerId,
        setTurn: ctx.state.turnNumber,
      };
    case 'whileItHasShieldCounter':
      return { kind: 'whileCounter', counter: 'shield' };
    default:
      // Omitted means permanent.
      return { kind: 'permanent' };
  }
}

/**
 * Resolve one Cascade instance. The first nonland card with mana value below the source spell's
 * mana value is the hit; every revealed card that remains in exile is randomized to the bottom.
 */
function* resolveCascade(
  ctx: GameContext,
  source: EffectSource,
  sourceManaValue: number,
): GameGen<void> {
  const controller = playerById(ctx, source.controllerId);
  const exiled: EngineCardObject[] = [];
  let hit: EngineCardObject | undefined;

  for (;;) {
    const top = controller.library[0];
    if (top === undefined) break;
    const moved = (yield* moveObject(ctx, top, { zone: 'exile' })) as EngineCardObject | null;
    if (moved === null) break;
    exiled.push(moved);

    const def = getDefByOracleId(ctx, moved.oracleId, moved.name);
    if (def.types.includes('Land')) continue;
    if (spellManaValue(def, undefined) < sourceManaValue) {
      hit = moved;
      break;
    }
  }

  for (const entry of gatherRuleStatics(ctx))
    if (entry.static.kind === 'cascadePutsLand' && entry.controllerId === controller.id)
      yield* putCascadedLand(ctx, source, controller, exiled);

  if (hit !== undefined) {
    const hitDef = getDefByOracleId(ctx, hit.oracleId, hit.name);
    requireModeled(hitDef, 'Cascade reveal');
    if (freeCardIsCastable(ctx, hit, controller.id, sourceManaValue)) {
      const outcome = yield {
        decisionType: 'general',
        player: controller.id,
        prompt: source.name + ': cast the Cascade hit without paying its mana cost?',
        options: [
          { type: 'castFree', description: 'Cast ' + hit.name + ' without paying its mana cost' },
          { type: 'decline', description: 'Leave ' + hit.name + ' in exile' },
        ],
      };
      if (outcome.index === 0) yield* resolveFreeCard(ctx, hit, controller.id, sourceManaValue);
    }
  }

  const remaining = exiled
    .map((card) => ctx.state.exile.find((candidate) => candidate.cardId === card.cardId))
    .filter((card): card is EngineCardObject => card !== undefined);
  ctx.rng.shuffle(remaining);
  for (const card of remaining) {
    const current = ctx.state.exile.find((candidate) => candidate.cardId === card.cardId);
    if (current !== undefined)
      yield* moveObject(ctx, current, { zone: 'library', libraryPosition: 'bottom' });
  }
}

/**
 * Suspend's last-counter trigger (CR 702.62a): "if it's exiled, you may play it without paying
 * its mana cost if able. If you don't, it remains exiled. If you cast a creature spell this way,
 * it gains haste until you lose control of the spell or the permanent it becomes."
 */
function* resolveSuspendPlay(
  ctx: GameContext,
  objectId: string | undefined,
  controllerId: PlayerId,
): GameGen<void> {
  const card = ctx.state.exile.find((candidate) => candidate.id === objectId);
  if (card === undefined) return;
  // A suspended land (one that gained suspend, Dryad Arbor) is played, not cast: only with a land
  // play left this turn (CR 305.2a-b), like any land played during a resolution.
  if (getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Land')) {
    const player = ctx.state.players.find((candidate) => candidate.id === controllerId);
    if (
      player === undefined ||
      ctx.state.currentTurnPlayer !== controllerId ||
      player.landsPlayedThisTurn >= landPlayLimitFor(ctx, controllerId)
    )
      return;
    const play = yield {
      decisionType: 'general' as const,
      player: controllerId,
      prompt: `${card.name}: the last time counter is removed. Play it?`,
      options: [
        { type: 'playFree', description: `Play ${card.name}` },
        { type: 'decline', description: `Leave ${card.name} in exile` },
      ],
    };
    if (play.index !== 0) return;
    player.landsPlayedThisTurn++;
    emit(
      ctx,
      'playLand',
      { player: controllerId, name: card.name, cardId: card.cardId },
      controllerId,
    );
    const from = card.zone;
    const played = yield* moveObject(ctx, card, {
      zone: 'battlefield',
      controllerId,
      played: true,
    });
    queueLandPlayed(ctx, controllerId, played, from);
    return;
  }
  if (!freeCardIsCastable(ctx, card, controllerId)) return;
  const outcome = yield {
    decisionType: 'general' as const,
    player: controllerId,
    prompt: `${card.name}: the last time counter is removed. Cast it without paying its mana cost?`,
    options: [
      { type: 'castFree', description: `Cast ${card.name} without paying its mana cost` },
      { type: 'decline', description: `Leave ${card.name} in exile` },
    ],
  };
  if (outcome.index !== 0) return;
  const creature = getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Creature');
  yield* resolveFreeCard(ctx, card, controllerId);
  if (!creature) return;
  const spell = ctx.state.stack.find(
    (entry) => entry.kind === 'spell' && entry.card?.cardId === card.cardId,
  );
  if (spell !== undefined) spell.suspendHaste = true;
}

/**
 * Put `count` time counters on an exiled card; "if it doesn't have suspend, it gains suspend"
 * (CR 702.62b: it is then suspended, so its owner's upkeep removes the counters).
 */
export function suspendExiledCard(ctx: GameContext, card: EngineCardObject, count: number): void {
  card.timeCounters = (card.timeCounters ?? 0) + count;
  if (ctx.defs.get(card.oracleId)?.suspend === undefined) card.gainedSuspend = true;
  emit(ctx, 'suspended', { player: card.ownerId, name: card.name, counters: card.timeCounters });
}

/**
 * Madness's trigger (CR 702.35a): the owner may cast the exiled card by paying its madness cost
 * rather than its mana cost (an alternative cost, CR 702.35b), now, as the trigger resolves. If
 * they don't, or can't, the card goes to their graveyard. A card that already left exile is a
 * new object the trigger cannot find (CR 400.7), so nothing happens.
 */
function* resolveMadnessCast(
  ctx: GameContext,
  objectId: string | undefined,
  controllerId: PlayerId,
  /** Set as the card was discarded: it holds even if the card has lost madness (Falkenrath Gorger). */
  cost: ParsedManaCost,
): GameGen<void> {
  const card = ctx.state.exile.find((candidate) => candidate.id === objectId);
  if (card === undefined) return;
  const owner = card.ownerId;
  if (
    owner === controllerId &&
    freeCardIsCastable(ctx, card, owner, Infinity, 0, undefined, cost)
  ) {
    const outcome = yield {
      decisionType: 'general' as const,
      player: owner,
      prompt: `${card.name}: cast it for its madness cost ${manaCostTextOf(cost)}?`,
      options: [
        {
          type: 'castMadness',
          description: `Cast ${card.name} for its madness cost ${manaCostTextOf(cost)}`,
        },
        { type: 'decline', description: `Put ${card.name} into your graveyard` },
      ],
    };
    if (outcome.index === 0) {
      yield* resolveFreeCard(ctx, card, owner, Infinity, 0, undefined, undefined, cost);
      if (!ctx.state.exile.includes(card)) return;
    }
  }
  const stillExiled = ctx.state.exile.find((candidate) => candidate.id === objectId);
  if (stillExiled === undefined) return;
  const moved = yield* moveObject(ctx, stillExiled, { zone: 'graveyard' });
  // CR 400.7k: effects referencing the discarded card (Tergrid's "that card") can still find it
  // after the madness trigger moves it from exile to the graveyard.
  if (moved === null || moved === undefined) return;
  for (const trigger of ctx.state.pendingTriggers)
    if (trigger.scope?.eventObjectDestinationId === stillExiled.id)
      trigger.scope.eventObjectDestinationId = moved.id;
  for (const item of ctx.state.stack)
    if (item.triggerScope?.eventObjectDestinationId === stillExiled.id)
      item.triggerScope.eventObjectDestinationId = moved.id;
}

/**
 * Miracle's trigger (CR 702.94a): the revealed card, still in its owner's hand, may be cast by
 * paying its miracle cost rather than its mana cost. Paid as an additional mana cost on a cast
 * without paying the mana cost: the same total, and cost increases and reductions still apply
 * (CR 601.2f). Timing permissions are ignored, as for any cast during a resolution.
 */
function* resolveMiracleCast(
  ctx: GameContext,
  objectId: string | undefined,
  controllerId: PlayerId,
  /** Set as the card was revealed. */
  cost: ParsedManaCost,
): GameGen<void> {
  const owner = ctx.state.players.find((player) => player.id === controllerId);
  const card = owner?.hand.find((candidate) => candidate.id === objectId);
  if (owner === undefined || card === undefined) return;
  if (!freeCardIsCastable(ctx, card, owner.id, Infinity, 0, undefined, cost)) return;
  const outcome = yield {
    decisionType: 'general' as const,
    player: owner.id,
    prompt: `${card.name}: cast it for its miracle cost ${manaCostTextOf(cost)}?`,
    options: [
      {
        type: 'castMiracle',
        description: `Cast ${card.name} for its miracle cost ${manaCostTextOf(cost)}`,
      },
      { type: 'decline', description: `Keep ${card.name} in your hand` },
    ],
  };
  if (outcome.index !== 0) return;
  yield* resolveFreeCard(ctx, card, owner.id, Infinity, 0, undefined, undefined, cost);
}

/** Resolve Rebound's one-shot cast permission when its next-upkeep trigger resolves. */
function* resolveReboundCastFromExile(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
): GameGen<void> {
  const card = ctx.state.exile.find(
    (candidate) => candidate.cardId === source.cardId && candidate.reboundCastBy === controllerId,
  );
  if (card === undefined) return;
  delete card.reboundCastBy;
  if (!freeCardIsCastable(ctx, card, controllerId)) return;
  const outcome = yield {
    decisionType: 'general' as const,
    player: controllerId,
    prompt: source.name + ': cast this card from exile without paying its mana cost?',
    options: [
      { type: 'castFree', description: 'Cast ' + card.name + ' without paying its mana cost' },
      { type: 'decline', description: 'Leave ' + card.name + ' in exile' },
    ],
  };
  if (outcome.index !== 0) return;
  yield* resolveFreeCard(ctx, card, controllerId);
}

/** One `spec` token attached to each host (Royal Treatment's Role), all created at once. */
function* createAttachedTokens(
  ctx: GameContext,
  spec: TokenSpec,
  hosts: EnginePermanent[],
  controllerId: PlayerId,
): GameGen<void> {
  const created: EnginePermanent[] = [];
  controllerId = yield* tokenCreatorNow(ctx, controllerId);
  const order = yield* chooseTokenReplacementOrder(ctx, spec, hosts.length, controllerId);
  for (const attachedTo of hosts)
    for (const group of planTokenCreation(ctx, spec, 1, controllerId, order))
      for (let i = 0; i < group.count; i++) {
        const token = createToken(ctx, group.spec, controllerId, false, false, false);
        created.push(token);
        // Only the effect's own token is attached; a replacement's addition is a token beside it.
        if (group.added === true) continue;
        token.attachedTo = attachedTo.id;
        emit(ctx, 'attach', { equipment: token.name, to: attachedTo.name });
      }
  queueTriggersForEvent(
    ctx,
    'tokenCreated',
    created.map((permanent) => ({ permanent })),
  );
  queueTriggersForEvent(
    ctx,
    'enters',
    created.map((permanent) => ({ permanent })),
  );
}

/**
 * Execute an ability's effects with pre-chosen targets (ADR 0004). Targeted primitives
 * reference a slot index into `ability.targets`; a slot whose target became illegal is
 * skipped (CR 608.2b). The all-illegal "fizzle" case is handled by the caller before this.
 *
 * `triggerObjectCardId` supplies the `'triggerObject'` referent — the attacking creature in
 * "whenever a Dragon you control attacks, IT gains double strike". Not a target: never
 * announced, never legality-checked, and it cannot fizzle the ability (CR 115.10a).
 */
export function* executeAbility(
  ctx: GameContext,
  source: EffectSource,
  ability: Ability,
  targets: ObjectId[],
  triggerObjectCardId?: string,
  /** X, plus what the firing event contributed — everything a `Value` needs beyond the board. */
  extraScope?: Omit<ValueScope, 'controllerId' | 'sourceCardId'>,
  /** Chosen ids for a variable-count target slot (`TargetSpec.count`), keyed by slot index. */
  countTargets?: Record<number, ObjectId[]>,
  /** The announced division of a `dealDamageDivided` effect's total, keyed by object id. */
  divisionAmounts?: Record<ObjectId, number>,
): GameGen<void> {
  const run = executeAbilityEffects(
    ctx,
    source,
    ability,
    targets,
    triggerObjectCardId,
    extraScope,
    countTargets,
    divisionAmounts,
  );
  const sink = ctx.diagnostics;
  if (sink === undefined) return yield* run;
  // An early exit is charged to the op running when it happens; an ability that runs inside an
  // op (a reflexive trigger, a copy) hands that op back when it ends, however it ends.
  const outer = sink.current;
  try {
    yield* run;
  } finally {
    sink.current = outer;
  }
}

function* executeAbilityEffects(
  ctx: GameContext,
  source: EffectSource,
  ability: Ability,
  targets: ObjectId[],
  triggerObjectCardId?: string,
  extraScope?: Omit<ValueScope, 'controllerId' | 'sourceCardId'>,
  countTargets?: Record<number, ObjectId[]>,
  divisionAmounts?: Record<ObjectId, number>,
): GameGen<void> {
  const resolutionObjectMoves = ctx.resolutionObjectMoves ?? new Map<ObjectId, ObjectId | null>();
  const resolutionObjectFacts = ctx.resolutionObjectFacts ?? new Map<ObjectId, ObjectFacts>();
  // Share the game itself, but carry transition tracking only through this effect's calls.
  // A caller retaining the original context cannot alter these bindings during a yield.
  ctx = { ...ctx, resolutionObjectMoves, resolutionObjectFacts };
  const movedReferent = (id: ObjectId): ObjectId | null => {
    let current: ObjectId | null = id;
    while (current !== null && resolutionObjectMoves.has(current)) {
      current = resolutionObjectMoves.get(current) ?? null;
    }
    return current;
  };
  const controller = playerById(ctx, source.controllerId);
  /** Further instructions of this same ability, with its targets. */
  const runWith = (
    effects: Effect[],
    more: NonNullable<typeof extraScope> = {},
  ): ReturnType<typeof executeAbility> =>
    executeAbility(
      ctx,
      source,
      { ...ability, effects },
      targets,
      triggerObjectCardId,
      { ...extraScope, ...more },
      countTargets,
      divisionAmounts,
    );
  /** How many of the cards an instruction milled are in a graveyard and match. */
  const milledMatching = (cards: readonly EngineCardObject[], filter: Selector): number =>
    cards.filter((card) =>
      selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, source),
    ).length;
  // Tokens this resolution created, for "attach it to the token" later in the same ability.
  const createdThisResolution: EnginePermanent[] = [];
  /**
   * Every token this resolution's `createToken` events made, a replacement's additional token
   * (Queen Allenal's Soldier) included: it joins the same modified creation event (CR 614.1c), so
   * a later "exile them" or "they gain haste" covers it too.
   */
  const createdThisResolutionEvent: EnginePermanent[] = [];
  const createdThisWayIds = (): ObjectId[] => [
    ...(scope.createdThisWay ?? []),
    ...createdThisResolutionEvent.map((token) => token.id),
  ];
  // Inside a branch ("If this spell was cast from anywhere other than your hand, put a +1/+1
  // counter on that creature", Otterball Antics) the token was made before the branch began.
  const createdSoFar = (): EnginePermanent[] => {
    const earlier = extraScope?.createdThisWay ?? [];
    return [
      ...ctx.state.battlefield.filter(
        (perm) => earlier.includes(perm.id) && !createdThisResolutionEvent.includes(perm),
      ),
      ...createdThisResolutionEvent,
    ];
  };

  // A modal ability's mode belongs to its announcement (CR 700.2a-b): triggers choose it in
  // `pushTriggerOnStack`, battlefield activations in the option `computePriorityOptions` offers,
  // and spells in the cast path — each folds the chosen effects in before the ability reaches
  // the stack. This is only a defensive fallback for a path that still carries `modes` here (a
  // modal hand or graveyard activation, which no modeled card has), so the choice is at least
  // asked rather than silently doing nothing.
  if (ability.kind !== 'spell' && ability.modes !== undefined) {
    const selections = abilityModeSelections(ability.modes);
    if (selections.length === 0) return;
    const outcome = yield {
      decisionType: 'general',
      player: controller.id,
      prompt: `${source.name}: choose modes.`,
      options: selections.map((selection) => ({
        type: 'chooseModes',
        description: selection
          .map((index) => ability.modes?.options[index]?.description ?? `mode ${index + 1}`)
          .join('; '),
      })),
    };
    const selected = optionAt(selections, outcome, 'resolve.executeAbility.modes');
    if (selected === undefined) return;
    const effects = selected.flatMap((index) => ability.modes?.options[index]?.effects ?? []);
    const { modes: _modes, ...abilityWithoutModes } = ability;
    yield* executeAbility(
      ctx,
      source,
      { ...abilityWithoutModes, effects },
      targets,
      triggerObjectCardId,
      extraScope,
      countTargets,
      divisionAmounts,
    );
    return;
  }

  const scope: ValueScope = {
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
    ...(source.lastKnownFacts === undefined ? {} : { sourceFacts: source.lastKnownFacts }),
    ...(source.resolvingStackObject === undefined
      ? {}
      : {
          resolvingSourceManaValue: spellManaValue(
            spellDefinitionOf(ctx, source.resolvingStackObject),
            source.resolvingStackObject.announcedX,
          ),
          sourceCastState: {
            wasKicked:
              source.resolvingStackObject.wasKicked === true ||
              source.resolvingStackObject.kicked === true,
            announcedX: source.resolvingStackObject.announcedX ?? 0,
            escaped: source.resolvingStackObject.escaped === true,
            ...(source.resolvingStackObject.evoked === true ? { evoked: true } : {}),
            castDuringOwnMainPhase: source.resolvingStackObject.castDuringOwnMainPhase === true,
            controlledAsCast: source.resolvingStackObject.controlledAsCast === true,
            alternativeCostPaid: source.resolvingStackObject.ownAlternativeCostPaid === true,
            castFromGraveyard: source.resolvingStackObject.card?.castFromZone === 'graveyard',
            ...(source.resolvingStackObject.kind === 'spell'
              ? { spellCastFrom: source.resolvingStackObject.card?.castFromZone ?? 'notCast' }
              : {}),
            castFromElsewhereThanHand: !['hand', undefined].includes(
              source.resolvingStackObject.card?.castFromZone,
            ),
          },
        }),
    ...(targets !== undefined ? { targets } : {}),
    ...(triggerObjectCardId !== undefined ? { triggerObjectCardId } : {}),
    ...(source.resolvingStackObject?.optionalCostCounts !== undefined
      ? { resolvingOptionalCostCounts: source.resolvingStackObject.optionalCostCounts }
      : {}),
    ...(extraScope ?? {}),
  };
  /**
   * The object an effect names as the source of its damage. "That creature deals damage" still
   * happens once the creature has left, with its last known characteristics (CR 608.2h, 113.7a).
   */
  const damageSourceOf = (r: EffectRef): EffectSource | undefined => {
    const id = ref(r);
    const permanent = id === null ? undefined : findPermanent(ctx, id);
    if (permanent !== undefined) return permanentSource(permanent);
    if (r !== 'triggerObject') return undefined;
    const facts = eventObjectFacts(ctx, scope);
    if (facts === undefined || facts.name === undefined || facts.oracleId === undefined)
      return undefined;
    return {
      id: facts.objectId,
      cardId: facts.candidate.cardId,
      name: facts.name,
      oracleId: facts.oracleId,
      controllerId: facts.candidate.controllerId as PlayerId,
      // Kept whole, so damage replacements still see a departed permanent (CR 113.7a).
      lastKnownFacts: facts,
      lastKnownColors: facts.candidate.colors,
      lastKnownTypes: facts.candidate.types,
      lastKnownDamageKeywords: (['deathtouch', 'lifelink', 'infect', 'wither'] as const).filter(
        (keyword) => facts.candidate.keywords.includes(keyword),
      ),
    };
  };
  /** Evaluate an effect's `Value` amount in this ability's scope. */
  const amountOf = (value: Value | number): number => {
    return typeof value === 'number' ? value : evaluateValueIn(ctx, value, scope);
  };
  /** "Put X cards from among them into your hand" (Stargaze): how many, worked out once. */
  const withPickCount = (
    effect: Extract<Effect, { op: 'lookAtTopN' }>,
  ): Extract<Effect, { op: 'lookAtTopN' }> => {
    if (typeof effect.mayPut?.count !== 'object') return effect;
    const { mayPut, ...rest } = effect;
    const count = amountOf(mayPut.count as Value);
    return count <= 0 ? rest : { ...rest, mayPut: { ...mayPut, count } };
  };
  /** "A card that shares a creature type with that creature" (Conjurer's Mantle). */
  const narrowedToEventType = (
    effect: Extract<Effect, { op: 'lookAtTopN' }>,
  ): Extract<Effect, { op: 'lookAtTopN' }> => {
    if (effect.mayPut?.sharesTypeWithEventObject !== true) return effect;
    const subtypes = eventObjectFacts(ctx, scope)?.candidate.subtypes ?? [];
    const filter = sharingCreatureType(effect.mayPut.filter, subtypes);
    return { ...effect, mayPut: { ...effect.mayPut, filter } };
  };
  /** Resolve an explicitly routed draw recipient without silently falling back to the controller. */
  const drawRecipient = (player: 'controller' | 'eventPlayer' | undefined) => {
    if (player !== 'eventPlayer') return controller;
    if (scope.eventPlayerId === undefined) {
      throw new Error(`engine bug: ${source.name} used eventPlayer draw without an event player`);
    }
    return playerById(ctx, scope.eventPlayerId);
  };
  /**
   * Life actually lost by opponents during THIS resolution, for a following "you gain life
   * equal to the life lost this way" clause (CR 118.3 — the gain tracks the real loss, not the
   * requested amount). Resolution-scoped by construction: a new `executeAbility` call starts
   * over at 0.
   */
  let lifeLostThisWay = 0;
  /** Ask one player a yes-or-no question as this resolves (CR 608.2d). */
  const playerAccepts = function* (
    player: PlayerId,
    prompt: string,
    yes: string,
    no: string,
  ): GameGen<boolean> {
    const answer = yield {
      decisionType: 'general' as const,
      player,
      prompt: `${source.name}: ${prompt}`,
      options: [
        { type: 'accept', description: yes },
        { type: 'decline', description: no },
      ],
    };
    return answer.index === 0;
  };
  /** The token a "copy of `original`, except …" effect of this ability makes (CR 707.2, 707.9). */
  const copySpecOf = (original: EnginePermanent, exceptions: TokenCopyFields) => {
    // "It loses all other card types": its creature types go with the creature type (CR 205.1a).
    const options: TokenCopyFields =
      exceptions.setTypes === undefined ? exceptions : { ...exceptions, setCreatureSubtypes: [] };
    const plainCopy = tokenSpecCopying(ctx, original, options.exceptNonLegendary === true);
    const copied = options.exceptLegendary === true ? madeLegendaryCopy(plainCopy) : plainCopy;
    const definition = copied.copyDefinition;
    const baseSpec: typeof copied =
      definition === undefined
        ? copied
        : {
            ...copied,
            keywords: withoutReplacedKeywords(copied.keywords ?? [], options),
            copyDefinition: {
              ...withCopyExceptions(definition, options),
              // Both faces of a copied double-faced permanent carry the exceptions (CR 707.8a).
              ...(definition.backFace === undefined
                ? {}
                : { backFace: withCopyExceptions(definition.backFace, options) }),
            },
          };
    return {
      ...baseSpec,
      ...(options.addTypes !== undefined
        ? {
            types: [...new Set([...baseSpec.types, ...options.addTypes])],
            // "… an artifact in addition to its other types" shows on the type line too.
            typeLine: withAddedCardTypes(
              baseSpec.typeLine,
              options.addTypes.filter((t) => !baseSpec.types.includes(t)),
            ),
          }
        : {}),
      ...(options.powerOverride !== undefined
        ? {
            power:
              typeof options.powerOverride === 'number'
                ? options.powerOverride
                : evaluateValueIn(ctx, options.powerOverride, scope),
          }
        : {}),
      ...(options.toughnessOverride !== undefined
        ? {
            toughness:
              typeof options.toughnessOverride === 'number'
                ? options.toughnessOverride
                : evaluateValueIn(ctx, options.toughnessOverride, scope),
          }
        : {}),
      ...(options.addKeywords !== undefined
        ? { keywords: [...new Set([...(baseSpec.keywords ?? []), ...options.addKeywords])] }
        : {}),
      ...(options.addTriggers !== undefined
        ? { triggers: [...(baseSpec.triggers ?? []), ...options.addTriggers] }
        : {}),
      ...(options.setColors !== undefined || options.addColors !== undefined
        ? {
            colors: [
              ...new Set([...(options.setColors ?? baseSpec.colors), ...(options.addColors ?? [])]),
            ],
          }
        : {}),
      ...copiedSubtypes(baseSpec, options),
      ...(options.setTypes === undefined ? {} : withCardTypes(baseSpec, options)),
      ...(options.addAbilities === undefined
        ? {}
        : {
            activatedAbilities: [...(baseSpec.activatedAbilities ?? []), ...options.addAbilities],
          }),
      ...(options.withCounters === undefined ? {} : { entryCounters: options.withCounters }),
    };
  };
  /** What the latest mass or multi-target removal of this ability destroyed or exiled. */
  let removedThisWay:
    | {
        how: 'destroyed' | 'exiled' | 'returned';
        objects: { controllerId: PlayerId; creature: boolean; buried?: boolean }[];
      }
    | undefined;
  /** The cards the latest discard of this resolution discarded, for "discarded this way". */
  const noteDiscarded = (cards: readonly EngineCardObject[]): void => {
    scope.discardedThisWay = cards.map((card) => {
      const definition = getDefByOracleId(ctx, card.oracleId, card.name);
      return {
        cardId: card.cardId,
        types: [...definition.types],
        manaValue: spellManaValue(definition, undefined),
      };
    });
    // Branches of this ability run on their own and read it too.
    extraScope = { ...extraScope, discardedThisWay: scope.discardedThisWay };
  };
  /** The legal targets the latest multi-target removal acted on, removed or not. */
  let removalTargets: { controllerId: PlayerId; creature: boolean }[] | undefined;
  const noteRemovalTargets = (permanents: readonly EnginePermanent[]): void => {
    removalTargets = permanents.map((permanent) => ({
      controllerId: permanent.controllerId,
      creature: computeCharacteristics(ctx, permanent).types.includes('Creature'),
    }));
  };
  const noteExiled = (permanents: readonly EnginePermanent[]): void => {
    removedThisWay = {
      how: 'exiled',
      objects: permanents.map((permanent) => ({
        controllerId: permanent.controllerId,
        creature: computeCharacteristics(ctx, permanent).types.includes('Creature'),
      })),
    };
    scope.exiledThisWay = removedThisWay.objects;
  };
  /** The permanents this ability's mass destruction destroyed, by object. */
  const destroyedIds = new Set<ObjectId>(extraScope?.destroyedIds);
  /** The cards that effect put into exile, for "return those cards"; a token is not one. */
  let exiledCardIds: string[] = [];
  const noteExiledCards = (moved: readonly (EngineObject | null)[]): void => {
    exiledCardIds = moved.flatMap((card) => (card?.zone === 'exile' ? [card.id] : []));
  };
  // The extra turn the latest `takeExtraTurn` here queued, for "that turn" (Final Fortune).
  let lastExtraTurn: { id: string; playerId: PlayerId } | undefined;
  /** Stable card identities captured by one effect for later effects in this resolution. */
  const effectBindings = new Map<string, string[]>();

  // Initial legality (CR 608.2b) and identity (CR 400.7) are separate. A physical
  // cardId is never enough to recover a vanished target. Only public-zone transitions
  // performed by this effect may update its referent (CR 400.7j).
  /** Players and stack objects keep their announced identity, including after countering. */
  const refStableIdCache = new Map<number, ObjectId>();
  /** Controller captured when a target slot is first resolved, before an earlier effect moves it. */
  const refControllerCache = new Map<number, PlayerId | undefined>();

  /**
   * CR 608.2b recheck of one target, with the same protection (CR 702.16) and event-player
   * context the target was chosen under — otherwise a creature that gained protection from the
   * source's color in response would still be hit.
   */
  const resolutionTargets =
    source.resolutionTargets ??
    captureResolutionTargets(ctx, ability.targets, targets, countTargets ?? {}, {
      controllerId: source.controllerId,
      sourceCardId: source.cardId,
      sourceTraits: effectSourceTraits(ctx, source),
      sourceKind: source.resolvingStackObject === undefined ? 'ability' : 'spell',
      ...(source.lastKnownFacts === undefined ? {} : { sourceFacts: source.lastKnownFacts }),
      ...(scope.eventPlayerId === undefined ? {} : { eventPlayerId: scope.eventPlayerId }),
    });
  source = { ...source, resolutionTargets };
  const readsTargetWas = ability.effects.some(
    (effect) => effect.op === 'conditionalEffect' && effect.condition.kind === 'targetWas',
  );
  for (const [slot, id] of targets.entries()) {
    const player = ctx.state.players.find((candidate) => candidate.id === id);
    const stack = ctx.state.stack.find((entry) => entry.id === id);
    const object = findObjectById(ctx, id) as { controllerId?: PlayerId } | undefined;
    const controllerId = player?.id ?? stack?.controllerId ?? object?.controllerId;
    if (controllerId !== undefined)
      (resolutionTargets.controllers ??= new Map()).set(slot, controllerId);
    refControllerCache.set(slot, controllerId ?? resolutionTargets.controllers?.get(slot));
    if (player !== undefined || stack !== undefined) refStableIdCache.set(slot, id);
    if (stack?.kind === 'spell') {
      const definition = spellDefinitionOf(ctx, stack);
      const manaValue = spellManaValue(definition, stack.announcedX);
      (scope.targetSpellManaValues ??= {})[slot] = manaValue;
      (scope.targetCandidates ??= {})[slot] = {
        ...spellCandidate(ctx, stack.controllerId, definition, stack.sourceCardId),
        manaValue,
      };
    }
    // "If you controlled that artifact" (Gleeful Demolition): a permanent before an earlier
    // sentence moved it. Only abilities that ask pay for the characteristics read.
    if (readsTargetWas) {
      const permanent = ctx.state.battlefield.find((candidate) => candidate.id === id);
      if (permanent !== undefined)
        (scope.targetCandidates ??= {})[slot] = candidateOf(
          ctx,
          permanent,
          computeCharacteristics(ctx, permanent),
        );
    }
    const graveyardOwner = ctx.state.players.find((candidate) =>
      candidate.graveyard.some((card) => card.id === id),
    );
    const graveyardCard = graveyardOwner?.graveyard.find((card) => card.id === id);
    if (graveyardOwner !== undefined && graveyardCard !== undefined)
      (scope.targetCandidates ??= {})[slot] = offBattlefieldCandidate(
        ctx,
        graveyardCard,
        graveyardOwner.id,
      );
  }
  const stillLegal = (id: ObjectId, spec: TargetSpec, slot?: number): boolean =>
    (slot === undefined
      ? resolutionTargets.legality.get(spec)
      : resolutionTargets.slotLegality.get(slot)
    )?.get(id) === true;
  // Legacy slot-based effects and scoped Values must also skip initially illegal targets.
  // Preserve indexes; removing a target must not shift another target into its slot.
  scope.targets = targets.map((id, slot) => {
    const spec = ability.targets[slot];
    return spec !== undefined && stillLegal(id, spec, slot) ? id : '';
  });
  if (countTargets !== undefined) {
    countTargets = Object.fromEntries(
      Object.entries(countTargets).map(([slot, ids]) => {
        const spec = ability.targets[Number(slot)];
        return [
          slot,
          spec === undefined ? [] : ids.filter((id) => stillLegal(id, spec, Number(slot))),
        ];
      }),
    );
  }

  /**
   * The source permanent "it" names ("sacrifice it", "it fights", "~ gains indestructible"): the
   * very incarnation the ability came from (`source.id`), so a source blinked in response is a
   * new object the ability no longer affects (CR 400.7).
   */
  const sourcePermanent = (): EnginePermanent | undefined =>
    ctx.state.battlefield.find(
      (permanent) =>
        permanent.cardId === source.cardId &&
        (source.id === undefined || permanent.id === movedReferent(source.id)),
    );
  // The permanent this source is attached to, or was as it last existed when the source has
  // left: "put a +1/+1 counter on enchanted creature" with the Aura destroyed in response still
  // puts it on that creature (Forced Adaptation ruling, CR 608.2h). Null once that one is gone.
  const attachedHostId = (): ObjectId | null => {
    const attachment = sourcePermanent();
    const hostId =
      attachment !== undefined
        ? attachment.attachedTo
        : (source.lastKnownFacts?.attachedToObjectId ?? null);
    if (hostId === null) return null;
    return findPermanent(ctx, hostId as ObjectId)?.id ?? null;
  };

  /**
   * The chosen permanents of a variable-count slot that are still legal targets, all decided
   * before any of them is affected (CR 608.2b): removing one must not change whether another
   * was legal as resolution began. A slot with a collective budget (Kairi's total mana value 6
   * or less) whose remaining legal targets now exceed it affects none of them.
   */
  const chosenReferents = (slot: number): ObjectId[] =>
    // A per-player spec (Tri-Sentinel) was expanded into one slot per player: naming it names
    // every slot of its group.
    [
      slot,
      ...ability.targets.flatMap((candidate, index) =>
        index !== slot && candidate.slotGroup === slot ? [index] : [],
      ),
    ].flatMap((index) =>
      (countTargets?.[index] ?? []).flatMap((id) => {
        const currentId = movedReferent(id);
        return currentId === null ? [] : [currentId];
      }),
    );
  /** What a one-off sorcery's procedure borrows from this resolution. */
  const sorceryTools = (): ActTools => ({
    run: (effects, more) =>
      executeAbility(
        ctx,
        more?.as === undefined ? source : { ...source, controllerId: more.as },
        // A target was checked as this began; another player's instructions don't choose it again.
        more?.as === undefined
          ? { ...ability, effects }
          : {
              ...ability,
              targets: ability.targets.map(({ controller: _controller, ...spec }) => spec),
              effects,
            },
        targets,
        triggerObjectCardId,
        { ...extraScope, ...(more?.x === undefined ? {} : { x: more.x }) },
        countTargets,
        divisionAmounts,
      ),
    ref,
    chosen: (slot) => {
      const spec = ability.targets[slot];
      return spec === undefined
        ? []
        : (countTargets?.[slot] ?? []).flatMap((id) =>
            stillLegal(id, spec, slot) ? (movedReferent(id) ?? []) : [],
          );
    },
    amount: amountOf,
  });
  /** One permanent gets +power/+toughness until end of turn (CR 611.2a). */
  const pumpUntilEot = (perm: EnginePermanent, power: number, toughness: number): void => {
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: source.cardId,
      description: `${perm.name} gets ${signed(power)}/${signed(toughness)} until end of turn`,
      targetCardIds: [perm.cardId],
      kind: 'ptDelta',
      power,
      toughness,
      timestamp: ctx.state.nextTimestamp++,
    });
    const pt = effectivePT(ctx, perm);
    emit(ctx, 'pump', {
      source: source.name,
      target: perm.name,
      power,
      toughness,
      nowPower: pt.power,
      nowToughness: pt.toughness,
    });
  };
  const legalChosenPermanents = (slot: number): EnginePermanent[] => {
    // A per-player spec (Nils) was expanded into one slot per player; naming it names them all.
    const slots = ability.targets.flatMap((candidate, index) =>
      index === slot || candidate.slotGroup === slot ? [index] : [],
    );
    return slots.flatMap((index) => {
      const spec = ability.targets[index];
      if (spec === undefined) return [];
      return (countTargets?.[index] ?? []).flatMap((id) => {
        if (!stillLegal(id, spec, index)) return [];
        const currentId = movedReferent(id);
        const permanent = currentId === null ? undefined : findPermanent(ctx, currentId);
        return permanent === undefined ? [] : [permanent as EnginePermanent];
      });
    });
  };

  /** A mass effect's group: its selector within its printed limits, fixed once (CR 611.2c). */
  const massAffected = (
    group: { selector: Selector } & MassLimits,
    eventPlayerId?: PlayerId,
  ): EnginePermanent[] => {
    const bounds: Selector[] = [];
    if (group.maxManaValue !== undefined)
      bounds.push(manaValueAtMost(amountOf(group.maxManaValue)));
    if (group.minManaValue !== undefined)
      bounds.push(manaValueAtLeast(amountOf(group.minManaValue)));
    if (group.maxToughness !== undefined)
      bounds.push({ kind: 'toughnessAtMost', n: amountOf(group.maxToughness) });
    if (group.powerAbove !== undefined)
      bounds.push({ kind: 'powerAtLeast', n: amountOf(group.powerAbove) + 1 });
    if (group.powerBelow !== undefined)
      bounds.push({ kind: 'powerAtMost', n: amountOf(group.powerBelow) - 1 });
    const player = (field: 'controlledBy' | 'ownedBy'): ObjectId | null | undefined =>
      group[field] === undefined ? undefined : ref(group[field]);
    const controllerId = player('controlledBy');
    const ownerId = player('ownedBy');
    return affectedBy(
      ctx,
      source,
      bounds.length === 0 ? group.selector : allOf(group.selector, ...bounds),
      eventPlayerId,
    ).filter(
      (permanent) =>
        (controllerId === undefined || permanent.controllerId === controllerId) &&
        (ownerId === undefined || permanent.ownerId === ownerId),
    );
  };

  /** One permanent connives N (CR 701.50): draw N, discard N, a counter per nonland discarded. */
  const connivePermanent = function* (
    conniver: EnginePermanent | undefined,
    connivingPlayer: EnginePlayerState,
    n: number,
  ): GameGen<void> {
    yield* drawCards(ctx, connivingPlayer, n);
    const discarded = yield* discardCards(ctx, connivingPlayer, n);
    let nonland = 0;
    for (const card of discarded) {
      if (!card.characteristicsKnown) continue;
      const def = getDefByOracleId(ctx, card.card.oracleId, card.card.name);
      if (!def.types.includes('Land')) nonland++;
    }
    if (nonland > 0 && conniver !== undefined && findPermanent(ctx, conniver.id) !== undefined)
      yield* addCounters(ctx, source, conniver, '+1/+1', nonland);
    // Connived once the whole process is complete, whatever parts of it were impossible
    // (CR 701.50f), and as it last existed if it has left (CR 701.50b).
    const connived =
      conniver ??
      (source.lastKnownFacts === undefined ? undefined : departedPermanent(source.lastKnownFacts));
    if (connived !== undefined) queueTriggersForObject(ctx, 'connives', connived);
  };

  /** Resolve an effect referent to an object id, or null when it is gone / no longer legal. */
  const ref = (r: EffectRef): ObjectId | null => {
    if (typeof r === 'object') {
      // The controller of a targeted permanent, as of resolution (a player id, like 'eventPlayer').
      if (r.controllerOf === 'triggerObject') {
        const facts = eventObjectFacts(ctx, scope);
        return (facts?.candidate.controllerId ?? null) as ObjectId | null;
      }
      const permanentId = ref(r.controllerOf);
      const permanent = permanentId === null ? undefined : findPermanent(ctx, permanentId);
      if (permanent !== undefined) return permanent.controllerId as unknown as ObjectId;
      // A legal target an earlier instruction of this ability moved off the battlefield ("Destroy
      // target artifact. Its controller gains 4 life."): its controller as last known, captured
      // as this resolution began (CR 608.2h).
      const slot = r.controllerOf;
      if (typeof slot === 'number') {
        const id = targets[slot];
        const spec = ability.targets[slot];
        // Only a target still legal as the resolution began: an illegal one affects nothing.
        if (id !== undefined && spec !== undefined && stillLegal(id, spec, slot)) {
          const lastKnown = refControllerCache.get(slot);
          if (lastKnown !== undefined) return lastKnown as unknown as ObjectId;
        }
      }
      return null;
    }
    if (r === 'source') return sourcePermanent()?.id ?? null;
    if (r === 'eventPlayer') {
      if (scope.eventPlayerId === undefined)
        throw new Error(`engine bug: ${source.name} used event player without a binding`);
      return scope.eventPlayerId as unknown as ObjectId;
    }
    if (r === 'attachedToSource') return attachedHostId();
    if (r === 'triggerObject') {
      if (triggerObjectCardId === undefined) {
        throw new Error(`engine bug: ${source.name} used 'triggerObject' with no trigger object`);
      }
      // Gone from the battlefield by resolution: the effect simply does nothing to it. A delayed
      // trigger that remembers the permanent itself also skips a new object of the same card.
      // A trigger that acts on its event object remembers it (`eventObjectId`), so a creature
      // blinked in response is a new object it no longer affects (CR 400.7).
      const pinnedId = extraScope?.triggerObjectId ?? extraScope?.eventObjectId;
      const currentId = pinnedId === undefined ? undefined : movedReferent(pinnedId);
      const perm = ctx.state.battlefield.find(
        (p) => p.cardId === triggerObjectCardId && (pinnedId === undefined || p.id === currentId),
      );
      if (perm === undefined) {
        debug(ctx, 'effect', `${source.name}: trigger object has left the battlefield — skipped`);
        noop(ctx, 'resolve.ref.triggerObjectGone', 'objectGone');
        return null;
      }
      return perm.id;
    }
    const id = targets[r];
    const spec = ability.targets[r];
    if (id === undefined || spec === undefined) {
      return null;
    }
    if (!stillLegal(id, spec, r)) {
      debug(ctx, 'effect', `${source.name}: target ${id} illegal — skipped`);
      noop(ctx, 'resolve.ref.targetIllegal', 'targetIllegal', () => id);
      return null;
    }
    const stableId = refStableIdCache.get(r);
    if (stableId !== undefined) return stableId;
    const targetPlayer = ctx.state.players.find((player) => player.id === id);
    const targetStack = ctx.state.stack.find((entry) => entry.id === id);
    const targetObject = findObjectById(ctx, id) as { controllerId?: PlayerId } | undefined;
    if (!refControllerCache.has(r)) {
      refControllerCache.set(
        r,
        targetPlayer?.id ?? targetStack?.controllerId ?? targetObject?.controllerId,
      );
    }
    // Preserve announced player/stack identities and captured controllers even after a
    // counter instruction removes the stack entry (Arcane Denial's delayed draws).
    if (targetPlayer !== undefined || targetStack !== undefined) {
      refStableIdCache.set(r, id);
      return id;
    }
    const currentId = movedReferent(id);
    return currentId !== null && findObjectById(ctx, currentId) !== undefined ? currentId : null;
  };

  // Damage one instruction deals to several recipients is dealt at once, and "deals N damage to
  // each creature and each player" is two instructions but one simultaneous damage event. So a
  // lifelink source's gain is summed across a run of consecutive damage instructions that
  // includes a multi-recipient one, and gained once (CR 120.3f, 119.9).
  // The same run is one damage event for "whenever this creature deals damage" (CR 603.2c).
  let lifelinkBatch: Map<string, { controllerId: PlayerId; amount: number }> | undefined;
  let damageDealtBatch: Map<ObjectId, { permanent: EnginePermanent; amount: number }> | undefined;
  const closeLifelinkBatch = function* (): GameGen<void> {
    if (lifelinkBatch === undefined) return;
    const batch = lifelinkBatch;
    const dealt = damageDealtBatch;
    lifelinkBatch = undefined;
    damageDealtBatch = undefined;
    delete ctx.lifelinkBatch;
    delete ctx.damageDealtBatch;
    delete ctx.damageRun;
    yield* flushLifelinkBatch(ctx, batch);
    if (dealt !== undefined) flushDamageDealtBatch(ctx, dealt);
  };
  const listedEffects = ability.effects ?? [];
  // A single-target hit joins the run when it is part of the same sentence as a multi-recipient
  // one ("deals 4 damage to any target and 3 damage to each of up to two other targets").
  const batchesDamage = (index: number): boolean => {
    const op = listedEffects[index]?.op;
    if (op === undefined) return false;
    if (SIMULTANEOUS_DAMAGE_OPS.has(op)) return true;
    if (op !== 'dealDamage') return false;
    const before = listedEffects[index - 1]?.op;
    const after = listedEffects[index + 1]?.op;
    return (
      (before !== undefined && SIMULTANEOUS_DAMAGE_OPS.has(before)) ||
      (after !== undefined && SIMULTANEOUS_DAMAGE_OPS.has(after))
    );
  };
  // "You gain life equal to the damage dealt this way" (Creeping Bloodsucker): the damage this
  // ability's source actually dealt across the instructions already done (CR 608.2h).
  // Instructions run inside another one ("If excess damage was dealt this way, discover X",
  // Contest of Claws) count on from what the ones before it dealt.
  const damageBefore =
    (ctx.noncombatDamageBySourceCard?.get(source.cardId) ?? 0) - (scope.damageDealtThisWay ?? 0);
  const excessBefore =
    (ctx.noncombatExcessDamageTotal ?? 0) - (scope.excessDamageDealtThisWay ?? 0);
  if (listedEffects.some((listed) => listed.op === 'exileDamagedIfWouldDieThisTurn'))
    ctx.damagedThisWay = new Set();
  for (const [index, listed] of listedEffects.entries()) {
    const effect = withTokenCharacteristicsFixed(ctx, listed, scope);
    scope.damageDealtThisWay =
      (ctx.noncombatDamageBySourceCard?.get(source.cardId) ?? 0) - damageBefore;
    scope.excessDamageDealtThisWay = (ctx.noncombatExcessDamageTotal ?? 0) - excessBefore;
    if (batchesDamage(index)) {
      if (lifelinkBatch === undefined && ctx.lifelinkBatch === undefined) {
        lifelinkBatch = new Map();
        ctx.lifelinkBatch = lifelinkBatch;
        damageDealtBatch = new Map();
        ctx.damageDealtBatch = damageDealtBatch;
        ctx.damageRun = (ctx.state.instructionNum ?? 0) + 1;
      }
    } else yield* closeLifelinkBatch();
    enterOp(ctx, source.name, effect.op);
    ctx.state.instructionNum = (ctx.state.instructionNum ?? 0) + 1;
    switch (effect.op) {
      case 'transformSelf': {
        const current = sourcePermanent();
        // An ability of the permanent transforms it only if it hasn't transformed since the
        // ability was put on the stack (CR 701.27f), so a doubled trigger turns it over once.
        if (
          current !== undefined &&
          (source.transformationsAtStack === undefined ||
            (current.transformations ?? 0) === source.transformationsAtStack)
        )
          transformPermanent(ctx, current);
        break;
      }
      case 'transformEach': {
        // Those whose other face can't be on the battlefield stay as they are (CR 701.27c-d).
        for (const perm of affectedBy(ctx, source, effect.selector)) transformPermanent(ctx, perm);
        break;
      }
      case 'becomePrepared': {
        // Only a permanent with a prepare spell, and not one already prepared (CR 722.3a).
        const preparedId = effect.target === undefined ? null : ref(effect.target);
        const current =
          effect.target === undefined
            ? sourcePermanent()
            : preparedId === null
              ? undefined
              : findPermanent(ctx, preparedId);
        if (current === undefined || current.prepared === true) break;
        if (getDefByOracleId(ctx, current.oracleId, current.name).prepareSpell === undefined) break;
        current.prepared = true;
        const spell = createPreparedCopy(ctx, current);
        emit(ctx, 'becamePrepared', { name: current.name, spell });
        break;
      }
      case 'sourceGainsAbility': {
        const current = sourcePermanent();
        if (current === undefined) break;
        const granted =
          effect.manaAbility !== undefined
            ? { kind: 'grantManaAbility' as const, manaAbility: effect.manaAbility }
            : effect.activatedAbility !== undefined
              ? {
                  kind: 'grantActivatedAbility' as const,
                  activatedAbility: effect.activatedAbility,
                }
              : undefined;
        if (granted === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${current.name} gains an ability`,
          targetCardIds: [current.cardId],
          targetObjectIds: [current.id],
          ...granted,
          duration: 'permanent',
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'selfToLibraryTop': {
        const current = sourcePermanent();
        // `moveObject` already routes to the OWNER's library, which is what "its owner's
        // library" asks for even when someone else controls the permanent.
        if (current !== undefined)
          yield* moveObject(ctx, current, { zone: 'library', libraryPosition: 'top' });
        break;
      }
      case 'chooseOne': {
        const chooserId = effect.chooser === undefined ? controller.id : ref(effect.chooser);
        if (chooserId === null) break;
        const outcome = yield {
          decisionType: 'general',
          player: chooserId as PlayerId,
          prompt: `${source.name}: choose one.`,
          options: effect.options.map((option) => ({
            type: 'chooseEffect',
            description: option.description,
          })),
        };
        const chosen = optionAt(effect.options, outcome, 'resolve.chooseOne');
        if (chosen !== undefined) {
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: chosen.effects },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'eachCreatureDamagesItself': {
        const creatures = ctx.state.battlefield.filter((perm) => isCreaturePermanent(ctx, perm));
        const amounts = creatures.map((perm) => ({
          perm,
          power: effectivePT(ctx, perm).power,
          traits: combatDamageTraits(ctx, perm),
        }));
        for (const { perm, power, traits } of amounts) {
          if (power <= 0 || !ctx.state.battlefield.includes(perm)) continue;
          yield* dealDamageToCreature(ctx, permanentSource(perm), perm, power, {
            combat: false,
            sourceHasDeathtouch: traits.deathtouch,
            sourceHasLifelink: traits.lifelink,
            sourceHasInfect: traits.infect,
            sourceTraits: traits,
          });
        }
        break;
      }
      case 'fight':
      case 'fightUpToOne': {
        const firstId = ref(effect.first);
        const first = firstId === null ? undefined : findPermanent(ctx, firstId);
        let second: EnginePermanent | undefined;
        if (effect.op === 'fight') {
          const secondId = ref(effect.second);
          second = secondId === null ? undefined : findPermanent(ctx, secondId);
        } else {
          second = legalChosenPermanents(effect.secondSlot)[0];
        }
        if (first === undefined || second === undefined || first.id === second.id) break;
        // CR 701.14b: if either is no longer a creature, neither fights.
        if (!isCreaturePermanent(ctx, first) || !isCreaturePermanent(ctx, second)) break;
        const firstPower = effectivePT(ctx, first).power;
        const secondPower = effectivePT(ctx, second).power;
        const firstTraits = combatDamageTraits(ctx, first);
        const secondTraits = combatDamageTraits(ctx, second);
        yield* dealDamageToCreature(ctx, permanentSource(first), second, firstPower, {
          combat: false,
          sourceHasDeathtouch: firstTraits.deathtouch,
          sourceHasLifelink: firstTraits.lifelink,
          sourceHasInfect: firstTraits.infect,
          sourceTraits: firstTraits,
        });
        yield* dealDamageToCreature(ctx, permanentSource(second), first, secondPower, {
          combat: false,
          sourceHasDeathtouch: secondTraits.deathtouch,
          sourceHasLifelink: secondTraits.lifelink,
          sourceHasInfect: secondTraits.infect,
          sourceTraits: secondTraits,
        });
        emit(ctx, 'fight', { source: source.name, first: first.name, second: second.name });
        queueTriggersForObject(ctx, 'fights', first);
        queueTriggersForObject(ctx, 'fights', second);
        break;
      }
      case 'pumpUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const target = findPermanent(ctx, t);
        if (target === undefined) break;
        const power = amountOf(effect.power);
        const toughness = amountOf(effect.toughness);
        for (const perm of sameNameGroup(ctx, target, effect.sameNameAlso))
          pumpUntilEot(perm, power, toughness);
        break;
      }
      case 'playersCantGainLifeThisTurn': {
        ctx.state.lifeGainProhibitedTurn = ctx.state.turnNumber;
        break;
      }
      case 'legendRuleOffThisTurn': {
        (ctx.state.legendRuleOffTurn ??= {})[controller.id] = ctx.state.turnNumber;
        break;
      }
      case 'damageCantBePreventedThisTurn': {
        ctx.state.damageCantBePreventedTurn = ctx.state.turnNumber;
        break;
      }
      case 'creaturesCantBeBlockedThisTurn': {
        if (effect.who === 'you')
          (ctx.state.playersCreaturesCantBeBlockedThisTurn ??= []).push(controller.id);
        else ctx.state.creaturesCantBeBlockedThisTurn = true;
        emit(ctx, 'creaturesCantBeBlocked', { source: source.name });
        break;
      }
      case 'cantBeBlockedUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} can't be blocked${effect.duration === undefined ? ' this turn' : ''}`,
          targetCardIds: [perm.cardId],
          ...(effect.duration === undefined
            ? {}
            : {
                targetObjectIds: [perm.id],
                duration: 'untilNextTurn' as const,
                expires: {
                  kind: 'untilNextTurn' as const,
                  playerId: controller.id,
                  setTurn: ctx.state.turnNumber,
                },
              }),
          kind: 'cantBeBlocked',
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'combatRuleUntilEot': {
        const t = effect.target === undefined ? null : ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (effect.selector === undefined && perm === undefined) break;
        const who = perm?.name ?? 'Matching creatures';
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description:
            effect.rule === 'damageByToughness'
              ? `${who}: combat damage equal to toughness this turn`
              : `${who}: can attack as though without defender this turn`,
          targetCardIds: perm === undefined ? [] : [perm.cardId],
          ...(perm === undefined ? {} : { targetObjectIds: [perm.id] }),
          ...(effect.selector === undefined
            ? {}
            : {
                combatRuleFor: {
                  selector: effect.selector,
                  sourceCardId: source.cardId,
                  controllerId: controller.id,
                },
              }),
          kind: 'combatRule',
          combatRule: effect.rule,
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'cantBeBlockedEachChosen': {
        const chosen = legalChosenPermanents(effect.targetSlot);
        if (chosen.length > 0 && effect.exceptBy !== undefined) {
          (ctx.state.blockRestrictions ??= []).push({
            id: `br-${ctx.state.nextObjectNum++}`,
            controllerId: controller.id,
            objectIds: [],
            attackerIds: chosen.map((permanent) => permanent.id),
            onlyBy: effect.exceptBy,
            sourceCardId: source.cardId,
            expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
          });
          for (const permanent of chosen)
            emit(ctx, 'cantBeBlockedExceptBy', { source: source.name, target: permanent.name });
        } else if (chosen.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${chosen.map((permanent) => permanent.name).join(', ')} can't be blocked this turn`,
            targetCardIds: chosen.map((permanent) => permanent.cardId),
            kind: 'cantBeBlocked',
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        break;
      }
      case 'grantKeywordUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} gains ${effect.keyword} until end of turn`,
          targetCardIds: [perm.cardId],
          kind: 'grantKeyword',
          keyword: effect.keyword,
          timestamp: ctx.state.nextTimestamp++,
        });
        emit(ctx, 'grantKeyword', {
          source: source.name,
          target: perm.name,
          keyword: effect.keyword,
        });
        break;
      }
      case 'addSubtypesUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} becomes ${effect.subtypes.join(' ')} in addition to its other types until end of turn`,
          targetCardIds: [perm.cardId],
          targetObjectIds: [perm.id],
          kind: 'addTypes',
          addSubtypes: [...effect.subtypes],
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'pumpEachUntilEot': {
        const except =
          effect.exceptTriggerObject === true
            ? (scope.triggerObjectId ?? scope.eventObjectId)
            : undefined;
        const affected = affectedBy(ctx, source, effect.selector, scope.eventPlayerId).filter(
          (perm) => except === undefined || perm.id !== except,
        );
        const power = amountOf(effect.power);
        const toughness = amountOf(effect.toughness);
        if (effect.timesControllerPoison === true) {
          // Each player's creatures get their own amount, all fixed now (CR 611.2c).
          for (const player of playersInApnapOrder(ctx)) {
            const theirs = affected.filter((perm) => perm.controllerId === player.id);
            const times = player.poisonCounters;
            if (theirs.length === 0 || times === 0) continue;
            ctx.state.effects.push({
              id: `eff-${ctx.state.nextObjectNum++}`,
              sourceId: source.cardId,
              description: describeMassEffect(
                theirs,
                `get ${signed(power * times)}/${signed(toughness * times)}`,
              ),
              targetCardIds: theirs.map((perm) => perm.cardId),
              kind: 'ptDelta',
              power: power * times,
              toughness: toughness * times,
              timestamp: ctx.state.nextTimestamp++,
            });
          }
          break;
        }
        const clause = `get ${signed(power)}/${signed(toughness)}`;
        if (affected.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(affected, clause),
            targetCardIds: affected.map((p) => p.cardId),
            kind: 'ptDelta',
            power,
            toughness,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        emit(ctx, 'pump', {
          source: source.name,
          targets: affected.map((p) => p.name),
          power,
          toughness,
        });
        break;
      }
      case 'pumpSharingCreatureTypeUntilEot': {
        const own = sourcePermanent();
        const subtypes =
          own === undefined
            ? source.lastKnownFacts?.candidate.subtypes
            : computeCharacteristics(ctx, own).subtypes;
        const types = (subtypes ?? []).filter((type) => CREATURE_TYPES.includes(type));
        const affected = ctx.state.battlefield.filter((perm) => {
          if (perm === own) return true;
          if (perm.controllerId !== controller.id) return false;
          const chars = computeCharacteristics(ctx, perm);
          return (
            chars.types.includes('Creature') && chars.subtypes.some((type) => types.includes(type))
          );
        });
        if (affected.length === 0) break;
        const fixed = {
          sourceId: source.cardId,
          targetCardIds: affected.map((perm) => perm.cardId),
          targetObjectIds: affected.map((perm) => perm.id),
        };
        ctx.state.effects.push(
          {
            ...fixed,
            id: `eff-${ctx.state.nextObjectNum++}`,
            description: describeMassEffect(
              affected,
              `get ${signed(effect.power)}/${signed(effect.toughness)}`,
            ),
            kind: 'ptDelta',
            power: effect.power,
            toughness: effect.toughness,
            timestamp: ctx.state.nextTimestamp++,
          },
          {
            ...fixed,
            id: `eff-${ctx.state.nextObjectNum++}`,
            description: describeMassEffect(affected, 'gain an ability'),
            kind: 'grantAbility',
            ability: effect.ability,
            timestamp: ctx.state.nextTimestamp++,
          },
        );
        break;
      }
      case 'grantKeywordEachUntilEot': {
        const affected = affectedBy(ctx, source, effect.selector);
        if (affected.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(affected, `gain ${effect.keyword}`),
            targetCardIds: affected.map((p) => p.cardId),
            kind: 'grantKeyword',
            keyword: effect.keyword,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        emit(ctx, 'grantKeyword', {
          source: source.name,
          targets: affected.map((p) => p.name),
          keyword: effect.keyword,
        });
        break;
      }
      case 'grantAbilityEachUntilEot': {
        // The affected set is fixed at resolution (CR 611.2c), each object as it is now: one that
        // later becomes a new object (CR 400.7) loses the grant.
        const affected = affectedBy(ctx, source, effect.selector);
        if (affected.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(affected, 'gain an ability'),
            targetCardIds: affected.map((p) => p.cardId),
            targetObjectIds: affected.map((p) => p.id),
            kind: 'grantAbility',
            ability: effect.ability,
            timestamp: ctx.state.nextTimestamp++,
          });
        break;
      }
      case 'loseKeywordsEachUntilEot': {
        const only = effect.target === undefined ? null : ref(effect.target);
        const chosen = only === null ? undefined : findPermanent(ctx, only);
        const affected =
          effect.selector !== undefined
            ? affectedBy(ctx, source, effect.selector)
            : chosen === undefined
              ? []
              : [chosen];
        const lost = effect.keywords.join(' and ');
        if (affected.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(affected, `lose ${lost}`),
            targetCardIds: affected.map((p) => p.cardId),
            targetObjectIds: affected.map((p) => p.id),
            kind: 'loseKeywords',
            lostKeywords: [...effect.keywords],
            timestamp: ctx.state.nextTimestamp++,
          });
        } else noop(ctx, 'loseKeywordsEachUntilEot', 'nothingQualifies');
        emit(ctx, 'loseKeywords', {
          source: source.name,
          targets: affected.map((p) => p.name),
          keywords: [...effect.keywords],
        });
        break;
      }
      case 'rewriteUntilEot': {
        const { target, selector, controlledBy, op: _op, ...rewrite } = effect;
        let affected: EnginePermanent[];
        if (target !== undefined) {
          const id = ref(target);
          const permanent = id === null ? undefined : findPermanent(ctx, id);
          affected = permanent === undefined ? [] : [permanent];
        } else {
          affected = selector === undefined ? [] : affectedBy(ctx, source, selector);
          if (controlledBy !== undefined) {
            const playerId = ref(controlledBy);
            affected = affected.filter((permanent) => permanent.controllerId === playerId);
          }
        }
        if (affected.length === 0) {
          noop(ctx, 'rewriteUntilEot', target === undefined ? 'nothingQualifies' : 'objectGone');
          break;
        }
        const changes = [
          ...(rewrite.loseAbilities === true ? ['lose all abilities'] : []),
          ...(rewrite.creatureTypes === undefined
            ? []
            : [`become ${rewrite.creatureTypes.join(' ')}`]),
          ...(rewrite.power === undefined
            ? []
            : [`have base power and toughness ${rewrite.power}/${rewrite.toughness}`]),
        ].join(', ');
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: describeMassEffect(affected, changes),
          targetCardIds: affected.map((p) => p.cardId),
          targetObjectIds: affected.map((p) => p.id),
          kind: 'rewrite',
          rewrite,
          timestamp: ctx.state.nextTimestamp++,
        });
        emit(ctx, 'rewriteCharacteristics', {
          source: source.name,
          targets: affected.map((p) => p.name),
          changes,
        });
        break;
      }
      case 'denyKeywordsEachUntilEot': {
        const affected = affectedBy(ctx, source, effect.selector);
        const lost = effect.keywords.join(' and ');
        if (affected.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(affected, `lose ${lost} and can't have ${lost}`),
            targetCardIds: affected.map((p) => p.cardId),
            targetObjectIds: affected.map((p) => p.id),
            kind: 'denyKeywords',
            deniedKeywords: [...effect.keywords],
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        emit(ctx, 'denyKeywords', {
          source: source.name,
          targets: affected.map((p) => p.name),
          keywords: [...effect.keywords],
        });
        break;
      }
      case 'grantKeywordToAttackGroupUntilEot': {
        const group = (scope.attackGroupIds ?? [])
          .map((id) => findPermanent(ctx, id))
          .filter((p): p is EnginePermanent => p !== undefined);
        if (group.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(group, `gain ${effect.keyword}`),
            targetCardIds: group.map((p) => p.cardId),
            kind: 'grantKeyword',
            keyword: effect.keyword,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        emit(ctx, 'grantKeyword', {
          source: source.name,
          targets: group.map((p) => p.name),
          keyword: effect.keyword,
        });
        break;
      }
      case 'putCountersOnCreatureOfChoice': {
        const candidates = ctx.state.battlefield.filter(
          (perm) =>
            (effect.anyPlayers === true || perm.controllerId === controller.id) &&
            isCreaturePermanent(ctx, perm) &&
            (effect.filter === undefined || matchesSelector(ctx, perm, effect.filter, source)),
        );
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: choose a creature${effect.anyPlayers === true ? '' : ' you control'} to put ${countersLabel(amountOf(effect.count), effect.counter)} on`,
          cards: candidates,
          type: 'putCounters',
          verb: 'Choose',
        });
        if (chosen !== null)
          yield* addCounters(ctx, source, chosen, effect.counter, amountOf(effect.count));
        break;
      }
      case 'returnBlockedCreatureAtEndOfCombat': {
        const blockedId = scope.blockedObjectId;
        const blocked = blockedId === undefined ? undefined : findPermanent(ctx, blockedId);
        if (blocked === undefined) break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: controller.id,
          targetId: blocked.cardId,
          targetObjectId: blocked.id,
          when: 'endOfCombat',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'returnToHand', target: 'triggerObject' }],
            description: "Return that creature to its owner's hand at end of combat",
          },
          expiry: 'onFire',
        });
        break;
      }
      case 'grantProtectionUntilEot': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent !== undefined) grantProtection(ctx, source, [permanent], effect.qualities);
        break;
      }
      case 'grantProtectionEachUntilEot': {
        const from: ProtectionQuality[] =
          effect.chosenColor === true
            ? [
                yield* chooseProtection(
                  controller.id,
                  `${source.name}: choose a color to give protection from.`,
                  ALL_COLORS,
                ),
              ]
            : effect.colorsOf === undefined
              ? effect.colors
              : colorsOf(
                  ctx,
                  ctx.state.battlefield.find((perm) => perm.id === ref(effect.colorsOf!)),
                );
        if (from.length === 0) break;
        // Same shape as `grantKeywordEachUntilEot`; the affected set is fixed at resolution
        // (CR 611.2c), so a creature that enters afterwards is not protected.
        grantProtection(ctx, source, affectedBy(ctx, source, effect.selector), from);
        break;
      }
      case 'grantChosenColorProtectionUntilEot': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent === undefined) break;
        const from = yield* chooseProtection(
          controller.id,
          `Choose a ${effect.choose === 'cardType' ? 'card type' : 'color'} for ${permanent.name}'s protection.`,
          effect.choose === 'cardType'
            ? (Object.keys(PROTECTED_CARD_TYPES) as ProtectionQuality[])
            : [...ALL_COLORS, ...(effect.or ?? [])],
        );
        grantProtection(ctx, source, [permanent], [from]);
        break;
      }
      case 'changeSingleTarget': {
        const entry = ctx.state.stack.find((candidate) => candidate.id === ref(effect.target));
        if (entry !== undefined) yield* changeSingleStackTarget(ctx, entry, controller.id);
        break;
      }
      case 'changeTargetToSource': {
        const entry = ctx.state.stack.find((candidate) => candidate.id === ref(effect.target));
        // A source that left the battlefield is a new object, or none (CR 400.7).
        if (entry !== undefined && source.id !== undefined && findPermanent(ctx, source.id))
          yield* changeStackTargetTo(ctx, entry, controller.id, source.id);
        break;
      }
      case 'gainControlOfSpell': {
        const entry = ctx.state.stack.find((candidate) => candidate.id === ref(effect.target));
        if (entry === undefined) break;
        // Its controller changes, never its owner (CR 108.3): a permanent spell resolves under the
        // new controller (CR 608.3), an instant or sorcery still goes to its owner's graveyard.
        entry.controllerId = controller.id;
        emit(ctx, 'gainControl', { target: entry.description, source: source.name }, controller.id);
        if (effect.newTargets === true)
          yield* chooseNewStackTargets(ctx, entry, controller.id, source.name);
        break;
      }
      case 'taxEachChosenSpell': {
        const cost = { ...emptyCost(), generic: Math.max(0, amountOf(effect.amount)) };
        for (const id of chosenReferents(effect.targetSlot))
          yield* counterUnlessPays(ctx, source, id, { kind: 'mana', cost });
        break;
      }
      case 'moveAnyNumberOfCounters':
      case 'exileForOwnerToPlay':
      case 'exileEachChosenReturnStronger':
      case 'addManaAtNextMain':
      case 'phaseOutAnyOfChosen':
      case 'searchDifferentNamesAtRandom':
        yield* resolveInstantAct(ctx, source, controller, effect, {
          amount: amountOf,
          target: (at) => {
            const id = ref(at);
            return id === null ? undefined : findPermanent(ctx, id);
          },
          chosen: (slot) =>
            legalChosenPermanents(slot).flatMap((one) => findPermanent(ctx, one.id) ?? []),
        });
        break;
      case 'swapForRevealed':
      case 'exileEachRevealLater':
      case 'replaceNextGameLoss':
      case 'rollToReturnCards':
      case 'turnTargetFaceUp':
      case 'returnWithCostCardAtUpkeep':
      case 'bounceKeepingAttachments':
      case 'twoFaceDownPiles':
      case 'secretVoteToStun':
      case 'mayAttachEach':
      case 'castSeveralFree':
      case 'exileEachChosenCloakTops':
      case 'cloakTargetAmongTops':
      case 'eventPlayerShufflesOwnCreature':
        yield* resolveInstantTrade(ctx, source, controller, effect, {
          target: ref,
          chosen: (slot) =>
            legalChosenPermanents(slot).flatMap((one) => findPermanent(ctx, one.id) ?? []),
          matching: (selector) => affectedBy(ctx, source, selector),
          destroy: (permanents) => destroySimultaneously(ctx, source, permanents, false),
          eventPlayer: () => ref('eventPlayer') as unknown as PlayerId | null,
          costCardId: scope.sacrificedCardId,
        });
        break;
      case 'redirectDamageThisTurn':
      case 'gambleNextDamage':
      case 'eachPlayerReturnsFromGraveyard':
      case 'temptWithCopies':
      case 'bidLifeToCounter':
      case 'chooseVotesThisTurn':
      case 'packStrike':
      case 'flickerHostWithAuras':
      case 'returnHostWithAuras':
      case 'targetToOwnersLibraryEnd':
      case 'attackedOnlyByUntilYourTurn':
      case 'eachDealsPowerTo':
        yield* resolveBargain(ctx, source, controller, effect, {
          target: ref,
          matching: (selector) => affectedBy(ctx, source, selector),
          counter: (id) => counterStackObject(ctx, source, id),
          copy: (spell, playerId) => copySpellOnStack(ctx, spell, playerId, source.name, true),
          hostId: () => {
            const self = sourceObjectState(ctx, scope);
            return self !== undefined && 'attachedTo' in self ? self.attachedTo : null;
          },
        });
        break;
      case 'eventPlayerMay':
      case 'exchangeSharingCardType':
      case 'exileCrewOfSource':
      case 'cantBeAttackedThisTurn':
      case 'mustBlockTriggerObject':
      case 'creaturesCantBeTargetedThisTurn':
      case 'holdBackWhileYouControlSource':
      case 'chosenPlayersDraw':
      case 'playerExilesTopToPlay':
      case 'sacrificeIfYours':
        yield* resolveRelicAct(ctx, source, controller, effect, {
          run: (effects) => runWith(effects),
          ref,
          amount: amountOf,
          players: (slot) =>
            chosenReferents(slot).flatMap(
              (id) => ctx.state.players.find((player) => player.id === id && !player.hasLost) ?? [],
            ),
          exchange: (first, second) => {
            if (first.controllerId === second.controllerId) return;
            const [toFirst, toSecond] = [second.controllerId, first.controllerId];
            changeController(ctx, first, toFirst);
            changeController(ctx, second, toSecond);
            for (const [perm, newController] of [
              [first, toFirst],
              [second, toSecond],
            ] as const)
              emit(ctx, 'gainControl', { source: source.name, target: perm.name, newController });
          },
          exiled: (permanents, cards) => {
            noteExiled(permanents);
            noteExiledCards(cards);
          },
        });
        break;
      case 'exileCastThenKindred':
      case 'exileCastThenCopyLinked':
      case 'exileTopsThenCastFree':
      case 'shuffleAwayThenCast':
      case 'takeCopyAndScramble':
      case 'reselectAtRandom':
      case 'borrowHandThisTurn':
      case 'returnExiledToHand':
      case 'boundToYouWhileCounter':
      case 'createTokenSizedByCounters':
      case 'blessPaidSpell':
      case 'ifColorsSpent':
      case 'attachSourceToOneOfYours':
        yield* resolveFinalAct(ctx, source, controller, effect, {
          ref,
          chosen: (slot) => chosenReferents(slot),
          eventPlayer: () => drawRecipient('eventPlayer'),
          linkedSource: () => sourceObjectState(ctx, scope),
          source: sourcePermanent,
          colorsSpent: scope.manaColorsSpent ?? [],
          copy: (spell) => copySpellOnStack(ctx, spell, controller.id, source.name, false),
          exiled: noteExiledCards,
          run: (effects) => runWith(effects),
        });
        break;
      case 'taxBlocksThisTurn': {
        const history = (ctx.state.turnHistory ??= {});
        const tax = Math.max(0, amountOf(effect.amount));
        history.blockTax = (history.blockTax ?? 0) + tax;
        emit(ctx, 'blockTax', { source: source.name, amount: tax }, controller.id);
        break;
      }
      case 'lookAtFaceDownCreatures': {
        const targetId = ref(effect.target);
        const player = ctx.state.players.find(({ id }) => id === targetId);
        if (player === undefined || player.hasLost || player.id === controller.id) break;
        const count = lookAtFaceDownCreatures(ctx, controller.id, player.id);
        // The look is private (CR 701.20a): the event names no card.
        if (count > 0)
          emit(
            ctx,
            'lookAtFaceDown',
            { player: controller.id, target: player.id, count },
            controller.id,
          );
        break;
      }
      case 'gambleTriggerObject':
      case 'nextAttackThisTurn':
      case 'exileRandomOpponentsTop':
      case 'tapLandsSharingMana':
      case 'opposingPermanentsGainAgainstYou':
      case 'creaturesShareKeywords':
        yield* resolveLastAct(ctx, source, controller, effect, {
          triggerObject: () => {
            const id = ref('triggerObject');
            return id === null ? undefined : findPermanent(ctx, id);
          },
          departed: () => scope.triggerObjectFacts,
          matching: (selector) => affectedBy(ctx, source, selector),
        });
        break;
      case 'exiledCardToGraveyard':
      case 'dealDamageToDamaged':
      case 'exchangeSpellAndPermanent':
      case 'exileOpponentsGraveyardsThen':
      case 'rollPlanarDie':
        yield* resolveClosingAct(ctx, source, controller, effect, {
          target: ref,
          amount: amountOf,
          chooseNewTargets: (spell) =>
            chooseNewStackTargets(ctx, spell, spell.controllerId, source.name),
          damaged: scope.triggerObjectId ?? scope.eventPlayerId,
        });
        break;
      case 'additionalEndStep':
      case 'attachChosenThenReflexive':
      case 'destroyThenAmass':
      case 'detainEach':
      case 'eachPlayerGetsGoadedToken':
      case 'exileCreatedWhenSourceLeaves':
      case 'exileTopPlayableWhileControlled':
      case 'grantAbilityWhileCounter':
      case 'grantKeywordWhileYouControl':
      case 'moreCountersOnCastSpell':
      case 'returnAfterResolving':
      case 'returnCardToHand':
      case 'revealToHandOrBattlefield':
      case 'sacrificeCreatedUnlessEnergy':
      case 'sacrificeUnlessEnergy':
      case 'shuffleExiledIntoLibrary':
      case 'takeManifestLeftover':
        yield* resolveCreatureAct(ctx, source, controller, effect, {
          run: (effects, more) =>
            executeAbility(
              ctx,
              more?.as === undefined ? source : { ...source, controllerId: more.as as PlayerId },
              { ...ability, effects },
              targets,
              triggerObjectCardId,
              extraScope,
              countTargets,
              divisionAmounts,
            ),
          ref,
          amount: amountOf,
          source: sourcePermanent,
          permanents: legalChosenPermanents,
          created: createdSoFar,
          eventGroup: scope.eventGroupIds ?? [],
        });
        break;
      case 'borrowCreatureToAttack':
      case 'castTargetFromGraveyardPaying':
      case 'damageChosenUnlessController':
      case 'doubleDamageToEventPlayerUntilYourTurn':
      case 'exileTopToPlayThenReflexive':
      case 'silenceWhileSourceRemains':
      case 'suspendCastSpell':
      case 'targetPlayerCopiesTriggerObject':
        yield* resolveNamedAct(ctx, source, controller, effect, {
          run: (effects) => runWith(effects),
          ref,
          amount: amountOf,
          chosen: legalChosenPermanents,
        });
        break;
      case 'attackRandomOpponent':
      case 'burnPerExiled':
      case 'changeChosenWhileCounter':
      case 'exileChosenThenCastRandomCopy':
      case 'exileFromHandForetold':
      case 'exileTopHiddenFreeWhileHere':
      case 'exileTopsHiddenThenCastOne':
      case 'exileTopsPlayOrBurn':
      case 'giveAwayThenReflexive':
      case 'grantHarmonizeUntilEot':
      case 'mayTurnOneFaceUp':
      case 'sacrificesFeedCastSpell':
      case 'shieldIntoCounters':
      case 'shuffleCycledOrEnter':
      case 'suspendSourceThenChosen':
      case 'watchOpponentsNextTurn':
        yield* resolveCreatureFeat(ctx, source, controller, effect, {
          run: (effects) => runWith(effects),
          ref,
          amount: amountOf,
          source: sourcePermanent,
          linkedSource: () => sourceObjectState(ctx, scope),
          permanents: legalChosenPermanents,
          cards: (slot) =>
            chosenReferents(slot).flatMap((id) => {
              const card = findCardInAnyGraveyard(ctx, id);
              return card === undefined ? [] : [card];
            }),
        });
        break;
      case 'becomeNight':
      case 'castChosenCardsThenCopy':
      case 'exileTopsForArtifact':
      case 'exileTopsOnePerType':
      case 'mustBeBlockedThisTurn':
      case 'mustBlockTriggerObjectThisCombat':
      case 'opponentsExileToPlay':
      case 'pacifyWhileSourceRemains':
        yield* resolveEpilogueAct(ctx, source, controller, effect, {
          ref,
          x: scope.x ?? 0,
          permanents: legalChosenPermanents,
          cards: (slot) =>
            chosenReferents(slot).flatMap((id) => {
              const card = findCardInAnyGraveyard(ctx, id);
              return card === undefined ? [] : [card];
            }),
          copySpell: (spell) => copySpellOnStack(ctx, spell, controller.id, source.name, true),
        });
        break;
      case 'becomeCopyOfEventCard':
      case 'preventCombatDamageToYouThisCombat':
      case 'exileChosenCards':
      case 'planarEvent':
      case 'putCounterOnRingBearer':
      case 'putSameCountersOnSource':
      case 'suspectOrExile':
        yield* resolveFinaleAct(ctx, source, controller, effect, {
          permanents: legalChosenPermanents,
          source: sourcePermanent,
          countersPut: scope.countersPut,
          cards: (slot) =>
            chosenReferents(slot).flatMap((id) => {
              const card = findCardInAnyGraveyard(ctx, id);
              return card === undefined ? [] : [card];
            }),
          cardsThatLeft: scope.cardsThatLeft,
          addCounters: (perm, counter, count) => addCounters(ctx, source, perm, counter, count),
        });
        break;
      case 'castableAsAdventure':
      case 'changeChosenWhileSourceRemains':
      case 'copyChosenTypesLoyaltyThisTurn':
      case 'counterAbilitiesThenSilence':
      case 'exileFromGraveyardThen':
      case 'exileThenCopyRemembered':
      case 'exileTopsHiddenWhileYouControl':
      case 'exileTopsPerAttackedPlayer':
      case 'swapSourceForCastSpell':
      case 'voteFellowshipOrAid':
        yield* resolveCodaAct(ctx, source, controller, effect, {
          run: (effects) => runWith(effects),
          permanents: legalChosenPermanents,
          chosen: chosenReferents,
          source: sourcePermanent,
          cards: (slot) =>
            chosenReferents(slot).flatMap((id) => {
              const card = findCardInAnyGraveyard(ctx, id);
              return card === undefined ? [] : [card];
            }),
          chooseNewTargets: (spell) =>
            chooseNewStackTargets(ctx, spell, spell.controllerId, source.name),
        });
        break;
      case 'backupGrant':
      case 'castCopyOfDrawnCard':
      case 'copyForEveryOther':
      case 'empowerJace':
      case 'mayCollectEvidenceX':
      case 'searchThenOwnerNames':
      case 'takeOpponentsTokensThisTurn':
        yield* resolveCurtainAct(ctx, source, controller, effect, {
          target: ref,
          queueCopy: (original) =>
            original.kind === 'spell'
              ? queueSpellCopy(ctx, original, controller.id)
              : queueAbilityCopy(ctx, stackAbilitySnapshot(original), controller.id),
          amount: amountOf,
          addCounters: (perm, counter, count) => addCounters(ctx, source, perm, counter, count),
          eventPlayer: scope.eventPlayerId,
        });
        break;
      case 'damageEachChosenThen': {
        const amount = amountOf(effect.amount);
        const earlier = ctx.damagedThisWay;
        const damaged = (ctx.damagedThisWay = new Set<ObjectId>());
        for (const perm of legalChosenPermanents(effect.targetSlot))
          yield* dealDamageToObject(ctx, source, perm.id, amount);
        if (earlier === undefined) delete ctx.damagedThisWay;
        else ctx.damagedThisWay = earlier;
        for (let i = 0; i < damaged.size; i++) yield* runWith(effect.then, {});
        break;
      }
      case 'drawThenEach': {
        // A draw replaced by dredge is no draw, though a card reaches the hand.
        const drawn = yield* drawCards(ctx, controller, amountOf(effect.count));
        for (let i = 0; i < drawn; i++) yield* runWith(effect.then, {});
        break;
      }
      case 'drawThenDiscardDrawn': {
        // A draw replaced by dredge is no draw, though a card reaches the hand.
        const drawn = yield* drawCards(ctx, controller, amountOf(effect.count));
        if (drawn > 0) yield* runWith([{ op: 'discard', count: drawn }], {});
        break;
      }
      case 'shieldEachThisTurn': {
        const {
          resolvingStackObject: _stackObject,
          resolutionTargets: _targets,
          ...effectSource
        } = source;
        // The permanents are fixed as this resolves, so each has a shield of its own.
        for (const perm of selectPermanents(ctx, effect.selector, source))
          ctx.state.damageShields.push({
            id: `shield-${ctx.state.nextObjectNum++}`,
            effectSource,
            object: { id: perm.id, dealtTo: true, dealtBy: false },
            controllerId: controller.id,
          });
        break;
      }
      case 'convokersConnive':
        for (const id of source.resolvingStackObject?.card?.convokedByIds ?? []) {
          const conniver = findPermanent(ctx, id);
          if (conniver !== undefined)
            yield* connivePermanent(conniver, playerById(ctx, conniver.controllerId), 1);
        }
        break;
      case 'grantKeywordToBlockedBy': {
        const id = ref(effect.target);
        const blocker = id === null ? undefined : findPermanent(ctx, id);
        if (blocker === undefined) break;
        const blocked = ctx.state.battlefield.filter((perm) =>
          perm.blockedByOrdered.includes(blocker.id),
        );
        if (blocked.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(blocked, `gain ${effect.keyword}`),
            targetCardIds: blocked.map((perm) => perm.cardId),
            targetObjectIds: blocked.map((perm) => perm.id),
            kind: 'grantKeyword',
            keyword: effect.keyword,
            timestamp: ctx.state.nextTimestamp++,
          });
        break;
      }
      case 'destroyAndTrimHand': {
        const id = ref(effect.target);
        const perm = id === null ? undefined : findPermanent(ctx, id);
        if (perm === undefined) break;
        const holder = playerById(ctx, perm.controllerId);
        yield* runWith([{ op: 'destroy', target: effect.target }], {});
        const extra = holder.hand.length - amountOf(effect.keep);
        for (let i = 0; i < extra; i++) {
          const card = yield* chooseCard(ctx, {
            player: holder.id,
            prompt: `${source.name}: choose a card in your hand to exile${pickOf(i, extra)}`,
            cards: holder.hand,
            type: 'exile',
            verb: 'Exile',
          });
          if (card === null) break;
          yield* moveObject(ctx, card, { zone: 'exile' });
        }
        break;
      }
      case 'chooseNewTargets': {
        const entry = ctx.state.stack.find((candidate) => candidate.id === ref(effect.target));
        if (entry !== undefined)
          yield* chooseNewStackTargets(ctx, entry, controller.id, source.name);
        break;
      }
      case 'phaseOutAndProtectControllerUntilNextTurn':
        phaseOutControlledPermanents(ctx, controller.id);
        (ctx.state.playerProtectionUntilNextTurn ??= {})[controller.id] = ctx.state.turnNumber;
        emit(ctx, 'playerProtectionUntilNextTurn', { player: controller.id });
        break;
      case 'controllerProtectionFromEverythingUntilNextTurn':
        (ctx.state.playerProtectionFromEverythingUntilNextTurn ??= {})[controller.id] =
          ctx.state.turnNumber;
        emit(ctx, 'playerProtectionUntilNextTurn', { player: controller.id });
        break;
      case 'phaseOutEachChosen':
        // Each object phases in during its controller's untap step (CR 702.26b). The targets
        // are "you control", so that is this spell's controller.
        phaseOutPermanents(
          ctx,
          legalChosenPermanents(effect.targetSlot).flatMap((chosen) => {
            const perm = findPermanent(ctx, chosen.id);
            return perm === undefined ? [] : [perm.id];
          }),
          controller.id,
        );
        break;
      case 'prohibitSpellsThisTurn':
        if (effect.noncreature === true) {
          const named = effect.player === undefined ? null : ref(effect.player);
          const prohibited = { ...(ctx.state.noncreatureSpellsProhibitedPlayers ?? {}) };
          const affected = ctx.state.players.filter(
            (player) =>
              !player.hasLost &&
              (effect.player !== undefined
                ? player.id === named
                : effect.who !== 'opponents' || player.id !== controller.id),
          );
          if (effect.untilYourNextTurn === true)
            (ctx.state.noncreatureSpellBans ??= []).push(
              ...affected.map((player) => ({
                playerId: player.id,
                expires: {
                  kind: 'untilNextTurn' as const,
                  playerId: controller.id,
                  setTurn: ctx.state.turnNumber,
                },
              })),
            );
          else {
            for (const player of affected) prohibited[player.id] = ctx.state.turnNumber;
            ctx.state.noncreatureSpellsProhibitedPlayers = prohibited;
          }
          emit(ctx, 'spellCastingProhibited', {
            turn: ctx.state.turnNumber,
            players: affected.map((player) => player.id),
            noncreature: true,
          });
          break;
        }
        if (effect.player !== undefined) {
          const playerId = ref(effect.player);
          const prohibitedPlayer = ctx.state.players.find((player) => player.id === playerId);
          if (prohibitedPlayer === undefined || prohibitedPlayer.hasLost) break;
          ctx.state.spellsProhibitedPlayers = {
            ...(ctx.state.spellsProhibitedPlayers ?? {}),
            [prohibitedPlayer.id]: ctx.state.turnNumber,
          };
          emit(ctx, 'spellCastingProhibited', {
            turn: ctx.state.turnNumber,
            players: [prohibitedPlayer.id],
          });
          break;
        }
        if (effect.who === 'opponents') {
          // The affected players are fixed as it resolves (CR 611.2c).
          const prohibited = { ...(ctx.state.spellsProhibitedPlayers ?? {}) };
          for (const opponent of opponentsOf(ctx, controller.id))
            prohibited[opponent.id] = ctx.state.turnNumber;
          ctx.state.spellsProhibitedPlayers = prohibited;
          emit(ctx, 'spellCastingProhibited', {
            turn: ctx.state.turnNumber,
            players: opponentsOf(ctx, controller.id).map((opponent) => opponent.id),
          });
          break;
        }
        ctx.state.spellsProhibitedTurn = ctx.state.turnNumber;
        emit(ctx, 'spellCastingProhibited', { turn: ctx.state.turnNumber });
        break;
      case 'controllerHexproofUntilEot':
        for (const player of effect.everyone === true ? playersInApnapOrder(ctx) : [controller]) {
          (ctx.state.playerHexproofTurn ??= {})[player.id] = ctx.state.turnNumber;
          emit(ctx, 'playerHexproof', { player: player.id, turn: ctx.state.turnNumber });
        }
        break;
      case 'hexproofFromColorsUntilEot': {
        if (effect.you)
          (ctx.state.hexproofFromColors ??= []).push({
            playerId: controller.id,
            colors: effect.colors,
          });
        const shielded = selectPermanents(ctx, effect.selector, source);
        if (shielded.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(shielded, 'gain hexproof from colors'),
            targetCardIds: shielded.map((perm) => perm.cardId),
            targetObjectIds: shielded.map((perm) => perm.id),
            kind: 'grantHexproofFrom',
            hexproofFrom: effect.colors,
            timestamp: ctx.state.nextTimestamp++,
          });
        break;
      }
      case 'chosenOpponentDraws': {
        const chosen = yield* chooseOpponentForSharedEffect(
          ctx,
          source,
          controller.id,
          `to draw ${effect.count === 1 ? 'a card' : `${effect.count} cards`}`,
        );
        if (chosen !== null) yield* drawCards(ctx, playerById(ctx, chosen), effect.count);
        break;
      }
      case 'exileSpellAndPlot': {
        const target = ref(effect.target);
        const index = ctx.state.stack.findIndex((entry) => entry.id === target);
        const entry = ctx.state.stack[index];
        if (entry === undefined || entry.kind !== 'spell') break;
        // Exiling is not countering. A copy disappears and provides no plotted card.
        ctx.state.stack.splice(index, 1);
        if (entry.card !== null) {
          const exiled = yield* moveObject(ctx, entry.card, { zone: 'exile' });
          if (exiled !== null && exiled.zone === 'exile') exiled.plottedTurn = ctx.state.turnNumber;
        }
        emit(ctx, 'exileSpell', {
          name: entry.description,
          source: source.name,
          plotted:
            entry.card !== null &&
            ctx.state.exile.some(
              (card) =>
                card.cardId === entry.card!.cardId && card.plottedTurn === ctx.state.turnNumber,
            ),
        });
        break;
      }
      case 'returnSpellToOwnerHand': {
        const target = ref(effect.target);
        const index = ctx.state.stack.findIndex((entry) => entry.id === target);
        const entry = ctx.state.stack[index];
        if (entry === undefined || entry.kind !== 'spell') break;
        ctx.state.stack.splice(index, 1);
        if (entry.card !== null) yield* moveObject(ctx, entry.card, { zone: 'hand' });
        emit(ctx, 'returnSpell', { name: entry.description, source: source.name });
        break;
      }
      case 'dealDamage': {
        const t = ref(effect.target);
        if (t === null) break;
        const damageSource = effect.source === undefined ? source : damageSourceOf(effect.source);
        if (damageSource === undefined) break;
        const amount = amountOf(effect.amount);
        const struck = effect.excessToController === undefined ? undefined : findPermanent(ctx, t);
        const dealer =
          damageSource.id === undefined ? undefined : findPermanent(ctx, damageSource.id);
        if (
          struck === undefined ||
          (effect.excessToController === 'ifTrample' &&
            (dealer === undefined || !hasKeyword(ctx, dealer, 'trample')))
        ) {
          const before = ctx.state.damageDealtToPlayersThisTurn[t as PlayerId] ?? 0;
          yield* dealDamageToObject(ctx, damageSource, t, amount);
          if (
            effect.noLifeGainForRestOfGame === true &&
            (ctx.state.damageDealtToPlayersThisTurn[t as PlayerId] ?? 0) > before
          )
            ctx.state.lifeGainProhibitedPlayers = [
              ...new Set([...(ctx.state.lifeGainProhibitedPlayers ?? []), t as PlayerId]),
            ];
          break;
        }
        // The division comes before anything modifies the damage (CR 120.4a): what is left once
        // lethal damage is set aside goes to the creature's controller at the same time.
        const deathtouch =
          dealer === undefined
            ? (damageSource.lastKnownDamageKeywords?.includes('deathtouch') ?? false)
            : hasKeyword(ctx, dealer, 'deathtouch');
        const toughness = Math.max(0, effectivePT(ctx, struck).toughness - struck.damageMarked);
        const lethal = struck.damagedByDeathtouch
          ? 0
          : deathtouch
            ? Math.min(1, toughness)
            : toughness;
        const kept = Math.min(amount, lethal);
        const struckController = struck.controllerId;
        yield* dealDamageToObject(ctx, damageSource, t, kept);
        yield* dealDamageToObject(ctx, damageSource, struckController, amount - kept);
        break;
      }
      case 'dealDamageToAttackedDefender': {
        // The attack as it stood when the ability triggered (captured in the trigger scope), even
        // if the attacker has since left combat or the battlefield (Raid Bombardment ruling).
        const attacked = scope.attackDefender;
        if (attacked === undefined) break;
        const damageSource = effect.source === undefined ? source : damageSourceOf(effect.source);
        if (damageSource === undefined) break;
        const amount = amountOf(effect.amount);
        if (attacked.planeswalkerId !== undefined) {
          // Attacking a planeswalker is not attacking its controller (CR 506.2): one that has
          // left the battlefield is dealt nothing (CR 400.7).
          if (findPermanent(ctx, attacked.planeswalkerId) === undefined) break;
          yield* dealDamageToObject(ctx, damageSource, attacked.planeswalkerId, amount);
          break;
        }
        const defender = ctx.state.players.find((player) => player.id === attacked.playerId);
        if (defender === undefined || defender.hasLost) break;
        yield* dealDamageToObject(ctx, damageSource, defender.id, amount);
        break;
      }
      case 'dealDamageUnlessSacrifice': {
        const t = ref(effect.target);
        if (t === null) break;
        const amount = amountOf(effect.amount);
        const targetPlayer = ctx.state.players.find((p) => p.id === t);
        if (targetPlayer === undefined) {
          yield* dealDamageToObject(ctx, source, t, amount);
          break;
        }
        const creatures = ctx.state.battlefield.filter(
          (p) =>
            p.controllerId === targetPlayer.id &&
            canBeSacrificed(ctx, p) &&
            computeCharacteristics(ctx, p).types.includes('Creature'),
        );
        let sacrificed = false;
        if (creatures.length > 0) {
          const outcome = yield {
            decisionType: 'general',
            player: targetPlayer.id,
            prompt: `${source.name} deals ${amount} damage to you unless you sacrifice a creature. Sacrifice a creature?`,
            options: [
              ...creatures.map((c) => ({
                type: 'sacrifice',
                description: `Sacrifice ${c.name}`,
                payload: c.id,
              })),
              { type: 'decline', description: `Don't sacrifice (take ${amount} damage)` },
            ],
          };
          if (outcome.index < creatures.length) {
            const chosen = creatures[outcome.index] as EnginePermanent;
            emit(ctx, 'sacrifice', { name: chosen.name, cardId: chosen.cardId }, targetPlayer.id);
            yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
            sacrificed = true;
          }
        }
        if (!sacrificed) yield* dealDamageToObject(ctx, source, t, amount);
        break;
      }
      case 'dealDamageEachChosen': {
        const amount = amountOf(effect.amount);
        const dealer = effect.source === undefined ? source : damageSourceOf(effect.source);
        if (dealer === undefined) break;
        for (const id of chosenReferents(effect.targetSlot)) {
          yield* dealDamageToObject(ctx, dealer, id, amount);
        }
        break;
      }
      case 'grantKeywordEachChosenUntilEot': {
        const chosen = legalChosenPermanents(effect.targetSlot);
        if (chosen.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(chosen, `gain ${effect.keyword}`),
            targetCardIds: chosen.map((permanent) => permanent.cardId),
            kind: 'grantKeyword',
            keyword: effect.keyword,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        break;
      }
      case 'grantAbilityEachChosenUntilEot': {
        const chosen = legalChosenPermanents(effect.targetSlot);
        if (chosen.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(chosen, 'gain an ability'),
            targetCardIds: chosen.map((permanent) => permanent.cardId),
            // Only these objects have it: a card that returns is a new object (CR 400.7).
            targetObjectIds: chosen.map((permanent) => permanent.id),
            kind: 'grantAbility',
            ability: effect.ability,
            timestamp: ctx.state.nextTimestamp++,
          });
        break;
      }
      case 'cantBlockEachChosenThisTurn': {
        const chosen = legalChosenPermanents(effect.targetSlot);
        if (chosen.length > 0)
          (ctx.state.blockRestrictions ??= []).push({
            id: `br-${ctx.state.nextObjectNum++}`,
            controllerId: controller.id,
            objectIds: chosen.map((permanent) => permanent.id),
            expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
          });
        break;
      }
      case 'untapUpTo': {
        const available = affectedBy(ctx, source, effect.selector).filter(
          (permanent) => permanent.tapped,
        );
        const most = typeof effect.max === 'number' ? effect.max : amountOf(effect.max);
        for (let chosen = 0; chosen < most && available.length > 0; chosen += 1) {
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `${source.name}: choose a permanent to untap, or choose none.`,
            presentationSource: presentedSource(ctx, source),
            options: [
              plainOption({
                type: 'decline',
                description: 'Choose none',
                verb: 'Done',
                role: 'decline',
              }),
              ...available.map((permanent) =>
                cardOption(ctx, permanent, {
                  viewerId: controller.id,
                  type: 'untap',
                  description: `Untap ${permanent.name}`,
                  verb: 'Untap',
                }),
              ),
            ],
          };
          if (outcome.index === 0) break;
          const [permanent] = available.splice(outcome.index - 1, 1);
          if (permanent !== undefined) untapPermanent(ctx, permanent);
        }
        break;
      }
      case 'putCountersEachChosen': {
        const count = amountOf(effect.count);
        const chosen = legalChosenPermanents(effect.targetSlot);
        yield* putCountersTogether(ctx, source, chosen, effect.counter, () => count);
        break;
      }
      case 'pumpEachChosenUntilEot': {
        const power = amountOf(effect.power);
        const toughness = amountOf(effect.toughness);
        for (const chosen of legalChosenPermanents(effect.targetSlot))
          pumpUntilEot(chosen, power, toughness);
        break;
      }
      case 'exileEachChosen': {
        const exiled: EnginePermanent[] = [];
        for (const chosen of legalChosenPermanents(effect.targetSlot)) {
          const perm = findPermanent(ctx, chosen.id);
          if (perm === undefined) continue;
          emit(ctx, 'exile', { target: perm.name, source: source.name });
          exiled.push(perm);
        }
        noteExiled(exiled);
        noteRemovalTargets(exiled);
        const powers = exiled.map((perm) => ({
          controllerId: perm.controllerId,
          power: effectivePT(ctx, perm).power,
        }));
        noteExiledCards(yield* movePermanentsTogether(ctx, exiled, { zone: 'exile' }));
        if (effect.controllersGainPower === true)
          for (const { controllerId, power } of powers)
            yield* gainLife(ctx, playerById(ctx, controllerId), Math.max(0, power));
        break;
      }
      case 'destroyEachChosen': {
        // One instruction destroys them all at once (CR 608.2c, 701.8a).
        const chosenTargets = legalChosenPermanents(effect.targetSlot);
        noteRemovalTargets(chosenTargets);
        const facts = yield* destroySimultaneously(ctx, source, chosenTargets, false);
        scope.destroyedThisWay = facts
          .filter((fact) => !ctx.state.battlefield.some((perm) => perm.id === fact.id))
          .map(({ controllerId, token, creature }) => ({ controllerId, token, creature }));
        removedThisWay = {
          how: 'destroyed',
          objects: facts
            .filter((fact) => !ctx.state.battlefield.some((perm) => perm.id === fact.id))
            .map(({ controllerId, creature, buried }) => ({
              controllerId: controllerId as PlayerId,
              creature,
              buried,
            })),
        };
        break;
      }
      case 'tapEachChosen': {
        for (const permanent of legalChosenPermanents(effect.targetSlot)) {
          if (permanent.tapped) continue;
          permanent.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', permanent);
        }
        break;
      }
      case 'untapEachChosen': {
        for (const permanent of legalChosenPermanents(effect.targetSlot))
          untapPermanent(ctx, permanent);
        break;
      }
      case 'gainControlEachChosen': {
        // The whole set is fixed before anything changes hands (CR 611.2c).
        const taken = legalChosenPermanents(effect.targetSlot);
        const duration = resolveControlChangeDuration(ctx, source, effect.duration);
        if (duration === null) break;
        const taker =
          effect.newController === undefined
            ? source.controllerId
            : (ref(effect.newController) as unknown as PlayerId | null);
        if (taker === null) break;
        for (const permanent of taken) {
          const change = permanent.controllerId !== taker;
          changeController(ctx, permanent, taker, duration);
          if (change)
            emit(ctx, 'gainControl', {
              source: source.name,
              target: permanent.name,
              newController: taker,
            });
        }
        if (effect.untap === true) for (const permanent of taken) untapPermanent(ctx, permanent);
        if (effect.mustBlock === true)
          for (const permanent of taken) permanent.mustBlockThisTurn = true;
        if (effect.grantHaste === true)
          for (const permanent of taken)
            ctx.state.effects.push({
              id: `eff-${ctx.state.nextObjectNum++}`,
              sourceId: source.cardId,
              description: `${permanent.name} gains haste until end of turn`,
              targetCardIds: [permanent.cardId],
              targetObjectIds: [permanent.id],
              kind: 'grantKeyword',
              keyword: 'haste',
              timestamp: ctx.state.nextTimestamp++,
            });
        break;
      }
      case 'tapAndGoadEachChosen': {
        for (const permanent of legalChosenPermanents(effect.targetSlot)) {
          if (!permanent.tapped) {
            permanent.tapped = true;
            queueTriggersForObject(ctx, 'becomesTapped', permanent);
          }
          addGoadRequirement(ctx, permanent, controller.id);
          emit(ctx, 'goad', { target: permanent.name, source: source.name });
        }
        break;
      }
      case 'goadEachChosen':
        for (const permanent of legalChosenPermanents(effect.targetSlot)) {
          addGoadRequirement(ctx, permanent, controller.id);
          emit(ctx, 'goad', { target: permanent.name, source: source.name });
        }
        break;
      case 'blinkEachChosen': {
        // The chosen permanents leave together, then the exiled cards return together (Displace,
        // Illusionist's Stratagem): one departure event (CR 603.10a) and one enters event, so each
        // returning permanent sees the others enter with it. A token ceases to exist in exile.
        const chosen = legalChosenPermanents(effect.targetSlot);
        if (chosen.length === 0) break;
        const cardIds = chosen.map((permanent) => permanent.cardId);
        yield* moveObjects(ctx, chosen, { zone: 'exile' });
        const exiled = cardIds.flatMap((cardId) => {
          const card = ctx.state.exile.find((candidate) => candidate.cardId === cardId);
          return card === undefined ? [] : [card];
        });
        if (exiled.length > 0)
          yield* moveObjects(
            ctx,
            exiled,
            effect.returnUnder === 'owner'
              ? { zone: 'battlefield' }
              : { zone: 'battlefield', controllerId: source.controllerId },
          );
        break;
      }
      case 'exileTargetGraveyardAndBuffIfCreature': {
        const targetId = scope.targets?.[effect.targetSlot];
        if (!targetId) break;
        const cardObj = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((card) => card.id === targetId);
        if (cardObj === undefined) break;
        const def = getDefByOracleId(ctx, cardObj.oracleId, cardObj.name);
        yield* moveObject(ctx, cardObj, { zone: 'exile' });
        if (def.types.includes('Creature')) {
          const sourcePerm = sourcePermanent();
          if (sourcePerm) yield* addCounters(ctx, source, sourcePerm, '+1/+1', 1);
          const controller = ctx.state.players.find((p) => p.id === source.controllerId);
          if (controller) yield* gainLife(ctx, controller, 1);
        }
        break;
      }
      case 'pumpTargetPlayerCreaturesUntilEot': {
        const targetPlayerId = scope.targets?.[effect.targetSlot] as PlayerId | undefined;
        if (!targetPlayerId) break;
        const targetCardIds = ctx.state.battlefield
          .filter(
            (perm) =>
              perm.controllerId === targetPlayerId &&
              computeCharacteristics(ctx, perm).types.includes('Creature'),
          )
          .map((perm) => perm.cardId);
        if (targetCardIds.length > 0) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `Creatures target player controls get ${signed(effect.power)}/${signed(effect.toughness)} until end of turn`,
            targetCardIds,
            kind: 'ptDelta',
            power: effect.power,
            toughness: effect.toughness,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        break;
      }
      case 'exileEachChosenUntilSourceLeaves': {
        if (source.id === undefined || !ctx.state.battlefield.some((perm) => perm.id === source.id))
          break;
        const permanents = legalChosenPermanents(effect.targetSlot);
        const moved = (yield* moveObjects(ctx, permanents, { zone: 'exile' })).filter(
          (card): card is EngineCardObject => card?.zone === 'exile',
        );
        if (!ctx.state.battlefield.some((perm) => perm.id === source.id)) {
          yield* moveObjects(ctx, moved, { zone: 'battlefield' });
        } else {
          ctx.state.exiledUntilLeaves[source.cardId] = [
            ...(ctx.state.exiledUntilLeaves[source.cardId] ?? []),
            ...moved.map((card) => ({
              cardId: card.cardId,
              controllerId: card.ownerId,
              objectId: card.id,
            })),
          ];
        }
        break;
      }
      case 'exileUntilSourceLeaves': {
        // CR 610.3a: if the duration ended before this effect resolves, exile nothing.
        if (
          !ctx.state.battlefield.some(
            (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
          )
        )
          break;
        const targetId = scope.targets?.[effect.targetSlot];
        if (!targetId) break;
        const perm = findPermanent(ctx, targetId);
        if (perm === undefined) break;
        emit(ctx, 'exile', { target: perm.name, source: source.name });
        const exiled = yield* moveObject(ctx, perm, { zone: 'exile' });
        // Linked to the exiled OBJECT (CR 400.7, 610.3): if it leaves exile, a later exile of
        // the same card by another effect is a new object this one never returns.
        if (exiled?.zone === 'exile')
          ctx.state.exiledUntilLeaves[source.cardId] = [
            ...(ctx.state.exiledUntilLeaves[source.cardId] ?? []),
            { cardId: perm.cardId, controllerId: perm.controllerId, objectId: exiled.id },
          ];
        if (exiled?.zone === 'exile' && effect.mayCast === true && !exiled.isToken)
          grantExiledPlay(ctx, controller.id, exiled as EngineCardObject, {
            until: 'whileExiled',
            castOnly: true,
            spend: 'anyType',
          });
        break;
      }
      case 'exileCreatureAndControllerSearchBasicLand':
      case 'exileEachCreatureAndControllersSearchBasicLands': {
        const targetId =
          effect.op === 'exileCreatureAndControllerSearchBasicLand' ? ref(effect.target) : null;
        const affected =
          effect.op === 'exileEachCreatureAndControllersSearchBasicLands'
            ? affectedBy(ctx, source, effect.selector)
            : ctx.state.battlefield.filter((permanent) => permanent.id === targetId);
        const beneficiaries = affected.map((permanent) => permanent.controllerId);
        const moved = yield* movePermanentsTogether(ctx, affected, { zone: 'exile' });
        const searches = new Map<PlayerId, number>();
        affected.forEach((permanent, index) => {
          if (permanent.isToken || moved[index]?.zone === 'exile') {
            const player = beneficiaries[index]!;
            searches.set(player, (searches.get(player) ?? 0) + 1);
          }
        });
        const found: { card: EngineCardObject; playerId: PlayerId }[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost) continue;
          // Several cards found before one shuffle are one search of that library (CR 701.23h).
          const library = searches.has(player.id) ? searchedLibrary(ctx, player) : [];
          for (let search = 0; search < (searches.get(player.id) ?? 0); search++) {
            const candidates = library.filter((card) => {
              const def = getDefByOracleId(ctx, card.oracleId, card.name);
              return (
                def.types.includes('Land') &&
                offBattlefieldSupertypes(ctx, def, player.id, 'library').includes('Basic') &&
                !found.some((entry) => entry.card.id === card.id)
              );
            });
            const card = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: search for a basic land${pickOf(search, searches.get(player.id) ?? 1)}`,
              cards: candidates,
              type: 'search',
              verb: 'Find',
              decline: { type: 'decline', description: 'Fail to find a land', verb: 'Skip' },
            });
            if (card !== null) found.push({ card, playerId: player.id });
          }
        }
        // All searches precede entry. Move as one event so entry observers see every land.
        // Each card goes to its owner's battlefield; these library cards are owned by searchers.
        yield* moveObjects(
          ctx,
          found.map((entry) => entry.card),
          { zone: 'battlefield', entersTapped: true },
        );
        for (const player of playersInApnapOrder(ctx))
          if (searches.has(player.id) && !player.hasLost) shuffleLibrary(ctx, player);
        break;
      }
      case 'destroyTargetAndControllerMaySearchBasicTypedLand': {
        const targetId = ref(effect.target);
        const permanent = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (permanent === undefined) break;
        const beneficiary = playerById(ctx, permanent.controllerId);
        yield* destroyPermanent(ctx, source, permanent);
        const response = yield {
          decisionType: 'general',
          player: beneficiary.id,
          prompt: `${source.name}: search your library for a land with a basic land type?`,
          options: [
            { type: 'search', description: 'Search library' },
            { type: 'decline', description: 'Do not search' },
          ],
        };
        if (response.index !== 0) break;
        const lands = searchedLibrary(ctx, beneficiary).filter((card) => {
          const def = getDefByOracleId(ctx, card.oracleId, card.name);
          return (
            def.types.includes('Land') &&
            def.subtypes.some((type) =>
              ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(type),
            )
          );
        });
        const chosen = yield* chooseCard(ctx, {
          player: beneficiary.id,
          prompt: `${source.name}: choose a land with a basic land type`,
          cards: lands,
          type: 'search',
          verb: 'Find',
          decline: { type: 'decline', description: 'Fail to find a land', verb: 'Skip' },
        });
        if (chosen !== null)
          yield* moveObject(ctx, chosen, { zone: 'battlefield', controllerId: beneficiary.id });
        shuffleLibrary(ctx, beneficiary);
        break;
      }
      case 'removeTargetAndControllerMaySearchBasicLand': {
        const targetId = ref(effect.target);
        if (targetId === null) break;
        const perm = findPermanent(ctx, targetId);
        if (perm === undefined) break;
        const beneficiary = playerById(ctx, perm.controllerId);
        if (effect.action === 'destroy') {
          yield* destroyPermanent(ctx, source, perm);
        } else {
          emit(ctx, 'exile', { target: perm.name, source: source.name });
          yield* moveObject(ctx, perm, { zone: 'exile' });
        }
        const basics = (searchableLibrary(ctx, beneficiary) ?? []).filter((card) => {
          const candidate = getDefByOracleId(ctx, card.oracleId, card.name);
          return candidate.types.includes('Land') && candidate.supertypes.includes('Basic');
        });
        // "Its controller may search": one decision covers whether to search and what to find.
        // Declining is not a search, so nothing is recorded or shuffled; searching and finding
        // nothing still is one (CR 701.23a-b).
        const answer = yield {
          decisionType: 'general' as const,
          player: beneficiary.id,
          prompt: `${source.name}: find a basic?`,
          options: [
            ...basics.map((card) =>
              cardOption(ctx, card, {
                viewerId: beneficiary.id,
                type: 'search',
                description: `Find ${card.name}`,
                verb: 'Find',
              }),
            ),
            { type: 'search', description: 'Find none' },
            { type: 'decline', description: 'No search' },
          ],
        };
        if (answer.index > basics.length) break;
        searchedLibrary(ctx, beneficiary);
        const chosen = basics[answer.index] ?? null;
        if (chosen !== null) {
          yield* moveObject(ctx, chosen, {
            zone: 'battlefield',
            controllerId: beneficiary.id,
            ...(effect.entersTapped ? { entersTapped: true } : {}),
          });
        }
        shuffleLibrary(ctx, beneficiary);
        break;
      }
      case 'populate': {
        const times = effect.count === undefined ? 1 : amountOf(effect.count);
        for (let time = 0; time < times; time++) {
          const myTokens = ctx.state.battlefield.filter(
            (p) =>
              p.controllerId === source.controllerId &&
              p.isToken &&
              computeCharacteristics(ctx, p).types.includes('Creature'),
          );
          if (myTokens.length > 0) {
            let chosenToken = myTokens[0]!;
            if (myTokens.length > 1) {
              const choice = yield {
                decisionType: 'general',
                player: source.controllerId,
                prompt: 'Choose a creature token to populate (create a copy of it)',
                options: myTokens.map((t) => ({
                  type: 'choose',
                  description: `${t.name} (${effectivePT(ctx, t).power}/${effectivePT(ctx, t).toughness})`,
                })),
              };
              chosenToken = optionAt(myTokens, choice, 'resolve.populate');
            }
            // A copy of everything about the token, its abilities included (CR 701.36a, 707.2).
            createdThisResolutionEvent.push(
              ...(yield* createTokenGroups(ctx, [
                {
                  id: source.controllerId,
                  tokens: [{ spec: copySpecOf(chosenToken, {}), count: 1 }],
                },
              ])),
            );
          }
        }
        break;
      }
      case 'untapAttackingPlayerNonlandPermanents': {
        const attackingPlayerId = scope.eventPlayerId ?? scope.controllerId;
        for (const perm of ctx.state.battlefield) {
          if (
            perm.controllerId === attackingPlayerId &&
            !computeCharacteristics(ctx, perm).types.includes('Land')
          ) {
            untapPermanent(ctx, perm);
          }
        }
        break;
      }
      case 'untapTargetPlayerCreatures': {
        const targetPlayerId = scope.targets?.[effect.targetSlot] as PlayerId | undefined;
        if (!targetPlayerId) break;
        for (const perm of ctx.state.battlefield) {
          if (
            perm.controllerId === targetPlayerId &&
            computeCharacteristics(ctx, perm).types.includes('Creature')
          ) {
            untapPermanent(ctx, perm);
          }
        }
        break;
      }
      case 'regainControlOfOwnCreatures': {
        // "Each player gains control of all creatures they own" (Trostani Disciple, Alicia Masters,
        // Skilled Sculptor). The set of affected objects is decided ONCE, when the effect resolves:
        // each grant is a new control-changing effect with its own effect timestamp, and a type
        // can depend on who controls the permanent ("Artifacts you control are creatures"), so a
        // per-iteration `computeCharacteristics` would let an earlier grant change what a later
        // permanent is and sweep up an object that was not a creature when this effect began.
        // Noncreatures are excluded and anything that arrives later is not.
        //
        // EVERY living owner's own creature is granted, including one its owner ALREADY controls:
        // a creature's characteristics are chosen as this resolves, but the record is a fresh
        // permanent control change that must survive whatever temporary control history sits
        // under it. Adding it even with no controller transition (CR 613.7 sets no layer
        // timestamp and CR 302.6/506.4 need none) is what stops an older "until end of turn" grant
        // from taking the creature back at the cleanup step when it expires (CR 514.2).
        //
        // `ownerId` is the grant's recipient throughout — never the current `controllerId` — and
        // `changeController` keeps the timestamped record stack plus its entry-facts fallback, so
        // an expired record still falls back to what lies beneath it.
        const livingOwners = new Set(
          ctx.state.players.filter((player) => !player.hasLost).map((player) => player.id),
        );
        const grants = ctx.state.battlefield.filter(
          (perm) =>
            livingOwners.has(perm.ownerId) &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        // No zone change and no state-based action runs between grants: the whole grant is one
        // effect, so nothing is destroyed or exiled out from under a later owner.
        for (const perm of grants) changeController(ctx, perm, perm.ownerId);
        break;
      }
      case 'swapCreatureControlUntilEot': {
        const opponentId = ref(effect.target);
        const opponent = ctx.state.players.find(
          (player) => player.id === opponentId && !player.hasLost,
        );
        if (opponent === undefined) break;
        const creatures = () =>
          ctx.state.battlefield.filter(
            (perm) =>
              (perm.controllerId === controller.id || perm.controllerId === opponent.id) &&
              computeCharacteristics(ctx, perm).types.includes('Creature'),
          );
        const toUntap = creatures();
        for (const perm of toUntap) untapPermanent(ctx, perm);
        emit(ctx, 'untap', {
          source: source.name,
          objects: toUntap.map((perm) => ({
            id: perm.id,
            name: perm.faceDown ? 'Face-down permanent' : perm.name,
          })),
        });
        // The control instruction follows the untap instruction. Both sets must be read now,
        // before either grant changes controller-dependent creature characteristics (CR 611.2c).
        const affected = creatures();
        const grants = affected.map((perm) => ({
          perm,
          recipient: perm.controllerId === controller.id ? opponent.id : controller.id,
        }));
        for (const { perm, recipient } of grants) {
          changeController(ctx, perm, recipient, { kind: 'untilEndOfTurn' });
          emit(ctx, 'gainControl', {
            source: source.name,
            target: perm.name,
            newController: recipient,
          });
        }
        for (const perm of affected) {
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${perm.name} gains haste until end of turn`,
            targetCardIds: [perm.cardId],
            targetObjectIds: [perm.id],
            kind: 'grantKeyword',
            keyword: 'haste',
            timestamp: ctx.state.nextTimestamp++,
          });
          emit(ctx, 'grantKeyword', { source: source.name, target: perm.name, keyword: 'haste' });
        }
        break;
      }
      case 'returnToHandEachChosen': {
        // "Return up to two other target nonland permanents to their owners' hands" (Marang
        // River Regent) — the `returnToHand` analog of `dealDamageEachChosen` above: every
        // object chosen in the variable-count slot is returned independently.
        const returned: EnginePermanent[] = [];
        for (const chosen of legalChosenPermanents(effect.targetSlot)) {
          const perm = findPermanent(ctx, chosen.id);
          if (perm === undefined) continue;
          emit(ctx, 'returnToHand', { target: perm.name, source: source.name });
          returned.push(perm);
        }
        const hadToken = returned.some((perm) => perm.isToken);
        const moved = yield* movePermanentsTogether(ctx, returned, { zone: 'hand' });
        if (effect.ifToken !== undefined && hadToken) yield* runWith(effect.ifToken);
        if (effect.drawForYours === true) {
          const yours = moved.filter(
            (card) => card?.zone === 'hand' && card.ownerId === controller.id,
          ).length;
          if (yours > 0) yield* drawCards(ctx, controller, yours);
        }
        break;
      }
      case 'dealDamageDivided': {
        // Ureni: the split was decided at announcement (CR 601.2d) and rides on
        // `divisionAmounts`; a target that left before resolution is simply skipped, same as
        // any other target (CR 608.2b) rather than redistributing its share.
        const spec = ability.targets[effect.targetSlot];
        const watch = effect.stunsDamaged === true ? watchDamage(ctx) : undefined;
        for (const id of countTargets?.[effect.targetSlot] ?? []) {
          const amount = divisionAmounts?.[id] ?? 0;
          if (amount <= 0) continue;
          if (spec === undefined || !stillLegal(id, spec)) {
            continue;
          }
          const currentId = movedReferent(id);
          if (currentId === null) continue;
          yield* dealDamageToObject(ctx, source, currentId, amount);
        }
        if (watch !== undefined) stunDamaged(ctx, watch());
        break;
      }
      case 'targetIntoOwnersLibrary': {
        const id = ref(effect.target);
        const perm = id === null ? undefined : findPermanent(ctx, id);
        if (perm === undefined) break;
        const words = {
          top: 'on top',
          second: 'second from the top',
          fourth: 'fourth from the top',
          bottom: 'on the bottom',
        };
        let place = effect.places[0] ?? 'bottom';
        if (effect.places.length > 1) {
          const outcome = yield {
            decisionType: 'general' as const,
            player: perm.ownerId,
            prompt: `${source.name}: where does ${perm.name} go in your library?`,
            options: effect.places.map((each) =>
              plainOption({
                type: 'libraryPlace',
                description: `Put ${perm.name} ${words[each]}`,
                verb: `Put it ${words[each]}`,
              }),
            ),
          };
          place = effect.places[outcome.index] ?? place;
        }
        const owner = playerById(ctx, perm.ownerId);
        const moved = yield* moveObject(ctx, perm, {
          zone: 'library',
          libraryPosition: place === 'bottom' ? 'bottom' : 'top',
        });
        // With fewer cards than that above it, it goes to the bottom (CR 401.7).
        const at = place === 'second' ? 1 : place === 'fourth' ? 3 : 0;
        const index = owner.library.findIndex((card) => card.id === moved?.id);
        if (at > 0 && index === 0) owner.library.splice(at, 0, ...owner.library.splice(0, 1));
        break;
      }
      case 'creaturesDealPowerDamage': {
        const recipient = ref(effect.target);
        if (recipient === null) break;
        const firstId = effect.first === undefined ? null : ref(effect.first);
        const first = firstId === null ? undefined : findPermanent(ctx, firstId);
        const dealers = [
          ...(first === undefined ? [] : [first]),
          ...(effect.targetSlot === undefined ? [] : legalChosenPermanents(effect.targetSlot)),
          ...(effect.selector === undefined ? [] : affectedBy(ctx, source, effect.selector)),
        ].map((permanent) => ({
          source: permanentSource(permanent),
          amount: Math.max(0, effectivePT(ctx, permanent).power),
        }));
        for (const dealer of dealers)
          yield* dealDamageToObject(ctx, dealer.source, recipient, dealer.amount);
        break;
      }
      case 'eachOpponentExilesTop': {
        const cards = opponentsOf(ctx, controller.id).flatMap((player) =>
          player.library.slice(0, effect.count),
        );
        yield* moveObjects(ctx, cards, { zone: 'exile' });
        break;
      }
      case 'millHalfLibraryEachChosen': {
        const chosen = new Set(chosenReferents(effect.targetSlot));
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost || !chosen.has(player.id)) continue;
          const half = player.library.length / 2;
          const count = effect.round === 'up' ? Math.ceil(half) : Math.floor(half);
          for (const top of millBatch(ctx, player, count)) {
            yield* moveObject(ctx, top, { zone: 'graveyard' });
            emit(
              ctx,
              'mill',
              { player: player.id, cardId: top.cardId, name: top.name },
              controller.id,
            );
          }
        }
        break;
      }
      case 'targetToLibraryBottom': {
        const id = ref(effect.target);
        const perm = id === null ? undefined : findPermanent(ctx, id);
        if (perm !== undefined)
          yield* moveObject(ctx, perm, { zone: 'library', libraryPosition: 'bottom' });
        break;
      }
      case 'putCountersDivided': {
        yield* putCountersTogether(
          ctx,
          source,
          legalChosenPermanents(effect.targetSlot),
          effect.counter,
          (permanent) => divisionAmounts?.[permanent.id] ?? 0,
        );
        break;
      }
      case 'destroy': {
        // Nothing destroyed yet is a fact too: a target that survives, or has already left, must
        // read as none destroyed rather than as a destruction that never ran.
        scope.destroyedThisWay ??= [];
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        if (effect.sameNameAlso !== undefined) {
          yield* destroySimultaneously(
            ctx,
            source,
            sameNameGroup(ctx, perm, effect.sameNameAlso),
            effect.cantRegenerate === true,
          );
          break;
        }
        // "If a creature is destroyed this way" (Noxious Gearhulk): not one that regenerated.
        const destroyed = {
          controllerId: perm.controllerId,
          token: perm.isToken,
          creature: computeCharacteristics(ctx, perm).types.includes('Creature'),
        };
        yield* destroyPermanent(ctx, source, perm, effect.cantRegenerate === true);
        if (findPermanent(ctx, t) === undefined) {
          const died =
            perm.isToken ||
            ctx.state.players.some((player) =>
              player.graveyard.some((card) => card.leftBattlefieldObjectId === perm.id),
            );
          scope.destroyedThisWay = [
            ...(scope.destroyedThisWay ?? []),
            { ...destroyed, ...(died ? {} : { replaced: true as const }) },
          ];
          destroyedIds.add(perm.id);
        }
        break;
      }
      case 'regenerate':
      case 'regenerateEach': {
        const t = effect.op === 'regenerate' ? ref(effect.target) : null;
        const perms =
          effect.op === 'regenerateEach'
            ? affectedBy(ctx, source, effect.selector)
            : [t === null ? undefined : findPermanent(ctx, t)].filter((p) => p !== undefined);
        for (const perm of perms) {
          perm.regenerationShields++;
          emit(
            ctx,
            'regenerationShield',
            { permanent: perm.name, shields: perm.regenerationShields },
            perm.controllerId,
          );
        }
        break;
      }
      case 'destroyAndCreateTokenForController': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        const targetControllerId = perm.controllerId;
        yield* destroyPermanent(ctx, source, perm);
        yield* createTokensThatMayDevour(
          ctx,
          effect.spec,
          amountOf(effect.count),
          targetControllerId,
        );
        break;
      }
      case 'exileAndGainLifeTargetController': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        const life = Math.max(0, computeCharacteristics(ctx, perm).power ?? 0);
        const targetController = playerById(ctx, perm.controllerId);
        emit(ctx, 'exile', { target: perm.name, source: source.name });
        yield* moveObject(ctx, perm, { zone: 'exile' });
        yield* gainLife(ctx, targetController, life);
        break;
      }
      case 'destroyAndCreateTokensEqualToManaValue': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        const tokenCount = spellManaValue(
          getDefByOracleId(ctx, perm.oracleId, perm.name),
          undefined,
        );
        yield* destroyPermanent(ctx, source, perm);
        yield* createTokensThatMayDevour(ctx, effect.spec, tokenCount, controller.id);
        break;
      }
      case 'destroyEach': {
        // CR 701.7: evaluate indestructibility before any static-granting permanent leaves.
        // Replacements and all death watchers likewise see one simultaneous departure event.
        const spared = new Set(effect.exceptCreatedThisWay === true ? createdThisWayIds() : []);
        const affected = massAffected(effect, extraScope?.eventPlayerId).filter(
          (permanent) => !spared.has(permanent.id),
        );
        const facts = yield* destroySimultaneously(
          ctx,
          source,
          affected,
          effect.cantRegenerate ?? false,
        );
        // "Destroyed this way": those the destruction put into a graveyard (a regenerated or
        // replaced one was not destroyed), as they last were on the battlefield (CR 608.2h). A
        // token goes to the graveyard before it ceases to exist (CR 111.7), so it counts.
        scope.destroyedThisWay = facts
          .filter((fact) => !ctx.state.battlefield.some((perm) => perm.id === fact.id))
          .map(({ controllerId, token, creature }) => ({ controllerId, token, creature }));
        removedThisWay = {
          how: 'destroyed',
          // "That died this way" leaves out one exiled or put elsewhere instead (Mogg Infestation).
          objects: facts
            .filter((fact) => !ctx.state.battlefield.some((perm) => perm.id === fact.id))
            .map(({ controllerId, creature, buried }) => ({
              controllerId: controllerId as PlayerId,
              creature,
              buried,
            })),
        };
        for (const fact of facts) destroyedIds.add(fact.id);
        break;
      }
      case 'destroyAllButChosen': {
        const group = affectedBy(ctx, source, effect.selector);
        const spared = new Set<ObjectId>();
        if (effect.chooser === 'random') {
          const one = group[group.length === 0 ? 0 : ctx.rng.nextInt(group.length)];
          if (one !== undefined) spared.add(one.id);
        } else {
          const choosers =
            effect.chooser === 'you'
              ? [controller]
              : playersInApnapOrder(ctx).filter((player) => !player.hasLost);
          for (const chooser of choosers) {
            for (let n = 0; n < (effect.upTo ?? 1); n++) {
              const chosen = yield* chooseCard(ctx, {
                player: chooser.id,
                prompt: `${source.name}: choose what to keep. The rest are ${effect.how === 'returnToHand' ? 'returned' : 'destroyed'}.`,
                cards:
                  effect.chooser === 'you'
                    ? group.filter((perm) => !spared.has(perm.id))
                    : group.filter((perm) => perm.controllerId === chooser.id),
                type: 'keep',
                verb: 'Keep',
                ...(effect.chooser === 'you'
                  ? {
                      decline: {
                        type: 'decline',
                        description: n === 0 ? 'Keep none' : 'Keep no more',
                        verb: 'Decline',
                      },
                    }
                  : {}),
              });
              if (chosen === null) break;
              spared.add(chosen.id);
            }
          }
        }
        const rest = group.filter((perm) => !spared.has(perm.id));
        if (effect.how === 'returnToHand')
          yield* movePermanentsTogether(ctx, rest, { zone: 'hand' });
        else yield* destroySimultaneously(ctx, source, rest, false);
        break;
      }
      case 'exileIfWouldDieThisTurn': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target !== undefined) target.exileIfWouldDieTurn = ctx.state.turnNumber;
        break;
      }
      case 'exileDamagedIfWouldDieThisTurn': {
        const damaged = ctx.damagedThisWay ?? new Set<ObjectId>();
        delete ctx.damagedThisWay;
        for (const perm of ctx.state.battlefield)
          if (
            damaged.has(perm.id) &&
            (effect.what === 'permanent' ||
              computeCharacteristics(ctx, perm).types.includes('Creature'))
          )
            perm.exileIfWouldDieTurn = ctx.state.turnNumber;
        break;
      }
      case 'exileTargetPlayerGraveyard': {
        const targetId = ref(effect.target);
        if (targetId === null) break;
        const player = ctx.state.players.find((candidate) => candidate.id === targetId);
        if (player === undefined) break;
        const exiled = player.graveyard.filter(
          (card) =>
            effect.filter === undefined ||
            selectMatches(cardZoneCandidate(ctx, card, player.id), effect.filter, {
              cardId: source.cardId,
              controllerId: controller.id,
            }),
        );
        removedThisWay = {
          how: 'exiled',
          objects: exiled.map((card) => ({
            controllerId: player.id,
            creature: offBattlefieldTypes(
              ctx,
              getDefByOracleId(ctx, card.oracleId, card.name).types,
              card.ownerId,
            ).includes('Creature'),
          })),
        };
        scope.exiledThisWay = removedThisWay.objects;
        yield* moveObjects(ctx, exiled, { zone: 'exile' });
        break;
      }
      case 'exileAllGraveyards': {
        yield* moveObjects(
          ctx,
          ctx.state.players.flatMap((player) => [...player.graveyard]),
          { zone: 'exile' },
        );
        break;
      }
      case 'resolvingSpellToLibraryBottom': {
        const entry = source.resolvingStackObject;
        if (entry?.kind !== 'spell' || entry.card === null) break;
        const card = entry.card;
        entry.card = null;
        yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'bottom' });
        break;
      }
      case 'shuffleSourceFromGraveyardIntoLibrary': {
        const owner = ctx.state.players.find((player) =>
          player.graveyard.some((card) => card.cardId === source.cardId),
        );
        const card = owner?.graveyard.find((candidate) => candidate.cardId === source.cardId);
        if (owner === undefined || card === undefined) break;
        yield* moveObject(ctx, card, { zone: 'library' });
        shuffleLibrary(ctx, owner);
        break;
      }
      case 'resolvingSpellToHand': {
        const entry = source.resolvingStackObject;
        // A copy of the spell has no card to return.
        if (entry?.kind !== 'spell' || entry.card === null) break;
        const card = entry.card;
        entry.card = null;
        // Flashback exiles the spell instead of putting it anywhere else (CR 702.34a).
        yield* moveObject(ctx, card, {
          zone: entry.exileOnResolution === true ? 'exile' : 'hand',
        });
        break;
      }
      case 'resolvingSpellExile': {
        const entry = source.resolvingStackObject;
        if (entry?.kind !== 'spell' || entry.card === null) break;
        const card = entry.card;
        // Clearing the stack entry's card keeps resolution from also moving it to the graveyard.
        entry.card = null;
        yield* moveObject(ctx, card, { zone: 'exile' });
        break;
      }
      case 'resolvingSpellShuffleIntoLibrary': {
        const entry = source.resolvingStackObject;
        if (entry?.kind !== 'spell' || entry.card === null) break;
        const card = entry.card;
        // Clearing the stack entry's card keeps resolution from also moving it to the graveyard.
        entry.card = null;
        yield* moveObject(ctx, card, { zone: 'library' });
        shuffleLibrary(ctx, playerById(ctx, card.ownerId));
        break;
      }
      case 'exileEachOpponentGraveyard': {
        yield* moveObjects(
          ctx,
          opponentsOf(ctx, source.controllerId).flatMap((opponent) => [...opponent.graveyard]),
          { zone: 'exile' },
        );
        break;
      }
      case 'exile': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        emit(ctx, 'exile', { target: perm.name, source: source.name });
        if (effect.sameNameTokens === true) {
          const tokens = sameNameGroup(ctx, perm, 'permanents').filter(
            (other) => other !== perm && other.isToken && other.controllerId === perm.controllerId,
          );
          yield* movePermanentsTogether(ctx, [perm, ...tokens], { zone: 'exile' });
          break;
        }
        const exiled = yield* moveObject(ctx, perm, { zone: 'exile' });
        if (effect.warp === true && exiled !== null && exiled.zone === 'exile')
          (exiled as EngineCardObject).warpedTurn = ctx.state.turnNumber;
        break;
      }
      case 'exileWithTimeCounters': {
        const t = ref(effect.target);
        if (t === null) break;
        const object = findPermanent(ctx, t) ?? findObjectById(ctx, t);
        if (object === undefined || (object.zone !== 'battlefield' && object.zone !== 'graveyard'))
          break;
        emit(ctx, 'exile', { target: object.name, source: source.name });
        const exiled = yield* moveObject(ctx, object, { zone: 'exile' });
        // A token ceases to exist in exile (CR 111.7), so there is nothing to suspend.
        if (exiled !== null && exiled.zone === 'exile')
          suspendExiledCard(ctx, exiled as EngineCardObject, effect.count);
        break;
      }
      case 'exileCard': {
        const t = ref(effect.target);
        if (t === null) break;
        const card = findObjectById(ctx, t);
        if (card !== undefined && card.zone === 'graveyard')
          yield* moveObject(ctx, card, { zone: 'exile' });
        break;
      }
      case 'exileGraveyardEventCard': {
        const id = extraScope?.eventObjectId;
        if (id === undefined)
          throw new Error('engine bug: graveyard exile without event card identity');
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((card) => card.id === id);
        if (card !== undefined) yield* moveObject(ctx, card, { zone: 'exile' });
        break;
      }
      case 'graveyardEventCardsToBattlefield': {
        const cards = controller.graveyard.filter((card) => scope.eventGroupIds?.includes(card.id));
        const one =
          effect.pick === 'one'
            ? yield* chooseCard(ctx, {
                player: controller.id,
                prompt: `${source.name}: put one of them onto the battlefield`,
                cards,
                type: 'pickCard',
                verb: 'Put onto the battlefield',
              })
            : null;
        yield* moveObjects(ctx, effect.pick === 'one' ? (one === null ? [] : [one]) : cards, {
          zone: 'battlefield',
          controllerId: controller.id,
          ...(effect.tapped === true ? { entersTapped: true } : {}),
        });
        break;
      }
      case 'handToLibraryBottomThenDraw': {
        const id = ref(effect.target);
        const player = ctx.state.players.find((candidate) => candidate.id === id);
        if (player === undefined || player.hasLost) break;
        const cards = [...player.hand];
        if (cards.length === 0) break;
        for (const card of yield* orderForLibrary(ctx, source, player, cards, 'bottom'))
          yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'bottom' });
        yield* drawCards(ctx, player, cards.length);
        break;
      }
      case 'capstoneParadigm': {
        const exiled: EngineCardObject[] = [];
        let total = 0;
        while (total < effect.minimumManaValue && controller.library.length > 0) {
          const top = controller.library[0]!;
          const moved = yield* moveObject(ctx, top, { zone: 'exile' });
          if (moved === null) break;
          if (moved.zone !== 'exile') continue;
          exiled.push(moved);
          total += spellManaValue(getDefByOracleId(ctx, moved.oracleId, moved.name), 0);
        }
        for (;;) {
          const candidates = exiled.filter(
            (card) =>
              ctx.state.exile.includes(card) && freeCardIsCastable(ctx, card, controller.id),
          );
          if (candidates.length === 0) break;
          const card = yield* chooseCard(ctx, {
            player: controller.id,
            cards: candidates,
            type: 'castFree',
            verb: 'Cast for free',
            prompt: `${source.name}: you may cast any number of spells exiled this way.`,
            decline: { type: 'stopCasting', description: 'Stop casting cards', verb: 'Stop' },
          });
          if (card === null) break;
          yield* resolveFreeCard(ctx, card, controller.id);
        }
        const entry = source.resolvingStackObject;
        if (entry !== undefined) {
          const definition = spellDefinitionOf(ctx, entry);
          if (!(controller.resolvedSpellNames ?? []).includes(definition.name)) {
            const template = {
              definition: copyData(definition),
              oracleText: entry.card?.oracleText ?? '',
              manaCost: entry.card?.manaCost ?? null,
            };
            ctx.state.delayedTriggers.push({
              id: 'dt-' + ctx.state.nextObjectNum++,
              sourceCardId: source.cardId,
              sourceOracleId: source.oracleId,
              controllerId: controller.id,
              when: 'precombatMain',
              player: 'you',
              expiry: 'permanent',
              ability: {
                kind: 'triggered',
                targets: [],
                effects: [{ op: 'castParadigmCopy', template }],
                description: `Paradigm: create a copy of ${definition.name} in exile; you may cast it without paying its mana cost`,
              },
            });
          }
          entry.exileOnResolution = true;
        }
        break;
      }
      case 'castParadigmCopy': {
        const objectId = newObjectId(ctx);
        const oracleId = 'card-copy-definition-' + objectId;
        const definition = { ...copyData(effect.template.definition), oracleId };
        ctx.defs.set(oracleId, definition);
        const card: EngineCardObject = {
          id: objectId,
          cardId: 'card-copy-' + objectId,
          oracleId,
          ownerId: controller.id,
          name: definition.name,
          typeLine: definition.typeLine,
          oracleText: effect.template.oracleText,
          manaCost: effect.template.manaCost,
          zone: 'exile',
          isToken: false,
          isCommander: false,
          isCardCopy: true,
        };
        // zone-mutation: creates a copy of a card in exile (CR 707.12); nothing moves from another zone
        ctx.state.exile.push(card);
        emit(
          ctx,
          'cardCopied',
          { name: card.name, cardId: card.cardId, zone: 'exile' },
          controller.id,
        );
        if (!freeCardIsCastable(ctx, card, controller.id)) break;
        const choice = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `Paradigm: cast the copy of ${card.name} without paying its mana cost?`,
          options: [
            plainOption({
              type: 'castFree',
              description: `Cast the copy of ${card.name} for free`,
              verb: 'Cast',
            }),
            plainOption({
              type: 'decline',
              description: 'Decline casting the copy',
              verb: 'Decline',
              role: 'decline',
            }),
          ],
        };
        if (choice.index === 0) yield* resolveFreeCard(ctx, card, controller.id);
        break;
      }
      case 'exileAndCastNextUpkeep': {
        const target = ref(effect.target);
        const card =
          target === null ? undefined : controller.graveyard.find((card) => card.id === target);
        if (card === undefined) break;
        const exiled = yield* moveObject(ctx, card, { zone: 'exile' });
        if (exiled?.zone !== 'exile') break;
        ctx.state.delayedTriggers.push({
          id: 'dt-' + ctx.state.nextObjectNum++,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId,
          controllerId: controller.id,
          when: 'upkeep',
          expiry: 'onFire',
          player: 'you',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'castRememberedExile', objectId: exiled.id, exileSpell: true }],
            description: `${source.name}: you may cast ${exiled.name} without paying its mana cost`,
          },
        });
        break;
      }
      case 'castRememberedExile': {
        const card = ctx.state.exile.find((card) => card.id === effect.objectId);
        if (card === undefined || !freeCardIsCastable(ctx, card, controller.id)) break;
        const choice = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: cast ${card.name} without paying its mana cost?`,
          options: [
            plainOption({
              type: 'castFree',
              description: `Cast ${card.name} for free`,
              verb: 'Cast',
            }),
            plainOption({
              type: 'decline',
              description: 'Leave the card in exile',
              verb: 'Decline',
              role: 'decline',
            }),
          ],
        };
        if (choice.index === 0)
          yield* resolveFreeCard(ctx, card, controller.id, Infinity, 0, undefined, true);
        break;
      }
      case 'trickery': {
        const target = ref(effect.target);
        const index = ctx.state.stack.findIndex(
          (entry) => entry.id === target && entry.kind === 'spell',
        );
        const entry = ctx.state.stack[index];
        if (entry === undefined) break;
        const victim = playerById(ctx, entry.controllerId);
        const counteredDefinition = spellDefinitionOf(ctx, entry);
        const spellNames = counteredDefinition.alternativeCasts?.some((alt) =>
          ['adventure', 'omen', 'mdfc'].includes(alt.kind),
        )
          ? [counteredDefinition.name.split(' // ')[0]!]
          : counteredDefinition.name.split(' // ');
        if (protectedFromCounter(ctx, entry, source))
          emit(ctx, 'counterPrevented', { target: entry.description, source: source.name });
        else {
          ctx.state.stack.splice(index, 1);
          noteSpellCountered(ctx, source, entry);
          if (entry.card !== null)
            yield* moveObject(ctx, entry.card, { zone: counteredCardZone(entry) });
        }
        const count = 1 + ctx.rng.nextInt(3);
        for (const top of millBatch(ctx, victim, count)) {
          yield* moveObject(ctx, top, { zone: 'graveyard' });
          emit(ctx, 'mill', { player: victim.id, cardId: top.cardId, name: top.name }, victim.id);
        }
        const exiled: EngineCardObject[] = [];
        let hit: EngineCardObject | undefined;
        while (victim.library.length > 0) {
          const top = victim.library[0]!;
          const definition = getDefByOracleId(ctx, top.oracleId, top.name);
          const moved = yield* moveObject(ctx, top, { zone: 'exile' });
          if (moved?.zone !== 'exile') continue;
          exiled.push(moved);
          // Adventure and modal faces have only their front name in a library (CR 201.2).
          const name = definition.alternativeCasts?.some((alt) =>
            ['adventure', 'omen', 'mdfc'].includes(alt.kind),
          )
            ? definition.name.split(' // ')[0]!
            : definition.name;
          if (
            !definition.types.includes('Land') &&
            !name.split(' // ').some((part) => spellNames.includes(part))
          ) {
            hit = moved;
            break;
          }
        }
        if (hit !== undefined && freeCardIsCastable(ctx, hit, victim.id)) {
          const choice = yield {
            decisionType: 'general',
            player: victim.id,
            prompt: `${source.name}: cast ${hit.name} without paying its mana cost?`,
            options: [
              plainOption({
                type: 'castFree',
                description: `Cast ${hit.name} for free`,
                verb: 'Cast',
              }),
              plainOption({
                type: 'decline',
                description: 'Decline the free cast',
                verb: 'Decline',
                role: 'decline',
              }),
            ],
          };
          if (choice.index === 0) yield* resolveFreeCard(ctx, hit, victim.id);
        }
        yield* bottomCards(ctx, exiled);
        break;
      }
      case 'counterAndCreateTokenForController': {
        const t = ref(effect.target);
        if (t === null) break;
        const idx = ctx.state.stack.findIndex((entry) => entry.id === t);
        const countered = ctx.state.stack[idx];
        if (countered === undefined) break;
        const beneficiary = countered.controllerId;
        if (protectedFromCounter(ctx, countered, source)) {
          debug(ctx, 'stack', `${countered.description} can't be countered - no effect`);
          emit(ctx, 'counterPrevented', { target: countered.description, source: source.name });
        } else {
          ctx.state.stack.splice(idx, 1);
          noteSpellCountered(ctx, source, countered);
          debug(ctx, 'stack', `${countered.description} countered by ${source.name}`);
          if (countered.card !== null)
            yield* moveObject(ctx, countered.card, { zone: counteredCardZone(countered) });
        }
        yield* createTokensThatMayDevour(ctx, effect.spec, amountOf(effect.count), beneficiary);
        break;
      }
      case 'counter': {
        const t = ref(effect.target);
        if (t === null) break;
        const idx = ctx.state.stack.findIndex((s) => s.id === t);
        const countered = ctx.state.stack[idx];
        const manaSpent = effect.manaSpentAtNextMainPhase;
        if (
          countered !== undefined &&
          manaSpent !== undefined &&
          evaluateCondition(ctx, manaSpent.condition, {
            cardId: source.cardId,
            controllerId: controller.id,
            ...(source.id === undefined ? {} : { objectId: source.id }),
          })
        ) {
          // A copy was not cast, so no mana was spent to cast it (CR 707.10).
          const spent = countered.card?.manaSpentToCast ?? 0;
          ctx.state.delayedTriggers.push({
            id: `dt-${ctx.state.nextObjectNum++}`,
            sourceCardId: source.cardId,
            sourceOracleId: source.oracleId,
            controllerId: controller.id,
            when: 'mainPhase',
            ability: {
              kind: 'triggered',
              targets: [],
              effects: [
                {
                  op: 'addMana',
                  amount: { kind: 'const', n: spent },
                  colors: ['C'],
                  fixedSymbols: Array.from({ length: spent }, () => 'C' as const),
                },
              ],
              description: `Add {C} equal to the mana spent to cast the countered spell (${spent})`,
            },
            expiry: 'onFire',
            player: 'you',
          });
        }
        if (countered !== undefined) {
          // The mana comes even if the spell can't be countered.
          if (effect.addManaAtNextMainPhase === true) {
            const counteredDef = spellDefinitionOf(ctx, countered);
            const manaValue = spellManaValue(counteredDef, countered.announcedX);
            ctx.state.delayedTriggers.push({
              id: `dt-${ctx.state.nextObjectNum++}`,
              sourceCardId: source.cardId,
              sourceOracleId: source.oracleId,
              controllerId: controller.id,
              when: 'mainPhase',
              ability: {
                kind: 'triggered',
                targets: [],
                effects: [
                  {
                    op: 'addMana',
                    amount: { kind: 'const', n: manaValue },
                    colors: ['C'],
                    fixedSymbols: Array.from({ length: manaValue }, () => 'C' as const),
                  },
                ],
                description: `Add {C} equal to the countered spell's mana value (${manaValue})`,
              },
              expiry: 'onFire',
              player: 'you',
            });
          }
          // "This spell can't be countered" (CR 601): still a legal target — DEBT-style, like
          // indestructible on `destroy` above — but the countering itself has no effect.
          if (protectedFromCounter(ctx, countered, source)) {
            debug(ctx, 'stack', `${countered.description} can't be countered — no effect`);
            emit(ctx, 'counterPrevented', { target: countered.description, source: source.name });
            break;
          }
          // What the spell was is read while it is still on the stack.
          const taken =
            effect.ontoBattlefieldIf !== undefined &&
            typeof effect.target === 'number' &&
            scope.targetCandidates?.[effect.target] !== undefined &&
            selectMatches(scope.targetCandidates[effect.target]!, effect.ontoBattlefieldIf, {
              cardId: source.cardId,
              controllerId: controller.id,
            });
          ctx.state.stack.splice(idx, 1);
          if (effect.silencesPermanent === true && countered.kind !== 'spell') {
            const silenced = findPermanent(ctx, countered.sourceId);
            if (silenced !== undefined) silenced.abilitiesOffTurn = ctx.state.turnNumber;
          }
          noteSpellCountered(ctx, source, countered);
          debug(ctx, 'stack', `${countered.description} countered by ${source.name}`);
          if (countered.card !== null && effect.exileWithTimeCounters !== undefined) {
            // Delay: exiled with time counters instead, and suspended (CR 702.62).
            const exiled = yield* moveObject(ctx, countered.card, { zone: 'exile' });
            if (exiled !== null && exiled.zone === 'exile')
              suspendExiledCard(ctx, exiled as EngineCardObject, effect.exileWithTimeCounters);
          } else if (
            countered.card !== null &&
            taken &&
            counteredCardZone(countered) === 'graveyard'
          ) {
            yield* moveObject(ctx, countered.card, {
              zone: 'battlefield',
              controllerId: controller.id,
            });
          } else if (
            countered.card !== null &&
            effect.counteredTo !== undefined &&
            counteredCardZone(countered) === 'graveyard'
          ) {
            // Memory Lapse, Remand: the move to the graveyard is replaced. A spell that exiles
            // itself whenever it leaves the stack (flashback) still ends in exile: that
            // replacement applies to "anywhere else" too (CR 616.1, 702.34a).
            yield* counteredToZone(ctx, countered.card, effect.counteredTo, controller.id, source);
          } else if (countered.card !== null) {
            yield* moveObject(ctx, countered.card, {
              zone: effect.exileIfCountered === true ? 'exile' : counteredCardZone(countered),
            });
          }
        }
        break;
      }
      case 'eachPlayerKeepsCreatureWithVow': {
        const allCreatures = ctx.state.battlefield.filter((permanent) =>
          computeCharacteristics(ctx, permanent).types.includes('Creature'),
        );
        const chosenCreatures: EnginePermanent[] = [];
        // All players choose in APNAP order before counters or sacrifices change the board.
        for (const player of playersInApnapOrder(ctx)) {
          const chosen = yield* chooseCard(ctx, {
            player: player.id,
            prompt: 'Choose a creature to keep and put a vow counter on.',
            cards: allCreatures.filter((permanent) => permanent.controllerId === player.id),
            type: 'chooseCard',
            verb: 'Keep',
          });
          if (chosen !== null) chosenCreatures.push(chosen);
        }
        for (const permanent of chosenCreatures) {
          yield* addCounters(ctx, source, permanent, 'vow', 1);
          (permanent.cantAttackPlayerWhileCounter ??= []).push({
            playerId: controller.id,
            counter: 'vow',
          });
        }
        yield* movePermanentsToGraveyard(
          ctx,
          allCreatures.filter((permanent) => !chosenCreatures.includes(permanent)),
          'sacrifice',
        );
        break;
      }
      case 'sacrificeTargetPlayerCreature': {
        const player = ctx.state.players.find((player) => player.id === ref(effect.target));
        if (player === undefined || player.hasLost) break;
        const filter = effect.filter;
        const creatures = ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === player.id &&
            canBeSacrificed(ctx, permanent) &&
            (filter === undefined
              ? computeCharacteristics(ctx, permanent).types.includes('Creature')
              : matchesSelector(ctx, permanent, filter, source)),
        );
        const chosen = yield* chooseCard(ctx, {
          player: player.id,
          prompt:
            filter === undefined ? 'Sacrifice a creature.' : 'Choose a permanent to sacrifice.',
          cards: creatures,
          type: 'sacrifice',
          verb: 'Sacrifice',
        });
        if (chosen !== null) {
          // "That creature's toughness" is what it last had on the battlefield (CR 608.2h).
          const facts = sacrificedFacts(sacrificedFactsOf(ctx, chosen));
          yield* movePermanentsToGraveyard(ctx, [chosen], 'sacrifice');
          if (effect.then !== undefined) yield* runWith(effect.then, facts);
        } else if (effect.unableLosesLife !== undefined)
          loseLife(ctx, player, effect.unableLosesLife);
        break;
      }
      case 'separatePermanentsIntoPilesThenSacrifice': {
        const player = ctx.state.players.find((player) => player.id === ref(effect.target));
        if (player === undefined || player.hasLost) break;
        const permanents = ctx.state.battlefield.filter(
          (permanent) => permanent.controllerId === player.id,
        );
        const piles: [EnginePermanent[], EnginePermanent[]] = [[], []];
        for (const permanent of permanents) {
          const choice = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `Put ${permanent.name} in a pile.`,
            options: [
              { type: 'pile1', description: 'Put it in pile 1' },
              { type: 'pile2', description: 'Put it in pile 2' },
            ],
          };
          const pile = piles[choice.index];
          if (pile === undefined) throw new Error('engine bug: invalid pile assignment');
          pile.push(permanent);
        }
        const choice = yield {
          decisionType: 'general',
          player: player.id,
          prompt: 'Choose a pile of permanents to sacrifice.',
          options: piles.map((pile, index) => ({
            type: 'sacrificePile',
            description: `Sacrifice pile ${index + 1}: ${pile.map((permanent) => permanent.name).join(', ') || 'empty'}`,
          })),
        };
        const pile = piles[choice.index];
        if (pile === undefined) throw new Error('engine bug: invalid sacrifice pile');
        yield* movePermanentsToGraveyard(ctx, pile, 'sacrifice');
        break;
      }
      case 'separateIntoPilesLimitAttackers': {
        const eventPlayerId = ref('eventPlayer') as unknown as PlayerId | null;
        const attacker = ctx.state.players.find((player) => player.id === eventPlayerId);
        if (attacker === undefined || attacker.hasLost) break;
        const creatures = ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === attacker.id && isCreaturePermanent(ctx, permanent),
        );
        const piles: [EnginePermanent[], EnginePermanent[]] = [[], []];
        const describePile = (pile: readonly EnginePermanent[]) =>
          pile.length === 0 ? 'empty' : pile.map((permanent) => permanent.name).join(', ');
        // The controller separates (CR 700.3); the pile choice is the affected player's, and with
        // no creature to separate there is nothing to choose between.
        for (const creature of creatures) {
          const choice = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `Put ${creature.name} in a pile.`,
            options: [
              {
                type: 'pile1',
                description: 'Put it in pile 1',
                data: { pile: describePile(piles[0]) },
              },
              {
                type: 'pile2',
                description: 'Put it in pile 2',
                data: { pile: describePile(piles[1]) },
              },
            ],
          };
          const pile = piles[choice.index];
          if (pile === undefined) throw new Error('engine bug: invalid pile assignment');
          pile.push(creature);
        }
        let allowed: EnginePermanent[] = [];
        if (creatures.length > 0) {
          const choice = yield {
            decisionType: 'general',
            player: attacker.id,
            prompt: `${source.name}: choose a pile of creatures; only those can attack this turn.`,
            options: piles.map((pile, index) => ({
              type: 'attackPile',
              description: `Attack with pile ${index + 1}: ${describePile(pile)}`,
            })),
          };
          allowed = piles[choice.index] ?? [];
        }
        // Read live from the affected player's point of view (CR 611.2c): a creature that arrives
        // later is in neither pile, so it can't attack. Two of these in one turn both bind.
        (ctx.state.attackRequirements ??= []).push({
          id: `ar-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          sourceCardId: source.cardId,
          affects: {
            kind: 'selector',
            selector: allOf(ofType('Creature'), YOURS),
            viewpointId: attacker.id,
          },
          requirements: [],
          restrictions: [
            { kind: 'cantAttackExcept', objectIds: allowed.map((permanent) => permanent.id) },
          ],
          expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
        });
        emit(ctx, 'attackRestriction', {
          source: source.name,
          player: attacker.id,
          allowed: allowed.map((permanent) => permanent.name),
        });
        break;
      }
      case 'returnExiledThisWayAtNextEndStep':
        if (exiledCardIds.length === 0) break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: source.controllerId,
          when: effect.at ?? 'endStep',
          // "Put a +1/+1 counter on ~" is about this very object.
          ...(effect.thenIfYours === undefined || source.id === undefined
            ? {}
            : { targetId: source.cardId, targetObjectId: source.id }),
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [
              {
                op: 'returnExiledCards',
                objectIds: exiledCardIds,
                ...(effect.haste === true ? { haste: true as const } : {}),
                ...(effect.tapped === true ? { tapped: true as const } : {}),
                ...(effect.withCounter === undefined ? {} : { withCounter: effect.withCounter }),
                ...(effect.thenIfYours === undefined
                  ? {}
                  : {
                      thenIfYours: effect.thenIfYours.map((then) =>
                        then.op === 'putCounters' && then.target === 'source'
                          ? { ...then, target: 'triggerObject' as const }
                          : then,
                      ),
                    }),
              },
            ],
            description: 'Return the exiled cards to the battlefield',
          },
          // An end step that already began (this resolved during it) is not "the next" one.
          expiry: 'onFire',
        });
        break;
      case 'returnExiledCards': {
        // A card that left exile meanwhile is a new object and stays where it is (CR 400.7).
        const cards = (
          effect.fromGraveyard === true
            ? ctx.state.players.flatMap((player) => player.graveyard)
            : ctx.state.exile
        ).filter((card) => effect.objectIds.includes(card.id));
        const returned = yield* moveObjects(ctx, cards, {
          zone: 'battlefield',
          ...(effect.fromGraveyard === true ? { controllerId: controller.id } : {}),
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(effect.withCounter === undefined
            ? {}
            : { withCounters: { [effect.withCounter]: 1 } }),
          ...(effect.withCounters === undefined
            ? {}
            : {
                withCounters: Object.fromEntries(
                  effect.withCounters.map((counter) => [counter, 1]),
                ),
              }),
          ...(effect.counterByType === undefined ? {} : { counterByType: effect.counterByType }),
        });
        const hasty = returned.flatMap((card) =>
          card?.zone === 'battlefield' ? [card as EnginePermanent] : [],
        );
        if (effect.haste === true && hasty.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(hasty, 'gain haste'),
            targetCardIds: hasty.map((perm) => perm.cardId),
            targetObjectIds: hasty.map((perm) => perm.id),
            kind: 'grantKeyword',
            keyword: 'haste',
            timestamp: ctx.state.nextTimestamp++,
          });
        if (
          effect.thenIfYours !== undefined &&
          hasty.some((permanent) => permanent.controllerId === controller.id)
        )
          yield* runWith(effect.thenIfYours);
        break;
      }
      case 'removeCreatedObjects': {
        // The same objects only (CR 400.7), all at once; a sacrifice only of what the
        // trigger's controller still controls (CR 701.21a).
        const members = [...new Set(effect.objectIds)].flatMap((id) => {
          const live = ctx.state.battlefield.find((permanent) => permanent.id === id);
          return live === undefined ||
            (effect.how === 'sacrifice' && live.controllerId !== controller.id)
            ? []
            : [live];
        });
        if (members.length > 0)
          yield* moveObjects(
            ctx,
            members,
            effect.how === 'sacrifice'
              ? { zone: 'graveyard', reason: 'sacrifice' }
              : { zone: effect.how === 'returnToHand' ? 'hand' : 'exile' },
          );
        break;
      }
      case 'sacrifice': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        // "Sacrifice this": only a permanent its controller still controls (CR 701.21a), so a
        // source that changed control in response stays.
        if (effect.target === 'source' && perm !== undefined && perm.controllerId !== controller.id)
          break;
        if (perm !== undefined)
          yield* moveObject(ctx, perm, { zone: 'graveyard', reason: 'sacrifice' });
        break;
      }
      case 'gainControlTarget': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        const duration = resolveControlChangeDuration(ctx, source, effect.duration);
        if (perm === undefined || duration === null) break;
        let newController = source.controllerId;
        const recipient = effect.recipient;
        if (
          recipient !== undefined &&
          'chooseOpponent' in recipient &&
          recipient.chooseOpponent === true
        ) {
          const opponent = yield* chooseOpponentRecipient(ctx, source, controller.id, perm.name);
          if (opponent === null) break;
          if (effect.recipientMay === true) {
            const answer = yield {
              decisionType: 'general' as const,
              player: opponent,
              prompt: `${source.name}: gain control of ${perm.name}?`,
              options: [
                plainOption({
                  type: 'accept',
                  description: `Gain control of ${perm.name}`,
                  verb: `Gain control of ${perm.name}`,
                }),
                plainOption({ type: 'decline', description: 'Decline', verb: 'Decline' }),
              ],
            };
            if (answer.index !== 0) break;
          }
          newController = opponent;
        } else if (recipient !== undefined && 'targetPlayer' in recipient) {
          const recipientId = ref(recipient.targetPlayer);
          const player = ctx.state.players.find(
            (candidate) => candidate.id === recipientId && !candidate.hasLost,
          );
          if (player === undefined) break;
          newController = player.id;
        } else if (recipient !== undefined && 'eventPlayer' in recipient) {
          const player = drawRecipient('eventPlayer');
          if (player.hasLost) break;
          newController = player.id;
        }
        const change = perm.controllerId !== newController;
        changeController(ctx, perm, newController, duration);
        if (change)
          emit(ctx, 'gainControl', {
            source: source.name,
            target: perm.name,
            newController,
          });
        if (change && effect.ifChanged !== undefined)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.ifChanged },
            targets,
            triggerObjectCardId,
            extraScope,
          );
        break;
      }
      case 'putCounters': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        if (
          effect.onlyIf !== undefined &&
          !matchesSelector(ctx, perm, effect.onlyIf, {
            cardId: source.cardId,
            controllerId: controller.id,
          })
        )
          break;
        yield* addCounters(ctx, source, perm, effect.counter, amountOf(effect.count));
        break;
      }
      case 'putCounterByPermanentType': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        const isPlaneswalker = computeCharacteristics(ctx, perm).types.includes('Planeswalker');
        yield* addCounters(
          ctx,
          source,
          perm,
          isPlaneswalker ? effect.planeswalkerCounter : effect.creatureCounter,
          amountOf(effect.count),
        );
        break;
      }
      case 'putCountersEach': {
        // Like the `…EachUntilEot` primitives, the affected set is fixed here at resolution
        // (CR 611.2c) — but counters are a permanent change, so nothing is recorded to undo.
        // The count is read once (CR 608.2h): Ouroboroid's "X is this creature's power" does not
        // grow as its own counters land.
        const count = amountOf(effect.count);
        const affected = affectedBy(ctx, source, effect.selector);
        const own = effect.timesOwn;
        // Every creature's own number is read before any counter lands.
        const each = new Map(
          own === undefined
            ? []
            : affected.map((perm) => {
                const stat =
                  own === 'powerOverBase'
                    ? effectivePT(ctx, perm).power -
                      (computeCharacteristics(ctx, perm).basePower ?? 0)
                    : effectivePT(ctx, perm)[own];
                return [perm, Math.max(0, stat)] as const;
              }),
        );
        yield* putCountersTogether(
          ctx,
          source,
          affected,
          effect.counter,
          (perm) => count * (each.get(perm) ?? 1),
        );
        break;
      }
      case 'putCountersOnCreaturesTargetPlayerControls': {
        const playerId = ref(effect.target);
        if (playerId === null) break;
        const count = amountOf(effect.count);
        const permanents = ctx.state.battlefield.filter(
          (candidate) =>
            candidate.controllerId === playerId &&
            computeCharacteristics(ctx, candidate).types.includes('Creature'),
        );
        yield* addCounterPlacements(
          ctx,
          source,
          permanents.map((perm) => ({
            perm,
            counter: effect.counter,
            count,
            placingPlayerId: playerId as PlayerId,
          })),
        );
        break;
      }
      case 'returnToHandEach': {
        // The affected set is fixed before anything moves (CR 611.2c): bouncing the first
        // permanent can change what the selector would match (an anthem leaving, a type-changer
        // going away), and a mass bounce must not re-derive its own targets mid-resolution.
        // They leave in one event, so leave triggers see each other leave (CR 603.10a).
        const returning = massAffected(effect);
        const objects = returning.map((perm) => ({
          controllerId: perm.controllerId,
          creature: isCreaturePermanent(ctx, perm),
          token: perm.isToken,
          perm,
        }));
        yield* movePermanentsTogether(ctx, returning, {
          zone: 'hand',
        });
        const gone = objects.filter(({ perm }) => findPermanent(ctx, perm.id) === undefined);
        removedThisWay = { how: 'returned', objects: gone };
        if (
          effect.ifYoursReturned !== undefined &&
          gone.filter((object) => object.controllerId === controller.id && !object.token).length >=
            effect.ifYoursReturned.atLeast
        )
          yield* runWith(effect.ifYoursReturned.then);
        break;
      }
      case 'exileEach': {
        // Same fixed-set rule as `returnToHandEach`/`destroyEach` above it.
        const affected = massAffected(effect).filter(
          (permanent) =>
            effect.exceptCreatedThisWay !== true || !createdThisWayIds().includes(permanent.id),
        );
        noteExiled(affected);
        const gone = yield* movePermanentsTogether(ctx, affected, { zone: 'exile' });
        noteExiledCards(gone);
        const holder = effect.linked === true ? sourcePermanent() : undefined;
        if (holder !== undefined)
          holder.exiledWithIds = [
            ...(holder.exiledWithIds ?? []),
            ...gone.flatMap((card) => (card?.zone === 'exile' ? [card.id] : [])),
          ];
        break;
      }
      case 'graveyardToBattlefieldEach':
      case 'graveyardToHandEach': {
        // "Return all Zombie cards from your graveyard to the battlefield." One simultaneous move:
        // every returned creature is on the battlefield before any enters trigger is checked, so
        // each sees the others enter (CR 603.6a), and leaving the graveyard is one event.
        // `scope: 'all'` reads every graveyard ("Put all creature cards from all graveyards onto
        // the battlefield under your control", Rise of the Dark Realms); the cards still enter
        // under the source's controller, and a card returned to hand goes to its owner's hand.
        const owners =
          effect.scope === 'all' ? ctx.state.players : [playerById(ctx, source.controllerId)];
        const bounds: Selector[] = [];
        if (effect.op === 'graveyardToBattlefieldEach') {
          if (effect.minManaValue !== undefined)
            bounds.push(manaValueAtLeast(amountOf(effect.minManaValue)));
          if (effect.maxManaValue !== undefined)
            bounds.push(manaValueAtMost(amountOf(effect.maxManaValue)));
        }
        const filter = bounds.length === 0 ? effect.filter : allOf(effect.filter, ...bounds);
        const matching = owners.flatMap((owner) =>
          owner.graveyard.filter((card) =>
            selectMatches(cardZoneCandidate(ctx, card, owner.id), filter, {
              cardId: source.cardId,
              controllerId: source.controllerId,
            }),
          ),
        );
        const back = yield* moveObjects(
          ctx,
          matching,
          effect.op === 'graveyardToBattlefieldEach'
            ? {
                zone: 'battlefield',
                ...(effect.under === 'owner' ? {} : { controllerId: source.controllerId }),
                ...(effect.tapped === true ? { entersTapped: true } : {}),
                ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
              }
            : { zone: 'hand' },
        );
        if (effect.op === 'graveyardToBattlefieldEach' && effect.exileAtYourNextUpkeep === true)
          for (const object of back)
            if (object !== null && object.zone === 'battlefield')
              ctx.state.delayedTriggers.push({
                id: `dt-${ctx.state.nextObjectNum++}`,
                sourceCardId: source.cardId,
                sourceOracleId: source.oracleId,
                controllerId: controller.id,
                targetId: object.cardId,
                targetObjectId: object.id,
                when: 'upkeep',
                ability: {
                  kind: 'triggered',
                  targets: [],
                  effects: [{ op: 'exile', target: 'triggerObject' }],
                  description: `Exile ${object.name}`,
                },
                expiry: 'onFire',
                player: 'you',
              });
        break;
      }
      case 'returnOneFromYourGraveyardToBattlefield': {
        const owner = playerById(ctx, source.controllerId);
        const candidates = owner.graveyard.filter((card) =>
          selectMatches(cardZoneCandidate(ctx, card, owner.id), effect.filter, {
            cardId: source.cardId,
            controllerId: source.controllerId,
          }),
        );
        if (candidates.length === 0) break;
        let selected = candidates[0]!;
        if (new Set(candidates.map((card) => card.name)).size > 1) {
          const choice = yield {
            decisionType: 'general',
            player: source.controllerId,
            prompt: `${source.name}: choose a card to return from your graveyard to the battlefield`,
            presentationSource: presentedSource(ctx, source),
            // No raw `payload`: graveyard cards have no click affordance in the viewer, so a
            // payload-derived `subjectId` would strand the option (see Kairi above).
            options: candidates.map((card) =>
              cardOption(ctx, card, {
                viewerId: source.controllerId,
                type: 'choose',
                description: `Return ${card.name} to the battlefield`,
                verb: 'Return',
                role: 'affirm',
              }),
            ),
          };
          selected = optionAt(
            candidates,
            choice,
            'resolve.returnOneFromYourGraveyardToBattlefield',
          );
        }
        emit(ctx, 'graveyardToBattlefield', { target: selected.name, source: source.name });
        yield* moveObject(ctx, selected, {
          zone: 'battlefield',
          controllerId: source.controllerId,
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(effect.arrivesWith === undefined
            ? {}
            : {
                withCounters: {
                  [effect.arrivesWith.counter]: amountOf(effect.arrivesWith.count),
                },
              }),
        });
        break;
      }
      case 'grantHasteOnResolution': {
        // Paired with a reanimation op on the same slot, so the returned creature can attack the
        // turn it arrives. Until end of turn, like every other printed "gains haste" rider.
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} gains haste until end of turn`,
          targetCardIds: [perm.cardId],
          kind: 'grantKeyword',
          keyword: 'haste',
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'copyEachTargetedSpell': {
        // Display of Power's "copy any number of target instant or sorcery spells": one copy per
        // chosen spell, each controlled by this ability's controller (CR 707.10).
        for (const id of countTargets?.[effect.targetSlot] ?? []) {
          const original = ctx.state.stack.find(
            (entry) => entry.id === id && entry.kind === 'spell',
          );
          if (original === undefined) continue;
          yield* copySpellOnStack(
            ctx,
            original,
            controller.id,
            source.name,
            effect.newTargets === true,
          );
        }
        break;
      }
      case 'removeCounters': {
        const id = ref(effect.target);
        const permanent = id === null ? undefined : findPermanent(ctx, id);
        if (permanent === undefined) break;
        removeSomeCounters(ctx, permanent, effect.counter, amountOf(effect.count));
        break;
      }
      case 'removeAllCounters': {
        const id = ref(effect.target);
        const permanent = id === null ? undefined : findPermanent(ctx, id);
        if (permanent !== undefined) removeEveryCounter(ctx, permanent);
        break;
      }
      case 'removeAllCountersEach':
        for (const permanent of affectedBy(ctx, source, effect.selector))
          removeEveryCounter(ctx, permanent);
        break;
      case 'removeCountersEach': {
        // The counterpart to `putCountersEach`, and NOT symmetric with it: removal is capped at
        // what is actually there (CR 122.1c — you cannot remove counters a permanent lacks), and
        // the key is deleted at zero so `hasCounters`/`sourceHasCounters` read a clean absence
        // rather than a lingering 0.
        for (const perm of affectedBy(ctx, source, effect.selector)) {
          const present = counterCount(perm.counters, effect.counter);
          const removed =
            effect.count === 'all' ? present : Math.min(present, amountOf(effect.count));
          if (removed <= 0) continue;
          const left = present - removed;
          if (left === 0) delete perm.counters[effect.counter];
          else setCounterCount(perm.counters, effect.counter, left);
          expireCounterBoundAttackRestrictions(perm);
          if (effect.counter === 'time') queueVanishingSacrifice(ctx, perm, present);
          emit(ctx, 'removeCounter', {
            target: perm.name,
            counter: effect.counter,
            count: removed,
          });
        }
        break;
      }
      case 'doubleCountersTarget': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (perm === undefined) break;
        for (const [counter, count] of Object.entries(perm.counters)) {
          if (effect.counter !== undefined && counter !== effect.counter) continue;
          if (count > 0) yield* addCounters(ctx, source, perm, counter, count);
        }
        break;
      }
      case 'doubleCountersEachChosen':
        for (const perm of legalChosenPermanents(effect.targetSlot)) {
          for (const [counter, count] of Object.entries(perm.counters)) {
            if (count > 0) yield* addCounters(ctx, source, perm, counter, count);
          }
        }
        break;
      case 'doubleCountersEach':
        for (const perm of affectedBy(ctx, source, effect.selector)) {
          for (const [counter, count] of Object.entries(perm.counters)) {
            if (effect.counter !== undefined && counter !== effect.counter) continue;
            if (count > 0) yield* addCounters(ctx, source, perm, counter, count);
          }
        }
        break;
      case 'givePlayerCounters': {
        const id =
          typeof effect.who === 'number' ||
          typeof effect.who === 'object' ||
          effect.who === 'eventPlayer'
            ? ref(effect.who)
            : null;
        const players =
          effect.who === 'you'
            ? [controller]
            : effect.who === 'eachOpponent'
              ? opponentsOf(ctx, controller.id)
              : playersInApnapOrder(ctx).filter(
                  (player) => effect.who === 'eachPlayer' || player.id === id,
                );
        givePlayerCounters(ctx, source, players, effect.counter, amountOf(effect.count));
        break;
      }
      case 'radiation':
        yield* radiation(ctx, controller);
        break;
      case 'repeatProcess':
        yield* repeatProcess(ctx, source, controller, effect.loop);
        break;
      case 'sacrificeEachUnlessLifePaid':
        yield* sacrificeEachUnlessLifePaid(ctx, source, Math.max(0, amountOf(effect.amount)));
        break;
      case 'flipUntilBothHeads': {
        const id = ref(effect.target);
        const opponent = ctx.state.players.find((player) => player.id === id);
        if (opponent !== undefined) yield* flipUntilBothHeads(ctx, source, [controller, opponent]);
        break;
      }
      case 'mayCopyThisSpell': {
        if (effect.by === 'you') {
          const spell = source.resolvingStackObject;
          if (
            spell !== undefined &&
            (yield* playerAccepts(
              controller.id,
              `copy ${source.name}?`,
              `Copy ${source.name}`,
              "Don't copy it",
            ))
          )
            yield* copySpellOnStack(ctx, spell, controller.id, source.name, true);
          break;
        }
        // "That player or that permanent's controller", as they last controlled it (CR 608.2h).
        const id = ref(effect.target);
        const affected =
          ctx.state.players.find((player) => player.id === id) ??
          ctx.state.players.find((player) => player.id === ref({ controllerOf: effect.target }));
        const original = source.resolvingStackObject;
        if (affected === undefined || affected.hasLost || original === undefined) break;
        if (yield* acceptsChain(ctx, source, affected, effect))
          yield* copySpellOnStack(ctx, original, affected.id, source.name, true);
        break;
      }
      case 'drawUpToOpponentsHand':
        yield* drawUpToOpponentsHand(ctx, source, controller);
        break;
      case 'commanderManaValueThen':
        yield* runWith(effect.then, {
          x: yield* commanderManaValue(ctx, source, controller, effect.greatest === true),
        });
        break;
      case 'chosenPairByDifference': {
        const { pair, difference } = yield* choosePair(ctx, source, controller);
        yield* drawCards(ctx, controller, difference);
        for (const perm of pair) {
          if (findPermanent(ctx, perm.id) === undefined) continue;
          pumpUntilEot(perm, difference, difference);
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${perm.name} gains trample until end of turn`,
            targetCardIds: [perm.cardId],
            targetObjectIds: [perm.id],
            kind: 'grantKeyword',
            keyword: 'trample',
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        break;
      }
      case 'playerMayLet': {
        const id = ref(effect.player) as unknown as PlayerId | null;
        const player = ctx.state.players.find((candidate) => candidate.id === id);
        if (
          player !== undefined &&
          !player.hasLost &&
          (yield* playerAccepts(player.id, `${effect.description}?`, effect.description, 'Decline'))
        )
          yield* runWith(effect.then);
        break;
      }
      case 'sacrificeLeastPower':
        yield* sacrificeLeastPower(ctx, source, ref(effect.player) as unknown as PlayerId | null);
        break;
      case 'tapAnyNumberThen': {
        const tapped = yield* tapAnyNumber(ctx, source, effect.selector);
        if (effect.counterOnEach !== undefined)
          for (const perm of tapped) yield* addCounters(ctx, source, perm, effect.counterOnEach, 1);
        yield* runWith(effect.then, { x: tapped.length });
        break;
      }
      case 'attachAnyNumberTo':
        yield* attachAnyNumberTo(ctx, source, effect.selector, ref(effect.target));
        break;
      case 'flipCoinsThen': {
        let won = 0;
        for (let flip = 0; flip < effect.count; flip++) {
          const win = yield* flipCoin(ctx, source, controller);
          emit(
            ctx,
            'coinFlip',
            { player: controller.id, source: source.name, won: win },
            controller.id,
          );
          if (win) won++;
        }
        if (won > 0) yield* runWith(effect.then, { x: won });
        break;
      }
      case 'destroyEachOnTails': {
        // Heads and tails, not a call (CR 705.3): Krark's Thumb still lets a flip be ignored.
        const tails: EnginePermanent[] = [];
        for (const permanent of affectedBy(ctx, source, effect.selector)) {
          const heads = yield* flipCoin(ctx, source, controller);
          emit(ctx, 'coinFlip', {
            player: controller.id,
            source: source.name,
            target: permanent.name,
            won: heads,
          });
          if (!heads) tails.push(permanent);
        }
        yield* destroySimultaneously(ctx, source, tails, false);
        break;
      }
      case 'opponentsOfDrawAndGain': {
        const id = ref(effect.player) as unknown as PlayerId | null;
        if (id === null) break;
        const others = playersInApnapOrder(ctx).filter((player) => player.id !== id);
        for (const player of others) yield* drawCards(ctx, player, effect.cards);
        const life = amountOf(effect.life);
        for (const player of others) yield* gainLife(ctx, player, life);
        break;
      }
      case 'chosenPowerThen':
        yield* runWith(effect.then, {
          x: Math.max(
            0,
            legalChosenPermanents(effect.targetSlot).reduce(
              (sum, permanent) => sum + effectivePT(ctx, permanent).power,
              0,
            ),
          ),
        });
        break;
      case 'opponentsExileUntilTotal':
        yield* opponentsExileUntilTotal(ctx, source, amountOf(effect.total));
        break;
      case 'exileAllButChosenColors':
        yield* exileAllButChosenColors(ctx, source);
        break;
      case 'returnFromGraveyard':
        yield* returnFromGraveyard(
          ctx,
          source,
          effect,
          effect.count === undefined ? undefined : amountOf(effect.count),
        );
        break;
      case 'keepCardsOnLibrary':
        yield* keepCardsOnLibrary(ctx, source, effect.count);
        break;
      case 'joinForces': {
        let total = 0;
        for (const player of [controller, ...opponentsOf(ctx, controller.id)])
          total += yield* paysAnyAmount(ctx, source, player);
        yield* runWith(effect.then, { x: total });
        break;
      }
      case 'revealCreatureForLife':
        yield* revealCreatureForLife(ctx, source);
        break;
      case 'exileHandThenDraw':
        yield* exileHandThenDraw(ctx, source);
        break;
      case 'tokensFightEach':
        createdThisResolutionEvent.push(...(yield* tokensFightEach(ctx, source, effect)));
        break;
      case 'castDiscardedFree': {
        const card = controller.graveyard.find((candidate) =>
          (scope.discardedThisWay ?? []).some((fact) => fact.cardId === candidate.cardId),
        );
        if (
          card !== undefined &&
          freeCardIsCastable(ctx, card, controller.id) &&
          (yield* playerAccepts(
            controller.id,
            `cast ${card.name} without paying its mana cost?`,
            `Cast ${card.name}`,
            "Don't cast it",
          ))
        )
          yield* resolveFreeCard(ctx, card, controller.id);
        break;
      }
      case 'giveTargetPoisonCounters': {
        const count = amountOf(effect.count);
        const players =
          effect.target === 'eachOpponent'
            ? opponentsOf(ctx, controller.id)
            : effect.target === 'eachPlayer'
              ? ctx.state.players.filter((player) => !player.hasLost)
              : (() => {
                  const id = ref(effect.target);
                  const player =
                    id === null ? undefined : ctx.state.players.find((p) => p.id === id);
                  return player === undefined ? [] : [player];
                })();
        for (const player of players) {
          player.poisonCounters += count;
          notePutsCounters(ctx, controller.id, player.id, count);
          emit(
            ctx,
            'counters',
            {
              source: source.name,
              target: player.id,
              counter: 'poison',
              added: count,
              total: player.poisonCounters,
            },
            controller.id,
          );
        }
        break;
      }
      case 'createEmblem': {
        const ownerId = effect.forPlayer === undefined ? controller.id : ref(effect.forPlayer);
        const owner =
          ownerId === null ? undefined : ctx.state.players.find((player) => player.id === ownerId);
        if (owner === undefined || owner.hasLost) break;
        owner.emblems.push({
          id: `emblem-${ctx.state.nextObjectNum++}`,
          name: effect.name,
          controllerId: owner.id,
          abilities: effect.abilities,
          ...(effect.staticEffects === undefined
            ? {}
            : { staticEffects: effect.staticEffects, timestamp: ctx.state.nextTimestamp++ }),
          ...(effect.ruleStatics === undefined ? {} : { ruleStatics: effect.ruleStatics }),
        });
        emit(ctx, 'createEmblem', { player: owner.id, name: effect.name }, owner.id);
        break;
      }
      case 'thisTurnAbility': {
        // Kept with the player's emblems, which every event already reads, until cleanup. "The
        // chosen type" (Progenitor's Icon) is fixed now, while the source is known to have it.
        const chosen = ctx.state.battlefield.find((perm) => perm.id === source.id)?.chosenOption;
        controller.emblems.push({
          id: `emblem-${ctx.state.nextObjectNum++}`,
          name: ctx.defs.get(source.oracleId)?.name ?? source.name,
          controllerId: controller.id,
          abilities: effect.abilities,
          ...(effect.ruleStatics === undefined
            ? {}
            : {
                ruleStatics: bindChosenSubtype(
                  effect.ruleStatics,
                  chosen === undefined ? [] : [chosen],
                ).map((rule) =>
                  (rule.kind === 'castAsThoughFlash' ||
                    rule.kind === 'costReduction' ||
                    rule.kind === 'castWithoutPayingManaCost' ||
                    rule.kind === 'spellsHaveCascade') &&
                  rule.nextMatchingSpell === true
                    ? {
                        ...rule,
                        ...(rule.kind === 'costReduction'
                          ? { amount: { kind: 'const', n: amountOf(rule.amount) } }
                          : {}),
                        afterSpells: controller.spellsCastThisTurnRecords?.length ?? 0,
                      }
                    : // "Where X is …" is worked out once, as this resolves (CR 608.2h).
                      rule.kind === 'costReduction'
                      ? { ...rule, amount: { kind: 'const', n: amountOf(rule.amount) } }
                      : rule,
                ),
              }),
          thisTurn: {
            sourceCardId: source.cardId,
            ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
            sourceOracleId: source.oracleId as never,
            ...(effect.untilYourNextTurn === true ? { untilYourNextTurn: true as const } : {}),
          },
        });
        break;
      }
      case 'gainEnergy': {
        const amount = amountOf(effect.amount);
        if (amount > 0) {
          controller.energy += amount;
          notePutsCounters(ctx, controller.id, controller.id, amount);
          emit(
            ctx,
            'energy',
            { player: controller.id, amount, total: controller.energy },
            controller.id,
          );
        }
        break;
      }
      case 'mill': {
        const count = amountOf(effect.count);
        for (const top of millBatch(ctx, controller, count)) {
          yield* moveObject(ctx, top, { zone: 'graveyard' });
          emit(
            ctx,
            'mill',
            { player: controller.id, cardId: top.cardId, name: top.name },
            controller.id,
          );
        }
        break;
      }
      case 'draw': {
        const drawingPlayer = drawRecipient(effect.player);
        yield* drawCards(ctx, drawingPlayer, amountOf(effect.count));
        break;
      }
      case 'additionalLandPlaysThisTurn': {
        const turn = ctx.state.turnNumber;
        const earlier = controller.additionalLandPlays;
        controller.additionalLandPlays = {
          turn,
          count: (earlier?.turn === turn ? earlier.count : 0) + amountOf(effect.count),
        };
        break;
      }
      case 'discard':
        noteDiscarded(
          (yield* discardCards(
            ctx,
            controller,
            typeof effect.count === 'number' ? effect.count : amountOf(effect.count),
          )).map(({ card }) => card),
        );
        break;
      case 'discardUnlessDiscard': {
        const discarderId = effect.player === undefined ? controller.id : ref(effect.player);
        const discarder = ctx.state.players.find((player) => player.id === discarderId);
        if (discarder === undefined || discarder.hasLost) break;
        const selectorSource = { cardId: source.cardId, controllerId: discarder.id };
        const matching = discarder.hand.filter((card) =>
          selectMatches(cardZoneCandidate(ctx, card, discarder.id), effect.filter, selectorSource),
        );
        const single =
          matching.length === 0
            ? null
            : yield* chooseCard(ctx, {
                player: discarder.id,
                prompt: `${source.name}: discard a matching card, or discard ${counted(effect.count, 'card')}`,
                cards: matching,
                type: 'discard',
                verb: 'Discard',
                decline: {
                  type: 'decline',
                  description: `Discard ${counted(effect.count, 'card')} instead`,
                  verb: `Discard ${effect.count}`,
                },
              });
        const card =
          single === null ? undefined : discarder.hand.find((entry) => entry.id === single.id);
        if (card !== undefined) yield* discardCard(ctx, card, discarder.id, 'effect');
        else yield* discardCards(ctx, discarder, effect.count);
        break;
      }
      case 'mayDiscardThenDraw': {
        if (controller.hand.length === 0) break;
        const least = Math.min(effect.count, effect.instead?.count ?? effect.count);
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt:
            `${source.name}: you may discard a card. If you do, draw ` +
            `${effect.instead === undefined ? '' : 'at least '}` +
            `${least === 1 ? 'a card' : `${least} cards`}.`,
          cards: [...controller.hand],
          type: 'discard',
          verb: 'Discard',
          decline: { type: 'decline', description: "Don't discard", verb: 'Decline' },
        });
        const card =
          chosen === null ? undefined : controller.hand.find((entry) => entry.id === chosen.id);
        if (card === undefined) break;
        // The discarded card's characteristics as it was discarded (CR 608.2h).
        const candidate = cardZoneCandidate(ctx, card, controller.id);
        yield* discardCard(ctx, card, controller.id, 'effect');
        const instead = effect.instead;
        const draws =
          instead !== undefined &&
          selectMatches(candidate, instead.filter, {
            cardId: source.cardId,
            controllerId: controller.id,
          })
            ? instead.count
            : effect.count;
        yield* drawCards(ctx, controller, draws);
        break;
      }
      case 'connive': {
        // CR 701.50a/d: the conniving permanent's controller draws N, then discards N; each
        // nonland card discarded puts a +1/+1 counter on it. CR 701.50b: if it has left the
        // battlefield, the player who last controlled it still draws and discards, and no
        // counter is put on anything. CR 701.50e: connive 0 does nothing.
        const n = effect.count === undefined ? 1 : Math.max(0, amountOf(effect.count));
        if (n === 0) break;
        let conniver: EnginePermanent | undefined;
        let connivingPlayer = controller;
        if (effect.target === undefined) {
          conniver = sourcePermanent();
        } else {
          const targetId = ref(effect.target);
          if (targetId === null) break;
          conniver = findPermanent(ctx, targetId);
          if (conniver === undefined) break;
          connivingPlayer =
            ctx.state.players.find((p) => p.id === conniver?.controllerId) ?? controller;
        }
        yield* connivePermanent(conniver, connivingPlayer, n);
        break;
      }
      case 'conniveEachChosen':
        for (const conniver of legalChosenPermanents(effect.targetSlot))
          yield* connivePermanent(conniver, playerById(ctx, conniver.controllerId), 1);
        break;
      case 'putAnyFromHandOnBottomThenDraw':
        yield* putAnyFromHandOnBottomThenDraw(ctx, source, controller, effect.extra, effect.max);
        break;
      case 'putFromHandOnLibraryTop':
        yield* putFromHandOnLibraryTop(
          ctx,
          source,
          controller,
          amountOf(effect.count),
          effect.anyOrder,
        );
        break;
      case 'discardAtRandom':
        noteDiscarded(yield* discardAtRandomCards(ctx, controller, amountOf(effect.count)));
        break;
      case 'discardTarget': {
        const playerId = ref(effect.target);
        const player = ctx.state.players.find((candidate) => candidate.id === playerId);
        if (player === undefined || player.hasLost) break;
        if (effect.atRandom === true)
          yield* discardAtRandomCards(ctx, player, amountOf(effect.count));
        else yield* discardCards(ctx, player, amountOf(effect.count));
        break;
      }
      case 'discardOrLoseLife': {
        const player = ctx.state.players.find((candidate) => candidate.id === ref(effect.target));
        if (player === undefined || player.hasLost) break;
        const amount = amountOf(effect.amount);
        const card = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `Discard a card or lose ${amount} life.`,
          cards: player.hand,
          type: 'discard',
          verb: 'Discard',
          decline: {
            type: 'decline',
            description: `Lose ${amount} life`,
            verb: `Lose ${amount} life`,
          },
        });
        if (card === null) loseLife(ctx, player, amount);
        else yield* discardCard(ctx, card, player.id);
        break;
      }
      case 'sacrificeNonlandOrDiscardOrLoseLife': {
        const player = ctx.state.players.find((candidate) => candidate.id === ref(effect.target));
        if (player === undefined || player.hasLost) break;
        const permanents = ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === player.id &&
            canBeSacrificed(ctx, permanent) &&
            !computeCharacteristics(ctx, permanent).types.includes('Land'),
        );
        const choices = [
          { type: 'loseLife', description: `Lose ${amountOf(effect.amount)} life` },
          ...(permanents.length === 0
            ? []
            : [{ type: 'sacrifice', description: 'Sacrifice a nonland permanent' }]),
          ...(player.hand.length === 0 ? [] : [{ type: 'discard', description: 'Discard a card' }]),
        ];
        const outcome = yield {
          decisionType: 'general' as const,
          player: player.id,
          prompt: 'Lose life unless you sacrifice a nonland permanent or discard a card.',
          options: choices,
        };
        const choice = choices[outcome.index];
        if (choice?.type === 'sacrifice') {
          const permanent = yield* chooseCard(ctx, {
            player: player.id,
            prompt: 'Sacrifice a nonland permanent.',
            cards: permanents,
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (permanent !== null)
            yield* movePermanentsToGraveyard(ctx, [permanent as EnginePermanent], 'sacrifice');
        } else if (choice?.type === 'discard') {
          yield* discardCards(ctx, player, 1);
        } else loseLife(ctx, player, amountOf(effect.amount));
        break;
      }
      case 'eachPlayerDraws': {
        const count = Math.max(0, Math.floor(amountOf(effect.count)));
        const { controlling } = effect;
        // Who controls one is checked once, before anyone draws.
        const drawing = playersInApnapOrder(ctx).filter(
          (player) =>
            controlling === undefined ||
            ctx.state.battlefield.some(
              (perm) =>
                perm.controllerId === player.id && matchesSelector(ctx, perm, controlling, source),
            ),
        );
        for (const player of drawing) {
          if (player.hasLost || (effect.scope === 'opponents' && player.id === controller.id))
            continue;
          if (effect.exceptEventPlayer === true && player.id === scope.eventPlayerId) continue;
          yield* drawCards(ctx, player, count);
        }
        break;
      }
      case 'millEachPlayer': {
        const count = Math.max(0, Math.floor(amountOf(effect.count)));
        const buried: EngineCardObject[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost || (effect.scope === 'opponents' && player.id === controller.id))
            continue;
          for (const top of millBatch(ctx, player, count)) {
            const moved = yield* moveObject(ctx, top, { zone: 'graveyard' });
            if (moved?.zone === 'graveyard') buried.push(moved as EngineCardObject);
            emit(
              ctx,
              'mill',
              { player: player.id, cardId: top.cardId, name: top.name },
              controller.id,
            );
          }
        }
        if (effect.milledX !== undefined)
          yield* runWith(effect.milledX.then, { x: milledMatching(buried, effect.milledX.filter) });
        break;
      }
      case 'discardChosenPlayers': {
        const chosen = new Set(chosenReferents(effect.targetSlot));
        const count = Math.max(0, Math.floor(amountOf(effect.count)));
        const selections: { player: EnginePlayerState; cards: EngineCardObject[] }[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost || !chosen.has(player.id)) continue;
          const cards: EngineCardObject[] = [];
          for (let i = 0; i < count; i++) {
            const available = player.hand.filter((card) => !cards.includes(card));
            if (available.length === 0) break;
            const card = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `Discard a card${pickOf(i, count)}.`,
              cards: available,
              type: 'discard',
              verb: 'Discard',
            });
            if (card === null) throw new Error('engine bug: discard choice was not in hand');
            cards.push(card);
          }
          selections.push({ player, cards });
        }
        for (const selection of selections)
          for (const card of selection.cards) yield* discardCard(ctx, card, selection.player.id);
        break;
      }
      case 'millAndLoseLifeChosenPlayers': {
        const chosen = new Set(chosenReferents(effect.targetSlot));
        const count = Math.max(0, Math.floor(amountOf(effect.count)));
        const amount = amountOf(effect.amount);
        const players = playersInApnapOrder(ctx).filter(
          (player) => !player.hasLost && chosen.has(player.id),
        );
        for (const player of players)
          for (const top of millBatch(ctx, player, count)) {
            yield* moveObject(ctx, top, { zone: 'graveyard' });
            emit(
              ctx,
              'mill',
              { player: player.id, cardId: top.cardId, name: top.name },
              controller.id,
            );
          }
        for (const player of players) loseLife(ctx, player, amount);
        break;
      }
      case 'eachPlayerLosesLifeAndDraws': {
        const players = playersInApnapOrder(ctx).filter((player) => !player.hasLost);
        const amount = amountOf(effect.amount);
        const count = amountOf(effect.count);
        for (const player of players) loseLife(ctx, player, amount);
        for (const player of players) yield* drawCards(ctx, player, count);
        break;
      }
      case 'lookAtHand': {
        const playerId = ref(effect.target);
        const player = ctx.state.players.find((candidate) => candidate.id === playerId);
        if (player === undefined || player.hasLost || player.id === controller.id) break;
        const known = (controller.knownHandCards ?? []).filter(
          (entry) => entry.owner !== player.id && liveKnownHandCard(ctx, entry) !== undefined,
        );
        if (effect.atRandom === true) {
          // What it already knew of that hand it still knows.
          known.push(
            ...(controller.knownHandCards ?? []).filter((entry) => entry.owner === player.id),
          );
          const card = player.hand[ctx.rng.nextInt(Math.max(1, player.hand.length))];
          if (card !== undefined) known.push({ owner: player.id, objectId: card.id });
        } else for (const card of player.hand) known.push({ owner: player.id, objectId: card.id });
        controller.knownHandCards = known;
        // The event names no cards: the shared log, replays and spectators learn only that it
        // happened (CR 701.20a: looking is not revealing).
        emit(
          ctx,
          'lookAtHand',
          {
            player: controller.id,
            target: player.id,
            count: effect.atRandom === true ? Math.min(1, player.hand.length) : player.hand.length,
          },
          controller.id,
        );
        break;
      }
      case 'lookAtTopCardOf': {
        const player = ctx.state.players.find((candidate) => candidate.id === ref(effect.target));
        const top = player?.library[0];
        if (player === undefined || player.hasLost || top === undefined) break;
        controller.knownLibraryTops = [
          ...(controller.knownLibraryTops ?? []).filter((entry) => entry.owner !== player.id),
          { owner: player.id, objectId: top.id },
        ];
        // The look is private (CR 701.20a): the event names no card.
        emit(ctx, 'lookAtLibraryTop', { player: controller.id, target: player.id }, controller.id);
        break;
      }
      case 'returnRandomFromGraveyard': {
        const from: SelectorSource = { cardId: source.cardId, controllerId: controller.id };
        const ownerId = effect.target === undefined ? controller.id : ref(effect.target);
        const owner = ctx.state.players.find((player) => player.id === ownerId);
        if (owner === undefined) break;
        const matching = owner.graveyard.filter((card) =>
          selectMatches(offBattlefieldCandidate(ctx, card, owner.id), effect.filter, from),
        );
        ctx.rng.shuffle(matching);
        const chosen = matching.slice(
          0,
          typeof effect.count === 'number' ? effect.count : amountOf(effect.count),
        );
        if (chosen.length === 0) {
          noop(ctx, 'returnRandomFromGraveyard', 'nothingQualifies');
          break;
        }
        const { battlefieldIf } = effect;
        if (battlefieldIf !== undefined) {
          for (const card of chosen)
            yield* moveObject(
              ctx,
              card,
              selectMatches(cardZoneCandidate(ctx, card, controller.id), battlefieldIf, from)
                ? { zone: 'battlefield', controllerId: controller.id }
                : { zone: 'hand' },
            );
          break;
        }
        yield* moveObjects(
          ctx,
          chosen,
          effect.to === 'hand'
            ? { zone: 'hand' }
            : { zone: 'battlefield', controllerId: controller.id },
        );
        break;
      }
      case 'nextSpellHasPaymentAid': {
        const turn = (ctx.state.nextSpellPaymentAids ??= {});
        turn[controller.id] = [...new Set([...(turn[controller.id] ?? []), effect.aid])];
        emit(
          ctx,
          'nextSpellHasPaymentAid',
          { source: source.name, aid: effect.aid },
          controller.id,
        );
        break;
      }
      case 'attachFoundTo': {
        for (const cardId of effectBindings.get(effect.bind) ?? []) {
          const attachment = ctx.state.battlefield.find((perm) => perm.cardId === cardId);
          if (attachment === undefined) continue;
          const hosts = affectedBy(ctx, source, effect.selector).filter(
            (host) => host.id !== attachment.id && canAttach(ctx, attachment, host),
          );
          const host = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: attach ${attachment.name} to a creature you control`,
            cards: hosts,
            type: 'attach',
            verb: 'Attach',
          });
          if (host !== null) attachPermanent(ctx, attachment, host as EnginePermanent);
        }
        break;
      }
      case 'revealHandAndDiscard': {
        const playerId = ref(effect.target);
        const player = ctx.state.players.find((candidate) => candidate.id === playerId);
        if (player === undefined || player.hasLost) break;
        for (const card of player.hand)
          emit(
            ctx,
            'revealCard',
            { player: player.id, cardId: card.cardId, name: card.name, revealed: true },
            player.id,
          );
        const eligible = player.hand.filter((card) =>
          selectMatches(cardZoneCandidate(ctx, card, player.id), effect.filter, {
            cardId: source.cardId,
            ...(source.id === undefined ? {} : { objectId: source.id }),
            controllerId: controller.id,
          }),
        );
        // The hand is revealed (CR 701.20a), so the caster keeps seeing it in the viewer even
        // when nothing in it can be chosen.
        if (player.id !== controller.id) {
          const known = (controller.knownHandCards ?? []).filter(
            (entry) => entry.owner !== player.id && liveKnownHandCard(ctx, entry) !== undefined,
          );
          for (const card of player.hand) known.push({ owner: player.id, objectId: card.id });
          controller.knownHandCards = known;
        }
        if (eligible.length === 0) {
          emit(
            ctx,
            'revealHandNoEligible',
            { player: controller.id, target: player.id, count: player.hand.length },
            controller.id,
          );
          break;
        }
        const selected = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `Choose a card from ${player.id}'s revealed hand to discard.`,
          cards: eligible,
          type: 'discard',
          verb: 'Discard',
        });
        if (selected === null)
          throw new Error('engine bug: revealed hand discard choice was invalid');
        yield* discardCard(ctx, selected as EngineCardObject, player.id);
        break;
      }
      case 'discardEachPlayer': {
        const count = Math.max(0, Math.floor(amountOf(effect.count)));
        const unableLife =
          effect.opponentsUnableLoseLife === undefined
            ? 0
            : amountOf(effect.opponentsUnableLoseLife);
        const selections: { player: EnginePlayerState; cards: EngineCardObject[] }[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost || (effect.scope === 'opponents' && player.id === controller.id))
            continue;
          const cards: EngineCardObject[] = [];
          let chosenCount = count;
          let nonlandOnly = false;
          if (
            effect.nonlandMaySatisfyCount === true &&
            player.hand.some(
              (card) => !getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Land'),
            )
          ) {
            const outcome = yield {
              decisionType: 'general' as const,
              player: player.id,
              prompt: 'Discard a nonland card or discard two cards.',
              options: [
                { type: 'chooseEffect', description: 'Discard one nonland card' },
                { type: 'chooseEffect', description: 'Discard two cards' },
              ],
            };
            if (outcome.index === 0) {
              chosenCount = 1;
              nonlandOnly = true;
            }
          }
          for (let index = 0; index < chosenCount; index++) {
            const available = player.hand.filter(
              (card) =>
                !cards.includes(card) &&
                (!nonlandOnly ||
                  !getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Land')),
            );
            if (available.length === 0) break;
            const card =
              effect.atRandom === true
                ? available[ctx.rng.nextInt(available.length)]
                : yield* chooseCard(ctx, {
                    player: player.id,
                    prompt: `Discard a card${pickOf(index, chosenCount)}.`,
                    cards: available,
                    type: 'discard',
                    verb: 'Discard',
                  });
            if (card == null) throw new Error('engine bug: discard choice was not in hand');
            cards.push(card as EngineCardObject);
          }
          selections.push({ player, cards });
        }
        let discarded = 0;
        for (const selection of selections) {
          for (const card of selection.cards) {
            yield* discardCard(ctx, card, selection.player.id);
            discarded++;
          }
        }
        if (effect.drawForDiscarded === true) yield* drawCards(ctx, controller, discarded);
        for (const selection of selections)
          if (
            selection.player.id !== controller.id &&
            selection.cards.length === 0 &&
            count > 0 &&
            unableLife > 0
          )
            loseLife(ctx, selection.player, unableLife);
        if (effect.opponentsUnableDraw === true)
          yield* drawCards(
            ctx,
            controller,
            selections.filter(
              (selection) => selection.player.id !== controller.id && selection.cards.length === 0,
            ).length,
          );
        break;
      }
      case 'gainLife':
        yield* gainLife(ctx, controller, amountOf(effect.amount));
        break;
      case 'loseLife':
        loseLife(ctx, controller, amountOf(effect.amount));
        break;
      case 'eachOpponentLosesLife': {
        // The amount is evaluated ONCE (CR 608.2h) and applied to each opponent. What each
        // one ACTUALLY lost is banked for a later "life lost this way" clause, since a
        // life-loss floor can make the real loss smaller than the amount asked for.
        // "… equal to the number of creatures attacking them" is each opponent's own amount, all
        // of them known before anyone loses life.
        const opponents = opponentsOf(ctx, controller.id);
        const { amount } = effect;
        const amounts = opponents.map((opp) =>
          effect.perOpponent === true && typeof amount !== 'number'
            ? evaluateValueIn(ctx, amount, { ...scope, eventPlayerId: opp.id })
            : undefined,
        );
        const requestedOfAll = effect.perOpponent === true ? 0 : amountOf(amount);
        for (const [index, opp] of opponents.entries()) {
          const requested = amounts[index] ?? requestedOfAll;
          if (effect.emptyHandOnly === true && opp.hand.length !== 0) continue;
          if (opp.poisonCounters < (effect.minPoison ?? 0)) continue;
          const before = opp.life;
          loseLife(ctx, opp, requested);
          lifeLostThisWay += before - opp.life;
        }
        break;
      }
      case 'eachOpponentLosesLifeLostThisTurn':
        for (const opp of opponentsOf(ctx, controller.id)) {
          const before = opp.life;
          loseLife(ctx, opp, ctx.state.lifeLostThisTurn[opp.id] ?? 0);
          lifeLostThisWay += before - opp.life;
        }
        break;
      case 'doubleLifeTotal': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined || target.hasLost) break;
        // CR 701.10d: gain or lose so the new total is twice the current one (CR 107.1b lets a
        // negative total double further below zero).
        if (target.life > 0) yield* gainLife(ctx, target, target.life);
        else if (target.life < 0) loseLife(ctx, target, -target.life);
        break;
      }
      case 'exchangeLifeTotals':
      case 'exchangeChosenLifeTotals': {
        const ids =
          effect.op === 'exchangeLifeTotals'
            ? [controller.id, ref(effect.target)]
            : [...chosenReferents(effect.targetSlot)];
        const [first, second] = ids.map((id) =>
          ctx.state.players.find((p) => p.id === id && !p.hasLost),
        );
        // With either player gone or no longer a legal target, nothing is exchanged.
        if (first === undefined || second === undefined) break;
        const [low, high] = first.life <= second.life ? [first, second] : [second, first];
        const difference = high.life - low.life;
        // CR 701.12c, 119.7, 119.8: no exchange if either couldn't gain or lose their part of it.
        if (
          difference === 0 ||
          playerLifeGainLocked(ctx, low.id) ||
          playerLifeLocked(ctx, high.id) ||
          lifeGainProhibited(ctx, low.id)
        )
          break;
        loseLife(ctx, high, difference);
        yield* gainLife(ctx, low, difference);
        break;
      }
      case 'exchangeLifeWithToughness': {
        const playerId = effect.target === undefined ? controller.id : ref(effect.target);
        const player = ctx.state.players.find((p) => p.id === playerId && !p.hasLost);
        const selfId = ref('source');
        const creature = selfId === null ? undefined : findPermanent(ctx, selfId);
        if (
          player === undefined ||
          creature === undefined ||
          !computeCharacteristics(ctx, creature).types.includes('Creature')
        )
          break;
        const former = player.life;
        const stat = effect.stat ?? 'toughness';
        const difference = effectivePT(ctx, creature)[stat] - former;
        // CR 701.12a, 119.7-8: no exchange if the player couldn't gain or lose their part of it.
        if (
          difference !== 0 &&
          (difference > 0
            ? playerLifeGainLocked(ctx, player.id) || lifeGainProhibited(ctx, player.id)
            : playerLifeLocked(ctx, player.id))
        )
          break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${creature.name}'s ${stat} is ${former}`,
          targetCardIds: [creature.cardId],
          targetObjectIds: [creature.id],
          kind: 'changeCharacteristics',
          changes: [
            {
              op:
                stat === 'power'
                  ? { layer: 7, sublayer: 'b', setPower: former }
                  : { layer: 7, sublayer: 'b', setToughness: former },
            },
          ],
          duration: 'permanent',
          timestamp: ctx.state.nextTimestamp++,
        });
        emit(ctx, 'changeCharacteristics', { source: source.name, target: creature.name });
        if (difference < 0) loseLife(ctx, player, -difference);
        else yield* gainLife(ctx, player, difference);
        break;
      }
      case 'setLifeTotal': {
        const targetId = effect.target === undefined ? null : ref(effect.target);
        const players = (
          effect.who === 'each'
            ? playersInApnapOrder(ctx)
            : effect.who === 'you'
              ? [controller]
              : ctx.state.players.filter((p) => p.id === targetId)
        ).filter((player) => !player.hasLost);
        const lowest = Math.min(
          ...ctx.state.players.filter((p) => !p.hasLost).map((player) => player.life),
        );
        const { amount } = effect;
        const totals = players.map((player) => ({
          player,
          difference:
            (amount === 'startingLife'
              ? STARTING_LIFE
              : amount === 'lowestLife'
                ? lowest
                : evaluateValueIn(ctx, amount, { ...scope, controllerId: player.id })) -
            player.life,
        }));
        // CR 119.5: setting a life total is gaining or losing the difference.
        for (const { player, difference } of totals)
          if (difference < 0) loseLife(ctx, player, -difference);
        yield* gainLifeForPlayers(
          ctx,
          totals.flatMap(({ player, difference }) =>
            difference > 0 ? [{ player, amount: difference }] : [],
          ),
        );
        break;
      }
      case 'revealUntil': {
        const targetId = effect.target === undefined ? null : ref(effect.target);
        const players = (
          effect.who === 'you'
            ? [controller]
            : effect.who === 'target'
              ? ctx.state.players.filter((p) => p.id === targetId)
              : playersInApnapOrder(ctx).filter(
                  (p) => effect.who === 'each' || p.id !== controller.id,
                )
        ).filter((player) => !player.hasLost);
        const wanted = amountOf(effect.count);
        for (const player of players) {
          const selectorSource = { cardId: source.cardId, controllerId: controller.id };
          const wantedCard =
            effect.sharesTypeWithEventObject === true
              ? sharingCreatureType(
                  effect.filter,
                  eventObjectFacts(ctx, scope)?.candidate.subtypes ?? [],
                )
              : effect.filter;
          const filter =
            effect.lesserThan === undefined
              ? wantedCard
              : allOf(wantedCard, {
                  kind: 'manaValueAtMost',
                  n: amountOf(effect.lesserThan) - 1,
                });
          const { hits, rest } = revealFromTopUntil(ctx, player.id, wanted, (card) =>
            selectMatches(offBattlefieldCandidate(ctx, card, player.id), filter, selectorSource),
          );
          const others = effect.hit === 'rest' ? [...rest, ...hits] : rest;
          const found = hits[0] && offBattlefieldCandidate(ctx, hits[0], player.id);
          const { damageDoubledIfHit } = effect;
          const struck = effect.damageTarget === undefined ? null : ref(effect.damageTarget);
          if (struck !== null) {
            const doubled =
              damageDoubledIfHit !== undefined &&
              hits.some((card) =>
                selectMatches(
                  offBattlefieldCandidate(ctx, card, player.id),
                  damageDoubledIfHit,
                  selectorSource,
                ),
              );
            yield* dealDamageToObject(ctx, source, struck, rest.length * (doubled ? 2 : 1));
          }
          if (effect.hit === 'hand')
            for (const card of hits) yield* moveObject(ctx, card, { zone: 'hand' });
          else if (effect.hit === 'suspended')
            for (const card of hits) {
              const exiled = yield* moveObject(ctx, card, { zone: 'exile' });
              if (exiled?.zone === 'exile')
                suspendExiledCard(ctx, exiled as EngineCardObject, effect.timeCounters ?? 0);
            }
          else if (effect.hit === 'battlefield') {
            const owner = effect.underYourControl === true ? controller : player;
            const entered = yield* moveObjects(ctx, hits, {
              zone: 'battlefield',
              controllerId: owner.id,
              ...(effect.tapped === true ? { entersTapped: true } : {}),
            });
            if (effect.attacking === true && owner.id === ctx.state.currentTurnPlayer)
              yield* enterExtrasAttacking(
                ctx,
                owner,
                source.name,
                entered.flatMap((card) => {
                  const permanent =
                    card?.zone === 'battlefield' ? findPermanent(ctx, card.id) : undefined;
                  return permanent === undefined ? [] : [permanent];
                }),
                opponentsOf(ctx, owner.id)
                  .filter((opponent) => !opponent.hasLost)
                  .map((opponent) => opponent.id),
                effect.tapped === true,
              );
          }
          switch (effect.rest) {
            case 'bottomRandom':
              yield* bottomCards(ctx, others);
              break;
            case 'bottomAnyOrder': {
              const left = others.filter((card) => player.library.includes(card));
              const ordered = yield* orderForLibrary(ctx, source, player, left, 'bottom');
              // zone-mutation: reorders the library in place: the revealed cards go back to its bottom, and nothing changes zone
              player.library = player.library.filter((card) => !left.includes(card));
              player.library.push(...ordered);
              break;
            }
            case 'graveyard':
              yield* moveObjects(ctx, others, { zone: 'graveyard' });
              break;
            case 'shuffle':
              shuffleLibrary(ctx, player);
              break;
          }
          if (effect.pumpPerCard !== undefined)
            yield* runWith(
              [
                {
                  op: 'pumpUntilEot',
                  target: effect.pumpPerCard,
                  power: { kind: 'xValue' },
                  toughness: 0,
                },
              ],
              { x: hits.length + rest.length },
            );
          if (effect.damageYouPerCard === true)
            yield* dealDamageToObject(ctx, source, controller.id, hits.length + rest.length);
          if (effect.then !== undefined && found !== undefined)
            yield* runWith(effect.then, { x: found.manaValue ?? 0 });
        }
        break;
      }
      case 'exileUntilThenCastFree': {
        const ownerId = effect.target === undefined ? controller.id : ref(effect.target);
        if (ownerId === null) break;
        yield* exileUntilThenCast(
          ctx,
          source,
          controller.id,
          ownerId as unknown as PlayerId,
          effect,
          {
            ...(effect.foundBelow === undefined ? {} : { foundBelow: amountOf(effect.foundBelow) }),
            ...(effect.castBelow === undefined ? {} : { castBelow: amountOf(effect.castBelow) }),
          },
        );
        break;
      }
      case 'castTopCard': {
        const key = `${source.id ?? source.cardId}:castTopCard`;
        const taken = (ctx.state.onceEachTurnActionsTaken ??= []);
        const used = effect.oncePerTurn === true && taken.includes(key);
        const outcome = yield* castTopCard(ctx, source, controller, effect, {
          ...(used
            ? { below: 0 }
            : effect.castBelow === undefined
              ? {}
              : { below: amountOf(effect.castBelow) }),
          ...(effect.castEqual === undefined ? {} : { equal: amountOf(effect.castEqual) }),
        });
        if (outcome === 'cast' && effect.oncePerTurn === true) taken.push(key);
        if (outcome === 'left' && effect.ifNotCast !== undefined) yield* runWith(effect.ifNotCast);
        break;
      }
      case 'counterCastSpellMatchingTop':
        throw new Error(`engine bug: ${source.name} counters a spell no trigger bound`);
      case 'counterStackObjectMatchingTop': {
        const top = controller.library[0];
        if (top === undefined) break;
        if (
          effect.optional === true &&
          !(yield* playerAccepts(
            controller.id,
            'reveal the top card of your library?',
            'Reveal it',
            "Don't reveal it",
          ))
        )
          break;
        revealCard(ctx, controller.id, top);
        const spell = ctx.state.stack.find(
          (entry) => entry.id === effect.stackObjectId && entry.kind === 'spell',
        );
        if (
          spell !== undefined &&
          spellManaValue(spellDefinitionOf(ctx, spell), spell.announcedX) ===
            (offBattlefieldCandidate(ctx, top, controller.id).manaValue ?? 0)
        )
          yield* runWith([{ op: 'counterStackObject', stackObjectId: effect.stackObjectId }]);
        break;
      }
      case 'castCardCopies': {
        const cast = yield* castCardCopies(ctx, source, controller, effect, [
          ...(effect.target === undefined ? [] : [ref(effect.target) as ObjectId | null]),
          ...(effect.secondTarget === undefined
            ? []
            : [ref(effect.secondTarget) as ObjectId | null]),
          ...(effect.targetSlot === undefined ? [] : chosenReferents(effect.targetSlot)),
        ]);
        if (cast && effect.ifCast !== undefined) yield* runWith(effect.ifCast);
        break;
      }
      case 'exileToPlay':
        yield* exileToPlay(ctx, source, controller, effect, {
          target: effect.target === undefined ? null : (ref(effect.target) as ObjectId | null),
          discarded: triggerObjectCardId,
        });
        break;
      case 'exileOneOfTopToPlay':
        yield* exileOneOfTopToPlay(
          ctx,
          source,
          controller,
          amountOf(effect.count),
          effect.exileAll === true,
        );
        break;
      case 'castOneFree':
        yield* castOneFrom(
          ctx,
          source,
          controller,
          effect.from === 'yourGraveyard'
            ? controller.graveyard
            : effect.from === 'anyGraveyard'
              ? ctx.state.players.flatMap((player) => player.graveyard)
              : effect.from === 'yourHand'
                ? controller.hand
                : drawRecipient('eventPlayer').hand,
          effect,
          effect.castBelow === undefined ? Infinity : amountOf(effect.castBelow),
        );
        break;
      case 'castChosenFree':
        yield* castChosenFree(
          ctx,
          source,
          controller,
          chosenReferents(effect.targetSlot),
          effect.exileInstead,
        );
        break;
      case 'chooseGraveyardCast':
        yield* chooseGraveyardCast(ctx, source, controller, effect.filter);
        break;
      case 'sacrificeAndReturnTogether': {
        const firstId = ref(effect.first);
        const secondId = ref(effect.second);
        const given = firstId === null ? undefined : findPermanent(ctx, firstId);
        const back = secondId === null ? undefined : findCardInAnyGraveyard(ctx, secondId);
        if (given === undefined || back === undefined) {
          noop(ctx, 'sacrificeAndReturnTogether', 'objectGone');
          break;
        }
        const playerId = given.controllerId;
        if (canBeSacrificed(ctx, given))
          yield* movePermanentsToGraveyard(ctx, [given], 'sacrifice');
        yield* moveObject(ctx, back, { zone: 'battlefield', controllerId: playerId });
        break;
      }
      case 'grantCastFromGraveyardThisTurn': {
        const cardId = ref(effect.target);
        const card = cardId === null ? undefined : findCardInAnyGraveyard(ctx, cardId);
        if (card === undefined) break;
        (ctx.state.graveyardCastThisTurn ??= {})[card.cardId] = true;
        emit(ctx, 'mayCastThisTurn', { card: card.name, source: source.name });
        break;
      }
      case 'chosenPlayersLoseLifeAndSacrifice': {
        const chosen = new Set(chosenReferents(effect.targetSlot));
        const players = playersInApnapOrder(ctx).filter(
          (player) => !player.hasLost && chosen.has(player.id),
        );
        const life = amountOf(effect.life);
        for (const player of players) loseLife(ctx, player, life);
        const given: EnginePermanent[] = [];
        for (const player of players) {
          const pick = yield* chooseCard(ctx, {
            player: player.id,
            prompt: `${source.name}: choose a permanent to sacrifice`,
            cards: ctx.state.battlefield.filter(
              (perm) =>
                perm.controllerId === player.id &&
                canBeSacrificed(ctx, perm) &&
                matchesSelector(ctx, perm, effect.filter, source),
            ),
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (pick !== null) given.push(pick);
        }
        yield* movePermanentsToGraveyard(ctx, given, 'sacrifice');
        break;
      }
      case 'gainLifeEqualToLifeLostThisWay':
        if (lifeLostThisWay > 0) yield* gainLife(ctx, controller, lifeLostThisWay);
        break;
      case 'loseLifeTarget':
      case 'loseHalfLifeTarget': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        const before = target.life;
        loseLife(
          ctx,
          target,
          effect.op === 'loseLifeTarget'
            ? amountOf(effect.amount)
            : Math.ceil(Math.max(0, target.life) / 2),
        );
        // What the player actually lost, for a following "life lost this way".
        lifeLostThisWay += before - target.life;
        break;
      }
      case 'eachOpponentDamage': {
        // The source's own lifelink and infect apply, last-known if it has left (CR 702.15b,
        // 702.90b): the shared object path reads them, as for any other noncombat damage.
        const damageSource = effect.source === undefined ? source : damageSourceOf(effect.source);
        if (damageSource === undefined) break;
        const amount = amountOf(effect.amount);
        for (const opp of opponentsOf(ctx, controller.id))
          if (effect.exceptEventPlayer !== true || opp.id !== scope.eventPlayerId)
            yield* dealDamageToObject(ctx, damageSource, opp.id, amount);
        break;
      }
      case 'damageEachCreatureController': {
        // Rakdos Charm: each creature is the source of its own damage (so its lifelink, infect
        // and "deals damage" triggers apply), and all of it is dealt at once (CR 120.3). Every
        // modifier is planned before any life total changes; observations run afterwards.
        const amount = amountOf(effect.amount);
        const creatures = ctx.state.battlefield.filter((perm) =>
          computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        const plans: {
          creature: EnginePermanent;
          player: EnginePlayerState;
          amount: number;
          redirectedTo?: EnginePermanent;
        }[] = [];
        for (const creature of creatures) {
          const player = playerById(ctx, creature.controllerId);
          if (player.hasLost) continue;
          const adjusted = yield* applyDamageModifiers(ctx, {
            source: permanentSource(creature),
            recipient: { kind: 'player', player },
            amount,
            combat: false,
            sourceTraits: effectSourceTraits(ctx, permanentSource(creature)),
          });
          plans.push({ ...adjusted, creature, player });
        }
        const observations: (() => GameGen<void>)[] = [];
        for (const plan of plans) {
          if (plan.redirectedTo !== undefined) {
            yield* dealRedirectedDamage(
              ctx,
              permanentSource(plan.creature),
              plan.redirectedTo,
              plan.amount,
              { combat: false, sourceHasLifelink: hasKeyword(ctx, plan.creature, 'lifelink') },
            );
            continue;
          }
          yield* dealDamageToPlayer(ctx, permanentSource(plan.creature), plan.player, plan.amount, {
            combat: false,
            sourceIsCommander: false,
            sourceHasLifelink: hasKeyword(ctx, plan.creature, 'lifelink'),
            sourceHasInfect: hasKeyword(ctx, plan.creature, 'infect'),
            preparedAmount: true,
            deferredObservations: observations,
          });
        }
        for (const observe of observations) yield* observe();
        break;
      }
      case 'castAsThoughFlashThisTurn':
        (ctx.state.flashPermissionTurn ??= {})[controller.id] = ctx.state.turnNumber;
        break;
      case 'angelGrace':
        // Opponents can only win here as the last player left (CR 104.2a), which "can't lose"
        // already rules out.
        (ctx.state.cantLoseTurn ??= {})[controller.id] = ctx.state.turnNumber;
        ctx.state.lifeFloorPlayers[controller.id] = true;
        emit(ctx, 'lifeFloor', { player: controller.id, minimum: 1 });
        break;
      case 'drawForEachOpponent': {
        // Cut a Deal (CR 608.2g/h: the instructions resolve one after the other). Each
        // opponent still in the game (a lost player is out and draws nothing) draws one
        // card, in APNAP order (CR 101.4). Then the SECOND instruction's count reads what
        // actually happened: only an opponent whose draw succeeded — a card reached their
        // hand and the `draw` event fired — is "each opponent who drew a card this way".
        // An empty-library draw whose replacement reanimated a creature is not a draw, and
        // neither is the empty-library flag itself. No state-based action runs between the
        // draws: the empty-library flag waits for the next SBA check, and the caster's own
        // draws resolve with the count fixed before they begin.
        let opponentsWhoDrew = 0;
        for (const opponent of opponentsOf(ctx, controller.id))
          if ((yield* drawCards(ctx, opponent, 1)) >= 1) opponentsWhoDrew += 1;
        yield* drawCards(ctx, controller, opponentsWhoDrew);
        break;
      }
      case 'drawTargetAndController': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        // "You and target opponent each draw": the players draw in APNAP order (CR 101.4).
        for (const drawer of playersInApnapOrder(ctx)) {
          if (drawer.id === controller.id || drawer.id === target.id) {
            yield* drawCards(ctx, drawer, 1);
          }
        }
        break;
      }
      case 'drawTargetAndControllerN': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        // "You and target opponent each draw": the players draw in APNAP order (CR 101.4).
        for (const drawer of playersInApnapOrder(ctx)) {
          if (drawer.id === controller.id || drawer.id === target.id) {
            yield* drawCards(ctx, drawer, effect.count);
          }
        }
        break;
      }
      case 'gainLifeTarget': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined || target.hasLost) break;
        if (effect.onlyOpponent === true && target.id === controller.id) break;
        yield* gainLife(ctx, target, amountOf(effect.amount));
        break;
      }
      case 'drawTarget': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        if (
          effect.optional === true &&
          !(yield* playerAccepts(target.id, 'draw?', 'Draw', "Don't"))
        )
          break;
        yield* drawCards(ctx, target, amountOf(effect.count));
        break;
      }
      case 'schemingSymmetry': {
        const targetIds = new Set(chosenReferents(effect.targetSlot));
        const searchers = playersInApnapOrder(ctx).filter(
          (player) => !player.hasLost && targetIds.has(player.id),
        );
        const selections: { player: EnginePlayerState; card: EngineCardObject | null }[] = [];
        // Unrestricted searches must find a card in a nonempty library. Hidden choices are made
        // in APNAP order; a search never targets or reveals the found card (CR 101.4, 701.19).
        for (const player of searchers) {
          const library = searchedLibrary(ctx, player);
          const card =
            library.length === 0
              ? null
              : yield* chooseCard(ctx, {
                  player: player.id,
                  prompt: `${source.name}: choose a card to put on top of your library`,
                  cards: library,
                  type: 'search',
                  verb: 'Choose',
                });
          if (library.length > 0 && card === null)
            throw new Error('engine bug: mandatory library search did not choose a card');
          selections.push({ player, card });
        }
        for (const { player, card } of selections) {
          // Set the found card aside during the shuffle, retaining its library object identity
          // (CR 701.19b). Even an empty library is shuffled. No moveObject/zone-change event occurs.
          if (card !== null) player.library.splice(player.library.indexOf(card), 1);
          shuffleLibrary(ctx, player);
        }
        for (const { player, card } of selections) if (card !== null) player.library.unshift(card);
        break;
      }
      case 'kambal': {
        const caster =
          scope.eventPlayerId === undefined ? undefined : playerById(ctx, scope.eventPlayerId);
        if (caster === undefined) break;
        loseLife(ctx, caster, 2);
        yield* gainLife(ctx, controller, 2);
        break;
      }
      case 'inkshield':
        ctx.state.combatDamagePrevention.players[controller.id] = true;
        if (ctx.state.combatDamagePrevention.tokenSpecs === undefined)
          ctx.state.combatDamagePrevention.tokenSpecs = {};
        ctx.state.combatDamagePrevention.tokenSpecs[controller.id] = INKLING_2_1_FLYING;
        break;
      case 'gisela':
        emit(ctx, 'damageReplacement', {
          source: source.name,
          rule: 'double damage to opponents; prevent half damage to controller',
        });
        break;
      case 'humbleDefector': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        const permanent = ctx.state.battlefield.find(
          (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
        );
        if (target === undefined || permanent === undefined) break;
        yield* drawCards(ctx, controller, 2);
        changeController(ctx, permanent, target.id);
        break;
      }
      case 'shadrixModes': {
        const players = ctx.state.players.filter((p) => !p.hasLost);
        const choosePlayer = function* (
          prompt: string,
          excluded: PlayerId | undefined,
        ): GameGen<PlayerId> {
          const eligible = players.filter((p) => p.id !== excluded);
          // Only a game the controller alone survives leaves nobody else to choose.
          if (eligible.length === 0) return controller.id;
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt,
            options: eligible.map((p) => ({
              type: 'choosePlayer',
              description: p.id,
              payload: p.id,
            })),
          };
          return optionAt(eligible, outcome, 'resolve.shadrixModes').id;
        };
        const first = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose the first mode`,
          options: [
            { type: 'token', description: 'Target player creates an Inkling' },
            { type: 'draw', description: 'Target player draws a card and loses 1 life' },
            {
              type: 'counter',
              description: 'Target player puts a +1/+1 counter on each creature they control',
            },
          ],
        };
        const firstPlayer = yield* choosePlayer(
          `${source.name}: choose the first target player`,
          undefined,
        );
        const second = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose the second mode`,
          options: [
            { type: 'token', description: 'Target player creates an Inkling' },
            { type: 'draw', description: 'Target player draws a card and loses 1 life' },
            {
              type: 'counter',
              description: 'Target player puts a +1/+1 counter on each creature they control',
            },
          ],
        };
        const secondPlayer = yield* choosePlayer(
          `${source.name}: choose the second target player`,
          firstPlayer,
        );
        for (const [mode, playerId] of [
          [first.index, firstPlayer],
          [second.index, secondPlayer],
        ] as [number, PlayerId][]) {
          const player = playerById(ctx, playerId);
          if (mode === 0) yield* createTokensThatMayDevour(ctx, INKLING_2_1_FLYING, 1, player.id);
          else if (mode === 1) {
            yield* drawCards(ctx, player, 1);
            loseLife(ctx, player, 1);
          } else
            for (const perm of ctx.state.battlefield.filter(
              (p) =>
                p.controllerId === player.id &&
                computeCharacteristics(ctx, p).types.includes('Creature'),
            ))
              yield* addCounters(ctx, source, perm, '+1/+1', 1);
        }
        break;
      }
      case 'masterOfCeremonies': {
        for (const opponent of opponentsOf(ctx, controller.id)) {
          const outcome = yield {
            decisionType: 'general',
            player: opponent.id,
            prompt: `${source.name}: choose money, friends, or secrets`,
            options: [
              { type: 'money', description: 'Money' },
              { type: 'friends', description: 'Friends' },
              { type: 'secrets', description: 'Secrets' },
            ],
          };
          if (outcome.index === 0) {
            yield* createTokensThatMayDevour(ctx, TREASURE, 1, controller.id);
            yield* createTokensThatMayDevour(ctx, TREASURE, 1, opponent.id);
          } else if (outcome.index === 1) {
            yield* createTokensThatMayDevour(ctx, CITIZEN_1_1_GREEN_WHITE, 1, controller.id);
            yield* createTokensThatMayDevour(ctx, CITIZEN_1_1_GREEN_WHITE, 1, opponent.id);
          } else {
            yield* drawCards(ctx, controller, 1);
            yield* drawCards(ctx, opponent, 1);
          }
        }
        break;
      }
      case 'dealDamageNonbasicLands': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        const amount = ctx.state.battlefield.filter((perm) => {
          if (perm.controllerId !== target.id) return false;
          const chars = computeCharacteristics(ctx, perm);
          return chars.types.includes('Land') && !chars.supertypes.includes('Basic');
        }).length;
        yield* dealDamageToObject(ctx, source, target.id, amount);
        break;
      }
      case 'sacrificeOneEachOpponent': {
        const selected: EnginePermanent[] = [];
        for (const opponent of opponentsOf(ctx, controller.id)) {
          const filter = effect.filter;
          const permanents = ctx.state.battlefield.filter((perm) => {
            if (perm.controllerId !== opponent.id || !canBeSacrificed(ctx, perm)) return false;
            if (typeof filter !== 'string') return matchesSelector(ctx, perm, filter, source);
            if (filter === 'creature')
              return computeCharacteristics(ctx, perm).types.includes('Creature');
            return !computeCharacteristics(ctx, perm).types.includes('Land');
          });
          const chosen = yield* chooseCard(ctx, {
            player: opponent.id,
            prompt: `${source.name}: choose a permanent to sacrifice`,
            cards: permanents,
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (chosen !== null) selected.push(chosen);
        }
        // Choices are made in APNAP order, then all selected permanents leave together.
        yield* movePermanentsToGraveyard(ctx, selected, 'sacrifice');
        if (effect.thenX !== undefined && selected.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.thenX },
            targets,
            triggerObjectCardId,
            { ...extraScope, x: selected.length },
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'anyOpponentMaySacrifice': {
        const offered: EnginePermanent[] = [];
        for (const opponent of opponentsOf(ctx, controller.id)) {
          const chosen = yield* chooseCard(ctx, {
            player: opponent.id,
            prompt: `${source.name}: you may sacrifice a permanent`,
            cards: ctx.state.battlefield.filter(
              (perm) =>
                perm.controllerId === opponent.id &&
                canBeSacrificed(ctx, perm) &&
                matchesSelector(ctx, perm, effect.filter, source),
            ),
            type: 'sacrifice',
            verb: 'Sacrifice',
            decline: { type: 'decline', description: "Don't sacrifice", verb: 'Decline' },
          });
          if (chosen !== null) offered.push(chosen);
        }
        // Chosen in APNAP order, then sacrificed together (CR 101.4, 608.2e).
        yield* movePermanentsToGraveyard(ctx, offered, 'sacrifice');
        if (offered.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'mayPayManaThenReflexive':
      case 'putCountersOnSourceThenReflexive': {
        // CR 603.12: the reflexive ability triggers only on the action actually happening.
        let done = false;
        let payments = 0;
        if (effect.op === 'mayPayManaThenReflexive') {
          const pays = (): GameGen<boolean> =>
            resolveCondition(
              ctx,
              { kind: 'mayPayMana', cost: effect.cost },
              {
                ...scope,
                cardId: source.cardId,
                controllerId: source.controllerId,
                ...(source.id === undefined ? {} : { objectId: source.id }),
              },
              source.name,
            );
          do {
            done = yield* pays();
            if (done) payments += 1;
          } while (done && effect.anyNumber === true);
          done = payments > 0;
        } else {
          const perm = sourcePermanent();
          done =
            perm !== undefined &&
            (yield* addCounters(ctx, source, perm, effect.counter, effect.count)) > 0;
        }
        if (!done) break;
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId,
          sourceName: source.name,
          ability: effect.then,
          scope: {
            ...(effect.op === 'mayPayManaThenReflexive' && effect.anyNumber === true
              ? { x: payments }
              : {}),
            // "Target creature defending player controls" (Auron): still the same player.
            ...(extraScope?.eventPlayerId === undefined
              ? {}
              : { eventPlayerId: extraScope.eventPlayerId }),
          },
        });
        break;
      }
      case 'mayPayEnergyThenReflexive': {
        // CR 603.12: the reflexive ability triggers only on energy actually paid, and "that much"
        // is the amount paid, which the pending trigger carries to its own resolution.
        const min = Math.max(1, Math.floor(effect.min));
        const options = [
          plainOption({ type: 'decline', description: 'Pay no energy', verb: 'Decline' }),
          ...Array.from(
            {
              length:
                effect.exact === true
                  ? controller.energy >= min
                    ? 1
                    : 0
                  : Math.max(0, controller.energy - min + 1),
            },
            (_, offset) => {
              const amount = min + offset;
              return valueOption(amount, `Pay ${amount} energy`, {
                type: 'payEnergy',
                description: `Pay ${amount} energy`,
                verb: 'Pay',
              });
            },
          ),
        ];
        // Nothing to offer without enough energy to pay the minimum.
        if (options.length === 1) break;
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: pay energy? (${
            effect.exact === true ? `exactly ${min}` : min === 1 ? 'one or more' : `${min} or more`
          })`,
          options,
        };
        if (outcome.index === 0) break;
        const paid = min + outcome.index - 1;
        controller.energy -= paid;
        emit(ctx, 'energy', { amount: -paid, total: controller.energy }, controller.id);
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId,
          // The card's own name: while a trigger resolves, `source.name` is that trigger's text.
          sourceName: ctx.defs.get(source.oracleId)?.name ?? source.name,
          ability: effect.then,
          scope: { energyPaid: paid },
        });
        break;
      }
      case 'doThen': {
        const chosen = (
          cards: (EngineCardObject | EnginePermanent)[],
          what: string,
          verb: string,
        ) =>
          chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: ${effect.optional === true ? 'you may choose' : 'choose'} ${what}`,
            cards,
            type: 'pickCard',
            verb,
            ...(effect.optional === true
              ? { decline: { type: 'decline', description: 'Choose nothing', verb: 'Decline' } }
              : {}),
          });
        let done = false;
        const eventFacts =
          effect.sharesTypeWithEventObject === true ? eventObjectFacts(ctx, scope) : undefined;
        const sharesTypeWithEvent = (permanent: EnginePermanent): boolean =>
          eventFacts !== undefined &&
          permanent.id !== eventFacts.objectId &&
          computeCharacteristics(ctx, permanent).types.some(
            (type) => type !== 'Kindred' && eventFacts.candidate.types.includes(type),
          );
        if (effect.action === 'returnToHand') {
          const pick = yield* chosen(
            affectedBy(ctx, source, effect.selector!).filter(
              (permanent) =>
                permanent.controllerId === controller.id &&
                (effect.sharesTypeWithEventObject !== true || sharesTypeWithEvent(permanent)),
            ),
            "a permanent to return to its owner's hand",
            'Return',
          );
          if (pick !== null) {
            yield* moveObject(ctx, pick, { zone: 'hand' });
            done = true;
          }
        } else if (effect.action === 'exileFromGraveyard') {
          const pick = yield* chosen(
            controller.graveyard.filter((card) =>
              selectMatches(cardZoneCandidate(ctx, card, controller.id), effect.selector!, {
                cardId: source.cardId,
                controllerId: source.controllerId,
              }),
            ),
            'a card in your graveyard to exile',
            'Exile',
          );
          if (pick !== null) {
            yield* moveObject(ctx, pick, { zone: 'exile' });
            done = true;
          }
        } else {
          const perm = sourcePermanent();
          if (perm === undefined) break;
          if (effect.action === 'tapSource') {
            if (perm.tapped) break;
            perm.tapped = true;
            queueTriggersForObject(ctx, 'becomesTapped', perm);
            done = true;
          } else {
            const count = effect.count ?? 1;
            if (counterCount(perm.counters, effect.counter!) < count) break;
            yield* executeAbility(
              ctx,
              source,
              {
                ...ability,
                effects: [
                  { op: 'removeCounters', target: 'source', counter: effect.counter!, count },
                ],
              },
              targets,
              triggerObjectCardId,
              extraScope,
            );
            done = true;
          }
        }
        const next = done ? effect.then : (effect.otherwise ?? []);
        if (next.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: next },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'mayPayXThen': {
        const max = Math.min(
          effect.max === undefined ? Infinity : Math.max(0, amountOf(effect.max)),
          // A cost with no {X} would never stop being payable.
          (effect.cost.x ?? 0) > 0 ? Infinity : 0,
        );
        const mana = manaSourcesFor(ctx, controller.id);
        const allows = allowanceFor(ctx, controller.id, { kind: 'other' });
        const life = lifeBudget(ctx, controller);
        const payable: number[] = [];
        for (let x = 0; x <= max; x++) {
          if (!canPay(withX(effect.cost, x), controller.manaEntries, mana, allows, life)) break;
          payable.push(x);
        }
        if (payable.length === 0) break;
        // Declining and paying X=0 (just the rest of the cost, e.g. {R}) are different choices
        // (CR 107.3b): the second spends mana, the first does not.
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: pay ${describeManaCost(effect.cost)} for X?`,
          options: [
            plainOption({ type: 'decline', description: "Don't pay", verb: 'Decline' }),
            ...payable.map((x) => ({
              type: 'payX',
              description: `Pay X=${x} (${describeManaCost(withX(effect.cost, x))})`,
            })),
          ],
        };
        if (outcome.index === 0) break;
        const x = optionAt(
          payable,
          { ...outcome, index: outcome.index - 1 },
          'resolve.mayPayXThen',
        );
        yield* payManaCost(ctx, controller, withX(effect.cost, x));
        yield* executeAbility(
          ctx,
          source,
          { ...ability, effects: effect.then },
          targets,
          triggerObjectCardId,
          { ...extraScope, x },
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'pilesFromTop':
        yield* pilesFromTop(ctx, source, controller, effect, amountOf(effect.count));
        break;
      case 'opponentSplitsSearch':
        yield* opponentSplitsSearch(
          ctx,
          source,
          controller,
          effect,
          effect.target === undefined ? null : (ref(effect.target) as unknown as PlayerId | null),
        );
        break;
      case 'clash': {
        for (;;) {
          if (effect.process !== undefined) yield* runWith(effect.process);
          if (!(yield* clash(ctx, source, controller.id))) {
            if (effect.lose !== undefined) yield* runWith(effect.lose);
            break;
          }
          yield* runWith(effect.win);
          if (effect.process === undefined) break;
        }
        break;
      }
      case 'parley': {
        const revealed = playersInApnapOrder(ctx).flatMap((player) => {
          const card = player.hasLost ? undefined : player.library[0];
          if (card === undefined) return [];
          revealCard(ctx, player.id, card);
          return [cardZoneCandidate(ctx, card, player.id)];
        });
        const lands = revealed.filter((card) => card.types.includes('Land')).length;
        if (effect.perLand !== undefined) yield* runWith(effect.perLand, { x: lands });
        if (effect.perNonland !== undefined)
          yield* runWith(effect.perNonland, { x: revealed.length - lands });
        break;
      }
      case 'revealTopsMillOrDraw':
        if (!(yield* mayPutTopsIntoGraveyards(ctx, source, controller)))
          yield* runWith([{ op: 'eachPlayerDraws', scope: 'all', count: { kind: 'const', n: 1 } }]);
        break;
      case 'mostLifePlayerCantBlockTarget': {
        const player = yield* choosePlayerWithMostLife(ctx, source, controller);
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent === undefined) break;
        (ctx.state.blockRestrictions ??= []).push({
          id: `br-${ctx.state.nextObjectNum++}`,
          // "Creatures that player controls": the filter is read as that player's.
          controllerId: player.id,
          objectIds: [],
          attackerIds: [permanent.id],
          onlyBy: { kind: 'not', of: YOURS },
          sourceCardId: source.cardId,
          expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
        });
        emit(ctx, 'cantBeBlockedExceptBy', { source: source.name, target: permanent.name });
        break;
      }
      case 'playerToRightGainsControl': {
        const permanent = ctx.state.battlefield.find(
          (perm) =>
            perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
        );
        if (permanent !== undefined) playerToRightGainsControl(ctx, source, controller, permanent);
        break;
      }
      case 'doubleUnspentMana':
        // The same types of mana, without what the first mana carried (its restrictions, its riders).
        addMana(
          controller,
          controller.manaEntries.map(({ symbol }) => ({ symbol })),
        );
        emit(ctx, 'manaAdded', {
          source: source.name,
          player: controller.id,
          symbols: controller.manaEntries
            .slice(controller.manaEntries.length / 2)
            .map((entry) => entry.symbol),
        });
        break;
      case 'revealAnyNumberFromHandThen': {
        const shown = yield* revealAnyFromHand(ctx, source, controller, effect.filter);
        yield* runWith(effect.then, { x: shown });
        break;
      }
      case 'discardAnyNumberThenDraw': {
        // Each player chooses in turn order, then all of them discard, then all draw (CR 101.4).
        const picks: { player: EnginePlayerState; cards: EngineCardObject[] }[] = [];
        for (const player of effect.who === 'you' ? [controller] : playersInApnapOrder(ctx))
          if (!player.hasLost)
            picks.push({ player, cards: yield* chooseAnyFromHand(ctx, source, player.id) });
        for (const { player, cards } of picks)
          for (const card of cards) yield* discardCard(ctx, card, player.id, 'effect');
        for (const { player, cards } of picks)
          yield* drawCards(ctx, player, cards.length + (effect.extra ?? 0));
        if (effect.then !== undefined && (picks[0]?.cards.length ?? 0) > 0)
          yield* runWith(effect.then, { x: picks[0]!.cards.length });
        break;
      }
      case 'setHandsAside':
        yield* setHandsAside(ctx, source, effect);
        break;
      case 'takeHandsBack':
        yield* takeHandsBack(ctx, effect);
        break;
      case 'millForCreature': {
        const targetId = ref(effect.target);
        const milling = ctx.state.players.find((p) => p.id === targetId && !p.hasLost);
        if (milling !== undefined)
          yield* millForCreature(ctx, source, milling, amountOf(effect.atMost));
        break;
      }
      case 'putBeneathLibraryTop': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (perm !== undefined)
          yield* putBeneathLibraryTop(ctx, source, perm, amountOf(effect.above));
        break;
      }
      case 'passOnCountersAndEquipment': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (perm !== undefined) yield* passOnCountersAndEquipment(ctx, source, controller.id, perm);
        break;
      }
      case 'exileThenReturnNowOrLater': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (perm !== undefined)
          yield* exileThenReturnNowOrLater(ctx, source, controller.id, perm, effect.laterCounters);
        break;
      }
      case 'revealOneToBattlefield':
        yield* revealOneToBattlefield(ctx, source, controller, effect);
        break;
      case 'castFromGraveyardAsOnlySpell':
        yield* castFromGraveyardAsOnlySpell(ctx, source, controller, ref(effect.target));
        break;
      case 'returnCraftedSource':
        yield* returnCraftedSource(ctx, source);
        break;
      case 'addSubtypeWhileCounter': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        if (perm === undefined || counterCount(perm.counters, effect.counter) === 0) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} is also a ${effect.subtype}`,
          targetCardIds: [perm.cardId],
          targetObjectIds: [perm.id],
          kind: 'changeCharacteristics',
          changes: [{ op: { layer: 4, addSubtypes: [effect.subtype] } }],
          duration: 'permanent',
          whileCounter: effect.counter,
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'giveDepartedSourceAtNextEndStep': {
        const recipient = ref(effect.target);
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find(
            (candidate) =>
              candidate.cardId === source.cardId &&
              source.id !== undefined &&
              candidate.leftBattlefieldObjectId === source.id,
          );
        if (card === undefined || recipient === null) break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: source.controllerId,
          targetId: card.cardId,
          targetObjectId: card.id,
          when: 'endStep',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [
              {
                op: 'returnRememberedGraveyardCard',
                returnUnder: 'sourceController',
                underPlayerId: recipient,
              },
            ],
            description: `${recipient} puts ${card.name} onto the battlefield`,
          },
          expiry: 'onFire',
        });
        break;
      }
      case 'turnRoomDoor': {
        const t = ref(effect.target);
        const room = t === null ? undefined : findPermanent(ctx, t);
        if (room !== undefined) yield* turnRoomDoor(ctx, source, room);
        break;
      }
      case 'suspendCostObject': {
        const card = ctx.state.exile.find((entry) => entry.id === scope.costObject?.copiable.id);
        if (card !== undefined) suspendExiledCard(ctx, card, effect.timeCounters);
        break;
      }
      case 'returnSourceAtNextCleanup':
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: controller.id,
          when: 'cleanupStep',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'returnToHand', target: 'triggerObject' }],
            description: `Return ${source.name} to its owner's hand`,
          },
          targetId: source.cardId as never,
          targetObjectId: source.id as never,
          expiry: 'onFire',
        });
        break;
      case 'swapHandCardsWithLibraryTop': {
        const chosen = yield* chooseAnyFromHand(ctx, source, controller.id, 'exile');
        const exiled: EngineCardObject[] = [];
        for (const card of chosen) {
          const moved = yield* moveObject(ctx, card, { zone: 'exile', faceDown: true });
          if (moved !== null && moved.zone === 'exile') exiled.push(moved as EngineCardObject);
        }
        // Putting cards into a hand isn't drawing them (CR 121.5).
        for (const card of controller.library.slice(0, exiled.length))
          yield* moveObject(ctx, card, { zone: 'hand' });
        const ordered = yield* orderForLibrary(ctx, source, controller, exiled, 'top');
        for (const card of [...ordered].reverse())
          yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'top' });
        break;
      }
      case 'eachPlayerMayDiscardHandThenDraw': {
        const accepted: EnginePlayerState[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost) continue;
          const outcome = yield {
            decisionType: 'general' as const,
            player: player.id,
            prompt: `${source.name}: discard your hand and draw ${counted(effect.count, 'card')}?`,
            options: [
              plainOption({
                type: 'discardHand',
                description: `Discard your hand and draw ${counted(effect.count, 'card')}`,
                verb: 'Discard hand',
              }),
              plainOption({
                type: 'decline',
                description: 'Keep your hand',
                verb: 'Keep your hand',
                role: 'decline',
              }),
            ],
          };
          if (outcome.index === 0) accepted.push(player);
        }
        for (const player of accepted) yield* discardCards(ctx, player, player.hand.length);
        for (const player of accepted) yield* drawCards(ctx, player, effect.count);
        if (effect.damageToOpponents !== undefined)
          for (const player of accepted)
            if (player.id !== controller.id)
              yield* runWith(
                [
                  {
                    op: 'dealDamage',
                    target: 'eventPlayer',
                    amount: { kind: 'const', n: effect.damageToOpponents },
                  },
                ],
                { eventPlayerId: player.id },
              );
        break;
      }
      case 'sacrificeAnyNumberThen': {
        const candidates = affectedBy(ctx, source, effect.selector).filter(
          (permanent) =>
            permanent.controllerId === controller.id && canBeSacrificed(ctx, permanent),
        );
        const chosen: EnginePermanent[] = [];
        for (;;) {
          const pick = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: sacrifice any number of permanents (${chosen.length} chosen)`,
            cards: candidates.filter((permanent) => !chosen.includes(permanent)),
            type: 'sacrifice',
            verb: 'Sacrifice',
            decline: { type: 'done', description: 'Sacrifice no more', verb: 'Done' },
          });
          if (pick === null) break;
          chosen.push(pick);
        }
        yield* movePermanentsToGraveyard(ctx, chosen, 'sacrifice');
        yield* runWith(effect.then, { x: chosen.length });
        break;
      }
      case 'splitTopCards':
        yield* splitTopCards(ctx, source, controller, effect);
        break;
      case 'skipNextUntapEach':
        for (const permanent of affectedBy(ctx, source, effect.selector))
          permanent.skipsNextUntap = true;
        break;
      case 'mayMill': {
        const outcome = yield {
          decisionType: 'general' as const,
          player: controller.id,
          prompt: `${source.name}: mill ${counted(effect.count, 'card')}?`,
          options: [
            plainOption({
              type: 'mill',
              description: `Mill ${counted(effect.count, 'card')}`,
              verb: 'Mill',
            }),
            plainOption({
              type: 'decline',
              description: "Don't mill",
              verb: "Don't mill",
              role: 'decline',
            }),
          ],
        };
        if (outcome.index === 0)
          yield* runWith([{ op: 'mill', count: { kind: 'const', n: effect.count } }]);
        break;
      }
      case 'rollTwoChooseOne': {
        const { chosen, other } = yield* rollTwoChooseOne(ctx, source, controller, effect.sides);
        yield* runWith(effect.then, { dieRolled: chosen, x: other });
        break;
      }
      case 'clearStack':
        createdThisResolutionEvent.push(...(yield* clearStack(ctx, source, controller, effect)));
        break;
      case 'returnTopCreatureCard': {
        const card = topCreatureCard(ctx, controller);
        if (card === undefined) break;
        yield* executeAbility(
          ctx,
          source,
          {
            ...ability,
            targets: [],
            effects: [{ op: 'graveyardToBattlefield', target: 'triggerObject', stay: effect.stay }],
          },
          [],
          card.cardId,
        );
        break;
      }
      case 'returnDifferentManaValues':
        yield* returnDifferentManaValues(ctx, source, controller);
        break;
      case 'exileHandsAndGraveyards':
        yield* exileHandsAndGraveyards(ctx);
        break;
      case 'handCardsTopOrBottom':
        yield* handCardsTopOrBottom(ctx, source, controller, effect.count);
        break;
      case 'battlefieldOrHand':
        yield* battlefieldOrHand(ctx, source, controller, ref(effect.target), effect.maxManaValue);
        break;
      case 'exileTopsToPlay':
        yield* exileTopsToPlay(ctx, controller, effect);
        break;
      case 'lockXThen': {
        const x = Math.max(0, amountOf(effect.x));
        yield* executeAbility(
          ctx,
          source,
          bindAnnouncedX({ ...ability, effects: effect.then }, x),
          targets,
          triggerObjectCardId,
          { ...extraScope, x },
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'villainousChoice': {
        const facing =
          effect.mostLife === true
            ? yield* opponentWithMostLife(ctx, source, controller)
            : effect.target === undefined
              ? opponentsOf(ctx, controller.id).filter(
                  (player) =>
                    (ctx.state.lifeLostThisTurn[player.id] ?? 0) >= (effect.lostLifeAtLeast ?? 0),
                )
              : ctx.state.players.filter(
                  (player) => player.id === ref(effect.target as EffectRef) && !player.hasLost,
                );
        // CR 701.55d: one player's choice and all it does, then the next player's.
        for (const player of facing) {
          const outcome = yield {
            decisionType: 'general' as const,
            player: player.id,
            prompt: `${source.name}: face a villainous choice.`,
            options: effect.options.map(({ description }) =>
              plainOption({ type: 'villainousChoice', description, verb: description }),
            ),
          };
          const option = effect.options[outcome.index === 1 ? 1 : 0];
          yield* executeAbility(
            ctx,
            option.by === 'them' ? { ...source, controllerId: player.id } : source,
            { ...ability, effects: option.effects },
            targets,
            triggerObjectCardId,
            { ...extraScope, eventPlayerId: player.id },
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'maySacrificeElse': {
        const candidates = affectedBy(ctx, source, effect.selector).filter(
          (permanent) =>
            permanent.controllerId === controller.id && canBeSacrificed(ctx, permanent),
        );
        const chosen: EnginePermanent[] = [];
        while (candidates.length >= effect.count && chosen.length < effect.count) {
          const pick = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: you may sacrifice ${effect.count === 1 ? 'a permanent' : `${effect.count} permanents`}`,
            cards: candidates.filter((permanent) => !chosen.includes(permanent)),
            type: 'sacrifice',
            verb: 'Sacrifice',
            decline: { type: 'decline', description: "Don't sacrifice", verb: 'Decline' },
          });
          if (pick === null) break;
          chosen.push(pick);
        }
        const done = chosen.length === effect.count;
        if (done) yield* movePermanentsToGraveyard(ctx, chosen, 'sacrifice');
        yield* executeAbility(
          ctx,
          source,
          { ...ability, effects: done ? effect.then : effect.otherwise },
          targets,
          triggerObjectCardId,
          extraScope,
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'repeatX':
        for (let i = 0; i < (scope.x ?? 0); i++)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      case 'reflexiveTrigger':
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId,
          sourceName: ctx.defs.get(source.oracleId)?.name ?? source.name,
          ability: effect.then,
          ...(scope.x === undefined && scope.spellManaValue === undefined
            ? {}
            : {
                scope: {
                  ...(scope.x === undefined ? {} : { x: scope.x }),
                  // "That spell's mana value" (Breeches, the Blastmaker).
                  ...(scope.spellManaValue === undefined
                    ? {}
                    : { spellManaValue: scope.spellManaValue }),
                },
              }),
        });
        break;
      case 'sacrificeSourceThenReflexive': {
        const perm = sourcePermanent();
        // Only a permanent you control can be sacrificed (CR 701.21a).
        if (
          perm === undefined ||
          perm.controllerId !== source.controllerId ||
          !canBeSacrificed(ctx, perm)
        )
          break;
        yield* moveObject(ctx, perm, { zone: 'graveyard', reason: 'sacrifice' });
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId,
          sourceName: source.name,
          ability: effect.then,
        });
        break;
      }
      case 'maySacrificeThenReflexive': {
        // CR 603.12: only a permanent actually sacrificed fires the reflexive ability.
        const candidates = affectedBy(ctx, source, effect.selector).filter(
          (permanent) => permanent.controllerId === controller.id,
        );
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may choose a permanent to sacrifice`,
          cards: candidates,
          type: 'sacrifice',
          verb: 'Sacrifice',
          decline: { type: 'decline', description: 'Sacrifice nothing', verb: 'Decline' },
        });
        if (chosen === null) break;
        // "Damage equal to that creature's power" (Ziatora): as it last was (CR 608.2h).
        const facts = sacrificedFacts(sacrificedFactsOf(ctx, chosen));
        yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId,
          sourceName: ctx.defs.get(source.oracleId)?.name ?? source.name,
          ability: effect.then,
          scope: facts,
        });
        break;
      }
      case 'giveUpThenReflexive': {
        const given = yield* giveUp(
          ctx,
          source,
          controller,
          effect,
          effect.what === 'sacrifice' ? affectedBy(ctx, source, effect.selector) : [],
        );
        if (given === 0) break;
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId,
          sourceName: ctx.defs.get(source.oracleId)?.name ?? source.name,
          ability: effect.then,
          scope: { x: given },
        });
        break;
      }
      case 'putCountersEventGroup':
        yield* putCountersTogether(
          ctx,
          source,
          ctx.state.battlefield.filter((permanent) => scope.eventGroupIds?.includes(permanent.id)),
          effect.counter,
          () => 1,
        );
        break;
      case 'exileThenSearchBoth':
        yield* exileThenSearchBoth(
          ctx,
          source,
          controller,
          legalChosenPermanents(effect.targetSlot)[0],
          effect.filter,
        );
        break;
      case 'exileTopMayPut':
        if (!(yield* exileTopMayPut(ctx, source, controller, drawRecipient('eventPlayer'))))
          yield* runWith(effect.otherwise);
        break;
      case 'attachSourceToRandomOpponent':
      case 'banNameOfTargetUntilYourNextTurn':
      case 'borrowAttackerFromHand':
      case 'changeCreatedTokens':
      case 'chooseThen':
      case 'exchangeSourceOrSacrifice':
      case 'exileAnyNumberUntilUpkeep':
      case 'exileChosenCardsTally':
      case 'exileOneOfTopThenMayCast':
      case 'exileTopThenTakeOwned':
      case 'flipUntilLoseThen':
      case 'giftThreePlayers':
      case 'lookThenSacrificeToPut':
      case 'removeFromAnyNumberThen':
      case 'rollEachDie':
      case 'sacrificeHostThenReattach':
      case 'sacrificeOthersReturnEarlier':
        yield* resolveTriggerFeat(ctx, source, controller, effect, {
          run: (effects, { x, chosen, as } = {}) =>
            executeAbility(
              ctx,
              as === undefined ? source : { ...source, controllerId: as },
              { ...ability, effects },
              targets,
              chosen?.cardId ?? triggerObjectCardId,
              {
                ...extraScope,
                ...(x === undefined ? {} : { x }),
                ...(chosen === undefined
                  ? {}
                  : { triggerObjectId: chosen.id, eventObjectId: chosen.id }),
              },
              countTargets,
              divisionAmounts,
            ),
          ref,
          amount: amountOf,
          source: sourcePermanent,
          permanents: legalChosenPermanents,
          cards: chosenReferents,
          created: createdSoFar,
        });
        break;
      case 'attachOneOf':
      case 'castSharingTypeElse':
      case 'copyDiedAndExileIt':
      case 'copyThenExileEarlierCopies':
      case 'copyTokenAtNextEndStep':
      case 'counterExileThenMayCast':
      case 'createCopiedToken':
      case 'eachExilesNonlandThenCastOthers':
      case 'eventPlayerSkipsChosenPart':
      case 'exileCreatedUnlessRingBearer':
      case 'exileHandThenPlay':
      case 'exileRandomThenCastLinkedCopies':
      case 'exileUnlessRingBearer':
      case 'exileWithCounterThenLose':
      case 'mayRevealTopAttacking':
      case 'moveAnyCountersOnto':
      case 'opponentsSearchForBoth':
      case 'phaseOutUntilSourceLeaves':
      case 'playersMayPutCountersThenHoldOff':
      case 'putTopFaceDownAs':
      case 'putTopThenAttachOne':
      case 'removeAnyCounterThen':
      case 'returnExiledToGraveyard':
      case 'searchAuraOntoSource':
        yield* resolveTriggerDeed(ctx, source, controller, effect, {
          run: (effects) => runWith(effects),
          ref,
          amount: amountOf,
          source: sourcePermanent,
          linkedSource: () => sourceObjectState(ctx, scope),
          created: createdSoFar,
          copyOf: (options) => {
            const own = source.lastKnownFacts?.copiable;
            // An event about the source itself binds no other object.
            const original =
              extraScope?.triggerObjectId === undefined && extraScope?.eventObjectId === undefined
                ? own === undefined
                  ? undefined
                  : copiedStandIn(own)
                : lastKnownCopiable(ctx, scope);
            return original === undefined ? undefined : copySpecOf(original, options);
          },
          diedCard: () => {
            const remembered = extraScope?.triggerObjectId ?? extraScope?.eventObjectId;
            return remembered === undefined
              ? undefined
              : ctx.state.players
                  .flatMap((player) => player.graveyard)
                  .find((candidate) => candidate.leftBattlefieldObjectId === remembered);
          },
        });
        break;
      case 'chooseDifferentPowers':
      case 'copyCounterKindOnto':
      case 'damageControllerUnlessSacrificed':
      case 'drawHandDifferenceElse':
      case 'eachMayDiscardThenDraw':
      case 'eventPlayerUsesRandomCard':
      case 'exchangeLifeThenDrawLost':
      case 'exileTopDrainThenCast':
      case 'exileTopPlayableUntilNext':
      case 'exileTopsOfOwnerToCast':
      case 'guessHandManaValueThenCast':
      case 'guessTopKind':
      case 'kinshipPlayTop':
      case 'lookForKinless':
      case 'lookTopPutKindred':
      case 'millEachThenCopySource':
      case 'moveSourceCountersOnto':
      case 'opponentsMillThenTake':
      case 'paradePump':
      case 'playersReturnChosenType':
      case 'removeCountersThenDraw':
      case 'reselectAttacked':
      case 'restockEmptyLibrary':
      case 'revealCreatureThenDamage':
      case 'revealHandThenLose':
      case 'revealTopDifferentPowers':
      case 'revealTopThenCopy':
      case 'revealUntilManyMayPut':
      case 'sacrificeUnlessDiscardThenDestroy':
      case 'sacrificeUnlessTotalPower':
      case 'searchCurseOntoEnchantedPlayer':
      case 'searchDifferenceInLands':
      case 'searchSameTotal':
      case 'searchThenTuckSource':
      case 'secretVoteForPlayers':
      case 'tuckSpellThenRevealFree':
        yield* resolveTriggerGambit(ctx, source, controller, effect, {
          run: (effects) => runWith(effects),
          ref,
          amount: amountOf,
          source: sourcePermanent,
          pump: (permanent, n) => {
            pumpUntilEot(permanent, n, n);
          },
          eventOwner: () => {
            const state = eventObjectState(ctx, scope);
            return state === undefined
              ? undefined
              : 'ownerId' in state
                ? state.ownerId
                : state.candidate.ownerId;
          },
          thisAbility: (exceptions) => thisCopyAbility(ctx, source, ability, exceptions),
        });
        break;
      case 'attachChosenToEventObject':
      case 'catchUpOnBasics':
      case 'convokersGetCounter':
      case 'damageRandomOpponent':
      case 'destroyOneLandEach':
      case 'destroyThenBurnController':
      case 'eachExilesFromGraveyardThen':
      case 'eachExilesTopYouPlayLesser':
      case 'eachFlipsOrSacrifices':
      case 'eventPlayerMayCheer':
      case 'eventPlayerMayDrawForTax':
      case 'exileKinThenCounters':
      case 'exileTopThenSacrificeToPlay':
      case 'exileTopsForAttackTurns':
      case 'extraUpkeepsAfterPhase':
      case 'flipUpTo':
      case 'mayCollectEvidenceThen':
      case 'mayCopyAnother':
      case 'mayTakeTopThen':
      case 'mayTapThen':
      case 'opponentsSacrificeSharingType':
      case 'revealHandLandsEnter':
      case 'revealTopMayPutChanged':
      case 'sacrificeAtRandomUntilLand':
      case 'settleVotes':
      case 'spendCountersToExile':
      case 'surveilThenTake':
      case 'takeUntilFromLibrary':
      case 'tradeGraveyardChoices':
      case 'weakerAttackerGains':
        yield* resolveTriggerMove(ctx, source, controller, effect, {
          run: (effects, more) =>
            executeAbility(
              ctx,
              more?.as === undefined ? source : { ...source, controllerId: more.as },
              { ...ability, effects },
              targets,
              more?.chosen?.cardId ?? triggerObjectCardId,
              {
                ...extraScope,
                ...(more?.x === undefined ? {} : { x: more.x }),
                ...(more?.chosen === undefined
                  ? {}
                  : { eventObjectId: more.chosen.id, triggerObjectId: more.chosen.id }),
              },
              countTargets,
              divisionAmounts,
            ),
          ref,
          amount: amountOf,
          source: sourcePermanent,
          permanents: legalChosenPermanents,
          event: () => {
            const state = eventObjectState(ctx, scope);
            return state === undefined
              ? undefined
              : 'candidate' in state
                ? state.candidate
                : captureObjectFacts(ctx, state).candidate;
          },
          convokers: () => scope.sourceCastState?.convokedByIds ?? scope.convokedByIds ?? [],
        });
        break;
      case 'blinkAnyRepeatedly':
      case 'nameLifeOrPermanents':
      case 'clearThenBasics':
      case 'createEquippedCrew':
      case 'draftThePermanents':
      case 'exchangeChosenCreatures':
      case 'exileOrGrantLands':
      case 'fameOrFortune':
      case 'friendOrFoe':
      case 'horrorOfLifeDifference':
      case 'keepParties':
      case 'mayRenewHandForCommander':
      case 'opponentsPileCreatures':
      case 'payLifeForTokens':
      case 'silenceOrSnitch':
      case 'removeAnyCountersThen':
      case 'returnAurasOntoCreatures':
      case 'sacrificeEachKindOrPay':
      case 'scramblePermanents':
      case 'secretNumbersWheel':
      case 'shuffleAwayThenDraw':
      case 'stealRandomDestroyRest':
      case 'shuffleAwayThenReveal':
      case 'winnowCreatures':
        yield* resolveSorceryAct(ctx, source, controller, effect, sorceryTools(), {
          pay: (player, amount) => payLife(ctx, player, amount),
          payable: (player) => (playerLifeLocked(ctx, player.id) ? 0 : Math.max(0, player.life)),
          removeCounters: (perm, counter, count) => removeSomeCounters(ctx, perm, counter, count),
          attach: (equipment, host) => attachPermanent(ctx, equipment, host),
          canAttach: (equipment, host) => canAttach(ctx, equipment, host),
        });
        break;
      case 'exileTopsForPlay':
      case 'exileGraveyardsToCast':
      case 'buryExiled':
      case 'castOrBurnChoice':
      case 'castFromUnchosenPile':
      case 'playFromOnePile':
      case 'exileTopPerTarget':
      case 'plotOneOfTop':
      case 'copyExiledOnDamage':
      case 'castCopyOfExiled':
        yield* resolveSorceryCast(ctx, source, controller, effect, sorceryTools());
        break;
      case 'cipherEncode':
      case 'cloakChosenFromTop':
      case 'copyOntoLandsOfType':
      case 'exileForLibraryKin':
      case 'fightForExcess':
      case 'manifestGraveyardPile':
      case 'timeTravel':
      case 'topCreatureForTheTurn':
        yield* resolveSorceryRite(ctx, source, controller, effect, sorceryTools());
        break;
      case 'returnThenAttach':
      case 'payEnergyToReturn':
      case 'damageYouByManaValues':
      case 'returnWithSharedCounters':
      case 'landAndKindFromTop':
      case 'putCreatureWithBonus':
      case 'searchThenIfCheaper':
      case 'searchBasicToAnimate':
      case 'splitFoundBasics':
      case 'chosenOpponentDoes':
      case 'destroyThenReveal':
      case 'limitSpellsThisTurn':
      case 'payEnergyToSpare':
      case 'payEnergyToDestroy':
      case 'tapThenStunForEnergy':
      case 'sacrificeLandsForCards':
      case 'combatAfterSecondMain':
      case 'combatForChosen':
      case 'borrowAllCreatures':
      case 'burnPlayerAndCreatures':
      case 'damageThenOnDeath':
      case 'burnAndUnmake':
      case 'winOrReturnSeventh':
      case 'lendEquipment':
      case 'detachEquipment':
      case 'redistributeLife':
      case 'banSpellTypes':
      case 'exileAllButConvokedKinds':
      case 'basePtPerSpellCard':
      case 'animateWithCounters':
      case 'destroyThenBorrowCopies':
      case 'manifestDreadTimes':
      case 'humbledOrCopied':
      case 'timeOrMoney':
        yield* resolveSorceryBoard(ctx, source, controller, effect, sorceryTools());
        break;
      case 'alternatePicks':
      case 'bidLife':
      case 'burnOrPlayTop':
      case 'castOneTheyOffer':
      case 'destroyThenBasics':
      case 'doublingCoinDuel':
      case 'exileOneOfEachType':
      case 'flipChosenTimes':
      case 'flipUntilStopped':
      case 'opponentPicksFromLibrary':
      case 'opponentsPickReturns':
      case 'pressLuckThenCast':
      case 'putLandsFromHandAndGraveyard':
      case 'returnSomeAtRandom':
      case 'revealForCreatureAndLand':
      case 'revealNamesakeOntoBattlefield':
      case 'revealRandomThenDamage':
      case 'rollAtMost':
      case 'rollDifferentResults':
      case 'rollEvensAndOdds':
      case 'searchBasicsPerPower':
      case 'searchBothOpponentSplits':
      case 'searchLibraryIntoGraveyard':
      case 'searchSharingLegendColor':
      case 'searchThenCastFree':
      case 'secretVerdict':
      case 'shuffleThenPlayTop':
      case 'temptingLandSearch':
      case 'tradeForRevealed':
      case 'tradeForCostlierArtifact':
      case 'votesDrawOrDamage':
      case 'ultimatumSearch':
      case 'wildOrFree':
        yield* resolveSorceryGame(ctx, source, controller, effect, sorceryTools());
        break;
      case 'tokensCopyChosenToken':
        yield* tokensCopyChosenToken(ctx, source, controller);
        break;
      case 'exileLibrariesDownTo':
        yield* exileLibrariesDownTo(ctx, amountOf(effect.keep));
        break;
      case 'youMay':
        if (
          yield* playerAccepts(
            controller.id,
            `${effect.description}?`,
            effect.description.replace(/^./, (first) => first.toUpperCase()),
            'Decline',
          )
        )
          yield* runWith(effect.then);
        break;
      case 'opponentsPayLifeOrYouTake':
        yield* opponentsPayLifeOrYouTake(ctx, source, controller);
        break;
      case 'tradeRevealedTops':
        yield* tradeRevealedTops(
          ctx,
          (countTargets?.[effect.targetSlot] ?? []).filter((id) =>
            stillLegal(id, ability.targets[effect.targetSlot]!, effect.targetSlot),
          ),
        );
        break;
      case 'searchBattlefieldOrHand':
        yield* searchBattlefieldOrHand(ctx, source, controller, effect);
        break;
      case 'searchOneEachToGraveyard':
        yield* searchOneEachToGraveyard(ctx, source, controller, effect.filters);
        break;
      case 'eventPlayerSacrificesThen': {
        const player = drawRecipient('eventPlayer');
        const options = affectedBy(ctx, source, effect.selector).filter(
          (permanent) => permanent.controllerId === player.id && canBeSacrificed(ctx, permanent),
        );
        if (!player.hasLost && (yield* playerSacrificesCreature(ctx, source, player, options)))
          yield* runWith(effect.then);
        break;
      }
      case 'takesDamageOr':
        if (
          !(yield* takesDamage(
            ctx,
            source,
            ref(effect.target) as unknown as PlayerId,
            Math.max(0, amountOf(effect.amount)),
          ))
        )
          yield* runWith(effect.otherwise);
        break;
      case 'revealTopOpponentsMayBin':
        yield* revealTopOpponentsMayBin(ctx, source, controller);
        break;
      case 'putRandomMissingCounter':
        yield* putRandomMissingCounter(ctx, source, effect.counters);
        break;
      case 'flipCoinEachOpponent': {
        // Every coin first, then what each one does (CR 608.2c).
        const flips: { won: boolean; opponent: EnginePlayerState }[] = [];
        for (const opponent of opponentsOf(ctx, controller.id)) {
          if (opponent.hasLost) continue;
          const won = yield* flipCoin(ctx, source, controller);
          emit(ctx, 'coinFlip', { player: controller.id, source: source.name, won }, controller.id);
          flips.push({ won, opponent });
        }
        for (const { won, opponent } of flips)
          yield* runWith(won ? effect.onWin : effect.onLose, { eventPlayerId: opponent.id });
        break;
      }
      case 'destroyRandomOfChosen': {
        const doomed = yield* chooseOneEachThenRandom(
          ctx,
          source,
          controller,
          affectedBy(ctx, source, effect.filter),
        );
        if (doomed !== undefined) yield* destroyPermanent(ctx, source, doomed);
        break;
      }
      case 'opponentsMayTapThen':
        if (yield* opponentTapsCreature(ctx, source, controller.id)) yield* runWith(effect.then);
        break;
      case 'eventPlayerChoosesReturn':
        yield* chosenByThemReturns(ctx, source, controller, scope.eventPlayerId, effect);
        break;
      case 'chooseCreatureTypeThen': {
        // "Choose a creature type." on a spell (Kindred Dominance): the controller names it as
        // the spell resolves (CR 608.2d), and every "of the chosen type" after it reads that name.
        // Any creature type is legal (CR 205.3m). Offered: the decklist's and board's printed types,
        // every creature type a permanent has right now (a Bear turned Frog offers Frog), and one
        // type nothing here has, which stands for every other type: they all match the same
        // creatures (none, but a changeling, which every type hits).
        // "Each player chooses a creature type" (Patriarch's Bidding): in turn order, in the open.
        const chosen: string[] = [];
        for (const chooser of effect.who === 'eachPlayer'
          ? playersInApnapOrder(ctx)
          : [controller]) {
          const type = yield* chooseCreatureType(
            ctx,
            source,
            chooser.id,
            effect.who === 'eachPlayer',
          );
          if (type !== undefined && !chosen.includes(type)) chosen.push(type);
        }
        // Unchosen (no creature type to name), "of the chosen type" stays unbound and matches
        // nothing, which is what the card says with no type named.
        const bound = bindChosenSubtype(effect.then, chosen);
        yield* executeAbility(
          ctx,
          source,
          { ...ability, effects: bound },
          targets,
          triggerObjectCardId,
          extraScope,
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'discardOneThen': {
        const count = effect.count ?? 1;
        // "Discard two cards. If you do, …" with one card in hand can't be done as written.
        if (controller.hand.length < count) {
          if (effect.otherwise !== undefined) yield* runWith(effect.otherwise);
          break;
        }
        const chosenIds: ObjectId[] = [];
        for (let index = 0; index < count; index++) {
          const chosen = yield* chooseCard(ctx, {
            player: controller.id,
            prompt:
              count === 1
                ? `${source.name}: discard a card`
                : `${source.name}: discard ${count} cards${pickOf(index, count)}`,
            cards: controller.hand.filter((entry) => !chosenIds.includes(entry.id)),
            type: 'discard',
            verb: 'Discard',
            // The whole discard is one choice, declined before the first card is named.
            ...(effect.optional === true && index === 0
              ? { decline: { type: 'decline', description: "Don't discard", verb: 'Decline' } }
              : {}),
          });
          if (chosen === null) break;
          chosenIds.push(chosen.id);
        }
        if (chosenIds.length < count) {
          if (effect.otherwise !== undefined) yield* runWith(effect.otherwise);
          break;
        }
        const given: EngineCardObject[] = [];
        for (const id of chosenIds) {
          const card = controller.hand.find((entry) => entry.id === id);
          if (card === undefined) continue;
          given.push(card);
          yield* discardCard(ctx, card, controller.id, 'effect');
        }
        noteDiscarded(given);
        if (effect.then.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'sacrificeOneThen': {
        const candidates = affectedBy(ctx, source, effect.selector).filter(
          (permanent) =>
            permanent.controllerId === controller.id &&
            (effect.ofEvent !== true || scope.eventGroupIds?.includes(permanent.id) === true),
        );
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: choose a permanent to sacrifice`,
          cards: candidates,
          type: 'sacrifice',
          verb: 'Sacrifice',
          ...(effect.optional === true
            ? {
                decline: {
                  type: 'decline',
                  description: "Don't sacrifice anything",
                  verb: 'Decline',
                },
              }
            : {}),
        });
        if (chosen === null) {
          if (effect.otherwise !== undefined) yield* runWith(effect.otherwise);
          break;
        }
        // "The sacrificed creature's toughness" (Feed the Pack) is what it last had.
        const sacrificed = sacrificedFacts(sacrificedFactsOf(ctx, chosen));
        const kin = computeCharacteristics(ctx, chosen).subtypes;
        const then =
          effect.revealsKin === true
            ? effect.then.map((one) =>
                one.op === 'revealUntil'
                  ? { ...one, filter: sharingCreatureType(one.filter, kin) }
                  : one,
              )
            : effect.then;
        yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
        if (then.length > 0) {
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: then },
            targets,
            triggerObjectCardId,
            { ...extraScope, ...sacrificed },
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'sacrificeEachPlayer': {
        // CR 101.4: each player chooses in APNAP order, then everything chosen is sacrificed at
        // once — the same shape as `sacrificeOneEachOpponent`.
        const count = Math.max(0, amountOf(effect.count));
        const selected: EnginePermanent[] = [];
        const unable: EnginePlayerState[] = [];
        for (const player of effect.scope === 'you' ? [controller] : playersInApnapOrder(ctx)) {
          if (effect.scope === 'opponents' && player.id === controller.id) continue;
          for (let i = 0; i < count; i++) {
            const candidates = ctx.state.battlefield.filter(
              (perm) =>
                perm.controllerId === player.id &&
                !selected.includes(perm) &&
                (typeof effect.filter !== 'string'
                  ? matchesSelector(ctx, perm, effect.filter, source)
                  : effect.filter === 'any' ||
                    computeCharacteristics(ctx, perm).types.includes('Creature')),
            );
            if (candidates.length === 0) break;
            // Owing at least as many as they have is no choice at all: all of them go.
            if (candidates.length <= count - i) {
              selected.push(...candidates);
              break;
            }
            const chosen = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: choose a ${effect.filter === 'creature' ? 'creature' : 'permanent'} to sacrifice${pickOf(i, count)}`,
              cards: candidates,
              type: 'sacrifice',
              verb: 'Sacrifice',
            });
            if (chosen === null) break;
            selected.push(chosen);
          }
          if (!selected.some((perm) => perm.controllerId === player.id)) unable.push(player);
        }
        yield* movePermanentsToGraveyard(ctx, selected, 'sacrifice');
        if (effect.youMayReturn !== undefined) {
          const yours = selected.filter(
            (perm) =>
              perm.controllerId === controller.id && findPermanent(ctx, perm.id) === undefined,
          );
          if (yours.length > 0)
            yield* mayReturnAnotherCard(ctx, source, controller, effect.youMayReturn, yours);
        }
        if (effect.unableDiscard === true) {
          // Those who couldn't choose in the same order, then discard together (CR 101.4).
          const discards: { player: EnginePlayerState; card: EngineCardObject }[] = [];
          for (const player of unable) {
            const card = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: choose a card to discard`,
              cards: player.hand,
              type: 'discard',
              verb: 'Discard',
            });
            if (card !== null) discards.push({ player, card });
          }
          for (const { player, card } of discards) yield* discardCard(ctx, card, player.id);
        }
        break;
      }
      case 'shuffleHandIntoLibraryThenDraw': {
        const players = effect.scope === 'you' ? [controller] : playersInApnapOrder(ctx);
        const sizes = players.map((player) => player.hand.length);
        for (const player of players) {
          yield* moveObjects(ctx, [...player.hand], { zone: 'library' });
          shuffleLibrary(ctx, player);
        }
        for (const [index, player] of players.entries())
          yield* drawCards(ctx, player, sizes[index] as number);
        break;
      }
      case 'eachPlayerReanimatesOne': {
        const returning: EngineCardObject[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          const cards = player.graveyard.filter((card) =>
            selectMatches(cardZoneCandidate(ctx, card, player.id), effect.filter, {
              cardId: source.cardId,
              controllerId: source.controllerId,
            }),
          );
          const chosen =
            cards.length <= 1
              ? (cards[0] ?? null)
              : yield* chooseCard(ctx, {
                  player: player.id,
                  prompt: `${source.name}: choose a card to put onto the battlefield from your graveyard.`,
                  cards,
                  type: 'chooseCard',
                  verb: 'Put onto the battlefield',
                });
          if (chosen !== null) returning.push(chosen);
        }
        // Without a named controller each card enters under its owner's control.
        yield* moveObjects(ctx, returning, { zone: 'battlefield' });
        break;
      }
      case 'eachPlayerLosesFraction':
        yield* eachPlayerLosesFraction(ctx, source, effect);
        break;
      case 'eachPlayerDiscardsHandForTokens':
        createdThisResolutionEvent.push(...(yield* eachPlayerDiscardsHandForTokens(ctx, effect)));
        break;
      case 'graveyardCardsUnderYourControl':
        yield* graveyardCardsUnderYourControl(ctx, source, effect);
        break;
      case 'returnDestroyedCard':
        yield* returnDestroyedCard(ctx, source, effect, destroyedIds);
        break;
      case 'forageThen':
        if (yield* forage(ctx, source, controller)) yield* runWith(effect.then);
        break;
      case 'chosenOpponentReturnsCard':
        yield* chosenOpponentReturnsCard(ctx, source);
        break;
      case 'forEachChosen':
        for (const permanent of legalChosenPermanents(effect.targetSlot))
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            permanent.cardId,
            { ...extraScope, ...eventObjectScope(ctx, permanent), triggerObjectId: permanent.id },
            countTargets,
            divisionAmounts,
          );
        break;
      case 'commandersToCommandZone': {
        const id = ref(effect.target);
        const commanders = ctx.state.battlefield.filter(
          (perm) => perm.isCommander && perm.controllerId === (id as unknown as PlayerId),
        );
        yield* movePermanentsTogether(ctx, commanders, { zone: 'command' });
        break;
      }
      case 'chosenPlayersDiscardHandsThenDraw': {
        const chosen = new Set(chosenReferents(effect.targetSlot));
        const players = playersInApnapOrder(ctx).filter((player) => chosen.has(player.id));
        const count = Math.max(0, amountOf(effect.count));
        for (const player of players) yield* discardCards(ctx, player, player.hand.length);
        for (const player of players) if (!player.hasLost) yield* drawCards(ctx, player, count);
        break;
      }
      case 'eventPlayerSacrificesPermanents': {
        const player =
          scope.eventPlayerId === undefined ? undefined : playerById(ctx, scope.eventPlayerId);
        if (player === undefined || player.hasLost) break;
        const count = amountOf(effect.count);
        const selected: EnginePermanent[] = [];
        for (let i = 0; i < count; i++) {
          const candidates = ctx.state.battlefield.filter(
            (perm) => perm.controllerId === player.id && !selected.includes(perm),
          );
          if (candidates.length === 0) break;
          // Owing at least as many as they have is no choice at all: all of them go.
          if (candidates.length <= count - i) {
            selected.push(...candidates);
            break;
          }
          const chosen = yield* chooseCard(ctx, {
            player: player.id,
            prompt: `${source.name}: choose a permanent to sacrifice${pickOf(i, count)}`,
            cards: candidates,
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (chosen === null) break;
          selected.push(chosen);
        }
        yield* movePermanentsToGraveyard(ctx, selected, 'sacrifice');
        break;
      }
      case 'playersSearchLibrary': {
        let searchers: EnginePlayerState[];
        if (effect.players === 'each') searchers = playersInApnapOrder(ctx);
        else if (effect.players === 'eachOpponent') searchers = opponentsOf(ctx, controller.id);
        else if (effect.players === 'removedControllers') {
          const owners = new Set(removalTargets?.map((removed) => removed.controllerId));
          searchers = playersInApnapOrder(ctx).filter((player) => owners.has(player.id));
        } else {
          const id = ref(effect.players);
          const player = id === null ? undefined : ctx.state.players.find((p) => p.id === id);
          searchers = player === undefined ? [] : [player];
        }
        searchers = searchers.filter((player) => !player.hasLost);
        if (effect.optional === true) {
          const searching: EnginePlayerState[] = [];
          for (const player of searchers) {
            const outcome = yield {
              decisionType: 'general',
              player: player.id,
              prompt: `${source.name}: search your library?`,
              options: [
                plainOption({
                  type: 'search',
                  description: 'Search your library',
                  verb: 'Search',
                  role: 'affirm',
                }),
                plainOption({
                  type: 'decline',
                  description: 'Do not search',
                  verb: 'Decline',
                  role: 'decline',
                }),
              ],
            };
            if (outcome.index === 0) searching.push(player);
          }
          searchers = searching;
        }
        const wanted = effect.count === undefined ? 1 : amountOf(effect.count);
        const found: EngineCardObject[] = [];
        for (const player of searchers) {
          const selectorSource = { cardId: source.cardId, controllerId: player.id };
          const candidates = searchedLibrary(ctx, player).filter((card) =>
            selectMatches(
              offBattlefieldCandidate(ctx, card, player.id),
              effect.filter,
              selectorSource,
            ),
          );
          for (let n = 0; n < wanted; n++) {
            const card = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: search your library for a card to put ${
                effect.destination.zone === 'battlefield'
                  ? 'onto the battlefield'
                  : effect.destination.zone === 'libraryTop'
                    ? 'on top of it'
                    : `into your ${effect.destination.zone}`
              }`,
              cards: candidates.filter((candidate) => !found.includes(candidate)),
              type: 'search',
              verb: 'Find',
              // A search for just "a card" states no quality, so it must find one (CR 701.23d).
              ...(effect.filter.kind === 'allOf' && effect.filter.of.length === 0
                ? {}
                : {
                    decline: {
                      type: 'findNothing',
                      description: 'Find nothing',
                      verb: 'Find nothing',
                    },
                  }),
            });
            if (card === null) break;
            found.push(card);
            emit(ctx, 'searchFound', {
              player: player.id,
              name: card.name,
              to: effect.destination.zone,
            });
          }
        }
        // All searches precede the move, so entry observers see every card at once.
        if (effect.destination.zone === 'battlefield')
          yield* moveObjects(ctx, found, {
            zone: 'battlefield',
            ...(effect.destination.tapped === true ? { entersTapped: true } : {}),
            ...(effect.withCounter === undefined
              ? {}
              : { withCounters: { [effect.withCounter]: 1 } }),
          });
        else if (effect.destination.zone === 'libraryTop') {
          // "Then shuffles and puts that card on top" (Varragoth): out of the library while it is
          // shuffled, then on top of it.
          for (const player of searchers) {
            const card = found.find((candidate) => player.library.includes(candidate));
            if (card !== undefined) player.library.splice(player.library.indexOf(card), 1);
            shuffleLibrary(ctx, player);
            if (card !== undefined) player.library.unshift(card);
          }
          break;
        } else {
          const zone = effect.destination.zone;
          for (const card of found) yield* moveObject(ctx, card, { zone });
        }
        for (const player of searchers) if (!player.hasLost) shuffleLibrary(ctx, player);
        break;
      }
      case 'keepChosenSacrificeRest': {
        const players =
          effect.players === 'each'
            ? playersInApnapOrder(ctx)
            : effect.players === 'opponents'
              ? opponentsOf(ctx, controller.id)
              : scope.eventPlayerId === undefined
                ? []
                : [playerById(ctx, scope.eventPlayerId)];
        const doomed: EnginePermanent[] = [];
        // CR 101.4: choices in APNAP order, then everything unchosen is sacrificed at once.
        for (const player of players) {
          if (player === undefined || player.hasLost) continue;
          const pool = ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === player.id && matchesSelector(ctx, perm, effect.pool, source),
          );
          const kept = new Set<EnginePermanent>();
          // A permanent of several named types may fill each of those slots (Cataclysmic
          // Gearhulk ruling: an artifact creature may be both the artifact and the creature);
          // only repeats of the same slot ("two creatures") need different permanents.
          const keptForSlot = new Map<string, Set<EnginePermanent>>();
          for (const [index, slot] of effect.keep.entries()) {
            const slotKey = JSON.stringify(slot);
            const sameSlot = keptForSlot.get(slotKey) ?? new Set<EnginePermanent>();
            keptForSlot.set(slotKey, sameSlot);
            const candidates = pool.filter(
              (perm) => !sameSlot.has(perm) && matchesSelector(ctx, perm, slot, source),
            );
            if (candidates.length === 0) continue;
            const chosen = yield* chooseCard(ctx, {
              player: effect.youChoose === true ? controller.id : player.id,
              prompt: `${source.name}: choose a permanent ${effect.youChoose === true && player.id !== controller.id ? `for ${player.id} ` : ''}to keep${pickOf(index, effect.keep.length)}`,
              cards: candidates,
              type: 'choose',
              verb: 'Keep',
              ...(effect.upTo === true
                ? { decline: { type: 'decline', description: 'Keep no more', verb: 'Done' } }
                : {}),
            });
            if (chosen === null) break;
            kept.add(chosen);
            sameSlot.add(chosen);
          }
          doomed.push(...pool.filter((perm) => !kept.has(perm) && canBeSacrificed(ctx, perm)));
        }
        yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
        break;
      }
      case 'sacrificeAndDrawForPower': {
        const candidates = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === controller.id &&
            perm.cardId !== source.cardId &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: sacrifice another creature`,
          cards: candidates,
          type: 'sacrifice',
          verb: 'Sacrifice',
        });
        if (chosen !== null) {
          const power = effectivePT(ctx, chosen as EnginePermanent).power;
          yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
          yield* gainLife(ctx, controller, power);
          yield* drawCards(ctx, controller, power);
        }
        break;
      }
      case 'sacrificeGreatestEachOpponent': {
        // A permanent's own mana value: a face-down permanent's is 0 (CR 708.2).
        const metricOf = (perm: EnginePermanent): number =>
          effect.metric === 'power' ? effectivePT(ctx, perm).power : permanentManaValue(ctx, perm);
        const selected: EnginePermanent[] = [];
        const hits: { player: EnginePlayerState; amount: number }[] = [];
        for (const opponent of opponentsOf(ctx, controller.id)) {
          if (
            effect.lostLifeThisTurn === true &&
            (ctx.state.lifeLostThisTurn[opponent.id] ?? 0) === 0
          )
            continue;
          const candidates = ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === opponent.id &&
              (() => {
                const chars = computeCharacteristics(ctx, perm);
                return (
                  chars.types.includes('Creature') ||
                  (effect.selector === 'creatureOrPlaneswalker' &&
                    chars.types.includes('Planeswalker'))
                );
              })(),
          );
          const greatest = Math.max(-Infinity, ...candidates.map((perm) => metricOf(perm)));
          const choices = candidates.filter((perm) => metricOf(perm) === greatest);
          const metricLabel = effect.metric === 'power' ? 'power' : 'mana value';
          const verb = effect.action === 'exile' ? 'Exile' : 'Sacrifice';
          const chosen = yield* chooseCard(ctx, {
            player: opponent.id,
            prompt: `${source.name}: ${verb.toLowerCase()} a permanent with the greatest ${metricLabel}`,
            cards: choices,
            type: effect.action,
            verb,
          });
          if (chosen !== null) {
            selected.push(chosen);
            hits.push({ player: opponent, amount: metricOf(chosen) });
          }
        }
        // CR 101.4: each opponent chooses in APNAP order, then all of them are moved at once.
        if (effect.action === 'exile') {
          const moved = yield* moveObjects(ctx, selected, { zone: 'exile' });
          const threshold = effect.damageIfGraveyardSpellsAtLeast;
          if (
            threshold !== undefined &&
            controller.graveyard.filter((card) => {
              const def = getDefByOracleId(ctx, card.oracleId, card.name);
              return def.types.includes('Instant') || def.types.includes('Sorcery');
            }).length >= threshold
          ) {
            yield* dealDamageToPlayersTogether(
              ctx,
              source,
              hits.filter((_, index) => selected[index]?.isToken || moved[index]?.zone === 'exile'),
            );
          }
        } else yield* movePermanentsToGraveyard(ctx, selected, 'sacrifice');
        break;
      }
      case 'transferCountersFromTriggerObject': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        const counters = eventObjectFacts(ctx, scope)?.counters;
        if (target !== undefined && counters !== undefined) {
          for (const [counter, count] of Object.entries(counters)) {
            yield* addCounters(ctx, source, target, counter, count);
          }
        }
        break;
      }
      case 'transferCountersFromTriggerObjectToChosenCreatures': {
        const counters = eventObjectFacts(ctx, scope)?.counters;
        if (counters !== undefined)
          for (const target of legalChosenPermanents(effect.targetSlot))
            for (const [counter, count] of Object.entries(counters))
              yield* addCounters(ctx, source, target, counter, count);
        break;
      }
      case 'mayForgoTriggerObjectCombatDamageForRandomDiscard': {
        const creatureId = scope.triggerObjectId ?? scope.eventObjectId;
        const creature = ctx.state.battlefield.find((permanent) => permanent.id === creatureId);
        const defender = ctx.state.players.find((player) => player.id === scope.eventPlayerId);
        if (creature === undefined || defender === undefined || defender.hasLost) break;
        const outcome = yield {
          decisionType: 'optionalTrigger' as const,
          player: controller.id,
          prompt: `${source.name}: have ${creature.name} assign no combat damage this turn?`,
          options: [
            {
              type: 'acceptTrigger',
              description: 'Assign no combat damage; defending player discards at random',
            },
            { type: 'declineTrigger', description: 'Decline' },
          ],
        };
        if (outcome.index === 0) {
          creature.assignsNoCombatDamageTurn = ctx.state.turnNumber;
          yield* discardAtRandomCards(ctx, defender, 1);
        }
        break;
      }
      case 'gainClassLevel': {
        const permanent = sourcePermanent();
        if (
          permanent !== undefined &&
          computeCharacteristics(ctx, permanent).subtypes.includes('Class') &&
          (permanent.classLevel ?? 1) + 1 === effect.level
        ) {
          permanent.classLevel = effect.level;
          emit(
            ctx,
            'classLevelGained',
            { cardId: permanent.cardId, name: permanent.name, level: effect.level },
            controller.id,
          );
        }
        break;
      }
      case 'drawForOpponentsWithSmallHands': {
        const count = opponentsOf(ctx, controller.id).filter(
          (player) => !player.hasLost && player.hand.length <= effect.maximum,
        ).length;
        yield* drawCards(ctx, controller, count);
        break;
      }
      case 'transferCountersFromSource': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        const counters = sourceObjectFacts(ctx, scope)?.counters;
        if (target !== undefined && counters !== undefined) {
          for (const [counter, count] of Object.entries(counters))
            if (effect.counter === undefined || effect.counter === counter)
              yield* addCounters(ctx, source, target, counter, count);
        }
        break;
      }
      case 'bolster': {
        const creatures = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === controller.id &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        if (creatures.length === 0) break;
        const toughness = (perm: EnginePermanent) => effectivePT(ctx, perm).toughness;
        const least = Math.min(...creatures.map(toughness));
        const tied = creatures.filter((perm) => toughness(perm) === least);
        const chosen =
          tied.length === 1
            ? tied[0]
            : yield* chooseCard(ctx, {
                player: controller.id,
                prompt: `${source.name}: bolster ${effect.count} — choose a creature with the least toughness`,
                cards: tied,
                type: 'bolster',
                verb: 'Bolster',
              });
        if (chosen !== null && chosen !== undefined)
          yield* addCounters(ctx, source, chosen, '+1/+1', effect.count);
        break;
      }
      case 'distributeCountersFromSource': {
        const selfId = ref('source');
        const self = selfId === null ? undefined : findPermanent(ctx, selfId);
        if (self === undefined) break;
        const available = counterCount(self.counters, effect.counter);
        const recipients = ctx.state.battlefield.filter(
          (perm) =>
            perm.id !== self.id &&
            matchesSelector(ctx, perm, effect.selector, {
              cardId: self.cardId,
              objectId: self.id,
              controllerId: self.controllerId,
            }),
        );
        // Choose the whole division first (CR 122.5: the counters move together).
        const assigned = new Map<string, number>();
        let total = 0;
        while (total < available && recipients.length > 0) {
          const chosen = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: move a ${effect.counter} counter onto another creature (${available - total} left)`,
            cards: recipients,
            type: 'moveCounter',
            verb: 'Move',
            describe: (perm) =>
              `Move a ${effect.counter} counter onto ${perm.name} (${(assigned.get(perm.id) ?? 0) + 1})`,
            decline: { type: 'decline', description: 'Move no more counters', verb: 'Stop' },
          });
          if (chosen === null) break;
          assigned.set(chosen.id, (assigned.get(chosen.id) ?? 0) + 1);
          total++;
        }
        if (total === 0) break;
        if (total === available) delete self.counters[effect.counter];
        else setCounterCount(self.counters, effect.counter, available - total);
        expireCounterBoundAttackRestrictions(self);
        if (effect.counter === 'time') queueVanishingSacrifice(ctx, self, available);
        emit(ctx, 'removeCounter', { target: self.name, counter: effect.counter, count: total });
        for (const [id, count] of assigned) {
          const recipient = findPermanent(ctx, id);
          if (recipient !== undefined)
            yield* addCounters(ctx, source, recipient, effect.counter, count);
        }
        break;
      }
      case 'distributeCounters': {
        const total = amountOf(effect.total);
        const holder = effect.controlledBy === undefined ? controller.id : ref(effect.controlledBy);
        const recipients = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === holder && matchesSelector(ctx, perm, effect.selector, source),
        );
        const assigned = new Map<string, number>();
        for (let left = total; left > 0 && recipients.length > 0; left--) {
          const chosen = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: put a ${effect.counter} counter on a permanent (${left} left)`,
            cards: recipients,
            type: 'putCounter',
            verb: 'Put a counter',
            describe: (perm) =>
              `Put a ${effect.counter} counter on ${perm.name} (${(assigned.get(perm.id) ?? 0) + 1})`,
            ...(left === total
              ? { decline: { type: 'decline', description: 'Choose nothing', verb: 'Choose none' } }
              : {}),
          });
          if (chosen === null) break;
          assigned.set(chosen.id, (assigned.get(chosen.id) ?? 0) + 1);
        }
        for (const [id, count] of assigned) {
          const recipient = findPermanent(ctx, id);
          if (recipient !== undefined)
            yield* addCounters(ctx, source, recipient, effect.counter, count);
        }
        break;
      }
      case 'moveCounters': {
        const fromId = ref(effect.from);
        const toId = ref(effect.to);
        const from = fromId === null ? undefined : findPermanent(ctx, fromId);
        const to = toId === null ? undefined : findPermanent(ctx, toId);
        if (from === undefined || to === undefined || from.id === to.id) break;
        const present = counterCount(from.counters, effect.counter);
        const moved = Math.min(present, effect.count);
        if (moved <= 0) break;
        if (moved === present) delete from.counters[effect.counter];
        else setCounterCount(from.counters, effect.counter, present - moved);
        expireCounterBoundAttackRestrictions(from);
        if (effect.counter === 'time') queueVanishingSacrifice(ctx, from, present);
        emit(ctx, 'removeCounter', { target: from.name, counter: effect.counter, count: moved });
        yield* addCounters(ctx, source, to, effect.counter, moved);
        break;
      }
      case 'removeCounterOfAnyKind': {
        const id = ref(effect.target);
        const from = id === null ? undefined : findPermanent(ctx, id);
        const kinds = Object.keys(from?.counters ?? {}).filter(
          (kind) => (from?.counters[kind] ?? 0) > 0,
        );
        if (from === undefined || kinds.length === 0) {
          noop(ctx, 'removeCounterOfAnyKind', 'nothingQualifies');
          break;
        }
        const picked =
          kinds.length === 1
            ? { index: 0 }
            : yield {
                decisionType: 'general',
                player: controller.id,
                prompt: `${source.name}: choose a counter to remove from ${from.name}.`,
                options: kinds.map((kind) => ({
                  type: 'removeCounter',
                  description: `Remove a ${kind} counter from ${from.name}`,
                })),
              };
        const counter = kinds[picked.index] as string;
        const present = from.counters[counter] ?? 0;
        if (present === 1) delete from.counters[counter];
        else setCounterCount(from.counters, counter, present - 1);
        expireCounterBoundAttackRestrictions(from);
        if (counter === 'time') queueVanishingSacrifice(ctx, from, present);
        emit(ctx, 'removeCounter', { target: from.name, counter, count: 1 });
        break;
      }
      case 'moveCounterOfAnyKind': {
        const [from, to] = [ref(effect.first), ref(effect.second)].map((id) =>
          id === null ? undefined : findPermanent(ctx, id),
        );
        if (from === undefined || to === undefined || from.id === to.id) {
          noop(ctx, 'moveCounterOfAnyKind', 'objectGone');
          break;
        }
        const kinds = Object.keys(from.counters).filter((kind) => (from.counters[kind] ?? 0) > 0);
        if (kinds.length === 0) {
          noop(ctx, 'moveCounterOfAnyKind', 'nothingQualifies');
          break;
        }
        const picked = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose a counter to move from ${from.name} to ${to.name}.`,
          options: kinds.map((kind) => ({
            type: 'moveCounter',
            description: `Move a ${kind} counter to ${to.name}`,
          })),
        };
        const counter = kinds[picked.index] as string;
        const present = from.counters[counter] ?? 0;
        if (present === 1) delete from.counters[counter];
        else setCounterCount(from.counters, counter, present - 1);
        expireCounterBoundAttackRestrictions(from);
        if (counter === 'time') queueVanishingSacrifice(ctx, from, present);
        emit(ctx, 'removeCounter', { target: from.name, counter, count: 1 });
        yield* addCounters(ctx, source, to, counter, 1);
        break;
      }
      case 'moveAllCounters': {
        const fromId = ref(effect.from);
        const toId = ref(effect.to);
        const from = fromId === null ? undefined : findPermanent(ctx, fromId);
        const to = toId === null ? undefined : findPermanent(ctx, toId);
        if (from === undefined || to === undefined) {
          noop(ctx, 'moveAllCounters.objectGone', 'objectGone');
          break;
        }
        // CR 122.5: moving a counter onto the object it is already on is not possible.
        if (from.id === to.id) {
          noop(ctx, 'moveAllCounters.sameObject', 'nothingQualifies');
          break;
        }
        const moving = Object.entries(from.counters).filter(
          ([counter, count]) =>
            count > 0 && (effect.counter === undefined || counter === effect.counter),
        );
        for (const [counter] of moving) delete from.counters[counter];
        if (moving.length > 0) expireCounterBoundAttackRestrictions(from);
        queueVanishingSacrifice(
          ctx,
          from,
          moving.find(([counter]) => counter === 'time')?.[1] ?? 0,
        );
        for (const [counter, count] of moving) {
          emit(ctx, 'removeCounter', { target: from.name, counter, count });
          yield* addCounters(ctx, source, to, counter, count);
        }
        const moved = moving.reduce((sum, [, count]) => sum + count, 0);
        if (effect.ifMoved !== undefined && moved > 0) yield* runWith(effect.ifMoved, { x: moved });
        break;
      }
      case 'replaceNextDraw':
        (controller.nextDrawsReplaced ??= []).push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          source: {
            id: (source.id ?? source.cardId) as ObjectId,
            cardId: source.cardId,
            name: source.name,
            oracleId: source.oracleId,
          },
          instead: effect.insteadOfDraw,
        });
        break;
      case 'putSourceFromHandOntoBattlefield': {
        const card = controller.hand.find((candidate) => candidate.id === effect.objectId);
        if (card === undefined) {
          noop(ctx, 'putSourceFromHandOntoBattlefield.gone', 'objectGone');
          break;
        }
        yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: controller.id });
        break;
      }
      case 'mayPayLifeForTriggerPowerAndCounter': {
        const facts = eventObjectFacts(ctx, scope);
        if (facts === undefined) break;
        const power = Math.max(0, facts.power);
        // Life is a payment, including zero, rather than loss that may drive life negative.
        if (power > 0 && controller.life < power) break;
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: pay ${power} life to put ${countersLabel(power, '+1/+1')} on the entering creature?`,
          options: [
            {
              type: 'payLife',
              description: `Pay ${power} life and add ${power} ${power === 1 ? 'counter' : 'counters'}`,
            },
            { type: 'decline', description: 'Decline' },
          ],
        };
        if (outcome.index === 0) {
          payLife(ctx, controller, power);
          const currentId = ref('triggerObject');
          const entering = currentId === null ? undefined : findPermanent(ctx, currentId);
          if (entering !== undefined) {
            yield* addCounters(ctx, source, entering, '+1/+1', power);
          }
        }
        break;
      }
      case 'vindictiveLichModes': {
        const mode = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose a mode`,
          options: [
            { type: 'sacrifice', description: 'Target opponent sacrifices a creature' },
            { type: 'discard', description: 'Target opponent discards two cards' },
            { type: 'loseLife', description: 'Target opponent loses 5 life' },
          ],
        };
        const opponents = opponentsOf(ctx, controller.id);
        if (opponents.length === 0) break;
        const selectedOpponent = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose the opponent`,
          options: opponents.map((p) =>
            playerOption(p.id, p.id, {
              type: 'choosePlayer',
              description: p.id,
              payload: p.id,
              verb: 'Choose',
            }),
          ),
        };
        const opponent = optionAt(opponents, selectedOpponent, 'resolve.vindictiveLichModes');
        if (mode.index === 0) {
          const creatures = ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === opponent.id &&
              computeCharacteristics(ctx, perm).types.includes('Creature'),
          );
          const chosen = yield* chooseCard(ctx, {
            player: opponent.id,
            prompt: `${source.name}: choose a creature to sacrifice`,
            cards: creatures,
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (chosen !== null)
            yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
        } else if (mode.index === 1) {
          yield* discardCards(ctx, opponent, 2);
        } else {
          loseLife(ctx, opponent, 5);
        }
        break;
      }
      case 'returnExiledAttachedCard': {
        // Only cards this very permanent's Hideaway exiled (CR 607.2a). A copied Hideaway
        // trigger exiles a second linked card, and "the exiled card" means each of them.
        const cards = ctx.state.exile.filter(
          (candidate) =>
            candidate.attachedToCardId === source.cardId &&
            (candidate.attachedToObjectId === undefined ||
              source.id === undefined ||
              candidate.attachedToObjectId === source.id),
        );
        for (const card of cards) {
          delete card.attachedToCardId;
          delete card.attachedToObjectId;
        }
        if (cards.length > 0) yield* moveObjects(ctx, cards, { zone: 'hand' });
        break;
      }
      case 'sacrificeOneCreatureEachPlayer': {
        // CR 101.4: choices in APNAP order, then one simultaneous sacrifice.
        const selected: EnginePermanent[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          const creatures = ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === player.id &&
              computeCharacteristics(ctx, perm).types.includes('Creature'),
          );
          const chosen = yield* chooseCard(ctx, {
            player: player.id,
            prompt: `${source.name}: choose a creature to sacrifice`,
            cards: creatures,
            type: 'sacrifice',
            verb: 'Sacrifice',
          });
          if (chosen !== null) selected.push(chosen);
        }
        yield* movePermanentsToGraveyard(ctx, selected, 'sacrifice');
        break;
      }
      case 'sacrificeOtherForMana': {
        const candidates = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === controller.id &&
            perm.cardId !== source.cardId &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: sacrifice another creature`,
          cards: candidates,
          type: 'sacrifice',
          verb: 'Sacrifice',
        });
        if (chosen !== null) {
          const value = spellManaValue(
            getDefByOracleId(ctx, chosen.oracleId, chosen.name),
            undefined,
          );
          yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
          for (let i = 0; i < value; i++) controller.manaEntries.push({ symbol: 'B' });
          controller.manaPool.B = (controller.manaPool.B ?? 0) + value;
        }
        break;
      }
      case 'livingDeath': {
        // Each step is one simultaneous event (CR 101.4): every player's graveyard creature cards
        // are exiled together, every creature is sacrificed together, and every exiled card comes
        // back together, each under the player who exiled it (its owner).
        const swapped = effect.type ?? 'Creature';
        const graveyardCreatures = ctx.state.players.flatMap((player) =>
          player.graveyard.filter((card) =>
            getDefByOracleId(ctx, card.oracleId, card.name).types.includes(swapped),
          ),
        );
        const exiled = (yield* moveObjects(ctx, graveyardCreatures, { zone: 'exile' })).filter(
          (card): card is EngineCardObject => card !== null && card.zone === 'exile',
        );
        yield* movePermanentsToGraveyard(
          ctx,
          ctx.state.battlefield.filter((perm) =>
            computeCharacteristics(ctx, perm).types.includes(swapped),
          ),
          'sacrifice',
        );
        // Only the exact cards exiled this way, if they are still in exile (CR 400.7).
        const stillExiled = exiled.filter((card) => ctx.state.exile.includes(card));
        yield* moveObjects(ctx, stillExiled, { zone: 'battlefield' });
        break;
      }
      case 'exileGraveyardCreateTokens': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        const cards = [...target.graveyard];
        const count = cards.filter((card) => {
          const types = offBattlefieldTypes(
            ctx,
            getDefByOracleId(ctx, card.oracleId, card.name).types,
            card.ownerId,
          );
          return types.includes('Artifact') || types.includes('Land');
        }).length;
        yield* moveObjects(ctx, cards, { zone: 'exile' });
        yield* createTokensThatMayDevour(ctx, effect.spec, count, controller.id);
        break;
      }
      case 'millAndCreateTokensForCreatures': {
        let creatureCount = 0;
        for (const top of millBatch(ctx, controller, 3)) {
          if (getDefByOracleId(ctx, top.oracleId, top.name).types.includes('Creature'))
            creatureCount++;
          yield* moveObject(ctx, top, { zone: 'graveyard' });
        }
        yield* createTokensThatMayDevour(ctx, effect.spec, creatureCount, controller.id);
        break;
      }
      case 'returnArtifactCreaturesUpToManaValue': {
        // "Return any number of artifact creature cards with total mana value N or less": choose
        // the whole set first (a mana value 0 card still fits when nothing is left of the budget),
        // then return it as one simultaneous move, so each sees the others enter (CR 603.6a).
        let remaining = effect.maxManaValue;
        const chosen: EngineCardObject[] = [];
        for (;;) {
          const choices = controller.graveyard.filter((card) => {
            if (chosen.includes(card)) return false;
            const def = getDefByOracleId(ctx, card.oracleId, card.name);
            const types = offBattlefieldTypes(ctx, def.types, card.ownerId);
            return (
              types.includes('Artifact') &&
              types.includes('Creature') &&
              spellManaValue(def, undefined) <= remaining
            );
          });
          if (choices.length === 0) break;
          const pick = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: return an artifact creature (up to ${remaining} mana value)`,
            cards: choices,
            type: 'returnToBattlefield',
            verb: 'Return',
            decline: { type: 'decline', description: 'Return no more cards', verb: 'Done' },
          });
          if (pick === null) break;
          chosen.push(pick);
          remaining -= spellManaValue(getDefByOracleId(ctx, pick.oracleId, pick.name), undefined);
        }
        yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: controller.id });
        break;
      }
      case 'halfLifeDrainTargetOpponent': {
        const opponents = opponentsOf(ctx, controller.id);
        if (opponents.length === 0) break;
        const selected = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose an opponent`,
          options: opponents.map((p) =>
            playerOption(p.id, p.id, {
              type: 'choosePlayer',
              description: p.id,
              payload: p.id,
              verb: 'Choose',
            }),
          ),
        };
        const opponent = optionAt(opponents, selected, 'resolve.halfLifeDrainTargetOpponent');
        const lost = Math.ceil(Math.max(0, opponent.life) / 2);
        loseLife(ctx, opponent, lost);
        yield* gainLife(ctx, controller, lost);
        break;
      }
      case 'tombBladeHit': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        const creatures = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === target.id &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        const chosen = yield* chooseCard(ctx, {
          player: target.id,
          prompt: `${source.name}: sacrifice a creature or lose ${creatures.length} life`,
          cards: creatures,
          type: 'sacrifice',
          verb: 'Sacrifice',
          decline: {
            type: 'decline',
            description: `Lose ${creatures.length} life`,
            verb: 'Decline',
          },
        });
        if (chosen === null) loseLife(ctx, target, creatures.length);
        else yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
        break;
      }
      case 'emptyLibraryCreatureOrLose':
        if (controller.library.length > 0) break;
        {
          const creatures = controller.graveyard.filter((card) =>
            getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Creature'),
          );
          const chosen = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: return a creature from your graveyard`,
            cards: creatures,
            type: 'returnToBattlefield',
            verb: 'Return',
            decline: { type: 'loseGame', description: 'No creature — lose the game', verb: 'Lose' },
          });
          if (chosen === null) {
            if (!playerCantLose(ctx, controller.id) && !(yield* replaceGameLoss(ctx, controller)))
              controller.hasLost = true;
          } else
            yield* moveObject(ctx, chosen, { zone: 'battlefield', controllerId: controller.id });
        }
        break;
      case 'grantUnearthToArtifactCreaturesInGraveyard': {
        for (const card of controller.graveyard) {
          const def = ctx.defs.get(card.oracleId);
          const types = def === undefined ? [] : offBattlefieldTypes(ctx, def.types, card.ownerId);
          if (!types.includes('Artifact') || !types.includes('Creature')) continue;
          ctx.state.temporaryGraveyardAbilities[card.cardId] = [
            {
              costs: [{ kind: 'mana', cost: effect.cost }],
              // Unearth is always "activate only as a sorcery" (CR 702.84a), granted or printed.
              timing: 'sorcery',
              zone: 'graveyard',
              ability: {
                kind: 'activated',
                targets: [],
                effects: [{ op: 'unearth' }],
                description: `Unearth ${describeManaCost(effect.cost)}`,
              },
            },
          ];
        }
        break;
      }
      case 'unearth': {
        const card = controller.graveyard.find((candidate) => candidate.cardId === source.cardId);
        if (card === undefined) break;
        yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: controller.id });
        const permanent = ctx.state.battlefield.find(
          (candidate) => candidate.cardId === source.cardId,
        );
        if (permanent === undefined) break;
        permanent.unearthed = true;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${permanent.name} gains haste until end of turn`,
          targetCardIds: [permanent.cardId],
          kind: 'grantKeyword',
          keyword: 'haste',
          timestamp: ctx.state.nextTimestamp++,
        });
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: controller.id,
          targetId: source.cardId,
          targetObjectId: permanent.id,
          when: 'endStep',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'exile', target: 'triggerObject' }],
            description: 'Exile this permanent',
          },
          expiry: 'endStep',
        });
        break;
      }
      case 'ninjutsu': {
        // CR 702.49a: put the revealed card onto the battlefield from your hand, tapped and
        // attacking. If that card is no longer the same object in your hand, nothing happens.
        const entry = source.ninjutsu;
        if (entry === undefined) throw new Error('engine bug: ninjutsu resolved without its cost');
        const card = controller.hand.find((candidate) => candidate.id === entry.cardObjectId);
        if (card === undefined) break;
        const entered = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: controller.id,
          entersTapped: true,
        });
        if (entered === null || entered.zone !== 'battlefield') break;
        const permanent = entered as EnginePermanent;
        attackWhatTheReturnedCreatureAttacked(ctx, permanent, entry);
        break;
      }
      case 'exileSource': {
        const permanent = sourcePermanent();
        if (permanent !== undefined) yield* moveObject(ctx, permanent, { zone: 'exile' });
        break;
      }
      case 'exileResolvingSpell': {
        // The resolving entry has already been popped from the stack. Its final destination
        // is applied once by finishSpellCard, after all instructions finish (CR 608.2).
        if (source.resolvingStackObject !== undefined)
          source.resolvingStackObject.exileOnResolution = true;
        break;
      }
      case 'millTargetPlayer':
      case 'millHalfLibraryTargetPlayer': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        const count =
          effect.op === 'millTargetPlayer'
            ? amountOf(effect.count)
            : effect.round === 'up'
              ? Math.ceil(target.library.length / 2)
              : Math.floor(target.library.length / 2);
        const buried: EngineCardObject[] = [];
        for (;;) {
          const milled = millBatch(ctx, target, count);
          for (const top of milled) {
            const moved = yield* moveObject(ctx, top, { zone: 'graveyard' });
            if (moved?.zone === 'graveyard') buried.push(moved as EngineCardObject);
            emit(
              ctx,
              'mill',
              { player: target.id, cardId: top.cardId, name: top.name },
              controller.id,
            );
          }
          // Each card's colors as it was milled; the process ends once a pair shares none.
          const colors = milled.flatMap((card) => {
            const definition = getDefByOracleId(ctx, card.oracleId, card.name);
            return effect.op === 'millTargetPlayer' &&
              effect.sharedColorNonland === true &&
              definition.types.includes('Land')
              ? []
              : definition.colors;
          });
          if (
            effect.op !== 'millTargetPlayer' ||
            effect.repeatIfShareColor !== true ||
            new Set(colors).size === colors.length
          )
            break;
        }
        if (effect.op === 'millTargetPlayer' && effect.milledX !== undefined)
          yield* runWith(effect.milledX.then, { x: milledMatching(buried, effect.milledX.filter) });
        break;
      }
      case 'millAndChooseArtifact': {
        const milled: (EngineCardObject | EnginePermanent)[] = [];
        for (const top of millBatch(ctx, controller, 3)) {
          const moved = yield* moveObject(ctx, top, { zone: 'graveyard' });
          // CR 701.17c: follow the milled card into its public replacement destination.
          // Retain the new object, never another incarnation of the same physical card.
          if (moved !== null && moved.zone !== 'library' && moved.zone !== 'hand')
            milled.push(moved);
          emit(
            ctx,
            'mill',
            { player: controller.id, cardId: top.cardId, name: top.name },
            controller.id,
          );
        }
        const choices = milled.filter((card) => {
          const def = getDefByOracleId(ctx, card.oracleId, card.name);
          const types = offBattlefieldTypes(ctx, def.types, card.ownerId);
          return (
            findObjectById(ctx, card.id) === card &&
            ((types.includes('Artifact') && types.includes('Creature')) ||
              def.subtypes.includes('Vehicle'))
          );
        });
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may return an artifact creature or Vehicle milled this way`,
          cards: choices,
          type: 'returnToHand',
          verb: 'Return',
          decline: { type: 'decline', description: 'Take none', verb: 'Skip' },
        });
        if (chosen !== null) yield* moveObject(ctx, chosen, { zone: 'hand' });
        break;
      }
      case 'millThenReturnMilledCard': {
        const count = typeof effect.count === 'number' ? effect.count : amountOf(effect.count);
        const { mayPay } = effect;
        const pay = function* (): GameGen<boolean> {
          if (mayPay === undefined) return true;
          if (
            controller.life < mayPay.life ||
            playerLifeLocked(ctx, controller.id) ||
            !canPay(
              mayPay.cost,
              controller.manaEntries,
              manaSourcesFor(ctx, controller.id),
              allowanceFor(ctx, controller.id, { kind: 'other' }),
              lifeBudget(ctx, controller),
            )
          )
            return false;
          const price = `${describeManaCost(mayPay.cost)} and ${mayPay.life} life`;
          if (!(yield* playerAccepts(controller.id, `pay ${price}?`, `Pay ${price}`, 'Decline')))
            return false;
          yield* payManaCost(ctx, controller, mayPay.cost);
          payLife(ctx, controller, mayPay.life);
          return true;
        };
        const after = yield* millThenTake(ctx, source, controller, effect, count, pay);
        if (after.length > 0) yield* runWith(after);
        break;
      }
      case 'millThen': {
        const after = yield* millThen(ctx, source, controller, effect, amountOf(effect.count));
        if (after.length > 0) yield* runWith(after);
        break;
      }
      case 'exileTopThenUse': {
        const id = effect.library === undefined ? controller.id : ref(effect.library);
        const owner = ctx.state.players.find((player) => player.id === id);
        if (owner === undefined || owner.hasLost) break;
        yield* exileTopThenUse(
          ctx,
          source,
          controller,
          owner,
          effect,
          amountOf(effect.count),
          effect.maxManaValue === undefined ? Infinity : amountOf(effect.maxManaValue),
        );
        break;
      }
      case 'searchOpponentLibraryToBattlefield': {
        const id = ref(effect.target);
        const owner = ctx.state.players.find((player) => player.id === id);
        if (owner === undefined || owner.hasLost) break;
        yield* searchOpponentLibrary(ctx, source, controller, owner, effect.filter);
        break;
      }
      case 'drawHalfLibrary': {
        const id = ref(effect.target);
        const player = ctx.state.players.find((candidate) => candidate.id === id);
        if (player === undefined || player.hasLost) break;
        yield* drawCards(ctx, player, Math.ceil(player.library.length / 2));
        break;
      }
      case 'exileDiedTriggerObjectThen': {
        // The card the dying creature became in a graveyard (CR 400.7e), if it is still there.
        const remembered = extraScope?.triggerObjectId ?? extraScope?.eventObjectId;
        const card =
          remembered === undefined
            ? undefined
            : ctx.state.players
                .flatMap((player) => player.graveyard)
                .find((candidate) => candidate.leftBattlefieldObjectId === remembered);
        if (card === undefined) break;
        const moved = yield* moveObject(ctx, card, { zone: 'exile' });
        if (moved?.zone === 'exile') yield* runWith(effect.then);
        break;
      }
      case 'discover': {
        const maximum = amountOf(effect.count);
        const found = yield* discover(ctx, source, controller.id, maximum);
        if (effect.treasuresForDifference === true && found !== undefined && found < maximum)
          yield* runWith([
            {
              op: 'createToken',
              spec: TREASURE,
              tapped: true,
              count: { kind: 'const', n: maximum - found },
            },
          ]);
        break;
      }
      case 'revealUntilAura':
        yield* revealUntilAura(ctx, source, controller.id);
        break;
      case 'exileEachUntilNonlandCast':
        yield* exileEachUntilNonlandAndCast(
          ctx,
          source,
          controller.id,
          effect.opponentsOnly === true,
        );
        break;
      case 'revealCreatureOrBottom':
        yield* revealCreatureOrBottom(ctx, source, controller.id);
        break;
      case 'incubate': {
        const creator = effect.player === undefined ? controller.id : ref(effect.player);
        if (creator === null) break;
        yield* incubate(ctx, creator as unknown as PlayerId, Math.max(0, amountOf(effect.count)));
        break;
      }
      case 'explore': {
        const times = effect.times === undefined ? 1 : amountOf(effect.times);
        for (let explored = 0; explored < times; explored++) {
          const currentId = ref(effect.target);
          const permanent = currentId === null ? undefined : findPermanent(ctx, currentId);
          // A permanent that left the battlefield still explores, as it last existed (CR 701.44c).
          // Read the last-known facts of the object the reference names: an activated ability (a
          // Map token's) has no event object, and a trigger's event object is not its target.
          const last =
            permanent !== undefined
              ? undefined
              : typeof effect.target === 'number'
                ? targetObjectFacts(ctx, scope, effect.target)
                : effect.target === 'triggerObject'
                  ? eventObjectFacts(ctx, scope)
                  : effect.target === 'source'
                    ? sourceObjectFacts(ctx, scope)
                    : undefined;
          // A target that was illegal as the ability began to resolve is not affected
          // (CR 608.2b): `scope.targets` holds no id for it, so it has no last-known facts either
          // and does not explore. A legal one that left during this resolution still does.
          if (permanent === undefined && last === undefined && typeof effect.target === 'number')
            break;
          const playerId = permanent?.controllerId ?? last?.candidate.controllerId ?? controller.id;
          const player = playerById(ctx, playerId);
          const top = player.library[0];
          if (top !== undefined)
            emit(
              ctx,
              'revealCard',
              { player: player.id, cardId: top.cardId, name: top.name, revealed: true },
              player.id,
            );
          if (
            top !== undefined &&
            getDefByOracleId(ctx, top.oracleId, top.name).types.includes('Land')
          ) {
            yield* moveObject(ctx, top, { zone: 'hand' });
          } else {
            if (permanent !== undefined)
              yield* addCounterPlacements(ctx, source, [
                { perm: permanent, counter: '+1/+1', count: 1, placingPlayerId: player.id },
              ]);
            if (top !== undefined) {
              const choice = yield {
                decisionType: 'general',
                player: player.id,
                prompt: `${source.name}: put the revealed card into your graveyard?`,
                options: [
                  plainOption({
                    type: 'exploreGraveyard',
                    description: `Put ${top.name} into your graveyard`,
                    verb: 'Put into graveyard',
                  }),
                  plainOption({
                    type: 'keepTop',
                    description: `Keep ${top.name} on top`,
                    verb: 'Keep on top',
                    role: 'decline',
                  }),
                ],
              };
              if (choice.index === 0) yield* moveObject(ctx, top, { zone: 'graveyard' });
            }
          }
          emit(
            ctx,
            'explore',
            { player: player.id, permanent: permanent?.name ?? last?.name ?? source.name },
            player.id,
          );
          const explorer = permanent ?? (last === undefined ? undefined : departedPermanent(last));
          if (explorer !== undefined) queueTriggersForObject(ctx, 'explores', explorer);
        }
        break;
      }
      case 'exileLibraryTop': {
        if (effect.all === true) {
          yield* moveObjects(ctx, [...controller.library], { zone: 'exile' });
          break;
        }
        if (effect.player === 'each') {
          if (effect.grantCastUntilEot === true)
            throw new Error('exileLibraryTop for each player grants no cast permission');
          const exiled: EngineCardObject[] = [];
          for (const player of playersInApnapOrder(ctx)) {
            const top = player.hasLost ? undefined : player.library[0];
            if (top === undefined) continue;
            const moved = yield* moveObject(ctx, top, { zone: 'exile' });
            if (moved?.zone === 'exile') exiled.push(moved);
          }
          // Each spell is cast, onto the stack, before the next is chosen (CR 608.2g); a land
          // among them can't be cast and stays in exile.
          while (effect.castFree === true) {
            const eligible = exiled.filter(
              (card) =>
                ctx.state.exile.includes(card) && freeCardIsCastable(ctx, card, controller.id),
            );
            if (eligible.length === 0) break;
            const outcome = yield {
              decisionType: 'general',
              player: controller.id,
              prompt: `${source.name}: cast any number of the exiled spells without paying their mana costs. Choose one or Done.`,
              options: [
                ...eligible.map((card) =>
                  cardOption(ctx, card, {
                    type: 'castFree',
                    description: `Cast ${card.name} without paying its mana cost`,
                    verb: 'Cast for free',
                  }),
                ),
                plainOption({ type: 'decline', description: 'Cast no more spells', verb: 'Done' }),
              ],
            };
            const chosen = eligible[outcome.index];
            if (chosen === undefined) break;
            yield* resolveFreeCard(ctx, chosen, controller.id);
          }
          break;
        }
        const player = effect.player === 'eventPlayer' ? drawRecipient('eventPlayer') : controller;
        const top = player.library[0];
        if (top === undefined) break;
        const moved = yield* moveObject(ctx, top, { zone: 'exile' });
        if (effect.grantCastUntilEot === true && moved?.zone === 'exile') {
          moved.playableUntilEotBy = controller.id;
          moved.castOnlyUntilEot = true;
          if (effect.spendAsAnyColor === true) moved.spendAsAnyColorUntilEot = true;
        }
        if (
          effect.castFree === true &&
          moved !== null &&
          moved.zone === 'exile' &&
          freeCardIsCastable(ctx, moved, controller.id)
        ) {
          const choice = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `${source.name}: cast ${moved.name} without paying its mana cost?`,
            options: [
              plainOption({
                type: 'castFree',
                description: `Cast ${moved.name} for free`,
                verb: 'Cast',
              }),
              plainOption({
                type: 'decline',
                description: 'Leave the card in exile',
                verb: 'Decline',
                role: 'decline',
              }),
            ],
          };
          if (choice.index === 0) yield* resolveFreeCard(ctx, moved, controller.id);
        }
        break;
      }
      case 'partitionLibrary': {
        const looked = controller.library.slice(0, effect.count);
        if (effect.mode === 'handBottomExile') {
          const hand = yield* chooseCard(ctx, {
            player: controller.id,
            cards: looked,
            type: 'iterationHand',
            verb: 'Put into hand',
            prompt: `${source.name}: choose a card to put into your hand.`,
          });
          if (hand !== null) yield* moveObject(ctx, hand, { zone: 'hand' });
          const remaining = looked.filter(
            (card) => card !== hand && controller.library.includes(card),
          );
          const bottom = yield* chooseCard(ctx, {
            player: controller.id,
            cards: remaining,
            type: 'iterationBottom',
            verb: 'Put on bottom',
            prompt: `${source.name}: choose a card to put on the bottom.`,
          });
          if (bottom !== null) {
            controller.library.splice(controller.library.indexOf(bottom), 1);
            controller.library.push(bottom);
          }
          const exile = remaining.find((card) => card !== bottom);
          if (exile !== undefined) {
            const moved = yield* moveObject(ctx, exile, { zone: 'exile' });
            if (moved?.zone === 'exile')
              (moved as EngineCardObject).playableUntilEotBy = controller.id;
          }
        } else {
          const chosen: EngineCardObject[] = [];
          const candidates = looked.filter((card) =>
            isPermanentCard(getDefByOracleId(ctx, card.oracleId, card.name)),
          );
          for (;;) {
            const card = yield* chooseCard(ctx, {
              player: controller.id,
              cards: candidates.filter((card) => !chosen.includes(card)),
              type: 'choosePermanent',
              verb: 'Choose',
              prompt: `${source.name}: choose any number of permanents to put onto the battlefield.`,
              decline: { type: 'done', description: 'Finish choosing permanents', verb: 'Done' },
            });
            if (card === null) break;
            chosen.push(card);
          }
          yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: controller.id });
          for (const card of looked)
            if (controller.library.includes(card)) yield* moveObject(ctx, card, { zone: 'hand' });
        }
        break;
      }
      case 'recruit': {
        yield* drawCards(ctx, controller, 1);
        const card = yield* chooseCard(ctx, {
          player: controller.id,
          cards: controller.hand,
          type: 'discard',
          verb: 'Discard',
          prompt: `${source.name}: discard a card.`,
        });
        if (card !== null) {
          const nonland = !getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Land');
          const discarded = yield* discardCard(ctx, card, controller.id);
          if (discarded && nonland)
            yield* createTokensThatMayDevour(ctx, HUMAN_SOLDIER_1_1_WHITE, 1, controller.id);
        }
        break;
      }
      case 'drawRevealTopLoseManaValue': {
        const top = controller.library[0];
        if (top === undefined) break;
        const manaValue = spellManaValue(getDefByOracleId(ctx, top.oracleId, top.name), undefined);
        emit(
          ctx,
          'revealCard',
          { player: controller.id, cardId: top.cardId, name: top.name, revealed: true },
          controller.id,
        );
        yield* moveObject(ctx, top, { zone: 'hand' });
        loseLife(ctx, controller, manaValue);
        break;
      }
      case 'mutualRevealTopLoseManaValue': {
        const otherId = ref(effect.target);
        const other = ctx.state.players.find((player) => player.id === otherId && !player.hasLost);
        if (other === undefined) break;
        const players = [controller, other];
        const tops = players.map((player) => player.library[0]);
        const values = tops.map((card) =>
          card === undefined
            ? 0
            : spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined),
        );
        for (const [index, top] of tops.entries()) {
          if (top !== undefined)
            emit(
              ctx,
              'revealCard',
              {
                player: players[index]!.id,
                cardId: top.cardId,
                name: top.name,
                revealed: true,
              },
              players[index]!.id,
            );
        }
        loseLife(ctx, controller, values[1]!);
        loseLife(ctx, other, values[0]!);
        for (const top of tops)
          if (top !== undefined) yield* moveObject(ctx, top, { zone: 'hand' });
        break;
      }
      case 'goadEachOpponent':
        for (const perm of ctx.state.battlefield) {
          if (
            perm.controllerId !== controller.id &&
            computeCharacteristics(ctx, perm).types.includes('Creature')
          ) {
            addGoadRequirement(ctx, perm, controller.id);
          }
        }
        break;
      case 'goadEach': {
        const only = effect.controlledBy === undefined ? undefined : ref(effect.controlledBy);
        // The targeted player became illegal: no creature is goaded (CR 608.2b).
        if (only === null) break;
        for (const perm of affectedBy(ctx, source, effect.selector, scope.eventPlayerId)) {
          if (only !== undefined && perm.controllerId !== only) continue;
          if (computeCharacteristics(ctx, perm).types.includes('Creature'))
            addGoadRequirement(ctx, perm, controller.id);
        }
        break;
      }
      case 'createTreasureForDeaths':
        yield* createTokensThatMayDevour(
          ctx,
          TREASURE,
          ctx.state.creaturesDiedThisTurn,
          controller.id,
        );
        break;
      case 'preventCombatDamageAll':
        if (effect.exceptSource === true)
          (ctx.state.combatDamagePrevention.exceptSources ??= []).push(
            source.id ?? (source.cardId as unknown as ObjectId),
          );
        else ctx.state.combatDamagePrevention.all = true;
        break;
      case 'createDamageShield': {
        let shieldedId: ObjectId | undefined;
        let shieldedPlayer: PlayerId | undefined;
        if (effect.target !== undefined) {
          // A shield on one permanent, by object: nothing to shield once it is gone.
          const shielded = ref(effect.target);
          if (shielded === null) break;
          // "Any target" may be a player.
          shieldedPlayer = ctx.state.players.find((player) => player.id === shielded)?.id;
          if (shieldedPlayer === undefined) shieldedId = shielded;
        }
        const next = effect.next === undefined ? undefined : amountOf(effect.next);
        if (next !== undefined && next <= 0) break;
        const exceptSource = effect.exceptSource === undefined ? null : ref(effect.exceptSource);
        let sourceObjectId: ObjectId | undefined;
        if (effect.chosenSource === true) {
          const chosen = yield* chooseDamageSource(ctx, controller.id, source, effect.sourceColors);
          if (chosen === null) break;
          sourceObjectId = chosen;
        }
        // The shield keeps the effect's source as last known information, without the stack
        // object or targets that exist only while this resolution runs.
        const {
          resolvingStackObject: _stackObject,
          resolutionTargets: _targets,
          ...effectSource
        } = source;
        ctx.state.damageShields.push({
          id: `shield-${ctx.state.nextObjectNum++}`,
          effectSource,
          ...(shieldedId !== undefined
            ? {
                object: {
                  id: shieldedId,
                  dealtTo: effect.dealtTo === true,
                  dealtBy: effect.dealtBy === true,
                },
              }
            : shieldedPlayer !== undefined
              ? { playerId: shieldedPlayer }
              : effect.player === 'you' ||
                  (effect.recipients === undefined && effect.anyRecipient !== true)
                ? { playerId: controller.id }
                : {}),
          ...(effect.recipients !== undefined ? { recipientFilter: effect.recipients } : {}),
          ...(effect.anyRecipient === true ? { anyRecipient: true as const } : {}),
          ...(effect.sourceFilter !== undefined ? { sourceFilter: effect.sourceFilter } : {}),
          ...(exceptSource === null ? {} : { exceptSourceObjectId: exceptSource }),
          controllerId: controller.id,
          ...(effect.combatOnly === true ? { combatOnly: true as const } : {}),
          ...(sourceObjectId !== undefined ? { sourceObjectId } : {}),
          ...(effect.oneShot === true ? { oneShot: true as const } : {}),
          ...(next === undefined ? {} : { remaining: next }),
          ...(effect.half === true ? { half: true as const } : {}),
          ...(effect.sourceColors === undefined ? {} : { sourceColors: effect.sourceColors }),
          ...(effect.reflect !== undefined ? { reflect: effect.reflect } : {}),
          ...(effect.gainsLife === true ? { gainsLife: true as const } : {}),
          ...(effect.thenTrigger === undefined
            ? {}
            : {
                thenTrigger: {
                  ability: effect.thenTrigger,
                  onlyFromCreatures: effect.onlyFromCreatures === true,
                },
              }),
          ...(effect.andPlaneswalkersYouControl === true
            ? { andPlaneswalkersTheyControl: true as const }
            : {}),
          ...(effect.sources === 'youDontControl' ? { sourceNotControlledBy: controller.id } : {}),
        });
        break;
      }
      case 'replicateCopies': {
        const copies = {
          ...effect,
          count: typeof effect.count === 'number' ? effect.count : amountOf(effect.count),
        };
        for (const copierId of effect.copiers ?? [controller.id])
          if (!playerById(ctx, copierId).hasLost) {
            const copied = yield* replicateCopies(ctx, copierId, copies, source, createdSoFar());
            if (!copied || effect.opponentCopiesToo !== true) continue;
            const opponent = yield* chooseOpponentForSharedEffect(
              ctx,
              source,
              copierId,
              'to copy it too',
            );
            if (opponent !== null) {
              const { optional: _decided, ...copy } = copies;
              yield* replicateCopies(ctx, opponent, copy, source, createdSoFar());
            }
          }
        break;
      }
      case 'copyCastSpell':
        throw new Error(`engine bug: ${source.name} copies a cast spell outside a cast trigger`);
      case 'copyActivatedAbility':
        // The mana paid for a mana ability, which can't be copied (Sunken Palace).
        if (source.cardId.startsWith('mana:')) break;
        throw new Error(
          `engine bug: ${source.name} copies an activated ability outside an activation trigger`,
        );
      case 'copyStackAbility': {
        const lifeCost = effect.lifeCost;
        if (lifeCost !== undefined) {
          // "You may pay that much life again. If you do, copy that ability." (CR 119.4)
          const canPay = controller.life >= lifeCost && !playerLifeLocked(ctx, controller.id);
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `${source.name}: pay ${lifeCost} life to copy ${effect.stackAbility.description}?`,
            options: [
              plainOption({ type: 'decline', description: 'Decline', verb: 'Decline' }),
              ...(canPay
                ? [
                    plainOption({
                      type: 'payLife',
                      description: `Pay ${lifeCost} life`,
                      verb: 'Pay',
                    }),
                  ]
                : []),
            ],
          };
          if (outcome.index !== 1 || !canPay) break;
          payLife(ctx, controller, lifeCost);
        }
        for (let i = 0; i < (effect.copies ?? 1); i++)
          yield* copyAbilityOnStack(ctx, effect.stackAbility, controller.id, source.name);
        break;
      }
      case 'copyTargetAbility': {
        const targetId = ref(effect.target);
        const original = ctx.state.stack.find(
          (entry) => entry.id === targetId && entry.kind !== 'spell' && entry.ability !== null,
        );
        if (original === undefined) break;
        const snapshot = stackAbilitySnapshot(original);
        const copies = typeof effect.count === 'number' ? effect.count : amountOf(effect.count);
        for (let i = 0; i < copies; i++)
          yield* copyAbilityOnStack(ctx, snapshot, controller.id, source.name);
        break;
      }
      case 'nextCastThisTurn':
        watchNextCast(ctx, source, controller.id, effect, amountOf);
        break;
      case 'copyTargetSpell': {
        const targetId = ref(effect.target);
        const original = ctx.state.stack.find(
          (entry) => entry.id === targetId && entry.kind === 'spell',
        );
        if (original === undefined) break;
        yield* copySpellOnStack(
          ctx,
          original,
          controller.id,
          source.name,
          effect.newTargets === true,
          effect,
        );
        break;
      }
      case 'damageController':
        // Its source's lifelink and infect apply to its own controller too (CR 702.15b, 702.90b).
        yield* dealDamageToObject(ctx, source, controller.id, amountOf(effect.amount));
        break;
      case 'damageEach': {
        // The affected set is fixed here (CR 611.2c) and the damage is dealt simultaneously,
        // so a creature that dies to it still received its share. An explicit source ("that
        // creature deals damage", Arcbond) keeps dealing it with last known information after it
        // has left the battlefield (CR 608.2h).
        const damageSource = effect.source === undefined ? source : damageSourceOf(effect.source);
        if (damageSource === undefined) break;
        const controlledBy =
          effect.controlledBy === undefined ? undefined : ref(effect.controlledBy);
        if (controlledBy === null) break;
        const affected = affectedBy(ctx, source, effect.selector).filter(
          (permanent) =>
            (effect.exceptSource !== true || permanent.cardId !== damageSource.cardId) &&
            (effect.exceptTarget === undefined || permanent.id !== ref(effect.exceptTarget)) &&
            (controlledBy === undefined || permanent.controllerId === controlledBy),
        );
        const amount = amountOf(effect.amount);
        for (const perm of affected) {
          yield* dealDamageToObject(ctx, damageSource, perm.id, amount);
        }
        // The amount is read once for every recipient of the one instruction, so damage that
        // changes the source's power midway (lifelink on Divinity of Pride) can't change it.
        if (effect.andEachOpponent === true)
          for (const opp of opponentsOf(ctx, controller.id))
            yield* dealDamageToObject(ctx, damageSource, opp.id, amount);
        emit(ctx, 'damageEach', {
          source: damageSource.name,
          targets: affected.map((p) => p.name),
          amount,
        });
        break;
      }
      case 'damageEachOtherOpponent': {
        const amount = amountOf(effect.amount);
        for (const opponent of opponentsOf(ctx, controller.id)) {
          if (opponent.id === scope.eventPlayerId) continue;
          yield* dealDamageToObject(ctx, source, opponent.id, amount);
        }
        break;
      }
      case 'damageEachPlayerHalfLife':
        yield* dealDamageToPlayersTogether(
          ctx,
          source,
          ctx.state.players
            .filter((player) => !player.hasLost)
            .map((player) => ({ player, amount: Math.max(0, Math.floor(player.life / 2)) })),
        );
        break;
      case 'damageEachPlayer': {
        // Earthquake's second half. Split from `damageEach` rather than folded in, because a
        // `Selector` describes permanents and players are not permanents.
        const amountFor = (player: EnginePlayerState): number =>
          effect.perPlayer === true
            ? evaluateValueIn(ctx, effect.amount, { ...scope, controllerId: player.id })
            : amountOf(effect.amount);
        // With an explicit source ("it deals that much damage to each player", Arcbond) the
        // damage is that object's, so its lifelink and protection-relevant colors apply.
        const damageSource =
          effect.source === undefined ? undefined : damageSourceOf(effect.source);
        if (effect.source !== undefined && damageSource === undefined) break;
        const players = ctx.state.players.filter((p) => !p.hasLost);
        if (damageSource !== undefined) {
          for (const player of players)
            yield* dealDamageToObject(ctx, damageSource, player.id, amountFor(player));
          break;
        }
        // Otherwise the ability's own source deals it, with its lifelink and infect, last-known
        // if it has left (CR 702.15b, 702.90b, 113.7a). It is dealt to every player at once, so
        // lifelink is one life-gain event, not one per player (CR 120.3f, 119.9).
        yield* dealDamageToPlayersTogether(
          ctx,
          source,
          players.map((player) => ({ player, amount: amountFor(player) })),
        );
        break;
      }
      case 'cascade':
        yield* resolveCascade(ctx, source, scope.spellManaValue ?? 0);
        break;
      case 'reboundCastFromExile':
        yield* resolveReboundCastFromExile(ctx, source, controller.id);
        break;
      case 'suspendRemoveTimeCounter': {
        // CR 702.62a: only while this exiled object is still suspended (the intervening-if,
        // checked again on resolution).
        const card = ctx.state.exile.find((candidate) => candidate.id === scope.triggerObjectId);
        if (card === undefined || (card.timeCounters ?? 0) <= 0) break;
        removeSuspendCounter(ctx, card);
        break;
      }
      case 'suspendPlay':
        yield* resolveSuspendPlay(ctx, scope.triggerObjectId, controller.id);
        break;
      case 'madnessCast':
        yield* resolveMadnessCast(ctx, scope.triggerObjectId, controller.id, effect.cost);
        break;
      case 'fabricate': {
        // CR 702.123a: counters only on the permanent that entered, still on the battlefield;
        // otherwise (or if its controller declines) the Servos.
        const self = sourcePermanent();
        let counters = false;
        if (self !== undefined) {
          const outcome = yield {
            decisionType: 'general' as const,
            player: controller.id,
            prompt: `${source.name}: fabricate ${effect.count}.`,
            presentationSource: presentedSource(ctx, source),
            options: [
              {
                type: 'fabricateCounters',
                description: `Put ${effect.count} +1/+1 counter${effect.count === 1 ? '' : 's'} on ${self.name}`,
              },
              {
                type: 'fabricateServos',
                description: `Create ${effect.count} 1/1 Servo token${effect.count === 1 ? '' : 's'}`,
              },
            ],
          };
          counters =
            optionAt([true, false], outcome, 'resolve.fabricate') &&
            ctx.state.battlefield.includes(self);
        }
        if (counters && self !== undefined)
          yield* addCounters(ctx, source, self, '+1/+1', effect.count);
        else
          createdThisResolution.push(
            ...(yield* createTokensThatMayDevour(ctx, SERVO_1_1, effect.count, controller.id)),
          );
        break;
      }
      case 'endure': {
        const count = amountOf(effect.count);
        if (count <= 0) break;
        // Gone or not, its controller may still create the token; counters then go nowhere.
        const targetId = ref(effect.target);
        const perm = targetId === null ? undefined : findPermanent(ctx, targetId);
        const player = perm === undefined ? controller : playerById(ctx, perm.controllerId);
        const outcome = yield {
          decisionType: 'general' as const,
          player: player.id,
          prompt: `${source.name}: endure ${count}.`,
          presentationSource: presentedSource(ctx, source),
          options: [
            ...(perm === undefined
              ? []
              : [
                  {
                    type: 'endureCounters',
                    description: `Put ${count} +1/+1 counter${count === 1 ? '' : 's'} on ${perm.name}`,
                  },
                ]),
            {
              type: 'endureSpirit',
              description: `Create a ${count}/${count} white Spirit creature token`,
            },
          ],
        };
        if (perm !== undefined && outcome.index === 0)
          yield* addCounters(ctx, source, perm, '+1/+1', count);
        else
          createdThisResolution.push(
            ...(yield* createTokensThatMayDevour(
              ctx,
              creatureToken({
                name: 'Spirit',
                subtypes: ['Spirit'],
                colors: ['W'],
                power: count,
                toughness: count,
              }),
              1,
              player.id,
              false,
            )),
          );
        break;
      }
      case 'vanishingRemoveTimeCounter': {
        // CR 702.63a: "if this permanent has a time counter on it, remove a time counter from it"
        // (the intervening-if is checked again here).
        const self = sourcePermanent();
        if (self === undefined) break;
        const present = counterCount(self.counters, 'time');
        if (present <= 0) break;
        if (present === 1) delete self.counters['time'];
        else setCounterCount(self.counters, 'time', present - 1);
        emit(ctx, 'removeCounter', { target: self.name, counter: 'time', count: 1 });
        queueVanishingSacrifice(ctx, self, present);
        break;
      }
      case 'ripple': {
        const left = yield* resolveRipple(ctx, source, controller.id, effect.cards, effect.name);
        const ordered = yield* orderForLibrary(ctx, source, controller, left, 'bottom');
        // zone-mutation: reorders the library in place: the revealed cards go back to its bottom, and nothing changes zone
        controller.library = controller.library.filter((card) => !left.includes(card));
        controller.library.push(...ordered);
        break;
      }
      case 'miracleCast':
        yield* resolveMiracleCast(ctx, scope.triggerObjectId, controller.id, effect.cost);
        break;
      case 'searchLibrary': {
        const destinations =
          effect.count !== undefined && effect.destinations.length === 1
            ? Array.from(
                { length: amountOf(effect.count) },
                () => effect.destinations[0] as SearchDestination,
              )
            : effect.destinations;
        // A dynamic mana value bound is fixed as the search resolves (CR 608.2h).
        const bounds: Selector[] = [
          ...(effect.maxManaValue === undefined
            ? []
            : [manaValueAtMost(amountOf(effect.maxManaValue))]),
          ...(effect.exactManaValue === undefined
            ? []
            : (() => {
                const n = amountOf(effect.exactManaValue);
                return [manaValueAtLeast(n), manaValueAtMost(n)];
              })()),
          ...(effect.sharesCreatureTypeWithCostObject === true
            ? [
                anyOf(
                  ...(scope.costObject?.candidate.subtypes ?? [])
                    .filter((subtype) => CREATURE_TYPE_BY_LOWER.has(subtype.toLowerCase()))
                    .map(ofSubtype),
                ),
              ]
            : []),
        ];
        const beforeSearch = new Map(controller.library.map((card) => [card.cardId, card]));
        const foundCardIds = yield* searchLibrary(
          ctx,
          source,
          controller,
          bounds.length === 0 ? effect.filter : allOf(effect.filter, ...bounds),
          destinations,
          effect.differentNames === true,
          effect.allowFailToFind === true,
          effect.reveal === true,
          undefined,
          effect.withCounter,
        );
        if (effect.bind !== undefined) effectBindings.set(effect.bind, foundCardIds);
        const { ifFound } = effect;
        if (
          ifFound !== undefined &&
          foundCardIds.some((cardId) => {
            const card = beforeSearch.get(cardId);
            return (
              card !== undefined &&
              selectMatches(cardZoneCandidate(ctx, card, controller.id), ifFound.filter, {
                cardId: source.cardId,
                controllerId: controller.id,
              })
            );
          })
        )
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: ifFound.then },
            targets,
            triggerObjectCardId,
            extraScope,
          );
        break;
      }
      case 'sacrificeThenOpponentsShareTypeOrPunish': {
        const lifeLoss = amountOf(effect.life);
        const own = affectedBy(ctx, source, effect.selector).filter(
          (permanent) => permanent.controllerId === controller.id,
        );
        const sacrificed = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may sacrifice an artifact, creature, enchantment, land, or planeswalker.`,
          cards: own,
          type: 'sacrifice',
          verb: 'Sacrifice',
          decline: { type: 'decline', description: "Don't sacrifice", verb: 'Decline' },
        });
        if (sacrificed === null) {
          noop(ctx, 'sacrificeThenOpponentsShareTypeOrPunish', 'nothingQualifies');
          break;
        }
        // "shares a card type with it": its card types as it last existed (CR 608.2h).
        const types = computeCharacteristics(ctx, sacrificed as EnginePermanent).types.filter(
          (type) => (PERMANENT_CARD_TYPES as readonly string[]).includes(type),
        );
        yield* movePermanentsToGraveyard(ctx, [sacrificed as EnginePermanent], 'sacrifice');
        const answers: { player: EnginePlayerState; permanent: EnginePermanent | null }[] = [];
        for (const opponent of playersInApnapOrder(ctx)) {
          if (opponent.id === controller.id || opponent.hasLost) continue;
          const sharing = ctx.state.battlefield.filter(
            (permanent) =>
              permanent.controllerId === opponent.id &&
              computeCharacteristics(ctx, permanent).types.some((type) => types.includes(type)),
          );
          const chosen = yield* chooseCard(ctx, {
            player: opponent.id,
            prompt: `${source.name}: sacrifice a permanent that shares a card type with ${sacrificed.name}, or lose ${lifeLoss} life while ${controller.id} draws a card?`,
            cards: sharing,
            type: 'sacrifice',
            verb: 'Sacrifice',
            decline: {
              type: 'decline',
              description: `Don't sacrifice (lose ${lifeLoss} life)`,
              verb: 'Decline',
            },
          });
          answers.push({ player: opponent, permanent: chosen as EnginePermanent | null });
        }
        const offered = answers.flatMap(({ permanent }) => (permanent === null ? [] : [permanent]));
        if (offered.length > 0) yield* movePermanentsToGraveyard(ctx, offered, 'sacrifice');
        for (const { player, permanent } of answers) {
          if (permanent !== null) continue;
          loseLife(ctx, player, lifeLoss);
          yield* drawCards(ctx, controller, 1);
        }
        break;
      }
      case 'searchLibraryAndOrGraveyardToBattlefield': {
        const place = effect.to === 'hand' ? 'into your hand' : 'onto the battlefield';
        const zoneChoice = yield {
          decisionType: 'general' as const,
          player: controller.id,
          prompt: `${source.name}: search your library, your graveyard, or both?`,
          options: [
            plainOption({
              type: 'searchZones',
              description: 'Search your library and graveyard',
              verb: 'Search both',
            }),
            plainOption({
              type: 'searchZones',
              description: 'Search your library',
              verb: 'Search library',
            }),
            plainOption({
              type: 'searchZones',
              description: 'Search your graveyard',
              verb: 'Search graveyard',
            }),
          ],
        };
        const searchesLibrary = zoneChoice.index !== 2;
        const searchesGraveyard = zoneChoice.index !== 1;
        const bound =
          effect.maxManaValue === undefined
            ? effect.filter
            : allOf(effect.filter, manaValueAtMost(amountOf(effect.maxManaValue)));
        const selectorSource = { cardId: source.cardId, controllerId: controller.id };
        const matches = [
          ...(searchesLibrary ? searchedLibrary(ctx, controller) : []),
          ...(searchesGraveyard ? controller.graveyard : []),
        ].filter((card) =>
          selectMatches(cardZoneCandidate(ctx, card, controller.id), bound, selectorSource),
        );
        const outcome = yield {
          decisionType: 'general' as const,
          player: controller.id,
          prompt: `${source.name}: choose a card to put ${place}.`,
          options: [
            ...matches.map((card) =>
              cardOption(ctx, card, {
                viewerId: controller.id,
                type: 'findCard',
                description: `Put ${card.name} ${place} (from your ${card.zone})`,
                verb: effect.to === 'hand' ? 'Put into your hand' : 'Put onto battlefield',
              }),
            ),
            plainOption({
              type: 'findNothing',
              description: 'Find nothing',
              verb: 'Find nothing',
              role: 'decline',
            }),
          ],
        };
        const found = matches[outcome.index];
        if (found !== undefined && effect.to === 'hand') {
          revealCard(ctx, controller.id, found);
          yield* moveObject(ctx, found, { zone: 'hand' });
        } else if (found !== undefined)
          yield* moveObject(ctx, found, { zone: 'battlefield', controllerId: controller.id });
        else noop(ctx, 'searchLibraryAndOrGraveyardToBattlefield', 'nothingQualifies');
        if (searchesLibrary) shuffleLibrary(ctx, controller);
        break;
      }
      case 'searchLibraryGroup': {
        const foundCardIds = yield* searchLibraryGroup(ctx, source, controller, effect);
        if (effect.bind !== undefined) effectBindings.set(effect.bind, foundCardIds);
        break;
      }
      case 'huntingWilds': {
        const library = searchedLibrary(ctx, controller);
        const selectorSource = { cardId: source.cardId, controllerId: controller.id };
        // Both choices are made first: "put them onto the battlefield" is one event, so the
        // Forests enter together (CR 603.6a) and each one's entry sees the other.
        const chosen: EngineCardObject[] = [];
        for (let i = 0; i < 2; i++) {
          const matches = library.filter(
            (card) =>
              !chosen.includes(card) &&
              selectMatches(
                cardZoneCandidate(ctx, card, controller.id),
                { kind: 'subtype', value: 'Forest' },
                selectorSource,
              ),
          );
          if (matches.length === 0) break;
          const outcome = yield {
            decisionType: 'general' as const,
            player: controller.id,
            prompt: `${source.name}: search for a Forest card.`,
            options: [
              ...matches.map((card) =>
                cardOption(ctx, card, {
                  viewerId: controller.id,
                  type: 'findCard',
                  description: `Put ${card.name} onto the battlefield tapped`,
                  verb: 'Put onto battlefield tapped',
                }),
              ),
              plainOption({
                type: 'findNothing',
                description: 'Find nothing',
                verb: 'Find nothing',
                role: 'decline',
              }),
            ],
          };
          if (outcome.index >= matches.length) break;
          chosen.push(matches[outcome.index] as EngineCardObject);
        }
        const found = (yield* moveObjects(ctx, chosen, {
          zone: 'battlefield',
          controllerId: controller.id,
          entersTapped: true,
        })).filter(
          (moved): moved is EnginePermanent =>
            moved !== null &&
            moved.zone === 'battlefield' &&
            ctx.state.battlefield.includes(moved as EnginePermanent),
        );
        shuffleLibrary(ctx, controller);
        if (amountOf({ kind: 'optionalCostCount', mechanic: 'kicker' }) > 0) {
          for (const permanent of found) untapPermanent(ctx, permanent);
          if (found.length > 0) {
            ctx.state.effects.push({
              id: `eff-${ctx.state.nextObjectNum++}`,
              sourceId: source.cardId,
              description: 'Hunting Wilds animated Forests',
              targetCardIds: found.map((permanent) => permanent.cardId),
              targetObjectIds: found.map((permanent) => permanent.id),
              kind: 'becomeCreature',
              duration: 'permanent',
              becomeCreature: {
                addSubtypes: [],
                power: 3,
                toughness: 3,
                addKeywords: ['haste'],
                setColors: ['G'],
              },
              timestamp: ctx.state.nextTimestamp++,
            });
          }
        }
        break;
      }
      case 'doublePowerAndToughnessEachUntilEot': {
        for (const permanent of affectedBy(ctx, source, effect.selector)) {
          const pt = effectivePT(ctx, permanent);
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${permanent.name} has doubled power and toughness until end of turn`,
            targetCardIds: [permanent.cardId],
            kind: 'ptDelta',
            power: pt.power,
            toughness: pt.toughness,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        break;
      }
      case 'searchLibraryCastFree': {
        yield* searchLibraryCastFree(ctx, source, controller, effect.filter);
        break;
      }
      case 'shuffle':
        shuffleLibrary(ctx, controller);
        break;
      case 'scry':
        yield* scry(ctx, source, controller, amountOf(effect.count));
        break;
      case 'surveil':
        yield* surveil(
          ctx,
          source,
          controller,
          typeof effect.count === 'number' ? effect.count : amountOf(effect.count),
        );
        break;
      case 'proliferate':
        for (let left = effect.times === undefined ? 1 : amountOf(effect.times); left > 0; left--) {
          const given = yield* proliferate(ctx, source, controller);
          queuePlayerTriggersForEvent(ctx, 'proliferates', controller.id);
          if (effect.mayPhaseOut === true)
            yield* phaseOutAnyOf(
              ctx,
              source,
              controller.id,
              given.filter((perm) => perm.controllerId === controller.id),
            );
        }
        break;
      case 'lookAtTopN':
        {
          const tally = { taken: 0 };
          yield* lookAtTopN(
            ctx,
            source,
            controller,
            narrowedToEventType(withPickCount(effect)),
            amountOf(effect.count),
            effect.mayPut?.maxManaValue === undefined
              ? undefined
              : amountOf(effect.mayPut.maxManaValue),
            tally,
            scope.eventPlayerId,
          );
          if (effect.shortfall !== undefined && tally.taken < effect.shortfall.of)
            yield* runWith(effect.shortfall.then, { x: effect.shortfall.of - tally.taken });
          if (tally.taken === 0 && effect.ifNonePut !== undefined) yield* runWith(effect.ifNonePut);
        }
        break;
      case 'eachPlayerGainsLife': {
        const amount = amountOf(effect.amount);
        for (const player of playersInApnapOrder(ctx)) yield* gainLife(ctx, player, amount);
        break;
      }
      case 'eachOpponentGainsLife':
        yield* eachOpponentGainsLife(ctx, controller.id, amountOf(effect.amount));
        break;
      case 'eachPlayerLosesLife': {
        const amounts = playersInApnapOrder(ctx).map((player) => ({
          player,
          amount:
            effect.perPlayer === true
              ? evaluateValueIn(ctx, effect.amount, { ...scope, controllerId: player.id })
              : amountOf(effect.amount),
        }));
        for (const { player, amount } of amounts) loseLife(ctx, player, amount);
        break;
      }
      case 'eachPlayerLooksAtTopRevealsToHand':
        yield* eachPlayerLooksAtTopRevealsToHand(ctx, source, effect);
        break;
      case 'counterUnlessPays':
        yield* counterUnlessPays(ctx, source, effect.stackObjectId, effect.cost);
        break;
      case 'counterStackObject':
        yield* counterStackObject(ctx, source, effect.stackObjectId);
        break;
      case 'counterTriggeringObject':
        throw new Error(`engine bug: ${source.name} counters a spell or ability no trigger bound`);
      case 'unattachSource': {
        const attached = ctx.state.battlefield.find(
          (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
        );
        if (attached === undefined || attached.attachedTo === null) break;
        const hostName = findPermanent(ctx, attached.attachedTo)?.name;
        noteUnattached(ctx, attached, attached.attachedTo);
        attached.attachedTo = null;
        emit(ctx, 'unattach', { equipment: attached.name, from: hostName }, controller.id);
        break;
      }
      case 'attachSelfTo':
      case 'attachSelfToChosen': {
        const t =
          effect.op === 'attachSelfTo'
            ? ref(effect.target)
            : (chosenReferents(effect.targetSlot)[0] ?? null);
        const equipment = ctx.state.battlefield.find(
          (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
        );
        if (t === null || equipment === undefined) break;
        const host = findPermanent(ctx, t);
        // CR 701.3b-c, 613.7e: attaching to a different creature gives it a new timestamp;
        // attaching to the creature it is already on, or to one it can't equip, does nothing.
        if (host !== undefined) attachPermanent(ctx, equipment, host);
        break;
      }
      case 'createToken': {
        // Each token is a separate object and fires its own ETB trigger, but the whole batch is
        // ONE creation event — see `createTokens`, which applies "if one or more tokens would be
        // created" replacements once for it rather than once per token.
        const spec = {
          ...effect.spec,
          ...(effect.powerOverride !== undefined
            ? {
                power:
                  typeof effect.powerOverride === 'number'
                    ? effect.powerOverride
                    : evaluateValueIn(ctx, effect.powerOverride, scope),
              }
            : {}),
          ...(effect.toughnessOverride !== undefined
            ? {
                toughness:
                  typeof effect.toughnessOverride === 'number'
                    ? effect.toughnessOverride
                    : evaluateValueIn(ctx, effect.toughnessOverride, scope),
              }
            : {}),
        };
        const tokenCount = amountOf(effect.count);
        // Its controller orders a doubler and a "those tokens plus" replacement (CR 616.1).
        const battlefieldBefore = new Set(ctx.state.battlefield.map((permanent) => permanent.id));
        const made =
          effect.together !== undefined
            ? yield* createTokenGroups(ctx, [
                {
                  id: controller.id,
                  tokens: [
                    { spec, count: tokenCount },
                    ...effect.together.map((other) => ({
                      spec: other.spec,
                      count: amountOf(other.count),
                    })),
                  ],
                },
              ])
            : yield* createTokensThatMayDevour(
                ctx,
                spec,
                tokenCount,
                controller.id,
                effect.tapped === true,
                false,
              );
        createdThisResolution.push(...made);
        createdThisResolutionEvent.push(
          ...made,
          ...tokensCreatedSince(ctx, battlefieldBefore).filter((token) => !made.includes(token)),
        );
        if (effect.investigates === true) noteInvestigated(ctx, controller.id, tokenCount);
        break;
      }
      case 'exileCreatedTokensAtNextEndStep': {
        // "Exile them at the beginning of the next end step" (Elemental Mastery): ONE delayed
        // trigger for the whole group (CR 603.7), so the tokens leave together and a single
        // counter to that ability saves them all.
        const tokens = createdSoFar().filter((token) => ctx.state.battlefield.includes(token));
        if (tokens.length === 0) break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: source.controllerId,
          when: 'endStep',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [
              {
                op: 'removeCreatedObjects',
                objectIds: [...new Set(tokens.map((token) => token.id))],
                how: effect.how ?? 'exile',
              },
            ],
            description:
              effect.how === 'sacrifice'
                ? tokens.length === 1
                  ? `Sacrifice ${tokens[0]!.name}`
                  : 'Sacrifice the tokens'
                : tokens.length === 1
                  ? `Exile ${tokens[0]!.name}`
                  : 'Exile the tokens',
          },
          // An end step that already began (this resolved during it) is not "the next" one.
          expiry: 'onFire',
        });
        break;
      }
      case 'grantCreatedTokensKeywordUntilEot': {
        const tokens = createdSoFar().filter((token) => ctx.state.battlefield.includes(token));
        if (tokens.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: describeMassEffect(tokens, `gain ${effect.keyword}`),
            targetCardIds: tokens.map((token) => token.cardId),
            targetObjectIds: tokens.map((token) => token.id),
            kind: 'grantKeyword',
            keyword: effect.keyword,
            timestamp: ctx.state.nextTimestamp++,
            ...(effect.permanent === true ? { duration: 'permanent' as const } : {}),
          });
        emit(ctx, 'grantKeyword', {
          source: source.name,
          targets: tokens.map((token) => token.name),
          keyword: effect.keyword,
        });
        break;
      }
      case 'putCountersOnCreatedTokens': {
        const count = amountOf(effect.count);
        for (const token of createdSoFar())
          if (ctx.state.battlefield.includes(token))
            yield* addCounters(ctx, source, token, effect.counter, count);
        break;
      }
      case 'reflexiveOnCreatedToken': {
        const tokens = createdThisResolution.filter((token) =>
          ctx.state.battlefield.includes(token),
        );
        if (tokens.length === 0) break;
        let token = tokens[0] as EnginePermanent;
        if (tokens.length > 1) {
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `${source.name}: choose the token the reflexive ability refers to.`,
            presentationSource: presentedSource(ctx, source),
            options: tokens.map((candidate) =>
              cardOption(ctx, candidate, {
                viewerId: controller.id,
                type: 'chooseToken',
                description: `Choose ${candidate.name}`,
                verb: 'Choose',
              }),
            ),
          };
          token = optionAt(tokens, outcome, 'resolve.reflexiveOnCreatedToken');
        }
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
          sourceOracleId: source.oracleId,
          sourceName: source.name,
          ability: effect.then,
          triggerObjectCardId: token.cardId,
          scope: { eventObjectId: token.id },
        });
        break;
      }
      case 'returnChosenCardsAttachedTo': {
        const hostId = ref(effect.to);
        const host = hostId === null ? undefined : findPermanent(ctx, hostId);
        for (const cardId of chosenReferents(effect.targetSlot)) {
          const card = controller.graveyard.find((candidate) => candidate.id === cardId);
          if (card === undefined) continue;
          const def = getDefByOracleId(ctx, card.oracleId, card.name);
          if (def.subtypes.includes('Aura')) {
            // An undefined host leaves the Aura where it is (CR 303.4i); moveObject also refuses a
            // host its enchant ability doesn't allow.
            if (host === undefined) continue;
            const attached = yield* moveObject(ctx, card, {
              zone: 'battlefield',
              controllerId: controller.id,
              attachedTo: host.id,
            });
            if (attached !== null && attached.zone === 'battlefield')
              emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
            continue;
          }
          emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
          // An Equipment enters attached, so its entry already sees it equipping the host; one
          // that couldn't equip it enters unattached (CR 301.5e): a creature can't be equipped
          // by an Equipment that is itself a creature or of a color it has protection from.
          const equips =
            host !== undefined &&
            def.subtypes.includes('Equipment') &&
            !def.types.includes('Creature') &&
            computeCharacteristics(ctx, host).types.includes('Creature') &&
            !hasProtectionFrom(ctx, host, def);
          yield* moveObject(ctx, card, {
            zone: 'battlefield',
            controllerId: controller.id,
            ...(equips ? { attachedTo: host.id } : {}),
          });
        }
        break;
      }
      case 'attach': {
        if (typeof effect.what === 'object') {
          const [host] = createdThisResolution;
          if (host === undefined) break;
          for (const one of affectedBy(ctx, source, effect.what.matching))
            if (canAttach(ctx, one, host)) attachPermanent(ctx, one, host);
          break;
        }
        const attachmentId =
          effect.what === 'source' ? (sourcePermanent()?.id ?? null) : ref('triggerObject');
        const attachment = attachmentId === null ? undefined : findPermanent(ctx, attachmentId);
        if (attachment === undefined) break;
        if (
          effect.requireAura === true &&
          !computeCharacteristics(ctx, attachment).subtypes.includes('Aura')
        )
          break;
        const candidates =
          effect.to === 'createdToken'
            ? createdThisResolution
            : (() => {
                const id = ref('triggerObject');
                const perm = id === null ? undefined : findPermanent(ctx, id);
                return perm === undefined ? [] : [perm];
              })();
        const hosts = candidates.filter((host) => canAttach(ctx, attachment, host));
        if (hosts.length === 0) break;
        if (effect.optional !== true && hosts.length === 1) {
          attachPermanent(ctx, attachment, hosts[0] as EnginePermanent);
          break;
        }
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: attach ${attachment.name}?`,
          presentationSource: presentedSource(ctx, source),
          options: [
            ...hosts.map((host) =>
              cardOption(ctx, host, {
                viewerId: controller.id,
                type: 'attach',
                description: `Attach ${attachment.name} to ${host.name}`,
                verb: 'Attach',
              }),
            ),
            ...(effect.optional === true
              ? [
                  plainOption({
                    type: 'decline',
                    description: `Don't attach ${attachment.name}`,
                    verb: 'Decline',
                    role: 'decline',
                  }),
                ]
              : []),
          ],
        };
        const host = hosts[outcome.index];
        if (host !== undefined) attachPermanent(ctx, attachment, host);
        break;
      }
      case 'attachTarget': {
        const first = ref(effect.first);
        const second = ref(effect.second);
        const attachment = first === null ? undefined : findPermanent(ctx, first);
        const host = second === null ? undefined : findPermanent(ctx, second);
        if (attachment !== undefined && host !== undefined && canAttach(ctx, attachment, host))
          attachPermanent(ctx, attachment, host);
        break;
      }
      case 'createTokenAttacking': {
        const count = amountOf(effect.count);
        if (count <= 0) break;
        // The event player (the attacking player) creates them for "that attacking player".
        const creator =
          effect.player === 'eventPlayer'
            ? scope.eventPlayerId === undefined
              ? undefined
              : playerById(ctx, scope.eventPlayerId)
            : controller;
        if (creator === undefined || creator.hasLost) break;
        const owner = playerById(ctx, yield* tokenCreatorNow(ctx, creator.id));
        // The tokens are always created. They attack only during combat, under the attacking
        // player's control (CR 506.3b); otherwise they enter and are never attacking.
        const combat = ctx.state.combat;
        const canAttack =
          combat !== null && combat !== undefined && owner.id === ctx.state.currentTurnPlayer;
        const inGameOpponent = (id: PlayerId | undefined): id is PlayerId => {
          const player = ctx.state.players.find((candidate) => candidate.id === id);
          return player !== undefined && !player.hasLost && player.id !== owner.id;
        };
        // "…that's attacking that opponent" names the player the firing was about (not a
        // planeswalker of theirs), only while they are still in the game (CR 508.4a). Otherwise
        // the text names no one, so each token's controller chooses, as that token enters, among
        // every defending player and the planeswalkers they control (CR 508.4). With attacks on
        // several players every opponent is a defending player (CR 802.2), not just the players
        // already attacked this combat.
        const named = effect.defender === 'attackedPlayer' ? scope.attackedPlayerId : undefined;
        const defenders: PlayerId[] = !canAttack
          ? []
          : effect.defender === 'attackedPlayer'
            ? inGameOpponent(named)
              ? [named]
              : []
            : opponentsOf(ctx, owner.id)
                .filter((player) => !player.hasLost)
                .map((player) => player.id);
        const spec = {
          ...effect.spec,
          ...(effect.powerOverride === undefined ? {} : { power: amountOf(effect.powerOverride) }),
          ...(effect.toughnessOverride === undefined
            ? {}
            : { toughness: amountOf(effect.toughnessOverride) }),
        };
        const created: EnginePermanent[] = [];
        // Its creator orders a doubler and a "those tokens plus" replacement (CR 616.1).
        const order = yield* chooseTokenReplacementOrder(ctx, spec, count, owner.id);
        const groups = planTokenCreation(ctx, spec, count, owner.id, order);
        const madeSpecs = groups.flatMap((group) =>
          group.added === true ? [] : Array<TokenSpec>(group.count).fill(group.spec),
        );
        for (const madeSpec of madeSpecs) {
          // "Create a tapped … token that's attacking" enters tapped; "a token that's attacking"
          // without "tapped" (Inquisitorial Rosette) enters untapped. Either way it enters that
          // way and never becomes tapped (CR 508.4).
          const token = createToken(ctx, madeSpec, owner.id, false, false, false, !effect.untapped);
          if (defenders.length > 0) {
            const choice =
              effect.defender === 'attackedPlayer'
                ? { defenderId: defenders[0]!, planeswalkerId: null }
                : yield* chooseEnteringAttackTarget(ctx, owner, source.name, defenders, true);
            token.attacking = choice.defenderId;
            token.attackingPlaneswalker = choice.planeswalkerId;
            token.statuses.push('attacking');
            queueTriggersForObject(ctx, 'entersAttacking', token);
            // A player first attacked by this token is a defending player from now on: they can
            // block it, and they are woken for the rest of combat, as a declared attack does.
            if (!combat!.defendingPlayers.includes(choice.defenderId)) {
              combat!.defendingPlayers.push(choice.defenderId);
              playerById(ctx, choice.defenderId).yieldUntilEndOfTurn = false;
            }
          }
          created.push(token);
        }
        if (created.length > 0) {
          // A replacement's additional token joins the same creation event (CR 614.1c).
          const extras: EnginePermanent[] = [];
          for (const group of groups) {
            if (group.added !== true) continue;
            for (let i = 0; i < group.count; i++)
              extras.push(createToken(ctx, group.spec, owner.id, false, false, false));
          }
          yield* enterExtrasAttacking(ctx, owner, source.name, extras, defenders, !effect.untapped);
          queueTriggersForEvent(
            ctx,
            'tokenCreated',
            [...created, ...extras].map((permanent) => ({ permanent })),
          );
          queueTriggersForEvent(
            ctx,
            'enters',
            [...created, ...extras].map((permanent) => ({ permanent })),
          );
          createdThisResolutionEvent.push(...created, ...extras);
          // "Sacrifice them": every token this creation event made, a replacement's addition
          // (Queen Allenal's Soldier) included.
          if (effect.exileAt === 'endOfCombat')
            pushGroupRemoval(
              ctx,
              source,
              owner.id,
              [...created, ...extras],
              'exile',
              'endOfCombat',
            );
          if (effect.sacrificeAt === 'endStep')
            pushGroupRemoval(
              ctx,
              source,
              owner.id,
              [...created, ...extras],
              'sacrifice',
              'endStep',
            );
        }
        break;
      }
      case 'createAttachedToken': {
        const targetId = effect.target === undefined ? null : ref(effect.target);
        const single = targetId === null ? undefined : findPermanent(ctx, targetId);
        const hosts =
          effect.each !== undefined
            ? affectedBy(ctx, source, effect.each)
            : effect.targetSlot !== undefined
              ? legalChosenPermanents(effect.targetSlot)
              : single === undefined
                ? []
                : [single];
        if (hosts.length === 0) break;
        yield* createAttachedTokens(ctx, effect.spec, hosts, controller.id);
        break;
      }
      case 'createTokenForPlayer': {
        const targetId = ref(effect.target);
        if (effect.opponentsOnly === true && targetId === controller.id) break;
        if (targetId !== null && ctx.state.players.some((player) => player.id === targetId)) {
          if (
            effect.optional === true &&
            !(yield* playerAccepts(
              targetId as PlayerId,
              `create a ${effect.spec.name} token?`,
              'Create it',
              "Don't create it",
            ))
          )
            break;
          const made = yield* createTokenGroups(
            ctx,
            [
              {
                id: targetId as PlayerId,
                tokens: [{ spec: effect.spec, count: amountOf(effect.count) }],
              },
            ],
            effect.tapped === true,
          );
          if (effect.goadedForRestOfGame === true)
            for (const token of made) addGoadRequirement(ctx, token, controller.id, true);
          if (effect.investigates === true)
            noteInvestigated(ctx, targetId as PlayerId, amountOf(effect.count));
        }
        break;
      }
      case 'createTokensForRemoved': {
        const removed =
          effect.how === 'targets'
            ? removalTargets
            : removedThisWay?.how === effect.how
              ? removedThisWay.objects
              : undefined;
        if (removed === undefined)
          throw new EngineInvariantError(
            'resolve.createTokensForRemoved',
            `no earlier effect of this ability removed anything (${effect.how})`,
          );
        const matching = removed.filter(
          (object) =>
            (effect.creature !== true || object.creature) &&
            (effect.buried !== true || ('buried' in object && object.buried === true)),
        );
        // "For each opponent who controlled a creature returned this way": one for each player.
        const counted =
          effect.perOpponent === undefined
            ? matching
            : opponentsOf(ctx, controller.id).flatMap((opponent) => {
                const theirs = matching.find((object) => object.controllerId === opponent.id);
                return theirs === undefined
                  ? []
                  : Array.from({ length: effect.perOpponent ?? 0 }, () => theirs);
              });
        const creators =
          effect.creator === 'you'
            ? [controller.id]
            : playersInApnapOrder(ctx).map((player) => player.id);
        createdThisResolutionEvent.push(
          ...(yield* createTokenGroups(
            ctx,
            creators.map((id) => ({
              id,
              tokens: [
                {
                  spec: effect.spec,
                  count:
                    (effect.tokensPerObject ?? 1) *
                    counted.filter(
                      (object) => effect.creator === 'you' || object.controllerId === id,
                    ).length,
                },
              ],
            })),
          )),
        );
        break;
      }
      case 'createTokenCopiesOfEach': {
        const chosen =
          effect.targetSlot === undefined
            ? undefined
            : new Set(legalChosenPermanents(effect.targetSlot).map((perm) => perm.id));
        const controlledBy =
          effect.controlledBy === undefined ? undefined : ref(effect.controlledBy);
        const originals =
          effect.eventGroup === true
            ? eventGroupMembers(ctx, scope)
            : affectedBy(ctx, source, effect.selector).filter(
                (perm) =>
                  (chosen === undefined || chosen.has(perm.id)) &&
                  (controlledBy === undefined || perm.controllerId === controlledBy),
              );
        const creators =
          effect.creator === 'you'
            ? [controller.id]
            : playersInApnapOrder(ctx).map((player) => player.id);
        const plans = [];
        for (const id of creators) {
          const tokens: { spec: TokenSpec; count: number; multiplied?: true }[] = [];
          for (const original of originals) {
            if (effect.creator === 'controller' && original.controllerId !== id) continue;
            const spec = copySpecOf(original, {
              ...(effect.exceptNonLegendary === true ? { exceptNonLegendary: true } : {}),
              ...(effect.addTypes === undefined ? {} : { addTypes: effect.addTypes }),
              ...(effect.addKeywords === undefined ? {} : { addKeywords: effect.addKeywords }),
            });
            // A copy of Mox Diamond enters only if its controller discards a land for it, and
            // each token a doubler would add asks on its own (CR 707.5, 614.12).
            const cost = copiableDefinition(ctx, original).entersUnlessDiscard;
            if (cost === undefined) {
              tokens.push({ spec, count: 1 });
              continue;
            }
            let entering = 0;
            const wouldCreate = tokenCreationMultiplierFor(ctx, id);
            for (let n = 0; n < wouldCreate; n++)
              if (yield* paysEntersUnlessDiscard(ctx, original, id, cost)) entering++;
            tokens.push({ spec, count: entering, multiplied: true });
          }
          plans.push({ id, tokens });
        }
        const before = new Set(ctx.state.battlefield.map((perm) => perm.id));
        const made = yield* createTokenGroups(ctx, plans, effect.tapped === true);
        // "Those tokens" include a replacement's additions (CR 614.1c).
        const eventTokens = [
          ...made,
          ...tokensCreatedSince(ctx, before).filter((token) => !made.includes(token)),
        ];
        // They attack only during combat, under the attacking player's control (CR 506.3b).
        if (effect.attacking === true && controller.id === ctx.state.currentTurnPlayer)
          yield* enterExtrasAttacking(
            ctx,
            controller,
            source.name,
            eventTokens,
            opponentsOf(ctx, controller.id)
              .filter((player) => !player.hasLost)
              .map((player) => player.id),
            true,
          );
        createdThisResolutionEvent.push(...eventTokens);
        if (effect.sacrificeAt === 'endStep' && eventTokens.length > 0)
          pushGroupRemoval(ctx, source, controller.id, eventTokens, 'sacrifice', 'endStep');
        break;
      }
      case 'exileAndOthersCopy': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent === undefined) break;
        // The copies are of the permanent as it last existed (CR 608.2h), and are made even if a
        // replacement sent it elsewhere.
        const spec = copySpecOf(permanent, {});
        const { controllerId } = permanent;
        const cost = copiableDefinition(ctx, permanent).entersUnlessDiscard;
        emit(ctx, 'exile', { target: permanent.name, source: source.name });
        noteExiledCards(yield* movePermanentsTogether(ctx, [permanent], { zone: 'exile' }));
        const plans = [];
        for (const { id } of playersInApnapOrder(ctx)) {
          if (id === controllerId) continue;
          if (cost === undefined) {
            plans.push({ id, tokens: [{ spec, count: 1 }] });
            continue;
          }
          let entering = 0;
          const wouldCreate = tokenCreationMultiplierFor(ctx, id);
          for (let n = 0; n < wouldCreate; n++)
            if (yield* paysEntersUnlessDiscard(ctx, permanent, id, cost)) entering++;
          plans.push({ id, tokens: [{ spec, count: entering, multiplied: true as const }] });
        }
        createdThisResolutionEvent.push(...(yield* createTokenGroups(ctx, plans)));
        break;
      }
      case 'revealTopThen': {
        const player =
          effect.who === 'you'
            ? controller
            : ctx.state.players.find((candidate) => candidate.id === scope.eventPlayerId);
        const top = player?.library[0];
        if (player === undefined || top === undefined) break;
        if (
          effect.optional === true &&
          !(yield* playerAccepts(
            player.id,
            'reveal the top card of your library?',
            'Reveal it',
            "Don't reveal it",
          ))
        )
          break;
        if (effect.look !== true) revealCard(ctx, player.id, top);
        const candidate = offBattlefieldCandidate(ctx, top, player.id);
        const revealedManaValue = candidate.manaValue ?? 0;
        const selectorSource = { cardId: source.cardId, controllerId: controller.id };
        const matching = effect.branches.filter((entry) =>
          selectMatches(candidate, entry.filter, selectorSource),
        );
        const pending: (typeof effect.elseBranch)[] =
          matching.length > 0 ? [...matching] : [effect.elseBranch];
        for (let branch = pending.shift(); branch !== undefined; branch = pending.shift()) {
          const put = branch.put;
          if (put !== undefined && player.library.includes(top)) {
            const place =
              put.to === 'battlefield'
                ? 'onto the battlefield'
                : put.to === 'hand'
                  ? 'into your hand'
                  : put.to === 'graveyard'
                    ? 'into your graveyard'
                    : 'on the bottom of your library';
            if (
              put.may !== true ||
              (yield* playerAccepts(
                player.id,
                `put ${top.name} ${place}?`,
                `Put it ${place}`,
                put.declined === 'else' &&
                  effect.elseBranch.put?.to === 'hand' &&
                  effect.elseBranch.put.may !== true
                  ? 'Put it into your hand'
                  : put.to === 'libraryBottom'
                    ? 'Leave it on top'
                    : `Don't put it ${place}`,
              ))
            ) {
              if (put.reveal === true) revealCard(ctx, player.id, top);
              if (put.to === 'libraryBottom')
                yield* moveObject(ctx, top, { zone: 'library', libraryPosition: 'bottom' });
              else if (put.to === 'battlefield')
                yield* moveObject(ctx, top, {
                  zone: 'battlefield',
                  controllerId: player.id,
                  ...(put.tapped === true ? { entersTapped: true } : {}),
                });
              else yield* moveObject(ctx, top, { zone: put.to });
            } else if (put.declined === 'else') pending.push(effect.elseBranch);
            else if (put.declined === 'nothing') continue;
          }
          if (branch.effects.length > 0)
            yield* executeAbility(
              ctx,
              source,
              { ...ability, effects: branch.effects },
              targets,
              triggerObjectCardId,
              { ...extraScope, revealedManaValue },
              countTargets,
              divisionAmounts,
            );
        }
        break;
      }
      case 'createTokenForEachPlayerExceptTarget': {
        const targetId = ref(effect.target);
        if (targetId === null) break;
        for (const player of ctx.state.players) {
          if (player.id !== targetId) {
            yield* createTokensThatMayDevour(ctx, effect.spec, amountOf(effect.count), player.id);
          }
        }
        break;
      }
      case 'eachOpponentCreatesTokens': {
        yield* createTokensForPlayers(
          ctx,
          effect.spec,
          amountOf(effect.count),
          (effect.includeYou === true
            ? playersInApnapOrder(ctx).filter((player) => !player.hasLost)
            : opponentsOf(ctx, controller.id)
          )
            .filter(
              ({ id }) =>
                effect.whoControls === undefined ||
                affectedBy(ctx, source, effect.whoControls).some(
                  (permanent) => permanent.controllerId === id,
                ),
            )
            .map((player) => player.id),
        );
        break;
      }
      case 'playersMoveChosen': {
        const playerId = effect.player === undefined ? null : ref(effect.player);
        const chosen: { player: EnginePlayerState; moving: EngineObject }[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (
            player.hasLost ||
            (effect.player !== undefined
              ? player.id !== playerId
              : effect.scope === 'you'
                ? player.id !== controller.id
                : effect.scope === 'opponents' && player.id === controller.id)
          )
            continue;
          for (let index = 0; index < effect.count; index++) {
            const candidates = (
              effect.from === 'hand'
                ? player.hand
                : ctx.state.battlefield.filter(
                    (perm) =>
                      perm.controllerId === player.id &&
                      (effect.filter === undefined ||
                        matchesSelector(ctx, perm, effect.filter, source)),
                  )
            ).filter((candidate) => !chosen.some(({ moving }) => moving === candidate));
            const verb = effect.to === 'exile' ? 'Exile' : 'Return';
            const moving = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: choose ${effect.from === 'hand' ? 'a card' : 'a permanent'} to ${verb.toLowerCase()}`,
              cards: candidates,
              type: 'choose',
              verb,
            });
            if (moving === null) break;
            chosen.push({ player, moving });
          }
        }
        for (const { moving } of chosen)
          emit(ctx, effect.to === 'exile' ? 'exile' : 'returnToHand', {
            target: moving.name,
            source: source.name,
          });
        yield* moveObjects(
          ctx,
          chosen.map(({ moving }) => moving),
          { zone: effect.to },
        );
        break;
      }
      case 'playersPutFromHand': {
        // CR 101.4: chosen in turn order, then every chosen card enters at the same time.
        const playerId = effect.player === undefined ? null : ref(effect.player);
        const chosen: { player: EnginePlayerState; card: EngineCardObject }[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (
            effect.player !== undefined
              ? player.id !== playerId
              : effect.scope === 'opponents' && player.id === controller.id
          )
            continue;
          const eligible = handToBattlefieldCandidates(ctx, source, player, effect.filter, {});
          while (eligible.length > 0) {
            const card = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: you may put a card from your hand onto the battlefield`,
              cards: eligible,
              type: 'putFromHand',
              verb: 'Put onto the battlefield',
              decline:
                effect.count === 'one'
                  ? { type: 'decline', description: "Don't put a card", verb: 'Decline' }
                  : { type: 'decline', description: 'Put no more cards', verb: 'Done' },
            });
            if (card === null) break;
            chosen.push({ player, card });
            eligible.splice(eligible.indexOf(card), 1);
            if (effect.count === 'one') break;
          }
        }
        for (const { player, card } of chosen)
          emit(ctx, 'handToBattlefield', { player: player.id, name: card.name });
        yield* moveObjects(
          ctx,
          chosen.map(({ card }) => card),
          { zone: 'battlefield' },
        );
        break;
      }
      case 'shareTokensWithChosenOpponent': {
        const chosen = yield* chooseOpponentForSharedEffect(
          ctx,
          source,
          controller.id,
          'to create tokens with you',
        );
        yield* createTokensForPlayers(ctx, effect.spec, amountOf(effect.count), [
          controller.id,
          ...(chosen === null ? [] : [chosen]),
        ]);
        break;
      }
      case 'shareCreatureLifeWithChosenOpponent': {
        const chosen = yield* chooseOpponentForSharedEffect(
          ctx,
          source,
          controller.id,
          'to gain life for their creatures',
        );
        const recipients = new Set([controller.id, ...(chosen === null ? [] : [chosen])]);
        const amount = amountOf(effect.amount);
        // Determine both amounts before gaining life: a life-dependent type effect must not
        // change the other player's creature count partway through this simultaneous event.
        const grants = playersInApnapOrder(ctx)
          .filter((player) => !player.hasLost && recipients.has(player.id))
          .map((player) => ({
            player,
            amount:
              amount *
              ctx.state.battlefield.filter(
                (permanent) =>
                  permanent.controllerId === player.id &&
                  computeCharacteristics(ctx, permanent).types.includes('Creature'),
              ).length,
          }));
        yield* gainLifeForPlayers(ctx, grants);
        break;
      }
      case 'createTokenForEachOpponent': {
        // "For each opponent, create a token" is one creation event, so its controller orders the
        // replacements to all of it once (CR 616.1), and a replacement keeps each token's opponent.
        const opponents = opponentsOf(ctx, controller.id);
        const count = opponents.length;
        const creator = playerById(ctx, yield* tokenCreatorNow(ctx, controller.id));
        // Another player's tokens don't attack (CR 508.4a).
        const attacks = effect.attacking === true && creator === controller;
        const order = yield* chooseTokenReplacementOrder(ctx, effect.spec, count, creator.id);
        const groups = planTokenCreation(ctx, effect.spec, count, creator.id, order);
        const madeForEach = groups.flatMap((group) =>
          group.added === true ? [] : Array<TokenSpec>(group.count / count).fill(group.spec),
        );
        const created: EnginePermanent[] = [];
        for (const opponent of opponents) {
          // Adeline: "attacking that player or a planeswalker they control" — one choice per
          // opponent for the whole batch; the others name only the player.
          const attackChoice =
            attacks && effect.orPlaneswalker === true
              ? yield* chooseEnteringAttackTarget(ctx, controller, source.name, [opponent.id], true)
              : { defenderId: opponent.id, planeswalkerId: null };
          for (const made of madeForEach) {
            const token = createToken(ctx, made, creator.id, false, false);
            created.push(token);
            if (effect.attacking === true) token.tapped = true;
            if (attacks) {
              // Adeline / Ainok Strike Leader: "tapped AND attacking that player". The token is
              // put onto the battlefield already attacking, so it was never declared as an
              // attacker (CR 508.4) — but it is still tapped, exactly as printed.
              token.attacking = attackChoice.defenderId;
              token.attackingPlaneswalker = attackChoice.planeswalkerId;
              token.statuses.push('attacking');
              queueTriggersForObject(ctx, 'entersAttacking', token);
              // An opponent nobody declared an attack on still defends against it: they block
              // it in the declare blockers step (CR 506.2, 509.1a).
              const combat = ctx.state.combat;
              if (combat !== null && !combat.defendingPlayers.includes(attackChoice.defenderId)) {
                combat.defendingPlayers.push(attackChoice.defenderId);
                playerById(ctx, attackChoice.defenderId).yieldUntilEndOfTurn = false;
              }
            }
          }
        }
        // A replacement's additional token joins the same creation event (CR 614.1c).
        const extras: EnginePermanent[] = [];
        for (const group of groups) {
          if (group.added !== true) continue;
          for (let i = 0; i < group.count; i++)
            extras.push(createToken(ctx, group.spec, creator.id, false, false));
        }
        if (effect.attacking === true)
          yield* enterExtrasAttacking(
            ctx,
            controller,
            source.name,
            extras,
            opponents.map(({ id }) => id),
            true,
          );
        if (created.length > 0)
          queueTriggersForEvent(
            ctx,
            'tokenCreated',
            [...created, ...extras].map((permanent) => ({ permanent })),
          );
        break;
      }
      case 'mayReturnEventGroupMemberToHand': {
        // Only a member still on the battlefield as the same object can be returned (CR 400.7).
        const members = (scope.eventGroupIds ?? []).flatMap((id) => {
          const live = ctx.state.battlefield.find((permanent) => permanent.id === id);
          return live === undefined ? [] : [live];
        });
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may return one of them to its owner's hand`,
          cards: members,
          type: 'returnToHand',
          verb: 'Return',
          decline: { type: 'decline', description: 'Return none', verb: 'Skip' },
        });
        if (chosen !== null) yield* moveObject(ctx, chosen, { zone: 'hand' });
        break;
      }
      case 'createTokenCopyOf':
      case 'createTokenCopyOfCostObject':
      case 'createTokenCopyOfEventGroupMember': {
        const copyOptions: TokenCopyFields =
          effect.op === 'createTokenCopyOfEventGroupMember' ? {} : effect;
        let original: EnginePermanent | undefined;
        if (effect.op === 'createTokenCopyOfEventGroupMember') {
          original = yield* chooseEventGroupMember(ctx, controller.id, source.name, scope);
        } else if (effect.op === 'createTokenCopyOfCostObject') {
          original =
            scope.costObject === undefined ? undefined : copiedStandIn(scope.costObject.copiable);
        } else {
          const t = ref(effect.ref);
          const live = t === null ? undefined : findPermanent(ctx, t);
          // The referent may have left before this resolved. `'triggerObject'` is not a target
          // (CR 115.10a), so the ability does not fizzle: it copies the object's last known
          // copiable values (below). A trigger that copies ITS OWN
          // source ("each opponent creates a copy of it") still copies it with its last known
          // copiable values (CR 608.2h, 707.2): the source's definition at the time it triggered,
          // which for a copy is the copied definition.
          const lastKnownSourceDef = ctx.defs.get(source.oracleId);
          // The copies show the rules text and cost it showed as it left (a copy's, for a copy of
          // something); without those facts, the card itself, wherever it went.
          const facts = source.lastKnownFacts;
          const sourceCard =
            live === undefined && facts?.oracleText === undefined
              ? findObjectByCardId(ctx, source.cardId)
              : undefined;
          // "A copy of target creature card in your graveyard" (Feldon): the card's own copiable
          // values, its printed front face (CR 707.2, 712.8a).
          const graveyardCard =
            live === undefined && t !== null
              ? (findCardInAnyGraveyard(ctx, t) ??
                // The targeted card an earlier instruction here exiled (Abyssal Harvester).
                (effect.op === 'createTokenCopyOf' && typeof effect.ref === 'number'
                  ? ctx.state.exile.find((card) => card.id === t)
                  : undefined))
              : undefined;
          original =
            live ??
            // A target that left the battlefield is copied as it last existed there (CR 608.2h,
            // 707.2), not as the card it became: Saw in Half on a transformed or copied creature.
            (typeof effect.ref === 'number'
              ? lastKnownTargetCopiable(ctx, scope, effect.ref)
              : undefined) ??
            (graveyardCard === undefined
              ? undefined
              : ({ ...graveyardCard, transformed: false } as unknown as EnginePermanent)) ??
            // "A copy of that creature" when it has left: its copiable values as it last existed
            // (CR 608.2h, 707.2), not nothing. A new object the card became is not it (CR 400.7).
            (effect.ref === 'triggerObject' ? lastKnownCopiable(ctx, scope) : undefined) ??
            (effect.ref === 'source' && lastKnownSourceDef !== undefined
              ? ({
                  id: source.id ?? source.cardId,
                  cardId: source.cardId,
                  oracleId: source.oracleId,
                  name: source.name,
                  typeLine: lastKnownSourceDef.typeLine,
                  oracleText: facts?.oracleText ?? sourceCard?.oracleText ?? '',
                  manaCost:
                    facts?.oracleText !== undefined
                      ? (facts.manaCost ?? null)
                      : (sourceCard?.manaCost ?? null),
                  transformed: false,
                } as unknown as EnginePermanent)
              : undefined);
        }
        if (original === undefined) break;
        // "That creature's controller creates a token …" (Bramble Sovereign).
        const creatorId =
          copyOptions.forPlayer === undefined ? controller.id : ref(copyOptions.forPlayer);
        const creator = ctx.state.players.find((player) => player.id === creatorId);
        if (creator === undefined || creator.hasLost) break;
        const spec = copySpecOf(original, copyOptions);
        // The copied characteristics bring their own entry replacement (CR 707.5, 614.12): each
        // token copy of Mox Diamond the event would create, a doubler's extras included, enters
        // only if its controller discards a land card for it, and otherwise is never created.
        // Returns how many of one copy's tokens enter, the doublers already applied.
        const enterCost = copiableDefinition(ctx, original).entersUnlessDiscard;
        const copied = original;
        const tokensEntering = function* (playerId: PlayerId): GameGen<number> {
          const wouldCreate = tokenCreationMultiplierFor(ctx, playerId);
          if (enterCost === undefined) return wouldCreate;
          let entering = 0;
          for (let n = 0; n < wouldCreate; n++)
            if (yield* paysEntersUnlessDiscard(ctx, copied, playerId, enterCost)) entering++;
          return entering;
        };
        if (copyOptions.myriad === true) {
          // CR 702.116a: only while attacking, for the attacking player (CR 506.3b), and for each
          // opponent other than the defending player, each a separate "you may".
          const combat = ctx.state.combat;
          const attacker = source.id === undefined ? undefined : findPermanent(ctx, source.id);
          // A source that left in response still resolves from last known information: its
          // copiable values and the player it was attacking (CR 113.7a, 608.2h).
          const defendingId =
            attacker?.attacking ??
            attacker?.lastAttackingDefendingPlayerId ??
            source.lastKnownFacts?.lastAttackingDefendingPlayerId ??
            scope.triggerObjectFacts?.lastAttackingDefendingPlayerId;
          if (
            combat === null ||
            combat === undefined ||
            controller.id !== ctx.state.currentTurnPlayer ||
            defendingId === undefined ||
            defendingId === null
          )
            break;
          // Every offer is answered first; then all the accepted copies are created in one
          // creation event, so they enter simultaneously (CR 702.116a, 111.1).
          const accepted: PlayerId[] = [];
          for (const opponent of opponentsOf(ctx, controller.id)) {
            if (opponent.id === defendingId || opponent.hasLost) continue;
            const offer = yield {
              decisionType: 'general' as const,
              player: controller.id,
              prompt: `${source.name}: create a token copy attacking ${opponent.id}?`,
              options: [
                { type: 'myriadCopy', description: `Create a copy attacking ${opponent.id}` },
                { type: 'decline', description: `No copy for ${opponent.id}` },
              ],
            };
            if (offer.index === 0) accepted.push(opponent.id);
          }
          const perOpponent: PlayerId[] = [];
          for (const opponentId of accepted) {
            const entering = yield* tokensEntering(controller.id);
            for (let n = 0; n < entering; n++) perOpponent.push(opponentId);
          }
          if (perOpponent.length === 0) break;
          const battlefieldBefore = new Set(ctx.state.battlefield.map((permanent) => permanent.id));
          const created = yield* createTokensThatMayDevour(
            ctx,
            spec,
            perOpponent.length,
            controller.id,
            false,
            true,
          );
          for (const [index, token] of created.entries()) {
            const choice = yield* chooseEnteringAttackTarget(
              ctx,
              controller,
              source.name,
              [perOpponent[index]!],
              true,
            );
            token.tapped = true;
            token.attacking = choice.defenderId;
            token.attackingPlaneswalker = choice.planeswalkerId;
            token.statuses.push('attacking');
            queueTriggersForObject(ctx, 'entersAttacking', token);
            if (!combat.defendingPlayers.includes(choice.defenderId)) {
              combat.defendingPlayers.push(choice.defenderId);
              playerById(ctx, choice.defenderId).yieldUntilEndOfTurn = false;
            }
          }
          // "The tokens": every token the event made, a replacement's addition included.
          const extras = tokensCreatedSince(ctx, battlefieldBefore).filter(
            (token) => !created.includes(token),
          );
          yield* enterExtrasAttacking(ctx, controller, source.name, extras, accepted, true);
          const myriadCopies = [...created, ...extras];
          // "If one or more tokens are created this way, exile the tokens at end of combat": one
          // delayed trigger for every copy this instance made (CR 702.116a).
          if (myriadCopies.length > 0)
            pushGroupRemoval(ctx, source, controller.id, myriadCopies, 'exile', 'endOfCombat');
          break;
        }
        if (copyOptions.eachOpponent === true) {
          // Each opponent, in turn order from the active player, creates their own copies.
          for (const opponent of opponentsOf(ctx, controller.id)) {
            for (let i = 0; i < amountOf(effect.count); i++) {
              const entering = yield* tokensEntering(opponent.id);
              for (const token of yield* createTokensThatMayDevour(
                ctx,
                spec,
                entering,
                opponent.id,
                false,
                true,
              )) {
                if (copyOptions.goadedForRestOfGame === true)
                  addGoadRequirement(ctx, token, controller.id, true);
              }
            }
          }
          break;
        }
        // Every token each creation makes, a replacement's (Academy Manufactor's three, a
        // doubler's extra) included, is one of "those tokens" the rider applies to. "Create N
        // copies" (squad's "for each time") is one creation event, so the tokens enter together
        // and "whenever one or more tokens enter" triggers once.
        let entering = 0;
        for (let i = 0; i < amountOf(effect.count); i++)
          entering += yield* tokensEntering(creator.id);
        const battlefieldBeforeCopies = new Set(ctx.state.battlefield.map((perm) => perm.id));
        const madeCopies = yield* createTokensThatMayDevour(
          ctx,
          spec,
          entering,
          creator.id,
          copyOptions.tapped === true,
          true,
        );
        // "Those tokens" include a replacement's additions (Queen Allenal's Soldier, CR 614.1c).
        const eventTokens = [
          ...madeCopies,
          ...tokensCreatedSince(ctx, battlefieldBeforeCopies).filter(
            (token) => !madeCopies.includes(token),
          ),
        ];
        // They attack only during combat, under the attacking player's control (CR 506.3b).
        if (copyOptions.attacking === true && controller.id === ctx.state.currentTurnPlayer)
          yield* enterExtrasAttacking(
            ctx,
            controller,
            source.name,
            eventTokens,
            opponentsOf(ctx, controller.id)
              .filter(
                (player) =>
                  !player.hasLost &&
                  (copyOptions.attackedPlayer !== true || player.id === scope.attackedPlayerId),
              )
              .map((player) => player.id),
            true,
          );
        // "Exile that token at the beginning of the next end step" (Stormsplitter) follows it.
        createdThisResolutionEvent.push(...eventTokens);
        for (const token of madeCopies) {
          if (copyOptions.goadedForRestOfGame === true)
            addGoadRequirement(ctx, token, controller.id, true);
          if (copyOptions.sacrificeAt !== undefined) {
            const upkeep = copyOptions.sacrificeAt === 'nextUpkeep';
            ctx.state.delayedTriggers.push({
              id: `dt-${ctx.state.nextObjectNum++}`,
              sourceCardId: source.cardId,
              sourceOracleId: source.oracleId,
              controllerId: source.controllerId,
              targetId: token.cardId,
              when: upkeep ? 'upkeep' : 'endStep',
              expiry: upkeep ? 'onFire' : 'endStep',
              ability: {
                kind: 'triggered',
                targets: [],
                effects: [{ op: 'sacrifice', target: 'triggerObject' }],
                description: `Sacrifice the token at the beginning of the next ${upkeep ? 'upkeep' : 'end step'}`,
              },
            });
          }
        }
        break;
      }
      case 'doublePlayerCountersTarget': {
        const t = ref(effect.target);
        const player =
          t === null ? undefined : ctx.state.players.find((candidate) => candidate.id === t);
        if (player === undefined) break;
        doubleEachPlayerCounter(ctx, source, player, controller.id);
        break;
      }
      case 'becomeCopyOf':
      case 'becomeCopyOfTarget':
      case 'becomeCopyOfChosen':
      case 'becomeCopyEach': {
        const copiedId =
          effect.op === 'becomeCopyOfChosen'
            ? (chosenReferents(effect.targetSlot)[0] ?? null)
            : ref(effect.ref);
        // "Becomes a copy of that creature" after it left: its last known copiable values
        // (CR 608.2h, 707.2), as for a token copy.
        const permanent =
          (copiedId === null ? undefined : findPermanent(ctx, copiedId)) ??
          (effect.op === 'becomeCopyOf' && effect.ref === 'triggerObject'
            ? lastKnownCopiable(ctx, scope)
            : undefined);
        // The event's card (Lazav) is copied as it was, wherever it has gone since.
        const eventCard =
          effect.op === 'becomeCopyOf' && effect.ref === 'triggerObject'
            ? triggerObjectCardId
            : undefined;
        const card =
          permanent !== undefined
            ? undefined
            : eventCard !== undefined
              ? (findObjectByCardId(ctx, eventCard) as EngineCardObject | undefined)
              : ctx.state.players
                  .flatMap((player) => player.graveyard)
                  .find((candidate) => candidate.id === copiedId);
        const copied = permanent ?? card;
        if (copied === undefined) break;
        let copiers: EnginePermanent[];
        if (effect.op === 'becomeCopyEach') copiers = affectedBy(ctx, source, effect.selector);
        else if (effect.op === 'becomeCopyOf' || effect.op === 'becomeCopyOfChosen')
          copiers = ctx.state.battlefield.filter(
            (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
          );
        else {
          const copierId = ref(effect.target);
          const copier = copierId === null ? undefined : findPermanent(ctx, copierId);
          copiers = copier === undefined ? [] : [copier];
        }
        const options: ApplyCopyOptions = {
          ...effect,
          ...(effect.hasThisAbility === true ? thisCopyAbility(ctx, source, ability, effect) : {}),
          ...((effect.op === 'becomeCopyOfTarget' || effect.op === 'becomeCopyOfChosen') &&
          effect.untilNextTurn === true
            ? { untilNextTurnOf: source.controllerId }
            : {}),
        };
        // The copied permanent changes last, so that the others copy the values it had before.
        const others = copiers.filter((copier) => copier.cardId !== copied.cardId);
        const itself = copiers.filter((copier) => copier.cardId === copied.cardId);
        const leavesOutItself = effect.op === 'becomeCopyEach' && effect.other === true;
        for (const copier of leavesOutItself ? others : [...others, ...itself]) {
          const name = copier.name;
          if (permanent !== undefined)
            applyCopy(ctx, copier, permanent as EnginePermanent, options);
          else applyCopyOfCard(ctx, copier, copied as EngineCardObject, options);
          emit(ctx, 'becomeCopy', {
            source: effect.op === 'becomeCopyEach' ? name : source.name,
            target: copied.name,
            untilEot: effect.op !== 'becomeCopyOfChosen' && effect.untilEot === true,
          });
        }
        break;
      }
      case 'untapEach':
        for (const perm of massAffected(effect)) {
          untapPermanent(ctx, perm);
        }
        break;
      case 'reanimateEnchantedCardAndAttach': {
        // Intervening if (CR 603.4): only while this Aura is still on the battlefield.
        const aura = sourcePermanent();
        if (aura === undefined) break;
        const cardId = aura.attachedTo;
        // It loses "enchant creature card in a graveyard" either way.
        aura.reanimatedHostId = null;
        const card =
          cardId === null
            ? undefined
            : ctx.state.players.flatMap((p) => p.graveyard).find((c) => c.id === cardId);
        if (card === undefined) break;
        const def = getDefByOracleId(ctx, card.oracleId, card.name);
        if (!def.types.includes('Creature')) break;
        emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        const moved = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: controller.id,
        });
        const creature =
          moved === null ? undefined : ctx.state.battlefield.find((p) => p.id === moved.id);
        if (creature === undefined) break;
        aura.reanimatedHostId = creature.id;
        // A creature with protection from the Aura's color returns but can't be enchanted by it
        // (CR 702.16c): the Aura stays unattached, state-based actions put it into the graveyard
        // (CR 704.5m), and the leave trigger below makes that creature's controller sacrifice it.
        if (!hasProtectionFrom(ctx, creature, computeCharacteristics(ctx, aura))) {
          aura.attachedTo = creature.id;
          aura.timestamp = ctx.state.nextTimestamp++;
          emit(ctx, 'attach', { equipment: aura.name, to: creature.name });
        }
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: aura.cardId,
          sourceOracleId: aura.oracleId,
          controllerId: controller.id,
          targetId: aura.cardId,
          targetObjectId: aura.id,
          when: 'leavesBattlefield',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'sacrificeRememberedPermanent', objectId: creature.id }],
            description: `${creature.name}'s controller sacrifices it`,
          },
          expiry: 'onFire',
        });
        break;
      }
      case 'sacrificeRememberedPermanent': {
        const perm = ctx.state.battlefield.find((p) => p.id === effect.objectId);
        if (perm !== undefined)
          yield* moveObject(ctx, perm, { zone: 'graveyard', reason: 'sacrifice' });
        break;
      }
      case 'attackingOpponentUntapsNonland': {
        const attacker = scope.eventPlayerId;
        if (attacker === undefined || attacker === controller.id) break;
        for (const perm of ctx.state.battlefield) {
          if (perm.controllerId !== attacker) continue;
          if (computeCharacteristics(ctx, perm).types.includes('Land')) continue;
          untapPermanent(ctx, perm);
        }
        break;
      }
      case 'untapBoundIf': {
        if (!(yield* resolveCondition(ctx, effect.condition, source, source.name))) break;
        const bound = effectBindings.get(effect.binding);
        // Validation requires an earlier bind in this list, and a search that finds nothing
        // still binds `[]`, so an unset binding is an engine bug (ADR 0034 decision 2).
        if (bound === undefined)
          throw new EngineInvariantError(
            'resolve.untapBoundIf',
            `${source.name}: binding "${effect.binding}" was never set`,
          );
        for (const cardId of bound) {
          const permanent = ctx.state.battlefield.find((candidate) => candidate.cardId === cardId);
          if (permanent !== undefined) untapPermanent(ctx, permanent);
        }
        break;
      }
      case 'gainControl': {
        const duration = resolveControlChangeDuration(ctx, source, effect.duration);
        if (duration === null) break;
        // CR 611.2c: the affected set is frozen BEFORE anything changes hands — taking a
        // creature can change what the selector would match next (controller-dependent power,
        // "creatures you control" scoping), and the untap/haste riders apply to that same
        // frozen set, not to whatever matches afterwards.
        const fromId = effect.controlledBy === undefined ? undefined : ref(effect.controlledBy);
        const affected = affectedBy(ctx, source, effect.selector).filter(
          (perm) => fromId === undefined || perm.controllerId === fromId,
        );
        for (const perm of affected) {
          const change = perm.controllerId !== source.controllerId;
          changeController(ctx, perm, source.controllerId, duration);
          if (change)
            emit(ctx, 'gainControl', {
              source: source.name,
              target: perm.name,
              newController: source.controllerId,
            });
        }
        if (effect.untap === true) {
          for (const perm of affected) untapPermanent(ctx, perm);
          emit(ctx, 'untap', {
            source: source.name,
            objects: affected.map((perm) => ({
              id: perm.id,
              name: perm.faceDown ? 'Face-down permanent' : perm.name,
            })),
          });
        }
        if (effect.grantHaste === true) {
          for (const perm of affected) {
            ctx.state.effects.push({
              id: `eff-${ctx.state.nextObjectNum++}`,
              sourceId: source.cardId,
              description: `${perm.name} gains haste until end of turn`,
              targetCardIds: [perm.cardId],
              targetObjectIds: [perm.id],
              kind: 'grantKeyword',
              keyword: 'haste',
              timestamp: ctx.state.nextTimestamp++,
            });
            emit(ctx, 'grantKeyword', {
              source: source.name,
              target: perm.name,
              keyword: 'haste',
            });
          }
        }
        break;
      }
      case 'graveyardToBattlefield': {
        // CR 400.7e / 603.6c: a death trigger can find its first public destination,
        // including an opponent-owned card. Leaving that incarnation ends the exception.
        const eventBinding =
          scope.eventObjectDestinationId ?? scope.triggerObjectId ?? scope.eventObjectId;
        const cardObj =
          effect.target === 'triggerObject'
            ? triggerObjectCardId === undefined
              ? undefined
              : eventBinding === undefined
                ? ctx.state.players
                    .flatMap((player) => player.graveyard)
                    .find((card) => card.cardId === triggerObjectCardId)
                : (() => {
                    const id = movedReferent(eventBinding);
                    return id === null ? undefined : findCardInAnyGraveyard(ctx, id);
                  })()
            : (() => {
                const t = ref(effect.target);
                // The target may be a permanent card in ANY player's graveyard, not just the
                // ability's controller's own (`cardInGraveyard`'s `graveyardOwnerScope: 'any'`
                // already offers candidates from every graveyard at the targeting step).
                return t === null ? undefined : findCardInAnyGraveyard(ctx, t);
              })();
        // Left the graveyard between announcement and resolution (CR 608.2b) — `ref` already
        // re-checked legality via `graveyardTargets`, so this is the "gone" case, not a bug.
        if (cardObj === undefined) break;
        if (!isPermanentCard(getDefByOracleId(ctx, cardObj.oracleId, cardObj.name))) break;
        emit(ctx, 'graveyardToBattlefield', { target: cardObj.name, source: source.name });
        const candidate = cardZoneCandidate(ctx, cardObj, source.controllerId);
        const extraCounter =
          (effect.counterIfCreature === true && candidate.types.includes('Creature')) ||
          (effect.counterIfMatching !== undefined &&
            selectMatches(candidate, effect.counterIfMatching, source));
        const entered = yield* moveObject(ctx, cardObj, {
          zone: 'battlefield',
          controllerId: effect.under === 'owner' ? cardObj.ownerId : source.controllerId,
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(effect.withCounter !== undefined && { withCounters: { [effect.withCounter]: 1 } }),
          ...(effect.entersWith !== undefined && {
            withCounters: Object.fromEntries(
              effect.entersWith.map(({ counter, count }) => [counter, count]),
            ),
          }),
          ...(extraCounter ? { withCounters: { '+1/+1': 1 } } : {}),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
        });
        if (effect.attacking === true)
          yield* entersAttacking(ctx, controller, source.name, entered);
        if (effect.gainsHaste === true && entered !== null && entered.zone === 'battlefield')
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${entered.name} gains haste`,
            targetCardIds: [entered.cardId],
            targetObjectIds: [entered.id],
            kind: 'grantKeyword',
            keyword: 'haste',
            duration: 'permanent',
            timestamp: ctx.state.nextTimestamp++,
          });
        if (effect.stay !== undefined && entered !== null)
          applyTemporaryStay(ctx, source, entered, effect.stay);
        if (effect.then !== undefined && entered?.zone === 'battlefield')
          ctx.state.pendingTriggers.push({
            controllerId: source.controllerId,
            sourceCardId: source.cardId,
            ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
            sourceOracleId: source.oracleId,
            sourceName: source.name,
            ability: effect.then,
            triggerObjectCardId: entered.cardId,
            scope: { eventObjectId: entered.id },
          });
        const after = effect.thenCounters;
        const there =
          after === undefined || entered === null ? undefined : findPermanent(ctx, entered.id);
        if (
          after !== undefined &&
          there !== undefined &&
          (after.matching === undefined || matchesSelector(ctx, there, after.matching, source))
        )
          yield* addCounters(ctx, source, there, after.counter, after.count);
        break;
      }
      case 'reanimateAndLoseLife': {
        const t = ref(effect.target);
        const cardObj = t === null ? undefined : findCardInAnyGraveyard(ctx, t);
        // Left the graveyard between announcement and resolution (CR 608.2b) — the "gone" case,
        // not a bug. No life loss either: nothing was actually reanimated.
        if (cardObj === undefined) break;
        const manaValue = spellManaValue(
          getDefByOracleId(ctx, cardObj.oracleId, cardObj.name),
          undefined,
        );
        emit(ctx, 'graveyardToBattlefield', { target: cardObj.name, source: source.name });
        yield* moveObject(ctx, cardObj, { zone: 'battlefield', controllerId: source.controllerId });
        loseLife(ctx, controller, manaValue);
        break;
      }
      case 'castTargetFromGraveyardFree': {
        // CR 608.2g: cast while this ability resolves, so timing permissions don't apply; the
        // card must still be in its owner's graveyard (CR 608.2b already checked the target).
        const t = ref(effect.target);
        if (t === null) break;
        // An opponent's graveyard counts when the target named one (Memory Plunder).
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((candidate) => candidate.id === t);
        if (card === undefined || !freeCardIsCastable(ctx, card, controller.id)) break;
        // An optional trigger asked "you may" already; only a bare "you may cast" asks here.
        const choice =
          effect.optional !== true
            ? { index: 0 }
            : yield {
                decisionType: 'general',
                player: controller.id,
                prompt: `${source.name}: cast ${card.name} without paying its mana cost?`,
                options: [
                  plainOption({
                    type: 'castFree',
                    description: `Cast ${card.name} for free`,
                    verb: 'Cast',
                  }),
                  plainOption({
                    type: 'decline',
                    description:
                      card.ownerId === controller.id
                        ? 'Leave the card in your graveyard'
                        : "Leave the card in its owner's graveyard",
                    verb: 'Decline',
                    role: 'decline',
                  }),
                ],
              };
        if (choice.index === 0)
          yield* resolveFreeCard(
            ctx,
            card,
            controller.id,
            Infinity,
            0,
            undefined,
            effect.exileInstead === 'instantOrSorcery'
              ? getDefByOracleId(ctx, card.oracleId, card.name).types.some(
                  (type) => type === 'Instant' || type === 'Sorcery',
                )
                ? true
                : undefined
              : effect.exileInstead,
          );
        break;
      }
      case 'grantFlashbackUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((candidate) => candidate.id === t);
        if (card === undefined) break;
        (ctx.state.temporaryFlashback ??= {})[card.cardId] = true;
        emit(ctx, 'gainsFlashback', { card: card.name, source: source.name });
        break;
      }
      case 'grantEmbalmUntilEot': {
        const t = ref(effect.target);
        const card = t === null ? undefined : findCardInAnyGraveyard(ctx, t);
        // With no mana cost there is no embalm cost to pay (CR 118.6).
        const cost =
          card === undefined ? null : getDefByOracleId(ctx, card.oracleId, card.name).manaCost;
        if (card === undefined || cost === null) break;
        ctx.state.temporaryGraveyardAbilities[card.cardId] = [
          ...(ctx.state.temporaryGraveyardAbilities[card.cardId] ?? []),
          embalmAbility('embalm', cost, `Embalm ${describeManaCost(cost)}`),
        ];
        emit(ctx, 'gainsEmbalm', { card: card.name, source: source.name });
        break;
      }
      case 'grantEscapeUntilEotEach':
        for (const card of controller.graveyard) {
          if (
            !selectMatches(cardZoneCandidate(ctx, card, controller.id), effect.selector, {
              cardId: source.cardId,
              controllerId: source.controllerId,
            })
          )
            continue;
          const casts = (ctx.state.temporaryGraveyardCasts ??= {});
          // The same escape twice is the same choice twice.
          if (casts[card.cardId] !== undefined) continue;
          casts[card.cardId] = [
            {
              kind: 'nonMana',
              from: 'graveyard',
              manaCost: effect.cost,
              costs: [{ kind: 'exileOtherCardsFromGraveyard', count: effect.exileOthers }],
              escaped: true,
              description: `Escape ${describeManaCost(effect.cost)}`,
            },
          ];
        }
        emit(ctx, 'gainsEscape', { source: source.name });
        break;
      case 'castFromGraveyardByForagingUntilEot':
        (ctx.state.forageCastsThisTurn ??= []).push({
          playerId: controller.id,
          filter: effect.filter,
          entersWithCounter: effect.entersWithCounter,
        });
        break;
      case 'grantFlashbackUntilEotEach': {
        // "Each instant and sorcery card in your graveyard": the cards there now (CR 611.2c).
        for (const card of controller.graveyard) {
          if (
            !selectMatches(cardZoneCandidate(ctx, card, controller.id), effect.selector, {
              cardId: source.cardId,
              controllerId: source.controllerId,
            })
          )
            continue;
          (ctx.state.temporaryFlashback ??= {})[card.cardId] = true;
          emit(ctx, 'gainsFlashback', { card: card.name, source: source.name });
        }
        break;
      }
      case 'graveyardToLibraryTop':
      case 'graveyardToLibraryBottom': {
        const t = ref(effect.target);
        if (t === null) break;
        const card = findObjectById(ctx, t);
        if (card !== undefined)
          yield* moveObject(ctx, card, {
            zone: 'library',
            libraryPosition: effect.op === 'graveyardToLibraryTop' ? 'top' : 'bottom',
          });
        break;
      }
      case 'graveyardToHand': {
        const t = ref(effect.target);
        if (t === null) break;
        // "… or exiled card with flashback you own" (Sorceress's Schemes).
        const cardObj =
          findCardInAnyGraveyard(ctx, t) ?? ctx.state.exile.find((card) => card.id === t);
        if (cardObj === undefined) break;
        emit(ctx, 'graveyardToHand', { target: cardObj.name, source: source.name });
        if (effect.sameNameCards === true) {
          const others = playerById(ctx, cardObj.ownerId).graveyard.filter(
            (card) => card !== cardObj && card.name === cardObj.name,
          );
          yield* moveObjects(ctx, [cardObj, ...others], { zone: 'hand' });
          break;
        }
        yield* moveObject(ctx, cardObj, { zone: 'hand' });
        break;
      }
      case 'returnToHand': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm !== undefined && effect.sameNameAlso !== undefined) {
          const group = sameNameGroup(ctx, perm, effect.sameNameAlso);
          for (const each of group)
            emit(ctx, 'returnToHand', { target: each.name, source: source.name });
          yield* moveObjects(ctx, group, { zone: 'hand' });
          break;
        }
        if (perm !== undefined) {
          const controlled = perm.controllerId === controller.id;
          emit(ctx, 'returnToHand', { target: perm.name, source: source.name });
          yield* moveObject(ctx, perm, { zone: 'hand' });
          if (controlled && effect.ifYouControlled !== undefined)
            yield* executeAbility(
              ctx,
              source,
              { ...ability, effects: effect.ifYouControlled },
              targets,
              triggerObjectCardId,
              extraScope,
              countTargets,
              divisionAmounts,
            );
          break;
        }
        const stackIndex = ctx.state.stack.findIndex(
          (entry) => entry.id === t && entry.kind === 'spell',
        );
        const stackEntry = stackIndex < 0 ? undefined : ctx.state.stack[stackIndex];
        if (stackEntry?.card === null || stackEntry?.card === undefined) break;
        ctx.state.stack.splice(stackIndex, 1);
        emit(ctx, 'returnToHand', { target: stackEntry.card.name, source: source.name });
        // A flashback spell is exiled whenever it would leave the stack (CR 702.34a).
        yield* moveObject(ctx, stackEntry.card, {
          zone: stackEntry.exileOnResolution === true ? 'exile' : 'hand',
        });
        break;
      }
      case 'returnOneToHand': {
        const candidates = affectedBy(ctx, source, effect.selector);
        if (candidates.length === 0) break;
        let selected = candidates[0]!;
        if (candidates.length > 1) {
          const choice = yield {
            decisionType: 'general',
            player: source.controllerId,
            prompt: `${source.name}: choose a permanent to return to its owner’s hand`,
            presentationSource: presentedSource(ctx, source),
            options: candidates.map((perm) =>
              cardOption(ctx, perm, {
                viewerId: source.controllerId,
                type: 'choose',
                description: `Return ${perm.name} to its owner’s hand`,
                payload: perm.id,
                verb: 'Return',
                role: 'affirm',
              }),
            ),
          };
          selected = optionAt(candidates, choice, 'resolve.returnOneToHand');
        }
        emit(ctx, 'returnToHand', { target: selected.name, source: source.name });
        const { ifReturned } = effect;
        const matched =
          ifReturned !== undefined && matchesSelector(ctx, selected, ifReturned.filter, source);
        yield* moveObject(ctx, selected, { zone: 'hand' });
        if (matched) yield* runWith(ifReturned.then);
        break;
      }
      case 'sacrificeSelfUnless': {
        // Karoo, the Lairs, Quickling, Command Bridge: returning (or tapping) a matching permanent
        // is the controller's choice even when one exists; otherwise the source is sacrificed.
        // The candidates are read now, on resolution (CR 608.2), so an Island tapped in response
        // can no longer save a Coral Atoll.
        const candidates = affectedBy(ctx, source, effect.selector);
        const self = sourcePermanent();
        // The permanent's own name: a trigger source's name carries its rules text.
        const name = self?.name ?? source.name;
        const verb = { tap: 'Tap', returnToHand: 'Return', exileWithSource: 'Exile' }[
          effect.action
        ];
        const what = {
          tap: 'tap an untapped permanent',
          returnToHand: 'return a permanent to its owner’s hand',
          exileWithSource: 'exile a permanent',
        }[effect.action];
        let chosen: EnginePermanent | undefined;
        if (candidates.length > 0) {
          const choice = yield {
            decisionType: 'general',
            player: source.controllerId,
            prompt: `${name}: ${what}, or sacrifice ${name}`,
            presentationSource: presentedSource(ctx, source),
            options: [
              ...candidates.map((perm) =>
                cardOption(ctx, perm, {
                  viewerId: source.controllerId,
                  type: 'choose',
                  description: `${verb} ${perm.name}${effect.action === 'returnToHand' ? ' to its owner’s hand' : ''}`,
                  payload: perm.id,
                  verb,
                  role: 'affirm',
                }),
              ),
              { type: 'decline', description: `Sacrifice ${name}` },
            ],
          };
          // The last option is the sacrifice; an index past it is a driver bug (ADR 0034).
          chosen =
            optionAt([...candidates, null], choice, 'resolve.sacrificeSelfUnless') ?? undefined;
        }
        if (chosen !== undefined && effect.action === 'tap') {
          chosen.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', chosen);
          emit(ctx, 'tap', { name: chosen.name, cardId: chosen.cardId }, source.controllerId);
        } else if (chosen !== undefined && effect.action === 'exileWithSource') {
          emit(ctx, 'exile', { target: chosen.name, source: name });
          const exiled = yield* moveObject(ctx, chosen, { zone: 'exile' });
          // Linked to the source that championed it (CR 607.2a), if it's still there.
          const linked = sourcePermanent();
          if (linked !== undefined && exiled !== null && exiled.zone === 'exile')
            linked.exiledWithIds = [...(linked.exiledWithIds ?? []), exiled.id];
        } else if (chosen !== undefined) {
          emit(ctx, 'returnToHand', { target: chosen.name, source: name });
          yield* moveObject(ctx, chosen, { zone: 'hand' });
        } else if (self !== undefined && self.controllerId === source.controllerId) {
          // A player sacrifices only a permanent they control (CR 701.21a): if another player
          // took the source before this resolved, declining sacrifices nothing.
          yield* moveObject(ctx, self, { zone: 'graveyard', reason: 'sacrifice' });
        }
        break;
      }
      case 'handToBattlefield': {
        yield* handToBattlefield(
          ctx,
          source,
          controller,
          effect.sharesTypeWithEachTapped === true
            ? allOf(
                effect.filter,
                ...(scope.tappedTypes ?? [[]]).map((types) => anyOf(...types.map(ofSubtype))),
              )
            : effect.filter,
          {
            ...(effect.maxManaValue === undefined ? {} : { max: amountOf(effect.maxManaValue) }),
            ...(effect.exactManaValue === undefined
              ? {}
              : { exact: amountOf(effect.exactManaValue) }),
          },
          effect.count,
          effect.tapped === true,
          effect.stay,
          effect.attacking === true,
          effect.attachSource === true,
          effect.orGraveyard === true,
          effect.attachedToTriggerObject === true
            ? ref('triggerObject')
            : effect.attachedToSource === true
              ? (sourcePermanent()?.id ?? null)
              : undefined,
        );
        break;
      }
      case 'addMana': {
        const recipientId =
          effect.player === 'eventPlayer'
            ? scope.eventPlayerId
            : effect.player === 'chosenOpponent'
              ? yield* chooseOpponentForSharedEffect(ctx, source, controller.id, 'to add mana')
              : effect.targetPlayer !== undefined
                ? ref(effect.targetPlayer)
                : controller.id;
        const recipient = ctx.state.players.find((player) => player.id === recipientId);
        if (recipient === undefined || recipient.hasLost) break;
        yield* addManaFromAbility(
          ctx,
          source,
          recipient,
          effect,
          amountOf(effect.amount),
          effect.targetPlayer === undefined ? recipient : controller,
        );
        break;
      }
      case 'goad': {
        const t = ref(effect.target);
        if (t !== null) {
          const perm = findPermanent(ctx, t);
          if (perm) {
            addGoadRequirement(ctx, perm, controller.id);
            emit(ctx, 'goad', { target: perm.name, source: source.name });
          }
        }
        break;
      }
      case 'targetPlayerMaySearchNamed': {
        const playerId = ref(effect.target);
        const searcher =
          playerId === null
            ? undefined
            : ctx.state.players.find((player) => player.id === playerId);
        if (searcher === undefined || searcher.hasLost) break;
        const outcome = yield {
          decisionType: 'general' as const,
          player: searcher.id,
          prompt: `${source.name}: search your library for a card named ${effect.name}?`,
          options: [
            plainOption({ type: 'search', description: 'Search', verb: 'Search' }),
            plainOption({
              type: 'decline',
              description: "Don't search",
              verb: 'Decline',
              role: 'decline',
            }),
          ],
        };
        if (outcome.index !== 0) break;
        yield* searchLibrary(
          ctx,
          source,
          searcher,
          { kind: 'name', value: effect.name },
          [{ zone: 'hand' }],
          false,
          true,
          true,
        );
        shuffleLibrary(ctx, searcher);
        break;
      }
      case 'addAttackRequirement': {
        // The fixed set names its object now; a selector set is read live (CR 611.2c).
        if (effect.relativeToPlayer !== undefined && ref(effect.relativeToPlayer) === null) break;
        let affects: AttackRequirementEntry['affects'] | undefined;
        if (effect.selector !== undefined)
          affects = {
            kind: 'selector',
            selector: effect.selector,
            ...(effect.relativeToPlayer !== undefined
              ? { viewpointId: ref(effect.relativeToPlayer) as unknown as PlayerId }
              : effect.relativeTo === 'activePlayer'
                ? { viewpointId: ctx.state.currentTurnPlayer }
                : effect.relativeTo === 'eventPlayer'
                  ? { viewpointId: ref('eventPlayer') as unknown as PlayerId }
                  : {}),
          };
        else {
          const targetId = effect.target === undefined ? null : ref(effect.target);
          if (targetId !== null) affects = { kind: 'objects', objectIds: [targetId] };
        }
        if (affects === undefined) break;
        const playerRef = (spec: AttackRequirementSpec): AttackRequirementRule | null => {
          if (spec.kind === 'anyAttack') return { kind: 'anyAttack' };
          const playerId =
            spec.kind === 'notPlayer' ? controller.id : (ref('eventPlayer') as unknown as PlayerId);
          return { kind: spec.kind, playerId };
        };
        const requirements = effect.requirements.flatMap((spec) => playerRef(spec) ?? []);
        const expires: AttackRequirementEntry['expires'] =
          effect.duration === 'thisTurn'
            ? { kind: 'thisTurn', turn: ctx.state.turnNumber }
            : effect.duration === 'duringTheirNextTurn'
              ? {
                  kind: 'theirNextTurn',
                  playerId:
                    affects.kind === 'selector' && affects.viewpointId !== undefined
                      ? affects.viewpointId
                      : controller.id,
                  setTurn: ctx.state.turnNumber,
                }
              : {
                  kind: effect.duration === 'untilYourNextTurn' ? 'untilNextTurn' : 'endOfNextTurn',
                  playerId: controller.id,
                  setTurn: ctx.state.turnNumber,
                };
        (ctx.state.attackRequirements ??= []).push({
          id: `ar-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          sourceCardId: source.cardId,
          affects,
          requirements,
          ...(effect.cantAttack === 'you'
            ? { restrictions: [{ kind: 'cantAttackPlayer' as const, playerId: controller.id }] }
            : effect.cantAttack === 'anyone'
              ? // Attacking is limited to an empty set of creatures.
                { restrictions: [{ kind: 'cantAttackExcept' as const, objectIds: [] }] }
              : {}),
          expires,
        });
        emit(ctx, 'attackRequirement', { source: source.name });
        break;
      }
      case 'chooseAttackersAndBlockers': {
        (ctx.state.combatChoices ??= []).push({
          id: `cc-${ctx.state.nextObjectNum++}`,
          casterId: controller.id,
          sourceCardId: source.cardId,
          turn: ctx.state.turnNumber,
          ...(effect.blocksOnly === true
            ? { blocksInCombat: ctx.state.currentCombatId ?? 'none' }
            : {}),
        });
        emit(
          ctx,
          effect.blocksOnly === true ? 'blockChoice' : 'combatChoice',
          { source: source.name },
          controller.id,
        );
        break;
      }
      case 'cantBlockThisTurnRule': {
        (ctx.state.blockRestrictions ??= []).push({
          id: `br-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          objectIds: [],
          selector: effect.selector,
          sourceCardId: source.cardId,
          expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
        });
        emit(ctx, 'cantBlockThisTurn', { source: source.name });
        break;
      }
      case 'cantAttackOrBlockThisTurn': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent === undefined) break;
        const expires = { kind: 'thisTurn' as const, turn: ctx.state.turnNumber };
        (ctx.state.attackRequirements ??= []).push({
          id: `ar-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          sourceCardId: source.cardId,
          affects: { kind: 'objects', objectIds: [permanent.id] },
          requirements: [],
          // Attacking is limited to an empty set of creatures: this one can't attack at all.
          restrictions: [{ kind: 'cantAttackExcept', objectIds: [] }],
          expires,
        });
        (ctx.state.blockRestrictions ??= []).push({
          id: `br-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          objectIds: [permanent.id],
          expires,
        });
        emit(ctx, 'cantAttackOrBlockThisTurn', { source: source.name, target: permanent.name });
        break;
      }
      case 'removeTargetFromCombat': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent === undefined) break;
        removeFromCombat(ctx, permanent);
        emit(ctx, 'removedFromCombat', { source: source.name, count: 1 });
        if (effect.untap === true) untapPermanent(ctx, permanent);
        break;
      }
      case 'cantBeBlockedExceptByThisTurn': {
        const target = effect.target === undefined ? null : ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        const attackers =
          effect.selector === undefined
            ? permanent === undefined
              ? []
              : [permanent]
            : affectedBy(ctx, source, effect.selector);
        if (attackers.length === 0) break;
        (ctx.state.blockRestrictions ??= []).push({
          id: `br-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          objectIds: [],
          attackerIds: attackers.map((perm) => perm.id),
          onlyBy: effect.onlyBy,
          sourceCardId: source.cardId,
          expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
        });
        for (const perm of attackers)
          emit(ctx, 'cantBeBlockedExceptBy', { source: source.name, target: perm.name });
        break;
      }
      case 'spellCantBeCountered': {
        const entry = ctx.state.stack.find((candidate) => candidate.id === ref(effect.target));
        if (entry === undefined) break;
        entry.cantBeCountered = true;
        emit(ctx, 'cantBeCountered', { source: source.name, target: entry.description });
        break;
      }
      case 'nextSpellCantBeCountered':
        if (effect.filter !== undefined)
          (ctx.state.nextMatchingSpellUncounterable ??= []).push({
            playerId: controller.id,
            filter: effect.filter,
            ...(effect.withCounter === undefined ? {} : { withCounter: effect.withCounter }),
          });
        else (ctx.state.nextSpellUncounterable ??= {})[controller.id] = ctx.state.turnNumber;
        emit(ctx, 'nextSpellCantBeCountered', { source: source.name }, controller.id);
        break;
      case 'phaseOutTarget': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent !== undefined)
          phaseOutPermanents(ctx, [permanent.id], permanent.controllerId);
        break;
      }
      case 'cantBlockEach': {
        const objectIds = selectPermanents(ctx, effect.selector, {
          cardId: source.cardId,
          controllerId: controller.id,
        }).map((perm) => perm.id);
        (ctx.state.blockRestrictions ??= []).push({
          id: `br-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          objectIds,
          expires: {
            kind: 'untilNextTurn',
            playerId: controller.id,
            setTurn: ctx.state.turnNumber,
          },
        });
        break;
      }
      case 'limitAttacksToNearestOpponent': {
        // "The last chosen direction" is this Teyo's own latest choice: it replaces what this
        // object made before, while another Teyo (or this card back as a new object) makes an
        // effect of its own, and disagreeing effects can leave no legal attack.
        const sourceObjectId = source.id ?? source.cardId;
        ctx.state.attackDirections = (ctx.state.attackDirections ?? []).filter(
          (entry) => entry.sourceObjectId !== sourceObjectId,
        );
        ctx.state.attackDirections.push({
          id: `ad-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          sourceObjectId,
          direction: effect.direction,
          expires: {
            kind: 'untilNextTurn',
            playerId: controller.id,
            setTurn: ctx.state.turnNumber,
          },
        });
        break;
      }
      case 'attackLifeTaxUntilYourNextTurn':
        (ctx.state.attackLifeTaxes ??= []).push({
          id: `alt-${ctx.state.nextObjectNum++}`,
          controllerId: controller.id,
          amount: effect.amount,
          expires: {
            kind: 'untilNextTurn',
            playerId: controller.id,
            setTurn: ctx.state.turnNumber,
          },
        });
        break;
      case 'chooseOpponentForSource': {
        const opponents = opponentsOf(ctx, controller.id);
        if (opponents.length === 0) break;
        let chosen = opponents[0] as (typeof opponents)[number];
        if (opponents.length > 1) {
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `${source.name}: choose an opponent`,
            // No `payload`: a player is not an on-screen source the web UI can focus, so the
            // choice is read back by index and shown as one "Choose" button per player.
            options: opponents.map((opponent) =>
              playerOption(opponent.id, opponent.id, {
                type: 'choosePlayer',
                description: opponent.id,
                verb: 'Choose',
              }),
            ),
          };
          chosen = optionAt(opponents, outcome, 'resolve.chooseOpponentForSource');
        }
        // Only the permanent itself remembers it: a Stalker that has left has nothing to store on,
        // and the same card back as a new object is not the one whose trigger this is (CR 400.7).
        const holder = ctx.state.battlefield.find((perm) =>
          source.id !== undefined ? perm.id === source.id : perm.cardId === source.cardId,
        );
        if (holder !== undefined) holder.chosenOption = chosen.id;
        emit(ctx, 'chooseOpponent', { source: source.name, player: chosen.id });
        break;
      }
      case 'removeAttackersFromCombat': {
        const removed = ctx.state.battlefield.filter((perm) => perm.attacking !== null);
        for (const perm of removed) {
          removeFromCombat(ctx, perm);
          if (effect.untap === true) untapPermanent(ctx, perm);
        }
        emit(ctx, 'removedFromCombat', { source: source.name, count: removed.length });
        if (effect.thenCombat === undefined) break;
        const combatId = `ec-${ctx.state.nextObjectNum++}`;
        ctx.state.extraCombats.unshift({
          id: combatId,
          after: ctx.state.phase,
          controllerId: controller.id,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId,
          sourceName: source.name,
        });
        if (removed.length > 0)
          (ctx.state.attackRequirements ??= []).push({
            id: `ar-${ctx.state.nextObjectNum++}`,
            controllerId: controller.id,
            sourceCardId: source.cardId,
            affects: { kind: 'objects', objectIds: removed.map((perm) => perm.id) },
            requirements: [{ kind: 'anyAttack' }],
            restrictions: [{ kind: 'cantAttackPlayer', playerId: controller.id }],
            expires: { kind: 'combat', combatId },
          });
        break;
      }
      case 'forceAttack': {
        const targetId = ref(effect.target);
        const perm = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (perm !== undefined) perm.mustAttackThisTurn = true;
        break;
      }
      case 'forceAttackEach':
        for (const perm of selectPermanents(ctx, effect.selector, {
          cardId: source.cardId,
          controllerId: controller.id,
        })) {
          perm.mustAttackThisTurn = true;
        }
        break;
      case 'doublePowerTarget': {
        const targetId = ref(effect.target);
        const perm = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (perm !== undefined) {
          // Doubling N times adds the power 2^N - 1 times over (CR 701.10b).
          const times = effect.times === undefined ? 1 : Math.max(0, amountOf(effect.times));
          const now = computeCharacteristics(ctx, perm);
          const currentPower = now.power * (2 ** times - 1);
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `Double power of ${perm.name}`,
            targetCardIds: [perm.cardId],
            kind: 'ptDelta',
            power: currentPower,
            toughness: effect.toughness === true ? now.toughness : 0,
            timestamp: ctx.state.nextTimestamp++,
          });
        }
        break;
      }
      case 'doublePower': {
        for (const perm of ctx.state.battlefield) {
          if (
            selectMatches(
              candidateOf(ctx, perm, computeCharacteristics(ctx, perm)),
              effect.selector,
              { cardId: source.cardId, controllerId: source.controllerId },
            )
          ) {
            const currentPower = computeCharacteristics(ctx, perm).power;
            ctx.state.effects.push({
              id: `eff-${ctx.state.nextObjectNum++}`,
              sourceId: source.cardId,
              description: `Double power of ${perm.name}`,
              targetCardIds: [perm.cardId],
              kind: 'ptDelta',
              power: currentPower,
              toughness: 0,
              timestamp: ctx.state.nextTimestamp++,
            });
          }
        }
        break;
      }
      case 'drawUpTo': {
        const currentHand = controller.hand.length;
        const diff = effect.count - currentHand;
        if (diff > 0) {
          yield* drawCards(ctx, controller, diff);
        }
        break;
      }
      case 'eachPlayerMayDraw': {
        // Everyone chooses in turn order first, then the cards are drawn (CR 101.4).
        const drawers: EnginePlayerState[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost) continue;
          if (effect.exceptEventPlayer === true && player.id === scope.eventPlayerId) continue;
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: `${source.name}: draw a card?`,
            options: [
              plainOption({
                type: 'draw',
                description: 'Draw a card',
                verb: 'Draw',
                role: 'affirm',
              }),
              plainOption({
                type: 'decline',
                description: 'Do not draw',
                verb: 'Decline',
                role: 'decline',
              }),
            ],
          };
          if (outcome.index === 0) drawers.push(player);
        }
        const drew: EnginePlayerState[] = [];
        for (const player of drawers) {
          const before = player.cardsDrawnThisTurn;
          yield* drawCards(ctx, player, 1);
          if (player.cardsDrawnThisTurn > before) drew.push(player);
        }
        if (effect.drewGainLife !== undefined) {
          const amount = amountOf(effect.drewGainLife);
          yield* gainLifeForPlayers(
            ctx,
            drew.map((player) => ({ player, amount })),
          );
        }
        break;
      }
      case 'exileChosenPlayersGraveyards': {
        const chosen = new Set(chosenReferents(effect.targetSlot));
        yield* moveObjects(
          ctx,
          ctx.state.players.flatMap((player) => (chosen.has(player.id) ? player.graveyard : [])),
          { zone: 'exile' },
        );
        break;
      }
      case 'targetPlayerExilesFromGraveyard': {
        const playerId = ref(effect.target);
        const player = ctx.state.players.find((candidate) => candidate.id === playerId);
        if (player === undefined || player.hasLost) break;
        const card = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${source.name}: exile a card from your graveyard.`,
          cards: player.graveyard,
          type: 'exile',
          verb: 'Exile',
        });
        if (card === null) break;
        emit(ctx, 'exile', { player: player.id, name: card.name, cardId: card.cardId }, player.id);
        yield* moveObject(ctx, card, { zone: 'exile' });
        break;
      }
      case 'shuffleTargetIntoLibrary': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target === undefined) break;
        const owner = playerById(ctx, target.ownerId);
        const manaValue = permanentManaValue(ctx, target);
        yield* moveObject(ctx, target, { zone: 'library', libraryPosition: 'top' });
        shuffleLibrary(ctx, owner);
        if (effect.ownerDraws !== undefined) yield* drawCards(ctx, owner, effect.ownerDraws);
        if (effect.ownerDiscovers === true)
          yield* discover(ctx, { ...source, controllerId: owner.id }, owner.id, manaValue);
        if (effect.ownerThen !== undefined)
          yield* runWith(effect.ownerThen, { eventPlayerId: owner.id });
        break;
      }
      case 'eventPlayerMayDraw': {
        const eventPlayerId = ref('eventPlayer') as unknown as PlayerId | null;
        const drawer = ctx.state.players.find((player) => player.id === eventPlayerId);
        if (drawer === undefined || drawer.hasLost) break;
        const outcome = yield {
          decisionType: 'general',
          player: drawer.id,
          prompt: `${source.name}: draw a card?`,
          options: [
            plainOption({ type: 'draw', description: 'Draw a card', verb: 'Draw', role: 'affirm' }),
            plainOption({
              type: 'decline',
              description: 'Do not draw',
              verb: 'Decline',
              role: 'decline',
            }),
          ],
        };
        if (outcome.index !== 0) break;
        // "If they do" means a card was actually drawn: an attempt on an empty library, or a draw
        // replaced by something else, is not drawing one (CR 121.3, 614.6).
        const drawnBefore = drawer.cardsDrawnThisTurn;
        yield* drawCards(ctx, drawer, 1);
        if (drawer.cardsDrawnThisTurn === drawnBefore) break;
        yield* executeAbility(
          ctx,
          source,
          { ...ability, effects: effect.then },
          targets,
          triggerObjectCardId,
          extraScope,
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'drawUpToN': {
        const drawingPlayer = drawRecipient(effect.player);
        // A player may choose any permitted number even when their library has fewer cards.
        // Drawing from an empty library is a legal attempt whose loss is handled by the next SBA.
        const options = Array.from({ length: effect.count + 1 }, (_, amount) =>
          valueOption(amount, `Draw ${amount} card${amount === 1 ? '' : 's'}`, {
            type: 'drawUpTo',
            description: `Draw ${amount} card${amount === 1 ? '' : 's'}`,
            verb: 'Draw',
          }),
        );
        const outcome = yield {
          decisionType: 'general',
          player: drawingPlayer.id,
          prompt: `${source.name}: draw up to ${counted(effect.count, 'card')}. Choose an amount.`,
          options,
        };
        yield* drawCards(ctx, drawingPlayer, outcome.index);
        break;
      }
      case 'mayPayEnergyUpTo': {
        const max = Math.min(Math.max(0, Math.floor(amountOf(effect.max))), controller.energy);
        const options = [
          plainOption({ type: 'decline', description: 'Pay no energy', verb: 'Decline' }),
          ...Array.from({ length: Math.max(0, max - effect.min + 1) }, (_, offset) => {
            const amount = effect.min + offset;
            return valueOption(amount, `Pay ${amount} energy`, {
              type: 'payEnergy',
              description: `Pay ${amount} energy`,
              verb: 'Pay',
            });
          }),
        ];
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose how much energy to pay.`,
          options,
        };
        const paid = outcome.index === 0 ? 0 : effect.min + outcome.index - 1;
        if (paid > 0) {
          controller.energy -= paid;
          emit(ctx, 'energy', { amount: -paid, total: controller.energy }, controller.id);
        }
        scope.energyPaid = paid;
        if (paid > 0 && effect.then !== undefined) {
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            { ...scope },
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'mayPayManaAndSacrificeSource': {
        const found = sourcePermanent();
        const self = found?.controllerId === controller.id ? found : undefined;
        // The Wraith is spoken for by the sacrifice half of this cost, so no mana ability paying
        // the {3} half may sacrifice it (CR 601.2g-h: an unpayable part makes the whole illegal).
        const reserved = new Set<string>(self === undefined ? [] : [self.id]);
        const payable =
          self !== undefined &&
          canPay(
            effect.cost,
            controller.manaEntries,
            withoutReserved(ctx, manaSourcesFor(ctx, controller.id), reserved),
            allowanceFor(ctx, controller.id, { kind: 'other' }),
            controller.life,
          );
        if (!payable) break;
        const costText = describeManaCost(effect.cost);
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: pay ${costText} and sacrifice ${self.name}?`,
          options: [
            plainOption({ type: 'decline', description: 'Decline', verb: 'Decline' }),
            plainOption({
              type: 'payCost',
              description: `Pay ${costText} and sacrifice ${self.name}`,
              verb: 'Pay',
            }),
          ],
        };
        if (outcome.index !== 1) break;
        yield* payManaCost(ctx, controller, effect.cost, { kind: 'other' }, [], reserved);
        emit(ctx, 'sacrifice', { name: self.name, cardId: self.cardId }, controller.id);
        yield* moveObject(ctx, self, { zone: 'graveyard', reason: 'sacrifice' });
        yield* executeAbility(
          ctx,
          source,
          { ...ability, effects: effect.then },
          targets,
          triggerObjectCardId,
          { ...scope },
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'searchBasicsNamedLikeChosenLand': {
        const lands = ctx.state.battlefield.filter(
          (permanent) =>
            permanent.controllerId === controller.id &&
            computeCharacteristics(ctx, permanent).types.includes('Land'),
        );
        const byName = [...new Map(lands.map((land) => [land.name, land])).values()];
        if (byName.length === 0) break;
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: choose a land you control.`,
          presentationSource: presentedSource(ctx, source),
          options: byName.map((land) =>
            cardOption(ctx, land, {
              viewerId: controller.id,
              type: 'chooseLand',
              description: `Choose ${land.name}`,
              verb: 'Choose',
            }),
          ),
        };
        const chosen = optionAt(byName, outcome, 'resolve.searchBasicsNamedLikeChosenLand');
        emit(ctx, 'chosen', { name: chosen.name, source: source.name }, controller.id);
        yield* searchLibrary(
          ctx,
          source,
          controller,
          allOf(ofSupertype('Basic'), ofType('Land')),
          Array.from({ length: effect.count }, () => effect.destination),
          false,
          true,
          false,
          (card) => card.name === chosen.name,
        );
        break;
      }
      case 'mayPayEnergy': {
        const amount = Math.max(0, Math.floor(amountOf(effect.amount)));
        const canPayAmount = controller.energy >= amount;
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: pay ${amount} energy?`,
          options: [
            plainOption({ type: 'decline', description: 'Decline', verb: 'Decline' }),
            ...(canPayAmount
              ? [
                  plainOption({
                    type: 'payEnergy',
                    description: `Pay ${amount} energy`,
                    verb: 'Pay',
                  }),
                ]
              : []),
          ],
        };
        // Paying an amount of 0 is still paying (CR 118.5): Confiscation Coup takes a mana
        // value 0 permanent for no energy.
        const didPay = outcome.index === 1 && canPayAmount;
        const paid = didPay ? amount : 0;
        if (paid > 0) {
          controller.energy -= paid;
          emit(ctx, 'energy', { amount: -paid, total: controller.energy }, controller.id);
        }
        scope.energyPaid = paid;
        const consequence = didPay ? effect.then : effect.otherwise;
        if (consequence !== undefined) {
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: consequence },
            targets,
            triggerObjectCardId,
            { ...scope },
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'doublePlayerCounters':
        doubleEachPlayerCounter(ctx, source, controller, controller.id);
        break;
      case 'shuffleHandGraveyardIntoLibrary': {
        // "Shuffle into your library" puts the cards there, then shuffles the whole library
        // (CR 701.20a). Through moveObjects, a commander among them offers its owner the
        // command zone instead (CR 903.9b).
        // Timetwister: every player's cards move at once, then each library is shuffled.
        const shufflers =
          effect.players === 'each'
            ? playersInApnapOrder(ctx).filter((player) => !player.hasLost)
            : [controller];
        yield* moveObjects(
          ctx,
          shufflers.flatMap((player) => [...player.hand, ...player.graveyard]),
          { zone: 'library' },
        );
        for (const player of shufflers) shuffleLibrary(ctx, player);
        break;
      }
      case 'shuffleGraveyardIntoLibrary': {
        // An illegal player target means it does nothing (CR 608.2b).
        const shufflerId = effect.player === undefined ? controller.id : ref(effect.player);
        if (shufflerId === null) break;
        const shuffler = playerById(ctx, shufflerId);
        if (shuffler.hasLost) break;
        // The source only if it is the same object still (CR 400.7).
        const self =
          effect.withSource === true
            ? ctx.state.battlefield.find((permanent) => permanent.id === source.id)
            : undefined;
        const filter = effect.filter;
        const cards = shuffler.graveyard.filter(
          (card) =>
            filter === undefined ||
            selectMatches(
              cardZoneCandidate(
                ctx,
                card,
                shuffler.id,
                getDefByOracleId(ctx, card.oracleId, card.name),
              ),
              filter,
              { cardId: source.cardId, controllerId: controller.id },
            ),
        );
        yield* moveObjects(ctx, [...(self === undefined ? [] : [self]), ...cards], {
          zone: 'library',
        });
        shuffleLibrary(ctx, shuffler);
        if (self !== undefined && self.ownerId !== shuffler.id)
          shuffleLibrary(ctx, playerById(ctx, self.ownerId));
        if (effect.gainLifePerCard === true) {
          // A commander put into the command zone instead was not shuffled into the library.
          const shuffled = new Set(shuffler.library.map((card) => card.cardId));
          yield* gainLife(
            ctx,
            controller,
            cards.filter((card) => shuffled.has(card.cardId)).length,
          );
        }
        break;
      }
      case 'chaosWarp': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target === undefined) break;
        const owner = playerById(ctx, target.ownerId);
        yield* moveObject(ctx, target, { zone: 'library', libraryPosition: 'bottom' });
        ctx.rng.shuffle(owner.library);
        forgetLibraryTop(ctx, owner);
        const revealed = owner.library[0];
        if (revealed !== undefined) {
          emit(
            ctx,
            'revealCard',
            { player: owner.id, cardId: revealed.cardId, name: revealed.name, revealed: true },
            null,
          );
          const revealedDef = getDefByOracleId(ctx, revealed.oracleId, revealed.name);
          if (
            revealedDef.types.some((type) =>
              ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Land', 'Planeswalker'].includes(
                type,
              ),
            )
          ) {
            yield* moveObject(ctx, revealed, { zone: 'battlefield', controllerId: owner.id });
          }
        }
        break;
      }
      case 'manifestFromHand': {
        const card = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: choose a card from your hand to manifest.`,
          cards: controller.hand,
          type: 'manifest',
          verb: 'Manifest',
        });
        if (card === null) break;
        yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: controller.id,
          faceDown: true,
          manifested: true,
        });
        break;
      }
      case 'manifestTop': {
        const playerId =
          effect.player === 'eventPlayer' ? drawRecipient('eventPlayer').id : controller.id;
        const player = playerById(ctx, playerId);
        const top = player.library[0];
        if (top === undefined) break;
        yield* moveObject(ctx, top, {
          zone: 'battlefield',
          controllerId: player.id,
          faceDown: true,
          manifested: true,
        });
        break;
      }
      case 'exileFaceDownPlayable': {
        const ownerId =
          effect.library === 'eventPlayer' ? drawRecipient('eventPlayer').id : ref(effect.library);
        const owner =
          ownerId === null ? undefined : ctx.state.players.find((p) => p.id === ownerId);
        if (owner === undefined || owner.hasLost) {
          noop(ctx, 'exileFaceDownPlayable', 'targetIllegal');
          break;
        }
        const candidates =
          effect.from === 'search'
            ? searchedLibrary(ctx, controller, owner)
            : owner.library.slice(0, effect.from.look);
        const wanted = effect.count ?? 1;
        const chosenCards: EngineCardObject[] = [];
        while (chosenCards.length < wanted) {
          const chosen = yield* chooseCard(ctx, {
            player: controller.id,
            prompt:
              effect.from === 'search'
                ? `${source.name}: search ${owner.id}'s library for a card to exile face down.`
                : `${source.name}: choose a card to exile face down.`,
            cards: candidates.filter((card) => !chosenCards.includes(card)),
            type: 'exileFaceDown',
            verb: 'Exile face down',
            ...(effect.from === 'search'
              ? {
                  decline: {
                    type: 'findNothing',
                    description: 'Find nothing',
                    verb: 'Find nothing',
                  },
                }
              : {}),
          });
          if (chosen === null) break;
          chosenCards.push(chosen);
        }
        for (const chosen of chosenCards) {
          const moved = (yield* moveObject(ctx, chosen, {
            zone: 'exile',
            faceDown: true,
          })) as EngineCardObject | null;
          if (moved !== null && moved.zone === 'exile') {
            moved.playableUntilEotBy = controller.id;
            moved.playableWhileExiled = true;
            moved.faceDownVisibleTo = [controller.id];
            if (effect.castOnly) moved.castOnlyUntilEot = true;
            if (effect.anyType) moved.spendAsAnyTypeWhileExiled = true;
            // Kept by cleanup with `playableWhileExiled`.
            if (effect.anyColor === true) moved.spendAsAnyColorUntilEot = true;
          }
        }
        if (effect.from === 'search') shuffleLibrary(ctx, owner);
        else {
          const rest = candidates.filter(
            (card) => !chosenCards.includes(card) && owner.library.includes(card),
          );
          if (effect.from.rest === 'graveyard') {
            for (const card of rest) yield* moveObject(ctx, card, { zone: 'graveyard' });
          } else {
            ctx.rng.shuffle(rest);
            for (const card of rest) {
              owner.library.splice(owner.library.indexOf(card), 1);
              owner.library.push(card);
            }
          }
        }
        break;
      }
      case 'manifestDread': {
        const playerId =
          typeof effect.player === 'object'
            ? ref(effect.player)
            : effect.player === 'eventPlayer'
              ? drawRecipient('eventPlayer').id
              : controller.id;
        const player = ctx.state.players.find((entry) => entry.id === playerId);
        if (player === undefined || player.hasLost) break;
        const looked = player.library.slice(0, 2);
        if (looked.length === 0) {
          noop(ctx, 'manifestDread', 'nothingQualifies');
          break;
        }
        const chosen =
          looked.length === 1
            ? looked[0]!
            : ((yield* chooseCard(ctx, {
                player: player.id,
                prompt: `${source.name}: manifest dread — choose the card to put onto the battlefield face down; the other goes to your graveyard.`,
                cards: looked,
                type: 'manifestDread',
                verb: 'Manifest',
              })) ?? looked[0]!);
        yield* moveObject(ctx, chosen, {
          zone: 'battlefield',
          controllerId: player.id,
          faceDown: true,
          manifested: true,
        });
        let leftoverId: ObjectId | undefined;
        for (const card of looked)
          if (card !== chosen && player.library.includes(card)) {
            const moved = yield* moveObject(ctx, card, { zone: 'graveyard' });
            if (moved?.zone === 'graveyard') leftoverId = moved.id;
          }
        emit(ctx, 'manifestDread', { player: player.id, source: source.name }, player.id);
        queuePlayerTriggersForEvent(
          ctx,
          'manifestsDread',
          player.id,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          leftoverId === undefined ? {} : { leftoverId },
        );
        break;
      }
      case 'manifestTopForTargetController': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target === undefined) break;
        const player = playerById(ctx, target.controllerId);
        const top = player.library[0];
        if (top === undefined) break;
        yield* moveObject(ctx, top, {
          zone: 'battlefield',
          controllerId: player.id,
          faceDown: true,
          manifested: true,
        });
        break;
      }
      case 'opponentMayDrawOrMillThenDamage': {
        const targetId = ref(effect.target);
        const target =
          targetId === null ? undefined : ctx.state.players.find((p) => p.id === targetId);
        if (target === undefined) break;
        const cards = amountOf(effect.millCount);
        const choice = yield {
          decisionType: 'general',
          player: target.id,
          prompt:
            effect.loseLife === true
              ? `${source.name}: have ${controller.id} draw a card? Otherwise ${controller.id} mills ${cards} and you lose life equal to their total mana value.`
              : `${source.name}: have its controller draw three cards?`,
          options:
            effect.loseLife === true
              ? [
                  { type: 'draw', description: `Have ${controller.id} draw a card` },
                  { type: 'mill', description: 'Decline' },
                ]
              : [
                  { type: 'draw', description: 'Have the caster draw three cards' },
                  { type: 'mill', description: 'Decline; mill three cards and take damage' },
                ],
        };
        if (choice.index === 0) {
          yield* drawCards(ctx, controller, effect.drawCount);
        } else {
          let damage = 0;
          for (const top of millBatch(ctx, controller, cards)) {
            damage += spellManaValue(getDefByOracleId(ctx, top.oracleId, top.name), undefined);
            yield* moveObject(ctx, top, { zone: 'graveyard' });
          }
          if (effect.loseLife === true) loseLife(ctx, target, damage);
          else yield* dealDamageToObject(ctx, source, target.id, damage);
        }
        break;
      }
      case 'setMustBlockThisTurn': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target !== undefined) target.mustBlockThisTurn = true;
        break;
      }
      case 'setBlocksAnyNumberThisTurn': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target !== undefined) target.blocksAnyNumberTurn = ctx.state.turnNumber;
        break;
      }
      case 'extraCombatPhase':
        // Directly after the current phase, ahead of anything scheduled after it earlier.
        ctx.state.extraCombats.unshift({
          id: `ec-${ctx.state.nextObjectNum++}`,
          after: ctx.state.phase,
          controllerId: controller.id,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId,
          sourceName: source.name,
          ...(effect.untapYourCreatures === true ? { untapAllAtBeginning: true as const } : {}),
          ...(effect.additionalMain === true ? { additionalMain: true as const } : {}),
        });
        break;
      case 'copyCardToken': {
        const copied = yield* cardToCopy(ctx, source, controller, effect, {
          target:
            effect.targetSlot !== undefined
              ? chosenReferents(effect.targetSlot)[0]
              : effect.target === undefined
                ? undefined
                : (ref(effect.target) ?? undefined),
          discarded: triggerObjectCardId,
        });
        if (copied !== null)
          yield* runWith(
            [
              { op: 'createTokenCopyOfCostObject', count: { kind: 'const', n: 1 }, ...effect.copy },
              ...(effect.then ?? []),
            ],
            { costObject: copied },
          );
        break;
      }
      case 'eachPlayerChoosesThenDestroy':
        yield* destroySimultaneously(
          ctx,
          source,
          yield* eachPlayerChooses(ctx, source, effect),
          false,
        );
        break;
      case 'exileCreaturesForTokens':
        yield* exileCreaturesForTokens(ctx, source, effect);
        break;
      case 'extraBeginningPhase':
        ctx.state.extraCombats.unshift({
          id: `ec-${ctx.state.nextObjectNum++}`,
          after: ctx.state.phase,
          beginning: true,
          controllerId: controller.id,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId,
          sourceName: source.name,
        });
        break;
      case 'extraUpkeepStep':
        // "After this step": nothing follows a step that has already ended.
        if (ctx.state.step === 'upkeep')
          ctx.state.additionalUpkeeps = (ctx.state.additionalUpkeeps ?? 0) + 1;
        break;
      case 'endTheTurn': {
        if (effect.activePlayerMay === true) {
          const active = playerById(ctx, ctx.state.currentTurnPlayer);
          if (active.hasLost) break;
          const answer = yield {
            decisionType: 'general',
            player: active.id,
            prompt: `${source.name}: end the turn?`,
            options: [
              { type: 'accept', description: 'End the turn' },
              { type: 'decline', description: "Don't end the turn" },
            ],
          };
          if (answer.index !== 0) break;
        }
        yield* beginEndingTheTurn(ctx, source);
        break;
      }
      case 'becomeMonarch':
        ctx.state.monarchPlayerId = controller.id;
        emit(ctx, 'monarch', { player: controller.id }, controller.id);
        break;
      case 'ringTemptsYou':
        yield* ringTemptsPlayer(ctx, controller, source.name);
        break;
      case 'ventureIntoDungeon':
        yield* ventureIntoDungeon(ctx, controller, source.name, effect.dungeon);
        break;
      case 'takeInitiative': {
        const takerId = effect.player === undefined ? controller.id : ref(effect.player);
        const taker = ctx.state.players.find((player) => player.id === takerId);
        if (taker !== undefined && !taker.hasLost) takeInitiative(ctx, taker.id);
        break;
      }
      case 'drawRevealCastOneFree': {
        const held = new Set(controller.hand);
        yield* drawCards(ctx, controller, effect.count);
        const drawn = controller.hand.filter(
          (card) => !held.has(card) && card.drawnOnTurn === ctx.state.turnNumber,
        );
        for (const card of drawn) revealCard(ctx, controller.id, card);
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: cast one of the drawn cards without paying its mana cost, or decline.`,
          cards: drawn.filter((card) => freeCardIsCastable(ctx, card, controller.id)),
          type: 'castFree',
          verb: 'Cast for free',
          describe: (card) => `Cast ${card.name} without paying its mana cost`,
          decline: { type: 'decline', description: 'Cast no spell', verb: 'Done' },
        });
        if (chosen !== null) yield* resolveFreeCard(ctx, chosen, controller.id);
        break;
      }
      case 'revealTopPutOntoBattlefield':
        yield* revealTopPutOntoBattlefield(ctx, source, controller.id, effect);
        break;
      case 'rotateSourceAtUpkeep': {
        const permanent = sourcePermanent();
        const player = ctx.state.players.find(
          (entry) => entry.id === ctx.state.currentTurnPlayer && !entry.hasLost,
        );
        if (permanent === undefined || player === undefined) break;
        changeController(ctx, permanent, player.id);
        untapPermanent(ctx, permanent);
        yield* addCounters(ctx, { ...source, controllerId: player.id }, permanent, '+1/+1', 1);
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${permanent.name} gains haste until end of turn`,
          targetCardIds: [permanent.cardId],
          targetObjectIds: [permanent.id],
          kind: 'grantKeyword',
          keyword: 'haste',
          timestamp: ctx.state.nextTimestamp++,
        });
        emit(ctx, 'gainControl', {
          source: source.name,
          target: permanent.name,
          newController: player.id,
        });
        break;
      }
      case 'attackingCreaturesToOwnerLibraries':
        yield* returnToOwnerLibraryChoices(
          ctx,
          source.name,
          ctx.state.battlefield.filter(
            (permanent) =>
              permanent.attacking !== null &&
              computeCharacteristics(ctx, permanent).types.includes('Creature'),
          ),
        );
        break;
      case 'choosePermanentTypesThenSacrificeOthers': {
        const kept = new Set<ObjectId>();
        const board = ctx.state.battlefield.map((permanent) => ({
          permanent,
          types: computeCharacteristics(ctx, permanent).types,
        }));
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost) continue;
          for (const type of effect.types) {
            const picked = yield* chooseCard(ctx, {
              player: controller.id,
              prompt: `${source.name}: choose ${player.id}'s ${type.toLowerCase()} to keep`,
              cards: board
                .filter(
                  (entry) =>
                    entry.permanent.controllerId === player.id && entry.types.includes(type),
                )
                .map((entry) => entry.permanent),
              type: 'chooseCard',
              verb: 'Keep',
            });
            if (picked !== null) kept.add(picked.id);
          }
        }
        const sacrificed = board
          .filter(({ permanent, types }) => !types.includes('Land') && !kept.has(permanent.id))
          .map(({ permanent }) => permanent);
        yield* movePermanentsToGraveyard(ctx, sacrificed, 'sacrifice');
        break;
      }
      case 'druidPurification': {
        const abilityControllerId = controller.id;
        const startIndex = ctx.state.turnOrder.indexOf(abilityControllerId);
        if (startIndex < 0)
          throw new Error('engine bug: Druid choice controller is absent from turn order');
        const orderedPlayerIds = [
          ...ctx.state.turnOrder.slice(startIndex),
          ...ctx.state.turnOrder.slice(0, startIndex),
        ].filter((id) => !playerById(ctx, id).hasLost);
        const allChosen: EnginePermanent[] = [];
        for (const playerId of orderedPlayerIds) {
          const player = playerById(ctx, playerId);
          const options = ctx.state.battlefield.filter((perm) => {
            const chars = computeCharacteristics(ctx, perm);
            return (
              perm.controllerId !== abilityControllerId &&
              (chars.types.includes('Artifact') || chars.types.includes('Enchantment'))
            );
          });
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: `${source.name}: choose an artifact or enchantment ${controller.id} doesn't control to destroy, or choose none.`,
            options: [
              plainOption({ type: 'decline', description: 'Choose none', verb: 'Skip' }),
              ...options.map((perm) =>
                cardOption(ctx, perm, {
                  viewerId: player.id,
                  type: 'destroy',
                  description: `Destroy ${perm.name}`,
                  payload: perm.id,
                  verb: 'Choose',
                }),
              ),
            ],
          };
          if (outcome.index > 0) {
            const picked = options[outcome.index - 1];
            if (picked !== undefined) allChosen.push(picked);
          }
          const picked = outcome.index > 0 ? options[outcome.index - 1] : undefined;
          emit(
            ctx,
            'permanentChoice',
            {
              source: source.name,
              name: picked?.name ?? null,
              objectId: picked?.id ?? null,
            },
            player.id,
          );
        }
        const uniqueChosen: EnginePermanent[] = [];
        const seen = new Set<ObjectId>();
        for (const perm of allChosen) {
          if (seen.has(perm.id)) continue;
          seen.add(perm.id);
          const current = findPermanent(ctx, perm.id);
          if (current !== undefined) uniqueChosen.push(current);
        }
        const protectedIds = new Set(
          uniqueChosen
            .filter((perm) => hasKeyword(ctx, perm, 'indestructible'))
            .map((perm) => perm.id),
        );
        const destroyed: EnginePermanent[] = [];
        for (const perm of uniqueChosen) {
          // An umbra armor replacement earlier in this loop may already have destroyed it.
          if (!ctx.state.battlefield.includes(perm)) continue;
          if (protectedIds.has(perm.id)) {
            emit(ctx, 'destroyPrevented', { target: perm.name, source: source.name });
          } else if (!(yield* replaceDestruction(ctx, perm, false))) {
            emit(ctx, 'destroy', { target: perm.name, source: source.name });
            destroyed.push(perm);
          }
        }
        // An umbra armor replacement later in the loop may already have destroyed one of these.
        yield* movePermanentsToGraveyard(
          ctx,
          destroyed.filter((perm) => ctx.state.battlefield.includes(perm)),
        );
        break;
      }
      case 'eachPlayerMayPutCountersAndGoad':
        yield* eachPlayerMayPutCountersAndGoad(
          ctx,
          source,
          controller.id,
          effect,
          amountOf(effect.count),
        );
        break;
      case 'voteAndExileMost': {
        // The candidate set is fixed as the ability resolves (CR 611.2c) and is measured against
        // the ability's ORIGINAL controller — "each player votes for a permanent you don't
        // control". Nothing here is a target: hexproof, shroud and protection remove no option.
        const abilityControllerId = controller.id;
        const candidates = affectedBy(ctx, source, effect.selector);
        if (candidates.length === 0) break;
        const startIndex = ctx.state.turnOrder.indexOf(abilityControllerId);
        if (startIndex < 0)
          throw new Error('engine bug: vote controller is absent from turn order');
        // "Starting with you": the rotation runs from the ability controller's own turn slot, not
        // the active player's. Every living player votes — there is no "may" and no abstain — and
        // every vote is collected before anything leaves (CR 608.2c).
        const orderedPlayerIds = [
          ...ctx.state.turnOrder.slice(startIndex),
          ...ctx.state.turnOrder.slice(0, startIndex),
        ].filter((id) => !playerById(ctx, id).hasLost);
        const tally = new Map<ObjectId, number>();
        const cast: Vote[] = [];
        for (const playerId of orderedPlayerIds) {
          const votes = yield* castVotes(
            ctx,
            playerId,
            `${source.name}: vote for a permanent ${abilityControllerId} doesn't control.`,
            candidates.map((perm) =>
              cardOption(ctx, perm, {
                viewerId: playerId,
                type: 'chooseCard',
                description: `Vote for ${perm.name}`,
                verb: 'Vote',
              }),
            ),
          );
          for (const vote of votes) {
            const picked = candidates[vote]!;
            tally.set(picked.id, (tally.get(picked.id) ?? 0) + 1);
            cast.push({ voter: playerId, choice: picked.id });
            // Battlefield permanents are public information, so the vote itself is: source, voter,
            // and the exact object named. No library or hand identity is involved.
            emit(
              ctx,
              'vote',
              { source: source.name, voter: playerId, objectId: picked.id, name: picked.name },
              playerId,
            );
          }
        }
        finishVoting(ctx, abilityControllerId, cast);
        // "each permanent with the most votes or tied for most votes": counted by permanent
        // object, never by card name, so two copies of the same card are two separate candidates.
        // Zero-vote candidates cannot match — `most` is at least one. All winners leave together.
        const most = Math.max(...tally.values());
        const winners = candidates.filter((perm) => tally.get(perm.id) === most);
        yield* movePermanentsTogether(ctx, winners, { zone: 'exile' });
        break;
      }
      case 'exileTargetWithSource': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target === undefined) break;
        emit(ctx, 'exile', { target: target.name, source: source.name });
        const exiled = yield* moveObject(ctx, target, { zone: 'exile' });
        // Linked to the source object that exiled it (CR 607.2a); a replacement that sent the
        // card elsewhere means nothing was exiled with it.
        const currentSource = ctx.state.battlefield.find(
          (perm) =>
            perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
        );
        if (currentSource !== undefined && exiled !== null && exiled.zone === 'exile') {
          currentSource.exiledWithIds = [...(currentSource.exiledWithIds ?? []), exiled.id];
        }
        break;
      }
      case 'exileFromHandWithSource': {
        const candidates = controller.hand.filter(
          (card) =>
            // Card types in hand, including Biotransference's added Artifact (CR 611.3c).
            !offBattlefieldTypes(
              ctx,
              getDefByOracleId(ctx, card.oracleId, card.name).types,
              card.ownerId,
            ).some((type) => effect.excludeTypes.includes(type)),
        );
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: you may exile a card from your hand`,
          cards: candidates,
          type: 'exile',
          verb: 'Exile',
          decline: { type: 'decline', description: 'Exile nothing', verb: 'Decline' },
        });
        if (chosen === null) break;
        const exiled = yield* moveObject(ctx, chosen, { zone: 'exile' });
        // Linked to the source object that exiled it (CR 607.2a), as Duplicant's exile is.
        const currentSource = ctx.state.battlefield.find(
          (perm) =>
            perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
        );
        if (currentSource !== undefined && exiled !== null && exiled.zone === 'exile')
          currentSource.exiledWithIds = [...(currentSource.exiledWithIds ?? []), exiled.id];
        break;
      }
      case 'exileGraveyardCardWithSource': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findObjectById(ctx, targetId);
        if (target === undefined || target.zone !== 'graveyard') break;
        const types = getDefByOracleId(ctx, target.oracleId, target.name).types;
        const exiled = yield* moveObject(ctx, target, { zone: 'exile' });
        // Linked to the source object that exiled it (CR 607.2a), as Duplicant's exile is.
        const currentSource = ctx.state.battlefield.find(
          (perm) =>
            perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
        );
        if (currentSource !== undefined && exiled !== null && exiled.zone === 'exile')
          currentSource.exiledWithIds = [...(currentSource.exiledWithIds ?? []), exiled.id];
        if (effect.drawIfCardType !== undefined && types.includes(effect.drawIfCardType))
          yield* drawCards(ctx, controller, 1);
        break;
      }
      case 'exileAndManifestTarget': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target === undefined) break;
        const targetController = target.controllerId;
        emit(ctx, 'exile', { target: target.name, source: source.name });
        yield* moveObject(ctx, target, { zone: 'exile' });
        const player = playerById(ctx, targetController);
        const top = player.library[0];
        if (top === undefined) break;
        yield* moveObject(ctx, top, {
          zone: 'battlefield',
          controllerId: player.id,
          faceDown: true,
          manifested: true,
        });
        break;
      }
      case 'blinkTarget': {
        const targetId = ref(effect.target);
        const target = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (target === undefined) break;
        const targetCardId = target.cardId;
        const targetController =
          effect.returnUnder === 'owner'
            ? target.ownerId
            : effect.returnUnder === 'you'
              ? source.controllerId
              : target.controllerId;
        yield* moveObject(ctx, target, { zone: 'exile' });
        const exiled = ctx.state.exile.find((card) => card.cardId === targetCardId);
        if (exiled !== undefined)
          yield* moveObject(ctx, exiled, {
            zone: 'battlefield',
            controllerId: targetController,
            ...(effect.transformed === true ? { transformed: true as const } : {}),
            ...(effect.withCounter !== undefined && { withCounters: { [effect.withCounter]: 1 } }),
          });
        break;
      }
      case 'blinkOneCreatureYouControl': {
        const creatures = ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === source.controllerId &&
            computeCharacteristics(ctx, perm).types.includes('Creature'),
        );
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: exile a creature you control and return it to the battlefield, or choose none.`,
          options: [
            plainOption({ type: 'decline', description: 'Choose none', verb: 'Skip' }),
            ...creatures.map((perm) =>
              cardOption(ctx, perm, {
                viewerId: controller.id,
                type: 'blink',
                description: `Blink ${perm.name}`,
                payload: perm.id,
                verb: 'Blink',
              }),
            ),
          ],
        };
        const chosen = outcome.index === 0 ? undefined : creatures[outcome.index - 1];
        if (chosen !== undefined) {
          const cardId = chosen.cardId;
          const targetController = chosen.controllerId;
          yield* moveObject(ctx, chosen, { zone: 'exile' });
          const exiled = ctx.state.exile.find((card) => card.cardId === cardId);
          if (exiled !== undefined)
            yield* moveObject(ctx, exiled, { zone: 'battlefield', controllerId: targetController });
        }
        break;
      }
      case 'byResolutionCountThisTurn': {
        const counts = (ctx.state.abilityResolutionsThisTurn ??= {});
        const id = `${source.id ?? source.cardId}:${effect.key}`;
        const count = (counts[id] ?? 0) + 1;
        counts[id] = count;
        const chosen = effect.cases.find((entry) => entry.n === count)?.effects ?? effect.otherwise;
        if (chosen.length > 0) {
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: chosen },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'takeExtraTurn': {
        // Time Warp: an illegal player target means the spell does nothing (CR 608.2b).
        const takerId = effect.player === undefined ? controller.id : ref(effect.player);
        if (takerId === null) break;
        // CR 500.7: the most recently created extra turn is taken first.
        const queue = (ctx.state.extraTurns ??= []);
        const ids = (ctx.state.extraTurnIds ??= []);
        const aligned = ids.length === queue.length;
        queue.unshift(takerId);
        if (aligned) {
          lastExtraTurn = { id: `xt-${ctx.state.nextObjectNum++}`, playerId: takerId };
          ids.unshift(lastExtraTurn.id);
          if (effect.skipsUntapStep === true)
            (ctx.state.extraTurnsWithoutUntap ??= []).push(lastExtraTurn.id);
        }
        emit(ctx, 'extraTurn', { player: takerId, source: source.name }, takerId);
        break;
      }
      case 'skipNext': {
        const playerId = effect.player === undefined ? null : ref(effect.player);
        const skipping =
          effect.player !== undefined
            ? ctx.state.players.filter((player) => player.id === playerId && !player.hasLost)
            : effect.scope === 'you'
              ? [controller]
              : effect.scope === 'opponents'
                ? opponentsOf(ctx, controller.id)
                : playersInApnapOrder(ctx);
        for (const player of skipping) {
          const skips = ((ctx.state.skips ??= {})[player.id] ??= {});
          skips[effect.part] = (skips[effect.part] ?? 0) + effect.count;
          emit(
            ctx,
            'willSkip',
            { player: player.id, part: effect.part, count: effect.count, source: source.name },
            player.id,
          );
        }
        break;
      }
      case 'mayPayLifeThen': {
        const life = Math.max(0, amountOf(effect.amount));
        if (life > controller.life || (life > 0 && playerLifeLocked(ctx, controller.id))) break;
        const outcome =
          effect.required === true
            ? { index: 0 }
            : yield {
                decisionType: 'general',
                player: controller.id,
                prompt: `${source.name}: pay ${life} life?`,
                options: [
                  plainOption({
                    type: 'payLife',
                    description: `Pay ${life} life`,
                    verb: 'Pay',
                    role: 'affirm',
                    data: { life },
                  }),
                  plainOption({
                    type: 'decline',
                    description: "Don't pay",
                    verb: 'Decline',
                    role: 'decline',
                  }),
                ],
              };
        if (outcome.index !== 0) break;
        payLife(ctx, controller, life);
        emit(ctx, 'costPaid', { player: controller.id, source: source.name, life });
        yield* executeAbility(
          ctx,
          source,
          { ...ability, effects: effect.then },
          targets,
          triggerObjectCardId,
          extraScope,
          countTargets,
          divisionAmounts,
        );
        break;
      }
      case 'loseAtExtraTurnEndStep': {
        if (lastExtraTurn === undefined) break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: controller.id,
          when: 'endStep',
          extraTurnId: lastExtraTurn.id,
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'loseGame' }],
            description: "At the beginning of that turn's end step, you lose the game.",
          },
          expiry: 'onFire',
        });
        break;
      }
      case 'loseGame': {
        const loserId = effect.target === undefined ? controller.id : ref(effect.target);
        const loser = ctx.state.players.find((player) => player.id === loserId);
        if (loser === undefined || loser.hasLost) break;
        if (playerCantLose(ctx, loser.id)) {
          debug(ctx, 'effect', `${source.name}: ${loser.id} can't lose the game`);
          break;
        }
        if (yield* replaceGameLoss(ctx, loser)) break;
        loser.hasLost = true;
        loser.lossReason = 'other';
        emit(ctx, 'loseGame', { player: loser.id, source: source.name }, loser.id);
        break;
      }
      case 'tallyVote':
      case 'councilVote': {
        const tally = [0, 0];
        const cast: Vote[] = [];
        for (const voterId of playersInTurnOrderFrom(ctx, controller.id)) {
          const voter = playerById(ctx, voterId);
          if (voter.hasLost) continue;
          const votes = yield* castVotes(
            ctx,
            voter.id,
            `${source.name}: vote for ${effect.choices[0]} or ${effect.choices[1]}.`,
            effect.choices.map((choice) =>
              plainOption({
                type: 'vote',
                description: `Vote for ${choice}`,
                verb: `Vote for ${choice}`,
              }),
            ),
          );
          for (const vote of votes) {
            const index = vote === 1 ? 1 : 0;
            tally[index] = (tally[index] ?? 0) + 1;
            cast.push({ voter: voter.id, choice: effect.choices[index] });
            emit(
              ctx,
              'vote',
              { source: source.name, voter: voter.id, name: effect.choices[index] },
              voter.id,
            );
          }
        }
        finishVoting(ctx, controller.id, cast);
        if (effect.op === 'tallyVote') {
          for (const [index, effects] of effect.perVote.entries()) {
            const votes = tally[index] ?? 0;
            if (votes === 0) continue;
            yield* executeAbility(
              ctx,
              source,
              { ...ability, effects },
              targets,
              triggerObjectCardId,
              { ...extraScope, x: votes },
              countTargets,
              divisionAmounts,
            );
          }
          break;
        }
        const chosen = (tally[0] ?? 0) > (tally[1] ?? 0) ? effect.more : effect.otherwise;
        if (chosen.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: chosen },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'conditionalEffect': {
        // "Ferocious — if you control a creature with power 4 or greater, counter that spell
        // instead" (Stubborn Denial) — checked at RESOLUTION, when the board is current, not at
        // announcement. Recurses into `executeAbility` with the chosen branch substituted for
        // `effects`, so it reuses every existing op (and `ref`'s legality re-check) unchanged
        // rather than duplicating the dispatch.
        const checkTargetId = effect.checkTarget !== undefined ? ref(effect.checkTarget) : null;
        const checkTargetCardId =
          checkTargetId === null ? null : findObjectById(ctx, checkTargetId)?.cardId;
        const effectiveTriggerObjectCardId =
          checkTargetCardId !== null && checkTargetCardId !== undefined
            ? checkTargetCardId
            : triggerObjectCardId;
        // "if it's red" about the equipped creature (Ring of Valkas) reads `attachedToSource`.
        const hostId = attachedHostId();
        const attachedToCardId = hostId === null ? undefined : findPermanent(ctx, hostId)?.cardId;
        const conditionSource = {
          ...scope,
          cardId: source.cardId,
          controllerId: source.controllerId,
          ...(source.id === undefined ? {} : { objectId: source.id }),
          ...(attachedToCardId === undefined ? {} : { attachedToCardId }),
          ...(effect.checkTarget === undefined
            ? {}
            : {
                eventObjectId: checkTargetId ?? '',
                triggerObjectId: checkTargetId ?? '',
              }),
          ...(effectiveTriggerObjectCardId !== undefined
            ? { triggerObjectCardId: effectiveTriggerObjectCardId }
            : {}),
        };
        // "You may pay {R}. If you do, …" (Spit Flame) — a choice condition needs the
        // interactive `resolveCondition`, not the pure `evaluateCondition` every other
        // `conditionalEffect` (Provoke the Trolls, Stubborn Denial) uses.
        const holds = isChoiceCondition(effect.condition)
          ? yield* resolveCondition(ctx, effect.condition, conditionSource, source.name)
          : evaluateCondition(ctx, effect.condition, conditionSource);
        const chosen = holds ? effect.then : effect.else;
        const branchScope = {
          ...extraScope,
          damageDealtThisWay: scope.damageDealtThisWay ?? 0,
          excessDamageDealtThisWay: scope.excessDamageDealtThisWay ?? 0,
          ...(destroyedIds.size === 0 ? {} : { destroyedIds: [...destroyedIds] }),
        };
        if (chosen.length > 0) {
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: chosen },
            targets,
            effectiveTriggerObjectCardId,
            effect.checkTarget === undefined
              ? createdThisResolutionEvent.length === 0
                ? branchScope
                : {
                    ...branchScope,
                    createdThisWay: [
                      ...(scope.createdThisWay ?? []),
                      ...createdThisResolutionEvent.map((token) => token.id),
                    ],
                  }
              : {
                  ...branchScope,
                  eventObjectId: checkTargetId ?? '',
                  triggerObjectId: checkTargetId ?? '',
                },
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'counterUnlessControllerPays': {
        // Stubborn Denial's base mode. Unlike ward's `counterUnlessPays`, this reads a real,
        // announced target slot rather than a recorded stack-object id — `ref` already reruns
        // the CR 608.2b legality check before handing back an id.
        const t = ref(effect.target);
        if (t === null) break;
        // "unless its controller pays {X}" (Spectral Denial): X is the value announced for the
        // resolving spell (CR 107.3a, 601.2b); a cost with no {X} is unchanged.
        const printed = withX(effect.cost, source.resolvingStackObject?.announcedX ?? 0);
        // A counted tax ("{1} for each card in your graveyard") is read now (CR 608.2h).
        const owed =
          effect.genericValue === undefined
            ? printed
            : addGeneric(printed, Math.max(0, evaluateValueIn(ctx, effect.genericValue, scope)));
        const taxedId = ctx.state.stack.find((entry) => entry.id === t)?.controllerId;
        const paid = yield* counterUnlessPays(
          ctx,
          source,
          t,
          { kind: 'mana', cost: owed },
          effect.exileIfCountered === true,
          (effect.ifPaid !== undefined && effect.ifPaid.length > 0) ||
            effect.elseTapsLands === true,
        );
        if (!paid && effect.elseTapsLands === true && taxedId !== undefined) {
          for (const land of ctx.state.battlefield) {
            const chars = computeCharacteristics(ctx, land);
            if (
              land.controllerId !== taxedId ||
              land.tapped ||
              !chars.types.includes('Land') ||
              chars.manaAbilities.length === 0
            )
              continue;
            land.tapped = true;
            queueTriggersForObject(ctx, 'becomesTapped', land);
          }
          drainPool(playerById(ctx, taxedId), true);
        }
        if (paid && effect.ifPaid !== undefined && effect.ifPaid.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.ifPaid },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'unlessPays': {
        let payerId: PlayerId | undefined;
        if (effect.payer === 'eventPlayer') {
          payerId = scope.eventPlayerId;
        } else if (effect.payer === 'controller') {
          payerId = controller.id;
        } else if (effect.payer === 'targetController') {
          // An illegal target is no longer there to be affected, so nobody is asked (CR 608.2b).
          const t = effect.target === undefined ? null : ref(effect.target);
          const permanent = t === null ? undefined : findPermanent(ctx, t);
          if (permanent === undefined) break;
          payerId = permanent.controllerId;
        } else {
          // 'eventObjectController' — ask the CURRENT controller of the exact original event
          // permanent; once it has departed, the controller it last had (departure LKI,
          // CR 608.2h). Never the ability's event player, never a blinked new incarnation.
          if ((scope.triggerObjectId ?? scope.eventObjectId) === undefined)
            throw new Error(source.name + ': unlessPays has no exact event object');
          payerId = eventObjectFacts(ctx, scope)?.candidate.controllerId as PlayerId | undefined;
        }
        if (payerId === undefined) throw new Error(source.name + ': unlessPays has no payer');
        const payer = playerById(ctx, payerId);
        // "…pays {X}, where X is this creature's power" — resolved now, against the source as it
        // currently is (CR 608.2), and folded into the generic portion of the printed cost.
        const owed =
          effect.genericValue === undefined
            ? effect.cost
            : addGeneric(
                effect.cost,
                Math.max(0, evaluateValueIn(ctx, effect.genericValue, scope)),
              );
        const costDescription = describeManaCost(owed);
        const canAfford =
          // A payer who left the game cannot pay (CR 800.4): no prompt, just the unpaid branch.
          // Scoped to the event-object payer so the existing payer values behave exactly as before.
          !(effect.payer === 'eventObjectController' && payer.hasLost) &&
          canPay(owed, payer.manaEntries, [
            ...manaSourcesFor(ctx, payer.id),
            ...paymentAidSources(ctx, payer.id, effect.aid),
          ]);
        let paid = false;
        let notPaidReason: 'declined' | 'unable' = 'unable';
        if (canAfford) {
          const outcome = yield {
            decisionType: 'general' as const,
            player: payer.id,
            prompt: `${source.name}: pay ${costDescription} ${unpaidOutcome(effect.then)}?`,
            options: [
              { type: 'payCost', description: 'Pay ' + costDescription },
              { type: 'decline', description: "Don't pay " + costDescription },
            ],
          };
          if (outcome.index === 0) {
            yield* payManaCost(ctx, payer, owed, {
              kind: 'other',
              ...(effect.aid === undefined ? {} : { aid: effect.aid }),
            });
            emit(
              ctx,
              'unlessPaid',
              { source: source.name, player: payer.id, cost: costDescription },
              payer.id,
            );
            paid = true;
          } else {
            notPaidReason = 'declined';
          }
        }
        if (!paid) {
          emit(
            ctx,
            'unlessNotPaid',
            {
              source: source.name,
              player: payer.id,
              cost: costDescription,
              reason: notPaidReason,
            },
            payer.id,
          );
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        }
        break;
      }
      case 'grantAbilityUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} gains ability until end of turn`,
          targetCardIds: [perm.cardId],
          // The grant is to this object only: the card returning as a new object (CR 400.7)
          // does not keep it, while the departing object's last-known information does.
          targetObjectIds: [perm.id],
          kind: 'grantAbility',
          ability: effect.ability,
          timestamp: ctx.state.nextTimestamp++,
        });
        break;
      }
      case 'becomeCreatureUntilEot': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} becomes a ${effect.power}/${effect.toughness} ${effect.subtypes.join(' ')} creature until end of turn`,
          targetCardIds: [perm.cardId],
          kind: 'becomeCreature',
          becomeCreature: {
            addSubtypes: effect.subtypes,
            power: effect.power,
            toughness: effect.toughness,
            addKeywords: effect.keywords,
            ...(effect.replaceTypes !== undefined ? { replaceTypes: effect.replaceTypes } : {}),
            ...(effect.colors !== undefined ? { setColors: [...effect.colors] } : {}),
            ...(effect.supertypes !== undefined ? { supertypes: [...effect.supertypes] } : {}),
          },
          timestamp: ctx.state.nextTimestamp++,
        });
        emit(ctx, 'becomeCreature', { source: source.name, target: perm.name });
        break;
      }
      case 'changeCharacteristics': {
        const affected =
          effect.selector !== undefined
            ? affectedBy(ctx, source, effect.selector).filter(
                (perm) =>
                  effect.controlledBy === undefined ||
                  perm.controllerId === ref(effect.controlledBy),
              )
            : effect.targetSlot !== undefined
              ? legalChosenPermanents(effect.targetSlot)
              : [ref(effect.target ?? 'source')].flatMap((id) => {
                  const perm = id === null ? undefined : findPermanent(ctx, id);
                  return perm === undefined ? [] : [perm];
                });
        if (affected.length === 0) {
          noop(ctx, 'changeCharacteristics', 'nothingQualifies');
          break;
        }
        const fixed = (amount: number | Value): Value => ({
          kind: 'const',
          n: typeof amount === 'number' ? amount : amountOf(amount),
        });
        const changes = effect.changes.map((change): CharacteristicChange => {
          const op = change.op;
          if (change.live === true || op.layer !== 7) return change;
          if ('setPower' in op)
            return {
              op: {
                ...op,
                setPower: typeof op.setPower === 'number' ? op.setPower : amountOf(op.setPower),
              },
            };
          if ('setToughness' in op || op.sublayer === 'e') return change;
          // "Equal to its mana value" is asked of each affected object, not once (Zur).
          return readsAffectedObject(op.power) || readsAffectedObject(op.toughness)
            ? change
            : { op: { ...op, power: fixed(op.power), toughness: fixed(op.toughness) } };
        });
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: describeMassEffect(affected, 'changed characteristics'),
          targetCardIds: affected.map((perm) => perm.cardId),
          targetObjectIds: affected.map((perm) => perm.id),
          kind: 'changeCharacteristics',
          changes,
          ...(effect.duration === 'permanent' ? { duration: 'permanent' as const } : {}),
          ...(effect.duration === 'untilYourNextTurn'
            ? {
                duration: 'untilNextTurn' as const,
                expires: {
                  kind: 'untilNextTurn' as const,
                  playerId: controller.id,
                  setTurn: ctx.state.turnNumber,
                },
              }
            : {}),
          timestamp: ctx.state.nextTimestamp++,
        });
        for (const perm of affected)
          emit(ctx, 'changeCharacteristics', { source: source.name, target: perm.name });
        break;
      }
      case 'crewVehicle':
      case 'becomeArtifactCreature': {
        const t = ref('source');
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm === undefined) break;
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${perm.name} becomes an artifact creature until end of turn`,
          targetCardIds: [perm.cardId],
          kind: 'becomeCreature',
          becomeCreature: {
            addSubtypes: [],
            power: perm.power ?? 0,
            toughness: perm.toughness ?? 0,
            addKeywords: [],
          },
          timestamp: ctx.state.nextTimestamp++,
        });
        emit(ctx, 'becomeCreature', { source: source.name, target: perm.name });
        // "Whenever this Vehicle becomes crewed" means "whenever a crew ability of it resolves"
        // (CR 702.122e); another effect that animates the Vehicle does not crew it.
        if (effect.op === 'crewVehicle') {
          const crewed = ((ctx.state.turnHistory ??= {}).timesCrewed ??= {});
          crewed[perm.id] = (crewed[perm.id] ?? 0) + 1;
          queueTriggersForObject(ctx, 'becomesCrewed', perm);
        }
        break;
      }
      case 'fightUpToOneChosen': {
        const aId = ref(effect.a);
        const bId = countTargets?.[effect.bSlot]?.[0];
        if (aId === null || bId === undefined) break;
        // An illegal target fights nothing (CR 701.14b, 608.2b).
        const bSpec = ability.targets[effect.bSlot];
        if (bSpec !== undefined && !stillLegal(bId, bSpec)) break;
        const a = findPermanent(ctx, aId);
        const currentBId = movedReferent(bId);
        const b = currentBId === null ? undefined : findPermanent(ctx, currentBId);
        if (a === undefined || b === undefined || a.id === b.id) break;
        // CR 701.14b: if either is no longer a creature, neither fights.
        if (!isCreaturePermanent(ctx, a) || !isCreaturePermanent(ctx, b)) break;
        const aPower = effectivePT(ctx, a).power;
        const bPower = effectivePT(ctx, b).power;
        const aTraits = combatDamageTraits(ctx, a);
        const bTraits = combatDamageTraits(ctx, b);
        yield* dealDamageToCreature(ctx, permanentSource(a), b, aPower, {
          combat: false,
          sourceHasDeathtouch: aTraits.deathtouch,
          sourceHasLifelink: aTraits.lifelink,
          sourceHasInfect: aTraits.infect,
          sourceTraits: aTraits,
        });
        yield* dealDamageToCreature(ctx, permanentSource(b), a, bPower, {
          combat: false,
          sourceHasDeathtouch: bTraits.deathtouch,
          sourceHasLifelink: bTraits.lifelink,
          sourceHasInfect: bTraits.infect,
          sourceTraits: bTraits,
        });
        emit(ctx, 'fight', { source: source.name, first: a.name, second: b.name });
        queueTriggersForObject(ctx, 'fights', a);
        queueTriggersForObject(ctx, 'fights', b);
        break;
      }
      case 'discardHand': {
        const size = controller.hand.length;
        yield* discardCards(ctx, controller, size);
        if (effect.thenDraw !== undefined)
          yield* drawCards(ctx, controller, Math.max(0, size + effect.thenDraw.plus));
        break;
      }
      case 'eachPlayerDiscardHandThenDraw': {
        // Two phases, not one loop. CR 608.2 resolves the whole discard before the whole draw,
        // and Windfall's count cannot be known until every hand has been discarded. Splitting it
        // also fixes the fixed-count case, where a player who discarded early would otherwise
        // have already drawn before a later player discarded.
        const discarded = new Map<PlayerId, number>();
        for (const player of ctx.state.players) {
          if (player.hasLost) continue;
          const size = player.hand.length;
          discarded.set(player.id, size);
          yield* discardCards(ctx, player, size);
        }
        const fixed = effect.count === undefined ? undefined : amountOf(effect.count);
        const greatest = Math.max(0, ...discarded.values());
        for (const player of ctx.state.players) {
          if (player.hasLost) continue;
          // "cards equal to the greatest number a player discarded this way" is the SAME number
          // for everyone — the maximum across players, not each player's own discard.
          // Dark Deal's "that many cards minus one" is each player's own discard instead.
          const own =
            effect.ownDiscard === undefined
              ? undefined
              : Math.max(0, (discarded.get(player.id) ?? 0) + effect.ownDiscard.plus);
          yield* drawCards(ctx, player, own ?? fixed ?? greatest);
        }
        break;
      }
      case 'returnDiedSourceToBattlefield': {
        // Only the card this very permanent became (CR 400.7e): a card that left the graveyard
        // and came back is a new object, and a token never reaches a graveyard at all.
        const departed = source.id;
        if (departed === undefined) break;
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find(
            (candidate) =>
              candidate.cardId === source.cardId && candidate.leftBattlefieldObjectId === departed,
          );
        if (card === undefined) break;
        emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        const returned = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: card.ownerId,
          ...(effect.counter === undefined ? {} : { withCounters: { [effect.counter]: 1 } }),
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
        });
        const permanent = returned === null ? undefined : findPermanent(ctx, returned.id);
        if (effect.attachToken !== undefined && permanent !== undefined)
          yield* createAttachedTokens(ctx, effect.attachToken, [permanent], controller.id);
        break;
      }
      case 'putDepartedSourceIntoLibrary': {
        // Only the card this very permanent became in a graveyard or exile (CR 400.7e).
        const departed = source.id;
        if (departed === undefined) break;
        const card = [
          ...ctx.state.players.flatMap((player) => player.graveyard),
          ...ctx.state.exile,
        ].find(
          (candidate) =>
            candidate.cardId === source.cardId && candidate.leftBattlefieldObjectId === departed,
        );
        if (card === undefined) break;
        yield* moveObject(
          ctx,
          card,
          effect.to === undefined
            ? { zone: 'library', libraryCardsAbove: effect.fromTop - 1 }
            : { zone: 'library', libraryPosition: effect.to === 'bottom' ? 'bottom' : 'top' },
        );
        if (effect.to === 'shuffle') shuffleLibrary(ctx, playerById(ctx, card.ownerId));
        break;
      }
      case 'exileDepartedSourceThen': {
        // Only the card this very permanent became in its owner's graveyard (CR 400.7e).
        const departed = source.id;
        const card =
          departed === undefined
            ? undefined
            : ctx.state.players
                .flatMap((player) => player.graveyard)
                .find(
                  (candidate) =>
                    candidate.cardId === source.cardId &&
                    candidate.leftBattlefieldObjectId === departed,
                );
        if (card === undefined) break;
        const moved = yield* moveObject(ctx, card, { zone: 'exile' });
        if (moved === null || moved.zone !== 'exile') break;
        if (effect.then.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'exileSelfFromGraveyardThen': {
        // The graveyard object the ability came from (CR 400.7), or nothing was exiled.
        const card = controller.graveyard.find(
          (candidate) => candidate.cardId === source.cardId && candidate.id === source.id,
        );
        if (card === undefined) break;
        const moved = yield* moveObject(ctx, card, { zone: 'exile' });
        if (moved === null || moved.zone !== 'exile') break;
        if (effect.then.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.then },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'returnDepartedSourceToHand': {
        // Only the card this very permanent became in a graveyard or exile (CR 400.7e).
        const departed = source.id;
        if (departed === undefined) break;
        const card = [
          ...ctx.state.players.flatMap((player) => player.graveyard),
          ...(effect.fromGraveyard === true ? [] : ctx.state.exile),
        ].find(
          (candidate) =>
            candidate.cardId === source.cardId && candidate.leftBattlefieldObjectId === departed,
        );
        if (card === undefined) break;
        if (effect.delay === 'nextEndStep') {
          ctx.state.delayedTriggers.push({
            id: `dt-${ctx.state.nextObjectNum++}`,
            sourceCardId: source.cardId,
            sourceOracleId: source.oracleId as never,
            controllerId: source.controllerId,
            targetId: card.cardId,
            targetObjectId: card.id,
            when: 'endStep',
            ability: {
              kind: 'triggered',
              targets: [],
              effects: [
                { op: 'returnRememberedGraveyardCard', returnUnder: 'owner', toHand: true },
              ],
              description: `Return ${card.name} to its owner's hand`,
            },
            expiry: 'onFire',
          });
          break;
        }
        yield* moveObject(ctx, card, { zone: 'hand' });
        break;
      }
      case 'exileTargetReturnAtNextEndStep': {
        const targetId = ref(effect.target);
        const perm = targetId === null ? undefined : findPermanent(ctx, targetId);
        if (perm === undefined) break;
        emit(ctx, 'exile', { target: perm.name, source: source.name });
        const exiled = yield* moveObject(ctx, perm, { zone: 'exile' });
        // A token ceased to exist; a commander may already have gone to the command zone.
        if (exiled === null || exiled.zone !== 'exile') break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: source.controllerId,
          targetId: exiled.cardId,
          targetObjectId: exiled.id,
          ...(effect.atYourUpkeep === true
            ? { when: 'upkeep' as const, player: 'you' as const }
            : { when: 'endStep' as const }),
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [
              {
                op: 'returnExiledTriggerObject',
                returnUnder: effect.returnUnder,
                ...(effect.tapped === true && { tapped: true as const }),
                ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
                ...(effect.withCounter !== undefined && { withCounter: effect.withCounter }),
                ...(effect.counterIfCreature === true && { counterIfCreature: true as const }),
              },
            ],
            description: `Return ${exiled.name} to the battlefield`,
          },
          // Survives a cleanup it has not reached yet: an end step that already began (this
          // resolved during it) is not "the next" one.
          expiry: 'onFire',
        });
        break;
      }
      case 'returnExiledTriggerObject': {
        const remembered = extraScope?.triggerObjectId;
        const card = ctx.state.exile.find((candidate) => candidate.id === remembered);
        if (card === undefined) break;
        yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: effect.returnUnder === 'owner' ? card.ownerId : source.controllerId,
          ...(effect.tapped === true && { entersTapped: true }),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
          ...(effect.withCounter !== undefined &&
            (effect.counterIfCreature !== true ||
              getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Creature')) && {
              withCounters: { [effect.withCounter]: 1 },
            }),
        });
        break;
      }
      case 'reanimateTargetHasteExileAtYourNextEndStep': {
        const targetId = ref(effect.target);
        const card = targetId === null ? undefined : findObjectById(ctx, targetId);
        if (card === undefined || card.zone !== 'graveyard') break;
        const entered = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: source.controllerId,
          ...(effect.withCounter === undefined
            ? {}
            : { withCounters: { [effect.withCounter]: 1 } }),
        });
        if (entered === null || entered.zone !== 'battlefield') break;
        for (const keyword of effect.keywords ?? (['haste'] as const))
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${entered.name} gains ${keyword}`,
            targetCardIds: [entered.cardId],
            targetObjectIds: [entered.id],
            kind: 'grantKeyword',
            keyword,
            duration: 'permanent',
            timestamp: ctx.state.nextTimestamp++,
          });
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: source.controllerId,
          targetId: entered.cardId,
          targetObjectId: entered.id,
          when: effect.exileAt === 'yourNextUpkeep' ? 'upkeep' : 'endStep',
          player: 'you',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'exile', target: 'triggerObject' }],
            description: `Exile ${entered.name}`,
          },
          expiry: 'onFire',
        });
        break;
      }
      case 'returnDiedTriggerObjectTapped': {
        const remembered = extraScope?.triggerObjectId;
        if (remembered === undefined) break;
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((candidate) => candidate.leftBattlefieldObjectId === remembered);
        if (card === undefined) break;
        yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: source.controllerId,
          entersTapped: true,
        });
        break;
      }
      case 'returnDiedTriggerObjectAtNextEndStep': {
        // The card the dying subject became in a graveyard (CR 400.7e); a card already gone from
        // there, or a token that ceased to exist, returns nothing.
        const remembered = extraScope?.triggerObjectId ?? extraScope?.eventObjectId;
        if (remembered === undefined) break;
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((candidate) => candidate.leftBattlefieldObjectId === remembered);
        if (card === undefined) break;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId as never,
          controllerId: source.controllerId,
          targetId: card.cardId,
          targetObjectId: card.id,
          when: 'endStep',
          ability: {
            kind: 'triggered',
            targets: [],
            ...(effect.optional === true ? { optional: true as const } : {}),
            effects: [
              {
                op: 'returnRememberedGraveyardCard',
                returnUnder: effect.returnUnder,
                ...(effect.toHand === true ? { toHand: true as const } : {}),
                ...(effect.counter === undefined ? {} : { counter: effect.counter }),
                ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
              },
            ],
            description: `Return ${card.name} to ${effect.toHand === true ? "its owner's hand" : 'the battlefield'}`,
          },
          // An end step that already began (this resolved during it) is not "the next" one.
          expiry: 'onFire',
        });
        break;
      }
      case 'returnDiedTriggerObject': {
        // The card the dying subject became in a graveyard (CR 400.7e), if it is still there.
        const remembered = extraScope?.triggerObjectId ?? extraScope?.eventObjectId;
        if (remembered === undefined) break;
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((candidate) => candidate.leftBattlefieldObjectId === remembered);
        if (card === undefined) break;
        if (
          effect.onlyIf !== undefined &&
          !selectMatches(cardZoneCandidate(ctx, card, card.ownerId), effect.onlyIf, source)
        )
          break;
        if (effect.toHand === true) {
          emit(ctx, 'returnToHand', { target: card.name, source: source.name });
          yield* moveObject(ctx, card, { zone: 'hand' });
          break;
        }
        const returned = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: effect.returnUnder === 'owner' ? card.ownerId : source.controllerId,
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(effect.transformed === true ? { transformed: true as const } : {}),
          ...(effect.counter === undefined ? {} : { withCounters: { [effect.counter]: 1 } }),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
          ...(effect.faceDown === true ? { faceDown: true } : {}),
        });
        if (returned !== null && returned.zone === 'battlefield')
          emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        break;
      }
      case 'returnRememberedGraveyardCard': {
        const remembered = extraScope?.triggerObjectId;
        const card = ctx.state.players
          .flatMap((player) => player.graveyard)
          .find((candidate) => candidate.id === remembered);
        if (card === undefined) break;
        if (
          effect.underPlayerId !== undefined &&
          ctx.state.players.find((player) => player.id === effect.underPlayerId)?.hasLost !== false
        )
          break;
        if (effect.toHand === true) {
          emit(ctx, 'returnToHand', { target: card.name, source: source.name });
          yield* moveObject(ctx, card, { zone: 'hand' });
          break;
        }
        const host = effect.attachToObjectId;
        if (host !== undefined && findPermanent(ctx, host) === undefined) break;
        // Logged only once it lands: moveObject refuses a host the Aura can't enchant.
        const returned = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId:
            effect.underPlayerId !== undefined
              ? (effect.underPlayerId as PlayerId)
              : effect.returnUnder === 'owner'
                ? card.ownerId
                : source.controllerId,
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(host === undefined ? {} : { attachedTo: host }),
          ...(effect.counter === undefined ? {} : { withCounters: { [effect.counter]: 1 } }),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
        });
        if (returned !== null && returned.zone === 'battlefield')
          emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        break;
      }
      case 'returnDepartedSourceToBattlefield': {
        const departed = source.id;
        if (departed === undefined) break;
        const graveyards =
          effect.fromYourGraveyard === true
            ? [controller.graveyard]
            : ctx.state.players.map((player) => player.graveyard);
        const card = graveyards
          .flat()
          .find(
            (candidate) =>
              candidate.cardId === source.cardId && candidate.leftBattlefieldObjectId === departed,
          );
        if (card === undefined) break;
        let host: ObjectId | undefined;
        if (effect.attachTo === 'triggerObject') {
          // The card the trigger object became, followed through this resolution's own moves:
          // "return that card ... Return this card ... attached to that creature".
          const destination = scope.eventObjectDestinationId;
          const current = destination === undefined ? null : movedReferent(destination);
          if (current === null || findPermanent(ctx, current) === undefined) break;
          host = current;
        }
        if (effect.delay !== undefined) {
          const theirs = effect.delay === 'ownersNextUpkeep';
          ctx.state.delayedTriggers.push({
            id: `dt-${ctx.state.nextObjectNum++}`,
            sourceCardId: source.cardId,
            sourceOracleId: source.oracleId as never,
            controllerId: source.controllerId,
            targetId: card.cardId,
            targetObjectId: card.id,
            when: theirs ? 'upkeep' : 'endStep',
            ...(theirs ? { stepPlayerId: card.ownerId } : {}),
            ability: {
              kind: 'triggered',
              targets: [],
              effects: [
                {
                  op: 'returnRememberedGraveyardCard',
                  returnUnder: effect.under ?? 'sourceController',
                  ...(effect.tapped === true ? { tapped: true as const } : {}),
                  ...(host === undefined ? {} : { attachToObjectId: host }),
                },
              ],
              description: `Return ${card.name} to the battlefield`,
            },
            // An end step that already began (this resolved during it) is not "the next" one.
            expiry: 'onFire',
          });
          break;
        }
        const returned = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: effect.under === 'owner' ? card.ownerId : source.controllerId,
          ...(effect.transformed === true ? { transformed: true as const } : {}),
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(host === undefined ? {} : { attachedTo: host }),
        });
        if (returned !== null && returned.zone === 'battlefield')
          emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        break;
      }
      case 'reanimateEachChosen': {
        // The legal chosen cards still in a graveyard (CR 608.2b), entering together (CR 603.6a).
        const cards = chosenReferents(effect.targetSlot).flatMap((cardId) => {
          const card = ctx.state.players
            .flatMap((player) => player.graveyard)
            .find((candidate) => candidate.id === cardId);
          return card === undefined ? [] : [card];
        });
        const returned = yield* moveObjects(ctx, cards, {
          zone: 'battlefield',
          controllerId: source.controllerId,
          ...(effect.counter === undefined ? {} : { withCounters: { [effect.counter]: 1 } }),
          ...(effect.addTypes === undefined ? {} : { addTypes: effect.addTypes }),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
          ...(effect.tapped === true ? { entersTapped: true } : {}),
        });
        const count = returned.filter((object) => object?.zone === 'battlefield').length;
        if (effect.tokenEach !== undefined && count > 0)
          createdThisResolutionEvent.push(
            ...(yield* createTokenGroups(ctx, [
              { id: controller.id, tokens: [{ spec: effect.tokenEach, count }] },
            ])),
          );
        break;
      }
      case 'graveyardToHandEachChosen': {
        // "Return up to N target … cards from your graveyard to your hand" (Courier Bat): each
        // chosen card still in its graveyard (CR 608.2b); choosing none is legal (CR 115.1d).
        const cards = chosenReferents(effect.targetSlot).flatMap((cardId) => {
          const card = ctx.state.players
            .flatMap((player) => player.graveyard)
            .find((candidate) => candidate.id === cardId);
          return card === undefined ? [] : [card];
        });
        yield* moveObjects(ctx, cards, { zone: 'hand' });
        break;
      }
      case 'graveyardToLibraryEachChosen': {
        // Each chosen card still in its graveyard (CR 608.2b); choosing none is legal (CR 115.1d).
        const cards = chosenReferents(effect.targetSlot).flatMap((cardId) => {
          const card = ctx.state.players
            .flatMap((player) => player.graveyard)
            .find((candidate) => candidate.id === cardId);
          return card === undefined ? [] : [card];
        });
        if (effect.position === 'shuffle') {
          // "Shuffle … from your graveyard into your library": your library is shuffled even
          // when no cards were chosen (CR 701.24d).
          if (cards.length > 0)
            yield* moveObjects(ctx, cards, { zone: 'library', libraryPosition: 'top' });
          const owners = new Set([
            ...(effect.ownersOnly === true ? [] : [controller.id]),
            ...cards.map((card) => card.ownerId),
          ]);
          for (const owner of ctx.state.players)
            if (owners.has(owner.id) && !owner.hasLost) shuffleLibrary(ctx, owner);
          break;
        }
        if (cards.length === 0) break;
        // CR 401.4: cards put on top of a library together go in the order their owner chooses.
        // The first card chosen ends on top, so it moves last.
        for (const owner of ctx.state.players) {
          const owned = cards.filter((card) => card.ownerId === owner.id);
          if (owned.length === 0) continue;
          const ordered = yield* orderForLibrary(ctx, source, owner, owned, effect.position);
          yield* moveObjects(ctx, effect.position === 'top' ? [...ordered].reverse() : ordered, {
            zone: 'library',
            libraryPosition: effect.position,
          });
        }
        break;
      }
      case 'reanimateEachChosenTapped': {
        // The legal chosen cards still in a graveyard (CR 608.2b), entering together (CR 603.6a).
        const cards = chosenReferents(effect.targetSlot).flatMap((cardId) => {
          const card = ctx.state.players
            .flatMap((player) => player.graveyard)
            .find((candidate) => candidate.id === cardId);
          return card === undefined ? [] : [card];
        });
        yield* moveObjects(ctx, cards, {
          zone: 'battlefield',
          controllerId: source.controllerId,
          entersTapped: true,
        });
        break;
      }
      case 'returnSelfFromGraveyardToHand': {
        // The ability's own graveyard card, and only while it is that object (CR 400.7): a card
        // that left the graveyard and came back is a new object.
        const card = controller.graveyard.find(
          (c) => c.cardId === source.cardId && (source.id === undefined || c.id === source.id),
        );
        if (card === undefined) break;
        yield* moveObject(ctx, card, { zone: 'hand' });
        break;
      }
      case 'encore': {
        // The card itself, as printed (CR 707.2): it was exiled as the cost.
        const card = findObjectByCardId(ctx, source.cardId);
        const printed = ctx.defs.get(source.oracleId);
        if (printed === undefined) break;
        const spec = tokenSpecCopying(
          ctx,
          {
            id: source.id ?? source.cardId,
            cardId: source.cardId,
            oracleId: source.oracleId,
            name: printed.name,
            typeLine: printed.typeLine,
            oracleText: card?.oracleText ?? '',
            manaCost: card?.manaCost ?? null,
            transformed: false,
          } as unknown as EnginePermanent,
          false,
        );
        // One copy per opponent, all created in one event (CR 702.141a); a doubler's extra
        // copies of one opponent's token attack that same opponent.
        const perOpponent: PlayerId[] = [];
        for (const opponent of opponentsOf(ctx, controller.id)) {
          if (opponent.hasLost) continue;
          const multiplier = tokenCreationMultiplierFor(ctx, controller.id);
          for (let n = 0; n < multiplier; n++) perOpponent.push(opponent.id);
        }
        if (perOpponent.length === 0) break;
        const battlefieldBefore = new Set(ctx.state.battlefield.map((permanent) => permanent.id));
        const created = yield* createTokensThatMayDevour(
          ctx,
          spec,
          perOpponent.length,
          controller.id,
          false,
          true,
        );
        const extras = tokensCreatedSince(ctx, battlefieldBefore).filter(
          (token) => !created.includes(token),
        );
        const tokens = [...created, ...extras];
        for (const [index, token] of created.entries()) {
          const opponentId = perOpponent[index];
          if (opponentId === undefined) continue;
          (ctx.state.attackRequirements ??= []).push({
            id: `ar-${ctx.state.nextObjectNum++}`,
            controllerId: controller.id,
            sourceCardId: source.cardId,
            affects: { kind: 'objects', objectIds: [token.id] },
            requirements: [{ kind: 'player', playerId: opponentId }],
            expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
          });
        }
        // "They gain haste": no duration, so it lasts as long as they do.
        if (tokens.length > 0)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${printed.name}'s encore tokens gain haste`,
            targetCardIds: tokens.map((token) => token.cardId),
            kind: 'grantKeyword',
            keyword: 'haste',
            duration: 'permanent',
            timestamp: ctx.state.nextTimestamp++,
          });
        if (tokens.length > 0)
          pushGroupRemoval(ctx, source, controller.id, tokens, 'sacrifice', 'endStep');
        break;
      }
      case 'createTokenCopyOfSourceCard': {
        // The card itself, as printed (CR 707.2): it was exiled as the cost, and whatever became
        // of it since, the token copies the card's copiable values.
        const card = findObjectByCardId(ctx, source.cardId);
        const printed = ctx.defs.get(source.oracleId);
        if (printed === undefined) break;
        const base = tokenSpecCopying(
          ctx,
          {
            id: source.id ?? source.cardId,
            cardId: source.cardId,
            oracleId: source.oracleId,
            name: printed.name,
            typeLine: printed.typeLine,
            oracleText: card?.oracleText ?? '',
            manaCost: card?.manaCost ?? null,
            transformed: false,
          } as unknown as EnginePermanent,
          false,
        );
        const subtypes = [...new Set([...base.subtypes, ...effect.addSubtypes])];
        const [typesPart] = base.typeLine.split(' — ');
        // eslint-disable-next-line no-restricted-syntax -- a copy of the source card (CR 707.2, 702.128a), with the embalm/eternalize exceptions; not a catalog token
        const spec = {
          ...base,
          typeLine: subtypes.length === 0 ? base.typeLine : `${typesPart} — ${subtypes.join(' ')}`,
          subtypes,
          colors: [...effect.setColors],
          manaCost: null,
          manaCostText: null,
          ...(effect.basePower === undefined ? {} : { power: effect.basePower }),
          ...(effect.baseToughness === undefined ? {} : { toughness: effect.baseToughness }),
        };
        yield* createTokensThatMayDevour(
          ctx,
          spec,
          tokenCreationMultiplierFor(ctx, controller.id),
          controller.id,
          false,
          true,
        );
        break;
      }
      case 'returnSelfFromGraveyardToBattlefield': {
        // Only the graveyard object the ability was activated from (CR 400.7): a card that left
        // the graveyard in response, and even one that came back, is a new object.
        const card = controller.graveyard.find(
          (c) => c.cardId === source.cardId && c.id === source.id,
        );
        if (card === undefined) {
          noop(ctx, 'returnSelfFromGraveyardToBattlefield', 'objectGone');
          break;
        }
        const attaches = effect.attachTo !== undefined || effect.target !== undefined;
        const hostId =
          effect.attachTo === 'triggerObject'
            ? ref('triggerObject')
            : effect.target === undefined
              ? null
              : ref(effect.target);
        const host = hostId === null ? undefined : findPermanent(ctx, hostId);
        const isAura = getDefByOracleId(ctx, card.oracleId, card.name).subtypes.includes('Aura');
        // An Aura with no legal host named by the effect stays where it is (CR 303.4g).
        if (attaches && isAura && host === undefined) {
          noop(ctx, 'returnSelfFromGraveyardToBattlefield', 'objectGone');
          break;
        }
        if (!(attaches && isAura))
          emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        const entered = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: controller.id,
          ...(effect.tapped === true ? { entersTapped: true } : {}),
          ...(attaches && isAura && host !== undefined ? { attachedTo: host.id } : {}),
          ...(effect.counter === undefined
            ? {}
            : { withCounters: { [effect.counter]: effect.counterCount ?? 1 } }),
        });
        if (entered === null || entered.zone !== 'battlefield') break;
        if (attaches && isAura)
          emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
        const permanent = findPermanent(ctx, entered.id);
        if (permanent === undefined) break;
        if (attaches && !isAura && host !== undefined) attachPermanent(ctx, permanent, host);
        if (effect.attacking === true) {
          // Only a creature its controller could have attacking now (CR 506.3b, 508.4a).
          const combat = ctx.state.combat;
          const defenders = opponentsOf(ctx, controller.id)
            .filter((opponent) => !opponent.hasLost)
            .map((opponent) => opponent.id);
          if (combat !== null && combat !== undefined && defenders.length > 0)
            if (controller.id === ctx.state.currentTurnPlayer)
              yield* enterExtrasAttacking(
                ctx,
                controller,
                source.name,
                [permanent],
                defenders,
                effect.tapped === true,
              );
        }
        break;
      }
      case 'shuffleChosenGraveyardCardsIntoLibrary': {
        const playerId = ref(effect.playerSlot);
        const target =
          playerId === null ? undefined : ctx.state.players.find((p) => p.id === playerId);
        if (target === undefined) break;
        const chosenIds = countTargets?.[effect.cardsSlot] ?? [];
        const chosen = chosenIds.flatMap((cardId) => {
          const currentId = movedReferent(cardId);
          const card = target.graveyard.find((c) => c.id === currentId);
          return card === undefined ? [] : [card];
        });
        yield* moveObjects(ctx, chosen, { zone: 'library', libraryPosition: 'bottom' });
        ctx.rng.shuffle(target.library);
        forgetLibraryTop(ctx, target);
        emit(ctx, 'shuffle', { player: target.id }, target.id);
        break;
      }
      case 'destroyEachNonlandMVFromDamagedControllers': {
        const mv = amountOf(effect.mv);
        const damagedControllers = new Set(
          ctx.state.combatDamagePlayersBySource[source.cardId] ?? [],
        );
        const toDestroy = ctx.state.battlefield.filter((p) => {
          if (!damagedControllers.has(p.controllerId)) return false;
          const chars = computeCharacteristics(ctx, p);
          if (chars.types.includes('Land')) return false;
          const def = getDefByOracleId(ctx, p.oracleId, p.name);
          return spellManaValue(def, undefined) === mv;
        });
        for (const perm of toDestroy) {
          yield* destroyPermanent(ctx, source, perm);
        }
        break;
      }
      case 'exileTopNPlayableUntilEot': {
        const count = amountOf(effect.count);
        const owners =
          effect.library === undefined
            ? [controller]
            : effect.library === 'activePlayer'
              ? [playerById(ctx, ctx.state.currentTurnPlayer)]
              : effect.library === 'eachOpponent'
                ? playersInApnapOrder(ctx).filter(
                    (player) => player.id !== controller.id && !player.hasLost,
                  )
                : ctx.state.players.filter(
                    (player) => player.id === ref(effect.library as EffectRef),
                  );
        let exiledManaValue = 0;
        const exiledCards: EngineCardObject[] = [];
        const isLandCard = (card: EngineCardObject): boolean =>
          getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Land');
        for (const { library } of owners)
          for (let i = 0; i < count; i++) {
            const top = library[0];
            if (top === undefined) break;
            const moved = (yield* moveObject(ctx, top, {
              zone: 'exile',
              ...(effect.faceDown === true ? { faceDown: true } : {}),
            })) as EngineCardObject | null;
            if (moved === null) continue;
            exiledCards.push(moved);
            exiledManaValue += spellManaValue(
              getDefByOracleId(ctx, moved.oracleId, moved.name),
              undefined,
            );
            if (
              effect.playable !== undefined &&
              !selectMatches(cardZoneCandidate(ctx, moved, moved.ownerId), effect.playable, {
                cardId: source.cardId,
                controllerId: controller.id,
              })
            )
              continue;
            if (effect.faceDown === true) moved.faceDownVisibleTo = [controller.id];
            grantExiledPlay(ctx, controller.id, moved, {
              until:
                effect.whileExiled === true
                  ? 'whileExiled'
                  : effect.throughNextTurn === true
                    ? 'endOfYourNextTurn'
                    : effect.untilYourNextEndStep === true
                      ? 'yourNextEndStep'
                      : 'endOfTurn',
              ...(effect.castOnly === true ? { castOnly: true } : {}),
              ...(effect.spendAsAnyColor === true ? { spend: 'anyColor' } : {}),
              ...(effect.spendAsAnyType === true ? { spend: 'anyType' } : {}),
            });
          }
        for (const { land, then } of effect.ifExiled ?? [])
          // Its X is the exiled card's mana value (Hidetsugu, Devouring Chaos).
          if (exiledCards.some((card) => isLandCard(card) === land))
            yield* runWith(then, { x: exiledManaValue });
        const pumped = effect.pumpSourceByManaValue === true ? sourcePermanent() : undefined;
        if (pumped !== undefined)
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${pumped.name} gets ${signed(exiledManaValue)}/+0 until end of turn`,
            targetCardIds: [pumped.cardId],
            targetObjectIds: [pumped.id],
            kind: 'ptDelta',
            power: exiledManaValue,
            toughness: 0,
            timestamp: ctx.state.nextTimestamp++,
          });
        break;
      }
      case 'lookAtTopNCastOneFree': {
        yield* lookAtLibraryAndCast(ctx, source, controller.id, {
          count: typeof effect.count === 'number' ? effect.count : amountOf(effect.count),
          ...(effect.filter === undefined ? {} : { filter: effect.filter }),
          ...(effect.maxManaValue === undefined
            ? {}
            : { maxManaValue: amountOf(effect.maxManaValue) }),
          ...(effect.visibility === undefined ? {} : { visibility: effect.visibility }),
        });
        break;
      }
      case 'castOneFromHandFreeUpTo': {
        const { filter } = effect;
        const maxManaValue =
          typeof effect.maxManaValue === 'object'
            ? amountOf(effect.maxManaValue)
            : effect.maxManaValue;
        const manaValueLimit = maxManaValue === undefined ? Infinity : maxManaValue + 1;
        const exactly = effect.castEqual === undefined ? undefined : amountOf(effect.castEqual);
        const allowed = (card: EngineCardObject) => (definition: CardDefinition) =>
          (exactly === undefined || spellManaValue(definition, 0) === exactly) &&
          (filter === undefined ||
            selectMatches(spellCandidate(ctx, controller.id, definition, card.cardId), filter, {
              cardId: source.cardId,
              controllerId: controller.id,
            }));
        const eligible = controller.hand.filter((card) =>
          freeCardIsCastable(ctx, card, controller.id, manaValueLimit, 0, allowed(card)),
        );
        const limit = maxManaValue === undefined ? '' : ` with mana value ${maxManaValue} or less`;
        const instead = function* (): GameGen<void> {
          if (effect.otherwise !== undefined)
            yield* executeAbility(
              ctx,
              source,
              { ...ability, effects: effect.otherwise },
              targets,
              triggerObjectCardId,
              extraScope,
              countTargets,
              divisionAmounts,
            );
        };
        if (eligible.length === 0) {
          yield* instead();
          break;
        }
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: cast one spell${limit} without paying its mana cost, or decline.`,
          options: [
            ...eligible.map((card) =>
              cardOption(ctx, card, {
                viewerId: controller.id,
                type: 'castFree',
                description: `Cast ${card.name} without paying its mana cost`,
                verb: 'Cast for free',
              }),
            ),
            plainOption({ type: 'decline', description: 'Cast no spell', verb: 'Done' }),
          ],
        };
        if (outcome.index < eligible.length) {
          const chosen = eligible[outcome.index];
          if (chosen !== undefined)
            yield* resolveFreeCard(ctx, chosen, controller.id, manaValueLimit, 0, allowed(chosen));
        } else yield* instead();
        break;
      }
      case 'castCommanderFree': {
        const eligible = controller.commandZone.filter(
          (card) =>
            mayCastCommanderFromCommand(controller, card) &&
            freeCardIsCastable(ctx, card, controller.id),
        );
        if (eligible.length === 0) break;
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          cards: eligible,
          type: 'castFree',
          verb: 'Cast for free',
          describe: (card) => `Cast ${card.name} without paying its mana cost`,
          prompt: `${source.name}: cast your commander without paying its mana cost, or decline.`,
          decline: { type: 'decline', description: "Don't cast your commander", verb: 'Done' },
        });
        if (chosen !== null) yield* resolveFreeCard(ctx, chosen, controller.id);
        break;
      }
      case 'castForLifeFromZones': {
        const lifeFor = (card: EngineCardObject): number =>
          spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined);
        const zoneOf = (card: EngineCardObject): string =>
          controller.hand.includes(card) ? 'hand' : 'graveyard';
        const eligible = effect.zones
          .flatMap((zone) => (zone === 'hand' ? controller.hand : controller.graveyard))
          .filter(
            (card) =>
              selectMatches(cardZoneCandidate(ctx, card, controller.id), effect.selector, {
                cardId: source.cardId,
                controllerId: controller.id,
              }) && freeCardIsCastable(ctx, card, controller.id, Infinity, lifeFor(card)),
          );
        if (eligible.length === 0) break;
        const outcome = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `${source.name}: you may cast an artifact spell by paying life equal to its mana value.`,
          options: [
            ...eligible.map((card) =>
              cardOption(ctx, card, {
                viewerId: controller.id,
                type: 'castForLife',
                description: `Cast ${card.name} from your ${zoneOf(card)} for ${lifeFor(card)} life`,
                verb: 'Cast',
              }),
            ),
            plainOption({ type: 'decline', description: 'Cast no spell', verb: 'Done' }),
          ],
        };
        const chosen = outcome.index < eligible.length ? eligible[outcome.index] : undefined;
        if (chosen !== undefined)
          yield* resolveFreeCard(ctx, chosen, controller.id, Infinity, lifeFor(chosen));
        break;
      }
      case 'castAnyFromHandFree': {
        for (;;) {
          const eligible = controller.hand.filter((card) =>
            freeCardIsCastable(ctx, card, controller.id),
          );
          if (eligible.length === 0) break;
          const options = [
            ...eligible.map((card) =>
              cardOption(ctx, card, {
                type: 'castFree',
                description: `Cast ${card.name} without paying its mana cost`,
                verb: 'Cast for free',
              }),
            ),
            plainOption({ type: 'decline', description: 'Cast no more spells', verb: 'Done' }),
          ];
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `${source.name}: cast any number of spells from your hand for free. Choose one or Done.`,
            options,
          };
          if (outcome.index >= eligible.length) break;
          const chosen = eligible[outcome.index];
          if (chosen === undefined) break;
          yield* resolveFreeCard(ctx, chosen, controller.id);
        }
        break;
      }
      case 'registerDelayedTrigger': {
        assertDelayedTriggerEvent(effect.when);
        if (!['endStep', 'cleanup', 'onFire'].includes(effect.expiry))
          throw new Error('invalid delayed trigger expiry');
        // A delayed ability inherits the exact event/destination binding, including when
        // that object has already left. It cannot acquire a new incarnation by card identity.
        const eventBinding =
          effect.target === 'triggerObject'
            ? (scope.eventObjectDestinationId ?? scope.triggerObjectId ?? scope.eventObjectId)
            : undefined;
        const currentEventBinding =
          eventBinding === undefined ? undefined : movedReferent(eventBinding);
        const t =
          effect.target === 'triggerObject'
            ? triggerObjectCardId === undefined
              ? null
              : eventBinding === undefined
                ? (findPhysicalObjectByCardId(ctx, triggerObjectCardId)?.id ?? null)
                : currentEventBinding !== null &&
                    currentEventBinding !== undefined &&
                    findObjectById(ctx, currentEventBinding) !== undefined
                  ? currentEventBinding
                  : null
            : effect.target !== undefined
              ? ref(effect.target)
              : null;
        const targetPlayer =
          t === null ? undefined : ctx.state.players.find((player) => player.id === t);
        const targetStack =
          t === null ? undefined : ctx.state.stack.find((entry) => entry.id === t);
        const targetObject = t === null ? undefined : findObjectById(ctx, t);
        const capturedTargetController =
          typeof effect.target === 'number' && refControllerCache.has(effect.target)
            ? refControllerCache.get(effect.target)
            : (targetPlayer?.id ??
              targetStack?.controllerId ??
              (targetObject as unknown as { controllerId?: PlayerId } | undefined)?.controllerId ??
              (effect.target === 'triggerObject'
                ? (eventObjectFacts(ctx, scope)?.candidate.controllerId as PlayerId | undefined)
                : undefined));
        // A remembered trigger object that no longer exists anywhere (a token that died fighting
        // and ceased to exist) still names its card, so the delayed ability does nothing.
        const goneTriggerObjectCardId =
          t === null && effect.target === 'triggerObject' ? triggerObjectCardId : undefined;
        const targetId =
          t === null
            ? goneTriggerObjectCardId
            : targetPlayer !== undefined
              ? targetPlayer.id
              : (targetStack?.controllerId ?? targetObject?.cardId);
        const delayedController =
          effect.controller === 'targetController'
            ? (capturedTargetController ?? source.controllerId)
            : source.controllerId;
        const affectedPlayerId =
          effect.affectedPlayer === 'sourceController'
            ? source.controllerId
            : effect.affectedPlayer === 'activePlayer'
              ? ctx.state.currentTurnPlayer
              : effect.affectedPlayer === 'targetController'
                ? capturedTargetController
                : undefined;
        if (effect.affectedPlayer === 'targetController' && affectedPlayerId === undefined) {
          throw new Error(
            `engine bug: ${source.name} affected target controller could not be captured`,
          );
        }
        // `t` is the object's current id in whatever zone it is in; a creature that already died
        // keeps a graveyard id that no later battlefield object can ever match.
        // The trigger object as it was when the event fired, when the firing trigger captured
        // it: a creature blinked in response is a new object that never fought (CR 400.7).
        const rememberedObjectId =
          eventBinding !== undefined
            ? (currentEventBinding ?? eventBinding)
            : effect.sameObject === true || targetObject !== undefined
              ? (t ?? undefined)
              : undefined;
        ctx.state.delayedTriggers.push({
          id: `dt-${ctx.state.nextObjectNum++}`,
          sourceCardId: source.cardId,
          sourceOracleId: source.oracleId,
          controllerId: delayedController,
          ...(targetId !== undefined ? { targetId } : {}),
          ...(rememberedObjectId !== undefined ? { targetObjectId: rememberedObjectId } : {}),
          when: effect.when,
          ability: effect.ability,
          expiry: effect.expiry,
          ...(affectedPlayerId !== undefined ? { affectedPlayerId } : {}),
          ...(effect.player === 'you' ? { player: 'you' as const } : {}),
          ...(effect.ownedByYou === true ? { ownedByYou: true as const } : {}),
        });
        break;
      }
      case 'commandZoneToHand': {
        // Every commander the controller owns that is currently IN the command zone. A player
        // with partners has two; one already on the battlefield or in a graveyard is not here
        // and is correctly untouched.
        const owner = playerById(ctx, source.controllerId);
        const from =
          effect.andGraveyard === true
            ? [...owner.commandZone, ...owner.graveyard]
            : owner.commandZone;
        yield* moveObjects(
          ctx,
          from.filter((card) => owner.commanderCardIds.includes(card.cardId)),
          { zone: 'hand' },
        );
        break;
      }
      case 'commandZoneToBattlefield': {
        const t = ref(effect.target);
        if (t === null) break;
        const player = playerById(ctx, source.controllerId);
        const card = player.commandZone.find((c) => c.id === t);
        if (card) {
          yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: source.controllerId });
          if (effect.entersHaste) {
            ctx.state.effects.push({
              id: `eff-${ctx.state.nextObjectNum++}`,
              sourceId: source.cardId,
              description: `${card.name} gains haste until end of turn`,
              targetCardIds: [card.cardId],
              kind: 'grantKeyword',
              keyword: 'haste',
              timestamp: ctx.state.nextTimestamp++,
            });
          }
        }
        break;
      }
      case 'returnToCommandZone': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm) {
          yield* moveObject(ctx, perm, { zone: 'command' });
        }
        break;
      }
      case 'grantHasteToResolvingSpell': {
        const spell = ctx.state.stack.find((s) => s.kind === 'spell');
        if (spell) {
          spell.grantHasteOnResolution = true;
        }
        break;
      }
      case 'bounceUpTo6MV': {
        const eligible = ctx.state.battlefield.filter(
          (p) => !computeCharacteristics(ctx, p).types.includes('Land'),
        );
        if (eligible.length > 0) {
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt:
              'Kairi: choose nonland permanents with total mana value 6 or less to return to hands',
            options: [
              ...eligible.map((p) => ({
                type: 'returnToHand',
                description: `Return ${p.name}`,
                payload: p.id,
              })),
              { type: 'decline', description: 'Done returning permanents' },
            ],
          };
          if (outcome.index < eligible.length) {
            const chosen = eligible[outcome.index] as EnginePermanent;
            emit(ctx, 'returnToHand', { target: chosen.name, source: source.name });
            yield* moveObject(ctx, chosen, { zone: 'hand' });
          }
        }
        break;
      }
      case 'millAndReturnSpells': {
        // `library[0]` is the top of the library everywhere else in the engine (`drawCards`,
        // `moveObject`'s `libraryPosition: 'top'` via `unshift`) — this read the OTHER end,
        // milling from the bottom instead of the top.
        const n = Math.min(6, controller.library.length);
        for (let i = 0; i < n; i++) {
          const topCard = controller.library[0] as EngineCardObject;
          yield* moveObject(ctx, topCard, { zone: 'graveyard' });
          // The same per-card event the generic `mill` op emits, so "mills" reads the same.
          emit(
            ctx,
            'mill',
            { player: controller.id, cardId: topCard.cardId, name: topCard.name },
            controller.id,
          );
        }
        for (let pass = 0; pass < 2; pass++) {
          const spellsInGy = controller.graveyard.filter((c) => {
            const def = getDefByOracleId(ctx, c.oracleId, c.name);
            return def.types.includes('Instant') || def.types.includes('Sorcery');
          });
          if (spellsInGy.length === 0) break;
          const outcome = yield {
            decisionType: 'general',
            player: controller.id,
            prompt: `Kairi: choose instant/sorcery card from graveyard to return to hand (${pass + 1}/2)`,
            options: [
              // No raw `payload` — graveyard cards render in `ZoneStrip` for preview only, with
              // no click handler, so a payload-derived `subjectId` would strand the option
              // behind an unreachable "click the board object" affordance.
              ...spellsInGy.map((c) =>
                cardOption(ctx, c, {
                  viewerId: controller.id,
                  type: 'returnToHand',
                  description: `Return ${c.name} from graveyard`,
                  verb: 'Return to hand',
                }),
              ),
              plainOption({
                type: 'decline',
                description: 'Done returning spells',
                verb: 'Done',
                role: 'decline',
              }),
            ],
          };
          if (outcome.index >= spellsInGy.length) break;
          const chosen = spellsInGy[outcome.index] as EngineCardObject;
          emit(ctx, 'graveyardToHand', { target: chosen.name, source: source.name });
          yield* moveObject(ctx, chosen, { zone: 'hand' });
        }
        break;
      }
      case 'tapEach': {
        const skipper = effect.controlledBy === undefined ? null : ref(effect.controlledBy);
        for (const perm of massAffected(effect, extraScope?.eventPlayerId)) {
          if (effect.skipNextUntap === true && skipper !== null)
            perm.skipsUntapStepOf = [
              ...new Set([...(perm.skipsUntapStepOf ?? []), skipper as unknown as PlayerId]),
            ];
          if (perm.tapped) continue;
          perm.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', perm);
        }
        break;
      }
      case 'tapTarget': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm !== undefined && !perm.tapped) {
          perm.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', perm);
        }
        break;
      }
      case 'untapTarget': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm) untapPermanent(ctx, perm);
        break;
      }
      case 'skipNextUntapTarget': {
        const t = ref(effect.target);
        if (t === null) break;
        const perm = findPermanent(ctx, t);
        if (perm) perm.skipsNextUntap = true;
        break;
      }
      case 'holdTappedWhileYouControlSource': {
        const t = ref(effect.target);
        const perm = t === null ? undefined : findPermanent(ctx, t);
        const sourceObjectId = source.id ?? source.lastKnownFacts?.objectId;
        // The duration never starts once the source is gone or someone else's (CR 611.2b).
        if (
          perm === undefined ||
          !ctx.state.battlefield.some(
            (p) => p.id === sourceObjectId && p.controllerId === source.controllerId,
          )
        )
          break;
        (perm.heldTappedBy ??= []).push({
          sourceObjectId: sourceObjectId as ObjectId,
          controllerId: source.controllerId,
        });
        break;
      }
      case 'overloadBounceAllNonlandOpponents': {
        const toBounce = ctx.state.battlefield.filter((p) => {
          if (p.controllerId === source.controllerId) return false;
          const chars = computeCharacteristics(ctx, p);
          return !chars.types.includes('Land');
        });
        for (const perm of toBounce) {
          yield* moveObject(ctx, perm, { zone: 'hand' });
        }
        break;
      }
      case 'hideaway':
      case 'hideawayExileTop4': {
        const player = playerById(ctx, source.controllerId);
        const count = effect.op === 'hideaway' ? effect.count : 4;
        const top4 = player.library.slice(0, count);
        if (top4.length === 0) break;
        const chosenCard =
          top4.length === 1
            ? top4[0]!
            : ((yield* chooseCard(ctx, {
                player: source.controllerId,
                prompt: `Look at the top ${count} cards of your library. Exile one of them face down.`,
                cards: top4,
                type: 'hideawayExile',
                verb: 'Exile face down',
              })) ?? top4[0]!);
        const moved = (yield* moveObject(ctx, chosenCard, {
          zone: 'exile',
          faceDown: true,
        })) as EngineCardObject | null;
        if (moved !== null) {
          moved.attachedToCardId = source.cardId;
          if (source.id !== undefined) moved.attachedToObjectId = source.id;
        }

        yield* bottomCards(
          ctx,
          top4.filter((card) => card !== chosenCard),
        );
        break;
      }
      case 'playExiledCardFree': {
        const card = ctx.state.exile.find(
          (candidate) =>
            candidate.attachedToCardId === source.cardId &&
            (source.id === undefined || candidate.attachedToObjectId === source.id),
        );
        if (card === undefined) break;
        const def = getDefByOracleId(ctx, card.oracleId, card.name);
        const isLand = def.types.includes('Land');
        if (isLand && effect.castOnly === true) break;
        if (
          isLand
            ? ctx.state.currentTurnPlayer !== controller.id ||
              controller.landsPlayedThisTurn >= landPlayLimitFor(ctx, controller.id)
            : !freeCardIsCastable(ctx, card, controller.id)
        )
          break;
        const choice = yield {
          decisionType: 'general',
          player: controller.id,
          prompt: `Play ${card.name} without paying its mana cost?`,
          options: [
            { type: 'playFree', description: `Play ${card.name}` },
            { type: 'decline', description: 'Leave the card in exile' },
          ],
        };
        if (choice.index !== 0) break;
        if (isLand) {
          controller.landsPlayedThisTurn++;
          emit(
            ctx,
            'playLand',
            { player: controller.id, name: card.name, cardId: card.cardId },
            controller.id,
          );
          const from = card.zone;
          const played = yield* moveObject(ctx, card, {
            zone: 'battlefield',
            controllerId: controller.id,
            played: true,
          });
          queueLandPlayed(ctx, controller.id, played, from);
        } else {
          yield* resolveFreeCard(ctx, card, controller.id);
        }
        // "If you do": the card left exile, as it hasn't when the cast couldn't be finished.
        if (effect.then !== undefined && !ctx.state.exile.includes(card))
          yield* runWith(effect.then);
        break;
      }
      case 'flipCoin': {
        // CR 705.2: the flip is random; the game PRNG keeps replays deterministic.
        const won = yield* flipCoin(ctx, source, controller);
        emit(ctx, 'coinFlip', { player: controller.id, source: source.name, won }, controller.id);
        const branch = won ? effect.onWin : effect.onLose;
        if (branch.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: branch },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'returnExiledWithSource': {
        // The source as it last was: this resolves after it left the battlefield (CR 607.2a).
        const self = sourceObjectState(ctx, scope);
        const linked =
          self !== undefined && 'exiledWithIds' in self ? (self.exiledWithIds ?? []) : [];
        const { filter } = effect;
        const cards = ctx.state.exile.filter(
          (card) =>
            linked.includes(card.id) &&
            (effect.exceptTriggerObject !== true || card.cardId !== triggerObjectCardId) &&
            (filter === undefined ||
              selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
                cardId: source.cardId,
                controllerId: controller.id,
              })),
        );
        yield* moveObjects(ctx, cards, {
          zone: 'battlefield',
          ...(effect.under === 'you' ? { controllerId: controller.id } : {}),
          ...(effect.withCounter === undefined
            ? {}
            : { withCounters: { [effect.withCounter]: 1 } }),
          ...(effect.becomes === undefined ? {} : { becomes: effect.becomes }),
        });
        break;
      }
      case 'returnRandomExiledWithSourceToHand': {
        // The source as it is, or as it last was once sacrificed: its link survives (CR 607.2a).
        const self = sourceObjectState(ctx, scope);
        const linked = self !== undefined && 'exiledWithIds' in self ? self.exiledWithIds : [];
        const exiled = (linked ?? []).flatMap((objectId: string) => {
          const card = ctx.state.exile.find((entry) => entry.id === objectId);
          return card === undefined ? [] : [card];
        });
        const card = exiled[ctx.rng.nextInt(Math.max(1, exiled.length))];
        if (card === undefined) break;
        emit(ctx, 'returnToHand', { target: card.name, source: source.name });
        yield* moveObject(ctx, card, { zone: 'hand' });
        break;
      }
      case 'noOp':
        throw new Error('engine bug: executable noOp effect is prohibited');
      case 'putCounterOnChosenPerColor': {
        // Every choice is made before any counter moves: "for each color, put a counter" is one
        // instruction (CR 608.2d), and a counter changes no permanent's color anyway.
        const candidates = affectedBy(ctx, source, effect.selector).filter(
          (perm) => perm.controllerId === controller.id,
        );
        const chosen: EnginePermanent[] = [];
        for (const [color, colorName] of COLOR_NAMES) {
          const ofColor = candidates.filter((perm) =>
            computeCharacteristics(ctx, perm).colors.includes(color),
          );
          const pick = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: choose a ${colorName} permanent to get a ${effect.counter} counter`,
            cards: ofColor,
            type: 'putCounter',
            verb: 'Put a counter on',
            describe: (perm) => `Put a ${effect.counter} counter on ${perm.name} (${colorName})`,
          });
          if (pick !== null) chosen.push(pick);
        }
        const counts = new Map<EnginePermanent, number>();
        for (const perm of chosen) counts.set(perm, (counts.get(perm) ?? 0) + 1);
        const placed = yield* addCounterPlacements(
          ctx,
          source,
          [...counts].map(([perm, count]) => ({
            perm,
            counter: effect.counter,
            count,
            placingPlayerId: controller.id,
          })),
        );
        const received = [...placed.values()].filter((count) => count > 0).length;
        if (effect.winIfDistinctAtLeast !== undefined && received >= effect.winIfDistinctAtLeast)
          winTheGame(ctx, controller, source);
        break;
      }
      case 'becomeCopyOfBoundCard': {
        const bound = effectBindings.get(effect.binding);
        // Validation requires an earlier bind in this list, and a search that finds nothing
        // still binds `[]`, so an unset binding is an engine bug (ADR 0034 decision 2).
        if (bound === undefined)
          throw new EngineInvariantError(
            'resolve.becomeCopyOfBoundCard',
            `${source.name}: binding "${effect.binding}" was never set`,
          );
        const self = ctx.state.battlefield.find(
          (p) => p.cardId === source.cardId && (source.id === undefined || p.id === source.id),
        );
        // The bound card went to a graveyard, or to exile when a replacement effect such as Rest
        // in Peace moved it there instead. Either way it moved to a public zone, so this effect
        // can still find it by its stable card id (CR 400.7j), and the search still counts as
        // done.
        const card = [
          ...ctx.state.players.flatMap((player) => player.graveyard),
          ...ctx.state.exile,
        ].find((candidate) => bound.includes(candidate.cardId));
        if (self === undefined || card === undefined) break;
        applyCopyOfCard(ctx, self, card, { untilEot: effect.untilEot === true });
        emit(ctx, 'becomeCopy', {
          source: source.name,
          target: card.name,
          untilEot: effect.untilEot === true,
        });
        break;
      }
      case 'searchLibraryAnyNumber': {
        const namesakeId = effect.sameNameAs === undefined ? null : ref(effect.sameNameAs);
        const namesake = namesakeId === null ? undefined : findObjectById(ctx, namesakeId);
        yield* searchLibraryAnyNumber(
          ctx,
          source,
          controller,
          effect.sameNameAs === undefined
            ? effect
            : {
                ...effect,
                // A card that is gone has no name to share, so nothing is found.
                filter: allOf(effect.filter, { kind: 'name', value: namesake?.name ?? '' }),
              },
          effect.max === undefined ? undefined : amountOf(effect.max),
        );
        break;
      }
      case 'winGame':
        winTheGame(ctx, controller, source);
        break;
      case 'noMaximumHandSizeUntilYourNextTurn':
        controller.noMaximumHandSizeUntilNextTurn = true;
        break;
      case 'opponentsMay': {
        const accepted: EnginePlayerState[] = [];
        for (const opponent of opponentsOf(ctx, controller.id))
          if (
            yield* playerAccepts(
              opponent.id,
              `${effect.description}?`,
              `Accept: ${effect.description}`,
              'Decline',
            )
          )
            accepted.push(opponent);
        // Every target was checked for the controller as this began, and an opponent copying "that
        // creature" is not choosing it, so whose creature it is isn't asked again.
        const offered = {
          ...ability,
          targets: ability.targets.map(({ controller: _controller, ...spec }) => spec),
        };
        for (const step of effect.offer) {
          // The opponents who accepted create their tokens at the same time (CR 101.4).
          if (step.op === 'createToken') {
            yield* createTokenGroups(
              ctx,
              accepted.map(({ id }) => ({
                id,
                tokens: [
                  {
                    spec: step.spec,
                    count: evaluateValueIn(ctx, step.count, { ...scope, controllerId: id }),
                  },
                ],
              })),
            );
            continue;
          }
          for (const opponent of accepted)
            yield* executeAbility(
              ctx,
              { ...source, controllerId: opponent.id },
              { ...offered, effects: [step] },
              targets,
              triggerObjectCardId,
              extraScope,
              countTargets,
              divisionAmounts,
            );
        }
        if (accepted.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.reward.map((each) => timesCount(each, accepted.length)) },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'playersMayAvoid': {
        const asked =
          effect.everyone === true
            ? playersInApnapOrder(ctx)
            : effect.target === undefined
              ? opponentsOf(ctx, controller.id)
              : ctx.state.players.filter(
                  (player) => player.id === ref(effect.target as EffectRef) && !player.hasLost,
                );
        const loses = effect.loses === undefined ? 0 : amountOf(effect.loses);
        // Read as each player decides, and again once the sacrifices have happened (the source
        // itself may be what one of them changes).
        const damage = (): number =>
          effect.damagesRest === undefined ? 0 : Math.max(0, amountOf(effect.damagesRest));
        const sacrificed: EnginePermanent[] = [];
        const discarded: { player: EnginePlayerState; card: EngineCardObject }[] = [];
        const paid: { player: EnginePlayerState; life: number }[] = [];
        const tapped: EnginePermanent[] = [];
        const unavoided: EnginePlayerState[] = [];
        for (const player of asked) {
          const ways = effect.ways.flatMap(
            (way): { label: string; take: () => GameGen<void> }[] => {
              if (way.how === 'payLife') {
                if (player.life < way.amount || playerLifeLocked(ctx, player.id)) return [];
                return [
                  {
                    label: `Pay ${way.amount} life`,
                    // eslint-disable-next-line require-yield -- the other ways ask a question
                    take: function* () {
                      paid.push({ player, life: way.amount });
                    },
                  },
                ];
              }
              if (way.how === 'tapEventObject') {
                const id = ref('triggerObject');
                const entered = id === null ? undefined : findPermanent(ctx, id);
                return entered === undefined || entered.tapped
                  ? []
                  : [
                      {
                        label: `Tap ${entered.name}`,
                        // eslint-disable-next-line require-yield -- the other ways ask a question
                        take: function* () {
                          tapped.push(entered);
                        },
                      },
                    ];
              }
              if (way.how === 'discard')
                return player.hand.length === 0
                  ? []
                  : [
                      {
                        label: 'Discard a card',
                        take: function* () {
                          const card = yield* chooseCard(ctx, {
                            player: player.id,
                            prompt: `${source.name}: discard a card`,
                            cards: player.hand,
                            type: 'discard',
                            verb: 'Discard',
                          });
                          if (card !== null) discarded.push({ player, card });
                        },
                      },
                    ];
              const candidates = ctx.state.battlefield.filter(
                (perm) =>
                  perm.controllerId === player.id &&
                  canBeSacrificed(ctx, perm) &&
                  matchesSelector(ctx, perm, way.filter, source),
              );
              const needed = way.count ?? 1;
              return candidates.length < needed
                ? []
                : [
                    {
                      label:
                        needed === 1 ? 'Sacrifice a permanent' : `Sacrifice ${needed} permanents`,
                      take: function* () {
                        for (let n = 0; n < needed; n++) {
                          const perm = yield* chooseCard(ctx, {
                            player: player.id,
                            prompt: `${source.name}: choose a permanent to sacrifice`,
                            cards: candidates.filter((perm) => !sacrificed.includes(perm)),
                            type: 'sacrifice',
                            verb: 'Sacrifice',
                          });
                          if (perm !== null) sacrificed.push(perm);
                        }
                      },
                    },
                  ];
            },
          );
          if (ways.length === 0) {
            unavoided.push(player);
            continue;
          }
          const outcome = yield {
            decisionType: 'general' as const,
            player: player.id,
            prompt: `${source.name}: ${ability.description ?? 'choose what to do'}`,
            options: [
              ...ways.map((way) => ({ type: 'accept', description: way.label })),
              {
                type: 'decline',
                description:
                  loses > 0
                    ? `Lose ${loses} life`
                    : damage() > 0
                      ? `Take ${damage()} damage`
                      : "Don't",
              },
            ],
          };
          const way = ways[outcome.index];
          if (way === undefined) unavoided.push(player);
          else yield* way.take();
        }
        // Chosen in turn order, then done together (CR 101.4).
        yield* movePermanentsToGraveyard(ctx, sacrificed, 'sacrifice');
        for (const { player, card } of discarded)
          yield* discardCard(ctx, card, player.id, 'effect');
        for (const { player, life } of paid) payLife(ctx, player, life);
        for (const permanent of tapped) {
          permanent.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', permanent);
        }
        if (loses > 0) for (const player of unavoided) loseLife(ctx, player, loses);
        const burn = damage();
        if (burn > 0)
          for (const player of unavoided) yield* dealDamageToObject(ctx, source, player.id, burn);
        if (effect.otherwise !== undefined && unavoided.length > 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.otherwise },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'playersMayPayThen':
        if (yield* playersMayPay(ctx, source, effect)) yield* runWith(effect.then);
        break;
      case 'counterSourceSpell': {
        const spell = ctx.state.stack.find(
          (entry) => entry.kind === 'spell' && entry.sourceCardId === source.cardId,
        );
        if (spell !== undefined) yield* counterStackObject(ctx, source, spell.id);
        break;
      }
      case 'takeFromHand': {
        const ownerId = ref(effect.target);
        const owner = ctx.state.players.find((player) => player.id === ownerId);
        if (owner === undefined || owner.hasLost) break;
        yield* takeFromHand(ctx, source, controller, owner, effect);
        break;
      }
      case 'exileCardThenByType': {
        const id =
          effect.targetSlot === undefined
            ? (ref(effect.target as EffectRef) as ObjectId | null)
            : (chosenReferents(effect.targetSlot)[0] ?? null);
        const matched = yield* exileCardMatching(
          ctx,
          source,
          id,
          effect.branches.map((branch) => branch.filter),
        );
        for (const [index, branch] of effect.branches.entries())
          if (matched[index] === true) yield* runWith(branch.effects);
        break;
      }
      case 'sacrificeSourceThen': {
        const permanent = sourcePermanent();
        if (
          permanent === undefined ||
          permanent.controllerId !== controller.id ||
          !canBeSacrificed(ctx, permanent)
        )
          break;
        yield* moveObject(ctx, permanent, { zone: 'graveyard', reason: 'sacrifice' });
        yield* runWith(effect.then);
        break;
      }
      case 'eventPlayerSacrificesCreatureOrElse': {
        const player = drawRecipient('eventPlayer');
        const creatures = ctx.state.battlefield.filter(
          (perm) => perm.controllerId === player.id && isCreaturePermanent(ctx, perm),
        );
        if (player.hasLost || !(yield* playerSacrificesCreature(ctx, source, player, creatures)))
          yield* runWith(effect.otherwise);
        break;
      }
      case 'damageEventPlayerOrPlaneswalker':
        yield* damagePlayerOrPlaneswalker(
          ctx,
          source,
          controller,
          drawRecipient('eventPlayer'),
          amountOf(effect.amount),
        );
        break;
      case 'damageAttackGroup':
        yield* damageAttackGroup(ctx, source, scope.attackGroupIds ?? [], amountOf(effect.amount));
        break;
      case 'anyPlayerMayTakeDamage': {
        const taking: EnginePlayerState[] = [];
        const asked =
          effect.controllerOfTarget === undefined
            ? undefined
            : ref({ controllerOf: effect.controllerOfTarget });
        for (const player of playersInApnapOrder(ctx))
          if (
            !player.hasLost &&
            (asked === undefined || player.id === asked) &&
            (yield* playerAccepts(
              player.id,
              `have it deal ${effect.amount} damage to you?`,
              `Take ${effect.amount} damage`,
              'Decline',
            ))
          )
            taking.push(player);
        for (const player of taking)
          yield* dealDamageToObject(ctx, source, player.id, effect.amount);
        if (taking.length === 0)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.otherwise },
            targets,
            triggerObjectCardId,
            extraScope,
            countTargets,
            divisionAmounts,
          );
        break;
      }
      case 'keepTotalPowerSacrificeRest': {
        const doomed: EnginePermanent[] = [];
        for (const player of playersInApnapOrder(ctx)) {
          if (player.hasLost) continue;
          const pool = ctx.state.battlefield.filter(
            (perm) => perm.controllerId === player.id && isCreaturePermanent(ctx, perm),
          );
          const kept = new Set<EnginePermanent>();
          for (;;) {
            const total = [...kept].reduce((sum, perm) => sum + effectivePT(ctx, perm).power, 0);
            const candidates = pool.filter(
              (perm) => !kept.has(perm) && total + effectivePT(ctx, perm).power <= effect.max,
            );
            if (candidates.length === 0) break;
            const chosen = yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: choose creatures to keep, total power ${effect.max} or less (${total} so far)`,
              cards: candidates,
              type: 'keep',
              verb: 'Keep',
              decline: { type: 'decline', description: 'Keep no more', verb: 'Done' },
            });
            if (chosen === null) break;
            kept.add(chosen);
          }
          doomed.push(...pool.filter((perm) => !kept.has(perm) && canBeSacrificed(ctx, perm)));
        }
        yield* movePermanentsToGraveyard(ctx, doomed, 'sacrifice');
        break;
      }
      case 'discardDownTo': {
        const kept = new Set<ObjectId>();
        const keep = Math.max(0, amountOf(effect.keep));
        while (kept.size < Math.min(keep, controller.hand.length)) {
          const card = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: choose a card to keep${pickOf(kept.size, keep)}`,
            cards: controller.hand.filter((entry) => !kept.has(entry.id)),
            type: 'keep',
            verb: 'Keep',
          });
          if (card === null) break;
          kept.add(card.id);
        }
        for (const card of controller.hand.filter((entry) => !kept.has(entry.id)))
          yield* discardCard(ctx, card, controller.id, 'effect');
        break;
      }
      case 'noMaximumHandSizeForRestOfGame':
        // A rule change for the rest of the game (CR 402.2): it outlives its source.
        controller.noMaximumHandSizeForRestOfGame = true;
        emit(
          ctx,
          'noMaximumHandSize',
          { player: controller.id, source: source.name },
          controller.id,
        );
        break;
      case 'rollDie': {
        if (!Number.isInteger(effect.sides) || effect.sides < 2)
          throw new EngineInvariantError(
            'resolve.rollDie',
            `a die needs 2+ sides, got ${effect.sides}`,
          );
        scope.dieRolled = rollDice(ctx, controller.id, source.name, 1, effect.sides)[0]!;
        break;
      }
      case 'rollDice': {
        const results = rollDice(
          ctx,
          controller.id,
          source.name,
          amountOf(effect.count),
          effect.sides,
        );
        const even = results.filter((result) => result % 2 === 0).length;
        if (even > 0)
          yield* executeAbility(
            ctx,
            source,
            {
              ...ability,
              effects: [
                {
                  op: 'createToken',
                  spec: effect.tokenPerEven,
                  count: { kind: 'const', n: even },
                  tapped: true,
                },
              ],
            },
            targets,
          );
        const { result: wanted, times } = effect.winIfRolled;
        if (results.filter((result) => result === wanted).length === times)
          winTheGame(ctx, controller, source);
        break;
      }
      case 'lookAtTopCastOneFree':
        yield* lookAtTopCastOneFree(
          ctx,
          source,
          controller.id,
          amountOf(effect.count),
          effect.manaValueAtMost,
        );
        break;
      case 'exileTopTokenPerChosenColor': {
        const color = yield* chooseColor(ctx, controller.id, source);
        const target = ref(effect.target);
        if (target === null) break;
        const matching = yield* exileTopCountingColor(
          ctx,
          controller.id,
          target as unknown as PlayerId,
          amountOf(effect.count),
          color,
        );
        if (matching > 0)
          yield* executeAbility(
            ctx,
            source,
            {
              ...ability,
              effects: [
                { op: 'createToken', spec: effect.token, count: { kind: 'const', n: matching } },
              ],
            },
            targets,
          );
        break;
      }
      case 'removeUpToCountersPumpSource': {
        const target = ref(effect.target);
        const permanent = target === null ? undefined : findPermanent(ctx, target);
        if (permanent === undefined) break;
        const removed = yield* removeUpToCounters(
          ctx,
          source,
          controller.id,
          permanent,
          amountOf(effect.count),
        );
        const self = source.id === undefined ? undefined : findPermanent(ctx, source.id);
        if (removed > 0 && self !== undefined) pumpUntilEot(self, removed, 0);
        break;
      }
      case 'amass': {
        const armies = () =>
          ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === controller.id &&
              computeCharacteristics(ctx, perm).types.includes('Creature') &&
              computeCharacteristics(ctx, perm).subtypes.includes('Army'),
          );
        if (armies().length === 0)
          yield* createTokensThatMayDevour(
            ctx,
            creatureToken({
              name: `${effect.subtype} Army`,
              subtypes: [effect.subtype, 'Army'],
              colors: ['B'],
              power: 0,
              toughness: 0,
            }),
            1,
            controller.id,
            false,
          );
        const army = yield* chooseCard(ctx, {
          player: controller.id,
          prompt: `${source.name}: choose an Army creature you control to amass`,
          cards: armies(),
          type: 'chooseArmy',
          verb: 'Choose',
        });
        if (army === null) break;
        yield* addCounters(ctx, source, army, '+1/+1', amountOf(effect.count));
        if (!computeCharacteristics(ctx, army).subtypes.includes(effect.subtype))
          ctx.state.effects.push({
            id: `eff-${ctx.state.nextObjectNum++}`,
            sourceId: source.cardId,
            description: `${army.name} becomes ${effect.subtype === 'Orc' ? 'an' : 'a'} ${effect.subtype}`,
            targetCardIds: [army.cardId],
            targetObjectIds: [army.id],
            kind: 'addTypes',
            addSubtypes: [effect.subtype],
            duration: 'permanent',
            timestamp: ctx.state.nextTimestamp++,
          });
        if (effect.thenWithArmy !== undefined)
          yield* executeAbility(
            ctx,
            source,
            { ...ability, effects: effect.thenWithArmy },
            targets,
            army.cardId,
            { ...extraScope, ...eventObjectScope(ctx, army), triggerObjectId: army.id },
            countTargets,
            divisionAmounts,
          );
        if (effect.then !== undefined)
          ctx.state.pendingTriggers.push({
            controllerId: source.controllerId,
            sourceCardId: source.cardId,
            ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
            sourceOracleId: source.oracleId,
            sourceName: ctx.defs.get(source.oracleId)?.name ?? source.name,
            ability: effect.then,
            triggerObjectCardId: army.cardId,
            scope: eventObjectScope(ctx, army),
          });
        break;
      }
      case 'exchangeControl': {
        const [a, b] =
          effect.targetSlot === undefined
            ? [effect.first, effect.second].map((each) => {
                const id = each === undefined ? null : ref(each);
                return id === null ? undefined : findPermanent(ctx, id);
              })
            : legalChosenPermanents(effect.targetSlot);
        const exchanged = a !== undefined && b !== undefined && a.controllerId !== b.controllerId;
        if (exchanged) {
          const [toA, toB] = [b.controllerId, a.controllerId];
          changeController(ctx, a, toA);
          changeController(ctx, b, toB);
          for (const [perm, newController] of [
            [a, toA],
            [b, toB],
          ] as const)
            emit(ctx, 'gainControl', { source: source.name, target: perm.name, newController });
        }
        if (
          effect.ifNeitherYours !== undefined &&
          ![a, b].some((perm) => perm?.controllerId === controller.id)
        )
          yield* runWith(effect.ifNeitherYours);
        break;
      }
      case 'earthbend': {
        const t = ref(effect.target);
        const land = t === null ? undefined : findPermanent(ctx, t);
        if (land === undefined) break;
        const count = Math.max(0, amountOf(effect.count));
        ctx.state.effects.push({
          id: `eff-${ctx.state.nextObjectNum++}`,
          sourceId: source.cardId,
          description: `${land.name} is a 0/0 creature with haste that's still a land`,
          targetCardIds: [land.cardId],
          targetObjectIds: [land.id],
          kind: 'changeCharacteristics',
          changes: [
            { op: { layer: 4, addTypes: ['Creature'] } },
            { op: { layer: 6, addKeyword: 'haste' } },
            {
              op: {
                layer: 7,
                sublayer: 'b',
                power: { kind: 'const', n: 0 },
                toughness: { kind: 'const', n: 0 },
              },
            },
          ],
          duration: 'permanent',
          timestamp: ctx.state.nextTimestamp++,
        });
        yield* addCounters(ctx, source, land, '+1/+1', count);
        // The ability waits for this exact object to die or be exiled; either one ends it.
        for (const leaves of [
          { when: 'dies' as const },
          { when: 'leavesBattlefield' as const, leavesTo: 'exile' as const },
        ])
          ctx.state.delayedTriggers.push({
            id: `dt-${ctx.state.nextObjectNum++}`,
            sourceCardId: source.cardId,
            sourceOracleId: source.oracleId,
            controllerId: controller.id,
            targetId: land.cardId,
            targetObjectId: land.id,
            ...leaves,
            expiry: 'onFire',
            ability: {
              kind: 'triggered',
              targets: [],
              effects: [{ op: 'returnEarthbentLand' }],
              description: `When ${land.name} dies or is put into exile, return it to the battlefield tapped`,
            },
          });
        emit(ctx, 'earthbend', { source: source.name, target: land.name, amount: count });
        break;
      }
      case 'returnEarthbentLand': {
        const left = scope.triggerObjectId ?? scope.eventObjectId;
        const card = [
          ...ctx.state.players.flatMap((player) => player.graveyard),
          ...ctx.state.exile,
        ].find((candidate) => left !== undefined && candidate.leftBattlefieldObjectId === left);
        if (card === undefined) break;
        const returned = yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: controller.id,
          entersTapped: true,
        });
        if (returned?.zone === 'battlefield')
          emit(ctx, 'returnToBattlefield', { target: returned.name, source: source.name });
        break;
      }
      case 'airbend': {
        const chosen =
          effect.targetSlot === undefined
            ? [ref(effect.target ?? 'source')].flatMap((id) => {
                const perm = id === null ? undefined : findPermanent(ctx, id);
                return perm === undefined ? [] : [perm];
              })
            : legalChosenPermanents(effect.targetSlot);
        if (chosen.length === 0) break;
        for (const perm of chosen) emit(ctx, 'exile', { target: perm.name, source: source.name });
        const moved = yield* movePermanentsTogether(ctx, chosen, { zone: 'exile' });
        // A token ceases to exist in exile (CR 111.7), so there is no card to cast.
        for (const card of moved)
          if (card?.zone === 'exile') (card as EngineCardObject).airbent = true;
        break;
      }
      case 'cumulativeUpkeep': {
        const perm = sourcePermanent();
        if (perm === undefined) break;
        yield* addCounters(ctx, source, perm, 'age', 1);
        const paid = yield* payCumulativeUpkeep(
          ctx,
          source,
          controller,
          effect.pay,
          perm.counters['age'] ?? 0,
        );
        if (paid) break;
        // Only its controller can sacrifice it (CR 701.21a).
        if (perm.controllerId === controller.id && canBeSacrificed(ctx, perm))
          yield* moveObject(ctx, perm, { zone: 'graveyard', reason: 'sacrifice' });
        break;
      }
      case 'payLifeOrTopDrawnCards': {
        const count = amountOf(effect.count);
        const life = amountOf(effect.life);
        const chosen: EngineCardObject[] = [];
        for (let i = 0; i < count; i++) {
          const candidates = controller.hand.filter(
            (card) => card.drawnOnTurn === ctx.state.turnNumber && !chosen.includes(card),
          );
          // "Choose two": as many as possible when fewer were drawn and kept.
          if (candidates.length === 0) break;
          const card = yield* chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: choose a card in your hand drawn this turn${pickOf(i, count)}`,
            cards: candidates,
            type: 'chooseCard',
            verb: 'Choose',
          });
          if (card === null) break;
          chosen.push(card);
        }
        for (const card of chosen) {
          if (!controller.hand.includes(card)) continue;
          const canPay =
            life === 0 || (controller.life >= life && !playerLifeLocked(ctx, controller.id));
          const pay = canPay
            ? (yield {
                decisionType: 'general',
                player: controller.id,
                prompt: `${source.name}: pay ${life} life to keep ${card.name}, or put it on top of your library?`,
                options: [
                  { type: 'payLife', description: `Pay ${life} life: keep ${card.name}` },
                  { type: 'decline', description: `Put ${card.name} on top of your library` },
                ],
              }).index === 0
            : false;
          if (pay) payLife(ctx, controller, life);
          else yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'top' });
        }
        break;
      }
      case 'returnCardFromGraveyardToHand': {
        const selectorSource = { cardId: source.cardId, controllerId: controller.id };
        const eligible = controller.graveyard.filter((card) =>
          selectMatches(cardZoneCandidate(ctx, card, controller.id), effect.filter, selectorSource),
        );
        if (effect.random === true) {
          if (eligible.length === 0) break;
          const card = eligible[ctx.rng.nextInt(eligible.length)] as EngineCardObject;
          yield* moveObject(ctx, card, { zone: 'hand' });
          break;
        }
        if (effect.upTo !== undefined) {
          const returned: EngineCardObject[] = [];
          while (returned.length < effect.upTo && returned.length < eligible.length) {
            const card = yield* chooseCard(ctx, {
              player: controller.id,
              prompt: `${source.name}: return up to ${counted(effect.upTo, 'card')} from your graveyard to your hand`,
              cards: eligible.filter((candidate) => !returned.includes(candidate)),
              type: 'returnToHand',
              verb: 'Return',
              decline: { type: 'decline', description: 'Return no more cards', verb: 'Done' },
            });
            if (card === null) break;
            returned.push(card);
          }
          yield* moveObjects(ctx, returned, { zone: 'hand' });
          break;
        }
        const chosen = yield* chooseCard(ctx, {
          player: controller.id,
          prompt:
            effect.to === 'libraryTop'
              ? `${source.name}: put a card from your graveyard on top of your library`
              : `${source.name}: return a card from your graveyard to your hand`,
          cards: eligible,
          type: effect.to === 'libraryTop' ? 'putOnLibrary' : 'returnToHand',
          verb: effect.to === 'libraryTop' ? 'Put on top' : 'Return',
          ...(effect.optional === true
            ? {
                decline: { type: 'decline', description: "Don't return a card", verb: 'Decline' },
              }
            : {}),
        });
        if (chosen !== null)
          yield* moveObject(
            ctx,
            chosen,
            effect.to === 'libraryTop'
              ? { zone: 'library', libraryPosition: 'top' }
              : { zone: 'hand' },
          );
        break;
      }

      default:
        assertNever(effect, 'Effect executor');
    }
    // Damage an effect owes for preventing damage is dealt right after that damage event, not
    // as a trigger (Deflecting Palm's rulings).
    yield* flushDamageReflections(ctx);
  }
  yield* closeLifelinkBatch();
}

/**
 * Deal the damage that prevention effects queued as "deals that much damage to ..." (Deflecting
 * Palm). It is dealt by the preventing effect as last known, through the same damage pipeline, so
 * it can itself be modified or prevented, which may queue more.
 */
export function* flushDamageReflections(ctx: GameContext): GameGen<void> {
  // "Prevent that damage and put that many +1/+1 counters on it" (Gatta and Luzzu).
  const grown = ctx.state.preventedCounters ?? [];
  delete ctx.state.preventedCounters;
  for (const { objectId, counter, amount, source } of grown) {
    const perm = findPermanent(ctx, objectId);
    if (perm !== undefined) yield* addCounters(ctx, source, perm, counter, amount);
  }
  // "You gain life equal to the damage prevented this way" (Chant of Vitu-Ghazi), one gain for
  // the damage prevented at the same time.
  const owed = ctx.state.preventedLifeGain ?? [];
  delete ctx.state.preventedLifeGain;
  for (const playerId of new Set(owed.map((entry) => entry.playerId)))
    yield* gainLife(
      ctx,
      playerById(ctx, playerId),
      owed.reduce((sum, entry) => sum + (entry.playerId === playerId ? entry.amount : 0), 0),
    );
  if (ctx.state.damageReflections.length === 0) return;
  // Reflected damage is its own damage event, so its lifelink is not summed into an open batch.
  const batch = ctx.lifelinkBatch;
  const { damageDealtBatch: dealtBatch, damageRun } = ctx;
  delete ctx.lifelinkBatch;
  delete ctx.damageDealtBatch;
  delete ctx.damageRun;
  while (ctx.state.damageReflections.length > 0) {
    const reflection = ctx.state.damageReflections.shift()!;
    ctx.state.damageChain = reflection.chain;
    yield* dealDamageToObject(
      ctx,
      reflection.effectSource,
      reflection.toId as unknown as ObjectId,
      reflection.amount,
    );
    ctx.state.damageChain = [];
  }
  if (batch !== undefined) ctx.lifelinkBatch = batch;
  if (dealtBatch !== undefined) ctx.damageDealtBatch = dealtBatch;
  if (damageRun !== undefined) ctx.damageRun = damageRun;
}

/**
 * "Add X mana in any combination of colors" (Klauth) — mana entering the pool from a
 * RESOLVING ability rather than an activation (CR 605 vs the stack). The whole distribution is
 * one decision so an AI provider makes one call rather than one call per mana.
 */
function* addManaFromAbility(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: Extract<Effect, { op: 'addMana' }>,
  amount: number,
  /** Who chooses the color: the player who gets the mana, unless the ability's controller does. */
  chooser: EnginePlayerState = controller,
): GameGen<void> {
  // "Mana from an artifact source" (Coin of Mastery).
  const maker = ctx.state.battlefield.find((perm) => perm.id === source.id);
  const fromArtifact = (maker === undefined
    ? (source.lastKnownFacts?.candidate.types ?? [])
    : computeCharacteristics(ctx, maker).types
  ).includes('Artifact')
    ? { fromArtifact: true as const }
    : {};
  const palette = effect.colors === 'any' ? ALL_COLORS : effect.colors;

  // Checked BEFORE the palette, because fixed symbols do not use one. A producer that spells the
  // symbols out passes `colors: []` (there is no choice to make), and the empty-palette guard
  // below used to swallow it — the mana was never added, silently.
  if (effect.fixedSymbols !== undefined) {
    const produced = effect.fixedSymbols.map((symbol) => ({
      symbol,
      ...(effect.restriction !== undefined ? { restriction: effect.restriction } : {}),
      ...(effect.persistent ? { persistent: effect.persistent } : {}),
      ...fromArtifact,
    }));
    addMana(controller, produced);
    emit(ctx, 'manaAdded', {
      source: source.name,
      player: controller.id,
      symbols: produced.map((entry) => entry.symbol),
    });
    return;
  }

  if (amount <= 0 || palette.length === 0) return;

  // One allowed color is not a choice (brief §5.1 — never ask when there is one legal answer).
  // Jeska's Will's "Add {R} for each card in target opponent's hand" is this case: a computed
  // AMOUNT with a single color, which the distribute prompt below would turn into a decision
  // with exactly one outcome.
  const only = palette.length === 1 ? palette[0] : undefined;
  if (only !== undefined) {
    const produced: ManaEntry[] = Array.from({ length: amount }, () => ({
      symbol: only,
      ...(effect.restriction !== undefined ? { restriction: effect.restriction } : {}),
      ...(effect.persistent ? { persistent: effect.persistent } : {}),
      ...fromArtifact,
    }));
    addMana(controller, produced);
    emit(ctx, 'manaAdded', {
      source: source.name,
      player: controller.id,
      symbols: produced.map((entry) => entry.symbol),
    });
    return;
  }

  if (effect.oneColor === true) {
    const outcome = yield {
      decisionType: 'general',
      player: chooser.id,
      prompt: `${source.name}: choose the color of all ${amount} mana.`,
      options: palette.map((sym) => ({
        type: 'addMana',
        description: `Add ${amount} {${sym}}`,
      })),
    };
    const symbol = optionAt(palette, outcome, 'resolve.addManaFromAbility');
    yield* addManaFromAbility(ctx, source, controller, { ...effect, colors: [symbol] }, amount);
    return;
  }

  const outcome = yield {
    decisionType: 'general',
    player: controller.id,
    prompt: `${source.name}: divide ${amount} mana among the colors.`,
    options: palette.map((sym) => ({
      type: 'addMana',
      description: `Distribute ${amount} mana (allowed: {${sym}} and the other listed colors)`,
    })),
    manaSplit: { amount, colors: [...palette] },
  };
  const split = outcome.manaSplit ?? {};
  const validSplit =
    palette.every((sym) => Number.isInteger(split[sym]) && (split[sym] ?? 0) >= 0) &&
    Object.entries(split).every(
      ([sym, count]) =>
        palette.some((allowed) => allowed === sym) && Number.isInteger(count) && count >= 0,
    ) &&
    palette.reduce((total, sym) => total + (split[sym] ?? 0), 0) === amount;
  const counts = validSplit
    ? split
    : { [optionAt(palette, outcome, 'resolve.addManaFromAbility')]: amount };
  const produced: ManaEntry[] = [];
  for (const sym of palette) {
    for (let i = 0; i < (counts[sym] ?? 0); i++) {
      produced.push({
        symbol: sym,
        ...(effect.restriction !== undefined ? { restriction: effect.restriction } : {}),
        ...(effect.persistent ? { persistent: effect.persistent } : {}),
        ...fromArtifact,
      });
    }
  }
  addMana(controller, produced);
  emit(ctx, 'manaAdded', {
    source: source.name,
    player: controller.id,
    symbols: produced.map((e) => e.symbol),
  });
}

/**
 * Cumulative upkeep's cost, paid once for each age counter or not at all (CR 702.24a). Each
 * choice in it is made separately, and every choice is made before anything is paid. Answers
 * whether it was paid.
 */
function* payCumulativeUpkeep(
  ctx: GameContext,
  source: EffectSource,
  payer: EnginePlayerState,
  pay: Extract<Effect, { op: 'cumulativeUpkeep' }>['pay'],
  times: number,
): GameGen<boolean> {
  const opponents = opponentsOf(ctx, payer.id);
  const gainers = opponents.filter(
    (player) => !playerLifeGainLocked(ctx, player.id) && !lifeGainProhibited(ctx, player.id),
  );
  const creatures = ctx.state.battlefield.filter((perm) =>
    computeCharacteristics(ctx, perm).types.includes('Creature'),
  );
  const mine = creatures.filter(
    (perm) => perm.controllerId === payer.id && canBeSacrificed(ctx, perm),
  );
  const theirs = creatures.filter((perm) =>
    opponents.some((player) => player.id === perm.controllerId),
  );
  const what = {
    addRed: { payable: true, label: `add ${'{R}'.repeat(times)}` },
    sacrificeCreature: {
      payable: mine.length >= times,
      label: `sacrifice ${times} creature${times === 1 ? '' : 's'}`,
    },
    opponentGainsLife: {
      payable: gainers.length > 0,
      label: `have an opponent gain 1 life, ${times} time${times === 1 ? '' : 's'}`,
    },
    counterOnOpposingCreature: {
      payable: theirs.length > 0,
      label: `put a +1/+1 counter on a creature an opponent controls, ${times} time${times === 1 ? '' : 's'}`,
    },
  }[pay];
  if (times === 0) return true;
  if (!what.payable) return false;
  const outcome = yield {
    decisionType: 'general' as const,
    player: payer.id,
    prompt: `${source.name}: pay its cumulative upkeep (${what.label}) or sacrifice it.`,
    options: [
      plainOption({ type: 'payCost', description: `Pay: ${what.label}`, verb: 'Pay' }),
      plainOption({
        type: 'decline',
        description: `Sacrifice ${source.name}`,
        verb: "Don't pay",
        role: 'decline',
      }),
    ],
  };
  if (outcome.index !== 0) return false;

  if (pay === 'addRed') {
    addMana(
      payer,
      Array.from({ length: times }, () => ({ symbol: 'R' as const })),
    );
    emit(ctx, 'manaAdded', {
      source: source.name,
      player: payer.id,
      symbols: Array.from({ length: times }, () => 'R'),
    });
    return true;
  }
  if (pay === 'opponentGainsLife') {
    const amounts = new Map<PlayerId, number>();
    for (let i = 0; i < times; i++) {
      const chosen =
        gainers.length === 1
          ? (gainers[0] as EnginePlayerState)
          : optionAt(
              gainers,
              yield {
                decisionType: 'general' as const,
                player: payer.id,
                prompt: `${source.name}: choose an opponent to gain 1 life${pickOf(i, times)}`,
                options: gainers.map((player) =>
                  plainOption({
                    type: 'choosePlayer',
                    description: `${player.id} gains 1 life`,
                    verb: 'Choose',
                  }),
                ),
              },
              'resolve.cumulativeUpkeep',
            );
      amounts.set(chosen.id, (amounts.get(chosen.id) ?? 0) + 1);
    }
    for (const [playerId, amount] of amounts)
      for (let i = 0; i < amount; i++)
        yield* gainLifeForPlayers(ctx, [{ player: playerById(ctx, playerId), amount: 1 }]);
    return true;
  }
  const chosen: EnginePermanent[] = [];
  for (let i = 0; i < times; i++) {
    const sacrificing = pay === 'sacrificeCreature';
    const card = yield* chooseCard(ctx, {
      player: payer.id,
      prompt: sacrificing
        ? `${source.name}: choose a creature to sacrifice${pickOf(i, times)}`
        : `${source.name}: choose a creature to put a +1/+1 counter on${pickOf(i, times)}`,
      cards: sacrificing ? mine.filter((perm) => !chosen.includes(perm)) : theirs,
      type: sacrificing ? 'sacrifice' : 'chooseCreature',
      verb: sacrificing ? 'Sacrifice' : 'Choose',
    });
    if (card === null) return false;
    chosen.push(card);
  }
  if (pay === 'sacrificeCreature')
    yield* movePermanentsTogether(ctx, chosen, { zone: 'graveyard' }, 'sacrifice');
  else for (const perm of chosen) yield* addCounters(ctx, source, perm, '+1/+1', 1);
  return true;
}

/**
 * What an ability says about the permanent it just put onto the battlefield (Whip of Erebos, Sneak
 * Attack): haste, an exile-instead replacement and a delayed exile or sacrifice, all of that one
 * object (CR 400.7). A card that didn't end up on the battlefield gets none of it.
 */
export function applyTemporaryStay(
  ctx: GameContext,
  source: EffectSource,
  entered: EngineObject,
  stay: TemporaryStay,
): void {
  if (entered.zone !== 'battlefield') return;
  const permanent = entered as EnginePermanent;
  if (stay.exileIfLeaves === true) permanent.exileIfLeavesBattlefield = true;
  if (stay.haste !== undefined)
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: source.cardId,
      description:
        stay.haste === 'permanent'
          ? `${permanent.name} gains haste`
          : `${permanent.name} gains haste until end of turn`,
      targetCardIds: [permanent.cardId],
      targetObjectIds: [permanent.id],
      kind: 'grantKeyword',
      keyword: 'haste',
      ...(stay.haste === 'permanent' ? { duration: 'permanent' as const } : {}),
      timestamp: ctx.state.nextTimestamp++,
    });
  if (stay.keyword !== undefined)
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: source.cardId,
      description: `${permanent.name} gains ${stay.keyword} until end of turn`,
      targetCardIds: [permanent.cardId],
      targetObjectIds: [permanent.id],
      kind: 'grantKeyword',
      keyword: stay.keyword,
      timestamp: ctx.state.nextTimestamp++,
    });
  if (stay.returnAtEndOfCombat === true)
    ctx.state.delayedTriggers.push({
      id: `dt-${ctx.state.nextObjectNum++}`,
      sourceCardId: source.cardId,
      sourceOracleId: source.oracleId as never,
      controllerId: source.controllerId,
      when: 'endOfCombat',
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'removeCreatedObjects', objectIds: [permanent.id], how: 'returnToHand' }],
        description: `Return ${permanent.name} to its owner's hand`,
      },
      expiry: 'onFire',
    });
  if (stay.atNextEndStep !== undefined)
    ctx.state.delayedTriggers.push({
      id: `dt-${ctx.state.nextObjectNum++}`,
      sourceCardId: source.cardId,
      sourceOracleId: source.oracleId as never,
      controllerId: source.controllerId,
      when: 'endStep',
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [
          { op: 'removeCreatedObjects', objectIds: [permanent.id], how: stay.atNextEndStep },
        ],
        description:
          stay.atNextEndStep === 'returnToHand'
            ? `Return ${permanent.name} to its owner's hand`
            : `${stay.atNextEndStep === 'exile' ? 'Exile' : 'Sacrifice'} ${permanent.name}`,
      },
      expiry: 'onFire',
    });
}

/** The mana values `handToBattlefield` accepts; an empty bound accepts every one. */
interface ManaValueBound {
  max?: number;
  exact?: number;
}

/** The cards in `player`'s hand `handToBattlefield` would offer right now. */
function handToBattlefieldCandidates(
  ctx: GameContext,
  source: Pick<EffectSource, 'cardId'>,
  player: EnginePlayerState,
  filter: Selector,
  { max, exact }: ManaValueBound,
  orGraveyard = false,
): EngineCardObject[] {
  const selectorSource = { cardId: source.cardId, controllerId: player.id };
  return [...player.hand, ...(orGraveyard ? player.graveyard : [])].filter((card) => {
    if (!selectMatches(offBattlefieldCandidate(ctx, card, player.id), filter, selectorSource)) {
      return false;
    }
    if (max === undefined && exact === undefined) return true;
    const def = getDefByOracleId(ctx, card.oracleId, card.name);
    // Off the stack, X counts as 0 (CR 202.3b) — exactly what `spellManaValue(def, undefined)`
    // answers.
    const manaValue = spellManaValue(def, undefined);
    return (max === undefined || manaValue <= max) && (exact === undefined || manaValue === exact);
  });
}

/**
 * Whether an optional ability's whole effect list has nothing to choose from, so the "use this
 * ability?" question would be asking about a certain no-op. Deliberately narrow: only effects whose
 * options are fully enumerable up front count (today, `handToBattlefield` with an empty candidate
 * list); any other op is assumed able to act. The trigger still goes on the stack and resolves
 * (CR 603.3, 608.2) — only the player's yes/no is skipped.
 */
export function optionalAbilityHasNothingToDo(
  ctx: GameContext,
  source: Pick<EffectSource, 'cardId' | 'controllerId'>,
  ability: Ability,
  extraScope?: Omit<ValueScope, 'controllerId' | 'sourceCardId'>,
): boolean {
  if (ability.effects.length === 0) return false;
  const scope: ValueScope = {
    controllerId: source.controllerId,
    sourceCardId: source.cardId,
    ...(extraScope ?? {}),
  };
  const player = playerById(ctx, source.controllerId);
  return ability.effects.every((effect) => {
    if (effect.op !== 'handToBattlefield') return false;
    const bound: ManaValueBound = {
      ...(effect.maxManaValue === undefined
        ? {}
        : { max: evaluateValueIn(ctx, effect.maxManaValue, scope) }),
      ...(effect.exactManaValue === undefined
        ? {}
        : { exact: evaluateValueIn(ctx, effect.exactManaValue, scope) }),
    };
    // "From your hand or graveyard" (Dread Tiller): the graveyard counts too.
    const inGraveyard =
      effect.orGraveyard === true &&
      player.graveyard.some((card) =>
        selectMatches(cardZoneCandidate(ctx, card, player.id), effect.filter, source),
      );
    return (
      !inGraveyard &&
      handToBattlefieldCandidates(ctx, source, player, effect.filter, bound).length === 0
    );
  });
}

/**
 * "Put a/any number of `<filter>` cards from your hand onto the battlefield" — Broodcaller
 * Scourge's single mana-value-bounded pick and Last March of the Ents' unbounded "any number"
 * share one loop because both are the same decision, asked once or repeated to a decline.
 *
 * `eligible` is recomputed every iteration rather than fixed up front: nothing in either printed
 * card lets taking one card change whether another still qualifies, but re-deriving it is what
 * makes "no more matches" and "declined" the same exit, checked identically each time.
 */
function* handToBattlefield(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
  manaValue: ManaValueBound,
  count: 'one' | 'any',
  tapped = false,
  stay?: TemporaryStay,
  attacking = false,
  attachSource = false,
  orGraveyard = false,
  /** "… attached to ~": its id, or null once it has left (an Equipment still enters). */
  hostId?: ObjectId | null,
): GameGen<void> {
  for (;;) {
    const eligible = handToBattlefieldCandidates(
      ctx,
      source,
      player,
      filter,
      manaValue,
      orGraveyard,
    ).filter((card) => {
      if (hostId === undefined) return true;
      const def = getDefByOracleId(ctx, card.oracleId, card.name);
      return (
        !def.subtypes.includes('Aura') ||
        (hostId !== null && enchantableHosts(ctx, def, player.id, card.cardId).includes(hostId))
      );
    });
    if (eligible.length === 0) break;

    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: you may put a card from your hand${orGraveyard ? ' or graveyard' : ''} onto the battlefield.`,
      options: [
        ...eligible.map((card) => ({
          type: 'putFromHand',
          description: `Put ${card.name} onto the battlefield`,
          payload: card.id,
        })),
        { type: 'decline', description: 'Put none of them' },
      ],
    };
    if (outcome.index >= eligible.length) break;

    const chosen = eligible[outcome.index] as EngineCardObject;
    emit(ctx, 'handToBattlefield', { player: player.id, name: chosen.name });
    const entered = yield* moveObject(ctx, chosen, {
      zone: 'battlefield',
      controllerId: player.id,
      ...(tapped ? { entersTapped: true } : {}),
      ...(hostId != null && chosen.typeLine.includes('Aura') ? { attachedTo: hostId } : {}),
    });
    if (hostId != null && entered !== null) {
      const equipment = findPermanent(ctx, entered.id);
      const host = findPermanent(ctx, hostId);
      if (equipment !== undefined && host !== undefined) attachPermanent(ctx, equipment, host);
    }
    if (attacking) yield* entersAttacking(ctx, player, source.name, entered);
    if (attachSource && entered !== null) {
      const equipment = ctx.state.battlefield.find(
        (perm) =>
          perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
      );
      const host = findPermanent(ctx, entered.id);
      if (equipment !== undefined && host !== undefined) attachPermanent(ctx, equipment, host);
    }
    if (stay !== undefined && entered !== null) applyTemporaryStay(ctx, source, entered, stay);
    if (count === 'one') break;
  }
}

/**
 * "Look at the top N. You may put a `<filter>` card from among them `<somewhere>`. Put the rest
 * on the bottom in a random order."
 *
 * The random order is drawn from `ctx.rng`, the game's single seeded PRNG — never
 * `Math.random` (brief §4/§5.9), or the game stops being replayable.
 */
/**
 * Explore the Vastlands: each player, in APNAP order (CR 101.4), looks at their top `count` and
 * may reveal up to one card for each of `picks`. Then each puts what they revealed into their
 * hand and the rest on the bottom of their library in a random order.
 */
function* eachPlayerLooksAtTopRevealsToHand(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'eachPlayerLooksAtTopRevealsToHand' }>,
): GameGen<void> {
  const choices: {
    player: EnginePlayerState;
    looked: EngineCardObject[];
    revealed: EngineCardObject[];
  }[] = [];
  for (const player of playersInApnapOrder(ctx)) {
    const looked = player.library.slice(0, effect.count);
    const revealed: EngineCardObject[] = [];
    const selectorSource = { cardId: source.cardId, controllerId: player.id };
    for (const pick of effect.picks) {
      const eligible = looked.filter(
        (card) =>
          !revealed.includes(card) &&
          selectMatches(offBattlefieldCandidate(ctx, card, player.id), pick, selectorSource),
      );
      if (eligible.length === 0) continue;
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        cards: eligible,
        type: 'revealFromTop',
        verb: 'Reveal',
        prompt: `${source.name}: you may reveal a card from among the top ${looked.length} of your library.`,
        decline: { type: 'decline', description: 'Reveal none of them', verb: 'Decline' },
      });
      const card = chosen === null ? undefined : eligible.find((entry) => entry.id === chosen.id);
      if (card === undefined) continue;
      revealed.push(card);
      emit(
        ctx,
        'revealCard',
        { player: player.id, cardId: card.cardId, name: card.name, revealed: true },
        player.id,
      );
    }
    choices.push({ player, looked, revealed });
  }
  for (const { player, looked, revealed } of choices) {
    for (const card of revealed)
      if (player.library.includes(card)) yield* moveObject(ctx, card, { zone: 'hand' });
    const rest = looked.filter((card) => player.library.includes(card) && !revealed.includes(card));
    ctx.rng.shuffle(rest);
    const restObjects = new Set(rest);
    // zone-mutation: reorders the library: the looked-at cards left there go to its bottom
    player.library = [...player.library.filter((card) => !restObjects.has(card)), ...rest];
  }
}

function* takeGroupFromTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  mayPut: NonNullable<Extract<Effect, { op: 'lookAtTopN' }>['mayPut']>,
  eligible: readonly EngineCardObject[],
): GameGen<number> {
  const { destination } = mayPut;
  const where =
    destination.zone === 'battlefield'
      ? `onto the battlefield${destination.tapped === true ? ' tapped' : ''}`
      : `into your ${destination.zone}`;
  const chosen: EngineCardObject[] = mayPut.pick === 'all' ? [...eligible] : [];
  // "An Angel card, a Demon card, and/or a Dragon card" (Kaalia): at most one for each.
  for (const kind of mayPut.oneEach ?? []) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      cards: eligible.filter(
        (candidate) =>
          !chosen.includes(candidate) &&
          selectMatches(offBattlefieldCandidate(ctx, candidate, player.id), kind, {
            cardId: source.cardId,
            controllerId: player.id,
          }),
      ),
      type: 'putFromTop',
      verb: `Put ${where}`,
      prompt: `${source.name}: choose cards to put ${where} (${chosen.length} chosen).`,
      ...(mayPut.required === true
        ? {}
        : { decline: { type: 'done', description: 'Choose none of these', verb: 'Skip' } }),
    });
    if (card !== null) chosen.push(card);
  }
  while (mayPut.pick === 'any' && chosen.length < (pickCount(mayPut.count) ?? Infinity)) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      cards: eligible.filter((candidate) => !chosen.includes(candidate)),
      type: 'putFromTop',
      verb: `Put ${where}`,
      prompt: `${source.name}: choose cards to put ${where} (${chosen.length} chosen).`,
      decline: { type: 'done', description: 'Choose no more cards', verb: 'Done' },
    });
    if (card === null) break;
    chosen.push(card);
  }
  if (mayPut.reveal === true)
    for (const card of chosen)
      emit(
        ctx,
        'revealCard',
        { player: player.id, cardId: card.cardId, name: card.name, revealed: true },
        player.id,
      );
  if (destination.zone === 'battlefield')
    // One instruction puts them all onto the battlefield at once (CR 608.2c).
    yield* moveObjects(ctx, chosen, {
      zone: 'battlefield',
      controllerId: player.id,
      ...(destination.tapped === true ? { entersTapped: true } : {}),
    });
  // The grammar gives a group pick only these two places.
  else for (const card of chosen) yield* moveObject(ctx, card, { zone: 'hand' });
  return chosen.length;
}

function* lookAtTopN(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'lookAtTopN' }>,
  count: number,
  maxManaValue: number | undefined,
  /** Counts the cards put somewhere by the "you may put". */
  tally: { taken: number },
  /** Whom a card put "attacking that player" attacks (Owlbear Cub). */
  eventPlayerId: PlayerId | undefined,
): GameGen<void> {
  // Looking does not move cards out of the library. Keep them there while decisions or a
  // destination replacement suspend resolution, so counts and zone queries remain accurate.
  const looked = player.library.slice(0, Math.max(0, count));
  if (looked.length === 0) return;
  if (effect.revealAll === true)
    for (const card of looked)
      emit(ctx, 'revealCard', {
        player: player.id,
        cardId: card.cardId,
        name: card.name,
        revealed: true,
      });

  const mayPut = effect.mayPut;
  let taken: EngineCardObject | undefined;
  if (mayPut !== undefined) {
    const selectorSource = { cardId: source.cardId, controllerId: player.id };
    const eligible = looked.filter(
      (card) =>
        selectMatches(
          offBattlefieldCandidate(ctx, card, player.id),
          mayPut.filter,
          selectorSource,
        ) &&
        (maxManaValue === undefined ||
          spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined) <=
            maxManaValue),
    );
    if (mayPut.pick !== undefined) {
      tally.taken += yield* takeGroupFromTop(ctx, source, player, mayPut, eligible);
    } else if (eligible.length > 0) {
      const destination = mayPut!.destination;
      const where =
        destination.zone === 'battlefield'
          ? `onto the battlefield${destination.tapped === true ? ' tapped' : ''}`
          : destination.zone === 'libraryTop'
            ? 'on top of your library'
            : `into your ${destination.zone}`;
      const outcome = yield {
        decisionType: 'general',
        player: player.id,
        prompt:
          mayPut.required === true
            ? `${source.name}: put a card from among the top ${looked.length} ${where}.`
            : `${source.name}: you may put a card from among the top ${looked.length} ${where}.`,
        options: [
          ...eligible.map((card) =>
            cardOption(ctx, card, {
              viewerId: player.id,
              type: 'putFromTop',
              description: `Put ${card.name} ${where}`,
              verb: `Put ${where}`,
            }),
          ),
          ...(mayPut.required === true
            ? []
            : [
                plainOption({
                  type: 'decline',
                  description: 'Put none of them',
                  verb: 'Put none of them',
                  role: 'decline',
                }),
              ]),
        ],
      };
      if (outcome.index < eligible.length) taken = eligible[outcome.index];
    }
  }

  if (taken !== undefined) {
    const destination = mayPut!.destination;
    if (mayPut!.reveal === true) {
      emit(
        ctx,
        'revealCard',
        {
          player: player.id,
          cardId: taken.cardId,
          name: taken.name,
          revealed: true,
        },
        player.id,
      );
    }
    if (destination.zone === 'libraryTop') {
      player.library.splice(player.library.indexOf(taken), 1);
      player.library.unshift(taken);
    } else if (destination.zone === 'battlefield') {
      const moved = yield* moveObject(ctx, taken, {
        zone: 'battlefield',
        controllerId: player.id,
        ...(destination.tapped === true ? { entersTapped: true } : {}),
      });
      // An Aura with no legal host never entered (CR 303.4g), so it belongs to the rest.
      if (moved === null) taken = undefined;
      if (mayPut!.attacking === true) yield* entersAttacking(ctx, player, source.name, moved);
      const attacker = moved === null ? undefined : findPermanent(ctx, moved.id);
      if (
        mayPut!.attacking === 'eventPlayer' &&
        attacker !== undefined &&
        eventPlayerId !== undefined &&
        player.id === ctx.state.currentTurnPlayer &&
        !playerById(ctx, eventPlayerId).hasLost
      )
        yield* enterExtrasAttacking(ctx, player, source.name, [attacker], [eventPlayerId], false);
      if (mayPut!.stay !== undefined && moved !== null)
        applyTemporaryStay(ctx, source, moved, mayPut!.stay);
      if (mayPut!.attachEquipment === true && moved?.zone === 'battlefield') {
        const equipment = ctx.state.battlefield.find((perm) => perm.id === moved.id);
        if (
          equipment !== undefined &&
          computeCharacteristics(ctx, equipment).subtypes.includes('Equipment')
        ) {
          const hosts = ctx.state.battlefield.filter(
            (perm) =>
              perm.controllerId === player.id &&
              perm.id !== equipment.id &&
              canAttach(ctx, equipment, perm),
          );
          const host = yield* chooseCard(ctx, {
            player: player.id,
            cards: hosts,
            type: 'attachEquipment',
            verb: 'Attach',
            prompt: `${source.name}: you may attach ${equipment.name} to a creature you control.`,
            decline: {
              type: 'decline',
              description: 'Leave the Equipment unattached',
              verb: 'Decline',
            },
          });
          if (host !== null) {
            const permanent = ctx.state.battlefield.find((perm) => perm.id === host.id);
            if (permanent !== undefined) attachPermanent(ctx, equipment, permanent);
          }
        }
      }
    } else {
      yield* moveObject(ctx, taken, { zone: destination.zone });
    }
  }

  if (taken !== undefined) tally.taken++;

  // "Put two of them into your hand" (Stock Up): the further picks, each from what is left.
  const alsoTaken: EngineCardObject[] = [];
  // A group pick ("up to two") made all of its choices above, so it takes nothing more here.
  if (
    mayPut !== undefined &&
    mayPut.pick === undefined &&
    (pickCount(mayPut.count) ?? 1) > 1 &&
    mayPut.destination.zone === 'hand'
  ) {
    const selectorSource = { cardId: source.cardId, controllerId: player.id };
    for (let pick = 1; pick < (pickCount(mayPut.count) ?? 1); pick++) {
      const remaining = looked.filter(
        (card) =>
          player.library.includes(card) &&
          card !== taken &&
          selectMatches(
            offBattlefieldCandidate(ctx, card, player.id),
            mayPut.filter,
            selectorSource,
          ),
      );
      if (remaining.length === 0) break;
      const chosen =
        remaining.length === 1
          ? remaining[0]!
          : yield* chooseCard(ctx, {
              player: player.id,
              prompt: `${source.name}: put another card from among them into your hand.`,
              cards: remaining,
              type: 'putFromTop',
              verb: 'Put into your hand',
            });
      if (chosen === null || chosen === undefined) break;
      yield* moveObject(ctx, chosen, { zone: 'hand' });
      alsoTaken.push(chosen);
    }
  }

  // "If you don't, put a card from among them into your hand" (Planar Genesis).
  if (effect.elseOneToHand === true && taken === undefined) {
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: put a card from among them into your hand.`,
      cards: looked.filter((card) => player.library.includes(card)),
      type: 'putFromTop',
      verb: 'Put into your hand',
    });
    if (chosen !== null) yield* moveObject(ctx, chosen, { zone: 'hand' });
  }

  // Move the chosen card first, then reorder only the remainder. Reordering within a library
  // is not a zone change; the chosen card's actual move above uses the normal transition path.
  const rest = looked.filter(
    (card) => player.library.includes(card) && card !== taken && !alsoTaken.includes(card),
  );
  if (
    effect.rest === 'hand' ||
    effect.rest === 'bottom' ||
    effect.rest === 'mayHand' ||
    effect.rest === 'mayGraveyard' ||
    effect.rest === 'mayBottom'
  ) {
    for (const card of rest) {
      const to =
        effect.rest === 'hand' || effect.rest === 'mayHand'
          ? 'hand'
          : effect.rest === 'mayGraveyard'
            ? 'graveyard'
            : 'bottom';
      const where =
        to === 'hand'
          ? 'into your hand'
          : to === 'graveyard'
            ? 'into your graveyard'
            : 'on the bottom of your library';
      let move = effect.rest === 'hand' || effect.rest === 'bottom';
      if (!move) {
        const outcome = yield {
          decisionType: 'general',
          player: player.id,
          prompt: `${source.name}: you may put ${card.name} ${where}.`,
          options: [
            cardOption(ctx, card, {
              viewerId: player.id,
              type: 'putFromTop',
              description: `Put ${card.name} ${where}`,
              verb: `Put ${where}`,
            }),
            plainOption({
              type: 'decline',
              description: 'Leave it on top',
              verb: 'Leave it on top',
              role: 'decline',
            }),
          ],
        };
        move = outcome.index === 0;
      }
      if (!move) continue;
      if (to === 'bottom') {
        // zone-mutation: reorders the library: the card goes from the top to the bottom
        player.library.splice(player.library.indexOf(card), 1);
        player.library.push(card);
      } else yield* moveObject(ctx, card, { zone: to });
    }
    emit(
      ctx,
      'lookAtTop',
      { player: player.id, looked: looked.length, took: taken?.name ?? null },
      player.id,
    );
    return;
  }
  if (effect.rest === 'graveyard') {
    for (const card of rest) yield* moveObject(ctx, card, { zone: 'graveyard' });
    emit(
      ctx,
      'lookAtTop',
      { player: player.id, looked: looked.length, took: taken?.name ?? null },
      player.id,
    );
    return;
  }
  if (effect.rest === 'shuffle') {
    shuffleLibrary(ctx, player);
    emit(
      ctx,
      'lookAtTop',
      { player: player.id, looked: looked.length, took: taken?.name ?? null },
      player.id,
    );
    return;
  }
  let ordered = rest;
  if (effect.rest === 'topAnyOrder') {
    ordered = yield* orderForLibrary(ctx, source, player, rest, 'top');
  } else if (effect.rest === 'bottomAnyOrder') {
    ordered = yield* orderForLibrary(ctx, source, player, rest, 'bottom');
  } else {
    ctx.rng.shuffle(ordered);
  }
  const restObjects = new Set(rest);
  // zone-mutation: reorders the library: the rest are taken out here and put back on top or bottom below
  player.library = player.library.filter((card) => !restObjects.has(card));
  if (effect.rest === 'topAnyOrder') {
    const offset = taken !== undefined && mayPut?.destination.zone === 'libraryTop' ? 1 : 0;
    player.library.splice(offset, 0, ...ordered);
  } else {
    player.library.push(...ordered);
  }
  emit(
    ctx,
    'lookAtTop',
    {
      player: player.id,
      looked: looked.length,
      took: taken?.name ?? null,
      ...(taken !== undefined && mayPut?.reveal === true ? { revealed: true } : {}),
    },
    player.id,
  );

  if (effect.mayShuffle === true) {
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: shuffle your library?`,
      options: [
        plainOption({ type: 'shuffle', description: 'Shuffle your library', verb: 'Shuffle' }),
        plainOption({
          type: 'decline',
          description: 'Keep this order',
          verb: 'Keep this order',
          role: 'decline',
        }),
      ],
    };
    if (outcome.index === 0) {
      ctx.rng.shuffle(player.library);
      forgetLibraryTop(ctx, player);
    }
  }
}

/**
 * "Counter it unless its controller pays `<cost>`" — ward's payoff (CR 702.21b) and Stubborn
 * Denial's tax.
 *
 * Identified by stack-object id rather than by target: ward's trigger is not targeted, and the
 * spell it answers may have moved down the stack since. A spell that already left the stack
 * (countered by something else) is simply not there, and this does nothing.
 */
export function* counterUnlessPays(
  ctx: GameContext,
  source: EffectSource,
  stackObjectId: string,
  cost: WardCost,
  exileIfCountered = false,
  /**
   * Paying has its own consequence ("If they do, …", Don't Make a Sound): the payment is still an
   * optional choice when the spell can't be countered (CR 118.12a), so it is offered anyway.
   */
  paymentMatters = false,
): GameGen<boolean> {
  const index = ctx.state.stack.findIndex((s) => s.id === stackObjectId);
  const entry = ctx.state.stack[index];
  if (entry === undefined) return false;
  // Uncounterable (CR 601): countering would have no effect either way, so with nothing riding on
  // the payment there is nothing to pay to prevent — the controller is never asked.
  const uncounterable = protectedFromCounter(ctx, entry, source);
  if (uncounterable && !paymentMatters) return false;

  const controller = playerById(ctx, entry.controllerId);
  // A ward tax is neither casting nor activating (CR 106.6), so restricted mana cannot pay it —
  // which the default `ManaAllowance` expresses by refusing every restriction.
  const costDescription =
    cost.kind === 'mana'
      ? `${cost.aid === 'waterbend' ? 'waterbend' : 'pay'} ${describeManaCost(cost.cost)}`
      : cost.kind === 'life'
        ? `pay ${cost.amount} life`
        : cost.kind === 'sacrifice'
          ? `sacrifice ${cost.noun}`
          : cost.kind === 'evidence'
            ? `collect evidence ${cost.amount}`
            : 'discard a card';
  const sacrifices =
    cost.kind === 'sacrifice'
      ? ctx.state.battlefield.filter(
          (perm) =>
            perm.controllerId === controller.id &&
            matchesSelector(ctx, perm, cost.filter, {
              cardId: source.cardId,
              controllerId: controller.id,
            }) &&
            canBeSacrificedAsCost(ctx, perm),
        )
      : [];
  const canAfford =
    cost.kind === 'mana'
      ? canPay(
          cost.cost,
          controller.manaEntries,
          [
            ...manaSourcesFor(ctx, controller.id),
            ...paymentAidSources(ctx, controller.id, cost.aid),
          ],
          undefined,
          lifeBudget(ctx, controller),
        )
      : cost.kind === 'life'
        ? controller.life >= cost.amount && !playerLifeLocked(ctx, controller.id)
        : cost.kind === 'sacrifice'
          ? sacrifices.length > 0
          : cost.kind === 'evidence'
            ? evidenceIn(ctx, controller.graveyard) >= cost.amount
            : controller.hand.length > 0;
  if (canAfford) {
    const outcome = yield {
      decisionType: 'general',
      player: controller.id,
      prompt: `${source.name}: ${costDescription} or ${entry.description} is countered.`,
      options: [
        {
          type: 'payCost',
          description: costDescription.replace(/^[a-z]/, (letter) => letter.toUpperCase()),
        },
        { type: 'decline', description: `Let ${entry.description} be countered` },
      ],
    };
    if (outcome.index === 0) {
      if (cost.kind === 'mana')
        yield* payManaCost(ctx, controller, cost.cost, {
          kind: 'other',
          ...(cost.aid === undefined ? {} : { aid: cost.aid }),
        });
      else if (cost.kind === 'life') payLife(ctx, controller, cost.amount);
      else if (cost.kind === 'evidence')
        yield* payingCosts(ctx, collectEvidence(ctx, source, controller, cost.amount));
      else if (cost.kind === 'discard')
        yield* payingCosts(ctx, discardCards(ctx, controller, 1, undefined, undefined, 'cost'));
      else {
        const chosen = yield* payingCosts(
          ctx,
          chooseCard(ctx, {
            player: controller.id,
            prompt: `${source.name}: choose ${cost.noun} to sacrifice`,
            cards: sacrifices,
            type: 'sacrifice',
            verb: 'Sacrifice',
          }),
        );
        if (chosen === null) throw new Error('engine bug: a ward sacrifice became unpayable');
        yield* payingCosts(
          ctx,
          moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' }),
        );
      }
      emit(ctx, 'wardPaid', { source: source.name, spell: entry.description }, controller.id);
      return true;
    }
  }

  yield* counterStackObject(ctx, source, stackObjectId, exileIfCountered);
  return false;
}

/**
 * The part of ending the turn that happens as the effect resolves (CR 724.1a-b): abilities waiting
 * to go on the stack cease to exist, and every object on the stack is exiled, the resolving one
 * included. The priority sequence sees `turnEnding` once that object is done and ends the phase.
 */
function* beginEndingTheTurn(ctx: GameContext, source: EffectSource): GameGen<void> {
  ctx.state.turnEnding = true;
  ctx.state.pendingTriggers = [];
  if (source.resolvingStackObject !== undefined)
    source.resolvingStackObject.exileOnResolution = true;
  emit(ctx, 'turnEndedEarly', { source: source.name }, source.controllerId);
  for (const entry of [...ctx.state.stack].reverse()) {
    const index = ctx.state.stack.indexOf(entry);
    if (index < 0) continue;
    ctx.state.stack.splice(index, 1);
    if (entry.card !== null) yield* moveObject(ctx, entry.card, { zone: 'exile' });
  }
}

/** Counter a spell or ability on the stack, named by its id. One that already left it is ignored. */
export function* counterStackObject(
  ctx: GameContext,
  source: EffectSource,
  stackObjectId: string,
  exileIfCountered = false,
): GameGen<void> {
  const index = ctx.state.stack.findIndex((s) => s.id === stackObjectId);
  const entry = ctx.state.stack[index];
  if (entry === undefined) return;
  if (protectedFromCounter(ctx, entry, source)) {
    debug(ctx, 'stack', `${entry.description} can't be countered — no effect`);
    emit(ctx, 'counterPrevented', { target: entry.description, source: source.name });
    return;
  }
  ctx.state.stack.splice(index, 1);
  noteSpellCountered(ctx, source, entry);
  debug(ctx, 'stack', `${entry.description} countered by ${source.name}`);
  if (entry.card !== null)
    yield* moveObject(ctx, entry.card, {
      zone: exileIfCountered ? 'exile' : counteredCardZone(entry),
    });
}

/** Put a countered spell's card where its counterspell says, instead of its graveyard. */
function* counteredToZone(
  ctx: GameContext,
  card: EngineCardObject,
  to: 'libraryTop' | 'libraryBottom' | 'libraryTopOrBottom' | 'hand',
  chooserId: PlayerId,
  source: EffectSource,
): GameGen<void> {
  if (to === 'hand') {
    yield* moveObject(ctx, card, { zone: 'hand' });
    return;
  }
  let position: 'top' | 'bottom' = to === 'libraryBottom' ? 'bottom' : 'top';
  if (to === 'libraryTopOrBottom') {
    const outcome = yield {
      decisionType: 'general' as const,
      player: chooserId,
      prompt: `${source.name}: put ${card.name} on the top or bottom of its owner's library`,
      options: [
        plainOption({ type: 'top', description: 'Put it on top', verb: 'Top' }),
        plainOption({ type: 'bottom', description: 'Put it on the bottom', verb: 'Bottom' }),
      ],
    };
    position = outcome.index === 1 ? 'bottom' : 'top';
  }
  yield* moveObject(ctx, card, { zone: 'library', libraryPosition: position });
}

/**
 * Where a countered spell's card goes: its owner's graveyard, unless it was cast with flashback,
 * which exiles it instead "any time it would leave the stack" (CR 702.34a) — countered included,
 * exactly as the fizzle path in `stack.ts` already does.
 */
function counteredCardZone(entry: EngineStackObject): 'exile' | 'graveyard' {
  return entry.exileOnResolution === true ? 'exile' : 'graveyard';
}

/** A spell was countered by `source`, whose controller's "counters a spell" abilities trigger. */
function noteSpellCountered(
  ctx: GameContext,
  source: EffectSource,
  countered: EngineStackObject,
): void {
  emit(ctx, 'counterSpell', { countered: countered.description, by: source.name });
  if (countered.kind === 'spell')
    queuePlayerTriggersForEvent(ctx, 'countersSpell', source.controllerId);
}

/** Shuffle a library with the game's seeded PRNG — never `Math.random` (brief §4/§5.9). */
export function shuffleLibrary(ctx: GameContext, player: EnginePlayerState): void {
  ctx.rng.shuffle(player.library);
  forgetLibraryTop(ctx, player);
  emit(ctx, 'shuffle', { player: player.id }, player.id);
}

/**
 * "Search your library for a Forest card, put it onto the battlefield" (CR 701.19).
 *
 * A stated quality permits failure to find (CR 701.19b); an unrestricted quantity must find
 * as many as possible (CR 701.19d). An explicitly optional search may also find nothing.
 */
function* searchLibrary(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
  destinations: readonly SearchDestination[],
  differentNames = false,
  allowFailToFind = false,
  reveal = false,
  /** An extra per-card condition a selector cannot express (a name chosen on resolution). */
  cardFilter: (card: EngineCardObject) => boolean = () => true,
  withCounter?: string,
): GameGen<string[]> {
  const library = searchedLibrary(ctx, player);
  const selectorSource = { cardId: source.cardId, controllerId: player.id };
  const canFindNothing =
    allowFailToFind || differentNames || filter.kind !== 'allOf' || filter.of.length > 0;
  const chosenNames = new Set<string>();
  const foundCardIds: string[] = [];
  // CR 701.16a: a revealed card is public to every player whatever zone it goes to.
  const found = (card: EngineCardObject, to: SearchDestination['zone']): void =>
    emit(ctx, 'searchFound', {
      player: player.id,
      name: card.name,
      to,
      ...(reveal ? { revealed: true } : {}),
    });
  for (const destination of destinations) {
    const matches = library.filter(
      (card) =>
        player.library.includes(card) &&
        (!differentNames || !chosenNames.has(card.name)) &&
        cardFilter(card) &&
        selectMatches(offBattlefieldCandidate(ctx, card, player.id), filter, selectorSource) &&
        (destination.filter === undefined ||
          selectMatches(
            offBattlefieldCandidate(ctx, card, player.id),
            destination.filter,
            selectorSource,
          )),
    );
    if (matches.length === 0) {
      // The next card may be of another kind.
      if (destination.filter !== undefined) continue;
      break;
    }

    const where =
      destination.zone === 'battlefield'
        ? `onto the battlefield${destination.tapped === true ? ' tapped' : ''}`
        : destination.zone === 'libraryTop'
          ? 'on top of your library'
          : `into your ${destination.zone}`;

    // A mandatory unrestricted search with one matching name has no meaningful card choice.
    // Quality searches must still offer the legal choice to find nothing.
    const distinctNames = new Set(matches.map((c) => c.name));
    if (!canFindNothing && distinctNames.size === 1) {
      const card = matches[0] as EngineCardObject;
      foundCardIds.push(card.cardId);
      if (destination.zone === 'libraryTop') {
        player.library.splice(player.library.indexOf(card), 1);
        shuffleLibrary(ctx, player);
        player.library.unshift(card);
        found(card, destination.zone);
        continue;
      }
      found(card, destination.zone);
      chosenNames.add(card.name);
      yield* moveObject(
        ctx,
        card,
        destination.zone === 'battlefield'
          ? {
              zone: 'battlefield',
              controllerId: player.id,
              ...(destination.tapped === true ? { entersTapped: true } : {}),
            }
          : { zone: destination.zone },
      );
      continue;
    }

    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: search your library for a card to put ${where}.`,
      presentationSource: presentedSource(ctx, source),
      options: [
        ...matches.map((card) =>
          cardOption(ctx, card, {
            viewerId: player.id,
            type: 'findCard',
            description: `Put ${card.name} ${where}`,
            verb: `Put ${where}`,
          }),
        ),
        ...(canFindNothing
          ? [
              plainOption({
                type: 'findNothing',
                description: 'Find nothing',
                verb: 'Find nothing',
                role: 'decline',
              }),
            ]
          : []),
      ],
    };
    if (outcome.index >= matches.length) {
      if (destination.filter !== undefined) continue;
      break;
    }

    const card = matches[outcome.index] as EngineCardObject;
    foundCardIds.push(card.cardId);
    if (
      destination.battlefieldTappedIf !== undefined &&
      evaluateCondition(ctx, destination.battlefieldTappedIf, {
        cardId: source.cardId,
        controllerId: player.id,
      })
    ) {
      const put = yield {
        decisionType: 'general',
        player: player.id,
        prompt: `${source.name}: put ${card.name} onto the battlefield tapped?`,
        options: [
          plainOption({
            type: 'putOntoBattlefield',
            description: `Put ${card.name} onto the battlefield tapped`,
            verb: 'Put onto battlefield',
          }),
          plainOption({
            type: 'decline',
            description: `Put ${card.name} into your hand`,
            verb: 'Put into your hand',
            role: 'decline',
          }),
        ],
      };
      if (put.index === 0) {
        found(card, 'battlefield');
        yield* moveObject(ctx, card, {
          zone: 'battlefield',
          controllerId: player.id,
          entersTapped: true,
        });
        continue;
      }
    }
    if (destination.orGraveyard === true) {
      const put = yield {
        decisionType: 'general',
        player: player.id,
        prompt: `${source.name}: put ${card.name} into your hand or graveyard?`,
        options: (['hand', 'graveyard'] as const).map((zone) =>
          plainOption({
            type: `put-${zone}`,
            description: `Put ${card.name} into your ${zone}`,
            verb: `Put into your ${zone}`,
          }),
        ),
      };
      if (put.index === 1) {
        found(card, 'graveyard');
        yield* moveObject(ctx, card, { zone: 'graveyard' });
        continue;
      }
    }
    if (destination.zone === 'libraryTop') {
      player.library.splice(player.library.indexOf(card), 1);
      shuffleLibrary(ctx, player);
      player.library.unshift(card);
      found(card, destination.zone);
      continue;
    }
    found(card, destination.zone);
    chosenNames.add(card.name);
    yield* moveObject(
      ctx,
      card,
      destination.zone === 'battlefield'
        ? {
            zone: 'battlefield',
            controllerId: player.id,
            ...(destination.tapped === true ? { entersTapped: true } : {}),
            ...(withCounter === undefined ? {} : { withCounters: { [withCounter]: 1 } }),
          }
        : { zone: destination.zone },
    );
  }
  // The searcher saw their library; shuffling is part of every printed search we model, and the
  // effect list carries an explicit `shuffle` op for it, so nothing is done here.
  return foundCardIds;
}

function* searchLibraryGroup(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'searchLibraryGroup' }>,
): GameGen<string[]> {
  if (effect.min < 0 || effect.max < effect.min) {
    throw new UnmodeledCardError(
      source.name,
      [`invalid grouped library search bounds ${effect.min}..${effect.max}`],
      'resolving a grouped library search',
    );
  }
  const selectorSource = { cardId: source.cardId, controllerId: player.id };
  const matches = searchedLibrary(ctx, player)
    .filter((card) =>
      selectMatches(cardZoneCandidate(ctx, card, player.id), effect.filter, selectorSource),
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.cardId.localeCompare(b.cardId));

  const selections: EngineCardObject[][] = [];
  const selected: EngineCardObject[] = [];
  const relationHolds = (cards: readonly EngineCardObject[]): boolean => {
    if (effect.relation === undefined || cards.length < 2) return true;
    const subtypeSets = cards.map(
      (card) => new Set(cardZoneCandidate(ctx, card, player.id).subtypes),
    );
    return [...subtypeSets[0]!].some((subtype) =>
      subtypeSets.slice(1).every((subtypes) => subtypes.has(subtype)),
    );
  };
  const buildSelections = (start: number, size: number): void => {
    if (selected.length === size) {
      if (relationHolds(selected)) selections.push([...selected]);
      return;
    }
    for (let index = start; index < matches.length; index++) {
      selected.push(matches[index]!);
      buildSelections(index + 1, size);
      selected.pop();
    }
  };
  for (let size = effect.min; size <= Math.min(effect.max, matches.length); size++) {
    buildSelections(0, size);
  }
  if (selections.length === 0) return [];

  const where =
    effect.destination.zone === 'battlefield'
      ? `onto the battlefield${effect.destination.tapped === true ? ' tapped' : ''}`
      : effect.destination.zone === 'libraryTop'
        ? 'on top of your library'
        : `into your ${effect.destination.zone}`;
  const outcome = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: search your library for ${effect.min === 0 ? 'up to ' : ''}${counted(effect.max, 'card')} to put ${where}.`,
    presentationSource: presentedSource(ctx, source),
    options: selections.map((cards) =>
      cards.length === 0
        ? plainOption({
            type: 'findNothing',
            description: 'Find nothing',
            verb: 'Find nothing',
            role: 'decline',
          })
        : plainOption({
            type: 'findCards',
            description: `Put ${cards.map((card) => card.name).join(' and ')} ${where}`,
            verb: `Put ${where}`,
            data: { cardCount: cards.length, cardNames: cards.map((card) => card.name) },
          }),
    ),
  };
  const chosen = selections[outcome.index] ?? [];
  const foundCardIds: string[] = [];
  for (const card of chosen) {
    foundCardIds.push(card.cardId);
    emit(ctx, 'searchFound', {
      player: player.id,
      name: card.name,
      to: effect.destination.zone,
    });
    if (effect.destination.zone === 'libraryTop') {
      player.library.splice(player.library.indexOf(card), 1);
      shuffleLibrary(ctx, player);
      player.library.unshift(card);
      continue;
    }
    yield* moveObject(
      ctx,
      card,
      effect.destination.zone === 'battlefield'
        ? {
            zone: 'battlefield',
            controllerId: player.id,
            ...(effect.destination.tapped === true ? { entersTapped: true } : {}),
          }
        : { zone: effect.destination.zone },
    );
  }
  return foundCardIds;
}

/** "Search your library for a `<filter>` card and cast that card without paying its mana cost"
 * (Sunforger) — `searchLibrary`'s single-destination search, but the found card is cast for
 * free via `resolveFreeCard` instead of moved to a zone. */
/**
 * Replicate's copies (CR 702.56a): `count` copies of the cast spell, each put on the stack with
 * targets its controller keeps or changes (CR 707.10c). A copy of a permanent spell becomes a
 * token as it resolves (CR 707.10f). If the spell has left the stack, its last known
 * information is copied (CR 707.10).
 */
/**
 * Copy a spell on the stack for `controllerId` (CR 707.10), letting them choose new targets for
 * the copy when the effect says so. A spell that "can't be copied" (Display of Power) is not.
 */
function* copySpellOnStack(
  ctx: GameContext,
  original: EngineStackObject,
  controllerId: PlayerId,
  sourceName: string,
  newTargets: boolean,
  exception: { exceptNonLegendary?: true; setColors?: Color[]; copyAlso?: CopyAdditions } = {},
): GameGen<EngineStackObject | undefined> {
  if (original.kind !== 'spell' || original.ability === null || original.castInProgress)
    return undefined;
  if (spellDefinitionOf(ctx, original).cantBeCopied === true) return undefined;
  const copy = queueSpellCopy(ctx, original, controllerId);
  applyCopyException(copy, exception);
  if (newTargets) yield* chooseNewStackTargets(ctx, copy, controllerId, sourceName, true);
  else {
    queueWardTriggers(ctx, controllerId, copy.id, allStackTargets(copy));
    queueBecomesTargetedTriggers(
      ctx,
      controllerId,
      allStackTargets(copy),
      'spell',
      spellDefinitionOf(ctx, copy).types,
      copy.id,
    );
  }
  emit(
    ctx,
    'spellCopied',
    { name: original.description, targets: allStackTargets(copy) },
    controllerId,
  );
  queueSpellCopyTriggers(ctx, copy);
  return copy;
}

/**
 * "The Ring tempts you" (CR 701.54): the emblem first if the player has none (701.54c), then the
 * choice of a creature they control to be their Ring-bearer (701.54a). Choosing the same creature
 * again is allowed; a player with no creature is still tempted (701.54d).
 */
function* ringTemptsPlayer(
  ctx: GameContext,
  player: EnginePlayerState,
  sourceName: string,
): GameGen<void> {
  if (player.hasLost) return;
  if (!player.emblems.some((emblem) => emblem.name === THE_RING))
    player.emblems.push({
      id: `emblem-${ctx.state.nextObjectNum++}`,
      name: THE_RING,
      controllerId: player.id,
      abilities: [],
    });
  player.ringTemptations = (player.ringTemptations ?? 0) + 1;
  const creatures = ctx.state.battlefield
    .filter(
      (perm) =>
        perm.controllerId === player.id &&
        computeCharacteristics(ctx, perm).types.includes('Creature'),
    )
    // The current Ring-bearer first, then the biggest: the default keeps the Ring where it is.
    .sort(
      (a, b) =>
        Number(isRingBearer(b)) - Number(isRingBearer(a)) ||
        effectivePT(ctx, b).power - effectivePT(ctx, a).power,
    );
  let bearer: EnginePermanent | undefined = creatures[0];
  if (creatures.length > 1) {
    const choice = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${sourceName}: the Ring tempts you. Choose your Ring-bearer.`,
      options: creatures.map((perm) =>
        cardOption(ctx, perm, {
          type: 'chooseOption',
          description: `Make ${perm.name} your Ring-bearer`,
          verb: 'Choose',
          controller: player.id,
        }),
      ),
    };
    bearer = creatures[choice.index];
  }
  if (bearer !== undefined) {
    for (const perm of ctx.state.battlefield)
      if (perm.ringBearer === player.id && perm !== bearer) delete perm.ringBearer;
    bearer.ringBearer = player.id;
  }
  emit(
    ctx,
    'ringTempts',
    {
      player: player.id,
      times: player.ringTemptations,
      // The event is public: a face-down Ring-bearer is named only as such (CR 708.5).
      ...(bearer === undefined
        ? {}
        : bearer.faceDown === true || bearer.statuses.includes('faceDown')
          ? { ringBearer: 'a face-down creature' }
          : { ringBearer: bearer.name, ringBearerCardId: bearer.cardId }),
    },
    player.id,
  );
}

/** The permanents of the event, one that has left as it last existed (CR 608.2h). */
function eventGroupMembers(ctx: GameContext, scope: ValueScope): EnginePermanent[] {
  return (scope.eventGroupIds ?? []).flatMap((id): EnginePermanent[] => {
    const live = ctx.state.battlefield.find((permanent) => permanent.id === id);
    if (live !== undefined) return [live];
    const facts = scope.eventGroupFacts?.[id];
    if (facts?.oracleId === undefined) return [];
    return [
      {
        id,
        cardId: facts.candidate.cardId,
        oracleId: facts.oracleId,
        name: facts.name ?? '',
        typeLine:
          getDefByOracleId(ctx, facts.oracleId, facts.name ?? facts.oracleId).typeLine ?? '',
        oracleText: facts.oracleText ?? '',
        manaCost: facts.manaCost ?? null,
        transformed: false,
      } as unknown as EnginePermanent,
    ];
  });
}

/**
 * "One of them" (Twilight Diviner): the controller picks one permanent of the group that fired
 * the trigger. One that has left the battlefield is copied as it last existed (CR 608.2h).
 */
function* chooseEventGroupMember(
  ctx: GameContext,
  controllerId: PlayerId,
  sourceName: string,
  scope: ValueScope,
): GameGen<EnginePermanent | undefined> {
  const members = eventGroupMembers(ctx, scope);
  if (members.length <= 1) return members[0];
  const choice = yield {
    decisionType: 'general',
    player: controllerId,
    prompt: `${sourceName}: choose one of them to copy.`,
    options: members.map((member) =>
      plainOption({ type: 'chooseOption', description: member.name, verb: 'Copy' }),
    ),
  };
  return members[choice.index];
}

/**
 * Copy an activated or triggered ability for `controllerId` (CR 707.10), who may choose new
 * targets for the copy (CR 707.10c). Copies made from last known information work the same way.
 */
function* copyAbilityOnStack(
  ctx: GameContext,
  original: StackAbilitySnapshot,
  controllerId: PlayerId,
  sourceName: string,
): GameGen<void> {
  // "This ability can't be copied" (Gogo).
  if (original.ability.cantBeCopied === true) return;
  const copy = queueAbilityCopy(ctx, original, controllerId);
  yield* chooseNewStackTargets(ctx, copy, controllerId, sourceName, true);
  queueStackPutTriggers(ctx, copy);
  emit(
    ctx,
    'abilityCopied',
    { name: original.description, targets: allStackTargets(copy) },
    controllerId,
  );
}

/** Make the copies. False when none was made: it can't be copied, or its controller declined. */
function* replicateCopies(
  ctx: GameContext,
  controllerId: PlayerId,
  effect: Extract<Effect, { op: 'replicateCopies' }> & { count: number },
  source: EffectSource,
  createdTokens: readonly EnginePermanent[] = [],
): GameGen<boolean> {
  const original = ctx.state.stack.find(
    (entry) => entry.id === effect.spell.stackObjectId && entry.kind === 'spell',
  );
  const def =
    original === undefined
      ? (effect.spell.definition ?? getDefByOracleId(ctx, effect.spell.oracleId, effect.spell.name))
      : spellDefinitionOf(ctx, original);
  const ability = original?.ability ?? effect.spell.ability ?? def.spellAbility;
  if (ability === null || ability === undefined) return false;
  // "This spell can't be copied" (Display of Power).
  if (def.cantBeCopied === true) return false;
  // "Do this only once each turn" (Cosmic Crucible): keyed by the source object, so a new object
  // of the same card may copy again (CR 400.7).
  const onceKey = `${source.id ?? source.cardId}:copyCastSpell`;
  const taken = (ctx.state.onceEachTurnActionsTaken ??= []);
  if (effect.oncePerTurn === true && taken.includes(onceKey)) return false;
  const originalTargets = original?.targets ?? (effect.spell.targets as ObjectId[]);
  const originalCounted = original?.countTargets ?? effect.spell.countTargets ?? {};
  const originalDivision = original?.divisionAmounts ?? effect.spell.divisionAmounts ?? {};
  // Copies aimed at named permanents, and only at those the spell could target (CR 707.10d-e).
  let aimed: AimedTargets[] | null = null;
  if (effect.forEachOther !== undefined || effect.copyTargets !== undefined) {
    const { forEachOther } = effect;
    const originals = [...originalTargets, ...Object.values(originalCounted).flat()];
    const candidates =
      forEachOther !== undefined
        ? ctx.state.battlefield.filter(
            (perm) =>
              !originals.includes(perm.id) &&
              matchesSelector(ctx, perm, forEachOther, { cardId: source.cardId, controllerId }),
          )
        : effect.copyTargets === 'createdToken'
          ? createdTokens
          : ctx.state.battlefield.filter((perm) => perm.id === source.id);
    const legal = candidates.flatMap((perm) => {
      const targets = aimAt(ctx, perm.id, {
        controllerId,
        ability,
        source: targetingFromDefinition(ctx, def, controllerId, 'spell'),
        originalTargets,
        originalCounted,
        originalDivision,
      });
      return targets === null ? [] : [{ perm, targets }];
    });
    if (legal.length === 0) return false;
    if (forEachOther !== undefined)
      aimed = (yield* orderCopies(controllerId, effect.spell.name, legal)).map(
        ({ targets }) => targets,
      );
    else {
      // A replacement can make several tokens: the copy's controller picks one (CR 707.10e).
      const picked: { index: number } =
        legal.length === 1
          ? { index: 0 }
          : yield {
              decisionType: 'general',
              player: controllerId,
              prompt: `${source.name}: choose what the copy of ${effect.spell.name} targets.`,
              options: legal.map(({ perm }) => ({
                type: 'chooseTarget',
                description: `Target ${perm.name}`,
              })),
            };
      const one = legal[picked.index];
      if (one === undefined) throw new Error('invalid copy target choice');
      aimed = [one.targets];
    }
  }
  if (effect.optional === true) {
    const outcome = yield {
      decisionType: 'general',
      player: controllerId,
      prompt: `${source.name}: copy ${effect.spell.name}?`,
      options: [
        { type: 'accept', description: `Copy ${effect.spell.name}` },
        { type: 'decline', description: "Don't copy it" },
      ],
    };
    if (outcome.index !== 0) return false;
  }
  if (effect.oncePerTurn === true) taken.push(onceKey);
  const count =
    aimed?.length ??
    (effect.perCommanderCast === true
      ? effect.count *
        Object.values(playerById(ctx, controllerId).commanderCastCount).reduce((a, b) => a + b, 0)
      : effect.count);
  for (let copyIndex = 0; copyIndex < count; copyIndex++) {
    // "Copy that spell" with no "you may choose new targets": the copy has the original's
    // targets (CR 707.10, 707.10c).
    const selected =
      aimed?.[copyIndex] ??
      (effect.keepTargets === true
        ? {
            targets: [...originalTargets],
            countTargets: Object.fromEntries(
              Object.entries(originalCounted).map(([slot, ids]) => [slot, [...ids]]),
            ) as Record<number, ObjectId[]>,
            divisionAmounts: { ...originalDivision } as Record<ObjectId, number>,
          }
        : yield* chooseReplicateTargets(
            ctx,
            controllerId,
            effect.spell.name,
            copyIndex,
            count,
            ability,
            targetingFromDefinition(ctx, def, controllerId, 'spell'),
            // The copy is a new object (its id comes later), so the original spell is a legal
            // target for it; only a spell targeting itself is barred (CR 115.5).
            '',
            originalTargets,
            originalCounted,
            originalDivision,
            effect.spell.targetNames,
          ));
    const { targets } = selected;
    const copy = queueReplicateCopy(
      ctx,
      controllerId,
      effect.spell,
      original,
      def,
      ability,
      targets,
    );
    applyCopyException(copy, effect);
    if (Object.keys(selected.countTargets).length > 0) copy.countTargets = selected.countTargets;
    if (Object.keys(selected.divisionAmounts).length > 0)
      copy.divisionAmounts = selected.divisionAmounts;
    emit(ctx, 'spellCopied', { name: effect.spell.name, targets }, controllerId);
    // A copy's targets become targets of a spell (ward, "becomes the target") like a cast's.
    const allTargets = [
      ...targets.filter((id) => id !== undefined),
      ...Object.values(copy.countTargets ?? {}).flat(),
    ];
    queueWardTriggers(ctx, controllerId, copy.id, allTargets);
    queueBecomesTargetedTriggers(ctx, controllerId, allTargets, 'spell', def.types, copy.id);
    queueSpellCopyTriggers(ctx, copy);
  }
  return true;
}

function* searchLibraryCastFree(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<void> {
  const library = searchedLibrary(ctx, player);
  const selectorSource = { cardId: source.cardId, controllerId: player.id };
  // A spell that could not be cast now ("players can't cast spells during combat") is not
  // offered as a find (CR 101.2).
  const matches = castingSpellsBlockedFor(ctx, player.id)
    ? []
    : library.filter(
        (card) =>
          selectMatches(offBattlefieldCandidate(ctx, card, player.id), filter, selectorSource) &&
          !castingSpellsBlockedFor(
            ctx,
            player.id,
            getDefByOracleId(ctx, card.oracleId, card.name),
            card,
          ),
      );
  if (matches.length === 0) return;

  const outcome = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: search your library for a card to cast without paying its mana cost.`,
    presentationSource: presentedSource(ctx, source),
    options: [
      ...matches.map((card) =>
        cardOption(ctx, card, {
          viewerId: player.id,
          type: 'findCard',
          description: `Cast ${card.name} without paying its mana cost`,
          verb: 'Cast for free',
        }),
      ),
      // CR 701.19c: searching never obliges you to find.
      plainOption({
        type: 'findNothing',
        description: 'Find nothing',
        verb: 'Find nothing',
        role: 'decline',
      }),
    ],
  };
  if (outcome.index >= matches.length) return;

  const card = matches[outcome.index] as EngineCardObject;
  emit(ctx, 'searchFound', { player: player.id, name: card.name, to: 'stack' }, player.id);
  yield* resolveFreeCard(ctx, card, player.id);
}

/**
 * Choose an ordering for cards returning to a library. Keeping the existing relative order is
 * always an explicit option, so callers can decline the extra decision work.
 */
export function* orderForLibrary(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: EngineCardObject[],
  destination: 'top' | 'bottom',
): GameGen<EngineCardObject[]> {
  if (cards.length < 2) return cards;
  forgetLibraryTop(ctx, player);
  const initial = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: reorder the cards on the ${destination}, or keep their current order?`,
    presentationSource: presentedSource(ctx, source),
    options: [
      plainOption({
        type: 'keepOrder',
        description: `Keep the current ${destination} order`,
        verb: 'Keep current order',
        role: 'decline',
      }),
      plainOption({
        type: 'reorder',
        description: `Choose a new ${destination} order`,
        verb: 'Choose a new order',
        role: 'affirm',
      }),
    ],
  };
  if (initial.index === 0) return cards;

  const remaining = [...cards];
  const ordered: EngineCardObject[] = [];
  while (remaining.length > 0) {
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose the next card on the ${destination}.`,
      cards: remaining,
      type: 'orderLibrary',
      verb: `Put next on the ${destination}`,
      describe: (card) => `Put ${card.name} next on the ${destination}`,
    });
    if (chosen === null) throw new Error('engine bug: library ordering choice was invalid');
    const idx = remaining.findIndex((c) => c.id === chosen.id);
    remaining.splice(idx, 1);
    ordered.push(chosen as EngineCardObject);
  }
  return ordered;
}

/** Scry N (CR 701.18): choose top/bottom, then optionally order both groups. */
function* scry(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const looked = player.library.splice(0, count);
  // Which of several cards stayed on top is hidden from everyone else.
  if (count > 1) forgetLibraryTop(ctx, player);
  const keep: EngineCardObject[] = [];
  const bottom: EngineCardObject[] = [];
  for (const card of looked) {
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: scry — keep ${card.name} on top, or put it on the bottom?`,
      presentationSource: presentedSource(ctx, source),
      options: [
        cardOption(ctx, card, {
          viewerId: player.id,
          type: 'scryKeep',
          description: `Keep ${card.name} on top`,
          verb: 'Keep on top',
          role: 'affirm',
        }),
        cardOption(ctx, card, {
          viewerId: player.id,
          type: 'scryBottom',
          description: `Put ${card.name} on the bottom`,
          verb: 'Put on the bottom',
          role: 'decline',
        }),
      ],
    };
    (outcome.index === 0 ? keep : bottom).push(card);
  }
  player.library.unshift(...(yield* orderForLibrary(ctx, source, player, keep, 'top')));
  player.library.push(...(yield* orderForLibrary(ctx, source, player, bottom, 'bottom')));
  emit(
    ctx,
    'scry',
    { player: player.id, looked: looked.length, bottomed: bottom.length },
    player.id,
  );
  // CR 701.22b: only scry 0 is no event; a short library still scries.
  if (count > 0) queuePlayerTriggersForEvent(ctx, 'scries', player.id, looked.length);
}

/** Surveil N (CR 701.25): keep cards on top or put them into the graveyard. */
function* surveil(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const looked = player.library.splice(0, count);
  const keep: EngineCardObject[] = [];
  for (const card of looked) {
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: surveil — keep ${card.name} on top, or put it into your graveyard?`,
      presentationSource: presentedSource(ctx, source),
      options: [
        cardOption(ctx, card, {
          viewerId: player.id,
          type: 'surveilKeep',
          description: `Keep ${card.name} on top`,
          verb: 'Keep on top',
          role: 'affirm',
        }),
        cardOption(ctx, card, {
          viewerId: player.id,
          type: 'surveilGraveyard',
          description: `Put ${card.name} into your graveyard`,
          verb: 'Put into graveyard',
          role: 'decline',
        }),
      ],
    };
    if (outcome.index === 0) {
      keep.push(card);
    } else {
      // `moveObject` owns zone identity, commander replacement, and movement triggers. Put the
      // card back briefly so it can perform the normal library-to-graveyard transition.
      player.library.unshift(card);
      yield* moveObject(ctx, card, { zone: 'graveyard' });
      emit(ctx, 'mill', { player: player.id, cardId: card.cardId, name: card.name }, player.id);
    }
  }
  player.library.unshift(...(yield* orderForLibrary(ctx, source, player, keep, 'top')));
  emit(ctx, 'surveil', { player: player.id, looked: looked.length }, player.id);
  // CR 701.25c: only surveil 0 is no event; a short library still surveils.
  if (count > 0) queuePlayerTriggersForEvent(ctx, 'surveils', player.id);
}

/** Proliferate (CR 701.27): each eligible permanent/player is independently optional. */
function* proliferate(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
): GameGen<EnginePermanent[]> {
  const given: EnginePermanent[] = [];
  for (const perm of ctx.state.battlefield) {
    const counters = Object.entries(perm.counters).filter(([, count]) => count > 0);
    if (counters.length === 0) continue;
    const outcome = yield {
      decisionType: 'general',
      player: controller.id,
      prompt: `${source.name}: proliferate ${perm.name}?`,
      presentationSource: presentedSource(ctx, source),
      options: [
        cardOption(ctx, perm, {
          viewerId: controller.id,
          type: 'proliferate',
          description: `Proliferate ${perm.name}`,
          payload: perm.id,
          verb: 'Proliferate',
          role: 'affirm',
          controller: perm.controllerId,
        }),
        cardOption(ctx, perm, {
          viewerId: controller.id,
          type: 'skipProliferate',
          description: `Do not proliferate ${perm.name}`,
          payload: perm.id,
          verb: 'Skip',
          role: 'decline',
          controller: perm.controllerId,
        }),
      ],
    };
    if (outcome.index === 0) {
      let added = 0;
      for (const [counter] of counters) added += yield* addCounters(ctx, source, perm, counter, 1);
      if (added > 0) given.push(perm);
    }
  }
  for (const player of ctx.state.players) {
    const named = Object.entries(player.counters ?? {}).filter(([, have]) => have > 0);
    if (player.energy <= 0 && player.poisonCounters <= 0 && named.length === 0) continue;
    const outcome = yield {
      decisionType: 'general',
      player: controller.id,
      prompt: `${source.name}: proliferate counters on ${player.id}?`,
      presentationSource: presentedSource(ctx, source),
      options: [
        // No `payload` (resolved by `outcome.index` below): a player isn't an on-screen
        // "source" the way a permanent is — the web UI never lets a human focus an opponent (or
        // themselves) as a click target the way it does a battlefield permanent, so a
        // payload-derived `subjectId` here would strand the option unreachable.
        playerOption(player.id, player.id, {
          type: 'proliferate',
          description: `Proliferate ${player.id}`,
          verb: 'Proliferate',
          role: 'affirm',
        }),
        playerOption(player.id, player.id, {
          type: 'skipProliferate',
          description: `Do not proliferate ${player.id}`,
          verb: 'Skip',
          role: 'decline',
        }),
      ],
    };
    if (outcome.index !== 0) continue;
    if (player.energy > 0) {
      player.energy += 1;
      notePutsCounters(ctx, controller.id, player.id, 1);
      emit(ctx, 'energy', { player: player.id, amount: 1, total: player.energy }, controller.id);
    }
    if (player.poisonCounters > 0) {
      player.poisonCounters += 1;
      notePutsCounters(ctx, controller.id, player.id, 1);
      emit(
        ctx,
        'counters',
        {
          source: source.name,
          target: player.id,
          counter: 'poison',
          added: 1,
          total: player.poisonCounters,
        },
        controller.id,
      );
    }
    for (const [counter] of named) givePlayerCounters(ctx, source, [player], counter, 1);
  }
  return given;
}

/**
 * "… and it has this ability": the one ability that is resolving, added to the exceptions so the
 * copy keeps it (CR 707.9a). It is looked for among the source's copiable abilities as they are
 * now, which include one an earlier copy kept, then among its definition's, and a trigger whose
 * source has since become something else is itself the ability it retains.
 */
function thisCopyAbility(
  ctx: GameContext,
  source: EffectSource,
  resolving: Ability,
  exceptions: CopyExceptions,
): Pick<CopyExceptions, 'addActivatedAbilities' | 'addTriggers'> {
  const carriesIt = (value: unknown): boolean =>
    JSON.stringify(value).includes('"hasThisAbility":true');
  const permanent = ctx.state.battlefield.find(
    (perm) => perm.cardId === source.cardId && (source.id === undefined || perm.id === source.id),
  );
  const activated: ActivatedAbility[] = [];
  const triggered: Ability[] = [];
  for (const def of [
    ...(permanent === undefined ? [] : [copiableDefinition(ctx, permanent)]),
    getDefByOracleId(ctx, source.oracleId, source.name),
  ]) {
    activated.push(...def.activatedAbilities.filter(carriesIt));
    triggered.push(...def.triggers.filter(carriesIt));
  }
  const trigger =
    resolving.kind === 'triggered'
      ? (triggered.find((each) => each.description === resolving.description) ?? resolving)
      : undefined;
  const activation =
    resolving.kind === 'triggered'
      ? undefined
      : (activated.find((each) => each.ability.description === resolving.description) ??
        activated[0]);
  return {
    addActivatedAbilities: [
      ...(exceptions.addActivatedAbilities ?? []),
      ...(activation === undefined ? [] : [activation]),
    ],
    addTriggers: [...(exceptions.addTriggers ?? []), ...(trigger === undefined ? [] : [trigger])],
  };
}

/** End all until-end-of-turn effects (cleanup, CR 514.2). */
export function endUntilEotEffects(ctx: GameContext): void {
  delete ctx.state.playerHexproofTurn;
  delete ctx.state.gameLossReplacements;
  delete ctx.state.hexproofFromColors;
  delete ctx.state.flashPermissionTurn;
  delete ctx.state.spellsProhibitedTurn;
  delete ctx.state.damageCantBePreventedTurn;
  delete ctx.state.lifeGainProhibitedTurn;
  delete ctx.state.legendRuleOffTurn;
  delete ctx.state.tokenTakers;
  delete ctx.state.spellsProhibitedPlayers;
  delete ctx.state.noncreatureSpellsProhibitedPlayers;
  delete ctx.state.nextSpellUncounterable;
  delete ctx.state.nextMatchingSpellUncounterable;
  delete ctx.state.damageRedirections;
  delete ctx.state.gambledDamage;
  delete ctx.state.voteChooser;
  delete ctx.state.nextSpellPaymentAids;
  const expiring = ctx.state.effects.filter((effect) => effect.duration === undefined);
  if (expiring.length > 0) {
    debug(ctx, 'effect', `ending ${expiring.length} until-end-of-turn effect(s)`);
    ctx.state.effects = ctx.state.effects.filter((effect) => effect.duration !== undefined);
  }
  // Until-end-of-turn control changes end here too — for every permanent, phased-out ones
  // included: they still expire on schedule (CR 514.2).
  for (const perm of [
    ...ctx.state.battlefield,
    ...(ctx.state.phasedOut ?? []).map((record) => record.permanent),
  ]) {
    refreshControlEffects(ctx, perm, { expireEndOfTurn: true });
  }
  for (const perm of [
    ...ctx.state.battlefield,
    ...(ctx.state.phasedOut ?? []).map((record) => record.permanent),
  ]) {
    if (perm.copyUntilEot === true) endCopyEffect(ctx, perm);
  }
  for (const player of ctx.state.players)
    for (const card of player.graveyard) {
      const until = card.castableAsAdventure;
      if (
        until !== undefined &&
        ctx.state.currentTurnPlayer === until.playerId &&
        ctx.state.turnNumber > until.grantedTurn
      )
        delete card.castableAsAdventure;
    }
  for (const card of ctx.state.exile) {
    if (card.playableWhileExiled === true || card.playableUntilEndStepOf !== undefined) continue;
    // "Until the end of your next turn" ends only at a cleanup of that player's later turn.
    const through = card.playableThroughNextTurn;
    if (through !== undefined) {
      if (
        ctx.state.currentTurnPlayer !== through.playerId ||
        ctx.state.turnNumber <= through.grantedTurn
      )
        continue;
      delete card.playableThroughNextTurn;
    }
    if (card.playableUntilEotBy !== undefined) delete card.playableUntilEotBy;
    delete card.castOnlyUntilEot;
    delete card.playableFree;
    delete card.playableForLife;
    delete card.playableOneOfType;
    delete card.whenCastThisWay;
    delete card.spendAsAnyColorUntilEot;
    delete card.spendAsAnyTypeWhileExiled;
  }
  // "Gains unearth {3} until end of turn" (Ghost Ark) ends with the other until-end-of-turn
  // effects (CR 514.2).
  ctx.state.temporaryGraveyardAbilities = {};
  ctx.state.temporaryFlashback = {};
  delete ctx.state.graveyardCastThisTurn;
  delete ctx.state.temporaryGraveyardCasts;
  delete ctx.state.forageCastsThisTurn;
}

/**
 * Run `gen`, answering its life-gain replacement order decisions (`replaceLifeGain`) from
 * `answers` in turn; any other decision goes to the player as usual. The payment planner chose
 * these orders because the plan is payable only under them.
 */
function* answerLifeGainOrders<T>(gen: GameGen<T>, answers: readonly number[]): GameGen<T> {
  let used = 0;
  let step = gen.next();
  while (!step.done) {
    const decision = step.value;
    const answered =
      used < answers.length &&
      decision.options.length > 0 &&
      decision.options.every((option) => option.type === 'lifeGainReplacement');
    step = gen.next(answered ? { index: answers[used++]!, targets: new Map() } : yield decision);
  }
  return step.value;
}

/**
 * Activate sources per plan, add their production to the pool, then spend `cost` from it.
 *
 * `purpose` says what is being paid for, which is what decides whether restricted mana may be
 * spent (CR 106.6) and which spend triggers fire. It defaults to `{kind:'other'}` — the closed
 * answer: an unstated purpose can never unlock "spend only on X" mana.
 *
 * A generator because not every mana ability costs {T}: "Sacrifice this creature: Add {R}{R}"
 * moves a permanent to the graveyard, and `moveObject` can ask the CR 903.9b commander question.
 */
export function* payManaCost(
  ctx: GameContext,
  player: EnginePlayerState,
  cost: ParsedManaCost,
  purpose: PaymentPurpose = { kind: 'other' },
  excludedSourceCardIds: readonly string[] = [],
  /** Permanents another part of the same cost will sacrifice; no mana ability may use them. */
  reservedObjectIds: ReadonlySet<string> = new Set(),
  /** Locked by a joint cost planner against this unchanged context. */
  preparedPlan?: PaymentPlan,
  /** Isolated planner probe; called after costs and before production, never in a live cast. */
  inspectProduction?: (
    production: Pick<import('../cards/ability').ManaAbilitySpec, 'units' | 'linked'>,
  ) => void,
): GameGen<{
  spellCantBeCountered: boolean;
  /** Haste the mana gives the spell it paid for, for a turn or for good. */
  spellHaste?: true | 'permanent';
  treasureManaSpent: number;
  artifactManaSpent: number;
  snowManaSpent: number;
  colorsOfManaSpent: number;
  /** Those colors. */
  manaColorsSpent: string[];
  blackManaSpent: number;
  redManaSpent: number;
  desertManaSpent: number;
  manaSpent: number;
  /** Creatures tapped for convoke: each paid one mana of the cost (CR 702.51a). */
  creaturesConvoked: number;
  /** The permanents tapped to convoke it. */
  convokedByIds: ObjectId[];
}> {
  const excluded = new Set(excludedSourceCardIds);
  const allows = allowanceFor(ctx, player.id, purpose);
  // Convoke (CR 702.51): the spell's controller may tap creatures to help pay for it.
  // Delve (CR 702.66): the spell's controller may exile graveyard cards to pay generic mana.
  const castDef =
    purpose.kind === 'castSpell'
      ? (purpose.spellDefinition ?? getDefByOracleId(ctx, purpose.oracleId, purpose.oracleId))
      : undefined;
  const convoke =
    castDef !== undefined && spellHasConvoke(ctx, player.id, castDef)
      ? convokeSourcesFor(ctx, player.id, castDef)
      : purpose.kind === 'castSpell'
        ? []
        : paymentAidSources(ctx, player.id, purpose.aid);
  const sources = withoutReserved(
    ctx,
    [...manaSourcesFor(ctx, player.id), ...convoke].flatMap((source) => {
      if (excluded.has(source.cardId)) return [];
      if (source.taps === undefined || excluded.size === 0) return [source];
      // An excluded permanent may not be tapped for another source's cost either (Springleaf Drum).
      const taps = source.taps.map((group) => group.filter((id) => !excluded.has(id)));
      return taps.some((group) => group.length === 0) ? [] : [{ ...source, taps }];
    }),
    reservedObjectIds,
  );
  const plan =
    preparedPlan ?? planPayment(cost, player.manaEntries, sources, allows, lifeBudget(ctx, player));
  if (plan === null) {
    throw new Error(`engine bug: cost for ${player.id} became unpayable at application time`);
  }
  // Prepared plans cannot bypass the supported immediate-rider scope either.
  for (const source of plan.tapSources) assertManaRiders(source.cardId, source.onActivate);
  // Convoke assignments are local cost payments, never spendable mana in the player's pool.
  const convokedEntries: ManaEntry[] = [];
  const convokedByIds: ObjectId[] = [];
  // Activate the sources in the order the plan gives them and add each one's production as it
  // goes, rather than tapping everything and then adding it all. The distinction is invisible
  // for a board of ordinary lands — the pool ends up identical — and load-bearing for a source
  // whose own activation costs mana, which can only be paid out of what earlier sources made.
  for (const [sourceIndex, source] of plan.tapSources.entries()) {
    if (source.fromHand === true) {
      // "Exile this card from your hand: Add {R}." The cost is the exile (CR 605.3b); the mana
      // ability resolves at once, without the stack.
      const card = player.hand.find((c) => c.cardId === source.cardId);
      if (card === undefined) throw new Error('engine bug: hand mana source left the hand');
      yield* moveObject(ctx, card, { zone: 'exile' });
      const symbols = plan.produced
        .filter((p) => p.cardId === source.cardId && p.activation === source.activation)
        .map(({ symbol }) => ({ symbol }));
      addMana(player, symbols);
      emit(
        ctx,
        'manaAbilityActivated',
        { name: card.name, mana: symbols.map(({ symbol }) => `{${symbol}}`).join('') },
        player.id,
      );
      continue;
    }
    if (source.delve === true) {
      // Delve (CR 702.66a): exile the card from the graveyard to pay for {1}. Like convoke, this
      // is a cost payment, not mana, so it never reaches the pool or counts as mana spent.
      const card = player.graveyard.find((c) => c.cardId === source.cardId);
      if (card === undefined) throw new Error('engine bug: delved card left the graveyard');
      yield* moveObject(ctx, card, { zone: 'exile' });
      emit(ctx, 'delve', { player: player.id, name: card.name }, player.id);
      convokedEntries.push(
        ...plan.produced
          .filter((p) => p.cardId === source.cardId && p.activation === source.activation)
          .map(({ symbol }) => ({ symbol, convoked: true as const })),
      );
      continue;
    }
    const perm = ctx.state.battlefield.find((p) => p.cardId === source.cardId);
    if (perm === undefined) throw new Error('engine bug: payment source vanished');
    // Read before the cost is paid: a Treasure's cost sacrifices it, so by the time its mana is
    // added the permanent is gone and its subtypes are unreadable.
    const { subtypes } = computeCharacteristics(ctx, perm);
    const fromTreasure = subtypes.includes('Treasure');
    const fromDesert = subtypes.includes('Desert');
    const fromArtifact = computeCharacteristics(ctx, perm).types.includes('Artifact');
    const lastKnownTraits = combatDamageTraits(ctx, perm);
    // The mana half of the activation cost (CR 601.2h — costs are paid before the ability does
    // anything), spent only from unrestricted mana, which is the pool `planPayment` proved this
    // order against. See `solveWithCostly` for why restricted mana is held out of it.
    if (source.manaCost !== undefined) {
      const payable = player.manaEntries.filter((entry) => entry.restriction === undefined);
      const spentOnSource =
        source.spends === undefined
          ? selectEntriesToSpend(payable, source.manaCost)
          : entriesOf(payable, source.spends);
      if (spentOnSource === null) {
        throw new Error(`engine bug: ${perm.name}'s own mana cost became unpayable`);
      }
      removeMana(player, spentOnSource);
    }
    if (source.oncePerTurn === true) perm.onceManaUsedThisTurn = true;
    const future = plan.tapSources.slice(sourceIndex + 1);
    // Life paid here is paid to activate the mana ability, not the ability or spell this mana
    // pays for (CR 605.3b), so it stays out of an enclosing activation's tally (Verrak).
    const enclosingLifeTally = ctx.costLifePaid;
    delete ctx.costLifePaid;
    try {
      yield* payAbilityCosts(
        ctx,
        player,
        perm,
        source.costs,
        // Tapping a creature for convoke is not activating a mana ability (CR 702.51b).
        source.convoke === true ? 'tap' : 'tapForMana',
        0,
        // A tap cost (Springleaf Drum) may not take a permanent a later source of this payment
        // taps (a convoking creature, a mana elf), and must leave the later tap costs payable —
        // the distinct assignment `planPayment` proved.
        (candidate, remainingCosts) => {
          // `orderForActivation`'s rule: a source still to come is kept for its own {T}. One without
          // a {T} may be tapped, for its own cost too (Birchlore Rangers is one of the two Elves).
          const mayTap = (id: string): boolean =>
            !future.some(
              (s) =>
                s.cardId === id && (s.convoke === true || s.costs.some((c) => c.kind === 'tap')),
            );
          if (!mayTap(candidate.cardId)) return false;
          const untapped = new Set(
            ctx.state.battlefield.filter((p) => !p.tapped).map((p) => p.cardId),
          );
          // This source's own tap costs still to pay are the last entries of its `taps`.
          const ownLeft = remainingCosts.reduce(
            (sum, remaining) =>
              sum +
              (remaining.kind === 'tapOther'
                ? 1
                : remaining.kind === 'tapOthers'
                  ? remaining.count
                  : 0),
            0,
          );
          // The plan may leave this cost fewer permanents than it could take: one it has to tap
          // for the spell's own cost (web-slinging paid with Springleaf Drum).
          const planned = source.taps?.[source.taps.length - ownLeft - 1];
          if (planned !== undefined && !planned.includes(candidate.cardId)) return false;
          const own = ownLeft === 0 ? [] : (source.taps ?? []).slice(-ownLeft);
          // A source that leaves by its own cost (Wild Cantor) can only be tapped before it does.
          const later = future.flatMap((s, index) => {
            const left = new Set(
              future
                .slice(0, index)
                .filter((other) =>
                  other.costs.some((c) => c.kind === 'sacrificeSelf' || c.kind === 'exileSelf'),
                )
                .map((other) => other.cardId),
            );
            return (s.taps ?? []).map((group) => group.filter((id) => !left.has(id)));
          });
          const groups = [...own, ...later].map((group) =>
            group.filter((id) => untapped.has(id) && mayTap(id)),
          );
          return sacrificesArePayable(groups, new Set([candidate.cardId]));
        },
        (candidate, remainingCosts) => {
          // A permanent reserved for another part of the same cost is never sacrifice fodder.
          if (reservedObjectIds.has(candidate.id)) return false;
          const available = new Set(
            ctx.state.battlefield.filter((p) => !reservedObjectIds.has(p.id)).map((p) => p.cardId),
          );
          const inFuture = new Set(future.map((s) => s.cardId));
          if (inFuture.has(candidate.cardId)) return false;
          // `orderForActivation`'s rule: a source is fodder once nothing after it activates it, its
          // own last activation included (Krark-Clan Ironworks sacrificing itself), unless it has
          // already left by its own cost. Refusing that here left the plan's first activation with
          // nothing it could sacrifice (fuzz-732).
          const groups = future.flatMap((s, index) =>
            (s.sacrifices ?? []).map((group) =>
              group.filter(
                (id) =>
                  !future.some(
                    (other, at) =>
                      other.cardId === id &&
                      (at > index ||
                        other.costs.some(
                          (c) => c.kind === 'sacrificeSelf' || c.kind === 'exileSelf',
                        )),
                  ),
              ),
            ),
          );
          for (const remaining of remainingCosts) {
            if (remaining.kind !== 'sacrificeOther') continue;
            const candidates = ctx.state.battlefield
              .filter(
                (p) =>
                  p.controllerId === player.id &&
                  !inFuture.has(p.cardId) &&
                  sacrificeCandidateAllowed(ctx, remaining, perm, p) &&
                  matchesSelector(ctx, p, remaining.selector, costSource(perm)),
              )
              .map((p) => p.cardId);
            for (let i = 0; i < (remaining.count ?? 1); i++) groups.push(candidates);
          }
          return sacrificesArePayable(
            groups.map((g) => g.filter((id) => available.has(id))),
            new Set([candidate.cardId]),
          );
        },
      );
    } finally {
      if (enclosingLifeTally !== undefined) ctx.costLifePaid = enclosingLifeTally;
    }

    const production =
      source.productionSpec === undefined
        ? source
        : resolveProduction(ctx, source.productionSpec, perm);
    inspectProduction?.(production);
    const selectedProduction = plan.produced.filter(
      (p) => p.cardId === source.cardId && p.activation === source.activation,
    );
    if (
      source.productionSpec !== undefined &&
      (selectedProduction.length !== production.units.length ||
        selectedProduction.some(
          (chosen, index) => !production.units[index]!.includes(chosen.symbol),
        ) ||
        (production.linked === true &&
          selectedProduction.some((chosen) => chosen.symbol !== selectedProduction[0]?.symbol)))
    )
      throw new Error('mana production changed after activation costs');

    // Add exactly the mana the planner chose this source to produce — the SPECIFIC symbol per
    // unit (correct for multi-color sources, where the first symbol would mispay), carrying
    // whatever restriction, spend trigger and persistence the producing ability attaches.
    // Surplus floats.
    const entries = selectedProduction.map(({ symbol }) => ({
      symbol,
      ...(source.restriction !== undefined ? { restriction: source.restriction } : {}),
      ...(source.spendTrigger !== undefined ? { spendTrigger: source.spendTrigger } : {}),
      ...(source.uncounterableSpell === true ? { uncounterableSpell: true as const } : {}),
      ...(source.uncounterableWhen === undefined
        ? {}
        : { uncounterableWhen: source.uncounterableWhen }),
      ...(source.hasteWhen === undefined ? {} : { hasteWhen: source.hasteWhen }),
      ...(fromTreasure ? { fromTreasure: true as const } : {}),
      ...(fromDesert ? { fromDesert: true as const } : {}),
      ...(fromArtifact ? { fromArtifact: true as const } : {}),
      ...(source.snow === true ? { snow: true as const } : {}),
      ...(source.creature === true ? { creature: true as const } : {}),
      ...(source.persistent === true ? { persistent: true } : {}),
      ...(source.convoke === true ? { convoked: true as const } : {}),
    }));
    if (source.convoke === true) {
      convokedEntries.push(...entries);
      convokedByIds.push(perm.id);
    } else addMana(player, entries);
    // CR 602.2b / 605.3b: pay the activation costs before resolving the mana ability.
    // A sacrificed source can still deal damage using its last known characteristics;
    // it cannot receive counters once the battlefield object has ceased to exist.
    const traits = ctx.state.battlefield.includes(perm)
      ? combatDamageTraits(ctx, perm)
      : lastKnownTraits;
    const orders = plan.lifeGainOrders?.[sourceIndex];
    for (const effect of source.onActivate ?? []) {
      const rider = applyManaRider(ctx, perm, player, effect, traits);
      if (orders === undefined) yield* rider;
      else yield* answerLifeGainOrders(rider, orders);
    }
  }

  // Spend specific entries, so the right spend triggers fire. Only mana this payment may
  // legally use is eligible — the pool can hold restricted mana that is not spendable here.
  const eligible = [
    ...player.manaEntries.filter((e) => entryIsUsable(e, allows)),
    ...convokedEntries,
  ];
  const paidManaCost = plan.resolvedCost ?? cost;
  const spent = selectEntriesToSpend(
    eligible.filter((entry) => creatureManaFits(cost, entry)),
    paidManaCost,
  );
  if (spent === null) {
    throw new Error(`engine bug: payment shortfall for ${player.id} after producing mana`);
  }
  if (convokedEntries.some((entry) => !spent.includes(entry)))
    throw new Error('engine bug: a convoke assignment did not pay a spell cost');
  removeMana(
    player,
    spent.filter((entry) => entry.convoked !== true),
  );
  if ((plan.lifePaid ?? 0) > 0) payLife(ctx, player, plan.lifePaid ?? 0);

  // "When you spend this mana to cast a Dragon creature spell, you gain 2 life" — a reflexive
  // trigger, fired once per consumed mana that carries one and whose own condition is met
  // (Scaled Nurturer's is the same clause as a restriction; Path of Ancestry's is narrower than
  // the unrestricted mana it rides on).
  for (const entry of spent) {
    const trigger = entry.spendTrigger;
    if (trigger === undefined) continue;
    if (!manaRestrictionAllows(ctx, trigger.when, purpose, player.id)) continue;
    ctx.state.pendingTriggers.push({
      controllerId: player.id,
      sourceCardId: `mana:${entry.symbol}`,
      sourceOracleId: '' as never,
      sourceName: trigger.when.description,
      ability:
        purpose.kind === 'castSpell' && purpose.stackObjectId !== undefined
          ? bindPaidSpell(forPaidPurpose(trigger.ability, 'castSpell'), purpose.stackObjectId)
          : forPaidPurpose(
              trigger.ability,
              purpose.kind === 'castSpell' ? 'castSpell' : 'activateAbility',
            ),
    });
    debug(ctx, 'stack', `mana spend trigger queued: ${trigger.when.description}`);
  }
  const hasteGrants =
    purpose.kind === 'castSpell'
      ? spent.flatMap(({ hasteWhen }) =>
          hasteWhen !== undefined && manaRestrictionAllows(ctx, hasteWhen.when, purpose, player.id)
            ? [hasteWhen]
            : [],
        )
      : [];
  // Creatures tapped for convoke paid part of the cost without spending mana (CR 702.51b).
  const manaSpent =
    totalPips(paidManaCost) - spent.filter((entry) => entry.convoked === true).length;
  if (purpose.kind === 'castSpell') noteManaSpent(ctx, player.id, manaSpent);
  // A creature tapped for convoke isn't mana, so it counts for no color.
  const manaColorsSpent = [
    ...new Set(
      spent
        .filter((entry) => entry.convoked !== true && entry.symbol !== 'C')
        .map((entry) => entry.symbol as string),
    ),
  ];
  return {
    ...(hasteGrants.length === 0
      ? {}
      : {
          spellHaste: hasteGrants.some((grant) => grant.permanent === true)
            ? ('permanent' as const)
            : (true as const),
        }),
    spellCantBeCountered:
      purpose.kind === 'castSpell' &&
      spent.some(
        (entry) =>
          entry.uncounterableSpell === true ||
          (entry.uncounterableWhen !== undefined &&
            manaRestrictionAllows(ctx, entry.uncounterableWhen, purpose, player.id)),
      ),
    treasureManaSpent:
      purpose.kind === 'castSpell' || purpose.kind === 'activateAbility'
        ? spent.filter((entry) => entry.fromTreasure === true).length
        : 0,
    // A creature tapped for convoke, or an artifact for improvise, isn't mana.
    artifactManaSpent:
      purpose.kind === 'castSpell'
        ? spent.filter((entry) => entry.fromArtifact === true && entry.convoked !== true).length
        : 0,
    snowManaSpent:
      purpose.kind === 'castSpell' ? spent.filter((entry) => entry.snow === true).length : 0,
    colorsOfManaSpent: manaColorsSpent.length,
    manaColorsSpent,
    blackManaSpent: spent.filter((entry) => entry.convoked !== true && entry.symbol === 'B').length,
    redManaSpent: spent.filter((entry) => entry.convoked !== true && entry.symbol === 'R').length,
    desertManaSpent: spent.filter((entry) => entry.fromDesert === true && entry.convoked !== true)
      .length,
    manaSpent,
    creaturesConvoked: spent.filter((entry) => entry.convoked === true).length,
    convokedByIds,
  };
}

/** The sacrificed permanent's characteristics as it last existed on the battlefield. */
interface SacrificedFacts {
  power: number;
  toughness: number;
  manaValue: number;
  legendary: boolean;
}

function sacrificedFactsOf(ctx: GameContext, permanent: EnginePermanent): SacrificedFacts {
  return {
    ...effectivePT(ctx, permanent),
    manaValue: permanentManaValue(ctx, permanent),
    legendary: computeCharacteristics(ctx, permanent).supertypes.includes('Legendary'),
  };
}

/** Facts a cost payment leaves for the ability's resolution scope. */
export interface CostPaymentFacts {
  stationPower?: number;
  sacrificedPower?: number;
  sacrificedToughness?: number;
  sacrificedManaValue?: number;
  sacrificedLegendary?: number;
  sacrificedCardId?: string;
  sacrificedCardTypes?: number;
  /** How much of the mana came from Treasures (Forsworn Paladin). */
  treasureManaSpent?: number;
  costObject?: CostObject;
  /** The creature types of each permanent a "tap two untapped …" cost tapped. */
  tappedTypes?: readonly (readonly string[])[];
  /** What the creature returned for a Sneak cost was attacking. */
  returnedAttacker?: AttackedDefender;
}

export function creatureTypesOf(ctx: GameContext, permanent: EnginePermanent): string[] {
  return computeCharacteristics(ctx, permanent).subtypes.filter((subtype) =>
    CREATURE_TYPE_BY_LOWER.has(subtype.toLowerCase()),
  );
}

/** The scope fields recording the one permanent a sacrifice cost took, if it took one. */
export function sacrificedFacts(
  sacrificed: SacrificedFacts | undefined,
): Pick<
  CostPaymentFacts,
  'sacrificedPower' | 'sacrificedToughness' | 'sacrificedManaValue' | 'sacrificedLegendary'
> {
  return sacrificed === undefined
    ? {}
    : {
        sacrificedPower: sacrificed.power,
        sacrificedToughness: sacrificed.toughness,
        sacrificedManaValue: sacrificed.manaValue,
        sacrificedLegendary: sacrificed.legendary ? 1 : 0,
      };
}

/**
 * The permanents `allows` lets a tap cost take. It only reads, so one layer digest serves every
 * candidate (`withReadScope`): each asks about each other creature that could still pay, and
 * digesting the board per question made a crew cost cubic in board size.
 */
function tapCostOptions(
  ctx: GameContext,
  allows: (candidate: EnginePermanent) => boolean,
): EnginePermanent[] {
  return withReadScope(ctx, () => ctx.state.battlefield.filter(allows));
}

/**
 * Pay the NON-mana components of an activation cost (CR 601.2h): tap, remove counters,
 * sacrifice. A generator because sacrificing is a zone change, and `moveObject` can ask the
 * CR 903.9b commander question.
 *
 * Sacrifice is applied last so a tap/counter cost on the same permanent is recorded on a
 * permanent that still exists.
 */
export function payAbilityCosts(
  ...args: Parameters<typeof payAbilityCostsNow>
): GameGen<CostPaymentFacts> {
  return payingCosts(args[0], payAbilityCostsNow(...args));
}

function* payAbilityCostsNow(
  ctx: GameContext,
  player: EnginePlayerState,
  perm: EnginePermanent,
  costs: readonly AbilityCost[],
  tapEvent: 'tap' | 'tapForMana',
  announcedX = 0,
  canTap?: (candidate: EnginePermanent, remaining: readonly AbilityCost[]) => boolean,
  canSacrifice?: (candidate: EnginePermanent, remaining: readonly AbilityCost[]) => boolean,
): GameGen<CostPaymentFacts> {
  let stationPower: number | undefined;
  let sacrificed: SacrificedFacts | undefined;
  let costObject: CostObject | undefined;
  const tappedTypes: string[][] = [];
  const sacrificedTypes = new Set<string>();
  for (const [costIndex, cost] of costs.entries()) {
    switch (cost.kind) {
      case 'tap':
        perm.tapped = true;
        queueTriggersForObject(
          ctx,
          'becomesTapped',
          perm,
          tapEvent === 'tapForMana' ? player.id : undefined,
        );
        emit(ctx, tapEvent, { name: perm.name, cardId: perm.cardId }, player.id);
        break;
      case 'untapSelf':
        // A stun counter is removed instead of untapping it, and the cost is still paid (CR 118.11).
        if (untapPermanent(ctx, perm))
          emit(
            ctx,
            'untap',
            { source: perm.name, objects: [{ id: perm.id, name: perm.name }] },
            player.id,
          );
        break;
      case 'tapOther': {
        const options = tapCostOptions(
          ctx,
          (candidate) =>
            (selfMayTap(cost, costs) || candidate.id !== perm.id) &&
            candidate.controllerId === player.id &&
            !candidate.tapped &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)) &&
            (canTap?.(candidate, costs.slice(costIndex + 1)) ?? true),
        );
        if (options.length === 0)
          throw new Error('engine bug: additional tap cost became unpayable');
        const outcome = yield {
          decisionType: 'general',
          player: player.id,
          prompt: `${perm.name}: choose a permanent to tap as an activation cost.`,
          options: options.map((candidate) => ({
            type: 'tapCost',
            description: `Tap ${candidate.name}`,
            payload: candidate.id,
          })),
        };
        const chosen = options[outcome.index];
        if (chosen === undefined) throw new Error('engine bug: additional tap choice was invalid');
        if (cost.capturePowerForStation === true) stationPower = effectivePT(ctx, chosen).power;
        chosen.tapped = true;
        queueTriggersForObject(ctx, 'becomesTapped', chosen);
        emit(ctx, tapEvent, { name: chosen.name, cardId: chosen.cardId }, player.id);
        break;
      }
      case 'tapOthers': {
        for (let i = 0; i < cost.count; i++) {
          const options = tapCostOptions(
            ctx,
            (candidate) =>
              (selfMayTap(cost, costs) || candidate.id !== perm.id) &&
              candidate.controllerId === player.id &&
              !candidate.tapped &&
              matchesSelector(ctx, candidate, cost.selector, costSource(perm)) &&
              (canTap?.(candidate, [
                {
                  kind: 'tapOthers',
                  selector: cost.selector,
                  count: cost.count - i - 1,
                  ...(cost.allowSelf === true ? { allowSelf: true } : {}),
                },
                ...costs.slice(costIndex + 1),
              ]) ??
                true),
          );
          if (options.length === 0)
            throw new Error('engine bug: additional tap costs became unpayable');
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: `${perm.name}: choose ${costPick(i, cost.count, 'permanent')} to tap as an activation cost.`,
            options: options.map((candidate) => ({
              type: 'tapCost',
              description: `Tap ${candidate.name}`,
              payload: candidate.id,
            })),
          };
          const chosen = options[outcome.index];
          if (chosen === undefined)
            throw new Error('engine bug: additional tap choice was invalid');
          tappedTypes.push(creatureTypesOf(ctx, chosen));
          chosen.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', chosen);
          emit(ctx, tapEvent, { name: chosen.name, cardId: chosen.cardId }, player.id);
        }
        break;
      }
      case 'tapXOthers': {
        for (let i = 0; i < announcedX; i++) {
          const options = tapCostOptions(
            ctx,
            (candidate) =>
              candidate.id !== perm.id &&
              candidate.controllerId === player.id &&
              !candidate.tapped &&
              matchesSelector(ctx, candidate, cost.selector, costSource(perm)) &&
              (canTap?.(candidate, [
                { kind: 'tapOthers', selector: cost.selector, count: announcedX - i - 1 },
                ...costs.slice(costIndex + 1),
              ]) ??
                true),
          );
          if (options.length === 0) throw new Error('engine bug: X tap cost became unpayable');
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: `${perm.name}: choose ${costPick(i, announcedX, 'permanent')} to tap as an activation cost.`,
            options: options.map((candidate) => ({
              type: 'tapCost',
              description: `Tap ${candidate.name}`,
              payload: candidate.id,
            })),
          };
          const chosen = options[outcome.index];
          if (chosen === undefined) throw new Error('engine bug: X tap choice was invalid');
          chosen.tapped = true;
          queueTriggersForObject(ctx, 'becomesTapped', chosen);
          emit(ctx, tapEvent, { name: chosen.name, cardId: chosen.cardId }, player.id);
        }
        break;
      }
      case 'sacrificeOther': {
        const count = cost.count ?? 1;
        for (let i = 0; i < count; i++) {
          const eligible = ctx.state.battlefield.filter(
            (candidate) =>
              sacrificeCandidateAllowed(ctx, cost, perm, candidate) &&
              candidate.controllerId === player.id &&
              matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
          );
          // Owing exactly as many as remain eligible is no choice: every one of them goes
          // (Bolas's Citadel with exactly ten nonland permanents asks nothing). They leave in
          // one event, so a dies watcher among them sees every one go, whatever the battlefield
          // order (CR 603.10a); one at a time, the order would decide what it saw.
          if (eligible.length === count - i) {
            if (count === 1 && eligible[0] !== undefined) {
              sacrificed = sacrificedFactsOf(ctx, eligible[0]);
              costObject = permanentCostObject(ctx, eligible[0]);
            }
            for (const chosen of eligible) {
              for (const type of computeCharacteristics(ctx, chosen).types)
                sacrificedTypes.add(type);
              emit(ctx, 'sacrifice', { name: chosen.name, cardId: chosen.cardId }, player.id);
            }
            yield* movePermanentsToGraveyard(ctx, eligible, 'sacrifice');
            break;
          }
          const options = eligible.filter(
            (candidate) =>
              canSacrifice?.(candidate, [
                { ...cost, count: count - i - 1 },
                ...costs.slice(costIndex + 1),
              ]) ?? true,
          );
          if (options.length === 0) throw new Error('engine bug: sacrifice cost became unpayable');
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: `${perm.name}: choose ${costPick(i, count, 'permanent')} to sacrifice as an activation cost.`,
            options: options.map((candidate) => ({
              type: 'sacrificeCost',
              description: `Sacrifice ${candidate.name}`,
              payload: candidate.id,
            })),
          };
          const chosen = options[outcome.index];
          if (chosen === undefined)
            throw new Error('engine bug: sacrifice-cost choice was invalid');
          // Its last known power and toughness, for "the sacrificed creature's power" (CR 608.2h).
          if (count === 1) {
            sacrificed = sacrificedFactsOf(ctx, chosen);
            costObject = permanentCostObject(ctx, chosen);
          }
          for (const type of computeCharacteristics(ctx, chosen).types) sacrificedTypes.add(type);
          emit(ctx, 'sacrifice', { name: chosen.name, cardId: chosen.cardId }, player.id);
          yield* moveObject(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
        }
        break;
      }
      case 'removeCounters': {
        const count =
          typeof cost.count === 'number'
            ? cost.count
            : evaluateValueIn(ctx, cost.count, {
                controllerId: player.id,
                sourceCardId: perm.cardId,
              });
        const have = counterCount(perm.counters, cost.counter);
        if (have < count) throw new Error('engine bug: counter cost became unpayable');
        setCounterCount(perm.counters, cost.counter, have - count);
        expireCounterBoundAttackRestrictions(perm);
        if (cost.counter === 'time') queueVanishingSacrifice(ctx, perm, have);
        emit(
          ctx,
          'counters',
          {
            target: perm.name,
            targetCardId: perm.cardId,
            counter: cost.counter,
            added: -count,
            total: counterCount(perm.counters, cost.counter),
          },
          player.id,
        );
        break;
      }
      case 'removeCountersFromAmong': {
        // "From among": one counter at a time, each off any of them.
        if (cost.fromSeveral === true && cost.count > 1) {
          const one = { ...cost, count: 1 };
          for (let i = 0; i < cost.count; i++)
            yield* payAbilityCosts(ctx, player, perm, [one], tapEvent, announcedX);
          break;
        }
        const options: (EnginePermanent | EngineCardObject)[] = [
          ...ctx.state.battlefield.filter(
            (candidate) =>
              candidate.controllerId === player.id &&
              (candidate.counters[cost.counter] ?? 0) >= cost.count &&
              matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
          ),
          ...(cost.orSuspended === true ? suspendedCardsOf(ctx, player.id) : []),
        ];
        const first = options[0];
        if (first === undefined) throw new Error('engine bug: counter cost became unpayable');
        let chosen = first;
        if (options.length > 1) {
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: `${perm.name}: choose a permanent to remove ${cost.count === 1 ? 'a' : cost.count} ${cost.counter} counter${cost.count === 1 ? '' : 's'} from as an activation cost.`,
            options: options.map((candidate) => ({
              type: 'removeCounterCost',
              description: `Remove from ${candidate.name}`,
              payload: candidate.id,
            })),
          };
          const picked = options[outcome.index];
          if (picked === undefined) throw new Error('engine bug: counter cost choice was invalid');
          chosen = picked;
        }
        if (!('counters' in chosen)) {
          removeSuspendCounter(ctx, chosen);
          break;
        }
        const before = chosen.counters[cost.counter] ?? 0;
        chosen.counters[cost.counter] = before - cost.count;
        expireCounterBoundAttackRestrictions(chosen);
        if (cost.counter === 'time') queueVanishingSacrifice(ctx, chosen, before);
        emit(
          ctx,
          'counters',
          {
            target: chosen.name,
            targetCardId: chosen.cardId,
            counter: cost.counter,
            added: -cost.count,
            total: chosen.counters[cost.counter],
          },
          player.id,
        );
        break;
      }
      case 'removeAnyCounterFromAmong': {
        yield* removeAnyCounterAsCost(
          ctx,
          player.id,
          removableCounters(ctx, perm, cost.selector),
          `${perm.name}: choose a counter to remove as an activation cost.`,
        );
        break;
      }
      case 'exertSelf':
        exertPermanent(ctx, perm, player.id);
        break;
      case 'putCounterOnSelf':
        // Counters put as a cost aren't put by an effect, so "if an effect would put" (Doubling
        // Season) doesn't apply to them.
        yield* addCounterPlacements(
          ctx,
          {
            cardId: perm.cardId,
            name: perm.name,
            oracleId: perm.oracleId,
            controllerId: player.id,
          },
          [{ perm, counter: cost.counter, count: 1, placingPlayerId: player.id }],
          true,
        );
        break;
      case 'blight': {
        if (cost.count === 0) break;
        const chosen = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${perm.name}: choose a creature to put ${cost.count === 1 ? 'a' : cost.count} -1/-1 counter${cost.count === 1 ? '' : 's'} on as an activation cost.`,
          cards: blightable(ctx, player.id),
          type: 'putCounterCost',
          verb: 'Blight',
        });
        if (chosen === null) throw new Error('engine bug: blight cost became unpayable');
        yield* addCounterPlacements(
          ctx,
          {
            cardId: perm.cardId,
            name: perm.name,
            oracleId: perm.oracleId,
            controllerId: player.id,
          },
          [{ perm: chosen, counter: '-1/-1', count: cost.count, placingPlayerId: player.id }],
          true,
        );
        break;
      }
      case 'handCardToLibraryTop': {
        const chosen = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${perm.name}: choose a card from your hand to put on top of your library as an activation cost.`,
          cards: player.hand,
          type: 'putOnLibrary',
          verb: 'Put on top',
        });
        if (chosen === null) throw new Error('engine bug: hand-to-library cost became unpayable');
        yield* moveObject(ctx, chosen, { zone: 'library', libraryPosition: 'top' });
        break;
      }
      case 'returnPermanentToHand': {
        const options = ctx.state.battlefield.filter(
          (candidate) =>
            candidate.controllerId === player.id &&
            matchesSelector(ctx, candidate, cost.selector, costSource(perm)),
        );
        const chosen = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${perm.name}: choose a permanent to return to its owner's hand as an activation cost.`,
          cards: options,
          type: 'returnToHand',
          verb: 'Return',
        });
        if (chosen === null) throw new Error('engine bug: return cost became unpayable');
        costObject = permanentCostObject(ctx, chosen);
        emit(ctx, 'returnToHand', { target: chosen.name, source: perm.name });
        yield* moveObject(ctx, chosen, { zone: 'hand' });
        break;
      }
      case 'exilePermanent': {
        const chosen = yield* chooseCard(ctx, {
          player: player.id,
          prompt: `${perm.name}: choose a permanent to exile as an activation cost.`,
          cards: ctx.state.battlefield.filter(
            (candidate) =>
              candidate.controllerId === player.id &&
              matchesSelector(ctx, candidate, cost.selector, costSource(perm)) &&
              (canSacrifice?.(candidate, costs.slice(costIndex + 1)) ?? true),
          ),
          type: 'exile',
          verb: 'Exile',
        });
        if (chosen === null) throw new Error('engine bug: exile cost became unpayable');
        // "The exiled creature's mana value" is read as a sacrificed one's is.
        sacrificed = sacrificedFactsOf(ctx, chosen);
        costObject = permanentCostObject(ctx, chosen);
        emit(ctx, 'exile', { target: chosen.name, source: perm.name });
        yield* moveObject(ctx, chosen, { zone: 'exile' });
        break;
      }
      case 'exileCardsFromGraveyard': {
        let from: PlayerId | undefined;
        for (let i = 0; i < cost.count; i++) {
          const card: EngineCardObject | null = yield* chooseCard(ctx, {
            player: player.id,
            prompt: `${perm.name}: choose ${costPick(i, cost.count, 'card')} to exile from ${cost.single === true ? 'a single' : 'your'} graveyard as an activation cost.`,
            cards: graveyardCostCards(ctx, perm, cost, from),
            type: 'exile',
            verb: 'Exile',
          });
          if (card === null)
            throw new Error('engine bug: exile-from-graveyard cost became unpayable');
          if (cost.single === true) from = card.ownerId;
          if (cost.count === 1)
            costObject = cardCostObject(card, cardZoneCandidate(ctx, card, player.id));
          emit(
            ctx,
            'exile',
            { player: player.id, name: card.name, cardId: card.cardId },
            player.id,
          );
          yield* moveObject(ctx, card, { zone: 'exile' });
        }
        break;
      }
      case 'mill':
        for (const card of millBatch(ctx, player, cost.count)) {
          yield* moveObject(ctx, card, { zone: 'graveyard' });
          emit(ctx, 'mill', { player: player.id, cardId: card.cardId, name: card.name }, player.id);
        }
        break;
      case 'payLife':
        // CR 119.4: positive life payments need a life total ≥ the amount, and payment is not
        // damage — nothing replaces or prevents it.
        payLife(ctx, player, cost.amount);
        break;
      case 'payLifeValue':
        payLife(
          ctx,
          player,
          evaluateValueIn(ctx, cost.amount, {
            controllerId: player.id,
            sourceCardId: perm.cardId,
          }),
        );
        break;
      case 'payEnergy':
        if (player.energy < cost.amount)
          throw new Error('engine bug: energy cost became unpayable');
        player.energy -= cost.amount;
        emit(ctx, 'energy', { amount: -cost.amount, total: player.energy }, player.id);
        break;
      case 'loyalty': {
        const have = perm.counters['loyalty'] ?? 0;
        const adjustedDelta =
          cost.delta > 0
            ? // A cost is not an effect, so "if an effect would put" (Doubling Season) does
              // not apply; "if you would put" (Vorinclex) does (CR 616.1 orders them).
              yield* chooseCounterReplacementOrder(
                ctx,
                perm.controllerId,
                perm.name,
                'loyalty',
                cost.delta,
                counterReplacementsFor(ctx, perm, 'loyalty', true),
              )
            : cost.delta;
        perm.counters['loyalty'] = Math.max(0, have + adjustedDelta);
        emit(
          ctx,
          'counters',
          {
            target: perm.name,
            targetCardId: perm.cardId,
            counter: 'loyalty',
            added: adjustedDelta,
            total: perm.counters['loyalty'],
          },
          player.id,
        );
        // A +N loyalty cost puts counters on the permanent (CR 606.4), so "whenever you put
        // counters" triggers see it like any other placement.
        if (adjustedDelta > 0)
          queueTriggersForEvent(ctx, 'countersPut', [
            {
              permanent: perm,
              playerId: player.id,
              counterKinds: ['loyalty'],
              counterCounts: {
                loyalty: {
                  before: counterCount(perm.counters, 'loyalty') - adjustedDelta,
                  after: counterCount(perm.counters, 'loyalty'),
                },
              },
            },
          ]);
        break;
      }
      case 'mana':
        break; // paid separately — see `payActivationCosts`
      case 'sacrificeSelf':
        break; // applied below
      case 'exileSelf':
        break; // applied below
      case 'unattachSelf': {
        const hostName =
          perm.attachedTo === null ? undefined : findPermanent(ctx, perm.attachedTo)?.name;
        noteUnattached(ctx, perm, perm.attachedTo);
        perm.attachedTo = null;
        emit(ctx, 'unattach', { equipment: perm.name, from: hostName }, player.id);
        break;
      }
      case 'discardCard': {
        // "Discard a creature card" (Survival of the Fittest): the controller chooses among the
        // matching cards in hand only.
        const selector = cost.selector;
        const discarded = yield* discardCards(
          ctx,
          player,
          cost.count ?? 1,
          undefined,
          undefined,
          'cost',
          selector === undefined
            ? undefined
            : (card) =>
                selectMatches(cardZoneCandidate(ctx, card, player.id), selector, costSource(perm)),
        );
        // A card that went to a hidden zone instead has no known characteristics (CR 701.9c).
        const [only] = discarded;
        if (discarded.length === 1 && only?.characteristicsKnown === true)
          costObject = cardCostObject(only.card, cardZoneCandidate(ctx, only.card, player.id));
        break;
      }
      case 'exileCardFromHand':
        for (let paid = 0; paid < (cost.count ?? 1); paid++) {
          const eligible = player.hand.filter((card) =>
            selectMatches(cardZoneCandidate(ctx, card, player.id), cost.selector, costSource(perm)),
          );
          const chosen = yield* chooseCard(ctx, {
            player: player.id,
            prompt: `${perm.name}: choose a card in your hand to exile.`,
            cards: eligible,
            type: 'exile',
            verb: 'Exile',
          });
          if (chosen === null) throw new Error('prepared exile cost became unpayable');
          const candidate = cardZoneCandidate(ctx, chosen, player.id);
          const moved = yield* moveObject(ctx, chosen, { zone: 'exile' });
          emit(ctx, 'exile', { target: chosen.name, source: perm.name }, player.id);
          if (moved?.zone === 'exile')
            costObject = cardCostObject(moved as EngineCardObject, candidate);
        }
        break;
      case 'opponentGainsLife':
      case 'revealCardFromHand':
        throw new Error(`engine bug: ${cost.kind} is only supported for spell costs`);
      case 'discardSelf':
      case 'exileSelfFromGraveyard':
      case 'exileOtherCardsFromGraveyard':
        throw new Error(`engine bug: ${cost.kind} is not a battlefield activation cost`);
      case 'discardHand':
        yield* discardCards(ctx, player, player.hand.length, undefined, undefined, 'cost');
        break;
      case 'tapCreaturesTotalPower': {
        let tappedPower = 0;
        for (;;) {
          const options = tapCostOptions(
            ctx,
            (candidate) =>
              candidate.id !== perm.id &&
              candidate.controllerId === player.id &&
              !candidate.tapped &&
              computeCharacteristics(ctx, candidate).types.includes('Creature') &&
              (canTap?.(candidate, [
                {
                  kind: 'tapCreaturesTotalPower',
                  minPower: Math.max(0, cost.minPower - tappedPower - crewPower(ctx, candidate)),
                },
                ...costs.slice(costIndex + 1),
              ]) ??
                true),
          );
          const canStop = tappedPower >= cost.minPower;
          if (!canStop && options.length === 0) {
            throw new Error('engine bug: crew cost became unpayable');
          }
          const outcome = yield {
            decisionType: 'general',
            player: player.id,
            prompt: canStop
              ? `${perm.name}: tap another creature to crew (${tappedPower}/${cost.minPower} power), or stop.`
              : `${perm.name}: choose a creature to tap to crew (need ${cost.minPower - tappedPower} more power).`,
            options: [
              ...withReadScope(ctx, () =>
                options.map((candidate) => ({
                  type: 'tapCost',
                  description: `Tap ${candidate.name} (${crewPower(ctx, candidate)} power)`,
                  payload: candidate.id,
                })),
              ),
              ...(canStop ? [{ type: 'decline', description: 'Stop tapping creatures' }] : []),
            ],
          };
          if (outcome.index >= options.length) break;
          const chosen = options[outcome.index];
          if (chosen === undefined) throw new Error('engine bug: crew tap choice was invalid');
          tappedPower += crewPower(ctx, chosen);
          chosen.tapped = true;
          noteCrew(ctx, perm.id, [chosen.id]);
          queueTriggersForObject(ctx, 'becomesTapped', chosen);
          emit(ctx, tapEvent, { name: chosen.name, cardId: chosen.cardId }, player.id);
        }
        break;
      }

      case 'returnUnblockedAttacker':
        throw new Error('Sneak return is supported only as a spell cost');
      default:
        assertNever(cost, 'activation cost');
    }
  }
  if (costs.some((c) => c.kind === 'sacrificeSelf')) {
    emit(ctx, 'sacrifice', { name: perm.name, cardId: perm.cardId }, player.id);
    yield* moveObject(ctx, perm, { zone: 'graveyard', reason: 'sacrifice' });
  } else if (costs.some((c) => c.kind === 'exileSelf')) {
    emit(ctx, 'exile', { target: perm.name, cardId: perm.cardId }, player.id);
    yield* moveObject(ctx, perm, { zone: 'exile' });
  }
  return {
    ...(stationPower === undefined ? {} : { stationPower }),
    ...sacrificedFacts(sacrificed),
    ...(sacrificedTypes.size === 0 ? {} : { sacrificedCardTypes: sacrificedTypes.size }),
    ...(costObject === undefined ? {} : { costObject }),
    ...(tappedTypes.length === 0 ? {} : { tappedTypes }),
  };
}

/**
 * "Create X 1/1 ... X/X green Ooze creature tokens" (Gelatinous Genesis), "an X/X Spirit where X
 * is the number of counters on this creature": a token's power and toughness written as a value
 * are fixed as the token is created, from the creating ability. `registerTokenDef` reads a value
 * with no scope at all, so the effect's spec is given numbers here, read with the resolving
 * ability's scope, before any op creates the token.
 */
function withTokenCharacteristicsFixed(
  ctx: GameContext,
  effect: Effect,
  scope: ValueScope,
): Effect {
  // An op that destroys, exiles, mills or counters first keeps a fixed spec (validation).
  if (!('spec' in effect) || TOKEN_OPS_ACTING_FIRST.has(effect.op)) return effect;
  const spec = effect.spec as TokenSpec | undefined;
  if (spec === undefined || spec === null || typeof spec !== 'object') return effect;
  const fixed = (value: TokenSpec['power']): TokenSpec['power'] =>
    value === null || typeof value !== 'object' ? value : evaluateValueIn(ctx, value, scope);
  if (
    (spec.power === null || typeof spec.power !== 'object') &&
    (spec.toughness === null || typeof spec.toughness !== 'object')
  )
    return effect;
  return {
    ...effect,
    spec: { ...spec, power: fixed(spec.power), toughness: fixed(spec.toughness) },
  } as Effect;
}

/** "Each opponent gains N life", in APNAP order (CR 101.4). */
/** "When you next cast a [filter] spell this turn, …" for `playerId`, from a resolving effect. */
function watchNextCast(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
  effect: Extract<Effect, { op: 'nextCastThisTurn' }>,
  amountOf: (value: Value) => number,
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId,
    controllerId: playerId,
    when: 'castsSpell',
    castFilter: effect.filter,
    ...(effect.orLoyaltyAbility === true
      ? {
          orLoyaltyAbility: {
            ...effect.ability,
            effects: effect.ability.effects.filter(({ op }) => op !== 'copyCastSpell'),
          },
        }
      : {}),
    // "Copy that spell X times" (Storm King's Thunder): this spell's X (CR 107.3m).
    ability: {
      ...effect.ability,
      effects: effect.ability.effects
        .filter(({ op }) => effect.orLoyaltyAbility !== true || op !== 'copyActivatedAbility')
        .map((inner) =>
          inner.op === 'copyCastSpell' && inner.times !== undefined
            ? { ...inner, times: { kind: 'const' as const, n: amountOf(inner.times) } }
            : inner,
        ),
    },
    expiry: 'cleanup',
    once: true,
  });
  emit(ctx, 'delayedTriggerCreated', { source: source.name }, playerId);
}

function* eachOpponentGainsLife(
  ctx: GameContext,
  controllerId: PlayerId,
  amount: number,
): GameGen<void> {
  for (const player of playersInApnapOrder(ctx))
    if (player.id !== controllerId && !player.hasLost) yield* gainLife(ctx, player, amount);
}

/**
 * Apply a mana ability's `onActivate` rider — a painland's "This land deals 1 damage to you".
 *
 * Deliberately NOT `executeAbility`: a mana ability never uses the stack (CR 605.3a), so its
 * rider cannot target and cannot be responded to. Only the non-targeted ops are accepted;
 * anything else throws rather than being silently skipped, which would hand the player free
 * mana (brief §6.3). It is a generator only because its damage runs through the replacement
 * pipeline, where a CR 616.1 replacement-order choice can interrupt it; the rider itself never
 * uses the stack.
 */
export function* applyManaRider(
  ctx: GameContext,
  perm: EnginePermanent,
  controller: EnginePlayerState,
  effect: ManaRider,
  traits = combatDamageTraits(ctx, perm),
): GameGen<void> {
  assertManaRiders(perm.name, [effect]);
  const source = permanentSource(perm);
  switch (effect.op) {
    case 'damageController': {
      // "This enchantment deals 1 damage to the player" (Overabundance): not the land.
      const dealer =
        effect.sourceCardId === undefined
          ? undefined
          : ctx.state.battlefield.find((other) => other.cardId === effect.sourceCardId);
      const dealt = dealer === undefined ? traits : combatDamageTraits(ctx, dealer);
      yield* dealDamageToPlayer(
        ctx,
        dealer === undefined ? source : permanentSource(dealer),
        controller,
        effect.amount,
        {
          combat: false,
          sourceIsCommander: false,
          sourceHasLifelink: dealt.lifelink,
          sourceHasInfect: dealt.infect,
        },
      );
      yield* flushDamageReflections(ctx);
      return;
    }
    case 'gainLife':
      // A mana rider has no ability scope, so its amount must be board-answerable.
      yield* gainLife(ctx, controller, evaluateValue(ctx, effect.amount));
      return;
    case 'eachOpponentGainsLife':
      yield* eachOpponentGainsLife(ctx, controller.id, evaluateValue(ctx, effect.amount));
      return;
    case 'nextCastThisTurn':
      watchNextCast(ctx, source, controller.id, effect, (value) => evaluateValue(ctx, value));
      return;
    case 'putCounters': {
      if (effect.target !== 'source') {
        throw new UnmodeledCardError(
          perm.name,
          ['mana ability putCounters rider must target its source'],
          'activating a mana ability',
        );
      }
      if (!ctx.state.battlefield.includes(perm)) return;
      const count =
        typeof effect.count === 'number' ? effect.count : evaluateValue(ctx, effect.count);
      yield* addCounters(ctx, source, perm, effect.counter, count);
      return;
    }
    default:
      assertNever(effect, 'immediate mana rider');
  }
}

/** Source descriptor for a permanent (combat damage, triggers). */
export function permanentSource(perm: EnginePermanent): EffectSource {
  return {
    id: perm.id,
    cardId: perm.cardId,
    name: perm.name,
    oracleId: perm.oracleId,
    controllerId: perm.controllerId,
  };
}

/** Does this permanent's damage carry deathtouch/lifelink, and in what colors (for combat)? */
export function combatDamageTraits(
  ctx: GameContext,
  perm: EnginePermanent,
): {
  deathtouch: boolean;
  lifelink: boolean;
  infect: boolean;
  toxic: number;
  colors: Color[];
  types: string[];
  subtypes: string[];
} {
  const chars = computeCharacteristics(ctx, perm);
  return {
    deathtouch: chars.keywords.includes('deathtouch'),
    lifelink: chars.keywords.includes('lifelink'),
    infect: chars.keywords.includes('infect'),
    toxic: chars.toxic ?? 0,
    // Protection reads the source's colors and card types (CR 702.16a).
    colors: [...chars.colors],
    types: [...chars.types],
    subtypes: [...chars.subtypes],
  };
}

/** Convenience: definition lookup for a permanent. */
export function defOf(
  ctx: GameContext,
  perm: EnginePermanent,
): ReturnType<typeof getDefByOracleId> {
  return getDefByOracleId(ctx, perm.oracleId, perm.name);
}

/**
 * "Search your library for any number of `<filter>` cards" (`searchLibraryAnyNumber`): one card at
 * a time, each pick or "done" its own decision, so a large library never becomes a list of every
 * subset. The found cards then move together (CR 603.6a). Returns the found cards' ids.
 */
function* searchLibraryAnyNumber(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'searchLibraryAnyNumber' }>,
  max = Infinity,
): GameGen<string[]> {
  const library = searchedLibrary(ctx, player);
  const selectorSource = { cardId: source.cardId, controllerId: player.id };
  const destination = effect.destination;
  const where =
    destination.zone === 'battlefield'
      ? `onto the battlefield${destination.tapped === true ? ' tapped' : ''}`
      : destination.zone === 'libraryTop'
        ? effect.onePutAt === undefined
          ? 'on top of your library'
          : `${['first', 'second', 'third', 'fourth', 'fifth'][effect.onePutAt - 1] ?? `number ${effect.onePutAt}`} from the top of your library`
        : `into your ${destination.zone}`;
  // A search for just "a card" must find one (CR 701.23d), so it isn't "up to" anything.
  const wanted =
    effect.onePutAt !== undefined
      ? 'a card'
      : max === Infinity
        ? 'any number of cards'
        : `up to ${counted(max, 'card')}`;
  const chosen: EngineCardObject[] = [];
  const manaValueOf = (card: EngineCardObject): number =>
    spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined);
  while (chosen.length < max) {
    const matches = library
      .filter(
        (card) =>
          !chosen.includes(card) &&
          selectMatches(cardZoneCandidate(ctx, card, player.id), effect.filter, selectorSource) &&
          (effect.maxTotalManaValue === undefined ||
            manaValueOf(card) + chosen.reduce((sum, each) => sum + manaValueOf(each), 0) <=
              effect.maxTotalManaValue),
      )
      .sort((a, b) => a.name.localeCompare(b.name) || a.cardId.localeCompare(b.cardId));
    if (matches.length === 0) break;
    const picked = chosen.map((card) => card.name);
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: search your library for ${wanted} to put ${where}${
        picked.length === 0 ? '' : ` (chosen so far: ${picked.join(', ')})`
      }.`,
      presentationSource: presentedSource(ctx, source),
      options: [
        ...matches.map((card) =>
          cardOption(ctx, card, {
            viewerId: player.id,
            type: 'findCard',
            description: `Choose ${card.name} to put ${where}`,
            verb: 'Choose',
          }),
        ),
        // A search for just "a card" can't fail to find one (CR 701.23d).
        ...(effect.onePutAt !== undefined
          ? []
          : [
              plainOption({
                type: 'findNothing',
                description:
                  chosen.length === 0 ? 'Find nothing' : `Done (${chosen.length} chosen)`,
                verb: chosen.length === 0 ? 'Find nothing' : 'Done',
                role: 'decline',
              }),
            ]),
      ],
    };
    if (outcome.index >= matches.length) break;
    chosen.push(matches[outcome.index] as EngineCardObject);
  }
  for (const card of chosen)
    emit(ctx, 'searchFound', {
      player: player.id,
      name: card.name,
      to: destination.zone,
      ...(effect.reveal === true ? { revealed: true } : {}),
    });
  if (chosen.length === 0) return [];
  if (destination.zone === 'libraryTop') {
    for (const card of chosen) player.library.splice(player.library.indexOf(card), 1);
    shuffleLibrary(ctx, player);
    player.library.splice((effect.onePutAt ?? 1) - 1, 0, ...chosen);
  } else {
    yield* moveObjects(
      ctx,
      chosen,
      destination.zone === 'battlefield'
        ? {
            zone: 'battlefield',
            controllerId: player.id,
            ...(destination.tapped === true ? { entersTapped: true } : {}),
          }
        : { zone: destination.zone },
    );
  }
  return chosen.map((card) => card.cardId);
}

const COLOR_NAMES: ReadonlyArray<readonly [Color, string]> = [
  ['W', 'white'],
  ['U', 'blue'],
  ['B', 'black'],
  ['R', 'red'],
  ['G', 'green'],
];

/**
 * "You win the game" (CR 104.2b). Without the limited range of influence option (CR 104.3h,
 * which Commander does not use), a player winning ends the game, so every other player still
 * in it loses together; the next state-based check eliminates them and ends the game with
 * `winner` as the survivor. An effect that says the winner can't win (Platinum Angel's "your
 * opponents can't win the game", Abyssal Persecutor's "you can't win the game", Angel's Grace)
 * stops it entirely (CR 104.3a); nothing happens.
 */
function winTheGame(ctx: GameContext, winner: EnginePlayerState, source: EffectSource): void {
  if (winner.hasLost) return;
  if (playerCantWin(ctx, winner.id)) {
    debug(ctx, 'effect', `${source.name}: ${winner.id} can't win the game`);
    return;
  }
  emit(ctx, 'winGame', { player: winner.id, source: source.name }, winner.id);
  winner.wonGame = true;
  for (const player of ctx.state.players) {
    if (player.id === winner.id || player.hasLost) continue;
    player.hasLost = true;
    player.lossReason = 'other';
  }
}

/** One player names a creature type (CR 205.3m), from those that can matter and one more. */
export function* chooseCreatureType(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
  /** Offer the types of the cards in graveyards too (Patriarch's Bidding brings those back). */
  graveyards = false,
): GameGen<string | undefined> {
  const options = creatureTypeChoicesFor(ctx, playerId);
  const offered = new Set(options.map((option) => option.key));
  const computed = new Set<string>();
  for (const perm of ctx.state.battlefield) {
    const subtypes = computeCharacteristics(ctx, perm).subtypes;
    // An every-type creature (changeling, CR 702.73a) is hit whichever type is named, so
    // its types neither need offering nor make a type "used".
    if (CREATURE_TYPES.every((type) => subtypes.includes(type))) continue;
    for (const subtype of subtypes)
      if (CREATURE_TYPES.includes(subtype) && !offered.has(subtype)) computed.add(subtype);
  }
  if (graveyards)
    for (const { graveyard } of ctx.state.players)
      for (const card of graveyard)
        for (const subtype of ctx.defs.get(card.oracleId)?.subtypes ?? [])
          if (CREATURE_TYPES.includes(subtype) && !offered.has(subtype)) computed.add(subtype);
  for (const subtype of computed) offered.add(subtype);
  options.push(...[...computed].sort().map((type) => ({ key: type, label: type })));
  options.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const unused = CREATURE_TYPES.find((type) => !offered.has(type));
  if (unused !== undefined)
    options.push({ key: unused, label: `${unused} (a type no creature here has)` });
  if (options.length === 0) return undefined;
  const outcome = yield {
    decisionType: 'general',
    player: playerId,
    prompt: `${source.name}: choose a creature type`,
    // No payload: an option key is a type name, not an on-screen object id.
    options: options.map((o) => ({ type: 'chooseOption', description: o.label })),
  };
  const chosen = options[outcome.index]?.key;
  if (chosen !== undefined)
    emit(ctx, 'chooseCreatureType', { source: source.name, creatureType: chosen });
  return chosen;
}

/** `effect` done `n` times over as one event: its count multiplied (CR 608.2h). */
function timesCount(effect: Effect, n: number): Effect {
  if (n === 1 || !('count' in effect)) return effect;
  const count = effect.count as Value | number;
  const of: Value = typeof count === 'number' ? { kind: 'const', n: count } : count;
  return { ...effect, count: { kind: 'times', of, n } } as Effect;
}

/**
 * `effects` with every "of the chosen type" selector (`chosenSubtype`) fixed to the creature type
 * `chosen` named as a spell resolved. Only that kind is touched: a chosen colour or card type is
 * a different choice. Unbound (`chosen` absent), the effects are returned as they are and the
 * selector still matches nothing.
 */
function bindChosenSubtype<T>(effects: T[], types: readonly string[]): T[] {
  const [chosen] = types;
  if (chosen === undefined) return effects;
  const bind = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(bind);
    if (node === null || typeof node !== 'object') return node;
    const record = node as Record<string, unknown>;
    if (record['kind'] === 'chosenSubtype' && Object.keys(record).length === 1)
      return types.length === 1
        ? { kind: 'subtype', value: chosen }
        : { kind: 'anyOf', of: types.map((value) => ({ kind: 'subtype', value })) };
    return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, bind(value)]));
  };
  return bind(effects) as T[];
}

/** "Legendary Creature — Dragon" with Artifact added: "Legendary Artifact Creature — Dragon". */
/** A copy's creature types after "it's a 1/1 green Frog" or "… a Spirit in addition to …". */
type TokenCopyOptions = TokenCopyFields;

/** A copy given its own creature types doesn't copy changeling, which defines them (CR 707.9d). */
function withoutReplacedKeywords<T extends string>(
  keywords: readonly T[],
  options: TokenCopyOptions,
): T[] {
  return keywords.filter(
    (keyword) => keyword !== 'changeling' || options.setCreatureSubtypes === undefined,
  );
}

/**
 * One face of a copied definition with the exceptions that change its colors, creature types and
 * abilities. A copy given its own power and toughness, or its own creature types, doesn't copy the
 * characteristic-defining ability for them ("equal to the number of lands you control",
 * changeling), CR 707.9d.
 */
/** "Except it's legendary" (Adagia, Windswept Bastion), on both faces (CR 707.8a). */
function madeLegendaryCopy(spec: CopyTokenSpec): CopyTokenSpec {
  const legendary = <T extends { typeLine: string; supertypes?: readonly string[] }>(face: T): T =>
    face.supertypes?.includes('Legendary') === true
      ? face
      : {
          ...face,
          typeLine: `Legendary ${face.typeLine}`,
          supertypes: ['Legendary', ...(face.supertypes ?? [])],
        };
  const definition = spec.copyDefinition;
  return {
    ...legendary(spec),
    ...(definition === undefined
      ? {}
      : {
          copyDefinition: {
            ...legendary(definition),
            ...(definition.backFace === undefined
              ? {}
              : { backFace: legendary(definition.backFace) }),
          },
        }),
  };
}

function withCopyExceptions<T extends CardDefinition | BackFace>(
  face: T,
  options: TokenCopyOptions,
): T {
  return {
    ...face,
    ...copiedSubtypes(face, options),
    ...(options.setTypes === undefined ? {} : withCardTypes(face, options)),
    colors: [...new Set([...(options.setColors ?? face.colors), ...(options.addColors ?? [])])],
    keywords: withoutReplacedKeywords(face.keywords, options),
    triggers: [...face.triggers, ...(options.addTriggers ?? [])],
    ...(options.equipDiscount === undefined || !('ruleStatics' in face)
      ? {}
      : {
          ruleStatics: [
            ...face.ruleStatics,
            {
              kind: 'costReduction' as const,
              appliesTo: 'activate' as const,
              amount: { kind: 'const' as const, n: options.equipDiscount },
              ownEquip: true as const,
            },
          ],
        }),
    ...(options.addAbilities === undefined
      ? {}
      : { activatedAbilities: [...face.activatedAbilities, ...options.addAbilities] }),
    staticEffects: [
      ...face.staticEffects.filter(
        ({ op }) =>
          !(options.powerOverride !== undefined && op.layer === 7 && op.sublayer === 'a') &&
          !(
            options.setCreatureSubtypes !== undefined &&
            op.layer === 4 &&
            op.addAllCreatureTypes === true
          ),
      ),
      ...(options.addStaticEffects ?? []),
    ],
  };
}

/** "It's an artifact and it loses all other card types" (Espers to Magicite). */
function withCardTypes(
  base: { typeLine: string; subtypes: readonly string[] },
  { setTypes: types = [], addSubtypes = [] }: { setTypes?: string[]; addSubtypes?: string[] },
): { types: string[]; subtypes: string[]; typeLine: string } {
  const subtypes = [
    ...new Set([
      ...base.subtypes.filter((subtype) => !CREATURE_TYPES.includes(subtype)),
      ...addSubtypes,
    ]),
  ];
  const supers = (base.typeLine.split(' — ')[0] ?? '')
    .split(' ')
    .filter((word) => ['Legendary', 'Basic', 'Snow', 'World', 'Token'].includes(word));
  const left = [...supers, ...types].join(' ');
  return {
    types: [...types],
    subtypes,
    typeLine: subtypes.length === 0 ? left : `${left} — ${subtypes.join(' ')}`,
  };
}

function copiedSubtypes(
  base: { typeLine: string; subtypes: readonly string[] },
  options: { addSubtypes?: string[]; setCreatureSubtypes?: string[]; addTypes?: string[] },
): { subtypes?: string[]; typeLine?: string } {
  if (options.addSubtypes === undefined && options.setCreatureSubtypes === undefined) return {};
  const kept =
    options.setCreatureSubtypes === undefined
      ? base.subtypes
      : base.subtypes.filter((subtype) => !CREATURE_TYPES.includes(subtype));
  const subtypes = [
    ...new Set([...kept, ...(options.setCreatureSubtypes ?? []), ...(options.addSubtypes ?? [])]),
  ];
  const [left = ''] = withAddedCardTypes(
    base.typeLine,
    (options.addTypes ?? []).filter((type) => !base.typeLine.split(' — ')[0]!.includes(type)),
  ).split(' — ');
  return { subtypes, typeLine: subtypes.length === 0 ? left : `${left} — ${subtypes.join(' ')}` };
}

function withAddedCardTypes(typeLine: string, added: readonly string[]): string {
  if (added.length === 0) return typeLine;
  const [left = '', ...rest] = typeLine.split(' — ');
  const words = left.split(' ');
  const supers = new Set(['Legendary', 'Basic', 'Snow', 'World', 'Token']);
  const at = words.findIndex((w) => !supers.has(w));
  const index = at < 0 ? words.length : at;
  words.splice(index, 0, ...added);
  return [words.join(' '), ...rest].join(' — ');
}
