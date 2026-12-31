import { playerProtectedFromSourceOf } from '../state/phasing';
import { offBattlefieldSubtypes, offBattlefieldTypes } from '../state/off-battlefield-types';
import {
  gatherRuleStatics,
  getDefByOracleId,
  playerHasHexproofStatic,
  spellDefinitionOf,
} from '../state/queries';
import type { ObjectId, PlayerId } from '@mtg/shared';
import type { TargetKind, TargetSpec } from '../cards/ability';
import { playerFilterAlwaysTrue } from '../cards/effect-reference-contracts';
import { ofType, type Selector } from '../cards/selector';
import type { SelectorCandidate } from '../cards/selector';
import { CREATURE_TYPES } from '../cards/creature-types';
import {
  selectMatches,
  selectorReadsSourceIdentity,
  selectorReadsSourceBlocks,
  selectorReadsSourcePower,
} from '../cards/selector';
import { candidateOf, computeCharacteristics, matchesSelector } from '../effects/continuous';
import { withReadScope } from '../effects/layer-cache';
import { spellTargetOccurrences } from '../stack/target-occurrences';
import {
  evaluateValueIn,
  offBattlefieldCdaPower,
  offBattlefieldCdaToughness,
} from '../effects/values';
import { spellManaValue } from '../state/objects';
import {
  cardZoneCandidate,
  effectivePT,
  findPermanent,
  hasKeyword,
  cantBeTargetedByOpponentAbilities,
  hostCantBeTargetedBy,
  hasProtectionFrom,
  playersInApnapOrder,
  colorsStopTargeting,
  hexproofIgnored,
} from '../state/queries';
import { blockedCardIds } from '../cards/source-identity';
import type {
  EngineCardObject,
  EnginePermanent,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { isExiledFaceDown } from '../view/face-down';
import { assertNever } from '../utils/assert-never';
import type { TargetContext } from './context';

const isSpellOrPermanentKind = (kind: TargetKind): boolean =>
  kind === 'spellOrNonlandPermanent' || kind === 'spellOrCreature' || kind === 'spellOrPermanent';

/** Generate only the domain; every restriction is applied by targetIsLegal. */
export function targetDomainCandidates(ctx: GameContext, kind: TargetKind): ObjectId[] {
  switch (kind) {
    case 'stackObject':
    case 'spell':
    case 'noncreatureSpell':
      return ctx.state.stack.map((entry) => entry.id);
    case 'spellOrNonlandPermanent':
    case 'spellOrCreature':
    case 'spellOrPermanent':
      return [
        ...ctx.state.stack.map((entry) => entry.id),
        ...ctx.state.battlefield.map((p) => p.id),
      ];
    case 'cardInGraveyard':
      return playersInApnapOrder(ctx).flatMap((player) => player.graveyard.map((card) => card.id));
    case 'creatureOrCreatureCard':
      return [
        ...ctx.state.battlefield.map((p) => p.id),
        ...playersInApnapOrder(ctx).flatMap((player) => player.graveyard.map((card) => card.id)),
      ];
    case 'spellNonlandPermanentOrGraveyardCard':
      return [
        ...ctx.state.stack.map((entry) => entry.id),
        ...ctx.state.battlefield.map((p) => p.id),
        ...playersInApnapOrder(ctx).flatMap((player) => player.graveyard.map((card) => card.id)),
      ];
    case 'cardInExile':
      return ctx.state.exile.map((card) => card.id);
    case 'commanderInCommandZone':
      return playersInApnapOrder(ctx).flatMap((player) =>
        player.commandZone.map((card) => card.id),
      );
    case 'player':
      return playersInApnapOrder(ctx).map((player) => player.id);
    case 'anyTarget':
    case 'playerOrPlaneswalker':
      return [
        ...ctx.state.battlefield.map((p) => p.id),
        ...playersInApnapOrder(ctx).map((p) => p.id),
      ];
    case 'creature':
    case 'artifact':
    case 'enchantment':
    case 'land':
    case 'planeswalker':
    case 'artifactOrEnchantment':
    case 'artifactEnchantmentOrPlaneswalker':
    case 'nonlandPermanent':
    case 'permanent':
      return ctx.state.battlefield.map((p) => p.id);
    default:
      return assertNever(kind, 'target domain');
  }
}

/**
 * The source's power for a filter relative to it: its last-known power once it has left the
 * battlefield (CR 608.2h), else its current power. Neither known (a source that left without
 * facts) leaves it unset, so the filter matches nothing.
 */
function sourcePowerFor(ctx: GameContext, context: TargetContext): { sourcePower?: number } {
  if (context.sourceFacts !== undefined) return { sourcePower: context.sourceFacts.power };
  const permanent = ctx.state.battlefield.find(
    (candidate) => candidate.cardId === context.sourceCardId,
  );
  return permanent === undefined
    ? {}
    : { sourcePower: computeCharacteristics(ctx, permanent).power };
}

/** What the source blocks, or last blocked once it has left the battlefield (Tinder Wall). */
function sourceBlocksFor(
  ctx: GameContext,
  context: TargetContext,
): { sourceBlocks?: readonly string[] } {
  if (context.sourceFacts !== undefined)
    return { sourceBlocks: context.sourceFacts.blockedCardIds ?? [] };
  const permanent = ctx.state.battlefield.find(
    (candidate) => candidate.cardId === context.sourceCardId,
  );
  return permanent === undefined ? {} : { sourceBlocks: blockedCardIds(ctx, permanent) };
}

/**
 * The source's name ("target creature with the same name as this creature") and the type it chose
 * as it entered ("of the chosen type"), for a filter relative to them: current ones while it is on
 * the battlefield, else its last-known name (CR 608.2h).
 */
function sourceIdentityFor(
  ctx: GameContext,
  context: TargetContext,
): { sourceName?: string; chosenOption?: string } {
  const permanent = ctx.state.battlefield.find(
    (candidate) => candidate.cardId === context.sourceCardId,
  );
  if (context.sourceFacts === undefined && permanent !== undefined)
    return {
      sourceName: permanent.name,
      ...(permanent.chosenOption === undefined ? {} : { chosenOption: permanent.chosenOption }),
    };
  const name = context.sourceFacts?.name ?? context.sourceFacts?.candidate.name;
  return name === undefined ? {} : { sourceName: name };
}

/**
 * A card in a graveyard or library as a selector candidate. A "*" power or toughness is its
 * characteristic-defining ability evaluated in that zone (CR 604.3); with none, it stays unknown
 * and a power or toughness comparison refuses it.
 */
export function offBattlefieldCandidate(
  ctx: GameContext,
  card: EngineCardObject,
  ownerId: PlayerId,
): SelectorCandidate {
  let candidate = cardZoneCandidate(ctx, card, ownerId);
  if (candidate.powerUnknown === true) {
    const power = offBattlefieldCdaPower(ctx, card, ownerId);
    if (power !== undefined) {
      const { powerUnknown: _unknown, ...known } = candidate;
      candidate = { ...known, power };
    }
  }
  if (candidate.toughness === undefined) {
    const toughness = offBattlefieldCdaToughness(ctx, card, ownerId);
    if (toughness !== undefined) candidate = { ...candidate, toughness };
  }
  return candidate;
}

const graveyardCandidate = offBattlefieldCandidate;

/** The source of an ability whose source was never a permanent (a cycled card), as its card reads. */
function departedSourceCandidate(ctx: GameContext, entry: EngineStackObject): SelectorCandidate {
  const card = ctx.state.players
    .flatMap((player) => [...player.graveyard, ...player.hand, ...player.commandZone])
    .concat(ctx.state.exile)
    .find((object) => object.cardId === entry.sourceCardId);
  if (card !== undefined) return cardZoneCandidate(ctx, card, entry.controllerId);
  // The Initiative, a dungeon room, the monarch and an emblem are no card: nothing about them
  // answers "from a creature source" (Echo, Perceptive Prodigy).
  if (entry.sourceOracleId === '')
    return {
      cardId: entry.sourceCardId,
      controllerId: entry.controllerId,
      types: [],
      supertypes: [],
      subtypes: [],
      colors: [],
      power: 0,
      keywords: [],
      isToken: false,
      enteredThisTurn: false,
    };
  const def = getDefByOracleId(ctx, entry.sourceOracleId, '');
  return {
    cardId: entry.sourceCardId,
    controllerId: entry.controllerId,
    types: def.types,
    supertypes: def.supertypes,
    subtypes: def.subtypes,
    colors: def.colors,
    power: def.power ?? 0,
    keywords: def.keywords,
    isToken: false,
    enteredThisTurn: false,
  };
}

/** Whether a player is what `filter` asks for; every other permitted filter holds for players. */
function playerMatchesFilter(ctx: GameContext, playerId: PlayerId, filter: Selector): boolean {
  if (filter.kind === 'dealtDamageThisTurn')
    return (ctx.state.damageDealtToPlayersThisTurn[playerId] ?? 0) > 0;
  if (filter.kind === 'allOf')
    return filter.of.every((part) => playerMatchesFilter(ctx, playerId, part));
  if (filter.kind === 'anyOf')
    return filter.of.some((part) => playerMatchesFilter(ctx, playerId, part));
  return playerFilterAlwaysTrue(filter);
}

/** Authoritative domain/characteristic predicate at preview, announcement, and resolution. */
export function targetIsLegal(
  ctx: GameContext,
  target: TargetKind | TargetSpec,
  candidate: ObjectId,
  context: TargetContext,
): boolean {
  const spec = typeof target === 'string' ? { kind: target } : target;
  const { kind, filter, controller } = spec;
  const { controllerId, eventPlayerId } = context;
  if (
    spec.manaValueAtMost !== undefined &&
    targetManaValue(ctx, candidate) >
      evaluateValueIn(ctx, spec.manaValueAtMost, {
        controllerId,
        ...(context.sourceCardId === undefined ? {} : { sourceCardId: context.sourceCardId }),
      })
  )
    return false;
  // "If you cast this spell during your main phase, you may exile up to one other …".
  if (
    spec.onlyInYourMainPhase === true &&
    (ctx.state.currentTurnPlayer !== controllerId ||
      !['precombatMain', 'postcombatMain'].includes(ctx.state.phase))
  )
    return false;
  if (spec.exceptIds?.includes(candidate) === true) return false;
  if (spec.permanentIds !== undefined && !spec.permanentIds.includes(candidate)) return false;
  if (spec.differentPlayerTargetSlots?.some((slot) => context.chosenTargets?.[slot] === candidate))
    return false;
  if (spec.differentFromSlots?.some((slot) => context.chosenTargets?.[slot] === candidate))
    return false;
  if (spec.relatedTo !== undefined) {
    const chosen = context.chosenTargets?.[spec.relatedTo.slot];
    // Before the earlier target is chosen, a preview may show every candidate.
    if (chosen === undefined) {
      if (context.phase !== 'preview' && context.phase !== undefined) return false;
    } else {
      const self = findPermanent(ctx, candidate);
      if (spec.relatedTo.how === 'controlledByPlayer') return self?.controllerId === chosen;
      const other = findPermanent(ctx, chosen);
      if (other === undefined || self === undefined) return false;
      if (
        spec.relatedTo.how === 'manaValueAtMost'
          ? targetManaValue(ctx, self.id) > targetManaValue(ctx, other.id)
          : spec.relatedTo.how === 'attached'
            ? self.attachedTo !== other.id
            : self.controllerId !== other.controllerId
      )
        return false;
    }
  }
  const source = {
    cardId: context.sourceCardId ?? '',
    controllerId,
    ...(eventPlayerId === undefined ? {} : { eventPlayerId }),
    ...(filter !== undefined && selectorReadsSourcePower(filter)
      ? sourcePowerFor(ctx, context)
      : {}),
    ...(filter !== undefined && selectorReadsSourceBlocks(filter)
      ? sourceBlocksFor(ctx, context)
      : {}),
    ...(filter !== undefined && selectorReadsSourceIdentity(filter)
      ? sourceIdentityFor(ctx, context)
      : {}),
  };
  const matchesController = (id: PlayerId): boolean => {
    // A slot expanded from a per-player spec (Nils) belongs to one player.
    if (spec.controllerPlayer !== undefined && id !== spec.controllerPlayer) return false;
    switch (controller) {
      case undefined:
        return true;
      case 'you':
        return id === controllerId;
      case 'opponent':
        return id !== controllerId && ctx.state.players.some((p) => p.id === id && !p.hasLost);
      case 'eventPlayer':
        return eventPlayerId !== undefined && id === eventPlayerId;
      // "that player" in a spell cast only during an opponent's turn (Delirium).
      case 'activePlayer':
        return id === ctx.state.currentTurnPlayer;
      default:
        return assertNever(controller, 'target controller');
    }
  };
  if (kind === 'creatureOrCreatureCard') {
    const isCard = ctx.state.players.some((player) =>
      player.graveyard.some((card) => card.id === candidate),
    );
    if (isCard)
      return targetIsLegal(
        ctx,
        { kind: 'cardInGraveyard', graveyardOwnerScope: 'any', filter: ofType('Creature') },
        candidate,
        context,
      );
  }
  if (kind === 'spellNonlandPermanentOrGraveyardCard') {
    const isCard = ctx.state.players.some((player) =>
      player.graveyard.some((card) => card.id === candidate),
    );
    return targetIsLegal(
      ctx,
      isCard
        ? { kind: 'cardInGraveyard', graveyardOwnerScope: 'any' }
        : { kind: 'spellOrNonlandPermanent' },
      candidate,
      context,
    );
  }
  if (kind === 'cardInExile') {
    if (spec.exiledIds?.includes(candidate) === false) return false;
    const card = ctx.state.exile.find((entry) => entry.id === candidate);
    return (
      card !== undefined &&
      !isExiledFaceDown(card) &&
      (filter === undefined ||
        selectMatches(offBattlefieldCandidate(ctx, card, card.ownerId), filter, source))
    );
  }
  if (kind === 'cardInGraveyard') {
    // "… or exiled card with flashback you own" (Sorceress's Schemes).
    const exiled =
      spec.orExiledWithFlashback === true
        ? ctx.state.exile.find((entry) => entry.id === candidate)
        : undefined;
    if (exiled !== undefined)
      return (
        exiled.ownerId === controllerId &&
        !isExiledFaceDown(exiled) &&
        /(?:^|\n)flashback\b/i.test(exiled.oracleText)
      );
    // "Cards in graveyards can't be the targets of spells or abilities" (Ground Seal).
    if (
      gatherRuleStatics(ctx).some((entry) => entry.static.kind === 'graveyardCardsCantBeTargeted')
    )
      return false;
    const ownerSlot = spec.graveyardOwnerSlot;
    const chosenOwner = ownerSlot === undefined ? undefined : context.chosenTargets?.[ownerSlot];
    // The earlier slot may hold a permanent: its controller is the player (Goblin Welder).
    const selectedOwner =
      ctx.state.battlefield.find((permanent) => permanent.id === chosenOwner)?.controllerId ??
      chosenOwner;
    if (
      ownerSlot !== undefined &&
      selectedOwner === undefined &&
      context.phase !== 'preview' &&
      context.phase !== undefined
    )
      return false;
    const ownerScope = spec.graveyardOwnerScope ?? 'controller';
    return ctx.state.players.some((player) => {
      if (player.hasLost) return false;
      // "For each opponent, … from that player's graveyard": one slot for each of them.
      if (spec.controllerPlayer !== undefined && player.id !== spec.controllerPlayer) return false;
      if (ownerSlot !== undefined && selectedOwner !== undefined) {
        if (player.id !== selectedOwner) return false;
      } else if (ownerSlot === undefined) {
        switch (ownerScope) {
          case 'controller':
            if (player.id !== controllerId) return false;
            break;
          case 'opponent':
            if (player.id === controllerId) return false;
            break;
          case 'eventPlayer':
            if (player.id !== eventPlayerId) return false;
            break;
          case 'any':
            break;
          default:
            return assertNever(ownerScope, 'graveyard owner');
        }
      }
      if (player.poisonCounters < (spec.ownerPoisonAtLeast ?? 0)) return false;
      const card = player.graveyard.find((card) => card.id === candidate);
      return (
        card !== undefined &&
        (filter === undefined ||
          selectMatches(graveyardCandidate(ctx, card, player.id), filter, source))
      );
    });
  }
  if (kind === 'commanderInCommandZone') {
    return ctx.state.players.some(
      (player) =>
        player.id === controllerId &&
        !player.hasLost &&
        player.commandZone.some((card) => card.id === candidate && card.isCommander),
    );
  }
  if (
    kind === 'stackObject' ||
    kind === 'spell' ||
    kind === 'noncreatureSpell' ||
    isSpellOrPermanentKind(kind)
  ) {
    const entry = ctx.state.stack.find((entry) => entry.id === candidate);
    if (entry !== undefined) {
      // CR 115.5: a proposed spell cannot target itself during announcement.
      if (entry.kind === 'spell' && entry.sourceCardId === context.sourceCardId) return false;
      if (!matchesController(entry.controllerId)) return false;
      if (kind !== 'stackObject' && entry.kind !== 'spell') return false;
      if (kind === 'noncreatureSpell' && isCreatureSpell(ctx, entry)) return false;
      // Only a copy of a spell is a spell that wasn't cast (CR 707.10).
      if (spec.spellWasntCast === true && entry.card !== null) return false;
      if (spec.targetsOnePermanentOrPlayer === true) {
        const [only, ...others] = new Set(spellTargetOccurrences(entry).map(({ id }) => id));
        if (
          only === undefined ||
          others.length > 0 ||
          !(
            findPermanent(ctx, only) !== undefined ||
            ctx.state.players.some((player) => player.id === only)
          )
        )
          return false;
      }
      if (spec.spellHasSingleTarget === true && spellTargetOccurrences(entry).length !== 1)
        return false;
      if (
        spec.stackKind !== undefined &&
        (spec.stackKind === 'ability' ? entry.kind === 'spell' : entry.kind !== spec.stackKind) &&
        !(
          spec.orSpell !== undefined &&
          entry.kind === 'spell' &&
          spellMatchesSelector(ctx, entry, spec.orSpell, controllerId)
        )
      )
        return false;
      if (spec.stackSource !== undefined && entry.kind !== 'spell') {
        const from = findPermanent(ctx, entry.sourceId);
        const matches =
          from !== undefined
            ? matchesSelector(ctx, from, spec.stackSource, source)
            : selectMatches(
                entry.sourceFacts?.candidate ?? departedSourceCandidate(ctx, entry),
                spec.stackSource,
                source,
              );
        if (!matches) return false;
      }
      if (spec.spellTargets !== undefined) {
        const targeted = [...entry.targets, ...Object.values(entry.countTargets ?? {}).flat()];
        const qualifies = (id: ObjectId): boolean => {
          if (spec.spellTargets === 'youOrYourPermanent' && id === controllerId) return true;
          const permanent = findPermanent(ctx, id);
          if (permanent === undefined) return false;
          return spec.spellTargets === 'youOrYourPermanent'
            ? permanent.controllerId === controllerId
            : computeCharacteristics(ctx, permanent).types.includes('Creature');
        };
        if (!targeted.some((id) => id !== null && qualifies(id))) return false;
      }
      if (spec.spellTargetsOnePermanentOrPlayer === true) {
        const [only, ...others] = new Set(
          [...entry.targets, ...Object.values(entry.countTargets ?? {}).flat()].filter(Boolean),
        );
        if (
          only === undefined ||
          others.length > 0 ||
          (findPermanent(ctx, only) === undefined &&
            !ctx.state.players.some((player) => (player.id as string) === only))
        )
          return false;
      }
      if (spec.stackTargetsYouOrCreatureYouControl === true) {
        const targets = [...entry.targets, ...Object.values(entry.countTargets ?? {}).flat()];
        if (
          !targets.some(
            (id) =>
              id === controllerId ||
              ctx.state.battlefield.some(
                (permanent) =>
                  permanent.id === id &&
                  permanent.controllerId === controllerId &&
                  computeCharacteristics(ctx, permanent).types.includes('Creature'),
              ),
          )
        )
          return false;
      }
      if (spec.spellTargetsPermanentYouControl === true) {
        const targets = [...entry.targets, ...Object.values(entry.countTargets ?? {}).flat()];
        if (
          !targets.some((id) =>
            ctx.state.battlefield.some(
              (permanent) => permanent.id === id && permanent.controllerId === controllerId,
            ),
          )
        )
          return false;
      }
      return (
        filter === undefined ||
        (entry.kind === 'spell' && spellMatchesSelector(ctx, entry, filter, controllerId))
      );
    }
    if (!isSpellOrPermanentKind(kind)) return false;
  }
  const player = ctx.state.players.find((player) => player.id === candidate);
  if (player !== undefined) {
    return (
      (kind === 'player' || kind === 'anyTarget' || kind === 'playerOrPlaneswalker') &&
      !player.hasLost &&
      (context.targeting === false || !playerProtectedFromSourceOf(ctx, player.id, controllerId)) &&
      !(
        context.targeting !== false &&
        player.id !== controllerId &&
        (ctx.state.playerHexproofTurn?.[player.id] === ctx.state.turnNumber ||
          playerHasHexproofStatic(ctx, player.id)) &&
        !hexproofIgnored(ctx, controllerId, { player: player.id })
      ) &&
      (context.targeting === false ||
        !colorsStopTargeting(
          ctx,
          { player: player.id },
          controllerId,
          context.sourceTraits,
          context.sourceKind,
        )) &&
      matchesController(player.id) &&
      (spec.notEventPlayer !== true || player.id !== eventPlayerId) &&
      (spec.controlsMoreThanEventPlayer === undefined ||
        (eventPlayerId !== undefined &&
          controlledCount(ctx, player.id, spec.controlsMoreThanEventPlayer) >
            controlledCount(ctx, eventPlayerId, spec.controlsMoreThanEventPlayer))) &&
      (spec.dealtCombatDamageBySource !== true ||
        (context.sourceCardId !== undefined &&
          ctx.state.combatDamagePlayersBySource[context.sourceCardId]?.includes(player.id) ===
            true)) &&
      (filter === undefined ||
        (playerFilterAlwaysTrue(filter) && playerMatchesFilter(ctx, player.id, filter)))
    );
  }
  const permanent = findPermanent(ctx, candidate);
  if (
    permanent === undefined ||
    !permanentMatchesKind(ctx, permanent, kind) ||
    !matchesController(permanent.controllerId)
  )
    return false;
  if (spec.controllerDamagedBy !== undefined) {
    const { by, atLeast } = spec.controllerDamagedBy;
    const dealers = (ctx.state.turnHistory?.combatDamagers ?? []).filter(
      ({ playerId, dealer }) =>
        playerId === permanent.controllerId &&
        selectMatches(dealer, by, { cardId: context.sourceCardId ?? '', controllerId }),
    );
    if (new Set(dealers.map(({ objectId }) => objectId)).size < atLeast) return false;
  }
  // "Untapped" / "tapped" (CR 608.2b: re-checked on resolution through the same predicate).
  if (spec.tapState !== undefined && (spec.tapState === 'tapped') !== permanent.tapped)
    return false;
  if (context.targeting !== false) {
    if (hasKeyword(ctx, permanent, 'shroud')) return false;
    // "Creatures you control can't be the targets of spells or abilities your opponents control
    // this turn" (Veilstone Amulet): no keyword, so nothing that ignores hexproof gets past it.
    if (
      permanent.controllerId !== controllerId &&
      ctx.state.creaturesUntargetableTurn?.[permanent.controllerId] === ctx.state.turnNumber &&
      computeCharacteristics(ctx, permanent).types.includes('Creature')
    )
      return false;
    if (
      permanent.controllerId !== controllerId &&
      hasKeyword(ctx, permanent, 'hexproof') &&
      !hexproofIgnored(ctx, controllerId, { player: permanent.controllerId, permanent })
    )
      return false;
    if (hostCantBeTargetedBy(ctx, permanent, controllerId)) return false;
    if (
      colorsStopTargeting(
        ctx,
        { player: permanent.controllerId, permanent },
        controllerId,
        context.sourceTraits,
        context.sourceKind,
      )
    )
      return false;
    // An unknown targeting object might be an ability, so it is refused (CR 115.1).
    if (
      permanent.controllerId !== controllerId &&
      context.sourceKind !== 'spell' &&
      cantBeTargetedByOpponentAbilities(ctx, permanent)
    )
      return false;
    if (
      context.sourceTraits !== undefined &&
      hasProtectionFrom(ctx, permanent, context.sourceTraits)
    )
      return false;
  }
  return filter === undefined || matchesSelector(ctx, permanent, filter, source);
}

function controlledCount(ctx: GameContext, playerId: PlayerId, selector: Selector): number {
  return ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === playerId &&
      matchesSelector(ctx, perm, selector, { cardId: '', controllerId: playerId }),
  ).length;
}

