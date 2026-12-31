import { mostSharingCreatureType } from './trigger-forms';
import { eventObjectFacts, sourceObjectFacts, targetObjectFacts } from '../cards/source-identity';
import { counterCount } from '../state/counters';
import { assertNever } from '../utils/assert-never';
import { EngineInvariantError } from '../errors';
import type { PlayerId } from '@mtg/shared';
import type { ScopeField } from '../cards/scope-contracts';
/**
 * Resolution-time `Value` evaluation — the half that reads *current* characteristics.
 *
 * Separate from `cards/value.ts` on purpose: this module calls `selectPermanents` and
 * `effectivePT`, both of which run the CR 613 layer pass. That is safe here because effects
 * resolve after the pass has finished, and unsafe inside the pass itself, which is why the
 * layer engine keeps its own narrower evaluator. See the comment in `cards/value.ts`.
 */

import { evaluateCondition } from '../cards/condition';
import {
  cardsInCountedZone,
  combined,
  halfOf,
  powerOfTwo,
  lifeBelowStarting,
  turnTally,
  type Value,
  type ValueScope,
} from '../cards/value';
import {
  assertNumericReference,
  cardTypesInAllGraveyards,
  cardTypesInOpponentsGraveyards,
  devotionTo,
  isCountedAttachment,
} from '../cards/value';
import { CREATURE_TYPES } from '../cards/creature-types';
import type { Selector, SelectorSource } from '../cards/selector';
import { selectMatches, tappedState } from '../cards/selector';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import {
  computeCharacteristics,
  greatestNoncreatureManaValue,
  selectPermanents,
} from './continuous';
import {
  cardZoneCandidate,
  effectivePT,
  getDefByOracleId,
  opponentsOf,
  spellDefinitionOf,
} from '../state/queries';
import { spellManaValue } from '../state/objects';
import { permanentManaValue } from '../targets/legality';

/**
 * Whether a permanent the scope's controller controls has the greatest `stat` among every
 * permanent on the battlefield matching `selector`, ties included (`controlsGreatest`).
 */
export function controlsGreatestStat(
  ctx: GameContext,
  scope: ValueScope,
  selector: Selector,
  stat: 'power' | 'toughness' | 'manaValue',
): boolean {
  const statOf = (perm: EnginePermanent): number =>
    stat === 'manaValue' ? permanentManaValue(ctx, perm) : effectivePT(ctx, perm)[stat];
  const matched = scopedPermanents(ctx, scope, selector, 'all');
  if (matched.length === 0) return false;
  const greatest = Math.max(...matched.map(statOf));
  return matched.some(
    (perm) => perm.controllerId === scope.controllerId && statOf(perm) === greatest,
  );
}

/** The five basic land types (CR 305.6); Wastes is a land type but not a basic one. */
const BASIC_LAND_TYPES: readonly string[] = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];

function scopedPermanents(
  ctx: GameContext,
  scope: ValueScope,
  selector: Selector,
  who: 'you' | 'opponents' | 'all',
): EnginePermanent[] {
  const cardId = scope.sourceCardId ?? '';
  // "Creatures you control of the chosen type" (Banner of Kinship) asks what the source chose.
  const chosenOption = ctx.state.battlefield.find((perm) => perm.cardId === cardId)?.chosenOption;
  const source = {
    cardId,
    controllerId: scope.controllerId,
    ...(chosenOption === undefined ? {} : { chosenOption }),
    ...(scope.eventPlayerId === undefined ? {} : { eventPlayerId: scope.eventPlayerId }),
  };
  return selectPermanents(ctx, selector, source).filter((perm) => {
    if (scope.notYetEntered?.has(perm.cardId) === true) return false;
    if (who === 'you') return perm.controllerId === scope.controllerId;
    if (who === 'opponents') return perm.controllerId !== scope.controllerId;
    return true;
  });
}

/**
 * A fact the resolving ability's scope carries (ADR 0034 decision 2). Validation admits the value
 * only where a trigger head, cast path or cost provides the field, so an absent one is an engine
 * bug, not a zero.
 */
function scopeFact(
  scope: ValueScope,
  field: Exclude<
    ScopeField,
    'destroyedThisWay' | 'exiledThisWay' | 'discardedThisWay' | 'costObject'
  >,
): number {
  const fact = scope[field];
  if (fact === undefined)
    throw new EngineInvariantError(
      `values.${field}`,
      `the ${field} value was read from a scope that does not carry it`,
    );
  return fact;
}

/** The mana values of the commanders in `cardIds` that are neither permanents nor in a command zone. */
function commanderManaValuesElsewhere(ctx: GameContext, cardIds: ReadonlySet<string>): number[] {
  const cards = [
    ...ctx.state.players.flatMap((player) => [
      ...player.hand,
      ...player.library,
      ...player.graveyard,
    ]),
    ...ctx.state.exile,
  ].filter((card) => cardIds.has(card.cardId));
  const spells = ctx.state.stack.filter(
    (entry) => entry.kind === 'spell' && cardIds.has(entry.sourceCardId),
  );
  return [
    ...cards.map((card) => cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0),
    ...spells.map((spell) => spellManaValue(spellDefinitionOf(ctx, spell), spell.announcedX)),
  ];
}

