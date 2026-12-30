/**
 * Abilities of one card that refer to each other (CR 607): "When this enchantment enters, exile
 * target creature." beside "When this enchantment leaves the battlefield, return the exiled card
 * to the battlefield under its owner's control." (Journey to Nowhere).
 */

import type { Ability, ActivatedAbility, Effect } from '../ability';
import type { StaticEffect } from '../continuous-types';

/**
 * Make the ability that exiles remember what it exiled, so the return finds exactly those cards
 * (CR 607.2a). False when a return has no single ability it can be linked to; the caller then
 * leaves the card unread.
 */
export function linkExileAndReturn(triggers: Ability[]): boolean {
  const returns = triggers.filter((ability) =>
    ability.effects.some((effect) => effect.op === 'returnExiledWithSource'),
  );
  if (returns.length === 0) return true;
  const exiling = triggers.filter((ability) =>
    ability.effects.some((effect) => effect.op === 'exile'),
  );
  const [ability] = exiling;
  if (returns.length > 1 || exiling.length > 1 || ability === undefined) return false;
  const [effect] = ability.effects;
  if (ability.effects.length !== 1 || effect?.op !== 'exile') return false;
  triggers[triggers.indexOf(ability)] = {
    ...ability,
    effects: [{ op: 'exileTargetWithSource', target: effect.target }],
  };
  return true;
}

/**
 * The same for activated abilities: "Exile target creature you control." beside "Return each
 * creature card exiled with this land" (Endless Sands), or a card from a graveyard (Ghost Vacuum),
 * or a bonus that counts what was exiled (Keen-Eyed Curator).
 */
export function linkExiledWithSource(
  activated: ActivatedAbility[],
  statics: readonly StaticEffect[],
): boolean {
  if (
    !activated.some(({ ability }) => ability.effects.some(returnsExiled)) &&
    !statics.some(({ condition }) => condition?.kind === 'cardTypesExiledWithSourceAtLeast')
  )
    return true;
  let linked = false;
  for (const [index, entry] of activated.entries()) {
    const effects = entry.ability.effects.map((effect): Effect => {
      if (effect.op === 'exile' && effect.warp !== true) {
        linked = true;
        return { op: 'exileTargetWithSource', target: effect.target };
      }
      if (effect.op === 'exileCard') {
        linked = true;
        return { op: 'exileGraveyardCardWithSource', target: effect.target };
      }
      return effect;
    });
    activated[index] = { ...entry, ability: { ...entry.ability, effects } };
  }
  return linked;
}

const returnsExiled = (effect: Effect): boolean => effect.op === 'returnExiledWithSource';
