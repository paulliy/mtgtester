/**
 * One-off lines read whole after `coda-acts.ts`: an X of evidence (Incinerator of the Guilty), a
 * searched library whose owner names a card (Sphinx Ambassador), tokens created under another's
 * control (Crafty Cutpurse), Jace empowered (Overwrite the Multiverse), a copy for everything a spell
 * could target (Radiant Performer), and the backup keyword's assembly (CR 702.165).
 */
import { emptyCost } from '../../mana/cost';
import type { Ability, CharacteristicChange, Effect, TriggerHead } from '../ability';
import { allOf, anyOf, ofType } from '../selector';
import { constant, type Value } from '../value';

import type { Block } from './instant-blocks';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');

const when = (r: Reading, event: TriggerHead['when']): boolean =>
  r.heads.every((head) => head.when === event);

export const CURTAIN_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Overwrite the Multiverse.
  [
    /^exile all creatures\. empower jace x, where x is the number of creatures exiled this way$/,
    () => [
      { op: 'exileEach', selector: CREATURE },
      { op: 'empowerJace', count: { kind: 'exiledThisWay', creature: true } },
    ],
  ],
];

const X: Value = { kind: 'xValue' };

const BODIES: readonly (readonly [RegExp, (r: Reading, m: RegExpMatchArray) => Result])[] = [
  // Incinerator of the Guilty.
  [
    /^you may collect evidence x\. when you do, ~ deals x damage to each creature and planeswalker that player controls$/,
    (r) =>
      when(r, 'dealsCombatDamageToPlayer')
        ? [
            {
              op: 'mayCollectEvidenceX',
              then: {
                kind: 'triggered',
                targets: [],
                effects: [
                  {
                    op: 'damageEach',
                    selector: anyOf(CREATURE, ofType('Planeswalker')),
                    controlledBy: 'eventPlayer',
                    amount: X,
                  },
                ],
                description:
                  'When you do, this creature deals X damage to each creature and planeswalker that player controls.',
              },
            },
          ]
        : null,
  ],
  // Crafty Cutpurse.
  [
    /^each token that would be created under an opponent's control this turn is created under your control instead$/,
    () => [{ op: 'takeOpponentsTokensThisTurn' }],
  ],
  // Sphinx Ambassador.
  [
    /^search that player's library for a card, then that player chooses a card name\. if you searched for a creature card that doesn't have that name, you may put it onto the battlefield under your control\. then that player shuffles$/,
    (r) => (when(r, 'dealsCombatDamageToPlayer') ? [{ op: 'searchThenOwnerNames' }] : null),
  ],
  // Strict Proctor.
  [
    /^counter that ability unless its controller pays \{(\d)\}$/,
    (r, m) =>
      when(r, 'enteringCausesTrigger')
        ? [
            {
              op: 'counterTriggeringObject',
              unlessPays: { ...emptyCost(), generic: Number(m[1]) },
            },
          ]
        : null,
  ],
  // Radiant Performer.
  [
    /^choose target spell or ability that targets only a single permanent or player\. copy that spell or ability for each other permanent or player the spell or ability could target\. each copy targets a different one of those permanents and players$/,
    (r) => {
      const target = r.targets.push({ kind: 'stackObject', targetsOnePermanentOrPlayer: true }) - 1;
      return [{ op: 'copyForEveryOther', target }];
    },
  ],
];

export const CURTAIN_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => {
    const body = r.body.replace(/ \./g, '.');
    for (const [pattern, read] of BODIES) {
      const m = body.match(pattern);
      if (m !== null) return read(r, m);
    }
    return null;
  },
];

/** "Whenever a permanent entering causes a triggered ability to trigger, …" (Strict Proctor). */
export function parseCurtainHead(line: string): { heads: TriggerHead[]; body: string } | null {
  const m = line.match(
    /^whenever a permanent entering causes a triggered ability to trigger, (.+)$/is,
  );
  return m === null
    ? null
    : {
        heads: [
          {
            when: 'enteringCausesTrigger',
            subject: { kind: 'permanent', selector: allOf() },
          },
        ],
        body: m[1] as string,
      };
}

/** Backup N (CR 702.165a), given the abilities printed below it. */
export function backupAbility(n: number, changes: CharacteristicChange[]): Ability {
  return {
    kind: 'triggered',
    trigger: { when: 'enters', subject: { kind: 'self' } },
    targets: [{ kind: 'permanent', filter: CREATURE }],
    effects: [
      { op: 'putCounters', target: 0, counter: '+1/+1', count: constant(n) },
      { op: 'backupGrant', targetSlot: 0, changes },
    ] satisfies Effect[],
    description: `Backup ${n}`,
  };
}
