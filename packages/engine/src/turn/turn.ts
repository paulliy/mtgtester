import { endPlayUntilEndStep } from '../effects/borrowed-casts';
import { withReadScope } from '../effects/layer-cache';
import { phaseInAtUntap } from '../state/phasing';
import { assertTriggerEventFamily } from '../cards/trigger-contracts';
/**
 * Turn structure (CR 500–514, brief §5.3): beginning (untap/upkeep/draw), precombat main,
 * combat, postcombat main, ending (end/cleanup). Multiplayer: the starting player DOES
 * draw on their first turn (brief §5.3 — no two-player skip rule).
 */

import type { Phase, PlayerId, Step } from '@mtg/shared';
import { evaluateCondition } from '../cards/condition';
import { chooseCard } from '../effects/choose';
import { computeCharacteristics, matchesSelector } from '../effects/continuous';
import { endCombatCleanup, runCombatPhase } from '../combat/combat';
import type { EnginePermanent, EnginePlayerState } from '../state/types';
import type { GameGen } from '../decisions';
import { addSagaLoreCounters, drawCards, endUntilEotEffects } from '../effects/resolve';
import { emit, debug } from '../log/log';
import { priorityCheckpoint, stateBasedActionsOnly } from '../sba/sba';
import { TurnEndedSignal } from '../signals';
import {
  additionalTypedTriggerCopies,
  discardCard,
  endCopiesUntilNextTurn,
  expireRegenerationShields,
  gameReads,
  graveyardWatchers,
  playerById,
  queueBecameUntapped,
  untapPermanent,
} from '../state/objects';
import { queueInitiativeUpkeepTrigger } from '../state/dungeons';
import {
  gatherRuleStatics,
  ruleStaticView,
  getDefByOracleId,
  maximumHandSizeOf,
  triggersOf,
  delayedSourceName,
} from '../state/queries';
import type {
  EffectExpiry,
  EngineCardObject,
  ExtraCombat,
  GameContext,
  SkippedPart,
} from '../state/types';
import { allOf, ofType, YOURS } from '../cards/selector';
import { pickOf } from '../present';
import { emptyManaPools, runPrioritySequence } from './priority';

function setPhase(ctx: GameContext, phase: Phase, step: Step | null): void {
  ctx.state.phase = phase;
  ctx.state.step = step;
  emit(ctx, 'phaseBegin', { phase, ...(step !== null ? { step } : {}) });
  debug(ctx, 'turn', `phase: ${phase}${step !== null ? `/${step}` : ''}`);
}

function setStep(ctx: GameContext, step: Step): void {
  ctx.state.step = step;
  emit(ctx, 'stepBegin', { step });
  debug(ctx, 'turn', `step: ${step}`);
}

/** Untap step (CR 502): turn-based actions only; NO priority (brief §5.3). */
/**
 * End what a departed player made to last until their next turn: it lasts until that turn would
 * have begun (CR 800.4m). That is as this turn ends when no extra turn comes next and the normal
 * rotation resumes after the player seated before them; an extra turn defers it.
 */
export function expireDepartedPlayerEffects(ctx: GameContext): void {
  const s = ctx.state;
  const extraTurnNext = (s.extraTurns ?? []).some((id) =>
    s.players.some((player) => player.id === id && !player.hasLost),
  );
  if (extraTurnNext) return;
  const resumeAfter = s.normalTurnResumeAfter ?? s.currentTurnPlayer;
  const endsNow = (departed: { afterTurnOf: PlayerId; fromTurn: number }): boolean =>
    departed.afterTurnOf === resumeAfter && departed.fromTurn <= s.turnNumber;
  const ends = (expires: EffectExpiry): boolean =>
    expires.kind === 'departedNextTurn' && endsNow(expires);
  if (s.attackRequirements !== undefined)
    s.attackRequirements = s.attackRequirements.filter((entry) => !ends(entry.expires));
  if (s.attackDirections !== undefined)
    s.attackDirections = s.attackDirections.filter((entry) => !ends(entry.expires));
  if (s.attackLifeTaxes !== undefined)
    s.attackLifeTaxes = s.attackLifeTaxes.filter((entry) => !ends(entry.expires));
  if (s.blockRestrictions !== undefined)
    s.blockRestrictions = s.blockRestrictions.filter((entry) => !ends(entry.expires));
  if (s.attackedOnlyBy !== undefined)
    s.attackedOnlyBy = s.attackedOnlyBy.filter((entry) => !ends(entry.expires));
  if (s.doubledDamageTo !== undefined)
    s.doubledDamageTo = s.doubledDamageTo.filter((entry) => !ends(entry.expires));
  if (s.noncreatureSpellBans !== undefined)
    s.noncreatureSpellBans = s.noncreatureSpellBans.filter((entry) => !ends(entry.expires));
  if (s.spellTypeBans !== undefined)
    s.spellTypeBans = s.spellTypeBans.filter((entry) => !ends(entry.expires));
  s.effects = s.effects.filter((entry) => entry.expires === undefined || !ends(entry.expires));
  for (const perm of [...s.battlefield, ...(s.phasedOut ?? []).map((record) => record.permanent)]) {
    if (perm.goadedBy === undefined) continue;
    const remaining = perm.goadedBy.filter(
      (goad) => goad.departed === undefined || !endsNow(goad.departed),
    );
    if (remaining.length > 0) perm.goadedBy = remaining;
    else delete perm.goadedBy;
  }
}

/** Uses up one "skips their next …" for a part that is about to begin; true if there was one. */
export function takeSkip(ctx: GameContext, playerId: PlayerId, part: SkippedPart): boolean {
  // Every instance of it this turn is skipped (Fatespinner), which uses up no other skip.
  if (
    ctx.state.skippedThisTurn?.some(
      (skip) =>
        skip.playerId === playerId && skip.part === part && skip.turn === ctx.state.turnNumber,
    ) === true
  ) {
    emit(ctx, 'skipped', { player: playerId, part }, playerId);
    return true;
  }
  const skips = ctx.state.skips?.[playerId];
  const left = skips?.[part] ?? 0;
  if (skips === undefined || left <= 0) return false;
  if (left === 1) delete skips[part];
  else skips[part] = left - 1;
  emit(ctx, 'skipped', { player: playerId, part }, playerId);
  return true;
}

