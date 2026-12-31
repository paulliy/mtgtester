/**
 * "Whenever a source you control deals damage" (Ghyrson Starn, Kelermorph; The Red Terror): the
 * damage of any source, a spell included, to any permanent or player.
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import { evaluateCondition } from '../cards/condition';
import { withReadScope } from './layer-cache';
import { effectSourceTraits, type EffectSource } from './resolve';
import { additionalTypedTriggerCopies, queueTriggersForEvent } from '../state/objects';
import { allStackTargets } from '../stack/retarget';
import { isCreaturePermanent, triggersOf } from '../state/queries';
import type { GameContext } from '../state/types';

/** The sources whose damage in one simultaneous event was already seen, by that event. */
const seenInEvent = new WeakMap<object, Set<string>>();

/** Whether the source is an instant or sorcery spell whose only target is this creature. */
function targetsOnly(ctx: GameContext, source: EffectSource, hit: ObjectId | undefined): boolean {
  const spell = source.resolvingStackObject;
  const creature = ctx.state.battlefield.find((perm) => perm.id === hit);
  if (spell?.kind !== 'spell' || creature === undefined) return false;
  const { types } = effectSourceTraits(ctx, source);
  const targets = allStackTargets(spell);
  return (
    types.some((type) => type === 'Instant' || type === 'Sorcery') &&
    isCreaturePermanent(ctx, creature) &&
    targets.length > 0 &&
    targets.every((id) => id === hit)
  );
}

/**
 * Queue the triggers one hit sets off. `event` is what every hit dealt at the same time shares:
 * "one or more permanents and/or players" triggers once for each source in it (CR 603.2c), while
 * "deals damage to a permanent or player" triggers for each hit.
 */
export function queueSourceDamage(
  ctx: GameContext,
  source: EffectSource,
  sourceKey: string,
  amount: number,
  hit:
    | { permanentId: ObjectId; playerId?: undefined }
    | { playerId: PlayerId; permanentId?: undefined },
  event: object | undefined,
): void {
  let first = true;
  if (event !== undefined) {
    const seen = seenInEvent.get(event) ?? new Set<string>();
    seenInEvent.set(event, seen);
    first = !seen.has(sourceKey);
    seen.add(sourceKey);
  }
  if (hit.playerId === undefined) {
    const dealer = ctx.state.battlefield.find((perm) => perm.id === source.id);
    const damaged = ctx.state.battlefield.find((perm) => perm.id === hit.permanentId);
    if (dealer !== undefined && damaged !== undefined && isCreaturePermanent(ctx, damaged))
      queueTriggersForEvent(ctx, 'dealsDamageToCreature', [{ permanent: dealer, damaged, amount }]);
  }
  // Queueing changes only the pending triggers, which no layer reads (`withReadScope`). Without the
  // scope each permanent's triggers were looked up afresh for every hit: 17 seconds for one attack
  // by 400 Squirrels.
  withReadScope(ctx, () => {
    for (const perm of ctx.state.battlefield) {
      if (perm.controllerId !== source.controllerId) continue;
      for (const ability of triggersOf(ctx, perm)) {
        const spec = ability.trigger;
        if (spec?.when !== 'sourceDealsDamage') continue;
        if (spec.eachHit !== true && !first) continue;
        if (spec.exactly !== undefined && amount !== spec.exactly) continue;
        if (spec.other === true && sourceKey === perm.id) continue;
        if (spec.spellTargetsOnlyIt === true && !targetsOnly(ctx, source, hit.permanentId))
          continue;
        if (
          spec.color !== undefined &&
          !effectSourceTraits(ctx, source).colors.includes(spec.color)
        )
          continue;
        const from = { cardId: perm.cardId, objectId: perm.id, controllerId: perm.controllerId };
        if (spec.condition !== undefined && !evaluateCondition(ctx, spec.condition, from)) continue;
        const copies = 1 + additionalTypedTriggerCopies(ctx, perm);
        for (let copy = 0; copy < copies; copy++)
          ctx.state.pendingTriggers.push({
            controllerId: perm.controllerId,
            sourceCardId: perm.cardId,
            sourceObjectId: perm.id,
            sourceOracleId: perm.oracleId,
            sourceName: perm.name,
            ability,
            scope:
              hit.playerId === undefined
                ? { triggerObjectId: hit.permanentId, damageDealt: amount }
                : { eventPlayerId: hit.playerId, damageDealt: amount },
          });
      }
    }
  });
}
