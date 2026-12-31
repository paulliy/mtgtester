/**
 * The number an effect divides among a `count` slot's targets at announcement (CR 601.2d): divided
 * damage or distributed counters. Undefined when nothing is divided over that slot.
 */
import type { Ability, Effect } from '../cards/ability';
import type { Value } from '../cards/value';
import type { GameContext } from '../state/types';
import type { ObjectId } from '@mtg/shared';

type DividedEffect = Extract<Effect, { op: 'dealDamageDivided' | 'putCountersDivided' }>;

function isDivided(effect: Effect): effect is DividedEffect {
  return effect.op === 'dealDamageDivided' || effect.op === 'putCountersDivided';
}

/** What the slot's targets share, and how the player is asked for one target's part of it. */
export interface Division {
  total: Value;
  /** The option type of the question. */
  type: 'assignDamage' | 'distributeCounters';
  /** "how much of the remaining 3 damage to", before the target's name. */
  ask: (remaining: number) => string;
  /** "Up to that many": what isn't given to a target is given to none. */
  upTo?: true;
}

/** Damage dealt inside an effect that watches what it does (Ghired's Belligerence) divides too. */
export const dividedEffects = (ability: Pick<Ability, 'effects'>): DividedEffect[] =>
  ability.effects
    .flatMap((effect) => (effect.op === 'damageThenOnDeath' ? effect.damageBy : [effect]))
    .filter(isDivided);

export function dividedOver(ability: Pick<Ability, 'effects'>, slot: number): Division | undefined {
  const effect = dividedEffects(ability).find((candidate) => candidate.targetSlot === slot);
  if (effect === undefined) return undefined;
  return effect.op === 'dealDamageDivided'
    ? {
        total: effect.total,
        type: 'assignDamage',
        ask: (remaining) => `how much of the remaining ${remaining} damage to`,
      }
    : {
        total: effect.total,
        type: 'distributeCounters',
        ask: (remaining) => `how many of the remaining ${remaining} ${effect.counter} counters on`,
        ...(effect.upTo === true ? { upTo: true as const } : {}),
      };
}

/** A permanent's or player's name, for a variable-target decision's prompt/description. */
export function describeTargetForLog(ctx: GameContext, id: ObjectId): string {
  const perm = ctx.state.battlefield.find((p) => p.id === id);
  if (perm !== undefined) return perm.name;
  // A card target in a graveyard or exile (Victimize, Forum Filibuster) is named, not its id.
  const card = [...ctx.state.players.flatMap((p) => p.graveyard), ...ctx.state.exile].find(
    (candidate) => candidate.id === id,
  );
  if (card !== undefined) return card.name;
  // A spell or ability (Tishana's Tidebinder) by what it says.
  const entry = ctx.state.stack.find((candidate) => candidate.id === id);
  if (entry !== undefined) return entry.description;
  return ctx.state.players.find((p) => p.id === id)?.id ?? id;
}