/**
 * How many untapped lands each player controls as the turn begins, before anything untaps or phases
 * in (Power Surge). Kept only in a game with a card that asks.
 */
function countUntappedLands(ctx: GameContext): void {
  if (!gameReads(ctx, 'untappedLandsAtTurnStart')) return;
  const counts: Record<string, number> = {};
  for (const permanent of ctx.state.battlefield)
    if (!permanent.tapped && computeCharacteristics(ctx, permanent).types.includes('Land'))
      counts[permanent.controllerId] = (counts[permanent.controllerId] ?? 0) + 1;
  ctx.state.untappedLandsAtTurnStart = counts;
}

/** What was counted over the last turn, and what lasted until this one, as the turn begins. */
function forgetLastTurn(ctx: GameContext, ap: EnginePlayerState): void {
  for (const player of ctx.state.players) {
    player.landsPlayedThisTurn = 0;
    player.cardsDrawnThisTurn = 0;
    delete player.drawEventsThisTurn;
    delete player.nextDrawsReplaced;
    delete player.manaSpentThisTurn;
    player.cardsDrawnThisDrawStep = 0;
    player.spellsCastThisTurn = 0;
    player.noncreatureSpellsCastThisTurn = 0;
    player.discardedCardsThisTurn = 0;
    delete player.cycledThisTurn;
    delete player.spellsCastThisTurnRecords;
    player.playFromZoneTypeUsesThisTurn = {};
  }
  ctx.state.excessDamageControllerIds = [];
  ctx.state.damageDealtToPlayersThisTurn = {};
  ctx.state.lifeLostLastTurn = ctx.state.lifeLostThisTurn;
  ctx.state.lifeLostThisTurn = {};
  delete ctx.state.combatPhasesThisTurn;
  delete ctx.state.upkeepsThisTurn;
  delete ctx.state.additionalUpkeeps;
  delete ctx.state.endStepsThisTurn;
  delete ctx.state.additionalEndSteps;
  ctx.state.lifeGainedThisTurn = {};
  ctx.state.combatDamagePlayersBySource = {};
  ctx.state.creaturesDiedThisTurn = 0;
  delete ctx.state.modifiedCreatureDiedThisTurn;
  delete ctx.state.attackedThisTurnPlayers;
  delete ctx.state.attackersThisTurn;
  delete ctx.state.turnHistory;
  delete ctx.state.finishedVotes;
  delete ctx.state.abilityResolutionsThisTurn;
  delete ctx.state.onceEachTurnActionsTaken;
  ctx.state.combatDamagePrevention = { all: false, players: {} };
  ctx.state.lifeFloorPlayers = {};
  ctx.state.creaturesCantBeBlockedThisTurn = false;
  delete ctx.state.playersCreaturesCantBeBlockedThisTurn;
  for (const p of ctx.state.players) {
    p.yieldUntilEndOfTurn = false;
  }
  // "Activate only once each turn" (CR 602.5f) is measured in turns, not in *your* turns, so
  // this clears for every permanent on the battlefield — not just the active player's.
  for (const perm of ctx.state.battlefield) {
    perm.activationsThisTurn = [];
    delete perm.onceManaUsedThisTurn;
    if (perm.triggeredOnceThisTurn !== undefined) delete perm.triggeredOnceThisTurn;
    if (perm.attackedThisTurn === true) perm.attackedThisTurn = false;
    if (perm.timesAttackedThisTurn !== undefined) delete perm.timesAttackedThisTurn;
    if (perm.plusCountersPutByThisTurn !== undefined) delete perm.plusCountersPutByThisTurn;
    if (perm.searchTaxPaidByThisTurn !== undefined) delete perm.searchTaxPaidByThisTurn;
    if (perm.exertedThisTurn !== undefined) delete perm.exertedThisTurn;
    if (perm.damagedByThisTurn !== undefined) delete perm.damagedByThisTurn;
    delete perm.damagedByFactsThisTurn;
    if (perm.targetedByControllerThisTurn !== undefined) delete perm.targetedByControllerThisTurn;
    if (perm.targetedThisTurn !== undefined) delete perm.targetedThisTurn;
    if (perm.timesTappedThisTurn !== undefined) delete perm.timesTappedThisTurn;
    perm.mustBlockThisTurn = false;
    delete perm.mustBlockAttackersThisTurn;
    // CR 701.15a: a goad requirement lasts until the next turn of the player who caused it.
    // Requirements created during that player's current turn remain active until that turn ends.
    if (perm.goadedBy !== undefined) {
      const remainingGoads = perm.goadedBy.filter(
        (requirement) =>
          requirement.permanent === true ||
          requirement.goaderId !== ap.id ||
          requirement.appliedTurn >= ctx.state.turnNumber,
      );
      if (remainingGoads.length > 0) perm.goadedBy = remainingGoads;
      else delete perm.goadedBy;
    }
  }

  // "Until your next turn" copies (Shapesharer), on phased-out permanents too.
  for (const perm of [
    ...ctx.state.battlefield,
    ...(ctx.state.phasedOut ?? []).map((record) => record.permanent),
  ])
    endCopiesUntilNextTurn(ctx, perm, ap.id);
  delete ap.noMaximumHandSizeUntilNextTurn;
  if (ap.emblems.some((emblem) => emblem.thisTurn?.untilYourNextTurn === true))
    ap.emblems = ap.emblems.filter((emblem) => emblem.thisTurn?.untilYourNextTurn !== true);
  // "During their last turn" (O-Kagachi): the attacks of the turn now beginning start afresh.
  const attacks = ctx.state.attackedOnOwnTurns?.[ap.id];
  if (attacks !== undefined)
    ctx.state.attackedOnOwnTurns![ap.id] = { latest: [], before: attacks.latest };
  // "Until your next turn" (Kardur) ends as that player's next turn begins.
  if (ctx.state.attackRequirements !== undefined)
    ctx.state.attackRequirements = ctx.state.attackRequirements.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  // "Until your next turn, all lands you control become 2/2 Elemental creatures" (Sylvan Awakening).
  if (ctx.state.effects.some((entry) => entry.expires !== undefined))
    ctx.state.effects = ctx.state.effects.filter(
      (entry) =>
        entry.expires?.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  if (ctx.state.namedSpellBans !== undefined)
    ctx.state.namedSpellBans = ctx.state.namedSpellBans.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  if (ctx.state.noncreatureSpellBans !== undefined)
    ctx.state.noncreatureSpellBans = ctx.state.noncreatureSpellBans.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  // "Until your next turn, you can't be attacked except by …" (Island Sanctuary).
  if (ctx.state.attackedOnlyBy !== undefined)
    ctx.state.attackedOnlyBy = ctx.state.attackedOnlyBy.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  // "Until your next turn, if a source would deal damage to that player …" (Lightning).
  if (ctx.state.doubledDamageTo !== undefined)
    ctx.state.doubledDamageTo = ctx.state.doubledDamageTo.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  if (ctx.state.attackDirections !== undefined)
    ctx.state.attackDirections = ctx.state.attackDirections.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  if (ctx.state.blockRestrictions !== undefined)
    ctx.state.blockRestrictions = ctx.state.blockRestrictions.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  if (ctx.state.attackLifeTaxes !== undefined)
    ctx.state.attackLifeTaxes = ctx.state.attackLifeTaxes.filter(
      (entry) =>
        entry.expires.kind !== 'untilNextTurn' ||
        entry.expires.playerId !== ap.id ||
        entry.expires.setTurn >= ctx.state.turnNumber,
    );

  // Teferi's Protection and The One Ring last until this player's next turn; once it begins they
  // are gone for good, so a later turn of another player cannot bring them back.
  for (const shields of [
    ctx.state.playerProtectionUntilNextTurn,
    ctx.state.playerProtectionFromEverythingUntilNextTurn,
  ]) {
    const since = shields?.[ap.id];
    if (since !== undefined && since < ctx.state.turnNumber) delete shields![ap.id];
  }
}

/**
 * CR 731.2, 502.2: day becomes night when the last turn's player cast no spells during it, and
 * night becomes day when they cast two or more. A skipped untap step skips the check too.
 */
function turnDayAndNight(ctx: GameContext, activeId: PlayerId, skipped: boolean): void {
  const { dayNight } = ctx.state;
  if (dayNight === undefined) return;
  const casts =
    ctx.state.players.find(({ id }) => id === dayNight.turnPlayerId)?.spellsCastThisTurn ?? 0;
  const next =
    dayNight.now === 'day' ? (casts === 0 ? 'night' : 'day') : casts >= 2 ? 'day' : 'night';
  const now = skipped ? dayNight.now : next;
  if (now !== dayNight.now) emit(ctx, 'dayNight', { now });
  ctx.state.dayNight = { now, turnPlayerId: activeId };
}

/** `additional`: an untap step inserted into a turn that is already under way (CR 500.8). */
function* untapStep(ctx: GameContext, skipped: boolean, additional: boolean): GameGen<void> {
  const ap = playerById(ctx, ctx.state.currentTurnPlayer);
  setPhase(ctx, 'beginning', 'untap');
  if (!additional) countUntappedLands(ctx);
  // Phasing in happens during the untap step (CR 502.1), so a skipped step has none.
  if (!skipped) phaseInAtUntap(ctx, ap.id);
  if (!additional) {
    turnDayAndNight(ctx, ap.id, skipped);
    forgetLastTurn(ctx, ap);
  }

  if (skipped) {
    if (additional) return;
    // The turn still began with them under this player's control (CR 302.6). "Doesn't untap during
    // its controller's next untap step" waits for a step that isn't skipped.
    for (const perm of ctx.state.battlefield)
      if (perm.controllerId === ap.id) perm.summoningSick = false;
    return;
  }

  let untapped = 0;
  // The untap step untaps everything at once (CR 502.3): one event for "becomes untapped".
  const untappedTogether: EnginePermanent[] = [];
  // Which permanents untap is determined before any of them does (CR 502.3).
  const staysTapped = gatherRuleStatics(ctx).flatMap((entry) =>
    entry.static.kind === 'doesntUntapMatching' &&
    (entry.static.condition === undefined ||
      evaluateCondition(ctx, entry.static.condition, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      }))
      ? [{ filter: entry.static.filter, view: ruleStaticView(ctx, entry) }]
      : [],
  );
  const heldTapped = new Set(
    staysTapped.length === 0
      ? []
      : ctx.state.battlefield
          .filter(
            (perm) =>
              perm.controllerId === ap.id &&
              staysTapped.some(({ filter, view }) => matchesSelector(ctx, perm, filter, view)),
          )
          .map((perm) => perm.id),
  );
  // Mana Vault's restriction is a static ability: a permanent that has lost its abilities
  // (Song of the Dryads) untaps normally (CR 613.1f).
  const staysTappedItself = (perm: EnginePermanent): boolean =>
    perm.heldTappedBy !== undefined ||
    (ctx.defs.get(perm.oracleId)?.doesntUntapDuringUntapStep === true &&
      computeCharacteristics(ctx, perm).loseAbilities !== true);
  // "Players can't untap more than one land during their untap steps" (Winter Orb): the active
  // player picks which ones untap, before anything does. What is already untapped or stays tapped
  // anyway takes none of the allowance.
  for (const entry of gatherRuleStatics(ctx)) {
    const limit = entry.static;
    if (limit.kind !== 'untapLimit') continue;
    if (
      limit.condition !== undefined &&
      !evaluateCondition(ctx, limit.condition, {
        cardId: entry.sourceCardId,
        controllerId: entry.controllerId,
      })
    )
      continue;
    const candidates = ctx.state.battlefield.filter(
      (perm) =>
        perm.controllerId === ap.id &&
        perm.tapped &&
        perm.skipsNextUntap !== true &&
        perm.skipsUntapStepOf?.includes(ap.id) !== true &&
        perm.exertedBy?.includes(ap.id) !== true &&
        !heldTapped.has(perm.id) &&
        !staysTappedItself(perm) &&
        matchesSelector(ctx, perm, limit.filter, ruleStaticView(ctx, entry)),
    );
    if (candidates.length <= limit.max) continue;
    const name =
      ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId)?.name ??
      entry.sourceCardId;
    let left = candidates;
    for (let pick = 1; pick <= limit.max; pick++) {
      const chosen = yield* chooseCard(ctx, {
        player: ap.id,
        prompt: `${name}: choose a permanent to untap${pickOf(pick - 1, limit.max)}.`,
        cards: left,
        type: 'untapChoice',
        verb: 'Untap',
      });
      left = left.filter((perm) => perm !== chosen);
    }
    for (const perm of left) heldTapped.add(perm.id);
  }
  // Permanents barred from untapping during this player's untap step, whoever controls them now
  // (Sleep, exert): the bar also covers the extra untap that Seedborn Muse gives below.
  const barredThisStep = new Set<string>();
  for (const perm of ctx.state.battlefield) {
    // An exerted permanent won't untap in this step, and the step uses that up even when the
    // permanent is untapped already or somebody else controls it now (CR 701.43a-b).
    const exerted = perm.exertedBy?.includes(ap.id) === true;
    if (exerted) {
      const left = perm.exertedBy?.filter((playerId) => playerId !== ap.id) ?? [];
      if (left.length > 0) perm.exertedBy = left;
      else delete perm.exertedBy;
    }
    // "During that player's next untap step" (Sleep) passes even if they lost control of it.
    const skipsThisStep = perm.skipsUntapStepOf?.includes(ap.id) === true;
    if (skipsThisStep) {
      const left = perm.skipsUntapStepOf?.filter((playerId) => playerId !== ap.id) ?? [];
      if (left.length > 0) perm.skipsUntapStepOf = left;
      else delete perm.skipsUntapStepOf;
    }
    if (exerted || skipsThisStep) barredThisStep.add(perm.id);
    if (perm.controllerId !== ap.id) continue;
    // CR 302.6: controlled continuously since the turn began → no longer summoning sick. An
    // additional untap step comes after that moment, so it changes nothing.
    if (!additional) perm.summoningSick = false;
    // "Doesn't untap during its controller's next untap step": this is that step, even if the
    // permanent is already untapped, so the effect is used up either way.
    if (perm.skipsNextUntap === true) {
      delete perm.skipsNextUntap;
      continue;
    }
    if (exerted || skipsThisStep || heldTapped.has(perm.id) || staysTappedItself(perm)) continue;
    if (untapPermanent(ctx, perm, untappedTogether)) untapped += 1;
  }
  emit(ctx, 'untap', { player: ap.id, count: untapped }, ap.id);
  // Seedborn Muse (CR 502.3): its controller's permanents untap in another player's untap step
  // too, in the same turn-based action. A "doesn't untap during your untap step" restriction is
  // about its controller's own step, so it does not stop this one.
  const others = new Set<string>();
  for (const { controllerId, sourceCardId, static: rule } of gatherRuleStatics(ctx)) {
    if (rule.kind !== 'untapDuringOthersUntapSteps' || controllerId === ap.id) continue;
    if (
      rule.condition !== undefined &&
      !evaluateCondition(ctx, rule.condition, { cardId: sourceCardId, controllerId })
    )
      continue;
    let count = 0;
    for (const perm of ctx.state.battlefield) {
      if (perm.controllerId !== controllerId || !perm.tapped || others.has(perm.id)) continue;
      if (barredThisStep.has(perm.id)) continue;
      if (
        rule.filter !== undefined &&
        !matchesSelector(ctx, perm, rule.filter, { cardId: sourceCardId, controllerId })
      )
        continue;
      others.add(perm.id);
      if (untapPermanent(ctx, perm, untappedTogether)) count += 1;
    }
    if (count > 0) emit(ctx, 'untap', { player: controllerId, count }, controllerId);
  }
  queueBecameUntapped(ctx, untappedTogether);
}

