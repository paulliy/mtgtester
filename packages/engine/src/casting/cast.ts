import { targetingSourceFields } from '../targets/context';
import type { TargetingSource } from '../targets/context';
import { supportsAdditionalXAnnouncement } from '../cards/cost-contracts';
import { bindSpellX } from '../cards/selector';
import { selectedSpellDefinition } from '../cards/spell-faces';
import { controllersOf } from '../targets/legality';
import { castingPreviewContext } from './preview';
import { castingCheckpoint } from './checkpoint';
import { countBounds, isCountSlot } from '../targets/count-bounds';
import { controlledLimit } from '../effects/loose-ends';
import { describeTargetForLog, dividedOver } from '../targets/division';
import { countTargetsCanComplete, type CountedTargetChoices } from '../targets/announcement';
import { chooseSpellPayment, paidColorsRead, planSpellPayment } from '../mana/spell-payment';
/**
 * Shared casting entry point extracted from priority actions. Resolution permissions are
 * migrated here incrementally; this module owns configuration, targeting, payment, and casts.
 */

import type { ObjectId, PlayerId } from '@mtg/shared';

import type { WardCost } from '../cards/ability';
import { evaluateCondition } from '../cards/condition';
import type { Ability, AbilityCost, CardDefinition } from '../cards/definition';
import type { DecisionOutcome, GameGen } from '../decisions';
import { payLife, payManaCost, paySpellAdditionalCosts } from '../effects/resolve';
import {
  castsItselfFromExile,
  castsItselfFromGraveyard,
  discardedThisTurn,
  mayCastCommanderFromCommand,
  castWithExiler,
  mayCastWarped,
  casualtyCosts,
  isProwlCost,
  withGrantedCasts,
  alternativeManaCost,
  spareAlternativeDiscount,
} from './permissions';

import { evaluateValueIn } from '../effects/values';
import { emit, debug } from '../log/log';
import { playerOption } from '../present';
import { gatherRuleStatics, opponentsOf } from '../state/queries';
import { anyTypeCost } from '../mana/cost';
import type { ParsedManaCost } from '../mana/cost';
import {
  addGeneric,
  describeManaCost,
  AIRBEND_COST,
  emptyCost,
  manaValueOf,
  subtractColored,
  subtractGeneric,
  withX,
} from '../mana/cost';
import {
  additionalTypedTriggerCopies,
  faceDownSpellOracleId,
  queueCastTriggers,
  queueKeywordCastTriggers,
  noteCrime,
  queueOtherTargetedTriggers,
  queueTriggersForEvent,
  recordCardLeftGraveyard,
  removeFromCurrentZone,
} from '../state/objects';
import {
  castFromLibraryTopCandidates,
  libraryTopCastCosts,
  libraryTopCastGets,
  castingSpellsBlockedFor,
  mayPlayExiled,
  convokeSourcesFor,
  manaSourcesFor,
  spellHasConvoke,
  getDefByOracleId,
  exiledCastTax,
  exiledLifeCost,
  exiledTypeAllows,
  spellCostIncreaseFor,
  hasInstantTiming,
  alternativeCostPermissions,
  playFromZonePermission,
  type PermanentGains,
  wardCostOf,
  requireModeled,
  targetingFromDefinition,
  preparedCopyHolder,
  spellDefinitionOf,
  wardIsSilenced,
  raisedToMinimum,
  spellCostAsSpent,
} from '../state/queries';
import type {
  DamageKeyword,
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import type { PriorityActionPayload } from '../actions/legal';
import {
  computeTargetOptions,
  withinGroupLimits,
  costReductionFor,
  manaPortionOf,
  maxChoicesFor,
  modeAdditionalCosts,
  additionalCostChoiceCosts,
  selectedModeTargetSlots,
  targetLifeTaxFor,
  targetingCostIncreaseFor,
  targetMatchesReduction,
  subtractTargetedDiscount,
  targetedCostReductionFor,
  targetedReductionAmount,
  validateChosenTargets,
} from '../actions/legal';
import { breakYieldsForStop } from '../turn/stops';

function addManaCosts(a: ParsedManaCost, b: ParsedManaCost): ParsedManaCost {
  const hybrid = [...(a.hybrid ?? []), ...(b.hybrid ?? [])];
  const phyrexian = [...(a.phyrexian ?? []), ...(b.phyrexian ?? [])];
  return {
    ...(a.spendAsAnyColor === true || b.spendAsAnyColor === true ? { spendAsAnyColor: true } : {}),
    generic: a.generic + b.generic,
    colorless: a.colorless + b.colorless,
    colored: {
      W: a.colored.W + b.colored.W,
      U: a.colored.U + b.colored.U,
      B: a.colored.B + b.colored.B,
      R: a.colored.R + b.colored.R,
      G: a.colored.G + b.colored.G,
    },
    ...((a.x ?? 0) + (b.x ?? 0) > 0 ? { x: (a.x ?? 0) + (b.x ?? 0) } : {}),
    ...(hybrid.length > 0 ? { hybrid } : {}),
    ...(phyrexian.length > 0 ? { phyrexian } : {}),
    ...((a.snow ?? 0) + (b.snow ?? 0) > 0 ? { snow: (a.snow ?? 0) + (b.snow ?? 0) } : {}),
  };
}
function resolveCastAbility(
  def: CardDefinition,
  selectedModes: number[] | undefined,
  cardName: string,
  maxChoices?: number,
): Ability | null {
  if (def.spellAbility === null) {
    return def.spellCantBeCountered === true
      ? { kind: 'spell', targets: [], effects: [], cantBeCountered: true }
      : null;
  }
  const modes = def.spellAbility.modes;
  if (modes === undefined) {
    if (selectedModes !== undefined) throw new Error('this spell has no modal configuration');
    return def.spellAbility;
  }
  const indices = selectedModes ?? [0];
  if (indices.length < modes.minChoices || indices.length > (maxChoices ?? modes.maxChoices)) {
    throw new Error(`engine bug: invalid mode count ${indices.length} for ${cardName}`);
  }
  if (modes.repeatable !== true && new Set(indices).size !== indices.length) {
    throw new Error(`repeated mode is not legal for ${cardName}`);
  }
  if (indices.some((index) => !Number.isSafeInteger(index) || index < 0)) {
    throw new Error(`invalid mode index for ${cardName}`);
  }
  const chosen = indices.map((index) => modes.options[index]);
  if (chosen.some((option) => option === undefined)) {
    throw new Error(`engine bug: invalid modes ${indices.join(',')} for ${cardName}`);
  }
  return { ...def.spellAbility, effects: chosen.flatMap((option) => option?.effects ?? []) };
}

export function queueWardTriggers(
  ctx: GameContext,
  controllerId: PlayerId,
  stackObjectId: ObjectId,
  targets: readonly ObjectId[],
): void {
  for (const targetId of new Set(targets)) {
    const perm = ctx.state.battlefield.find((p) => p.id === targetId);
    if (perm === undefined) continue;
    // "an opponent controls" — a permanent's own controller never triggers its ward.
    if (perm.controllerId === controllerId) continue;
    const cost = wardCostOf(ctx, perm);
    if (cost === null || wardIsSilenced(ctx, perm)) continue;
    const costDescription = describeWardCost(cost);

    const copies = 1 + additionalTypedTriggerCopies(ctx, perm);
    for (let copy = 0; copy < copies; copy++) {
      ctx.state.pendingTriggers.push({
        controllerId: perm.controllerId,
        sourceCardId: perm.cardId,
        sourceObjectId: perm.id,
        sourceOracleId: perm.oracleId,
        sourceName: perm.name,
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'counterUnlessPays', cost, stackObjectId }],
          description: `ward—${costDescription}`,
        },
      });
      debug(ctx, 'stack', `ward triggered: ${perm.name} (${costDescription})`);
    }
  }
}

function describeWardCost(cost: WardCost): string {
  switch (cost.kind) {
    case 'mana':
      return describeManaCost(cost.cost);
    case 'life':
      return `pay ${cost.amount} life`;
    case 'sacrifice':
      return `sacrifice ${cost.noun}`;
    case 'discard':
      return 'discard a card';
    case 'evidence':
      return `collect evidence ${cost.amount}`;
  }
}

/**
 * "Becomes the target of a spell or ability" (Thunderbreak Regent, CR 603.3d) — every
 * permanent named in `targets` just became a target, regardless of whose. `queueTriggersForEvent`
 * itself enforces "an opponent controls" against `sourceControllerId`, and the controller of the
 * targeting spell or ability is the event player, "that player" in the trigger's text.
 * `targetingKind` says whether a spell or an ability targets them, for "becomes the target of a
 * spell" (Goldspan Dragon).
 */