/** Evaluate any `Value` in the context of a resolving spell or ability. */
export function evaluateValueIn(ctx: GameContext, value: Value, scope: ValueScope): number {
  switch (value.kind) {
    case 'const':
      return value.n;
    case 'plus':
      return evaluateValueIn(ctx, value.of, scope) + value.n;
    case 'minus':
      return Math.max(0, evaluateValueIn(ctx, value.of, scope) - value.n);
    case 'negate':
      return -evaluateValueIn(ctx, value.of, scope);
    case 'ifCondition':
      // "If X is 6 or more" of a spell still being announced: its X is only in this scope.
      if (
        value.condition.kind === 'announcedXAtLeast' &&
        scope.x !== undefined &&
        !ctx.state.battlefield.some((perm) => perm.cardId === scope.sourceCardId)
      )
        return scope.x >= value.condition.n ? evaluateValueIn(ctx, value.of, scope) : 0;
      return evaluateCondition(ctx, value.condition, {
        cardId: scope.sourceCardId ?? '',
        controllerId: scope.controllerId,
        ...(scope.sourceObjectId === undefined ? {} : { objectId: scope.sourceObjectId }),
        ...(scope.sourceCastState === undefined ? {} : { sourceCastState: scope.sourceCastState }),
      })
        ? evaluateValueIn(ctx, value.of, scope)
        : 0;
    case 'times':
      return evaluateValueIn(ctx, value.of, scope) * value.n;
    case 'sum':
      return combined(
        evaluateValueIn(ctx, value.of, scope),
        evaluateValueIn(ctx, value.addend, scope),
        value.how,
      );
    case 'opponentsWithLife': {
      const life = ctx.state.players.find((p) => p.id === scope.controllerId)?.life ?? 0;
      return opponentsOf(ctx, scope.controllerId).filter((player) =>
        value.than === 'more' ? player.life > life : player.life < life,
      ).length;
    }
    case 'eventPlayerCounters':
      return (
        ctx.state.players.find((p) => p.id === scope.eventPlayerId)?.counters?.[value.counter] ?? 0
      );
    case 'discardedThisWay': {
      const discarded = scope.discardedThisWay;
      if (discarded === undefined)
        throw new EngineInvariantError(
          'values.discardedThisWay',
          'the discardedThisWay value was read from a scope that does not carry it',
        );
      return value.measure === 'cardTypes'
        ? new Set(discarded.flatMap((fact) => fact.types)).size
        : value.measure === 'ofType'
          ? discarded.filter((fact) => fact.types.includes(value.type ?? '')).length
          : Math.max(0, ...discarded.map((fact) => fact.manaValue));
    }
    case 'turnTally':
      return turnTally(ctx, value.tally, scope.controllerId as PlayerId);
    case 'plusCountersYouPutOnYours':
      return ctx.state.turnHistory?.plusCountersOnOwnCreatures?.[scope.controllerId] ?? 0;
    case 'cardsDiscardedThisTurn':
      return (
        ctx.state.players.find((p) => p.id === scope.controllerId)?.discardedCardsThisTurn ?? 0
      );
    case 'half':
      return halfOf(evaluateValueIn(ctx, value.of, scope), value.round, value.by);
    case 'powerOfTwo':
      return powerOfTwo(evaluateValueIn(ctx, value.of, scope));
    case 'cardTypesInAllGraveyards':
      return cardTypesInAllGraveyards(ctx);
    case 'countPermanents':
      return scopedPermanents(ctx, scope, value.selector, value.scope).length;
    case 'countTappedPermanents':
      return scopedPermanents(ctx, scope, value.selector, value.scope).filter((permanent) =>
        tappedState(permanent),
      ).length;
    case 'countPermanentsControlledByTarget': {
      const targetId =
        typeof value.target === 'number'
          ? scope.targets?.[value.target]
          : value.target === 'eventPlayer'
            ? scope.eventPlayerId
            : undefined;
      if (targetId === undefined) return 0;
      const source = { cardId: scope.sourceCardId ?? '', controllerId: scope.controllerId };
      return selectPermanents(ctx, value.selector, source).filter(
        (permanent) => permanent.controllerId === targetId,
      ).length;
    }
    case 'aurasYouControlAttachedToCreatures':
      return ctx.state.battlefield.filter((permanent) => {
        if (permanent.controllerId !== scope.controllerId || permanent.attachedTo === null) {
          return false;
        }
        if (!computeCharacteristics(ctx, permanent).subtypes.includes('Aura')) return false;
        const attached = ctx.state.battlefield.find(
          (candidate) => candidate.id === permanent.attachedTo,
        );
        return (
          attached !== undefined && computeCharacteristics(ctx, attached).types.includes('Creature')
        );
      }).length;
    case 'aurasAttachedToSource': {
      const source = ctx.state.battlefield.find((perm) => perm.cardId === scope.sourceCardId);
      const hostId = value.host === 'attachedTo' ? source?.attachedTo : source?.id;
      if (hostId === undefined || hostId === null) return 0;
      return ctx.state.battlefield.filter(
        (perm) =>
          perm.attachedTo === hostId &&
          perm.id !== value.exceptId &&
          isCountedAttachment(value, computeCharacteristics(ctx, perm).subtypes),
      ).length;
    }
    case 'countCardsInZone': {
      const source = { cardId: scope.sourceCardId ?? '', controllerId: scope.controllerId };
      let count = 0;
      for (const player of ctx.state.players) {
        if (player.hasLost) continue;
        if (value.owner === 'you' && player.id !== scope.controllerId) continue;
        if (value.owner === 'opponents' && player.id === scope.controllerId) continue;
        if (value.owner === 'eventPlayer' && player.id !== scope.eventPlayerId) continue;
        for (const card of cardsInCountedZone(ctx, player, value.zone)) {
          if (selectMatches(cardZoneCandidate(ctx, card, player.id), value.selector, source)) {
            count++;
          }
        }
      }
      return count;
    }
    case 'cardTypesInYourGraveyard':
      return cardTypesInAllGraveyards(ctx, scope.controllerId);
    case 'manaValuesInYourGraveyard':
      // A land's mana value is 0, a value like any other (CR 202.3a).
      return new Set(
        (ctx.state.players.find((player) => player.id === scope.controllerId)?.graveyard ?? []).map(
          (card) => spellManaValue(getDefByOracleId(ctx, card.oracleId, card.name), undefined),
        ),
      ).size;
    case 'cardTypesInOpponentsGraveyards':
      return cardTypesInOpponentsGraveyards(ctx, scope.controllerId);
    case 'colorsAmongPermanents':
    case 'colorsAmongPermanentsAndSpellsCastThisTurn': {
      const colors = new Set<string>();
      for (const perm of ctx.state.battlefield) {
        if (perm.controllerId !== scope.controllerId) continue;
        for (const color of computeCharacteristics(ctx, perm).colors) colors.add(color);
      }
      if (value.kind === 'colorsAmongPermanentsAndSpellsCastThisTurn') {
        const caster = ctx.state.players.find((player) => player.id === scope.controllerId);
        for (const record of caster?.spellsCastThisTurnRecords ?? [])
          for (const color of record.candidate.colors) colors.add(color);
      }
      return colors.size;
    }
    case 'basicLandTypesAmongLandsYouControl': {
      const basicTypes = new Set<string>();
      for (const perm of ctx.state.battlefield) {
        if (perm.controllerId !== scope.controllerId) continue;
        const chars = computeCharacteristics(ctx, perm);
        if (!chars.types.includes('Land')) continue;
        for (const subtype of chars.subtypes)
          if (BASIC_LAND_TYPES.includes(subtype)) basicTypes.add(subtype);
      }
      return basicTypes.size;
    }
    case 'devotionTo':
      return devotionTo(
        ctx,
        scope.controllerId,
        value.and === undefined ? value.color : [value.color, value.and],
      );
    case 'countOpponents':
      // Opponents still in the game (CR 102.2/800.4a) — an eliminated player is no one's opponent.
      return opponentsOf(ctx, scope.controllerId).length;
    case 'greatestToughnessAmong':
      return scopedPermanents(ctx, scope, value.selector, value.scope).reduce(
        (best, perm) => Math.max(best, effectivePT(ctx, perm).toughness),
        0,
      );
    case 'greatestPowerInYourGraveyard':
      return greatestPowerInGraveyard(
        ctx,
        value.selector,
        { cardId: scope.sourceCardId ?? '', controllerId: scope.controllerId },
        (power, card) =>
          evaluateValueIn(ctx, power, {
            controllerId: scope.controllerId,
            sourceCardId: card.cardId,
          }),
      );
    case 'lifeBelowStarting':
      return lifeBelowStarting(ctx, scope.controllerId);
    case 'greatestPowerAmong':
      if (value.ofEvent === true) return Math.max(0, ...eventGroupPowers(ctx, scope));
      return scopedPermanents(ctx, scope, value.selector, value.scope).reduce(
        (best, perm) => Math.max(best, effectivePT(ctx, perm).power),
        0,
      );
    case 'differentAmong': {
      const group = scopedPermanents(ctx, scope, value.selector, value.scope);
      return new Set<number | string>(
        value.by === 'power'
          ? group.map((perm) => effectivePT(ctx, perm).power)
          : value.by === 'manaValue'
            ? group.map((perm) => permanentManaValue(ctx, perm))
            : value.by === 'creatureType'
              ? group.flatMap((perm) =>
                  computeCharacteristics(ctx, perm).subtypes.filter((subtype) =>
                    CREATURE_TYPES.includes(subtype),
                  ),
                )
              : // A face-down permanent has no name (CR 708.2a), and so none in common (CR 201.2b).
                group.filter((perm) => !perm.faceDown).map((perm) => perm.name),
      ).size;
    }
    case 'countersAmong': {
      const tally = (counters: Readonly<Record<string, number>>): number =>
        value.counter === undefined
          ? Object.values(counters).reduce((sum, n) => sum + Math.max(0, n), 0)
          : counterCount(counters, value.counter);
      const onPermanents = scopedPermanents(ctx, scope, value.selector, value.scope).reduce(
        (sum, perm) => sum + tally(perm.counters),
        0,
      );
      return value.players === true
        ? onPermanents +
            ctx.state.players.reduce(
              (sum, p) => sum + p.energy + p.poisonCounters + tally(p.counters),
              0,
            )
        : onPermanents;
    }
    case 'poisonCountersOfOpponents':
      return opponentsOf(ctx, scope.controllerId).reduce(
        (total, opponent) => total + opponent.poisonCounters,
        0,
      );
    case 'poisonCountersOfEventPlayer':
      return (
        ctx.state.players.find((player) => player.id === scope.eventPlayerId)?.poisonCounters ?? 0
      );
    case 'opponentsWithCardsInHand': {
      const yours = ctx.state.players.find((player) => player.id === scope.controllerId)?.hand;
      const least = value.n ?? (yours?.length ?? 0) + 1;
      return opponentsOf(ctx, scope.controllerId).filter(
        (opponent) => opponent.hand.length >= least,
      ).length;
    }
    case 'greatestNoncreatureManaValueYouControlOrInGraveyard':
      return greatestNoncreatureManaValue(
        ctx,
        scope.controllerId,
        ctx.state.battlefield.map((perm) => ({
          perm,
          types: computeCharacteristics(ctx, perm).types,
        })),
      );
    case 'greatestManaValueAmong':
      return scopedPermanents(ctx, scope, value.selector, value.scope).reduce(
        (best, perm) =>
          Math.max(
            best,
            spellManaValue(getDefByOracleId(ctx, perm.oracleId, perm.name), undefined),
          ),
        0,
      );
    case 'totalPowerAmong':
      if (value.ofEvent === true)
        return eventGroupPowers(ctx, scope).reduce((total, power) => total + power, 0);
      return scopedPermanents(ctx, scope, value.selector, value.scope).reduce(
        (total, perm) => total + effectivePT(ctx, perm).power,
        0,
      );
    case 'totalPowerOfAttackers':
      return ctx.state.battlefield
        .filter((perm) => perm.attacking !== null)
        .reduce((total, perm) => total + effectivePT(ctx, perm).power, 0);
    case 'xValue':
      // A spell announced with no X is X=0 (CR 601.2b), which is a legal announcement.
      return scope.x ?? 0;
    case 'minusX':
      return Math.max(0, value.n - (scope.x ?? 0));
    case 'creaturesThatConvoked':
      return scope.sourceCastState?.convoked ?? scope.convokedByIds?.length ?? 0;
    case 'mostSharingCreatureType':
      return mostSharingCreatureType(ctx, scope.controllerId);
    case 'mostOnePlayerControls': {
      const counts = new Map<string, number>();
      for (const perm of scopedPermanents(ctx, scope, value.selector, 'all'))
        counts.set(perm.controllerId, (counts.get(perm.controllerId) ?? 0) + 1);
      return Math.max(0, ...counts.values());
    }
    case 'optionalCostCount': {
      const resolving = scope.resolvingOptionalCostCounts?.[value.mechanic];
      if (resolving !== undefined) return resolving;
      const permanent = ctx.state.battlefield.find(
        (candidate) => candidate.cardId === scope.sourceCardId,
      );
      const stackObject = ctx.state.stack.find(
        (candidate) => candidate.sourceCardId === scope.sourceCardId,
      );
      return (
        permanent?.optionalCostCounts?.[value.mechanic] ??
        stackObject?.optionalCostCounts?.[value.mechanic] ??
        0
      );
    }
    case 'damageDealt':
      return scopeFact(scope, 'damageDealt');
    case 'aurasYouControlledAttachedToTriggerObject':
      return (scope.triggerObjectFacts?.attachedAuraControllerIds ?? []).filter(
        (controllerId) => controllerId === scope.controllerId,
      ).length;
    case 'creaturesSharingTypeWithTriggerObject': {
      const kinds = (eventObjectFacts(ctx, scope)?.candidate.subtypes ?? []).filter((subtype) =>
        CREATURE_TYPES.includes(subtype),
      );
      return ctx.state.battlefield.filter((permanent) => {
        if (permanent.controllerId !== scope.controllerId) return false;
        const { types, subtypes } = computeCharacteristics(ctx, permanent);
        return types.includes('Creature') && subtypes.some((subtype) => kinds.includes(subtype));
      }).length;
    }
    case 'blockersOfTriggerObject': {
      const blocked = scope.triggerObjectId ?? scope.eventObjectId;
      return ctx.state.battlefield.filter(
        (permanent) =>
          permanent.blocking === blocked || permanent.alsoBlocking?.includes(blocked as never),
      ).length;
    }
    case 'triggerCount':
      return scopeFact(scope, 'triggerCount');
    case 'spellManaValue':
      return scopeFact(scope, 'spellManaValue');
    case 'spellColorCount':
      return scopeFact(scope, 'spellColorCount');
    case 'spellTargetCount':
      return scopeFact(scope, 'spellTargetCount');
    case 'spellPower':
      return scopeFact(scope, 'spellPower');
    case 'manaSpent':
      return scopeFact(scope, 'manaSpent');
    case 'artifactManaSpent':
      return scopeFact(scope, 'artifactManaSpent');
    case 'treasureManaSpent':
      return scopeFact(scope, 'treasureManaSpent');
    case 'snowManaSpent':
      return scopeFact(scope, 'snowManaSpent');
    case 'colorsOfManaSpent':
      return scopeFact(scope, 'colorsOfManaSpent');
    case 'blackManaSpent':
      return scopeFact(scope, 'blackManaSpent');
    case 'redManaSpent':
      return scopeFact(scope, 'redManaSpent');
    case 'desertManaSpent':
      return scopeFact(scope, 'desertManaSpent');
    case 'energyPaid':
      return scopeFact(scope, 'energyPaid');
    case 'dieRolled':
      return scopeFact(scope, 'dieRolled');
    case 'damageDealtThisWay':
      return scopeFact(scope, 'damageDealtThisWay');
    case 'excessDamageDealtThisWay':
      return scopeFact(scope, 'excessDamageDealtThisWay');
    case 'destroyedThisWay': {
      const destroyed = scope.destroyedThisWay;
      if (destroyed === undefined)
        throw new EngineInvariantError(
          'values.destroyedThisWay',
          'the destroyedThisWay value was read from a scope that does not carry it',
        );
      return destroyed.filter(
        (fact) =>
          (value.controlledByYou !== true || fact.controllerId === scope.controllerId) &&
          (value.nontoken !== true || !fact.token) &&
          (value.creature !== true || fact.creature) &&
          (value.died !== true || fact.replaced !== true),
      ).length;
    }
    case 'exiledThisWay': {
      const exiled = scope.exiledThisWay;
      if (exiled === undefined)
        throw new EngineInvariantError(
          'values.exiledThisWay',
          'the exiledThisWay value was read from a scope that does not carry it',
        );
      return exiled.filter((fact) => value.creature !== true || fact.creature).length;
    }
    case 'turnHistoryCount': {
      const source = { cardId: scope.sourceCardId ?? '', controllerId: scope.controllerId };
      return (ctx.state.turnHistory?.[value.event] ?? []).filter(
        (record) =>
          (value.who === 'yourGraveyard' ? record.ownerId : record.controllerId) ===
            scope.controllerId && selectMatches(record, value.selector, source),
      ).length;
    }
    case 'energyAvailable':
      return ctx.state.players.find((p) => p.id === scope.controllerId)?.energy ?? 0;
    case 'stationPower':
      return scopeFact(scope, 'stationPower');
    case 'sacrificedPower':
      return scopeFact(scope, 'sacrificedPower');
    case 'sacrificedToughness':
      return scopeFact(scope, 'sacrificedToughness');
    case 'sacrificedManaValue':
      return scopeFact(scope, 'sacrificedManaValue');
    case 'sacrificedLegendary':
      return scopeFact(scope, 'sacrificedLegendary');
    case 'sacrificedCardTypes':
      return scopeFact(scope, 'sacrificedCardTypes');
    case 'countersOnObject': {
      const holder = ctx.state.battlefield.find((perm) => perm.id === value.objectId);
      return holder === undefined ? 0 : counterCount(holder.counters, value.counter);
    }
    case 'countersOnSelf': {
      const facts = sourceObjectFacts(ctx, scope);
      return facts === undefined ? 0 : counterCount(facts.counters, value.counter);
    }
    case 'damageTakenBySource':
      return sourceObjectFacts(ctx, scope)?.damageTaken ?? 0;
    case 'allCountersOnSelf': {
      const facts = sourceObjectFacts(ctx, scope);
      return facts
        ? Object.values(facts.counters).reduce((total, count) => total + count, 0)
        : (scope.sourceCountersTotal ?? 0);
    }
    case 'countersOnTarget': {
      assertNumericReference(value.target);
      if (value.target === 'source') {
        const facts = sourceObjectFacts(ctx, scope);
        return facts === undefined ? 0 : counterCount(facts.counters, value.counter);
      }
      if (value.target === 'triggerObject') {
        const facts = eventObjectFacts(ctx, scope);
        return facts === undefined ? 0 : counterCount(facts.counters, value.counter);
      }
      const facts = targetObjectFacts(ctx, scope, value.target);
      return facts === undefined ? 0 : counterCount(facts.counters, value.counter);
    }
    case 'manaValueOfTarget': {
      assertNumericReference(value.target);
      if (value.target === 'source')
        return sourceObjectFacts(ctx, scope)?.manaValue ?? scope.resolvingSourceManaValue ?? 0;
      if (value.target === 'triggerObject') return eventObjectFacts(ctx, scope)?.manaValue ?? 0;
      const targetId = scope.targets?.[value.target];
      const spell = ctx.state.stack.find(
        (entry) => entry.id === targetId && entry.kind === 'spell',
      );
      if (spell !== undefined && spell.card !== null) {
        const definition = spellDefinitionOf(ctx, spell);
        return spellManaValue(definition, spell.announcedX);
      }
      // A spell this resolution already countered: its mana value on the stack (CR 608.2h).
      const counteredValue = targetId ? scope.targetSpellManaValues?.[value.target] : undefined;
      if (counteredValue !== undefined) return counteredValue;
      return (
        targetObjectFacts(ctx, scope, value.target)?.manaValue ??
        // A card targeted in a graveyard, wherever this resolution has put it (Volcanic Vision).
        scope.targetCandidates?.[value.target]?.manaValue ??
        0
      );
    }
    case 'commanderCastCount': {
      const id =
        typeof value.target === 'number' ? scope.targets?.[value.target] : scope.controllerId;
      const player = ctx.state.players.find((p) => p.id === id);
      if (!player || !player.commanderCastCount) return 0;
      return Object.values(player.commanderCastCount).reduce((sum, n) => sum + n, 0);
    }
    case 'commanderIdentityColorCount': {
      const player = ctx.state.players.find((p) => p.id === scope.controllerId);
      return player?.commanderColorIdentity.length ?? 0;
    }
    case 'greatestCommanderManaValue': {
      const player = ctx.state.players.find((p) => p.id === scope.controllerId);
      const owned = new Set(player?.commanderCardIds);
      return Math.max(
        0,
        ...ctx.state.battlefield
          .filter((perm) => owned.has(perm.cardId))
          .map((perm) => permanentManaValue(ctx, perm)),
        ...(player?.commandZone ?? [])
          .filter((card) => owned.has(card.cardId))
          .map((card) => cardZoneCandidate(ctx, card, scope.controllerId).manaValue ?? 0),
        ...(value.anyZone === true ? commanderManaValuesElsewhere(ctx, owned) : []),
      );
    }
    case 'lifeTotal': {
      if (value.scope === 'eventPlayer' && scope.eventPlayerId === undefined)
        throw new Error('event player life total has no bound event player');
      const targetPlayerId =
        value.scope === 'you' ? scope.controllerId : (scope.eventPlayerId ?? scope.controllerId);
      const player = ctx.state.players.find((p) => p.id === targetPlayerId);
      return player ? player.life : 0;
    }
    case 'countOpponentsWithFewerCreatures': {
      const myCreatures = scopedPermanents(
        ctx,
        scope,
        { kind: 'type', value: 'Creature' },
        'you',
      ).length;
      // Only players still in the game are opponents (CR 800.4a); an eliminated player with no
      // creatures left must not count as one who controls fewer.
      let count = 0;
      for (const p of opponentsOf(ctx, scope.controllerId)) {
        const oppCreatures = scopedPermanents(
          ctx,
          { ...scope, controllerId: p.id },
          { kind: 'type', value: 'Creature' },
          'you',
        ).length;
        if (oppCreatures < myCreatures) count++;
      }
      return count;
    }
    case 'timesAttackedThisTurn':
    case 'othersSharingCreatureType':
    case 'colorsOfAffected':
    case 'manaValueOfAffected':
      throw new Error(`engine bug: "${value.kind}" is read per affected object in a layer`);
    case 'cardsDrawnThisTurn':
      return ctx.state.players.find((p) => p.id === scope.controllerId)?.cardsDrawnThisTurn ?? 0;
    case 'creaturesDiedThisTurn':
      return ctx.state.creaturesDiedThisTurn;
    case 'powerOfSource':
      return sourceObjectFacts(ctx, scope)?.power ?? 0;
    case 'toughnessOfSource':
      return sourceObjectFacts(ctx, scope)?.toughness ?? 0;
    case 'damageDealtToTargetThisTurn': {
      const targetId = typeof value.target === 'number' ? scope.targets?.[value.target] : undefined;
      const player = ctx.state.players.find((one) => one.id === targetId);
      return player === undefined ? 0 : (ctx.state.damageDealtToPlayersThisTurn[player.id] ?? 0);
    }
    case 'powerOfTarget':
    case 'toughnessOfTarget': {
      assertNumericReference(value.target);
      const facts =
        value.target === 'source'
          ? sourceObjectFacts(ctx, scope)
          : value.target === 'triggerObject'
            ? eventObjectFacts(ctx, scope)
            : targetObjectFacts(ctx, scope, value.target);
      // "That card's power" (Golbez), about a card targeted in a graveyard.
      const card = typeof value.target === 'number' ? scope.targetCandidates?.[value.target] : null;
      return value.kind === 'powerOfTarget'
        ? (facts?.power ?? card?.power ?? 0)
        : (facts?.toughness ?? card?.toughness ?? 0);
    }
    case 'lifeGainedThisTurn':
      return ctx.state.lifeGainedThisTurn[scope.controllerId] ?? 0;
    case 'youLostLifeThisTurn':
      return (ctx.state.lifeLostThisTurn[scope.controllerId] ?? 0) > 0 ? 1 : 0;
    case 'opponentsLostLifeThisTurn':
      return opponentsOf(ctx, scope.controllerId).filter(
        (player) => (ctx.state.lifeLostThisTurn[player.id] ?? 0) > 0,
      ).length;
    case 'mostLifeLostThisTurn': {
      // "if an opponent lost 3 or more life this turn" (Florian's kin): the most any one of the
      // named players lost, summed over that player's losses this turn (CR 119.3).
      const players =
        value.who === 'you'
          ? ctx.state.players.filter((player) => player.id === scope.controllerId)
          : value.who === 'opponents'
            ? opponentsOf(ctx, scope.controllerId)
            : ctx.state.players;
      return Math.max(0, ...players.map((player) => ctx.state.lifeLostThisTurn[player.id] ?? 0));
    }
    case 'powerOfTriggerObject':
      return eventObjectFacts(ctx, scope)?.power ?? 0;
    case 'toughnessOfTriggerObject':
      return eventObjectFacts(ctx, scope)?.toughness ?? 0;
    case 'manaValueOfTriggerObject':
      return eventObjectFacts(ctx, scope)?.candidate.manaValue ?? 0;
    case 'revealedManaValue':
      return scopeFact(scope, 'revealedManaValue');
    case 'opponentsControllingMore': {
      const source = { cardId: scope.sourceCardId ?? '', controllerId: scope.controllerId };
      const matching = selectPermanents(ctx, value.selector, source);
      const held = (playerId: string): number =>
        matching.filter((perm) => perm.controllerId === playerId).length;
      const yours = held(scope.controllerId);
      const least = value.orAsMany === true ? yours : yours + (value.atLeast ?? 1);
      return opponentsOf(ctx, scope.controllerId).filter((player) => held(player.id) >= least)
        .length;
    }
    case 'opponentsThisTurn': {
      const lands = (ctx.state.turnHistory?.entered ?? []).filter((record) =>
        record.types.includes('Land'),
      );
      const did = (player: EnginePlayerState): number =>
        value.event === 'cardsDrawn'
          ? player.cardsDrawnThisTurn
          : lands.filter((record) => record.controllerId === player.id).length;
      return opponentsOf(ctx, scope.controllerId).filter((player) => did(player) >= value.atLeast)
        .length;
    }
    case 'colorsOfTarget': {
      assertNumericReference(value.target);
      if (typeof value.target !== 'number') return 0;
      return targetObjectFacts(ctx, scope, value.target)?.candidate.colors?.length ?? 0;
    }
    case 'cardsIntoGraveyardThisTurn':
      return scope.eventPlayerId === undefined
        ? 0
        : (ctx.state.turnHistory?.cardsToGraveyard?.[scope.eventPlayerId] ?? 0);
    case 'untappedLandsAtTurnStart':
      return scope.eventPlayerId === undefined
        ? 0
        : (ctx.state.untappedLandsAtTurnStart?.[scope.eventPlayerId] ?? 0);
    case 'spellsCastBeforeThisOne':
      throw new Error('engine bug: the spells cast before one were not counted as it was cast');
    case 'cursesOnEventPlayer':
      return scope.eventPlayerId === undefined
        ? 0
        : ctx.state.battlefield.filter(
            (perm) =>
              perm.attachedTo === scope.eventPlayerId &&
              computeCharacteristics(ctx, perm).subtypes.includes('Curse'),
          ).length;
    case 'cardsDrawnThisTurnByTarget': {
      const targetId = typeof value.target === 'number' ? scope.targets?.[value.target] : undefined;
      return ctx.state.players.find((player) => player.id === targetId)?.cardsDrawnThisTurn ?? 0;
    }
    case 'cardsInTargetGraveyard': {
      const targetId = typeof value.target === 'number' ? scope.targets?.[value.target] : undefined;
      const owner = ctx.state.players.find((player) => player.id === targetId);
      if (owner === undefined) return 0;
      const { filter } = value;
      if (filter === undefined) return owner.graveyard.length;
      return owner.graveyard.filter((card) =>
        selectMatches(cardZoneCandidate(ctx, card, owner.id), filter, {
          cardId: scope.sourceCardId ?? '',
          controllerId: scope.controllerId,
        }),
      ).length;
    }
    case 'attackersSharingTypeWithTriggerObject': {
      const typesOf = (types: readonly string[]): string[] =>
        types.filter((type) => CREATURE_TYPES.includes(type));
      const own = typesOf(eventObjectFacts(ctx, scope)?.candidate.subtypes ?? []);
      return ctx.state.battlefield.filter(
        (perm) =>
          perm.attacking !== null &&
          perm.id !== scope.eventObjectId &&
          typesOf(computeCharacteristics(ctx, perm).subtypes).some((type) => own.includes(type)),
      ).length;
    }
    case 'totalLifeLostThisTurn':
      return Object.entries(ctx.state.lifeLostThisTurn).reduce(
        (sum, [player, lost]) =>
          value.who === 'opponents' && player === scope.controllerId ? sum : sum + lost,
        0,
      );
    case 'cardsInTargetHand': {
      const targetId =
        typeof value.target === 'number'
          ? scope.targets?.[value.target]
          : value.target === 'eventPlayer'
            ? scope.eventPlayerId
            : undefined;
      return ctx.state.players.find((player) => player.id === targetId)?.hand.length ?? 0;
    }
    case 'tappedCreaturesControlledByTarget': {
      const targetId = typeof value.target === 'number' ? scope.targets?.[value.target] : undefined;
      if (targetId === undefined) return 0;
      return ctx.state.battlefield.filter(
        (permanent) =>
          permanent.controllerId === targetId &&
          tappedState(permanent) &&
          computeCharacteristics(ctx, permanent).types.includes('Creature'),
      ).length;
    }
    case 'attackingCreatures':
      return ctx.state.battlefield.filter((permanent) => permanent.attacking !== null).length;
    case 'manaValueOfOtherSpellsCastThisTurn':
      return (
        ctx.state.players.find((player) => player.id === scope.controllerId)
          ?.spellsCastThisTurnRecords ?? []
      )
        .filter((record) => record.objectId !== scope.sourceObjectId)
        .reduce((total, record) => total + record.manaValue, 0);
    case 'partySize': {
      // CR 700.8: a matching of creatures to the four party slots. A changeling (or any creature
      // with several of the types) fills one slot only, so the best assignment is searched.
      const roles = ['Cleric', 'Rogue', 'Warrior', 'Wizard'];
      const candidates = ctx.state.battlefield
        .filter((permanent) => permanent.controllerId === scope.controllerId)
        .map((permanent) => computeCharacteristics(ctx, permanent))
        .filter((chars) => chars.types.includes('Creature'))
        .map((chars) => roles.filter((role) => chars.subtypes.includes(role)))
        .filter((fills) => fills.length > 0);
      // The largest set of slots every subset of which enough creatures can fill (Hall's
      // condition), so the result is exact without searching assignments.
      const masks = candidates.map((fills) =>
        fills.reduce((mask, role) => mask | (1 << roles.indexOf(role)), 0),
      );
      const popcount = (mask: number): number =>
        [0, 1, 2, 3].filter((bit) => (mask & (1 << bit)) !== 0).length;
      let size = 0;
      for (let slots = 1; slots < 1 << roles.length; slots++) {
        let fillable = true;
        for (let subset = slots; subset > 0 && fillable; subset = (subset - 1) & slots) {
          if (masks.filter((mask) => (mask & subset) !== 0).length < popcount(subset))
            fillable = false;
        }
        if (fillable) size = Math.max(size, popcount(slots));
      }
      return size;
    }
    case 'spellsCastThisTurn': {
      if (value.player === 'eventPlayer' && scope.eventPlayerId === undefined)
        throw new EngineInvariantError(
          'values.spellsCastThisTurn',
          'the spells an event player cast were counted without an event player',
        );
      const casterId = value.player === 'eventPlayer' ? scope.eventPlayerId : scope.controllerId;
      const caster = ctx.state.players.find((player) => player.id === casterId);
      const { filter } = value;
      if (filter === undefined) return caster?.spellsCastThisTurn ?? 0;
      return (caster?.spellsCastThisTurnRecords ?? []).filter((record) =>
        selectMatches(record.candidate, filter, {
          cardId: scope.sourceCardId ?? '',
          controllerId: scope.controllerId,
        }),
      ).length;
    }
    case 'countersOnTriggerObject': {
      const facts = eventObjectFacts(ctx, scope);
      if (facts !== undefined)
        return value.counter === 'any'
          ? Object.values(facts.counters).reduce((sum, count) => sum + count, 0)
          : counterCount(facts.counters, value.counter);
      // A deliberately card-tracking delayed scope may read remembered graveyard counters.
      if (scope.eventObjectId !== undefined || scope.triggerObjectId !== undefined) return 0;
      const card = ctx.state.players
        .flatMap((p) => p.graveyard)
        .find((card) => card.cardId === scope.triggerObjectCardId);
      return card?.rememberedCounters === undefined
        ? 0
        : counterCount(card.rememberedCounters, value.counter);
    }

    default:
      assertNever(value, 'resolution value');
  }
}

