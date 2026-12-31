/**
 * The combat phase (CR 506–511, brief §5.3/§5.4). Multiplayer: each attacker chooses
 * which opponent it attacks (CR 802).
 *
 * Both declarations are ONE batched propose-and-validate decision each (ADR 0023 items 13/14,
 * Phase 4): `declareAttackers` surfaces every eligible creature and its legal defenders together,
 * `declareBlockers` does the same per defending player with legal attackers, and in both cases
 * the caller proposes a full assignment that the engine validates as a whole instead of building
 * it up one legal-by-construction creature at a time. See `declareAttackers`/`declareBlockers`.
 *
 * Damage among 2+ blockers is a genuine arbitrary division the attacking player chooses (CR
 * 510.1c-d), not an order — the pre-2018 "damage assignment order" mechanic is obsolete (see the
 * ADR's Context section). `assignDamageDivisions` asks for that division directly, right before
 * each combat-damage-dealing step, after that step's priority window (ADR 0023 item 18). A single
 * blocker (or no blocker) has nothing to choose — CR 510.1c already forces the whole amount to it
 * — and trample's own lethal-first/excess-to-player split (CR 702.19b) still applies there without
 * a decision. First/double strike create the extra combat damage step when present (CR 510.5).
 */

import { isHeldBack } from '../effects/relic-acts';
import {
  isRingBearer,
  queueRingAttackTriggers,
  queueRingBlockedTriggers,
  queueRingCombatDamageTriggers,
} from '../state/ring';
import { queueInitiativeDamageTriggers } from '../state/dungeons';
import type {
  AttackDeclarationSubject,
  BlockDeclarationSubject,
  CombatRejection,
  CombatViolation,
  ObjectId,
  PlayerId,
} from '@mtg/shared';
import { ATTACKS_TARGET, NO_ATTACK_TARGET, NO_BLOCK_TARGET } from '@mtg/shared';
import { mostRequirements, type BlockRequirementProblem } from './block-requirements';
import type { DecisionOutcome, EngineActionOption, GameGen } from '../decisions';
import {
  combatDamageTraits,
  dealCombatDamageToPlaneswalker,
  dealDamageToCreature,
  dealDamageToPlayer,
  gainLife,
  flushDamageReflections,
  permanentSource,
} from '../effects/resolve';
import { remainingLethalDamage } from '../effects/lethal-damage';
import { computeCharacteristics, matchesSelector } from '../effects/continuous';
import { withReadScope } from '../effects/layer-cache';
import { evaluateValueIn } from '../effects/values';
import { chooseCard } from '../effects/choose';
import { payLife, payManaCost } from '../effects/resolve';
import { canPay, emptyCost, totalPips } from '../mana/cost';
import type { ManaSource, ParsedManaCost } from '../mana/cost';
import { plainOption } from '../present';
import { emit, debug } from '../log/log';
import { counterCount } from '../state/counters';
import { playerLifeLocked } from '../state/phasing';
import {
  playerById,
  queueAttackDeclarationTriggers,
  queueTriggersForEvent,
  recordAttackedHistory,
  type TriggerEventSubject,
  exertPermanent,
  queueTriggersForObject,
  retainAttackDefender,
  blockedAttackers,
  stopBlocking,
} from '../state/objects';
import { eventObjectScope } from '../cards/source-identity';
import {
  attackedPlaneswalker,
  controlledPermanents,
  effectivePT,
  findPermanent,
  hasKeyword,
  hasProtectionFrom,
  isAttackingPlayer,
  isCreaturePermanent,
  playersInApnapOrder,
  opponentsOf,
  allowanceFor,
  gatherRuleStatics,
  ruleStaticView,
  manaSourcesFor,
  nearestOpponentInDirection,
  triggersOf,
} from '../state/queries';
import type { RuleStaticEntry } from '../state/queries';
import type { KeywordAbility } from '../cards/ability';
import { evaluateCondition } from '../cards/condition';
import type {
  AttackRequirementEntry,
  AttackRequirementRule,
  CombatChoiceEntry,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { endCombatMana } from '../mana/pool';
import { emptyManaPools, runPrioritySequence } from '../turn/priority';
import { queueStepTriggers } from '../turn/turn';

function setStep(ctx: GameContext, step: NonNullable<GameContext['state']['step']>): void {
  ctx.state.step = step;
  emit(ctx, 'stepBegin', { step });
  debug(ctx, 'turn', `step: ${step}`);
}

function creaturesOf(ctx: GameContext, playerId: PlayerId): EnginePermanent[] {
  return controlledPermanents(ctx, playerId).filter((p) => isCreaturePermanent(ctx, p));
}

/**
 * The players whose goad applies to this creature. A goad outlasts a goader who left the game
 * until their next turn would have begun (CR 800.4m); the stored entry carries that expiry.
 */
function goaderIdsFor(ctx: GameContext, creature: EnginePermanent): Set<PlayerId> {
  const chars = computeCharacteristics(ctx, creature);
  return new Set([
    ...(creature.goadedBy ?? []).map((requirement) => requirement.goaderId),
    ...(chars.staticGoadedBy ?? []),
    ...(creature.cantAttackPlayerWhileCounter ?? []).flatMap((entry) =>
      entry.bound === true && counterCount(creature.counters, entry.counter) > 0
        ? [entry.playerId]
        : [],
    ),
  ]);
}

/** Does attacking this target obey one attack requirement (CR 508.1d)? */
type AttackRequirement = (target: AttackTarget) => boolean;

/** "Attacks each combat if able": any attack at all, a planeswalker included. */
const attacksAnything: AttackRequirement = () => true;
/** "Attacks a player other than P if able": a player, never a planeswalker. */
const attacksPlayerOtherThan =
  (playerId: PlayerId): AttackRequirement =>
  (target) =>
    target.planeswalker === null && target.player.id !== playerId;
/** "Attacks P if able": that player, never one of their planeswalkers. */
const attacksPlayer =
  (playerId: PlayerId): AttackRequirement =>
  (target) =>
    target.planeswalker === null && target.player.id === playerId;

/** "Attacks one of these players if able": a player, never a planeswalker. */
const attacksOneOf =
  (playerIds: readonly PlayerId[]): AttackRequirement =>
  (target) =>
    target.planeswalker === null && playerIds.includes(target.player.id);

function requirementOf(rule: AttackRequirementRule): AttackRequirement {
  switch (rule.kind) {
    case 'anyAttack':
      return attacksAnything;
    case 'notPlayer':
      return attacksPlayerOtherThan(rule.playerId);
    case 'player':
      return attacksPlayer(rule.playerId);
  }
}

/**
 * The stored requirement entries that apply to `creature` right now: naming it (or matching their
 * live selector, CR 611.2c), and, for one that lasts "that combat", only while that combat is the
 * one being run. An entry outlasts a controller who left the game for as long as its expiry says
 * (CR 800.4m).
 */
function activeRequirementEntries(
  ctx: GameContext,
  creature: EnginePermanent,
): AttackRequirementEntry[] {
  return (ctx.state.attackRequirements ?? []).filter((entry) => {
    if (entry.expires.kind === 'combat' && ctx.state.currentCombatId !== entry.expires.combatId)
      return false;
    // "During their next turn": only while that player is the active player in that turn.
    if (
      entry.expires.kind === 'theirNextTurn' &&
      (ctx.state.currentTurnPlayer !== entry.expires.playerId ||
        ctx.state.turnNumber <= entry.expires.setTurn)
    )
      return false;
    return entry.affects.kind === 'objects'
      ? entry.affects.objectIds.includes(creature.id)
      : matchesSelector(ctx, creature, entry.affects.selector, {
          cardId: entry.sourceCardId ?? '',
          controllerId: entry.affects.viewpointId ?? entry.controllerId,
        });
  });
}

/**
 * Every attack requirement on this creature: goads (each also an "attacks each combat"), the
 * plain "attacks each combat if able" flags and statics, and the requirements stored by resolved
 * spells and abilities whose affected set includes it (CR 611.2c). An effect whose controller has
 * left the game no longer applies (CR 800.4a).
 */
function attackRequirementsFor(ctx: GameContext, creature: EnginePermanent): AttackRequirement[] {
  const chars = computeCharacteristics(ctx, creature);
  const goaders = goaderIdsFor(ctx, creature);
  const requirements: AttackRequirement[] = [];
  if (
    goaders.size > 0 ||
    creature.mustAttackThisTurn === true ||
    chars.mustAttackEachCombat === true
  )
    requirements.push(attacksAnything);
  for (const goaderId of goaders) requirements.push(attacksPlayerOtherThan(goaderId));
  for (const entry of activeRequirementEntries(ctx, creature))
    for (const rule of entry.requirements) requirements.push(requirementOf(rule));
  // "Attacks an opponent with the most life among your opponents each combat if able" (Galactus).
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.static.kind !== 'attackRequirement' || entry.sourceCardId !== creature.cardId)
      continue;
    const source = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
    if (entry.static.unless !== undefined && evaluateCondition(ctx, entry.static.unless, source))
      continue;
    const opponents = opponentsOf(ctx, entry.controllerId);
    const most = Math.max(...opponents.map((opponent) => opponent.life));
    requirements.push(
      attacksOneOf(opponents.filter((opponent) => opponent.life === most).map((p) => p.id)),
    );
  }
  // "All creatures attack enchanted creature's controller each combat if able" (Public Enemy).
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.static.kind !== 'allAttackEnchantedController') continue;
    const aura = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
    const host = ctx.state.battlefield.find((perm) => perm.id === aura?.attachedTo);
    if (host !== undefined) requirements.push(attacksPlayer(host.controllerId));
  }
  return requirements;
}

const requirementsObeyed = (requirements: readonly AttackRequirement[], target: AttackTarget) =>
  requirements.filter((requirement) => requirement(target)).length;

/**
 * "Can't attack alone" / "can't block alone" (Toby's Beast token, CR 506.5): a creature with the
 * rule static, read off the creature itself (the static's source).
 */
function cantActAlone(
  ctx: GameContext,
  creature: EnginePermanent,
  kind: 'cantAttackAlone' | 'cantBlockAlone',
): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) => entry.static.kind === kind && entry.sourceCardId === creature.cardId,
  );
}

/**
 * Does a rule static require this player, as an opponent of its controller, to attack with every
 * creature that can attack for free once any creature attacks (War's Toll)?
 */
function attacksWithAll(ctx: GameContext, attackingPlayerId: PlayerId): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'opponentsAttackWithAll' &&
      entry.controllerId !== attackingPlayerId &&
      !playerById(ctx, entry.controllerId).hasLost,
  );
}

/** How many creatures must block this attacker together if any do, beyond menace's two. */
function minBlockersOf(ctx: GameContext, attacker: EnginePermanent): number {
  return gatherRuleStatics(ctx).reduce(
    (most, entry) =>
      entry.static.kind === 'minBlockers' && entry.sourceCardId === attacker.cardId
        ? Math.max(most, entry.static.minimum)
        : most,
    0,
  );
}

/** Is an until-end-of-turn combat rule (`combatRuleUntilEot`) on this very object? */
function hasCombatRule(
  ctx: GameContext,
  perm: EnginePermanent,
  rule: 'damageByToughness' | 'ignoreDefender',
): boolean {
  return ctx.state.effects.some(
    (effect) =>
      effect.kind === 'combatRule' &&
      effect.combatRule === rule &&
      (effect.targetObjectIds?.includes(perm.id) === true ||
        (effect.combatRuleFor !== undefined &&
          matchesSelector(ctx, perm, effect.combatRuleFor.selector, {
            cardId: effect.combatRuleFor.sourceCardId,
            controllerId: effect.combatRuleFor.controllerId,
          }))),
  );
}

function isSummoningSick(ctx: GameContext, perm: EnginePermanent): boolean {
  return perm.summoningSick && !hasKeyword(ctx, perm, 'haste');
}

/**
 * The players every creature `attackerId` controls may attack as though it had haste (Frenzied
 * Saddlebrute): the opponents of each such permanent's controller. Null when nothing says so.
 */
function attackableAsThoughHaste(ctx: GameContext, attackerId: PlayerId): Set<PlayerId> | null {
  const holders = gatherRuleStatics(ctx).filter(
    (entry) => entry.static.kind === 'attackYourOpponentsAsThoughHaste',
  );
  if (holders.length === 0) return null;
  const open = new Set(
    ctx.state.players
      .map((player) => player.id)
      .filter((id) => id !== attackerId && holders.some((entry) => entry.controllerId !== id)),
  );
  return open.size === 0 ? null : open;
}

function canAttack(ctx: GameContext, perm: EnginePermanent): boolean {
  if (perm.tapped) return false;
  if (hasKeyword(ctx, perm, 'defender') && !hasCombatRule(ctx, perm, 'ignoreDefender'))
    return false;
  // As though it had haste, against some players only: `attackTargetsFor` leaves out the others.
  if (isSummoningSick(ctx, perm) && attackableAsThoughHaste(ctx, perm.controllerId) === null)
    return false;
  if (restrictedUnless(ctx, perm, 'attack')) return false;
  if (
    gatherRuleStatics(ctx).some(
      (entry) =>
        entry.static.kind === 'cantAttackMatching' &&
        matchesSelector(ctx, perm, entry.static.filter, ruleStaticView(ctx, entry)) &&
        (entry.static.powerAbove === undefined ||
          (computeCharacteristics(ctx, perm).power ?? 0) >
            evaluateValueIn(ctx, entry.static.powerAbove, { controllerId: entry.controllerId })),
    )
  )
    return false;
  return true;
}

/**
 * Does this creature's own "can't attack or block unless <condition>" (Topiary Stomper) stop it
 * now? The condition is read from the creature's point of view as the declaration is made.
 */
function restrictedUnless(
  ctx: GameContext,
  creature: EnginePermanent,
  which: 'attack' | 'block',
): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'cantAttackOrBlockUnless' &&
      entry.sourceCardId === creature.cardId &&
      entry.static[which] &&
      !evaluateCondition(ctx, entry.static.unless, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      }),
  );
}

/**
 * What a creature attacks (CR 508.1b): a player, or a planeswalker that player controls. Tax
 * statics are scoped to one or both — Ghostly Prison and Propaganda tax only attacks on their
 * controller, Norn's Annex also taxes attacks on that player's planeswalkers.
 */
interface AttackTarget {
  player: EnginePlayerState;
  planeswalker: EnginePermanent | null;
}

/** The chosen attack, resolved to its defending player and planeswalker. */
interface AttackChoice {
  defenderId: PlayerId;
  planeswalkerId: ObjectId | null;
}

function attackTaxApplies(
  entry: { controllerId: PlayerId; static: { kind: string; includePlaneswalkers?: boolean } },
  defendingPlayerId: PlayerId,
  atPlaneswalker: boolean,
): boolean {
  return (
    entry.controllerId === defendingPlayerId &&
    entry.static.kind === 'attackTax' &&
    (!atPlaneswalker || entry.static.includePlaneswalkers === true)
  );
}

/**
 * Does `creature` match this "can't attack you or planeswalkers you control" static, read from the
 * static controller's point of view (Combat Calligrapher, Eriette, Rite of the Raging Storm,
 * Nils)? The static is about attacks on its controller, and on their planeswalkers.
 */
function attackRestrictionApplies(
  ctx: GameContext,
  entry: RuleStaticEntry,
  creature: EnginePermanent,
  defendingPlayerId: PlayerId,
  atPlaneswalker: boolean,
): boolean {
  if (entry.static.kind !== 'attackRestriction' || entry.controllerId !== defendingPlayerId)
    return false;
  if (atPlaneswalker && !entry.static.includePlaneswalkers) return false;
  // "Enchanted creature can't attack you or planeswalkers you control" (the Vows): the creature
  // this Aura is attached to, read off the source permanent.
  return matchesSelector(ctx, creature, entry.static.filter, ruleStaticView(ctx, entry));
}

/**
 * What `creature` pays to attack this defender (CR 508.1g): the flat tax, and, for a conditional
 * restriction (Nils), one generic mana for each counter of any kind on that creature.
 */
function attackTax(
  ctx: GameContext,
  defendingPlayerId: PlayerId,
  atPlaneswalker: boolean,
  creature: EnginePermanent,
): number {
  return gatherRuleStatics(ctx).reduce((total, entry) => {
    if (entry.static.kind === 'attackRestriction') {
      if (
        entry.static.cost === undefined ||
        !attackRestrictionApplies(ctx, entry, creature, defendingPlayerId, atPlaneswalker)
      )
        return total;
      return (
        total + Object.values(creature.counters).reduce((sum, count) => sum + Math.max(0, count), 0)
      );
    }
    if (!attackTaxApplies(entry, defendingPlayerId, atPlaneswalker)) return total;
    if (entry.static.kind !== 'attackTax') return total;
    const counted =
      entry.static.count === undefined
        ? 0
        : Math.max(
            0,
            evaluateValueIn(ctx, entry.static.count, {
              controllerId: entry.controllerId,
              sourceCardId: entry.sourceCardId,
            }),
          );
    return total + entry.static.amount + counted;
  }, 0);
}

/** How many creatures may attack this player in one combat (Crawlspace); no limit is Infinity. */
function attackerLimitFor(ctx: GameContext, defendingPlayerId: PlayerId): number {
  return gatherRuleStatics(ctx).reduce(
    (least, entry) =>
      entry.static.kind === 'attackerLimit' && entry.controllerId === defendingPlayerId
        ? Math.min(least, entry.static.max)
        : least,
    Infinity,
  );
}

/** Could one more creature attack this target without passing its player's attacker limit? */
function hasAttackRoom(
  ctx: GameContext,
  target: AttackTarget,
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
): boolean {
  if (target.planeswalker !== null) return true;
  const limit = attackerLimitFor(ctx, target.player.id);
  if (limit === Infinity) return true;
  const attacking = [...assignment.values()].filter(
    (choice) =>
      choice !== null && choice.planeswalkerId === null && choice.defenderId === target.player.id,
  ).length;
  return attacking < limit;
}

/** The joint cost of these creatures all attacking the same defender (CR 508.1g-h). */
function attackCost(
  ctx: GameContext,
  defendingPlayerId: PlayerId,
  atPlaneswalker: boolean,
  creatures: readonly EnginePermanent[],
): ParsedManaCost {
  const cost = {
    ...emptyCost(),
    generic: creatures.reduce(
      (total, creature) => total + attackTax(ctx, defendingPlayerId, atPlaneswalker, creature),
      0,
    ),
  };
  const phyrexian = gatherRuleStatics(ctx).flatMap((entry) => {
    if (
      !attackTaxApplies(entry, defendingPlayerId, atPlaneswalker) ||
      entry.static.kind !== 'attackTax' ||
      entry.static.phyrexianColor === undefined
    ) {
      return [];
    }
    const color = entry.static.phyrexianColor;
    return creatures.map(() => color);
  });
  return phyrexian.length > 0 ? { ...cost, phyrexian } : cost;
}

