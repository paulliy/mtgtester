/**
 * Abilities of one card that refer to each other (CR 607): "When this enchantment enters, exile
 * target creature." beside "When this enchantment leaves the battlefield, return the exiled card
 * to the battlefield under its owner's control." (Journey to Nowhere).
 */

import type { Ability, ActivatedAbility, Effect } from '../ability';
import type { StaticEffect } from '../continuous-types';
import type { RuleStatic } from '../rule-statics';
import { allOf, OTHER, YOURS, type Selector } from '../selector';

/**
 * Make the ability that exiles remember what it exiled, so the return finds exactly those cards
 * (CR 607.2a). False when a return has no single ability it can be linked to; the caller then
 * leaves the card unread.
 */
export function linkExileAndReturn(
  triggers: Ability[],
  rules: readonly RuleStatic[] = [],
): boolean {
  const returns = triggers.filter((ability) =>
    ability.effects.some((effect) => effect.op === 'returnExiledWithSource'),
  );
  // "The exiled card" of a mana ability (Extraplanar Lens) is linked the same way.
  const named = rules.some((rule) => rule.kind === 'manaActivationRider' && rule.namedLikeExiled);
  if (returns.length === 0 && !named) return true;
  // Mirror of Life Trapping's one ability exiles, remembering it, and returns the others.
  if (
    returns.every(({ effects }) => effects.some(({ op }) => op === 'exileTargetWithSource')) &&
    !named
  )
    return true;
  // Champion: its own exile already remembers the card (CR 702.72c).
  if (returns.length === 1 && triggers.some((ability) => ability.effects.some(champions)))
    return true;
  const exiling = triggers.filter((ability) =>
    ability.effects.some((effect) => effect.op === 'exile' || effect.op === 'exileEach'),
  );
  const [ability] = exiling;
  if (returns.length > 1 || exiling.length > 1 || ability === undefined) return false;
  const [effect] = ability.effects;
  if (ability.effects.length !== 1) return false;
  if (effect?.op === 'exileEach') {
    // Worldgorger Dragon: "the exiled cards" are the ones its other ability exiled.
    triggers[triggers.indexOf(ability)] = { ...ability, effects: [{ ...effect, linked: true }] };
    return true;
  }
  if (effect?.op !== 'exile') return false;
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
  rules: readonly RuleStatic[],
): boolean {
  if (
    !rules.some(({ kind }) => kind === 'castOwnExiledWithSource') &&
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

const champions = (effect: Effect): boolean =>
  effect.op === 'sacrificeSelfUnless' && effect.action === 'exileWithSource';

/**
 * Champion (CR 702.72a): "When this permanent enters, sacrifice it unless you exile another
 * [object] you control" and "When this permanent leaves the battlefield, return the exiled card
 * to the battlefield under its owner's control".
 */
export function championTriggers(object: Selector, description: string): Ability[] {
  return [
    {
      kind: 'triggered',
      trigger: { when: 'enters', subject: { kind: 'self' } },
      optional: false,
      targets: [],
      effects: [
        {
          op: 'sacrificeSelfUnless',
          action: 'exileWithSource',
          selector: allOf(object, YOURS, OTHER),
        },
      ],
      description,
    },
    {
      kind: 'triggered',
      trigger: { when: 'leavesBattlefield', subject: { kind: 'self' } },
      optional: false,
      targets: [],
      effects: [{ op: 'returnExiledWithSource' }],
      description: `${description} (the exiled card returns)`,
    },
  ];
}

const returnsExiled = (effect: Effect): boolean => effect.op === 'returnExiledWithSource';