export function queueBecomesTargetedTriggers(
  ctx: GameContext,
  sourceControllerId: PlayerId,
  targets: readonly ObjectId[],
  targetingKind: 'spell' | 'ability',
  /** The targeting spell's card types, for "of an instant or sorcery spell" (Wild Defiance). */
  spellTypes: readonly string[],
  /**
   * The targeting spell or ability on the stack, for "counter that spell or ability" (Kira).
   * Required: leaving it out for triggered abilities crashed every game where one targeted a
   * creature Kira protects (random decks 3246 and 3280).
   */
  stackId: ObjectId,
): void {
  const instantOrSorcery = spellTypes.includes('Instant') || spellTypes.includes('Sorcery');
  const subjects = [...new Set(targets)]
    .map((id) => ctx.state.battlefield.find((p) => p.id === id))
    .filter((p): p is EnginePermanent => p !== undefined)
    .map((permanent) => {
      // Valiant (CR 603.2): only the first time its controller's spell or ability targets this
      // object in a turn. Recorded on the object, so a new object starts over (CR 400.7).
      const first =
        sourceControllerId === permanent.controllerId &&
        permanent.targetedByControllerThisTurn !== true;
      if (sourceControllerId === permanent.controllerId)
        permanent.targetedByControllerThisTurn = true;
      const firstByAnyone = permanent.targetedThisTurn !== true;
      permanent.targetedThisTurn = true;
      return {
        permanent,
        sourceControllerId,
        playerId: sourceControllerId,
        targetingKind,
        ...(instantOrSorcery ? { targetingInstantOrSorcery: true as const } : {}),
        ...(first ? { firstTargetingByControllerThisTurn: true as const } : {}),
        ...(firstByAnyone ? { firstTargetingThisTurn: true as const } : {}),
        targetingStackId: stackId,
      };
    });
  queueTriggersForEvent(ctx, 'becomesTargeted', subjects);
  queueOtherTargetedTriggers(
    ctx,
    sourceControllerId,
    [...new Set(targets)],
    stackId,
    targetingKind,
  );
}

function validatePlayFromZonePermission(
  ctx: GameContext,
  player: EnginePlayerState,
  card: EngineCardObject,
  zone: 'libraryTop' | 'graveyard',
  chosenBudgetType: string | undefined,
  spellDefinition?: CardDefinition,
  /** The X announced, part of the spell's mana value (CR 202.3e). */
  x = 0,
): { budgetType?: string; exileAfter?: true; gains?: PermanentGains } {
  const permission = playFromZonePermission(ctx, player.id, card, zone, spellDefinition, x);
  if (permission === null) throw new Error(`play from ${zone} is not legal`);
  if (permission.budgetTypes === undefined) {
    if (chosenBudgetType !== undefined) throw new Error('unexpected permanent-type budget choice');
    return {};
  }
  if (chosenBudgetType === undefined || !permission.budgetTypes.includes(chosenBudgetType)) {
    throw new Error('permanent-type play budget is not available');
  }
  return {
    budgetType: chosenBudgetType,
    ...(permission.exilesAfter?.includes(chosenBudgetType) === true ? { exileAfter: true } : {}),
    ...(permission.gains?.[chosenBudgetType] === undefined
      ? {}
      : { gains: permission.gains[chosenBudgetType] }),
  };
}

/** "When you do, create a Food token" (The Fourth Doctor): the one permission `budgetType` names. */
function queueWhenPlayedThisWay(
  ctx: GameContext,
  player: EnginePlayerState,
  budgetType: string,
): void {
  const source = ctx.state.battlefield.find((perm) => `${perm.name}#${perm.id}` === budgetType);
  if (source === undefined) return;
  for (const { static: rule, sourceCardId } of gatherRuleStatics(ctx)) {
    if (sourceCardId !== source.cardId || rule.kind !== 'playFromZone') continue;
    if (rule.oncePerTurn !== true || rule.whenUsed === undefined) continue;
    ctx.state.pendingTriggers.push({
      controllerId: player.id,
      sourceCardId: source.cardId,
      sourceObjectId: source.id,
      sourceOracleId: source.oracleId,
      sourceName: source.name,
      ability: rule.whenUsed,
    });
  }
}

export function consumePlayFromZonePermission(
  ctx: GameContext,
  player: EnginePlayerState,
  card: EngineCardObject,
  zone: 'libraryTop' | 'graveyard',
  chosenBudgetType: string | undefined,
  /** The face it is played as (an MDFC's land face), when that differs (CR 712.12). */
  playedAs?: CardDefinition,
): PermanentGains | undefined {
  const { budgetType, gains } = validatePlayFromZonePermission(
    ctx,
    player,
    card,
    zone,
    chosenBudgetType,
    playedAs,
  );
  if (budgetType !== undefined) {
    player.playFromZoneTypeUsesThisTurn[budgetType] =
      (player.playFromZoneTypeUsesThisTurn[budgetType] ?? 0) + 1;
    queueWhenPlayedThisWay(ctx, player, budgetType);
  }
  return gains;
}

/**
 * The label a counted-target option shows: a permanent's name, a graveyard card's name and
 * whose graveyard it is in ("two target creature cards in your graveyard" can face same-named
 * cards in several graveyards), an exiled card's name, or else the raw id (a player).
 */
function countedTargetName(ctx: GameContext, id: ObjectId): string {
  const permanent = ctx.state.battlefield.find((candidate) => candidate.id === id);
  if (permanent !== undefined) return permanent.name;
  for (const player of ctx.state.players) {
    const card = player.graveyard.find((candidate) => candidate.id === id);
    if (card !== undefined) return `${card.name} (${player.id}'s graveyard)`;
  }
  const exiled = ctx.state.exile.find((candidate) => candidate.id === id);
  if (exiled !== undefined) return `${exiled.name} (exile)`;
  // A spell or ability on the stack (Display of Power's "any number of target spells").
  const entry = ctx.state.stack.find((candidate) => candidate.id === id);
  return entry === undefined ? id : `${entry.description} (on the stack)`;
}

const controls = (ctx: GameContext, playerId: PlayerId, id: ObjectId): boolean =>
  ctx.state.battlefield.some((perm) => perm.id === id && perm.controllerId === playerId);

/** The opponent, among those with a legal target of their own, who will choose it. */
function* opponentWithTarget(
  ctx: GameContext,
  playerId: PlayerId,
  sourceName: string,
  legal: readonly ObjectId[],
): GameGen<PlayerId> {
  const able = opponentsOf(ctx, playerId).filter((player) =>
    legal.some((id) => controls(ctx, player.id, id)),
  );
  const outcome = yield {
    decisionType: 'general',
    player: playerId,
    prompt: `${sourceName}: choose an opponent to pick the target`,
    options: able.map((player) =>
      playerOption(player.id, player.id, {
        type: 'choosePlayer',
        description: `${player.id} picks the target`,
        verb: 'Choose',
      }),
    ),
  };
  const chosen = able[outcome.index];
  if (chosen === undefined) throw new Error('invalid opponent choice');
  return chosen.id;
}

export function* chooseCountTargets(
  ctx: GameContext,
  ability: Ability,
  playerId: PlayerId,
  /** The card asking, by name for a spell whose ability has no description of its own. */
  { cardId: sourceCardId, name: sourceName }: { cardId: string; name: string },
  ordinaryTargets: readonly ObjectId[],
  activeSlots?: readonly number[],
  /** The spell or ability source, for protection (CR 702.16). */
  source?: TargetingSource,
  payable: (chosen: CountedTargetChoices) => boolean = () => true,
  x = 0,
): GameGen<{
  countTargets: Record<number, ObjectId[]>;
  divisionAmounts: Record<ObjectId, number>;
}> {
  const countTargets: Record<number, ObjectId[]> = {};
  const divisionAmounts: Record<ObjectId, number> = {};
  const context = {
    controllerId: playerId,
    sourceCardId,
    chosenTargets: ordinaryTargets,
    x,
    ...targetingSourceFields(source),
  };
  if (!countTargetsCanComplete(ctx, ability, context, {}, activeSlots, payable)) {
    throw new Error(
      'spell total cost is not jointly payable: required counted targets have no completion',
    );
  }
  // An activated ability's text opens with its cost, so say whose ability it is.
  const wanted =
    ability.description === undefined || ability.description.startsWith(sourceName)
      ? (ability.description ?? sourceName)
      : `${sourceName} — ${ability.description}`;
  for (const [slot, spec] of ability.targets.entries()) {
    if (!isCountSlot(spec) || (activeSlots !== undefined && !activeSlots.includes(slot))) continue;
    const legal = computeTargetOptions(
      ctx,
      spec,
      playerId,
      source,
      undefined,
      ordinaryTargets,
      sourceCardId,
    );
    const bounds = countBounds(spec, x, () => controllersOf(ctx, legal));
    const divided = dividedOver(ability, slot);
    const total =
      divided === undefined
        ? undefined
        : evaluateValueIn(ctx, divided.total, { controllerId: playerId, sourceCardId, x });
    const maximum = Math.min(
      bounds.max,
      total ?? Infinity,
      controlledLimit(ctx, spec, ordinaryTargets, playerId),
    );
    const picked: ObjectId[] = [];
    // Arena: an opponent the controller picks chooses among their own permanents.
    const chooserId =
      spec.opponentChooses === true
        ? yield* opponentWithTarget(ctx, playerId, sourceName, legal)
        : // Mogg Assassin: "that opponent chooses target creature", anyone's.
          ((spec.chosenByControllerOf === undefined
            ? undefined
            : ctx.state.battlefield.find(
                (perm) => perm.id === ordinaryTargets[spec.chosenByControllerOf as number],
              )?.controllerId) ?? playerId);
    for (let index = 0; index < maximum; index++) {
      const candidates = withinGroupLimits(
        ctx,
        spec,
        picked,
        legal.filter(
          (id) =>
            !picked.includes(id) &&
            (spec.opponentChooses !== true || controls(ctx, chooserId, id)) &&
            countTargetsCanComplete(
              ctx,
              ability,
              context,
              { ...countTargets, [slot]: [...picked, id] },
              activeSlots,
              payable,
              Object.keys(countTargets).map(Number),
            ),
        ),
      );
      if (candidates.length === 0) break;
      const canStop =
        spec.oneFromEach !== true &&
        picked.length >= bounds.min &&
        countTargetsCanComplete(
          ctx,
          ability,
          context,
          { ...countTargets, [slot]: picked },
          activeSlots,
          payable,
          [...Object.keys(countTargets).map(Number), slot],
        );
      const outcome = yield {
        decisionType: 'general',
        player: chooserId,
        prompt: `Choose target ${picked.length + 1} for ${wanted}`,
        options: [
          ...candidates.map((id) => ({
            type: 'pickTarget',
            description: `Target ${countedTargetName(ctx, id)}`,
            data: { objectId: id },
          })),
          ...(canStop ? [{ type: 'decline', description: 'Choose no more targets' }] : []),
        ],
      };
      if (
        !Number.isSafeInteger(outcome.index) ||
        outcome.index < 0 ||
        outcome.index >= candidates.length + (canStop ? 1 : 0)
      )
        throw new Error('invalid counted target choice');
      if (outcome.index === candidates.length) break;
      const id = candidates[outcome.index] as ObjectId;
      picked.push(id);
    }
    if (picked.length < bounds.min) {
      throw new Error(`missing required counted targets for slot ${slot}`);
    }
    countTargets[slot] = picked;
    if (divided !== undefined && total !== undefined && picked.length > 0) {
      let remaining = total;
      for (const [index, targetId] of picked.entries()) {
        const left = picked.length - index;
        if (left === 1 && (divided.upTo !== true || remaining === 1)) {
          divisionAmounts[targetId] = remaining;
          break;
        }
        const choices = Array.from({ length: remaining - left + 1 }, (_, n) => n + 1);
        const outcome = yield {
          decisionType: 'general',
          player: playerId,
          prompt: `${sourceName}: ${divided.ask(remaining)} ${describeTargetForLog(ctx, targetId)}?`,
          options: choices.map((amount) => ({ type: divided.type, description: `${amount}` })),
        };
        const assigned = choices[outcome.index];
        if (assigned === undefined) throw new Error('invalid division among targets');
        divisionAmounts[targetId] = assigned;
        remaining -= assigned;
      }
    }
  }
  return { countTargets, divisionAmounts };
}

