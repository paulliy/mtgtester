import { searchesLibrary } from '../effects/library-search';
import { zoneActivatedAbilities } from '../state/zone-grants';
import { countBounds, isCountSlot } from '../targets/count-bounds';
import { targetingSourceFields } from '../targets/context';
import type { TargetingSource } from '../targets/context';
import { offBattlefieldSubtypes, offBattlefieldTypes } from '../state/off-battlefield-types';
import { UnmodeledCardError } from '../errors';
import type { ObjectFacts } from '../cards/source-identity';
import { supportsAdditionalXAnnouncement } from '../cards/cost-contracts';
import {
  bestowedDefinition,
  mdfcLandFaceDefinition,
  selectedSpellDefinition,
} from '../cards/spell-faces';
import type { RoomDoor } from '../cards/spell-faces';
import { describeX } from '../present';
import { assertNever } from '../utils/assert-never';
import { withReadScope } from '../effects/layer-cache';
import { castingPreviewContext } from '../casting/preview';
import {
  alternativeManaCost,
  spareAlternativeDiscount,
  castsItselfFromExile,
  castsItselfFromGraveyard,
  discardedThisTurn,
  mayCastCommanderFromCommand,
  castWithExiler,
  mayCastWarped,
  casualtyCosts,
  casualtyLabel,
  isProwlCost,
  withGrantedCasts,
} from '../casting/permissions';
import { legalTargetMenus, type TargetMenu } from '../targets/announcement';
import { planSpellPayment } from '../mana/spell-payment';
import { fixedManaCapacity } from '../mana/capacity';
import {
  completingGroup,
  controllersOf,
  permanentManaValue,
  spellMatchesSelector,
  targetCandidates,
  targetIsLegal,
} from '../targets/legality';
export {
  permanentMatchesKind,
  isCreatureSpell,
  spellMatchesSelector,
  withinGroupLimits,
  permanentManaValue,
} from '../targets/legality';
import { activationManaSources, handReturnChoices } from '../mana/activation';
import { handOnlyMana, manualManaOptions, type ActivateManaAbilityPayload } from '../mana/manual';
import {
  abilityModeLabel,
  abilityModeTargetSlots,
  legalAbilityModeSelections,
  slotIsActive,
} from './ability-modes';
/**
 * Legal-action generation (brief §1.2 — the engine computes EVERY legal option; the AI
 * only picks). This is the completeness-critical module: an option omitted here can never
 * be taken, and an option offered here must be applicable without further legality checks.
 *
 * Unmodeled cards: the moment an unmodeled card is in a player's hand (or command zone)
 * at one of their decision points, the engine cannot know that card's legality, so it
 * halts loudly (brief §6.3) rather than silently excluding it.
 */

import { ALL_COLORS } from '@mtg/shared';
import { evaluateCondition } from '../cards/condition';
import type { Color, ObjectId, OracleId, PlayerId } from '@mtg/shared';
import type {
  AbilityCost,
  ActivatedAbility,
  CardDefinition,
  TargetKind,
  TargetSpec,
} from '../cards/definition';
import type { ManaEntry } from '../cards/ability';
import type { Selector, SelectorCandidate, SelectorSource } from '../cards/selector';
import type { RuleStatic } from '../cards/rule-statics';
import { bindAnnouncedX, bindSpellX, selectMatches } from '../cards/selector';
import { bindActivationTargets } from '../effects/targets-x';
import { costsAnnounceX, costsAtX, costsBeforeX, costsMatchX } from '../cards/x-costs';
import { isQuietPriorityOption, type EngineActionOption } from '../decisions';
import { computeCharacteristics, matchesSelector } from '../effects/continuous';
import { evaluateValueIn } from '../effects/values';
import {
  addGeneric,
  canPay,
  describeManaCost,
  AIRBEND_COST,
  emptyCost,
  manaValueOf,
  planPayment,
  subtractColored,
  subtractGeneric,
  pipsPayableWithLife,
  totalPips,
  withX,
} from '../mana/cost';
import { anyTypeCost } from '../mana/cost';
import type { ManaSource, ParsedManaCost, PaymentPlan } from '../mana/cost';
import {
  activatingAbilitiesBlockedFor,
  allowanceFor,
  canPlayFromZone,
  canPayNonManaCosts,
  mayPlayExiled,
  playFromZonePermission,
  zoneBudgetLabel,
  castFromLibraryTopCandidates,
  libraryTopCastCosts,
  castingSpellsBlockedFor,
  graveyardAbilitiesBlocked,
  splitSecondOnStack,
  findPermanent,
  gatherRuleStatics,
  getDefByOracleId,
  exiledCastTax,
  exiledLifeCost,
  exiledTypeAllows,
  spellCostIncreaseFor,
  flashPermissionsFor,
  hasInstantTiming,
  alternativeCostPermissions,
  landPlayLimitFor,
  manaSourcesFor,
  previewLandManaSymbols,
  previewManaAbilities,
  requireModeled,
  convokeSourcesFor,
  paymentAidOf,
  paymentAidSources,
  spellHasConvoke,
  abilityOfPermanent,
  targetingFromDefinition,
  preparedCopyHolder,
  activatesOnlyOnce,
  activationCostReductionFor,
  isEquip,
  type RuleStaticEntry,
  unblockedAttackersOf,
  lifeBudget,
  castMatchingSpellThisTurn,
  hasOwnRuleStatic,
  raisedToMinimum,
  spellCostAsSpent,
  activationPurpose,
  costsContainX,
} from '../state/queries';
import { spellManaValue, faceDownSpellOracleId } from '../state/objects';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';

/** Payloads attached to priority-window options, interpreted by `applyPriorityAction`. */
export type PriorityActionPayload =
  | { kind: 'pass' }
  | { kind: 'passAndYieldTurn' }
  | { kind: 'yieldToAbility'; sourceOracleId: OracleId }
  | {
      kind: 'playLand';
      objectId: ObjectId;
      alternativeCast?: 'mdfc';
      altIndex?: number;
      fromLibraryTop?: boolean;
      fromGraveyard?: boolean;
      fromExile?: boolean;
      zoneBudgetType?: string;
    }
  | {
      kind: 'castSpell';
      objectId: ObjectId;
      fromCommand: boolean;
      /** Korlessa, Scale Singer's "cast Dragon spells from the top of your library". */
      fromLibraryTop?: boolean;
      fromGraveyard?: boolean;
      /** Permanent type spent for a per-type non-hand play permission. */
      zoneBudgetType?: string;
      fromExile?: boolean;
      /** Rebound's free cast permission from exile. */
      reboundCast?: boolean;
      plotCast?: true;
      /** Cast from exile for {2} rather than its mana cost, after being airbent (CR 701.65a). */
      airbendCast?: true;
      x?: number;
      /** Which modal option was chosen (CR 601.2b), when `spellAbility.modes` is present. */
      mode?: number;
      /** Chosen modal subset; supersedes mode for ranged modal spells. */
      modes?: number[];
      /** Number of times the card's optional additional cost was paid. */
      optionalCostCount?: number;
      /** Which of `spellAdditionalCostChoices` the caster pays (CR 601.2b). */
      additionalCostChoice?: number;
      /** How many of the spell's casualty costs are paid (CR 702.153a; see `casualtyCosts`). */
      casualtyPaid?: number;
      /** The permanent whose costly permission a library-top cast uses (`libraryTopCastCosts`). */
      libraryTopPermission?: string;
      alternativeCast?:
        | 'mdfc'
        | 'overload'
        | 'adventure'
        | 'omen'
        | 'nonMana'
        | 'energy'
        | 'commanderFree'
        | 'staticFree'
        | 'faceDown'
        | 'bestow'
        | 'split'
        | 'libraryTopLife';
      altIndex?: number;
      /** The permanent whose ability allows a `staticFree` cast (Omniscience). */
      altSource?: string;
      /**
       * The option priced with target-dependent reductions (Killian): the target slot that must
       * hold a matching target, or -1 for the variant that targets nothing matching.
       */
      targetReductionSlot?: number;
      /** Exact target-dependent discount locked by the offered option, including counted slots. */
      targetReductionAmount?: number;
      /** What its targets add to the cost (Kasmina), when some legal targets add anything. */
      targetingIncrease?: number;
    }
  /** Activate `index` of the source permanent's `activatedAbilities` (CR 602). */
  | {
      kind: 'activateAbility';
      objectId: ObjectId;
      index: number;
      x?: number;
      fromGraveyard?: boolean;
      fromHand?: boolean;
      /** The announced modes of a modal activated ability (CR 602.2b, 700.2a). */
      modes?: number[];
      /** It is a mana ability: it resolves without the stack (CR 605.3b). */
      manaAbility?: true;
    }
  | { kind: 'companionToHand' }
  /** Pay to ignore a permanent's "players can't search libraries" this turn (CR 116.2d). */
  | { kind: 'paySearchTax'; objectId: ObjectId }
  /** Activate a mana ability by hand (CR 605.3a, ADR 0030). */
  | ActivateManaAbilityPayload
  /** Foretell (CR 702.143a): pay {2} and exile this hand card face down. */
  | { kind: 'foretell'; objectId: ObjectId }
  /** Plot (CR 702.170a): pay the plot cost and exile this hand card, plotted. */
  | { kind: 'plot'; objectId: ObjectId }
  /** Suspend (CR 702.62a): pay the suspend cost and exile this hand card with time counters. */
  | { kind: 'suspend'; objectId: ObjectId }
  /**
   * Turning a face-down permanent face up (CR 116.2b): for its morph cost (CR 702.37e), or, when
   * it was manifested and is a creature card, for its mana cost (`via: 'manaCost'`, CR 701.40b).
   */
  | { kind: 'turnFaceUp'; objectId: ObjectId; via?: 'manaCost'; x?: number }
  /** Paying a locked Room door's mana cost to unlock it (CR 709.5e). */
  | { kind: 'unlockDoor'; objectId: ObjectId; door: RoomDoor };

/**
 * Each activated ability, an equip ability once for every price its targets give it ("Equip
 * abilities you activate that target this creature cost {2} less", Dwarven Mauler): the options
 * name their targets, so each one has the price of the creatures it offers.
 */
function pricedByEquipTarget(
  ctx: GameContext,
  playerId: PlayerId,
  perm: EnginePermanent,
  abilities: readonly ActivatedAbility[],
  statics: readonly RuleStaticEntry[],
): { index: number; activated: ActivatedAbility; equipTargets?: ObjectId[] }[] {
  const discounted = statics.some(
    (entry) => entry.static.kind === 'costReduction' && entry.static.equipTarget !== undefined,
  );
  return [...abilities.entries()].flatMap(([index, activated]) => {
    if (!discounted || !isEquip(activated.ability)) return [{ index, activated }];
    const byPrice = new Map<string, ObjectId[]>();
    for (const target of ctx.state.battlefield) {
      const price = describeManaCost(
        activationCostReductionFor(
          ctx,
          playerId,
          perm,
          activated,
          statics,
          target.id,
        )(manaPortionOf(activated.costs)),
      );
      byPrice.set(price, [...(byPrice.get(price) ?? []), target.id]);
    }
    return [...byPrice.values()].map((equipTargets) => ({ index, activated, equipTargets }));
  });
}

/** Cheap printed check for an ability any player may activate, before its characteristics are read. */
function mayHaveOpenAbility(ctx: GameContext, perm: EnginePermanent): boolean {
  return (
    ctx.defs
      .get(perm.oracleId)
      ?.activatedAbilities.some((ability) => ability.anyPlayer === true) === true
  );
}

/**
 * The locked doors of a Room permanent and their unlock costs (CR 709.5e): each door's own mana
 * cost, with {X} as 0 (CR 107.3). A door with no mana cost can't be unlocked this way.
 */
export function roomUnlockCosts(
  ctx: GameContext,
  perm: EnginePermanent,
): { door: RoomDoor; name: string; cost: ParsedManaCost }[] {
  const doors = getDefByOracleId(ctx, perm.oracleId, perm.name).roomDoors;
  if (doors === undefined || perm.faceDown === true) return [];
  // "Unlock costs you pay cost {1} less" (Inquisitive Glimmer).
  const less = gatherRuleStatics(ctx).reduce(
    (total, entry) =>
      entry.static.kind === 'unlockCostReduction' && entry.controllerId === perm.controllerId
        ? total + entry.static.amount
        : total,
    0,
  );
  return (['left', 'right'] as const).flatMap((door, index) => {
    const face = doors[index]!;
    return perm.unlockedDoors?.includes(door) === true || face.manaCost === null
      ? []
      : [{ door, name: face.name, cost: subtractGeneric({ ...face.manaCost, x: 0 }, less) }];
  });
}

/**
 * The costs a face-down permanent can be turned face up for: its morph cost (CR 702.37e) and, if
 * it was manifested and its front face is a creature card, its mana cost (CR 701.40b). An {X} in
 * that mana cost is 0 (CR 107.3); a card with no mana cost can't be turned up this way.
 */
export function turnFaceUpCosts(
  perm: EnginePermanent,
  faceUpDef: CardDefinition,
): { cost: ParsedManaCost; via?: 'manaCost' }[] {
  const ways: { cost: ParsedManaCost; via?: 'manaCost' }[] = [];
  if (faceUpDef.morphCost !== undefined) ways.push({ cost: faceUpDef.morphCost });
  if (
    perm.manifested === true &&
    faceUpDef.types.includes('Creature') &&
    faceUpDef.manaCost !== null
  )
    ways.push({ cost: faceUpDef.manaCost, via: 'manaCost' });
  return ways;
}