/** The player a Curse is attached to; the active player for one attached to none. */
const enchantedPlayerOf = (ctx: GameContext, perm: EnginePermanent): PlayerId =>
  ctx.state.players.find((player) => player.id === perm.attachedTo)?.id ??
  ctx.state.currentTurnPlayer;

/**
 * Queue "at the beginning of your/each `<step>`" triggers (CR 503 upkeep, CR 513 end step).
 *
 * One function for both because the only thing that differs is which step is beginning: the
 * `player === 'you'` filter, the intervening-if check and the queue entry are identical, and a
 * second copy is how the two drift apart.
 */
export function queueStepTriggers(
  ctx: GameContext,
  when:
    | 'upkeep'
    | 'endStep'
    | 'untapStep'
    | 'drawStep'
    | 'mainPhase'
    | 'precombatMain'
    | 'secondMainPhase'
    | 'beginningOfCombat'
    | 'endOfCombat'
    | 'cleanupStep',
): void {
  assertTriggerEventFamily(when, 'step');
  const apId = ctx.state.currentTurnPlayer;
  if (when === 'upkeep') {
    const active = ctx.state.players.find((player) => player.id === apId);
    if (active !== undefined) active.upkeepsBegun = (active.upkeepsBegun ?? 0) + 1;
  }
  // One read scope for the scan, which only queues triggers: the board is digested once rather
  // than once per permanent.
  withReadScope(ctx, () => {
    for (const perm of [...ctx.state.battlefield]) {
      for (const ability of triggersOf(ctx, perm)) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== when) continue;
        if (ability.functionsInGraveyard === true) continue;
        if (spec.player === 'you' && perm.controllerId !== apId) continue;
        if (spec.player === 'enchanted' && perm.attachedTo !== apId) continue;
        if (
          spec.player === 'enchantedController' &&
          ctx.state.battlefield.find((host) => host.id === perm.attachedTo)?.controllerId !== apId
        )
          continue;
        if (spec.player === 'opponent' && perm.controllerId === apId) continue;
        const source = {
          cardId: perm.cardId,
          objectId: perm.id,
          controllerId: perm.controllerId,
          eventPlayerId: apId,
        };
        // Intervening-if, first check (CR 603.4) — see `queueTriggersForEvent`.
        if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, source))
          continue;
        const copies = 1 + additionalTypedTriggerCopies(ctx, perm);
        for (let copy = 0; copy < copies; copy++) {
          ctx.state.pendingTriggers.push({
            controllerId: perm.controllerId,
            sourceCardId: perm.cardId,
            sourceObjectId: perm.id,
            sourceOracleId: perm.oracleId,
            sourceName: perm.name,
            ability,
            scope: {
              eventPlayerId:
                'aboutEnchantedPlayer' in spec && spec.aboutEnchantedPlayer === true
                  ? enchantedPlayerOf(ctx, perm)
                  : apId,
            },
          });
          debug(ctx, 'stack', `${when} trigger queued: ${perm.name}`);
        }
      }
    }
    // Abilities that function in the graveyard (Squee, Goblin Nabob), under the owner's control.
    for (const card of graveyardWatchers(ctx)) {
      for (const ability of card.abilities) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== when) continue;
        if (spec.player === 'enchanted' || spec.player === 'enchantedController') continue;
        if (spec.player === 'you' && card.controllerId !== apId) continue;
        if (spec.player === 'opponent' && card.controllerId === apId) continue;
        if (
          spec.condition !== undefined &&
          !evaluateCondition(ctx, spec.condition, {
            cardId: card.cardId,
            objectId: card.id,
            controllerId: card.controllerId,
            eventPlayerId: apId,
          })
        )
          continue;
        ctx.state.pendingTriggers.push({
          controllerId: card.controllerId,
          sourceCardId: card.cardId,
          sourceObjectId: card.id,
          sourceOracleId: card.oracleId,
          sourceName: card.name,
          ability,
          scope: { eventPlayerId: apId },
        });
        debug(ctx, 'stack', `${when} graveyard trigger queued: ${card.name}`);
      }
    }
  });

  for (const player of ctx.state.players) {
    for (const emblem of player.emblems) {
      for (const ability of emblem.abilities) {
        const spec = ability.trigger;
        if (spec === undefined || spec.when !== when || !('player' in spec)) continue;
        if (spec.player === 'you' && emblem.controllerId !== apId) continue;
        if (spec.player === 'opponent' && emblem.controllerId === apId) continue;
        ctx.state.pendingTriggers.push({
          controllerId: emblem.controllerId,
          sourceCardId: emblem.id,
          sourceOracleId: '' as never,
          sourceName: emblem.name,
          ability,
          scope: { eventPlayerId: apId },
        });
        debug(ctx, 'stack', `${when} emblem trigger queued: ${emblem.name}`);
      }
    }
  }
  const remainingDelayed = [];
  for (const delayed of ctx.state.delayedTriggers) {
    // "your next upkeep" is not "the next upkeep": a player-scoped delayed trigger waits for its
    // own controller's step, the same `player === 'you'` filter the permanent loop above applies.
    // Only that explicit `player` restriction gates WHEN a delayed trigger fires.
    // `affectedPlayerId` is a resolution-recipient scope (who `eventPlayer` means once the
    // ability resolves), never an implicit step restriction: Arcane Denial's two draws both say
    // "at the beginning of the next turn's upkeep", so they fire together at the first upkeep
    // that comes around, whoever the active player is — not at each recipient's own upkeep.
    const scoped =
      (delayed.player === 'you' && delayed.controllerId !== apId) ||
      (delayed.stepPlayerId !== undefined && delayed.stepPlayerId !== apId) ||
      (delayed.extraTurnId !== undefined && delayed.extraTurnId !== ctx.state.currentExtraTurnId);
    if (delayed.when === when && !scoped) {
      ctx.state.pendingTriggers.push({
        controllerId: delayed.controllerId,
        sourceCardId: delayed.sourceCardId,
        sourceOracleId: delayed.sourceOracleId,
        sourceName: delayedSourceName(ctx, delayed.sourceOracleId),
        ability: delayed.ability,
        ...(delayed.targetId !== undefined ? { triggerObjectCardId: delayed.targetId } : {}),
        ...(delayed.affectedPlayerId !== undefined || delayed.targetObjectId !== undefined
          ? {
              scope: {
                ...(delayed.affectedPlayerId !== undefined
                  ? { eventPlayerId: delayed.affectedPlayerId }
                  : {}),
                ...(delayed.targetObjectId !== undefined
                  ? { triggerObjectId: delayed.targetObjectId }
                  : {}),
              },
            }
          : {}),
      });
      debug(ctx, 'stack', `delayed ${when} trigger queued: ${delayed.id}`);
      if (delayed.expiry === 'endStep' || delayed.expiry === 'onFire') {
        continue;
      }
    }
    remainingDelayed.push(delayed);
  }
  ctx.state.delayedTriggers = remainingDelayed;
}

