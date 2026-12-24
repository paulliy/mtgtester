/**
 * Sentences whose target may be an ability on the stack, or a spell or a permanent: "Counter
 * target activated or triggered ability" (Stifle), "Counter target triggered ability or colorless
 * spell" (Consign to Memory), "Counter target spell that targets a creature" (Confound), "Return
 * target spell or creature to its owner's hand" (Unsubstantiate).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, TargetSpec } from '../ability';

import { parseSpellFilter, type SlotAllocator } from './subject';

const ABILITIES: Record<string, NonNullable<TargetSpec['stackKind']>> = {
  'activated or triggered ability': 'ability',
  'activated ability or triggered ability': 'ability',
  'activated ability': 'activatedAbility',
  'triggered ability': 'triggeredAbility',
};

const SPELL_TARGETS: Record<string, NonNullable<TargetSpec['spellTargets']>> = {
  'a creature': 'creature',
  'you or a permanent you control': 'youOrYourPermanent',
};

export function parseStackTargetSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const bounce = s.match(/^return target spell or (creature|permanent) to its owner's hand$/);
  if (bounce !== null)
    return [
      {
        op: 'returnToHand',
        target: alloc(bounce[1] === 'creature' ? 'spellOrCreature' : 'spellOrPermanent'),
      },
    ];

  // Neither a creature nor another permanent spell (Sister of Silence).
  if (
    s === 'counter target instant spell, sorcery spell, activated ability, or triggered ability'
  ) {
    const orSpell = parseSpellFilter('instant or sorcery spell', card);
    return orSpell === null
      ? null
      : [
          {
            op: 'counter',
            target: alloc('stackObject', undefined, undefined, undefined, {
              stackKind: 'ability',
              orSpell,
            }),
          },
        ];
  }

  // Spellskite, whose own object is the new target: a permanent's ability only.
  if (
    /^change a target of target spell or ability to (?:~|this (?:creature|artifact|permanent))$/.test(
      s,
    ) &&
    !card.types.some((type) => type === 'Instant' || type === 'Sorcery')
  )
    return [{ op: 'changeTargetToSource', target: alloc('stackObject') }];

  // Every spell and ability on the stack (Disallow, Deny the Witch).
  if (s === 'counter target spell, activated ability, or triggered ability')
    return [{ op: 'counter', target: alloc('stackObject') }];

  const aimed = s.match(/^counter target spell that targets (.+)$/);
  const spellTargets = aimed === null ? undefined : SPELL_TARGETS[aimed[1] as string];
  if (spellTargets !== undefined)
    return [
      {
        op: 'counter',
        target: alloc('spell', undefined, undefined, undefined, { spellTargets }),
      },
    ];

  const m = s.match(/^counter target (.+?)( you don't control)?$/);
  if (m === null) return null;
  // "activated ability, triggered ability, or legendary spell" (Tale's End).
  const list = (m[1] as string).replace(/^(.+), (.+), or (.+ spell)$/, '$1 or $2 or $3');
  const withSpell = list.match(/^(.+ ability) or (.+ spell)$/);
  const stackKind = ABILITIES[withSpell === null ? list : (withSpell[1] as string)];
  if (stackKind === undefined) return null;
  const orSpell = withSpell === null ? undefined : parseSpellFilter(withSpell[2] as string, card);
  if (orSpell === null) return null;
  return [
    {
      op: 'counter',
      target: alloc(
        'stackObject',
        undefined,
        m[2] === undefined ? undefined : 'opponent',
        undefined,
        { stackKind, ...(orSpell === undefined ? {} : { orSpell }) },
      ),
    },
  ];
}