function addManaCosts(a: ParsedManaCost, b: ParsedManaCost): ParsedManaCost {
  const hybrid = [...(a.hybrid ?? []), ...(b.hybrid ?? [])];
  const phyrexian = [...(a.phyrexian ?? []), ...(b.phyrexian ?? [])];
  return {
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

export function modeAdditionalCosts(
  def: CardDefinition,
  selectedModes: number[] | undefined,
): AbilityCost[] {
  const modes = def.spellAbility?.modes;
  if (modes === undefined || selectedModes === undefined) return [];
  const costs = selectedModes.flatMap((mode) => modes.options[mode]?.additionalCost ?? []);
  const escalate = modes.additionalCostPerChoiceBeyondFirst ?? [];
  for (let i = 1; i < selectedModes.length; i++) costs.push(...escalate);
  return costs;
}
/**
 * The costs of the additional-cost choice a cast names (CR 601.2b): none for a card without
 * choices, and an error for a missing or out-of-range choice on a card that has them.
 */
export function additionalCostChoiceCosts(
  def: CardDefinition,
  choice: number | undefined,
): AbilityCost[] {
  const choices = def.spellAdditionalCostChoices;
  if (choices === undefined) {
    if (choice !== undefined) throw new Error('invalid additional-cost choice');
    return [];
  }
  if (choice === undefined || choices[choice] === undefined)
    throw new Error('missing additional-cost choice');
  return choices[choice]!.costs;
}

export function selectedModeTargetSlots(
  def: CardDefinition,
  selectedModes: number[] | undefined,
): number[] | undefined {
  const modes = def.spellAbility?.modes;
  if (modes === undefined || selectedModes === undefined) return undefined;
  const chosen = selectedModes.map((index) => modes.options[index]);
  // Hand-authored legacy modes without ownership metadata retain their historical all-targets behavior.
  if (chosen.some((option) => option?.targetSlots === undefined)) return undefined;
  return [...new Set(chosen.flatMap((option) => option?.targetSlots ?? []))].sort((a, b) => a - b);
}

export function maxChoicesFor(
  ctx: GameContext,
  def: CardDefinition,
  source: SelectorSource,
): number | undefined {
  const modes = def.spellAbility?.modes;
  if (modes === undefined || modes.maxChoicesIf === undefined) return modes?.maxChoices;
  return evaluateCondition(ctx, modes.maxChoicesIf.condition, source)
    ? modes.maxChoicesIf.maxChoices
    : modes.maxChoices;
}

export function modalSelections(
  def: CardDefinition,
  maxChoices = def.spellAbility?.modes?.maxChoices,
): (number[] | undefined)[] {
  const modes = def.spellAbility?.modes;
  if (modes === undefined) return [undefined];
  if (maxChoices === undefined) return [];
  const out: number[][] = [];
  if (modes.repeatable === true) {
    const visit = (next: number, chosen: number[]): void => {
      if (chosen.length >= modes.minChoices && chosen.length <= maxChoices) out.push([...chosen]);
      if (chosen.length === maxChoices) return;
      for (let i = next; i < modes.options.length; i++) {
        chosen.push(i);
        visit(i, chosen);
        chosen.pop();
      }
    };
    visit(0, []);
    return out;
  }
  const visit = (next: number, chosen: number[]): void => {
    if (chosen.length >= modes.minChoices && chosen.length <= maxChoices) out.push([...chosen]);
    if (chosen.length === maxChoices) return;
    for (let i = next; i < modes.options.length; i++) {
      chosen.push(i);
      visit(i + 1, chosen);
      chosen.pop();
    }
  };
  visit(0, []);
  return out;
}
const COMPANION_COST: ParsedManaCost = { ...emptyCost(), generic: 3 };
/** The foretell special action's cost (CR 702.143a). */
const FORETELL_COST: ParsedManaCost = { ...emptyCost(), generic: 2 };

/**
 * The foretell cost a hand card would be exiled with (CR 702.143a): its printed foretell cost,
 * or, for a nonland card without foretell, its mana cost reduced by a Dream Devourer that
 * `playerId` controls. Undefined when the card cannot be foretold.
 */
export function foretellCostOf(
  ctx: GameContext,
  playerId: PlayerId,
  def: CardDefinition,
): ParsedManaCost | undefined {
  if (def.foretellCost !== undefined) return def.foretellCost;
  if (def.types.includes('Land') || def.manaCost === null) return undefined;
  const grant = gatherRuleStatics(ctx).find(
    (entry) => entry.static.kind === 'grantForetell' && entry.controllerId === playerId,
  );
  if (grant === undefined || grant.static.kind !== 'grantForetell') return undefined;
  return subtractGeneric(def.manaCost, grant.static.reduction);
}
/** The face-down cast cost of a morph card (CR 702.37c). */
const FACE_DOWN_COST: ParsedManaCost = { ...emptyCost(), generic: 3 };

/**
 * The mana components of an activation cost, summed. Everything else (tap, sacrifice, counters)
 * is checked by `canPayNonManaCosts` — this is the half `planPayment` understands.
 */
export function manaPortionOf(costs: readonly AbilityCost[]): ParsedManaCost {
  const total = emptyCost();
  for (const cost of costs) {
    if (cost.kind !== 'mana') continue;
    total.generic += cost.cost.generic;
    total.colorless += cost.cost.colorless;
    for (const c of ['W', 'U', 'B', 'R', 'G'] as const) total.colored[c] += cost.cost.colored[c];
    if (cost.cost.x !== undefined) total.x = (total.x ?? 0) + cost.cost.x;
    if (cost.cost.xColor !== undefined) total.xColor = cost.cost.xColor;
    if (cost.cost.snow !== undefined) total.snow = (total.snow ?? 0) + cost.cost.snow;
    if (cost.cost.hybrid !== undefined) {
      total.hybrid = [...(total.hybrid ?? []), ...cost.cost.hybrid];
    }
    if (cost.cost.phyrexian !== undefined) {
      total.phyrexian = [...(total.phyrexian ?? []), ...cost.cost.phyrexian];
    }
  }
  return total;
}

/**
 * Check the non-mana components of a spell's additional casting costs. The spell is still in its
 * source zone while options are generated, so a hand-cast spell cannot discard itself.
 */
export function canPaySpellAdditionalCosts(
  ctx: GameContext,
  player: EnginePlayerState,
  costs: readonly AbilityCost[],
  sourceCardId: string,
  _sourceInHand: boolean,
  announcedX = 0,
): boolean {
  return (
    planSpellPayment(ctx, player, {
      mana: emptyCost(),
      costs,
      sourceCardId,
      sourceOracleId: '',
      sourceIsCommander: false,
      x: announcedX,
    }) !== null
  );
}
/**
 * The engine's deterministic auto-pay plan, exposed as presentation data only. The browser may
 * highlight these sources before confirmation but cannot alter payment or invent a plan.
 */
function paymentPreview(
  ctx: GameContext,
  player: EnginePlayerState,
  cost: ParsedManaCost,
  sources: readonly ManaSource[],
  allows: ReturnType<typeof allowanceFor>,
  preparedPlan?: PaymentPlan,
): Record<string, unknown> {
  const plan =
    preparedPlan ?? planPayment(cost, player.manaEntries, sources, allows, lifeBudget(ctx, player));
  if (plan === null || plan.tapCardIds.length === 0) return {};
  const permanents = plan.tapCardIds
    .map((cardId) => ctx.state.battlefield.find((permanent) => permanent.cardId === cardId))
    .filter((permanent): permanent is EnginePermanent => permanent !== undefined);
  return {
    paymentSourceIds: permanents.map((permanent) => permanent.id),
    paymentSourceNames: permanents.map((permanent) => permanent.name),
  };
}

/**
 * Total generic-mana reduction active on a cast of `castOracleId`/`castCardId` by `casterId`
 * (Temur Battlecrier, Eminence). Lives here rather than `state/queries.ts`: it needs
 * `evaluateValueIn` (a dynamic amount reads *current* board state), and `effects/values.ts`
 * already imports `state/queries.ts`, so the reverse import would cycle.
 *
 * Both `computePriorityOptions` (the displayed/affordability cost) and `applyPriorityAction`
 * (the charged cost) must call this identically, or the engine could offer a cast it then
 * charges a different price for — the same option-menu contract `allowanceFor` protects.
 */
export interface CostReductionResult {
  generic: number;
  colored?: ParsedManaCost;
}

export function costReductionFor(
  ctx: GameContext,
  casterId: PlayerId,
  castOracleId: OracleId,
  castCardId: string,
  spellDefinition?: CardDefinition,
  /** The zone the spell is cast from, for "spells you cast from your graveyard" (CR 601.2a). */
  fromZone?: string,
  /** The announced X, part of the spell's mana value ("spells with mana value 5 or greater"). */
  x = 0,
): CostReductionResult {
  const def = spellDefinition ?? getDefByOracleId(ctx, castOracleId, castOracleId);
  const candidate: SelectorCandidate = {
    cardId: castCardId,
    controllerId: casterId,
    types: offBattlefieldTypes(ctx, def.types, casterId),
    supertypes: def.supertypes,
    subtypes: offBattlefieldSubtypes(ctx, def, casterId),
    colors: def.colors,
    power: def.power ?? 0,
    keywords: def.keywords,
    manaValue: spellManaValue(def, x),
    isToken: false,
    enteredThisTurn: false,
  };
  const source: SelectorSource = { cardId: castCardId, controllerId: casterId };

  let generic = 0;
  let colored: ParsedManaCost | undefined;

  const ownReductions = def.ruleStatics
    .filter(
      (rule): rule is Extract<(typeof def.ruleStatics)[number], { kind: 'costReduction' }> =>
        rule.kind === 'costReduction' && rule.selfOnly === true,
    )
    .map((rule) => ({
      static: rule,
      sourceCardId: castCardId,
      sourceOracleId: castOracleId,
      controllerId: casterId,
    }));

  for (const entry of [...gatherRuleStatics(ctx), ...ownReductions]) {
    if (entry.static.kind !== 'costReduction') continue;
    if ((entry.static.appliesTo ?? 'cast') !== 'cast') continue;
    // Target-dependent reductions are priced once targets are known: `targetedCostReductionFor`.
    if (entry.static.targetFilter !== undefined) continue;
    if (entry.controllerId !== casterId && entry.static.allPlayers !== true) continue;
    if (entry.static.yourTurnOnly === true && ctx.state.currentTurnPlayer !== casterId) continue;
    if (entry.static.notYourTurnOnly === true && ctx.state.currentTurnPlayer === casterId) continue;
    if (entry.static.fromGraveyard === true && fromZone !== 'graveyard') continue;
    if (entry.static.fromExile === true && fromZone !== 'exile') continue;
    if (
      entry.static.nthSpellOfTurn !== undefined &&
      (ctx.state.players.find((p) => p.id === casterId)?.spellsCastThisTurn ?? 0) !==
        entry.static.nthSpellOfTurn - 1
    )
      continue;
    if (
      (entry.static.firstMatchingSpellOfTurn === true || entry.static.nextMatchingSpell === true) &&
      castMatchingSpellThisTurn(
        ctx,
        casterId,
        entry.static.filter,
        { cardId: entry.sourceCardId, controllerId: entry.controllerId },
        entry.static.afterSpells,
      )
    )
      continue;
    if (entry.static.excludesSelf === true && entry.sourceCardId === castCardId) continue;
    // "This spell costs {3} less to cast if you control a creature with power 4 or greater"
    // (Bolt Bend): checked as the total cost is determined (CR 601.2f).
    if (
      entry.static.condition !== undefined &&
      !evaluateCondition(ctx, entry.static.condition, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      })
    )
      continue;
    if (entry.static.filter !== undefined) {
      // "Spells you cast of the CHOSEN type cost {1} less" (Cloud Key): the filter reads
      // the reduction's own SOURCE's chosen option, not the spell being cast — so `source`
      // (which stands in for the spell here) needs that source's choice threaded in per entry.
      const ruleSourcePerm = ctx.state.battlefield.find((p) => p.cardId === entry.sourceCardId);
      const entrySource: SelectorSource =
        ruleSourcePerm?.chosenOption !== undefined
          ? { ...source, chosenOption: ruleSourcePerm.chosenOption }
          : source;
      if (!selectMatches(candidate, entry.static.filter, entrySource)) continue;
    }
    const each = Math.max(
      0,
      evaluateValueIn(ctx, entry.static.amount, {
        controllerId: entry.controllerId,
        sourceCardId: entry.sourceCardId,
      }),
    );
    const times =
      entry.static.perSameNameInGraveyard === true
        ? sameNameInGraveyard(ctx, entry.controllerId, def.name, castCardId)
        : 1;
    generic += Math.min(each * times, entry.static.maximum ?? Infinity);
    if (entry.static.coloredAmount !== undefined) {
      if (colored === undefined) {
        colored = {
          ...entry.static.coloredAmount,
          colored: { ...entry.static.coloredAmount.colored },
        };
      } else {
        for (const c of ALL_COLORS) {
          colored.colored[c] =
            (colored.colored[c] ?? 0) + (entry.static.coloredAmount.colored[c] ?? 0);
        }
      }
    }
  }
  const onStack = ctx.state.stack.flatMap(({ card }) => (card === null ? [] : [card]));
  // "That copy costs {2} less to cast" (God-Eternal Kefnet).
  generic += onStack.find((card) => card.cardId === castCardId)?.castForLess ?? 0;
  // "It has affinity for artifacts" (Chiss-Goria): an exiled card cast by that permission.
  const affinity = [...ctx.state.exile, ...onStack].find(
    (card) => card.cardId === castCardId,
  )?.castWithAffinity;
  if (affinity !== undefined && fromZone === 'exile')
    generic += ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === casterId &&
        computeCharacteristics(ctx, perm).types.includes(affinity),
    ).length;
  return { generic, ...(colored !== undefined ? { colored } : {}) };
}

/** Cards named `name` in `playerId`'s graveyard, other than the one being cast from there. */
function sameNameInGraveyard(
  ctx: GameContext,
  playerId: PlayerId,
  name: string,
  castCardId: string,
): number {
  const graveyard = ctx.state.players.find((player) => player.id === playerId)?.graveyard ?? [];
  return graveyard.filter((card) => card.cardId !== castCardId && card.name === name).length;
}

/** The highest "mana value N or greater" a selector asks for, 0 with none. */
function manaValueFloorIn(selector: Selector): number {
  if (selector.kind === 'manaValueAtLeast') return selector.n;
  if (selector.kind === 'allOf' || selector.kind === 'anyOf')
    return Math.max(0, ...selector.of.map(manaValueFloorIn));
  return 0;
}

/**
 * The first X from which a larger X never costs less. A discount for spells with a high mana value
 * (Thryx, the Sudden Storm) can make X = 4 cheaper than X = 3, so X values can't be ruled out by a
 * smaller one that is unpayable until every such discount has started to apply.
 */
function xWhereDiscountsSettle(ctx: GameContext, def: CardDefinition): number {
  if (def.manaCost?.x === undefined) return 0;
  const floor = Math.max(
    0,
    ...gatherRuleStatics(ctx).map(({ static: rule }) =>
      rule.kind === 'costReduction' && rule.filter !== undefined
        ? manaValueFloorIn(rule.filter)
        : 0,
    ),
  );
  let x = 0;
  while (spellManaValue(def, x) < floor) x++;
  return x;
}

/** An active "spells you cast that target a <filter> cost {N} less" reduction (Killian). */
export interface TargetedCostReduction {
  /**
   * The generic mana it takes off, plus one half for a reduction that takes colored mana off too
   * (Brush Off's own {1}{U}). A cast's discount is a sum of these, so it alone still says which
   * reductions it is made of: only the spell itself can have a colored one.
   */
  generic: number;
  colored?: ParsedManaCost;
  targetFilter: Selector;
  /** The filter matches a spell on the stack, not a permanent (Mystical Dispute). */
  targetsSpell?: true;
  source: SelectorSource;
}

/**
 * The target-dependent cast reductions active for `casterId` (Killian, Ink Duelist). Each one
 * applies when at least one chosen target matches its filter (CR 601.2f prices the spell after
 * targets are chosen in 601.2c).
 */
export function targetedCostReductionFor(
  ctx: GameContext,
  casterId: PlayerId,
  /**
   * The spell being cast, for its OWN "costs {2} less to cast if it targets a blue spell"
   * (Mystical Dispute): `gatherRuleStatics` sees only permanents, never the card being cast.
   */
  spell?: { def: CardDefinition; cardId: string },
): TargetedCostReduction[] {
  const result: TargetedCostReduction[] = [];
  const own = (spell?.def.ruleStatics ?? [])
    .filter(
      (rule): rule is Extract<RuleStatic, { kind: 'costReduction' }> =>
        rule.kind === 'costReduction' && rule.selfOnly === true,
    )
    .map((rule) => ({
      static: rule as RuleStatic,
      sourceCardId: spell?.cardId ?? '',
      sourceOracleId: spell?.def.oracleId ?? '',
      controllerId: casterId,
    }));
  for (const entry of [...gatherRuleStatics(ctx), ...own]) {
    if (entry.static.kind !== 'costReduction') continue;
    if (entry.static.targetFilter === undefined) continue;
    if ((entry.static.appliesTo ?? 'cast') !== 'cast') continue;
    if (entry.controllerId !== casterId) continue;
    if (entry.static.yourTurnOnly === true && ctx.state.currentTurnPlayer !== casterId) continue;
    if (entry.static.notYourTurnOnly === true && ctx.state.currentTurnPlayer === casterId) continue;
    // Target-dependent reductions are never graveyard-only; one that were would need the zone.
    if (entry.static.fromGraveyard === true) continue;
    if (
      entry.static.nthSpellOfTurn !== undefined &&
      (ctx.state.players.find((p) => p.id === casterId)?.spellsCastThisTurn ?? 0) !==
        entry.static.nthSpellOfTurn - 1
    )
      continue;
    if (
      (entry.static.firstMatchingSpellOfTurn === true || entry.static.nextMatchingSpell === true) &&
      castMatchingSpellThisTurn(
        ctx,
        casterId,
        entry.static.filter,
        { cardId: entry.sourceCardId, controllerId: entry.controllerId },
        entry.static.afterSpells,
      )
    )
      continue;
    const source: SelectorSource = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
    result.push({
      generic:
        Math.max(
          0,
          evaluateValueIn(ctx, entry.static.amount, {
            controllerId: entry.controllerId,
            sourceCardId: entry.sourceCardId,
          }),
        ) + (entry.static.coloredAmount === undefined ? 0 : 0.5),
      ...(entry.static.coloredAmount === undefined ? {} : { colored: entry.static.coloredAmount }),
      targetFilter: entry.static.targetFilter,
      ...(entry.static.targetsSpell === true ? { targetsSpell: true as const } : {}),
      source,
    });
  }
  return result;
}

/**
 * Does the chosen target `id` match a targeted reduction's filter? A permanent filter ("target a
 * creature", Killian) matches only permanents on their current characteristics; a spell filter
 * ("if it targets a blue spell", Mystical Dispute) matches only spells on the stack. Players
 * never match.
 */
export function targetMatchesReduction(
  ctx: GameContext,
  id: ObjectId,
  reduction: TargetedCostReduction,
): boolean {
  if (reduction.targetsSpell !== true) {
    const perm = ctx.state.battlefield.find((candidate) => candidate.id === id);
    return (
      perm !== undefined && matchesSelector(ctx, perm, reduction.targetFilter, reduction.source)
    );
  }
  const entry = ctx.state.stack.find((candidate) => candidate.id === id);
  return (
    entry !== undefined &&
    entry.kind === 'spell' &&
    spellMatchesSelector(ctx, entry, reduction.targetFilter, reduction.source.controllerId)
  );
}

/**
 * The distinct non-zero discounts a cast's targets could earn from `reductions`: every sum of a
 * subset of them. Only a few target-dependent reductions are ever active at once.
 */