/**
 * Life each creature attacking this defender, or a planeswalker they control, pays (Sivitri,
 * Dragon Master's +1). A resolved effect rather than a static, so it outlasts its source.
 */
function attackLifeTax(ctx: GameContext, defendingPlayerId: PlayerId): number {
  return (ctx.state.attackLifeTaxes ?? []).reduce(
    (total, entry) => (entry.controllerId === defendingPlayerId ? total + entry.amount : total),
    0,
  );
}

/** No mana and no life to attack this defender: the only attacks a requirement can force (CR 508.1d). */
function attackIsFree(
  ctx: GameContext,
  defendingPlayerId: PlayerId,
  atPlaneswalker: boolean,
  creature: EnginePermanent,
): boolean {
  return (
    totalPips(attackCost(ctx, defendingPlayerId, atPlaneswalker, [creature])) === 0 &&
    attackLifeTax(ctx, defendingPlayerId) === 0
  );
}

/**
 * Can the attacking player pay `life` in attack taxes and still pay `cost`? CR 119.4: a positive
 * life payment needs that much life, and none at all when the life total can't change. Phyrexian
 * pips may only spend the life left over.
 */
function canPayAttackCosts(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  cost: ParsedManaCost,
  life: number,
  /** The creatures declared as attackers: those without vigilance are tapped by now. */
  attacking: readonly EnginePermanent[],
): boolean {
  const player = playerById(ctx, attackingPlayerId);
  if (life > 0 && (player.life < life || playerLifeLocked(ctx, attackingPlayerId))) return false;
  if (totalPips(cost) === 0) return true;
  return canPay(
    cost,
    player.manaEntries,
    withoutTappedAttackers(ctx, manaSourcesFor(ctx, attackingPlayerId), attacking),
    allowanceFor(ctx, attackingPlayerId, { kind: 'other' }),
    player.life - life,
  );
}

/**
 * CR 508.1f taps the attackers before their costs are paid (508.1g-h), so an attacker without
 * vigilance can't tap for mana to pay them, nor be the creature another source taps (Citanul
 * Hierophants' creatures, Springleaf Drum). `applyAttackDeclaration` taps them first; this is the
 * same exclusion for judging a declaration before it is made.
 */
function withoutTappedAttackers(
  ctx: GameContext,
  sources: readonly ManaSource[],
  attacking: readonly EnginePermanent[],
): ManaSource[] {
  const tapped = new Set(
    attacking
      .filter((creature) => !hasKeyword(ctx, creature, 'vigilance'))
      .map((creature) => creature.cardId),
  );
  if (tapped.size === 0) return [...sources];
  return sources.flatMap((source) => {
    if (tapped.has(source.cardId) && source.costs.some((cost) => cost.kind === 'tap')) return [];
    if (source.taps === undefined) return [source];
    const taps = source.taps.map((group) => group.filter((id) => !tapped.has(id)));
    return taps.some((group) => group.length === 0) ? [] : [{ ...source, taps }];
  });
}

/**
 * Can this ONE creature alone afford to attack this defender? Per-creature restriction/cost
 * legality (item 15) — never the whole proposed set's joint cost, which several creatures
 * sharing one taxed defender can still fail even when each individually passes this check
 * (`validateAttackDeclaration`, run once the whole declaration is known — item 14).
 */
function canPayAttackTax(
  ctx: GameContext,
  creature: EnginePermanent,
  defendingPlayerId: PlayerId,
  atPlaneswalker: boolean,
): boolean {
  return canPayAttackCosts(
    ctx,
    creature.controllerId,
    attackCost(ctx, defendingPlayerId, atPlaneswalker, [creature]),
    attackLifeTax(ctx, defendingPlayerId),
    [creature],
  );
}

/** Every player this creature's controller could attack, and every planeswalker they control (CR 508.1b). */
function allAttackTargets(
  ctx: GameContext,
  opponents: readonly EnginePlayerState[],
): AttackTarget[] {
  return withReadScope(ctx, () =>
    opponents.flatMap((player) => [
      { player, planeswalker: null },
      ...controlledPermanents(ctx, player.id)
        .filter((p) => computeCharacteristics(ctx, p).types.includes('Planeswalker'))
        .map((planeswalker) => ({ player, planeswalker })),
    ]),
  );
}

/**
 * Hard attack restrictions (CR 508.1c), which always win over a requirement. Promise of Loyalty:
 * "Those creatures can't attack you or planeswalkers you control for as long as they have a vow
 * counter on them." And the statics that say the same of whatever matches a filter (Combat
 * Calligrapher's Inklings, creatures enchanted by an Aura Eriette's controller controls, creatures
 * named Lightning Rager): each covers the player and every planeswalker that player controls.
 * Only the unconditional ones forbid; one with a cost is a tax (`attackTax`), never a ban. Pramikon's
 * seat rule also forbids, for every target but the nearest opponent in its direction.
 */
function attackRestrictionAllows(
  ctx: GameContext,
  creature: EnginePermanent,
  target: AttackTarget,
): boolean {
  if (
    isSummoningSick(ctx, creature) &&
    attackableAsThoughHaste(ctx, creature.controllerId)?.has(target.player.id) !== true
  )
    return false;
  if (
    (creature.cantAttackPlayerWhileCounter ?? []).some(
      (restriction) =>
        restriction.playerId === target.player.id &&
        counterCount(creature.counters, restriction.counter) > 0,
    )
  )
    return false;
  if (isHeldBack(ctx, creature)) return false;
  // "Can't attack you or planeswalkers you control" from a resolved spell (Illusionist's Gambit).
  // "Only creatures in the chosen pile can attack" (Fight or Flight) bars everything outside it.
  if (
    activeRequirementEntries(ctx, creature).some((entry) =>
      (entry.restrictions ?? []).some((rule) =>
        rule.kind === 'cantAttackExcept'
          ? !rule.objectIds.includes(creature.id)
          : rule.playerId === target.player.id,
      ),
    )
  )
    return false;
  // "Until your next turn, you can't be attacked except by …" (Island Sanctuary): the player only.
  if (
    target.planeswalker === null &&
    (ctx.state.attackedOnlyBy ?? []).some(
      (rule) =>
        rule.playerId === target.player.id &&
        !matchesSelector(ctx, creature, rule.attackers, {
          cardId: rule.sourceCardId,
          controllerId: rule.playerId,
        }),
    )
  )
    return false;
  // Teyo's −2: every player's attacks are limited to the nearest opponent in a direction.
  if (
    (ctx.state.attackDirections ?? []).some(
      (entry) => !isNearestOpponent(ctx, creature, target, entry.direction),
    )
  )
    return false;
  return !gatherRuleStatics(ctx).some((entry) => {
    if (entry.static.kind === 'cantAttackOwner')
      return (
        entry.sourceCardId === creature.cardId &&
        target.planeswalker === null &&
        target.player.id === creature.ownerId
      );
    if (entry.static.kind === 'attackOnlyNearestOpponent') {
      const direction = ctx.state.battlefield.find(
        (perm) => perm.cardId === entry.sourceCardId,
      )?.chosenOption;
      // A source with no direction chosen restricts nothing.
      return (
        (direction === 'left' || direction === 'right') &&
        !isNearestOpponent(ctx, creature, target, direction)
      );
    }
    return (
      entry.static.kind === 'attackRestriction' &&
      entry.static.cost === undefined &&
      attackRestrictionApplies(ctx, entry, creature, target.player.id, target.planeswalker !== null)
    );
  });
}

/**
 * "Each player may attack only the nearest opponent in the chosen direction and planeswalkers
 * controlled by that opponent" (Pramikon, Teyo): is this target that opponent or one of their
 * planeswalkers, for `creature`'s controller?
 */
function isNearestOpponent(
  ctx: GameContext,
  creature: EnginePermanent,
  target: AttackTarget,
  direction: 'left' | 'right',
): boolean {
  return nearestOpponentInDirection(ctx, creature.controllerId, direction)?.id === target.player.id;
}

/**
 * Restrict `candidates` to targets obeying the maximum number of requirements achievable among
 * the FREE targets (CR 508.1d: a cost never forces the player to obey an additional
 * requirement, so cost-gated targets never raise the maximum). Attacking a PLAYER P obeys each
 * goader's "other than" requirement except P's own; attacking a planeswalker obeys only the plain
 * "attacks each combat" ones.
 */
function applyRequirementScope(
  ctx: GameContext,
  creature: EnginePermanent,
  candidates: AttackTarget[],
  free: readonly AttackTarget[],
): AttackTarget[] {
  const requirements = attackRequirementsFor(ctx, creature);
  if (requirements.length === 0) return candidates;
  const maximum = Math.max(0, ...free.map((t) => requirementsObeyed(requirements, t)));
  return candidates.filter((t) => requirementsObeyed(requirements, t) >= maximum);
}

function attackTargetsFor(
  ctx: GameContext,
  creature: EnginePermanent,
  opponents: readonly EnginePlayerState[],
  /** Every target it may attack, not only those that obey the most of its own requirements. */
  unscoped = false,
): AttackTarget[] {
  const allowed = allAttackTargets(ctx, opponents).filter((t) =>
    attackRestrictionAllows(ctx, creature, t),
  );
  const payable = allowed.filter((t) =>
    canPayAttackTax(ctx, creature, t.player.id, t.planeswalker !== null),
  );
  if (unscoped) return payable;
  const free = allowed.filter((t) =>
    attackIsFree(ctx, t.player.id, t.planeswalker !== null, creature),
  );
  return applyRequirementScope(ctx, creature, payable, free);
}

/**
 * Targets this creature could attack **for free** — used only to decide whether a goad
 * requirement is mandatory, never to build the offered menu (that's `attackTargetsFor`,
 * gated on affordability instead). CR 508.1d: "If a creature can't attack unless a player
 * pays a cost, that player is not required to pay that cost, even if attacking with that
 * creature would increase the number of requirements being obeyed" — a cost-gated defender
 * never counts toward "the maximum possible number of requirements that could be obeyed,"
 * regardless of whether the cost happens to be affordable. This is the fix for ADR 0023's
 * goad-versus-attack-tax bug: a goaded creature behind an attack tax (Ghostly Prison and
 * similar) is never forced to attack merely because its controller could afford the tax.
 */
function freeAttackTargetsFor(
  ctx: GameContext,
  creature: EnginePermanent,
  opponents: readonly EnginePlayerState[],
): AttackTarget[] {
  const free = allAttackTargets(ctx, opponents).filter(
    (t) =>
      attackRestrictionAllows(ctx, creature, t) &&
      attackIsFree(ctx, t.player.id, t.planeswalker !== null, creature),
  );
  return applyRequirementScope(ctx, creature, free, free);
}

/**
 * The free targets this creature must attack one of (CR 508.1d), or none when no requirement can
 * be obeyed at all: attacking has to obey the maximum number of requirements it can, and a
 * creature none of whose requirements any free attack would obey (it must attack a player it
 * can't attack) is not required to attack.
 */
function requiredAttackTargets(
  ctx: GameContext,
  creature: EnginePermanent,
  opponents: readonly EnginePlayerState[],
): AttackTarget[] {
  const requirements = attackRequirementsFor(ctx, creature);
  if (requirements.length === 0) return [];
  const free = allAttackTargets(ctx, opponents).filter(
    (t) =>
      attackRestrictionAllows(ctx, creature, t) &&
      attackIsFree(ctx, t.player.id, t.planeswalker !== null, creature),
  );
  const maximum = Math.max(0, ...free.map((t) => requirementsObeyed(requirements, t)));
  return maximum === 0 ? [] : free.filter((t) => requirementsObeyed(requirements, t) >= maximum);
}

/** The total cost of a whole declaration, every defender's taxes together (CR 508.1h). */
function totalAttackCost(
  ctx: GameContext,
  groups: ReturnType<typeof groupByDefender>,
): { mana: ParsedManaCost; life: number } {
  const mana = emptyCost();
  let life = 0;
  for (const { defenderId, atPlaneswalker, creatures } of groups) {
    const cost = attackCost(ctx, defenderId, atPlaneswalker, creatures);
    mana.generic += cost.generic;
    mana.phyrexian = [...(mana.phyrexian ?? []), ...(cost.phyrexian ?? [])];
    life += attackLifeTax(ctx, defenderId) * creatures.length;
  }
  return { mana, life };
}

/**
 * Pay the declaration's total cost in one payment (CR 508.1j). Paying defender by defender could
 * spend a land on a Phyrexian pip that life would cover, and leave the next defender's generic
 * cost unpayable.
 */
function* payAttackCosts(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  groups: ReturnType<typeof groupByDefender>,
): GameGen<void> {
  const { mana, life } = totalAttackCost(ctx, groups);
  const player = playerById(ctx, attackingPlayerId);
  // The life is paid first, so Phyrexian pips can only spend what is left (CR 601.2h).
  if (life > 0) payLife(ctx, player, life);
  if (totalPips(mana) === 0) return;
  yield* payManaCost(ctx, player, mana, { kind: 'other' });
}

/** "Tapped creatures you control can block as though they were untapped" (Masako). */
function tappedMayBlock(ctx: GameContext, blocker: EnginePermanent): boolean {
  return gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'tappedMayBlock' &&
      matchesSelector(ctx, blocker, entry.static.creatures, ruleStaticView(ctx, entry)),
  );
}

/** Evasion check: may `blocker` block `attacker`? (flying/reach, protection — CR 509.1b.) */
export function canBlock(
  ctx: GameContext,
  blocker: EnginePermanent,
  attacker: EnginePermanent,
): boolean {
  // The printed restrictions are abilities, so a permanent that lost its abilities lost them too
  // (Turn to Frog; CR 613.1f). Restrictions other effects impose are read separately below.
  const keepsAbilities = (permanent: EnginePermanent): boolean =>
    computeCharacteristics(ctx, permanent).loseAbilities !== true;
  if (blocker.tapped && !tappedMayBlock(ctx, blocker)) return false;
  if (isHeldBack(ctx, blocker)) return false;
  if (
    (blocker.cantAttackPlayerWhileCounter ?? []).some(
      (entry) =>
        entry.bound === true &&
        entry.playerId === attacker.controllerId &&
        counterCount(blocker.counters, entry.counter) > 0,
    )
  )
    return false;
  if (blocker.cantBlock === true && keepsAbilities(blocker)) return false;
  if (computeCharacteristics(ctx, blocker).keywords.includes('decayed')) return false;
  if (attacker.cantBeBlocked === true && keepsAbilities(attacker)) return false;
  if (restrictedUnless(ctx, blocker, 'block')) return false;
  if (computeCharacteristics(ctx, attacker).cantBeBlocked) return false;
  if (
    ctx.state.creaturesCantBeBlockedThisTurn ||
    ctx.state.playersCreaturesCantBeBlockedThisTurn?.includes(attacker.controllerId) === true
  )
    return false;
  // "Those creatures can't block" until a player's next turn (Taunt from the Rampart).
  if (
    (ctx.state.blockRestrictions ?? []).some(
      (entry) =>
        entry.objectIds.includes(blocker.id) ||
        (entry.selector !== undefined &&
          matchesSelector(ctx, blocker, entry.selector, {
            cardId: entry.sourceCardId ?? '',
            controllerId: entry.controllerId,
          })),
    )
  )
    return false;
  // "Creatures with power less than this creature's power can't block creatures you control"
  // (Champion of Lambholt): a rule static of the source, read against its CURRENT power.
  for (const entry of gatherRuleStatics(ctx)) {
    if (
      entry.static.kind === 'cantBlockMatching' &&
      matchesSelector(ctx, blocker, entry.static.filter, ruleStaticView(ctx, entry))
    )
      return false;
    if (entry.static.kind === 'canBlockOnly') {
      const view = ruleStaticView(ctx, entry);
      if (
        matchesSelector(ctx, blocker, entry.static.blockers, view) &&
        !matchesSelector(ctx, attacker, entry.static.attackers, view)
      )
        return false;
    }
    if (entry.static.kind !== 'cantBlockCreatures') continue;
    const source = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
    if (source === undefined) continue;
    if (
      matchesSelector(ctx, attacker, entry.static.attackerFilter, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      }) &&
      effectivePT(ctx, blocker).power < effectivePT(ctx, source).power
    )
      return false;
  }
  if (
    ctx.state.effects.some(
      (effect) => effect.kind === 'cantBeBlocked' && effect.targetCardIds.includes(attacker.cardId),
    )
  )
    return false;
  // Protection (CR 702.16), the B in DEBT: an attacker with protection from the blocker
  // (its colors, or creatures) cannot be blocked by it.
  if (hasProtectionFrom(ctx, attacker, computeCharacteristics(ctx, blocker))) return false;
  if (hasKeyword(ctx, attacker, 'flying')) {
    if (!hasKeyword(ctx, blocker, 'flying') && !hasKeyword(ctx, blocker, 'reach')) return false;
  }
  if (!evasionAllows(ctx, blocker, attacker)) return false;
  return blockRestrictionsAllow(ctx, blocker, attacker);
}

/** Basic landwalk keywords and the land subtype each one looks for (CR 702.14c). */
const LANDWALK: readonly (readonly [KeywordAbility, string])[] = [
  ['plainswalk', 'Plains'],
  ['islandwalk', 'Island'],
  ['swampwalk', 'Swamp'],
  ['mountainwalk', 'Mountain'],
  ['forestwalk', 'Forest'],
];

/**
 * The evasion keywords other than flying, read as blockers are declared (CR 509.1b): fear
 * (702.36b), intimidate (702.13b), skulk (702.118b), shadow both ways (702.28b) and landwalk
 * against the lands of the player the attacker attacks, or the controller of the planeswalker it
 * attacks (702.14c; a nonbasic Island counts as an Island).
 */