/**
 * A card's characteristic-defining power off the battlefield (CR 604.3: a characteristic-defining
 * ability works in every zone). "You" is the card's owner there (CR 109.5). Undefined when the
 * card has no unconditional layer 7a ability on itself, so a caller can refuse rather than guess.
 */
export function offBattlefieldCdaPower(
  ctx: GameContext,
  card: EngineCardObject,
  ownerId: string,
): number | undefined {
  return offBattlefieldCdaStat(ctx, card, ownerId, 'power');
}

/** `offBattlefieldCdaPower` for toughness ("Tarmogoyf's power is … and its toughness is …"). */
export function offBattlefieldCdaToughness(
  ctx: GameContext,
  card: EngineCardObject,
  ownerId: string,
): number | undefined {
  return offBattlefieldCdaStat(ctx, card, ownerId, 'toughness');
}

/**
 * The greatest power among the matching cards in the graveyard of `source`'s controller (Carrion
 * Grub), 0 with none. A "*" power is its characteristic-defining ability, which functions there
 * too (CR 604.3); `cdaPower` evaluates it, because a layer pass must not ask for characteristics.
 */
export function greatestPowerInGraveyard(
  ctx: GameContext,
  selector: Selector,
  source: SelectorSource,
  cdaPower: (value: Value, card: EngineCardObject) => number,
): number {
  const powers: number[] = [];
  const owner = ctx.state.players.find((player) => player.id === source.controllerId);
  for (const card of owner?.graveyard ?? []) {
    const candidate = cardZoneCandidate(ctx, card, source.controllerId);
    if (!selectMatches(candidate, selector, source)) continue;
    const defined =
      candidate.powerUnknown === true ? offBattlefieldCdaValue(ctx, card, 'power') : undefined;
    powers.push(defined === undefined ? candidate.power : cdaPower(defined, card));
  }
  // A negative power counts as it is when nothing there has more (CR 107.1b).
  return powers.length === 0 ? 0 : Math.max(...powers);
}