function achievableDiscounts(reductions: readonly TargetedCostReduction[]): number[] {
  let sums = new Set<number>([0]);
  for (const reduction of reductions)
    sums = new Set([...sums, ...[...sums].map((sum) => sum + reduction.generic)]);
  sums.delete(0);
  return [...sums].sort((a, b) => b - a);
}

/** Takes a discount, as `targetedReductionAmount` sums it, off a cost. */
export function subtractTargetedDiscount(
  cost: ParsedManaCost,
  reductions: readonly TargetedCostReduction[],
  discount: number,
): ParsedManaCost {
  const less = subtractGeneric(cost, Math.floor(discount));
  const colored = reductions.find((reduction) => reduction.colored !== undefined)?.colored;
  return discount % 1 === 0 || colored === undefined ? less : subtractColored(less, colored);
}

/** The mana the chosen targets take off a spell's cost (Killian). */
export function targetedReductionAmount(
  ctx: GameContext,
  reductions: readonly TargetedCostReduction[],
  targetIds: readonly ObjectId[],
): number {
  return reductions
    .filter((reduction) => targetIds.some((id) => targetMatchesReduction(ctx, id, reduction)))
    .reduce((sum, reduction) => sum + reduction.generic, 0);
}

const CYCLING_ABILITY_RE = /^(?:[a-z]+ )?[a-z]*cycling (?:\{[^}]+\})+/i;

/** A cycling or typecycling ability, by its reminder line ("Cycling {2}", "Basic landcycling {1}"). */
export function isCyclingAbility(activated: ActivatedAbility): boolean {
  return CYCLING_ABILITY_RE.test(activated.ability.description ?? '');
}

/**
 * The mana an ability activated FROM HAND actually costs.
 *
 * `activationCostReductionFor` reads `gatherRuleStatics`, which only sees the battlefield and the
 * command zone — a card in hand contributes nothing to it. So a channel land's own
 * "This ability costs {1} less to activate for each legendary creature you control" would never
 * apply, and the ability would be offered at full price. This is the hand-side twin of
 * `costReductionFor`'s `ownReductions`: the card's OWN `selfOnly` activation reductions, read
 * straight off its definition.
 */
export function handActivationCost(
  ctx: GameContext,
  def: CardDefinition,
  activated: ActivatedAbility,
  playerId: PlayerId,
  cardId: string,
  /** The X announced for it (CR 602.2b, 601.2b): it is part of the total before a reduction. */
  x = 0,
): ParsedManaCost {
  // New Perspectives: {0} in place of the whole cycling cost. An announced X above 0 is paid for.
  if (x === 0 && isCyclingAbility(activated)) {
    const hand = ctx.state.players.find((player) => player.id === playerId)?.hand.length ?? 0;
    if (
      gatherRuleStatics(ctx).some(
        ({ static: rule, controllerId }) =>
          rule.kind === 'freeCycling' && controllerId === playerId && hand >= rule.minHand,
      )
    )
      return emptyCost();
  }
  const base = withX(manaPortionOf(activated.costs), x);
  let reduction =
    activated.costReduction === undefined
      ? 0
      : Math.max(
          0,
          evaluateValueIn(ctx, activated.costReduction, {
            controllerId: playerId,
            sourceCardId: cardId,
          }),
        );
  for (const rule of def.ruleStatics) {
    if (rule.kind !== 'costReduction') continue;
    if (rule.appliesTo !== 'activate' || rule.selfOnly !== true) continue;
    reduction += evaluateValueIn(ctx, rule.amount, {
      controllerId: playerId,
      sourceCardId: cardId,
    });
  }
  // "Cycling abilities you activate cost {2} less to activate" (Fluctuator).
  if (isCyclingAbility(activated)) {
    for (const entry of gatherRuleStatics(ctx)) {
      const rule = entry.static;
      if (rule.kind !== 'costReduction' || rule.cyclingOnly !== true) continue;
      if (entry.controllerId !== playerId) continue;
      reduction += evaluateValueIn(ctx, rule.amount, {
        controllerId: playerId,
        sourceCardId: entry.sourceCardId,
      });
    }
  }
  // CR 601.2f — a reduction can never take a cost below zero, which `subtractGeneric` enforces.
  return reduction > 0 ? subtractGeneric(base, reduction) : base;
}

/** A graveyard activation's costs other than mana and exiling the source card itself. */
export function graveyardOtherCosts(costs: readonly AbilityCost[]): AbilityCost[] {
  return costs.filter((cost) => cost.kind !== 'mana' && cost.kind !== 'exileSelfFromGraveyard');
}

/**
 * The mana an activated ability of a card in `controllerId`'s graveyard costs after
 * "activated abilities of cards in your graveyard cost {2} less" (Convergence of Dominion). A
 * reduction never takes a cost with mana below its floor ("can't reduce the mana ... to less
 * than one mana"), and never adds mana to a cost that had none. Both `computePriorityOptions` and
 * `applyPriorityAction` price graveyard activations through this.
 */
export function graveyardActivationCost(
  ctx: GameContext,
  card: EngineCardObject,
  activated: Pick<ActivatedAbility, 'costs' | 'costReduction'>,
): ParsedManaCost {
  const controllerId = card.ownerId;
  let reduced = manaPortionOf(activated.costs);
  // "This ability costs {4} less to activate if …" (Razorlash Transmogrant).
  if (activated.costReduction !== undefined)
    reduced = subtractGeneric(
      reduced,
      Math.max(
        0,
        evaluateValueIn(ctx, activated.costReduction, { controllerId, sourceCardId: card.cardId }),
      ),
    );
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'costReduction' || rule.graveyardAbilities !== true) continue;
    if (entry.controllerId !== controllerId) continue;
    const source = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
    if (rule.condition !== undefined && !evaluateCondition(ctx, rule.condition, source)) continue;
    const amount = Math.max(
      0,
      evaluateValueIn(ctx, rule.amount, {
        controllerId: entry.controllerId,
        sourceCardId: entry.sourceCardId,
      }),
    );
    const floor = rule.minimumMana ?? 0;
    const room = Math.max(0, totalPips(reduced) - floor);
    reduced = subtractGeneric(reduced, Math.min(amount, room));
  }
  return reduced;
}

/** Compatibility API; domain generation and rechecking now share targetIsLegal. */
export function computeTargetOptions(
  ctx: GameContext,
  spec: TargetKind | TargetSpec,
  casterId: PlayerId,
  source?: TargetingSource,
  eventPlayerId?: PlayerId,
  chosenTargets?: readonly ObjectId[],
  sourceCardId = '',
  targeting = true,
  sourceFacts?: ObjectFacts,
): ObjectId[] {
  return targetCandidates(ctx, spec, {
    controllerId: casterId,
    sourceCardId,
    targeting,
    ...(sourceFacts === undefined ? {} : { sourceFacts }),
    ...targetingSourceFields(source),
    ...(eventPlayerId === undefined ? {} : { eventPlayerId }),
    ...(chosenTargets === undefined ? {} : { chosenTargets }),
  });
}

/**
 * What "spells your opponents cast that target … cost {N} more" adds to a spell `casterId` casts
 * at `targets` (Kasmina, Jubilant Skybonder), CR 601.2f.
 */
export function targetingCostIncreaseFor(
  ctx: GameContext,
  casterId: PlayerId,
  targets: readonly ObjectId[],
): number {
  let total = 0;
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'targetingCostIncrease' || entry.controllerId === casterId) continue;
    const hit = taxedPermanents(ctx, entry).filter((perm) => targets.includes(perm.id)).length;
    total += rule.amount * (rule.perTarget === true ? hit : Math.min(hit, 1));
  }
  return total;
}

function taxedPermanents(
  ctx: GameContext,
  entry: ReturnType<typeof gatherRuleStatics>[number],
): EnginePermanent[] {
  const rule = entry.static;
  if (rule.kind !== 'targetingCostIncrease') return [];
  const source: SelectorSource = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
  return ctx.state.battlefield.filter((perm) => matchesSelector(ctx, perm, rule.taxed, source));
}

/** One price a spell may be cast for, by what its targets take off and add. */
interface CostVariant {
  slot: number | undefined;
  discount: number;
  increase: number;
  selectionCost: ParsedManaCost;
}

/** Every increase a spell's targets could earn from those statics, lowest first; always with 0. */
function achievableTargetingIncreases(ctx: GameContext, casterId: PlayerId): number[] {
  let sums = new Set<number>([0]);
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'targetingCostIncrease' || entry.controllerId === casterId) continue;
    const taxed = taxedPermanents(ctx, entry).length;
    const most = rule.perTarget === true ? taxed : Math.min(taxed, 1);
    sums = new Set(
      [...sums].flatMap((sum) =>
        Array.from({ length: most + 1 }, (_, times) => sum + times * rule.amount),
      ),
    );
  }
  return [...sums].sort((a, b) => a - b);
}

/** Life owed by an opposing spell for targeting permanents with a target-life-tax static. */
export function targetLifeTaxFor(
  ctx: GameContext,
  casterId: PlayerId,
  targets: readonly ObjectId[],
): number {
  const targetSet = new Set(targets);
  return gatherRuleStatics(ctx).reduce((total, entry) => {
    if (entry.static.kind !== 'targetLifeTax' || entry.controllerId === casterId) return total;
    const permanent = ctx.state.battlefield.find(
      (candidate) => candidate.cardId === entry.sourceCardId,
    );
    if (
      permanent === undefined ||
      (!targetSet.has(permanent.id) && !targetSet.has(permanent.cardId as ObjectId))
    ) {
      return total;
    }
    return total + entry.static.amount;
  }, 0);
}

/**
 * All legal actions for `player` at a priority window (brief §5.4). Pass is always legal
 * and always option 0 — auto-pass when it is the only option (brief §7.4).
 */
export function computePriorityOptions(
  ctx: GameContext,
  player: EnginePlayerState,
  /** A closed read scope of this same, unchanged state (`checkpointBoard`), to continue. */
  board?: object,
): EngineActionOption[] {
  // Building the menu only reads the state, so the layer digest is computed once for it.
  return withReadScope(ctx, () => priorityOptions(ctx, player), board);
}

const VERIFY_MANA_CAPACITY =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    'MTG_VERIFY_MANA_CAPACITY'
  ] === '1';

/**
 * Whether `player` could do more than pass with `extra` mana in their pool. A cast is previewed on
 * a copy of the state, so the mana goes into the real pool for the question and out again after it.
 */
function playsWithMana(
  ctx: GameContext,
  player: EnginePlayerState,
  extra: readonly ManaEntry[],
): boolean {
  const pool = player.manaEntries;
  player.manaEntries = [...pool, ...extra];
  player.manualMana = false;
  try {
    return !priorityOptions(ctx, player).every(isQuietPriorityOption);
  } finally {
    player.manaEntries = pool;
    player.manualMana = true;
  }
}