/**
 * Suspend's first triggered ability (CR 702.62a) functions from exile: "At the beginning of your
 * upkeep, if this card is suspended, remove a time counter from it." Each suspended card the
 * active player owns triggers; the intervening-if is checked again as it resolves.
 */
export function queueSuspendUpkeepTriggers(ctx: GameContext): void {
  const apId = ctx.state.currentTurnPlayer;
  for (const card of ctx.state.exile) {
    if (card.ownerId !== apId || (card.timeCounters ?? 0) <= 0) continue;
    if (
      card.gainedSuspend !== true &&
      getDefByOracleId(ctx, card.oracleId, card.name).suspend === undefined
    )
      continue;
    ctx.state.pendingTriggers.push({
      controllerId: apId,
      sourceCardId: card.cardId,
      sourceOracleId: card.oracleId,
      sourceName: card.name,
      ability: {
        kind: 'triggered',
        targets: [],
        effects: [{ op: 'suspendRemoveTimeCounter' }],
        description: 'Suspend — remove a time counter',
      },
      scope: { triggerObjectId: card.id },
    });
    debug(ctx, 'stack', `suspend upkeep trigger queued: ${card.name}`);
  }
}

/**
 * CR 725.2: the monarch designation carries an inherent triggered ability — "At the beginning of
 * the monarch's end step, that player draws a card." It uses the stack like any other trigger, so
 * it is queued alongside the step's other beginning-of-end-step triggers rather than drawn inline.
 */