export function targetCandidates(
  ctx: GameContext,
  spec: TargetKind | TargetSpec,
  context: TargetContext,
): ObjectId[] {
  // Reads only: one layer digest serves every candidate's checks (`withReadScope`).
  return withReadScope(ctx, () =>
    [
      ...targetDomainCandidates(ctx, typeof spec === 'string' ? spec : spec.kind),
      ...(typeof spec !== 'string' && spec.orExiledWithFlashback === true
        ? ctx.state.exile.map((card) => card.id)
        : []),
    ].filter((candidate) => targetIsLegal(ctx, spec, candidate, context)),
  );
}

/**
 * Does a permanent match a target kind, by its COMPUTED types (ADR 0007) — an animated
 * Mutavault is a legal "target creature" while a Blood-Mooned land is not a legal "target
 * artifact". Shared by option generation and the CR 608.2b re-check at resolution so the two
 * cannot drift.
 */
export function permanentMatchesKind(
  ctx: GameContext,
  perm: EnginePermanent,
  kind: TargetKind,
): boolean {
  const types = computeCharacteristics(ctx, perm).types;
  switch (kind) {
    case 'creature':
    case 'creatureOrCreatureCard':
    case 'spellOrCreature':
      return types.includes('Creature');
    case 'artifact':
      return types.includes('Artifact');
    case 'enchantment':
      return types.includes('Enchantment');
    case 'land':
      return types.includes('Land');
    case 'planeswalker':
      return types.includes('Planeswalker');
    case 'artifactOrEnchantment':
      return types.includes('Artifact') || types.includes('Enchantment');
    case 'artifactEnchantmentOrPlaneswalker':
      return (
        types.includes('Artifact') ||
        types.includes('Enchantment') ||
        types.includes('Planeswalker')
      );
    case 'nonlandPermanent':
    case 'spellOrNonlandPermanent':
    case 'spellNonlandPermanentOrGraveyardCard':
      return !types.includes('Land');
    case 'permanent':
    case 'spellOrPermanent':
      return true;
    case 'anyTarget':
      // CR 115.4: "any target" is a creature, player, planeswalker, or battle.
      return (
        types.includes('Creature') || types.includes('Planeswalker') || types.includes('Battle')
      );
    case 'playerOrPlaneswalker':
      return types.includes('Planeswalker');
    case 'player':
    case 'spell':
    case 'stackObject':
    case 'cardInGraveyard':
    case 'cardInExile':
    case 'noncreatureSpell':
    case 'commanderInCommandZone':
      return false;

    default:
      assertNever(kind, 'permanent target kind');
  }
}