function evasionAllows(
  ctx: GameContext,
  blocker: EnginePermanent,
  attacker: EnginePermanent,
): boolean {
  const a = computeCharacteristics(ctx, attacker);
  const b = computeCharacteristics(ctx, blocker);
  if (a.keywords.includes('shadow') !== b.keywords.includes('shadow')) return false;
  // Horsemanship (CR 702.31b): only a creature with horsemanship can block it.
  if (a.keywords.includes('horsemanship') && !b.keywords.includes('horsemanship')) return false;
  const artifactBlocker = b.types.includes('Artifact');
  if (a.keywords.includes('fear') && !artifactBlocker && !b.colors.includes('B')) return false;
  if (
    a.keywords.includes('intimidate') &&
    !artifactBlocker &&
    !b.colors.some((color) => a.colors.includes(color))
  )
    return false;
  if (a.keywords.includes('skulk') && b.power > a.power) return false;
  // The Ring: "Your Ring-bearer ... can't be blocked by creatures with greater power" (701.54c).
  if (isRingBearer(attacker) && b.power > a.power) return false;
  const walks = LANDWALK.filter(([keyword]) => a.keywords.includes(keyword));
  const nonbasicWalk = a.keywords.includes('nonbasic landwalk');
  if ((walks.length > 0 || nonbasicWalk) && attacker.attacking !== null) {
    for (const land of controlledPermanents(ctx, attacker.attacking)) {
      const chars = computeCharacteristics(ctx, land);
      if (!chars.types.includes('Land')) continue;
      if (walks.some(([, subtype]) => chars.subtypes.includes(subtype))) return false;
      if (nonbasicWalk && !chars.supertypes.includes('Basic')) return false;
    }
  }
  return true;
}

/** `blockRestriction` rule statics (Prowler's Helm, Steel Leaf Champion, Ant-Man), per blocker. */
function blockRestrictionsAllow(
  ctx: GameContext,
  blocker: EnginePermanent,
  attacker: EnginePermanent,
): boolean {
  for (const entry of ctx.state.blockRestrictions ?? []) {
    if (entry.onlyBy === undefined || entry.attackerIds?.includes(attacker.id) !== true) continue;
    const view = { cardId: entry.sourceCardId ?? '', controllerId: entry.controllerId };
    if (!matchesSelector(ctx, blocker, entry.onlyBy, view)) return false;
  }
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'blockRestriction') continue;
    const view = ruleStaticView(ctx, entry);
    if (!matchesSelector(ctx, attacker, rule.attackers, view)) continue;
    if (rule.onlyBy !== undefined && !matchesSelector(ctx, blocker, rule.onlyBy, view))
      return false;
    if (rule.notBy !== undefined && matchesSelector(ctx, blocker, rule.notBy, view)) return false;
    if (
      rule.notByGreaterPower === true &&
      effectivePT(ctx, blocker).power > effectivePT(ctx, attacker).power
    )
      return false;
  }
  return true;
}

/** "Can't be blocked by more than N creatures" (Alpha Authority): the smallest such N, or null. */
function maxBlockersOf(ctx: GameContext, attacker: EnginePermanent): number | null {
  let most: number | null = null;
  for (const entry of gatherRuleStatics(ctx)) {
    const rule = entry.static;
    if (rule.kind !== 'blockRestriction' || rule.maxBlockers === undefined) continue;
    const view = ruleStaticView(ctx, entry);
    if (!matchesSelector(ctx, attacker, rule.attackers, view)) continue;
    most = most === null ? rule.maxBlockers : Math.min(most, rule.maxBlockers);
  }
  return most;
}

function attackers(ctx: GameContext): EnginePermanent[] {
  return ctx.state.battlefield.filter((p) => p.attacking !== null);
}

function blockersInCombat(ctx: GameContext): EnginePermanent[] {
  return ctx.state.battlefield.filter((p) => p.blocking !== null);
}

/** Commit one creature to attacking a defender (CR 508.1a, 508.1f). */
function commitAttacker(
  ctx: GameContext,
  creature: EnginePermanent,
  choice: AttackChoice,
  apId: PlayerId,
  hadToAttack = false,
): void {
  const { defenderId, planeswalkerId } = choice;
  const planeswalker = planeswalkerId === null ? undefined : findPermanent(ctx, planeswalkerId);
  if (hadToAttack) creature.hadToAttackThisCombat = true;
  creature.attacking = defenderId;
  creature.attackingPlaneswalker = planeswalkerId;
  creature.attackedPlaneswalkerRemoved = false;
  creature.statuses.push('attacking');
  if (!hasKeyword(ctx, creature, 'vigilance')) {
    creature.tapped = true; // CR 508.1f
    queueTriggersForObject(ctx, 'becomesTapped', creature);
  }
  emit(
    ctx,
    'attack',
    {
      attacker: creature.name,
      attackerCardId: creature.cardId,
      defender: defenderId,
      ...(planeswalker !== undefined ? { planeswalker: planeswalker.name } : {}),
    },
    apId,
  );
  debug(ctx, 'combat', `${creature.name} attacks ${planeswalker?.name ?? defenderId}`);
}

/**
 * Must this creature be declared as an attacker (CR 508.1d)? It has a requirement it can obey for
 * free. A creature that can't attack alone obeys it only together with another creature that can
 * be declared for free, so with no such partner it is not required to attack: nobody has to pay an
 * attack cost to obey a requirement (CR 506.5, 508.1c, 508.1d).
 */
function mustAttackNow(
  ctx: GameContext,
  creature: EnginePermanent,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
): boolean {
  if (requiredAttackTargets(ctx, creature, opponents).length === 0) return false;
  return (
    !cantActAlone(ctx, creature, 'cantAttackAlone') ||
    eligible.some(
      (other) => other.id !== creature.id && freeAttackTargetsFor(ctx, other, opponents).length > 0,
    )
  );
}

const attackTargetKey = (choice: AttackChoice): string =>
  `${choice.defenderId}|${choice.planeswalkerId ?? ''}`;

/**
 * The declaration that obeys the most attack requirements under attacker limits (CR 508.1d), as
 * close to `assignment` as that allows, and how many each creature obeys in it and in
 * `assignment`. Requirements are counted over the whole declaration: a goaded creature with no room
 * at its best target still attacks its goader, which obeys one requirement instead of two.
 *
 * Creatures join one at a time, each by the chain of moves that gains the most (a maximum-weight
 * assignment of creatures to the limited places).
 */
function mostRequiredAttack(
  ctx: GameContext,
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
): {
  plan: Map<ObjectId, AttackChoice | null>;
  obeyed: (id: ObjectId, choice: AttackChoice | null) => number;
} {
  const choices = new Map<string, AttackChoice>();
  /** Requirements each creature obeys at each target it can be asked to attack. */
  const obeyedAt = new Map<ObjectId, Map<string, number>>();
  for (const creature of eligible) {
    const required = mustAttackNow(ctx, creature, eligible, opponents);
    const requirements = required ? attackRequirementsFor(ctx, creature) : [];
    const proposed = assignment.get(creature.id) ?? null;
    const at = new Map<string, number>();
    for (const target of allAttackTargets(ctx, opponents)) {
      const choice: AttackChoice = {
        defenderId: target.player.id,
        planeswalkerId: target.planeswalker?.id ?? null,
      };
      const key = attackTargetKey(choice);
      const isProposed = proposed !== null && attackTargetKey(proposed) === key;
      const free =
        attackRestrictionAllows(ctx, creature, target) &&
        attackIsFree(ctx, target.player.id, target.planeswalker !== null, creature);
      // A creature with nothing to obey only ever attacks what its controller chose.
      if (!isProposed && !(required && free)) continue;
      choices.set(key, choice);
      at.set(key, requirementsObeyed(requirements, target));
    }
    obeyedAt.set(creature.id, at);
  }
  const obeyed = (id: ObjectId, choice: AttackChoice | null): number =>
    choice === null ? 0 : (obeyedAt.get(id)?.get(attackTargetKey(choice)) ?? 0);

  // One requirement outweighs any number of creatures kept where they were declared.
  const unit = eligible.length + 1;
  const keptAt = (id: ObjectId): string | null => {
    const proposed = assignment.get(id) ?? null;
    return proposed === null ? null : attackTargetKey(proposed);
  };
  const worth = (id: ObjectId, key: string | null): number =>
    (key === null ? 0 : (obeyedAt.get(id)?.get(key) ?? -Infinity) * unit) +
    (keptAt(id) === key ? 1 : 0);
  const keys = [...choices.keys()];
  const limitAt = (key: string): number => {
    const choice = choices.get(key) as AttackChoice;
    return choice.planeswalkerId === null ? attackerLimitFor(ctx, choice.defenderId) : Infinity;
  };
  const places = new Map<string, ObjectId[]>(keys.map((key) => [key, []]));
  const holders = (key: string): ObjectId[] => places.get(key) as ObjectId[];
  for (const { id: joining } of eligible) {
    // The most gained by a chain of moves that ends with one creature too many at `key`.
    const reach = new Map<string, { gain: number; mover: ObjectId; from: string | null }>();
    for (const key of keys) {
      const gain = worth(joining, key);
      if (gain > -Infinity) reach.set(key, { gain, mover: joining, from: null });
    }
    for (let round = 0, changed = true; changed && round < keys.length; round++) {
      changed = false;
      for (const from of keys) {
        const reached = reach.get(from);
        if (reached === undefined) continue;
        for (const mover of holders(from))
          for (const key of keys) {
            const gain = reached.gain + worth(mover, key) - worth(mover, from);
            if (key === from || gain <= (reach.get(key)?.gain ?? -Infinity)) continue;
            reach.set(key, { gain, mover, from });
            changed = true;
          }
      }
    }
    let best: { gain: number; end: string | null; dropped?: ObjectId } = {
      gain: worth(joining, null),
      end: null,
    };
    for (const [end, { gain }] of reach) {
      if (holders(end).length < limitAt(end)) {
        if (gain > best.gain) best = { gain, end };
        continue;
      }
      for (const dropped of holders(end)) {
        const swapped = gain + worth(dropped, null) - worth(dropped, end);
        if (swapped > best.gain) best = { gain: swapped, end, dropped };
      }
    }
    if (best.dropped !== undefined && best.end !== null)
      places.set(
        best.end,
        holders(best.end).filter((id) => id !== best.dropped),
      );
    for (let key = best.end; key !== null;) {
      const { mover, from } = reach.get(key) as { mover: ObjectId; from: string | null };
      if (from !== null)
        places.set(
          from,
          holders(from).filter((id) => id !== mover),
        );
      holders(key).push(mover);
      key = from;
    }
  }
  const plan = new Map<ObjectId, AttackChoice | null>(eligible.map((c) => [c.id, null]));
  for (const key of keys) for (const id of holders(key)) plan.set(id, choices.get(key)!);
  return { plan, obeyed };
}

/** Are there fewer places to attack an opponent than creatures that could? */
const attackersLimited = (
  ctx: GameContext,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
): boolean => opponents.some((p) => attackerLimitFor(ctx, p.id) < eligible.length);

/**
 * Build the per-creature legal-defender set for every eligible attacker (CR 508.1c/d) — the
 * data both the presentation layer and the offered menu are built from. `defenders` alone
 * already encodes restrictions and costs (item 15); `mustAttack` encodes the one requirement
 * combat currently models (goad, item 19). What this does NOT check is the joint cost of
 * several creatures attacking the same taxed defender at once — that's `validateAttackDeclaration`,
 * run after the whole set is proposed, per item 14.
 */
function buildAttackSubjects(
  ctx: GameContext,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
  /**
   * An attacker limit may leave no room for every creature that must attack: each may attack anyone
   * or stay home, and the whole declaration is judged instead (`mostRequiredAttack`).
   */
  limited = false,
): AttackDeclarationSubject[] {
  // Building the menu only reads the board: one digest for every legality query in it.
  return withReadScope(ctx, () => buildAttackSubjectsIn(ctx, eligible, opponents, limited));
}

function buildAttackSubjectsIn(
  ctx: GameContext,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
  limited: boolean,
): AttackDeclarationSubject[] {
  return eligible.map((creature) => {
    const pt = effectivePT(ctx, creature);
    const legal = attackTargetsFor(ctx, creature, opponents, limited);
    const mustAttack = !limited && mustAttackNow(ctx, creature, eligible, opponents);
    return {
      subjectId: creature.id,
      name: creature.name,
      power: pt.power,
      toughness: pt.toughness,
      defenders: legal
        .filter((t) => t.planeswalker === null)
        .map((t) => ({
          playerId: t.player.id,
          life: t.player.life,
          attackTax: attackTax(ctx, t.player.id, false, creature),
          ...lifeTaxField(ctx, t.player.id),
        })),
      planeswalkers: legal.flatMap((t) =>
        t.planeswalker === null
          ? []
          : [
              {
                objectId: t.planeswalker.id,
                controllerId: t.player.id,
                name: t.planeswalker.name,
                loyalty: counterCount(t.planeswalker.counters, 'loyalty'),
                attackTax: attackTax(ctx, t.player.id, true, creature),
                ...lifeTaxField(ctx, t.player.id),
              },
            ],
      ),
      mustAttack,
      hasTriggers: triggersOf(ctx, creature).length > 0,
    };
  });
}

function lifeTaxField(ctx: GameContext, defendingPlayerId: PlayerId): { attackLifeTax?: number } {
  const life = attackLifeTax(ctx, defendingPlayerId);
  return life > 0 ? { attackLifeTax: life } : {};
}

/**
 * The single `EngineActionOption` a batched attack declaration is proposed against: one target
 * slot per subject (ADR 0023 items 13/14), reusing the existing multi-slot `targets` mechanism
 * rather than inventing a parallel wire shape. A slot's `options` are that creature's legal
 * defenders plus `NO_ATTACK_TARGET`, omitted when `mustAttack` — which is what makes declining
 * illegal for that creature structurally, the same way a menu option's absence always has.
 */
function buildAttackOption(subjects: readonly AttackDeclarationSubject[]): EngineActionOption {
  return {
    type: 'attackDeclaration',
    description: `Declare attackers (${subjects.length} eligible creature${subjects.length === 1 ? '' : 's'})`,
    // Sent to the AI/heuristics layer (unlike `presentationAttackDeclaration`, which is UI-only —
    // see `DecisionPresentation`'s doc comment) — per-subject data a decider needs without
    // parsing `description`, e.g. `packages/server/src/ai/heuristics.ts`'s zero-power-attack rule.
    data: {
      subjects: subjects.map((s) => ({
        subjectId: s.subjectId,
        power: s.power,
        toughness: s.toughness,
        hasTriggers: s.hasTriggers,
        mustAttack: s.mustAttack,
      })),
    },
    targets: subjects.map((s, i) => ({
      slot: i,
      options: [
        ...s.defenders.map((d) => d.playerId),
        ...s.planeswalkers.map((p) => p.objectId),
        ...(s.mustAttack ? [] : [NO_ATTACK_TARGET]),
      ],
    })),
  };
}

/** Read a proposed declaration back out of the outcome's per-slot target choices. A chosen
 * planeswalker id resolves to its controller as the defending player (CR 508.1b). */
function readAttackAssignment(
  ctx: GameContext,
  outcome: DecisionOutcome,
  eligible: readonly EnginePermanent[],
): Map<ObjectId, AttackChoice | null> {
  const assignment = new Map<ObjectId, AttackChoice | null>();
  for (let i = 0; i < eligible.length; i++) {
    const creature = eligible[i] as EnginePermanent;
    const chosen = outcome.targets.get(i);
    if (chosen === undefined || chosen === NO_ATTACK_TARGET) {
      assignment.set(creature.id, null);
      continue;
    }
    const planeswalker = ctx.state.players.some((p) => p.id === chosen)
      ? undefined
      : findPermanent(ctx, chosen as ObjectId);
    assignment.set(
      creature.id,
      planeswalker !== undefined
        ? { defenderId: planeswalker.controllerId, planeswalkerId: planeswalker.id }
        : { defenderId: chosen as PlayerId, planeswalkerId: null },
    );
  }
  return assignment;
}

/** Attackers sharing a defending player and whether it is a planeswalker of theirs: one tax group. */
interface AttackGroup {
  defenderId: PlayerId;
  atPlaneswalker: boolean;
  creatures: EnginePermanent[];
}

