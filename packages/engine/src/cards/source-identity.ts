import type { ObjectId } from '@mtg/shared';

import type { EngineCardObject, EnginePermanent, GameContext } from '../state/types';
import type { ValueScope } from './value';
import type { SelectorCandidate } from './selector';
import { candidateOf, computeCharacteristics } from '../effects/continuous';

/** Announcement metadata survives removal of the resolving spell from the stack. */
export interface SourceCastState {
  wasKicked: boolean;
  announcedX: number;
  escaped: boolean;
  /** Evoke (CR 702.74a): the spell that became it was cast for its evoke cost. */
  evoked?: boolean;
  impended?: true;
  /** How many creatures were tapped for convoke to cast it (CR 702.51). */
  convoked?: number;
  /** Which creatures those were (Zephyr Singer). */
  convokedByIds?: readonly ObjectId[];
  /** Addendum: the resolving spell was cast during its caster's main phase. */
  castDuringOwnMainPhase?: boolean;
  /** Its caster controlled what its `controlledAsYouCast` condition names as it was cast. */
  controlledAsCast?: boolean;
  /** The resolving spell was cast for its own printed alternative cost (CR 118.9). */
  alternativeCostPaid?: boolean;
  castFromGraveyard?: boolean;
  /** Cast, from a zone that is not its owner's hand (Otterball Antics). */
  castFromElsewhereThanHand?: boolean;
  /** The zone a resolving spell was cast from; a copy wasn't cast. */
  spellCastFrom?: string;
}

/** Private rules facts for one incarnation; never exposed by player/spectator projections. */
export interface ObjectFacts extends SourceCastState {
  objectId: string;
  /** Its name and definition as it last existed: a token that left has no card to ask. */
  name?: string;
  oracleId?: string;
  /** The rules text and mana cost it showed, a copy's included: its card may show other ones. */
  oracleText?: string;
  manaCost?: string | null;
  candidate: SelectorCandidate;
  /** The cards it was blocking, for "target creature it's blocking" (Tinder Wall). */
  blockedCardIds?: readonly string[];
  power: number;
  toughness: number;
  manaValue: number;
  counters: Record<string, number>;
  tapped: boolean;
  /** The damage it was dealt during the turn these facts are from (Tangled Colony). */
  damageTaken?: number;
  /** Every type of mana it could produce, noted only for a waiting ability that asks (Mana Web). */
  producibleMana?: string[];
  loseAbilities?: boolean;
  hadToAttackThisCombat: boolean;
  /**
   * The defending player of the attack these facts captured (or the one retained through its
   * removal from combat), read directly off `EnginePermanent.attacking`/`lastAttackingDefendingPlayerId`:
   * `perm.attacking` IS the defending player id for a player and a planeswalker attack alike
   * (CR 508.1b), so no `candidateOf(includeCombatDefender)` re-read — that would recurse into the
   * layers. Independent of `candidate`, whose `attackingDefendingPlayerId` stays current-combat
   * only (CR 506.4): a Kazuul-style recheck must keep the last defender after removal from combat.
   */
  lastAttackingDefendingPlayerId?: string;
  enteredTurnNumber: number;
  chosenOption?: string;
  classLevel?: number;
  /** The permanent's cast record (`CastRecord`), when the spell that became it was cast. */
  castByPlayerId?: string;
  castFromZone?: string;
  manaSpentToCast?: number;
  /**
   * The controller of each Aura attached to it as it last existed (CR 603.10a), one entry per
   * Aura: "each Aura you controlled that was attached to it" (Hateful Eidolon).
   */
  attachedAuraControllerIds?: string[];
  /** The Equipment attached to it (Zack Fair), by object. */
  attachedEquipmentIds?: string[];
  /**
   * The permanent it was attached to as it last existed: "put a +1/+1 counter on enchanted
   * creature" still finds that creature after the Aura has left (Forced Adaptation ruling).
   */
  attachedToObjectId?: string;
  /** Cards exiled with it (CR 607.2a), so a linked ability still finds them after it leaves. */
  exiledWithIds?: string[];
  /**
   * What its copiable values are computed from (CR 707.2), so "create a token that's a copy of
   * that creature" still copies it after it has left, as it last existed (CR 608.2h).
   */
  copiable?: CopiableState;
}