/**
 * Does the object a stack `spell` entry is casting have the Creature type? Shared by
 * `computeTargetOptions` and `isTargetStillLegal` (`effects/resolve.ts`) so "noncreature spell"
 * cannot drift between offering a target and rechecking it at resolution — the same reason
 * `permanentMatchesKind` is shared for battlefield kinds.
 */
export function isCreatureSpell(ctx: GameContext, entry: EngineStackObject): boolean {
  const def = spellDefinitionOf(ctx, entry);
  return def.types.includes('Creature');
}

/** Legal target object-ids (or player ids) for one target slot, from `caster`'s seat. */
/** Match a stack spell against a printed-characteristic selector. */
export function spellMatchesSelector(
  ctx: GameContext,
  entry: EngineStackObject,
  selector: import('../cards/selector').Selector,
  casterId: PlayerId,
): boolean {
  const def = spellDefinitionOf(ctx, entry);
  const candidate: SelectorCandidate = {
    cardId: entry.sourceCardId,
    controllerId: entry.controllerId,
    types: offBattlefieldTypes(ctx, def.types, entry.controllerId),
    supertypes: def.supertypes,
    subtypes: offBattlefieldSubtypes(ctx, def, entry.controllerId),
    colors: def.colors,
    power: def.power ?? 0,
    keywords: def.keywords,
    manaValue: spellManaValue(def, entry.announcedX),
    isToken: false,
    enteredThisTurn: false,
    isCommander: entry.isCommanderCast,
  };
  return selectMatches(candidate, selector, { cardId: '', controllerId: casterId });
}
/**
 * A count slot's remaining candidates under what the slot asks of its targets together: each must
 * fit within what the already-picked permanents leave of its `totalManaValueAtMost` budget (Kairi),
 * share a creature type with all of them under `shareCreatureType` (Secret Tunnel), and have a
 * controller of its own under `differentControllers` (Run Away Together). Without any,
 * `candidates` is returned unchanged.
 */