function offBattlefieldCdaStat(
  ctx: GameContext,
  card: EngineCardObject,
  ownerId: string,
  stat: 'power' | 'toughness',
): number | undefined {
  const value = offBattlefieldCdaValue(ctx, card, stat);
  return value === undefined
    ? undefined
    : evaluateValueIn(ctx, value, { controllerId: ownerId, sourceCardId: card.cardId });
}

/** The value a card's own characteristic-defining ability gives its power or toughness. */
function offBattlefieldCdaValue(
  ctx: GameContext,
  card: EngineCardObject,
  stat: 'power' | 'toughness',
): Value | undefined {
  const def = getDefByOracleId(ctx, card.oracleId, card.name);
  for (const effect of def.staticEffects) {
    const { op } = effect;
    if (effect.affects.kind !== 'self' || effect.condition !== undefined) continue;
    if (!('layer' in op) || op.layer !== 7 || op.sublayer !== 'a') continue;
    return op[stat];
  }
  return undefined;
}

/** The power of each permanent of the event, one that has left as it last existed (CR 608.2h). */
function eventGroupPowers(ctx: GameContext, scope: ValueScope): number[] {
  return (scope.eventGroupIds ?? []).flatMap((id) => {
    const live = ctx.state.battlefield.find((permanent) => permanent.id === id);
    if (live !== undefined) return [effectivePT(ctx, live).power];
    const power = scope.eventGroupFacts?.[id]?.candidate.power;
    return power == null ? [] : [power];
  });
}