function queueMonarchTrigger(ctx: GameContext): void {
  const monarchId = ctx.state.monarchPlayerId;
  if (monarchId === null || monarchId !== ctx.state.currentTurnPlayer) return;
  ctx.state.pendingTriggers.push({
    controllerId: monarchId,
    sourceCardId: 'monarch',
    sourceOracleId: '' as never,
    sourceName: 'The monarch',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'draw', count: { kind: 'const', n: 1 } }],
      description: 'At the beginning of your end step, draw a card',
    },
  });
  debug(ctx, 'stack', `monarch end-step trigger queued: ${monarchId}`);
}

/**
 * CR 728.1: rad counters' inherent ability — "At the beginning of each player's precombat main
 * phase, if that player has one or more rad counters, that player mills that many cards. For each
 * nonland card milled this way, that player loses 1 life and removes one rad counter from
 * themselves." It uses the stack, and with no counters left as it resolves it does nothing.
 */
function queueRadiationTrigger(ctx: GameContext, player: EnginePlayerState): void {
  if ((player.counters?.['rad'] ?? 0) <= 0) return;
  ctx.state.pendingTriggers.push({
    controllerId: player.id,
    sourceCardId: 'radiation',
    sourceOracleId: '' as never,
    sourceName: 'Radiation',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'radiation' }],
      description:
        'Mill cards equal to your rad counters. For each nonland card milled this way, you lose 1 life and remove one rad counter.',
    },
  });
  debug(ctx, 'stack', `radiation trigger queued: ${player.id}`);
}

