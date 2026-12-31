/**
 * A tenth set of one-off creature triggers read whole, after `creature-acts.ts`: attacking an
 * opponent picked at random (Territorial Hellkite), a spell with storm (Crackling Spellslinger),
 * guessing games (The Seventh Doctor), cards hidden in exile (Scarlet Witch, Intet, Ethereal
 * Valkyrie). Every reading covers the whole body, or none of it.
 */

import { emptyCost } from '../../mana/cost';
import type { Ability, CharacteristicChange, Effect, TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, not, OTHER, ofSubtype, ofType, YOURS } from '../selector';
import { creatureToken } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const INSTANT_OR_SORCERY = anyOf(ofType('Instant'), ofType('Sorcery'));
const PLUS = '+1/+1';
const ANY_NUMBER = { min: 0, max: Infinity };
const UP_TO_ONE = { min: 0, max: 1 };

const ALLY = creatureToken({
  name: 'Ally',
  subtypes: ['Ally'],
  colors: ['W'],
  power: 1,
  toughness: 1,
});

/** Liege of the Tangle's lands: still lands. */
const AWAKENED: CharacteristicChange[] = [
  { op: { layer: 4, addTypes: ['Creature'], addSubtypes: ['Elemental'] } },
  { op: { layer: 5, setColors: ['G'] } },
  { op: { layer: 7, sublayer: 'b', power: constant(8), toughness: constant(8) } },
];

/** Heads with an event, or a view of one, that nothing else reads; what follows them, if fixed. */
const HEADS: readonly (readonly [RegExp, TriggerHead, Condition | undefined, string?])[] = [
  // Sage of the Skies: that other spell was cast before this one, or in response to it.
  [
    /^when you cast this spell, if you've cast another spell this turn, copy this spell\.?$/,
    { when: 'castsSpell', caster: 'you', filter: { kind: 'self' } },
    { kind: 'castSpellThisTurn', category: 'any', cmp: '>=', n: 2 },
    'copy it',
  ],
  // Alania: whether it is the first of a kind is settled as it is cast.
  [
    /^whenever you cast a spell, if it's the first instant spell, the first sorcery spell, or the first otter spell other than ~ you've cast this turn, (.*)$/,
    {
      when: 'castsSpell',
      caster: 'you',
      firstOfKinds: [ofType('Instant'), ofType('Sorcery'), allOf(ofSubtype('Otter'), OTHER)],
    },
    undefined,
  ],
];

export function parseCreatureFeatHead(
  line: string,
): (EventHead & { implicitCondition?: Condition }) | null {
  for (const [phrase, head, implicitCondition, body] of HEADS) {
    const m = line.match(phrase);
    if (m !== null)
      return {
        heads: [head],
        body: body ?? (m[1] as string),
        ...(implicitCondition === undefined ? {} : { implicitCondition }),
      };
  }
  return null;
}

const when = (r: Reading, event: TriggerHead['when']): boolean =>
  r.heads.every((head) => head.when === event);

const triggered = (effects: Effect[], more: Partial<Ability> = {}): Ability => ({
  kind: 'triggered',
  targets: [],
  effects,
  ...more,
});

/** One more slot, holding a number of targets; its index. */
const several = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;

/** {2}{U} (Intet). */
const DREAM_COST = { ...emptyCost(), generic: 2, colored: { ...emptyCost().colored, U: 1 } };

const countOf = (selector: Extract<Value, { kind: 'countPermanents' }>['selector']): Value => ({
  kind: 'countPermanents',
  selector,
  scope: 'you',
});

type Body = readonly [string, (r: Reading) => Result];

