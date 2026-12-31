import { madnessCostsOf } from './zone-grants';
import { withReadScope } from '../effects/layer-cache';
import { copyData } from './copy-data';
import { EngineBudgetError } from '../errors';
import { CLUE, FOOD, TREASURE } from '../cards/tokens';
import { counterCount, expireCounterBoundAttackRestrictions, setCounterCount } from './counters';
import { offBattlefieldSubtypes, offBattlefieldTypes } from './off-battlefield-types';
import { playerProtectedFromSourceOf } from './phasing';
import { roomDefinition, selectedPermanentDefinition } from '../cards/spell-faces';
import type { RoomDoor } from '../cards/spell-faces';
import { assertTriggerEventFamily } from '../cards/trigger-contracts';
import {
  attackedPlaneswalker,
  keptCastChoices,
  playsWithHandRevealed,
  spellCandidate,
  spellDefinitionOf,
  canBeSacrificed,
  isModified,
  playersInApnapOrder,
  grantedSpellKeywords,
  type PermanentGains,
  sagaFinalChapter,
  delayedSourceName,
  producibleTypes,
} from './queries';
/**
 * Object identity and zone movement (CR 400.7, brief §5.2). A card changing zones becomes
 * a NEW object with a new `ObjectId`; the stable `cardId` links its zone-visits together.
 *
 * `moveObject` is a generator because moving a commander into its owner's hand or library
 * asks the owner whether to put it into the command zone instead (CR 903.9b — an AI
 * decision, brief §5.7). Graveyard/exile command-zone returns are a state-based action
 * (CR 903.9a) handled by the SBA loop, not here.
 */

import type { ManaCostString, ObjectId, OracleId, PlayerId, Zone } from '@mtg/shared';
import { computeTargetOptions } from '../actions/legal';
import { BESTOW_ENCHANT } from '../cards/spell-faces';
import type {
  Ability,
  CharacteristicChange,
  CopyExceptions,
  ActivatedAbility,
  Effect,
  ObjectTriggerWhen,
  StackAbilitySnapshot,
  TargetSpec,
  TokenSpec,
  TriggerSpec,
} from '../cards/ability';
import { captureObjectFacts, eventObjectScope } from '../cards/source-identity';
import type { ObjectFacts, SourceCastState } from '../cards/source-identity';
import { evaluateCondition, resolveCondition } from '../cards/condition';
import type { BackFace, CardDefinition } from '../cards/definition';
import type { DoubledTriggerEvent, RuleStatic } from '../cards/rule-statics';
import { assertValidModeledDefinition } from '../cards/authoring-validation';
import type { Selector, SelectorCandidate, SelectorSource } from '../cards/selector';
import { allOf, manaValueAtMost, selectMatches } from '../cards/selector';
import type { TriggerScope } from '../cards/value';
import { evaluateValue, type Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { optionAt } from '../decisions';
import { plainOption } from '../present';
import { chooseCard } from '../effects/choose';
import { chooseCounterReplacementOrder } from '../effects/counter-replacement-order';
import { rollDice } from '../effects/dice';
import { evaluateValueIn } from '../effects/values';
import {
  candidateOf,
  computeCharacteristics,
  matchesSelector,
  selectPermanents,
} from '../effects/continuous';
import { CREATURE_TYPES, SUBTYPES_BY_CARD_TYPE } from '../cards/creature-types';
import { vanishingUpkeepTrigger } from '../cards/templates';
import { debug, emit } from '../log/log';
import { spellTargetOccurrences } from '../stack/target-occurrences';
import { manaCostTextOf, parseManaCost } from '../mana/cost';
import type { ParsedManaCost } from '../mana/cost';
import {
  cardZoneCandidate,
  counterReplacementsForCandidate,
  applyCounterReplacementOrder,
  defaultCounterReplacementOrder,
  counterReplacementsFor,
  counterReplacementsForEntering,
  type CounterReplacement,
  colorsOf,
  damageKeywordsOf,
  getDefByOracleId,
  gatherRuleStatics,
  hasProtectionFrom,
  opponentsOf,
  ruleStaticView,
  triggersOf,
} from './queries';
import type {
  AttackRequirementEntry,
  CardId,
  CastSpellRecord,
  ControlChange,
  ControlChangeDuration,
  CopyLayer,
  EngineCardObject,
  EngineEmblem,
  EngineObject,
  EnginePermanent,
  PendingTrigger,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from './types';

/**
 * The depth a token created now starts at: one more than the stack object resolving (see
 * `resolutionDepth`), so a token an ability made because an earlier token triggered it sits one
 * step further down the chain.
 */
function noteTokenDepth(ctx: GameContext, cardId: string): void {
  const budget = ctx.budget;
  if (budget?.maxTokenChainDepth === undefined) return;
  const turn = ctx.state.turnNumber;
  if (budget.tokenChain?.turn !== turn)
    budget.tokenChain = { turn, depths: new Map(), resolving: 0 };
  budget.tokenChain.depths.set(cardId, budget.tokenChain.resolving + 1);
}

/**
 * How deep in this turn's token chain a stack object resolving now sits: the depth of the token
 * whose event triggered it, or 0 for a spell, an ability no token triggered, or a token from an
 * earlier turn. Throws when it runs past the limit: an ability that its own token retriggers,
 * directly or through other abilities, adds one step per round, while a large legal turn (Rabble
 * Rousing's tokens each triggering Champion of Lambholt, fuzz-203) stays a step or two deep.
 */
export function resolutionDepth(ctx: GameContext, triggerObjectCardId: string | undefined): number {
  const budget = ctx.budget;
  if (budget?.maxTokenChainDepth === undefined || triggerObjectCardId === undefined) return 0;
  const chain = budget.tokenChain;
  const depth =
    chain?.turn === ctx.state.turnNumber ? (chain.depths.get(triggerObjectCardId) ?? 0) : 0;
  if (depth > budget.maxTokenChainDepth)
    throw new EngineBudgetError('tokenChain', budget.maxTokenChainDepth);
  return depth;
}

/**
 * A stack object's depth in this turn's token chain: the depth of the token whose event triggered
 * it, or for a triggered ability, of its source when that is a token in the chain, whichever is
 * deeper. A trigger whose subject is its own source records no trigger object ("whenever this is
 * dealt damage, create a token that's a copy of it"), so without the source a token copying
 * itself would restart the chain at every step.
 */
export function stackObjectDepth(
  ctx: GameContext,
  top: { kind: string; sourceCardId: string; triggerObjectCardId?: string },
): number {
  return Math.max(
    resolutionDepth(ctx, top.triggerObjectCardId),
    top.kind === 'triggeredAbility' ? resolutionDepth(ctx, top.sourceCardId) : 0,
  );
}

/** Run `resolve` with `depth` as the resolving object's chain depth (see `noteTokenDepth`). */
export function* atResolutionDepth<T>(
  ctx: GameContext,
  depth: number,
  resolve: () => GameGen<T>,
): GameGen<T> {
  const budget = ctx.budget;
  if (budget?.maxTokenChainDepth === undefined) return yield* resolve();
  const turn = ctx.state.turnNumber;
  if (budget.tokenChain?.turn !== turn)
    budget.tokenChain = { turn, depths: new Map(), resolving: 0 };
  const chain = budget.tokenChain;
  const previous = chain.resolving;
  chain.resolving = depth;
  try {
    return yield* resolve();
  } finally {
    chain.resolving = previous;
  }
}

export function newObjectId(ctx: GameContext): ObjectId {
  const budget = ctx.budget;
  if (
    budget?.maxObjects !== undefined &&
    ctx.state.nextObjectNum - budget.objectsAtStart >= budget.maxObjects
  )
    throw new EngineBudgetError('objects', budget.maxObjects);
  if (budget?.maxTurnObjects !== undefined) {
    const turn = ctx.state.turnNumber;
    if (budget.turnObjects?.turn !== turn)
      budget.turnObjects = { turn, atStart: ctx.state.nextObjectNum };
    else if (ctx.state.nextObjectNum - budget.turnObjects.atStart >= budget.maxTurnObjects)
      throw new EngineBudgetError('turnObjects', budget.maxTurnObjects);
  }
  return `o-${ctx.state.nextObjectNum++}`;
}

/**
 * As a permanent gains the prepared designation or phases in prepared, its controller creates a
 * copy in exile with only the prepare spell's characteristics (CR 722.3c), castable while the
 * permanent stays prepared. Returns the prepare spell's name, or undefined if it has none.
 */
export function createPreparedCopy(
  ctx: GameContext,
  permanent: EnginePermanent,
): string | undefined {
  const prepareSpell = getDefByOracleId(ctx, permanent.oracleId, permanent.name).prepareSpell;
  if (prepareSpell === undefined) return undefined;
  const objectId = newObjectId(ctx);
  const oracleId = 'card-copy-definition-' + objectId;
  ctx.defs.set(oracleId as never, { ...copyData(prepareSpell), oracleId } as never);
  ctx.state.exile.push({
    id: objectId,
    cardId: 'card-copy-' + objectId,
    oracleId: oracleId as never,
    ownerId: permanent.controllerId,
    name: prepareSpell.name,
    typeLine: prepareSpell.typeLine,
    oracleText: '',
    manaCost: null,
    zone: 'exile',
    isToken: false,
    isCommander: false,
    isCardCopy: true,
    preparedBy: permanent.id,
  });
  return prepareSpell.name;
}

export function playerById(ctx: GameContext, id: PlayerId): EnginePlayerState {
  const p = ctx.state.players.find((pl) => pl.id === id);
  if (p === undefined) throw new Error(`unknown player ${id}`);
  return p;
}

/** The card behind a "look at target player's hand" entry, if it is still in that hand. */
export function liveKnownHandCard(
  ctx: GameContext,
  entry: { owner: PlayerId; objectId: ObjectId },
): EngineCardObject | undefined {
  const owner = ctx.state.players.find((player) => player.id === entry.owner);
  if (owner === undefined || owner.hasLost) return undefined;
  return owner.hand.find((card) => card.id === entry.objectId);
}

/** The cards `viewer` still knows in `owner`'s hand, in that hand's order. */
export function knownHandOf(
  ctx: GameContext,
  viewer: EnginePlayerState,
  owner: EnginePlayerState,
): EngineCardObject[] {
  if (viewer.hasLost || owner.id === viewer.id) return [];
  if (playsWithHandRevealed(ctx, owner.id)) return [...owner.hand];
  const entries = viewer.knownHandCards;
  if (entries === undefined) return [];
  const ids = new Set(entries.filter((entry) => entry.owner === owner.id).map((e) => e.objectId));
  return owner.hand.filter((card) => ids.has(card.id));
}

/** `owner`'s library was shuffled: nobody knows what is on top of it any more. */
export function forgetLibraryTop(ctx: GameContext, owner: EnginePlayerState): void {
  for (const viewer of ctx.state.players)
    if (viewer.knownLibraryTops !== undefined)
      viewer.knownLibraryTops = viewer.knownLibraryTops.filter((entry) => entry.owner !== owner.id);
}

/** Where a moved object should land. */
export interface MoveDestination {
  zone: Zone;
  /** Why the object entered the graveyard, when this move is an explicit sacrifice. */
  reason?: 'sacrifice';
  /** Internal simultaneous-move batch: leave processing is owned by the batch. */
  deferLeaveProcessing?: boolean;
  /**
   * The object's own "reveal it and shuffle it into its owner's library instead" replaced a
   * move to the graveyard (Darksteel Colossus): reveal it and shuffle that library after.
   */
  shuffleIntoLibrary?: true;
  /** Shared pre-event snapshot for an internal simultaneous departure batch. */
  lastKnownFacts?: ObjectFacts;
  /** Internal card-zone batch: queue one aggregate departure event after every move completes. */
  deferCardZoneTriggers?: boolean;
  /** Internal battlefield batch: enters triggers are queued once every object has entered. */
  deferEntersTriggers?: boolean;
  /** Battlefield only: the controller it enters under (defaults to its owner). */
  controllerId?: PlayerId;
  /** Aura host chosen when casting, attached before entry triggers are collected. */
  attachedTo?: ObjectId;
  /** Battlefield only: it enters as a bestowed Aura (CR 702.103b), attached to `attachedTo`. */
  bestowed?: true;
  /** Battlefield only: choose the back face of an MDFC land // spell. */
  face?: 'front' | 'back';
  /**
   * Battlefield only: the moving EFFECT says it enters tapped ("put it onto the battlefield
   * tapped"). Independent of the card's own `entersTapped`/`entersTappedUnless`, and decisive:
   * a condition that would have let it enter untapped cannot untap it (CR 614.1c).
   */
  entersTapped?: boolean;
  /** Manifest: enter with face-down characteristics before replacements and triggers. */
  faceDown?: boolean;
  /** This is a land being played (CR 305.1). */
  played?: true;
  /** With `faceDown`: it was manifested, so a creature card can be turned face up for its mana
   * cost (CR 701.40b). A face-down spell that resolves is not manifested. */
  manifested?: true;
  /** It enters face down with ward {2} (disguise, cloak). */
  faceDownWard?: true;
  /** Library only: where to put it. Defaults to 'top'. Index 0 is the top. */
  libraryPosition?: 'top' | 'bottom';
  /**
   * Library only: this many cards from the top go above it ("third from the top" is 2). A
   * library with fewer cards takes it on the bottom (CR 401.7). Overrides `libraryPosition`.
   */
  libraryCardsAbove?: number;
  /**
   * Battlefield only: the moving effect says it enters with these counters ("return it … with a
   * -1/-1 counter on it", persist). They are on it as it enters, alongside its own
   * enters-with-counters, and counter replacements apply to them (CR 614.1c).
   */
  withCounters?: Record<string, number>;
  /**
   * Battlefield only: one more of each kind of counter whose card type it enters as (Semester's
   * End: a +1/+1 counter on a creature, a loyalty counter on a planeswalker).
   */
  counterByType?: Record<string, string>;
  /**
   * Battlefield only: the moving effect gives it these card types in addition to its others
   * ("They're artifacts in addition to their other types"). The effect is in place as it enters,
   * so enters triggers see the new types, and it lasts for as long as it stays this object.
   */
  addTypes?: string[];
  /**
   * Battlefield only: the same for anything else the moving effect says it is ("That creature is a
   * black Zombie in addition to its other colors and types"), also in place as it enters.
   */
  becomes?: CharacteristicChange[];
  /** Battlefield only: the Room door its spell was cast as, unlocked as it enters (CR 709.5d). */
  unlockedDoor?: RoomDoor;
  /**
   * Battlefield only: "return it to the battlefield transformed" (CR 712.14a): it enters with its
   * back face up. A card with no such face doesn't move at all (`canEnterTransformed`).
   */
  transformed?: true;
}

/** Whether this card can be put onto the battlefield transformed (CR 712.14a). */
export function canEnterTransformed(ctx: GameContext, obj: EngineObject): boolean {
  const back = getDefByOracleId(ctx, obj.oracleId, obj.name).backFace;
  return back !== undefined && !back.types.some((type) => type === 'Instant' || type === 'Sorcery');
}

/**
 * What a card entering transformed is as it enters: its back face, and none of the front's own
 * as-enters replacements or choices (CR 614.12).
 */
function enteringBackFace(def: CardDefinition): CardDefinition {
  if (def.backFace === undefined) return def;
  const kept = Object.fromEntries(
    Object.entries(def).filter(
      ([key]) => !/^(?:enters|devour)/.test(key) || key === 'entersTapped' || key === 'backFace',
    ),
  ) as unknown as CardDefinition;
  return { ...kept, ...def.backFace };
}

/** Give a permanent the name, cost and size of the face it now shows. */
function showFace(perm: EnginePermanent, def: CardDefinition): void {
  if (def.backFace === undefined) return;
  const face = perm.transformed ? def.backFace : def;
  perm.name = face.name;
  perm.typeLine = face.typeLine;
  perm.oracleText = perm.transformed ? def.backFace.oracleText : def.backFace.frontOracleText;
  perm.manaCost = (
    perm.transformed ? def.backFace.manaCostText : def.backFace.frontManaCostText
  ) as EnginePermanent['manaCost'];
  perm.power = face.power;
  perm.toughness = face.toughness;
  if (face.cantBlock === true) perm.cantBlock = true;
  else delete perm.cantBlock;
  if (face.cantBeBlocked === true) perm.cantBeBlocked = true;
  else delete perm.cantBeBlocked;
}

/**
 * CR 400.7: a resolved effect's fixed set never follows a card into a new incarnation, so a
 * permanent that has left is dropped from every fixed effect.
 */
function releaseFixedEffects(ctx: GameContext, cardId: CardId): void {
  ctx.state.effects = ctx.state.effects.filter((effect) => {
    if (!effect.targetCardIds.includes(cardId)) return true;
    effect.targetCardIds = effect.targetCardIds.filter((id) => id !== cardId);
    // A fixed set that has lost its last member affects nothing ever again.
    return effect.targetCardIds.length > 0;
  });
}

/**
 * Remove `obj` from whatever zone container currently holds it. A permanent leaving releases
 * its fixed effects at once, unless the caller still needs its last known characteristics
 * (`moveObject`, which releases them after leave processing).
 */
export function removeFromCurrentZone(
  ctx: GameContext,
  obj: EngineObject,
  keepEffectsForLastKnownInformation = false,
): void {
  const s = ctx.state;
  const pull = (arr: { id: ObjectId }[]): void => {
    const i = arr.findIndex((o) => o.id === obj.id);
    if (i >= 0) arr.splice(i, 1);
  };
  switch (obj.zone) {
    case 'battlefield':
      if (!keepEffectsForLastKnownInformation) releaseFixedEffects(ctx, obj.cardId);
      pull(s.battlefield);
      break;
    case 'exile':
      pull(s.exile);
      break;
    case 'stack':
      // A spell's card object is embedded in its stack entry; the stack entry itself is
      // removed by the resolution/counter code.
      break;
    case 'hand':
      pull(playerById(ctx, obj.ownerId).hand);
      break;
    case 'library':
      pull(playerById(ctx, obj.ownerId).library);
      break;
    case 'graveyard':
      pull(playerById(ctx, obj.ownerId).graveyard);
      break;
    case 'command':
      pull(playerById(ctx, obj.ownerId).commandZone);
      break;
  }
}

function mdfcLandFaceFor(ctx: GameContext, obj: EngineObject) {
  if (obj.face !== 'back') return undefined;
  return ctx.defs.get(obj.oracleId)?.alternativeCasts?.find((alt) => alt.kind === 'mdfc')?.landFace;
}

/** Clone `obj` as a brand-new object (new `ObjectId`) in `zone` (CR 400.7). */
function reincarnate(ctx: GameContext, obj: EngineObject, zone: Zone): EngineCardObject {
  const original = obj.zone === 'battlefield' ? (obj as EnginePermanent).copyOriginal : undefined;
  const frontDef = ctx.defs.get(original?.oracleId ?? obj.oracleId);
  const modalFace =
    obj.face === 'back'
      ? frontDef?.alternativeCasts?.find(
          (alt) => alt.kind === 'mdfc' && alt.spellFace !== undefined,
        )
      : undefined;
  const landFace = mdfcLandFaceFor(ctx, obj);
  const transformFace = frontDef?.backFace;
  const castFromStack = obj.zone === 'stack' && zone === 'battlefield';
  return {
    id: newObjectId(ctx),
    cardId: obj.cardId,
    oracleId: original?.oracleId ?? obj.oracleId,
    ownerId: obj.ownerId,
    name:
      (original !== undefined ? frontDef?.name : undefined) ??
      (zone === 'battlefield' && landFace !== undefined
        ? landFace.name
        : ((zone === 'battlefield' ? modalFace?.spellFace?.name : undefined) ??
          frontDef?.name ??
          obj.name)),
    typeLine:
      (original !== undefined ? frontDef?.typeLine : undefined) ??
      (zone === 'battlefield' && landFace !== undefined
        ? landFace.typeLine
        : ((zone === 'battlefield' ? modalFace?.spellFace?.typeLine : undefined) ??
          frontDef?.typeLine ??
          obj.typeLine)),
    oracleText:
      (original !== undefined
        ? (frontDef?.backFace?.frontOracleText ?? original.oracleText)
        : undefined) ??
      (zone === 'battlefield' && landFace !== undefined
        ? landFace.oracleText
        : ((zone === 'battlefield'
            ? modalFace?.spellFaceText?.oracleText
            : modalFace?.spellFaceText?.frontOracleText) ??
          landFace?.frontOracleText ??
          transformFace?.frontOracleText ??
          obj.oracleText)),
    manaCost:
      original !== undefined
        ? frontDef?.backFace !== undefined
          ? frontDef.backFace.frontManaCostText
          : original.manaCost
        : zone === 'battlefield' && landFace !== undefined
          ? landFace.manaCost
          : ((zone === 'battlefield'
              ? modalFace?.spellFaceText?.manaCost
              : modalFace?.spellFaceText?.frontManaCost) ??
            landFace?.frontManaCost ??
            transformFace?.frontManaCostText ??
            obj.manaCost),
    isToken: obj.isToken,
    ...(obj.isCardCopy === true ? { isCardCopy: true } : {}),
    isCommander: obj.isCommander,
    zone,
    ...(zone === 'battlefield' && obj.face !== undefined ? { face: obj.face } : {}),
    ...(zone === 'battlefield' && obj.unlockedDoors !== undefined
      ? { unlockedDoors: [...obj.unlockedDoors] }
      : {}),
    ...(zone === 'battlefield' && obj.escaped === true ? { escaped: true } : {}),
    ...(zone === 'battlefield' && obj.evoked === true ? { evoked: true } : {}),
    ...(zone === 'battlefield' && obj.impended === true ? { impended: true } : {}),
    // How a spell was cast — its X and any kicker-style payments — describes the permanent that
    // spell becomes (CR 107.3m, 702.33d), and nothing after: a kicked creature that dies and is
    // reanimated was not kicked, and an X creature put onto the battlefield later has X = 0.
    ...(castFromStack && (obj as EngineCardObject).announcedX !== undefined
      ? { announcedX: (obj as EngineCardObject).announcedX }
      : {}),
    ...(castFromStack && (obj as EngineCardObject).convokedByIds !== undefined
      ? { convokedByIds: (obj as EngineCardObject).convokedByIds }
      : {}),
    ...(castFromStack && (obj as EngineCardObject).optionalCostCounts !== undefined
      ? { optionalCostCounts: { ...(obj as EngineCardObject).optionalCostCounts } }
      : {}),
    ...(castFromStack && (obj as EngineCardObject).castByPlayerId !== undefined
      ? {
          castByPlayerId: (obj as EngineCardObject).castByPlayerId,
          castFromZone: (obj as EngineCardObject).castFromZone,
          manaSpentToCast: (obj as EngineCardObject).manaSpentToCast ?? 0,
        }
      : {}),
  };
}
/**
 * Apply a control-changing effect without replacing the permanent's initial controller
 * (`defaultControllerId`). EVERY effect is recorded — including one naming the controller the
 * permanent already answers to — so an effect expiring later can still fall back to the
 * record underneath it (`refreshControlEffects`). Each record carries a fresh *effect*
 * timestamp; the permanent's own layer timestamp is left untouched (CR 613.7).
 *
 * Only an ACTUAL controller transition is an event: it sets summoning sickness (CR 302.6) and
 * removes the permanent from combat (CR 506.4).
 */
export function changeController(
  ctx: GameContext,
  perm: EnginePermanent,
  controllerId: PlayerId,
  duration: ControlChangeDuration = { kind: 'permanent' },
): void {
  // CR 800.4b: an object cannot change control to a player who left the game.
  if (ctx.state.players.some((player) => player.id === controllerId && player.hasLost)) return;
  if (duration.kind === 'whileSourceOnBattlefield') {
    const { sourceObjectId } = duration;
    if (!ctx.state.battlefield.some((source) => source.id === sourceObjectId)) return;
  }
  // A newer permanent record for the same player outlives an older one exactly as long (both end
  // only when that player leaves), so the older can never decide control: drop it to keep a
  // repeating rotation (upkeep control swaps) from growing the stack without bound.
  const kept =
    duration.kind === 'permanent'
      ? (perm.controlChanges ?? []).filter(
          (entry) => !(entry.duration.kind === 'permanent' && entry.controllerId === controllerId),
        )
      : (perm.controlChanges ?? []);
  perm.controlChanges = [...kept, { controllerId, timestamp: ctx.state.nextTimestamp++, duration }];
  applyControllerTransition(ctx, perm, controllerId);
}

/**
 * Keep the defending player of the attack combat assignment is about to end (CR 508.5). Called
 * immediately before every path clears `attacking` — removal from combat, a controller change,
 * combat cleanup, phasing, a player leaving — so an intervening-if over the exact original
 * attacker (Kazuul's "if you're the defending player") still answers with the LAST defending
 * player instead of losing the event. A still-current `attacking` wins at the read site; a new
 * attack simply overwrites this through the same retain-then-clear order.
 */
export function retainAttackDefender(perm: EnginePermanent): void {
  if (perm.attacking !== null) perm.lastAttackingDefendingPlayerId = perm.attacking;
}

function upkeepsBegunBy(ctx: GameContext, playerId: PlayerId): number {
  return ctx.state.players.find((player) => player.id === playerId)?.upkeepsBegun ?? 0;
}

/** Both a new effect and an expired effect can cause a controller transition (CR 302.6, 506.4). */
function applyControllerTransition(
  ctx: GameContext,
  perm: EnginePermanent,
  controllerId: PlayerId,
): void {
  // A duration can end after the initial controller departed. The object keeps its current
  // controller in that case (CR 800.4b); this is not a new control-changing effect.
  if (ctx.state.players.some((player) => player.id === controllerId && player.hasLost)) return;
  const transition = perm.controllerId !== controllerId;
  perm.controllerId = controllerId;
  if (!transition) return;
  perm.summoningSick = true;
  perm.controlledFromUpkeep = upkeepsBegunBy(ctx, controllerId);
  // Another player gaining control ends the Ring-bearer designation (CR 701.54a).
  delete perm.ringBearer;
  retainAttackDefender(perm);
  perm.attacking = null;
  perm.attackingPlaneswalker = null;
  perm.attackedPlaneswalkerRemoved = false;
  stopBlocking(perm);
  perm.statuses = perm.statuses.filter((status) => status !== 'attacking' && status !== 'blocking');
  // A planeswalker that changes controller is removed from combat (CR 506.4): creatures attacking
  // it stay attacking but attack nothing. Marked here, not lazily, so regaining it can't undo that.
  for (const attacker of ctx.state.battlefield) {
    if (attacker.attackingPlaneswalker === perm.id && attacker.attacking !== controllerId) {
      attacker.attackedPlaneswalkerRemoved = true;
    }
  }
  // "For as long as you control ~" (Dragonlord Silumgar) ends with that control (CR 611.2b).
  expireSourceControlEffects(ctx, perm.id);
}

/** Current controller, with a record/entry fallback for card-shaped control-history queries. */
export function controlledBy(perm: {
  controllerId?: PlayerId;
  controlChanges?: ControlChange[];
  defaultControllerId?: PlayerId;
  ownerId: PlayerId;
}): PlayerId {
  return (
    perm.controllerId ??
    perm.controlChanges?.at(-1)?.controllerId ??
    perm.defaultControllerId ??
    perm.ownerId
  );
}

/**
 * Expire control-change records whose duration has ended and recompute the controller: the
 * latest surviving record, else the controller it entered under, else its owner (CR 613.7
 * ordering — records are resolution-ordered, the newest one wins while it survives).
 *
 * Losing three kinds of duration run through here:
 *   - recipient departed the game (CR 800.4e), even buried underneath newer records;
 *   - a `whileSourceOnBattlefield` record whose source no longer has that exact object id on
 *     the battlefield: the source left, or phased out (CR 702.26f), or blinked into a NEW
 *     incarnation that no record tracks (CR 400.7);
 *   - an `untilEndOfTurn` record, at the cleanup step (CR 514.2) — phased-out permanents
 *     included, they still expire on schedule.
 *
 * Reversion records no new effect or timestamp. An actual controller transition still updates
 * summoning sickness and combat, exactly as when a new effect changes the controller.
 */
export function refreshControlEffects(
  ctx: GameContext,
  perm: EnginePermanent,
  opts?: { expireEndOfTurn?: boolean },
): void {
  if (perm.controlChanges === undefined) return;
  const surviving = perm.controlChanges.filter((entry) => {
    if (ctx.state.players.some((p) => p.id === entry.controllerId && p.hasLost)) return false;
    switch (entry.duration.kind) {
      case 'permanent':
        return true;
      case 'whileSourceOnBattlefield': {
        const { sourceObjectId, sourceControllerId } = entry.duration;
        return ctx.state.battlefield.some(
          (p) =>
            p.id === sourceObjectId &&
            (sourceControllerId === undefined || p.controllerId === sourceControllerId),
        );
      }
      case 'whileAttachedSource': {
        const { sourceObjectId } = entry.duration;
        if (ctx.state.battlefield.some((p) => p.id === sourceObjectId && p.attachedTo === perm.id))
          return true;
        // An Aura phases out with its host (CR 702.26d, indirectly) and stays attached, so the
        // stolen host keeps its controller while both are phased out and phases in under it.
        const phased = ctx.state.phasedOut ?? [];
        return (
          phased.some((r) => r.permanent.id === perm.id) &&
          phased.some(
            (r) => r.permanent.id === sourceObjectId && r.permanent.attachedTo === perm.id,
          )
        );
      }
      case 'untilEndOfTurn':
        return !(opts?.expireEndOfTurn ?? false);
      case 'untilEndOfNextTurn':
        return !(
          opts?.expireEndOfTurn === true &&
          entry.duration.playerId === ctx.state.currentTurnPlayer &&
          entry.duration.setTurn < ctx.state.turnNumber
        );
      case 'whileCounter':
        return counterCount(perm.counters, entry.duration.counter) > 0;
    }
  });
  if (surviving.length === 0) delete perm.controlChanges;
  else perm.controlChanges = surviving;
  const nextController = surviving.at(-1)?.controllerId ?? perm.defaultControllerId ?? perm.ownerId;
  applyControllerTransition(ctx, perm, nextController);
}

/** The phased-out permanents that are `due` phase in: the same objects, where they were. */
export function phaseIn(
  ctx: GameContext,
  playerId: PlayerId,
  isDue: (record: NonNullable<GameContext['state']['phasedOut']>[number]) => boolean,
): void {
  const due = (ctx.state.phasedOut ?? []).filter(isDue);
  if (due.length === 0) return;
  ctx.state.phasedOut = (ctx.state.phasedOut ?? []).filter((record) => !due.includes(record));
  // "Tap that creature as it phases in this way" (Oubliette): it was never untapped.
  for (const { permanent, untilSourceLeaves } of due)
    if (untilSourceLeaves?.tap === true) permanent.tapped = true;
  // zone-mutation: phasing in is not a zone change (CR 702.26d): the permanents return as the same objects
  ctx.state.battlefield.push(...due.map((record) => record.permanent));
  // Its prepare-spell copy ceased while it was phased out; phasing in prepared makes a fresh one
  // (CR 722.3c).
  for (const { permanent } of due)
    if (permanent.prepared === true) createPreparedCopy(ctx, permanent);
  // A phased-in Aura's control effect applies at once (CR 502.1 before 502.3): the untap that
  // follows reads the host under its new controller (Control Magic phased out alone).
  applyAttachedControl(ctx);
  emit(ctx, 'phaseIn', {
    player: playerId,
    objects: due.map((record) => ({
      id: record.permanent.id,
      name: record.permanent.faceDown ? 'Face-down permanent' : record.permanent.name,
    })),
  });
}

/**
 * Expire (via `refreshControlEffects`) every control-change record that tracks `sourceObjectId`
 * — the source just left the battlefield, so "for as long as …" ends for every other permanent
 * it held (CR 611.2b). The source's own copies die with it when it reincarnates.
 */
export function expireSourceControlEffects(ctx: GameContext, sourceObjectId: ObjectId): void {
  for (const perm of [
    ...ctx.state.battlefield,
    ...(ctx.state.phasedOut ?? []).map((record) => record.permanent),
  ]) {
    if (perm.heldTappedBy?.some((hold) => hold.sourceObjectId === sourceObjectId) === true) {
      const lasting = perm.heldTappedBy.filter((hold) =>
        ctx.state.battlefield.some(
          (p) => p.id === hold.sourceObjectId && p.controllerId === hold.controllerId,
        ),
      );
      if (lasting.length === 0) delete perm.heldTappedBy;
      else perm.heldTappedBy = lasting;
    }
    if (
      !perm.controlChanges?.some(
        (entry) =>
          (entry.duration.kind === 'whileSourceOnBattlefield' ||
            entry.duration.kind === 'whileAttachedSource') &&
          entry.duration.sourceObjectId === sourceObjectId,
      )
    )
      continue;
    refreshControlEffects(ctx, perm);
  }
}

/** The name and mana cost a Room permanent has with its current doors unlocked (CR 709.5). */
function roomFaceText(def: CardDefinition): Pick<EnginePermanent, 'name' | 'manaCost'> {
  return { name: def.name, manaCost: manaCostTextOf(def.manaCost) as EnginePermanent['manaCost'] };
}

/**
 * Give a Room permanent an unlocked designation (CR 709.5c, 709.5e–f): its name, mana cost and
 * abilities now include that door's. False when the door is already unlocked.
 */
export function unlockRoomDoor(ctx: GameContext, perm: EnginePermanent, door: RoomDoor): boolean {
  const printed = getDefByOracleId(ctx, perm.oracleId, perm.name);
  if (printed.roomDoors === undefined || perm.unlockedDoors?.includes(door) === true) return false;
  perm.unlockedDoors = (['left', 'right'] as const).filter(
    (entry) => entry === door || perm.unlockedDoors?.includes(entry) === true,
  );
  if (!perm.faceDown)
    Object.assign(perm, roomFaceText(roomDefinition(printed, perm.unlockedDoors)));
  return true;
}

/** Take a door's unlocked designation away (CR 709.5h). False when it was locked already. */
export function lockRoomDoor(ctx: GameContext, perm: EnginePermanent, door: RoomDoor): boolean {
  if (perm.unlockedDoors?.includes(door) !== true) return false;
  perm.unlockedDoors = perm.unlockedDoors.filter((entry) => entry !== door);
  const printed = getDefByOracleId(ctx, perm.oracleId, perm.name);
  if (!perm.faceDown)
    Object.assign(perm, roomFaceText(roomDefinition(printed, perm.unlockedDoors)));
  return true;
}

/** How `makePermanent` orders its entering-counter replacements (CR 616.1). */
export interface EnteringCounterChoice {
  totals?: Record<string, number>;
  collect?: { counter: string; amount: number; replacements: CounterReplacement[] }[];
  /** Filled with the counters of its own and of the moving effect, before anything else applies. */
  own?: Record<string, number>;
  /** `MoveDestination.becomes`: entering replacements read what it will be (CR 614.12). */
  becomes?: readonly CharacteristicChange[];
}

/**
 * Add the counters that permanents already on the battlefield give an entering one ("each other
 * creature you control enters with an additional +1/+1 counter on it").
 */
function addCountersFromOthers(
  ctx: GameContext,
  counters: Record<string, number>,
  enteringCardId: CardId,
  matches: (selector: Selector, source: SelectorSource) => boolean,
  valueScope: Parameters<typeof evaluateValueIn>[2],
): void {
  for (const source of ctx.state.battlefield) {
    if (
      source.faceDown ||
      source.cardId === enteringCardId ||
      ctx.enteringTogether?.has(source.cardId) === true
    )
      continue;
    const sourceDef = selectedPermanentDefinition(
      getDefByOracleId(ctx, source.oracleId, source.name),
      source.face,
      source.unlockedDoors,
    );
    for (const replacement of sourceDef.additionalCountersOnEntry ?? []) {
      if (
        !matches(replacement.affects, {
          cardId: source.cardId,
          controllerId: source.controllerId,
          // "Each creature of the chosen type enters with an additional +1/+1 counter": the
          // source is already on the battlefield, so its as-enters choice exists.
          ...(source.chosenOption !== undefined ? { chosenOption: source.chosenOption } : {}),
        })
      )
        continue;
      const amount = evaluateValueIn(ctx, replacement.count, {
        ...valueScope,
        controllerId: source.controllerId,
        sourceCardId: source.cardId,
      });
      setCounterCount(
        counters,
        replacement.counter,
        counterCount(counters, replacement.counter) + amount,
      );
    }
  }
  // "This turn, each creature you control enters with an additional +1/+1 counter" (Zameck
  // Guildmage).
  for (const { static: rule, sourceCardId, controllerId } of gatherRuleStatics(ctx)) {
    if (rule.kind !== 'additionalCountersOnEntry') continue;
    // One granted to a permanent entering at the same time isn't there yet (CR 614.12).
    if (sourceCardId === enteringCardId || ctx.enteringTogether?.has(sourceCardId) === true)
      continue;
    if (!matches(rule.affects, { cardId: sourceCardId, controllerId })) continue;
    const amount = evaluateValueIn(ctx, rule.count, { ...valueScope, controllerId, sourceCardId });
    setCounterCount(counters, rule.counter, counterCount(counters, rule.counter) + amount);
  }
}

/**
 * What each permanent on the battlefield makes an entering one enter as (`othersEnterAs`), one at
 * a time: the caller applies a result before asking for the next, because being a creature now may
 * bring in another ("each other creature you control enters … as a Mutant", CR 616.1f).
 */
function* othersMakeItEnterAs(
  ctx: GameContext,
  enteringCardId: CardId,
  matches: (selector: Selector, source: SelectorSource) => boolean,
): Generator<CharacteristicChange[]> {
  const waiting = ctx.state.battlefield.flatMap((source) => {
    if (
      source.faceDown ||
      source.cardId === enteringCardId ||
      ctx.enteringTogether?.has(source.cardId) === true
    )
      return [];
    const def = selectedPermanentDefinition(
      getDefByOracleId(ctx, source.oracleId, source.name),
      source.face,
      source.unlockedDoors,
    );
    if (
      def.othersEnterAs === undefined ||
      computeCharacteristics(ctx, source).loseAbilities === true
    )
      return [];
    return def.othersEnterAs.map((replacement) => ({ source, replacement }));
  });
  for (;;) {
    const next = waiting.findIndex(({ source, replacement }) =>
      matches(replacement.affects, { cardId: source.cardId, controllerId: source.controllerId }),
    );
    if (next < 0) return;
    yield waiting.splice(next, 1)[0]!.replacement.becomes;
  }
}

/** Apply `othersEnterAs` to a permanent just put onto the battlefield, before it's seen to enter. */
export function enterAsOthersMakeIt(ctx: GameContext, perm: EnginePermanent): void {
  for (const changes of othersMakeItEnterAs(ctx, perm.cardId, (selector, source) =>
    matchesSelector(ctx, perm, selector, source),
  ))
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: perm.cardId,
      description: `${perm.name} has changed characteristics`,
      targetCardIds: [perm.cardId],
      targetObjectIds: [perm.id],
      kind: 'changeCharacteristics',
      changes,
      duration: 'permanent',
      timestamp: ctx.state.nextTimestamp++,
    });
}

/** Whether two or more printed counter replacements are on the battlefield. */
function counterOrderMayMatter(ctx: GameContext): boolean {
  let printed = 0;
  for (const perm of ctx.state.battlefield)
    for (const rule of ctx.defs.get(perm.oracleId)?.ruleStatics ?? [])
      if (rule.kind === 'counterPlacementReplacement') printed++;
  return printed >= 2;
}

/**
 * The entering-counter totals `controllerId` chooses for `obj` as it would enter (CR 614.12,
 * 616.1): a probe build lists each counter kind whose replacements' order changes the total,
 * and the controller orders each. Undefined when nothing is left to choose.
 */
export function* chooseEnteringCounterTotals(
  ctx: GameContext,
  obj: EngineObject,
  controllerId: PlayerId,
  faceDown = false,
  entryCounters: Record<string, number> = {},
  becomes?: readonly CharacteristicChange[],
): GameGen<Record<string, number> | undefined> {
  // Only two or more counter replacements can disagree on order: skip the probe build unless the
  // battlefield prints that many (a cheap scan of definitions, no layer pass).
  if (!counterOrderMayMatter(ctx)) return undefined;
  const collect: NonNullable<EnteringCounterChoice['collect']> = [];
  const { nextObjectNum, nextTimestamp } = ctx.state;
  makePermanent(ctx, obj, controllerId, undefined, faceDown, entryCounters, {
    collect,
    ...(becomes === undefined ? {} : { becomes }),
  });
  ctx.state.nextObjectNum = nextObjectNum;
  ctx.state.nextTimestamp = nextTimestamp;
  const totals: Record<string, number> = {};
  for (const { counter, amount, replacements } of collect) {
    if (replacements.length < 2) continue;
    totals[counter] = yield* chooseCounterReplacementOrder(
      ctx,
      controllerId,
      obj.name,
      counter,
      amount,
      replacements,
    );
  }
  return Object.keys(totals).length === 0 ? undefined : totals;
}

/** How the spell that becomes an entering permanent was cast; nothing of it when it wasn't cast. */
function enteringCastState(obj: EngineObject): SourceCastState {
  const card = obj as EngineCardObject;
  return {
    wasKicked: (card.optionalCostCounts?.kicker ?? 0) > 0,
    announcedX: card.announcedX ?? 0,
    escaped: obj.escaped === true,
    ...(obj.evoked === true ? { evoked: true } : {}),
    ...(obj.impended === true ? { impended: true as const } : {}),
    convoked: card.creaturesConvokedToCast ?? 0,
    ...(card.convokedByIds === undefined || card.convokedByIds.length === 0
      ? {}
      : { convokedByIds: [...card.convokedByIds] }),
  };
}

/** What a face-down permanent is called while face down (CR 708.2a). */
export const FACE_DOWN_PERMANENT_NAME = 'Face-down permanent';

function union<T>(some: readonly T[], more: readonly T[] | undefined): T[] {
  return [...new Set([...some, ...(more ?? [])])];
}

/** Build the battlefield form of an object (used by moveObject and by casting). */
export function makePermanent(
  ctx: GameContext,
  obj: EngineObject,
  controllerId: PlayerId,
  /**
   * Tapped-ness already decided by an as-enters replacement (`entersTappedUnless`). Resolved by
   * the caller because that condition can be a *choice* ("you may pay 2 life"), and this
   * function is not a generator so it cannot ask.
   */
  entersTappedOverride?: boolean,
  faceDown = false,
  /** Counters a moving effect puts on it as it enters (`MoveDestination.withCounters`). */
  entryCounters: Record<string, number> = {},
  /**
   * The CR 616.1 order of its entering-counter replacements, which this function cannot ask
   * for: `totals` are the counts its controller chose (`chooseEnteringCounterTotals`), and
   * `collect` gathers the placements that offer a choice. Unset: the default order.
   */
  counterChoice?: EnteringCounterChoice,
): EnginePermanent {
  const printed = selectedPermanentDefinition(
    getDefByOracleId(ctx, obj.oracleId, obj.name),
    obj.face,
    obj.unlockedDoors,
  );
  const transformed = obj.entersTransformed === true && printed.backFace !== undefined;
  const def = transformed ? enteringBackFace(printed) : printed;
  const landFace = mdfcLandFaceFor(ctx, obj);
  // Planeswalkers/battles enter with their printed loyalty/defense (CR 306.5b, 310.6).
  const counters: Record<string, number> = {};
  if (
    !faceDown &&
    landFace === undefined &&
    def.types.includes('Planeswalker') &&
    def.loyalty !== null
  )
    counters['loyalty'] = def.loyalty;
  if (!faceDown && landFace === undefined && def.types.includes('Battle') && def.defense !== null)
    counters['defense'] = def.defense;
  // A Saga enters with a lore counter (CR 714.3a), which triggers its chapter I (CR 714.2b).
  if (!faceDown && landFace === undefined && def.subtypes.includes('Saga')) counters['lore'] = 1;
  // "~ enters with N +1/+1 counters on it" is a replacement effect (CR 614.1c): the counters
  // are already there as it enters, so it is never momentarily 0-toughness.
  const valueScope = {
    controllerId,
    sourceCardId: obj.cardId,
    ...(ctx.enteringTogether === undefined ? {} : { notYetEntered: ctx.enteringTogether }),
    ...((obj as EngineCardObject).announcedX !== undefined
      ? { x: (obj as EngineCardObject).announcedX }
      : {}),
    // Mana from a Treasure spent to cast it: none when it was not cast, or cast without any.
    treasureManaSpent: (obj as EngineCardObject).treasureManaSpentToCast ?? 0,
    artifactManaSpent: (obj as EngineCardObject).artifactManaSpentToCast ?? 0,
    colorsOfManaSpent: (obj as EngineCardObject).colorsOfManaSpentToCast ?? 0,
    blackManaSpent: (obj as EngineCardObject).blackManaSpentToCast ?? 0,
    redManaSpent: (obj as EngineCardObject).redManaSpentToCast ?? 0,
    desertManaSpent: (obj as EngineCardObject).desertManaSpentToCast ?? 0,
    // How the spell that becomes it was cast (impending's time counters, CR 702.176a): the spell
    // has left the stack, and the permanent isn't on the battlefield yet.
    sourceCastState: enteringCastState(obj),
    // "enters with a charge counter on it for each time it was kicked" (Everflowing Chalice):
    // the spell has left the stack, so its paid optional costs ride on the entering card.
    ...((obj as EngineCardObject).optionalCostCounts !== undefined
      ? { resolvingOptionalCostCounts: { ...(obj as EngineCardObject).optionalCostCounts } }
      : {}),
  };
  for (const [counter, value] of Object.entries(
    !faceDown && landFace === undefined ? (def.entersWithCounters ?? {}) : {},
  )) {
    const amount = typeof value === 'number' ? value : evaluateValueIn(ctx, value, valueScope);
    setCounterCount(counters, counter, counterCount(counters, counter) + amount);
  }
  for (const [counter, amount] of Object.entries(entryCounters))
    setCounterCount(counters, counter, counterCount(counters, counter) + amount);
  if (counterChoice !== undefined) counterChoice.own = { ...counters };
  // Static entry replacements are generated by permanents already on the battlefield. Evaluate
  // the incoming card by its printed characteristics, as CR 614.1c does before it exists.
  const incoming = cardZoneCandidate(ctx, obj as EngineCardObject, controllerId, def);
  if (landFace !== undefined)
    Object.assign(incoming, {
      types: landFace.types,
      supertypes: landFace.supertypes,
      subtypes: landFace.subtypes,
      colors: landFace.colors,
      power: 0,
      powerUnknown: true,
      keywords: [],
      manaValue: 0,
    });
  if (faceDown)
    Object.assign(incoming, {
      types: ['Creature'],
      supertypes: [],
      subtypes: [],
      colors: [],
      keywords: [],
      power: 2,
      toughness: 2,
      manaValue: 0,
    });
  const enterAs = (changes: readonly CharacteristicChange[]): void => {
    for (const { op } of changes) {
      if (op.layer === 4 && 'addTypes' in op) incoming.types = union(incoming.types, op.addTypes);
      if (op.layer === 4 && 'addSubtypes' in op)
        incoming.subtypes = union(incoming.subtypes, op.addSubtypes);
      if (op.layer === 5)
        incoming.colors = op.add === true ? union(incoming.colors, op.setColors) : op.setColors;
    }
  };
  enterAs(counterChoice?.becomes ?? []);
  for (const changes of othersMakeItEnterAs(ctx, obj.cardId, (selector, source) =>
    selectMatches(incoming, selector, source),
  ))
    enterAs(changes);
  addCountersFromOthers(
    ctx,
    counters,
    obj.cardId,
    (selector, source) => selectMatches(incoming, selector, source),
    valueScope,
  );
  for (const [counter, amount] of Object.entries(counters)) {
    if (amount <= 0) continue;
    const replacements = counterReplacementsForCandidate(ctx, incoming, counter);
    if (replacements.length === 0) continue;
    counterChoice?.collect?.push({ counter, amount, replacements });
    setCounterCount(
      counters,
      counter,
      counterChoice?.totals?.[counter] ??
        applyCounterReplacementOrder(amount, defaultCounterReplacementOrder(counter, replacements)),
    );
  }
  const externallyTapped = gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'otherPermanentsEnterTapped' &&
      ctx.enteringTogether?.has(entry.sourceCardId) !== true &&
      selectMatches(incoming, entry.static.filter, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      }),
  );
  const entered: EnginePermanent = {
    ...reincarnate(ctx, obj, 'battlefield'),
    // A face-down permanent has no name (CR 708.2a): every event, prompt and view that names it
    // reads this, so its identity reaches no other player. The definition keeps the real one.
    ...(faceDown ? { name: FACE_DOWN_PERMANENT_NAME } : {}),
    // A Room is named and costed by its unlocked doors alone (CR 709.5).
    ...(!faceDown && def.roomDoors !== undefined ? roomFaceText(def) : {}),
    zone: 'battlefield',
    controllerId,
    defaultControllerId: controllerId,
    transformed,
    tapped:
      externallyTapped ||
      (entersTappedOverride ?? (faceDown ? false : (landFace?.entersTapped ?? def.entersTapped))),
    faceDown,
    power: landFace === undefined ? def.power : null,
    toughness: landFace === undefined ? def.toughness : null,
    damageMarked: 0,
    counters,
    statuses: [],
    summoningSick: true,
    attachedTo: null,
    attacking: null,
    attackingPlaneswalker: null,
    attackedPlaneswalkerRemoved: false,
    blocking: null,
    blockedByOrdered: [],
    damagedByDeathtouch: false,
    regenerationShields: 0,
    dealtFirstStrikeDamage: false,
    ...(!faceDown && def.cantBlock === true ? { cantBlock: true } : {}),
    ...(!faceDown && def.cantBeBlocked === true ? { cantBeBlocked: true } : {}),
    timestamp: ctx.state.nextTimestamp++,
    activationsThisTurn: [],
    enteredTurnNumber: ctx.state.turnNumber,
    controlledFromUpkeep: upkeepsBegunBy(ctx, controllerId),
    // A token stub or permanent-spell copy is built in the battlefield zone: it entered from
    // nowhere, so no origin-zone trigger condition can match it.
    ...(obj.zone === 'battlefield' ? {} : { enteredFromZone: obj.zone }),
    ...((obj as EngineCardObject).optionalCostCounts?.kicker
      ? { wasKicked: true, kicked: true }
      : {}),
  };
  if (transformed) showFace(entered, printed);
  // Entering with a counter is having it put on (CR 122.6).
  if (Object.values(counters).some((count) => count > 0)) noteCounterPut(ctx, entered.id);
  return entered;
}

/** "If a counter was put on ~ this turn" (Wakka, Devoted Guardian). */
export function noteCounterPut(ctx: GameContext, id: ObjectId): void {
  ((ctx.state.turnHistory ??= {}).countersPutOn ??= {})[id] = true;
}

/** Every attacker a creature is blocking: one, or more when it can block additional creatures. */
export function blockedAttackers(perm: EnginePermanent): readonly ObjectId[] {
  return perm.blocking === null ? [] : [perm.blocking, ...(perm.alsoBlocking ?? [])];
}

/** The creature blocks nothing any more. */
export function stopBlocking(perm: EnginePermanent): void {
  perm.blocking = null;
  delete perm.alsoBlocking;
}

/** One attacker left combat: the creature goes on blocking any others it blocks. */
export function stopBlockingAttacker(perm: EnginePermanent, attackerId: ObjectId): void {
  const blocked = blockedAttackers(perm);
  if (!blocked.includes(attackerId)) return;
  const [first, ...rest] = blocked.filter((id) => id !== attackerId);
  perm.blocking = first ?? null;
  if (rest.length > 0) perm.alsoBlocking = rest;
  else delete perm.alsoBlocking;
}

/**
 * Remove a permanent from combat (CR 506.4): it stops being an attacking, blocking, blocked or
 * unblocked creature. An attacker it was blocking REMAINS blocked (CR 509.1h), so its id stays in
 * that attacker's `blockedByOrdered`; it just no longer counts as a live blocker.
 */
export function removeFromCombat(ctx: GameContext, perm: EnginePermanent): void {
  retainAttackDefender(perm);
  perm.attacking = null;
  perm.attackingPlaneswalker = null;
  perm.attackedPlaneswalkerRemoved = false;
  stopBlocking(perm);
  perm.blockedByOrdered = [];
  perm.statuses = perm.statuses.filter((st) => st !== 'attacking' && st !== 'blocking');
  for (const other of ctx.state.battlefield) {
    stopBlockingAttacker(other, perm.id);
  }
}

/**
 * Apply a one-shot regeneration replacement (CR 701.19a). Returns true when destruction was
 * replaced. A "can't be regenerated" destruction bypasses the shield without consuming it.
 */
export function consumeRegenerationShield(
  ctx: GameContext,
  perm: EnginePermanent,
  cantRegenerate = false,
): boolean {
  if (cantRegenerate || perm.regenerationShields <= 0) return false;
  perm.regenerationShields--;
  perm.damageMarked = 0;
  perm.damagedByDeathtouch = false;
  // Regeneration taps it (CR 701.15a): an untapped permanent becomes tapped, and "whenever … becomes
  // tapped" sees it like any other tap.
  const becomesTapped = !perm.tapped;
  perm.tapped = true;
  if (becomesTapped) queueTriggersForObject(ctx, 'becomesTapped', perm);
  // Removed from combat (CR 701.19c).
  removeFromCombat(ctx, perm);
  emit(
    ctx,
    'regenerated',
    { permanent: perm.name, remainingShields: perm.regenerationShields },
    perm.controllerId,
  );
  return true;
}

/**
 * Remove one shield counter for its prevention or replacement effect (CR 122.1c). Returns false
 * when the permanent has none.
 */
export function removeShieldCounter(
  ctx: GameContext,
  perm: EnginePermanent,
  replaced: 'damage' | 'destroy',
): boolean {
  const present = counterCount(perm.counters, 'shield');
  if (present <= 0) return false;
  if (present === 1) delete perm.counters['shield'];
  else setCounterCount(perm.counters, 'shield', present - 1);
  expireCounterBoundAttackRestrictions(perm);
  emit(ctx, 'removeCounter', { target: perm.name, counter: 'shield', count: 1 });
  emit(ctx, 'shieldCounterReplaced', { permanent: perm.name, replaced }, perm.controllerId);
  return true;
}

/** Exert a permanent (CR 701.43a): it won't untap during `playerId`'s next untap step. */
export function exertPermanent(ctx: GameContext, perm: EnginePermanent, playerId: PlayerId): void {
  if (perm.exertedBy?.includes(playerId) !== true)
    perm.exertedBy = [...(perm.exertedBy ?? []), playerId];
  perm.exertedThisTurn = true;
  emit(ctx, 'exerted', { name: perm.name, cardId: perm.cardId }, playerId);
}

/**
 * Untap a permanent, honoring stun counters (CR 122.1d): "If a permanent with a stun counter on it
 * would become untapped, instead remove a stun counter from it." An untapped permanent can't become
 * untapped, so its stun counters stay. Returns true when the permanent actually untapped.
 * `together` collects it for one simultaneous event its caller queues (`queueBecameUntapped`).
 */
export function untapPermanent(
  ctx: GameContext,
  perm: EnginePermanent,
  together?: EnginePermanent[],
): boolean {
  if (!perm.tapped) return false;
  const stun = counterCount(perm.counters, 'stun');
  if (stun > 0) {
    if (stun === 1) delete perm.counters['stun'];
    else setCounterCount(perm.counters, 'stun', stun - 1);
    expireCounterBoundAttackRestrictions(perm);
    emit(ctx, 'removeCounter', { target: perm.name, counter: 'stun', count: 1 });
    return false;
  }
  perm.tapped = false;
  if (together === undefined) queueBecameUntapped(ctx, [perm]);
  else together.push(perm);
  return true;
}

/** Whether a definition prints or grants a "becomes untapped" trigger, read once per definition. */
const WATCHES_UNTAP = new WeakMap<CardDefinition, boolean>();

/**
 * Queue "becomes untapped" triggers (CR 603.2) for permanents that untapped at once. Everything
 * untaps each turn, so the board scan runs only when something on the battlefield watches for it.
 */
export function queueBecameUntapped(ctx: GameContext, untapped: EnginePermanent[]): void {
  if (untapped.length === 0) return;
  const watched = ctx.state.battlefield.some((perm) => {
    const def = ctx.defs.get(perm.oracleId);
    if (def === undefined) return false;
    let watches = WATCHES_UNTAP.get(def);
    if (watches === undefined) {
      watches = JSON.stringify(def).includes('"becomesUntapped"');
      WATCHES_UNTAP.set(def, watches);
    }
    return watches;
  });
  if (!watched) return;
  queueTriggersForEvent(
    ctx,
    'becomesUntapped',
    untapped.map((permanent) => ({ permanent })),
  );
}

/**
 * The Auras with umbra armor attached to `perm` (CR 702.89a): each one's "if enchanted permanent
 * would be destroyed, instead remove all damage marked on it and destroy this Aura".
 */
export function umbraArmorAurasOf(ctx: GameContext, perm: EnginePermanent): EnginePermanent[] {
  return ctx.state.battlefield.filter((aura) => {
    if (aura.attachedTo !== perm.id || aura.id === perm.id) return false;
    return computeCharacteristics(ctx, aura).keywords.includes('umbra armor');
  });
}

/**
 * Apply one umbra armor replacement (CR 702.89a): remove all damage marked on the enchanted
 * permanent and destroy the Aura instead. The Aura's own destruction is an ordinary one, so it can
 * be replaced in turn (it may be indestructible or regenerate); the permanent is saved either way.
 */
function* applyUmbraArmor(
  ctx: GameContext,
  perm: EnginePermanent,
  aura: EnginePermanent,
): GameGen<true> {
  perm.damageMarked = 0;
  perm.damagedByDeathtouch = false;
  emit(ctx, 'umbraArmorReplaced', { permanent: perm.name, aura: aura.name }, perm.controllerId);
  if (computeCharacteristics(ctx, aura).keywords.includes('indestructible')) {
    emit(ctx, 'destroyPrevented', { target: aura.name, source: aura.name });
    return true;
  }
  if (yield* replaceDestruction(ctx, aura)) return true;
  emit(ctx, 'destroy', { target: aura.name, source: aura.name });
  yield* moveObject(ctx, aura, { zone: 'graveyard' });
  return true;
}

/**
 * Replace a destruction of `perm` (CR 614.8): a regeneration shield, a shield counter, or an Aura
 * with umbra armor attached to it (CR 702.89a). A shield counter replaces only a destruction by an
 * effect, not a state-based action's (CR 122.1c), so `cause` is `'sba'` for lethal damage.
 * When several apply, the permanent's controller chooses which one replaces it (CR 616.1); only
 * that one is used. Returns true when the destruction was replaced. "Can't be regenerated" leaves
 * the shield counter and umbra armor, which are not regeneration.
 */
export function* replaceDestruction(
  ctx: GameContext,
  perm: EnginePermanent,
  cantRegenerate = false,
  cause: 'effect' | 'sba' = 'effect',
): GameGen<boolean> {
  type Replacement =
    { kind: 'regenerate' } | { kind: 'shield' } | { kind: 'umbra'; aura: EnginePermanent };
  const replacements: Replacement[] = [
    ...(!cantRegenerate && perm.regenerationShields > 0 ? [{ kind: 'regenerate' as const }] : []),
    ...(cause === 'effect' && counterCount(perm.counters, 'shield') > 0
      ? [{ kind: 'shield' as const }]
      : []),
    ...umbraArmorAurasOf(ctx, perm).map((aura) => ({ kind: 'umbra' as const, aura })),
  ];
  if (replacements.length === 0) return false;
  let choice = replacements[0]!;
  if (replacements.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: perm.controllerId,
      prompt: `${perm.name} would be destroyed: choose which effect replaces it`,
      options: replacements.map((replacement) =>
        plainOption({
          type: 'destroyReplacement',
          description:
            replacement.kind === 'regenerate'
              ? `Regenerate ${perm.name}`
              : replacement.kind === 'shield'
                ? `Remove a shield counter from ${perm.name}`
                : `Destroy ${replacement.aura.name} instead (umbra armor)`,
          verb: 'Apply',
        }),
      ),
    };
    choice = optionAt(replacements, outcome, 'objects.replaceDestruction');
  }
  switch (choice.kind) {
    case 'regenerate':
      return consumeRegenerationShield(ctx, perm);
    case 'shield':
      return removeShieldCounter(ctx, perm, 'destroy');
    case 'umbra':
      return yield* applyUmbraArmor(ctx, perm, choice.aura);
  }
}

/** Regeneration shields last only through the current turn (CR 701.19a). */
export function expireRegenerationShields(ctx: GameContext): void {
  for (const perm of [
    ...ctx.state.battlefield,
    ...(ctx.state.phasedOut ?? []).map((record) => record.permanent),
  ])
    perm.regenerationShields = 0;
}

/** Transform a permanent in place without changing its object identity or attached state. */
export function transformPermanent(ctx: GameContext, perm: EnginePermanent): boolean {
  const def = getDefByOracleId(ctx, perm.copyOriginal?.oracleId ?? perm.oracleId, perm.name);
  if (def.backFace === undefined) return false;

  const nextFace = perm.transformed ? def : def.backFace;
  if (nextFace.types.some((type) => type === 'Instant' || type === 'Sorcery')) return false;

  perm.transformed = !perm.transformed;
  perm.transformations = (perm.transformations ?? 0) + 1;
  // A copy effect continues to apply when the physical DFC turns over (CR 712.20).
  if (perm.copyOriginal === undefined) showFace(perm, def);

  emit(ctx, 'transform', {
    cardId: perm.cardId,
    name: perm.name,
    face: perm.transformed ? 'back' : 'front',
  });
  queueTriggersForObject(ctx, 'transformsInto', perm);
  return true;
}
/** A copy effect's exceptions (CR 707.9), as its IR states them. */
type CopyExceptionOptions = {
  [K in keyof Omit<CopyExceptions, 'hasThisAbility'>]?: CopyExceptions[K] | undefined;
};

export interface ApplyCopyOptions extends CopyExceptionOptions {
  /** Reverted at cleanup instead of persisting (Living Energy's temporary clone). */
  untilEot?: boolean | undefined;
  /** Reverted as this player's next turn begins (Shapesharer). */
  untilNextTurnOf?: PlayerId | undefined;
}

const COPY_LAYER_FIELDS = [
  'oracleId',
  'name',
  'typeLine',
  'oracleText',
  'manaCost',
  'power',
  'toughness',
  'cantBlock',
  'cantBeBlocked',
  'copyImageFace',
  'copyAddTypes',
  'copyAddSubtypes',
  'copyAddKeywords',
  'copyAddTriggers',
  'copyRemoveSupertypes',
  'copyAddSupertypes',
  'copyNameOverride',
  'copyUntilNextTurn',
  'copyBeneath',
] as const satisfies readonly (keyof CopyLayer)[];

/** Put back the longer copy effect a now ended temporary one was applied over. */
function restoreCopyBeneath(ctx: GameContext, perm: EnginePermanent, beneath: CopyLayer): void {
  for (const field of COPY_LAYER_FIELDS) if (beneath[field] === undefined) delete perm[field];
  Object.assign(perm, beneath);
  perm.timestamp = ctx.state.nextTimestamp++;
  perm.copyUntilEot = false;
}

/** The copy effect on `perm` ends: what it was applied over is back, or its printed values. */
export function endCopyEffect(ctx: GameContext, perm: EnginePermanent): void {
  if (perm.copyBeneath !== undefined) {
    restoreCopyBeneath(ctx, perm, perm.copyBeneath);
    return;
  }
  const original = perm.copyOriginal;
  if (original === undefined) return;
  perm.oracleId = original.oracleId;
  perm.name = original.name;
  perm.typeLine = original.typeLine;
  perm.oracleText = original.oracleText;
  perm.manaCost = original.manaCost;
  perm.power = original.power;
  perm.toughness = original.toughness;
  const def = ctx.defs.get(original.oracleId);
  const face = perm.transformed ? def?.backFace : def;
  if (face !== undefined) {
    perm.name = face.name;
    perm.typeLine = face.typeLine;
    perm.power = face.power;
    perm.toughness = face.toughness;
    if (def?.backFace !== undefined) {
      perm.oracleText = perm.transformed ? def.backFace.oracleText : def.backFace.frontOracleText;
      perm.manaCost = (
        perm.transformed ? def.backFace.manaCostText : def.backFace.frontManaCostText
      ) as EnginePermanent['manaCost'];
    }
    if (face.cantBlock) perm.cantBlock = true;
    else delete perm.cantBlock;
    if (face.cantBeBlocked) perm.cantBeBlocked = true;
    else delete perm.cantBeBlocked;
  }
  perm.timestamp = ctx.state.nextTimestamp++;
  delete perm.copyOriginal;
  delete perm.copyUntilEot;
  delete perm.copyUntilNextTurn;
  delete perm.copyImageFace;
  delete perm.copyAddTypes;
  delete perm.copyAddSubtypes;
  delete perm.copyAddKeywords;
  delete perm.copyAddTriggers;
  delete perm.copyRemoveSupertypes;
  delete perm.copyAddSupertypes;
  delete perm.copyNameOverride;
}

/** Copy effects that last until `playerId`'s next turn end as that turn begins. */
export function endCopiesUntilNextTurn(
  ctx: GameContext,
  perm: EnginePermanent,
  playerId: PlayerId,
): void {
  const over = (layer: CopyLayer | EnginePermanent): boolean =>
    layer.copyUntilNextTurn?.playerId === playerId &&
    layer.copyUntilNextTurn.setTurn < ctx.state.turnNumber;
  // One under a later copy effect ends too, so it isn't there when that one does.
  let holder: CopyLayer | EnginePermanent = perm;
  while (holder.copyBeneath !== undefined) {
    if (!over(holder.copyBeneath)) holder = holder.copyBeneath;
    else if (holder.copyBeneath.copyBeneath === undefined) delete holder.copyBeneath;
    else holder.copyBeneath = holder.copyBeneath.copyBeneath;
  }
  if (over(perm)) endCopyEffect(ctx, perm);
}

/**
 * "It's an artifact" and no longer what the copied object was: the new card types, and only the
 * subtypes that go with one of them (CR 205.1a). A copy that isn't a creature keeps the printed
 * power and toughness, which matter if something makes it one.
 */
function typesReplacedBy(
  base: CardDefinition,
  types: readonly string[],
  /** The only subtypes, when the effect names them. */
  only?: readonly string[],
): Pick<CardDefinition, 'types' | 'subtypes' | 'typeLine'> {
  const kept = new Set(types.flatMap((type) => SUBTYPES_BY_CARD_TYPE[type] ?? []));
  const subtypes = only === undefined ? base.subtypes.filter((one) => kept.has(one)) : [...only];
  const front = [...base.supertypes, ...types].join(' ');
  return {
    types: [...types],
    subtypes,
    typeLine: subtypes.length === 0 ? front : `${front} — ${subtypes.join(' ')}`,
  };
}

/** Vanishing N on a definition without it, as `interpretCard` reads the printed keyword. */
function withVanishing(base: CardDefinition, count: number): Partial<CardDefinition> {
  const own = base.entersWithCounters?.['time'];
  return {
    vanishing: 1,
    entersWithCounters: {
      ...base.entersWithCounters,
      time:
        own === undefined
          ? count
          : typeof own === 'number'
            ? own + count
            : { kind: 'plus', of: own, n: count },
    },
    triggers: [...base.triggers, vanishingUpkeepTrigger(count)],
  };
}

/** The copied values with the exceptions that rewrite abilities or size folded in (CR 707.9b). */
function withCopyExceptions(base: CardDefinition, opts: ApplyCopyOptions): CardDefinition {
  // An exception that gives a size leaves out the ability that defines it (CR 707.9d).
  const setsSize = opts.power !== undefined || opts.toughness !== undefined;
  const copiedStatics = setsSize
    ? base.staticEffects.filter(({ op }) => !(op.layer === 7 && op.sublayer === 'a'))
    : base.staticEffects;
  const changeling = opts.changelingIfCreature === true && base.types.includes('Creature');
  const vanishing =
    opts.vanishingIfNone !== undefined && (base.vanishing ?? 0) === 0 ? opts.vanishingIfNone : 0;
  return {
    ...base,
    ...(opts.setTypes === undefined ? {} : typesReplacedBy(base, opts.setTypes, opts.setSubtypes)),
    staticEffects: [
      ...copiedStatics,
      ...(opts.addStaticEffects ?? []),
      ...(changeling
        ? [
            {
              affects: { kind: 'self' as const },
              op: { layer: 4 as const, addAllCreatureTypes: true as const },
            },
          ]
        : []),
    ],
    ...(changeling ? { keywords: [...new Set([...base.keywords, 'changeling' as const])] } : {}),
    ...(vanishing === 0 ? {} : withVanishing(base, vanishing)),
    activatedAbilities: [...base.activatedAbilities, ...(opts.addActivatedAbilities ?? [])],
    manaAbilities: [...base.manaAbilities, ...(opts.addManaAbilities ?? [])],
    ...(opts.cantBeBlocked === true ? { cantBeBlocked: true } : {}),
    ...(opts.power === undefined ? {} : { power: opts.power }),
    ...(opts.toughness === undefined ? {} : { toughness: opts.toughness }),
  };
}

/**
 * Rewrite `perm`'s copiable values (CR 707.2) to `target`'s. Snapshots `perm`'s own printed
 * identity the first time (`copyOriginal`) so a later zone change — or, for `untilEot`,
 * cleanup — can restore it; a copy never survives past the object it copied onto.
 */
export function applyCopy(
  ctx: GameContext,
  perm: EnginePermanent,
  target: EnginePermanent,
  opts: ApplyCopyOptions = {},
): void {
  const copied = withCopyExceptions(copiableDefinition(ctx, target), opts);
  const imageFace = copyImageFace(ctx, target);
  const lasts = opts.untilEot !== true && opts.untilNextTurnOf === undefined;
  if (lasts) delete perm.copyBeneath;
  // One that ends at this turn's cleanup is over before a new temporary one can be.
  else if (perm.copyOriginal !== undefined && perm.copyUntilEot !== true)
    perm.copyBeneath = Object.fromEntries(
      COPY_LAYER_FIELDS.flatMap((field) =>
        perm[field] === undefined ? [] : [[field, perm[field]]],
      ),
    ) as CopyLayer;
  perm.copyOriginal ??= {
    oracleId: perm.oracleId,
    name: perm.name,
    typeLine: perm.typeLine,
    oracleText: perm.oracleText,
    manaCost: perm.manaCost,
    power: perm.power,
    toughness: perm.toughness,
  };
  perm.oracleId = internCopyDefinition(ctx, copied);
  perm.copyImageFace = imageFace;
  perm.name = opts.nameOverride ?? copied.name;
  perm.typeLine = copied.typeLine;
  perm.oracleText = target.faceDown ? '' : target.oracleText;
  perm.manaCost = target.faceDown ? null : target.manaCost;
  perm.power = copied.power;
  perm.toughness = copied.toughness;
  if (copied.cantBlock) perm.cantBlock = true;
  else delete perm.cantBlock;
  if (copied.cantBeBlocked) perm.cantBeBlocked = true;
  else delete perm.cantBeBlocked;
  perm.copyAddTypes = opts.addTypes === undefined ? [] : [...opts.addTypes];
  perm.copyAddSubtypes = opts.addSubtypes === undefined ? [] : [...opts.addSubtypes];
  perm.copyAddKeywords = opts.addKeywords === undefined ? [] : [...opts.addKeywords];
  perm.copyAddTriggers = opts.addTriggers === undefined ? [] : [...opts.addTriggers];
  perm.copyRemoveSupertypes = opts.removeSupertypes === undefined ? [] : [...opts.removeSupertypes];
  perm.copyAddSupertypes = opts.addSupertypes === undefined ? [] : [...opts.addSupertypes];
  if (opts.nameOverride !== undefined) perm.copyNameOverride = opts.nameOverride;
  else delete perm.copyNameOverride;
  perm.timestamp = ctx.state.nextTimestamp++;
  perm.copyUntilEot = opts.untilEot === true;
  if (opts.untilNextTurnOf === undefined) delete perm.copyUntilNextTurn;
  else perm.copyUntilNextTurn = { playerId: opts.untilNextTurnOf, setTurn: ctx.state.turnNumber };
}

/**
 * `perm` becomes a copy of a CARD that is not on the battlefield (Scion of the Ur-Dragon copies
 * a Dragon card it just put into a graveyard). A card outside the battlefield and stack has only
 * its printed front face (CR 712.8a), is never face down here, and carries no copy effect of its
 * own, so its copiable values (CR 707.2) are those of its front face. The values are interned
 * when this applies, so the copy is unchanged if the card later leaves its zone.
 */
export function applyCopyOfCard(
  ctx: GameContext,
  perm: EnginePermanent,
  card: EngineCardObject,
  opts: ApplyCopyOptions = {},
): void {
  const printed = {
    oracleId: card.oracleId,
    name: card.name,
    oracleText: card.oracleText,
    manaCost: card.manaCost,
    faceDown: false,
    transformed: false,
  } as unknown as EnginePermanent;
  applyCopy(ctx, perm, printed, opts);
}

/**
 * Set the counters a permanent that may enter as a copy enters with, all of them one placement
 * (CR 614.1c, 616.1): its own and the moving effect's (`own`), those other permanents give it, and,
 * for a copy, the copied object's (CR 707.5), with no value for an X in its cost (CR 107.3f), and
 * the copy effects' exceptions, whose X is the one announced for the entering spell (Altered Ego).
 */
function* putEntryCountersAfterCopy(
  ctx: GameContext,
  perm: EnginePermanent,
  own: Readonly<Record<string, number>>,
  copied: { def: CardDefinition; losesAbilities: boolean } | null,
  additional: readonly Record<string, number | Value>[],
  announcedX: number,
  /** Mana from Treasures spent to cast it, which another permanent's rule may count (Kalain). */
  treasureManaSpent: number,
  /** The same for artifact sources (Coin of Mastery). */
  artifactManaSpent: number,
): GameGen<void> {
  const totals: Record<string, number> = { ...own };
  const add = (counter: string, count: number) => {
    if (count > 0) setCounterCount(totals, counter, counterCount(totals, counter) + count);
  };
  const scope = {
    controllerId: perm.controllerId,
    sourceCardId: perm.cardId,
    treasureManaSpent,
    artifactManaSpent,
    notYetEntered: new Set([...(ctx.enteringTogether ?? []), perm.cardId]),
  };
  const amountOf = (value: number | Value, x: number): number =>
    typeof value === 'number' ? value : evaluateValueIn(ctx, value, { ...scope, x });
  if (copied !== null) {
    const { def, losesAbilities } = copied;
    if (def.types.includes('Planeswalker')) add('loyalty', def.loyalty ?? 0);
    if (def.types.includes('Battle')) add('defense', def.defense ?? 0);
    if (def.subtypes.includes('Saga')) add('lore', 1);
    if (!losesAbilities)
      for (const [counter, value] of Object.entries(def.entersWithCounters ?? {}))
        add(counter, amountOf(value, 0));
  }
  for (const [counter, value] of additional.flatMap((each) => Object.entries(each)))
    add(counter, amountOf(value, announcedX));
  addCountersFromOthers(
    ctx,
    totals,
    perm.cardId,
    (selector, source) => matchesSelector(ctx, perm, selector, source),
    { ...scope, x: announcedX },
  );
  perm.counters = {};
  const placed: Record<string, number> = {};
  for (const [counter, amount] of Object.entries(totals))
    if (amount > 0)
      placed[counter] = yield* chooseCounterReplacementOrder(
        ctx,
        perm.controllerId,
        perm.name,
        counter,
        amount,
        counterReplacementsForEntering(ctx, perm, counter),
      );
  perm.counters = placed;
}

/**
 * Move an object to a new zone, yielding the new object (or null when a token ceases to
 * exist). Emits the zone-change event, applies the CR 903.9b commander replacement, sets
 * the CR 903.9a bookkeeping flag, and queues ETB/dies triggers.
 */
/**
 * The creature types offered by "As this enters, choose a creature type" (Cavern of Souls,
 * Herald's Horn, Patchwork Banner, Three Tree City).
 *
 * **A deliberate deviation from the rules, and the reason is the decision shape.** CR 614.1c
 * lets a player name ANY creature type — roughly 280 of them. The engine's as-enters choice is a
 * closed option list rendered one entry per option (see the prompt in `moveObject`), and there
 * is no free-text decision anywhere in the protocol; offering 280 options would also put a
 * 280-way choice in front of the AI for a decision that is nearly always obvious.
 *
 * So the domain is narrowed to types the controller could plausibly care about: every creature
 * type appearing in their own DECKLIST (`decklistOracleIds`, which the engine already keeps)
 * plus every creature type on the battlefield right now, including opponents'. That is what a
 * real player names in all but one case.
 *
 * The case it mis-serves: naming a type that is nowhere yet — a Cavern held open for a creature
 * still to be drawn, or a type an opponent has not played. The decklist half covers the first;
 * the second is genuinely lost. Revisit if a board ever turns on it.
 *
 * Both halves read PRINTED subtypes, not computed ones. A changeling (CR 702.73 — "this card is
 * every creature type") would otherwise contribute all ~324 of them and blow the option list up
 * to exactly the size this design exists to avoid. Reading it as its printed Shapeshifter loses
 * nothing that matters, because every option is equivalent against an all-types permanent: it
 * is hit whichever type you name. What this does forfeit is a type a permanent acquired from a
 * layer-4 effect, which no printing in the current pool turns on.
 *
 * Sorted for determinism (brief §4 — no unseeded ordering anywhere in the engine).
 */
export function creatureTypeChoicesFor(
  ctx: GameContext,
  controllerId: PlayerId,
): { key: string; label: string }[] {
  const types = new Set<string>();
  const player = ctx.state.players.find((p) => p.id === controllerId);
  for (const oracleId of player?.decklistOracleIds ?? []) {
    const def = ctx.defs.get(oracleId);
    if (def === undefined || !def.types.includes('Creature')) continue;
    for (const subtype of def.subtypes) types.add(subtype);
  }
  for (const perm of ctx.state.battlefield) {
    const def = ctx.defs.get(perm.oracleId);
    if (def === undefined || !def.types.includes('Creature')) continue;
    for (const subtype of def.subtypes) types.add(subtype);
  }
  return [...types]
    .filter((type) => CREATURE_TYPES.includes(type))
    .sort()
    .map((type) => ({ key: type, label: type }));
}

/**
 * Where a permanent leaving the battlefield for `zone` actually goes: an unearthed permanent is
 * exiled instead (CR 702.84a). Batch moves read this before queueing "dies" triggers, since a
 * permanent exiled this way never dies (CR 700.4). A finality counter (CR 122.1h) is a graveyard
 * replacement like Rest in Peace's, read in `graveyardDestination` so its controller can choose
 * between it and a competing one (CR 616.1).
 */
export function leavesBattlefieldTo(perm: EnginePermanent, zone: Zone): Zone {
  if ((perm.unearthed === true || perm.exileIfLeavesBattlefield === true) && zone !== 'exile')
    return 'exile';
  return zone;
}

/** "If that creature would die this turn, exile it instead" (`exileIfWouldDieTurn`). */
function diesAsExile(ctx: GameContext, obj: EngineObject): boolean {
  if (obj.zone !== 'battlefield') return false;
  // Any permanent put into a graveyard from the battlefield dies (CR 700.4): a battle too, and a
  // creature that has stopped being one since.
  const perm = obj as EnginePermanent;
  if (perm.exileIfWouldDieTurn === ctx.state.turnNumber) return true;
  // "If this creature would die, exile it instead" (Gloomshrieker): only a creature dies (CR 700.4).
  if (perm.faceDown === true || copiableDefinition(ctx, perm).exileInsteadOfDying !== true)
    return false;
  const chars = computeCharacteristics(ctx, perm);
  return chars.loseAbilities !== true && chars.types.includes('Creature');
}

/** CR 122.1h: a permanent with a finality counter that would go to a graveyard is exiled instead. */
function finalityApplies(obj: EngineObject): boolean {
  return (
    obj.zone === 'battlefield' && counterCount((obj as EnginePermanent).counters, 'finality') > 0
  );
}

/** Rest in Peace and its kin: the statics that exile a card that would go to a graveyard. */
function graveyardToExileStatics(
  ctx: GameContext,
  obj: EngineObject,
): ReturnType<typeof gatherRuleStatics>[number][] {
  return gatherRuleStatics(ctx).filter(({ controllerId, static: rule }) => {
    if (rule.kind !== 'graveyardToExile' || (!rule.includeTokens && obj.isToken)) return false;
    const subjectPlayer =
      rule.basis === 'controller' && obj.zone === 'battlefield'
        ? (obj as EnginePermanent).controllerId
        : obj.ownerId;
    if (
      rule.scope === 'opponents' &&
      !opponentsOf(ctx, controllerId).some((player) => player.id === subjectPlayer)
    )
      return false;
    return (
      rule.creatureFromBattlefieldOnly !== true ||
      (obj.zone === 'battlefield' &&
        computeCharacteristics(ctx, obj as EnginePermanent).types.includes('Creature'))
    );
  });
}

/** "When you do, create a 1/1 green Saproling creature token" (Nemata): a reflexive trigger. */
function queueExiledInsteadTrigger(
  ctx: GameContext,
  entry: ReturnType<typeof gatherRuleStatics>[number],
): void {
  const rule = entry.static;
  const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
  if (rule.kind !== 'graveyardToExile' || rule.thenCreate === undefined || source === undefined)
    return;
  const ability: Ability = {
    kind: 'triggered',
    targets: [],
    effects: [{ op: 'createToken', spec: rule.thenCreate, count: { kind: 'const', n: 1 } }],
    description: `When you do, create a ${rule.thenCreate.name} token.`,
  };
  for (let copy = 0; copy <= additionalTypedTriggerCopies(ctx, source); copy++)
    ctx.state.pendingTriggers.push({
      controllerId: entry.controllerId,
      sourceCardId: source.cardId,
      sourceObjectId: source.id,
      sourceOracleId: source.oracleId,
      sourceName: source.name,
      ability,
    });
}

/**
 * "If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's
 * library instead" (Darksteel Colossus): the object's own replacement, read in whatever zone it
 * is in. A permanent needs the ability as it is now (CR 614.12 does not apply to leaving), so a
 * face-down or ability-less permanent goes to the graveyard.
 */
function shufflesInsteadOfGraveyard(ctx: GameContext, obj: EngineObject): boolean {
  if (obj.zone === 'battlefield') {
    const perm = obj as EnginePermanent;
    if (perm.faceDown === true) return false;
    if (copiableDefinition(ctx, perm).shuffleIntoLibraryInsteadOfGraveyard !== true) return false;
    return computeCharacteristics(ctx, perm).loseAbilities !== true;
  }
  return ctx.defs.get(obj.oracleId)?.shuffleIntoLibraryInsteadOfGraveyard === true;
}

/** The public reveal and the owner's shuffle of a card its own replacement sent to the library. */
function revealAndShuffleIn(
  ctx: GameContext,
  owner: EnginePlayerState,
  card: EngineCardObject | EnginePermanent,
): void {
  emit(
    ctx,
    'revealCard',
    { player: owner.id, name: card.name, source: card.name, reason: 'shuffled into library' },
    owner.id,
  );
  ctx.rng.shuffle(owner.library);
  forgetLibraryTop(ctx, owner);
  emit(ctx, 'shuffle', { player: owner.id }, owner.id);
}

/** CR 616.1: the affected object's controller, or its owner when it has no controller. */
function replacementChooser(ctx: GameContext, obj: EngineObject): PlayerId {
  if (obj.zone === 'battlefield') return (obj as EnginePermanent).controllerId;
  if (obj.zone === 'stack')
    return ctx.state.stack.find((entry) => entry.card === obj)?.controllerId ?? obj.ownerId;
  return obj.ownerId;
}

/** Where a move to the graveyard goes after replacements, and whether it shuffles in. */
interface GraveyardReplacement {
  zone: Zone;
  /** The object's own "shuffle it into its owner's library instead" replaced the move. */
  shuffle?: true;
}

/**
 * Graveyard replacements read the pre-event battlefield, including a source leaving with it.
 * When both a graveyard-to-exile effect and the object's own shuffle replacement apply, the
 * affected object's controller, or its owner if it has none, chooses which to apply (CR 616.1);
 * either one leaves the other nothing to replace. The shuffle still goes to the owner's library.
 */
function* graveyardDestination(
  ctx: GameContext,
  obj: EngineObject,
  zone: Zone,
): GameGen<GraveyardReplacement> {
  if (zone !== 'graveyard') return { zone };
  const statics = graveyardToExileStatics(ctx, obj);
  const paying = statics.filter(
    ({ static: rule }) => rule.kind === 'graveyardToExile' && rule.thenCreate !== undefined,
  );
  const plain = statics.length > paying.length || finalityApplies(obj) || diesAsExile(ctx, obj);
  const exile = statics.length > 0 || plain;
  const shuffle = shufflesInsteadOfGraveyard(ctx, obj);
  if (exile && shuffle) {
    const outcome = yield {
      decisionType: 'general',
      player: replacementChooser(ctx, obj),
      prompt: `${obj.name} would be put into a graveyard. Choose which replacement to apply.`,
      options: [
        { type: 'chooseOption', description: `Shuffle ${obj.name} into your library` },
        { type: 'chooseOption', description: `Exile ${obj.name}` },
      ],
    };
    if (outcome.index === 0) return { zone: 'library', shuffle: true };
  } else if (shuffle) return { zone: 'library', shuffle: true };
  if (exile) {
    // Only one of several exiling effects applies, and it matters which: Nemata's makes a token.
    let applied = plain ? undefined : paying[0];
    if (paying.length > 0 && paying.length + (plain ? 1 : 0) > 1) {
      const outcome = yield {
        decisionType: 'general',
        player: replacementChooser(ctx, obj),
        prompt: `${obj.name} would be put into a graveyard. Choose which effect exiles it.`,
        options: [
          ...(plain ? [{ type: 'chooseOption', description: `Exile ${obj.name}` }] : []),
          ...paying.map((entry) => ({
            type: 'chooseOption',
            description: `Exile ${obj.name} with ${ctx.defs.get(entry.sourceOracleId)?.name ?? 'the other effect'}`,
          })),
        ],
      };
      applied = [...(plain ? [undefined] : []), ...paying][outcome.index];
    }
    if (applied !== undefined) queueExiledInsteadTrigger(ctx, applied);
    return { zone: 'exile' };
  }
  return { zone };
}

/**
 * "If a nontoken creature would enter and it wasn't cast, exile it instead" (Containment Priest).
 * A spell that resolves was cast; anything else that enters wasn't. A Priest entering in the same
 * event isn't there yet to replace it (CR 614.12).
 */
function entersExiledUncast(ctx: GameContext, obj: EngineObject, target: MoveDestination): boolean {
  if (target.zone !== 'battlefield' || obj.zone === 'stack' || obj.isToken) return false;
  if (
    !gatherRuleStatics(ctx).some(
      (entry) =>
        entry.static.kind === 'uncastCreaturesEnterExiled' &&
        ctx.enteringTogether?.has(entry.sourceCardId as CardId) !== true,
    )
  )
    return false;
  if (target.faceDown === true || target.addTypes?.includes('Creature') === true) return true;
  const printed = getDefByOracleId(ctx, obj.oracleId, obj.name);
  // Entering transformed, it would be what its back face is (CR 614.12).
  if (target.transformed === true) return enteringBackFace(printed).types.includes('Creature');
  const face = target.face ?? obj.face;
  if (face === 'back' && printed.alternativeCasts?.some((alt) => alt.landFace !== undefined))
    return false;
  return selectedPermanentDefinition(printed, face, undefined).types.includes('Creature');
}

export function* moveObject(
  ctx: GameContext,
  obj: EngineObject,
  dest: MoveDestination,
): GameGen<EngineCardObject | EnginePermanent | null> {
  const from = obj.zone;
  if (
    from === 'battlefield' &&
    dest.reason === 'sacrifice' &&
    !canBeSacrificed(ctx, obj as EnginePermanent)
  )
    return obj;
  if (dest.transformed === true && !canEnterTransformed(ctx, obj)) return null;
  let target: MoveDestination = dest;
  if (
    obj.zone === 'stack' &&
    dest.zone === 'graveyard' &&
    (obj as EngineCardObject).exileIfGraveyardFromStack === true
  )
    target = { ...dest, zone: 'exile' };

  // CR 702.84a: an unearthed permanent that would leave the battlefield is exiled instead.
  // Applied before the commander replacement below; either order ends in exile, since 903.9b only offers
  // the command zone for a move to hand or library.
  if (
    from === 'battlefield' &&
    leavesBattlefieldTo(obj as EnginePermanent, dest.zone) !== dest.zone
  ) {
    target = {
      zone: 'exile',
      ...(dest.reason !== undefined ? { reason: dest.reason } : {}),
      ...(dest.deferLeaveProcessing !== undefined
        ? { deferLeaveProcessing: dest.deferLeaveProcessing }
        : {}),
      ...(dest.deferCardZoneTriggers !== undefined
        ? { deferCardZoneTriggers: dest.deferCardZoneTriggers }
        : {}),
    };
  }

  // CR 903.9b — commander headed to hand or library: owner may redirect to command zone.
  {
    const replaced = yield* graveyardDestination(ctx, obj, target.zone);
    target = {
      ...target,
      zone: replaced.zone,
      ...(replaced.shuffle === true ? { shuffleIntoLibrary: true as const } : {}),
    };
  }
  if (obj.isCommander && (target.zone === 'hand' || target.zone === 'library')) {
    const outcome = yield {
      decisionType: 'commanderReplacement',
      player: obj.ownerId,
      prompt: `${obj.name} would be put into your ${target.zone}. Put it into the command zone instead?`,
      options: [
        { type: 'commanderToCommandZone', description: `Put ${obj.name} into the command zone` },
        { type: 'keepMoving', description: `Let ${obj.name} go to your ${target.zone}` },
      ],
    };
    // A batch move keeps owning leave processing and its pre-event facts: the redirect changes
    // only where the card goes, so its leave triggers are not queued a second time.
    if (outcome.index === 0)
      target = {
        zone: 'command',
        ...(target.deferLeaveProcessing !== undefined
          ? { deferLeaveProcessing: target.deferLeaveProcessing }
          : {}),
        ...(target.lastKnownFacts !== undefined ? { lastKnownFacts: target.lastKnownFacts } : {}),
        ...(target.deferCardZoneTriggers !== undefined
          ? { deferCardZoneTriggers: target.deferCardZoneTriggers }
          : {}),
      };
  }

  // Last known information (CR 113.7a), read while it is still on the battlefield.
  if (from === 'battlefield')
    rememberLeavingSourceTraits(ctx, obj as EnginePermanent, target.lastKnownFacts);

  if (target.zone === 'battlefield' && !target.faceDown && target.transformed !== true) {
    const def = getDefByOracleId(ctx, obj.oracleId, obj.name);
    if (def.subtypes.includes('Aura')) {
      const enchant = def.spellAbility?.targets[0];
      const controllerId = target.controllerId ?? obj.ownerId;
      const hosts = enchantableHosts(ctx, def, controllerId, obj.cardId);
      if (target.attachedTo !== undefined) {
        if (!hosts.includes(target.attachedTo)) return null;
      } else {
        // CR 303.4f: putting an Aura onto the battlefield chooses an enchantable
        // permanent without targeting it. With no host it stays in its current zone.
        if (hosts.length === 0) return null;
        target = {
          ...target,
          attachedTo: yield* chooseEnchantHost(ctx, obj.name, enchant, controllerId, hosts),
        };
      }
    }
  }

  // "If this would enter, you may discard a land card instead ..." (Mox Diamond): a replacement
  // (CR 614.1c), applied before it leaves the zone it is in, whichever effect moves it.
  if (target.zone === 'battlefield' && from !== 'battlefield' && !target.faceDown) {
    if (!(yield* paysEntersUnlessDiscard(ctx, obj, target.controllerId ?? obj.ownerId))) {
      const replaced = yield* graveyardDestination(ctx, obj, 'graveyard');
      target = {
        zone: replaced.zone,
        ...(replaced.shuffle === true ? { shuffleIntoLibrary: true as const } : {}),
        ...(target.reason !== undefined ? { reason: target.reason } : {}),
      };
    }
  }

  if (from !== 'battlefield' && entersExiledUncast(ctx, obj, target)) target = { zone: 'exile' };

  // Its fixed effects stay until leave processing has read its last known characteristics: an
  // animated land that dies is a creature dying (CR 113.7a, 603.10a).
  const keepForLeaveProcessing = from === 'battlefield' && target.zone !== 'battlefield';
  removeFromCurrentZone(ctx, obj, keepForLeaveProcessing);
  // An ability granted to a card in a graveyard ("gains unearth {3} until end of turn") does not
  // follow it to a new zone: it is a new object there (CR 400.7).
  if (from === 'graveyard') {
    delete ctx.state.temporaryGraveyardAbilities[obj.cardId];
    if (ctx.state.temporaryFlashback !== undefined) delete ctx.state.temporaryFlashback[obj.cardId];
    if (ctx.state.graveyardCastThisTurn !== undefined)
      delete ctx.state.graveyardCastThisTurn[obj.cardId];
    if (ctx.state.temporaryGraveyardCasts !== undefined)
      delete ctx.state.temporaryGraveyardCasts[obj.cardId];
  }

  if (from === 'battlefield' && target.zone === 'graveyard') {
    (obj as unknown as EngineCardObject).rememberedCounters = {
      ...(obj as EnginePermanent).counters,
    };
  }

  // Tokens cease to exist when they leave the battlefield (CR 704.5d; applied directly
  // on the move rather than at the next SBA check — indistinguishable in Phase 2).
  if (obj.isToken && from === 'battlefield' && target.zone !== 'battlefield') {
    emit(ctx, 'tokenCeased', { name: obj.name, cardId: obj.cardId });
    debug(ctx, 'zoneChange', `token ${obj.name} ceased to exist`);
    if (!target.deferLeaveProcessing) {
      queueLeaveBattlefieldTriggers(ctx, obj, target.zone);
      if (target.reason === 'sacrifice') {
        recordSacrifice(ctx, obj as EnginePermanent);
        queueTriggersForObject(ctx, 'sacrificed', obj as EnginePermanent);
      }
    }
    expireSourceControlEffects(ctx, obj.id);
    releaseFixedEffects(ctx, obj.cardId);
    if (!target.deferLeaveProcessing) yield* returnExiledUntilLeaves(ctx, obj.cardId);
    return null;
  }

  let next: EngineCardObject | EnginePermanent;
  if (target.zone === 'battlefield') {
    const controllerId = target.controllerId ?? obj.ownerId;
    // As-enters replacement (CR 614.1c): "enters tapped unless <condition>". Resolved BEFORE
    // the permanent exists, so it is never momentarily tapped-then-untapped — and because the
    // condition may be a choice ("you may pay 2 life"), it is resolved here, in the generator.
    const unlockedDoors = target.unlockedDoor === undefined ? undefined : [target.unlockedDoor];
    const printed = selectedPermanentDefinition(
      getDefByOracleId(ctx, obj.oracleId, obj.name),
      target.face ?? obj.face,
      unlockedDoors,
    );
    const def = target.transformed === true ? enteringBackFace(printed) : printed;
    const landFace =
      target.face === 'back'
        ? def.alternativeCasts?.find((alt) => alt.kind === 'mdfc')?.landFace
        : undefined;
    let entersTappedOverride: boolean | undefined;
    const entersTappedUnless = landFace?.entersTappedUnless ?? def.entersTappedUnless;
    if (
      !target.faceDown &&
      entersTappedUnless !== undefined &&
      !losesAbilitiesAsItEnters(
        ctx,
        target.face === 'back' ? { ...obj, face: 'back' } : obj,
        controllerId,
      )
    ) {
      const met = yield* resolveCondition(
        ctx,
        entersTappedUnless,
        { cardId: obj.cardId, controllerId, sourceCastState: enteringCastState(obj) },
        landFace?.name ?? obj.name,
      );
      entersTappedOverride = !met;
    }
    if (target.entersTapped === true) entersTappedOverride = true;
    const incoming =
      target.face !== 'back' && unlockedDoors === undefined && target.transformed !== true
        ? obj
        : {
            ...obj,
            ...(target.transformed === true ? { entersTransformed: true as const } : {}),
            ...(target.face === 'back' ? { face: 'back' as const } : {}),
            ...(unlockedDoors === undefined ? {} : { unlockedDoors }),
          };
    // One that may enter as a copy has its counters placed once that is decided, below.
    const mayEnterAsCopy = target.faceDown !== true && def.entersAsCopy !== undefined;
    const countersForTypes = (types: readonly string[]): Record<string, number> =>
      Object.fromEntries(
        Object.entries(target.counterByType ?? {}).flatMap(([type, counter]) =>
          types.includes(type) ? [[counter, 1]] : [],
        ),
      );
    const givenCounters =
      target.counterByType === undefined || mayEnterAsCopy
        ? target.withCounters
        : withMoreCounters(target.withCounters, countersForTypes(def.types));
    const entryCounters =
      target.faceDown === true ||
      mayEnterAsCopy ||
      (def.devour === undefined && def.entersTakingCounters !== true)
        ? givenCounters
        : withMoreCounters(givenCounters, yield* devoursAsItEnters(ctx, incoming, controllerId));
    const counterTotals = mayEnterAsCopy
      ? undefined
      : yield* chooseEnteringCounterTotals(
          ctx,
          incoming,
          controllerId,
          target.faceDown,
          entryCounters,
          target.becomes,
        );
    const counterChoice: EnteringCounterChoice = {
      ...(counterTotals === undefined ? {} : { totals: counterTotals }),
      ...(target.becomes === undefined ? {} : { becomes: target.becomes }),
    };
    const perm = makePermanent(
      ctx,
      incoming,
      controllerId,
      entersTappedOverride,
      target.faceDown,
      entryCounters,
      counterChoice,
    );
    perm.attachedTo = target.attachedTo ?? null;
    if (target.bestowed === true && perm.attachedTo !== null) perm.bestowed = true;
    if (target.manifested === true && perm.faceDown === true) perm.manifested = true;
    if (target.faceDownWard === true && perm.faceDown === true) perm.faceDownWard = true;
    if (target.played === true) perm.enteredByPlaying = true;
    ctx.state.battlefield.push(perm);
    next = perm;
    if (target.addTypes !== undefined && target.addTypes.length > 0) {
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: perm.cardId,
        description: `${perm.name} is ${target.addTypes.join(' ')} in addition to its other types`,
        targetCardIds: [perm.cardId],
        targetObjectIds: [perm.id],
        kind: 'addTypes',
        addTypes: [...target.addTypes],
        duration: 'permanent',
        timestamp: ctx.state.nextTimestamp++,
      });
    }
    if (target.becomes !== undefined)
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: perm.cardId,
        description: `${perm.name} has changed characteristics`,
        targetCardIds: [perm.cardId],
        targetObjectIds: [perm.id],
        kind: 'changeCharacteristics',
        changes: target.becomes,
        duration: 'permanent',
        // What a face-down permanent is said to be stops applying as it's turned face up (CR 708.2).
        ...(target.faceDown === true ? { whileFaceDown: true as const } : {}),
        timestamp: ctx.state.nextTimestamp++,
      });

    // "You may have this enter the battlefield as a copy of …" (CR 707.2, as-enters
    // replacement — Dack's Duplicate, Spark Double, Sculpting Steel). Resolved after the
    // permanent exists (so it can be excluded from its own candidate list) but before
    // `queueTriggersForObject(ctx, 'enters', …)` below, so ETB triggers reflect the copied
    // identity rather than the entering card's own, and before its other as-enters replacements
    // and choices, which are the copied object's (CR 707.5).
    let entryDef = def;
    // The copied card's own "enter as a copy" applies too, before anything has entered (CR 614.12,
    // 616.1f): Body Double copying a Clone card may then copy a creature on the battlefield. An
    // object already copied is not offered again, which would change nothing.
    const copyConfigs: NonNullable<CardDefinition['entersAsCopy']>[] = [];
    const alreadyCopied = new Set<string>();
    const nameAsItEntered = perm.name;
    let copiedName = perm.name;
    let copiedYours = false;
    const whenYouDo: { ability: Ability; copied: EngineCardObject }[] = [];
    while (!target.faceDown && entryDef.entersAsCopy !== undefined) {
      if (copyConfigs.length > 0 && computeCharacteristics(ctx, perm).loseAbilities === true) break;
      const config = entryDef.entersAsCopy;
      const view = { cardId: perm.cardId, controllerId };
      const eligible =
        config.maxManaValueSpent === true
          ? allOf(config.selector, manaValueAtMost((obj as EngineCardObject).manaSpentToCast ?? 0))
          : config.selector;
      const candidates: EngineCardObject[] =
        config.from === 'graveyards'
          ? ctx.state.players.flatMap((player) =>
              player.graveyard.filter(
                (card) =>
                  // A card put into the graveyard by the same event is not there to copy.
                  card.id !== obj.id &&
                  selectMatches(
                    cardZoneCandidate(
                      ctx,
                      card,
                      player.id,
                      getDefByOracleId(ctx, card.oracleId, card.name),
                    ),
                    eligible,
                    view,
                  ),
              ),
            )
          : // A permanent entering in the same simultaneous event is not there to copy (CR 614.12).
            selectPermanents(ctx, eligible, view).filter(
              (p) => p.cardId !== perm.cardId && ctx.enteringTogether?.has(p.cardId) !== true,
            );
      const originalName = perm.name;
      const copyTarget = yield* chooseCard(ctx, {
        player: controllerId,
        prompt: `${originalName}: you may have it enter as a copy of ${config.from === 'graveyards' ? 'a card in a graveyard' : 'another permanent'}`,
        cards: candidates.filter((candidate) => !alreadyCopied.has(candidate.id)),
        type: 'entersAsCopy',
        verb: 'Copy',
        decline: { type: 'decline', description: 'Enter normally', verb: 'Decline' },
      });
      if (copyTarget === null) break;
      alreadyCopied.add(copyTarget.id);
      copyConfigs.push(config);
      copiedName = copyTarget.name;
      copiedYours =
        config.from !== 'graveyards' &&
        (copyTarget as EnginePermanent).controllerId === controllerId;
      if (config.whenYouDo !== undefined)
        whenYouDo.push({ ability: config.whenYouDo, copied: copyTarget });
      if (config.from === 'graveyards') applyCopyOfCard(ctx, perm, copyTarget, config);
      else applyCopy(ctx, perm, copyTarget as EnginePermanent, config);
      entryDef = copiableDefinition(ctx, perm);
    }
    enterAsOthersMakeIt(ctx, perm);
    if (mayEnterAsCopy) {
      const { types, loseAbilities } = computeCharacteristics(ctx, perm);
      const devoured =
        loseAbilities === true ? {} : yield* devoursAsItEnters(ctx, perm, controllerId, entryDef);
      const countersApply = (
        onlyIf: NonNullable<CardDefinition['entersAsCopy']>['countersOnlyIf'],
      ): boolean =>
        onlyIf === undefined || (onlyIf === 'creature' ? types.includes('Creature') : copiedYours);
      yield* putEntryCountersAfterCopy(
        ctx,
        perm,
        counterChoice.own ?? {},
        copyConfigs.length === 0 ? null : { def: entryDef, losesAbilities: loseAbilities === true },
        [
          devoured,
          countersForTypes(types),
          ...copyConfigs.flatMap(
            ({ entersWithCounters, countersOnlyIf, addCounterByType: byType }) => [
              entersWithCounters !== undefined && countersApply(countersOnlyIf)
                ? entersWithCounters
                : {},
              byType === undefined
                ? {}
                : {
                    [types.includes('Planeswalker')
                      ? byType.planeswalkerCounter
                      : byType.creatureCounter]: byType.count,
                  },
            ],
          ),
        ],
        (obj as EngineCardObject).announcedX ?? 0,
        (obj as EngineCardObject).treasureManaSpentToCast ?? 0,
        (obj as EngineCardObject).artifactManaSpentToCast ?? 0,
      );
    }
    if (copyConfigs.length > 0) {
      const losesAbilities = computeCharacteristics(ctx, perm).loseAbilities === true;
      // The copy enters as the copied object would (CR 707.5): tapped, and with its counters.
      if (copyConfigs.some((config) => config.tapped === true)) perm.tapped = true;
      else if (!losesAbilities && entryDef.entersTapped) perm.tapped = true;
      // Already tapped by the effect that moved it or another replacement: a condition the copied
      // land meets doesn't untap it.
      else if (!perm.tapped && !losesAbilities && entryDef.entersTappedUnless !== undefined)
        perm.tapped = !(yield* resolveCondition(
          ctx,
          entryDef.entersTappedUnless,
          { cardId: obj.cardId, controllerId },
          perm.name,
        ));
      emit(ctx, 'becomeCopy', {
        source: nameAsItEntered,
        target: copiedName,
        untilEot: copyConfigs.some((config) => config.untilEot === true),
      });
      // The copied characteristics bring their own entry replacement (CR 707.5, 614.12):
      // entering as a copy of Mox Diamond, it must discard a land card or go to its owner's
      // graveyard instead, never having entered (no enters trigger has been queued yet).
      const copiedCost = entryDef.entersUnlessDiscard;
      if (
        copiedCost !== undefined &&
        def.entersUnlessDiscard === undefined &&
        !losesAbilities &&
        !(yield* paysEntersUnlessDiscard(ctx, obj, controllerId, copiedCost))
      ) {
        ctx.state.battlefield.splice(ctx.state.battlefield.indexOf(perm), 1);
        releaseFixedEffects(ctx, perm.cardId);
        const replaced = yield* graveyardDestination(ctx, obj, 'graveyard');
        target = {
          zone: replaced.zone,
          ...(target.reason !== undefined ? { reason: target.reason } : {}),
        };
        next = reincarnate(ctx, obj, target.zone);
        if (target.zone === 'exile') ctx.state.exile.push(next);
        else if (target.zone === 'library') {
          const owner = playerById(ctx, obj.ownerId);
          owner.library.unshift(next);
          revealAndShuffleIn(ctx, owner, next);
        } else playerById(ctx, obj.ownerId).graveyard.push(next);
      }
    }

    // "When you do, …" (CR 603.12): it copied something, whatever became of the entry since.
    for (const { ability, copied } of whenYouDo)
      ctx.state.pendingTriggers.push({
        controllerId,
        sourceCardId: perm.cardId,
        sourceObjectId: perm.id,
        sourceOracleId: perm.oracleId,
        sourceName: perm.name,
        ability,
        triggerObjectCardId: copied.cardId,
        scope: { eventObjectId: copied.id },
      });
    // It may have gone to a graveyard instead of entering (a copy of Mox Diamond).
    if (ctx.state.battlefield.includes(perm))
      yield* chooseAsItEnters(
        ctx,
        perm,
        controllerId,
        target.faceDown === true ? undefined : entryDef,
      );
  } else {
    next = reincarnate(ctx, obj, target.zone);
    const owner = playerById(ctx, obj.ownerId);
    switch (target.zone) {
      case 'hand':
        owner.hand.push(next);
        break;
      case 'graveyard':
        if ((ctx.defs.get(next.oracleId)?.graveyardStatics?.length ?? 0) > 0)
          (next as EngineCardObject).graveyardTimestamp = ctx.state.nextTimestamp++;
        (next as EngineCardObject).enteredGraveyard = {
          turn: ctx.state.turnNumber,
          fromBattlefield: from === 'battlefield',
        };
        owner.graveyard.push(next); // last element = top of graveyard
        break;
      case 'command':
        owner.commandZone.push(next);
        break;
      case 'exile':
        if (target.faceDown === true) next.exiledFaceDown = true;
        ctx.state.exile.push(next);
        break;
      case 'library':
        if (target.libraryCardsAbove !== undefined)
          owner.library.splice(Math.min(target.libraryCardsAbove, owner.library.length), 0, next);
        else if ((target.libraryPosition ?? 'top') === 'top') owner.library.unshift(next);
        else owner.library.push(next);
        if (target.shuffleIntoLibrary === true) revealAndShuffleIn(ctx, owner, next);
        break;
      case 'stack':
        // The caller (casting code) owns placing the object into its stack entry.
        break;
    }
  }

  // CR 400.7e: an ability triggered by this permanent leaving may find the card it became.
  if (from === 'battlefield' && ['graveyard', 'exile', 'command'].includes(target.zone))
    (next as EngineCardObject).leftBattlefieldObjectId = obj.id;
  // CR 903.9a — commander newly in graveyard/exile: flag for the next SBA check.
  if (from === 'battlefield' && target.zone !== 'hand' && target.zone !== 'library')
    (obj as EnginePermanent).firstDestinationObjectId = next.id;
  if (next.isCommander && (target.zone === 'graveyard' || target.zone === 'exile')) {
    (next as EngineCardObject).commanderSbaPending = true;
  }

  // CR 400.7j permits other parts of this effect to find the new object only when the
  // effect moved it to a public zone. This is deliberately scoped to its execution context.
  ctx.resolutionObjectMoves?.set(
    obj.id,
    target.zone === 'hand' || target.zone === 'library' ? null : next.id,
  );

  // Leave/death triggers look back to the controller before this event (CR 603.10a).
  // A stolen watcher still observes its control source leaving under its old controller.
  // End source-bound control only after those firings are captured, but before post-event
  // card-zone triggers or linked returns inspect the new battlefield. Batch departures have
  // already captured their firings together in movePermanentsTogether.
  if (keepForLeaveProcessing) {
    if (!target.deferLeaveProcessing) {
      queueLeaveBattlefieldTriggers(ctx, obj, target.zone);
      if (target.reason === 'sacrifice') {
        recordSacrifice(ctx, obj as EnginePermanent);
        queueTriggersForObject(ctx, 'sacrificed', obj as EnginePermanent);
      }
    }
    expireSourceControlEffects(ctx, obj.id);
  }

  emit(ctx, 'zoneChange', {
    cardId: obj.cardId,
    // A face-down permanent leaving the battlefield is revealed (CR 708.9).
    name: target.faceDown
      ? FACE_DOWN_PERMANENT_NAME
      : obj.zone === 'battlefield' && (obj as EnginePermanent).faceDown === true
        ? (ctx.defs.get(obj.oracleId)?.name ?? obj.name)
        : // A card exiled face down that goes to a hand is never shown (CR 406.3).
          target.zone === 'hand' && (obj as EngineCardObject).faceDownVisibleTo !== undefined
          ? 'Face-down card'
          : obj.name,
    from,
    to: target.zone,
    owner: obj.ownerId,
    newObjectId: next.id,
  });
  debug(ctx, 'zoneChange', `${obj.name}: ${from} → ${target.zone}`, { cardId: obj.cardId });
  recordGraveyardHistory(ctx, next, from, target.zone);
  // A token put into a hand was put there too, before it ceased to exist (CR 111.7).
  if (from === 'battlefield' && target.zone === 'hand')
    ((ctx.state.turnHistory ??= {}).permanentToHand ??= {})[obj.ownerId] = true;

  // Syr Konrad's card-zone events are distinct from dies: the graveyard-entry event here
  // intentionally covers only non-battlefield origins so one battlefield death cannot fire twice.
  if (
    target.zone === 'graveyard' &&
    from !== 'graveyard' &&
    target.deferCardZoneTriggers !== true
  ) {
    queueCardZoneTriggers(
      ctx,
      'putIntoGraveyardFromAnywhere',
      [next as EngineCardObject],
      [],
      from === 'battlefield',
      from === 'battlefield'
        ? new Map([[obj.cardId, (obj as EnginePermanent).lastKnownFacts!]])
        : new Map(),
      from,
    );
  }
  if (
    from === 'graveyard' &&
    target.zone !== 'graveyard' &&
    target.deferCardZoneTriggers !== true
  ) {
    queueCardZoneTriggers(
      ctx,
      'leavesGraveyard',
      [obj as EngineCardObject],
      target.zone === 'battlefield' ? [next.id] : [],
    );
  }

  // Triggers: enters on arriving, dies on battlefield → graveyard.
  // A batch (`moveObjects`) records its entrants once all of them are on the battlefield.
  if (
    target.zone === 'battlefield' &&
    from !== 'battlefield' &&
    target.deferEntersTriggers !== true
  )
    recordEnteredHistory(ctx, next as EnginePermanent);
  if (
    target.zone === 'battlefield' &&
    from !== 'battlefield' &&
    target.deferEntersTriggers !== true
  ) {
    queueTriggersForObject(ctx, 'enters', next as EnginePermanent);
  }
  if (from === 'battlefield') {
    if (!keepForLeaveProcessing && !target.deferLeaveProcessing)
      queueLeaveBattlefieldTriggers(ctx, obj, target.zone);
    if (keepForLeaveProcessing) releaseFixedEffects(ctx, obj.cardId);
    if (!target.deferLeaveProcessing) yield* returnExiledUntilLeaves(ctx, obj.cardId);
  }

  return next;
}

/**
 * CR 614.12: a permanent's own "enters tapped unless" applies only if it would have that ability
 * on the battlefield. Checked against the permanent as it would exist there, under the continuous
 * effects already in play (a nonbasic land under Blood Moon has no abilities, so it enters
 * untapped). The probe is never put anywhere, and its object id is handed back.
 */
/**
 * "If this would enter, you may discard a land card instead. If you do, put it onto the
 * battlefield. If you don't, put it into its owner's graveyard." (Mox Diamond): a replacement
 * (CR 614.1c) as `obj` would enter under `controllerId`, a card moving or a resolving spell copy.
 * Whether it enters; a card never pays with itself.
 */
export function* paysEntersUnlessDiscard(
  ctx: GameContext,
  obj: EngineObject,
  controllerId: PlayerId,
  /** The replacement copied characteristics give it (CR 707.5), checked by the caller. */
  copiedCost?: CardDefinition['entersUnlessDiscard'],
): GameGen<boolean> {
  const enterCost = copiedCost ?? getDefByOracleId(ctx, obj.oracleId, obj.name).entersUnlessDiscard;
  if (enterCost === undefined) return true;
  if (copiedCost === undefined && losesAbilitiesAsItEnters(ctx, obj, controllerId)) return true;
  const source = { cardId: obj.cardId, controllerId };
  if (enterCost.sacrifice !== undefined)
    return yield* sacrificesToEnter(ctx, obj, controllerId, enterCost.filter, enterCost.sacrifice);
  const discard = yield* chooseCard(ctx, {
    player: controllerId,
    prompt: `${obj.name} would enter: you may discard a card instead. If you don't, it goes to its owner's graveyard.`,
    cards: playerById(ctx, controllerId).hand.filter(
      (card) =>
        card !== obj &&
        selectMatches(cardZoneCandidate(ctx, card, controllerId), enterCost.filter, source),
    ),
    type: 'discard',
    verb: 'Discard',
    decline: {
      type: 'declineDiscard',
      description: `Discard nothing: put ${obj.name} into its owner's graveyard`,
      verb: 'Discard nothing',
    },
  });
  if (discard === null) return false;
  yield* discardCard(ctx, discard, controllerId);
  return true;
}

/**
 * "If this land would enter, sacrifice two untapped lands instead" (Lotus Vale): all of them at
 * once, or none, and then it never enters. The entering permanent never pays with itself.
 */
function* sacrificesToEnter(
  ctx: GameContext,
  obj: EngineObject,
  controllerId: PlayerId,
  filter: Selector,
  count: number,
): GameGen<boolean> {
  const source = { cardId: obj.cardId, controllerId };
  const able = ctx.state.battlefield.filter(
    (perm) =>
      perm.cardId !== obj.cardId &&
      perm.controllerId === controllerId &&
      canBeSacrificed(ctx, perm) &&
      matchesSelector(ctx, perm, filter, source),
  );
  if (able.length < count) return false;
  const chosen: EnginePermanent[] = [];
  while (chosen.length < count) {
    const next: EnginePermanent | null = yield* chooseCard(ctx, {
      player: controllerId,
      prompt:
        chosen.length === 0
          ? `${obj.name} would enter: sacrifice ${count === 1 ? 'a permanent' : `${count} permanents`} instead. If you don't, it goes to its owner's graveyard.`
          : `Sacrifice for ${obj.name} (${chosen.length + 1} of ${count})`,
      cards: able.filter((perm) => !chosen.includes(perm)),
      type: 'sacrifice',
      verb: 'Sacrifice',
      ...(chosen.length > 0
        ? {}
        : {
            decline: {
              type: 'declineSacrifice',
              description: `Sacrifice nothing: put ${obj.name} into its owner's graveyard`,
              verb: 'Sacrifice nothing',
            },
          }),
    });
    if (next === null) return false;
    chosen.push(next);
  }
  yield* moveObjects(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
  return true;
}

/** Remove all counters from all permanents, and say how many there were (Thief of Blood). */
function takeEveryCounter(ctx: GameContext): number {
  let taken = 0;
  for (const perm of ctx.state.battlefield) {
    taken += Object.values(perm.counters).reduce((total, count) => total + count, 0);
    removeEveryCounter(ctx, perm);
  }
  return taken;
}

export function removeEveryCounter(ctx: GameContext, permanent: EnginePermanent): void {
  const time = counterCount(permanent.counters, 'time');
  for (const [counter, count] of Object.entries(permanent.counters)) {
    delete permanent.counters[counter];
    if (count > 0) emit(ctx, 'removeCounter', { target: permanent.name, counter, count });
  }
  expireCounterBoundAttackRestrictions(permanent);
  if (time > 0) queueVanishingSacrifice(ctx, permanent, time);
}

/**
 * Devour N (CR 702.82a): as this enters, its controller may sacrifice any number of creatures, and
 * it enters with N +1/+1 counters for each. Returns those counters. Copied characteristics are
 * passed as `copied`, since they replace the object's own (CR 707.5).
 */
export function* devoursAsItEnters(
  ctx: GameContext,
  obj: EngineObject,
  controllerId: PlayerId,
  copied?: CardDefinition,
): GameGen<Record<string, number>> {
  const def = copied ?? ctx.defs.get(obj.oracleId);
  const devour = def?.devour;
  if (devour === undefined && def?.entersTakingCounters !== true) return {};
  if (copied === undefined && losesAbilitiesAsItEnters(ctx, obj, controllerId)) return {};
  if (def?.entersTakingCounters === true) return { '+1/+1': takeEveryCounter(ctx) };
  if (devour === undefined) return {};
  const able = ctx.state.battlefield.filter(
    (perm) =>
      perm.cardId !== obj.cardId &&
      perm.controllerId === controllerId &&
      canBeSacrificed(ctx, perm) &&
      computeCharacteristics(ctx, perm).types.includes('Creature'),
  );
  const chosen: EnginePermanent[] = [];
  while (chosen.length < able.length) {
    const next: EnginePermanent | null = yield* chooseCard(ctx, {
      player: controllerId,
      prompt: `${obj.name} devours: sacrifice any number of creatures (${chosen.length} chosen)`,
      cards: able.filter((perm) => !chosen.includes(perm)),
      type: 'sacrifice',
      verb: 'Sacrifice',
      decline: {
        type: 'doneSacrificing',
        description: chosen.length === 0 ? 'Sacrifice no creatures' : 'Sacrifice no more creatures',
        verb: 'Done',
      },
    });
    if (next === null) break;
    chosen.push(next);
  }
  if (chosen.length === 0) return {};
  yield* moveObjects(ctx, chosen, { zone: 'graveyard', reason: 'sacrifice' });
  return { '+1/+1': devour * chosen.length };
}

/** `counters` with `more` added, as the counters one effect has a permanent enter with. */
function withMoreCounters(
  counters: Readonly<Record<string, number>> | undefined,
  more: Readonly<Record<string, number>> = {},
): Record<string, number> {
  const total = { ...counters };
  for (const [counter, count] of Object.entries(more))
    setCounterCount(total, counter, counterCount(total, counter) + count);
  return total;
}

function losesAbilitiesAsItEnters(
  ctx: GameContext,
  obj: EngineObject,
  controllerId: PlayerId,
): boolean {
  const nextObjectNum = ctx.state.nextObjectNum;
  const probe = makePermanent(ctx, obj, controllerId);
  ctx.state.nextObjectNum = nextObjectNum;
  return computeCharacteristics(ctx, probe).loseAbilities === true;
}

/**
 * Move cards as one zone-change event. Every card still gets the new object identity required
 * by CR 400.7, while aggregate "one or more cards leave" abilities see one event. Objects put
 * onto the battlefield together enter simultaneously: no enters trigger is checked until all of
 * them are there (CR 603.6a), so each sees the others.
 */
export function* moveObjects(
  ctx: GameContext,
  objects: EngineObject[],
  destination: MoveDestination,
): GameGen<(EngineCardObject | EnginePermanent | null)[]> {
  const leavingGraveyard =
    destination.zone === 'graveyard'
      ? []
      : objects.filter((object): object is EngineCardObject => object.zone === 'graveyard');
  const moved: (EngineCardObject | EnginePermanent | null)[] = [];
  const entered: EnginePermanent[] = [];
  // Permanents leaving the battlefield together are one departure event (CR 603.10a).
  const departing =
    destination.zone === 'battlefield'
      ? []
      : objects.filter(
          (object): object is EnginePermanent =>
            object.zone === 'battlefield' &&
            (destination.reason !== 'sacrifice' || canBeSacrificed(ctx, object as EnginePermanent)),
        );
  const departed =
    departing.length > 0
      ? yield* movePermanentsTogether(ctx, departing, destination, destination.reason)
      : [];
  for (const object of objects) {
    const departure = departing.indexOf(object as EnginePermanent);
    if (departure >= 0) {
      moved.push(departed[departure] ?? null);
      continue;
    }
    const entering = destination.zone === 'battlefield' && object.zone !== 'battlefield';
    const outer = ctx.enteringTogether;
    // Fellow entrants placed so far were not on the battlefield before this event (CR 614.12).
    if (entering) ctx.enteringTogether = new Set(entered.map((permanent) => permanent.cardId));
    let next: EngineCardObject | EnginePermanent | null;
    try {
      next = yield* moveObject(ctx, object, {
        ...destination,
        ...(leavingGraveyard.includes(object as EngineCardObject)
          ? { deferCardZoneTriggers: true }
          : {}),
        ...(entering ? { deferEntersTriggers: true } : {}),
      });
    } finally {
      if (outer === undefined) delete ctx.enteringTogether;
      else ctx.enteringTogether = outer;
    }
    moved.push(next);
    if (entering && next !== null && next.zone === 'battlefield')
      entered.push(next as EnginePermanent);
  }
  // Permanents entering together are recorded as the whole batch has them, an entrant that makes
  // the others artifacts (Biotransference) included. One that has already left is read as it left.
  for (const permanent of entered) recordEnteredHistory(ctx, permanent);
  // One enters event for the whole batch: "one or more … enter" triggers once (CR 603.2c), and
  // an ordinary watcher still fires once for each permanent it matches.
  queueTriggersForEvent(
    ctx,
    'enters',
    entered
      .filter((permanent) => ctx.state.battlefield.includes(permanent))
      .map((permanent) => ({ permanent })),
  );
  if (leavingGraveyard.length > 0) {
    queueCardZoneTriggers(
      ctx,
      'leavesGraveyard',
      leavingGraveyard,
      entered.map((permanent) => permanent.id),
    );
  }
  return moved;
}

/**
 * Register a token's face as a `CardDefinition` and return its synthetic oracle id.
 *
 * Tokens are not cards (CR 111.1), but everything downstream of `makePermanent` — the layer
 * engine, `triggersOf`, `manaSourcesFor` — reaches a permanent's behavior through
 * `ctx.defs.get(oracleId)`. Giving a token a definition is what lets it participate in all of
 * that without a parallel code path, which is where a token that quietly ignores anthems or
 * fails to fire its own dies trigger would come from.
 *
 * The id is derived from the spec, so N Treasures share one definition entry.
 */
/**
 * The definition a face-down spell is cast with (CR 708.2a, 708.4): a 2/2 creature with no
 * name, mana cost, color, types beyond creature, or abilities. A morph card cast face down is
 * put on the stack under this definition, so cast triggers, reductions and restrictions see
 * only what is public.
 */
export function faceDownSpellOracleId(ctx: GameContext): OracleId {
  // eslint-disable-next-line no-restricted-syntax -- a face-down spell's definition (CR 708.2a), not a printed token; no catalog entry describes it
  return registerTokenDef(ctx, {
    name: 'Face-down creature spell',
    typeLine: 'Creature',
    types: ['Creature'],
    subtypes: [],
    colors: [],
    power: 2,
    toughness: 2,
  });
}

function registerTokenDef(ctx: GameContext, spec: TokenSpec): OracleId {
  const { copyDefinition, startsTransformed } = spec as CopyTokenSpec;
  const evalPower =
    spec.power === null || spec.power === undefined
      ? null
      : typeof spec.power === 'number'
        ? spec.power
        : evaluateValue(ctx, spec.power);
  const evalToughness =
    spec.toughness === null || spec.toughness === undefined
      ? null
      : typeof spec.toughness === 'number'
        ? spec.toughness
        : evaluateValue(ctx, spec.toughness);
  // Resolve dynamic P/T before interning. All copiable characteristics, including
  // colors and abilities, distinguish definitions; creation-only haste does not.
  const { grantHasteUntilEot: _haste, copyDefinition: _copy, ...copiable } = spec as CopyTokenSpec;
  const copyValues =
    copyDefinition === undefined
      ? undefined
      : (() => {
          const { oracleId: _oracle, scryfallId: _printing, ...values } = copyDefinition;
          return values;
        })();
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, canonical(item)]),
      );
    return value;
  };
  // "Create Boo, a legendary 1/1 … token": the legend rule reads the supertype (CR 704.5j).
  const supertypes = spec.supertypes ?? (spec.legendary === true ? ['Legendary'] : []);
  const oracleId = `token:${JSON.stringify(
    canonical({
      ...copiable,
      ...(copyValues !== undefined ? { copyDefinition: copyValues } : {}),
      power: evalPower,
      toughness: evalToughness,
      supertypes,
      keywords: spec.keywords ?? [],
      triggers: spec.triggers ?? [],
      manaAbilities: spec.manaAbilities ?? [],
      activatedAbilities: spec.activatedAbilities ?? [],
    }),
  )}` as OracleId;
  if (!ctx.defs.has(oracleId)) {
    ctx.defs.set(
      oracleId,
      assertValidModeledDefinition({
        ...copyDefinition,
        oracleId,
        name: spec.name,
        typeLine: spec.typeLine,
        supertypes,
        types:
          spec.types ??
          (spec.typeLine.includes('Creature')
            ? ['Creature']
            : spec.typeLine.includes('Land')
              ? ['Land']
              : spec.typeLine.includes('Artifact')
                ? ['Artifact']
                : ['Creature']),
        subtypes: spec.subtypes ?? [],
        colors: spec.colors,
        colorIdentity: spec.colors,
        manaCost: spec.manaCost ?? null,
        hasUnsupportedCost: false,
        power: evalPower,
        toughness: evalToughness,
        loyalty: null,
        defense: null,
        keywords: spec.keywords ?? [],
        manaAbilities: spec.manaAbilities ?? [],
        activatedAbilities: spec.activatedAbilities ?? [],
        entersTapped: copyDefinition?.entersTapped ?? false,
        spellAbility: null,
        triggers: spec.triggers ?? [],
        staticEffects: [...(copyDefinition?.staticEffects ?? []), ...(spec.staticEffects ?? [])],
        ruleStatics: [...(copyDefinition?.ruleStatics ?? []), ...(spec.ruleStatics ?? [])],
        ...(spec.toxic === undefined ? {} : { toxic: spec.toxic }),
        ...(spec.devour === undefined ? {} : { devour: spec.devour }),
        modeled: true,
        unmodeledReasons: [],
      }),
    );
  }
  if (copyDefinition?.backFace !== undefined) {
    const active = startsTransformed ? copyDefinition.backFace : copyDefinition;
    const addedTypes = spec.types.filter((type) => !active.types.includes(type));
    const addedKeywords = (spec.keywords ?? []).filter(
      (keyword) => !active.keywords.includes(keyword),
    );
    const removedSuper = [
      ...new Set([
        ...((spec as CopyTokenSpec).removeSupertypes ?? []),
        ...active.supertypes.filter((type) => !(spec.supertypes ?? []).includes(type)),
      ]),
    ];
    const modify = <T extends CardDefinition | BackFace>(face: T): T => ({
      ...face,
      typeLine: removedSuper.reduce(
        (line, type) => line.replace(new RegExp(`^${type} `), ''),
        face.typeLine,
      ),
      types: [...new Set([...face.types, ...addedTypes])],
      keywords: [...new Set([...face.keywords, ...addedKeywords])],
      supertypes: face.supertypes.filter((type) => !removedSuper.includes(type)),
      ...(spec.power !== active.power ? { power: evalPower } : {}),
      ...(spec.toughness !== active.toughness ? { toughness: evalToughness } : {}),
    });
    ctx.defs.set(
      oracleId,
      assertValidModeledDefinition({
        ...modify(copyDefinition),
        oracleId,
        backFace: modify(copyDefinition.backFace),
      }),
    );
  }
  return oracleId;
}

/** The object a token enters as, and the definition id its permanent keeps. */
function tokenObject(
  ctx: GameContext,
  spec: TokenSpec,
  controllerId: PlayerId,
): { oracleId: string; stub: EngineObject } {
  const oracleId = registerTokenDef(ctx, spec);
  const copySpec = spec as CopyTokenSpec;
  const def = getDefByOracleId(ctx, oracleId, spec.name);
  // Entry replacements and ETB triggers must see the face that enters, without a transform event.
  const entryId =
    copySpec.startsTransformed && def.backFace !== undefined
      ? internCopyDefinition(
          ctx,
          copiableDefinition(ctx, {
            oracleId,
            name: spec.name,
            transformed: true,
          } as EnginePermanent),
        )
      : oracleId;
  const stub: EngineObject = {
    id: newObjectId(ctx),
    // Tokens need a stable `cardId` like any other object — commander damage, until-EOT effect
    // sets and the layer cache are all keyed by it — but no two tokens ever share one.
    cardId: `tok-${ctx.state.nextObjectNum++}`,
    oracleId: entryId,
    ownerId: controllerId,
    name: spec.name,
    typeLine: spec.typeLine,
    oracleText:
      copySpec.oracleText ??
      (copySpec.startsTransformed
        ? (def.backFace?.oracleText ?? '')
        : (def.backFace?.frontOracleText ?? '')),
    manaCost: spec.manaCostText ?? null,
    isToken: true,
    isCommander: false,
    zone: 'battlefield',
  };
  return { oracleId, stub };
}

/**
 * Put a token onto the battlefield (CR 111.1). Returns the new permanent.
 *
 * It goes through `makePermanent` and `queueTriggersForObject` exactly as a resolving permanent
 * spell does, so a token with an ETB trigger fires it and a token entering under an anthem is
 * pumped. It does NOT go through `moveObject`, because a token has no previous zone to leave.
 */
function queueTokenCreatedEvent(ctx: GameContext, tokens: EnginePermanent[]): void {
  if (tokens.length === 0) return;
  queueTriggersForEvent(
    ctx,
    'tokenCreated',
    tokens.map((permanent) => ({ permanent })),
  );
}

export function createToken(
  ctx: GameContext,
  spec: TokenSpec,
  controllerId: PlayerId,
  applyTokenReplacements = true,
  queueEvent = true,
  queueEntersEvent = true,
  entersTapped = false,
  /** The CR 616.1 order its controller chose (`chooseTokenReplacementOrder`); else the default. */
  order?: readonly string[],
  /** Entering-counter totals its controller chose (`chooseEnteringCounterTotals`). */
  counterTotals?: Record<string, number>,
  /** Counters the creating effect has it enter with. */
  withCounters?: Record<string, number>,
): EnginePermanent {
  if (applyTokenReplacements) {
    controllerId = tokenCreatorByDefault(ctx, controllerId);
    // The caller asked for `spec`: hand back one of those, not a token a replacement added.
    const { created, named } = createPlannedTokens(
      ctx,
      planTokenCreation(ctx, spec, 1, controllerId, order),
      controllerId,
      entersTapped,
    );
    // A replacement's extra tokens join the same modified creation event (CR 614.1c), so they
    // enter simultaneously with the rest and every observer sees one event.
    queueTokenCreatedEvent(ctx, created);
    queueTriggersForEvent(
      ctx,
      'enters',
      created.map((permanent) => ({ permanent })),
    );
    const first = named[0];
    if (first === undefined) throw new Error('engine bug: token multiplier created no token');
    return first;
  }
  const copySpec = spec as CopyTokenSpec;
  const { oracleId, stub } = tokenObject(ctx, spec, controllerId);
  noteTokenDepth(ctx, stub.cardId);
  const perm = makePermanent(
    ctx,
    stub,
    controllerId,
    entersTapped ? true : undefined,
    undefined,
    withMoreCounters(withCounters, copySpec.entryCounters),
    counterTotals === undefined ? undefined : { totals: counterTotals },
  );
  perm.oracleId = oracleId;
  perm.transformed = copySpec.startsTransformed === true;
  if (copySpec.imageFace !== undefined) perm.copyImageFace = copySpec.imageFace;
  if (copySpec.attachTo !== undefined) perm.attachedTo = copySpec.attachTo;
  ctx.state.battlefield.push(perm);
  enterAsOthersMakeIt(ctx, perm);
  // "If you created a token this turn" — set by token creation, not by any permanent entering.
  if (ctx.state.createdTokenThisTurn) ctx.state.createdTokenThisTurn[controllerId] = true;
  recordEnteredHistory(ctx, perm, true);
  if (spec.grantHasteUntilEot === true) {
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: perm.cardId,
      description: `${spec.name} has haste until end of turn`,
      targetCardIds: [perm.cardId],
      kind: 'grantKeyword',
      keyword: 'haste',
      timestamp: ctx.state.nextTimestamp++,
    });
  }
  if (queueEvent) queueTokenCreatedEvent(ctx, [perm]);
  emit(ctx, 'tokenCreated', { name: spec.name, controller: controllerId, cardId: perm.cardId });
  debug(ctx, 'zoneChange', `token created: ${spec.name} under ${controllerId}`);
  if (queueEntersEvent) queueTriggersForObject(ctx, 'enters', perm);
  return perm;
}

/**
 * One replacement that modifies a token-creation event under its controller (CR 614.1a):
 * "twice that many" (Doubling Season, Parallel Lives); "those tokens plus an additional <token>"
 * (Queen Allenal of Ruadach for creature tokens, Stridehangar Automaton for artifact tokens), or
 * one for `each` token watched (Bilbo, Fellow Conspirator); "that many <token>s are created
 * instead" (Divine Visitation); "instead create one of each" (Academy Manufactor). `id` is unique
 * per source instance, so two Stridehangars are two replacements.
 */
export type TokenReplacement = { id: string; sourceCardId: string } & (
  | { kind: 'multiply'; multiplier: number }
  | { kind: 'add'; extra: TokenSpec; requires: WatchedToken; each?: true }
  | { kind: 'instead'; spec: TokenSpec; requires: WatchedToken }
  | { kind: 'oneOfEach' }
);

type WatchedToken = Extract<RuleStatic, { kind: 'tokenCreationReplacement' }>['when'];

/** The kinds Academy Manufactor watches and makes. */
const CLUE_FOOD_TREASURE: readonly TokenSpec[] = [CLUE, FOOD, TREASURE];

function tokenIs(spec: TokenSpec, kind: WatchedToken): boolean {
  return kind === 'token' || spec.types.includes(kind) || spec.subtypes.includes(kind);
}

/** The tokens of one creation event after its replacements, grouped by spec. */
export interface TokenGroup {
  spec: TokenSpec;
  count: number;
  /** The kind the creating effect named, rather than one a replacement made instead or added. */
  named: boolean;
  /** An additional token a "those tokens plus" replacement added. */
  added?: true;
  /** `count` already includes the doublers (its creator paid for each token, Mox Diamond copies). */
  multiplied?: true;
  /** Counters each token enters with ("create an Incubator token with N +1/+1 counters on it"). */
  withCounters?: Record<string, number>;
}

/** A "you may instead create" static of `controllerId` that applies to a creation event now. */
interface TokenAlternative {
  id: string;
  sourceCardId: string;
  /** What it offers, by the id `chooseTokenAlternatives` returns for each. */
  offers: { id: string; label: string; spec: () => TokenSpec }[];
}

function tokenAlternativesFor(ctx: GameContext, controllerId: PlayerId): TokenAlternative[] {
  const out: TokenAlternative[] = [];
  for (const [index, entry] of gatherRuleStatics(ctx).entries()) {
    const rule = entry.static;
    if (rule.kind !== 'mayCreateTokensInstead' || entry.controllerId !== controllerId) continue;
    if (rule.first === 'yourTurns' && ctx.state.currentTurnPlayer !== controllerId) continue;
    if (rule.first !== undefined && ctx.state.createdTokenThisTurn[controllerId] === true) continue;
    const id = `may:${entry.sourceCardId}:${index}`;
    const offers: TokenAlternative['offers'] = (rule.alternatives ?? []).map((spec, option) => ({
      id: `${id}:${option}`,
      label: `${spec.name} tokens`,
      spec: () => spec,
    }));
    if (rule.copying !== undefined) {
      const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
      for (const perm of ctx.state.battlefield) {
        if (rule.copying === 'anotherCreature' ? perm === source : perm.id !== source?.attachedTo)
          continue;
        if (!computeCharacteristics(ctx, perm).types.includes('Creature')) continue;
        offers.push({
          id: `${id}:${perm.id}`,
          label: `copies of ${perm.name}`,
          spec: () => tokenSpecCopying(ctx, perm, false),
        });
      }
    }
    if (offers.length > 0) out.push({ id, sourceCardId: entry.sourceCardId, offers });
  }
  return out;
}

/** Ask for each "you may instead create" whether to, and which tokens; the chosen offers' ids. */
function* chooseTokenAlternatives(
  ctx: GameContext,
  controllerId: PlayerId,
  label: string,
): GameGen<string[]> {
  const chosen: string[] = [];
  for (const alternative of withReadScope(ctx, () => tokenAlternativesFor(ctx, controllerId))) {
    const source = ctx.state.battlefield.find((perm) => perm.cardId === alternative.sourceCardId);
    const outcome = yield {
      decisionType: 'general',
      player: controllerId,
      prompt: `${source?.name ?? 'Replacement'}: create other tokens instead of ${label}?`,
      options: [
        plainOption({
          type: 'decline',
          description: `Create ${label}`,
          verb: `Create ${label}`,
          role: 'decline',
        }),
        ...alternative.offers.map((offer) =>
          plainOption({
            type: 'tokenReplacement',
            description: `Create that many ${offer.label} instead`,
            verb: `Create ${offer.label}`,
          }),
        ),
      ],
    };
    const offer = alternative.offers[outcome.index - 1];
    if (offer !== undefined) chosen.push(offer.id);
  }
  return chosen;
}

/** `order` also names the "you may instead create" offers its controller took. */
export function tokenReplacementsFor(
  ctx: GameContext,
  controllerId: PlayerId,
  order: readonly string[] = [],
): TokenReplacement[] {
  const replacements: TokenReplacement[] = [];
  const perCard = new Map<string, number>();
  const nextId = (cardId: string): string => {
    const n = perCard.get(cardId) ?? 0;
    perCard.set(cardId, n + 1);
    return `${cardId}:${n}`;
  };
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.controllerId !== controllerId) continue;
    if (entry.static.kind === 'tokenCountMultiplier')
      replacements.push({
        id: nextId(entry.sourceCardId),
        sourceCardId: entry.sourceCardId,
        kind: 'multiply',
        multiplier: entry.static.multiplier,
      });
    else if (entry.static.kind === 'createClueFoodAndTreasure')
      replacements.push({
        id: nextId(entry.sourceCardId),
        sourceCardId: entry.sourceCardId,
        kind: 'oneOfEach',
      });
    else if (entry.static.kind === 'tokenCreationReplacement') {
      const { how, when, token } = entry.static;
      const source = { id: nextId(entry.sourceCardId), sourceCardId: entry.sourceCardId };
      replacements.push(
        how === 'instead'
          ? { ...source, kind: 'instead', spec: token, requires: when }
          : {
              ...source,
              kind: 'add',
              extra: token,
              requires: when,
              ...(how === 'plusEach' ? { each: true as const } : {}),
            },
      );
    }
  }
  if (order.some((id) => id.startsWith('may:')))
    for (const { sourceCardId, offers } of tokenAlternativesFor(ctx, controllerId)) {
      const taken = offers.find(({ id }) => order.includes(id));
      if (taken !== undefined)
        replacements.push({
          id: taken.id,
          sourceCardId,
          kind: 'instead',
          spec: taken.spec(),
          requires: 'token',
        });
    }
  return replacements;
}

/** Does this replacement change these tokens of the event? */
function tokenReplacementWatches(group: TokenGroup, replacement: TokenReplacement): boolean {
  if (group.count <= 0) return false;
  switch (replacement.kind) {
    case 'multiply':
      return true;
    case 'oneOfEach':
      return CLUE_FOOD_TREASURE.some((kind) => group.spec.subtypes.includes(kind.subtypes[0]!));
    case 'add':
    case 'instead':
      return tokenIs(group.spec, replacement.requires);
  }
}

function tokenReplacementApplies(groups: readonly TokenGroup[], replacement: TokenReplacement) {
  return groups.some((group) => tokenReplacementWatches(group, replacement));
}

function applyTokenReplacement(
  groups: readonly TokenGroup[],
  replacement: TokenReplacement,
): TokenGroup[] {
  switch (replacement.kind) {
    case 'multiply':
      return groups.map((group) =>
        group.multiplied === true
          ? group
          : { ...group, count: group.count * replacement.multiplier },
      );
    case 'add': {
      const count =
        replacement.each === true
          ? groups
              .filter((group) => tokenReplacementWatches(group, replacement))
              .reduce((total, group) => total + group.count, 0)
          : 1;
      // "Instead create a Food token and a Treasure token" (Bilbo) makes the predefined Food
      // (CR 111.10) even in place of a token copy that is a Food (Gingerbrute).
      const kind =
        replacement.each === true
          ? CLUE_FOOD_TREASURE.find((token) => token.name === replacement.requires)
          : undefined;
      const kept =
        kind === undefined
          ? groups
          : groups.map((group) =>
              tokenReplacementWatches(group, replacement)
                ? { ...group, spec: tokenMadeInstead(group.spec, kind) }
                : group,
            );
      return [...kept, { spec: replacement.extra, count, named: false, added: true }];
    }
    case 'instead':
      return groups.map((group) =>
        tokenReplacementWatches(group, replacement)
          ? { ...group, spec: tokenMadeInstead(group.spec, replacement.spec) }
          : group,
      );
    case 'oneOfEach': {
      const out: TokenGroup[] = [];
      for (const group of groups) {
        if (!tokenReplacementWatches(group, replacement)) {
          out.push(group);
          continue;
        }
        // "Instead create one of each" creates the predefined tokens (CR 111.10), even in place of
        // a token copy that is a Clue (Parcel Myr); `named` marks the kind the caller asked for.
        for (const kind of CLUE_FOOD_TREASURE) {
          const named = group.named && group.spec.subtypes.includes(kind.subtypes[0]!);
          const same = out.find(
            (other) =>
              other.spec === kind &&
              other.added === group.added &&
              other.multiplied === group.multiplied &&
              other.withCounters === group.withCounters,
          );
          if (same === undefined) out.push({ ...group, spec: kind, named });
          else {
            same.count += group.count;
            same.named ||= named;
          }
        }
      }
      return out;
    }
  }
}

/**
 * A token whose characteristics a replacement replaced entirely (Divine Visitation): what else the
 * effect said about it ("it gains haste until end of turn") still applies.
 */
function tokenMadeInstead(original: TokenSpec, spec: TokenSpec): TokenSpec {
  return original.grantHasteUntilEot === true ? { ...spec, grantHasteUntilEot: true } : spec;
}

/**
 * The order applied where the controller is not asked, the most tokens (what a player picks in
 * practice): additions, then "one of each", then doublers, and other tokens instead last.
 * `chooseTokenReplacementOrder` asks instead.
 */
function defaultTokenReplacement(applicable: readonly TokenReplacement[]): TokenReplacement {
  for (const kind of ['add', 'oneOfEach', 'multiply'] as const) {
    const found = applicable.find((replacement) => replacement.kind === kind);
    if (found !== undefined) return found;
  }
  return applicable[0]!;
}

/**
 * Apply the replacements to one creation event of `count` `spec` tokens (CR 616.1): each applies
 * once (616.1f), and one that did not apply yet is checked again after each, so a Thopter added
 * for an artifact token lets Queen Allenal add a Soldier. `pick` chooses among those that apply.
 */
function replaceTokenEvent(
  initial: readonly TokenGroup[],
  replacements: readonly TokenReplacement[],
  pick: (
    applicable: readonly TokenReplacement[],
    groups: readonly TokenGroup[],
  ) => TokenReplacement,
): TokenGroup[] {
  let groups: TokenGroup[] = [...initial];
  let pending = [...replacements];
  for (;;) {
    const applicable = pending.filter((replacement) =>
      tokenReplacementApplies(groups, replacement),
    );
    if (applicable.length === 0) return groups;
    const next = applicable.length === 1 ? applicable[0]! : pick(applicable, groups);
    groups = applyTokenReplacement(groups, next);
    pending = pending.filter((replacement) => replacement !== next);
  }
}

function describeTokenReplacement(replacement: TokenReplacement): string {
  switch (replacement.kind) {
    case 'multiply':
      return `${replacement.multiplier === 2 ? 'twice' : `${replacement.multiplier} times`} that many tokens`;
    case 'add':
      return replacement.each === true
        ? `a ${replacement.extra.name} token for each ${replacement.requires} token too`
        : `those tokens plus a ${replacement.extra.name} token`;
    case 'instead':
      return `${replacement.spec.name} tokens instead`;
    case 'oneOfEach':
      return 'a Clue, a Food and a Treasure instead';
  }
}

/** A tally of an outcome, to tell orders apart: how many tokens of each spec. */
function tokenOutcomeKey(groups: readonly TokenGroup[]): string {
  const tally = new Map<string, number>();
  for (const group of groups)
    tally.set(group.spec.name, (tally.get(group.spec.name) ?? 0) + group.count);
  return [...tally]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, n]) => `${name}:${n}`)
    .join(',');
}

/**
 * The tokens `controllerId` creates when an effect would create `count` `spec` tokens, after
 * every replacement: `order` is the order its controller chose (replacement ids); absent, the
 * default order.
 */
export function planTokenCreation(
  ctx: GameContext,
  spec: TokenSpec,
  count: number,
  controllerId: PlayerId,
  order?: readonly string[],
): TokenGroup[] {
  if (count <= 0) return [];
  // Reads only: one layer digest serves the replacement scan and the Manufactor scan.
  return withReadScope(ctx, () =>
    planTokenCreationIn(ctx, [{ spec, count, named: true }], controllerId, order),
  );
}

function planTokenCreationIn(
  ctx: GameContext,
  initial: readonly TokenGroup[],
  controllerId: PlayerId,
  order?: readonly string[],
): TokenGroup[] {
  return replaceTokenEvent(
    initial,
    tokenReplacementsFor(ctx, controllerId, order),
    (applicable) => {
      for (const id of order ?? []) {
        const chosen = applicable.find((replacement) => replacement.id === id);
        if (chosen !== undefined) return chosen;
      }
      return defaultTokenReplacement(applicable);
    },
  );
}

/**
 * Ask `controllerId` the CR 616.1 order of the replacements to creating `count` `spec` tokens,
 * one choice at a time, only while the order changes what is created. Returns the chosen ids for
 * `planTokenCreation` (an empty list when nothing was asked).
 */
export function* chooseTokenReplacementOrder(
  ctx: GameContext,
  spec: TokenSpec,
  count: number,
  controllerId: PlayerId,
): GameGen<string[]> {
  return yield* chooseTokenEventOrder(ctx, [{ spec, count, named: true }], controllerId);
}

/** The same CR 616.1 choice for one creation event that may hold several kinds of token. */
function* chooseTokenEventOrder(
  ctx: GameContext,
  tokens: readonly TokenGroup[],
  controllerId: PlayerId,
): GameGen<string[]> {
  const chosen: string[] = [];
  const initial = tokens.filter(({ count }) => count > 0);
  const first = initial[0];
  if (first === undefined) return chosen;
  const total = initial.reduce((sum, { count }) => sum + count, 0);
  const label = initial.every(({ spec }) => spec.name === first.spec.name)
    ? `${total} ${first.spec.name} token${total === 1 ? '' : 's'}`
    : `${total} tokens`;
  const taken = yield* chooseTokenAlternatives(ctx, controllerId, label);
  const all = withReadScope(ctx, () => tokenReplacementsFor(ctx, controllerId, taken));
  // Doublers and "one of each" give the same tokens in any order.
  if (all.length < 2 || !all.some((r) => r.kind === 'add' || r.kind === 'instead')) return taken;
  const outcomeAfter = (groups: readonly TokenGroup[], first: TokenReplacement): string => {
    const rest = all.filter((r) => r !== first && !chosen.includes(r.id));
    let next = applyTokenReplacement(groups, first);
    let pending = rest;
    for (;;) {
      const applicable = pending.filter((r) => tokenReplacementApplies(next, r));
      if (applicable.length === 0) return tokenOutcomeKey(next);
      const pick = defaultTokenReplacement(applicable);
      next = applyTokenReplacement(next, pick);
      pending = pending.filter((r) => r !== pick);
    }
  };
  const asked: TokenReplacement[] = [];
  const picker = function* (
    applicable: readonly TokenReplacement[],
    groups: readonly TokenGroup[],
  ): GameGen<TokenReplacement> {
    const outcomes = new Set(applicable.map((first) => outcomeAfter(groups, first)));
    if (outcomes.size <= 1) return applicable[0]!;
    const outcome = yield {
      decisionType: 'general',
      player: controllerId,
      prompt: `Choose which effect applies first to creating ${label}`,
      options: applicable.map((replacement) => {
        const source = ctx.state.battlefield.find(
          (perm) => perm.cardId === replacement.sourceCardId,
        );
        const name = source?.name ?? replacement.sourceCardId;
        const description = `${name}: ${describeTokenReplacement(replacement)}`;
        return plainOption({ type: 'tokenReplacement', description, verb: description });
      }),
    };
    const pick = optionAt(applicable, outcome, 'chooseTokenReplacementOrder');
    asked.push(pick);
    return pick;
  };
  let groups: TokenGroup[] = [...initial];
  let pending = [...all];
  for (;;) {
    const applicable = pending.filter((r) => tokenReplacementApplies(groups, r));
    if (applicable.length === 0) break;
    const next = applicable.length === 1 ? applicable[0]! : yield* picker(applicable, groups);
    chosen.push(next.id);
    groups = applyTokenReplacement(groups, next);
    pending = pending.filter((r) => r !== next);
  }
  return asked.length === 0 ? taken : chosen;
}

/**
 * Create every token of a planned creation event, without replacements and without events (the
 * caller queues one event for all of them). Everything the creating effect specified ("tapped")
 * applies to a replacement's extra tokens too (Stridehangar Automaton and Doubling Season
 * rulings). Returns all of them, and those of the kind the effect named.
 */
function createPlannedTokens(
  ctx: GameContext,
  groups: readonly TokenGroup[],
  controllerId: PlayerId,
  entersTapped: boolean,
  /** Each token's chosen entering-counter totals, in creation order. */
  counterTotals: readonly (Record<string, number> | undefined)[] = [],
): { created: EnginePermanent[]; named: EnginePermanent[]; effects: EnginePermanent[] } {
  const created: EnginePermanent[] = [];
  const named: EnginePermanent[] = [];
  const effects: EnginePermanent[] = [];
  // The tokens enter together, so none of them replaces how another enters (CR 614.12).
  const outer = ctx.enteringTogether;
  try {
    for (const group of groups)
      for (let i = 0; i < group.count; i++) {
        const token = createToken(
          ctx,
          group.spec,
          controllerId,
          false,
          false,
          false,
          entersTapped,
          undefined,
          counterTotals[created.length],
          group.withCounters,
        );
        ctx.enteringTogether = new Set([...(ctx.enteringTogether ?? []), token.cardId]);
        created.push(token);
        if (group.named) named.push(token);
        if (group.added !== true) effects.push(token);
      }
  } finally {
    if (outer === undefined) delete ctx.enteringTogether;
    else ctx.enteringTogether = outer;
  }
  return { created, named, effects };
}

/** It has reconfigure now: a permanent that lost its abilities lost it too (CR 702.151a). */
function hasReconfigure(ctx: GameContext, perm: EnginePermanent): boolean {
  return (
    getDefByOracleId(ctx, perm.oracleId, perm.name).reconfigure === true &&
    perm.faceDown !== true &&
    computeCharacteristics(ctx, perm).loseAbilities !== true
  );
}

/**
 * Whether `attachment` could be attached to `host` (CR 701.3a): an Aura to what its enchant ability
 * allows, chosen without targeting (CR 303.4), and not while it is a creature (CR 303.4d); an
 * Equipment only to a creature other than itself, and not while it is a creature (CR 301.5c).
 * Reattaching to what it is already on is not a move (CR 701.3b).
 */
export function canAttach(
  ctx: GameContext,
  attachment: EnginePermanent,
  host: EnginePermanent,
): boolean {
  if (host.id === attachment.id || attachment.attachedTo === host.id) return false;
  if (!ctx.state.battlefield.includes(host)) return false;
  const chars = computeCharacteristics(ctx, attachment);
  if (chars.types.includes('Creature') && !hasReconfigure(ctx, attachment)) return false;
  // Protection: can't be Enchanted or Equipped by something it is protected from (CR 702.16d).
  if (hasProtectionFrom(ctx, host, chars)) return false;
  if (chars.subtypes.includes('Aura')) return enchantAllows(ctx, attachment, host) === true;
  if (chars.subtypes.includes('Equipment'))
    return (
      computeCharacteristics(ctx, host).types.includes('Creature') &&
      equipmentAllowsPower(ctx, attachment, host)
    );
  return false;
}

/** "~ can be attached only to a creature with power N or greater" (O-Naginata), CR 704.5n. */
export function equipmentAllowsPower(
  ctx: GameContext,
  equipment: EnginePermanent,
  host: EnginePermanent,
): boolean {
  return gatherRuleStatics(ctx).every(
    (entry) =>
      entry.static.kind !== 'attachesOnlyToPower' ||
      entry.sourceCardId !== equipment.cardId ||
      (computeCharacteristics(ctx, host).power ?? 0) >= entry.static.atLeast,
  );
}

/**
 * Whether an Aura's enchant ability allows `host` for the Aura's current controller, chosen without
 * targeting (CR 303.4a), and `host` has no protection from the Aura's colors (CR 702.16c). Undefined
 * when the definition carries no enchant restriction to check.
 */
export function enchantAllows(
  ctx: GameContext,
  aura: EnginePermanent,
  host: EnginePermanent,
): boolean | undefined {
  // Reads only: one layer digest serves every candidate the enchant restriction checks
  // (`withReadScope`). Without it, each candidate re-digested the whole board, so the SBA Aura
  // check was quadratic in board size on every pass (fuzz-203, hundreds of tokens).
  return withReadScope(ctx, () => enchantAllowsIn(ctx, aura, host));
}

function enchantAllowsIn(
  ctx: GameContext,
  aura: EnginePermanent,
  host: EnginePermanent,
): boolean | undefined {
  const chars = computeCharacteristics(ctx, aura);
  if (hasProtectionFrom(ctx, host, chars, aura.attachedTo === host.id)) return false;
  // A bestowed Aura has "enchant creature" (CR 702.103b).
  const enchant =
    aura.bestowed === true
      ? BESTOW_ENCHANT
      : getDefByOracleId(ctx, aura.oracleId, aura.name).spellAbility?.targets[0];
  if (enchant === undefined) return undefined;
  return computeTargetOptions(
    ctx,
    enchant,
    aura.controllerId,
    undefined,
    undefined,
    undefined,
    aura.cardId,
    false,
  ).includes(host.id);
}

/**
 * Attach an Aura or Equipment on the battlefield to `host` (CR 701.3a). It doesn't move if it can't
 * legally be attached there (CR 701.3b), and moving to a different object gives it a new
 * timestamp (CR 701.3c, 613.7e). Returns whether it moved.
 */
export function attachPermanent(
  ctx: GameContext,
  attachment: EnginePermanent,
  host: EnginePermanent,
): boolean {
  if (!canAttach(ctx, attachment, host)) return false;
  // An Equipment that lost reconfigure while it was attached stays what that made it only until it
  // moves; one that has it stops being a creature (CR 702.151b).
  const reconfigures = hasReconfigure(ctx, attachment) || attachment.reconfigured === true;
  const formerHost = attachment.attachedTo;
  attachment.attachedTo = host.id;
  if (formerHost !== host.id) noteUnattached(ctx, attachment, formerHost);
  attachment.timestamp = ctx.state.nextTimestamp++;
  if (reconfigures) attachment.reconfigured = true;
  else delete attachment.reconfigured;
  emit(ctx, 'attach', { equipment: attachment.name, to: host.name });
  return true;
}

/**
 * "Whenever this Equipment becomes unattached from a permanent" (Grafted Wargear). A former host
 * that has left the battlefield too can't be sacrificed, so nothing is queued for it.
 */
export function noteUnattached(
  ctx: GameContext,
  attachment: EnginePermanent,
  formerHostId: string | null,
): void {
  const host = ctx.state.battlefield.find((perm) => perm.id === formerHostId);
  if (host !== undefined)
    queueTriggersForEvent(ctx, 'becomesUnattached', [{ permanent: attachment, formerHost: host }]);
}

/** The tokens one "create `count` tokens" event makes, its replacements applied. */
function plannedTokens(
  ctx: GameContext,
  spec: TokenSpec,
  count: number,
  controllerId: PlayerId,
  countIncludesMultiplier: boolean,
  order: readonly string[] | undefined,
): TokenGroup[] {
  if (!countIncludesMultiplier) return planTokenCreation(ctx, spec, count, controllerId, order);
  return withReadScope(ctx, () =>
    replaceTokenEvent(
      [{ spec, count, named: true }],
      tokenReplacementsFor(ctx, controllerId, order).filter(({ kind }) => kind !== 'multiply'),
      defaultTokenReplacement,
    ),
  );
}

/** Create the tokens of one planned event, and queue what sees them. */
function createAsOneEvent(
  ctx: GameContext,
  groups: readonly TokenGroup[],
  controllerId: PlayerId,
  entersTapped: boolean,
): EnginePermanent[] {
  const { created, effects } = createPlannedTokens(ctx, groups, controllerId, entersTapped);
  if (created.length > 0) {
    // A replacement's extra tokens join the same modified creation event (CR 614.1c), so they
    // enter simultaneously with the rest and every observer sees one event. The return value
    // stays the tokens the effect made (doubled, or made instead); callers find the additional
    // tokens on the battlefield.
    queueTokenCreatedEvent(ctx, created);
    queueTriggersForEvent(
      ctx,
      'enters',
      created.map((permanent) => ({ permanent })),
    );
  }
  return effects;
}

/**
 * Create `count` tokens as ONE creation event: each token is a separate object with its own ETB
 * trigger (CR 707.2), but the "one or more tokens would be created" replacements above see a
 * single event and fire once.
 */
export function createTokens(
  ctx: GameContext,
  spec: TokenSpec,
  count: number,
  controllerId: PlayerId,
  entersTapped = false,
  /** `count` already includes the doublers' extra tokens (the caller applied them). */
  countIncludesMultiplier = false,
  /** The CR 616.1 order its controller chose (`chooseTokenReplacementOrder`); else the default. */
  order?: readonly string[],
): EnginePermanent[] {
  if (count <= 0) return [];
  controllerId = tokenCreatorByDefault(ctx, controllerId);
  const groups = plannedTokens(ctx, spec, count, controllerId, countIncludesMultiplier, order);
  return createAsOneEvent(ctx, groups, controllerId, entersTapped);
}

/**
 * What an Aura entering under `controllerId` could be attached to, chosen without targeting
 * (CR 303.4f), though protection still forbids being enchanted by an Aura of that color
 * (CR 702.16d).
 */
export function enchantableHosts(
  ctx: GameContext,
  def: CardDefinition,
  controllerId: PlayerId,
  cardId: CardId,
): ObjectId[] {
  const enchant = def.spellAbility?.targets[0];
  if (enchant === undefined) return [];
  return computeTargetOptions(
    ctx,
    enchant,
    controllerId,
    undefined,
    undefined,
    undefined,
    cardId,
    false,
  ).filter((id) => {
    const host = ctx.state.battlefield.find((perm) => perm.id === id);
    // Attachments are chosen as the batch enters (CR 303.4f). Fellow entrants placed earlier by
    // this implementation were not yet battlefield objects.
    if (host !== undefined && ctx.enteringTogether?.has(host.cardId) === true) return false;
    return host === undefined
      ? !playerProtectedFromSourceOf(ctx, id, controllerId)
      : !hasProtectionFrom(ctx, host, def);
  });
}

function* chooseEnchantHost(
  ctx: GameContext,
  name: string,
  enchant: TargetSpec | undefined,
  controllerId: PlayerId,
  hosts: readonly ObjectId[],
): GameGen<ObjectId> {
  const outcome = yield {
    decisionType: 'general',
    player: controllerId,
    prompt: `${name}: choose ${enchant?.kind === 'player' ? 'a player' : 'a permanent'} to enchant.`,
    options: hosts.map((id) => ({
      type: 'attachAura',
      description: `Enchant ${ctx.state.battlefield.find((p) => p.id === id)?.name ?? id}`,
      payload: id,
    })),
  };
  return hosts[outcome.index] as ObjectId;
}

/**
 * Token copies of an Aura (Yenna, Redtooth Regent): each is put onto the battlefield attached to
 * something its controller chooses (CR 303.4f), or isn't created with nothing to enchant
 * (CR 303.4g).
 */
function* attachedTokenGroups(
  ctx: GameContext,
  groups: readonly TokenGroup[],
  controllerId: PlayerId,
): GameGen<TokenGroup[]> {
  const out: TokenGroup[] = [];
  for (const group of groups) {
    const def = (group.spec as CopyTokenSpec).copyDefinition;
    if (def === undefined || !group.spec.subtypes.includes('Aura')) {
      out.push(group);
      continue;
    }
    const hosts = enchantableHosts(ctx, def, controllerId, '' as CardId);
    if (hosts.length === 0) continue;
    for (let i = 0; i < group.count; i++) {
      const spec: CopyTokenSpec = {
        ...group.spec,
        attachTo: yield* chooseEnchantHost(
          ctx,
          group.spec.name,
          def.spellAbility?.targets[0],
          controllerId,
          hosts,
        ),
      };
      out.push({ ...group, spec, count: 1 });
    }
  }
  return out;
}

/** What each of Crafty Cutpurse's effects that applies to a token under `creator`'s control says. */
const takersFrom = (
  ctx: GameContext,
  creator: PlayerId,
  used: ReadonlySet<object>,
): { playerId: PlayerId; turn: number }[] =>
  (ctx.state.tokenTakers ?? []).filter(
    (one) =>
      one.turn === ctx.state.turnNumber &&
      one.playerId !== creator &&
      !used.has(one) &&
      ctx.state.players.some((player) => player.id === one.playerId && !player.hasLost),
  );

/**
 * Who creates the tokens `creator` would, applied before anything else that changes how they enter
 * (CR 616.1b): the would-be controller picks among several, and each applies once (CR 614.5).
 */
export function* tokenCreatorNow(ctx: GameContext, creator: PlayerId): GameGen<PlayerId> {
  const used = new Set<object>();
  for (;;) {
    const takers = takersFrom(ctx, creator, used);
    if (takers.length === 0) return creator;
    let index = 0;
    if (takers.length > 1)
      index = (yield {
        decisionType: 'general',
        player: creator,
        prompt: 'Several players would take these tokens. Choose whose effect applies first.',
        options: takers.map(({ playerId }) => ({
          type: 'choosePlayer',
          description: `${playerId} creates them`,
        })),
      }).index;
    const taker = takers[index];
    if (taker === undefined) throw new Error('invalid token controller choice');
    used.add(taker);
    creator = taker.playerId;
  }
}

/** "Tokens" made without a choice of whose effect applies first: the earliest does. */
function tokenCreatorByDefault(ctx: GameContext, creator: PlayerId): PlayerId {
  const used = new Set<object>();
  for (;;) {
    const [taker] = takersFrom(ctx, creator, used);
    if (taker === undefined) return creator;
    used.add(taker);
    creator = taker.playerId;
  }
}

/**
 * `createTokens` for a token whose controller chooses something as it enters: what it devours, or
 * what an Aura enchants.
 */
export function* createTokensThatMayDevour(
  ...args: Parameters<typeof createTokens>
): GameGen<EnginePermanent[]> {
  const [ctx, spec, count, creator, entersTapped = false, multiplied = false] = args;
  if (count <= 0) return [];
  const controllerId = yield* tokenCreatorNow(ctx, creator);
  const order = args[6] ?? (yield* chooseTokenReplacementOrder(ctx, spec, count, controllerId));
  const planned = plannedTokens(ctx, spec, count, controllerId, multiplied, order);
  const attached = yield* attachedTokenGroups(ctx, planned, controllerId);
  const groups = yield* devouringTokenGroups(ctx, attached, controllerId);
  return createAsOneEvent(ctx, groups, controllerId, entersTapped);
}

/**
 * The choices a permanent's controller makes as it enters: riot (CR 702.136a) and an as-enters
 * option such as a color or creature type (CR 614.1c), which a token copy makes too (CR 707.5).
 * `def` is absent for a face-down permanent.
 */
function* chooseAsItEnters(
  ctx: GameContext,
  perm: EnginePermanent,
  controllerId: PlayerId,
  def: CardDefinition | undefined,
): GameGen<void> {
  const chars = computeCharacteristics(ctx, perm);
  if (chars.types.includes('Creature') && chars.keywords.includes('riot')) {
    const outcome = yield {
      decisionType: 'general',
      player: controllerId,
      prompt: `Riot choice for ${perm.name}: choose a +1/+1 counter or haste`,
      options: [
        {
          type: 'riotCounter',
          description: `Put a +1/+1 counter on ${perm.name}`,
          payload: perm.id,
        },
        {
          type: 'riotHaste',
          description: `Give ${perm.name} haste until end of turn`,
          payload: perm.id,
        },
      ],
    };
    if (outcome.index === 1) {
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: perm.cardId,
        description: `${perm.name} gains haste until end of turn (Riot)`,
        targetCardIds: [perm.cardId],
        kind: 'grantKeyword',
        keyword: 'haste',
        timestamp: ctx.state.nextTimestamp++,
      });
      emit(ctx, 'grantKeyword', { source: 'Riot', target: perm.name, keyword: 'haste' });
    } else {
      const count = yield* chooseCounterReplacementOrder(
        ctx,
        perm.controllerId,
        perm.name,
        '+1/+1',
        1,
        counterReplacementsFor(ctx, perm, '+1/+1'),
      );
      perm.counters['+1/+1'] = (perm.counters['+1/+1'] ?? 0) + count;
      emit(ctx, 'putCounter', { target: perm.name, counter: '+1/+1', count });
    }
  }

  // "Enters with your choice of a trample counter or a menace counter on it" (CR 614.1c).
  const kinds = chars.loseAbilities ? undefined : def?.entersWithCounterOfChoice;
  if (kinds !== undefined && kinds.length > 0) {
    const outcome = yield {
      decisionType: 'general',
      player: controllerId,
      prompt: `${perm.name}: choose the counter it enters with`,
      options: kinds.map((kind) => ({
        type: 'chooseOption',
        description: `Enter with ${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind} counter`,
      })),
    };
    const kind = kinds[outcome.index] ?? kinds[0]!;
    const count = yield* chooseCounterReplacementOrder(
      ctx,
      perm.controllerId,
      perm.name,
      kind,
      1,
      counterReplacementsFor(ctx, perm, kind),
    );
    setCounterCount(perm.counters, kind, counterCount(perm.counters, kind) + count);
    emit(ctx, 'putCounter', { target: perm.name, counter: kind, count });
  }

  // As-enters modal choice (CR 614.1c), e.g. Caged Sun's color or Frontier Siege's mode.
  // Resolved here, before anything else can observe the permanent, so nothing built on
  // `chosenOption` can ever run before it exists.
  if (def?.entersChoosingOption !== undefined) {
    const { prompt, domain } = def.entersChoosingOption;
    const options =
      domain === 'creatureType'
        ? creatureTypeChoicesFor(ctx, controllerId)
        : (def.entersChoosingOption.options ?? []);
    if (options.length === 0) {
      // Nothing to choose from — a Cavern of Souls in a deck with no creatures at all. The
      // permanent still enters; it simply never records a choice, and every "of the chosen
      // type" clause reading `chosenOption` correctly matches nothing.
      debug(ctx, 'decision', `${perm.name}: no options for as-enters choice, skipping`);
    } else {
      const outcome = yield {
        decisionType: 'general',
        player: controllerId,
        prompt: `${perm.name}: ${prompt}`,
        // No `payload` — resolved by `outcome.index` below, and `o.key` (e.g. "Khans", "red")
        // is not an on-screen object id. Setting it as payload would make `interactionFor`
        // treat this as "click the board object with this id," which nothing on the board has,
        // stranding the choice unreachable for a human player (the same bug class as
        // `searchLibrary`'s raw card-id payloads).
        options: options.map((o) => ({ type: 'chooseOption', description: o.label })),
      };
      const chosen = options[outcome.index]?.key;
      if (chosen !== undefined) perm.chosenOption = chosen;
    }
  }

  // "Enters with a fellowship counter on it for each creature you control of the chosen type"
  // (Banner of Kinship): part of the same entry, counted once the type is known.
  const byChoice = chars.loseAbilities ? undefined : def?.entersWithCountersAfterChoice;
  const scope = {
    controllerId: perm.controllerId,
    sourceCardId: perm.cardId,
    notYetEntered: new Set([...(ctx.enteringTogether ?? []), perm.cardId]),
  };
  const chosenTotals = Object.entries(byChoice ?? {}).map(
    ([counter, value]) => [counter, evaluateValueIn(ctx, value, scope)] as const,
  );
  // "As this creature enters, roll X d6" (Neverwinter Hydra).
  const dice = chars.loseAbilities ? undefined : def?.entersWithDiceTotal;
  if (dice !== undefined) {
    const count = evaluateValueIn(ctx, dice.dice, { ...scope, x: perm.announcedX ?? 0 });
    const rolls = rollDice(ctx, perm.controllerId, perm.name, count, dice.sides);
    chosenTotals.push([dice.counter, rolls.reduce((sum, roll) => sum + roll, 0)]);
  }
  for (const [counter, amount] of chosenTotals) {
    if (amount <= 0) continue;
    const count = yield* chooseCounterReplacementOrder(
      ctx,
      perm.controllerId,
      perm.name,
      counter,
      amount,
      counterReplacementsFor(ctx, perm, counter),
    );
    setCounterCount(perm.counters, counter, counterCount(perm.counters, counter) + count);
    emit(ctx, 'putCounter', { target: perm.name, counter, count });
  }
}

/** Multiple players create tokens simultaneously (CR 101.4), with ownership per creator. */
export function* createTokensForPlayers(
  ctx: GameContext,
  spec: TokenSpec,
  count: number,
  creators: readonly PlayerId[],
): GameGen<EnginePermanent[]> {
  return yield* createTokenGroups(
    ctx,
    [...new Set(creators)].map((id) => ({ id, tokens: [{ spec, count }] })),
  );
}

/** `chooseEnteringCounterTotals` for every token of a planned creation event, in order. */
function* choosePlannedCounterTotals(
  ctx: GameContext,
  groups: readonly TokenGroup[],
  controllerId: PlayerId,
): GameGen<(Record<string, number> | undefined)[]> {
  const totals: (Record<string, number> | undefined)[] = [];
  if (!counterOrderMayMatter(ctx)) return totals;
  for (const { spec, count, withCounters } of groups)
    for (let i = 0; i < count; i++) {
      // A probe object only: the real token takes its ids when it is created.
      const { nextObjectNum } = ctx.state;
      const { stub } = tokenObject(ctx, spec, controllerId);
      ctx.state.nextObjectNum = nextObjectNum;
      totals.push(
        yield* chooseEnteringCounterTotals(
          ctx,
          stub,
          controllerId,
          false,
          withMoreCounters(withCounters, (spec as CopyTokenSpec).entryCounters),
        ),
      );
    }
  return totals;
}

/** `groups` with each token that has devour in a group of its own, entering with its counters. */
function* devouringTokenGroups(
  ctx: GameContext,
  groups: readonly TokenGroup[],
  controllerId: PlayerId,
): GameGen<TokenGroup[]> {
  const out: TokenGroup[] = [];
  for (const group of groups) {
    const copied = (group.spec as CopyTokenSpec).copyDefinition;
    if (
      (group.spec.devour ?? copied?.devour) === undefined &&
      copied?.entersTakingCounters !== true
    ) {
      out.push(group);
      continue;
    }
    const { nextObjectNum } = ctx.state;
    const { stub } = tokenObject(ctx, group.spec, controllerId);
    ctx.state.nextObjectNum = nextObjectNum;
    for (let i = 0; i < group.count; i++)
      out.push({
        ...group,
        count: 1,
        withCounters: withMoreCounters(
          group.withCounters,
          yield* devoursAsItEnters(ctx, stub, controllerId),
        ),
      });
  }
  return out;
}

/**
 * One creation event in which each creator makes their own tokens, which may differ ("For each
 * creature destroyed this way, its controller creates …", "for each token you control, create a
 * token that's a copy of it"). Every token enters simultaneously, and a "one or more tokens would
 * be created" replacement sees each creator's tokens as one event (CR 111.1, 614.1a). Each creator,
 * in the order given, first orders the replacements to their own event (CR 616.1).
 */
export function* createTokenGroups(
  ctx: GameContext,
  creators: readonly {
    id: PlayerId;
    tokens: readonly {
      spec: TokenSpec;
      count: number;
      multiplied?: true;
      withCounters?: Record<string, number>;
    }[];
  }[],
  tapped = false,
): GameGen<EnginePermanent[]> {
  const orders = new Map<PlayerId, string[]>();
  const living: (typeof creators)[number][] = [];
  for (const { id, tokens } of creators) {
    if (!ctx.state.players.some((player) => player.id === id && !player.hasLost)) continue;
    const creator = yield* tokenCreatorNow(ctx, id);
    const same = living.findIndex((one) => one.id === creator);
    // One player's tokens are one group, whoever would have created them.
    if (same >= 0 && creator !== id)
      living[same] = { id: creator, tokens: [...(living[same]?.tokens ?? []), ...tokens] };
    else living.push({ id: creator, tokens });
  }
  const groupsOf = (tokens: (typeof creators)[number]['tokens']): TokenGroup[] =>
    tokens.filter(({ count }) => count > 0).map((token) => ({ ...token, named: true }));
  for (const { id, tokens } of living)
    orders.set(id, yield* chooseTokenEventOrder(ctx, groupsOf(tokens), id));
  // Read every creator's multiplier before any token enters. All entries precede any ETB or
  // token-created observation, including additional tokens from the existing replacements.
  const planned = living.map(({ id, tokens }) => ({
    id,
    groups: withReadScope(ctx, () =>
      planTokenCreationIn(ctx, groupsOf(tokens), id, orders.get(id)),
    ),
  }));
  const plans: typeof planned = [];
  for (const { id, groups } of planned)
    plans.push({ id, groups: yield* devouringTokenGroups(ctx, groups, id) });
  // Each token's controller orders its entering-counter replacements before any token enters.
  const totals: (Record<string, number> | undefined)[][] = [];
  for (const { id, groups } of plans)
    totals.push(yield* choosePlannedCounterTotals(ctx, groups, id));
  const created: EnginePermanent[] = [];
  // Every creator's tokens enter together (CR 614.12), as within `createPlannedTokens`.
  const outer = ctx.enteringTogether;
  try {
    for (const [index, plan] of plans.entries()) {
      const made = createPlannedTokens(ctx, plan.groups, plan.id, tapped, totals[index]).created;
      created.push(...made);
      ctx.enteringTogether = new Set([
        ...(ctx.enteringTogether ?? []),
        ...made.map((permanent) => permanent.cardId),
      ]);
    }
  } finally {
    if (outer === undefined) delete ctx.enteringTogether;
    else ctx.enteringTogether = outer;
  }
  if (created.length === 0) return created;
  // Before anything can observe the entry (CR 707.5): a copy of Adaptive Automaton names a type.
  for (const permanent of created)
    yield* chooseAsItEnters(
      ctx,
      permanent,
      permanent.controllerId,
      copiableDefinition(ctx, permanent),
    );
  queueTokenCreatedEvent(ctx, created);
  queueTriggersForEvent(
    ctx,
    'enters',
    created.map((permanent) => ({ permanent })),
  );
  return created;
}

/** The Incubator double-faced token (CR 111.10i, 701.53). Its faces are fixed, so one spec serves. */
const INCUBATOR: CopyTokenSpec = (() => {
  const text = '{2}: Transform this token.';
  const activatedAbilities: ActivatedAbility[] = [
    {
      costs: [
        {
          kind: 'mana',
          cost: parseManaCost('{2}' as ManaCostString).cost as ParsedManaCost,
        },
      ],
      timing: 'any',
      ability: {
        kind: 'activated',
        targets: [],
        effects: [{ op: 'transformSelf' }],
        description: text,
      },
    },
  ];
  const face = {
    hasUnsupportedCost: false,
    manaCost: null,
    supertypes: [],
    colors: [],
    loyalty: null,
    defense: null,
    keywords: [],
    manaAbilities: [],
    entersTapped: false,
    triggers: [],
    staticEffects: [],
    ruleStatics: [],
  };
  const front = {
    name: 'Incubator',
    typeLine: 'Token Artifact — Incubator',
    types: ['Artifact'],
    subtypes: ['Incubator'],
    power: null,
    toughness: null,
  };
  return {
    ...front,
    colors: [],
    activatedAbilities,
    oracleText: text,
    copyDefinition: {
      ...face,
      ...front,
      oracleId: 'token:incubator' as OracleId,
      colorIdentity: [],
      activatedAbilities,
      spellAbility: null,
      modeled: true,
      unmodeledReasons: [],
      backFace: {
        ...face,
        name: 'Phyrexian Token',
        typeLine: 'Token Artifact Creature — Phyrexian',
        types: ['Artifact', 'Creature'],
        subtypes: ['Phyrexian'],
        power: 0,
        toughness: 0,
        oracleText: '',
        frontOracleText: text,
        manaCostText: null,
        frontManaCostText: null,
        activatedAbilities: [],
      },
    },
  };
})();

/** "Incubate N" (CR 701.53a), once: the token enters with the counters, or with none for 0. */
export function* incubate(ctx: GameContext, controllerId: PlayerId, n: number): GameGen<void> {
  yield* createTokenGroups(ctx, [
    {
      id: controllerId,
      tokens: [{ spec: INCUBATOR, count: 1, ...(n > 0 ? { withCounters: { '+1/+1': n } } : {}) }],
    },
  ]);
}

/**
 * The token spec for "a copy of `<permanent>`" (CR 707.2).
 *
 * Reads the PRINTED definition, never `computeCharacteristics`: copiable values exclude
 * everything layers 4–7 did to the original, so a copy of a Dragon wearing +3/+3 is a plain
 * Dragon. Reading current characteristics here is the subtle way to make Miirym generate a
 * snowballing board that the printed rules do not.
 */
export function tokenSpecCopying(
  ctx: GameContext,
  perm: EnginePermanent,
  exceptNonLegendary: boolean,
): CopyTokenSpec {
  const def = copiableDefinition(ctx, perm);
  const printed = getDefByOracleId(ctx, perm.copyOriginal?.oracleId ?? perm.oracleId, perm.name);
  let copyDefinition = def;
  if (!perm.faceDown && printed.backFace !== undefined) {
    const front = copiableDefinition(ctx, { ...perm, transformed: false });
    const back = copiableDefinition(ctx, { ...perm, transformed: true });
    const {
      name,
      typeLine,
      manaCost,
      hasUnsupportedCost,
      supertypes,
      types,
      subtypes,
      colors,
      power,
      toughness,
      loyalty,
      defense,
      keywords,
      ward,
      protectionFrom,
      manaAbilities,
      activatedAbilities,
      entersTapped,
      entersTappedUnless,
      entersWithCounters,
      triggers,
      staticEffects,
      ruleStatics,
      cantBlock,
      cantBeBlocked,
    } = back;
    // eslint-disable-next-line no-restricted-syntax -- wraps the copied permanent's back face (see below); the selector sees the nested face's fields
    copyDefinition = {
      ...front,
      // eslint-disable-next-line no-restricted-syntax -- the copied permanent's own back face (CR 707.2), read from its definition; not a catalog token
      backFace: {
        name,
        typeLine,
        manaCost,
        hasUnsupportedCost,
        supertypes,
        types,
        subtypes,
        colors,
        power,
        toughness,
        loyalty,
        defense,
        keywords,
        manaAbilities,
        activatedAbilities,
        entersTapped,
        triggers,
        staticEffects,
        ruleStatics,
        ...(ward !== undefined ? { ward } : {}),
        ...(protectionFrom !== undefined ? { protectionFrom } : {}),
        ...(entersTappedUnless !== undefined ? { entersTappedUnless } : {}),
        ...(entersWithCounters !== undefined ? { entersWithCounters } : {}),
        ...(cantBlock !== undefined ? { cantBlock } : {}),
        ...(cantBeBlocked !== undefined ? { cantBeBlocked } : {}),
        oracleText: perm.copyOriginal ? perm.oracleText : printed.backFace.oracleText,
        manaCostText: perm.copyOriginal ? perm.manaCost : printed.backFace.manaCostText,
        frontOracleText: perm.copyOriginal ? perm.oracleText : printed.backFace.frontOracleText,
        frontManaCostText: perm.copyOriginal ? perm.manaCost : printed.backFace.frontManaCostText,
      },
    };
  }
  // eslint-disable-next-line no-restricted-syntax -- a copy token takes its characteristics from the permanent it copies (CR 707.2), not from the catalog
  const spec: CopyTokenSpec = {
    copyDefinition,
    oracleText: perm.faceDown ? '' : perm.oracleText,
    imageFace: copyImageFace(ctx, perm),
    ...(exceptNonLegendary ? { removeSupertypes: ['Legendary'] } : {}),
    startsTransformed: !perm.faceDown && printed.backFace !== undefined && perm.transformed,
    name: def.name,
    // The type LINE is display text, but it is also what `registerTokenDef` keys on, so the
    // exception has to be applied to both or a non-legendary copy shares a definition with a
    // legendary one.
    typeLine: exceptNonLegendary ? def.typeLine.replace(/^Legendary /, '') : def.typeLine,
    supertypes: exceptNonLegendary
      ? def.supertypes.filter((t) => t !== 'Legendary')
      : def.supertypes,
    types: def.types,
    subtypes: def.subtypes,
    colors: def.colors,
    power: def.power,
    toughness: def.toughness,
    keywords: def.keywords,
    triggers: def.triggers,
    manaAbilities: def.manaAbilities,
    activatedAbilities: def.activatedAbilities,
    // The active face's cost is displayed; double-faced tokens retain the front cost in their
    // definition for mana value (CR 707.8a, 202.3b).
    manaCost: def.manaCost,
    manaCostText: perm.faceDown ? null : perm.manaCost,
  };
  return spec;
}

/** Runtime copy metadata, produced only by the engine, never authored card IR. */
export interface CopyTokenSpec extends TokenSpec {
  copyDefinition?: CardDefinition;
  oracleText?: string;
  startsTransformed?: boolean;
  removeSupertypes?: string[];
  imageFace?: 'front' | 'back';
  /** "Except it enters with an additional +1/+1 counter on it" (Littjara Mirrorlake). */
  entryCounters?: Record<string, number>;
  /** What a token copy of an Aura enters attached to (CR 303.4f). */
  attachTo?: ObjectId;
}

/** The printing image follows the copied face, rather than the copying card's physical face. */
export function copyImageFace(ctx: GameContext, perm: EnginePermanent): 'front' | 'back' {
  if (perm.faceDown) return 'front';
  const def = ctx.defs.get(perm.oracleId);
  if (def?.backFace !== undefined) return perm.transformed ? 'back' : 'front';
  if (perm.copyImageFace !== undefined) return perm.copyImageFace;
  return perm.face === 'back' ? 'back' : 'front';
}

/** Layer-1 values only: counters, attachments and later continuous effects never enter a copy. */
export function copiableDefinition(ctx: GameContext, perm: EnginePermanent): CardDefinition {
  const def = selectedPermanentDefinition(
    getDefByOracleId(ctx, perm.oracleId, perm.name),
    perm.face,
    perm.unlockedDoors,
  );
  const face = perm.transformed ? def.backFace : undefined;
  const faceValues =
    face === undefined
      ? undefined
      : (() => {
          const {
            oracleText: _text,
            manaCostText: _cost,
            frontOracleText: _frontText,
            frontManaCostText: _frontCost,
            ...values
          } = face;
          return values;
        })();
  let result: CardDefinition =
    faceValues === undefined
      ? { ...def }
      : {
          ...faceValues,
          oracleId: def.oracleId,
          ...(def.scryfallId !== undefined ? { scryfallId: def.scryfallId } : {}),
          colorIdentity: def.colorIdentity,
          spellAbility: null,
          modeled: def.modeled,
          unmodeledReasons: def.unmodeledReasons,
        };
  delete result.backFace;
  delete result.alternativeCasts;
  if (perm.faceDown) {
    result = {
      oracleId: def.oracleId,
      name: '',
      typeLine: 'Creature',
      supertypes: [],
      types: ['Creature'],
      subtypes: [],
      colors: [],
      colorIdentity: [],
      manaCost: null,
      hasUnsupportedCost: false,
      power: 2,
      toughness: 2,
      loyalty: null,
      defense: null,
      keywords: [],
      manaAbilities: [],
      activatedAbilities: [],
      entersTapped: false,
      spellAbility: null,
      triggers: [],
      staticEffects: [],
      ruleStatics: [],
      modeled: true,
      unmodeledReasons: [],
    };
  } else {
    result.types = [...new Set([...result.types, ...(perm.copyAddTypes ?? [])])];
    result.subtypes = [...new Set([...result.subtypes, ...(perm.copyAddSubtypes ?? [])])];
    result.keywords = [...new Set([...result.keywords, ...(perm.copyAddKeywords ?? [])])];
    result.triggers = [...result.triggers, ...(perm.copyAddTriggers ?? [])];
    result.supertypes = [
      ...new Set([
        ...result.supertypes.filter((type) => !perm.copyRemoveSupertypes?.includes(type)),
        ...(perm.copyAddSupertypes ?? []),
      ]),
    ];
    result.name = perm.copyNameOverride ?? result.name;
  }
  return result;
}

function internCopyDefinition(ctx: GameContext, def: CardDefinition): OracleId {
  const { oracleId: _id, scryfallId: _printing, ...values } = def;
  const oracleId = `copy:${JSON.stringify(values)}` as OracleId;
  if (!ctx.defs.has(oracleId))
    ctx.defs.set(
      oracleId,
      assertValidModeledDefinition({
        ...values,
        ...(def.scryfallId !== undefined ? { scryfallId: def.scryfallId } : {}),
        oracleId,
      }),
    );
  return oracleId;
}

/**
 * One object's participation in an event: the permanent, plus whatever the event knows about
 * it that the board does not. Combat damage is the reason this is a record rather than a bare
 * permanent — "create that many Treasure tokens" needs the amount *this* creature dealt.
 */
export interface TriggerEventSubject {
  permanent: EnginePermanent;
  /** Damage this object dealt in the event (`dealsCombatDamageToPlayer`). */
  amount?: number;
  /** Player involved in this event (the defender for attacks/combat damage). */
  playerId?: PlayerId | undefined;
  /**
   * The controller of the spell/ability that caused this event — "becomes the target of a
   * spell or ability AN OPPONENT controls" (Thunderbreak Regent) needs to compare this against
   * the watching permanent's own controller, which nothing else in `TriggerEventSubject` names.
   */
  sourceControllerId?: PlayerId;
  /** `becomesTargeted`: whether a spell or an ability made this permanent a target. */
  targetingKind?: 'spell' | 'ability';
  /** `becomesTargeted`: the targeting spell is an instant or sorcery. */
  targetingInstantOrSorcery?: true;
  /** `becomesTargeted`: its controller's first targeting of it this turn (Valiant). */
  firstTargetingByControllerThisTurn?: true;
  /** `becomesTargeted`: anyone's first targeting of it this turn (Kira, Great Glass-Spinner). */
  firstTargetingThisTurn?: true;
  /** `becomesTargeted`: the spell or ability on the stack that targets it. */
  targetingStackId?: ObjectId;
  /** `blocks`: the attacking creature this blocker blocked; `blockedByCreature`: the blocker. */
  blockedObjectId?: ObjectId;
  /** A `blocks` event for a further creature the same blocker blocks (CR 509.3a, 509.3b). */
  additionalBlock?: true;
  /** `leavesBattlefield`: the zone this permanent went to. */
  toZone?: Zone;
  /** `countersPut`: the counter kinds this placement put on the permanent. */
  counterKinds?: readonly string[];
  /** `countersPut`: each kind's count before and after this placement, for chapter crossings. */
  counterCounts?: Readonly<Record<string, { before: number; after: number }>>;
  /** `becomesTapped`: it was tapped to activate a mana ability. */
  forMana?: true;
  /** `dealsCombatDamageToCreature`: the creature that was dealt the damage. */
  damaged?: EnginePermanent;
  /** `dealtDamage`: the damage was noncombat damage. */
  noncombat?: true;
  /** `dealtDamage`: how much of it was more than lethal (CR 120.10). */
  excess?: number;
  /** A "deals damage" event: this object dealt combat damage to a player in it. */
  combatDamageToPlayer?: true;
  /**
   * `enchantedPlayerAttacked`: the creatures whose attack caused the event, which is told from the
   * Aura's side.
   */
  attackers?: readonly EnginePermanent[];
  /** `becomesUnattached`: what it was attached to. */
  formerHost?: EnginePermanent;
}

/**
 * "One or more" cards discarded, or put into a graveyard, by one instruction are one event (CR
 * 603.2c), though the engine moves them one at a time. When this ability already triggered on an
 * earlier card of the same instruction, count the new ones there instead of triggering again.
 */
function coalesceTrigger(
  ctx: GameContext,
  source: EnginePermanent,
  ability: Ability,
  count: number,
  eventPlayerId?: PlayerId,
  /** The new cards, for an ability that acts on the event's cards. */
  cardIds: readonly ObjectId[] = [],
): boolean {
  const earlier = ctx.state.pendingTriggers.filter(
    (pending) =>
      pending.sourceObjectId === source.id &&
      pending.ability === ability &&
      pending.instructionNum === (ctx.state.instructionNum ?? 0) &&
      (eventPlayerId === undefined || pending.scope?.eventPlayerId === eventPlayerId),
  );
  for (const pending of earlier)
    pending.scope = {
      ...pending.scope,
      triggerCount: (pending.scope?.triggerCount ?? 0) + count,
      ...(pending.scope?.eventGroupIds === undefined
        ? {}
        : { eventGroupIds: [...pending.scope.eventGroupIds, ...cardIds] }),
    };
  return earlier.length > 0;
}

/** Madness and "put it onto the battlefield instead" both apply: its owner chooses (CR 616.1). */
function* choosesToEnter(card: EngineCardObject, playerId: PlayerId): GameGen<boolean> {
  const outcome = yield {
    decisionType: 'general',
    player: playerId,
    prompt: `${card.name} is discarded. Choose which replacement to apply.`,
    options: [
      { type: 'chooseOption', description: `Put ${card.name} onto the battlefield` },
      { type: 'chooseOption', description: `Exile ${card.name} (madness)` },
    ],
  };
  return outcome.index === 0;
}

/** Discard is an action, including when a replacement changes the card's destination. */
export function* discardCard(
  ctx: GameContext,
  card: EngineCardObject,
  playerId: PlayerId,
  cause: 'effect' | 'cost' | 'cyclingCost' | 'cleanup' = 'effect',
  /** The X announced for the cycling cost, which its own "when you cycle this card" reads. */
  cyclingX?: number,
): GameGen<boolean> {
  if (!ctx.state.players.find((player) => player.id === playerId)?.hand.includes(card))
    throw new Error("discard requires a card in that player's hand");
  let hidden = false;
  /** Nephalia Academy: it goes to the library revealed, so its characteristics are known. */
  let revealedToTop = false;
  if (
    cause === 'effect' &&
    gatherRuleStatics(ctx).some(
      (entry) =>
        entry.controllerId === playerId && entry.static.kind === 'effectDiscardMayGoToLibraryTop',
    )
  ) {
    const choice = yield {
      decisionType: 'general',
      player: playerId,
      prompt: 'Library of Leng: put the discarded card on top of your library?',
      options: [
        { type: 'discardToLibrary', description: 'Put it on top of your library' },
        { type: 'discardNormally', description: 'Discard it normally' },
      ],
    };
    hidden = choice.index === 0;
  }
  const causingPlayer = ctx.resolvingControllerId;
  const opponentCaused =
    cause === 'effect' && causingPlayer !== undefined && causingPlayer !== playerId;
  if (
    !hidden &&
    opponentCaused &&
    gatherRuleStatics(ctx).some(
      (entry) =>
        entry.controllerId === playerId && entry.static.kind === 'opponentDiscardMayGoToLibraryTop',
    )
  ) {
    const choice = yield {
      decisionType: 'general',
      player: playerId,
      prompt: `${card.name}: reveal it and put it on top of your library instead?`,
      options: [
        { type: 'discardToLibrary', description: `Reveal ${card.name} and put it on top` },
        { type: 'discardNormally', description: 'Discard it normally' },
      ],
    };
    if (choice.index === 0) {
      revealedToTop = true;
      emit(
        ctx,
        'revealCard',
        { player: playerId, name: card.name, source: card.name, reason: 'put on top of library' },
        playerId,
      );
    }
  }
  emit(
    ctx,
    'discard',
    { player: playerId, ...(hidden ? {} : { name: card.name }), cardId: card.cardId },
    playerId,
  );
  const discardingPlayer = playerById(ctx, playerId);
  discardingPlayer.discardedCardsThisTurn = (discardingPlayer.discardedCardsThisTurn ?? 0) + 1;
  const cycledBefore = discardingPlayer.cycledThisTurn ?? [];
  if (cause === 'cyclingCost') {
    discardingPlayer.cycledThisTurn = [...cycledBefore, card.cardId];
    const cycled = (discardingPlayer.cycledThisGame ??= {});
    cycled[card.name] = (cycled[card.name] ?? 0) + 1;
  }
  for (const source of ctx.state.battlefield) {
    for (const ability of triggersOf(ctx, source)) {
      const spec = ability.trigger;
      if (spec?.when !== 'discardsCard') continue;
      if (spec.cycled === true && cause !== 'cyclingCost') continue;
      if (spec.hasMadness === true && (hidden || madnessCostsOf(ctx, card).length === 0)) continue;
      if (spec.player === 'you' && playerId !== source.controllerId) continue;
      if (spec.player === 'opponent' && playerId === source.controllerId) continue;
      const from: SelectorSource = {
        cardId: source.cardId,
        objectId: source.id,
        controllerId: source.controllerId,
      };
      if (spec.filter !== undefined) {
        // CR 701.9c: a discard into a hidden zone has undefined characteristics.
        const matchesHiddenIdentity = (filter: Selector): boolean => {
          if (filter.kind === 'other') return source.cardId !== card.cardId;
          if (filter.kind === 'self') return source.cardId === card.cardId;
          if (filter.kind === 'allOf') return filter.of.every(matchesHiddenIdentity);
          if (filter.kind === 'anyOf') return filter.of.some(matchesHiddenIdentity);
          return false;
        };
        if (
          hidden
            ? !matchesHiddenIdentity(spec.filter)
            : !selectMatches(cardZoneCandidate(ctx, card, playerId), spec.filter, from)
        )
          continue;
      }
      if (
        spec.condition !== undefined &&
        !evaluateCondition(ctx, spec.condition, { ...from, eventPlayerId: playerId })
      )
        continue;
      if (
        spec.firstCycleThisTurn === true &&
        cycledBefore.some((cardId) => cardId !== source.cardId)
      )
        continue;
      if (spec.aggregate === true && coalesceTrigger(ctx, source, ability, 1, playerId)) continue;
      for (let copy = 0; copy <= additionalTypedTriggerCopies(ctx, source); copy++) {
        ctx.state.pendingTriggers.push({
          controllerId: source.controllerId,
          sourceCardId: source.cardId,
          sourceObjectId: source.id,
          sourceOracleId: source.oracleId,
          sourceName: source.name,
          ability,
          triggerObjectCardId: card.cardId,
          scope: {
            eventPlayerId: playerId,
            eventObjectId: card.id,
            ...(spec.aggregate === true ? { triggerCount: 1 } : {}),
          },
          ...(spec.aggregate === true ? { instructionNum: ctx.state.instructionNum ?? 0 } : {}),
        });
      }
    }
  }
  // Madness (CR 702.35a): "If a player would discard this card, that player discards it, but
  // exiles it instead of putting it into their graveyard." It is still a discard.
  const toLibrary = hidden || revealedToTop;
  const madness = toLibrary
    ? undefined
    : yield* chooseKeywordCost(card, card.ownerId, 'madness', madnessCostsOf(ctx, card));
  // "If a spell or ability an opponent controls causes you to discard this card, put it onto the
  // battlefield instead" (Wilt-Leaf Liege).
  const enters =
    !toLibrary &&
    opponentCaused &&
    ctx.defs.get(card.oracleId)?.opponentDiscardToBattlefield === true &&
    (madness === undefined || (yield* choosesToEnter(card, playerId)));
  const discarded = yield* moveObject(
    ctx,
    card,
    enters
      ? { zone: 'battlefield', controllerId: playerId }
      : toLibrary
        ? { zone: 'library', libraryPosition: 'top' }
        : madness !== undefined
          ? { zone: 'exile' }
          : { zone: 'graveyard' },
  );
  if (discarded !== null && discarded.zone === 'graveyard')
    (discarded as EngineCardObject).discardedTurn = ctx.state.turnNumber;
  if (!hidden && discarded !== null) {
    for (const trigger of ctx.state.pendingTriggers) {
      if (trigger.scope?.eventObjectId === card.id)
        trigger.scope.eventObjectDestinationId = discarded.id;
    }
  }
  // "When you cycle this card" (CR 702.29c) and "When you discard this card" (Edgar's Awakening)
  // trigger from whatever zone the card went to.
  if (discarded !== null) {
    const def = ctx.defs.get(card.oracleId);
    for (const ability of def?.triggers ?? []) {
      const spec = ability.trigger;
      if (spec?.when !== 'discardsCard' || spec.filter?.kind !== 'self') continue;
      if (spec.cycled === true && cause !== 'cyclingCost') continue;
      ctx.state.pendingTriggers.push({
        controllerId: playerId,
        sourceCardId: discarded.cardId,
        sourceObjectId: discarded.id,
        sourceOracleId: card.oracleId,
        sourceName: card.name,
        ability,
        triggerObjectCardId: discarded.cardId,
        scope: {
          eventPlayerId: playerId,
          eventObjectId: discarded.id,
          ...(cyclingX === undefined ? {} : { x: cyclingX }),
        },
      });
    }
  }
  if (madness !== undefined && discarded !== null && discarded.zone === 'exile') {
    emit(ctx, 'madnessExiled', { player: card.ownerId, name: card.name }, card.ownerId);
    // "When this card is exiled this way, its owner may cast it": the owner controls the trigger.
    ctx.state.pendingTriggers.push({
      controllerId: card.ownerId,
      sourceCardId: card.cardId,
      sourceOracleId: card.oracleId,
      sourceName: card.name,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'madnessCast', cost: madness }],
        description: `Madness ${manaCostTextOf(madness)} — cast it for its madness cost`,
      },
      scope: { triggerObjectId: discarded.id },
    });
  }
  return !hidden;
}

/**
 * "If you do, it gains …" (Serra Paragon, The Eighth Doctor): the permanent a land play or spell
 * became has it for as long as it's this object.
 */
export function applyPermanentGains(
  ctx: GameContext,
  perm: EnginePermanent,
  gains: PermanentGains,
): void {
  if ('exileIfLeaves' in gains) {
    perm.exileIfLeavesBattlefield = true;
    return;
  }
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: perm.cardId,
    description: `${perm.name} gained an ability`,
    targetCardIds: [perm.cardId],
    targetObjectIds: [perm.id],
    kind: 'changeCharacteristics',
    changes: [{ op: { layer: 6, addTrigger: gains.addTrigger } }],
    duration: 'permanent',
    timestamp: ctx.state.nextTimestamp++,
  });
}

/** Which of a card's madness or miracle costs applies, picked by its owner when it has several. */
export function* chooseKeywordCost(
  card: EngineCardObject,
  playerId: PlayerId,
  keyword: 'madness' | 'miracle',
  costs: readonly ParsedManaCost[],
): GameGen<ParsedManaCost | undefined> {
  if (costs.length < 2) return costs[0];
  const outcome = yield {
    decisionType: 'general',
    player: playerId,
    prompt: `${card.name} has ${keyword} more than once: choose the one to use.`,
    options: costs.map((cost) => ({
      type: 'chooseOption',
      description: `Use ${keyword} ${manaCostTextOf(cost)}`,
    })),
  };
  return costs[outcome.index];
}

/**
 * Vanishing (CR 702.63a): "When the last time counter is removed from this permanent, sacrifice
 * it." Call after removing time counters from `perm`, with how many it had before; each instance
 * of vanishing triggers separately (702.63c). A permanent that lost its abilities has none.
 */
export function queueVanishingSacrifice(
  ctx: GameContext,
  perm: EnginePermanent,
  timeCountersBefore: number,
): void {
  if (timeCountersBefore <= 0 || counterCount(perm.counters, 'time') > 0) return;
  // A face-down permanent has no abilities (CR 708.2), so its printed vanishing does nothing.
  if (perm.faceDown === true) return;
  const instances = ctx.defs.get(perm.oracleId)?.vanishing ?? 0;
  if (instances <= 0 || computeCharacteristics(ctx, perm).loseAbilities === true) return;
  // Each instance triggers, and trigger multipliers (Roaming Throne) copy each.
  const copies = instances * (1 + additionalTypedTriggerCopies(ctx, perm));
  for (let index = 0; index < copies; index++) {
    ctx.state.pendingTriggers.push({
      controllerId: perm.controllerId,
      sourceCardId: perm.cardId,
      sourceOracleId: perm.oracleId,
      sourceName: perm.name,
      sourceObjectId: perm.id,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'sacrifice', target: 'source' }],
        description: 'Vanishing — the last time counter was removed, sacrifice it',
      },
    });
  }
}

/**
 * Number of additional times `source`'s triggered ability fires because of Harmonic Prodigy
 * effects. Computed once for the original event, so copied triggers never recursively copy.
 */
export function additionalTypedTriggerCopies(ctx: GameContext, source: EnginePermanent): number {
  return harmonicCopies(ctx, source) + additionalTriggerTimes(ctx, source);
}

/** "It triggers an additional time" statics (Annie Joins Up, Roaming Throne), one each. */
function additionalTriggerTimes(ctx: GameContext, source: EnginePermanent): number {
  let copies = 0;
  for (const { static: rule, sourceCardId, controllerId } of gatherRuleStatics(ctx)) {
    if (rule.kind !== 'triggerAdditionalTime' || controllerId !== source.controllerId) continue;
    if (rule.excludesSelf === true && sourceCardId === source.cardId) continue;
    const amplifier = ctx.state.battlefield.find((perm) => perm.cardId === sourceCardId);
    const from: SelectorSource = {
      cardId: sourceCardId,
      controllerId,
      ...(amplifier?.chosenOption === undefined ? {} : { chosenOption: amplifier.chosenOption }),
    };
    if (matchesSelector(ctx, source, rule.filter, from)) copies++;
  }
  return copies;
}

/** What an extra-trigger static matches: the permanent or spell its event happened to. */
type EventCause = { permanent: EnginePermanent } | { candidate: SelectorCandidate };

/**
 * How many additional times `source`'s ability triggers because of what caused the event (Yarok,
 * Panharmonicon, Teysa Karlov, Isshin): one for each such static `source`'s controller controls
 * that matches one of `causes`. `departed` are permanents leaving the battlefield in this same
 * event, which still look back at it (CR 603.10a).
 */
function additionalEventTriggerCopies(
  ctx: GameContext,
  source: EnginePermanent,
  event: DoubledTriggerEvent,
  causes: readonly EventCause[],
  departed: readonly EnginePermanent[] = [],
): number {
  const statics: { rule: RuleStatic; from: SelectorSource }[] = [];
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.controllerId !== source.controllerId) continue;
    statics.push({
      rule: entry.static,
      from: { cardId: entry.sourceCardId, controllerId: entry.controllerId },
    });
  }
  for (const perm of departed) {
    if (perm.controllerId !== source.controllerId) continue;
    for (const rule of functioningRuleStatics(ctx, perm))
      statics.push({ rule, from: { cardId: perm.cardId, controllerId: perm.controllerId } });
  }
  return statics.filter(({ rule, from }) => {
    if (rule.kind !== 'triggerAdditionalOnEvent' || rule.event !== event) return false;
    const subject = rule.filter;
    // Only "you casting or copying" names a player: the spell must be this static's controller's.
    if (event === 'castsOrCopiesSpell')
      return causes.some(
        (cause) =>
          'candidate' in cause &&
          cause.candidate.controllerId === from.controllerId &&
          (subject === undefined || selectMatches(cause.candidate, subject, from)),
      );
    if (event === 'drawsCard') return true;
    return causes.some(
      (cause) =>
        subject === undefined ||
        ('candidate' in cause
          ? selectMatches(cause.candidate, subject, from)
          : matchesSelector(ctx, cause.permanent, subject, from)),
    );
  }).length;
}

/** The rule statics `perm` has now or, once it has left, had as it last existed. */
function functioningRuleStatics(ctx: GameContext, perm: EnginePermanent): readonly RuleStatic[] {
  if (
    perm.faceDown ||
    (perm.lastKnownFacts?.loseAbilities ?? computeCharacteristics(ctx, perm).loseAbilities)
  )
    return [];
  const def = selectedPermanentDefinition(
    getDefByOracleId(ctx, perm.oracleId, perm.name),
    perm.face,
    perm.unlockedDoors,
  );
  return perm.transformed && def.backFace !== undefined
    ? def.backFace.ruleStatics
    : def.ruleStatics;
}

/** The extra firings an object event gives one of `source`'s abilities (`doubledEventOf`). */
function additionalObjectEventCopies(
  ctx: GameContext,
  source: EnginePermanent,
  when: ObjectTriggerWhen,
  group: readonly TriggerEventSubject[],
  departed: readonly EnginePermanent[],
): number {
  const doubled = doubledEventOf(when, group);
  return doubled === null || doubled.causes.length === 0
    ? 0
    : additionalEventTriggerCopies(
        ctx,
        source,
        doubled.event,
        doubled.causes.map((permanent) => ({ permanent })),
        doubled.event === 'dies' ? departed : [],
      );
}

/**
 * The event an extra-trigger static would name for this trigger event, and the objects that took
 * part in it. A creature that leaves the battlefield by dying is dying (Teysa Karlov's ruling),
 * and only damage a creature really dealt to a player counts as that (Felix Five-Boots).
 */
function doubledEventOf(
  when: ObjectTriggerWhen,
  group: readonly TriggerEventSubject[],
): { event: DoubledTriggerEvent; causes: EnginePermanent[] } | null {
  const permanents = (subjects: readonly TriggerEventSubject[]): EnginePermanent[] =>
    subjects.map((subject) => subject.permanent);
  switch (when) {
    case 'enters':
    case 'dies':
    case 'attacks':
    case 'dealsCombatDamageToPlayer':
      return { event: when, causes: permanents(group) };
    case 'enchantedPlayerAttacked':
      return { event: 'attacks', causes: group.flatMap((subject) => subject.attackers ?? []) };
    case 'leavesBattlefield':
      return {
        event: 'dies',
        causes: permanents(group.filter((subject) => subject.toZone === 'graveyard')),
      };
    case 'dealsCombatDamageToPlayerOrPlaneswalker':
    case 'dealsCombatDamage':
    case 'dealsDamage':
    case 'dealsDamageToPlayer':
    case 'dealsDamageToOpponent':
      return {
        event: 'dealsCombatDamageToPlayer',
        causes: permanents(group.filter((subject) => subject.combatDamageToPlayer === true)),
      };
    default:
      return null;
  }
}

function harmonicCopies(ctx: GameContext, source: EnginePermanent): number {
  const sourceSubtypes = computeCharacteristics(ctx, source).subtypes;
  const isShaman = sourceSubtypes.includes('Shaman');
  const isWizard = sourceSubtypes.includes('Wizard');
  if (!isShaman && !isWizard) return 0;

  return ctx.state.battlefield.filter((amplifier) => {
    if (amplifier.controllerId !== source.controllerId) return false;
    const hasEffect =
      ctx.defs
        .get(amplifier.oracleId)
        ?.ruleStatics.some((rule) => rule.kind === 'triggerAdditionalForShamanOrOtherWizard') ??
      false;
    if (!hasEffect) return false;
    return isShaman || (isWizard && source.cardId !== amplifier.cardId);
  }).length;
}

/**
 * "When ~ is put into a graveyard from anywhere, …" (Worldspine Wurm): the card's own ability, which
 * triggers from the graveyard it went to (CR 113.6k), under its owner's control. A token is no
 * card, and what the permanent was on the battlefield doesn't matter.
 */
function queueOwnGraveyardEntry(ctx: GameContext, cards: readonly EngineCardObject[]): void {
  for (const card of cards)
    for (const ability of ctx.defs.get(card.oracleId)?.triggers ?? []) {
      const spec = ability.trigger;
      if (spec?.when !== 'putIntoGraveyardFromAnywhere' || spec.subject.kind !== 'self') continue;
      if (spec.fromAnyOrigin !== true) continue;
      ctx.state.pendingTriggers.push({
        controllerId: card.ownerId,
        sourceCardId: card.cardId,
        sourceObjectId: card.id,
        sourceOracleId: card.oracleId,
        sourceName: card.name,
        ability,
      });
    }
}

/**
 * Queue the narrow non-battlefield card-transition events used by Syr Konrad. These are card
 * events rather than permanent events, so they match printed card characteristics directly and
 * intentionally scan only battlefield sources.
 *
 * Leaving a graveyard looks back in time (CR 603.10a): a permanent that this same event put onto
 * the battlefield was not there to see it, so its new object ids are passed in `enteredIds`.
 */
function queueCardZoneTriggers(
  ctx: GameContext,
  when: 'putIntoGraveyardFromAnywhere' | 'leavesGraveyard',
  cards: EngineCardObject[],
  enteredIds: readonly string[] = [],
  fromBattlefield = false,
  departureFacts: ReadonlyMap<string, ObjectFacts> = new Map(),
  /** The zone the cards came from, when they all came from one. */
  origin?: Zone,
): void {
  // A read scope: the scan only queues triggers, so it digests the board once, not per source.
  withReadScope(ctx, () => {
    const sources = ctx.state.battlefield.filter((source) => !enteredIds.includes(source.id));
    if (when === 'putIntoGraveyardFromAnywhere') queueOwnGraveyardEntry(ctx, cards);
    const hasWatcher = sources.some((source) =>
      triggersOf(ctx, source).some((ability) => ability.trigger?.when === when),
    );
    if (!hasWatcher) return;
    for (const source of sources) {
      for (const [abilityIndex, ability] of triggersOf(ctx, source).entries()) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== when || !('subject' in spec)) continue;
        if (fromBattlefield && spec.fromAnyOrigin !== true) continue;
        if ('cardFrom' in spec && spec.cardFrom !== undefined && spec.cardFrom !== origin) continue;
        const from: SelectorSource = {
          cardId: source.cardId,
          objectId: source.id,
          ...(source.lastKnownFacts === undefined ? {} : { sourceFacts: source.lastKnownFacts }),
          controllerId: source.controllerId,
          // "Of the chosen type" (Kindred Discovery, Vanquisher's Banner): the watcher's own choice.
          ...(source.chosenOption !== undefined ? { chosenOption: source.chosenOption } : {}),
          sourceName: source.name,
          attachedToCardId:
            source.attachedTo === null
              ? null
              : (ctx.state.battlefield.find((perm) => perm.id === source.attachedTo)?.cardId ??
                null),
        };
        const matched = cards.filter((card) => {
          // "From anywhere" triggers inspect the post-event battlefield (unlike dies).
          // The dying object's characteristics still come from before it left.
          if (fromBattlefield) {
            const facts = departureFacts.get(card.cardId);
            if (facts === undefined)
              throw new Error('engine bug: missing graveyard departure facts');
            if (
              gatherRuleStatics(ctx).some(
                (entry) =>
                  entry.static.kind === 'suppressObjectTriggers' &&
                  entry.static.events.includes('dies') &&
                  selectMatches(facts.candidate, entry.static.filter, {
                    cardId: entry.sourceCardId,
                    controllerId: entry.controllerId,
                  }),
              )
            )
              return false;
          }
          // The cards of one instruction are put there at once, though they move one by one.
          const landsAt = ctx.state.turnHistory?.landCardToGraveyardAt?.[card.ownerId];
          if (
            'firstLandsThisTurn' in spec &&
            spec.firstLandsThisTurn === true &&
            landsAt !== undefined &&
            landsAt !== (ctx.state.instructionNum ?? 0)
          )
            return false;
          const candidate = cardZoneCandidate(ctx, card, card.ownerId);
          return spec.subject.kind === 'self'
            ? source.cardId === card.cardId
            : selectMatches(candidate, spec.subject.selector, from);
        });
        if (matched.length === 0) continue;
        const firings = spec.aggregate === true ? [matched] : matched.map((card) => [card]);
        for (const firing of firings) {
          const first = firing[0] as EngineCardObject;
          // The engine moves the cards of one mill one at a time; they are put there at once.
          const joins = spec.aggregate === true && when === 'putIntoGraveyardFromAnywhere';
          const cardIds = firing.map((card) => card.id);
          if (joins && coalesceTrigger(ctx, source, ability, firing.length, undefined, cardIds))
            continue;
          if (
            [spec.eventCondition, spec.condition].some(
              (condition) =>
                condition !== undefined &&
                !evaluateCondition(ctx, condition, {
                  ...from,
                  triggerObjectCardId: first.cardId,
                }),
            )
          ) {
            continue;
          }
          // "This ability triggers only once each turn" (Crawling Infestation): additional
          // copies are capped too (CR 603.2d), as in `queueObjectEventTriggers`.
          const once = spec.oncePerTurn === true;
          if (once) {
            if (source.triggeredOnceThisTurn?.includes(abilityIndex) === true) break;
            source.triggeredOnceThisTurn = [...(source.triggeredOnceThisTurn ?? []), abilityIndex];
          }
          // "Put into a graveyard from anywhere" seen on a permanent that died: a creature dying.
          const died = fromBattlefield
            ? firing.map((card) => ({ candidate: departureFacts.get(card.cardId)!.candidate }))
            : [];
          const copies = once
            ? 1
            : 1 +
              additionalTypedTriggerCopies(ctx, source) +
              (died.length === 0 ? 0 : additionalEventTriggerCopies(ctx, source, 'dies', died));
          for (let copy = 0; copy < copies; copy++) {
            ctx.state.pendingTriggers.push({
              controllerId: source.controllerId,
              sourceCardId: source.cardId,
              sourceObjectId: source.id,
              sourceOracleId: source.oracleId,
              sourceName: source.name,
              ability,
              ...(spec.subject.kind === 'self' ? {} : { triggerObjectCardId: first.cardId }),
              scope: {
                ...(spec.subject.kind === 'self' ? {} : { eventObjectId: first.id }),
                ...(spec.aggregate === true ? { triggerCount: firing.length } : {}),
                ...(ability.effects.some(
                  (effect) => effect.op === 'graveyardEventCardsToBattlefield',
                )
                  ? { eventGroupIds: cardIds }
                  : {}),
                ...(ability.effects.some((effect) => effect.op === 'becomeCopyOfEventCard')
                  ? {
                      cardsThatLeft: firing.map(({ oracleId, name, oracleText, manaCost }) => ({
                        oracleId,
                        name,
                        oracleText,
                        manaCost,
                      })),
                    }
                  : {}),
                // "The greatest mana value among those cards" (Amzu), wherever they went.
                ...(when === 'leavesGraveyard' &&
                spec.aggregate === true &&
                ability.effects.some((effect) => effect.op === 'putCountersOnCreatedTokens')
                  ? {
                      x: Math.max(
                        ...firing.map(
                          (card) => cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0,
                        ),
                      ),
                    }
                  : {}),
              },
              ...(joins ? { instructionNum: ctx.state.instructionNum ?? 0 } : {}),
            });
            debug(ctx, 'stack', `${when} trigger queued: ${source.name}`);
          }
        }
      }
    }
  });
}

/**
 * Queue every ability that triggers on this event (CR 603.3b).
 *
 * Two vantage points, one mechanism. A subject's OWN abilities fire on `{kind:'self'}`; every
 * other battlefield permanent's abilities fire if their selector matches a subject ("whenever
 * a Dragon you control attacks"). So this scans the whole battlefield, not just the objects the
 * event happened to.
 *
 * It takes a LIST of subjects because some events are genuinely simultaneous — all attackers are
 * declared at once (CR 508.1), all combat damage is dealt at once (CR 510.2) — and an aggregate
 * trigger has to see the whole set to know its count. Non-aggregate triggers still fire once per
 * matching subject, so passing a one-element list reproduces the old per-object behavior exactly.
 *
 * Everything is read from *current* characteristics. For a `dies` event the permanent has
 * already left, so that is last-known information — continuous effects from other permanents
 * still applied to it, and that is what decides whether it had the trigger at all.
 */
export function queueTriggersForEvent(
  ctx: GameContext,
  when: ObjectTriggerWhen,
  subjects: TriggerEventSubject[],
): void {
  if (when === 'enters' && subjects.length > 0) applyAttachedControl(ctx);
  // Queueing changes only the pending triggers, which no layer reads (`withReadScope`).
  const queuedBefore = ctx.state.pendingTriggers.length;
  withReadScope(ctx, () => queueObjectEventTriggers(ctx, when, subjects));
  if (when === 'enters' && ctx.state.pendingTriggers.length > queuedBefore)
    watchEnteringTriggers(ctx, ctx.state.pendingTriggers.slice(queuedBefore));
  if (when === 'countersPut') notePutCounters(ctx, subjects);
  // After the scope above has closed: noting who put the counters changes what a layer can read.
  if (when === 'enters') {
    const placed = enteredWithCounters(subjects);
    if (placed.length > 0) queueTriggersForEvent(ctx, 'countersPut', placed);
  }
}

/** "Whenever a permanent entering causes a triggered ability to trigger" (Strict Proctor). */
function watchEnteringTriggers(ctx: GameContext, caused: readonly PendingTrigger[]): void {
  const watchedBy = ctx.state.battlefield.flatMap((perm) =>
    triggersOf(ctx, perm)
      .filter((ability) => ability.trigger?.when === 'enteringCausesTrigger')
      .map((ability): PendingTrigger => ({
        controllerId: perm.controllerId,
        sourceCardId: perm.cardId,
        sourceObjectId: perm.id,
        sourceOracleId: perm.oracleId,
        sourceName: perm.name,
        ability,
      })),
  );
  if (watchedBy.length > 0) for (const trigger of caused) trigger.watchedBy = watchedBy;
}

/**
 * A permanent that enters with counters has had them put on it (CR 122.6), by its controller
 * unless an effect says otherwise (CR 122.6a): one placement for each entering permanent.
 */
function enteredWithCounters(subjects: TriggerEventSubject[]): TriggerEventSubject[] {
  return subjects.flatMap((subject) => {
    const counterKinds = Object.entries(subject.permanent.counters)
      .filter(([, count]) => count > 0)
      .map(([counter]) => counter);
    if (counterKinds.length === 0) return [];
    return [
      {
        permanent: subject.permanent,
        playerId: subject.permanent.controllerId,
        counterKinds,
        counterCounts: Object.fromEntries(
          counterKinds.map((counter) => [
            counter,
            { before: 0, after: subject.permanent.counters[counter] ?? 0 },
          ]),
        ),
      },
    ];
  });
}

/**
 * A permanent that has left, as it last existed, for an event that still happens to it: a creature
 * whose own connive ability resolves after it left still connives (CR 701.50b).
 */
export function departedPermanent(facts: ObjectFacts): EnginePermanent {
  return {
    id: facts.objectId as ObjectId,
    cardId: facts.candidate.cardId as EnginePermanent['cardId'],
    oracleId: facts.oracleId as EnginePermanent['oracleId'],
    name: facts.name ?? '',
    ownerId: facts.candidate.ownerId as PlayerId,
    controllerId: facts.candidate.controllerId as PlayerId,
    zone: 'battlefield',
    isToken: facts.candidate.isToken === true,
    isCommander: false,
    transformed: false,
    tapped: facts.tapped,
    power: facts.power,
    toughness: facts.toughness,
    damageMarked: 0,
    counters: facts.counters,
    statuses: [],
    summoningSick: false,
    attachedTo: null,
    attacking: null,
    attackingPlaneswalker: null,
    lastKnownFacts: facts,
  } as unknown as EnginePermanent;
}

/** Remember who put a counter on a creature this turn (Lasting Tarfire). */
/** Whether anything in this game watches counters like All Will Be One, per definition count. */
const counterWatched = new WeakMap<object, { size: number; watched: boolean }>();

/**
 * `playerId` put `amount` counters on a permanent or player (CR 122.6). All that one event puts
 * there, of any kinds and from any number of sources, is one trigger: toxic creatures dealing
 * combat damage to a player together are.
 */
export function notePutsCounters(
  ctx: GameContext,
  playerId: PlayerId,
  putOn: string,
  amount: number,
): void {
  if (amount <= 0) return;
  let known = counterWatched.get(ctx.defs);
  if (known?.size !== ctx.defs.size) {
    known = {
      size: ctx.defs.size,
      watched: [...ctx.defs.values()].some((def) =>
        def.triggers.some((ability) => ability.trigger?.when === 'putsCounters'),
      ),
    };
    counterWatched.set(ctx.defs, known);
  }
  if (!known.watched) return;
  const earlier = ctx.state.pendingTriggers.filter(
    (pending) =>
      pending.countersPutOn === putOn &&
      pending.scope?.eventPlayerId === playerId &&
      pending.instructionNum === (ctx.state.instructionNum ?? 0),
  );
  for (const pending of earlier)
    pending.scope = {
      ...pending.scope,
      damageDealt: (pending.scope?.damageDealt ?? 0) + amount,
    };
  if (earlier.length === 0)
    queuePlayerTriggersForEvent(
      ctx,
      'putsCounters',
      playerId,
      amount,
      undefined,
      undefined,
      undefined,
      undefined,
      { putOn },
    );
}

function notePutCounters(ctx: GameContext, subjects: TriggerEventSubject[]): void {
  for (const { permanent, playerId, counterCounts } of subjects)
    if (playerId !== undefined)
      notePutsCounters(
        ctx,
        playerId,
        permanent.id,
        Object.values(counterCounts ?? {}).reduce(
          (sum, { before, after }) => sum + Math.max(0, after - before),
          0,
        ),
      );
  for (const { permanent, playerId, counterKinds, counterCounts } of subjects) {
    if (
      playerId !== undefined &&
      counterKinds?.includes('+1/+1') === true &&
      permanent.plusCountersPutByThisTurn?.includes(playerId) !== true
    )
      (permanent.plusCountersPutByThisTurn ??= []).push(playerId);
    const plus = counterCounts?.['+1/+1'];
    if (
      plus !== undefined &&
      playerId !== undefined &&
      permanent.controllerId === playerId &&
      computeCharacteristics(ctx, permanent).types.includes('Creature')
    ) {
      const put = ((ctx.state.turnHistory ??= {}).plusCountersOnOwnCreatures ??= {});
      put[playerId] = (put[playerId] ?? 0) + Math.max(0, plus.after - plus.before);
    }
    if (playerId === undefined || ctx.state.putCounterOnCreatureThisTurn?.includes(playerId))
      continue;
    if (computeCharacteristics(ctx, permanent).types.includes('Creature'))
      (ctx.state.putCounterOnCreatureThisTurn ??= []).push(playerId);
  }
}

function queueObjectEventTriggers(
  ctx: GameContext,
  when: ObjectTriggerWhen,
  subjects: TriggerEventSubject[],
): void {
  assertTriggerEventFamily(when, 'object');
  if (subjects.length === 0) return;
  const finalChapters: TriggerEventSubject[] = [];
  if (when === 'becomesTapped')
    for (const { permanent } of subjects)
      permanent.timesTappedThisTurn = (permanent.timesTappedThisTurn ?? 0) + 1;

  // A dying permanent is gone from the battlefield but is still an ability source for its own
  // "when this dies" trigger, so it has to be added back as a candidate source.
  // Conniving is not a departure, so a creature that has left can't watch its own (CR 603.10).
  const missing = subjects
    .map((s) => s.permanent)
    .filter(
      (perm) =>
        when !== 'connives' &&
        when !== 'explores' &&
        !ctx.state.battlefield.some((p) => p.cardId === perm.cardId),
    );
  const sources = [...ctx.state.battlefield, ...missing];
  if (when === 'enters' || when === 'dies') {
    const suppressors = sources.flatMap((source) =>
      functioningRuleStatics(ctx, source)
        .filter((rule) => rule.kind === 'suppressObjectTriggers' && rule.events.includes(when))
        .map((rule) => ({ rule, source })),
    );
    subjects = subjects.filter(
      (subject) =>
        !suppressors.some(
          ({ rule, source }) =>
            rule.kind === 'suppressObjectTriggers' &&
            selectMatches(
              subject.permanent.lastKnownFacts?.candidate ??
                candidateOf(ctx, subject.permanent, computeCharacteristics(ctx, subject.permanent)),
              rule.filter,
              { cardId: source.cardId, controllerId: source.controllerId },
            ),
        ),
    );
  }

  for (const source of sources) {
    for (const [abilityIndex, ability] of triggersOf(ctx, source).entries()) {
      const spec = ability.trigger;
      if (spec === undefined || spec.when !== when) continue;
      // A graveyard-only ability does not function on the battlefield (CR 112.6).
      if (ability.functionsInGraveyard === true) continue;

      const from: SelectorSource = {
        cardId: source.cardId,
        objectId: source.id,
        ...(source.lastKnownFacts === undefined ? {} : { sourceFacts: source.lastKnownFacts }),
        controllerId: source.controllerId,
        // "Of the chosen type" (Kindred Discovery, Vanquisher's Banner): the watcher's own choice.
        ...(source.chosenOption !== undefined ? { chosenOption: source.chosenOption } : {}),
        sourceName: source.name,
        // "Whenever a creature enchanted player controls dies" (a Curse).
        ...(ctx.state.players.some((player) => player.id === source.attachedTo)
          ? { enchantedPlayerId: source.attachedTo as string }
          : {}),
        // "When enchanted creature dies" looks back (CR 603.10a): the dying permanent has left
        // the battlefield, but the Aura is still attached to it until state-based actions run.
        attachedToCardId:
          source.attachedTo === null
            ? null
            : (sources.find((perm) => perm.id === source.attachedTo)?.cardId ?? null),
      };
      const matched = subjects.filter((s) => {
        // "an opponent controls" (Thunderbreak Regent) — the watcher's own targeting spells
        // and abilities never qualify, regardless of what the subject selector matches.
        // "Becomes the target of a spell" (Goldspan Dragon) is any player's spell, and only a
        // spell (CR 115.10).
        if (when === 'becomesTargeted') {
          const by = 'targetedBy' in spec ? spec.targetedBy : undefined;
          const yours = s.sourceControllerId === source.controllerId;
          if (by === 'anySpell') {
            if (s.targetingKind !== 'spell') return false;
          } else if (by === 'instantOrSorcerySpell') {
            if (s.targetingInstantOrSorcery !== true) return false;
          } else if (by === 'anySpellOrAbility') {
            // Any player's spell or ability.
          } else if (by === 'yourSpellOrAbility') {
            if (!yours) return false;
          } else if (by === 'yourAbility') {
            if (!yours || s.targetingKind !== 'ability') return false;
          } else if (by === 'yourSpell') {
            if (!yours || s.targetingKind !== 'spell') return false;
          } else if (by === 'opponentSpell') {
            if (yours || s.targetingKind !== 'spell') return false;
          } else if (by === 'anyFirstTimeEachTurn') {
            if (s.firstTargetingThisTurn !== true) return false;
          } else if ('targetedBy' in spec && spec.targetedBy === 'yoursFirstTimeEachTurn') {
            if (s.sourceControllerId !== source.controllerId) return false;
            if (s.firstTargetingByControllerThisTurn !== true) return false;
          } else if (s.sourceControllerId === source.controllerId) return false;
        }
        if (!matchesEntryRestrictions(spec, s.permanent, source.controllerId)) return false;
        if ('leavesTo' in spec && spec.leavesTo !== undefined) {
          if (!spec.leavesTo.some((zone) => zone === s.toZone)) return false;
        }
        if (
          'counter' in spec &&
          spec.counter !== undefined &&
          !(s.counterKinds ?? []).includes(spec.counter)
        )
          return false;
        if ('chapter' in spec && spec.chapter !== undefined) {
          const lore = s.counterCounts?.['lore'];
          if (lore === undefined || lore.before >= spec.chapter || lore.after < spec.chapter)
            return false;
        }
        if ('byYou' in spec && spec.byYou === true && s.playerId !== source.controllerId)
          return false;
        // "deals damage to an opponent" (Curiosity): an opponent of the watching ability's
        // controller, whoever controls the creature that dealt it.
        if (when === 'dealsDamageToOpponent' && s.playerId === source.controllerId) return false;
        if ('toYou' in spec && spec.toYou === true && s.playerId !== source.controllerId)
          return false;
        if ('toPlayerId' in spec && spec.toPlayerId !== undefined && s.playerId !== spec.toPlayerId)
          return false;
        if ('toOpponent' in spec && spec.toOpponent === true && s.playerId === source.controllerId)
          return false;
        if ('toEnchantedPlayer' in spec && spec.toEnchantedPlayer === true) {
          const enchanted = source.attachedTo;
          if (enchanted === null || (s.playerId as string | undefined) !== (enchanted as string))
            return false;
        }
        if ('forMana' in spec && spec.forMana === true && s.forMana !== true) return false;
        if ('byOpponent' in spec && spec.byOpponent === true && s.playerId === source.controllerId)
          return false;
        if (
          'damagedIsBlocking' in spec &&
          spec.damagedIsBlocking === true &&
          s.damaged?.blocking == null
        )
          return false;
        if ('noncombat' in spec && spec.noncombat === true && s.noncombat !== true) return false;
        if ('combat' in spec && spec.combat === true && s.noncombat === true) return false;
        if ('excess' in spec && spec.excess === true && (s.excess ?? 0) <= 0) return false;
        if ('opposingKeyword' in spec && spec.opposingKeyword !== undefined) {
          const other = ctx.state.battlefield.find((perm) => perm.id === s.blockedObjectId);
          if (
            other === undefined ||
            !computeCharacteristics(ctx, other).keywords.includes(spec.opposingKeyword)
          )
            return false;
        }
        if ('blockerWithoutKeyword' in spec && spec.blockerWithoutKeyword !== undefined) {
          const blocker = ctx.state.battlefield.find((perm) => perm.id === s.blockedObjectId);
          if (
            blocker === undefined ||
            computeCharacteristics(ctx, blocker).keywords.includes(spec.blockerWithoutKeyword)
          )
            return false;
        }
        if (
          'damagedBySourceThisTurn' in spec &&
          spec.damagedBySourceThisTurn === true &&
          s.permanent.damagedByThisTurn?.includes(source.id) !== true
        )
          return false;
        if (
          'damagedBy' in spec &&
          spec.damagedBy !== undefined &&
          s.permanent.damagedByFactsThisTurn?.some((dealer) =>
            selectMatches(dealer, spec.damagedBy as Selector, from),
          ) !== true
        )
          return false;
        // "attacks alone" (CR 506.5): the declared set is this one creature.
        if ('alone' in spec && spec.alone === true && subjects.length !== 1) return false;
        // "Attacks for the first time each turn" (Aurelia): its declaration as an attacker has
        // already been counted, so the first one is count 1.
        if (
          'firstAttackThisTurn' in spec &&
          spec.firstAttackThisTurn === true &&
          (s.permanent.timesAttackedThisTurn ?? 0) !== 1
        )
          return false;
        if (
          'firstCrewThisTurn' in spec &&
          spec.firstCrewThisTurn === true &&
          ctx.state.turnHistory?.timesCrewed?.[s.permanent.id] !== 1
        )
          return false;
        // "Becomes tapped for the first time during each of your turns" (Tale of Katara and Toph):
        // this tap is already counted, and "your" is the controller of the creature that has it.
        if (
          'firstTapOnYourTurn' in spec &&
          spec.firstTapOnYourTurn === true &&
          (s.permanent.timesTappedThisTurn !== 1 ||
            ctx.state.currentTurnPlayer !== source.controllerId)
        )
          return false;
        // "The first time +1/+1 counters have been put on that permanent this turn": who put them is
        // noted once this event has been queued.
        if (
          'firstTimeThisTurn' in spec &&
          spec.firstTimeThisTurn === true &&
          (s.permanent.plusCountersPutByThisTurn?.length ?? 0) > 0
        )
          return false;
        // "Attacks a player" (Guild Artisan): not one of their planeswalkers.
        if (
          'attacksPlayer' in spec &&
          spec.attacksPlayer === true &&
          s.permanent.attackingPlaneswalker !== null
        )
          return false;
        // "...attack an opponent" (Firkraag) is about attacking the player; a creature attacking
        // only a planeswalker of theirs isn't attacking that opponent.
        if (
          when === 'attacks' &&
          spec.aggregate === 'byEventPlayer' &&
          s.permanent.attackingPlaneswalker !== null
        )
          return false;
        return spec.subject.kind === 'self'
          ? source.cardId === s.permanent.cardId
          : matchesSelector(ctx, s.permanent, spec.subject.selector, from);
      });
      if (matched.length === 0) continue;

      // Aggregate triggers can either combine the whole event or combine separately for each
      // player involved in it ("one or more ... attack an opponent"). For `attacks`, `playerId`
      // on each subject is the ATTACKER (Breena, Combat Calligrapher: "that attacking player" —
      // non-aggregate, one firing per creature, so this is unambiguous). `byEventPlayer` grouping
      // is a different vantage point: "one or more Dragons you control attack an opponent" reads
      // per DEFENDER — one shared firing per opponent attacked, targeting/eventPlayer bound to
      // that opponent (Firkraag, Cunning Instigator) — so only this branch swaps in the
      // defender (`permanent.attacking`) instead of the attacker.
      const byEventPlayerKey = (s: TriggerEventSubject): PlayerId | undefined =>
        when === 'attacks' ? (s.permanent.attacking ?? undefined) : s.playerId;
      const grouped: TriggerEventSubject[][] =
        spec.aggregate === true
          ? [matched]
          : spec.aggregate === 'byEventPlayer'
            ? [
                ...new Map(
                  matched.map((s) => [
                    byEventPlayerKey(s),
                    matched.filter((other) => byEventPlayerKey(other) === byEventPlayerKey(s)),
                  ]),
                ).values(),
              ]
            : matched.map((s) => [s]);
      // Battalion: the other creatures declared as attackers alongside this one (CR 508.1).
      if (
        'withOtherAttackers' in spec &&
        spec.withOtherAttackers !== undefined &&
        subjects.filter((subject) => subject.permanent.id !== source.id).length <
          spec.withOtherAttackers
      )
        continue;
      // "if none of them were cast or no mana was spent to cast them" — judged over the firing.
      const firings =
        'entersWithoutManaSpentToCast' in spec && spec.entersWithoutManaSpentToCast === true
          ? grouped.filter((group) =>
              group.every((subject) => (subject.permanent.manaSpentToCast ?? 0) === 0),
            )
          : 'perCounter' in spec && spec.perCounter === true && spec.counter !== undefined
            ? // "Whenever a -1/-1 counter is put on a creature": two at once trigger it twice.
              grouped.flatMap((group) => {
                const put = group[0]?.counterCounts?.[spec.counter as string];
                return Array<TriggerEventSubject[]>(
                  Math.max(0, (put?.after ?? 0) - (put?.before ?? 0)),
                ).fill(group);
              })
            : grouped;

      // Doubling by the event's cause is decided per firing: in a simultaneous batch, Panharmonicon
      // doubles only a firing for an entering artifact or creature, not one for a land beside it.
      const typedCopies = additionalTypedTriggerCopies(ctx, source);
      for (const group of firings) {
        const additional =
          typedCopies + additionalObjectEventCopies(ctx, source, when, group, missing);
        for (let copy = 0; copy <= additional; copy++) {
          const first = group[0] as TriggerEventSubject;
          // The object the ability's "that creature" names.
          const opposing =
            'objectIsOpposing' in spec && spec.objectIsOpposing === true
              ? ctx.state.battlefield.find((perm) => perm.id === first.blockedObjectId)
              : undefined;
          const eventObject =
            opposing !== undefined
              ? opposing
              : first.formerHost !== undefined
                ? first.formerHost
                : 'objectIsDamaged' in spec &&
                    spec.objectIsDamaged === true &&
                    first.damaged !== undefined
                  ? first.damaged
                  : spec.subject.kind === 'self'
                    ? undefined
                    : first.permanent;
          const eventPlayerId =
            'defendingPlayerIsEventPlayer' in spec &&
            spec.defendingPlayerIsEventPlayer === true &&
            first.permanent.attacking !== null
              ? first.permanent.attacking
              : 'attackingPlayerIsEventPlayer' in spec && spec.attackingPlayerIsEventPlayer === true
                ? first.playerId
                : // "That creature's controller" (Dingus Staff): the dying permanent's controller
                  // as it last existed on the battlefield (CR 603.10a).
                  // "That player", for a sacrifice, is who sacrificed it: only its controller can.
                  (spec.when === 'sacrificed' && readsEventPlayer(ability)) ||
                    ('subjectControllerIsEventPlayer' in spec &&
                      spec.subjectControllerIsEventPlayer === true)
                  ? first.permanent.controllerId
                  : spec.aggregate === 'byEventPlayer'
                    ? byEventPlayerKey(first)
                    : first.playerId;
          // Attack qualifications are checked once at the event. A genuine intervening-if
          // is also checked here, then checked again on resolution (CR 603.4).
          if (
            [spec.eventCondition, spec.condition].some(
              (condition) =>
                condition !== undefined &&
                !evaluateCondition(ctx, condition, {
                  ...from,
                  ...(eventPlayerId === undefined ? {} : { eventPlayerId }),
                  ...eventObjectScope(ctx, first.permanent),
                  ...(spec.subject.kind === 'self'
                    ? {}
                    : { triggerObjectCardId: first.permanent.cardId }),
                }),
            )
          ) {
            debug(ctx, 'stack', `trigger not queued: ${source.name} — condition false at event`);
            continue;
          }
          // "Whenever ~ blocks" triggers once however many creatures it blocks; only "blocks a
          // creature" abilities, which use the blocked creature, trigger for each (CR 509.3a-b).
          if (
            first.additionalBlock === true &&
            !('objectIsOpposing' in spec && spec.objectIsOpposing === true) &&
            !ability.effects.some((effect) => effect.op === 'returnBlockedCreatureAtEndOfCombat')
          )
            continue;
          // "This ability triggers only once each turn": the object's first firing this turn is
          // the only one, even within one simultaneous event. An effect that makes it trigger
          // additional times only raises how many times it would trigger (CR 603.2d); the
          // once-each-turn limit then caps that count at one (XMage and Forge agree).
          if ('oncePerTurn' in spec && spec.oncePerTurn === true) {
            if (copy > 0) break;
            if (source.triggeredOnceThisTurn?.includes(abilityIndex) === true) break;
            source.triggeredOnceThisTurn = [...(source.triggeredOnceThisTurn ?? []), abilityIndex];
          }
          const amounts = group
            .filter((s) => s.amount !== undefined)
            .map((s) =>
              'excess' in spec && spec.excess === true ? { ...s, amount: s.excess ?? 0 } : s,
            );
          const scope: TriggerScope = {
            ...(spec.aggregate === undefined
              ? {}
              : {
                  triggerCount:
                    'countPlayers' in spec && spec.countPlayers === true
                      ? new Set(group.map(({ playerId }) => playerId)).size
                      : group.length,
                }),
            ...(spec.aggregate !== undefined && readsEventGroup(ability)
              ? { eventGroupIds: group.map((subject) => subject.permanent.id) }
              : {}),
            ...(eventPlayerId !== undefined ? { eventPlayerId } : {}),
            ...(first.blockedObjectId !== undefined
              ? { blockedObjectId: first.blockedObjectId }
              : {}),
            ...(eventObject === undefined ? {} : eventObjectScope(ctx, eventObject)),
            // "…the player or planeswalker that creature is attacking" (Raid Bombardment): fixed
            // as the ability triggers, so it holds after the attacker leaves (card ruling).
            ...(when === 'attacks' &&
            first.permanent.attacking !== null &&
            ability.effects.some(
              (effect) =>
                effect.op === 'dealDamageToAttackedDefender' ||
                (effect.op === 'tapAnyNumberThen' &&
                  effect.then.some((then) => then.op === 'dealDamageToAttackedDefender')),
            )
              ? {
                  attackDefender: {
                    playerId: first.permanent.attacking,
                    ...(first.permanent.attackingPlaneswalker === null
                      ? {}
                      : { planeswalkerId: first.permanent.attackingPlaneswalker }),
                  },
                }
              : {}),
            ...(amounts.length > 0
              ? { damageDealt: amounts.reduce((sum, s) => sum + (s.amount ?? 0), 0) }
              : {}),
            // "Whenever one or more +1/+1 counters are put on …, ~ deals that much damage": the
            // counters of that kind this placement put on (CR 122.6).
            ...(when === 'countersPut' && 'counter' in spec && spec.counter !== undefined
              ? {
                  damageDealt: group.reduce((sum, s) => {
                    const counts = s.counterCounts?.[spec.counter as string];
                    return sum + (counts === undefined ? 0 : counts.after - counts.before);
                  }, 0),
                }
              : {}),
            ...(when === 'countersPut' && first.counterCounts !== undefined
              ? {
                  countersPut: Object.fromEntries(
                    Object.entries(first.counterCounts).map(([counter, { before, after }]) => [
                      counter,
                      after - before,
                    ]),
                  ),
                }
              : {}),
            // The optional costs paid for this object (squad, kicker), captured now so its own
            // trigger still counts them once it has left the battlefield (CR 113.7a).
            ...(spec.subject.kind === 'self' && source.optionalCostCounts !== undefined
              ? { resolvingOptionalCostCounts: { ...source.optionalCostCounts } }
              : {}),
            // An enters trigger that refers to X uses the X its spell was cast with (CR 107.3m),
            // captured now so it holds once the permanent has left. Other triggers keep X = 0.
            ...(when === 'enters' && spec.subject.kind === 'self' && source.announcedX !== undefined
              ? { x: source.announcedX }
              : {}),
            // "When it is turned face up" uses the X paid to turn it up (Bane of the Living).
            ...(when === 'turnedFaceUp' &&
            spec.subject.kind === 'self' &&
            source.turnedUpForX !== undefined
              ? { x: source.turnedUpForX }
              : {}),
            // The creatures that convoked it, on the same terms (Knight-Errant of Eos).
            ...(when === 'enters' &&
            spec.subject.kind === 'self' &&
            source.convokedByIds !== undefined
              ? { convokedByIds: [...source.convokedByIds] }
              : {}),
          };
          ctx.state.pendingTriggers.push({
            controllerId: source.controllerId,
            sourceCardId: source.cardId,
            sourceObjectId: source.id,
            sourceOracleId: source.oracleId,
            sourceName: source.name,
            ...(source.lastKnownFacts === undefined ? {} : { sourceFacts: source.lastKnownFacts }),
            ability: bindTriggeringStackObject(ability, first.targetingStackId),
            // Only meaningful when the event's object is something other than the source itself.
            ...(eventObject === undefined ? {} : { triggerObjectCardId: eventObject.cardId }),
            ...(Object.keys(scope).length > 0 ? { scope } : {}),
          });
          debug(ctx, 'stack', `trigger queued: ${source.name} — ${ability.description ?? ''}`);
          if (
            'chapter' in spec &&
            spec.chapter !== undefined &&
            spec.chapter === sagaFinalChapter(ctx, source)
          )
            finalChapters.push({ permanent: source });
        }
      }
    }
  }

  // Each time it triggers, an extra time included (Historian's Boon).
  for (const saga of finalChapters) queueObjectEventTriggers(ctx, 'finalChapterTriggers', [saga]);

  // Graveyard-functioning triggers (CR 112.6a/603.6d, Spit Flame) — a card whose ability says
  // it works from the graveyard is scanned here in addition to the battlefield; nothing else
  // ever looks at a graveyard card's `def.triggers`.
  for (const player of ctx.state.players) {
    for (const card of player.graveyard) {
      const def = ctx.defs.get(card.oracleId);
      if (def === undefined) continue;
      for (const ability of def.triggers) {
        if (ability.functionsInGraveyard !== true) continue;
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== when || !('subject' in spec)) continue;
        const from: SelectorSource = {
          cardId: card.cardId,
          objectId: card.id,
          controllerId: card.ownerId,
        };
        const matched = subjects.filter((s) =>
          spec.subject.kind === 'self'
            ? false
            : matchesEntryRestrictions(spec, s.permanent, card.ownerId) &&
              enteredWithoutManaIfRequired(spec, s.permanent) &&
              matchesSelector(ctx, s.permanent, spec.subject.selector, from),
        );
        for (const s of matched) {
          if (
            [spec.eventCondition, spec.condition].some(
              (condition) =>
                condition !== undefined &&
                !evaluateCondition(ctx, condition, {
                  ...from,
                  triggerObjectCardId: s.permanent.cardId,
                }),
            )
          ) {
            continue;
          }
          ctx.state.pendingTriggers.push({
            controllerId: card.ownerId,
            sourceCardId: card.cardId,
            sourceObjectId: card.id,
            sourceOracleId: card.oracleId,
            sourceName: card.name,
            ability,
            triggerObjectCardId: s.permanent.cardId,
            scope: eventObjectScope(ctx, s.permanent),
          });
          debug(ctx, 'stack', `graveyard trigger queued: ${card.name}`);
        }
      }
    }
  }

  for (const player of ctx.state.players) {
    for (const emblem of player.emblems) {
      for (const ability of emblem.abilities) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== when || !('subject' in spec)) continue;
        const from: SelectorSource = {
          cardId: emblemSource(emblem).sourceCardId,
          controllerId: emblem.controllerId,
        };
        const matched = subjects.filter((subject) =>
          spec.subject.kind === 'self'
            ? false
            : matchesEntryRestrictions(spec, subject.permanent, emblem.controllerId) &&
              enteredWithoutManaIfRequired(spec, subject.permanent) &&
              matchesSelector(ctx, subject.permanent, spec.subject.selector, from),
        );
        // "Whenever you attack" is one trigger for the whole declaration.
        const firings =
          spec.aggregate === true
            ? matched.length === 0
              ? []
              : [matched]
            : matched.map((subject) => [subject]);
        for (const firing of firings) {
          const subject = firing[0]!;
          const amounts = firing.flatMap(({ amount }) => (amount === undefined ? [] : [amount]));
          const eventPlayerId =
            spec.defendingPlayerIsEventPlayer === true && subject.permanent.attacking !== null
              ? subject.permanent.attacking
              : subject.playerId;
          const scope: TriggerScope = {
            ...eventObjectScope(ctx, subject.permanent),
            ...(eventPlayerId === undefined ? {} : { eventPlayerId }),
            ...(spec.aggregate === true ? { triggerCount: firing.length } : {}),
            ...(amounts.length === 0
              ? {}
              : { damageDealt: amounts.reduce((sum, amount) => sum + amount, 0) }),
          };
          if (
            [spec.eventCondition, spec.condition].some(
              (condition) =>
                condition !== undefined &&
                !evaluateCondition(ctx, condition, {
                  ...from,
                  ...scope,
                  triggerObjectCardId: subject.permanent.cardId,
                }),
            )
          )
            continue;
          ctx.state.pendingTriggers.push({
            controllerId: emblem.controllerId,
            ...emblemSource(emblem),
            sourceName: emblem.name,
            ability,
            triggerObjectCardId: subject.permanent.cardId,
            scope,
          });
          debug(ctx, 'stack', `emblem trigger queued: ${emblem.name}`);
        }
      }
    }
  }
  const firedDelayedIds = new Set<string>();
  for (const delayed of ctx.state.delayedTriggers) {
    if (delayed.when !== when) continue;
    const matchingSubject =
      delayed.targetId !== undefined
        ? subjects.find(
            (s) =>
              s.permanent.cardId === delayed.targetId &&
              (delayed.targetObjectId === undefined || s.permanent.id === delayed.targetObjectId),
          )
        : subjects[0];

    if (matchingSubject === undefined) continue;
    if (delayed.leavesTo !== undefined && matchingSubject.toZone !== delayed.leavesTo) continue;
    if (delayed.ownedByYou === true && matchingSubject.permanent.ownerId !== delayed.controllerId)
      continue;
    if (
      delayed.controlledByYou === true &&
      matchingSubject.permanent.controllerId !== delayed.controllerId
    )
      continue;

    const scope: TriggerScope = {
      ...eventObjectScope(ctx, matchingSubject.permanent),
      ...(matchingSubject.amount !== undefined ? { damageDealt: matchingSubject.amount } : {}),
      ...(delayed.affectedPlayerId === undefined
        ? {}
        : { eventPlayerId: delayed.affectedPlayerId }),
      ...(delayed.targetObjectId === undefined ? {} : { triggerObjectId: delayed.targetObjectId }),
    };

    ctx.state.pendingTriggers.push({
      controllerId: delayed.controllerId,
      sourceCardId: delayed.sourceCardId,
      sourceOracleId: delayed.sourceOracleId,
      sourceName: delayedSourceName(ctx, delayed.sourceOracleId),
      ability: delayed.ability,
      triggerObjectCardId: matchingSubject.permanent.cardId,
      ...(Object.keys(scope).length > 0 ? { scope } : {}),
    });
    debug(ctx, 'stack', `delayed trigger queued: ${delayed.id}`);
    if (delayed.expiry === 'onFire') firedDelayedIds.add(delayed.id);
  }
  if (firedDelayedIds.size > 0)
    ctx.state.delayedTriggers = ctx.state.delayedTriggers.filter(
      (delayed) => !firedDelayedIds.has(delayed.id),
    );
}

/**
 * A permanent is leaving: record its colors and damage keywords on every ability of its own
 * waiting on the stack or about to be put there, so its targets and the damage it deals after it
 * is gone use the colors, deathtouch, lifelink and infect it had immediately before it left
 * (CR 113.7a, Mordant Dragon). Damage keywords are only recorded when it had any.
 */
function rememberLeavingSourceTraits(
  ctx: GameContext,
  perm: EnginePermanent,
  batchFacts?: ObjectFacts,
): void {
  const facts = batchFacts ?? captureObjectFacts(ctx, perm);
  // Mana Web's trigger still taps the lands that share a type with the one that left (CR 608.2h).
  if (
    [...ctx.state.stack, ...ctx.state.pendingTriggers].some((entry) =>
      entry.ability?.effects.some((effect) => effect.op === 'tapLandsSharingMana'),
    )
  )
    facts.producibleMana = [...producibleTypes(ctx, perm)];
  perm.lastKnownFacts = facts;
  ctx.resolutionObjectFacts?.set(perm.id, facts);
  for (const entry of ctx.state.stack) {
    const scope = entry.triggerScope;
    if ((scope?.triggerObjectId ?? scope?.eventObjectId) === perm.id)
      scope!.triggerObjectFacts = facts;
    if (entry.card?.convokedByIds?.includes(perm.id) === true)
      entry.card.departedConvokerSubtypes = [
        ...(entry.card.departedConvokerSubtypes ?? []),
        ...facts.candidate.subtypes,
      ];
  }
  for (const pending of ctx.state.pendingTriggers) {
    const scope = pending.scope;
    if ((scope?.triggerObjectId ?? scope?.eventObjectId) === perm.id)
      scope!.triggerObjectFacts = facts;
  }
  for (const scope of [
    ...ctx.state.stack.map((entry) => entry.triggerScope),
    ...ctx.state.pendingTriggers.map((pending) => pending.scope),
  ]) {
    if (scope?.eventGroupIds?.includes(perm.id) === true)
      scope.eventGroupFacts = { ...scope.eventGroupFacts, [perm.id]: facts };
  }
  const entries = ctx.state.stack.filter(
    (entry) =>
      entry.kind !== 'spell' &&
      entry.sourceCardId === perm.cardId &&
      (entry.sourceId === perm.id || entry.sourceId === perm.cardId),
  );
  // Triggers that have fired but are not on the stack yet: combat damage that also kills the
  // source triggers first, then state-based actions remove the source before it is put there.
  const pending = ctx.state.pendingTriggers.filter(
    (trigger) =>
      trigger.sourceCardId === perm.cardId &&
      (trigger.sourceObjectId === undefined || trigger.sourceObjectId === perm.id),
  );
  if (entries.length === 0 && pending.length === 0) return;
  const keywords = damageKeywordsOf(ctx, perm);
  const colors = colorsOf(ctx, perm);
  for (const entry of [...entries, ...pending]) {
    entry.sourceFacts = facts;
    entry.sourceColors = [...colors];
    if (keywords.length > 0) entry.sourceDamageKeywords = keywords;
    else delete entry.sourceDamageKeywords;
  }
}

/**
 * The parts of an enters event a trigger head can require beyond its subject: entering untapped
 * (Mystic Sanctuary) and entering from a graveyard, or from the watcher controller's own
 * graveyard (CR 603.6a). Applied the same way wherever the trigger's source lives — on the
 * battlefield, in a graveyard or on an emblem.
 */
function matchesEntryRestrictions(
  spec: TriggerSpec,
  permanent: EnginePermanent,
  watcherControllerId: PlayerId,
): boolean {
  if ('entersUntapped' in spec && spec.entersUntapped === true && permanent.tapped) return false;
  if ('entersTapped' in spec && spec.entersTapped === true && !permanent.tapped) return false;
  if (
    'entersWithoutBeingPlayed' in spec &&
    spec.entersWithoutBeingPlayed === true &&
    permanent.enteredByPlaying === true
  )
    return false;
  // From the controller's own hand, a card they own (CR 400.3). A token comes from nowhere.
  if (
    'entersNotFromYourHand' in spec &&
    spec.entersNotFromYourHand === true &&
    permanent.enteredFromZone === 'hand' &&
    permanent.ownerId === watcherControllerId
  )
    return false;
  if ('entersFrom' in spec && spec.entersFrom !== undefined) {
    if (
      permanent.enteredFromZone !== spec.entersFrom.zone &&
      !(spec.entersFrom.orCastFrom === true && permanent.castFromZone === spec.entersFrom.zone)
    )
      return false;
    // A card is only ever in its owner's graveyard (CR 404.2).
    if (spec.entersFrom.graveyardOwner === 'you' && permanent.ownerId !== watcherControllerId)
      return false;
  }
  return true;
}

/**
 * `entersWithoutManaSpentToCast` for a watcher that fires once per permanent (graveyard and
 * emblem sources do not aggregate): that permanent was not cast, or was cast for no mana.
 * Battlefield sources judge the whole firing group instead.
 */
function enteredWithoutManaIfRequired(spec: TriggerSpec, permanent: EnginePermanent): boolean {
  if (!('entersWithoutManaSpentToCast' in spec) || spec.entersWithoutManaSpentToCast !== true)
    return true;
  return (permanent.manaSpentToCast ?? 0) === 0;
}

export function queueTriggersForObject(
  ctx: GameContext,
  when: ObjectTriggerWhen,
  permanent: EnginePermanent,
  /** `becomesTapped` for a mana ability: the player who activated it. */
  tappedForMana?: PlayerId,
): void {
  queueTriggersForEvent(ctx, when, [
    tappedForMana === undefined
      ? { permanent }
      : { permanent, forMana: true, playerId: tappedForMana },
  ]);
}

/**
 * Queue "whenever you cast …" triggers (CR 603.2). The subject is a spell on the stack, not a
 * permanent, so it is matched against the *card's* characteristics via `cardCandidate` — the
 * same projection library searches use.
 *
 * Fired at announcement, after the spell is on the stack, so the trigger resolves FIRST
 * (CR 603.3b puts it above the spell that caused it).
 */
/** "casts a spell from a graveyard" / "from anywhere other than your hand", by the cast record. */
function castFromMatches(
  spec: Extract<TriggerSpec, { when: 'castsSpell' }>,
  spell: EngineStackObject,
): boolean {
  if (spec.cardOnly === true && (spell.card === null || spell.card.isCardCopy === true))
    return false;
  if (spec.castFrom === undefined) return true;
  const origin = spell.card?.castFromZone;
  if (origin === undefined) return false;
  if (spec.castFrom === 'hand') return origin === 'hand';
  if (spec.castFrom === 'exile') return origin === 'exile';
  // "From your graveyard / library": the card was in the caster's own zone, so it is theirs.
  if (spec.castFrom === 'yourGraveyard' || spec.castFrom === 'yourLibrary')
    return (
      origin === (spec.castFrom === 'yourGraveyard' ? 'graveyard' : 'library') &&
      spell.card?.ownerId === spell.controllerId
    );
  return spec.castFrom === 'graveyard' ? origin === 'graveyard' : origin !== 'hand';
}

/** CR 113.6a: a spell's own characteristic-defining power ability works on the stack.
 * Battlefield pumps do not apply to spells. Evaluate only its self-defining layer-7a effects,
 * against the board at cast time, before the creature itself has entered (CR 603.2).
 */
function castSpellPower(ctx: GameContext, spell: EngineStackObject): number {
  const definition = spellDefinitionOf(ctx, spell);
  let power = definition.power ?? 0;
  for (const effect of definition.staticEffects) {
    if (
      effect.affects.kind !== 'self' ||
      effect.op.layer !== 7 ||
      effect.op.sublayer !== 'a' ||
      effect.op.power === undefined
    )
      continue;
    power =
      typeof effect.op.power === 'number'
        ? effect.op.power
        : evaluateValueIn(ctx, effect.op.power, {
            controllerId: spell.controllerId,
            sourceCardId: spell.sourceCardId,
          });
  }
  return power;
}

const eventPlayerReaders = new WeakMap<Ability, boolean>();
/** Whether `ability` asks about "that player". Without that, simultaneous triggers stay alike. */
function readsEventPlayer(ability: Ability): boolean {
  let reads = eventPlayerReaders.get(ability);
  if (reads === undefined)
    eventPlayerReaders.set(ability, (reads = JSON.stringify(ability).includes('"eventPlayer')));
  return reads;
}

const eventGroupReaders = new WeakMap<Ability, boolean>();

/** Whether `ability` uses the permanents of its event, which then have to be remembered. */
function readsEventGroup(ability: Ability): boolean {
  let reads = eventGroupReaders.get(ability);
  if (reads === undefined) {
    reads =
      /"op":"(?:createTokenCopyOfEventGroupMember|mayReturnEventGroupMemberToHand|putCountersEventGroup)"|"(?:eventGroup|ofEvent)":true/.test(
        JSON.stringify(ability.effects),
      );
    eventGroupReaders.set(ability, reads);
  }
  return reads;
}

/** Every target chosen for `spell`, one named twice counted twice (CR 115.9a). */
const spellTargetCount = (spell: EngineStackObject): number =>
  [...spell.targets, ...Object.values(spell.countTargets ?? {}).flat()].filter(Boolean).length;

/** A spell on the stack as "whenever you cast a <filter> spell" sees it. */
function stackSpellCandidate(
  ctx: GameContext,
  spell: EngineStackObject,
  def: CardDefinition,
): SelectorCandidate {
  // Match the spell itself, including its own characteristic-defining power. Battlefield
  // continuous effects do not apply to it while it is on the stack.
  return {
    cardId: spell.sourceCardId,
    controllerId: spell.controllerId,
    types: offBattlefieldTypes(ctx, def.types, spell.controllerId),
    supertypes: def.supertypes,
    subtypes: offBattlefieldSubtypes(ctx, def, spell.controllerId),
    colors: def.colors,
    name: def.name,
    ...(def.hasUnsupportedCost ? {} : { manaCostText: manaCostTextOf(def.manaCost) }),
    power: castSpellPower(ctx, spell),
    manaValue: spellManaValue(def, spell.announcedX),
    keywords: def.keywords,
    // A spell on the stack is a card, never a token (CR 111.1) — a token is only ever a
    // permanent, so nothing that gets here can be one.
    isToken: false,
    enteredThisTurn: false,
    // "When you cast your commander" (Skyfire Phoenix), wherever it is cast from.
    ...(spell.card?.isCommander === true ? { isCommander: true } : {}),
    ...(def.alternativeCasts?.some((alt) => alt.kind === 'adventure') === true
      ? { hasAdventure: true as const }
      : {}),
    ...(spell.card === null || spell.card === undefined ? {} : { ownerId: spell.card.ownerId }),
  };
}

/**
 * Queue the battlefield's "whenever a player casts a … spell" triggers for `spell`. A null
 * `ordinalMatches` means the spell was copied rather than cast, which only "cast or copy"
 * (magecraft) sees.
 */
function queueSpellWatcherTriggers(
  ctx: GameContext,
  spell: EngineStackObject,
  candidate: SelectorCandidate,
  manaValue: number,
  ordinalMatches:
    ((spec: Extract<TriggerSpec, { when: 'castsSpell' }>, from: SelectorSource) => boolean) | null,
): void {
  // The scan queues triggers and changes nothing a layer reads, so it digests the board once
  // rather than once per permanent (`withReadScope`).
  withReadScope(ctx, () => {
    for (const source of ctx.state.battlefield) {
      for (const ability of triggersOf(ctx, source)) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== 'castsSpell') continue;
        // A graveyard-only ability does not function on the battlefield (CR 112.6).
        if (ability.functionsInGraveyard === true) continue;

        const isController = spell.controllerId === source.controllerId;
        if (spec.caster === 'you' && !isController) continue;
        if (spec.caster === 'opponent' && isController) continue;
        if (spec.caster === 'enchanted' && source.attachedTo !== (spell.controllerId as string))
          continue;
        if (!castFromMatches(spec, spell)) continue;

        const from: SelectorSource = {
          cardId: source.cardId,
          objectId: source.id,
          controllerId: source.controllerId,
          // "Of the chosen type" (Kindred Discovery, Vanquisher's Banner): the watcher's own choice.
          ...(source.chosenOption !== undefined ? { chosenOption: source.chosenOption } : {}),
          eventPlayerId: spell.controllerId,
          ...(spell.triggerScope?.manaSpent !== undefined
            ? { manaSpent: spell.triggerScope.manaSpent }
            : {}),
          attachedToCardId:
            source.attachedTo === null
              ? null
              : (ctx.state.battlefield.find((perm) => perm.id === source.attachedTo)?.cardId ??
                null),
        };
        // `selectMatches`, not `matchesSelector`: the spell is not a permanent, so there are no
        // layered characteristics to compute — the candidate above is already the whole answer.
        if (spec.filter !== undefined && !selectMatches(candidate, spec.filter, from)) continue;
        if (ordinalMatches === null ? spec.orCopies !== true : !ordinalMatches(spec, from))
          continue;
        if (
          spec.manaValueIsCounters !== undefined &&
          (source.counters[spec.manaValueIsCounters] ?? 0) !== manaValue
        )
          continue;
        if (
          spec.sameNameInGraveyard === true &&
          !playerById(ctx, spell.controllerId).graveyard.some(
            (card) => card.name === candidate.name,
          )
        )
          continue;
        if (
          spec.sharesCreatureType === true &&
          !computeCharacteristics(ctx, source).subtypes.some(
            (subtype) => CREATURE_TYPES.includes(subtype) && candidate.subtypes.includes(subtype),
          )
        )
          continue;
        let onlyTarget: EnginePermanent | undefined;
        if (spec.targetFilter !== undefined) {
          // Every announced target, "up to N" slots included (CR 601.2c).
          const announced = [...spell.targets, ...Object.values(spell.countTargets ?? {}).flat()];
          const hasMatchingTarget = announced.some((targetId) => {
            const target = ctx.state.battlefield.find(
              (permanent) => permanent.id === targetId || permanent.cardId === targetId,
            );
            return (
              target !== undefined &&
              matchesSelector(ctx, target, spec.targetFilter as Selector, from)
            );
          });
          if (!hasMatchingTarget) continue;
          // Several instances of "target" may all name that one permanent, but nothing else.
          if (spec.onlyTarget === true && new Set(announced.filter(Boolean)).size !== 1) continue;
          // "A copy of that artifact or creature" (Vesuvan Duplimancy).
          if (spec.onlyTarget === true)
            onlyTarget = ctx.state.battlefield.find((perm) => announced.includes(perm.id));
        }
        const { manaSpent } = spell.triggerScope ?? {};
        if (
          spec.condition !== undefined &&
          !evaluateCondition(ctx, spec.condition, {
            ...from,
            spellTargetCount: spellTargetCount(spell),
            ...(manaSpent === undefined ? {} : { manaSpent }),
          })
        )
          continue;

        const copies =
          1 +
          additionalTypedTriggerCopies(ctx, source) +
          additionalEventTriggerCopies(ctx, source, 'castsOrCopiesSpell', [{ candidate }]);
        for (let copy = 0; copy < copies; copy++) {
          ctx.state.pendingTriggers.push({
            controllerId: source.controllerId,
            sourceCardId: source.cardId,
            sourceObjectId: source.id,
            sourceOracleId: source.oracleId,
            sourceName: source.name,
            ability: bindCastSpell(ctx, ability, spell),
            ...(onlyTarget === undefined ? {} : { triggerObjectCardId: onlyTarget.cardId }),
            scope: {
              spellManaValue: manaValue,
              spellColorCount: candidate.colors.length,
              spellTargetCount: spellTargetCount(spell),
              spellPower: candidate.power ?? 0,
              eventPlayerId: spell.controllerId,
              ...(spec.filter?.kind === 'hasXInCost' ? { x: spell.announcedX ?? 0 } : {}),
              ...(onlyTarget === undefined ? {} : { eventObjectId: onlyTarget.id }),
              ...(spell.triggerScope?.manaSpent !== undefined
                ? { manaSpent: spell.triggerScope.manaSpent }
                : {}),
            },
          });
          debug(ctx, 'stack', `cast trigger queued: ${source.name} — ${spell.description}`);
        }
      }
    }
  });
}

/**
 * Queue "whenever you cast or copy a … spell" for a copy just put on the stack (CR 707.10), once
 * per copy. A copy is never cast, so nothing else that watches casting sees it.
 */
export function queueSpellCopyTriggers(ctx: GameContext, copy: EngineStackObject): void {
  queueStackPutTriggers(ctx, copy);
  const def = spellDefinitionOf(ctx, copy);
  queueSpellWatcherTriggers(
    ctx,
    copy,
    stackSpellCandidate(ctx, copy, def),
    spellManaValue(def, copy.announcedX),
    null,
  );
}

export function queueCastTriggers(ctx: GameContext, spell: EngineStackObject): void {
  queueStackPutTriggers(ctx, spell);
  const def = spellDefinitionOf(ctx, spell);

  const caster = playerById(ctx, spell.controllerId);
  // Casting a prepare spell's copy unprepares its permanent as the spell becomes cast (CR
  // 722.3c, 601.2i).
  const preparedBy = spell.card?.preparedBy;
  if (preparedBy !== undefined) {
    const prepared = ctx.state.battlefield.find((perm) => perm.id === preparedBy);
    if (prepared !== undefined) delete prepared.prepared;
  }
  caster.spellsCastThisTurn += 1;
  if (spell.warped === true) (ctx.state.turnHistory ??= {}).voidHappened = true;
  // "The next spell you cast this turn can't be countered" (Mistrise Village) is this one.
  if (ctx.state.nextSpellUncounterable?.[caster.id] === ctx.state.turnNumber) {
    delete ctx.state.nextSpellUncounterable[caster.id];
    spell.cantBeCountered = true;
  }
  // "The next instant or sorcery spell" (Overmaster): each such effect waits for its own spell.
  const waiting = ctx.state.nextMatchingSpellUncounterable ?? [];
  const matching = waiting.filter(
    (entry) =>
      entry.playerId === caster.id &&
      selectMatches(stackSpellCandidate(ctx, spell, def), entry.filter, {
        cardId: spell.sourceCardId,
        controllerId: caster.id,
      }),
  );
  if (matching.length > 0) {
    spell.cantBeCountered = true;
    for (const { withCounter } of matching)
      if (withCounter !== undefined)
        spell.entersWithCounters = {
          ...spell.entersWithCounters,
          [withCounter]: (spell.entersWithCounters?.[withCounter] ?? 0) + 1,
        };
    ctx.state.nextMatchingSpellUncounterable = waiting.filter((entry) => !matching.includes(entry));
  }
  // "The next spell you cast this turn has convoke" is this one, whether or not it was used.
  if (ctx.state.nextSpellPaymentAids !== undefined)
    delete ctx.state.nextSpellPaymentAids[caster.id];
  // Addendum: "if you cast this spell during your main phase" is a fact of the cast itself.
  if (
    ctx.state.currentTurnPlayer === caster.id &&
    (ctx.state.phase === 'precombatMain' || ctx.state.phase === 'postcombatMain')
  )
    spell.castDuringOwnMainPhase = true;
  // "If you controlled a Faerie as you cast this spell": the same kind of fact.
  const controlled = spell.ability?.effects.flatMap((effect) =>
    effect.op === 'conditionalEffect' && effect.condition.kind === 'controlledAsYouCast'
      ? [effect.condition.selector]
      : [],
  )[0];
  if (
    controlled !== undefined &&
    ctx.state.battlefield.some(
      (perm) =>
        perm.controllerId === caster.id &&
        matchesSelector(ctx, perm, controlled, {
          cardId: spell.sourceCardId,
          controllerId: caster.id,
        }),
    )
  )
    spell.controlledAsCast = true;
  // A spell's type is read off its printed characteristics — it is on the stack, not the
  // battlefield, so the layer engine has produced nothing for it (CR 608.2 has not run yet).
  if (!def.types.includes('Creature')) caster.noncreatureSpellsCastThisTurn += 1;

  const candidate = stackSpellCandidate(ctx, spell, def);
  const manaValue = spellManaValue(def, spell.announcedX);
  const castThisTurn = (caster.spellsCastThisTurnRecords ??= []);
  const castFromZone = spell.card?.castFromZone;
  (caster.spellsCastThisGame ??= {})[def.name] = (caster.spellsCastThisGame[def.name] ?? 0) + 1;
  castThisTurn.push({
    objectId: spell.sourceId,
    candidate,
    manaValue,
    ...(castFromZone === undefined ? {} : { castFromZone }),
    ...((spell.card?.treasureManaSpentToCast ?? 0) > 0 ? { treasureManaSpent: true } : {}),
  });
  // "Your fourth NONCREATURE spell each turn" numbers the spells that match the filter, not
  // every spell cast: a creature spell cast first does not use up "first noncreature".
  const ordinalMatches = (
    spec: Extract<TriggerSpec, { when: 'castsSpell' }>,
    from: SelectorSource,
  ): boolean =>
    (spec.fromOrdinal === undefined || castThisTurn.length >= spec.fromOrdinal) &&
    (spec.ordinal === undefined ||
      castThisTurn.filter(
        (record) => spec.filter === undefined || selectMatches(record.candidate, spec.filter, from),
      ).length === spec.ordinal) &&
    // "If it's the first instant spell, the first sorcery spell, …" (Alania): of any one kind.
    (spec.firstOfKinds?.some(
      (kind) =>
        selectMatches(candidate, kind, from) &&
        castThisTurn.filter((record) => selectMatches(record.candidate, kind, from)).length === 1,
    ) ??
      true);

  queueSpellWatcherTriggers(ctx, spell, candidate, manaValue, ordinalMatches);

  // "When that mana is spent to cast a red instant or sorcery spell, copy that spell" (Pyromancer's
  // Goggles) was queued by the payment, before the spell was complete enough to be copied.
  for (const pending of ctx.state.pendingTriggers)
    if (pending.controllerId === spell.controllerId && pending.sourceCardId.startsWith('mana:'))
      pending.ability = bindCastSpell(ctx, pending.ability, spell);

  // "When you cast this spell" (Desolation Twin): the spell's own ability triggers from the stack
  // (CR 603.2, 112.6) under its caster's control, before the spell resolves.
  for (const ability of def.triggers) {
    const spec = ability.trigger;
    if (spec?.when !== 'castsSpell' || spec.filter?.kind !== 'self') continue;
    const from: SelectorSource = {
      cardId: spell.sourceCardId,
      objectId: spell.id,
      controllerId: spell.controllerId,
      eventPlayerId: spell.controllerId,
    };
    if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, from)) continue;
    ctx.state.pendingTriggers.push({
      controllerId: spell.controllerId,
      sourceCardId: spell.sourceCardId,
      sourceOracleId: spell.sourceOracleId,
      sourceName: def.name,
      ability: bindCastSpell(ctx, ability, spell),
      scope: {
        spellManaValue: manaValue,
        spellColorCount: candidate.colors.length,
        spellTargetCount: spellTargetCount(spell),
        spellPower: candidate.power ?? 0,
        eventPlayerId: spell.controllerId,
        // The X announced for this spell is the X of its own ability (CR 107.3i, Genesis Hydra).
        ...(spell.announcedX === undefined ? {} : { x: spell.announcedX }),
      },
    });
    debug(ctx, 'stack', `self cast trigger queued: ${spell.description}`);
  }

  // Delayed cast triggers (Galvanic Iteration's "when you next cast an instant or sorcery spell
  // this turn"): only the controller's own matching spells, and a `once` trigger fires once.
  const firedCastDelayed = new Set<string>();
  for (const delayed of ctx.state.delayedTriggers) {
    if (delayed.when !== 'castsSpell' || delayed.controllerId !== spell.controllerId) continue;
    const from: SelectorSource = {
      cardId: delayed.sourceCardId,
      controllerId: delayed.controllerId,
      eventPlayerId: spell.controllerId,
    };
    if (delayed.castFilter !== undefined && !selectMatches(candidate, delayed.castFilter, from))
      continue;
    ctx.state.pendingTriggers.push({
      controllerId: delayed.controllerId,
      sourceCardId: delayed.sourceCardId,
      sourceOracleId: delayed.sourceOracleId,
      sourceName: delayedSourceName(ctx, delayed.sourceOracleId),
      ability: bindCastSpell(ctx, delayed.ability, spell),
      scope: {
        spellManaValue: manaValue,
        spellColorCount: candidate.colors.length,
        spellTargetCount: spellTargetCount(spell),
        spellPower: candidate.power ?? 0,
        eventPlayerId: spell.controllerId,
        // "Half X life" (Brass Infiniscope): that spell's X.
        ...(spell.announcedX === undefined ? {} : { x: spell.announcedX }),
      },
    });
    debug(ctx, 'stack', `delayed cast trigger queued: ${delayed.id} — ${spell.description}`);
    if (delayed.once === true) firedCastDelayed.add(delayed.id);
  }
  if (firedCastDelayed.size > 0)
    ctx.state.delayedTriggers = ctx.state.delayedTriggers.filter(
      (delayed) => !firedCastDelayed.has(delayed.id),
    );

  // "When you cast a spell this way" (The Ruinous Powers).
  if (spell.card !== null) queueWhenCastThisWay(ctx, spell.card, spell.controllerId, manaValue);

  // Graveyard-functioning cast triggers (CR 112.6a, Aurora Phoenix): a card whose ability says
  // it works from the graveyard watches casts from there, under its owner's control.
  for (const player of ctx.state.players) {
    for (const card of player.graveyard) {
      const def = ctx.defs.get(card.oracleId);
      if (def === undefined) continue;
      for (const ability of def.triggers) {
        if (ability.functionsInGraveyard !== true) continue;
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== 'castsSpell') continue;
        const isController = spell.controllerId === card.ownerId;
        if (spec.caster === 'you' && !isController) continue;
        if (spec.caster === 'opponent' && isController) continue;
        // A card that isn't on the battlefield enchants nobody.
        if (spec.caster === 'enchanted') continue;
        if (!castFromMatches(spec, spell)) continue;
        const from: SelectorSource = {
          cardId: card.cardId,
          objectId: card.id,
          controllerId: card.ownerId,
          eventPlayerId: spell.controllerId,
        };
        if (spec.filter !== undefined && !selectMatches(candidate, spec.filter, from)) continue;
        if (!ordinalMatches(spec, from)) continue;
        // No graveyard-functioning card watches a spell's targets; fail closed rather than fire.
        if (spec.targetFilter !== undefined) continue;
        if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, from)) continue;
        ctx.state.pendingTriggers.push({
          controllerId: card.ownerId,
          sourceCardId: card.cardId,
          sourceObjectId: card.id,
          sourceOracleId: card.oracleId,
          sourceName: card.name,
          ability,
          scope: {
            spellManaValue: manaValue,
            spellColorCount: candidate.colors.length,
            spellTargetCount: spellTargetCount(spell),
            spellPower: candidate.power ?? 0,
            eventPlayerId: spell.controllerId,
            ...(spell.triggerScope?.manaSpent !== undefined
              ? { manaSpent: spell.triggerScope.manaSpent }
              : {}),
          },
        });
        debug(ctx, 'stack', `graveyard cast trigger queued: ${card.name} — ${spell.description}`);
      }
    }
  }

  // Emblem cast triggers (CR 114.4): "You get an emblem with 'Whenever you cast a spell, …'"
  // (Venser, the Sojourner). An emblem has no characteristics of its own to filter on.
  for (const player of ctx.state.players) {
    for (const emblem of player.emblems) {
      for (const ability of emblem.abilities) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== 'castsSpell') continue;
        const isController = spell.controllerId === emblem.controllerId;
        if (spec.caster === 'you' && !isController) continue;
        if (spec.caster === 'opponent' && isController) continue;
        // A card that isn't on the battlefield enchants nobody.
        if (spec.caster === 'enchanted') continue;
        if (!castFromMatches(spec, spell)) continue;
        const from: SelectorSource = {
          cardId: emblemSource(emblem).sourceCardId,
          controllerId: emblem.controllerId,
          eventPlayerId: spell.controllerId,
        };
        if (spec.filter !== undefined && !selectMatches(candidate, spec.filter, from)) continue;
        if (!ordinalMatches(spec, from)) continue;
        // No emblem watches a spell's targets; fail closed rather than fire.
        if (spec.targetFilter !== undefined) continue;
        if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, from)) continue;
        ctx.state.pendingTriggers.push({
          controllerId: emblem.controllerId,
          ...emblemSource(emblem),
          sourceName: emblem.name,
          ability: bindCastSpell(ctx, ability, spell),
          scope: {
            spellManaValue: manaValue,
            spellColorCount: candidate.colors.length,
            spellTargetCount: spellTargetCount(spell),
            spellPower: candidate.power ?? 0,
            eventPlayerId: spell.controllerId,
            ...(spell.triggerScope?.manaSpent !== undefined
              ? { manaSpent: spell.triggerScope.manaSpent }
              : {}),
          },
        });
        debug(ctx, 'stack', `emblem cast trigger queued: ${emblem.name} — ${spell.description}`);
      }
    }
  }
}

/**
 * A cast spell as copy effects need it: every decision made for it, plus the definition and
 * ability, so a copy can still be made from last known information after it has left the stack
 * (CR 707.10).
 */
function castSpellSnapshot(
  ctx: GameContext,
  spell: EngineStackObject,
  def: CardDefinition = spellDefinitionOf(ctx, spell),
): Extract<Effect, { op: 'replicateCopies' }>['spell'] {
  return {
    stackObjectId: spell.id,
    oracleId: spell.sourceOracleId,
    name: spell.description,
    targets: [...spell.targets],
    definition: def,
    ...(spell.ability === null ? {} : { ability: spell.ability }),
    ...(spell.announcedX === undefined ? {} : { announcedX: spell.announcedX }),
    ...(spell.giftRecipientId === undefined ? {} : { giftRecipientId: spell.giftRecipientId }),
    ...(spell.countTargets === undefined
      ? {}
      : {
          countTargets: Object.fromEntries(
            Object.entries(spell.countTargets).map(([slot, ids]) => [slot, [...ids]]),
          ),
        }),
    ...(spell.divisionAmounts === undefined
      ? {}
      : { divisionAmounts: { ...spell.divisionAmounts } }),
    ...(spell.optionalCostCounts === undefined
      ? {}
      : { optionalCostCounts: { ...spell.optionalCostCounts } }),
    ...(spell.wasKicked === undefined ? {} : { wasKicked: spell.wasKicked }),
    ...(spell.kicked === undefined ? {} : { kicked: spell.kicked }),
    ...keptCastChoices(spell),
    targetNames: Object.fromEntries(ctx.state.battlefield.map((perm) => [perm.id, perm.name])),
    oracleText: spell.card?.oracleText ?? '',
    manaCost: spell.card?.manaCost ?? null,
    ...(spell.triggerScope === undefined ? {} : { triggerScope: { ...spell.triggerScope } }),
  };
}

/** An ability on the stack, recorded so it can still be copied after it leaves (CR 707.10). */
export function stackAbilitySnapshot(entry: EngineStackObject): StackAbilitySnapshot {
  if (entry.kind === 'spell' || entry.ability === null)
    throw new Error('engine bug: only an ability on the stack has an ability snapshot');
  return {
    stackObjectId: entry.id,
    kind: entry.kind,
    description: entry.description,
    ability: entry.ability,
    targets: [...entry.targets],
    ...(entry.countTargets === undefined
      ? {}
      : {
          countTargets: Object.fromEntries(
            Object.entries(entry.countTargets).map(([slot, ids]) => [slot, [...ids]]),
          ),
        }),
    ...(entry.divisionAmounts === undefined
      ? {}
      : { divisionAmounts: { ...entry.divisionAmounts } }),
    ...(entry.announcedX === undefined ? {} : { announcedX: entry.announcedX }),
    sourceId: entry.sourceId,
    sourceOracleId: entry.sourceOracleId,
    sourceCardId: entry.sourceCardId,
    ...(entry.sourceColors === undefined ? {} : { sourceColors: [...entry.sourceColors] }),
    ...(entry.sourceFacts === undefined ? {} : { sourceFacts: entry.sourceFacts }),
    ...(entry.sourceDamageKeywords === undefined
      ? {}
      : { sourceDamageKeywords: [...entry.sourceDamageKeywords] }),
    ...(entry.triggerScope === undefined ? {} : { triggerScope: { ...entry.triggerScope } }),
    ...(entry.triggerObjectCardId === undefined
      ? {}
      : { triggerObjectCardId: entry.triggerObjectCardId }),
    ...(entry.ninjutsu === undefined ? {} : { ninjutsu: { ...entry.ninjutsu } }),
  };
}

/**
 * Bind "counter that spell or ability" to the object on the stack whose cast or targeting caused
 * the trigger, so it can only ever counter that one.
 */
export function bindTriggeringStackObject(
  ability: Ability,
  stackObjectId: string | undefined,
): Ability {
  if (
    stackObjectId === undefined ||
    !ability.effects.some(
      (effect) =>
        effect.op === 'counterTriggeringObject' || effect.op === 'counterCastSpellMatchingTop',
    )
  )
    return ability;
  return {
    ...ability,
    effects: ability.effects.map((effect) =>
      effect.op === 'counterTriggeringObject'
        ? effect.unlessPays === undefined
          ? effect.unlessDiscards === true
            ? {
                op: 'counterUnlessPays' as const,
                cost: { kind: 'discard' as const },
                stackObjectId,
              }
            : { op: 'counterStackObject' as const, stackObjectId }
          : {
              op: 'counterUnlessPays' as const,
              cost: { kind: 'mana' as const, cost: effect.unlessPays },
              stackObjectId,
            }
        : effect.op === 'counterCastSpellMatchingTop'
          ? {
              op: 'counterStackObjectMatchingTop' as const,
              stackObjectId,
              ...(effect.optional === true ? { optional: true as const } : {}),
            }
          : effect,
    ),
  };
}

const BOUND_TO_SPELL: ReadonlySet<Effect['op']> = new Set([
  'suspendCastSpell',
  'returnAfterResolving',
  'moreCountersOnCastSpell',
  'sacrificesFeedCastSpell',
  'swapSourceForCastSpell',
]);

/** Bind a cast trigger's `copyCastSpell` effects to the spell that was cast. */
/** "The number of instant and sorcery spells cast before that spell this turn" (Sentinel Tower). */
function withEarlierSpells(ctx: GameContext, ability: Ability): Ability {
  const bind = (value: Value): Value =>
    value.kind === 'plus'
      ? { ...value, of: bind(value.of) }
      : value.kind === 'spellsCastBeforeThisOne'
        ? {
            kind: 'const',
            n:
              ctx.state.players
                .flatMap((player) => player.spellsCastThisTurnRecords ?? [])
                .filter(({ candidate }) =>
                  selectMatches(candidate, value.filter, {
                    cardId: '',
                    controllerId: candidate.controllerId,
                  }),
                ).length - 1,
          }
        : value;
  const effects = ability.effects.map((effect) =>
    effect.op === 'dealDamage' && typeof effect.amount !== 'number'
      ? { ...effect, amount: bind(effect.amount) }
      : effect,
  );
  return effects.some((effect, i) => JSON.stringify(effect) !== JSON.stringify(ability.effects[i]))
    ? { ...ability, effects }
    : ability;
}

function bindCastSpell(ctx: GameContext, unbound: Ability, spell: EngineStackObject): Ability {
  const { types } = spellDefinitionOf(ctx, spell);
  const triggering = bindTriggeringStackObject(
    unbound.effects.some(
      ({ op }) => op === 'exileCastThenKindred' || op === 'exileCastThenCopyLinked',
    )
      ? {
          ...unbound,
          effects: unbound.effects.map((effect) =>
            effect.op === 'exileCastThenKindred'
              ? { ...effect, stackObjectId: spell.id, types: [...types] }
              : effect.op === 'exileCastThenCopyLinked'
                ? { ...effect, stackObjectId: spell.id }
                : effect,
          ),
        }
      : unbound,
    spell.id,
  );
  // "A spell … that shares a card type with it" (Baral and Kari Zev), whatever becomes of the spell.
  const ability = triggering.effects.some(({ op }) => op === 'castSharingTypeElse')
    ? {
        ...triggering,
        effects: triggering.effects.map((effect) =>
          effect.op === 'castSharingTypeElse' ? { ...effect, types: [...types] } : effect,
        ),
      }
    : triggering.effects.some(({ op }) => op === 'tuckSpellThenRevealFree')
      ? {
          ...triggering,
          effects: triggering.effects.map((effect) =>
            effect.op === 'tuckSpellThenRevealFree'
              ? { ...effect, stackObjectId: spell.id }
              : effect,
          ),
        }
      : triggering.effects.some(({ op }) => BOUND_TO_SPELL.has(op))
        ? {
            ...triggering,
            effects: triggering.effects.map((effect) =>
              effect.op === 'suspendCastSpell' ||
              effect.op === 'returnAfterResolving' ||
              effect.op === 'moreCountersOnCastSpell' ||
              effect.op === 'sacrificesFeedCastSpell' ||
              effect.op === 'swapSourceForCastSpell'
                ? { ...effect, stackObjectId: spell.id }
                : effect,
            ),
          }
        : triggering;
  // "They may pay {2}. If they don't, you may copy that spell" (Wandering Archaic) and "you may
  // pay {3}. If you do, copy that spell" (Mirari) nest the copy.
  const copies = (effect: Effect): boolean =>
    effect.op === 'copyCastSpell' ||
    (effect.op === 'unlessPays' && effect.then.some(copies)) ||
    (effect.op === 'sacrificeOneThen' && effect.then.some(copies)) ||
    (effect.op === 'flipCoin' && [...effect.onWin, ...effect.onLose].some(copies)) ||
    (effect.op === 'reflexiveTrigger' && effect.then.effects.some(copies)) ||
    (effect.op === 'conditionalEffect' && [...effect.then, ...effect.else].some(copies));
  if (!ability.effects.some(copies)) return withEarlierSpells(ctx, ability);
  const snapshot = castSpellSnapshot(ctx, spell);
  const copyCount = (effect: Extract<Effect, { op: 'copyCastSpell' }>): number | Value => {
    if (effect.perEarlierInstantOrSorcery === true)
      // The spells its caster cast before it, by when each was cast, however they have left.
      return (playerById(ctx, spell.controllerId).spellsCastThisTurnRecords ?? [])
        .slice(0, -1)
        .filter(({ candidate }) =>
          candidate.types.some((type) => type === 'Instant' || type === 'Sorcery'),
        ).length;
    if (effect.perEarlierSpell === true)
      // Storm: this one was counted as it became cast, and no later spell comes before it.
      return Math.max(
        0,
        ctx.state.players.reduce((total, player) => total + player.spellsCastThisTurn, 0) - 1,
      );
    if (effect.times === undefined) return 1;
    // Anything not fixed already is counted as the copies are made.
    return effect.times.kind === 'const' ? effect.times.n : effect.times;
  };
  const bind = (effect: Effect): Effect =>
    effect.op === 'copyCastSpell'
      ? {
          op: 'replicateCopies' as const,
          count: copyCount(effect),
          spell: snapshot,
          ...(effect.perCommanderCast === true ? { perCommanderCast: true as const } : {}),
          ...(effect.by === undefined
            ? {}
            : {
                copiers:
                  effect.by === 'caster'
                    ? [spell.controllerId]
                    : playersInApnapOrder(ctx)
                        .map((player) => player.id)
                        .filter((id) => id !== spell.controllerId),
              }),
          ...(effect.exceptNonLegendary === true ? { exceptNonLegendary: true as const } : {}),
          ...(effect.copyAlso === undefined ? {} : { copyAlso: effect.copyAlso }),
          ...(effect.fleeting === undefined ? {} : { fleeting: effect.fleeting }),
          ...(effect.optional === true ? { optional: true as const } : {}),
          ...(effect.oncePerTurn === true ? { oncePerTurn: true as const } : {}),
          ...(effect.keepTargets === true ? { keepTargets: true as const } : {}),
          ...(effect.forEachOther === undefined ? {} : { forEachOther: effect.forEachOther }),
          ...(effect.copyTargets === undefined ? {} : { copyTargets: effect.copyTargets }),
        }
      : effect.op === 'unlessPays'
        ? { ...effect, then: effect.then.map(bind) }
        : effect.op === 'conditionalEffect'
          ? { ...effect, then: effect.then.map(bind), else: effect.else.map(bind) }
          : effect.op === 'sacrificeOneThen'
            ? { ...effect, then: effect.then.map(bind) }
            : effect.op === 'flipCoin'
              ? { ...effect, onWin: effect.onWin.map(bind), onLose: effect.onLose.map(bind) }
              : effect.op === 'reflexiveTrigger'
                ? {
                    ...effect,
                    then: { ...effect.then, effects: effect.then.effects.map(bind) },
                  }
                : effect;
  return { ...ability, effects: ability.effects.map(bind) };
}

/**
 * How many times statics give this just-cast spell cascade ("Sliver spells you cast have cascade",
 * CR 702.85c: each instance triggers separately). Its own cast is already on the turn's record.
 */
function grantedCascades(ctx: GameContext, spell: EngineStackObject): number {
  const grants = gatherRuleStatics(ctx).flatMap((entry) =>
    entry.static.kind === 'spellsHaveCascade' && entry.controllerId === spell.controllerId
      ? [{ entry, rule: entry.static }]
      : [],
  );
  if (grants.length === 0) return 0;
  const castThisTurn = playerById(ctx, spell.controllerId).spellsCastThisTurnRecords ?? [];
  const own = castThisTurn.find((record) => record.objectId === spell.sourceId);
  if (own === undefined) return 0;
  return grants.reduce((total, { entry, rule }) => {
    const view = ruleStaticView(ctx, entry);
    const matches = (record: CastSpellRecord): boolean =>
      (rule.castFrom === undefined || record.castFromZone === rule.castFrom) &&
      (rule.treasureManaSpent !== true || record.treasureManaSpent === true) &&
      (rule.filter === undefined || selectMatches(record.candidate, rule.filter, view));
    if (!matches(own)) return total;
    if (rule.commanderOnly === true && spell.card?.isCommander !== true) return total;
    if (rule.yourTurnOnly === true && ctx.state.currentTurnPlayer !== spell.controllerId)
      return total;
    if (
      rule.maxManaValue !== undefined &&
      own.manaValue > evaluateValueIn(ctx, rule.maxManaValue, view)
    )
      return total;
    if (
      (rule.firstEachTurn === true || rule.nextMatchingSpell === true) &&
      castThisTurn.slice(rule.afterSpells ?? 0).filter(matches).length !== 1
    )
      return total;
    return total + (rule.times ?? 1);
  }, 0);
}

/**
 * Keyword abilities that trigger when their spell is cast. Cascade is attached to the spell
 * rather than a battlefield permanent, so it is queued beside ordinary cast triggers after the
 * spell has entered the stack.
 */
export function queueKeywordCastTriggers(ctx: GameContext, spell: EngineStackObject): void {
  const def = spellDefinitionOf(ctx, spell);
  // Replicate (CR 702.56a): "When you cast this spell, if a replicate cost was paid for it, copy
  // it for each time its replicate cost was paid."
  const replicated = spell.optionalCostCounts?.replicate ?? 0;
  if (replicated > 0) {
    ctx.state.pendingTriggers.push({
      controllerId: spell.controllerId,
      sourceCardId: spell.sourceCardId,
      sourceOracleId: spell.sourceOracleId,
      sourceName: spell.description,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [
          {
            op: 'replicateCopies',
            count: replicated,
            spell: castSpellSnapshot(ctx, spell, def),
          },
        ],
        description: `Replicate ${replicated}`,
      },
    });
  }
  // Storm (CR 702.40a): "When you cast this spell, copy it for each other spell that was cast
  // before it this turn. You may choose new targets for the copies." Every player's spells
  // count; this one was already counted as it became cast, and no later spell can be "before" it.
  const stormCount = def.keywords.filter((keyword) => keyword === 'storm').length;
  if (stormCount > 0) {
    const before =
      ctx.state.players.reduce((total, player) => total + player.spellsCastThisTurn, 0) - 1;
    for (let i = 0; i < stormCount; i++)
      ctx.state.pendingTriggers.push({
        controllerId: spell.controllerId,
        sourceCardId: spell.sourceCardId,
        sourceOracleId: spell.sourceOracleId,
        sourceName: spell.description,
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'replicateCopies',
              count: Math.max(0, before),
              spell: castSpellSnapshot(ctx, spell, def),
            },
          ],
          description: `Storm (${Math.max(0, before)})`,
        },
      });
  }
  const keywordTrigger = (name: string, effect: Effect): void => {
    ctx.state.pendingTriggers.push({
      controllerId: spell.controllerId,
      sourceCardId: spell.sourceCardId,
      sourceOracleId: spell.sourceOracleId,
      sourceName: spell.description,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [effect],
        description: name,
      },
    });
  };
  // Casualty (CR 702.153a): "When you cast this spell, if a casualty cost was paid for it, copy it."
  for (let i = 0; i < (spell.casualtyPaid ?? 0); i++)
    keywordTrigger('Casualty', {
      op: 'replicateCopies',
      count: 1,
      spell: castSpellSnapshot(ctx, spell, def),
    });
  for (const grant of grantedSpellKeywords(ctx, spell.controllerId, {
    def,
    cardId: spell.sourceCardId,
  })) {
    // Gravestorm (CR 702.69a): a copy for each permanent put into a graveyard this turn.
    if (grant.ability === 'gravestorm') {
      const buried = ctx.state.turnHistory?.permanentsToGraveyards ?? 0;
      keywordTrigger(`Gravestorm (${buried})`, {
        op: 'replicateCopies',
        count: buried,
        spell: castSpellSnapshot(ctx, spell, def),
      });
    }
    if (grant.ability === 'ripple')
      keywordTrigger(`Ripple ${grant.cards}`, {
        op: 'ripple',
        cards: grant.cards,
        name: spell.description,
      });
    // Demonstrate (CR 702.144a).
    if (grant.ability === 'demonstrate')
      keywordTrigger('Demonstrate', {
        op: 'replicateCopies',
        count: 1,
        optional: true,
        opponentCopiesToo: true,
        spell: castSpellSnapshot(ctx, spell, def),
      });
  }
  const cascadeCount =
    def.keywords.filter((keyword) => keyword === 'cascade').length + grantedCascades(ctx, spell);
  if (cascadeCount === 0) return;

  const manaValue = spellManaValue(def, spell.announcedX);
  for (let i = 0; i < cascadeCount; i++) {
    ctx.state.pendingTriggers.push({
      controllerId: spell.controllerId,
      sourceCardId: spell.sourceCardId,
      sourceOracleId: spell.sourceOracleId,
      sourceName: spell.description,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'cascade' }],
        description: 'Cascade',
      },
      scope: { spellManaValue: manaValue },
    });
    debug(ctx, 'stack', spell.description + ' — Cascade keyword trigger queued');
  }
}
/**
 * Mana value of a card (CR 202.3). `{X}` counts as the value announced for it (CR 202.3b) when
 * it is on the stack, or 0 off the stack — which is why this takes the announced X rather than
 * reading the printed cost alone: Lozhan off an X spell would otherwise always deal 0, and a
 * card sitting in a hand (`handToBattlefield`'s mana-value bound) is correctly valued at X=0.
 */
export function spellManaValue(def: CardDefinition, announcedX: number | undefined): number {
  const cost = def.manaCost;
  if (cost === null) return 0;
  const colored = Object.values(cost.colored).reduce((sum, n) => sum + n, 0);
  return (
    cost.generic +
    colored +
    cost.colorless +
    (cost.hybrid?.length ?? 0) +
    (cost.phyrexian?.length ?? 0) +
    (cost.snow ?? 0) +
    (cost.x ?? 0) * (announcedX ?? 0)
  );
}

/** Resolve a simultaneous graveyard move using pre-event characteristics and watchers. */
export function* movePermanentsToGraveyard(
  ctx: GameContext,
  permanents: EnginePermanent[],
  reason?: 'sacrifice',
  /** Filled with the ids of those that reach a graveyard, tokens included (CR 111.7). */
  buried?: Set<string>,
): GameGen<void> {
  yield* movePermanentsTogether(
    ctx,
    reason === 'sacrifice'
      ? permanents.filter((permanent) => canBeSacrificed(ctx, permanent))
      : permanents,
    { zone: 'graveyard' },
    reason,
    buried,
  );
}

/**
 * Permanents leaving the battlefield in one event, for any destination ("exile all creatures",
 * "return all nonland permanents to their owners' hands"). Every leave and dies trigger is
 * checked against the game as it was before the event (CR 603.10a), so a watcher leaving in the
 * same event still sees the others leave, and each one is read with its last-known information.
 */
export function* movePermanentsTogether(
  ctx: GameContext,
  permanents: EnginePermanent[],
  destination:
    | Pick<MoveDestination, 'zone' | 'libraryPosition'>
    | ((permanent: EnginePermanent) => Pick<MoveDestination, 'zone' | 'libraryPosition'>),
  reason?: 'sacrifice',
  buried?: Set<string>,
): GameGen<(EngineCardObject | EnginePermanent | null)[]> {
  if (permanents.length === 0) return [];
  const destinationOf = (permanent: EnginePermanent) =>
    typeof destination === 'function' ? destination(permanent) : destination;
  // Plan the entire event before a departure can change controllers or other board facts.
  const plannedDestinations = new Map(
    permanents.map((permanent) => [permanent.id, destinationOf(permanent)]),
  );
  const departureFacts = new Map(
    permanents.map((perm) => [perm.id, captureObjectFacts(ctx, perm)]),
  );
  const replacements = new Map<string, GraveyardReplacement>();
  for (const perm of permanents) {
    replacements.set(
      perm.id,
      yield* graveyardDestination(
        ctx,
        perm,
        leavesBattlefieldTo(perm, plannedDestinations.get(perm.id)!.zone),
      ),
    );
  }
  const destinations = new Map(
    [...replacements].map(([id, replaced]) => [id, replaced.zone] as const),
  );
  // Only what really reaches the graveyard dies.
  const dying = permanents.filter((perm) => destinations.get(perm.id) === 'graveyard');
  for (const perm of dying) {
    recordCreatureDeath(ctx, perm);
    buried?.add(perm.id);
  }
  // Revolt, for each permanent of the event (`queueLeaveBattlefieldTriggers` does the single moves).
  for (const perm of permanents)
    recordLeftBattlefield(ctx, perm, destinations.get(perm.id) === 'graveyard');
  const pendingStart = ctx.state.pendingTriggers.length;
  if (reason === 'sacrifice') {
    for (const permanent of permanents) recordSacrifice(ctx, permanent);
    queueTriggersForEvent(
      ctx,
      'sacrificed',
      permanents.map((permanent) => ({ permanent })),
    );
  }
  queueTriggersForEvent(
    ctx,
    'leavesBattlefield',
    permanents.map((permanent) => ({
      permanent,
      toZone: destinations.get(permanent.id)!,
    })),
  );
  for (const perm of permanents)
    if (perm.attachedTo !== null) noteUnattached(ctx, perm, perm.attachedTo);
  queueTriggersForEvent(
    ctx,
    'dies',
    dying.map((permanent) => ({ permanent })),
  );
  // Watchers and last-known facts are captured before any member leaves. Destination
  // incarnations become available only during movement; bind them to these exact firings.
  const departureTriggers = ctx.state.pendingTriggers.slice(pendingStart);
  const moved: (EngineCardObject | EnginePermanent | null)[] = [];
  for (const perm of permanents) {
    const next = yield* moveObject(ctx, perm, {
      ...plannedDestinations.get(perm.id)!,
      zone: destinations.get(perm.id)!,
      ...(replacements.get(perm.id)!.shuffle === true ? { shuffleIntoLibrary: true as const } : {}),
      deferLeaveProcessing: true,
      deferCardZoneTriggers: true,
      lastKnownFacts: departureFacts.get(perm.id)!,
    });
    moved.push(next);
    if (perm.firstDestinationObjectId !== undefined) {
      for (const trigger of departureTriggers) {
        if (trigger.scope?.eventObjectId === perm.id)
          trigger.scope.eventObjectDestinationId = perm.firstDestinationObjectId;
      }
    }
  }
  // Linked returns happen after every member has left; ETB effects cannot change
  queueCardZoneTriggers(
    ctx,
    'putIntoGraveyardFromAnywhere',
    moved.filter((card): card is EngineCardObject => card !== null && card.zone === 'graveyard'),
    [],
    true,
    new Map(permanents.map((permanent) => [permanent.cardId, departureFacts.get(permanent.id)!])),
  );
  endEffectsBoundTo(ctx, permanents);
  // which other permanents were dying in the same event.
  for (const perm of permanents) yield* returnExiledUntilLeaves(ctx, perm.cardId);
  return moved;
}

function queueLeaveBattlefieldTriggers(ctx: GameContext, obj: EngineObject, to: Zone): void {
  const perm = obj as EnginePermanent;
  if (perm.controllerId === undefined) return;
  // Revolt: "if a permanent left the battlefield under your control this turn".
  recordLeftBattlefield(ctx, perm, to === 'graveyard');
  // "leaves the battlefield" — for any destination, read with last-known information.
  queueTriggersForEvent(ctx, 'leavesBattlefield', [{ permanent: perm, toZone: to }]);
  if (perm.attachedTo !== null) noteUnattached(ctx, perm, perm.attachedTo);
  // "dies" means battlefield → graveyard (CR 700.4). The pre-move battlefield object
  // carries the controller.
  if (to === 'graveyard') {
    recordCreatureDeath(ctx, perm);
    queueTriggersForObject(ctx, 'dies', perm);
  }
  endEffectsBoundTo(ctx, [perm]);
}

/**
 * "For as long as The Wondrous Wasp remains on the battlefield" is over at once (CR 611.2b), in the
 * middle of a resolution too. Called after the triggers that look back at the source leaving.
 */
function endEffectsBoundTo(ctx: GameContext, gone: readonly EnginePermanent[]): void {
  const over = ({ expires }: { expires: AttackRequirementEntry['expires'] }): boolean =>
    expires.kind === 'whileInPlay' && gone.some(({ id }) => id === expires.objectId);
  if (ctx.state.attackRequirements?.some(over) === true)
    ctx.state.attackRequirements = ctx.state.attackRequirements.filter((entry) => !over(entry));
  if (ctx.state.blockRestrictions?.some(over) === true)
    ctx.state.blockRestrictions = ctx.state.blockRestrictions.filter((entry) => !over(entry));
  if (!ctx.state.effects.some((effect) => effect.whileSourceObjectId !== undefined)) return;
  const ids = new Set(gone.map((perm) => perm.id));
  ctx.state.effects = ctx.state.effects.filter(
    ({ whileSourceObjectId }) => whileSourceObjectId === undefined || !ids.has(whileSourceObjectId),
  );
}

/** "If you've sacrificed a Food this turn" (Bonecache Overseer), for the player who did. */
function recordSacrifice(ctx: GameContext, perm: EnginePermanent): void {
  if (!computeCharacteristics(ctx, perm).subtypes.includes('Food')) return;
  ((ctx.state.turnHistory ??= {}).foodSacrificed ??= {})[perm.controllerId] = true;
}

/** Count a dying creature, and whether it died modified (CR 700.9), before it leaves. */
function recordCreatureDeath(ctx: GameContext, perm: EnginePermanent): void {
  const { types } = computeCharacteristics(ctx, perm);
  // "If an enchantment was put into your graveyard from the battlefield this turn" (Kami of
  // Transience): its owner's graveyard, whoever controlled it.
  if (types.includes('Enchantment'))
    ((ctx.state.turnHistory ??= {}).enchantmentToGraveyard ??= {})[perm.ownerId] = true;
  if (!types.includes('Creature')) return;
  ctx.state.creaturesDiedThisTurn += 1;
  if (isModified(ctx, perm))
    (ctx.state.modifiedCreatureDiedThisTurn ??= {})[perm.controllerId] = true;
  // "If a creature died under your control this turn": as it last existed (CR 603.10a).
  if (!gameReadsTurnHistoryRecords(ctx)) return;
  const candidate = (perm.lastKnownFacts ?? captureObjectFacts(ctx, perm)).candidate;
  ((ctx.state.turnHistory ??= {}).died ??= []).push({
    ...candidate,
    ownerId: perm.ownerId,
    controllerId: perm.controllerId,
  });
}

/**
 * Whether any definition in this game counts the turn's entered or died records
 * (`turnHistoryCount`). Capturing a permanent's characteristics as it enters or dies runs the
 * layer system, so a game none of whose cards can read the records skips them. Every definition
 * a game can come to use is derived from one already registered (a copy of a card copies its
 * definition), so a game whose definitions read none never needs them. Checked per definition
 * object once, again only as definitions are added.
 */
type Scan = { size: number; reads: boolean };
const KIND_SCANS = new Map<
  string,
  { games: WeakMap<object, Scan>; defs: WeakMap<object, boolean> }
>();
/** Whether any definition in this game mentions this kind of value or condition. */
export function gameReads(ctx: GameContext, kind: string): boolean {
  let scans = KIND_SCANS.get(kind);
  if (scans === undefined)
    KIND_SCANS.set(kind, (scans = { games: new WeakMap(), defs: new WeakMap() }));
  const cached = scans.games.get(ctx.defs);
  if (cached !== undefined && (cached.reads || cached.size === ctx.defs.size)) return cached.reads;
  let reads = false;
  for (const def of ctx.defs.values()) {
    let readsHere = scans.defs.get(def);
    if (readsHere === undefined) {
      readsHere = JSON.stringify(def).includes(`"${kind}"`);
      scans.defs.set(def, readsHere);
    }
    if (readsHere) {
      reads = true;
      break;
    }
  }
  scans.games.set(ctx.defs, { size: ctx.defs.size, reads });
  return reads;
}
function gameReadsTurnHistoryRecords(ctx: GameContext): boolean {
  return [
    'turnHistoryCount',
    'attackedWith',
    'attackedBy',
    'controllerDamagedBy',
    'damagedBy',
  ].some((kind) => gameReads(ctx, kind));
}

/** "During any turn you attacked with a Rogue": the attackers, as they were declared. */
export function recordAttackedHistory(
  ctx: GameContext,
  attackers: readonly EnginePermanent[],
): void {
  if (!gameReadsTurnHistoryRecords(ctx)) return;
  ((ctx.state.turnHistory ??= {}).attacked ??= []).push(
    ...attackers.map((perm) => captureObjectFacts(ctx, perm).candidate),
  );
  // Attacking a planeswalker isn't attacking its controller (CR 506.2).
  for (const perm of attackers)
    if (perm.attacking !== null && perm.attackingPlaneswalker === null)
      (ctx.state.turnHistory.attackedPlayers ??= []).push({
        playerId: perm.attacking,
        attacker: captureObjectFacts(ctx, perm).candidate,
      });
}

/** What dealt damage, as it did: to a permanent (Shelob), or combat damage to a player. */
export function recordDamageDealer(
  ctx: GameContext,
  dealer: EnginePermanent | undefined,
  to: { permanent: EnginePermanent } | { combatPlayerId: PlayerId },
): void {
  if (dealer === undefined || !gameReadsTurnHistoryRecords(ctx)) return;
  const { candidate } = captureObjectFacts(ctx, dealer);
  if ('permanent' in to) (to.permanent.damagedByFactsThisTurn ??= []).push(candidate);
  else
    ((ctx.state.turnHistory ??= {}).combatDamagers ??= []).push({
      playerId: to.combatPlayerId,
      objectId: dealer.id,
      dealer: candidate,
    });
}

/** "Investigate" done `times` times (CR 701.16a): each one is an event of its own. */
export function noteInvestigated(ctx: GameContext, playerId: PlayerId, times: number): void {
  for (let n = 0; n < times; n++) {
    const counts = ((ctx.state.turnHistory ??= {}).investigated ??= {});
    const before = counts[playerId] ?? 0;
    counts[playerId] = before + 1;
    queuePlayerTriggersForEvent(ctx, 'investigates', playerId, undefined, undefined, before === 0);
  }
}

/** Revolt: "if a permanent left the battlefield under your control this turn". */
function recordLeftBattlefield(ctx: GameContext, perm: EnginePermanent, buried: boolean): void {
  if (buried) {
    const history = (ctx.state.turnHistory ??= {});
    history.permanentsToGraveyards = (history.permanentsToGraveyards ?? 0) + 1;
    if (computeCharacteristics(ctx, perm).types.includes('Artifact'))
      history.artifactsToGraveyards = (history.artifactsToGraveyards ?? 0) + 1;
  }
  ((ctx.state.turnHistory ??= {}).permanentLeftBattlefield ??= {})[perm.controllerId] = true;
  // Void: as it last existed on the battlefield (CR 603.10a).
  if (
    ctx.state.turnHistory.voidHappened !== true &&
    !computeCharacteristics(ctx, perm).types.includes('Land')
  )
    ctx.state.turnHistory.voidHappened = true;
}

/**
 * "If an artifact entered the battlefield under your control this turn": as it entered. Every way
 * onto the battlefield calls it: `moveObject`, `createToken`, and a resolving copy of a permanent
 * spell (CR 608.3f). Phasing in is not entering (CR 702.26d). `created` marks a created token.
 */
export function recordEnteredHistory(
  ctx: GameContext,
  perm: EnginePermanent,
  created = false,
): void {
  if (!gameReadsTurnHistoryRecords(ctx)) return;
  const candidate = ctx.state.battlefield.includes(perm)
    ? captureObjectFacts(ctx, perm).candidate
    : perm.lastKnownFacts?.candidate;
  if (candidate === undefined) return;
  const record = { ...candidate, controllerId: perm.controllerId };
  const history = (ctx.state.turnHistory ??= {});
  (history.entered ??= []).push(record);
  if (created) (history.created ??= []).push(record);
}

/**
 * Descend (CR 700.11: a permanent card was put into its owner's graveyard from anywhere) and "a
 * card left your graveyard this turn". Tokens never get here: they cease to exist on leaving the
 * battlefield (CR 704.5d), and a token card is not a card in a graveyard.
 */
function recordGraveyardHistory(ctx: GameContext, card: EngineObject, from: Zone, to: Zone): void {
  if (from === to) return;
  if (from === 'graveyard') recordCardLeftGraveyard(ctx, card.ownerId);
  if (to !== 'graveyard') return;
  const buried = ((ctx.state.turnHistory ??= {}).cardsToGraveyard ??= {});
  buried[card.ownerId] = (buried[card.ownerId] ?? 0) + 1;
  if (from === 'hand' || from === 'library') {
    const counts = ((ctx.state.turnHistory ??= {}).cardsToGraveyardFromHandOrLibrary ??= {});
    counts[card.ownerId] = (counts[card.ownerId] ?? 0) + 1;
  }
  // The printed card types; a card a test registers no definition for falls back to its own
  // front-face type line.
  const types =
    ctx.defs.get(card.oracleId)?.types ??
    (card.typeLine.split(' // ')[0] ?? '').split(' — ')[0]!.split(' ');
  if (PERMANENT_CARD_TYPES.some((type) => types.includes(type)))
    ((ctx.state.turnHistory ??= {}).descended ??= {})[card.ownerId] = true;
  if (types.includes('Creature'))
    ((ctx.state.turnHistory ??= {}).creatureCardToGraveyard ??= {})[card.ownerId] = true;
  if (types.includes('Land'))
    ((ctx.state.turnHistory ??= {}).landCardToGraveyardAt ??= {})[card.ownerId] ??=
      ctx.state.instructionNum ?? 0;
}

/**
 * "A card left your graveyard this turn", for its owner. `moveObject` records it, and so does a
 * cast from a graveyard (flashback, escape), which takes the card straight to the stack.
 */
export function recordCardLeftGraveyard(ctx: GameContext, ownerId: PlayerId): void {
  const history = (ctx.state.turnHistory ??= {});
  (history.cardLeftGraveyard ??= {})[ownerId] = true;
  const counts = (history.cardsLeftGraveyard ??= {});
  counts[ownerId] = (counts[ownerId] ?? 0) + 1;
}

const PERMANENT_CARD_TYPES = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Land',
  'Planeswalker',
] as const;

/** What a trigger scan reads of an ability's source, on the battlefield or in a graveyard. */
interface TriggerWatcher {
  id: ObjectId;
  cardId: CardId;
  oracleId: OracleId;
  name: string;
  controllerId: PlayerId;
  abilities: readonly Ability[];
  /** How many times one event makes its abilities trigger. */
  copies: (attackers: readonly EnginePermanent[]) => number;
}

/**
 * The graveyard cards with a triggered ability that functions there (CR 113.6k, Squee, Goblin
 * Nabob), under their owner's control. Effects that make a permanent's abilities trigger
 * additional times do not reach them.
 */
export function graveyardWatchers(ctx: GameContext): TriggerWatcher[] {
  const watchers: TriggerWatcher[] = [];
  for (const player of ctx.state.players) {
    for (const card of player.graveyard) {
      const abilities = ctx.defs
        .get(card.oracleId)
        ?.triggers.filter((ability) => ability.functionsInGraveyard === true);
      if (abilities === undefined || abilities.length === 0) continue;
      watchers.push({
        id: card.id,
        cardId: card.cardId,
        oracleId: card.oracleId,
        name: card.name,
        controllerId: card.ownerId,
        abilities,
        copies: () => 1,
      });
    }
  }
  return watchers;
}

/**
 * What an emblem's trigger names as its source: the emblem itself, or, for a delayed trigger that
 * lasts the turn, the source of the ability that made it (CR 603.7d-e).
 */
function emblemSource(emblem: EngineEmblem): {
  sourceCardId: CardId;
  sourceObjectId?: ObjectId;
  sourceOracleId: OracleId;
} {
  return emblem.thisTurn ?? { sourceCardId: emblem.id, sourceOracleId: '' as OracleId };
}

/**
 * Queue the `attackDeclared` triggers (CR 508.2a) for one declaration: `declared` is every creature
 * declared as an attacker, of any player. Per watcher ability and attacking player the attackers
 * form a group — all of that player's attackers, or only those attacking the player `attacking`
 * names, one group per attacked player with `perDefender`. The group's size is a trigger
 * condition checked now (`minAttackers`), and the group is remembered by object for resolution.
 */
export function queueAttackDeclarationTriggers(
  ctx: GameContext,
  declared: readonly EnginePermanent[],
): void {
  if (declared.length === 0) return;
  assertTriggerEventFamily('attackDeclared', 'attackDeclaration');
  // Queueing changes only the pending triggers, which no layer reads (`withReadScope`).
  withReadScope(ctx, () => queueAttackDeclarationTriggersIn(ctx, declared));
}

function queueAttackDeclarationTriggersIn(
  ctx: GameContext,
  declared: readonly EnginePermanent[],
): void {
  const attackingPlayers = [...new Set(declared.map((a) => a.controllerId))];
  // "When you next attack this turn" (All-Out Assault).
  ctx.state.delayedTriggers = ctx.state.delayedTriggers.filter((delayed) => {
    if (delayed.when !== 'attackDeclared' || !attackingPlayers.includes(delayed.controllerId))
      return true;
    ctx.state.pendingTriggers.push({
      controllerId: delayed.controllerId,
      sourceCardId: delayed.sourceCardId,
      sourceOracleId: delayed.sourceOracleId,
      sourceName: 'Delayed Trigger',
      ability: delayed.ability,
    });
    return false;
  });
  const watchers: (TriggerWatcher & { attachedTo: string | null })[] = [
    ...ctx.state.battlefield.map((source) => ({
      id: source.id,
      cardId: source.cardId,
      oracleId: source.oracleId,
      name: source.name,
      controllerId: source.controllerId,
      attachedTo: source.attachedTo,
      abilities: triggersOf(ctx, source).filter((ability) => ability.functionsInGraveyard !== true),
      copies: (attackers: readonly EnginePermanent[]) =>
        1 +
        additionalTypedTriggerCopies(ctx, source) +
        additionalEventTriggerCopies(
          ctx,
          source,
          'attacks',
          attackers.map((permanent) => ({ permanent })),
        ),
    })),
    ...graveyardWatchers(ctx).map((watcher) => ({ ...watcher, attachedTo: null })),
    // "Whenever you attack this turn" (Dalkovan Encampment), and an emblem that says the same.
    ...ctx.state.players.flatMap((player) =>
      player.emblems.map((emblem) => {
        const { sourceCardId, sourceObjectId, sourceOracleId } = emblemSource(emblem);
        return {
          id: sourceObjectId ?? emblem.id,
          cardId: sourceCardId,
          oracleId: sourceOracleId,
          name: emblem.name,
          controllerId: emblem.controllerId,
          abilities: emblem.abilities,
          attachedTo: null,
          copies: () => 1,
        };
      }),
    ),
  ];
  for (const source of watchers) {
    for (const ability of source.abilities) {
      const spec = ability.trigger;
      if (spec === undefined || spec.when !== 'attackDeclared') continue;
      const watcherId = source.controllerId;
      const enchantedPlayerId =
        source.attachedTo !== null && ctx.state.players.some((p) => p.id === source.attachedTo)
          ? source.attachedTo
          : undefined;
      const opponentIds = new Set(opponentsOf(ctx, watcherId).map((p) => p.id));
      const targetPlayerOf = (
        who: 'you' | 'opponent' | 'enchantedPlayer',
        id: PlayerId,
      ): boolean =>
        who === 'you'
          ? id === watcherId
          : who === 'opponent'
            ? opponentIds.has(id)
            : id === enchantedPlayerId;
      for (const attackingPlayerId of attackingPlayers) {
        const attackerOk =
          spec.attacker === 'you'
            ? attackingPlayerId === watcherId
            : spec.attacker === 'opponent'
              ? opponentIds.has(attackingPlayerId)
              : spec.attacker === 'otherPlayer'
                ? attackingPlayerId !== watcherId
                : spec.attacker === 'enchantedPlayer'
                  ? attackingPlayerId === enchantedPlayerId
                  : true;
        if (!attackerOk) continue;
        const attackerFilter = spec.attackerFilter;
        const mine = declared.filter(
          (a) =>
            a.controllerId === attackingPlayerId &&
            (attackerFilter === undefined ||
              matchesSelector(ctx, a, attackerFilter, {
                cardId: source.cardId,
                objectId: source.id,
                controllerId: watcherId,
                attachedToCardId: null,
              })),
        );
        // Attacking a planeswalker is not attacking its controller (CR 506.2); one removed from
        // combat attacks nothing.
        const filter = spec.attacking;
        const members =
          filter === undefined
            ? mine
            : mine.filter(
                (a) =>
                  a.attacking !== null &&
                  targetPlayerOf(filter.who, a.attacking) &&
                  (a.attackingPlaneswalker === null
                    ? filter.planeswalkersOnly !== true
                    : filter.planeswalkers && attackedPlaneswalker(ctx, a) !== null),
              );
        const groups: { members: EnginePermanent[]; attackedPlayerId?: PlayerId }[] =
          spec.perDefender === true
            ? [...new Set(members.map((a) => a.attacking as PlayerId))].map((defenderId) => ({
                members: members.filter((a) => a.attacking === defenderId),
                attackedPlayerId: defenderId,
              }))
            : [{ members }];
        for (const group of groups) {
          if (group.members.length < (spec.minAttackers ?? 1)) continue;
          const groupScope = {
            eventPlayerId: attackingPlayerId,
            attackGroupIds: group.members.map((a) => a.id),
            ...(readsEventGroup(ability) ? { eventGroupIds: group.members.map((a) => a.id) } : {}),
            ...(group.attackedPlayerId === undefined
              ? {}
              : { attackedPlayerId: group.attackedPlayerId }),
            attackedWatcher: mine.some(
              (a) => a.attacking === watcherId && a.attackingPlaneswalker === null,
            ),
            triggerCount: group.members.length,
          } satisfies TriggerScope;
          const from: SelectorSource = {
            cardId: source.cardId,
            objectId: source.id,
            controllerId: watcherId,
            attachedToCardId: null,
            ...groupScope,
          };
          if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, from))
            continue;
          const copies = source.copies(group.members);
          for (let copy = 0; copy < copies; copy++) {
            ctx.state.pendingTriggers.push({
              controllerId: watcherId,
              sourceCardId: source.cardId,
              sourceObjectId: source.id,
              sourceOracleId: source.oracleId,
              sourceName: source.name,
              ability,
              scope: groupScope,
            });
            debug(ctx, 'stack', `attackDeclared trigger queued: ${source.name}`);
          }
        }
      }
    }
  }
}

/**
 * "Until SOURCE leaves the battlefield" (Conclave Tribunal, CR 610.2b): when the source itself
 * leaves — regardless of where it goes — every card it exiled this way comes back, under the control
 * of its owner (CR 610.3c). Each return is a normal zone change (a NEW object, "enters"
 * triggers included), just like any other return from exile.
 */
export function* returnExiledUntilLeaves(ctx: GameContext, sourceCardId: CardId): GameGen<void> {
  // "Phases out until this leaves the battlefield" (Oubliette) ends with it; phasing out isn't leaving.
  phaseIn(ctx, ctx.state.currentTurnPlayer, ({ untilSourceLeaves }) => {
    const id = untilSourceLeaves?.sourceId;
    return (
      id !== undefined &&
      !ctx.state.battlefield.some((perm) => perm.id === id) &&
      ctx.state.phasedOut?.some((record) => record.permanent.id === id) !== true
    );
  });
  const entries = ctx.state.exiledUntilLeaves[sourceCardId];
  if (entries === undefined) return;
  delete ctx.state.exiledUntilLeaves[sourceCardId];
  for (const entry of entries) {
    const exiled = ctx.state.exile.find((c) =>
      entry.objectId === undefined ? c.cardId === entry.cardId : c.id === entry.objectId,
    );
    if (exiled === undefined || playerById(ctx, exiled.ownerId).hasLost) continue;
    if (entry.returnTo === 'hand') yield* moveObject(ctx, exiled, { zone: 'hand' });
    else yield* moveObject(ctx, exiled, { zone: 'battlefield', controllerId: exiled.ownerId });
  }
}

/**
 * State triggers (CR 603.8), checked whenever abilities are about to be put on the stack: one whose
 * state is true triggers unless it is already waiting or on the stack.
 */
export function queueStateTriggers(ctx: GameContext): void {
  // Permanents that were given one (Olivia, Crimson Bride); the layers are read only for these.
  const granted = new Set(
    ctx.state.effects
      .filter((effect) =>
        effect.changes?.some(
          ({ op }) => 'addTrigger' in op && op.addTrigger.trigger?.when === 'stateIs',
        ),
      )
      .flatMap((effect) => effect.targetObjectIds ?? []),
  );
  for (const perm of ctx.state.battlefield) {
    if (
      !granted.has(perm.id) &&
      !getDefByOracleId(ctx, perm.oracleId, perm.name).triggers.some(
        (ability) => ability.trigger?.when === 'stateIs',
      )
    )
      continue;
    for (const ability of triggersOf(ctx, perm)) {
      const spec = ability.trigger;
      if (spec?.when !== 'stateIs') continue;
      const already =
        ctx.state.pendingTriggers.some(
          (pending) =>
            pending.sourceObjectId === perm.id && pending.ability.trigger?.when === 'stateIs',
        ) ||
        ctx.state.stack.some(
          (entry) => entry.sourceId === perm.id && entry.ability?.trigger?.when === 'stateIs',
        );
      if (already) continue;
      const source = { cardId: perm.cardId, objectId: perm.id, controllerId: perm.controllerId };
      if (!evaluateCondition(ctx, spec.state, source)) continue;
      ctx.state.pendingTriggers.push({
        controllerId: perm.controllerId,
        sourceCardId: perm.cardId,
        sourceObjectId: perm.id,
        sourceOracleId: perm.oracleId,
        sourceName: perm.name,
        ability,
      });
      debug(ctx, 'stack', `state trigger queued: ${perm.name}`);
    }
  }
}

/**
 * "Whenever you activate an ability that isn't a mana ability" (Verrak, Rowan Kenrith's emblem):
 * queued once `ability` is on the stack with its costs paid (CR 602.2i). A copy of an ability is
 * not activated (CR 707.10), so copies never get here. `lifePaid` is the life paid as part of the
 * activation's total cost, Phyrexian mana included.
 */
export function queueActivationTriggers(
  ctx: GameContext,
  ability: EngineStackObject,
  lifePaid: number,
  source?: EnginePermanent,
  loyalty = false,
): void {
  assertTriggerEventFamily('activatesAbility', 'player');
  // Queueing changes only the pending triggers, which no layer reads (`withReadScope`).
  withReadScope(ctx, () => queueActivationTriggersIn(ctx, ability, lifePaid, source, loyalty));
}

function queueActivationTriggersIn(
  ctx: GameContext,
  ability: EngineStackObject,
  lifePaid: number,
  source: EnginePermanent | undefined,
  loyalty: boolean,
): void {
  const playerId = ability.controllerId;
  // "When you spend this mana to … activate an ability, copy that … ability" (Sunken Palace) was
  // queued by the payment.
  for (const pending of ctx.state.pendingTriggers)
    if (pending.controllerId === playerId && pending.sourceCardId.startsWith('mana:'))
      pending.ability = bindActivatedAbility(pending.ability, ability, lifePaid);
  // The permanent as it is, or last was when its own cost removed it (CR 608.2h).
  const sourceCandidate = (): SelectorCandidate | undefined =>
    source === undefined
      ? undefined
      : (source.lastKnownFacts ?? captureObjectFacts(ctx, source)).candidate;
  const watchers: {
    controllerId: PlayerId;
    sourceCardId: string;
    sourceObjectId?: ObjectId;
    sourceOracleId: OracleId;
    sourceName: string;
    abilities: Ability[];
    permanent?: EnginePermanent;
  }[] = [
    ...ctx.state.battlefield.map((perm) => ({
      controllerId: perm.controllerId,
      sourceCardId: perm.cardId,
      sourceObjectId: perm.id,
      sourceOracleId: perm.oracleId,
      sourceName: perm.name,
      abilities: triggersOf(ctx, perm),
      permanent: perm,
    })),
    // Emblem triggers (CR 114.4): an emblem has no characteristics of its own.
    ...ctx.state.players.flatMap((player) =>
      player.emblems.map((emblem) => ({
        controllerId: emblem.controllerId,
        ...emblemSource(emblem),
        sourceName: emblem.name,
        abilities: emblem.abilities,
      })),
    ),
  ];
  // "Or activate a loyalty ability this turn" (Repeated Reverberation): one trigger for whichever
  // comes first.
  if (loyalty)
    ctx.state.delayedTriggers = ctx.state.delayedTriggers.filter((delayed) => {
      if (delayed.orLoyaltyAbility === undefined || delayed.controllerId !== playerId) return true;
      ctx.state.pendingTriggers.push({
        controllerId: delayed.controllerId,
        sourceCardId: delayed.sourceCardId,
        sourceOracleId: delayed.sourceOracleId,
        sourceName: 'Delayed Trigger',
        ability: bindActivatedAbility(delayed.orLoyaltyAbility, ability, lifePaid),
        scope: { eventPlayerId: playerId, lifePaid },
      });
      return false;
    });
  for (const watcher of watchers) {
    for (const watched of watcher.abilities) {
      const spec = watched.trigger;
      if (spec === undefined || spec.when !== 'activatesAbility') continue;
      if (spec.player !== 'each' && (spec.player === 'you') !== (watcher.controllerId === playerId))
        continue;
      if (spec.lifePaid === true && lifePaid <= 0) continue;
      const from: SelectorSource = {
        cardId: watcher.sourceCardId,
        controllerId: watcher.controllerId,
        eventPlayerId: playerId,
        // "An ability of equipped creature" (Illusionist's Bracers).
        attachedToCardId:
          ctx.state.battlefield.find((perm) => perm.id === watcher.permanent?.attachedTo)?.cardId ??
          null,
      };
      if (spec.sourceFilter !== undefined) {
        const candidate = sourceCandidate();
        if (candidate === undefined || !selectMatches(candidate, spec.sourceFilter, from)) continue;
      }
      if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, from)) continue;
      const copies =
        1 +
        (watcher.permanent === undefined
          ? 0
          : additionalTypedTriggerCopies(ctx, watcher.permanent));
      for (let copy = 0; copy < copies; copy++) {
        ctx.state.pendingTriggers.push({
          controllerId: watcher.controllerId,
          sourceCardId: watcher.sourceCardId,
          ...(watcher.sourceObjectId === undefined
            ? {}
            : { sourceObjectId: watcher.sourceObjectId }),
          sourceOracleId: watcher.sourceOracleId,
          sourceName: watcher.sourceName,
          ability: bindActivatedAbility(watched, ability, lifePaid),
          scope: { eventPlayerId: playerId, lifePaid },
        });
        debug(
          ctx,
          'stack',
          `activation trigger queued: ${watcher.sourceName} — ${ability.description}`,
        );
      }
    }
  }
}

/** Bind an activation trigger's `copyActivatedAbility` effects to the ability that was activated. */
function bindActivatedAbility(
  watched: Ability,
  activated: EngineStackObject,
  lifePaid: number,
): Ability {
  // "You may pay {2}. If you do, copy that ability" (Rings of Brighthearth) nests the copy.
  const copies = (effects: readonly Effect[]): boolean =>
    effects.some(
      (effect) =>
        effect.op === 'copyActivatedAbility' ||
        (effect.op === 'conditionalEffect' && copies(effect.then)),
    );
  if (!copies(watched.effects)) return watched;
  const snapshot = stackAbilitySnapshot(activated);
  const bind = (effects: readonly Effect[]): Effect[] =>
    effects.map((effect) => {
      if (effect.op === 'conditionalEffect') return { ...effect, then: bind(effect.then) };
      if (effect.op !== 'copyActivatedAbility') return effect;
      return {
        op: 'copyStackAbility' as const,
        stackAbility: snapshot,
        ...(effect.mayPayLifeAgain === true ? { lifeCost: lifePaid } : {}),
        ...(effect.copies === undefined ? {} : { copies: effect.copies }),
      };
    });
  return { ...watched, effects: bind(watched.effects) };
}

/**
 * "Commit a crime" (CR 700.13): `playerId` cast a spell, activated an ability, or put a triggered
 * ability on the stack whose targets include an opponent, a permanent, spell or ability an
 * opponent controls, or a card in an opponent's graveyard. Once per spell or ability, however
 * many of its targets qualify. A copy is not cast or put there this way, so it commits none.
 */
export function noteCrime(
  ctx: GameContext,
  playerId: PlayerId,
  targets: readonly ObjectId[],
): void {
  if (targets.length === 0) return;
  const opponents = new Set(opponentsOf(ctx, playerId).map((opponent) => opponent.id));
  const crime = targets.some(
    (id) =>
      opponents.has(id as PlayerId) ||
      ctx.state.battlefield.some((perm) => perm.id === id && opponents.has(perm.controllerId)) ||
      ctx.state.stack.some((entry) => entry.id === id && opponents.has(entry.controllerId)) ||
      ctx.state.players.some(
        (player) => opponents.has(player.id) && player.graveyard.some((card) => card.id === id),
      ),
  );
  if (!crime) return;
  ((ctx.state.turnHistory ??= {}).committedCrime ??= {})[playerId] = true;
  emit(ctx, 'crime', { player: playerId }, playerId);
  queuePlayerTriggersForEvent(ctx, 'commitsCrime', playerId);
}

/** "When you cast a spell this way", "whenever you play a land … this way" (Apple of Eden). */
export function queueWhenCastThisWay(
  ctx: GameContext,
  card: EngineCardObject,
  playerId: PlayerId,
  manaValue: number,
): void {
  const thisWay = card.whenCastThisWay;
  if (thisWay === undefined || thisWay.controllerId !== playerId) return;
  ctx.state.pendingTriggers.push({
    controllerId: thisWay.controllerId,
    sourceCardId: thisWay.sourceCardId,
    sourceOracleId: thisWay.sourceOracleId,
    sourceName: thisWay.sourceName,
    ability: thisWay.ability,
    scope: { spellManaValue: manaValue, eventPlayerId: card.ownerId },
  });
}

/** Whether any card in this game watches the stack like Grip of Chaos, per definition count. */
const stackPutWatched = new WeakMap<object, { size: number; watched: boolean }>();

/**
 * Queue "whenever a spell or ability is put onto the stack, if it has a single target" for `entry`
 * (Grip of Chaos): one targeting occurrence, an object named twice counting twice (CR 115.9a).
 */
export function queueStackPutTriggers(ctx: GameContext, entry: EngineStackObject): void {
  let known = stackPutWatched.get(ctx.defs);
  if (known?.size !== ctx.defs.size) {
    known = {
      size: ctx.defs.size,
      watched: [...ctx.defs.values()].some((def) =>
        def.triggers.some((ability) => ability.trigger?.when === 'putOntoStackWithOneTarget'),
      ),
    };
    stackPutWatched.set(ctx.defs, known);
  }
  if (!known.watched || spellTargetOccurrences(entry).length !== 1) return;
  withReadScope(ctx, () => {
    for (const perm of ctx.state.battlefield)
      for (const ability of triggersOf(ctx, perm)) {
        if (ability.trigger?.when !== 'putOntoStackWithOneTarget') continue;
        const copies = 1 + additionalTypedTriggerCopies(ctx, perm);
        for (let copy = 0; copy < copies; copy++)
          ctx.state.pendingTriggers.push({
            controllerId: perm.controllerId,
            sourceCardId: perm.cardId,
            sourceObjectId: perm.id,
            sourceOracleId: perm.oracleId,
            sourceName: perm.name,
            ability: {
              ...ability,
              effects: ability.effects.map((effect) =>
                effect.op === 'reselectAtRandom' ? { ...effect, stackObjectId: entry.id } : effect,
              ),
            },
            scope: { eventPlayerId: entry.controllerId },
          });
      }
  });
}

/** "Whenever you play a land" (CR 305.4): `played` is what entered, from the zone `from`. */
export function queueLandPlayed(
  ctx: GameContext,
  playerId: PlayerId,
  played: EngineObject | null,
  from: Zone,
): void {
  const permanent = ctx.state.battlefield.find((candidate) => candidate.id === played?.id);
  queuePlayerTriggersForEvent(
    ctx,
    'playsLand',
    playerId,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    permanent === undefined ? {} : { land: { permanent, from } },
  );
}

/** Mana `playerId` spent to cast one spell, which may reach an expend threshold (CR 700.14). */
export function noteManaSpent(ctx: GameContext, playerId: PlayerId, spent: number): void {
  if (spent <= 0) return;
  const player = playerById(ctx, playerId);
  const before = player.manaSpentThisTurn ?? 0;
  const after = before + spent;
  player.manaSpentThisTurn = after;
  queuePlayerTriggersForEvent(
    ctx,
    'expends',
    playerId,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { expended: { before, after } },
  );
}

export function queuePlayerTriggersForEvent(
  ctx: GameContext,
  when:
    | 'gainsLife'
    | 'losesLife'
    | 'paysLife'
    | 'drawsCard'
    | 'foretells'
    | 'scries'
    | 'searchesLibrary'
    | 'countersSpell'
    | 'proliferates'
    | 'surveils'
    | 'discovers'
    | 'manifestsDread'
    | 'damagePreventedToPlayer'
    | 'playerDealtDamage'
    | 'commitsCrime'
    | 'playsLand'
    | 'expends'
    | 'rollsDice'
    | 'fullyUnlocksRoom'
    | 'votingFinished'
    | 'investigates'
    | 'losesGame'
    | 'putsCounters',
  playerId: PlayerId,
  amount?: number,
  /** `playerDealtDamage`: who controls the source that dealt the damage; it is the event player. */
  sourceControllerId?: PlayerId,
  /** `losesLife` / `gainsLife`: this is the player's first life loss / gain this turn. */
  firstThisTurn?: boolean,
  /** `playerDealtDamage`: the damage was combat damage. */
  combatDamage?: boolean,
  /** `playerDealtDamage`: the permanent that dealt it, when it is one. */
  damagedBy?: EnginePermanent,
  facts: {
    /** `playsLand`: the land as it entered, and the zone it was played from. */
    land?: { permanent: EnginePermanent; from: Zone };
    /** `expends`: the player's total mana spent this turn before and after this payment. */
    expended?: { before: number; after: number };
    /** `manifestsDread`: the card put into the graveyard. */
    leftoverId?: ObjectId;
    /** `rollsDice`: what each die that counts shows, before any modifier (CR 706.2). */
    naturals?: readonly number[];
    /** `putsCounters`: the permanent or player they were put on. */
    putOn?: string;
  } = {},
): void {
  assertTriggerEventFamily(when, 'player');
  /** The event as `ability` sees it from a source `controllerId` controls, or null: no trigger. */
  const eventFor = (
    ability: Ability,
    watcher: { cardId: CardId; id?: ObjectId; controllerId: PlayerId },
  ): { eventPlayerId: PlayerId; oncePerTurn: boolean } | null => {
    const spec = ability.trigger;
    if (spec === undefined || spec.when !== when) return null;
    if (
      (spec.when === 'losesLife' || spec.when === 'gainsLife' || spec.when === 'investigates') &&
      spec.firstTimeEachTurn === true &&
      firstThisTurn !== true
    )
      return null;
    if (
      spec.when === 'drawsCard' &&
      spec.ordinalThisTurn !== undefined &&
      ctx.state.players.find((candidate) => candidate.id === playerId)?.cardsDrawnThisTurn !==
        spec.ordinalThisTurn
    )
      return null;
    if (spec.player === 'you' && watcher.controllerId !== playerId) return null;
    if (
      spec.player === 'opponent' &&
      !opponentsOf(ctx, watcher.controllerId).some((opponent) => opponent.id === playerId)
    )
      return null;
    if (
      spec.when === 'playerDealtDamage' &&
      spec.sourceController === 'opponent' &&
      !opponentsOf(ctx, watcher.controllerId).some((opponent) => opponent.id === sourceControllerId)
    )
      return null;
    if (
      spec.when === 'playerDealtDamage' &&
      spec.sourceController === 'you' &&
      sourceControllerId !== watcher.controllerId
    )
      return null;
    if (spec.when === 'playerDealtDamage' && spec.noncombat === true && combatDamage !== false)
      return null;
    if (spec.when === 'playerDealtDamage' && (amount ?? 0) < (spec.minAmount ?? 0)) return null;
    const eventPlayerId =
      spec.when === 'playerDealtDamage' && sourceControllerId !== undefined
        ? sourceControllerId
        : playerId;
    if (
      spec.when === 'expends' &&
      (facts.expended === undefined ||
        facts.expended.before >= spec.threshold ||
        facts.expended.after < spec.threshold)
    )
      return null;
    if (
      spec.when === 'rollsDice' &&
      spec.natural !== undefined &&
      facts.naturals?.includes(spec.natural) !== true
    )
      return null;
    if (
      spec.when === 'losesGame' &&
      spec.attackedBy !== undefined &&
      ctx.state.turnHistory?.attackedPlayers?.some(
        (attack) =>
          attack.playerId === playerId &&
          selectMatches(attack.attacker, spec.attackedBy as Selector, {
            cardId: watcher.cardId,
            controllerId: watcher.controllerId,
          }),
      ) !== true
    )
      return null;
    if (spec.when === 'playsLand') {
      if (spec.playedFrom !== undefined && facts.land?.from !== spec.playedFrom) return null;
      if (
        spec.filter !== undefined &&
        (facts.land === undefined ||
          !selectMatches(captureObjectFacts(ctx, facts.land.permanent).candidate, spec.filter, {
            cardId: watcher.cardId,
            ...(watcher.id === undefined ? {} : { objectId: watcher.id }),
            controllerId: watcher.controllerId,
          }))
      )
        return null;
    }
    const source: SelectorSource = {
      cardId: watcher.cardId,
      ...(watcher.id === undefined ? {} : { objectId: watcher.id }),
      controllerId: watcher.controllerId,
      eventPlayerId,
    };
    if (
      [spec.eventCondition, spec.condition].some(
        (condition) => condition !== undefined && !evaluateCondition(ctx, condition, source),
      )
    )
      return null;
    return {
      eventPlayerId,
      oncePerTurn: spec.when === 'commitsCrime' && spec.oncePerTurn === true,
    };
  };
  const queue = (
    ability: Ability,
    watcher: Pick<TriggerWatcher, 'cardId' | 'oracleId' | 'name' | 'controllerId'> & {
      id?: ObjectId;
    },
    eventPlayerId: PlayerId,
  ): void => {
    ctx.state.pendingTriggers.push({
      controllerId: watcher.controllerId,
      sourceCardId: watcher.cardId,
      ...(watcher.id === undefined ? {} : { sourceObjectId: watcher.id }),
      sourceOracleId: watcher.oracleId,
      sourceName: watcher.name,
      ability,
      scope: {
        eventPlayerId,
        ...(amount !== undefined ? { damageDealt: amount } : {}),
        ...(facts.leftoverId === undefined ? {} : { eventGroupIds: [facts.leftoverId] }),
      },
      ...(facts.putOn === undefined
        ? {}
        : { countersPutOn: facts.putOn, instructionNum: ctx.state.instructionNum ?? 0 }),
    });
    debug(ctx, 'stack', `${when} trigger queued: ${watcher.name}`);
  };
  // One read scope for the scan: it only queues triggers, so the board's characteristics are
  // digested once rather than once per permanent (quadratic on a wide board).
  withReadScope(ctx, () => {
    for (const perm of ctx.state.battlefield) {
      for (const ability of triggersOf(ctx, perm)) {
        if (ability.functionsInGraveyard === true) continue;
        const event = eventFor(ability, perm);
        if (event === null) continue;
        // "This ability triggers only once each turn" (Hardbristle Bandit), per object.
        if (event.oncePerTurn) {
          const index = triggersOf(ctx, perm).indexOf(ability);
          if (perm.triggeredOnceThisTurn?.includes(index) === true) continue;
          perm.triggeredOnceThisTurn = [...(perm.triggeredOnceThisTurn ?? []), index];
        }
        // A once-each-turn trigger is capped at one, however many extra times an effect would
        // make it trigger (CR 603.2d).
        const copies = event.oncePerTurn
          ? 1
          : 1 +
            additionalTypedTriggerCopies(ctx, perm) +
            (when === 'drawsCard'
              ? additionalEventTriggerCopies(ctx, perm, 'drawsCard', [])
              : when === 'playerDealtDamage' && combatDamage === true && damagedBy !== undefined
                ? additionalEventTriggerCopies(ctx, perm, 'dealsCombatDamageToPlayer', [
                    { permanent: damagedBy },
                  ])
                : 0);
        for (let copy = 0; copy < copies; copy++) queue(ability, perm, event.eventPlayerId);
      }
    }
    // Abilities that function in the graveyard (Forsaken Miner, Dogged Detective).
    for (const watcher of graveyardWatchers(ctx)) {
      for (const ability of watcher.abilities) {
        const event = eventFor(ability, watcher);
        if (event !== null) queue(ability, watcher, event.eventPlayerId);
      }
    }
    // Emblems (CR 114.4): "Whenever a player draws a card, you lose 2 life" (Ob Nixilis Reignited).
    for (const { emblems } of ctx.state.players) {
      for (const emblem of emblems) {
        const { sourceCardId, sourceObjectId, sourceOracleId } = emblemSource(emblem);
        const watcher = {
          cardId: sourceCardId,
          ...(sourceObjectId === undefined ? {} : { id: sourceObjectId }),
          oracleId: sourceOracleId,
          name: emblem.name,
          controllerId: emblem.controllerId,
        };
        for (const ability of emblem.abilities) {
          const event = eventFor(ability, watcher);
          if (event !== null) queue(ability, watcher, event.eventPlayerId);
        }
      }
    }
  });
}

/**
 * `becomesTargeted` heads that also watch their controller (Unsettled Mariner) or their
 * controller's spells (Surrak, Elusive Hunter): targets that are no permanents.
 */
export function queueOtherTargetedTriggers(
  ctx: GameContext,
  sourceControllerId: PlayerId,
  targets: readonly ObjectId[],
  stackId: ObjectId,
  targetingKind: 'spell' | 'ability',
): void {
  const players = ctx.state.players.filter(({ id }) => targets.includes(id as never));
  const spells = ctx.state.stack.filter(({ id, kind }) => kind === 'spell' && targets.includes(id));
  if (players.length + spells.length === 0) return;
  withReadScope(ctx, () => {
    for (const watcher of ctx.state.battlefield) {
      const yours = watcher.controllerId === sourceControllerId;
      if (yours && targetingKind === 'spell') continue;
      for (const [index, ability] of triggersOf(ctx, watcher).entries()) {
        const spec = ability.trigger;
        if (spec?.when !== 'becomesTargeted' || ability.functionsInGraveyard === true) continue;
        // Loki: any player, by an ability of yours. The rest watch what opponents target.
        if (yours !== (spec.targetedBy === 'yourAbility')) continue;
        const { orYourSpellTargeted } = spec;
        const times =
          (spec.orYouTargeted === true
            ? players.filter(({ id }) => id === watcher.controllerId).length
            : spec.orAnyPlayerTargeted === true
              ? players.length
              : 0) +
          (orYourSpellTargeted === undefined
            ? 0
            : spells.filter(
                (spell) =>
                  spell.controllerId === watcher.controllerId &&
                  selectMatches(
                    spellCandidate(
                      ctx,
                      spell.controllerId,
                      spellDefinitionOf(ctx, spell),
                      spell.sourceCardId,
                    ),
                    orYourSpellTargeted,
                    { cardId: watcher.cardId, controllerId: watcher.controllerId },
                  ),
              ).length);
        let queued = times * (1 + additionalTypedTriggerCopies(ctx, watcher));
        if (spec.oncePerTurn === true && queued > 0) {
          if (watcher.triggeredOnceThisTurn?.includes(index) === true) continue;
          watcher.triggeredOnceThisTurn = [...(watcher.triggeredOnceThisTurn ?? []), index];
          queued = 1;
        }
        for (let n = 0; n < queued; n++)
          ctx.state.pendingTriggers.push({
            controllerId: watcher.controllerId,
            sourceCardId: watcher.cardId,
            sourceObjectId: watcher.id,
            sourceOracleId: watcher.oracleId,
            sourceName: watcher.name,
            ability: bindTriggeringStackObject(ability, stackId),
            scope: { eventPlayerId: sourceControllerId },
          });
      }
    }
  });
}

/**
 * Apply every static "you control enchanted creature" (CR 613.1b) before the checks read who
 * controls what. Statics apply continuously; this is the engine's point of applying them, and it
 * runs before any player gets priority (CR 704.3) and before an enters event's triggers are
 * collected, so a permanent an entering Aura steals triggers for its new controller (Confiscate on
 * Ajani's Chosen).
 */
export function applyAttachedControl(ctx: GameContext): void {
  const s = ctx.state;
  const hasStatic = (perm: EnginePermanent): boolean => {
    const def = ctx.defs.get(perm.oracleId);
    if (def === undefined) return false;
    return [...def.ruleStatics, ...(def.backFace?.ruleStatics ?? [])].some(
      (rule) => rule.kind === 'controlsAttached',
    );
  };
  if (
    !s.battlefield.some(
      (perm) =>
        hasStatic(perm) ||
        (perm.controlChanges ?? []).some((c) => c.duration.kind === 'whileAttachedSource'),
    )
  )
    return;
  // One control effect can change who controls another's source (Confiscate on Control Magic),
  // so settle them to a fixed point before anyone gets priority (CR 613.8 chains of control). A
  // cycle (two Auras stealing each other's hosts) cannot oscillate past the bound.
  const controllers = (): string => s.battlefield.map((perm) => perm.controllerId).join();
  for (let round = 0; round <= s.battlefield.length; round++) {
    const before = controllers();
    // Read from the printed face, not `gatherRuleStatics`: a control effect applies in layer 2,
    // before any layer 6 ability removal (Song of the Dryads on Control Magic keeps control until
    // the state-based action unattaches the land; CR 613.1b, 613.1f). Face-down permanents have
    // no abilities from layer 1.
    const active = s.battlefield.flatMap((source) => {
      if (source.faceDown) return [];
      const printed = ctx.defs.get(source.oracleId);
      if (printed === undefined) return [];
      const def = selectedPermanentDefinition(printed, source.face, source.unlockedDoors);
      const rules =
        source.transformed && def.backFace !== undefined
          ? def.backFace.ruleStatics
          : def.ruleStatics;
      return rules.some((rule) => rule.kind === 'controlsAttached')
        ? [{ sourceObjectId: source.id, controllerId: source.controllerId }]
        : [];
    });
    syncAttachedControl(ctx, active);
    if (controllers() === before) return;
  }
}

/**
 * Keep every static "you control enchanted creature" (RuleStatic `controlsAttached`) in step with
 * the board (CR 613.1b, 611.3a): each such source that is attached to a permanent gives its
 * current controller control of that permanent, and nothing else. A record is added when the
 * source becomes attached (or gains the ability), moved to the source's new controller when that
 * changes, and dropped when the source leaves, becomes unattached, moves to another permanent or
 * loses the ability. The record keeps the source's timestamp (CR 613.7a, 613.7e), so it sits in
 * timestamp order among the other control effects and a later steal still beats it.
 *
 * `active` lists the sources whose ability currently applies, as `{ sourceObjectId, controllerId }`.
 */
export function syncAttachedControl(
  ctx: GameContext,
  active: ReadonlyArray<{ sourceObjectId: ObjectId; controllerId: PlayerId }>,
): void {
  const wanted = new Map<ObjectId, Array<{ source: EnginePermanent; controllerId: PlayerId }>>();
  for (const { sourceObjectId, controllerId } of active) {
    const source = ctx.state.battlefield.find((p) => p.id === sourceObjectId);
    if (source === undefined || source.attachedTo === null) continue;
    const host = ctx.state.battlefield.find((p) => p.id === source.attachedTo);
    if (host === undefined) continue;
    const list = wanted.get(host.id) ?? [];
    list.push({ source, controllerId });
    wanted.set(host.id, list);
  }
  for (const perm of ctx.state.battlefield) {
    const want = wanted.get(perm.id) ?? [];
    const records = perm.controlChanges ?? [];
    const attachedRecords = records.filter((r) => r.duration.kind === 'whileAttachedSource');
    if (want.length === 0 && attachedRecords.length === 0) continue;
    let changed = false;
    const kept: ControlChange[] = [];
    for (const record of records) {
      if (record.duration.kind !== 'whileAttachedSource') {
        kept.push(record);
        continue;
      }
      const { sourceObjectId } = record.duration;
      const match = want.find((w) => w.source.id === sourceObjectId);
      if (match === undefined) {
        changed = true;
        continue;
      }
      if (record.controllerId !== match.controllerId) changed = true;
      kept.push({ ...record, controllerId: match.controllerId });
    }
    for (const { source, controllerId } of want) {
      if (
        kept.some(
          (r) =>
            r.duration.kind === 'whileAttachedSource' && r.duration.sourceObjectId === source.id,
        )
      )
        continue;
      changed = true;
      const record: ControlChange = {
        controllerId,
        timestamp: source.timestamp,
        duration: { kind: 'whileAttachedSource', sourceObjectId: source.id },
      };
      // Records are kept in timestamp order: the newest surviving one decides control.
      const at = kept.findIndex((r) => r.timestamp > record.timestamp);
      if (at < 0) kept.push(record);
      else kept.splice(at, 0, record);
    }
    if (!changed) continue;
    // An empty list still goes through the refresh, which drops it and falls back to the
    // controller the permanent entered under.
    perm.controlChanges = kept;
    refreshControlEffects(ctx, perm);
  }
}