function priorityOptions(ctx: GameContext, player: EnginePlayerState): EngineActionOption[] {
  const s = ctx.state;
  const options: EngineActionOption[] = [
    { type: 'pass', description: 'Pass priority', payload: { kind: 'pass' } },
    {
      type: 'passAndYieldTurn',
      description: 'Pass and yield until end of turn',
      payload: { kind: 'passAndYieldTurn' },
    },
  ];

  if (s.stack.length > 0) {
    const top = s.stack[s.stack.length - 1];
    if (
      top !== undefined &&
      top.kind === 'triggeredAbility' &&
      !player.yieldedAbilities?.includes(top.sourceOracleId)
    ) {
      const sourceName = top.card?.name ?? top.description;
      options.push({
        type: 'yieldToAbility',
        description: `Yield to this ability (${sourceName})`,
        payload: { kind: 'yieldToAbility', sourceOracleId: top.sourceOracleId },
        data: { sourceOracleId: top.sourceOracleId },
      });
    }
  }

  const isActive = s.turnOrder[s.activePlayerIndex] === player.id;
  const sorcerySpeed =
    isActive &&
    s.stack.length === 0 &&
    (s.phase === 'precombatMain' || s.phase === 'postcombatMain');
  // Flash permissions (Vedalken Orrery, Borne Upon a Wind; CR 601.3b), gathered once: every
  // timing check below and `castSpell` read the same `hasInstantTiming`.
  const flashPermissions = sorcerySpeed ? null : flashPermissionsFor(ctx, player.id);

  const sources = manaSourcesFor(ctx, player.id);
  const baseCastSources = sources;
  const landPlayLimit = landPlayLimitFor(ctx, player.id);

  // "Your opponents can't cast spells during your turn" (Dragonlord Dromoka) — computed once;
  // it blocks every nonland cast source uniformly and never blocks playing a land (CR 305 —
  // a land is played, not cast).
  const spellCastingBlocked = castingSpellsBlockedFor(ctx, player.id);

  const considerCast = (
    obj: EngineCardObject,
    fromCommand: boolean,
    fromLibraryTop = false,
    fromExile = false,
    fromGraveyard = false,
    plotCast = false,
    airbendCast = false,
  ): void => {
    if (fromCommand && !mayCastCommanderFromCommand(player, obj)) return;
    const printedDef = getDefByOracleId(ctx, obj.oracleId, obj.name);
    const def = withGrantedCasts(ctx, obj, printedDef, player.id);
    let paymentCtx = ctx;
    let paymentPlayer = player;
    let paymentSources = sources;
    let paymentDefinition = def;
    const jointPayment = (
      mana: ParsedManaCost,
      costs: readonly AbilityCost[],
      x = 0,
      targetLifeTax = 0,
      energyAlternativeCost = 0,
    ) =>
      planSpellPayment(paymentCtx, paymentPlayer, {
        mana: spellCostAsSpent(
          paymentCtx,
          player.id,
          { def: paymentDefinition, cardId: obj.cardId },
          fromExile && mayPlayExiled(ctx, obj, player.id) && obj.spendAsAnyTypeWhileExiled === true
            ? anyTypeCost(mana)
            : fromExile &&
                mayPlayExiled(ctx, obj, player.id) &&
                obj.spendAsAnyColorUntilEot === true
              ? { ...mana, spendAsAnyColor: true }
              : mana,
        ),
        costs,
        sourceCardId: obj.cardId,
        sourceOracleId: obj.oracleId,
        sourceIsCommander: obj.isCommander,
        sourceZone: obj.zone,
        spellDefinition: paymentDefinition,
        sources: paymentSources,
        x,
        targetLifeTax,
        energyAlternativeCost,
      });
    const jointlyPayable = (...args: Parameters<typeof jointPayment>): boolean =>
      jointPayment(...args) !== null;
    requireModeled(
      def,
      fromLibraryTop
        ? 'on top of your library'
        : fromGraveyard
          ? 'in your graveyard'
          : fromCommand
            ? 'in the command zone'
            : fromExile
              ? 'in exile'
              : 'in hand',
    );

    if (def.types.includes('Land')) {
      if (fromExile && obj.castOnlyUntilEot === true) return;
      const permission =
        fromLibraryTop || fromGraveyard
          ? playFromZonePermission(ctx, player.id, obj, fromGraveyard ? 'graveyard' : 'libraryTop')
          : {};
      if (permission === null) return;
      // Lands are played, not cast -- one per turn plus active additional-land statics.
      // Airbend lets its owner cast the card, never play it as a land (CR 701.65a, 305.1).
      if (!airbendCast && sorcerySpeed && player.landsPlayedThisTurn < landPlayLimit) {
        const producesMana = previewLandManaSymbols(ctx, def, player.id);
        const baseData: Record<string, unknown> = {
          producesMana,
          sourceName: obj.name,
          sourceZone: fromLibraryTop
            ? 'library'
            : fromGraveyard
              ? 'graveyard'
              : fromExile
                ? 'exile'
                : 'hand',
        };
        if (def.entersTappedUnless !== undefined) {
          if (def.entersTappedUnless.kind === 'mayPayLife') {
            baseData['payLifeToUntap'] = def.entersTappedUnless.n;
          } else {
            baseData['entersTappedConditional'] = true;
          }
        } else {
          baseData['entersTapped'] = def.entersTapped;
        }
        for (const budgetType of permission.budgetTypes ?? [undefined]) {
          options.push({
            type: 'playLand',
            description:
              `Play ${obj.name}` +
              (budgetType === undefined
                ? ''
                : ` (using ${zoneBudgetLabel(budgetType)} permission)`),
            payload: {
              kind: 'playLand',
              objectId: obj.id,
              ...(fromLibraryTop ? { fromLibraryTop: true } : {}),
              ...(fromGraveyard ? { fromGraveyard: true } : {}),
              // "Exile the top three cards of your library. You may play them this turn"
              // (Jeska's Will) — a LAND among them is played, not cast, so it reaches this
              // branch. Without the flag `applyPriorityAction` looks for it in hand and throws.
              ...(fromExile ? { fromExile: true } : {}),
              ...(budgetType !== undefined ? { zoneBudgetType: budgetType } : {}),
            },
            data: {
              ...baseData,
              ...(budgetType !== undefined ? { zoneBudgetType: budgetType } : {}),
            },
          });
        }
      }
      if (!def.alternativeCasts?.some((alt) => alt.kind === 'adventure' || alt.kind === 'omen'))
        return;
    }

    const mdfcIndex =
      def.alternativeCasts?.findIndex((alt) => alt.kind === 'mdfc' && alt.landFace !== undefined) ??
      -1;
    const mdfc = mdfcIndex >= 0 ? def.alternativeCasts?.[mdfcIndex] : undefined;
    // From the top of the library, a permission to play lands applies to the land face (CR
    // 712.12): Bolas's Citadel or "play lands from the top of your library".
    const landFacePermission =
      mdfc?.landFace === undefined
        ? null
        : fromLibraryTop
          ? playFromZonePermission(
              ctx,
              player.id,
              obj,
              'libraryTop',
              mdfcLandFaceDefinition(def, mdfc),
            )
          : {};
    if (
      mdfc?.landFace !== undefined &&
      landFacePermission !== null &&
      !fromCommand &&
      !fromExile &&
      !fromGraveyard &&
      sorcerySpeed &&
      player.landsPlayedThisTurn < landPlayLimit
    ) {
      const face = mdfc.landFace;
      const data: Record<string, unknown> = {
        producesMana: previewManaAbilities(
          ctx,
          face.manaAbilities,
          player.id,
          `preview-${obj.oracleId}-mdfc`,
        ),
        sourceName: face.name,
        sourceZone: fromLibraryTop ? 'library' : 'hand',
        castVariant: 'mdfc',
      };
      if (face.entersTappedUnless?.kind === 'mayPayLife')
        data['payLifeToUntap'] = face.entersTappedUnless.n;
      else if (face.entersTappedUnless !== undefined) data['entersTappedConditional'] = true;
      else data['entersTapped'] = face.entersTapped;
      for (const budgetType of landFacePermission.budgetTypes ?? [undefined]) {
        options.push({
          type: 'playLand',
          description:
            `Play ${face.name}` +
            (budgetType === undefined ? '' : ` (using ${zoneBudgetLabel(budgetType)} permission)`),
          payload: {
            kind: 'playLand',
            objectId: obj.id,
            alternativeCast: 'mdfc',
            altIndex: mdfcIndex,
            ...(fromLibraryTop ? { fromLibraryTop: true } : {}),
            ...(budgetType !== undefined ? { zoneBudgetType: budgetType } : {}),
          },
          data: { ...data, ...(budgetType !== undefined ? { zoneBudgetType: budgetType } : {}) },
        });
      }
    }

    const normalOptionsStart = options.length;
    if (spellCastingBlocked) return;
    // Morph (CR 702.37c): cast this card from hand face down as a 2/2 creature spell for {3}.
    // The face-down spell has no abilities (CR 708.4), so it is cast at sorcery speed unless a
    // flash permission covers a vanilla colorless creature spell, and only the increases and
    // reductions that apply to such a spell apply to it.
    if (
      def.morphCost !== undefined &&
      // A face-down spell is a creature spell (CR 708.4): Steel Golem's ban covers it.
      !castingSpellsBlockedFor(
        ctx,
        player.id,
        getDefByOracleId(ctx, faceDownSpellOracleId(ctx), 'face-down spell'),
        obj,
      ) &&
      !fromCommand &&
      !fromLibraryTop &&
      !fromExile &&
      !fromGraveyard &&
      (sorcerySpeed ||
        (flashPermissions !== null &&
          hasInstantTiming(
            ctx,
            player.id,
            {
              def: getDefByOracleId(ctx, faceDownSpellOracleId(ctx), 'face-down spell'),
              cardId: obj.cardId,
            },
            flashPermissions,
          )))
    ) {
      const faceDownId = faceDownSpellOracleId(ctx);
      const faceDownReduction = costReductionFor(ctx, player.id, faceDownId, obj.cardId);
      const increase = spellCostIncreaseFor(ctx, player.id, 'hand', {
        def: getDefByOracleId(ctx, faceDownId, 'face-down spell'),
        cardId: obj.cardId,
      });
      const unreduced = addGeneric(FACE_DOWN_COST, increase);
      const cost = raisedToMinimum(
        ctx,
        subtractGeneric(
          faceDownReduction.colored === undefined
            ? unreduced
            : subtractColored(unreduced, faceDownReduction.colored),
          faceDownReduction.generic,
        ),
      );
      // Convoke or improvise granted to the vanilla face-down spell helps pay (Inspiring Statuary).
      const faceDownDef = getDefByOracleId(ctx, faceDownId, 'face-down spell');
      const faceDownSources = spellHasConvoke(ctx, player.id, faceDownDef)
        ? [
            ...manaSourcesFor(ctx, player.id),
            ...convokeSourcesFor(ctx, player.id, faceDownDef, obj.cardId),
          ]
        : baseCastSources;
      const faceDownAllows = allowanceFor(ctx, player.id, {
        kind: 'castSpell',
        oracleId: faceDownId,
        isCommander: false,
      });
      if (
        canPay(cost, player.manaEntries, faceDownSources, faceDownAllows, lifeBudget(ctx, player))
      ) {
        options.push({
          type: 'castSpell',
          description: `Cast ${obj.name} face down for ${describeManaCost(cost)}`,
          payload: {
            kind: 'castSpell',
            objectId: obj.id,
            fromCommand: false,
            alternativeCast: 'faceDown',
          },
          data: {
            instantSpeed: false,
            sourceName: obj.name,
            sourceZone: 'hand',
            manaCost: describeManaCost(cost),
            ...paymentPreview(ctx, player, cost, faceDownSources, faceDownAllows),
            castVariant: 'faceDown',
            // What other players may learn of this action (CR 708.5): `formatPlayerLog`.
            publicDescription: `Cast a face-down creature spell for ${describeManaCost(cost)}`,
          },
        });
      }
    }
    const instantSpeed = hasInstantTiming(
      ctx,
      player.id,
      { def, cardId: obj.cardId },
      flashPermissions,
    );
    // "Cast this spell only during an opponent's turn": a restriction on casting it at all, in
    // every way it can be cast (enforced again as it is cast, `casting/cast.ts`).
    if (
      def.castRestriction !== undefined &&
      !evaluateCondition(ctx, def.castRestriction, { cardId: obj.cardId, controllerId: player.id })
    )
      return;

    const tax = fromCommand ? 2 * (player.commanderCastCount[obj.cardId] ?? 0) : 0;
    const reboundCast = fromExile && obj.reboundCastBy === player.id;
    // A foretold card is cast on a later turn for the foretell cost it was exiled with
    // (CR 702.143a), never for its mana cost or another alternative cost.
    const foretold =
      fromExile && !airbendCast && obj.ownerId === player.id && obj.foretold !== undefined
        ? obj.foretold
        : null;
    // Plot and airbend are themselves the way the card is cast (CR 118.9a): each replaces the
    // mana cost of whichever face is chosen, and no other alternative cost applies.
    // "You may play that card without paying its mana cost" (Mind's Desire) is another.
    const exiledFree =
      fromExile && !airbendCast && obj.playableFree === true && mayPlayExiled(ctx, obj, player.id);
    const exilePermissionCost =
      plotCast || exiledFree
        ? emptyCost()
        : airbendCast
          ? obj.airbentFree === true
            ? emptyCost()
            : AIRBEND_COST
          : null;
    const ownGraveyardCast = fromGraveyard && castsItselfFromGraveyard(ctx, obj, def);
    const spellAdditionalCosts = [
      ...(def.spellAdditionalCosts ?? []),
      // The card's own graveyard permission carries its extra cost (Dragon Man).
      ...(ownGraveyardCast ? (def.castFromGraveyardCosts ?? []) : []),
    ];
    if (
      fromGraveyard &&
      !ownGraveyardCast &&
      !(def.alternativeCasts?.some((alt) => alt.from === 'graveyard') ?? false) &&
      !canPlayFromZone(ctx, player.id, obj, 'graveyard')
    )
      return;
    // An alternative cost's condition reads the game as the card is cast (CR 601.2a): a preview,
    // made only when a condition is asked. Every other read here is of the battlefield or the
    // definitions, which a preview shares with the game, and each `offerCast` makes its own.
    let conditionPreview: GameContext | undefined;
    const conditionCtx = (): GameContext =>
      (conditionPreview ??= castingPreviewContext(ctx, obj, player.id));
    // Every payment check runs inside `offerCast`, which first passes the timing check and then
    // sets the payment context and sources for the face being cast. Computing this preview's
    // sources here as well cost a full mana-source pass for every card at every priority stop,
    // including the sorcery-speed cards that the timing check then rules out.

    // One configuration/target/payment loop for each permitted mana-cost alternative.
    // Alternative costs replace only the printed mana cost, never modes or additional costs.
    // A spell with an "<A> or <B>" additional cost is offered once per choice (CR 601.2b).
    /** The highest X the way of casting being offered allows (Silver Scrutiny). */
    let maximumX: number | undefined;
    const offerCast = (
      baseCost: ParsedManaCost,
      spellAdditionalCosts: readonly AbilityCost[],
      castingDef: CardDefinition = def,
      variant: Partial<Extract<PriorityActionPayload, { kind: 'castSpell' }>> = {},
      variantLabel = '',
      energyCost = 0,
      familyInstantSpeed = instantSpeed,
      castName = obj.name,
    ): void => {
      // "By sacrificing a nonland permanent in addition to paying their other costs" (Into the
      // Pit): once for each permission, when every one of them asks for something more.
      const permissions =
        fromLibraryTop &&
        variant.alternativeCast !== 'libraryTopLife' &&
        variant.libraryTopPermission === undefined
          ? libraryTopCastCosts(ctx, player.id, castingDef)
          : [];
      if (permissions.length > 0) {
        for (const { sourceCardId, costs } of permissions) {
          const giver = ctx.state.battlefield.find((perm) => perm.cardId === sourceCardId);
          offerCast(
            baseCost,
            [...spellAdditionalCosts, ...costs],
            castingDef,
            { ...variant, libraryTopPermission: sourceCardId },
            `${variantLabel} (${giver?.name ?? 'permission'})`,
            energyCost,
            familyInstantSpeed,
            castName,
          );
        }
        return;
      }
      const choices = castingDef.spellAdditionalCostChoices;
      if (choices === undefined) {
        offerCastWith(
          baseCost,
          spellAdditionalCosts,
          castingDef,
          variant,
          variantLabel,
          energyCost,
          familyInstantSpeed,
          castName,
        );
        return;
      }
      choices.forEach((choice, index) =>
        offerCastWith(
          baseCost,
          [...spellAdditionalCosts, ...choice.costs],
          castingDef,
          { ...variant, additionalCostChoice: index },
          `${variantLabel} — ${choice.description}`,
          energyCost,
          familyInstantSpeed,
          castName,
        ),
      );
    };
    const offerCastWith = (
      baseCost: ParsedManaCost,
      spellAdditionalCosts: readonly AbilityCost[],
      castingDef: CardDefinition,
      variant: Partial<Extract<PriorityActionPayload, { kind: 'castSpell' }>>,
      variantLabel: string,
      energyCost: number,
      familyInstantSpeed: boolean,
      castName: string,
    ): void => {
      if ((plotCast || !familyInstantSpeed) && !sorcerySpeed) return;
      if (
        exilePermissionCost !== null &&
        variant.alternativeCast !== undefined &&
        !['adventure', 'omen', 'mdfc', 'split'].includes(variant.alternativeCast)
      )
        return;
      if (exilePermissionCost !== null) baseCost = exilePermissionCost;
      if (fromExile && !plotCast && !exiledTypeAllows(ctx, obj, castingDef.types)) return;
      const lifeInstead = exiledFree ? exiledLifeCost(obj, castingDef.manaCost) : [];
      if (lifeInstead.length > 0) {
        spellAdditionalCosts = [...spellAdditionalCosts, ...lifeInstead];
        variantLabel += ` by paying ${lifeInstead[0]!.amount} life`;
      }
      if (castingSpellsBlockedFor(ctx, player.id, castingDef, obj)) return;
      const castCtx = castingPreviewContext(ctx, obj, player.id, castingDef);
      // Pricing the spell, bounding its payment, gathering its sources and building its options
      // only read the preview, so one read scope shares one layer digest of it across all of them.
      withReadScope(castCtx, () => {
        paymentCtx = castCtx;
        paymentPlayer = castCtx.state.players.find((p) => p.id === player.id)!;
        paymentDefinition = castingDef;
        // The announced X counts in the spell's mana value, which a reduction may read.
        const reductions = new Map<number, CostReductionResult>();
        const reductionAt = (x: number): CostReductionResult => {
          let found = reductions.get(x);
          if (found === undefined) {
            found = costReductionFor(
              castCtx,
              player.id,
              obj.oracleId,
              obj.cardId,
              castingDef,
              obj.zone,
              x,
            );
            reductions.set(x, found);
          }
          return found;
        };

        const additionalManaCost = manaPortionOf(spellAdditionalCosts);
        const unreduced = addGeneric(
          baseCost,
          tax +
            exiledCastTax(obj, player.id) +
            spellCostIncreaseFor(castCtx, player.id, obj.zone, {
              def: castingDef,
              cardId: obj.cardId,
            }),
        );
        // CR 601.2f: reductions apply to the TOTAL cost — the mana cost with {X} given a value, plus
        // every additional cost (kicker, mode costs) — so a reduction can pay for X's share or a
        // kicker's, not just for whatever generic mana the printed cost happens to have.
        const wayToCast =
          variant.alternativeCast === 'nonMana'
            ? def.alternativeCasts?.[variant.altIndex ?? 0]
            : undefined;
        const spareDiscount =
          wayToCast?.kind === 'nonMana'
            ? spareAlternativeDiscount(castCtx, player.id, obj.cardId, wayToCast)
            : 0;
        const reduce = (c: ParsedManaCost, x: number): ParsedManaCost => {
          const reduction = reductionAt(x);
          const colored =
            reduction.colored === undefined ? c : subtractColored(c, reduction.colored);
          return subtractGeneric(colored, reduction.generic + spareDiscount);
        };
        const costWithX = (x: number): ParsedManaCost => withX(unreduced, x);
        const settledX = xWhereDiscountsSettle(castCtx, castingDef);
        // "Spells you cast that target a creature cost {2} less" (Killian): the price depends on
        // the targets, so affordability pre-checks use the best case and each option is priced
        // exactly below, per target variant.
        const targeted =
          (castingDef.spellAbility?.targets.length ?? 0) > 0
            ? targetedCostReductionFor(castCtx, player.id, { def: castingDef, cardId: obj.cardId })
            : [];
        // "Spells your opponents cast that target a creature you control cost {2} more" (Kasmina):
        // likewise a price for each set of targets. The pre-checks use the lowest, no increase.
        const increases =
          (castingDef.spellAbility?.targets.length ?? 0) > 0
            ? achievableTargetingIncreases(castCtx, player.id)
            : [0];
        const bestTargeted = targeted.reduce((sum, entry) => sum + entry.generic, 0);
        const reduceBest = (c: ParsedManaCost, x: number): ParsedManaCost =>
          subtractTargetedDiscount(reduce(c, x), targeted, bestTargeted);

        // Most priority windows offer only "pass", and nearly all the work of building one went to
        // proving that each instant in hand cannot be paid for: gathering the preview's mana sources
        // and searching for a payment. Every option below pays at least this floor in mana (X = 0,
        // no mode or optional costs, the best target-dependent reduction, Phyrexian pips paid with
        // life; each of those only adds), so a spell whose floor exceeds the most mana the player
        // could make is ruled out here at the same verdict. Convoke adds creatures as sources and an
        // additional X is enumerated (and refused) differently, so those take the full path.
        // A discount that starts at a higher X breaks "each of those only adds", so it does too.
        // `MTG_VERIFY_MANA_CAPACITY=1` runs the full check anyway and throws if it offers the spell.
        // Inside the option's read scope, so the bound and the sources share its layer digest.
        let ruledOutAt: number | null = null;
        const castSources = ((): ManaSource[] | null => {
          if (
            settledX === 0 &&
            !spellHasConvoke(castCtx, player.id, castingDef) &&
            castingDef.announcesX !== true
          ) {
            const floor = reduceBest(addManaCosts(costWithX(0), additionalManaCost), 0);
            const capacity = fixedManaCapacity(castCtx, paymentPlayer);
            if (
              capacity !== null &&
              totalPips(floor) - pipsPayableWithLife(floor, lifeBudget(castCtx, paymentPlayer)) >
                capacity
            ) {
              if (!VERIFY_MANA_CAPACITY) return null;
              ruledOutAt = options.length;
            }
          }
          return spellHasConvoke(castCtx, player.id, castingDef)
            ? [
                ...manaSourcesFor(castCtx, player.id),
                ...convokeSourcesFor(castCtx, player.id, castingDef, obj.cardId),
              ]
            : manaSourcesFor(castCtx, player.id);
        })();
        if (castSources === null) return;
        paymentSources = castSources;

        // {X} is announced as part of casting (CR 601.2b), so each affordable value of X is its own
        // option. Enumerated rather than asked as a follow-up decision because the option menu is
        // the contract: an action offered here must be applicable with no further legality check.
        // Restricted mana ("spend only to cast a Dragon spell") may or may not pay for THIS card,
        // so affordability is asked with the purpose attached — see `mana/cost.ts::ManaAllowance`.
        const allows = allowanceFor(castCtx, player.id, {
          kind: 'castSpell',
          oracleId: obj.oracleId,
          isCommander: obj.isCommander,
          zone: obj.zone,
          spellDefinition: castingDef,
        });

        const xSymbols = baseCost.x ?? 0;
        const announcesAdditionalX = castingDef.announcesX === true;
        const xChoices: number[] = [];
        if (xSymbols === 0 && !announcesAdditionalX) xChoices.push(0);
        else if (announcesAdditionalX) {
          const maximumChoices = 1024;
          if (!supportsAdditionalXAnnouncement(castingDef))
            throw new UnmodeledCardError(
              castName,
              ['additional X requires a direct pay-X-life cost'],
              'enumerating additional X',
            );
          // CR 601.2g-h: mana abilities can gain life before the announced life payment.
          // The joint witness, rather than the starting life total, bounds payable X.
          for (let x = 0; ; x++) {
            if (
              !jointlyPayable(
                reduce(addManaCosts(costWithX(x), additionalManaCost), x),
                spellAdditionalCosts,
                x,
                0,
                energyCost,
              )
            )
              break;
            if (xChoices.length >= maximumChoices)
              throw new UnmodeledCardError(
                castName,
                ['additional life X choice budget exceeded'],
                'enumerating additional X',
              );
            xChoices.push(x);
          }
        } else {
          for (let x = castingDef.minX ?? 0; maximumX === undefined || x <= maximumX; x++) {
            if (
              !jointlyPayable(
                reduceBest(addManaCosts(costWithX(x), additionalManaCost), x),
                spellAdditionalCosts,
                x,
                0,
                energyCost,
              )
            ) {
              if (x >= settledX) break;
              continue;
            }
            xChoices.push(x);
          }
          if (xChoices.length === 0) return;
        }

        // A modal spell (CR 700.2) is announced with its mode chosen at cast time, before targets —
        // so each mode is its own cast option, the same "the option menu is the contract" treatment
        // {X} gets above. A non-modal spell has exactly one "mode" (undefined), so this loop is a
        // single iteration when `modes` is absent.
        const selections = modalSelections(
          castingDef,
          maxChoicesFor(castCtx, castingDef, { cardId: obj.cardId, controllerId: player.id }),
        );

        for (const x of xChoices) {
          const cost = costWithX(x);
          if (!jointlyPayable(reduceBest(cost, x), [], x, 0, energyCost)) continue;

          for (const selectedModes of selections) {
            const modeCosts = modeAdditionalCosts(castingDef, selectedModes);
            const optional = castingDef.optionalAdditionalCost;
            const optionalCounts: number[] = [0];
            if (optional !== undefined) {
              const max = optional.repeatable === true ? 100 : 1;
              for (let count = 1; count <= max; count++) {
                let prospective = addManaCosts(
                  cost,
                  manaPortionOf([...spellAdditionalCosts, ...modeCosts]),
                );
                for (let i = 0; i < count; i++)
                  prospective = addManaCosts(prospective, withX(optional.cost, x));
                if (
                  !jointlyPayable(
                    reduceBest(prospective, x),
                    [
                      ...spellAdditionalCosts,
                      ...modeCosts,
                      ...Array.from({ length: count }, () => optional.costs ?? []).flat(),
                    ],
                    x,
                    0,
                    energyCost,
                  )
                )
                  break;
                optionalCounts.push(count);
              }
            }
            const modeLabel =
              selectedModes === undefined
                ? undefined
                : selectedModes
                    .map(
                      (mode) =>
                        castingDef.spellAbility?.modes?.options[mode]?.description ??
                        `mode ${mode + 1}`,
                    )
                    .join('; ');
            // Casualty (CR 702.153a): each instance is an additional cost to pay or not.
            const casualties = casualtyCosts(castCtx, player.id, {
              def: castingDef,
              cardId: obj.cardId,
            });
            const announcements = optionalCounts.flatMap((optionalCostCount) =>
              [0, ...casualties.keys()].map((_, casualtyPaid) => ({
                optionalCostCount,
                casualtyPaid,
              })),
            );
            for (const { optionalCostCount, casualtyPaid } of announcements) {
              const optionalCosts: AbilityCost[] = [];
              if (optional !== undefined) {
                for (let i = 0; i < optionalCostCount; i++) {
                  optionalCosts.push(
                    { kind: 'mana', cost: withX(optional.cost, x) },
                    ...(optional.costs ?? []),
                  );
                }
              }
              const additionalCosts = [
                ...spellAdditionalCosts,
                ...modeCosts,
                ...optionalCosts,
                ...casualties.slice(0, casualtyPaid),
              ];
              const fullCostAt = (increase: number): ParsedManaCost =>
                reduce(addGeneric(addManaCosts(cost, manaPortionOf(additionalCosts)), increase), x);
              const taxesTargets = gatherRuleStatics(castCtx).some(
                (entry) =>
                  entry.static.kind === 'targetLifeTax' && entry.controllerId !== player.id,
              );
              const menusAt = (
                price: ParsedManaCost,
                discount: number,
                increase: number,
                requiredSlot?: number,
              ) =>
                legalTargetMenus(
                  castCtx,
                  bindSpellX(castingDef, x).spellAbility ?? {
                    kind: 'spell',
                    targets: [],
                    effects: [],
                  },
                  {
                    controllerId: player.id,
                    sourceCardId: obj.cardId,
                    ...targetingSourceFields(
                      targetingFromDefinition(castCtx, castingDef, player.id, 'spell'),
                    ),
                    x,
                  },
                  selectedModeTargetSlots(castingDef, selectedModes),
                  (ordinary, counted) => {
                    const all = [...ordinary, ...Object.values(counted).flat()];
                    if (targetedReductionAmount(castCtx, targeted, all) !== discount) return false;
                    if (
                      increases.length > 1 &&
                      targetingCostIncreaseFor(castCtx, player.id, all) !== increase
                    )
                      return false;
                    if (
                      requiredSlot !== undefined &&
                      requiredSlot >= 0 &&
                      ![ordinary[requiredSlot], ...(counted[requiredSlot] ?? [])].some(
                        (id) =>
                          id !== undefined &&
                          targeted.some((entry) => targetMatchesReduction(castCtx, id, entry)),
                      )
                    )
                      return false;
                    return (
                      !taxesTargets ||
                      jointlyPayable(
                        price,
                        additionalCosts,
                        x,
                        targetLifeTaxFor(castCtx, player.id, all),
                        energyCost,
                      )
                    );
                  },
                );
              // Lock the target-dependent price across ordinary AND counted target slots.
              const priced: (CostVariant & {
                payment: NonNullable<ReturnType<typeof jointPayment>>;
                payableTargets: TargetMenu[];
              })[] = [];
              const activeSlots = selectedModeTargetSlots(castingDef, selectedModes);
              // Every discount the targets could earn, not just all-or-nothing: an untapped
              // creature earns Killian's {2} but not Luminous Rebuke's own {3} (CR 601.2f).
              const discounts = achievableDiscounts(targeted);
              const variants: CostVariant[] = increases.flatMap((increase): CostVariant[] => {
                const fullCost = fullCostAt(increase);
                return targeted.length === 0
                  ? [{ slot: undefined, discount: 0, increase, selectionCost: fullCost }]
                  : [
                      { slot: -1, discount: 0, increase, selectionCost: fullCost },
                      ...(castingDef.spellAbility?.targets ?? []).flatMap((_spec, slot) =>
                        activeSlots !== undefined && !activeSlots.includes(slot)
                          ? []
                          : discounts.map((discount) => ({
                              slot,
                              discount,
                              increase,
                              selectionCost: subtractTargetedDiscount(fullCost, targeted, discount),
                            })),
                      ),
                    ];
              });
              for (const { slot, discount, increase, selectionCost } of variants) {
                const payment = jointPayment(selectionCost, additionalCosts, x, 0, energyCost);
                if (payment === null) continue;
                for (const menu of menusAt(selectionCost, discount, increase, slot)) {
                  priced.push({
                    slot,
                    discount,
                    increase,
                    selectionCost,
                    payment,
                    payableTargets: menu,
                  });
                }
              }
              for (const {
                slot: reductionSlot,
                discount,
                increase,
                selectionCost,
                payment,
                payableTargets,
              } of priced) {
                const optionalLabel =
                  optional !== undefined && optionalCostCount > 0
                    ? ` — ${optional.mechanic} ${optionalCostCount}`
                    : '';
                const option: EngineActionOption = {
                  type: 'castSpell',
                  description:
                    `Cast ${castName} (${describeManaCost(selectionCost)})${variantLabel}` +
                    (xSymbols > 0 || announcesAdditionalX ? ` with X=${x}` : '') +
                    (modeLabel !== undefined ? ` — ${modeLabel}` : '') +
                    optionalLabel +
                    (casualtyPaid > 0 ? ` — ${casualtyLabel(casualtyPaid)}` : '') +
                    (fromCommand
                      ? ` from the command zone${tax > 0 ? `, commander tax {${tax}}` : ''}`
                      : '') +
                    (fromLibraryTop ? ' from the top of your library' : '') +
                    (fromExile ? (foretold !== null ? ' (foretold)' : ' from exile') : '') +
                    (fromGraveyard ? ' from your graveyard' : '') +
                    (reboundCast ? ' without paying its mana cost' : '') +
                    (reductionSlot !== undefined && reductionSlot >= 0
                      ? ` — reduced for target slot ${reductionSlot + 1}`
                      : '') +
                    (increase > 0 ? ` — {${increase}} more for its targets` : ''),
                  payload: {
                    kind: 'castSpell',
                    objectId: obj.id,
                    fromCommand,
                    ...variant,
                    ...(plotCast ? { plotCast: true } : {}),
                    ...(airbendCast ? { airbendCast: true } : {}),
                    ...(fromLibraryTop ? { fromLibraryTop: true } : {}),
                    ...(fromGraveyard ? { fromGraveyard: true } : {}),
                    ...(fromExile
                      ? { fromExile: true, ...(reboundCast ? { reboundCast: true } : {}) }
                      : {}),
                    ...(xSymbols > 0 || announcesAdditionalX ? { x } : {}),
                    ...(selectedModes !== undefined
                      ? {
                          modes: selectedModes,
                          ...(selectedModes.length === 1 ? { mode: selectedModes[0] } : {}),
                        }
                      : {}),
                    ...(optionalCostCount > 0 ? { optionalCostCount } : {}),
                    ...(casualtyPaid > 0 ? { casualtyPaid } : {}),
                    ...(reductionSlot !== undefined ? { targetReductionSlot: reductionSlot } : {}),
                    ...(targeted.length > 0 ? { targetReductionAmount: discount } : {}),
                    ...(increases.length > 1 ? { targetingIncrease: increase } : {}),
                  },
                  data: {
                    instantSpeed: plotCast ? false : familyInstantSpeed,
                    ...(reductionSlot !== undefined && reductionSlot >= 0
                      ? { targetReductionSlot: reductionSlot }
                      : {}),
                    ...(increases.length > 1 ? { targetingIncrease: increase } : {}),
                    ...(variant.alternativeCast === undefined
                      ? {}
                      : {
                          // Dash is a non-mana alternative to the payload, and its own way to cast
                          // to the player.
                          castVariant:
                            variant.altIndex !== undefined &&
                            castingDef.alternativeCasts?.[variant.altIndex]?.dashed === true
                              ? 'dash'
                              : ((variant.altIndex === undefined
                                  ? undefined
                                  : castingDef.alternativeCasts?.[variant.altIndex]?.mechanic) ??
                                variant.alternativeCast),
                        }),
                    ...(energyCost > 0 ? { energyCost } : {}),
                    sourceName: obj.name,
                    sourceZone: fromCommand
                      ? 'command'
                      : fromLibraryTop
                        ? 'library'
                        : fromGraveyard
                          ? 'graveyard'
                          : fromExile
                            ? 'exile'
                            : 'hand',
                    manaCost:
                      variant.alternativeCast !== undefined && totalPips(selectionCost) === 0
                        ? 'free'
                        : describeManaCost(selectionCost),
                    ...paymentPreview(
                      castCtx,
                      paymentPlayer,
                      selectionCost,
                      castSources,
                      allows,
                      payment.manaPlan,
                    ),
                    ...(tax > 0 ? { commanderTax: tax } : {}),
                    ...(xSymbols > 0 || announcesAdditionalX ? { x } : {}),
                    ...(modeLabel !== undefined ? { modeLabel } : {}),
                    ...(variant.additionalCostChoice !== undefined || casualtyPaid > 0
                      ? {
                          additionalCostLabel: [
                            ...(variant.additionalCostChoice === undefined
                              ? []
                              : [
                                  castingDef.spellAdditionalCostChoices?.[
                                    variant.additionalCostChoice
                                  ]?.description,
                                ]),
                            ...(casualtyPaid > 0 ? [casualtyLabel(casualtyPaid)] : []),
                          ].join(', '),
                        }
                      : {}),
                    ...(optionalCostCount > 0
                      ? { optionalCostCount, optionalMechanic: optional?.mechanic }
                      : {}),
                    ...(additionalCosts.length > 0 ? { abilityCosts: additionalCosts } : {}),
                  },
                };
                if (payableTargets.length > 0) option.targets = payableTargets;
                options.push(option);
              }
            }
          }
        }
        if (ruledOutAt !== null && options.length > ruledOutAt)
          throw new Error(
            `engine bug: the mana capacity bound ruled out ${castName}, which the full check offers`,
          );
      });
    };
    // A split card is cast as one half or both, never as the combined card (CR 709.3).
    const splitCard = def.alternativeCasts?.some((alt) => alt.kind === 'split') === true;
    if ((def.manaCost !== null || exilePermissionCost !== null) && !splitCard)
      offerCast(
        reboundCast
          ? emptyCost()
          : (exilePermissionCost ?? (foretold !== null ? foretold.cost : def.manaCost!)),
        spellAdditionalCosts,
      );
    const energyAlternativeCost = ctx.state.battlefield
      .filter((perm) => perm.controllerId === player.id)
      .map((perm) => getDefByOracleId(ctx, perm.oracleId, perm.name).energyAlternativeCost)
      .find((amount): amount is number => amount !== undefined);
    if (
      def.types.some((type) =>
        ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Planeswalker'].includes(type),
      ) &&
      energyAlternativeCost !== undefined &&
      !fromExile &&
      !fromGraveyard
    ) {
      offerCast(
        emptyCost(),
        spellAdditionalCosts,
        def,
        { alternativeCast: 'energy' },
        ` by paying ${energyAlternativeCost} energy`,
        energyAlternativeCost,
      );
    }
    if (
      def.commanderFreeCast === true &&
      !fromCommand &&
      !fromGraveyard &&
      // Its payload is hand-only; a foretold card is cast only for its foretell cost.
      !fromExile &&
      !fromLibraryTop &&
      ctx.state.battlefield.some((perm) => perm.controllerId === player.id && perm.isCommander)
    ) {
      offerCast(
        emptyCost(),
        spellAdditionalCosts,
        def,
        { alternativeCast: 'commanderFree' },
        ' without paying its mana cost (you control a commander)',
      );
    }
    // "You may cast Dragon spells without paying their mana costs" (Dracogenesis), "you may pay
    // {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast" (Fist of Suns): an
    // alternative cost (CR 118.9) offered wherever the card's normal cast is, so a zone permission
    // below still decides whether it may be cast from there. It cannot combine with plot, airbend, rebound
    // or foretell, which are themselves the way the card is cast.
    const offerStaticAlternatives = (face: CardDefinition, altIndex?: number): void => {
      if (exilePermissionCost !== null || reboundCast || foretold !== null) return;
      const flash = hasInstantTiming(
        ctx,
        player.id,
        { def: face, cardId: obj.cardId },
        flashPermissions,
      );
      const permissions = alternativeCostPermissions(
        ctx,
        player.id,
        { def: face, cardId: obj.cardId },
        obj.zone,
      );
      for (const permission of permissions) {
        const free = totalPips(permission.cost) === 0 && permission.costs.length === 0;
        const [paid] = permission.costs;
        const by =
          paid?.kind === 'payLife'
            ? `, paying ${paid.amount} life`
            : paid === undefined
              ? ''
              : ', discarding a card that shares a color with it';
        offerCast(
          permission.cost,
          [
            ...(altIndex === undefined ? spellAdditionalCosts : (face.spellAdditionalCosts ?? [])),
            ...permission.costs,
          ],
          face,
          {
            alternativeCast: 'staticFree',
            altSource: permission.sourceCardId,
            ...(altIndex === undefined ? {} : { altIndex }),
          },
          `${altIndex === undefined ? '' : ` as ${face.name}`}${
            free ? ' without paying its mana cost' : ` rather than paying its mana cost${by}`
          }${permission.onceKey === undefined ? '' : ` (${permission.sourceName})`}`,
          0,
          flash || permission.asThoughFlash,
          altIndex === undefined ? obj.name : face.name,
        );
      }
    };
    // A split card is cast as a half, so only its halves are offered below.
    if (!splitCard) offerStaticAlternatives(def);
    // A card's own "you may cast this card from your graveyard" needs no outside permission and
    // spends no budget of one.
    if ((fromGraveyard && !ownGraveyardCast) || fromLibraryTop) {
      const permission = playFromZonePermission(
        ctx,
        player.id,
        obj,
        fromGraveyard ? 'graveyard' : 'libraryTop',
      );
      const separatelyCastableFromTop =
        fromLibraryTop &&
        castFromLibraryTopCandidates(ctx, player.id).some((card) => card.id === obj.id);
      /** Keep the options generated from `start` only under `permission`, one per budget type. */
      const applyZonePermission = (
        start: number,
        zonePermission: { budgetTypes?: string[] } | null,
        separatelyCastable: boolean,
        face?: CardDefinition,
      ): void => {
        // An X counts toward the spell's mana value (CR 202.3e), so each X has its own answer.
        const budgetsAt = (x: number): string[] =>
          (x === 0
            ? zonePermission
            : playFromZonePermission(
                ctx,
                player.id,
                obj,
                fromGraveyard ? 'graveyard' : 'libraryTop',
                face,
                x,
              )
          )?.budgetTypes ?? [];
        if (zonePermission === null && !separatelyCastable) {
          options.splice(start);
        } else if (zonePermission?.budgetTypes !== undefined) {
          const generated = options.splice(start);
          for (const budgetType of zonePermission.budgetTypes) {
            for (const option of generated) {
              const castPayload = option.payload as Extract<
                PriorityActionPayload,
                { kind: 'castSpell' }
              >;
              if (!budgetsAt(castPayload.x ?? 0).includes(budgetType)) continue;
              options.push({
                ...option,
                description: `${option.description} (using ${zoneBudgetLabel(budgetType)} permission)`,
                payload: { ...castPayload, zoneBudgetType: budgetType },
                data: { ...option.data, zoneBudgetType: budgetType },
              });
            }
          }
        }
      };
      applyZonePermission(normalOptionsStart, permission, separatelyCastableFromTop);
      // A permission to cast the card also allows its bestow cost (CR 118.9). Whether the
      // permission applies, and which permanent-type budget it spends, is judged on the bestowed
      // Aura enchantment spell, not the creature card (CR 601.3e, 702.103b).
      for (const [index, alt] of (def.alternativeCasts ?? []).entries()) {
        if (alt.kind === 'nonMana' && isProwlCost(alt)) {
          if (
            alt.condition !== undefined &&
            !evaluateCondition(conditionCtx(), alt.condition, {
              cardId: obj.cardId,
              controllerId: player.id,
            })
          )
            continue;
          const start = options.length;
          offerCast(
            alternativeManaCost(ctx, player.id, obj.cardId, alt),
            [...spellAdditionalCosts, ...(alt.costs ?? [])],
            def,
            { alternativeCast: alt.kind, altIndex: index },
            ' (prowl)',
          );
          applyZonePermission(start, permission, separatelyCastableFromTop);
          continue;
        }
        if (
          alt.kind !== 'bestow' &&
          alt.kind !== 'adventure' &&
          alt.kind !== 'omen' &&
          alt.kind !== 'split' &&
          !(alt.kind === 'mdfc' && alt.spellFace !== undefined)
        )
          continue;
        // Every spell face may be cast from a graveyard under an outside permission that covers
        // that face (CR 601.3e, 715.3b): an adventure under Kess, a Room door under Danitha. Fuse
        // remains hand-only (CR 702.102a).
        if (!fromLibraryTop && alt.kind === 'split' && alt.fused === true) continue;
        if (alt.from === 'hand' || alt.from === 'graveyard' || alt.from === 'exile') continue;
        const face = selectedSpellDefinition(def, alt);
        const start = options.length;
        offerCast(
          alt.manaCost,
          face.spellAdditionalCosts ?? [],
          face,
          { alternativeCast: alt.kind, altIndex: index },
          alt.kind === 'bestow'
            ? ' via Bestow'
            : alt.kind === 'split'
              ? ` as ${face.name}`
              : ` via ${alt.kind === 'mdfc' ? 'back face' : alt.kind}`,
          0,
          hasInstantTiming(ctx, player.id, { def: face, cardId: obj.cardId }, flashPermissions),
          face.name,
        );
        // A bestow cost is an alternative cost of its own (CR 118.9a).
        if (alt.kind !== 'bestow') offerStaticAlternatives(face, index);
        applyZonePermission(
          start,
          playFromZonePermission(
            ctx,
            player.id,
            obj,
            fromGraveyard ? 'graveyard' : 'libraryTop',
            face,
          ),
          fromLibraryTop &&
            castFromLibraryTopCandidates(ctx, player.id, face).some((card) => card.id === obj.id),
          face,
        );
      }
    }
    // "Pay life equal to its mana value rather than pay its mana cost" (Bolas's Citadel): an
    // alternative cost (CR 118.9), so {X} is 0 (CR 107.3b) and the life is the printed mana value.
    // A split card is cast as one half, never as the combined card (CR 709.3).
    // A card with no mana cost has mana value 0 and is cast for 0 life: an alternative cost
    // replaces an unpayable mana cost (CR 118.6a).
    if (
      fromLibraryTop &&
      !splitCard &&
      castFromLibraryTopCandidates(ctx, player.id, def, 'life').some((card) => card.id === obj.id)
    ) {
      const life = manaValueOf(def.manaCost);
      offerCast(
        emptyCost(),
        [
          ...spellAdditionalCosts,
          ...(life > 0 ? [{ kind: 'payLife' as const, amount: life }] : []),
        ],
        def,
        { alternativeCast: 'libraryTopLife' },
        ` by paying ${life} life`,
      );
    }
    // Each spell face it may be cast as, for that face's own mana value (CR 709.3b, 715.3c):
    // a split half, an adventure or omen, or a modal double-faced card's back face. Bestow is an
    // alternative cost of its own (CR 118.9a); fuse is cast only from a hand (CR 702.102a).
    if (fromLibraryTop) {
      for (const [index, alt] of (def.alternativeCasts ?? []).entries()) {
        if (
          alt.from !== undefined ||
          !(
            alt.kind === 'adventure' ||
            alt.kind === 'omen' ||
            (alt.kind === 'mdfc' && alt.spellFace !== undefined) ||
            (alt.kind === 'split' && alt.fused !== true)
          )
        )
          continue;
        const face = selectedSpellDefinition(def, alt);
        if (
          face.manaCost === null ||
          !castFromLibraryTopCandidates(ctx, player.id, face, 'life').some(
            (card) => card.id === obj.id,
          )
        )
          continue;
        const life = manaValueOf(face.manaCost);
        offerCast(
          emptyCost(),
          [
            ...(face.spellAdditionalCosts ?? []),
            ...(life > 0 ? [{ kind: 'payLife' as const, amount: life }] : []),
          ],
          face,
          { alternativeCast: 'libraryTopLife', altIndex: index },
          ` as ${face.name} by paying ${life} life`,
          0,
          hasInstantTiming(ctx, player.id, { def: face, cardId: obj.cardId }, flashPermissions),
          face.name,
        );
      }
    }

    // Adventure's own exile permission allows only the permanent face. A broad temporary
    // play permission also permits choosing a spell face or paying bestow (CR 118.9); other
    // alternate costs are not offered from exile.
    if (
      (!fromExile || mayPlayExiled(ctx, obj, player.id) || exilePermissionCost !== null) &&
      !fromLibraryTop
    ) {
      for (const [index, alt] of (def.alternativeCasts ?? []).entries()) {
        if (
          fromExile &&
          alt.kind !== 'adventure' &&
          alt.kind !== 'omen' &&
          alt.kind !== 'bestow' &&
          alt.kind !== 'mdfc' &&
          alt.kind !== 'split'
        )
          continue;
        if (fromExile && alt.from === 'hand' && !plotCast) continue;
        if (fromCommand && alt.from === 'hand') continue;
        if (
          fromGraveyard
            ? alt.from !== 'graveyard' && !(ownGraveyardCast && isProwlCost(alt))
            : alt.from === 'graveyard' || alt.from === 'exile'
        )
          continue;
        if (alt.mechanic === 'mayhem' && !discardedThisTurn(ctx, obj)) continue;
        if (
          alt.condition !== undefined &&
          !evaluateCondition(conditionCtx(), alt.condition, {
            cardId: obj.cardId,
            controllerId: player.id,
          })
        )
          continue;
        // Which face is cast is no alternative cost, so another one may pay for it (CR 709.3b,
        // 715.3a, 712.11b); fused halves are one spell (CR 702.102b).
        if (
          alt.kind === 'adventure' ||
          alt.kind === 'omen' ||
          alt.kind === 'split' ||
          (alt.kind === 'mdfc' && alt.spellFace !== undefined)
        )
          offerStaticAlternatives(selectedSpellDefinition(def, alt), index);
        switch (alt.kind) {
          case 'nonMana':
            // Casting it "as though it had flash" is worth offering only when it can't be cast now.
            if (alt.mechanic === 'flash' && (instantSpeed || sorcerySpeed)) break;
            maximumX = alt.maxX;
            offerCast(
              alternativeManaCost(ctx, player.id, obj.cardId, alt),
              [...spellAdditionalCosts, ...(alt.costs ?? [])],
              selectedSpellDefinition(def, alt),
              { alternativeCast: alt.kind, altIndex: index },
              alt.mechanic === 'harmonize' ||
                (alt.from === 'graveyard' && alt.entersWithCounter !== undefined)
                ? // Each way to forage is its own choice, so it's named (Osteomancer Adept).
                  ` (${alt.description})`
                : alt.dashed === true
                  ? ' (dash)'
                  : alt.evoked === true
                    ? ' (evoke)'
                    : alt.impended === true
                      ? ' (impending)'
                      : ` (${alt.mechanic ?? (alt.entersWithCounter === undefined ? 'alternate cost' : alt.description)})`,
              0,
              instantSpeed || alt.instantTiming === true,
            );
            maximumX = undefined;
            break;
          case 'overload':
            if (alt.ability === undefined)
              throw new Error('overload alternative has no executable ability');
            offerCast(
              alt.manaCost,
              spellAdditionalCosts,
              {
                ...def,
                spellAbility: alt.ability,
              },
              { alternativeCast: alt.kind, altIndex: index },
              alt.mechanic === 'awaken' ? ' with awaken' : ' via Overload',
            );
            break;
          case 'adventure':
          case 'omen': {
            const face = selectedSpellDefinition(def, alt);
            offerCast(
              alt.manaCost,
              face.spellAdditionalCosts ?? [],
              face,
              { alternativeCast: alt.kind, altIndex: index },
              ` via ${alt.kind === 'omen' ? 'Omen' : 'Adventure'}`,
              0,
              hasInstantTiming(ctx, player.id, { def: face, cardId: obj.cardId }, flashPermissions),
              face.name,
            );
            break;
          }
          case 'split': {
            const face = selectedSpellDefinition(def, alt);
            offerCast(
              alt.manaCost,
              face.spellAdditionalCosts ?? [],
              face,
              { alternativeCast: alt.kind, altIndex: index },
              alt.fused === true ? ' fused' : ` as ${face.name}`,
              0,
              hasInstantTiming(ctx, player.id, { def: face, cardId: obj.cardId }, flashPermissions),
              face.name,
            );
            break;
          }
          case 'bestow': {
            // The bestowed spell is an Aura, so a flash permission is asked about it (CR
            // 702.103b), as `castSpell` does.
            const bestowed = bestowedDefinition(def);
            offerCast(
              alt.manaCost,
              spellAdditionalCosts,
              bestowed,
              { alternativeCast: alt.kind, altIndex: index },
              ' via Bestow',
              0,
              hasInstantTiming(
                ctx,
                player.id,
                { def: bestowed, cardId: obj.cardId },
                flashPermissions,
              ),
            );
            break;
          }
          case 'mdfc':
            if (alt.spellFace !== undefined) {
              const face = selectedSpellDefinition(def, alt);
              offerCast(
                alt.manaCost,
                face.spellAdditionalCosts ?? [],
                face,
                { alternativeCast: alt.kind, altIndex: index },
                ' via back face',
                0,
                hasInstantTiming(
                  ctx,
                  player.id,
                  { def: face, cardId: obj.cardId },
                  flashPermissions,
                ),
                face.name,
              );
            }
            break;
          default:
            assertNever(alt.kind, 'alternative cast kind');
        }
      }
    }
  };

  for (const obj of player.hand) considerCast(obj, false);
  for (const obj of player.commandZone) considerCast(obj, true);
  const libraryTop = player.library[0];
  /** Whether a library-top permission lets `libraryTop` be cast as `spell` (CR 601.3e). */
  const topCastableAs = (top: EngineCardObject, spell?: CardDefinition): boolean =>
    castFromLibraryTopCandidates(ctx, player.id, spell).some((obj) => obj.id === top.id) ||
    castFromLibraryTopCandidates(ctx, player.id, spell, 'life').some((obj) => obj.id === top.id) ||
    playFromZonePermission(ctx, player.id, top, 'libraryTop', spell) !== null;
  if (libraryTop !== undefined) {
    const topDef = getDefByOracleId(ctx, libraryTop.oracleId, libraryTop.name);
    if (
      topCastableAs(libraryTop) ||
      // A permission only the bestowed Aura spell satisfies ("Aura spells") still allows bestow.
      (topDef.alternativeCasts ?? []).some(
        (alt) =>
          // An MDFC's land face, played under a permission to play lands (CR 712.12).
          (alt.kind === 'mdfc' &&
            alt.landFace !== undefined &&
            playFromZonePermission(
              ctx,
              player.id,
              libraryTop,
              'libraryTop',
              mdfcLandFaceDefinition(topDef, alt),
            ) !== null) ||
          ((alt.kind === 'bestow' ||
            alt.kind === 'adventure' ||
            alt.kind === 'omen' ||
            alt.kind === 'split' ||
            (alt.kind === 'mdfc' && alt.spellFace !== undefined)) &&
            topCastableAs(libraryTop, selectedSpellDefinition(topDef, alt))),
      )
    )
      considerCast(libraryTop, false, true);
  }
  for (const obj of player.graveyard) considerCast(obj, false, false, false, true);
  for (const obj of ctx.state.exile) {
    if (
      obj.ownerId === player.id &&
      obj.plottedTurn !== undefined &&
      obj.plottedTurn < ctx.state.turnNumber &&
      sorcerySpeed
    )
      considerCast(obj, false, false, true, false, true);
    if (obj.ownerId === player.id && obj.airbent === true)
      considerCast(obj, false, false, true, false, false, true);
    // One pass per card even when both permissions apply, or every option is offered twice.
    if (
      (obj.ownerId === player.id && obj.onAdventure === true) ||
      mayPlayExiled(ctx, obj, player.id) ||
      mayCastWarped(ctx, obj, player.id) ||
      castWithExiler(ctx, obj, player.id) !== undefined ||
      // A prepared permanent's prepare-spell copy (CR 722.3c).
      preparedCopyHolder(ctx, obj)?.controllerId === player.id ||
      (obj.ownerId === player.id &&
        castsItselfFromExile(obj, getDefByOracleId(ctx, obj.oracleId, obj.name))) ||
      // Foretold: castable after the turn it was foretold (CR 702.143a).
      (obj.ownerId === player.id &&
        obj.foretold !== undefined &&
        obj.foretold.turn < ctx.state.turnNumber)
    ) {
      considerCast(obj, false, false, true);
    }
  }

  // Best-effort "unlocks" hint (Tier 1 extension of ADR 0010 decision 2): for each `playLand`
  // option, list hand cards that are not currently castable but WOULD be if this land's mana
  // were added. Computed independently of `considerCast` above (X and modes are ignored — a
  // floor-cost check is still a useful hint) so a mistake here can never make an uncastable
  // spell legal; it only ever annotates a `playLand` option that already exists.
  if (!spellCastingBlocked) {
    const affordableHandCardIds = new Set(
      options
        .filter((o) => o.type === 'castSpell')
        .map((o) => (o.payload as { objectId: ObjectId }).objectId),
    );
    const candidates = player.hand.filter((obj) => {
      if (affordableHandCardIds.has(obj.id)) return false;
      const cdef = getDefByOracleId(ctx, obj.oracleId, obj.name);
      if (!cdef.modeled || cdef.types.includes('Land') || cdef.manaCost === null) return false;
      return (
        sorcerySpeed ||
        hasInstantTiming(ctx, player.id, { def: cdef, cardId: obj.cardId }, flashPermissions)
      );
    });
    for (const option of options) {
      if (option.type !== 'playLand') continue;
      const producesMana = option.data?.['producesMana'] as (Color | 'C')[] | undefined;
      if (producesMana === undefined || producesMana.length === 0) continue;
      const hypotheticalSource: ManaSource = {
        cardId: 'hypothetical-land-preview',
        units: [producesMana],
        costs: [],
      };
      const augmentedSources = [...sources, hypotheticalSource];
      const unlocks: string[] = [];
      for (const cand of candidates) {
        const cdef = getDefByOracleId(ctx, cand.oracleId, cand.name);
        const baseManaCost = cdef.manaCost;
        if (baseManaCost === null) continue;
        const reduction = costReductionFor(ctx, player.id, cand.oracleId, cand.cardId);
        let cost = addGeneric(
          baseManaCost,
          spellCostIncreaseFor(ctx, player.id, 'hand', { def: cdef, cardId: cand.cardId }),
        );
        if (reduction.colored !== undefined) cost = subtractColored(cost, reduction.colored);
        cost = subtractGeneric(cost, reduction.generic);
        const allows = allowanceFor(ctx, player.id, {
          kind: 'castSpell',
          oracleId: cand.oracleId,
          isCommander: cand.isCommander,
        });
        if (canPay(cost, player.manaEntries, augmentedSources, allows, lifeBudget(ctx, player)))
          unlocks.push(cand.name);
      }
      if (unlocks.length > 0) option.data = { ...option.data, unlocks };
    }
  }

  // Activated abilities of permanents this player controls (CR 602).
  const ruleStatics = gatherRuleStatics(ctx);
  const equipsAnytime = !sorcerySpeed && hasOwnRuleStatic(ctx, player.id, 'equipAtInstantSpeed');
  for (const perm of ctx.state.battlefield) {
    const own = perm.controllerId === player.id;
    // "Any player may activate this ability" (Feral Hydra): the only ones of others' permanents.
    if (!own && !mayHaveOpenAbility(ctx, perm)) continue;
    if (activatingAbilitiesBlockedFor(ctx, player.id, perm, ruleStatics)) continue;
    const def = getDefByOracleId(ctx, perm.oracleId, perm.name);
    const activatedAbilities =
      computeCharacteristics(ctx, perm).activatedAbilities ?? def.activatedAbilities;
    for (const { index, activated, equipTargets } of pricedByEquipTarget(
      ctx,
      player.id,
      perm,
      activatedAbilities,
      ruleStatics,
    )) {
      if (!own && activated.anyPlayer !== true) continue;
      // Its mana would be lost on a player whose costs are paid automatically.
      if (activated.manaAbility === true && player.manualMana !== true) continue;
      // An ability that functions from another zone is NOT activatable from the battlefield
      // (CR 112.6). Without this the loop offered a creature its own cycling ability while it
      // was on the battlefield — and the `discardSelf` cost would then have been paid by a
      // card that is not in hand.
      if ((activated.zone ?? 'battlefield') !== 'battlefield') continue;
      if (
        activated.condition !== undefined &&
        !evaluateCondition(ctx, activated.condition, {
          cardId: perm.cardId,
          controllerId: player.id,
        })
      ) {
        continue;
      }
      if (
        activated.timing === 'sorcery' &&
        !sorcerySpeed &&
        !(equipsAnytime && isEquip(activated.ability))
      )
        continue;
      if (activated.timing === 'yourTurn' && !isActive) continue;
      // CR 602.5f — "activate only once each turn", tracked on the permanent.
      const usesLoyalty = activated.costs.some((c) => c.kind === 'loyalty');
      if (
        activated.oncePerTurn === true &&
        !usesLoyalty &&
        perm.activationsThisTurn.includes(index)
      )
        continue;
      // CR 702.177, 702.193: an exhaust or power-up ability is activated only once by this object.
      if (activatesOnlyOnce(activated) && perm.exhaustedAbilities?.includes(index) === true)
        continue;
      // CR 606.3 — a loyalty ability (one with a loyalty cost) may be activated only if no
      // loyalty ability of this permanent has already been activated this turn. The restriction
      // is on the *permanent*, not the specific ability, so any prior activation this turn
      // (including a different loyalty ability) blocks all of them — unlike the oncePerTurn
      // check above, which only blocks that ability from repeating.
      if (
        usesLoyalty &&
        perm.activationsThisTurn.length >=
          (hasOwnRuleStatic(ctx, player.id, 'loyaltyTwiceEachTurn') ? 2 : 1)
      )
        continue;
      // Boast (CR 702.146a): "activate only if this creature attacked this turn."
      if (activated.requiresAttackedThisTurn === true && perm.attackedThisTurn !== true) continue;
      if (!canPayNonManaCosts(ctx, perm, costsBeforeX(activated.costs))) continue;
      // A cost that taps or sacrifices the source spends the source, so it cannot ALSO be
      // tapped for mana toward the same cost. `payActivationCosts` enforces the same thing by
      // paying the non-mana half first; excluding it here keeps the two in agreement.
      const spendsSelf = activated.costs.some(
        (c) => c.kind === 'tap' || c.kind === 'sacrificeSelf' || c.kind === 'exileSelf',
      );
      const helped = [
        ...sources,
        ...paymentAidSources(ctx, player.id, paymentAidOf(activated.costs)),
      ];
      const usable = spendsSelf ? helped.filter((s) => s.cardId !== perm.cardId) : helped;
      const allows = allowanceFor(
        ctx,
        player.id,
        activationPurpose(perm.oracleId, activated.costs),
      );
      const reduceActivation = activationCostReductionFor(
        ctx,
        player.id,
        perm,
        activated,
        ruleStatics,
        equipTargets?.[0],
      );
      const baseManaCost = manaPortionOf(activated.costs);
      // CR 601.2f (via 602.2b): the reduction applies once X is part of the total.
      const reducedWithX = (x: number): ParsedManaCost => reduceActivation(withX(baseManaCost, x));

      // {X} is announced as part of activating (CR 602.1b), same treatment casting gives it —
      // every affordable value is its own option (Steel Hellkite).
      const xSymbols = baseManaCost.x ?? 0;
      // "Tap X untapped artifacts you control" (Secluded Starforge) announces X without any {X}.
      const announcesX = costsAnnounceX(activated.costs);
      const payableAt = (x: number): boolean =>
        canPayNonManaCosts(ctx, perm, costsAtX(activated.costs, x), x);
      const xChoices: number[] = [];
      if (!announcesX) xChoices.push(0);
      else if (xSymbols === 0 && costsMatchX(activated.costs)) {
        // "Sacrifice an artifact with mana value X" (Scrap Welder): X is one of the mana values
        // around, and the ones between them can't be paid.
        const values = new Set(
          ctx.state.battlefield.map((candidate) => permanentManaValue(ctx, candidate)),
        );
        xChoices.push(...[...values].sort((a, b) => a - b).filter(payableAt));
      } else if (xSymbols === 0) {
        const most = activated.maxX ?? Infinity;
        for (let x = activated.minX ?? 0; x <= most && payableAt(x); x++) xChoices.push(x);
      } else {
        for (let x = activated.minX ?? 0; ; x++) {
          if (!canPay(reducedWithX(x), player.manaEntries, usable, allows, lifeBudget(ctx, player)))
            break;
          xChoices.push(x);
        }
        if (xChoices.length === 0) continue;
      }

      for (const x of xChoices) {
        // "With mana value X" reads the X announced here (CR 107.3a), so each X has its own targets.
        const ability = bindActivationTargets(ctx, activated.ability, x, {
          controllerId: player.id,
          sourceCardId: perm.cardId,
        });
        const manaCost = reducedWithX(x);
        if (!canPay(manaCost, player.manaEntries, usable, allows, lifeBudget(ctx, player)))
          continue;
        if (!payableAt(x)) continue;
        const jointSources = activationManaSources(
          ctx,
          player,
          perm,
          costsAtX(activated.costs, x),
          manaCost,
          x,
        );
        if (jointSources === null) continue;

        // Equip (CR 702.6, `attachSelfTo`): re-attaching to the creature this is ALREADY
        // attached to is a strict no-op — same state in, same state out — so it is not a
        // meaningful target. Left in, the model can spam it forever for free once the
        // decision cache starts answering it identically every time (ADR 0010).
        const isAttachAbility = ability.effects.some(
          (e: import('../cards/ability').Effect) => e.op === 'attachSelfTo',
        );
        const targetOptionsFor = (spec: TargetSpec): ObjectId[] => {
          const targetOptions = computeTargetOptions(
            ctx,
            spec,
            player.id,
            abilityOfPermanent(ctx, perm),
            undefined,
            undefined,
            perm.cardId,
          );
          return targetOptions.filter(
            (id) =>
              !(isAttachAbility && id === perm.attachedTo) &&
              (equipTargets === undefined || equipTargets.includes(id)),
          );
        };
        // A modal ability's mode is announced as part of activating it, before its targets
        // (CR 602.2b, 700.2a) — one option per choosable mode, the same "the option menu is the
        // contract" treatment a modal spell gets. A non-modal ability is one `undefined` mode.
        const modes = ability.modes;
        const selections: (number[] | undefined)[] =
          modes === undefined
            ? [undefined]
            : legalAbilityModeSelections(ability, (spec) => targetOptionsFor(spec));

        for (const selectedModes of selections) {
          const activeSlots =
            modes === undefined || selectedModes === undefined
              ? undefined
              : abilityModeTargetSlots(modes, selectedModes);
          const modeLabel =
            modes === undefined || selectedModes === undefined
              ? undefined
              : abilityModeLabel(modes, selectedModes);
          const slots: { slot: number; options: ObjectId[] }[] = [];
          let missingTarget = false;
          for (const [slot, spec] of ability.targets.entries()) {
            if (!slotIsActive(activeSlots, slot)) continue;
            const targetOptions = targetOptionsFor(spec);
            if (isCountSlot(spec)) {
              if (
                completingGroup(ctx, spec, [], targetOptions).length <
                countBounds(spec, x, () => controllersOf(ctx, targetOptions)).min
              )
                missingTarget = true;
              continue;
            }
            // CR 602.2b: an ability with no legal target for a slot cannot be activated at all.
            if (targetOptions.length === 0) {
              missingTarget = true;
              break;
            }
            slots.push({ slot, options: targetOptions });
          }
          if (missingTarget) continue;

          const option: EngineActionOption = {
            type: 'activateAbility',
            description:
              `${perm.name}: ` +
              describeX(
                modeLabel ?? ability.description ?? 'activate ability',
                announcesX ? x : undefined,
              ),
            payload: {
              kind: 'activateAbility',
              objectId: perm.id,
              index,
              ...(announcesX ? { x } : {}),
              ...(selectedModes !== undefined ? { modes: selectedModes } : {}),
              ...(activated.manaAbility === true ? { manaAbility: true as const } : {}),
            },
            data: {
              sourceName: perm.name,
              sourceZone: 'battlefield',
              abilityDescription: ability.description ?? 'activate ability',
              ...(modeLabel !== undefined ? { modeLabel } : {}),
              manaCost: describeManaCost(manaCost),
              ...paymentPreview(ctx, player, manaCost, jointSources, allows),
              abilityCosts: activated.costs,
              // Descriptive policy input only. Include every mode conservatively so
              // smart yield cannot hide an untargeted team buff/protection mode.
              abilityEffectOps: [
                ...ability.effects,
                ...(ability.modes?.options.flatMap((mode) => mode.effects) ?? []),
              ].map((effect) => effect.op),
              ...(announcesX ? { x } : {}),
            },
            interaction: {
              kind: 'source',
              sourceId: perm.id,
              sourceCardId: perm.cardId,
              abilityIndex: index,
            },
          };
          // Slots that must name different objects ("two target players", "another target
          // creature", a card in the graveyard of another target's controller) cannot be offered as independent menus: the cross product would include
          // one object in both slots, which the engine refuses on activation. Offer one action
          // per legal assignment instead, as a spell's targets are (`legalTargetMenus`).
          const dependent = ability.targets.some(
            (spec, slot) =>
              slotIsActive(activeSlots, slot) &&
              (spec.differentFromSlots !== undefined ||
                spec.graveyardOwnerSlot !== undefined ||
                spec.relatedTo !== undefined ||
                spec.differentPlayerTargetSlots !== undefined),
          );
          if (!dependent) {
            if (slots.length > 0) option.targets = slots;
            options.push(option);
            continue;
          }
          for (const menu of legalTargetMenus(
            ctx,
            ability,
            {
              controllerId: player.id,
              sourceCardId: perm.cardId,
              ...targetingSourceFields(abilityOfPermanent(ctx, perm)),
              x,
            },
            activeSlots,
          ))
            options.push({ ...option, ...(menu.length > 0 ? { targets: menu } : {}) });
        }
      }
    }
  }

  // Activated abilities that function from the HAND (CR 112.6a) — cycling and its typed
  // variants. Same shape as the graveyard loop below: the source is a card, not an
  // `EnginePermanent`, so there is no tap/sacrifice/`activationsThisTurn` machinery to reuse.
  for (const card of player.hand) {
    const def = getDefByOracleId(ctx, card.oracleId, card.name);
    for (const [index, activated] of zoneActivatedAbilities(ctx, card, 'hand').entries()) {
      if (activated.zone !== 'hand') continue;
      if (activated.timing === 'sorcery' && !sorcerySpeed) continue;
      if (activated.timing === 'yourTurn' && !isActive) continue;
      const allows = allowanceFor(
        ctx,
        player.id,
        activationPurpose(card.oracleId, activated.costs),
      );
      // A card being enumerated is by definition still in hand, so `discardSelf` is always
      // payable; ninjutsu's return cost needs an unblocked attacker you control. Anything else
      // has no payment branch in `apply.ts` and must not be offered.
      if (
        activated.costs.some(
          (c) =>
            c.kind !== 'mana' &&
            c.kind !== 'discardSelf' &&
            c.kind !== 'returnUnblockedAttacker' &&
            c.kind !== 'returnPermanentToHand',
        )
      )
        continue;
      if (
        activated.costs.some((c) => c.kind === 'returnUnblockedAttacker') &&
        unblockedAttackersOf(ctx, player.id).length === 0
      )
        continue;
      // Every affordable X is its own option ("Cycling {X}{2}{W}", Valor's Flagship).
      const xSymbols = manaPortionOf(activated.costs).x ?? 0;
      for (let x = 0; x === 0 || xSymbols > 0; x++) {
        const manaCost = handActivationCost(ctx, def, activated, player.id, card.cardId, x);
        if (!canPay(manaCost, player.manaEntries, sources, allows, lifeBudget(ctx, player))) break;
        if (handReturnChoices(ctx, player, card, activated.costs, manaCost)?.length === 0) break;
        const ability = bindAnnouncedX(activated.ability, x);

        // CR 602.2b — an ability with no legal target for a slot cannot be activated at all.
        // Channel lands (Otawara) target; cycling does not.
        const slots: { slot: number; options: ObjectId[] }[] = [];
        let missingTarget = false;
        for (const [slot, spec] of ability.targets.entries()) {
          const targetOptions = computeTargetOptions(
            ctx,
            spec,
            player.id,
            targetingFromDefinition(ctx, def, player.id, 'ability'),
          );
          if (spec.count !== undefined) {
            if (completingGroup(ctx, spec, [], targetOptions).length < spec.count.min)
              missingTarget = true;
            continue;
          }
          if (targetOptions.length === 0) {
            missingTarget = true;
            break;
          }
          slots.push({ slot, options: targetOptions });
        }
        if (missingTarget) continue;

        const option: EngineActionOption = {
          type: 'activateAbility',
          description:
            `${card.name} (hand): ` +
            describeX(ability.description ?? 'activate ability', xSymbols > 0 ? x : undefined),
          payload: {
            kind: 'activateAbility',
            objectId: card.id,
            index,
            fromHand: true,
            ...(xSymbols > 0 ? { x } : {}),
          },
          data: {
            sourceName: card.name,
            sourceZone: 'hand',
            abilityDescription: ability.description ?? 'activate ability',
            manaCost: describeManaCost(manaCost),
            ...paymentPreview(ctx, player, manaCost, sources, allows),
            abilityCosts: activated.costs,
          },
          interaction: {
            kind: 'source',
            sourceId: card.id,
            sourceCardId: card.cardId,
            abilityIndex: index,
          },
        };
        if (slots.length > 0) option.targets = slots;
        options.push(option);
      }
    }
  }

  // Activated abilities that function from the graveyard (CR 112.6a/602.5c, Runehorn Hellkite)
  // — the same enumeration, but the source is a graveyard card rather than a battlefield
  // permanent, so it has no `activationsThisTurn`/tap/sacrifice machinery to reuse.
  for (const card of graveyardAbilitiesBlocked(ctx) ? [] : player.graveyard) {
    const def = getDefByOracleId(ctx, card.oracleId, card.name);
    for (const [index, activated] of zoneActivatedAbilities(ctx, card, 'graveyard').entries()) {
      if (activated.zone !== 'graveyard') continue;
      if (activated.timing === 'sorcery' && !sorcerySpeed) continue;
      if (activated.timing === 'yourTurn' && !isActive) continue;
      // "Activate only if …" (CR 602.5b), judged for the card's owner, who controls the ability.
      if (
        activated.condition !== undefined &&
        !evaluateCondition(ctx, activated.condition, {
          cardId: card.cardId,
          controllerId: player.id,
        })
      )
        continue;
      const allows = allowanceFor(
        ctx,
        player.id,
        activationPurpose(card.oracleId, activated.costs),
      );
      const manaCost = graveyardActivationCost(ctx, card, activated);
      // Costs besides mana and exiling the card itself (Cauldron Familiar's "Sacrifice a Food")
      // are planned jointly with the mana, as a spell's are: a cost that planner can't pay is
      // not offered rather than offered for free (fail closed, like the hand path above).
      const otherCosts = graveyardOtherCosts(activated.costs);
      if (otherCosts.length > 0) {
        if (
          planSpellPayment(ctx, player, {
            mana: manaCost,
            costs: otherCosts,
            sourceCardId: card.cardId,
            sourceOracleId: card.oracleId,
            sourceIsCommander: card.isCommander,
            activation: true,
            ...(costsContainX(activated.costs) ? { xInCost: true as const } : {}),
          }) === null
        )
          continue;
      } else if (!canPay(manaCost, player.manaEntries, sources, allows, lifeBudget(ctx, player)))
        continue;
      // CR 602.2b — an ability with no legal target for a slot cannot be activated at all
      // (Renew: "put a +1/+1 counter on target creature"). Same enumeration as the hand path.
      // A modal graveyard ability has no announcement path here, so it is not offered.
      if (activated.ability.modes !== undefined) continue;
      const slots: { slot: number; options: ObjectId[] }[] = [];
      let missingTarget = false;
      for (const [slot, spec] of activated.ability.targets.entries()) {
        const targetOptions = computeTargetOptions(
          ctx,
          spec,
          player.id,
          targetingFromDefinition(ctx, def, player.id, 'ability'),
          undefined,
          undefined,
          card.cardId,
        );
        if (spec.count !== undefined) {
          if (completingGroup(ctx, spec, [], targetOptions).length < spec.count.min)
            missingTarget = true;
          continue;
        }
        if (targetOptions.length === 0) {
          missingTarget = true;
          break;
        }
        slots.push({ slot, options: targetOptions });
      }
      if (missingTarget) continue;

      const option: EngineActionOption = {
        type: 'activateAbility',
        description: `${card.name} (graveyard): ${activated.ability.description ?? 'activate ability'}`,
        payload: { kind: 'activateAbility', objectId: card.id, index, fromGraveyard: true },
        data: {
          sourceName: card.name,
          sourceZone: 'graveyard',
          abilityDescription: activated.ability.description ?? 'activate ability',
          manaCost: describeManaCost(manaCost),
          ...paymentPreview(ctx, player, manaCost, sources, allows),
          abilityCosts: activated.costs,
        },
        interaction: {
          kind: 'source',
          sourceId: card.id,
          sourceCardId: card.cardId,
          abilityIndex: index,
        },
      };
      if (slots.length > 0) option.targets = slots;
      options.push(option);
    }
  }

  // Foretell (CR 702.143a, 702.143b): during your turn, any time you have priority, pay {2} and
  // exile a card with foretell from your hand face down — a special action. Dream Devourer gives
  // nonland cards in hand foretell for their mana cost reduced by {2}.
  if (ctx.state.currentTurnPlayer === player.id && player.hand.length > 0) {
    const allows = allowanceFor(ctx, player.id, { kind: 'other' });
    if (
      canPay(FORETELL_COST, player.manaEntries, baseCastSources, allows, lifeBudget(ctx, player))
    ) {
      for (const card of player.hand) {
        const def = getDefByOracleId(ctx, card.oracleId, card.name);
        if (foretellCostOf(ctx, player.id, def) === undefined) continue;
        options.push({
          type: 'activateAbility',
          description: `Foretell ${card.name} ({2})`,
          payload: { kind: 'foretell', objectId: card.id },
          data: {
            sourceName: card.name,
            sourceZone: 'hand',
            abilityDescription: 'Foretell',
            manaCost: describeManaCost(FORETELL_COST),
            ...paymentPreview(ctx, player, FORETELL_COST, baseCastSources, allows),
            // The exiled card is hidden (CR 702.143a): `formatPlayerLog`.
            publicDescription: 'Foretell a card ({2})',
          },
          interaction: { kind: 'source', sourceId: card.id, sourceCardId: card.cardId },
        });
      }
    }
  }

  // Plot (CR 702.170a-b, 116.2k): during your main phase while the stack is empty, pay the plot
  // cost and exile the card from your hand face up. A special action, so it isn't casting.
  if (sorcerySpeed) {
    const allows = allowanceFor(ctx, player.id, { kind: 'other' });
    for (const card of player.hand) {
      const { plotCost } = getDefByOracleId(ctx, card.oracleId, card.name);
      if (
        plotCost === undefined ||
        !canPay(plotCost, player.manaEntries, baseCastSources, allows, lifeBudget(ctx, player))
      )
        continue;
      options.push({
        type: 'activateAbility',
        description: `Plot ${card.name} (${describeManaCost(plotCost)})`,
        payload: { kind: 'plot', objectId: card.id },
        data: {
          sourceName: card.name,
          sourceZone: 'hand',
          abilityDescription: 'Plot',
          manaCost: describeManaCost(plotCost),
          ...paymentPreview(ctx, player, plotCost, baseCastSources, allows),
        },
        interaction: { kind: 'source', sourceId: card.id, sourceCardId: card.cardId },
      });
    }
  }

  // Suspend (CR 702.62a, 116.2f): any time you have priority and could begin to cast a card with
  // suspend, pay its suspend cost and exile it from your hand with its time counters — a special
  // action, so it uses no stack. Casting timing applies; affording the mana cost does not.
  if (player.hand.length > 0 && !castingSpellsBlockedFor(ctx, player.id)) {
    const allows = allowanceFor(ctx, player.id, { kind: 'other' });
    for (const card of player.hand) {
      const def = getDefByOracleId(ctx, card.oracleId, card.name);
      if (def.suspend === undefined) continue;
      // The card's own prohibitions too (Deafening Silence's one noncreature spell, CR 702.62c).
      if (castingSpellsBlockedFor(ctx, player.id, def, card)) continue;
      if (
        !sorcerySpeed &&
        !hasInstantTiming(ctx, player.id, { def, cardId: card.cardId }, flashPermissions)
      )
        continue;
      const cost = def.suspend.cost;
      if (!canPay(cost, player.manaEntries, baseCastSources, allows, lifeBudget(ctx, player)))
        continue;
      options.push({
        type: 'activateAbility',
        description: `Suspend ${card.name} (${describeManaCost(cost)}, ${def.suspend.timeCounters} time counters)`,
        payload: { kind: 'suspend', objectId: card.id },
        data: {
          sourceName: card.name,
          sourceZone: 'hand',
          abilityDescription: 'Suspend',
          manaCost: describeManaCost(cost),
          ...paymentPreview(ctx, player, cost, baseCastSources, allows),
        },
        interaction: { kind: 'source', sourceId: card.id, sourceCardId: card.cardId },
      });
    }
  }

  // Any time you have priority, turn a face-down permanent you control face up (CR 116.2b): for
  // its morph cost (CR 702.37e), or, if it was manifested and is a creature card, for its mana
  // cost (CR 701.40b). A special action: no stack, no response.
  for (const perm of ctx.state.battlefield) {
    if (perm.controllerId !== player.id || perm.faceDown !== true) continue;
    const faceUpDef = getDefByOracleId(ctx, perm.oracleId, perm.name);
    // Neither casting nor activating: restricted mana cannot pay it.
    const allows = allowanceFor(ctx, player.id, { kind: 'other' });
    for (const way of turnFaceUpCosts(perm, faceUpDef)) {
      const affords = (x: number) =>
        canPay(
          withX(way.cost, x),
          player.manaEntries,
          baseCastSources,
          allows,
          lifeBudget(ctx, player),
        );
      if (!affords(0)) continue;
      // One option for each X that can be paid (CR 107.3).
      let most = 0;
      if ((way.cost.x ?? 0) > 0) while (affords(most + 1)) most += 1;
      for (let x = 0; x <= most; x += 1) {
        const cost = withX(way.cost, x);
        const forX = (way.cost.x ?? 0) > 0 ? ` with X = ${x}` : '';
        options.push({
          type: 'activateAbility',
          // Only its controller sees this option, and may look at the card (CR 708.5).
          description: `Turn ${faceUpDef.name} face up${forX} (${describeManaCost(cost)})`,
          payload: {
            kind: 'turnFaceUp',
            objectId: perm.id,
            ...(way.via === undefined ? {} : { via: way.via }),
            ...(forX === '' ? {} : { x }),
          },
          data: {
            sourceName: faceUpDef.name,
            sourceZone: 'battlefield',
            abilityDescription: `Turn face up${forX}`,
            manaCost: describeManaCost(cost),
            ...paymentPreview(ctx, player, cost, baseCastSources, allows),
            publicDescription: `Turn a face-down permanent face up`,
          },
          interaction: { kind: 'source', sourceId: perm.id, sourceCardId: perm.cardId },
        });
      }
    }
  }

  // Unlock a locked door of a Room you control for its mana cost (CR 709.5e): a special action
  // any time you have priority with the stack empty in a main phase of your turn.
  for (const perm of sorcerySpeed ? ctx.state.battlefield : []) {
    if (perm.controllerId !== player.id) continue;
    // Neither casting nor activating: restricted mana cannot pay it.
    const allows = allowanceFor(ctx, player.id, { kind: 'other' });
    for (const way of roomUnlockCosts(ctx, perm)) {
      if (!canPay(way.cost, player.manaEntries, baseCastSources, allows, lifeBudget(ctx, player)))
        continue;
      options.push({
        type: 'activateAbility',
        description: `Unlock ${way.name} (${describeManaCost(way.cost)})`,
        payload: { kind: 'unlockDoor', objectId: perm.id, door: way.door },
        data: {
          sourceName: perm.name,
          sourceZone: 'battlefield',
          abilityDescription: `Unlock ${way.name}`,
          manaCost: describeManaCost(way.cost),
          ...paymentPreview(ctx, player, way.cost, baseCastSources, allows),
        },
        interaction: { kind: 'source', sourceId: perm.id, sourceCardId: perm.cardId },
      });
    }
  }

  // Companion: pay {3} at sorcery speed to move it to hand, once per game (brief §5.7).
  if (
    sorcerySpeed &&
    player.companion !== null &&
    !player.companionMovedToHand &&
    // No purpose: the companion {3} is neither casting nor activating, so restricted mana
    // cannot pay it — which is correct, and is what the default allowance expresses.
    canPay(COMPANION_COST, player.manaEntries, sources, undefined, lifeBudget(ctx, player))
  ) {
    options.push({
      type: 'companionToHand',
      description: `Pay {3}: put your companion ${player.companion.name} into your hand`,
      payload: { kind: 'companionToHand' },
    });
  }

  // "Any player may pay {2} for that player to ignore this effect until end of turn" (Leonin
  // Arbiter): a special action, any time they have priority (CR 116.2d).
  for (const { static: rule, sourceCardId } of gatherRuleStatics(ctx)) {
    if (rule.kind !== 'playersCantSearch') continue;
    const perm = ctx.state.battlefield.find((candidate) => candidate.cardId === sourceCardId);
    if (perm === undefined || perm.searchTaxPaidByThisTurn?.includes(player.id) === true) continue;
    if (!canPay(rule.ignoreCost, player.manaEntries, sources, undefined, lifeBudget(ctx, player)))
      continue;
    const searches = ctx.state.stack.filter(
      (entry) => entry.ability !== null && searchesLibrary(entry.ability),
    );
    options.push({
      type: 'paySearchTax',
      description: `Pay ${describeManaCost(rule.ignoreCost)}: ignore ${perm.name} until end of turn`,
      payload: { kind: 'paySearchTax', objectId: perm.id },
      interaction: { kind: 'source', sourceId: perm.id, sourceCardId: perm.cardId },
      data: {
        sourceName: perm.name,
        ownSearchPending: searches.some((entry) => entry.controllerId === player.id),
      },
      ...(searches.length > 0 ? { unlocksPlay: true as const } : {}),
    });
  }

  // Mana abilities by hand, for a player who asked for them (ADR 0030).
  if (player.manualMana === true) {
    const manual = manualManaOptions(ctx, player);
    // Mana only the player can make (Wall of Roots) may pay for what isn't on offer yet, so the
    // window is worth stopping for although nothing in it says so.
    if (options.every(isQuietPriorityOption)) {
      const extra = handOnlyMana(ctx, player);
      if (extra.length > 0 && playsWithMana(ctx, player, extra))
        for (const option of manual) option.unlocksPlay = true;
    }
    options.push(...manual);
  }

  // Strategic usefulness belongs to the decision provider, not legal-action generation.
  // CR 702.61a-b: split second permits mana abilities and special actions (CR 116.2).
  // Presentation types also label face-up and foretell actions as activateAbility; only the
  // payload identifies a spell cast or a nonmana ability activation.
  if (splitSecondOnStack(ctx))
    return options.filter((option) => {
      const payload = option.payload as PriorityActionPayload;
      return (
        payload.kind !== 'castSpell' &&
        (payload.kind !== 'activateAbility' || payload.manaAbility === true)
      );
    });
  return options;
}