export function withinGroupLimits(
  ctx: GameContext,
  spec: TargetSpec,
  picked: readonly ObjectId[],
  candidates: ObjectId[],
): ObjectId[] {
  if (spec.shareCreatureType === true)
    return candidates.filter((id) => shareACreatureType(ctx, [...picked, id]));
  if (spec.differentControllers === true)
    return candidates.filter((id) => haveDifferentControllers(ctx, [...picked, id]));
  if (spec.differentOwners === true || spec.sameOwner === true) {
    const ownerOf = (id: ObjectId): PlayerId | undefined =>
      ctx.state.players.find((player) => player.graveyard.some((card) => card.id === id))?.id;
    const taken = new Set(picked.map(ownerOf));
    if (spec.sameOwner === true)
      return candidates.filter((id) => taken.size === 0 || taken.has(ownerOf(id)));
    return candidates.filter((id) => !taken.has(ownerOf(id)));
  }
  if (spec.differentNames === true)
    return candidates.filter((id) => haveDifferentNames(ctx, [...picked, id]));
  if (spec.differentManaValues === true) {
    const taken = new Set(picked.map((id) => targetManaValue(ctx, id)));
    return candidates.filter((id) => !taken.has(targetManaValue(ctx, id)));
  }
  if (spec.sharePermanentType === true)
    return candidates.filter((id) => shareAPermanentType(ctx, [...picked, id]));
  if (spec.equalToughness === true)
    return candidates.filter((id) => haveEqualToughness(ctx, [...picked, id]));
  if (spec.totalPowerAtMost !== undefined) {
    const left = spec.totalPowerAtMost - picked.reduce((sum, id) => sum + targetPower(ctx, id), 0);
    // A creature with negative power makes room for others, so the total is what counts.
    return candidates.filter((id) => targetPower(ctx, id) <= left);
  }
  const budget = spec.totalManaValueAtMost;
  if (budget === undefined) return candidates;
  const manaValue = (id: ObjectId): number => targetManaValue(ctx, id);
  const spent = picked.reduce((total, id) => total + manaValue(id), 0);
  return candidates.filter((id) => manaValue(id) <= budget - spent);
}