function groupByDefender(
  eligible: readonly EnginePermanent[],
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
): AttackGroup[] {
  const groups = new Map<string, AttackGroup>();
  for (const creature of eligible) {
    const choice = assignment.get(creature.id);
    if (choice === null || choice === undefined) continue;
    const atPlaneswalker = choice.planeswalkerId !== null;
    const key = `${choice.defenderId}|${atPlaneswalker ? 'planeswalker' : 'player'}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { defenderId: choice.defenderId, atPlaneswalker, creatures: [creature] });
    } else group.creatures.push(creature);
  }
  return [...groups.values()];
}

/**
 * The one thing per-slot legality (`buildAttackSubjects`) can't check: whether the attacking
 * player can pay every taxed defender's combined attack tax at once, since several creatures
 * proposed against the same taxed opponent share one mana pool (ADR 0023 items 2, 14). Anything
 * else a caller could get wrong is already impossible to submit — `Engine.submit` rejects a
 * target choice that isn't one of that slot's legal `options` before this code ever runs.
 */
function validateAttackDeclaration(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  eligible: readonly EnginePermanent[],
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
  /** False while only WHICH creatures attack is known (Master Warcraft): no defender, so no cost yet. */
  costs = true,
): CombatViolation[] {
  // Validation only reads the board: one digest for every legality query in it.
  return withReadScope(ctx, () =>
    validateAttackDeclarationIn(ctx, attackingPlayerId, eligible, assignment, costs),
  );
}

function validateAttackDeclarationIn(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  eligible: readonly EnginePermanent[],
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
  /** False while only WHICH creatures attack is known (Master Warcraft): no defender, so no cost yet. */
  costs = true,
): CombatViolation[] {
  // CR 506.5: a creature that can't attack alone is declared only with another attacker.
  const declared = eligible.filter((creature) => (assignment.get(creature.id) ?? null) !== null);
  const lone = declared.length === 1 ? declared[0] : undefined;
  if (lone !== undefined && cantActAlone(ctx, lone, 'cantAttackAlone'))
    return [
      {
        subjectId: lone.id,
        kind: 'attackAlone',
        message: `${lone.name} can't attack alone`,
      },
    ];
  // War's Toll: once any creature attacks, every creature that can attack for free must.
  if (declared.length > 0 && attacksWithAll(ctx, attackingPlayerId)) {
    const opponents = playersInApnapOrder(ctx).filter((p) => p.id !== attackingPlayerId);
    const missing = eligible.filter(
      (creature) =>
        (assignment.get(creature.id) ?? null) === null &&
        freeAttackTargetsFor(ctx, creature, opponents).some((target) =>
          hasAttackRoom(ctx, target, assignment),
        ),
    );
    if (missing.length > 0)
      return missing.map((creature) => ({
        subjectId: creature.id,
        kind: 'attackWithAll' as const,
        message: `${creature.name} must attack because another creature of yours attacks`,
      }));
  }
  if (!costs) return [];
  const groups = groupByDefender(eligible, assignment);
  // "No more than two creatures can attack you each combat" (Crawlspace): a restriction, so it
  // holds over any requirement to attack (CR 508.1c-d). Attacks on planeswalkers don't count.
  for (const group of groups) {
    const limit = attackerLimitFor(ctx, group.defenderId);
    if (!group.atPlaneswalker && group.creatures.length > limit)
      return group.creatures.map((creature) => ({
        subjectId: creature.id,
        kind: 'attackerLimit' as const,
        message: `No more than ${limit} creature${limit === 1 ? '' : 's'} can attack ${group.defenderId} each combat`,
      }));
  }
  // Under such a limit not every creature that must attack may have room, so the declaration as a
  // whole has to obey as many requirements as any could (CR 508.1d).
  const opponents = playersInApnapOrder(ctx).filter((p) => p.id !== attackingPlayerId);
  if (attackersLimited(ctx, eligible, opponents)) {
    const { plan, obeyed } = mostRequiredAttack(ctx, assignment, eligible, opponents);
    const gains = eligible.map((creature) => ({
      creature,
      gain:
        obeyed(creature.id, plan.get(creature.id) ?? null) -
        obeyed(creature.id, assignment.get(creature.id) ?? null),
    }));
    if (gains.reduce((sum, { gain }) => sum + gain, 0) > 0)
      return gains
        .filter(({ gain }) => gain > 0)
        .map(({ creature }) => ({
          subjectId: creature.id,
          kind: 'mustAttack' as const,
          message:
            (assignment.get(creature.id) ?? null) === null
              ? `${creature.name} must attack if able`
              : `${creature.name} must attack another player if able`,
        }));
  }
  const { mana: totalCost, life: totalLife } = totalAttackCost(ctx, groups);
  if (totalPips(totalCost) === 0 && totalLife === 0) return [];
  const attacking = groups.flatMap((group) => group.creatures);
  if (canPayAttackCosts(ctx, attackingPlayerId, totalCost, totalLife, attacking)) return [];
  const violations: CombatViolation[] = [];
  for (const { defenderId, atPlaneswalker, creatures } of groups) {
    for (const creature of creatures) {
      if (attackIsFree(ctx, defenderId, atPlaneswalker, creature)) continue;
      violations.push({
        subjectId: creature.id,
        kind: 'attackTax',
        message: `Not enough mana or life to pay the combined attack tax for every creature attacking ${
          atPlaneswalker ? `${defenderId}'s planeswalkers` : defenderId
        } at once`,
      });
    }
  }
  return violations;
}

/** Pay every defender's attack tax once (jointly, per group) and commit the whole set (CR 508.1a/f). */
function* applyAttackDeclaration(
  ctx: GameContext,
  ap: EnginePlayerState,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
): GameGen<void> {
  const groups = groupByDefender(eligible, assignment);
  // War's Toll: every attacker that could attack for free was required to (Firkraag reads it).
  // Judged against the declaration as made, before any attacker taps (CR 508.1d).
  const allMustAttack = attacksWithAll(ctx, ap.id);
  const hadToAttack = new Map(
    groups.flatMap(({ creatures }) =>
      creatures.map((creature) => [
        creature.id,
        mustAttackNow(ctx, creature, eligible, opponents) ||
          (allMustAttack && freeAttackTargetsFor(ctx, creature, opponents).length > 0),
      ]),
    ),
  );
  // CR 508.1f taps every attacker before 508.1g-h determines and pays the costs, so no attacker
  // without vigilance pays an attack tax, for its own defender or another.
  for (const { creatures } of groups)
    for (const creature of creatures)
      commitAttacker(
        ctx,
        creature,
        assignment.get(creature.id) as AttackChoice,
        ap.id,
        hadToAttack.get(creature.id) === true,
      );
  yield* offerExert(
    ctx,
    ap.id,
    groups.flatMap(({ creatures }) => creatures),
  );
  yield* offerEnlist(
    ctx,
    ap.id,
    groups.flatMap(({ creatures }) => creatures),
  );
  yield* payAttackCosts(ctx, ap.id, groups);
}

/** Enlist (CR 702.154a): each instance may tap one creature that isn't attacking (CR 508.1g). */
function* offerEnlist(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  attacking: readonly EnginePermanent[],
): GameGen<void> {
  for (const creature of attacking) {
    const instances = gatherRuleStatics(ctx).filter(
      (entry) => entry.static.kind === 'enlist' && entry.sourceCardId === creature.cardId,
    ).length;
    for (let i = 0; i < instances; i++) {
      const tapped: EnginePermanent | null = yield* chooseCard<EnginePermanent>(ctx, {
        player: attackingPlayerId,
        prompt: `${creature.name}: enlist a creature? Tap it to add its power.`,
        cards: ctx.state.battlefield
          .filter(
            (perm) =>
              perm.controllerId === attackingPlayerId &&
              !perm.tapped &&
              perm.attacking === null &&
              computeCharacteristics(ctx, perm).types.includes('Creature') &&
              !isSummoningSick(ctx, perm),
          )
          .sort((a, b) => effectivePT(ctx, b).power - effectivePT(ctx, a).power),
        type: 'enlist',
        verb: 'Enlist',
        decline: { type: 'decline', description: "Don't enlist", verb: 'Decline' },
      });
      if (tapped === null) break;
      tapped.tapped = true;
      queueTriggersForObject(ctx, 'becomesTapped', tapped);
      emit(ctx, 'enlisted', { creature: creature.name, tapped: tapped.name }, attackingPlayerId);
      ctx.state.pendingTriggers.push({
        controllerId: attackingPlayerId,
        sourceCardId: creature.cardId,
        sourceObjectId: creature.id,
        sourceOracleId: creature.oracleId,
        sourceName: creature.name,
        triggerObjectCardId: tapped.cardId,
        scope: eventObjectScope(ctx, tapped),
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            {
              op: 'pumpUntilEot',
              target: 'source',
              power: { kind: 'powerOfTriggerObject' },
              toughness: { kind: 'const', n: 0 },
            },
          ],
          description: `Enlist: ${creature.name} gets +X/+0, where X is ${tapped.name}'s power.`,
        },
      });
    }
  }
}

/** "You may exert ~ as it attacks" (CR 508.1g): asked once for each such declared attacker. */
function* offerExert(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  attacking: readonly EnginePermanent[],
): GameGen<void> {
  for (const creature of attacking) {
    const offers = gatherRuleStatics(ctx).flatMap((entry) =>
      entry.static.kind === 'mayExertAsItAttacks' && entry.sourceCardId === creature.cardId
        ? [entry.static]
        : [],
    );
    for (const offer of offers) {
      if (offer.firstEachTurn === true && creature.exertedThisTurn === true) continue;
      const outcome = yield {
        decisionType: 'general',
        player: attackingPlayerId,
        prompt: `Exert ${creature.name} as it attacks? It won't untap during your next untap step.`,
        options: [
          plainOption({ type: 'exert', description: `Exert ${creature.name}`, verb: 'Exert' }),
          plainOption({ type: 'decline', description: `Don't exert it`, verb: 'Decline' }),
        ],
      };
      if (outcome.index !== 0) continue;
      exertPermanent(ctx, creature, attackingPlayerId);
      queueTriggersForObject(ctx, 'exertedAsItAttacks', creature);
    }
  }
}

/**
 * Engine-owned repair (ADR 0023 item 17) — never the caller's job, so legality can't drift from
 * whatever the caller thinks it re-derived. `'minimum-change'`: repeatedly pick the lowest-power
 * violating creature (ties broken by id, for determinism — brief §5.9) and fix just it — redirect
 * it to a free defender if a requirement makes it mandatory that it attack someone (CR 508.1d
 * never lets a repair manufacture a cost-driven "must decline" either), otherwise stand it down.
 * Bounded by a multiple of `eligible.length` retries, so a validator that can never be satisfied can't loop.
 */
function repairAttackDeclaration(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
  costs = true,
): Map<ObjectId, AttackChoice | null> {
  // The repair edits only its own copy of the assignment and reads the board (`withReadScope`).
  return withReadScope(ctx, () =>
    repairAttackDeclarationIn(ctx, attackingPlayerId, eligible, opponents, assignment, costs),
  );
}

function repairAttackDeclarationIn(
  ctx: GameContext,
  attackingPlayerId: PlayerId,
  eligible: readonly EnginePermanent[],
  opponents: readonly EnginePlayerState[],
  assignment: ReadonlyMap<ObjectId, AttackChoice | null>,
  costs = true,
): Map<ObjectId, AttackChoice | null> {
  const repaired = new Map(assignment);
  let violations = validateAttackDeclaration(ctx, attackingPlayerId, eligible, repaired, costs);
  let guard = 2 * eligible.length + 1;
  while (violations.length > 0 && guard-- > 0) {
    // A creature that can't attack alone, declared alone (CR 506.5): when it has a requirement
    // the declaration has to obey (CR 508.1d), another creature joins it; otherwise it stands down.
    const alone = violations.find((v) => v.kind === 'attackAlone');
    if (alone !== undefined) {
      const lone = eligible.find((c) => c.id === alone.subjectId) as EnginePermanent;
      const partner = mustAttackNow(ctx, lone, eligible, opponents)
        ? eligible
            .filter((c) => c.id !== lone.id && freeAttackTargetsFor(ctx, c, opponents).length > 0)
            .sort(
              (a, b) =>
                effectivePT(ctx, a).power - effectivePT(ctx, b).power || a.id.localeCompare(b.id),
            )[0]
        : undefined;
      const target =
        partner === undefined ? undefined : freeAttackTargetsFor(ctx, partner, opponents)[0];
      if (partner !== undefined && target !== undefined)
        repaired.set(partner.id, {
          defenderId: target.player.id,
          planeswalkerId: target.planeswalker?.id ?? null,
        });
      else repaired.set(lone.id, null);
      violations = validateAttackDeclaration(ctx, attackingPlayerId, eligible, repaired, costs);
      continue;
    }
    const violatedIds = new Set(violations.map((v) => v.subjectId));
    // Too many creatures attack one player: the weakest that doesn't have to attack stands down,
    // or, when every one of them has to, the weakest attacks someone else or stands down.
    if (violations.some((v) => v.kind === 'attackerLimit')) {
      const over = eligible
        .filter((c) => violatedIds.has(c.id))
        .map((creature) => ({
          creature,
          required: mustAttackNow(ctx, creature, eligible, opponents),
          power: effectivePT(ctx, creature).power,
        }))
        .sort(
          (a, b) =>
            Number(a.required) - Number(b.required) ||
            a.power - b.power ||
            a.creature.id.localeCompare(b.creature.id),
        )[0];
      if (over === undefined) break; // unreachable: every violation names an eligible subject
      const elsewhere = over.required
        ? freeAttackTargetsFor(ctx, over.creature, opponents).find((target) =>
            hasAttackRoom(ctx, target, repaired),
          )
        : undefined;
      repaired.set(
        over.creature.id,
        elsewhere === undefined
          ? null
          : {
              defenderId: elsewhere.player.id,
              planeswalkerId: elsewhere.planeswalker?.id ?? null,
            },
      );
      violations = validateAttackDeclaration(ctx, attackingPlayerId, eligible, repaired, costs);
      continue;
    }
    if (
      violations.some((v) => v.kind === 'mustAttack') &&
      attackersLimited(ctx, eligible, opponents)
    ) {
      const { plan } = mostRequiredAttack(ctx, repaired, eligible, opponents);
      for (const [id, choice] of plan) repaired.set(id, choice);
      violations = validateAttackDeclaration(ctx, attackingPlayerId, eligible, repaired, costs);
      continue;
    }
    const candidates = eligible
      .filter((c) => violatedIds.has(c.id))
      .sort(
        (a, b) => effectivePT(ctx, a).power - effectivePT(ctx, b).power || a.id.localeCompare(b.id),
      );
    const pick = candidates[0];
    if (pick === undefined) break; // unreachable: every violation names an eligible subject
    // A creature that must join the attack goes at a target it can attack for free.
    const joining = violations.some((v) => v.subjectId === pick.id && v.kind === 'attackWithAll');
    const mustAttack = joining || mustAttackNow(ctx, pick, eligible, opponents);
    const free = joining
      ? freeAttackTargetsFor(ctx, pick, opponents).find((t) => hasAttackRoom(ctx, t, repaired))
      : mustAttack
        ? requiredAttackTargets(ctx, pick, opponents).find((t) => hasAttackRoom(ctx, t, repaired))
        : undefined;
    repaired.set(
      pick.id,
      free === undefined
        ? null
        : { defenderId: free.player.id, planeswalkerId: free.planeswalker?.id ?? null },
    );
    violations = validateAttackDeclaration(ctx, attackingPlayerId, eligible, repaired, costs);
  }
  return repaired;
}

/**
 * Whoever chooses this turn's attackers and every player's blocks (Master Warcraft), or null. A
 * newer effect overrides an older one; one whose controller has left the game no longer applies
 * (CR 800.4a).
 */
function combatChooserId(ctx: GameContext, what: 'attacks' | 'blocks'): PlayerId | null {
  const entries = ctx.state.combatChoices ?? [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as CombatChoiceEntry;
    if (
      entry.turn === ctx.state.turnNumber &&
      (entry.blocksInCombat === undefined ||
        (what === 'blocks' && entry.blocksInCombat === ctx.state.currentCombatId)) &&
      !playerById(ctx, entry.casterId).hasLost
    )
      return entry.casterId;
  }
  return null;
}

/** The set-only counterpart of `buildAttackOption`: each slot is "attacks" or "stays home". */
function buildAttackSetOption(subjects: readonly AttackDeclarationSubject[]): EngineActionOption {
  const base = buildAttackOption(subjects);
  return {
    ...base,
    description: `Choose attackers (${subjects.length} eligible creature${subjects.length === 1 ? '' : 's'})`,
    data: { ...base.data, chooseAttackers: true },
    targets: subjects.map((s, i) => ({
      slot: i,
      options: [ATTACKS_TARGET, ...(s.mustAttack ? [] : [NO_ATTACK_TARGET])],
    })),
  };
}

/**
 * "You choose which creatures attack this turn" (Master Warcraft), first half: the chooser picks
 * the set from the creatures that can attack, held to the same requirements and joint rules as
 * any declaration (CR 508.1c-d, 506.5) but with no defender yet, so no cost is checked here. Asked
 * and repaired like `declareAttackers`.
 */
function* chooseAttackerSet(
  ctx: GameContext,
  ap: EnginePlayerState,
  opponents: readonly EnginePlayerState[],
  pool: readonly EnginePermanent[],
  chooserId: PlayerId,
): GameGen<EnginePermanent[]> {
  const MAX_PROPOSALS = 2;
  // Which creatures are in the set is all that matters; the defender is a placeholder.
  const stand = { defenderId: opponents[0]?.id ?? ap.id, planeswalkerId: null };
  const asAssignment = (set: ReadonlySet<ObjectId>) =>
    new Map<ObjectId, AttackChoice | null>(pool.map((c) => [c.id, set.has(c.id) ? stand : null]));
  let rejection: CombatRejection | undefined;
  let set = new Set<ObjectId>();
  for (let attempt = 1; attempt <= MAX_PROPOSALS; attempt++) {
    const subjects = buildAttackSubjects(ctx, pool, opponents);
    const outcome = yield {
      decisionType: 'declareAttackers',
      player: chooserId,
      prompt:
        attempt === 1
          ? `Choose which of ${ap.id}'s creatures attack: ${pool.length} eligible creature${pool.length === 1 ? '' : 's'}`
          : `Choose which of ${ap.id}'s creatures attack — fix the flagged problems and try again`,
      options: [buildAttackSetOption(subjects)],
      presentationAttackDeclaration: {
        subjects,
        mode: 'chooseAttackers',
        attackingPlayer: ap.id,
        ...(rejection !== undefined ? { rejection } : {}),
      },
    };
    set = new Set(
      pool.filter((_, i) => outcome.targets.get(i) === ATTACKS_TARGET).map((c) => c.id),
    );
    for (const subject of subjects) {
      if (subject.mustAttack && !set.has(subject.subjectId)) {
        throw new Error(
          `engine bug: ${subject.subjectId} must attack but was left out of the chosen set`,
        );
      }
    }
    const violations = validateAttackDeclaration(ctx, ap.id, pool, asAssignment(set), false);
    if (violations.length === 0) return pool.filter((c) => set.has(c.id));
    rejection = { violations };
  }
  const repaired = repairAttackDeclaration(ctx, ap.id, pool, opponents, asAssignment(set), false);
  emit(
    ctx,
    'attackDeclarationRepaired',
    { violations: rejection?.violations.length ?? 0 },
    chooserId,
  );
  return pool.filter((c) => repaired.get(c.id) !== null && repaired.get(c.id) !== undefined);
}

/**
 * Second half: the attacking player chooses what each chosen creature attacks and pays for it
 * (CR 508.1b, 508.1g). A creature with a way to attack that costs nothing must attack one; one
 * that could attack only by paying may be declined (CR 508.1d), and is then left out of the
 * assignment for the chooser to choose again. Asked and repaired like `declareAttackers`.
 */
function* assignChosenAttackers(
  ctx: GameContext,
  ap: EnginePlayerState,
  opponents: readonly EnginePlayerState[],
  members: readonly EnginePermanent[],
  chooserId: PlayerId,
): GameGen<Map<ObjectId, AttackChoice | null>> {
  const MAX_PROPOSALS = 2;
  let rejection: CombatRejection | undefined;
  let assignment: Map<ObjectId, AttackChoice | null> = new Map();
  for (let attempt = 1; attempt <= MAX_PROPOSALS; attempt++) {
    const subjects = buildAttackSubjects(ctx, members, opponents).map((subject) => ({
      ...subject,
      mustAttack:
        freeAttackTargetsFor(
          ctx,
          members.find((c) => c.id === subject.subjectId) as EnginePermanent,
          opponents,
        ).length > 0,
    }));
    const outcome = yield {
      decisionType: 'declareAttackers',
      player: ap.id,
      prompt:
        attempt === 1
          ? `Choose what each of the ${members.length} creature${members.length === 1 ? '' : 's'} ${chooserId} chose attacks`
          : 'Choose what each chosen creature attacks — fix the flagged problems and try again',
      options: [buildAttackOption(subjects)],
      presentationAttackDeclaration: {
        subjects,
        mode: 'assignChosen',
        attackingPlayer: ap.id,
        chosenBy: chooserId,
        ...(rejection !== undefined ? { rejection } : {}),
      },
    };
    assignment = readAttackAssignment(ctx, outcome, members);
    for (const subject of subjects) {
      if (subject.mustAttack && assignment.get(subject.subjectId) === null) {
        throw new Error(`engine bug: ${subject.subjectId} must attack but was left undeclared`);
      }
    }
    const violations = validateAttackDeclaration(ctx, ap.id, members, assignment);
    if (violations.length === 0) return assignment;
    rejection = { violations };
  }
  const repaired = repairAttackDeclaration(ctx, ap.id, members, opponents, assignment);
  emit(ctx, 'attackDeclarationRepaired', { violations: rejection?.violations.length ?? 0 }, ap.id);
  return repaired;
}