/** Re-validate a chosen target set at cast time (defensive; options came from us). */
export function validateChosenTargets(
  ctx: GameContext,
  def: CardDefinition,
  casterId: PlayerId,
  chosen: ReadonlyMap<number, ObjectId>,
  activeSlots?: readonly number[],
  sourceCardId?: string,
): ObjectId[] {
  const targets: ObjectId[] = [];
  const specs = def.spellAbility?.targets ?? [];
  for (const slot of chosen.keys()) {
    if (
      !Number.isSafeInteger(slot) ||
      slot < 0 ||
      specs[slot] === undefined ||
      specs[slot]?.count !== undefined ||
      (activeSlots !== undefined && !activeSlots.includes(slot))
    ) {
      throw new Error(`unexpected ordinary target slot ${slot} of ${def.name}`);
    }
  }
  for (const [slotNum, spec] of (def.spellAbility?.targets ?? []).entries()) {
    if (activeSlots !== undefined && !activeSlots.includes(slotNum)) continue;
    if (spec.count !== undefined) continue;
    const choice = chosen.get(slotNum);
    if (choice === undefined) {
      throw new Error(`missing target for slot ${slotNum} of ${def.name}`);
    }
    if (
      !targetIsLegal(ctx, spec, choice, {
        controllerId: casterId,
        ...targetingSourceFields(targetingFromDefinition(ctx, def, casterId, 'spell')),
        ...(sourceCardId === undefined ? {} : { sourceCardId }),
        chosenTargets: targets,
        phase: 'announcement',
      })
    ) {
      throw new Error(`illegal target ${choice} for slot ${slotNum} of ${def.name}`);
    }
    targets[slotNum] = choice;
  }
  return targets;
}

export { findPermanent };