function* proposeCast(
  ctx: GameContext,
  player: EnginePlayerState,
  payload: Extract<PriorityActionPayload, { kind: 'castSpell' }>,
  outcome: DecisionOutcome,
  /** Internal, immediate permission from the resolving instruction, never a client payload. */
  resolutionPermission?: {
    card: EngineCardObject;
    withoutManaCost: true;
    lifeCost?: number;
    /** A mana cost paid rather than the mana cost (madness, CR 702.35a). */
    manaInstead?: ParsedManaCost;
    /** That cost has an {X}, which `payload.x` announces. */
    paysX?: true;
    /** Other costs paid rather than the mana cost: a discard, {E} (Cruelclaw, Amped Raptor). */
    costsInstead?: readonly AbilityCost[];
    exileIfGraveyardFromStack?: true;
  },
): GameGen<void> {
  const s = ctx.state;
  if (!s.players.includes(player) || player.hasLost) throw new Error('invalid casting player');
  if (castingSpellsBlockedFor(ctx, player.id)) throw new Error('casting spells is prohibited');
  const flags = [
    payload.fromCommand,
    payload.fromExile,
    payload.fromLibraryTop,
    payload.fromGraveyard,
  ];
  if (typeof payload.fromCommand !== 'boolean') throw new Error('missing command-zone source flag');
  if (flags.some((flag) => flag !== undefined && typeof flag !== 'boolean'))
    throw new Error('invalid casting source flag');
  if (flags.filter((flag) => flag === true).length > 1)
    throw new Error('conflicting casting source zones');
  for (const value of [
    payload.x,
    payload.optionalCostCount,
    payload.altIndex,
    payload.additionalCostChoice,
  ]) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error('invalid casting configuration');
    }
  }
  if (payload.modes !== undefined && !Array.isArray(payload.modes)) {
    throw new Error('invalid mode configuration');
  }
  if (payload.mode !== undefined && (!Number.isSafeInteger(payload.mode) || payload.mode < 0)) {
    throw new Error('invalid mode index');
  }
  if (
    payload.modes !== undefined &&
    payload.mode !== undefined &&
    (payload.modes.length !== 1 || payload.modes[0] !== payload.mode)
  ) {
    throw new Error('conflicting mode configuration');
  }
  if (
    resolutionPermission !== undefined &&
    payload.alternativeCast !== undefined &&
    payload.alternativeCast !== 'adventure' &&
    payload.alternativeCast !== 'omen' &&
    payload.alternativeCast !== 'mdfc' &&
    payload.alternativeCast !== 'split'
  ) {
    throw new Error('without-mana-cost permission cannot combine alternative costs or nonzero X');
  }

  const fromZone =
    payload.fromExile === true
      ? s.exile
      : payload.fromLibraryTop === true
        ? player.library
        : payload.fromGraveyard === true
          ? player.graveyard
          : payload.fromCommand
            ? player.commandZone
            : player.hand;
  const permittedCard = resolutionPermission?.card;
  const obj =
    permittedCard === undefined
      ? fromZone.find((o) => o.id === payload.objectId)
      : [
          ...s.exile,
          ...s.players.flatMap((p) => [...p.hand, ...p.library, ...p.graveyard, ...p.commandZone]),
        ].find((card) => card === permittedCard && card.id === payload.objectId);
  if (obj === undefined) throw new Error('engine bug: spell to cast not found');
  const plotCast = payload.plotCast === true;
  if (
    plotCast &&
    (resolutionPermission !== undefined ||
      payload.fromExile !== true ||
      obj.ownerId !== player.id ||
      obj.plottedTurn === undefined ||
      obj.plottedTurn >= s.turnNumber)
  )
    throw new Error('plot casting permission is not legal');
  if (
    plotCast &&
    payload.alternativeCast !== undefined &&
    !['adventure', 'omen', 'mdfc', 'split'].includes(payload.alternativeCast)
  )
    throw new Error('plot cannot combine alternative costs');
  const airbendCast = payload.airbendCast === true;
  if (
    airbendCast &&
    (resolutionPermission !== undefined ||
      plotCast ||
      payload.fromExile !== true ||
      obj.ownerId !== player.id ||
      obj.airbent !== true)
  )
    throw new Error('airbend casting permission is not legal');
  if (
    airbendCast &&
    payload.alternativeCast !== undefined &&
    !['adventure', 'omen', 'mdfc', 'split'].includes(payload.alternativeCast)
  )
    throw new Error('airbend cannot combine alternative costs');
  if (
    resolutionPermission === undefined &&
    payload.fromCommand &&
    !mayCastCommanderFromCommand(player, obj)
  ) {
    throw new Error('command-zone casting permission is not legal');
  }
  const printedDef = getDefByOracleId(ctx, obj.oracleId, obj.name);
  const def = withGrantedCasts(ctx, obj, printedDef, player.id);
  requireModeled(def, 'casting a spell');
  if (
    resolutionPermission === undefined &&
    payload.alternativeCast === undefined &&
    !plotCast &&
    !airbendCast &&
    def.manaCost === null
  ) {
    throw new Error('a spell with no mana cost requires an alternative cost');
  }
  // One spell face (`altIndex`) cast for Bolas's Citadel's life or another permanent's
  // alternative cost (Omniscience): the face is chosen as for a mana cast (CR 709.3, 715.3,
  // 712.11), and its own characteristics decide the cost.
  const facePaidOtherwise =
    (payload.alternativeCast === 'libraryTopLife' || payload.alternativeCast === 'staticFree') &&
    payload.altIndex !== undefined;
  // A split card is cast as one half or both, never as the combined card (CR 709.3).
  if (
    payload.alternativeCast !== 'split' &&
    !facePaidOtherwise &&
    def.alternativeCasts?.some((alternative) => alternative.kind === 'split') === true
  )
    throw new Error('a split card is cast as one of its halves');
  if (
    payload.fromLibraryTop === true &&
    resolutionPermission === undefined &&
    player.library[0] !== obj
  ) {
    throw new Error('card is not on top of the library');
  }
  if (payload.alternativeCast === 'faceDown') {
    if (resolutionPermission !== undefined) throw new Error('a face-down cast needs no permission');
    yield* castFaceDown(ctx, player, obj, def);
    return;
  }
  if (
    payload.alternativeCast !== undefined &&
    ![
      'energy',
      'commanderFree',
      'staticFree',
      'nonMana',
      'overload',
      'adventure',
      'omen',
      'mdfc',
      'bestow',
      'split',
      'libraryTopLife',
    ].includes(payload.alternativeCast)
  )
    throw new Error('unknown casting alternative');
  const authoredAlternative =
    payload.alternativeCast === 'nonMana' ||
    payload.alternativeCast === 'overload' ||
    payload.alternativeCast === 'adventure' ||
    payload.alternativeCast === 'omen' ||
    payload.alternativeCast === 'mdfc' ||
    payload.alternativeCast === 'bestow' ||
    payload.alternativeCast === 'split';
  if (payload.altIndex !== undefined && !authoredAlternative && !facePaidOtherwise) {
    throw new Error('unexpected alternative index');
  }
  const selectedAlternative = authoredAlternative
    ? payload.altIndex === undefined
      ? def.alternativeCasts?.find((alternative) => alternative.kind === payload.alternativeCast)
      : def.alternativeCasts?.[payload.altIndex]
    : facePaidOtherwise
      ? def.alternativeCasts?.[payload.altIndex!]
      : undefined;
  if (authoredAlternative && selectedAlternative?.kind !== payload.alternativeCast) {
    throw new Error('missing or mismatched casting alternative');
  }
  // Bestow is an alternative cost of its own and cannot join another (CR 118.9a); a fused split
  // card is cast only from a hand (CR 702.102a), so never for life from the library.
  if (
    facePaidOtherwise &&
    !(
      selectedAlternative?.kind === 'adventure' ||
      selectedAlternative?.kind === 'omen' ||
      selectedAlternative?.kind === 'mdfc' ||
      (selectedAlternative?.kind === 'split' &&
        (selectedAlternative.fused !== true || payload.alternativeCast === 'staticFree'))
    )
  )
    throw new Error('this alternative cost names a spell face');
  if (selectedAlternative?.kind === 'mdfc' && selectedAlternative.spellFace === undefined)
    throw new Error('a modal land face cannot be cast as a spell');
  if (selectedAlternative !== undefined) {
    const from = selectedAlternative.from;
    const freeSpellFace =
      (resolutionPermission !== undefined || plotCast || airbendCast) &&
      (selectedAlternative.kind === 'adventure' ||
        selectedAlternative.kind === 'omen' ||
        selectedAlternative.kind === 'mdfc' ||
        (selectedAlternative.kind === 'split' && selectedAlternative.fused !== true));
    // A broad "you may play that card this turn" permission allows a spell face or bestow.
    const temporaryExileSpellFace =
      payload.fromExile === true &&
      mayPlayExiled(ctx, obj, player.id) &&
      (selectedAlternative.kind === 'adventure' ||
        selectedAlternative.kind === 'omen' ||
        selectedAlternative.kind === 'mdfc' ||
        selectedAlternative.kind === 'bestow' ||
        (selectedAlternative.kind === 'split' && selectedAlternative.fused !== true));
    // So does a permission to cast it from the top of the library or a graveyard (CR 118.9);
    // that permission is checked against the selected spell face below.
    const zonePermissionAlternative =
      ((payload.fromGraveyard === true || payload.fromLibraryTop === true) &&
        isProwlCost(selectedAlternative)) ||
      (selectedAlternative.kind === 'bestow' &&
        (payload.fromLibraryTop === true ||
          (payload.fromGraveyard === true && !castsItselfFromGraveyard(ctx, obj, def)))) ||
      (payload.fromGraveyard === true &&
        from === undefined &&
        (['adventure', 'omen', 'mdfc'].includes(selectedAlternative.kind) ||
          (selectedAlternative.kind === 'split' && selectedAlternative.fused !== true))) ||
      (payload.fromLibraryTop === true &&
        from === undefined &&
        ['adventure', 'omen', 'mdfc', 'split'].includes(selectedAlternative.kind));
    if (
      (!freeSpellFace &&
        !zonePermissionAlternative &&
        (payload.fromLibraryTop === true ||
          (payload.fromExile === true && !temporaryExileSpellFace && !freeSpellFace))) ||
      (payload.fromCommand && from === 'hand') ||
      (payload.fromExile === true && from === 'hand' && !freeSpellFace) ||
      (!freeSpellFace &&
        !zonePermissionAlternative &&
        (payload.fromGraveyard === true
          ? from !== 'graveyard'
          : from === 'graveyard' || from === 'exile'))
    ) {
      throw new Error('casting alternative is not supported from this zone');
    }
    if (selectedAlternative.mechanic === 'mayhem' && !discardedThisTurn(ctx, obj))
      throw new Error('mayhem needs a card discarded this turn');
    if (
      selectedAlternative.condition !== undefined &&
      !evaluateCondition(
        castingPreviewContext(ctx, obj, player.id),
        selectedAlternative.condition,
        {
          cardId: obj.cardId,
          controllerId: player.id,
        },
      )
    ) {
      throw new Error('casting alternative condition is not met');
    }
  }
  const printedSpellDef = selectedSpellDefinition(def, selectedAlternative);
  // "Cast this spell only during an opponent's turn" holds however it is cast (CR 601.3).
  if (
    printedSpellDef.castRestriction !== undefined &&
    !evaluateCondition(ctx, printedSpellDef.castRestriction, {
      cardId: obj.cardId,
      controllerId: player.id,
    })
  )
    throw new Error('casting restriction is not met');
  if (castingSpellsBlockedFor(ctx, player.id, printedSpellDef, obj))
    throw new Error('casting spells is prohibited');
  // Without paying the mana cost, an X in the mana cost is 0 (CR 107.3b); an X announced only
  // for an additional cost ("pay X life", Toxic Deluge) is still chosen (CR 601.2b).
  if (
    (resolutionPermission !== undefined || plotCast || airbendCast) &&
    // … unless the cost paid has that {X} in it: it is announced as usual (CR 107.3a).
    resolutionPermission?.paysX !== true &&
    (payload.x ?? 0) !== 0 &&
    (printedSpellDef.manaCost?.x !== undefined || printedSpellDef.announcesX !== true)
  ) {
    throw new Error('without-mana-cost permission cannot combine alternative costs or nonzero X');
  }
  if (!supportsAdditionalXAnnouncement(printedSpellDef))
    throw new Error('additional X requires a direct pay-X-life cost');
  if (printedSpellDef.types.includes('Land')) throw new Error('a land cannot be cast as a spell');
  if (
    payload.alternativeCast === 'energy' &&
    (payload.fromGraveyard === true || payload.fromExile === true)
  ) {
    throw new Error('energy alternative is not supported from this zone');
  }
  if (payload.alternativeCast === 'commanderFree' && payload.fromGraveyard === true) {
    throw new Error('commander-free alternative is not supported from this zone');
  }
  // "You may cast spells from your hand without paying their mana costs" (Omniscience).
  const alternativeCost =
    payload.alternativeCast !== 'staticFree' ||
    plotCast ||
    airbendCast ||
    resolutionPermission !== undefined
      ? undefined
      : alternativeCostPermissions(
          ctx,
          player.id,
          { def: printedSpellDef, cardId: obj.cardId },
          obj.zone,
        ).find((permission) => permission.sourceCardId === payload.altSource);
  if (payload.alternativeCast === 'staticFree' && alternativeCost === undefined)
    throw new Error('cast-without-paying alternative cost is not legal');
  if (resolutionPermission === undefined) {
    // A flash permission (Vedalken Orrery, CR 601.3b) changes only when the spell may be cast.
    const instantSpeed =
      alternativeCost?.asThoughFlash === true ||
      selectedAlternative?.instantTiming === true ||
      hasInstantTiming(ctx, player.id, { def: printedSpellDef, cardId: obj.cardId });
    if (
      (plotCast || !instantSpeed) &&
      (s.currentTurnPlayer !== player.id ||
        s.stack.length > 0 ||
        !['precombatMain', 'postcombatMain'].includes(s.phase))
    )
      throw new Error('casting timing is not legal');
    if (s.priorityPlayerIndex !== null && s.turnOrder[s.priorityPlayerIndex] !== player.id)
      throw new Error('casting player does not have priority');
  }
  let consumeZonePermission: 'libraryTop' | 'graveyard' | undefined;
  /** Cast under a permission that exiles the spell rather than put it into a graveyard (Kess). */
  let zonePermissionExiles = false;
  let zonePermissionGains: PermanentGains | undefined;
  // Zone permissions inspect all characteristics of the selected spell face (CR 601.3e).
  const permissionSpell = printedSpellDef;
  if (
    resolutionPermission === undefined &&
    payload.fromGraveyard === true &&
    selectedAlternative?.from !== 'graveyard' &&
    // A card's own "you may cast this card from your graveyard" needs no outside permission.
    !castsItselfFromGraveyard(ctx, obj, printedSpellDef)
  ) {
    const permission = validatePlayFromZonePermission(
      ctx,
      player,
      obj,
      'graveyard',
      payload.zoneBudgetType,
      permissionSpell,
      payload.x ?? 0,
    );
    zonePermissionExiles = permission.exileAfter === true;
    zonePermissionGains = permission.gains;
    consumeZonePermission = 'graveyard';
  }
  const lifeFromLibraryTop = payload.alternativeCast === 'libraryTopLife';
  if (lifeFromLibraryTop) {
    // Bolas's Citadel's own permission: no other library-top permission is used (CR 118.9).
    if (
      resolutionPermission !== undefined ||
      payload.fromLibraryTop !== true ||
      !castFromLibraryTopCandidates(ctx, player.id, permissionSpell, 'life').some(
        (card) => card.id === obj.id,
      )
    )
      throw new Error('pay-life cast from library top is not legal');
  } else if (resolutionPermission === undefined && payload.fromLibraryTop === true) {
    const permission = playFromZonePermission(ctx, player.id, obj, 'libraryTop', permissionSpell);
    if (permission !== null) {
      zonePermissionExiles =
        validatePlayFromZonePermission(
          ctx,
          player,
          obj,
          'libraryTop',
          payload.zoneBudgetType,
          permissionSpell,
          payload.x ?? 0,
        ).exileAfter === true;
      consumeZonePermission = 'libraryTop';
    } else if (
      !castFromLibraryTopCandidates(ctx, player.id, permissionSpell).some(
        (card) => card.id === obj.id,
      )
    ) {
      throw new Error('cast from library top is not legal');
    }
  }
  const costlyPermissions =
    resolutionPermission === undefined && payload.fromLibraryTop === true && !lifeFromLibraryTop
      ? libraryTopCastCosts(ctx, player.id, permissionSpell)
      : [];
  const costlyPermission = costlyPermissions.find(
    ({ sourceCardId }) => sourceCardId === payload.libraryTopPermission,
  );
  if (
    costlyPermission === undefined &&
    (costlyPermissions.length > 0 || payload.libraryTopPermission !== undefined)
  )
    throw new Error('missing or unknown library-top permission');
  // Read now: the card leaves the library as it's announced.
  const libraryTopGets =
    resolutionPermission === undefined && payload.fromLibraryTop === true && !lifeFromLibraryTop
      ? libraryTopCastGets(ctx, player.id, permissionSpell, costlyPermission)
      : undefined;
  if (payload.zoneBudgetType !== undefined && consumeZonePermission === undefined) {
    throw new Error('unexpected permanent-type budget choice');
  }
  let castingAdditionalCosts: AbilityCost[] = [
    ...(printedSpellDef.spellAdditionalCosts ?? []),
    // Cast under the card's own graveyard permission: its extra cost (Dragon Man).
    ...(resolutionPermission === undefined &&
    payload.fromGraveyard === true &&
    printedSpellDef.castFromGraveyard === true
      ? (printedSpellDef.castFromGraveyardCosts ?? [])
      : []),
    ...(costlyPermission?.costs ?? []),
    // Life paid rather than the mana cost (Anrakyr) is paid with the other costs (CR 601.2h).
    ...((resolutionPermission?.lifeCost ?? 0) > 0
      ? [{ kind: 'payLife' as const, amount: resolutionPermission!.lifeCost! }]
      : []),
    // Madness's cost replaces the mana cost (CR 702.35b) and is paid with the rest (CR 601.2h).
    ...(resolutionPermission?.manaInstead === undefined
      ? []
      : [{ kind: 'mana' as const, cost: resolutionPermission.manaInstead }]),
    ...(resolutionPermission?.costsInstead ?? []),
  ];
  // A foretold card is cast on a later turn for its foretell cost (CR 702.143a).
  const foretold =
    !airbendCast &&
    resolutionPermission === undefined &&
    payload.fromExile === true &&
    obj.ownerId === player.id &&
    obj.foretold !== undefined &&
    obj.foretold.turn < s.turnNumber
      ? obj.foretold
      : null;
  // Another permission for the same card would be the one used (CR 601.3), without the counter.
  const exilerCounter =
    resolutionPermission === undefined &&
    payload.fromExile === true &&
    !mayPlayExiled(ctx, obj, player.id)
      ? castWithExiler(ctx, obj, player.id)
      : undefined;
  if (
    resolutionPermission === undefined &&
    payload.fromExile === true &&
    !(obj.onAdventure === true && obj.ownerId === player.id) &&
    !mayPlayExiled(ctx, obj, player.id) &&
    preparedCopyHolder(ctx, obj)?.controllerId !== player.id &&
    !plotCast &&
    !airbendCast &&
    !mayCastWarped(ctx, obj, player.id) &&
    exilerCounter === undefined &&
    !(obj.ownerId === player.id && castsItselfFromExile(obj, def)) &&
    foretold === null
  ) {
    throw new Error('exile cast permission is not legal');
  }
  if (!plotCast && foretold !== null && payload.alternativeCast !== undefined) {
    throw new Error('a foretold card is cast only for its foretell cost');
  }
  if (payload.reboundCast === true) {
    throw new Error('rebound cards may be cast only while their delayed trigger resolves');
  }

  // CR 601.2a: the proposed spell leaves its source zone before modes, targets, and cost
  // evaluation. No cast event or cast trigger exists until the complete payment succeeds.
  // "If that spell would be put into your graveyard, exile it instead" (Mission Briefing), about
  // the cast that uses this turn's permission.
  const briefed =
    resolutionPermission === undefined &&
    payload.fromGraveyard === true &&
    ctx.state.graveyardCastThisTurn?.[obj.cardId] === 'exileAfter';
  removeFromCurrentZone(ctx, obj);
  if (obj.zone === 'graveyard') {
    recordCardLeftGraveyard(ctx, obj.ownerId);
    // The card on the stack is a new object (CR 400.7): a granted flashback stays behind, as it
    // does when `moveObject` takes a card out of the graveyard. The casting checkpoint restores
    // it if this proposal is rolled back.
    if (ctx.state.temporaryFlashback !== undefined) delete ctx.state.temporaryFlashback[obj.cardId];
    if (ctx.state.graveyardCastThisTurn !== undefined)
      delete ctx.state.graveyardCastThisTurn[obj.cardId];
    if (ctx.state.temporaryGraveyardCasts !== undefined)
      delete ctx.state.temporaryGraveyardCasts[obj.cardId];
  }
  const spellCard: EngineCardObject = {
    ...obj,
    id: `o-${s.nextObjectNum++}` as ObjectId,
    zone: 'stack',
    ...(payload.x !== undefined ? { announcedX: payload.x } : {}),
    castByPlayerId: player.id,
    castFromZone: obj.zone,
  };
  const spellEntry: EngineStackObject = {
    id: spellCard.id,
    sourceId: spellCard.id,
    controllerId: player.id,
    kind: 'spell',
    description: printedSpellDef.name,
    spellDefinition: printedSpellDef,
    targets: [],
    card: spellCard,
    ability: null,
    sourceOracleId: obj.oracleId,
    sourceCardId: obj.cardId,
    isCommanderCast: payload.fromCommand,
    castInProgress: true,
  };
  s.stack.push(spellEntry);
  if (printedSpellDef.gift !== undefined) {
    const opponents = s.players.filter(
      (candidate) => !candidate.hasLost && candidate.id !== player.id,
    );
    const promise = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `Promise an opponent a gift (${printedSpellDef.gift})?`,
      options: [
        { type: 'declineGift', description: 'Do not promise a gift' },
        ...opponents.map((opponent) => ({
          type: 'promiseGift',
          description: `Promise ${opponent.id} a gift (${printedSpellDef.gift})`,
        })),
      ],
    };
    if (!Number.isInteger(promise.index) || promise.index < 0 || promise.index > opponents.length)
      throw new Error('invalid gift recipient choice');
    if (promise.index > 0) spellEntry.giftRecipientId = opponents[promise.index - 1]!.id;
    emit(
      ctx,
      'giftPromised',
      { recipient: spellEntry.giftRecipientId ?? null, gift: printedSpellDef.gift },
      player.id,
    );
  }

  const tax = payload.fromCommand ? 2 * (player.commanderCastCount[obj.cardId] ?? 0) : 0;
  const reduction = costReductionFor(
    ctx,
    player.id,
    obj.oracleId,
    obj.cardId,
    printedSpellDef,
    obj.zone,
    payload.x,
  );
  const spareDiscount =
    selectedAlternative?.kind === 'nonMana'
      ? spareAlternativeDiscount(ctx, player.id, obj.cardId, selectedAlternative)
      : 0;
  const applyRed = (c: ParsedManaCost): ParsedManaCost => {
    let base = c;
    if (reduction.colored !== undefined) {
      base = subtractColored(base, reduction.colored);
    }
    return subtractGeneric(base, reduction.generic + spareDiscount);
  };

  let cost: ParsedManaCost;
  let abilityDef = printedSpellDef;
  let exileOnResolution = false;
  let escaped = false;
  let dashed = false;
  let evoked = false;
  let impended = false;
  let warped = false;
  let entersWithCounter = exilerCounter;
  let energyAlternativeCostToPay = 0;
  if (payload.alternativeCast === 'energy') {
    const energyAlternativeCost = s.battlefield
      .filter((perm) => perm.controllerId === player.id)
      .map((perm) => getDefByOracleId(ctx, perm.oracleId, perm.name).energyAlternativeCost)
      .find((amount): amount is number => amount !== undefined);
    if (
      !def.types.some((type) =>
        ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Planeswalker'].includes(type),
      ) ||
      energyAlternativeCost === undefined ||
      player.energy < energyAlternativeCost
    ) {
      throw new Error('energy alternative cost is not legal');
    }
    energyAlternativeCostToPay = energyAlternativeCost;
    cost = emptyCost();
  } else if (payload.alternativeCast === 'libraryTopLife') {
    // Life equal to the mana value rather than the mana cost: an {X} in the mana cost is 0 (CR
    // 107.3b), but an X an additional cost announces ("pay X life") is still chosen (CR 601.2b).
    // A spell face's mana value is its own (CR 709.3b, 715.3c).
    const life = manaValueOf(printedSpellDef.manaCost);
    if (
      (payload.x ?? 0) !== 0 &&
      (printedSpellDef.manaCost?.x !== undefined || printedSpellDef.announcesX !== true)
    )
      throw new Error('a pay-life cast has X=0 unless an additional cost announces X');
    castingAdditionalCosts = [
      ...castingAdditionalCosts,
      ...(life > 0 ? [{ kind: 'payLife' as const, amount: life }] : []),
    ];
    cost = emptyCost();
    if (facePaidOtherwise) {
      if (selectedAlternative?.ability === undefined)
        throw new Error('alternative spell face has no executable ability');
      abilityDef = printedSpellDef;
    }
  } else if (payload.alternativeCast === 'commanderFree') {
    if (
      def.commanderFreeCast !== true ||
      payload.fromCommand ||
      !s.battlefield.some((perm) => perm.controllerId === player.id && perm.isCommander)
    ) {
      throw new Error('commander-free alternate cost is not legal');
    }
    cost = emptyCost();
  } else if (alternativeCost !== undefined) {
    // An alternative cost (CR 118.9) without {X}, so an {X} in the mana cost is 0 (CR 107.3b); an
    // X announced only for an additional cost is still chosen (CR 601.2b).
    if (
      (payload.x ?? 0) !== 0 &&
      (printedSpellDef.manaCost?.x !== undefined || printedSpellDef.announcesX !== true)
    )
      throw new Error('a spell cast without paying its mana cost has X=0');
    cost = alternativeCost.cost;
    castingAdditionalCosts = [...castingAdditionalCosts, ...alternativeCost.costs];
    if (facePaidOtherwise) {
      if (selectedAlternative?.ability === undefined)
        throw new Error('alternative spell face has no executable ability');
      abilityDef = printedSpellDef;
    }
  } else if (payload.alternativeCast === 'nonMana') {
    const alt = selectedAlternative;
    if (alt?.kind !== 'nonMana') throw new Error('missing non-mana alternative cost');
    if (
      (payload.fromGraveyard === true && alt.from !== 'graveyard' && !isProwlCost(alt)) ||
      (payload.fromGraveyard !== true && alt.from === 'graveyard')
    ) {
      throw new Error('graveyard alternative cost is not legal from this zone');
    }
    castingAdditionalCosts = [...castingAdditionalCosts, ...(alt.costs ?? [])];
    if (alt.maxX !== undefined && (payload.x ?? 0) > alt.maxX)
      throw new Error('X is too high for this way of casting');
    cost = alternativeManaCost(ctx, player.id, obj.cardId, alt);
    exileOnResolution = alt.exileOnResolution === true;
    escaped = alt.escaped === true;
    dashed = alt.dashed === true;
    evoked = alt.evoked === true;
    impended = alt.impended === true;
    warped = alt.mechanic === 'warp';
    entersWithCounter = alt.entersWithCounter ?? exilerCounter;
  } else if (payload.alternativeCast === 'overload') {
    const alt = selectedAlternative;
    if (alt?.kind !== 'overload') throw new Error('missing overload cost');
    if (alt.ability === undefined)
      throw new Error('overload alternative has no executable ability');
    cost = alt.manaCost;
    abilityDef = {
      ...def,
      spellAbility: alt.ability,
    };
  } else if (payload.alternativeCast === 'bestow') {
    // CR 702.103a-b: the bestow cost replaces the mana cost, and the spell is the bestowed Aura
    // that `selectedSpellDefinition` describes.
    const alt = selectedAlternative;
    if (alt?.kind !== 'bestow') throw new Error('missing bestow cost');
    cost = alt.manaCost;
    abilityDef = printedSpellDef;
  } else if (
    payload.alternativeCast === 'adventure' ||
    payload.alternativeCast === 'omen' ||
    payload.alternativeCast === 'mdfc' ||
    payload.alternativeCast === 'split'
  ) {
    const alt = selectedAlternative;
    if (alt?.kind !== payload.alternativeCast)
      throw new Error(`missing ${payload.alternativeCast} cost`);
    cost = alt.manaCost;
    if (alt.ability === undefined)
      throw new Error('alternative spell face has no executable ability');
    // A split half cast with a granted flashback (Snapcaster Mage) is the only half offered from
    // a graveyard (`withGrantedCasts`); it is exiled as it leaves the stack (CR 702.34a).
    exileOnResolution = alt.kind === 'split' && alt.from === 'graveyard';
    abilityDef = printedSpellDef;
  } else {
    cost =
      resolutionPermission !== undefined
        ? emptyCost()
        : foretold !== null
          ? foretold.cost
          : (def.manaCost ?? emptyCost());
  }
  // Every alternative cost still announces modes, pays additional costs, and includes the
  // commander tax (CR 118.9d, 601.2b/f). Only the printed mana-cost component is replaced.
  const exiledFree =
    payload.fromExile === true && obj.playableFree === true && mayPlayExiled(ctx, obj, player.id);
  if (resolutionPermission !== undefined || plotCast || exiledFree) cost = emptyCost();
  /** The cards exiled together with this one, when casting it counts for all of them. */
  const exiledGroup =
    payload.fromExile === true && resolutionPermission === undefined && !plotCast
      ? obj.playableOneOfType
      : undefined;
  if (exiledGroup !== undefined && !exiledTypeAllows(ctx, obj, printedSpellDef.types))
    throw new Error('a spell of that type was already cast from among those cards');
  if (exiledFree && resolutionPermission === undefined && !plotCast) {
    castingAdditionalCosts.push(...exiledLifeCost(obj, printedSpellDef.manaCost));
  }
  if (airbendCast) cost = obj.airbentFree === true ? emptyCost() : AIRBEND_COST;
  // "Toughness X or less" (Finale of Eternity) is measured against the X announced here.
  abilityDef = bindSpellX(abilityDef, payload.x ?? 0);
  if (
    (payload.x ?? 0) > 0 &&
    (cost.x ?? 0) === 0 &&
    abilityDef.announcesX !== true &&
    // An {X} in a cost paid instead of the mana cost is already in that cost (`resolveFreeCard`).
    resolutionPermission?.manaInstead === undefined
  )
    throw new Error('this spell does not announce X');
  cost = withX(
    addGeneric(
      cost,
      tax +
        exiledCastTax(obj, player.id) +
        spellCostIncreaseFor(ctx, player.id, obj.zone, {
          def: printedSpellDef,
          cardId: obj.cardId,
        }),
    ),
    payload.x ?? 0,
  );
  const selectedModes = payload.modes ?? (payload.mode !== undefined ? [payload.mode] : undefined);
  castingAdditionalCosts = [
    ...castingAdditionalCosts,
    ...modeAdditionalCosts(abilityDef, selectedModes),
  ];
  const optional = abilityDef.optionalAdditionalCost;
  const optionalCostCount = payload.optionalCostCount ?? 0;
  if (
    (optional?.repeatable !== true && optionalCostCount > 1) ||
    (optionalCostCount > 0 && optional === undefined)
  ) {
    throw new Error('invalid optional additional-cost count');
  }
  if (optional !== undefined) {
    for (let i = 0; i < optionalCostCount; i++)
      castingAdditionalCosts.push(
        { kind: 'mana', cost: withX(optional.cost, payload.x ?? 0) },
        ...(optional.costs ?? []),
      );
  }
  // "<A> or <B>" as an additional cost: the choice announced with the spell (CR 601.2b).
  castingAdditionalCosts.push(
    ...additionalCostChoiceCosts(abilityDef, payload.additionalCostChoice),
  );
  const casualtyPaid = payload.casualtyPaid ?? 0;
  const casualties =
    casualtyPaid === 0
      ? []
      : casualtyCosts(ctx, player.id, { def: printedSpellDef, cardId: obj.cardId });
  if (casualtyPaid > casualties.length) throw new Error('invalid casualty count');
  castingAdditionalCosts.push(...casualties.slice(0, casualtyPaid));
  const ability = resolveCastAbility(
    abilityDef,
    selectedModes,
    obj.name,
    maxChoicesFor(ctx, abilityDef, { cardId: obj.cardId, controllerId: player.id }),
  ) ?? {
    kind: 'spell',
    targets: [],
    effects: [],
  };
  const targets = validateChosenTargets(
    ctx,
    abilityDef,
    player.id,
    outcome.targets,
    selectedModeTargetSlots(abilityDef, selectedModes),
    obj.cardId,
  );

  // "Spells you cast that target a creature cost {2} less" (Killian): priced against the targets
  // just chosen (CR 601.2c before 601.2f), as `computePriorityOptions` offered it. The slot's
  // target earns at least one reduction; the exact amount is checked against the offer below.
  const targeted =
    (abilityDef.spellAbility?.targets.length ?? 0) > 0
      ? targetedCostReductionFor(ctx, player.id, { def: printedSpellDef, cardId: obj.cardId })
      : [];
  const slot = payload.targetReductionSlot;
  if (slot !== undefined && slot >= 0 && ability.targets[slot]?.count === undefined) {
    const chosen = targets[slot];
    if (
      chosen === undefined ||
      !targeted.some((entry) => targetMatchesReduction(ctx, chosen, entry))
    ) {
      throw new Error('illegal action: the reduced cast needs a matching target');
    }
  }
  if (
    payload.fromExile === true &&
    mayPlayExiled(ctx, obj, player.id) &&
    obj.spendAsAnyColorUntilEot === true
  )
    cost = { ...cost, spendAsAnyColor: true };
  // "Mana of any type can be spent" covers the total cost, replicate and kicker included, so it is
  // applied last, after every addition and reduction, as `computePriorityOptions` priced it.
  const asSpent = (total: ParsedManaCost): ParsedManaCost =>
    payload.fromExile === true &&
    mayPlayExiled(ctx, obj, player.id) &&
    obj.spendAsAnyTypeWhileExiled === true
      ? anyTypeCost(total)
      : spellCostAsSpent(ctx, player.id, { def: printedSpellDef, cardId: obj.cardId }, total);
  // Payment preview narrows targeting continuations before anything is paid.
  const beforeTargetReduction = (chosen: readonly ObjectId[]): ParsedManaCost =>
    applyRed(
      addGeneric(
        addManaCosts(cost, manaPortionOf(castingAdditionalCosts)),
        targetingCostIncreaseFor(ctx, player.id, chosen),
      ),
    );
  // Convoke (CR 702.51): untapped creatures may help pay for this spell.
  const convokeSources = spellHasConvoke(ctx, player.id, printedSpellDef)
    ? {
        sources: [
          ...manaSourcesFor(ctx, player.id),
          ...convokeSourcesFor(ctx, player.id, printedSpellDef, obj.cardId),
        ],
      }
    : {};
  const payableTargets = (chosen: CountedTargetChoices): boolean => {
    const all = [...targets, ...Object.values(chosen).flat()];
    const discount = targetedReductionAmount(ctx, targeted, all);
    if (payload.targetReductionAmount !== undefined && discount !== payload.targetReductionAmount)
      return false;
    if (
      payload.targetingIncrease !== undefined &&
      targetingCostIncreaseFor(ctx, player.id, all) !== payload.targetingIncrease
    )
      return false;
    if (
      slot !== undefined &&
      slot >= 0 &&
      ![targets[slot], ...(chosen[slot] ?? [])].some(
        (id) =>
          id !== undefined && targeted.some((entry) => targetMatchesReduction(ctx, id, entry)),
      )
    )
      return false;
    return (
      planSpellPayment(ctx, player, {
        ...convokeSources,
        mana: asSpent(subtractTargetedDiscount(beforeTargetReduction(all), targeted, discount)),
        costs: castingAdditionalCosts,
        sourceCardId: obj.cardId,
        sourceOracleId: obj.oracleId,
        sourceIsCommander: obj.isCommander,
        sourceZone: obj.zone,
        spellDefinition: printedSpellDef,
        x: payload.x ?? 0,
        energyAlternativeCost: energyAlternativeCostToPay,
        targetLifeTax: targetLifeTaxFor(ctx, player.id, [
          ...targets,
          ...Object.values(chosen).flat(),
        ]),
      }) !== null
    );
  };
  const counted = yield* chooseCountTargets(
    ctx,
    ability,
    player.id,
    { cardId: obj.cardId, name: abilityDef.name },
    targets,
    selectedModeTargetSlots(abilityDef, selectedModes),
    targetingFromDefinition(ctx, abilityDef, player.id, 'spell'),
    payableTargets,
    payload.x ?? 0,
  );
  const allTargets = [...targets, ...Object.values(counted.countTargets).flat()];
  spellEntry.targets = targets;
  spellEntry.ability = ability;
  if (Object.keys(counted.countTargets).length > 0) spellEntry.countTargets = counted.countTargets;
  if (Object.keys(counted.divisionAmounts).length > 0)
    spellEntry.divisionAmounts = counted.divisionAmounts;
  // CR 601.2c: target triggers are recorded now, even if their sources leave during payment.
  // They are placed only at the enclosing priority checkpoint after this cast/resolution ends.
  queueWardTriggers(ctx, player.id, spellCard.id, allTargets);
  queueBecomesTargetedTriggers(
    ctx,
    player.id,
    allTargets,
    'spell',
    spellDefinitionOf(ctx, spellEntry).types,
    spellCard.id,
  );
  // CR 601.2f: reductions apply once, to the TOTAL — mana cost with X announced plus every
  // additional cost — exactly as `computePriorityOptions` priced the offered action.
  cost = asSpent(
    subtractTargetedDiscount(
      beforeTargetReduction(allTargets),
      targeted,
      targetedReductionAmount(ctx, targeted, allTargets),
    ),
  );
  const targetLifeTax = targetLifeTaxFor(ctx, player.id, allTargets);
  const payment = yield* chooseSpellPayment(ctx, player, {
    ...(spellHasConvoke(ctx, player.id, printedSpellDef)
      ? {
          sources: [
            ...manaSourcesFor(ctx, player.id),
            ...convokeSourcesFor(ctx, player.id, printedSpellDef, obj.cardId),
          ],
        }
      : {}),
    mana: cost,
    costs: castingAdditionalCosts,
    sourceCardId: obj.cardId,
    sourceOracleId: obj.oracleId,
    sourceIsCommander: obj.isCommander,
    sourceZone: obj.zone,
    spellDefinition: printedSpellDef,
    x: payload.x ?? 0,
    targetLifeTax,
    energyAlternativeCost: energyAlternativeCostToPay,
  });
  const manaPayment = yield* payManaCost(
    ctx,
    player,
    cost,
    {
      kind: 'castSpell',
      oracleId: obj.oracleId,
      isCommander: obj.isCommander,
      zone: obj.zone,
      spellDefinition: printedSpellDef,
      stackObjectId: spellCard.id,
    },
    [],
    payment.reservedObjectIds,
    payment.manaPlan,
  );
  // CR 601.2g precedes 601.2h: finish mana activations before paying spell costs.
  if (targetLifeTax > 0) payLife(ctx, player, targetLifeTax);
  if (energyAlternativeCostToPay > 0) {
    player.energy -= energyAlternativeCostToPay;
    emit(ctx, 'energy', { amount: -energyAlternativeCostToPay, total: player.energy }, player.id);
  }
  // On the spell, not its ability: a copy was not cast with that mana (Cavern of Souls).
  if (manaPayment.spellCantBeCountered) spellEntry.cantBeCountered = true;
  if (manaPayment.spellHaste !== undefined && spellEntry.grantHasteOnResolution !== 'permanent') {
    spellEntry.grantHasteOnResolution = manaPayment.spellHaste;
    spellEntry.hasteTimestamp = s.nextTimestamp++;
  }
  const { returnedAttacker, ...costFacts } = yield* paySpellAdditionalCosts(
    ctx,
    player,
    payment.lockedCosts,
    obj.cardId,
    payload.fromCommand === false &&
      payload.fromLibraryTop !== true &&
      payload.fromExile !== true &&
      payload.fromGraveyard !== true,
    payload.x ?? 0,
    payment.choices,
  );
  if (consumeZonePermission !== undefined) {
    // Permission was validated before the proposal; losing its source while paying does not
    // retroactively invalidate a legal cast. Its per-turn budget is consumed at finalization.
    if (payload.zoneBudgetType !== undefined) {
      player.playFromZoneTypeUsesThisTurn[payload.zoneBudgetType] =
        (player.playFromZoneTypeUsesThisTurn[payload.zoneBudgetType] ?? 0) + 1;
      queueWhenPlayedThisWay(ctx, player, payload.zoneBudgetType);
    }
  }

  if (payload.fromCommand) {
    player.commanderCastCount[obj.cardId] = (player.commanderCastCount[obj.cardId] ?? 0) + 1;
  }

  Object.assign(spellCard, {
    ...(resolutionPermission?.exileIfGraveyardFromStack === true || zonePermissionExiles || briefed
      ? { exileIfGraveyardFromStack: true }
      : {}),
    ...(payload.alternativeCast === 'mdfc' ? { face: 'back' as const } : {}),
    ...(abilityDef.optionalAdditionalCost !== undefined && (payload.optionalCostCount ?? 0) > 0
      ? {
          optionalCostCounts: {
            [abilityDef.optionalAdditionalCost.mechanic]: payload.optionalCostCount ?? 0,
          },
        }
      : {}),
    ...(manaPayment.colorsOfManaSpent > 0
      ? { colorsOfManaSpentToCast: manaPayment.colorsOfManaSpent }
      : {}),
    ...(manaPayment.blackManaSpent > 0 ? { blackManaSpentToCast: manaPayment.blackManaSpent } : {}),
    ...(manaPayment.redManaSpent > 0 ? { redManaSpentToCast: manaPayment.redManaSpent } : {}),
    ...(manaPayment.desertManaSpent > 0
      ? { desertManaSpentToCast: manaPayment.desertManaSpent }
      : {}),
    ...(manaPayment.artifactManaSpent > 0
      ? { artifactManaSpentToCast: manaPayment.artifactManaSpent }
      : {}),
    ...(manaPayment.treasureManaSpent > 0
      ? { treasureManaSpentToCast: manaPayment.treasureManaSpent }
      : {}),
    ...(manaPayment.creaturesConvoked > 0
      ? {
          creaturesConvokedToCast: manaPayment.creaturesConvoked,
          convokedByIds: manaPayment.convokedByIds,
        }
      : {}),
    ...(escaped ? { escaped: true } : {}),
    ...(evoked ? { evoked: true } : {}),
    ...(impended ? { impended: true } : {}),
    manaSpentToCast: manaPayment.manaSpent,
  });
  Object.assign(spellEntry, {
    id: spellCard.id,
    sourceId: spellCard.id,
    controllerId: player.id,
    kind: 'spell',
    description: printedSpellDef.name,
    spellDefinition: printedSpellDef,
    sourceColors: [...printedSpellDef.colors],
    sourceDamageKeywords: printedSpellDef.keywords.filter((keyword): keyword is DamageKeyword =>
      ['infect', 'wither', 'lifelink', 'deathtouch'].includes(keyword),
    ),
    targets,
    ...(Object.keys(counted.countTargets).length > 0 ? { countTargets: counted.countTargets } : {}),
    ...(Object.keys(counted.divisionAmounts).length > 0
      ? { divisionAmounts: counted.divisionAmounts }
      : {}),
    card: spellCard,
    ability,
    sourceOracleId: obj.oracleId,
    sourceCardId: obj.cardId,
    isCommanderCast: payload.fromCommand,
    // A face cast for another cost resolves as that face (an adventure goes on an adventure, CR 715.4).
    ...(facePaidOtherwise && selectedAlternative !== undefined
      ? { alternativeCastKind: selectedAlternative.kind }
      : payload.alternativeCast
        ? { alternativeCastKind: payload.alternativeCast }
        : {}),
    ...(payload.altIndex === undefined ? {} : { altIndex: payload.altIndex }),
    ...(selectedAlternative !== undefined &&
    printedDef.alternativeCasts?.includes(selectedAlternative) === true
      ? { ownAlternativeCostPaid: true as const }
      : {}),
    ...(payload.x !== undefined ? { announcedX: payload.x } : {}),
    ...(spellCard.optionalCostCounts !== undefined
      ? {
          optionalCostCounts: { ...spellCard.optionalCostCounts },
          ...(spellCard.optionalCostCounts.kicker ? { wasKicked: true, kicked: true } : {}),
        }
      : {}),
    ...(exileOnResolution ? { exileOnResolution: true } : {}),
    ...(escaped ? { escaped: true } : {}),
    ...(dashed ? { dashed: true } : {}),
    ...(evoked ? { evoked: true } : {}),
    ...(impended ? { impended: true } : {}),
    ...(warped ? { warped: true } : {}),
    ...(casualtyPaid > 0 ? { casualtyPaid } : {}),
    ...(zonePermissionGains === undefined ? {} : { permanentGains: zonePermissionGains }),
    ...(libraryTopGets === undefined
      ? {}
      : 'haste' in libraryTopGets
        ? { grantHasteOnResolution: true as const, hasteTimestamp: s.nextTimestamp++ }
        : { entersWithCounters: { [libraryTopGets.counter]: 1 } }),
    ...(entersWithCounter === undefined ? {} : { entersWithCounters: { [entersWithCounter]: 1 } }),
    ...(returnedAttacker === undefined ? {} : { sneakAttack: returnedAttacker }),
    ...(resolutionPermission === undefined &&
    payload.fromExile !== true &&
    payload.fromLibraryTop !== true &&
    payload.fromGraveyard !== true &&
    payload.fromCommand !== true &&
    abilityDef.keywords.includes('rebound')
      ? { reboundPending: true }
      : {}),
    triggerScope: {
      manaSpent: manaPayment.manaSpent,
      treasureManaSpent: manaPayment.treasureManaSpent,
      snowManaSpent: manaPayment.snowManaSpent,
      colorsOfManaSpent: manaPayment.colorsOfManaSpent,
      ...(paidColorsRead(printedSpellDef).length > 0
        ? { manaColorsSpent: manaPayment.manaColorsSpent }
        : {}),
      blackManaSpent: manaPayment.blackManaSpent,
      redManaSpent: manaPayment.redManaSpent,
      desertManaSpent: manaPayment.desertManaSpent,
      ...costFacts,
    },
  });
  delete spellEntry.castInProgress;
  if (alternativeCost?.onceKey !== undefined)
    (s.onceEachTurnActionsTaken ??= []).push(alternativeCost.onceKey);
  breakYieldsForStop(ctx, spellEntry);
  emit(
    ctx,
    'castSpell',
    {
      player: player.id,
      name: printedSpellDef.name,
      cardId: obj.cardId,
      targets: [...targets],
      fromCommand: payload.fromCommand,
      commanderTax: tax,
      ...(resolutionPermission === undefined ? {} : { duringResolution: true }),
    },
    player.id,
  );
  debug(ctx, 'stack', `${player.id} casts ${obj.name}${tax > 0 ? ` (tax {${tax}})` : ''}`, {
    targets,
  });
  // A crime is committed as the spell becomes cast (CR 700.13, 601.2i): after its costs are
  // paid, so a crime payoff sacrificed to pay them does not see it.
  noteCrime(ctx, player.id, allTargets);
  if (exiledGroup !== undefined)
    ((ctx.state.castsByType ??= {})[exiledGroup] ??= []).push([...printedSpellDef.types]);
  // "Whenever you cast a Dragon spell" fires now, with the spell already on the stack below
  // it (CR 603.3b), so the trigger resolves first.
  queueCastTriggers(ctx, spellEntry);
  queueKeywordCastTriggers(ctx, spellEntry);
  return;
}