/**
 * Of a count slot's remaining candidates, the ones that leave a way to reach its minimum: under
 * `shareCreatureType`, one creature type must be on the picked permanents, on the candidate and on
 * enough of the others. An ability none of whose candidates do can't be activated (CR 602.2b).
 */
export function completingGroup(
  ctx: GameContext,
  spec: TargetSpec,
  picked: readonly ObjectId[],
  candidates: readonly ObjectId[],
): ObjectId[] {
  const minimum = spec.count?.min ?? 1;
  if (spec.differentControllers === true) {
    const controllers = new Set(candidates.map((id) => controllerOfPermanent(ctx, id)));
    return picked.length + controllers.size >= minimum ? [...candidates] : [];
  }
  if (spec.sharePermanentType === true && picked.length === 0 && minimum > 1)
    return candidates.filter((id) =>
      candidates.some((other) => other !== id && shareAPermanentType(ctx, [id, other])),
    );
  if (spec.shareCreatureType !== true || minimum <= 1) return [...candidates];
  const typesOf = new Map(
    [...picked, ...candidates].map((id) => [id, new Set(creatureTypesOf(ctx, id))]),
  );
  const has = (id: ObjectId, type: string): boolean => typesOf.get(id)?.has(type) === true;
  return candidates.filter((id) =>
    [...(typesOf.get(id) ?? [])].some(
      (type) =>
        picked.every((other) => has(other, type)) &&
        picked.length + candidates.filter((other) => has(other, type)).length >= minimum,
    ),
  );
}