/**
 * The fields of a permanent that `copiableDefinition`, `tokenSpecCopying` and `applyCopy` read
 * from the copied object: its definition (an interned copy definition for a copy), face and
 * face-down state, and the exceptions of a copy effect applied to it. Counters, attachments and
 * other continuous effects are not copiable and are not kept.
 */
export type CopiableState = Pick<
  EnginePermanent,
  | 'id'
  | 'cardId'
  | 'ownerId'
  | 'controllerId'
  | 'oracleId'
  | 'name'
  | 'typeLine'
  | 'oracleText'
  | 'manaCost'
  | 'transformed'
  | 'isToken'
> &
  Partial<
    Pick<
      EnginePermanent,
      | 'face'
      | 'unlockedDoors'
      | 'faceDown'
      | 'copyOriginal'
      | 'copyImageFace'
      | 'copyAddTypes'
      | 'copyAddSubtypes'
      | 'copyAddKeywords'
      | 'copyAddTriggers'
      | 'copyRemoveSupertypes'
      | 'copyAddSupertypes'
      | 'copyNameOverride'
    >
  >;

/**
 * The one object an activation cost took: the permanent sacrificed or returned to a hand, the card
 * discarded, or the card exiled from a graveyard. Kept as it was just before the cost moved it, for
 * "the sacrificed creature", "the discarded card" and "the exiled card" (CR 608.2h).
 */
export interface CostObject {
  candidate: SelectorCandidate;
  /** Its copiable values (CR 707.2), for "a token that's a copy of the exiled card". */
  copiable: CopiableState;
}

export function permanentCostObject(ctx: GameContext, permanent: EnginePermanent): CostObject {
  return {
    candidate: candidateOf(ctx, permanent, computeCharacteristics(ctx, permanent)),
    copiable: copiableStateOf(permanent),
  };
}

/** A card outside the battlefield copies as its printed front face (CR 712.8a). */
export function cardCostObject(card: EngineCardObject, candidate: SelectorCandidate): CostObject {
  return {
    candidate,
    copiable: {
      id: card.id,
      cardId: card.cardId,
      ownerId: card.ownerId,
      controllerId: card.ownerId,
      oracleId: card.oracleId,
      name: card.name,
      typeLine: card.typeLine,
      oracleText: card.oracleText,
      manaCost: card.manaCost,
      transformed: false,
      isToken: false,
    },
  };
}

function copiableStateOf(permanent: EnginePermanent): CopiableState {
  const state: CopiableState = {
    id: permanent.id,
    cardId: permanent.cardId,
    ownerId: permanent.ownerId,
    controllerId: permanent.controllerId,
    oracleId: permanent.oracleId,
    name: permanent.name,
    typeLine: permanent.typeLine,
    oracleText: permanent.oracleText,
    manaCost: permanent.manaCost,
    transformed: permanent.transformed,
    isToken: permanent.isToken,
  };
  if (permanent.face !== undefined) state.face = permanent.face;
  if (permanent.unlockedDoors !== undefined) state.unlockedDoors = [...permanent.unlockedDoors];
  if (permanent.faceDown !== undefined) state.faceDown = permanent.faceDown;
  if (permanent.copyOriginal !== undefined) state.copyOriginal = { ...permanent.copyOriginal };
  if (permanent.copyImageFace !== undefined) state.copyImageFace = permanent.copyImageFace;
  if (permanent.copyAddTypes !== undefined) state.copyAddTypes = [...permanent.copyAddTypes];
  if (permanent.copyAddSubtypes !== undefined)
    state.copyAddSubtypes = [...permanent.copyAddSubtypes];
  if (permanent.copyAddKeywords !== undefined)
    state.copyAddKeywords = [...permanent.copyAddKeywords];
  if (permanent.copyAddTriggers !== undefined)
    state.copyAddTriggers = [...permanent.copyAddTriggers];
  if (permanent.copyRemoveSupertypes !== undefined)
    state.copyRemoveSupertypes = [...permanent.copyRemoveSupertypes];
  if (permanent.copyAddSupertypes !== undefined)
    state.copyAddSupertypes = [...permanent.copyAddSupertypes];
  if (permanent.copyNameOverride !== undefined) state.copyNameOverride = permanent.copyNameOverride;
  return state;
}

/**
 * The event object as it last existed, for copying (CR 608.2h, 707.2): the copiable fields of
 * that exact object, never a new object the same card became (CR 400.7). A stand-in permanent
 * that only the copy readers may see; undefined when nothing was recorded.
 */