/**
 * Declare attackers when someone else chooses which creatures attack (Master Warcraft): the
 * chooser picks the set, the attacking player picks what each attacks, and a creature whose cost
 * they decline can't attack, so the chooser chooses again among the rest (CR 508.1g-h).
 */
function* declareChosenAttackers(
  ctx: GameContext,
  ap: EnginePlayerState,
  opponents: readonly EnginePlayerState[],
  eligible: readonly EnginePermanent[],
  chooserId: PlayerId,
): GameGen<void> {
  const declined = new Set<ObjectId>();
  for (let round = 0; round <= eligible.length; round++) {
    const pool = eligible.filter(
      (c) => !declined.has(c.id) && attackTargetsFor(ctx, c, opponents).length > 0,
    );
    if (pool.length === 0) return;
    const members = yield* chooseAttackerSet(ctx, ap, opponents, pool, chooserId);
    if (members.length === 0) return;
    const assignment = yield* assignChosenAttackers(ctx, ap, opponents, members, chooserId);
    const dropped = members.filter((c) => (assignment.get(c.id) ?? null) === null);
    if (dropped.length === 0) {
      yield* applyAttackDeclaration(ctx, ap, members, opponents, assignment);
      return;
    }
    for (const creature of dropped) declined.add(creature.id);
  }
}

/**
 * Each creature's "had to attack this combat" flag starts the declaration cleared, judged one
 * creature at a time on the board as the clearing leaves it. Which permanents are creatures is
 * judged in a read scope and the flags are cleared after it closes. Clearing a flag that is
 * already off changes nothing a layer reads, so the scan goes on past it; clearing one that is on
 * can (a "had to attack" condition), so the scan stops there and resumes after it on the changed
 * board, as the one-by-one loop did.
 */
function clearHadToAttack(ctx: GameContext): void {
  const battlefield = ctx.state.battlefield;
  for (let start = 0; start < battlefield.length;) {
    const scan = withReadScope(ctx, () => {
      const creatures: EnginePermanent[] = [];
      for (let index = start; index < battlefield.length; index++) {
        const perm = battlefield[index]!;
        if (!isCreaturePermanent(ctx, perm)) continue;
        creatures.push(perm);
        if (perm.hadToAttackThisCombat === true) return { creatures, next: index + 1 };
      }
      return { creatures, next: battlefield.length };
    });
    for (const perm of scan.creatures) perm.hadToAttackThisCombat = false;
    start = scan.next;
  }
}

/**
 * Declare attackers (CR 508.1): one batched propose-and-validate decision for the whole set
 * (ADR 0023 items 13/14), replacing the old per-creature loop. Attacking as a joint decision
 * can't be expressed as a flat "pick one option" menu — n creatures against k opponents is
 * (k+1)^n candidate declarations — so the engine surfaces every eligible creature and its legal
 * defenders together (`buildAttackSubjects`) and the caller proposes a full assignment instead
 * of building one up choice by choice. The engine still validates and still rejects anything it
 * didn't sanction; only the shape of asking changed; see the ADR's Context section.
 *
 * A rejected proposal is re-asked once, with the violation attached (item 16) so a caller that
 * reads it can fix what it missed. A second failure is repaired by the engine itself (item 17) —
 * never a guarantee the caller has to uphold — so the game never stalls on an uncooperative or
 * unlucky proposer.
 */
function* declareAttackers(ctx: GameContext): GameGen<void> {
  const ap = playerById(ctx, ctx.state.currentTurnPlayer);
  const opponents = playersInApnapOrder(ctx).filter((p) => p.id !== ap.id);
  clearHadToAttack(ctx);
  // Snapshot up front: declaring the set taps attackers but cannot change whether any *other*
  // creature was eligible to be in it.
  const eligible = withReadScope(ctx, () =>
    creaturesOf(ctx, ap.id).filter((c) => canAttack(ctx, c)),
  );

  const chooserId = combatChooserId(ctx, 'attacks');
  if (chooserId !== null && chooserId !== ap.id)
    yield* declareChosenAttackers(ctx, ap, opponents, eligible, chooserId);
  else if (eligible.length > 0) {
    const MAX_PROPOSALS = 2;
    let rejection: CombatRejection | undefined;
    let lastAssignment: Map<ObjectId, AttackChoice | null> = new Map();
    let applied = false;

    for (let attempt = 1; attempt <= MAX_PROPOSALS; attempt++) {
      const limited = attackersLimited(ctx, eligible, opponents);
      const subjects = buildAttackSubjects(ctx, eligible, opponents, limited);
      const outcome = yield {
        decisionType: 'declareAttackers',
        player: ap.id,
        prompt:
          attempt === 1
            ? `Declare attackers: ${eligible.length} eligible creature${eligible.length === 1 ? '' : 's'}`
            : 'Declare attackers — fix the flagged problems and try again',
        options: [buildAttackOption(subjects)],
        presentationAttackDeclaration: {
          subjects,
          ...(rejection !== undefined ? { rejection } : {}),
        },
      };
      lastAssignment = readAttackAssignment(ctx, outcome, eligible);
      // Defense in depth: `Engine.submit()` already refuses a response missing a value for a
      // slot with more than one legal option (which `mustAttack` guarantees for a goaded
      // creature's slot — CR 508.1d, item 19), but code driving this generator directly (tests,
      // `pump()`) bypasses that layer, so re-assert the invariant here rather than silently
      // treating an unspecified mustAttack subject as "declines".
      for (const subject of subjects) {
        if (subject.mustAttack && lastAssignment.get(subject.subjectId) === null) {
          throw new Error(
            `engine bug: ${subject.subjectId} must attack (goaded) but was left undeclared`,
          );
        }
      }
      const violations = validateAttackDeclaration(ctx, ap.id, eligible, lastAssignment);
      if (violations.length === 0) {
        yield* applyAttackDeclaration(ctx, ap, eligible, opponents, lastAssignment);
        applied = true;
        break;
      }
      rejection = { violations };
    }

    if (!applied) {
      const repaired = repairAttackDeclaration(ctx, ap.id, eligible, opponents, lastAssignment);
      yield* applyAttackDeclaration(ctx, ap, eligible, opponents, repaired);
      emit(
        ctx,
        'attackDeclarationRepaired',
        { violations: rejection?.violations.length ?? 0 },
        ap.id,
      );
      debug(ctx, 'combat', `attack declaration repaired by the engine for ${ap.id}`);
    }
  }

  const declared = attackers(ctx);
  // Boast (CR 702.146a): "activate only if this creature attacked this turn" — tracked
  // separately from `attacking` (which clears at end of combat) so the check still holds
  // in a later main phase.
  for (const perm of declared) {
    perm.attackedThisTurn = true;
    perm.timesAttackedThisTurn = (perm.timesAttackedThisTurn ?? 0) + 1;
  }
  if (declared.length > 0) {
    recordAttackedHistory(ctx, declared);
    ctx.state.declaredAttackers = {
      combatId: ctx.state.currentCombatId,
      attackerIds: declared.map(({ id }) => id),
    };
    (ctx.state.attackedThisTurnPlayers ??= {})[ap.id] = true;
    const before = (ctx.state.attackersThisTurn ??= {})[ap.id] ?? [];
    ctx.state.attackersThisTurn[ap.id] = [
      ...new Set([...before, ...declared.map((attacker) => attacker.id)]),
    ];
    ((ctx.state.combatAttacks ??= {})[ap.id] ??= { latest: [], before: [] }).latest = declared
      .filter(({ attacking, attackingPlaneswalker }) => attacking && attackingPlaneswalker === null)
      .map(({ id, attacking }) => ({ attackerId: id, playerId: attacking as PlayerId }));
    const attacked = ((ctx.state.attackedOnOwnTurns ??= {})[ap.id] ??= { latest: [], before: [] });
    // Attacking a planeswalker isn't attacking its controller (CR 506.2).
    for (const { attacking, attackingPlaneswalker } of declared)
      if (attacking !== null && attackingPlaneswalker === null)
        if (!attacked.latest.includes(attacking)) attacked.latest.push(attacking);
    (((ctx.state.turnHistory ??= {}).attackPowers ??= {})[ap.id] ??= []).push(
      declared.reduce((sum, attacker) => sum + effectivePT(ctx, attacker).power, 0),
    );
  }
  const defendingPlayers = [...new Set(declared.map((a) => a.attacking as PlayerId))];
  for (const defId of defendingPlayers) {
    // The defending player is woken for an attack on their planeswalker too (CR 509.1).
    playerById(ctx, defId).yieldUntilEndOfTurn = false;
    // "Whenever enchanted player is attacked" (CR 508.3b) needs a creature attacking the player
    // itself; attacking only their planeswalkers doesn't.
    if (!declared.some((a) => isAttackingPlayer(a, defId))) continue;
    const auras = ctx.state.battlefield.filter((p) => p.attachedTo === defId);
    for (const aura of auras) {
      queueTriggersForEvent(ctx, 'enchantedPlayerAttacked', [
        {
          permanent: aura,
          playerId: ap.id,
          attackers: declared.filter((a) => isAttackingPlayer(a, defId)),
        },
      ]);
    }
  }
  ctx.state.combat = {
    defendingPlayers,
  };
  // CR 508.2: "whenever ~ attacks" triggers fire once the whole set is declared, not as each
  // creature is committed — so this is deliberately outside the declaration loop. They wait in
  // `pendingTriggers` until the declare-attackers step's priority checkpoint.
  //
  // The whole set goes in one call so that an aggregate trigger ("whenever one or more Dragons
  // you control attack") sees its count. Per-attacker triggers still fire once each.
  queueTriggersForEvent(
    ctx,
    'attacks',
    declared.map((permanent) => ({ permanent, playerId: permanent.controllerId })),
  );
  queueAttackDeclarationTriggers(ctx, declared);
  queueRingAttackTriggers(ctx, declared);
  emit(ctx, 'attackersDeclared', { count: declared.length }, ap.id);
}

interface BlockCandidate {
  blocker: EnginePermanent;
  blockable: EnginePermanent[];
  /** It must block something: "blocks this turn if able", or it can block a lure (CR 509.1c). */
  mustBlock: boolean;
}

/** One defending player's possible blocks, and what its lures ask of the whole declaration. */
interface BlockCandidates {
  candidates: BlockCandidate[];
  requirements?: { problem: BlockRequirementProblem; most: number };
}

/** The blockers one defending player could declare right now (evasion/protection, CR 509.1b),
 * snapshotted up front — assigning one block never taps the blocker or removes an attacker, so
 * it can't change whether another candidate is still eligible. */
function blockCandidatesFor(
  ctx: GameContext,
  defenderId: PlayerId,
  incoming: readonly EnginePermanent[],
): BlockCandidates {
  return withReadScope(ctx, () => {
    const able = creaturesOf(ctx, defenderId)
      .map((blocker) => ({ blocker, blockable: incoming.filter((a) => canBlock(ctx, blocker, a)) }))
      .filter(({ blockable }) => blockable.length > 0);
    const lures = new Map(
      incoming.flatMap((attacker) => {
        const requirements = lureRequirements(ctx, attacker);
        return requirements === 0 ? [] : [[attacker.id, requirements] as const];
      }),
    );
    // A block that costs anything is never required (CR 509.1c).
    if (ctx.state.turnHistory?.blockTax !== undefined)
      return { candidates: able.map((entry) => ({ ...entry, mustBlock: false })) };
    // Irresistible Prey: one requirement, obeyed however many creatures block it.
    const mustBeBlocked = new Map(
      incoming.flatMap(({ id, mustBeBlocked: until }) => {
        const wanted = until?.turn === ctx.state.turnNumber ? until.times : 0;
        return wanted === 0 ? [] : [[id, wanted] as const];
      }),
    );
    /** "Blocks that Wolf this combat if able" (Tolsimir), Grappling Hook: one attacker, named. */
    const named = (blocker: EnginePermanent, attackerId: ObjectId): number =>
      (blocker.mustBlockAttackers ?? []).filter(
        (one) => one.attackerId === attackerId && one.combatId === ctx.state.currentCombatId,
      ).length +
      (blocker.mustBlockAttackersThisTurn ?? []).filter((id) => id === attackerId).length;
    const namesSome = able.some(({ blocker, blockable }) =>
      blockable.some(({ id }) => named(blocker, id) > 0),
    );
    const mustBlock = (blocker: EnginePermanent): boolean => blocker.mustBlockThisTurn === true;
    if (lures.size === 0 && mustBeBlocked.size === 0 && !namesSome)
      return {
        candidates: able.map((entry) => ({ ...entry, mustBlock: mustBlock(entry.blocker) })),
      };

    // Lures: only declarations that obey as many requirements as possible are legal (CR 509.1c),
    // so each creature is offered the blocks some such declaration has.
    const groups = new Map(incoming.map((attacker) => [attacker.id, groupBounds(ctx, attacker)]));
    const weights = able.map(({ blocker, blockable }) => ({
      id: blocker.id,
      weights: new Map(
        blockable.map((attacker) => [
          attacker.id,
          (lures.get(attacker.id) ?? 0) +
            named(blocker, attacker.id) +
            (mustBlock(blocker) ? 1 : 0),
        ]),
      ),
    }));
    const problem: BlockRequirementProblem = {
      blockers: weights,
      groups,
      cantBlockAlone: new Set(
        able
          .filter(({ blocker }) => cantActAlone(ctx, blocker, 'cantBlockAlone'))
          .map(({ blocker }) => blocker.id),
      ),
      ...(mustBeBlocked.size === 0 ? {} : { mustBeBlocked }),
    };
    const most = mostRequirements(problem)?.obeyed ?? 0;
    /** Whether some best declaration has `blocker` block `attacker` (or nothing). */
    const possible = (blocker: ObjectId, attacker: ObjectId | null): boolean => {
      const only = weights.map((entry) =>
        entry.id !== blocker
          ? entry
          : {
              id: blocker,
              weights: new Map([...entry.weights].filter(([id]) => id === attacker)),
            },
      );
      const insist = attacker === null ? [] : [blocker];
      return mostRequirements({ ...problem, blockers: only }, undefined, insist)?.obeyed === most;
    };
    return {
      candidates: able.map(({ blocker, blockable }, index) => {
        const own = weights[index]!.weights;
        const free = possible(blocker.id, null);
        const offered = blockable.filter(({ id }) =>
          free && own.get(id) === 0 ? true : possible(blocker.id, id),
        );
        return {
          blocker,
          blockable: offered.length > 0 ? offered : blockable,
          mustBlock: !free,
        };
      }),
      requirements: { problem, most },
    };
  });
}

/** "Can't block unless their controller pays {X} for each blocking creature" (War Cadence). */
const blockTaxFor = (ctx: GameContext, blocking: number): ParsedManaCost => ({
  ...emptyCost(),
  generic: blocking * (ctx.state.turnHistory?.blockTax ?? 0),
});

/** Whether the creatures' controller can pay for this many of them to block (CR 509.1d-f). */
function canPayBlockTax(ctx: GameContext, defenderId: PlayerId, blocking: number): boolean {
  const cost = blockTaxFor(ctx, blocking);
  if (cost.generic === 0) return true;
  const player = playerById(ctx, defenderId);
  return canPay(
    cost,
    player.manaEntries,
    manaSourcesFor(ctx, defenderId),
    allowanceFor(ctx, defenderId, { kind: 'other' }),
    player.life,
  );
}

/** How many creatures may block an attacker, when any do. */
function groupBounds(
  ctx: GameContext,
  attacker: EnginePermanent,
): { min: number; max: number | null } {
  return {
    min: Math.max(hasKeyword(ctx, attacker, 'menace') ? 2 : 1, minBlockersOf(ctx, attacker)),
    max: maxBlockersOf(ctx, attacker),
  };
}

/**
 * How many "all creatures able to block enchanted creature do so" effects (Lure, Taunting Elf)
 * apply to an attacker: each is a requirement of its own (CR 509.1c).
 */
function lureRequirements(ctx: GameContext, attacker: EnginePermanent): number {
  return gatherRuleStatics(ctx).filter(
    (entry) =>
      entry.static.kind === 'mustBeBlockedByAll' &&
      matchesSelector(ctx, attacker, entry.static.filter, ruleStaticView(ctx, entry)),
  ).length;
}

/** Build the per-creature legal-attacker set for every blocking candidate — the blocker-side
 * mirror of `buildAttackSubjects`. What this does NOT check is menace (CR 702.111b): whether an
 * attacker ends up with fewer than two blockers is a property of the whole proposed set, so it's
 * `validateBlockDeclaration`'s job, run after the whole set is known. */
function buildBlockSubjects(
  ctx: GameContext,
  candidates: readonly BlockCandidate[],
): BlockDeclarationSubject[] {
  return candidates.map(({ blocker, blockable, mustBlock }) => {
    const pt = effectivePT(ctx, blocker);
    return {
      subjectId: blocker.id,
      name: blocker.name,
      power: pt.power,
      toughness: pt.toughness,
      attackers: blockable.map((a) => {
        const apt = effectivePT(ctx, a);
        return { attackerId: a.id, name: a.name, power: apt.power, toughness: apt.toughness };
      }),
      mustBlock,
    };
  });
}

/** The single `EngineActionOption` a batched block declaration is proposed against — the
 * blocker-side mirror of `buildAttackOption`: one target slot per subject, that creature's legal
 * attackers plus `NO_BLOCK_TARGET`, omitted when `mustBlock`. */