function creatureTypesOf(ctx: GameContext, id: ObjectId): string[] {
  const permanent = ctx.state.battlefield.find((candidate) => candidate.id === id);
  if (permanent === undefined) return [];
  return computeCharacteristics(ctx, permanent).subtypes.filter((type) =>
    CREATURE_TYPES.includes(type),
  );
}

/** How many different players control these permanents. */
export function controllersOf(ctx: GameContext, ids: readonly ObjectId[]): number {
  return new Set(ids.map((id) => controllerOfPermanent(ctx, id))).size;
}

function controllerOfPermanent(ctx: GameContext, id: ObjectId): PlayerId | undefined {
  return ctx.state.battlefield.find((candidate) => candidate.id === id)?.controllerId;
}

/** Whether no two of these permanents have the same controller. */
export function haveDifferentControllers(ctx: GameContext, ids: readonly ObjectId[]): boolean {
  return new Set(ids.map((id) => controllerOfPermanent(ctx, id))).size === ids.length;
}

/** "With different names": no name is shared, and a nameless card shares none (CR 201.2b). */
const PERMANENT_TYPES: ReadonlySet<string> = new Set([
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Land',
  'Planeswalker',
]);

/** Whether some permanent type (CR 110.4) is on all of these permanents. */
export function shareAPermanentType(ctx: GameContext, ids: readonly ObjectId[]): boolean {
  const [first, ...rest] = ids.map((id) => {
    const perm = ctx.state.battlefield.find((candidate) => candidate.id === id);
    return perm === undefined
      ? []
      : computeCharacteristics(ctx, perm).types.filter((type) => PERMANENT_TYPES.has(type));
  });
  return first === undefined || first.some((type) => rest.every((types) => types.includes(type)));
}