export function lastKnownCopiable(
  ctx: GameContext,
  scope: ValueScope,
): EnginePermanent | undefined {
  const copiable = eventObjectFacts(ctx, scope)?.copiable;
  return copiable === undefined ? undefined : copiedStandIn(copiable);
}

/** The same for a target that was a permanent and has left the battlefield. */
export function lastKnownTargetCopiable(
  ctx: GameContext,
  scope: ValueScope,
  slot: number,
): EnginePermanent | undefined {
  const copiable = targetObjectFacts(ctx, scope, slot)?.copiable;
  return copiable === undefined ? undefined : copiedStandIn(copiable);
}

/** A stand-in permanent with only the copiable fields, which only the copy readers may see. */
export function copiedStandIn(copiable: CopiableState): EnginePermanent {
  return {
    ...copiable,
    counters: {},
    attachedTo: null,
    tapped: false,
  } as unknown as EnginePermanent;
}

/** The cards of the attackers `permanent` is blocking. */
export function blockedCardIds(ctx: GameContext, permanent: EnginePermanent): string[] {
  if (permanent.blocking === null) return [];
  const ids = [permanent.blocking, ...(permanent.alsoBlocking ?? [])];
  return ctx.state.battlefield.filter((perm) => ids.includes(perm.id)).map((perm) => perm.cardId);
}

export function captureObjectFacts(ctx: GameContext, permanent: EnginePermanent): ObjectFacts {
  const chars = computeCharacteristics(ctx, permanent);
  const candidate = candidateOf(ctx, permanent, chars);
  const counters = { ...permanent.counters };
  const attachedAuraControllerIds = ctx.state.battlefield
    .filter(
      (other) =>
        other.attachedTo === permanent.id &&
        computeCharacteristics(ctx, other).subtypes.includes('Aura'),
    )
    .map((aura) => aura.controllerId);
  const attachedEquipmentIds = ctx.state.battlefield
    .filter(
      (other) =>
        other.attachedTo === permanent.id &&
        computeCharacteristics(ctx, other).subtypes.includes('Equipment'),
    )
    .map((equipment) => equipment.id);
  // Outside `computeCharacteristics`/`candidateOf` on purpose: `permanent.attacking` already
  // names the defending player for both kinds of attack, so capturing here never re-runs layers.
  const lastAttackingDefendingPlayerId =
    permanent.attacking ?? permanent.lastAttackingDefendingPlayerId;
  return {
    objectId: permanent.id,
    name: permanent.name,
    oracleId: permanent.oracleId,
    oracleText: permanent.oracleText,
    manaCost: permanent.manaCost,
    candidate: {
      ...candidate,
      types: [...candidate.types],
      supertypes: [...candidate.supertypes],
      subtypes: [...candidate.subtypes],
      colors: [...candidate.colors],
      keywords: [...candidate.keywords],
      counters,
    },
    power: chars.power,
    toughness: chars.toughness,
    manaValue: candidate.manaValue ?? 0,
    counters,
    tapped: permanent.tapped,
    ...(permanent.dealtDamageTurn === ctx.state.turnNumber && permanent.damageTaken !== undefined
      ? { damageTaken: permanent.damageTaken }
      : {}),
    loseAbilities: chars.loseAbilities,
    hadToAttackThisCombat: permanent.hadToAttackThisCombat === true,
    ...(lastAttackingDefendingPlayerId === undefined ? {} : { lastAttackingDefendingPlayerId }),
    enteredTurnNumber: permanent.enteredTurnNumber,
    ...(permanent.chosenOption === undefined ? {} : { chosenOption: permanent.chosenOption }),
    ...(permanent.exiledWithIds === undefined
      ? {}
      : { exiledWithIds: [...permanent.exiledWithIds] }),
    ...(permanent.classLevel === undefined ? {} : { classLevel: permanent.classLevel }),
    ...(permanent.castByPlayerId === undefined
      ? {}
      : {
          castByPlayerId: permanent.castByPlayerId,
          ...(permanent.castFromZone === undefined ? {} : { castFromZone: permanent.castFromZone }),
          manaSpentToCast: permanent.manaSpentToCast ?? 0,
        }),
    wasKicked: permanent.wasKicked === true || permanent.kicked === true,
    announcedX: permanent.announcedX ?? 0,
    escaped: permanent.escaped === true,
    ...(permanent.evoked === true ? { evoked: true } : {}),
    ...(permanent.impended === true ? { impended: true } : {}),
    ...(permanent.blocking === null ? {} : { blockedCardIds: blockedCardIds(ctx, permanent) }),
    ...(attachedAuraControllerIds.length === 0 ? {} : { attachedAuraControllerIds }),
    ...(attachedEquipmentIds.length === 0 ? {} : { attachedEquipmentIds }),
    ...(permanent.attachedTo === null ? {} : { attachedToObjectId: permanent.attachedTo }),
    copiable: copiableStateOf(permanent),
  };
}