const BODIES: ReadonlyMap<string, (r: Reading) => Result> = new Map<string, (r: Reading) => Result>(
  [
    [
      "choose an opponent. at the beginning of that player's next end step, you draw a card if they didn't attack you that turn. otherwise, create three 1/1 white human soldier creature tokens",
      (r) => {
        const attacked = r.say('create three 1/1 white human soldier creature tokens');
        return attacked === null
          ? null
          : [
              {
                op: 'watchOpponentsNextTurn',
                ifAttacked: attacked,
                ifSpared: [{ op: 'draw', count: constant(1) }],
              },
            ];
      },
    ],
    [
      "choose an opponent at random that ~ didn't attack during your last combat. ~ attacks that player this combat if able. if you can't choose an opponent this way, tap ~",
      (r) =>
        when(r, 'beginningOfCombat') ? [{ op: 'attackRandomOpponent', notTwice: true }] : null,
    ],
    [
      'mill a card and choose an opponent at random. ~ attacks that player this combat if able. until end of turn, ~ gains indestructible and gets +1/+1 for each card type among cards in your graveyard',
      (r) => {
        const pump = r.say(
          '~ gets +x/+x until end of turn, where x is the number of card types among cards in your graveyard',
        );
        return pump === null || !when(r, 'beginningOfCombat')
          ? null
          : [
              { op: 'mill', count: constant(1) },
              { op: 'attackRandomOpponent' },
              { op: 'grantKeywordUntilEot', target: 'source', keyword: 'indestructible' },
              ...pump,
            ];
      },
    ],
    [
      'manifest dread if this is the first time this ability has resolved this turn. otherwise, you may turn a permanent you control face up',
      () => [
        {
          op: 'byResolutionCountThisTurn',
          key: 'mystery',
          cases: [{ n: 1, effects: [{ op: 'manifestDread', player: 'you' }] }],
          otherwise: [{ op: 'mayTurnOneFaceUp' }],
        },
      ],
    ],
    [
      'each player sacrifices x creatures. ~ enters with two +1/+1 counters on it for each creature sacrificed this way',
      (r) =>
        r.heads.every((head) => head.when === 'castsSpell' && head.filter?.kind === 'self')
          ? [
              {
                op: 'sacrificesFeedCastSpell',
                count: { kind: 'xValue' },
                counter: PLUS,
                perSacrifice: 2,
              },
            ]
          : null,
    ],
    [
      "choose a card in your hand. that player guesses whether that card's mana value is greater than the number of artifacts you control. if they guessed wrong, you may cast it without paying its mana cost. if you don't cast a spell this way, investigate",
      (r) => {
        const ifNotCast = r.say('investigate');
        return ifNotCast === null
          ? null
          : [
              {
                op: 'guessHandManaValueThenCast',
                over: countOf(allOf(YOURS, ofType('Artifact'))),
                ifNotCast,
              },
            ];
      },
    ],
    [
      'look at the top two cards of your library, then exile them face down. then you may cast a hero or noncreature spell from among cards exiled with ~ without paying its mana cost',
      () => [
        {
          op: 'exileTopsHiddenThenCastOne',
          count: 2,
          filter: anyOf(ofSubtype('Hero'), not(CREATURE)),
        },
      ],
    ],
    [
      'you may pay {2}{u}. if you do, exile the top card of your library face down. you may look at that card for as long as it remains exiled. you may play that card without paying its mana cost for as long as ~ remains on the battlefield',
      () => [
        {
          op: 'conditionalEffect',
          condition: { kind: 'mayPayMana', cost: DREAM_COST },
          then: [{ op: 'exileTopHiddenFreeWhileHere' }],
          else: [],
        },
      ],
    ],
    [
      'you may have target opponent gain control of target permanent you control. when you do, create a 1/1 white ally creature token. put a +1/+1 counter on that token for each permanent you own that your opponents control',
      (r) => {
        const to = r.alloc('player', undefined, 'opponent');
        return {
          optional: true,
          effects: [
            {
              op: 'giveAwayThenReflexive',
              newController: to,
              target: r.alloc('permanent', undefined, 'you'),
              then: triggered(
                [
                  { op: 'createToken', spec: ALLY, count: constant(1) },
                  {
                    op: 'putCountersOnCreatedTokens',
                    counter: PLUS,
                    count: {
                      kind: 'countPermanents',
                      selector: { kind: 'owner', who: 'you' },
                      scope: 'opponents',
                    },
                  },
                ],
                {
                  description:
                    'Create a 1/1 white Ally creature token. Put a +1/+1 counter on it for each permanent you own that your opponents control',
                },
              ),
            },
          ],
        };
      },
    ],
    [
      'for each graveyard with an instant or sorcery card in it, exile target instant or sorcery card from that graveyard. if two or more cards are exiled this way, choose one of them at random and copy it. you may cast the copy without paying its mana cost',
      (r) => [
        {
          op: 'exileChosenThenCastRandomCopy',
          targetSlot: several(r, {
            kind: 'cardInGraveyard',
            graveyardOwnerScope: 'any',
            filter: INSTANT_OR_SORCERY,
            count: ANY_NUMBER,
            differentOwners: true,
          }),
          atLeast: 2,
        },
      ],
    ],
    [
      'draw a card, then exile a card from your hand face down. it becomes foretold. its foretell cost is its mana cost reduced by {2}',
      () => [
        { op: 'draw', count: constant(1) },
        { op: 'exileFromHandForetold', reduction: 2 },
      ],
    ],
    [
      'the next instant or sorcery spell you cast this turn has storm',
      () => [
        {
          op: 'nextCastThisTurn',
          filter: INSTANT_OR_SORCERY,
          ability: triggered([{ op: 'copyCastSpell', perEarlierSpell: true }], {
            description:
              'Storm (Copy it for each spell cast before it this turn. You may choose new targets for the copies.)',
          }),
        },
      ],
    ],
    [
      "you may choose any number of target lands you control and put an awakening counter on each of them. each of those lands is an 8/8 green elemental creature for as long as it has an awakening counter on it that's still a land",
      (r) => [
        {
          op: 'changeChosenWhileCounter',
          targetSlot: several(r, { kind: 'land', controller: 'you', count: ANY_NUMBER }),
          counter: 'awakening',
          changes: AWAKENED,
        },
      ],
    ],
    [
      'exile the top x cards of your library, where x is the number of creatures you control with power 4 or greater. you may play those cards until your next end step. at the beginning of your next end step, ~ deals 2 damage to each opponent for each of those cards that are still exiled',
      () => [
        {
          op: 'exileTopsPlayOrBurn',
          count: countOf(allOf(YOURS, CREATURE, { kind: 'powerAtLeast', n: 4 })),
          damageEach: 2,
        },
      ],
    ],
    [
      'target instant or sorcery card in your graveyard gains harmonize until end of turn. its harmonize cost is equal to its mana cost',
      (r) => [
        { op: 'grantHarmonizeUntilEot', target: r.alloc('cardInGraveyard', INSTANT_OR_SORCERY) },
      ],
    ],
    [
      "you may exile it and put three time counters on it. if you do, exile up to one target creature and put three time counters on it. each card exiled this way that doesn't have suspend gains suspend",
      (r) =>
        when(r, 'dies')
          ? {
              optional: true,
              effects: [
                {
                  op: 'suspendSourceThenChosen',
                  targetSlot: several(r, { kind: 'creature', count: UP_TO_ONE }),
                  timeCounters: 3,
                },
              ],
            }
          : null,
    ],
    [
      'choose target creature you control. if damage would be dealt to that creature this turn, prevent that damage and put that many +1/+1 counters on it',
      (r) => [
        {
          op: 'shieldIntoCounters',
          target: r.alloc('creature', undefined, 'you'),
          counter: PLUS,
        },
      ],
    ],
    [
      'you may have target opponent draw a card. if you do, copy that spell, choosing new targets for the copy',
      (r) =>
        when(r, 'castsSpell')
          ? {
              optional: true,
              effects: [
                {
                  op: 'drawTarget',
                  target: r.alloc('player', undefined, 'opponent'),
                  count: constant(1),
                },
                { op: 'copyCastSpell' },
              ],
            }
          : null,
    ],
    [
      'create x 1/1 black rat creature tokens with "~ can\'t block," where x is the amount of damage dealt to it this turn',
      (r) => {
        const rats = r.say(
          'create x 1/1 black rat creature tokens with "~ can\'t block," where x is the number of creatures you control',
        );
        const [create] = rats ?? [];
        return rats?.length !== 1 || create?.op !== 'createToken' || !when(r, 'dies')
          ? null
          : [{ ...create, count: { kind: 'damageTakenBySource' } }];
      },
    ],
    [
      "destroy target nonland permanent of that player's choice that one of your opponents controls",
      (r) =>
        when(r, 'dealsCombatDamageToPlayer')
          ? [
              {
                op: 'destroyEachChosen',
                targetSlot: several(r, {
                  kind: 'permanent',
                  controller: 'opponent',
                  filter: not(ofType('Land')),
                  count: { min: 1, max: 1 },
                  chosenByEventPlayer: true,
                }),
              },
            ]
          : null,
    ],
    [
      "shuffle it into your library from your graveyard. if you've cycled a card named ~ four or more times this game, instead put it onto the battlefield from your graveyard",
      (r) =>
        r.heads.every((head) => head.when === 'discardsCard' && head.cycled === true)
          ? [{ op: 'shuffleCycledOrEnter', cycledTimes: 4 }]
          : null,
    ],
  ] satisfies readonly Body[],
);

export const CREATURE_FEAT_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => BODIES.get(r.body.replace(/ \./g, '.'))?.(r) ?? null,
];