/** Whether these cards or permanents all have different names; one with no name shares none. */
export function haveDifferentNames(ctx: GameContext, ids: readonly ObjectId[]): boolean {
  const names = ids.flatMap((id) => {
    const name =
      ctx.state.battlefield.find((perm) => perm.id === id)?.name ??
      graveyardCardOf(ctx, id)?.name ??
      '';
    return name === '' ? [] : [name];
  });
  return new Set(names).size === names.length;
}

/** "With equal toughness" (V.A.T.S.), as the creatures are now. */
export function haveEqualToughness(ctx: GameContext, ids: readonly ObjectId[]): boolean {
  const toughness = ids.map((id) => {
    const perm = ctx.state.battlefield.find((candidate) => candidate.id === id);
    return perm === undefined ? undefined : effectivePT(ctx, perm).toughness;
  });
  return new Set(toughness).size <= 1;
}

/** A target's power: a permanent's current one, or a graveyard card's (CR 208.2a). */
export function targetPower(ctx: GameContext, id: ObjectId): number {
  const perm = ctx.state.battlefield.find((candidate) => candidate.id === id);
  if (perm !== undefined) return effectivePT(ctx, perm).power;
  const card = graveyardCardOf(ctx, id);
  return card === undefined ? 0 : (cardZoneCandidate(ctx, card, card.ownerId).power ?? 0);
}

