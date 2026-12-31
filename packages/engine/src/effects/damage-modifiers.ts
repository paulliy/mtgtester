/**
 * The damage replacement/prevention pipeline (CR 614, 615, 616). Every damage event, combat or
 * not, to a player or a permanent, runs through `runDamageModifiers` before anything is marked,
 * lost or gained, so each effect that modifies damage lives in one place.
 *
 * When two or more effects apply to the same damage and the order changes the outcome, the
 * affected player (the damaged player, or the damaged permanent's controller) chooses which one
 * applies first (CR 616.1, 616.1e); an effect that has applied can't apply again to that event
 * (CR 616.1f), and the rest are re-checked after each one.
 */

import type { Color, ObjectId, OracleId, PlayerId } from '@mtg/shared';
import type { GameGen } from '../decisions';
import { optionAt } from '../decisions';
import { emit } from '../log/log';
import { cardOption, plainOption, presentedSource } from '../present';
import { createToken, queuePlayerTriggersForEvent, removeShieldCounter } from '../state/objects';
import { counterCount } from '../state/counters';
import { playerProtectedFromEverything, playerProtectedFromSourceOf } from '../state/phasing';
import {
  gatherRuleStatics,
  hasProtectionFrom,
  ruleStaticView,
  sourceTraitsOf,
  triggersOf,
} from '../state/queries';
import type { PreventionFollowUp } from '../cards/rule-statics';
import type { ProtectionSource } from '../state/queries';
import type {
  CardId,
  DamageShield,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { candidateOf, computeCharacteristics, matchesSelector } from './continuous';
import type { EffectSource } from './resolve';
import { selectMatches, type SelectorCandidate, type SelectorSource } from '../cards/selector';
import { GameOverSignal } from '../signals';

/** One source dealing damage to one recipient (CR 120.1), before any modifier applies. */
export interface DamageEvent {
  source: EffectSource;
  recipient:
    | { kind: 'player'; player: EnginePlayerState }
    | { kind: 'permanent'; permanent: EnginePermanent };
  amount: number;
  combat: boolean;
  /** The source's colors and types, for protection (CR 702.16e). Omitted: protection never applies. */
  sourceTraits?: ProtectionSource;
  /**
   * What identifies the damage dealt at the same time as this (one combat damage step): a
   * prevention with something else to do does it once for all of it (Undergrowth Champion).
   */
  batch?: object;
}

/** A prevention static's additional effect (CR 615.5), and what it applies to. */
export interface PendingFollowUp {
  effect: PreventionFollowUp;
  /** The permanent whose static this is. */
  sourceCardId: string;
  recipient: DamageEvent['recipient'];
  batch?: object;
}

/** The preventions that have applied to each batch of simultaneous damage, by modifier id. */
const BATCH_APPLIED = new WeakMap<object, Set<string>>();

export type DamageModifier =
  | {
      kind: 'replacement';
      /** Stable for one rule static instance across re-collection during one event. */
      id: string;
      label: string;
      apply(amount: number): number;
      /** Runs when it is applied: a one-shot replacement is used up. */
      onApplied?: () => void;
    }
  | {
      /** "Is dealt to enchanted creature instead" (Pariah): a new recipient (CR 614.9). */
      kind: 'redirection';
      id: string;
      label: string;
      to: EnginePermanent;
    }
  | {
      /** "The next 1 damage … is dealt to this creature instead" (Martyrdom): that much of it. */
      kind: 'peel';
      id: string;
      label: string;
      to: EnginePermanent;
      upTo: number;
      onApplied: (taken: number) => void;
    }
  | {
      kind: 'prevention';
      id: string;
      label: string;
      /** The `damagePrevented` log reason. */
      reason: string;
      /** How much of `amount` it prevents; omitted means all of it ("prevent half", Gisela). */
      prevents?: (amount: number) => number;
      /** Runs when this prevention is applied, with the amount it prevented (always above 0). */
      onPrevented?: (prevented: number) => void;
      /**
       * The additional effect that still happens when the damage can't be prevented (CR 615.12):
       * a shield counter is still removed. Without it, the prevention does nothing then.
       */
      unpreventableEffect?: () => void;
      /** An effect of the prevention that needs the resolver (a mill, counters), run right after. */
      followUp?: PendingFollowUp;
      /** It has a follow-up (tokens, a reflection) that depends on the amount it prevents. */
      outcomeBearing: boolean;
    };

export interface DamageResult {
  /** The damage that will actually be dealt after every modifier; 0 when fully prevented. */
  amount: number;
  prevented: { modifierId: string; amount: number }[];
  /** The permanent the damage is dealt to instead of the player it would have been dealt to. */
  redirectedTo?: EnginePermanent;
  /** The parts of it other creatures are dealt instead. */
  peeled?: { to: EnginePermanent; amount: number }[];
}

/** The player who decides replacement order for damage to this recipient (CR 616.1). */
function affectedPlayerId(event: DamageEvent): PlayerId {
  return event.recipient.kind === 'player'
    ? event.recipient.player.id
    : event.recipient.permanent.controllerId;
}

function recipientName(event: DamageEvent): string {
  return event.recipient.kind === 'player'
    ? event.recipient.player.id
    : event.recipient.permanent.name;
}

/** Every damage modifier that applies to `event` right now. */
export function collectDamageModifiers(ctx: GameContext, event: DamageEvent): DamageModifier[] {
  const modifiers: DamageModifier[] = [];
  const { recipient } = event;
  const targetControllerId = affectedPlayerId(event);
  let sourceCandidate: SelectorCandidate | undefined;

  // Protection from everything (Teferi's Protection): all damage to the player is prevented,
  // combat or not, while the player's shield lasts.
  if (
    recipient.kind === 'player' &&
    playerProtectedFromSourceOf(ctx, recipient.player.id, event.source.controllerId)
  ) {
    const everything = playerProtectedFromEverything(ctx, recipient.player.id);
    modifiers.push({
      kind: 'prevention',
      id: 'protectionFromEverything',
      label: `Protection from ${everything ? 'everything' : 'opponents'}: prevent the damage`,
      reason: 'protectionFromEverything',
      outcomeBearing: false,
    });
  }

  // The Fog-style combat shield: every combat damage, or combat damage to listed players.
  const shield = ctx.state.combatDamagePrevention;
  if (
    event.combat &&
    (shield.all ||
      shield.exceptSources?.some((id) => id !== event.source.id) === true ||
      (recipient.kind === 'player' && shield.players[recipient.player.id] === true))
  ) {
    const tokenSpec =
      recipient.kind === 'player' ? shield.tokenSpecs?.[recipient.player.id] : undefined;
    modifiers.push({
      kind: 'prevention',
      id: 'combatShield',
      label:
        tokenSpec === undefined
          ? 'Prevent all combat damage this turn'
          : 'Prevent all combat damage this turn, creating a token for each 1 damage prevented',
      reason: 'combatShield',
      outcomeBearing: tokenSpec !== undefined,
      ...(tokenSpec !== undefined && recipient.kind === 'player'
        ? {
            onPrevented: (prevented: number) => {
              for (let i = 0; i < prevented; i++) createToken(ctx, tokenSpec, recipient.player.id);
            },
          }
        : {}),
    });
  }

  // "Prevent all damage that would be dealt to you ..." shields, oldest first. What each covers is
  // checked as the damage would be dealt: its player, or a planeswalker that player controls now.
  for (const damageShield of ctx.state.damageShields) {
    if (damageShield.combatOnly === true && !event.combat) continue;
    const shielded = damageShield.object;
    const shieldFrom: SelectorSource = {
      cardId: damageShield.effectSource.cardId,
      controllerId: damageShield.controllerId ?? damageShield.effectSource.controllerId,
    };
    const covered =
      damageShield.anyRecipient === true ||
      (damageShield.recipientFilter !== undefined &&
        recipient.kind === 'permanent' &&
        matchesSelector(ctx, recipient.permanent, damageShield.recipientFilter, shieldFrom)) ||
      (shielded !== undefined
        ? (shielded.dealtTo &&
            recipient.kind === 'permanent' &&
            recipient.permanent.id === shielded.id) ||
          (shielded.dealtBy && sourceIsObject(ctx, event.source, shielded.id))
        : recipient.kind === 'player'
          ? damageShield.playerId === recipient.player.id
          : damageShield.andPlaneswalkersTheyControl === true &&
            recipient.permanent.controllerId === damageShield.playerId &&
            computeCharacteristics(ctx, recipient.permanent).types.includes('Planeswalker'));
    if (!covered) continue;
    // "Dealt by creatures" (Ethereal Haze) means creature permanents (CR 109.2): a creature card
    // dealing damage from another zone (a channel ability) is not covered. A source that left the
    // battlefield keeps its last-known information.
    if (damageShield.sourceFilter !== undefined && !sourceIsPermanent(ctx, event.source)) continue;
    if (
      damageShield.sourceFilter !== undefined &&
      !selectMatches(
        (sourceCandidate ??= damageSourceCandidate(ctx, event.source)),
        damageShield.sourceFilter,
        shieldFrom,
      )
    )
      continue;
    if (
      damageShield.exceptSourceObjectId !== undefined &&
      sourceIsObject(ctx, event.source, damageShield.exceptSourceObjectId)
    )
      continue;
    if (
      damageShield.sourceObjectId !== undefined &&
      !sourceIsObject(ctx, event.source, damageShield.sourceObjectId)
    )
      continue;
    if (
      damageShield.sourceNotControlledBy !== undefined &&
      event.source.controllerId === damageShield.sourceNotControlledBy
    )
      continue;
    if (
      damageShield.sourceColors !== undefined &&
      !damageShield.sourceColors.some((color) =>
        (sourceCandidate ??= damageSourceCandidate(ctx, event.source)).colors.includes(color),
      )
    )
      continue;
    const { remaining, half } = damageShield;
    const spend = (): void => {
      ctx.state.damageShields = ctx.state.damageShields.filter(
        (entry) => entry.id !== damageShield.id,
      );
    };
    modifiers.push({
      kind: 'prevention',
      id: `shield:${damageShield.id}`,
      ...(remaining === undefined ? {} : { prevents: () => remaining }),
      // Half of 1, rounded down, is nothing, but that was still the next time (Dark Sphere).
      ...(half === undefined
        ? {}
        : { prevents: (amount: number) => Math.floor(amount / 2), unpreventableEffect: spend }),
      label: `${damageShield.effectSource.name}: prevent ${
        remaining !== undefined
          ? `${remaining}`
          : half === true
            ? 'half'
            : damageShield.sourceObjectId === undefined
              ? 'the'
              : 'that'
      } damage to ${recipientName(event)}`,
      reason: 'damageShield',
      // Reflection and one-shot shields have consequences beyond the amount prevented.
      outcomeBearing:
        damageShield.reflect !== undefined ||
        damageShield.oneShot === true ||
        damageShield.gainsLife === true ||
        damageShield.thenTrigger !== undefined ||
        remaining !== undefined,
      onPrevented: (prevented) => {
        if (damageShield.oneShot === true) spend();
        if (remaining !== undefined) {
          if (prevented >= remaining) spend();
          else damageShield.remaining = remaining - prevented;
        }
        if (damageShield.gainsLife === true)
          (ctx.state.preventedLifeGain ??= []).push({
            playerId: damageShield.effectSource.controllerId,
            amount: prevented,
          });
        if (damageShield.thenTrigger !== undefined)
          queuePreventionTrigger(ctx, damageShield, event.source, prevented);
        if (damageShield.reflect === undefined) return;
        const toId = reflectionTarget(ctx, event.source, damageShield.reflect);
        if (toId === null) return;
        // The same shield preventing the same amount to the same recipient again, with no choice
        // anywhere in between, repeats forever: a mandatory loop, so the game is a draw (CR 104.4b).
        const step = `${damageShield.id}>${recipientKey(event)}>${prevented}`;
        if (ctx.state.damageChain.includes(step))
          throw new GameOverSignal(
            null,
            `unbreakable mandatory damage-prevention loop (draw, CR 104.4b): ${damageShield.effectSource.name}`,
          );
        ctx.state.damageReflections.push({
          effectSource: damageShield.effectSource,
          toId,
          amount: prevented,
          chain: [...ctx.state.damageChain, step],
        });
      },
    });
  }

  // "All damage that would be dealt this turn to you and permanents you control is dealt to the
  // chosen permanent instead" (Gideon's Sacrifice). It does nothing once that permanent has left or
  // can't be dealt damage (CR 614.9).
  for (const redirect of ctx.state.damageRedirections ?? []) {
    const to = ctx.state.battlefield.find((perm) => perm.id === redirect.toId);
    if (to === undefined || !canBeDealtDamage(ctx, to)) continue;
    const covered =
      recipient.kind === 'player'
        ? recipient.player.id === redirect.playerId
        : recipient.permanent.id !== to.id &&
          matchesSelector(ctx, recipient.permanent, redirect.covers, {
            cardId: redirect.sourceCardId,
            controllerId: redirect.playerId,
          });
    if (!covered) continue;
    modifiers.push({
      kind: 'redirection',
      id: redirect.id,
      label: `${redirect.source}: deal the damage to ${to.name} instead`,
      to,
    });
  }

  // Martyrdom: nothing happens once the creature has left, or for damage it is dealt itself.
  for (const peel of ctx.state.peeledDamage ?? []) {
    const to = ctx.state.battlefield.find((perm) => perm.id === peel.toId);
    if (
      to === undefined ||
      !canBeDealtDamage(ctx, to) ||
      peel.recipientId === to.id ||
      peel.recipientId !==
        (recipient.kind === 'player' ? recipient.player.id : recipient.permanent.id)
    )
      continue;
    modifiers.push({
      kind: 'peel',
      id: peel.id,
      label: `${peel.source}: deal ${peel.amount} of the damage to ${to.name} instead`,
      to,
      upTo: peel.amount,
      onApplied: (taken) => {
        peel.amount -= taken;
        if (peel.amount <= 0)
          ctx.state.peeledDamage = ctx.state.peeledDamage?.filter((entry) => entry !== peel) ?? [];
      },
    });
  }

  // "If a source would deal damage to that player or a permanent that player controls, it deals
  // double that damage instead" (Lightning, Army of One). Each such effect applies once.
  for (const doubling of ctx.state.doubledDamageTo ?? [])
    if (doubling.playerId === targetControllerId)
      modifiers.push({
        kind: 'replacement',
        id: doubling.id,
        label: `${doubling.source}: double the damage`,
        apply: (amount) => amount * 2,
      });

  // "The next time that source would deal damage this turn" (Desperate Gambit).
  const now = damageMoment(ctx, event);
  for (const gamble of ctx.state.gambledDamage ?? []) {
    if (gamble.usedBy !== undefined && gamble.usedBy !== now) continue;
    if (gamble.combatOnly === true && !event.combat) continue;
    if (!sourceIsObject(ctx, event.source, gamble.sourceObjectId)) continue;
    const use = (): void => {
      gamble.usedBy = now;
    };
    modifiers.push(
      gamble.won
        ? {
            kind: 'replacement',
            id: gamble.id,
            label: `${gamble.source}: it deals double that damage`,
            apply: (amount) => amount * 2,
            onApplied: use,
          }
        : {
            kind: 'prevention',
            id: gamble.id,
            label: `${gamble.source}: prevent that damage`,
            reason: 'damageShield',
            outcomeBearing: true,
            onPrevented: use,
            unpreventableEffect: use,
          },
    );
  }

  // Shield counters (CR 122.1c): one prevention effect, "if damage would be dealt to this
  // permanent, prevent that damage and remove a shield counter from it". It applies once to one
  // damage event (CR 616.1f), and removing the counter is the outcome that makes its order matter.
  if (recipient.kind === 'permanent' && counterCount(recipient.permanent.counters, 'shield') > 0) {
    const shielded = recipient.permanent;
    modifiers.push({
      kind: 'prevention',
      id: `shieldCounter:${shielded.id}`,
      label: `Prevent the damage to ${shielded.name} and remove a shield counter from it`,
      reason: 'shieldCounter',
      outcomeBearing: true,
      onPrevented: () => {
        removeShieldCounter(ctx, shielded, 'damage');
      },
      unpreventableEffect: () => {
        removeShieldCounter(ctx, shielded, 'damage');
      },
    });
  }

  const statics = gatherRuleStatics(ctx);
  const sourcePerm = ctx.state.battlefield.find((p) => p.cardId === event.source.cardId);
  const perCard = new Map<string, number>();
  const idFor = (cardId: string, kind: string): string => {
    const key = `${cardId}:${kind}`;
    const n = perCard.get(key) ?? 0;
    perCard.set(key, n + 1);
    return `${key}:${n}`;
  };
  const nameOf = (cardId: string): string =>
    ctx.state.battlefield.find((p) => p.cardId === cardId)?.name ?? cardId;

  // "Prevent all combat damage that would be dealt to this creature" (Guard Gomazoa). The static
  // is only gathered while the permanent still has its abilities.
  for (const entry of statics) {
    if (entry.static.kind !== 'preventCombatDamageToSelf') continue;
    if (!event.combat || recipient.kind !== 'permanent') continue;
    if (entry.sourceCardId !== recipient.permanent.cardId) continue;
    modifiers.push({
      kind: 'prevention',
      id: idFor(entry.sourceCardId, entry.static.kind),
      label: `${nameOf(entry.sourceCardId)}: prevent all combat damage to it`,
      reason: 'preventCombatDamageToSelf',
      outcomeBearing: false,
    });
  }

  // "All damage that would be dealt to you is dealt to enchanted creature instead" (Pariah). With
  // no creature to deal it to, the static does nothing.
  for (const entry of statics) {
    const rule = entry.static;
    if (rule.kind !== 'redirectDamageToYou') continue;
    if (recipient.kind !== 'player' || recipient.player.id !== entry.controllerId) continue;
    const view = ruleStaticView(ctx, entry);
    const to = ctx.state.battlefield.find((perm) => matchesSelector(ctx, perm, rule.to, view));
    if (to === undefined) continue;
    modifiers.push({
      kind: 'redirection',
      id: idFor(entry.sourceCardId, rule.kind),
      label: `${nameOf(entry.sourceCardId)}: deal the damage to ${to.name} instead`,
      to,
    });
  }

  // "Prevent all combat damage that would be dealt to attacking creatures you control" (Dolmen
  // Gate): one prevention effect per static, read as the damage would be dealt (CR 615.1).
  for (const entry of statics) {
    const rule = entry.static;
    if (rule.kind !== 'preventDamage') continue;
    if (rule.combatOnly === true && !event.combat) continue;
    if (rule.noncombatOnly === true && event.combat) continue;
    const from = ruleStaticView(ctx, entry);
    const toMatch =
      recipient.kind === 'permanent'
        ? rule.recipientFilter !== undefined &&
          matchesSelector(ctx, recipient.permanent, rule.recipientFilter, from)
        : (rule.toYou === true && recipient.player.id === entry.controllerId) ||
          (rule.toOpponentsFromYourSources === true &&
            recipient.player.id !== entry.controllerId &&
            (sourceCandidate ??= damageSourceCandidate(ctx, event.source)).controllerId ===
              entry.controllerId);
    const byMatch =
      rule.sourceFilter !== undefined &&
      sourcePerm !== undefined &&
      matchesSelector(ctx, sourcePerm, rule.sourceFilter, from);
    if (!toMatch && !byMatch) continue;
    const id = idFor(entry.sourceCardId, rule.kind);
    const inBatch = event.batch !== undefined && BATCH_APPLIED.get(event.batch)?.has(id) === true;
    if (
      rule.whileCounter !== undefined &&
      !inBatch &&
      (recipient.kind !== 'permanent' ||
        counterCount(recipient.permanent.counters, rule.whileCounter) === 0)
    )
      continue;
    const { prevents } = rule;
    // "Remove a +1/+1 counter" happens once for all the damage prevented at the same time.
    const andThen =
      inBatch && rule.andThen?.do === 'removePlusOneCounters' && rule.andThen.count === 1
        ? undefined
        : rule.andThen;
    modifiers.push({
      kind: 'prevention',
      id,
      label: `${nameOf(entry.sourceCardId)}: prevent ${
        prevents === undefined
          ? ''
          : 'only' in prevents
            ? `${prevents.only} of `
            : `all but ${prevents.allBut} of `
      }that damage`,
      reason: 'preventDamage',
      ...(prevents === undefined
        ? {}
        : {
            prevents: (amount: number) =>
              'only' in prevents ? prevents.only : Math.max(0, amount - prevents.allBut),
          }),
      ...(andThen === undefined
        ? {}
        : {
            followUp: {
              effect: andThen,
              sourceCardId: entry.sourceCardId,
              recipient,
              ...(event.batch === undefined ? {} : { batch: event.batch }),
            },
          }),
      outcomeBearing: andThen !== undefined,
    });
  }

  // Protection (CR 702.16e): damage from a source of a protected-from color is prevented.
  if (
    recipient.kind === 'permanent' &&
    event.sourceTraits !== undefined &&
    hasProtectionFrom(ctx, recipient.permanent, event.sourceTraits)
  ) {
    modifiers.push({
      kind: 'prevention',
      id: 'protection',
      label: `${recipient.permanent.name}: protection prevents the damage`,
      reason: 'protection',
      outcomeBearing: false,
    });
  }

  // Each damage replacement static is its own modifier (CR 616.1), keeping the applicability
  // test and rounding each one always had.
  for (const entry of statics) {
    const label = nameOf(entry.sourceCardId);
    if (entry.static.kind === 'damageDoubled') {
      if (sourcePerm === undefined) continue;
      const from: SelectorSource = { cardId: entry.sourceCardId, controllerId: entry.controllerId };
      if (!matchesSelector(ctx, sourcePerm, entry.static.sourceFilter, from)) continue;
      modifiers.push({
        kind: 'replacement',
        id: idFor(entry.sourceCardId, entry.static.kind),
        label: `${label}: it deals double that damage`,
        apply: (amount) => amount * 2,
      });
    } else if (entry.static.kind === 'damageDoubledToOpponents') {
      if (
        targetControllerId !== entry.controllerId &&
        (entry.static.sourceControllerOnly !== true ||
          event.source.controllerId === entry.controllerId)
      ) {
        modifiers.push({
          kind: 'replacement',
          id: idFor(entry.sourceCardId, entry.static.kind),
          label: `${label}: it deals double that damage`,
          apply: (amount) => amount * 2,
        });
      }
    } else if (entry.static.kind === 'damageReplacement') {
      const rule = entry.static;
      if (rule.noncombatOnly === true && event.combat) continue;
      if (rule.recipient === 'enchantedPlayer') {
        const enchanted = ruleStaticView(ctx, entry).enchantedPlayerId;
        if (recipient.kind !== 'player' || recipient.player.id !== enchanted) continue;
      } else if (rule.recipient !== 'any') {
        if (targetControllerId === entry.controllerId) continue;
        if (rule.recipient === 'opponentPlayers' && recipient.kind !== 'player') continue;
      }
      if (rule.excludesSelf === true && sourceIsSelf(ctx, event.source, entry.sourceCardId))
        continue;
      if (rule.permanentSource === true && !sourceIsPermanent(ctx, event.source)) continue;
      if (rule.spellSource === true && event.source.resolvingStackObject?.kind !== 'spell')
        continue;
      const self = ctx.state.battlefield.find((perm) => perm.cardId === entry.sourceCardId);
      if (rule.sourceFilter !== undefined) {
        const candidate = (sourceCandidate ??= damageSourceCandidate(ctx, event.source));
        const from: SelectorSource = {
          ...ruleStaticView(ctx, entry),
          ...(self?.chosenOption === undefined ? {} : { chosenOption: self.chosenOption }),
        };
        if (!selectMatches(candidate, rule.sourceFilter, from)) continue;
      }
      const factor = rule.factor ?? 1;
      const plus =
        rule.plusValue === undefined
          ? (rule.plus ?? 0)
          : self === undefined
            ? 0
            : rule.plusValue.kind === 'countersOnSelf'
              ? counterCount(self.counters, rule.plusValue.counter)
              : Math.max(0, computeCharacteristics(ctx, self).power);
      if (factor === 1 && plus === 0) continue;
      modifiers.push({
        kind: 'replacement',
        id: idFor(entry.sourceCardId, entry.static.kind),
        label:
          plus > 0
            ? `${label}: it deals that much damage plus ${plus}`
            : `${label}: it deals ${factor === 2 ? 'double' : factor === 3 ? 'triple' : `${factor} times`} that damage`,
        apply: (amount) => amount * factor + plus,
      });
    } else if (entry.static.kind === 'damageHalvedToYou') {
      if (targetControllerId === entry.controllerId) {
        // Gisela's "prevent half that damage, rounded up" is a prevention (CR 615), so it is
        // seen by "whenever damage that would be dealt to you is prevented" (Selfless Squire).
        modifiers.push({
          kind: 'prevention',
          id: idFor(entry.sourceCardId, entry.static.kind),
          label: `${label}: prevent half of that damage, rounded up`,
          reason: entry.static.kind,
          prevents: (amount) => Math.ceil(amount / 2),
          outcomeBearing: false,
        });
      }
    }
  }
  // A prevention whose amount is observable (a "whenever damage that would be dealt to you is
  // prevented" trigger will count it) is not interchangeable with another that prevents the same
  // damage, so the order between them matters.
  // "Damage can't be prevented this turn" (Skullcrack): a prevention effect still applies but
  // prevents nothing, and only its additional effects happen (CR 615.12): a shield counter is
  // still removed. Replacement effects are unchanged.
  if (
    ctx.state.damageCantBePreventedTurn === ctx.state.turnNumber ||
    (event.combat &&
      modifiers.some((modifier) => modifier.kind === 'prevention') &&
      gatherRuleStatics(ctx).some((entry) => entry.static.kind === 'combatDamageCantBePrevented'))
  )
    return modifiers.flatMap((modifier): DamageModifier[] => {
      if (modifier.kind !== 'prevention') return [modifier];
      if (modifier.unpreventableEffect === undefined && modifier.followUp === undefined) return [];
      return [
        {
          kind: 'prevention',
          id: modifier.id,
          label: modifier.label,
          reason: modifier.reason,
          outcomeBearing: modifier.outcomeBearing,
          prevents: () => 0,
          ...(modifier.unpreventableEffect === undefined
            ? {}
            : { unpreventableEffect: modifier.unpreventableEffect }),
          ...(modifier.followUp === undefined ? {} : { followUp: modifier.followUp }),
        },
      ];
    });
  if (
    recipient.kind === 'player' &&
    modifiers.some((modifier) => modifier.kind === 'prevention') &&
    hasPreventionListener(ctx, recipient.player.id)
  ) {
    return modifiers.map((modifier) =>
      modifier.kind === 'prevention' ? { ...modifier, outcomeBearing: true } : modifier,
    );
  }
  return modifiers;
}

/**
 * The damage source as it deals the damage, for a replacement's source filter ("a red source you
 * control", "a Giant source"): a permanent as it is now, else a spell or departed object as it last
 * existed (CR 113.7a), else its card.
 */
function damageSourceCandidate(ctx: GameContext, source: EffectSource): SelectorCandidate {
  const perm = ctx.state.battlefield.find((p) =>
    source.id !== undefined ? p.id === source.id : p.cardId === source.cardId,
  );
  if (perm !== undefined) return candidateOf(ctx, perm, computeCharacteristics(ctx, perm), true);
  // Last-known information includes the controller (CR 113.7a): a source stolen and then gone
  // was last controlled by the thief, whoever controls the ability it left behind.
  if (source.lastKnownFacts !== undefined) return source.lastKnownFacts.candidate;
  const spell = source.resolvingStackObject;
  const def =
    spell?.kind === 'spell'
      ? (spell.spellDefinition ?? ctx.defs.get(spell.sourceOracleId as OracleId))
      : ctx.defs.get(source.oracleId as OracleId);
  const traits = sourceTraitsOf(ctx, source.cardId, source.oracleId, {
    ...(source.lastKnownColors === undefined ? {} : { colors: source.lastKnownColors }),
    ...(source.lastKnownTypes === undefined ? {} : { types: source.lastKnownTypes }),
  });
  return {
    cardId: source.cardId,
    controllerId: source.controllerId,
    types: traits.types,
    supertypes: def?.supertypes ?? [],
    subtypes: def?.subtypes ?? [],
    colors:
      spell?.kind === 'spell' && spell.sourceColors !== undefined
        ? spell.sourceColors
        : traits.colors,
    power: def?.power ?? 0,
    keywords: def?.keywords ?? [],
    isToken: false,
    enteredThisTurn: false,
  };
}

/**
 * Is the damage source a permanent (CR 109.2): on the battlefield, or a permanent that has left,
 * as it last existed? A resolving spell, or a card dealing damage from a hand or graveyard
 * (channel), is a source but not a permanent.
 */
function sourceIsPermanent(ctx: GameContext, source: EffectSource): boolean {
  if (source.resolvingStackObject !== undefined) return false;
  if (
    ctx.state.battlefield.some((perm) =>
      source.id !== undefined ? perm.id === source.id : perm.cardId === source.cardId,
    )
  )
    return true;
  return source.lastKnownFacts !== undefined;
}

/**
 * Is the damage source the replacement's own permanent ("another source", Tor Wauki)? Compared by
 * object (CR 400.7): an earlier incarnation of the same card that left and returned is another
 * source.
 */
function sourceIsSelf(ctx: GameContext, source: EffectSource, cardId: string): boolean {
  const self = ctx.state.battlefield.find((perm) => perm.cardId === cardId);
  return self !== undefined && sourceIsObject(ctx, source, self.id);
}

/** Can this permanent be dealt damage at all (CR 120.1)? */
function canBeDealtDamage(ctx: GameContext, perm: EnginePermanent): boolean {
  const { types } = computeCharacteristics(ctx, perm);
  return types.some((type) => type === 'Creature' || type === 'Planeswalker' || type === 'Battle');
}

/**
 * Names the moment this damage is dealt: one combat damage step, or one instruction (or
 * run of them that deals its damage at once, as Earthquake does). */
function damageMoment(ctx: GameContext, event: DamageEvent): string {
  const { turnNumber, step, instructionNum, combatPhasesThisTurn } = ctx.state;
  return event.combat
    ? `${turnNumber}:${combatPhasesThisTurn ?? 0}:${step}`
    : `${turnNumber}:instruction-${ctx.damageRun ?? instructionNum ?? 0}`;
}

/** "When(ever) damage is prevented this way" (New Way Forward, Judgment of Alexander). */
function queuePreventionTrigger(
  ctx: GameContext,
  shield: DamageShield,
  source: EffectSource,
  prevented: number,
): void {
  const { thenTrigger, effectSource } = shield;
  if (thenTrigger === undefined) return;
  const creature = ctx.state.battlefield.find((perm) => sourceIsObject(ctx, source, perm.id));
  const fromCreature =
    sourceIsPermanent(ctx, source) && damageSourceCandidate(ctx, source).types.includes('Creature');
  if (thenTrigger.onlyFromCreatures && !fromCreature) return;
  ctx.state.pendingTriggers.push({
    controllerId: effectSource.controllerId,
    sourceCardId: effectSource.cardId as CardId,
    ...(effectSource.id === undefined ? {} : { sourceObjectId: effectSource.id }),
    sourceOracleId: effectSource.oracleId as OracleId,
    sourceName: effectSource.name,
    ability: thenTrigger.ability,
    ...(creature === undefined ? {} : { triggerObjectCardId: creature.cardId }),
    scope: {
      damageDealt: prevented,
      eventPlayerId: damageSourceCandidate(ctx, source).controllerId as PlayerId,
      ...(creature === undefined ? {} : { eventObjectId: creature.id }),
    },
  });
}

function recipientKey(event: DamageEvent): string {
  return event.recipient.kind === 'player'
    ? event.recipient.player.id
    : event.recipient.permanent.id;
}

/**
 * Who a reflecting shield's effect deals the prevented damage to: the source's controller, or for
 * a creature source (as it is on the battlefield, else as last known) the creature itself, which
 * is only dealt damage if it is still that object on the battlefield. A creature that is already
 * gone has nothing to deal damage to, and its controller is not a substitute.
 */
function reflectionTarget(
  ctx: GameContext,
  source: EffectSource,
  mode: 'toSourceController' | 'toSourceCreatureElseController',
): string | null {
  if (mode === 'toSourceController') return source.controllerId;
  const permanent = ctx.state.battlefield.find((p) =>
    source.id !== undefined ? p.id === source.id : p.cardId === source.cardId,
  );
  const isCreature =
    permanent !== undefined
      ? computeCharacteristics(ctx, permanent).types.includes('Creature')
      : (source.lastKnownFacts?.candidate.types.includes('Creature') ?? false);
  if (!isCreature) return source.controllerId;
  return permanent?.id ?? null;
}

/** Is `source` this object: a permanent, or a spell on the stack, by object id (CR 400.7)? */
function sourceIsObject(ctx: GameContext, source: EffectSource, objectId: ObjectId): boolean {
  if (source.resolvingStackObject !== undefined) return source.resolvingStackObject.id === objectId;
  if (source.id !== undefined) return source.id === objectId;
  // Combat and fight damage name the card; the object is the one on the battlefield now.
  return ctx.state.battlefield.some((p) => p.id === objectId && p.cardId === source.cardId);
}

/**
 * "A source of your choice" (CR 609.7a): the controller picks any permanent on the battlefield or
 * spell on the stack. Returns its object id, or null when there is nothing to choose.
 */
export function* chooseDamageSource(
  ctx: GameContext,
  playerId: PlayerId,
  effectSource: EffectSource,
  /** "A black or red source of your choice" (Penance). */
  colors?: readonly Color[],
  /** "Choose a source you control" (Desperate Gambit). */
  youControl = false,
): GameGen<ObjectId | null> {
  const allowed = (found: readonly Color[]): boolean =>
    colors === undefined || found.some((color) => colors.includes(color));
  const candidates: { id: ObjectId; option: ReturnType<typeof cardOption> }[] = [];
  for (const perm of ctx.state.battlefield) {
    if (youControl && perm.controllerId !== playerId) continue;
    if (colors !== undefined && !allowed(computeCharacteristics(ctx, perm).colors)) continue;
    candidates.push({
      id: perm.id,
      option: cardOption(ctx, perm, {
        viewerId: playerId,
        type: 'damageSource',
        description: perm.name,
        verb: 'Choose',
        role: 'select',
      }),
    });
  }
  for (const entry of ctx.state.stack)
    if (
      entry.kind === 'spell' &&
      entry.card !== null &&
      (!youControl || entry.controllerId === playerId) &&
      allowed(entry.sourceColors ?? ctx.defs.get(entry.sourceOracleId)?.colors ?? [])
    )
      candidates.push({
        id: entry.id,
        option: cardOption(ctx, entry.card, {
          viewerId: playerId,
          type: 'damageSource',
          description: `${entry.card.name} (spell)`,
          verb: 'Choose',
          role: 'select',
        }),
      });
  if (candidates.length === 0) return null;
  const outcome = yield {
    decisionType: 'general',
    player: playerId,
    prompt: `${effectSource.name}: choose a source of damage`,
    presentationSource: presentedSource(ctx, effectSource),
    options: candidates.map((candidate) => candidate.option),
  };
  return candidates[outcome.index]?.id ?? null;
}

/** Does a permanent watch "damage that would be dealt to" `playerId` "is prevented"? */
function hasPreventionListener(ctx: GameContext, playerId: PlayerId): boolean {
  return ctx.state.battlefield.some((perm) =>
    triggersOf(ctx, perm).some(
      (ability) =>
        ability.trigger?.when === 'damagePreventedToPlayer' &&
        (ability.trigger.player === 'each' || perm.controllerId === playerId),
    ),
  );
}

/**
 * What the event comes to if `first` applies first and the rest follow in list order: the final
 * amount, plus the amount each outcome-bearing prevention prevents. Pure — no state writes.
 */
function signature(amount: number, order: readonly DamageModifier[]): string {
  const preventions: [string, number][] = [];
  for (const modifier of order) {
    if (amount <= 0) break;
    if (modifier.kind === 'replacement') amount = modifier.apply(amount);
    else if (modifier.kind === 'redirection') {
      // What applies after it is read for the new recipient, so the order ends here.
      preventions.push([modifier.id, amount]);
      return JSON.stringify([amount, preventions]);
    } else if (modifier.kind === 'peel') {
      const taken = Math.min(amount, modifier.upTo);
      preventions.push([modifier.id, taken]);
      amount -= taken;
    } else {
      const prevented = preventedBy(modifier, amount);
      if (modifier.outcomeBearing) preventions.push([modifier.id, prevented]);
      amount -= prevented;
    }
  }
  return JSON.stringify([amount, preventions]);
}

/** The part of `amount` a prevention prevents: all of it unless it prevents only some. */
function preventedBy(modifier: Extract<DamageModifier, { kind: 'prevention' }>, amount: number) {
  return modifier.prevents === undefined ? amount : Math.min(amount, modifier.prevents(amount));
}

/** True when applying the candidates in a different order changes what happens. */
function choiceMatters(amount: number, candidates: readonly DamageModifier[]): boolean {
  const signatures = new Set(
    candidates.map((first) =>
      signature(amount, [first, ...candidates.filter((other) => other !== first)]),
    ),
  );
  return signatures.size > 1;
}

/**
 * Apply every modifier to one damage event (CR 616.1). A prevention prevents all of the damage it
 * applies to unless it says how much (`prevents`); the rest stays in the event.
 */
export function* runDamageModifiers(
  ctx: GameContext,
  event: DamageEvent,
  /** Carries out a prevention's additional effect: `amount` is the damage it applied to. */
  runFollowUp: (followUp: PendingFollowUp, amount: number) => GameGen<void>,
): GameGen<DamageResult> {
  let amount = event.amount;
  let redirectedTo: EnginePermanent | undefined;
  const applied = new Set<string>();
  const prevented: DamageResult['prevented'] = [];
  const peeled: NonNullable<DamageResult['peeled']> = [];
  while (amount > 0) {
    const pending = collectDamageModifiers(ctx, event).filter((m) => !applied.has(m.id));
    if (pending.length === 0) break;
    let next = pending[0]!;
    if (pending.length > 1 && choiceMatters(amount, pending)) {
      const outcome = yield {
        decisionType: 'general',
        player: affectedPlayerId(event),
        prompt: `Choose which effect applies first to ${amount} damage from ${event.source.name} to ${recipientName(event)}`,
        presentationSource: presentedSource(ctx, event.source),
        options: pending.map((modifier) =>
          plainOption({
            type: 'damageModifier',
            description: modifier.label,
            verb: 'Apply first',
          }),
        ),
      };
      next = optionAt(pending, outcome, 'damageModifiers.runDamageModifiers');
    }
    applied.add(next.id);
    if (next.kind === 'prevention' && event.batch !== undefined) {
      const ids = BATCH_APPLIED.get(event.batch) ?? new Set<string>();
      BATCH_APPLIED.set(event.batch, ids.add(next.id));
    }
    if (next.kind === 'replacement') {
      amount = next.apply(amount);
      next.onApplied?.();
      continue;
    }
    if (next.kind === 'redirection') {
      redirectedTo = next.to;
      emit(ctx, 'damageRedirected', {
        source: event.source.name,
        from: recipientName(event),
        target: next.to.name,
        targetCardId: next.to.cardId,
        amount,
      });
      event = { ...event, recipient: { kind: 'permanent', permanent: next.to } };
      continue;
    }
    if (next.kind === 'peel') {
      const taken = Math.min(amount, next.upTo);
      amount -= taken;
      next.onApplied(taken);
      peeled.push({ to: next.to, amount: taken });
      emit(ctx, 'damageRedirected', {
        source: event.source.name,
        from: recipientName(event),
        target: next.to.name,
        targetCardId: next.to.cardId,
        amount: taken,
      });
      continue;
    }
    const preventedAmount = preventedBy(next, amount);
    if (preventedAmount <= 0) {
      if (amount > 0) {
        next.unpreventableEffect?.();
        if (next.followUp !== undefined) yield* runFollowUp(next.followUp, amount);
      }
      continue;
    }
    emit(ctx, 'damagePrevented', {
      source: event.source.name,
      target:
        event.recipient.kind === 'player'
          ? event.recipient.player.id
          : event.recipient.permanent.name,
      ...(event.recipient.kind === 'permanent'
        ? { targetCardId: event.recipient.permanent.cardId }
        : {}),
      amount: preventedAmount,
      reason: next.reason,
    });
    prevented.push({ modifierId: next.id, amount: preventedAmount });
    next.onPrevented?.(preventedAmount);
    if (next.followUp !== undefined) yield* runFollowUp(next.followUp, preventedAmount);
    // One "damage that would be dealt to you is prevented" event per prevention applied to one
    // source's damage to the player, carrying the amount it prevented.
    if (event.recipient.kind === 'player')
      queuePlayerTriggersForEvent(
        ctx,
        'damagePreventedToPlayer',
        event.recipient.player.id,
        preventedAmount,
      );
    amount -= preventedAmount;
  }
  return {
    amount,
    prevented,
    ...(redirectedTo === undefined ? {} : { redirectedTo }),
    ...(peeled.length === 0 ? {} : { peeled }),
  };
}
