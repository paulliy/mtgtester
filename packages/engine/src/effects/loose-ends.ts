/**
 * The engine's part of a few single sentences: mana that copies what it paid for (Sunken Palace),
 * an Aura that doesn't count itself in the ability it grants (Animal Friend), counters put on
 * anything at all (All Will Be One) and creatures looked at while face down (Spy Network).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Ability, Effect, TargetSpec } from '../cards/ability';
import type { ContinuousOp } from '../cards/continuous-types';
import type { GameContext } from '../state/types';
import { computeCharacteristics, matchesSelector } from './continuous';

/**
 * "When you spend this mana to cast a spell or activate an ability, copy that spell or ability":
 * the half of the ability that fits what the mana paid for.
 */
export function forPaidPurpose(
  ability: Ability,
  purpose: 'castSpell' | 'activateAbility',
): Ability {
  const ops = ability.effects.map(({ op }) => op);
  if (!ops.includes('copyCastSpell') || !ops.includes('copyActivatedAbility')) return ability;
  const other = purpose === 'castSpell' ? 'copyActivatedAbility' : 'copyCastSpell';
  return { ...ability, effects: ability.effects.filter(({ op }) => op !== other) };
}

/** Bound grants by op and granting permanent: a granted ability must stay the same object. */
const boundGrants = new WeakMap<ContinuousOp, Map<ObjectId, ContinuousOp>>();

/** A granted trigger that says "other than" the Aura granting it, told which Aura that is. */
export function bindGranter(op: ContinuousOp, granterId: ObjectId): ContinuousOp {
  if (!('addTrigger' in op) || op.exceptGranter !== true) return op;
  const known = boundGrants.get(op) ?? new Map<ObjectId, ContinuousOp>();
  boundGrants.set(op, known);
  let bound = known.get(granterId);
  if (bound === undefined) {
    const except = (effect: Effect): Effect =>
      effect.op === 'putCountersOnCreatedTokens' &&
      typeof effect.count !== 'number' &&
      effect.count.kind === 'aurasAttachedToSource'
        ? { ...effect, count: { ...effect.count, exceptId: granterId } }
        : effect;
    bound = {
      layer: 6,
      addTrigger: { ...op.addTrigger, effects: op.addTrigger.effects.map(except) },
    };
    known.set(granterId, bound);
  }
  return bound;
}

/** The most a slot takes when it counts permanents of the player in an earlier slot (Reap). */
export function controlledLimit(
  ctx: GameContext,
  spec: TargetSpec,
  chosen:
    Readonly<Record<number, string | undefined>> | readonly (string | undefined)[] | undefined,
  controllerId: PlayerId,
): number {
  const limit = spec.atMostControlledBy;
  if (limit === undefined) return Infinity;
  const playerId = chosen?.[limit.slot];
  return ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === playerId &&
      matchesSelector(ctx, perm, limit.selector, { cardId: '', controllerId }),
  ).length;
}

/** Spy Network: the looker knows these creatures for as long as they stay the same objects. */
export function lookAtFaceDownCreatures(
  ctx: GameContext,
  lookerId: PlayerId,
  ownerId: PlayerId,
): number {
  const looker = ctx.state.players.find(({ id }) => id === lookerId);
  const seen = ctx.state.battlefield.filter(
    (perm) =>
      perm.controllerId === ownerId &&
      (perm.faceDown || perm.statuses.includes('faceDown')) &&
      computeCharacteristics(ctx, perm).types.includes('Creature'),
  );
  if (looker !== undefined && seen.length > 0)
    looker.knownFaceDownIds = [
      ...new Set([...(looker.knownFaceDownIds ?? []), ...seen.map(({ id }) => id)]),
    ];
  return seen.length;
}
