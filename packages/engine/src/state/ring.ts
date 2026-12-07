/**
 * The Ring tempts you (CR 701.54).
 *
 * Each player tempted by the Ring gets one emblem named The Ring (701.54c) and a Ring-bearer, a
 * designation on a creature they control (701.54a-b). The emblem's abilities grow with the number
 * of times the Ring has tempted that player:
 *
 *  1. "Your Ring-bearer is legendary and can't be blocked by creatures with greater power."
 *     Applied where characteristics are computed (`effects/continuous.ts`) and where blocks are
 *     checked (`combat/combat.ts`).
 *  2. "Whenever your Ring-bearer attacks, draw a card, then discard a card."
 *  3. "Whenever your Ring-bearer becomes blocked by a creature, that creature's controller
 *     sacrifices it at end of combat."
 *  4. "Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life."
 *
 * The triggered abilities are queued here from the combat events, like the monarch's inherent
 * trigger (CR 725.2), with The Ring emblem as their source.
 */
import type { PlayerId } from '@mtg/shared';
import type { Ability } from '../cards/ability';
import { debug } from '../log/log';
import type { EngineEmblem, EnginePermanent, GameContext } from './types';

export const THE_RING = 'The Ring';

/** "is your Ring-bearer" (CR 701.54e): designated by, and controlled by, the same player. */
export function isRingBearer(perm: EnginePermanent): boolean {
  return perm.ringBearer !== undefined && perm.ringBearer === perm.controllerId;
}

function ringEmblem(ctx: GameContext, playerId: PlayerId): EngineEmblem | undefined {
  const player = ctx.state.players.find((entry) => entry.id === playerId);
  if (player === undefined || player.hasLost) return undefined;
  return player.emblems.find((emblem) => emblem.name === THE_RING);
}

/** How many times the Ring has tempted `playerId` (CR 701.54c). */
export function ringTemptationsOf(ctx: GameContext, playerId: PlayerId): number {
  return ctx.state.players.find((entry) => entry.id === playerId)?.ringTemptations ?? 0;
}

/** The number of times the Ring has tempted the Ring-bearer's controller, or 0 without one. */
function temptations(ctx: GameContext, perm: EnginePermanent): number {
  if (!isRingBearer(perm)) return 0;
  const player = ctx.state.players.find((entry) => entry.id === perm.controllerId);
  return player?.ringTemptations ?? 0;
}

function queueRingTrigger(
  ctx: GameContext,
  perm: EnginePermanent,
  ability: Ability,
  scope?: { eventPlayerId?: PlayerId },
): void {
  const emblem = ringEmblem(ctx, perm.controllerId);
  if (emblem === undefined) return;
  ctx.state.pendingTriggers.push({
    controllerId: perm.controllerId,
    sourceCardId: emblem.id,
    sourceOracleId: '' as never,
    sourceName: THE_RING,
    ability,
    triggerObjectCardId: perm.cardId,
    ...(scope === undefined ? {} : { scope }),
  });
  debug(ctx, 'stack', `Ring trigger queued: ${ability.description} (${perm.name})`);
}

/** Level 2: "Whenever your Ring-bearer attacks, draw a card, then discard a card." */
export function queueRingAttackTriggers(
  ctx: GameContext,
  declared: readonly EnginePermanent[],
): void {
  for (const perm of declared) {
    if (temptations(ctx, perm) < 2) continue;
    queueRingTrigger(ctx, perm, {
      kind: 'triggered',
      targets: [],
      effects: [
        { op: 'draw', count: { kind: 'const', n: 1 } },
        { op: 'discard', count: 1 },
      ],
      description: 'Whenever your Ring-bearer attacks, draw a card, then discard a card',
    });
  }
}

/**
 * Level 3: "Whenever your Ring-bearer becomes blocked by a creature, that creature's controller
 * sacrifices it at end of combat." One trigger per blocking creature (CR 509.3d); the delayed
 * sacrifice remembers that exact object (CR 400.7), whoever controls it then.
 */
export function queueRingBlockedTriggers(
  ctx: GameContext,
  attacker: EnginePermanent,
  blockers: readonly EnginePermanent[],
): void {
  if (temptations(ctx, attacker) < 3) return;
  for (const blocker of blockers) {
    queueRingTrigger(ctx, attacker, {
      kind: 'triggered',
      targets: [],
      effects: [
        {
          op: 'registerDelayedTrigger',
          when: 'endOfCombat',
          expiry: 'endStep',
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'sacrificeRememberedPermanent', objectId: blocker.id }],
            description: `${blocker.name}'s controller sacrifices it at end of combat`,
          },
        },
      ],
      description: `Whenever your Ring-bearer becomes blocked by a creature (${blocker.name}), that creature's controller sacrifices it at end of combat`,
    });
  }
}

/** Level 4: "Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life." */
export function queueRingCombatDamageTriggers(
  ctx: GameContext,
  sources: Iterable<EnginePermanent>,
): void {
  for (const perm of sources) {
    if (temptations(ctx, perm) < 4) continue;
    queueRingTrigger(ctx, perm, {
      kind: 'triggered',
      targets: [],
      effects: [{ op: 'eachOpponentLosesLife', amount: 3 }],
      description:
        'Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life',
    });
  }
}