function graveyardCardOf(ctx: GameContext, id: ObjectId): EngineCardObject | undefined {
  return ctx.state.players
    .flatMap((player) => player.graveyard)
    .find((candidate) => candidate.id === id);
}

/** Whether one creature type is on every one of these permanents (CR 205.3m, 702.73a). */
export function shareACreatureType(ctx: GameContext, ids: readonly ObjectId[]): boolean {
  const [first, ...rest] = ids.map((id) => creatureTypesOf(ctx, id));
  return first !== undefined && first.some((type) => rest.every((others) => others.includes(type)));
}

/**
 * A budgeted target's mana value: a permanent's current one, or a graveyard card's printed one
 * (The War in Heaven's "creature cards with total mana value 8 or less in your graveyard").
 */
export function targetManaValue(ctx: GameContext, id: ObjectId): number {
  const perm = ctx.state.battlefield.find((candidate) => candidate.id === id);
  if (perm !== undefined) return permanentManaValue(ctx, perm);
  for (const player of ctx.state.players) {
    const card = player.graveyard.find((candidate) => candidate.id === id);
    if (card !== undefined) return cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0;
  }
  return 0;
}

/** A permanent's current mana value, as targeting and budgets read it. */
export function permanentManaValue(ctx: GameContext, perm: EnginePermanent): number {
  return candidateOf(ctx, perm, computeCharacteristics(ctx, perm)).manaValue ?? 0;
}
