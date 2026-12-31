/**
 * What still stood alone after `epilogue-acts.ts`, read whole: suspecting (Agrus Kos), players leaving
 * the game (Ramses), counters put elsewhere and repeated (Captain Marvel), copies that stay for one
 * turn (Nalfeshnee), and the like. Every reading covers the whole line, or none of it.
 */
import { emptyCost } from '../../mana/cost';
import type { Ability, Effect, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, not, OTHER, ofSubtype, ofType, YOURS } from '../selector';
import { CLUE, FOOD } from '../tokens';
import { constant } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');

/** {1}{U/R} (Mizzix). */
const MIZZIX_COST = { ...emptyCost(), generic: 1, hybrid: [['U', 'R'] as ['U', 'R']] };

const reflexive = (effects: Effect[], more: Partial<Ability>): Ability => ({
  kind: 'triggered',
  targets: [],
  effects,
  ...more,
});

const permanent = (
  selector: ReturnType<typeof ofType>,
): { kind: 'permanent'; selector: ReturnType<typeof ofType> } => ({ kind: 'permanent', selector });

const HEADS: readonly (readonly [RegExp, readonly TriggerHead[], Condition?])[] = [
  // Erdwal Illuminator.
  [
    /^whenever you investigate for the first time each turn, (.*)$/,
    [{ when: 'investigates', player: 'you', firstTimeEachTurn: true }],
  ],
  // Hordewing Skaab.
  [
    /^whenever one or more zombies you control deal combat damage to one or more of your opponents, (.*)$/,
    [
      {
        when: 'dealsCombatDamageToPlayer',
        subject: permanent(allOf(YOURS, ofSubtype('Zombie'))),
        aggregate: true,
        countPlayers: true,
        toOpponent: true,
      },
    ],
  ],
  // Ramses, Assassin Lord.
  [
    /^whenever a player loses the game, if they were attacked this turn by an assassin you controlled, (.*)$/,
    [{ when: 'losesGame', player: 'each', attackedBy: allOf(YOURS, ofSubtype('Assassin')) }],
  ],
  // Captain Marvel, Apex Avenger.
  [
    /^whenever you put one or more counters on another creature, if it's not a kree, (.*)$/,
    [{ when: 'countersPut', subject: permanent(allOf(OTHER, CREATURE)), byYou: true }],
    { kind: 'triggerObjectMatches', selector: not(ofSubtype('Kree')) },
  ],
  // Suppressor Skyguard.
  [
    /^whenever a player attacks you, if that player has another opponent who isn't being attacked, (.*)$/,
    [
      {
        when: 'attackDeclared',
        attacker: 'otherPlayer',
        attacking: { who: 'you', planeswalkers: false },
      },
    ],
    { kind: 'eventPlayerSparesAnOpponent' },
  ],
  // Shelob, Child of Ungoliant.
  [
    /^whenever another creature dealt damage this turn by a spider you controlled dies, (.*)$/,
    [
      {
        when: 'dies',
        subject: permanent(allOf(OTHER, CREATURE)),
        damagedBy: allOf(YOURS, ofSubtype('Spider')),
      },
    ],
  ],
];

export function parseFinaleHead(
  line: string,
): (EventHead & { implicitCondition?: Condition }) | null {
  for (const [phrase, heads, implicitCondition] of HEADS) {
    const m = line.match(phrase);
    if (m !== null)
      return {
        heads: [...heads],
        body: m[1] as string,
        ...(implicitCondition === undefined ? {} : { implicitCondition }),
      };
  }
  return null;
}

const when = (r: Reading, event: TriggerHead['when']): boolean =>
  r.heads.every((head) => head.when === event);