/** Begin the postcombat main phase: the phase event, then "at the beginning of your main phase". */
export function beginPostcombatMain(ctx: GameContext): void {
  setPhase(ctx, 'postcombatMain', null);
  queueStepTriggers(ctx, 'mainPhase');
  ctx.state.mainPhasesStartedThisTurn = (ctx.state.mainPhasesStartedThisTurn ?? 1) + 1;
  if (ctx.state.mainPhasesStartedThisTurn === 2) queueStepTriggers(ctx, 'secondMainPhase');
}

/** A main phase after combat, unless it is skipped. */
function* runPostcombatMain(ctx: GameContext): GameGen<void> {
  if (takeSkip(ctx, ctx.state.currentTurnPlayer, 'mainPhase')) return;
  beginPostcombatMain(ctx);
  yield* runPrioritySequence(ctx);
  emptyManaPools(ctx);
}

/**
 * Begin the end step. "At the beginning of the end step" triggers, the monarch's draw included,
 * are queued as the step begins (CR 513.1), before anyone receives priority in it.
 */
export function beginEndStep(ctx: GameContext): void {
  setPhase(ctx, 'ending', 'end');
  ctx.state.endStepsThisTurn = (ctx.state.endStepsThisTurn ?? 0) + 1;
  endPlayUntilEndStep(ctx, ctx.state.currentTurnPlayer);
  queueStepTriggers(ctx, 'endStep');
  queueMonarchTrigger(ctx);
}

/** "There is an additional end step after this step" (CR 500.8): whether one is still to come. */
export function takeAdditionalEndStep(ctx: GameContext): boolean {
  const owed = ctx.state.additionalEndSteps ?? 0;
  if (owed > 1) ctx.state.additionalEndSteps = owed - 1;
  else delete ctx.state.additionalEndSteps;
  return owed > 0;
}

/** Cleanup step (CR 514), repeating while SBAs/triggers give players priority (514.3a). */
export function* cleanupStep(ctx: GameContext): GameGen<void> {
  const ap = playerById(ctx, ctx.state.currentTurnPlayer);
  for (;;) {
    setStep(ctx, 'cleanup');
    // They wait for the turn-based actions, then give players priority (CR 514.3a).
    queueStepTriggers(ctx, 'cleanupStep');

    // Discard to maximum hand size (CR 514.1) — which card is an AI decision.
    for (;;) {
      const maximum = maximumHandSizeOf(ctx, ap.id);
      if (ap.hasLost || maximum === null || ap.hand.length <= maximum) break;
      const outcome = yield {
        decisionType: 'general',
        player: ap.id,
        prompt: `Discard down to ${maximum === 7 ? 'seven' : maximum} cards (${ap.hand.length} in hand). Choose a card to discard.`,
        options: ap.hand.map((card) => ({
          type: 'discard',
          description: `Discard ${card.name}`,
          payload: card.id,
        })),
      };
      const card = ap.hand[outcome.index] as EngineCardObject;
      yield* discardCard(ctx, card, ap.id, 'cleanup');
    }

    // Simultaneously: remove all marked damage and end until-EOT effects (CR 514.2).
    for (const perm of [
      ...ctx.state.battlefield,
      ...(ctx.state.phasedOut ?? []).map((record) => record.permanent),
    ]) {
      perm.damageMarked = 0;
      perm.damagedByDeathtouch = false;
      delete perm.mustAttackThisTurn;
    }
    expireRegenerationShields(ctx);
    endUntilEotEffects(ctx);
    // A departed player's "until your next turn" ends as that turn would have begun (CR 800.4m).
    expireDepartedPlayerEffects(ctx);
    // "Until the end of your next turn" (Silver Surfer) ends in that turn's cleanup step.
    if (ctx.state.attackRequirements !== undefined)
      ctx.state.attackRequirements = ctx.state.attackRequirements.filter(
        (entry) =>
          entry.expires.kind !== 'endOfNextTurn' ||
          entry.expires.playerId !== ap.id ||
          entry.expires.setTurn >= ctx.state.turnNumber,
      );
    if (ctx.state.spellTypeBans !== undefined)
      ctx.state.spellTypeBans = ctx.state.spellTypeBans.filter(
        (entry) =>
          entry.expires.kind !== 'endOfNextTurn' ||
          entry.expires.playerId !== ap.id ||
          entry.expires.setTurn >= ctx.state.turnNumber,
      );
    ctx.state.damageShields = [];
    // "This turn": whoever chose the attackers and blockers stops choosing.
    delete ctx.state.combatChoices;
    // A phase that was to come after one that is over (made in the end step) never happens.
    ctx.state.extraCombats = [];
    if (ctx.state.attackRequirements !== undefined)
      ctx.state.attackRequirements = ctx.state.attackRequirements.filter(
        (entry) => entry.expires.kind !== 'combat' && entry.expires.kind !== 'thisTurn',
      );
    if (ctx.state.attackedOnlyBy !== undefined)
      ctx.state.attackedOnlyBy = ctx.state.attackedOnlyBy.filter(
        (entry) => entry.expires.kind !== 'thisTurn',
      );
    // "Can't block this turn" (Untimely Malfunction) ends here too.
    if (ctx.state.blockRestrictions !== undefined)
      ctx.state.blockRestrictions = ctx.state.blockRestrictions.filter(
        (entry) => entry.expires.kind !== 'thisTurn',
      );
    // "During their next turn" (Willie Lumpkin) ends in the cleanup step of that turn.
    if (ctx.state.attackRequirements !== undefined)
      ctx.state.attackRequirements = ctx.state.attackRequirements.filter(
        (entry) =>
          entry.expires.kind !== 'theirNextTurn' ||
          entry.expires.playerId !== ap.id ||
          entry.expires.setTurn >= ctx.state.turnNumber,
      );
    ctx.state.delayedTriggers = ctx.state.delayedTriggers.filter((dt) => dt.expiry !== 'cleanup');
    for (const player of ctx.state.players)
      if (player.emblems.some((emblem) => emblem.thisTurn !== undefined))
        player.emblems = player.emblems.filter(
          ({ thisTurn }) => thisTurn === undefined || thisTurn.untilYourNextTurn === true,
        );
    // End of TURN: "you don't lose this mana as steps and phases end" runs out here too, so
    // cleanup drains persistent mana as well (Klauth's is explicitly "until end of turn").
    emptyManaPools(ctx, true);

    // Normally no priority in cleanup; but if SBAs act or triggers are waiting, players
    // get priority, then ANOTHER cleanup step happens (CR 514.3a).
    const acted = yield* priorityCheckpoint(ctx);
    if (!acted && ctx.state.pendingTriggers.length === 0 && ctx.state.stack.length === 0) {
      return;
    }
    yield* runPrioritySequence(ctx);
    emptyManaPools(ctx, true);
  }
}