function buildBlockOption(
  subjects: readonly BlockDeclarationSubject[],
  /** Set when someone else chooses this defending player's blocks (Master Warcraft). */
  blockingPlayer?: PlayerId,
): EngineActionOption {
  return {
    type: 'blockDeclaration',
    description: `Declare blockers (${subjects.length} eligible creature${subjects.length === 1 ? '' : 's'})`,
    data: {
      subjects: subjects.map((s) => ({
        subjectId: s.subjectId,
        power: s.power,
        toughness: s.toughness,
        mustBlock: s.mustBlock,
      })),
      ...(blockingPlayer !== undefined ? { blockingPlayer } : {}),
    },
    targets: subjects.map((s, i) => ({
      slot: i,
      options: [...s.attackers.map((a) => a.attackerId), ...(s.mustBlock ? [] : [NO_BLOCK_TARGET])],
    })),
  };
}

/** Read a proposed declaration back out of the outcome's per-slot target choices. */
function readBlockAssignment(
  outcome: DecisionOutcome,
  candidates: readonly BlockCandidate[],
): Map<ObjectId, ObjectId | null> {
  const assignment = new Map<ObjectId, ObjectId | null>();
  for (let i = 0; i < candidates.length; i++) {
    const { blocker } = candidates[i] as BlockCandidate;
    const chosen = outcome.targets.get(i);
    assignment.set(
      blocker.id,
      chosen === undefined || chosen === NO_BLOCK_TARGET ? null : (chosen as ObjectId),
    );
  }
  return assignment;
}

function groupByAttacker(
  candidates: readonly BlockCandidate[],
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
): Map<ObjectId, EnginePermanent[]> {
  const byAttacker = new Map<ObjectId, EnginePermanent[]>();
  for (const { blocker } of candidates) {
    const attackerId = assignment.get(blocker.id);
    if (attackerId === null || attackerId === undefined) continue;
    const group = byAttacker.get(attackerId);
    if (group === undefined) byAttacker.set(attackerId, [blocker]);
    else group.push(blocker);
  }
  return byAttacker;
}

/**
 * The one thing per-slot legality (`buildBlockSubjects`) can't check: menace (CR 702.111b) — an
 * attacker with menace is illegal to block with fewer than two creatures, which is a property of
 * how many proposed blockers land on it, not of any one blocker's own legal-attacker list.
 */
function validateBlockDeclaration(
  ctx: GameContext,
  { candidates, requirements }: BlockCandidates,
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
): CombatViolation[] {
  const byAttacker = groupByAttacker(candidates, assignment);
  const violations: CombatViolation[] = [];
  for (const [attackerId, blockers] of byAttacker) {
    const attacker = findPermanent(ctx, attackerId);
    if (attacker === undefined) continue;
    if (hasKeyword(ctx, attacker, 'menace') && blockers.length < 2)
      for (const blocker of blockers) {
        violations.push({
          subjectId: blocker.id,
          kind: 'menace',
          message: `${attacker.name} has menace and can't be blocked by only one creature`,
        });
      }
    // "Can't be blocked by more than one creature": the blockers past the limit are flagged.
    const most = maxBlockersOf(ctx, attacker);
    if (most !== null && blockers.length > most)
      for (const blocker of blockers) {
        violations.push({
          subjectId: blocker.id,
          kind: 'maxBlockers',
          message: `${attacker.name} can't be blocked by more than ${most === 1 ? 'one creature' : `${most} creatures`}`,
        });
      }
    // "Can't be blocked except by N or more creatures": none, or at least N.
    const needed = minBlockersOf(ctx, attacker);
    if (needed > 2 && blockers.length < needed)
      for (const blocker of blockers) {
        violations.push({
          subjectId: blocker.id,
          kind: 'minBlockers',
          message: `${attacker.name} can't be blocked except by ${needed} or more creatures`,
        });
      }
  }
  // CR 506.5: a creature that can't block alone blocks only if another creature of the same
  // defending player is declared as a blocker too (this is that player's whole declaration).
  const blocking = candidates.filter(
    ({ blocker }) => (assignment.get(blocker.id) ?? null) !== null,
  );
  const defenderId = blocking[0]?.blocker.controllerId;
  if (defenderId !== undefined && !canPayBlockTax(ctx, defenderId, blocking.length))
    for (const { blocker } of blocking)
      violations.push({
        subjectId: blocker.id,
        kind: 'blockTax',
        message: `Not enough mana to pay for every blocking creature at once`,
      });
  const lone = blocking.length === 1 ? blocking[0]?.blocker : undefined;
  if (lone !== undefined && cantActAlone(ctx, lone, 'cantBlockAlone'))
    violations.push({
      subjectId: lone.id,
      kind: 'blockAlone',
      message: `${lone.name} can't block alone`,
    });
  // CR 509.1c: a legal declaration obeys as many requirements as any legal one could.
  if (requirements !== undefined && violations.length === 0) {
    const { problem, most } = requirements;
    const obeyedBy = (id: ObjectId, blocks: ReadonlyMap<ObjectId, ObjectId | null>): number =>
      problem.blockers.find((entry) => entry.id === id)?.weights.get(blocks.get(id) ?? '') ?? 0;
    const blocked = new Set(assignment.values());
    const obeyed =
      candidates.reduce((sum, { blocker }) => sum + obeyedBy(blocker.id, assignment), 0) +
      [...(problem.mustBeBlocked ?? [])].reduce(
        (sum, [attackerId, wanted]) => sum + (blocked.has(attackerId) ? wanted : 0),
        0,
      );
    if (obeyed < most) {
      const blocks = mostRequirements(problem, assignment)?.blocks ?? new Map<ObjectId, ObjectId>();
      for (const { blocker } of candidates)
        if (obeyedBy(blocker.id, blocks) > obeyedBy(blocker.id, assignment))
          violations.push({
            subjectId: blocker.id,
            kind: 'blockRequirement',
            message: `${blocker.name} must block ${findPermanent(ctx, blocks.get(blocker.id)!)?.name ?? 'an attacker'}: every creature able to block it does`,
          });
      // An attacker that must be blocked, and isn't: the creature that could block it is named.
      for (const [blockerId, attackerId] of blocks)
        if (problem.mustBeBlocked?.has(attackerId) === true && !blocked.has(attackerId))
          violations.push({
            subjectId: blockerId,
            kind: 'blockRequirement',
            message: `${findPermanent(ctx, attackerId)?.name ?? 'An attacker'} must be blocked this turn if able`,
          });
    }
  }
  return violations;
}

/** The further attackers each blocker blocks, beside the one in the declaration itself. */
type ExtraBlocks = ReadonlyMap<ObjectId, readonly ObjectId[]>;

/** How many creatures beyond the first `blocker` can block (CR 509.1b). Effects add up. */
function additionalBlocksOf(ctx: GameContext, blocker: EnginePermanent): number {
  if (blocker.blocksAnyNumberTurn === ctx.state.turnNumber) return Infinity;
  let additional = 0;
  for (const entry of gatherRuleStatics(ctx)) {
    if (entry.static.kind !== 'blocksAdditional') continue;
    if (!matchesSelector(ctx, blocker, entry.static.creatures, ruleStaticView(ctx, entry)))
      continue;
    const more = entry.static.additional;
    additional += more === 'any' ? Infinity : more;
  }
  return additional;
}

/**
 * The rest of the declaration for creatures that can block additional creatures: each one that
 * blocks is asked for its further attackers before any block is committed, so every block is
 * still declared at once (CR 509.1). An attacker's limits count the whole group: a pick that could
 * no longer reach "two or more blockers" isn't offered, and picks whose group ends up too small
 * are dropped. A lured blocker has no choice about an attacker it can legally add (CR 509.1c).
 */
function* chooseExtraBlocks(
  ctx: GameContext,
  { candidates }: BlockCandidates,
  incoming: readonly EnginePermanent[],
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
  chooserId: PlayerId,
): GameGen<ExtraBlocks> {
  const extra = new Map<ObjectId, ObjectId[]>();
  if (incoming.length < 2) return extra;
  const left = new Map<ObjectId, number>();
  for (const { blocker } of candidates) {
    const additional =
      (assignment.get(blocker.id) ?? null) === null ? 0 : additionalBlocksOf(ctx, blocker);
    if (additional > 0) left.set(blocker.id, additional);
  }
  if (left.size === 0) return extra;
  const blocks = (blocker: EnginePermanent, attackerId: ObjectId): boolean =>
    assignment.get(blocker.id) === attackerId ||
    extra.get(blocker.id)?.includes(attackerId) === true;
  const groupSize = (attackerId: ObjectId): number =>
    candidates.filter(({ blocker }) => blocks(blocker, attackerId)).length;
  const multi = candidates.map(({ blocker }) => blocker).filter(({ id }) => left.has(id));
  const bounds = new Map(incoming.map((attacker) => [attacker.id, groupBounds(ctx, attacker)]));

  for (const [index, blocker] of multi.entries()) {
    const later = multi.slice(index + 1);
    while ((left.get(blocker.id) ?? 0) > 0) {
      const open = incoming.filter((attacker) => {
        if (blocks(blocker, attacker.id) || !canBlock(ctx, blocker, attacker)) return false;
        const { min, max } = bounds.get(attacker.id)!;
        const size = groupSize(attacker.id) + 1;
        if (max !== null && size > max) return false;
        const couldJoin = later.filter(
          (other) => !blocks(other, attacker.id) && canBlock(ctx, other, attacker),
        ).length;
        return size + couldJoin >= min;
      });
      const lured = open.filter(
        (attacker) =>
          lureRequirements(ctx, attacker) > 0 &&
          groupSize(attacker.id) + 1 >= bounds.get(attacker.id)!.min,
      );
      const picked: EnginePermanent | null =
        lured.length === 1
          ? lured[0]!
          : yield* chooseCard(ctx, {
              player: chooserId,
              prompt: `${blocker.name} can block another creature. Which one?`,
              cards: lured.length > 0 ? lured : open,
              type: 'blockAnother',
              verb: 'Block',
              describe: (attacker) => `${blocker.name} also blocks ${attacker.name}`,
              ...(lured.length > 0
                ? {}
                : { decline: { type: 'decline', description: 'Block no more', verb: 'Done' } }),
            });
      if (picked === null) break;
      extra.set(blocker.id, [...(extra.get(blocker.id) ?? []), picked.id]);
      left.set(blocker.id, left.get(blocker.id)! - 1);
    }
  }
  for (const [attackerId, { min }] of bounds) {
    if (groupSize(attackerId) >= min) continue;
    for (const [id, attackerIds] of extra)
      extra.set(
        id,
        attackerIds.filter((other) => other !== attackerId),
      );
  }
  return extra;
}

/** Commit the whole validated block set (CR 509.1c). */
function applyBlockDeclaration(
  ctx: GameContext,
  defenderId: PlayerId,
  candidates: readonly BlockCandidate[],
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
  extra: ExtraBlocks,
): void {
  const isLegendary = (perm: EnginePermanent): boolean =>
    computeCharacteristics(ctx, perm).supertypes.includes('Legendary');
  const byAttacker = groupByAttacker(candidates, assignment);
  for (const { blocker } of candidates)
    for (const attackerId of extra.get(blocker.id) ?? [])
      byAttacker.set(attackerId, [...(byAttacker.get(attackerId) ?? []), blocker]);
  for (const [attackerId, blockers] of byAttacker) {
    const attacker = findPermanent(ctx, attackerId);
    if (attacker === undefined) continue; // left the battlefield between propose and apply — can't happen mid-decision, defensive only
    for (const blocker of blockers) {
      const additional = assignment.get(blocker.id) !== attacker.id;
      if (additional) (blocker.alsoBlocking ??= []).push(attacker.id);
      else {
        blocker.blocking = attacker.id;
        blocker.statuses.push('blocking');
      }
      attacker.blockedByOrdered.push(blocker.id);
      if (isLegendary(attacker)) blocker.metLegendInCombatTurn = ctx.state.turnNumber;
      if (isLegendary(blocker)) attacker.metLegendInCombatTurn = ctx.state.turnNumber;
      emit(
        ctx,
        'block',
        { blocker: blocker.name, blockerCardId: blocker.cardId, attacker: attacker.name },
        defenderId,
      );
      debug(ctx, 'combat', `${blocker.name} blocks ${attacker.name}`);
      queueTriggersForEvent(ctx, 'blocks', [
        {
          permanent: blocker,
          blockedObjectId: attacker.id,
          ...(additional ? { additionalBlock: true as const } : {}),
        },
      ]);
    }
    // Bushido and similar abilities trigger once when an attacker becomes blocked, regardless
    // of how many creatures block it (CR 509.1h).
    queueTriggersForObject(ctx, 'becomesBlocked', attacker);
    // "Becomes blocked by a creature" is one event for each of them (CR 509.3d).
    queueTriggersForEvent(
      ctx,
      'blockedByCreature',
      blockers.map((blocker) => ({ permanent: attacker, blockedObjectId: blocker.id })),
    );
    queueRingBlockedTriggers(ctx, attacker, blockers);
  }
}

function* payBlockTax(
  ctx: GameContext,
  defenderId: PlayerId,
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
): GameGen<void> {
  const blocking = [...assignment.values()].filter((attackerId) => attackerId !== null).length;
  const cost = blockTaxFor(ctx, blocking);
  if (cost.generic > 0) yield* payManaCost(ctx, playerById(ctx, defenderId), cost);
}

/**
 * A group too small for menace or "can't be blocked except by N or more creatures" that holds a
 * creature required to block grows to the minimum with its controller's idle creatures able to
 * block that attacker, rather than standing the required creature down (CR 509.1c). Assigns
 * nothing unless the whole gap can be filled, and fills each attacker at most once so the repair
 * still terminates; returns whether it assigned.
 */
function fillRequiredBlockGroup(
  ctx: GameContext,
  candidates: readonly BlockCandidate[],
  repaired: Map<ObjectId, ObjectId | null>,
  violations: readonly CombatViolation[],
  filled: Set<ObjectId>,
): boolean {
  const shortIds = new Set(
    violations
      .filter((v) => v.kind === 'menace' || v.kind === 'minBlockers')
      .map((v) => v.subjectId),
  );
  for (const { blocker, mustBlock } of candidates) {
    if (!shortIds.has(blocker.id) || !mustBlock) continue;
    const attackerId = repaired.get(blocker.id);
    if (attackerId == null || filled.has(attackerId)) continue;
    const attacker = findPermanent(ctx, attackerId);
    if (attacker === undefined) continue;
    const needed = Math.max(
      hasKeyword(ctx, attacker, 'menace') ? 2 : 0,
      minBlockersOf(ctx, attacker),
    );
    const current = candidates.filter((c) => repaired.get(c.blocker.id) === attackerId).length;
    const idle = candidates.filter(
      (c) =>
        (repaired.get(c.blocker.id) ?? null) === null &&
        c.blockable.some((a) => a.id === attackerId),
    );
    if (current + idle.length < needed) continue;
    for (const partner of idle.slice(0, needed - current))
      repaired.set(partner.blocker.id, attackerId);
    filled.add(attackerId);
    return true;
  }
  return false;
}

/**
 * Engine-owned repair (ADR 0023 item 17, blocker-side) — the `repairAttackDeclaration` pattern
 * applied to menace: repeatedly pick the lowest-power violating blocker (ties broken by id) and
 * fix just it. If it's `mustBlock`, first try redirecting it to a different legal attacker whose
 * group is big enough once it joins (never manufacturing a second menace violation); otherwise, or if no
 * such attacker exists, stand it down. A too-small group holding a `mustBlock` creature is first
 * grown to its minimum when enough idle creatures can join it. Bounded by the candidate count so
 * it always terminates.
 */
function repairBlockDeclaration(
  ctx: GameContext,
  block: BlockCandidates,
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
): Map<ObjectId, ObjectId | null> {
  if (block.requirements !== undefined)
    return repairToRequirements(block, block.requirements.problem, assignment);
  const { candidates } = block;
  const repaired = new Map(assignment);
  let violations = validateBlockDeclaration(ctx, block, repaired);
  // Each candidate is stood down or redirected at most once, and each attacker filled at most once.
  let guard = 2 * candidates.length + 1;
  const filled = new Set<ObjectId>();
  while (violations.length > 0 && guard-- > 0) {
    if (fillRequiredBlockGroup(ctx, candidates, repaired, violations, filled)) {
      violations = validateBlockDeclaration(ctx, block, repaired);
      continue;
    }
    const violatedIds = new Set(violations.map((v) => v.subjectId));
    const pick = candidates
      .filter((c) => violatedIds.has(c.blocker.id))
      .sort(
        (a, b) =>
          effectivePT(ctx, a.blocker).power - effectivePT(ctx, b.blocker).power ||
          a.blocker.id.localeCompare(b.blocker.id),
      )[0];
    if (pick === undefined) break; // unreachable: every violation names a candidate
    const currentAttackerId = repaired.get(pick.blocker.id);
    // A redirect or a recruited partner never lands on an attacker already at its blocker limit.
    const hasRoom = (attacker: EnginePermanent): boolean => {
      const most = maxBlockersOf(ctx, attacker);
      return (
        most === null ||
        candidates.filter((c) => repaired.get(c.blocker.id) === attacker.id).length < most
      );
    };
    // One more blocker on `attacker` leaves a group big enough for menace and "can't be blocked
    // except by N or more creatures": it may join a group that is already big enough, or finish one.
    const joinable = (attacker: EnginePermanent): boolean => {
      const size = candidates.filter((c) => repaired.get(c.blocker.id) === attacker.id).length + 1;
      return (
        size >= (hasKeyword(ctx, attacker, 'menace') ? 2 : 1) &&
        size >= minBlockersOf(ctx, attacker) &&
        hasRoom(attacker)
      );
    };
    // A lone blocker that can't block alone stands down; no other attacker fixes that.
    const alone = violations.some(
      (v) => v.subjectId === pick.blocker.id && v.kind === 'blockAlone',
    );
    // A required blocker that can't block alone keeps its block when another of its controller's
    // idle creatures can block too (CR 506.5 counts every blocker that player declares): beside
    // it on the same attacker, or else on any attacker whose group it leaves legal.
    if (alone && pick.mustBlock && currentAttackerId != null) {
      const idle = candidates.filter(
        (c) => c.blocker.id !== pick.blocker.id && (repaired.get(c.blocker.id) ?? null) === null,
      );
      const current = pick.blockable.find((a) => a.id === currentAttackerId);
      const beside =
        current !== undefined && hasRoom(current)
          ? idle.find((c) => c.blockable.some((a) => a.id === currentAttackerId))
          : undefined;
      const elsewhere =
        beside === undefined
          ? idle
              .map((c) => ({
                c,
                attacker: c.blockable.find((a) => joinable(a)),
              }))
              .find((entry) => entry.attacker !== undefined)
          : undefined;
      const partner = beside ?? elsewhere?.c;
      const partnerAttackerId = beside !== undefined ? currentAttackerId : elsewhere?.attacker?.id;
      if (partner !== undefined && partnerAttackerId !== undefined) {
        repaired.set(partner.blocker.id, partnerAttackerId);
        violations = validateBlockDeclaration(ctx, block, repaired);
        continue;
      }
    }
    // A required blocker over a "can't be blocked by more than N" limit keeps its block when an
    // optional blocker on the same attacker can stand down instead (CR 509.1c).
    const overMax = violations.some(
      (v) => v.subjectId === pick.blocker.id && v.kind === 'maxBlockers',
    );
    if (overMax && pick.mustBlock && currentAttackerId != null) {
      const optional = candidates.find(
        (c) =>
          c.blocker.id !== pick.blocker.id &&
          !c.mustBlock &&
          repaired.get(c.blocker.id) === currentAttackerId,
      );
      if (optional !== undefined) {
        repaired.set(optional.blocker.id, null);
        violations = validateBlockDeclaration(ctx, block, repaired);
        continue;
      }
    }
    const alternative =
      pick.mustBlock && !alone
        ? pick.blockable.find((a) => a.id !== currentAttackerId && joinable(a))
        : undefined;
    repaired.set(pick.blocker.id, alternative?.id ?? null);
    violations = validateBlockDeclaration(ctx, block, repaired);
  }
  // Out of guard with violations left: stand down every flagged blocker until the declaration is
  // legal. Each pass removes at least one block, so this ends (no blocks is always reachable).
  while (violations.length > 0) {
    const flagged = new Set(violations.map((v) => v.subjectId));
    const standDown = candidates.filter(
      (c) => flagged.has(c.blocker.id) && (repaired.get(c.blocker.id) ?? null) !== null,
    );
    if (standDown.length === 0) break;
    for (const c of standDown) repaired.set(c.blocker.id, null);
    violations = validateBlockDeclaration(ctx, block, repaired);
  }
  return repaired;
}

