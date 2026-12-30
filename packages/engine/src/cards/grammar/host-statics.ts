/**
 * Static lines that depend on what a permanent is attached to, or on what it is itself: "As long as
 * another player controls enchanted creature, …. Otherwise, this Aura has umbra armor" (Dog Umbra),
 * "~ isn't legendary if it's a token" (Aeve), "Equipped creature has first strike as long as it's
 * blocking or blocked by a Goblin or Orc" (Sting).
 */
import type { KeywordAbility } from '../ability';
import type { Condition } from '../condition';
import type { StaticEffect } from '../continuous-types';
import { CREATURE_TYPE_BY_LOWER } from '../creature-types';
import type { RuleStatic } from '../rule-statics';
import { allOf, anyOf, IS_TOKEN, not, ofSubtype, SELF, YOURS, type Selector } from '../selector';

const HOST: Selector = { kind: 'attachedToSource' };

/** Whether the enchanted permanent is controlled by this Aura's controller. */
const HOST_IS_YOURS: Condition = {
  kind: 'countPermanents',
  selector: HOST,
  scope: 'you',
  cmp: '>=',
  n: 1,
};

export function parseHostStaticLine(
  lower: string,
): { statics: StaticEffect[]; rules: RuleStatic[] } | null {
  if (
    lower ===
    "as long as another player controls enchanted creature, it can't attack or block. otherwise, this aura has umbra armor"
  ) {
    const filter = allOf(HOST, not(YOURS));
    return {
      statics: [
        {
          affects: SELF,
          op: { layer: 6, addKeyword: 'umbra armor' as KeywordAbility },
          condition: HOST_IS_YOURS,
        },
      ],
      rules: [
        { kind: 'cantAttackMatching', filter },
        { kind: 'cantBlockMatching', filter },
      ],
    };
  }
  if (lower === "~ isn't legendary if it's a token")
    return {
      statics: [
        { affects: allOf(SELF, IS_TOKEN), op: { layer: 4, removeSupertypes: ['Legendary'] } },
      ],
      rules: [],
    };
  const opposed = lower.match(
    /^equipped creature has (first strike|double strike|deathtouch|trample) as long as it's blocking or blocked by an? ([a-z]+)(?: or ([a-z]+))?$/,
  );
  if (opposed !== null) {
    const types = [opposed[2], opposed[3]].flatMap((word) =>
      word === undefined ? [] : [CREATURE_TYPE_BY_LOWER.get(word)],
    );
    if (types.some((type) => type === undefined)) return null;
    return {
      statics: [
        {
          affects: HOST,
          op: { layer: 6, addKeyword: opposed[1] as KeywordAbility },
          condition: {
            kind: 'hostInCombatWith',
            selector: anyOf(...types.map((type) => ofSubtype(type as string))),
          },
        },
      ],
      rules: [],
    };
  }
  return null;
}