/** One complete turn for `state.currentTurnPlayer`. */
/**
 * The combat phase (CR 506) plus any extra combat phases it created. Shared by `runTurn` and the
 * Card Test Lab's prepared-scenario continuation so both use one combat sequence.
 */
export function* runCombatAndExtraCombats(ctx: GameContext): GameGen<void> {
  // Combat phases made in the precombat main phase come right after it, before the regular one.
  yield* runInsertedPhases(ctx, 'precombatMain');
  yield* runOneCombat(ctx, 'regular');
}

/**
 * One combat phase and whatever was inserted after it (CR 500.8). `id` names the phase for
 * effects that last "that combat".
 */
function* runOneCombat(ctx: GameContext, id: string, extra?: ExtraCombat): GameGen<void> {
  // A skipped phase never begins (CR 614.10), but phases made to follow it still do.
  if (takeSkip(ctx, ctx.state.currentTurnPlayer, 'combatPhase')) {
    yield* runInsertedPhases(ctx, 'combat');
    return;
  }
  setPhase(ctx, 'combat', null);
  ctx.state.currentCombatId = id;
  ctx.state.combatPhasesThisTurn = (ctx.state.combatPhasesThisTurn ?? 0) + 1;
  // "During your last combat" (Territorial Hellkite): this one's attacks start afresh.
  const lastAttacks = ctx.state.combatAttacks?.[ctx.state.currentTurnPlayer];
  if (lastAttacks !== undefined)
    ctx.state.combatAttacks![ctx.state.currentTurnPlayer] = {
      latest: [],
      before: lastAttacks.latest,
    };
  queueStepTriggers(ctx, 'beginningOfCombat');
  if (extra?.untapAllAtBeginning === true || extra?.untapAttackersAtBeginning === true) {
    // "At the beginning of that combat, untap all creatures you control" is a triggered ability.
    const attackers = extra.untapAttackersAtBeginning === true;
    ctx.state.pendingTriggers.push({
      controllerId: extra.controllerId,
      sourceCardId: extra.sourceCardId,
      sourceOracleId: extra.sourceOracleId,
      sourceName: extra.sourceName,
      ability: {
        kind: 'triggered',
        trigger: { when: 'beginningOfCombat', player: 'you' },
        targets: [],
        effects: [
          {
            op: 'untapEach',
            selector: allOf(ofType('Creature'), attackers ? { kind: 'attackedThisTurn' } : YOURS),
          },
        ],
        description: attackers
          ? 'At the beginning of that combat, untap all creatures that attacked this turn'
          : 'At the beginning of that combat, untap all creatures you control',
      },
      scope: { eventPlayerId: extra.controllerId },
    });
  }
  yield* runCombatPhase(ctx);
  delete ctx.state.currentCombatId;
  // What lasted "that combat" ends with it.
  if (ctx.state.attackRequirements !== undefined)
    ctx.state.attackRequirements = ctx.state.attackRequirements.filter(
      (entry) => entry.expires.kind !== 'combat' || entry.expires.combatId !== id,
    );
  yield* runInsertedPhases(ctx, 'combat');
}

/**
 * Run the additional phases created in `phase`, most recent first (CR 500.8). A combat phase made
 * during one of them is inserted right after it, so it runs before the additional main phase that
 * may follow and before what was scheduled earlier.
 */
export function* runInsertedPhases(ctx: GameContext, phase: Phase): GameGen<void> {
  for (;;) {
    const index = ctx.state.extraCombats.findIndex((extra) => extra.after === phase);
    if (index < 0) return;
    const [extra] = ctx.state.extraCombats.splice(index, 1) as [ExtraCombat];
    if (extra.upkeeps !== undefined) {
      setPhase(ctx, 'beginning', null);
      yield* runUpkeepSteps(ctx, extra.upkeeps);
      yield* runInsertedPhases(ctx, 'beginning');
      continue;
    }
    if (extra.beginning === true) {
      yield* runBeginningSteps(ctx, takeSkip(ctx, ctx.state.currentTurnPlayer, 'untapStep'), true);
      continue;
    }
    yield* runOneCombat(ctx, extra.id, extra);
    if (extra.additionalMain === true) {
      yield* runPostcombatMain(ctx);
      yield* runInsertedPhases(ctx, 'postcombatMain');
    }
  }
}