/** The best declaration under lures, agreeing with the proposal where it may. */
function repairToRequirements(
  { candidates }: BlockCandidates,
  problem: BlockRequirementProblem,
  assignment: ReadonlyMap<ObjectId, ObjectId | null>,
): Map<ObjectId, ObjectId | null> {
  const blocks = mostRequirements(problem, assignment)?.blocks;
  return new Map(candidates.map(({ blocker }) => [blocker.id, blocks?.get(blocker.id) ?? null]));
}

/**
 * Declare blockers (CR 509.1): one batched propose-and-validate decision per defending player, in
 * APNAP order (ADR 0023 items 13/14, Phase 4) — the blocker-side mirror of `declareAttackers`.
 * Each defending player sees every one of their candidate blockers and its legal attackers
 * together and proposes a full assignment at once, instead of one creature at a time. A rejected
 * proposal (menace only — everything else is enforced per-slot, same as attacking) is re-asked
 * once with the violation attached (item 16); a second failure is repaired by the engine itself
 * (item 17).
 */
function* declareBlockers(ctx: GameContext): GameGen<void> {
  const defending = ctx.state.combat?.defendingPlayers ?? [];
  for (const defenderId of playersInApnapOrder(ctx).map((p) => p.id)) {
    if (!defending.includes(defenderId)) continue;
    const incoming = attackers(ctx).filter((a) => a.attacking === defenderId);
    if (incoming.length === 0) continue;

    const block = blockCandidatesFor(ctx, defenderId, incoming);
    const { candidates } = block;
    if (candidates.length === 0) continue;

    const MAX_PROPOSALS = 2;
    let rejection: CombatRejection | undefined;
    let lastAssignment: Map<ObjectId, ObjectId | null> = new Map();
    let applied = false;

    // Master Warcraft: someone else chooses this defending player's blocks.
    const chooserId = combatChooserId(ctx, 'blocks');
    const chosenFor = chooserId !== null && chooserId !== defenderId;
    const chooser = chosenFor ? chooserId : defenderId;
    for (let attempt = 1; attempt <= MAX_PROPOSALS; attempt++) {
      const subjects = buildBlockSubjects(ctx, candidates);
      const outcome = yield {
        decisionType: 'declareBlockers',
        player: chooser,
        prompt:
          attempt === 1
            ? `Declare blockers${chosenFor ? ` for ${defenderId}` : ''}: ${candidates.length} eligible creature${candidates.length === 1 ? '' : 's'}`
            : 'Declare blockers — fix the flagged problems and try again',
        options: [buildBlockOption(subjects, chosenFor ? defenderId : undefined)],
        presentationBlockDeclaration: {
          subjects,
          ...(chosenFor ? { blockingPlayer: defenderId } : {}),
          ...(rejection !== undefined ? { rejection } : {}),
        },
      };
      lastAssignment = readBlockAssignment(outcome, candidates);
      // Defense in depth, mirroring `declareAttackers`: `Engine.submit()` already refuses a
      // response missing a value for a slot with more than one legal option (guaranteed for a
      // mustBlock creature's slot), but code driving this generator directly bypasses that layer.
      for (const subject of subjects) {
        if (subject.mustBlock && lastAssignment.get(subject.subjectId) === null) {
          throw new Error(`engine bug: ${subject.subjectId} must block but was left undeclared`);
        }
      }
      const violations = validateBlockDeclaration(ctx, block, lastAssignment);
      if (violations.length === 0) {
        const extra = yield* chooseExtraBlocks(ctx, block, incoming, lastAssignment, chooser);
        applyBlockDeclaration(ctx, defenderId, candidates, lastAssignment, extra);
        yield* payBlockTax(ctx, defenderId, lastAssignment);
        applied = true;
        break;
      }
      rejection = { violations };
    }

    if (!applied) {
      const repaired = repairBlockDeclaration(ctx, block, lastAssignment);
      const extra = yield* chooseExtraBlocks(ctx, block, incoming, repaired, chooser);
      applyBlockDeclaration(ctx, defenderId, candidates, repaired, extra);
      yield* payBlockTax(ctx, defenderId, repaired);
      emit(
        ctx,
        'blockDeclarationRepaired',
        { violations: rejection?.violations.length ?? 0 },
        defenderId,
      );
      debug(ctx, 'combat', `block declaration repaired by the engine for ${defenderId}`);
    }
  }

  // Damage division used to be decided as an order, right after blockers were declared. Moved
  // out (ADR 0023 item 18): CR 509.2/510 place a full priority window between blockers being
  // declared and damage being dealt, and the board can still change in it (removal, a bounce
  // spell, another blocker leaving combat). See `assignDamageDivisions`, called from
  // `runCombatPhase` immediately before each combat damage step instead.
}

/**
 * Where an attacker's combat damage goes when it is not (or no longer) assigned to a blocker: the
 * player it attacks, the planeswalker it attacks, or nowhere — an attacker whose planeswalker was
 * removed from combat attacks no player or planeswalker (CR 506.4c) and has no one to assign
 * damage to (CR 510.1b, 702.19c).
 */
type CombatRecipient =
  { kind: 'player'; id: PlayerId } | { kind: 'planeswalker'; permanent: EnginePermanent };

function combatRecipientOf(ctx: GameContext, attacker: EnginePermanent): CombatRecipient | null {
  if (attacker.attacking === null) return null;
  if (attacker.attackingPlaneswalker === null) return { kind: 'player', id: attacker.attacking };
  const permanent = attackedPlaneswalker(ctx, attacker);
  return permanent === null ? null : { kind: 'planeswalker', permanent };
}

/** The key a recipient has in a damage division and a trampler's `combatDamageSplit.targets`. */
function recipientKey(recipient: CombatRecipient): ObjectId {
  return recipient.kind === 'player' ? recipient.id : recipient.permanent.id;
}

/** Per-attacker chosen division of combat damage among its 2+ live blockers, and — for a
 * trampler — the player or planeswalker it attacks (keyed by id, see `recipientKey`). Only ever has an entry
 * for an attacker with 2+ live blockers; `dealCombatDamage` falls back to CR 510.1c's forced
 * single-recipient/no-recipient cases for everything else. */
type DamageDivisions = ReadonlyMap<ObjectId, ReadonlyMap<ObjectId, number>>;

/**
 * The damage from `attacker` that counts as lethal to `blocker` right now (CR 702.19b): its
 * toughness less the damage already marked on it, 1 at most from a deathtouch source (CR 702.2c),
 * and nothing more once a deathtouch source has already damaged it.
 */
function lethalDamageFor(
  ctx: GameContext,
  attacker: EnginePermanent,
  blocker: EnginePermanent,
): number {
  if (blocker.damagedByDeathtouch) return 0;
  const remaining = remainingLethalDamage(ctx, blocker, effectivePT(ctx, blocker));
  return hasKeyword(ctx, attacker, 'deathtouch') ? Math.min(1, remaining) : remaining;
}

/**
 * Validate a proposed division and fall back to a safe default if it isn't well-formed: integers,
 * non-negative, summing to exactly `power`, over exactly the offered `targets` (CR 510.1a) — and,
 * when a trampler's division names the defending player, CR 702.19b's real constraint: nothing
 * may go to the player until every blocker already has lethal (deathtouch counts 1 as lethal, CR
 * 702.2c). An invalid proposal — a malformed AI response, or a provider (the random fuzzer) that
 * doesn't know this field exists — defaults to dumping the whole amount on the first live
 * blocker, which is always legal regardless of trample (the player gets 0 either way).
 */
function resolveDamageDivision(
  ctx: GameContext,
  attacker: EnginePermanent,
  liveBlockers: readonly EnginePermanent[],
  power: number,
  targets: readonly ObjectId[],
  recipientId: ObjectId | null,
  outcome: DecisionOutcome,
): Map<ObjectId, number> {
  // No division was sent: the option picked names who gets all of it.
  const picked = targets[outcome.index];
  const raw: Readonly<Record<ObjectId, number>> =
    outcome.combatDamageSplit ?? (picked === undefined ? {} : { [picked]: power });
  const lethalFor = (b: EnginePermanent): number => lethalDamageFor(ctx, attacker, b);
  const wellFormed =
    Object.keys(raw).every((id) => targets.includes(id)) &&
    targets.every((id) => Number.isInteger(raw[id] ?? 0) && (raw[id] ?? 0) >= 0) &&
    targets.reduce((total, id) => total + (raw[id] ?? 0), 0) === power;
  const playerAmount = recipientId !== null ? (raw[recipientId] ?? 0) : 0;
  const lethalSatisfied =
    playerAmount === 0 || liveBlockers.every((b) => (raw[b.id] ?? 0) >= lethalFor(b));

  const division = new Map<ObjectId, number>();
  if (wellFormed && lethalSatisfied) {
    for (const id of targets) division.set(id, raw[id] ?? 0);
  } else {
    for (const id of targets) division.set(id, 0);
    division.set((liveBlockers[0] as EnginePermanent).id, power);
  }
  return division;
}

/**
 * How much combat damage `perm` assigns: its power, or its toughness while something says so
 * ("Each creature assigns combat damage equal to its toughness rather than its power", CR 510.1a).
 */
function combatDamageAmount(ctx: GameContext, perm: EnginePermanent): number {
  const { power, toughness } = effectivePT(ctx, perm);
  const byToughness = gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'assignsDamageByToughness' &&
      (entry.static.toughnessGreater !== true || toughness > power) &&
      matchesSelector(ctx, perm, entry.static.filter, ruleStaticView(ctx, entry)),
  );
  return byToughness || hasCombatRule(ctx, perm, 'damageByToughness') ? toughness : power;
}

/**
 * "You may have that creature assign its combat damage as though it weren't blocked" (Siege
 * Behemoth, Indomitable Might): its controller decides as its damage is assigned (CR 510.1).
 */
function* assignsAsThoughUnblocked(
  ctx: GameContext,
  attacker: EnginePermanent,
  power: number,
  recipient: NonNullable<ReturnType<typeof combatRecipientOf>>,
): GameGen<boolean> {
  const allowed = gatherRuleStatics(ctx).some(
    (entry) =>
      entry.static.kind === 'mayAssignAsThoughUnblocked' &&
      matchesSelector(ctx, attacker, entry.static.creatures, ruleStaticView(ctx, entry)) &&
      (entry.static.whileAttacking !== true ||
        ctx.state.battlefield.some(
          (perm) => perm.cardId === entry.sourceCardId && perm.attacking !== null,
        )),
  );
  if (!allowed) return false;
  const name = recipient.kind === 'player' ? recipient.id : recipient.permanent.name;
  const outcome = yield {
    decisionType: 'general',
    player: attacker.controllerId,
    prompt: `${attacker.name} is blocked. Assign its combat damage as though it weren't blocked?`,
    options: [
      { type: 'assignUnblocked', description: `Deal ${power} damage to ${name}` },
      { type: 'assignBlocked', description: 'Deal damage to its blockers' },
    ],
  };
  return outcome.index === 0;
}

/**
 * Where the attacking player divides an attacker's combat damage among its 2+ live blockers (and,
 * with trample, the defending player) — CR 510.1c-d's actual freedom, an arbitrary split chosen
 * all at once, not the pre-2018 "damage assignment order" mechanic (obsolete — see the ADR's
 * Context section). Retimed from `declareBlockers` (ADR 0023 item 18) to fire here — right before
 * damage is computed for this step, after the priority window that follows blocker declarations —
 * instead of before that window, which could lock in a choice the board no longer matches by the
 * time damage is actually dealt. Recomputed fresh per step (not decided once for the whole
 * combat) because a blocker from the first-strike step can die before the regular step runs,
 * changing what there is to divide among.
 *
 * A single blocker also permits a choice when trample can send excess to the player:
 * the attacker may assign that excess to either recipient (CR 702.19b). No blocker,
 * a nontrampling single blocker, or insufficient power for excess is forced.
 */
function* assignDamageDivisions(
  ctx: GameContext,
  step: 'first' | 'regular',
): GameGen<DamageDivisions> {
  const divisions = new Map<ObjectId, ReadonlyMap<ObjectId, number>>();
  for (const attacker of attackers(ctx)) {
    if (!dealsInStep(ctx, attacker, step)) continue;
    const power = combatDamageAmount(ctx, attacker);
    if (power <= 0) continue;
    const liveBlockers = liveBlockersOf(ctx, attacker);
    const trample = hasKeyword(ctx, attacker, 'trample');
    const recipient = combatRecipientOf(ctx, attacker);
    if (
      recipient !== null &&
      attacker.blockedByOrdered.length > 0 &&
      (yield* assignsAsThoughUnblocked(ctx, attacker, power, recipient))
    ) {
      divisions.set(attacker.id, new Map([[recipientKey(recipient), power]]));
      continue;
    }
    if (liveBlockers.length === 0) continue;
    if (liveBlockers.length === 1) {
      const lethal = lethalDamageFor(ctx, attacker, liveBlockers[0]!);
      if (!trample || recipient === null || power <= lethal) continue;
    }
    const targets: ObjectId[] = liveBlockers.map((b) => b.id);
    if (trample && recipient !== null) targets.push(recipientKey(recipient));
    const recipientName =
      recipient?.kind === 'planeswalker' ? recipient.permanent.name : 'the defending player';

    const outcome = yield {
      decisionType: 'assignCombatDamage',
      player: attacker.controllerId,
      prompt:
        liveBlockers.length === 1
          ? `${attacker.name} (${power} power) is blocked by ${liveBlockers[0]!.name}: divide its ` +
            `combat damage between the blocker and ${recipientName}, once the blocker has lethal (trample).`
          : `${attacker.name} (${power} power) is blocked by ${liveBlockers.length} creatures: ` +
            `divide its combat damage among them${trample && recipient !== null ? `, or ${recipientName} once every blocker has lethal (trample)` : ''}.`,
      options: targets.map((id) => ({
        type: 'assignDamage',
        description: `All ${power} damage to ${damageTargetName(ctx, id)}`,
        interaction: { kind: 'choice' as const },
      })),
      combatDamageSplit: {
        amount: power,
        targets,
        lethal: Object.fromEntries(
          liveBlockers.map((b) => [b.id, lethalDamageFor(ctx, attacker, b)]),
        ),
      },
    };
    const division = resolveDamageDivision(
      ctx,
      attacker,
      liveBlockers,
      power,
      targets,
      recipient === null ? null : recipientKey(recipient),
      outcome,
    );
    divisions.set(attacker.id, division);
    emit(
      ctx,
      'damageAssignmentDivision',
      {
        attacker: attacker.name,
        step,
        split: Object.fromEntries(division),
        // The division as applied — after `resolveDamageDivision`'s fallback — with names, so
        // the log narrates what actually happened rather than whichever preset option the
        // response's `actionId` happened to name.
        assignments: [...division]
          .filter(([, amount]) => amount > 0)
          .map(([id, amount]) => ({ target: damageTargetName(ctx, id), amount })),
      },
      attacker.controllerId,
    );
  }
  yield* assignBlockerDivisions(ctx, step, divisions);
  return divisions;
}

/**
 * A creature blocking two or more attackers divides its combat damage among them as its
 * controller chooses (CR 510.1d), after the attacking player's assignments (CR 510.1).
 */
function* assignBlockerDivisions(
  ctx: GameContext,
  step: 'first' | 'regular',
  divisions: Map<ObjectId, ReadonlyMap<ObjectId, number>>,
): GameGen<void> {
  for (const blocker of blockersInCombat(ctx)) {
    if (blocker.alsoBlocking === undefined || !dealsInStep(ctx, blocker, step)) continue;
    const blocked = liveAttackersBlockedBy(ctx, blocker);
    const power = combatDamageAmount(ctx, blocker);
    if (power <= 0 || blocked.length < 2) continue;
    const targets = blocked.map((a) => a.id);
    const outcome = yield {
      decisionType: 'assignCombatDamage',
      player: blocker.controllerId,
      prompt:
        `${blocker.name} (${power} power) blocks ${blocked.length} creatures: ` +
        `divide its combat damage among them.`,
      options: targets.map((id) => ({
        type: 'assignDamage',
        description: `All ${power} damage to ${damageTargetName(ctx, id)}`,
        interaction: { kind: 'choice' as const },
      })),
      combatDamageSplit: {
        amount: power,
        targets,
        lethal: Object.fromEntries(blocked.map((a) => [a.id, lethalDamageFor(ctx, blocker, a)])),
      },
    };
    const division = resolveDamageDivision(ctx, blocker, blocked, power, targets, null, outcome);
    divisions.set(blocker.id, division);
    emit(
      ctx,
      'damageAssignmentDivision',
      {
        attacker: blocker.name,
        step,
        split: Object.fromEntries(division),
        assignments: [...division]
          .filter(([, amount]) => amount > 0)
          .map(([id, amount]) => ({ target: damageTargetName(ctx, id), amount })),
      },
      blocker.controllerId,
    );
  }
}