export function eventObjectScope(ctx: GameContext, permanent: EnginePermanent) {
  return {
    eventObjectId: permanent.id,
    ...(permanent.firstDestinationObjectId === undefined
      ? {}
      : { eventObjectDestinationId: permanent.firstDestinationObjectId }),
    triggerObjectFacts: permanent.lastKnownFacts ?? captureObjectFacts(ctx, permanent),
  };
}

/**
 * Information reads retain departure facts (CR 608.2h), even when hidden-zone movement
 * ends object tracking. Only moves caused by this resolution may rebind an incarnation.
 */
function informationStateOf(
  ctx: GameContext,
  id: string,
  fallback?: ObjectFacts,
): EnginePermanent | ObjectFacts | undefined {
  let current: string | null = id;
  let facts = fallback?.objectId === id ? fallback : undefined;
  while (current !== null) {
    facts = ctx.resolutionObjectFacts?.get(current) ?? facts;
    if (!ctx.resolutionObjectMoves?.has(current)) break;
    current = ctx.resolutionObjectMoves.get(current) ?? null;
  }
  const permanent = ctx.state.battlefield.find((permanent) => permanent.id === current);
  return permanent ?? facts;
}

function factsOf(ctx: GameContext, state: EnginePermanent | ObjectFacts | undefined) {
  return state === undefined
    ? undefined
    : 'candidate' in state
      ? state
      : captureObjectFacts(ctx, state);
}

/** Prefer the exact original's current facts; once gone, use that original's LKI. */
export function eventObjectFacts(ctx: GameContext, scope: ValueScope): ObjectFacts | undefined {
  return factsOf(ctx, eventObjectState(ctx, scope));
}

/** Raw identity/state reads must not re-enter layers when used by static conditions. */
export function eventObjectState(ctx: GameContext, scope: ValueScope) {
  const id = scope.triggerObjectId ?? scope.eventObjectId;
  if (id !== undefined) return informationStateOf(ctx, id, scope.triggerObjectFacts);
  if (scope.triggerObjectCardId === undefined)
    throw new Error('event object information has no bound event object');
  const permanent = ctx.state.battlefield.find(
    (permanent) => permanent.cardId === scope.triggerObjectCardId,
  );
  return permanent;
}

/** An ability retains its source incarnation even when the physical card returns. */
export function sourceObjectFacts(ctx: GameContext, scope: ValueScope): ObjectFacts | undefined {
  return factsOf(ctx, sourceObjectState(ctx, scope));
}

export function sourceObjectState(ctx: GameContext, scope: ValueScope) {
  const id = scope.sourceObjectId;
  if (id !== undefined) return informationStateOf(ctx, id, scope.sourceFacts);
  const permanent = ctx.state.battlefield.find(
    (permanent) => permanent.cardId === scope.sourceCardId,
  );
  return permanent;
}

/** A slot keeps its announced identity and its initial resolution legality mask. */
export function targetObjectFacts(
  ctx: GameContext,
  scope: ValueScope,
  slot: number,
): ObjectFacts | undefined {
  const id = scope.targets?.[slot];
  return id ? factsOf(ctx, informationStateOf(ctx, id)) : undefined;
}

/** Whether exactly one of an activated ability's costs takes an object, and only one (`CostObject`). */
export function takesOneObject(costs: unknown): boolean {
  if (!Array.isArray(costs)) return false;
  const taking = (
    costs as ({ kind?: unknown; count?: unknown; countIsX?: unknown } | null)[]
  ).filter((cost) =>
    [
      'sacrificeOther',
      'returnPermanentToHand',
      'exilePermanent',
      'exileCardsFromGraveyard',
      'discardCard',
      'exileCardFromHand',
    ].includes(String(cost?.kind)),
  );
  return taking.length === 1 && (taking[0]?.count ?? 1) === 1 && taking[0]?.countIsX !== true;
}