/** So many upkeep steps in a row, and whatever more they are given (CR 500.8). */
function* runUpkeepSteps(ctx: GameContext, count: number): GameGen<void> {
  let owed = count;
  while (owed > 0) {
    setStep(ctx, 'upkeep');
    ctx.state.upkeepsThisTurn = (ctx.state.upkeepsThisTurn ?? 0) + 1;
    queueStepTriggers(ctx, 'upkeep');
    queueSuspendUpkeepTriggers(ctx);
    queueInitiativeUpkeepTrigger(ctx);
    yield* runPrioritySequence(ctx);
    emptyManaPools(ctx);
    owed += (ctx.state.additionalUpkeeps ?? 0) - 1;
    delete ctx.state.additionalUpkeeps;
  }
}

/**
 * The untap, upkeep and draw steps of one beginning phase, the turn's own or an additional one.
 * Additional upkeep steps follow the step that made them (CR 500.8).
 */
function* runBeginningSteps(
  ctx: GameContext,
  skipsUntap: boolean,
  additional: boolean,
): GameGen<void> {
  const ap = playerById(ctx, ctx.state.currentTurnPlayer);
  if (!skipsUntap) queueStepTriggers(ctx, 'untapStep');
  yield* untapStep(ctx, skipsUntap, additional);
  if (!additional) {
    delete ctx.state.declareAttackersReachedThisTurn;
    delete ctx.state.putCounterOnCreatureThisTurn;
    if (ctx.state.createdTokenThisTurn) {
      for (const player of ctx.state.players) ctx.state.createdTokenThisTurn[player.id] = false;
    }
  }
  yield* runUpkeepSteps(ctx, 1);

  if (takeSkip(ctx, ap.id, 'drawStep')) {
    yield* runInsertedPhases(ctx, 'beginning');
    return;
  }
  setStep(ctx, 'draw');
  // Reset before the turn-based draw, so the active player's own draw is the FIRST one counted
  // in their draw step. Only the active player has a draw step, so the others' counters are
  // reset here purely to keep the field meaningless rather than stale for them.
  for (const player of ctx.state.players) player.cardsDrawnThisDrawStep = 0;
  queueStepTriggers(ctx, 'drawStep');
  yield* drawCards(ctx, ap, 1); // multiplayer: first-turn draw included (brief §5.3)
  yield* runPrioritySequence(ctx);
  emptyManaPools(ctx);
  // A phase made in the beginning phase comes right after it, before the first main phase.
  yield* runInsertedPhases(ctx, 'beginning');
}

/** The normal turn opening through the first main-phase priority window. */
export function* runBeginningAndPrecombatMain(ctx: GameContext): GameGen<void> {
  const s = ctx.state;
  const ap = playerById(ctx, s.currentTurnPlayer);
  s.turnsBegun = { ...s.turnsBegun, [ap.id]: (s.turnsBegun?.[ap.id] ?? 0) + 1 };
  emit(ctx, 'turnBegin', { turn: s.turnNumber, player: ap.id }, ap.id);
  debug(ctx, 'turn', `--- turn ${s.turnNumber}: ${ap.id} ---`);

  // Beginning phase.
  // "Skip the untap step of that turn" (Savor the Moment) uses up no other skip (CR 614.10).
  const skipsUntap =
    (s.currentExtraTurnId !== undefined &&
      s.extraTurnsWithoutUntap?.includes(s.currentExtraTurnId) === true) ||
    takeSkip(ctx, ap.id, 'untapStep');
  yield* runBeginningSteps(ctx, skipsUntap, false);

  // Precombat main.
  if (takeSkip(ctx, ap.id, 'mainPhase')) return;
  ctx.state.mainPhasesStartedThisTurn = 1;
  setPhase(ctx, 'precombatMain', null);
  yield* addSagaLoreCounters(ctx, ap.id);
  queueStepTriggers(ctx, 'mainPhase');
  // "your first main phase" is the precombat one specifically, so it gets its own event
  // alongside the both-mains `mainPhase` above rather than replacing it.
  queueStepTriggers(ctx, 'precombatMain');
  queueRadiationTrigger(ctx, ap);
  yield* runPrioritySequence(ctx);
  emptyManaPools(ctx);
}

export function* runTurn(ctx: GameContext): GameGen<void> {
  yield* untilTurnEnds(ctx, wholeTurn(ctx));
}

/**
 * Run part of a turn. If an effect ends the turn during it (CR 724.1), skip straight to the cleanup
 * step, finish the turn there, and return true: nothing after `part` in the turn happens.
 */
export function* untilTurnEnds(ctx: GameContext, part: GameGen<void>): GameGen<boolean> {
  try {
    yield* part;
    return false;
  } catch (signal) {
    if (!(signal instanceof TurnEndedSignal)) throw signal;
  }
  const player = ctx.state.currentTurnPlayer;
  for (;;) {
    delete ctx.state.turnEnding;
    // CR 724.1c: state-based actions, but no priority and no ability put on the stack yet.
    yield* stateBasedActionsOnly(ctx);
    // CR 724.1d: everything is removed from combat, and no step before the cleanup step begins, so
    // "at the beginning of the end step" abilities don't trigger (CR 724.1e).
    endCombatCleanup(ctx);
    delete ctx.state.currentCombatId;
    emptyManaPools(ctx);
    setPhase(ctx, 'ending', null);
    try {
      yield* cleanupStep(ctx);
      break;
    } catch (signal) {
      // The turn was ended during its cleanup step: a new cleanup step begins.
      if (!(signal instanceof TurnEndedSignal)) throw signal;
    }
  }
  emit(ctx, 'turnEnd', { turn: ctx.state.turnNumber, player }, player);
  return true;
}

function* wholeTurn(ctx: GameContext): GameGen<void> {
  yield* runBeginningAndPrecombatMain(ctx);

  yield* runCombatAndExtraCombats(ctx);

  // Postcombat main.
  yield* runPostcombatMain(ctx);
  yield* runInsertedPhases(ctx, 'postcombatMain');

  yield* runEndingPhase(ctx);
}

/** Production end step and cleanup, also used by finite multi-turn viewer scenarios. */
export function* runEndingPhase(ctx: GameContext): GameGen<void> {
  const player = ctx.state.currentTurnPlayer;
  do {
    beginEndStep(ctx);
    yield* runPrioritySequence(ctx);
    emptyManaPools(ctx);
  } while (takeAdditionalEndStep(ctx));
  yield* cleanupStep(ctx);
  emit(ctx, 'turnEnd', { turn: ctx.state.turnNumber, player }, player);
}