/**
 * The blockers still blocking `attacker`. `blockedByOrdered` is the full history of who blocked
 * it, because an attacker stays blocked even once every blocker has died or been removed from
 * combat (CR 509.1h, 506.4) — only the blockers still on the battlefield and still blocking it
 * can receive its damage.
 */
function liveBlockersOf(ctx: GameContext, attacker: EnginePermanent): EnginePermanent[] {
  return attacker.blockedByOrdered
    .map((id) => findPermanent(ctx, id))
    .filter(
      (b): b is EnginePermanent => b !== undefined && blockedAttackers(b).includes(attacker.id),
    );
}

/** The attackers `blocker` is blocking that are still attacking, the mirror of `liveBlockersOf`. */
function liveAttackersBlockedBy(ctx: GameContext, blocker: EnginePermanent): EnginePermanent[] {
  return blockedAttackers(blocker)
    .map((id) => findPermanent(ctx, id))
    .filter((a): a is EnginePermanent => a !== undefined && a.attacking !== null);
}

/** A combat-damage division target's display name: a blocker's card name, or a player id. */
export function damageTargetName(ctx: GameContext, id: ObjectId): string {
  return findPermanent(ctx, id)?.name ?? id;
}

/**
 * "2 to Wall of Omens, 1 to Goblin" — a submitted `combatDamageSplit`, for the decision log. The
 * engine may still reject a malformed split (see `resolveDamageDivision`); the
 * `damageAssignmentDivision` event that follows records the division actually applied.
 */
export function describeDamageSplit(
  ctx: GameContext,
  amount: number,
  split: Readonly<Record<ObjectId, number>>,
): string {
  const parts = Object.entries(split)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => `${n} to ${damageTargetName(ctx, id)}`);
  return `Divide ${amount} damage: ${parts.length > 0 ? parts.join(', ') : 'none assigned'}`;
}

interface DamageAssignment {
  source: EnginePermanent;
  targetCreature: EnginePermanent | null;
  targetPlayer: PlayerId | null;
  /** The planeswalker an attacker deals combat damage to (CR 120.3c). */
  targetPlaneswalker: EnginePermanent | null;
  amount: number;
}

/**
 * Does this creature deal damage in the given combat damage step? (CR 510.4/510.5)
 *
 * The second step is for creatures that had neither first strike nor double strike as the first
 * combat damage step began, plus whatever has double strike now — so gaining first strike after
 * the first step doesn't stop a creature dealing damage, and losing it doesn't let a first
 * striker deal damage twice (CR 702.7c). `dealtFirstStrikeDamage` records the former set.
 */
function dealsInStep(ctx: GameContext, perm: EnginePermanent, step: 'first' | 'regular'): boolean {
  if (perm.assignsNoCombatDamageTurn === ctx.state.turnNumber) return false;
  const dbl = hasKeyword(ctx, perm, 'double strike');
  if (step === 'first') return dbl || hasKeyword(ctx, perm, 'first strike');
  return dbl || !perm.dealtFirstStrikeDamage;
}

/** Remember who has first/double strike as the first combat damage step begins (CR 510.4). */
function markFirstStrikeCombatants(ctx: GameContext): void {
  for (const perm of [...attackers(ctx), ...blockersInCombat(ctx)]) {
    if (dealsInStep(ctx, perm, 'first')) perm.dealtFirstStrikeDamage = true;
  }
}

/**
 * Compute and deal all combat damage for one damage step simultaneously (CR 510.2). `divisions`
 * is `assignDamageDivisions`'s output — the arbitrary split for every attacker with 2+ live
 * blockers (CR 510.1c-d); everything else (0 or 1 live blocker) is a forced case with nothing to
 * look up, handled inline exactly as CR 510.1c and trample (702.19b) dictate.
 */
function* dealCombatDamage(
  ctx: GameContext,
  step: 'first' | 'regular',
  divisions: DamageDivisions,
): GameGen<void> {
  const assignments: DamageAssignment[] = [];

  for (const attacker of attackers(ctx)) {
    if (!dealsInStep(ctx, attacker, step)) continue;
    const power = combatDamageAmount(ctx, attacker);
    if (power <= 0) continue;
    const deathtouch = hasKeyword(ctx, attacker, 'deathtouch');
    const trample = hasKeyword(ctx, attacker, 'trample');

    const liveBlockers = liveBlockersOf(ctx, attacker);
    const wasBlocked = attacker.blockedByOrdered.length > 0;
    // The player or planeswalker it attacks; null once its planeswalker was removed from combat,
    // so an unblocked attacker deals no damage (CR 510.1b) and a trampler has no excess to assign.
    const recipient = combatRecipientOf(ctx, attacker);
    const toRecipient = (recipientAmount: number): DamageAssignment | null =>
      recipient === null
        ? null
        : {
            source: attacker,
            targetCreature: null,
            targetPlayer: recipient.kind === 'player' ? recipient.id : null,
            targetPlaneswalker: recipient.kind === 'planeswalker' ? recipient.permanent : null,
            amount: recipientAmount,
          };

    if (!wasBlocked) {
      const assignment = toRecipient(power);
      if (assignment !== null) assignments.push(assignment);
      continue;
    }

    const division = divisions.get(attacker.id);
    if (division !== undefined) {
      // 2+ live blockers: use the chosen arbitrary division exactly (CR 510.1c) — including,
      // with trample, however much of it (if any) the controller sent to the defending player
      // or the planeswalker it attacks.
      for (const blocker of liveBlockers) {
        const amount = division.get(blocker.id) ?? 0;
        if (amount > 0) {
          assignments.push({
            source: attacker,
            targetCreature: blocker,
            targetPlayer: null,
            targetPlaneswalker: null,
            amount,
          });
        }
      }
      const recipientAmount = recipient === null ? 0 : (division.get(recipientKey(recipient)) ?? 0);
      if (recipientAmount > 0) {
        const assignment = toRecipient(recipientAmount);
        if (assignment !== null) assignments.push(assignment);
      }
      continue;
    }

    // Remaining 0/1-blocker cases are forced; any trample excess choice was handled above.
    // With zero live blockers, trample sends all remaining damage to the defending player (or the
    // planeswalker) once the blocker is gone — even if that happened in the first-strike step and
    // this is the regular step.
    const [only] = liveBlockers;
    if (only !== undefined) {
      const remaining = remainingLethalDamage(ctx, only, effectivePT(ctx, only));
      const lethal = only.damagedByDeathtouch ? 0 : deathtouch ? Math.min(1, remaining) : remaining;
      // Without anyone to send trample excess to, all of the damage is assigned to the blocker.
      const toBlocker = trample && recipient !== null ? Math.min(power, lethal) : power;
      assignments.push({
        source: attacker,
        targetCreature: only,
        targetPlayer: null,
        targetPlaneswalker: null,
        amount: toBlocker,
      });
      const excess = power - toBlocker;
      if (excess > 0) {
        const assignment = toRecipient(excess);
        if (assignment !== null) assignments.push(assignment);
      }
    } else if (trample) {
      const assignment = toRecipient(power);
      if (assignment !== null) assignments.push(assignment);
    }
  }

  for (const blocker of blockersInCombat(ctx)) {
    if (!dealsInStep(ctx, blocker, step)) continue;
    const power = combatDamageAmount(ctx, blocker);
    if (power <= 0) continue;
    // Its attackers may all have left combat or the battlefield. Two or more share its damage as
    // its controller chose (CR 510.1d).
    const division = divisions.get(blocker.id);
    for (const target of liveAttackersBlockedBy(ctx, blocker)) {
      const amount = division === undefined ? power : (division.get(target.id) ?? 0);
      if (amount > 0)
        assignments.push({
          source: blocker,
          targetCreature: target,
          targetPlayer: null,
          targetPlaneswalker: null,
          amount,
        });
    }
  }

  // All combat damage in a step is dealt simultaneously (CR 510.2).
  emit(ctx, 'combatDamageStep', { step, assignments: assignments.length });
  ctx.combatDamageEvent = {};

  // "Whenever ~ deals combat damage to a player" watches this step as one event, so the totals
  // are accumulated across assignments and the triggers queued once, after the damage is dealt.
  // A trampling attacker that hits a blocker and the player deals ONE player-damage amount, not
  // two, and a double-striker fires in each step it deals damage in (CR 702.4b).
  const damageToPlayers = new Map<EnginePermanent, number>();
  // Who had the initiative as this damage was dealt, and who takes it from them (CR 726.2).
  const initiativeHolder = ctx.state.initiativePlayerId;
  const initiativeTakers = new Set<PlayerId>();
  // "… to a player or planeswalker" (Grateful Apparition) is a separate event over both kinds
  // of recipient, so a trampler that hits a planeswalker and its controller fires it once.
  const damageToPlayersOrPlaneswalkers = new Map<EnginePermanent, number>();
  const noteDamageToPlayerOrPlaneswalker = (source: EnginePermanent, dealt: number) => {
    if (dealt > 0)
      damageToPlayersOrPlaneswalkers.set(
        source,
        (damageToPlayersOrPlaneswalkers.get(source) ?? 0) + dealt,
      );
  };
  // Likewise "is dealt damage" is one event per damaged creature, carrying the step's total.
  const damageToCreatures = new Map<EnginePermanent, number>();
  // A lifelinking source's simultaneous combat damage to several recipients is ONE life-gain
  // event of the total (CR 120.3f, 119.9), so a "plus 1" replacement applies once, not per hit.
  const lifelinkTotals = new Map<EnginePermanent, number>();
  // Everything each source dealt in this step, to any recipient: one damage event per source
  // for "whenever this creature deals (combat) damage" (CR 510.2, 603.2c).
  const dealtTotals = new Map<EnginePermanent, number>();
  const noteLifelink = (source: EnginePermanent, lifelink: boolean, dealt: number) => {
    if (dealt > 0) dealtTotals.set(source, (dealtTotals.get(source) ?? 0) + dealt);
    if (lifelink && dealt > 0)
      lifelinkTotals.set(source, (lifelinkTotals.get(source) ?? 0) + dealt);
  };

  /** Each creature one source damaged in this step, for "deals combat damage to a creature". */
  const damageToOneCreature: TriggerEventSubject[] = [];
  /** The same hits from the damaged creature's side, for "a source deals damage to this creature". */
  const damageBySources: TriggerEventSubject[] = [];
  for (const a of assignments) {
    const traits = combatDamageTraits(ctx, a.source);
    if (a.targetCreature !== null) {
      const before = damageToCreatures.get(a.targetCreature) ?? 0;
      yield* dealDamageToCreature(ctx, permanentSource(a.source), a.targetCreature, a.amount, {
        combat: true,
        sourceHasDeathtouch: traits.deathtouch,
        sourceHasLifelink: false,
        sourceHasInfect: traits.infect,
        sourceTraits: traits,
        dealtTotals: damageToCreatures,
      });
      const dealt = (damageToCreatures.get(a.targetCreature) ?? 0) - before;
      if (dealt > 0) {
        damageToOneCreature.push({ permanent: a.source, amount: dealt, damaged: a.targetCreature });
        damageBySources.push({
          permanent: a.targetCreature,
          amount: dealt,
          playerId: a.source.controllerId,
        });
      }
      noteLifelink(a.source, traits.lifelink, dealt);
    } else if (a.targetPlaneswalker !== null) {
      // Damage to a planeswalker is not damage to a player: no commander damage, no "deals combat
      // damage to a player" trigger, no monarch steal — it only removes loyalty (CR 120.3c).
      const dealt = yield* dealCombatDamageToPlaneswalker(
        ctx,
        permanentSource(a.source),
        a.targetPlaneswalker,
        a.amount,
        { sourceHasLifelink: false, sourceTraits: traits },
      );
      noteLifelink(a.source, traits.lifelink, dealt);
      noteDamageToPlayerOrPlaneswalker(a.source, dealt);
    } else if (a.targetPlayer !== null) {
      const dealt = yield* dealDamageToPlayer(
        ctx,
        permanentSource(a.source),
        playerById(ctx, a.targetPlayer),
        a.amount,
        {
          combat: true,
          sourceIsCommander: a.source.isCommander,
          sourceHasLifelink: false,
          sourceHasInfect: traits.infect,
          sourceToxic: traits.toxic,
          dealtTotals: damageToCreatures,
          onRedirected: (dealt) => noteLifelink(a.source, traits.lifelink, dealt),
        },
      );
      noteLifelink(a.source, traits.lifelink, dealt);
      // Prevented damage was never dealt: no "deals combat damage to a player" trigger, and no
      // monarch steal (CR 725.2 — "whenever a creature deals combat damage to the monarch").
      if (dealt <= 0) continue;
      damageToPlayers.set(a.source, (damageToPlayers.get(a.source) ?? 0) + dealt);
      noteDamageToPlayerOrPlaneswalker(a.source, dealt);
      if (
        ctx.state.monarchPlayerId === a.targetPlayer &&
        a.source.controllerId !== a.targetPlayer
      ) {
        ctx.state.monarchPlayerId = a.source.controllerId;
        emit(ctx, 'monarch', { player: a.source.controllerId }, a.source.controllerId);
      }
      if (initiativeHolder === a.targetPlayer) initiativeTakers.add(a.source.controllerId);
    }
  }

  for (const [source, amount] of lifelinkTotals)
    yield* gainLife(ctx, playerById(ctx, source.controllerId), amount);

  // Damage a prevention owes (Deflecting Palm) is dealt once every combat damage in the step has.
  delete ctx.combatDamageEvent;
  yield* flushDamageReflections(ctx);

  const toPlayer = (permanent: EnginePermanent): { combatDamageToPlayer?: true } =>
    damageToPlayers.has(permanent) ? { combatDamageToPlayer: true } : {};
  // The three events read one board, so they share one read scope (queueing changes only the
  // pending triggers, which no layer reads).
  withReadScope(ctx, () => {
    queueTriggersForEvent(
      ctx,
      'dealtDamage',
      [...damageToCreatures].map(([permanent, amount]) => ({ permanent, amount })),
    );
    queueTriggersForEvent(
      ctx,
      'dealsCombatDamageToPlayer',
      [...damageToPlayers].map(([permanent, amount]) => ({
        permanent,
        amount,
        playerId: permanent.attacking ?? undefined,
      })),
    );
    queueTriggersForEvent(
      ctx,
      'dealsCombatDamageToPlayerOrPlaneswalker',
      [...damageToPlayersOrPlaneswalkers].map(([permanent, amount]) => ({
        permanent,
        amount,
        playerId: permanent.attacking ?? undefined,
        ...toPlayer(permanent),
      })),
    );
    const dealt = [...dealtTotals].map(([permanent, amount]) => ({
      permanent,
      amount,
      ...toPlayer(permanent),
    }));
    queueTriggersForEvent(ctx, 'dealsDamage', dealt);
    queueTriggersForEvent(ctx, 'dealsCombatDamage', dealt);
    queueTriggersForEvent(ctx, 'dealsCombatDamageToCreature', damageToOneCreature);
    queueTriggersForEvent(ctx, 'dealtDamageBySource', damageBySources);
  });
  queueRingCombatDamageTriggers(ctx, damageToPlayers.keys());
  if (initiativeHolder !== undefined)
    queueInitiativeDamageTriggers(ctx, initiativeHolder, initiativeTakers);
}

/** Any combatant with first or double strike ⇒ the extra damage step exists (CR 510.5). */
function firstStrikeStepNeeded(ctx: GameContext): boolean {
  return [...attackers(ctx), ...blockersInCombat(ctx)].some(
    (p) => hasKeyword(ctx, p, 'first strike') || hasKeyword(ctx, p, 'double strike'),
  );
}

export function endCombatCleanup(ctx: GameContext): void {
  for (const perm of ctx.state.battlefield) {
    retainAttackDefender(perm);
    perm.attacking = null;
    perm.attackingPlaneswalker = null;
    perm.attackedPlaneswalkerRemoved = false;
    stopBlocking(perm);
    perm.blockedByOrdered = [];
    perm.dealtFirstStrikeDamage = false;
    perm.statuses = perm.statuses.filter((st) => st !== 'attacking' && st !== 'blocking');
  }
  ctx.state.combat = null;
}

/** The full combat phase (CR 506–511). */
export function* runCombatPhase(ctx: GameContext): GameGen<void> {
  setStep(ctx, 'beginCombat');
  yield* runPrioritySequence(ctx);
  emptyManaPools(ctx);

  setStep(ctx, 'declareAttackers');
  ctx.state.declareAttackersReachedThisTurn = true;
  yield* declareAttackers(ctx);
  const anyAttackers = attackers(ctx).length > 0;
  yield* runPrioritySequence(ctx);
  emptyManaPools(ctx);

  // CR 508.8: no attackers ⇒ skip declare blockers and combat damage steps.
  if (anyAttackers) {
    setStep(ctx, 'declareBlockers');
    yield* declareBlockers(ctx);
    queueTriggersForEvent(
      ctx,
      'attacksUnblocked',
      attackers(ctx)
        .filter((permanent) => permanent.blockedByOrdered.length === 0)
        .map((permanent) => ({ permanent, playerId: permanent.attacking! })),
    );
    yield* runPrioritySequence(ctx);
    emptyManaPools(ctx);

    if (firstStrikeStepNeeded(ctx)) {
      setStep(ctx, 'firstStrikeCombatDamage');
      markFirstStrikeCombatants(ctx);
      const firstDivisions = yield* assignDamageDivisions(ctx, 'first');
      yield* dealCombatDamage(ctx, 'first', firstDivisions);
      yield* runPrioritySequence(ctx);
      emptyManaPools(ctx);
    }

    setStep(ctx, 'combatDamage');
    const regularDivisions = yield* assignDamageDivisions(ctx, 'regular');
    yield* dealCombatDamage(ctx, 'regular', regularDivisions);
    yield* runPrioritySequence(ctx);
    emptyManaPools(ctx);
  }

  setStep(ctx, 'endCombat');
  // "At end of combat" delayed triggers (Wall of Tears) fire as the step begins (CR 511.1).
  queueStepTriggers(ctx, 'endOfCombat');
  yield* runPrioritySequence(ctx);
  for (const player of ctx.state.players) endCombatMana(player);
  emptyManaPools(ctx);
  endCombatCleanup(ctx);
}