const BODIES: ReadonlyMap<string, (r: Reading) => Result> = new Map<string, (r: Reading) => Result>(
  [
    [
      "choose up to one target creature. if it's suspected, exile it. otherwise, suspect it",
      (r) => {
        const targetSlot = r.targets.push({ kind: 'creature', count: { min: 0, max: 1 } }) - 1;
        return [{ op: 'suspectOrExile', targetSlot }];
      },
    ],
    [
      'investigate an additional time',
      () => [{ op: 'createToken', spec: CLUE, count: constant(1), investigates: true }],
    ],
    [
      'you may draw cards equal to the number of opponents dealt damage this way. if you do, discard that many cards',
      (r) =>
        r.heads.every((head) => 'countPlayers' in head && head.countPlayers === true)
          ? {
              effects: [
                { op: 'draw', count: { kind: 'triggerCount' } },
                { op: 'discard', count: { kind: 'triggerCount' } },
              ],
              optional: true,
            }
          : null,
    ],
    [
      'gain control of target nonland permanent controlled by a player who was dealt combat damage by three or more pirates this turn',
      (r) => {
        const target =
          r.targets.push({
            kind: 'permanent',
            filter: not(ofType('Land')),
            controllerDamagedBy: { by: ofSubtype('Pirate'), atLeast: 3 },
          }) - 1;
        return [{ op: 'gainControlTarget', target }];
      },
    ],
    [
      'distribute up to that many +1/+1 counters among any number of other target creatures',
      (r) => {
        const targetSlot =
          r.targets.push({ kind: 'creature', filter: OTHER, count: { min: 0, max: Infinity } }) - 1;
        return when(r, 'endStep')
          ? [
              {
                op: 'putCountersDivided',
                targetSlot,
                counter: '+1/+1',
                total: { kind: 'lifeGainedThisTurn' },
                upTo: true,
              },
            ]
          : null;
      },
    ],
    [
      'exile up to two target cards from a single graveyard',
      (r) => {
        const targetSlot =
          r.targets.push({
            kind: 'cardInGraveyard',
            graveyardOwnerScope: 'any',
            count: { min: 0, max: 2 },
            sameOwner: true,
          }) - 1;
        return [{ op: 'exileChosenCards', targetSlot }];
      },
    ],
    [
      'prevent all combat damage that would be dealt to you this combat',
      () => [{ op: 'preventCombatDamageToYouThisCombat' }],
    ],
    [
      'put a +1/+1 counter on ~, then you may have ~ become a copy of an artifact or creature card from among those cards until end of turn',
      (r) =>
        when(r, 'leavesGraveyard')
          ? [
              {
                op: 'putCounters',
                target: 'source',
                counter: '+1/+1',
                count: constant(1),
              },
              { op: 'becomeCopyOfEventCard', filter: anyOf(ofType('Artifact'), CREATURE) },
            ]
          : null,
    ],
    [
      "you may sacrifice an artifact. if you do, flip a coin. when you win the flip, copy that spell, choosing new targets for the copy. when you lose the flip, ~ deals damage equal to that spell's mana value to any target",
      (r) =>
        when(r, 'castsSpell')
          ? [
              {
                op: 'sacrificeOneThen',
                selector: ofType('Artifact'),
                optional: true,
                then: [
                  {
                    op: 'flipCoin',
                    onWin: [
                      {
                        op: 'reflexiveTrigger',
                        then: reflexive([{ op: 'copyCastSpell' }], {
                          description: 'When you win the flip, copy that spell.',
                        }),
                      },
                    ],
                    onLose: [
                      {
                        op: 'reflexiveTrigger',
                        then: reflexive(
                          [{ op: 'dealDamage', target: 0, amount: { kind: 'spellManaValue' } }],
                          {
                            targets: [{ kind: 'anyTarget' }],
                            description:
                              "When you lose the flip, this deals damage equal to that spell's mana value to any target.",
                          },
                        ),
                      },
                    ],
                  },
                ],
              },
            ]
          : null,
    ],
    [
      'copy it, choosing new targets for the copy. if it\'s a permanent spell, the copy gains haste and "at the beginning of the end step, sacrifice this permanent."',
      (r) => (when(r, 'castsSpell') ? [{ op: 'copyCastSpell', fleeting: 'endStep' }] : null),
    ],
    [
      'you may pay {1}{u/r}. if you do, copy that spell and you may choose new targets for the copy. if the copy is a permanent spell, it gains haste and "at the beginning of your end step, sacrifice this permanent."',
      (r) =>
        when(r, 'castsSpell')
          ? [
              {
                op: 'conditionalEffect',
                condition: { kind: 'mayPayMana', cost: MIZZIX_COST },
                then: [{ op: 'copyCastSpell', fleeting: 'yourEndStep' }],
                else: [],
              },
            ]
          : null,
    ],
    [
      'you may put the same number and kind of counters on ~',
      (r) =>
        when(r, 'countersPut')
          ? { effects: [{ op: 'putSameCountersOnSource' }], optional: true }
          : null,
    ],
    [
      'create a token that\'s a copy of that creature, except it\'s a food artifact with "{2}, {t}, sacrifice this token: you gain 3 life," and it loses all other card types',
      (r) =>
        when(r, 'dies')
          ? [
              {
                op: 'createTokenCopyOf',
                ref: 'triggerObject',
                count: constant(1),
                setTypes: ['Artifact'],
                addSubtypes: ['Food'],
                addAbilities: FOOD.activatedAbilities ?? [],
              },
            ]
          : null,
    ],
  ],
);

export const FINALE_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => BODIES.get(r.body.replace(/ \./g, '.'))?.(r) ?? null,
];