/**
 * Morph's face-down cast (CR 702.37c, 708.4): from hand, for {3} less any reduction that
 * applies to a vanilla colorless creature spell, as a 2/2 creature spell with no name, cost,
 * color or abilities. The stack object carries the face-down definition, so cast triggers and
 * every other player see only that; the card resolves into a face-down permanent.
 */
function* castFaceDown(
  ctx: GameContext,
  player: EnginePlayerState,
  obj: EngineCardObject,
  def: CardDefinition,
): GameGen<void> {
  if (def.morphCost === undefined || !player.hand.some((card) => card.id === obj.id)) {
    throw new Error('illegal action: this card cannot be cast face down');
  }
  const faceDownId = faceDownSpellOracleId(ctx);
  const faceDownDef = getDefByOracleId(ctx, faceDownId, 'face-down spell');
  // A face-down spell is a creature spell (CR 708.4): "can't cast creature spells" covers it.
  if (castingSpellsBlockedFor(ctx, player.id, faceDownDef, obj))
    throw new Error('casting spells is prohibited');
  // The same timing `computePriorityOptions` offers it at: sorcery speed, or a flash permission
  // that covers a vanilla colorless creature spell (CR 601.3b, 708.4).
  const s = ctx.state;
  if (
    !hasInstantTiming(ctx, player.id, { def: faceDownDef, cardId: obj.cardId }) &&
    (s.currentTurnPlayer !== player.id ||
      s.stack.length > 0 ||
      !['precombatMain', 'postcombatMain'].includes(s.phase))
  )
    throw new Error('casting timing is not legal');
  const reduction = costReductionFor(ctx, player.id, faceDownId, obj.cardId);
  const base: ParsedManaCost = {
    ...emptyCost(),
    generic:
      3 + spellCostIncreaseFor(ctx, player.id, 'hand', { def: faceDownDef, cardId: obj.cardId }),
  };
  const cost = raisedToMinimum(
    ctx,
    subtractGeneric(
      reduction.colored === undefined ? base : subtractColored(base, reduction.colored),
      reduction.generic,
    ),
  );
  // Granted convoke or improvise (Chief Engineer, Inspiring Statuary) covers a face-down spell too.
  const aided = spellHasConvoke(ctx, player.id, faceDownDef)
    ? yield* chooseSpellPayment(ctx, player, {
        sources: [
          ...manaSourcesFor(ctx, player.id),
          ...convokeSourcesFor(ctx, player.id, faceDownDef, obj.cardId),
        ],
        mana: cost,
        costs: [],
        sourceCardId: obj.cardId,
        sourceOracleId: faceDownId,
        sourceIsCommander: false,
        spellDefinition: faceDownDef,
      })
    : undefined;
  const manaPayment = yield* payManaCost(
    ctx,
    player,
    cost,
    { kind: 'castSpell', oracleId: faceDownId, isCommander: false },
    [],
    aided?.reservedObjectIds,
    aided?.manaPlan,
  );
  removeFromCurrentZone(ctx, obj);
  const spellCard: EngineCardObject = {
    ...obj,
    id: `o-${ctx.state.nextObjectNum++}` as ObjectId,
    zone: 'stack',
    castByPlayerId: player.id,
    castFromZone: obj.zone,
    manaSpentToCast: manaPayment.manaSpent,
  };
  const spellEntry: EngineStackObject = {
    id: spellCard.id,
    sourceId: spellCard.id,
    controllerId: player.id,
    kind: 'spell',
    description: 'Face-down creature spell',
    targets: [],
    card: spellCard,
    ability: { kind: 'spell', targets: [], effects: [] },
    sourceOracleId: faceDownId,
    sourceCardId: obj.cardId,
    isCommanderCast: false,
    alternativeCastKind: 'faceDown',
    triggerScope: { manaSpent: manaPayment.manaSpent },
  };
  ctx.state.stack.push(spellEntry);
  breakYieldsForStop(ctx, spellEntry);
  emit(
    ctx,
    'castSpell',
    {
      player: player.id,
      name: 'Face-down creature spell',
      cardId: obj.cardId,
      targets: [],
      fromCommand: false,
      commanderTax: 0,
      faceDown: true,
    },
    player.id,
  );
  debug(ctx, 'stack', `${player.id} casts a face-down creature spell`);
  queueCastTriggers(ctx, spellEntry);
  // It has no abilities of its own, but a static may give it cascade (Maelstrom Nexus).
  queueKeywordCastTriggers(ctx, spellEntry);
}

/** Complete a cast exactly once; errors and interrupted supported proposals restore in place. */
export function* castSpell(...args: Parameters<typeof proposeCast>): GameGen<void> {
  const recover = castingCheckpoint(args[0]);
  let finalized = false;
  try {
    yield* proposeCast(...args);
    finalized = true;
  } finally {
    if (!finalized) recover();
  }
}
