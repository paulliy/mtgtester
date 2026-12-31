/**
 * A sixth set of one-off triggered abilities read whole, after `trigger-gambits.ts`: cards that may
 * be played "during any turn you attacked with a Rogue" (Robber of the Rich), costs paid any number
 * of times (Primal Adversary), what players voted for (Grudge Keeper). Every reading covers the
 * whole body, or none of it.
 */

import { parseManaCost } from '../../mana/cost';

import type { Ability, Effect, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  not,
  OTHER,
  ofSubtype,
  ofSupertype,
  ofType,
  type Selector,
  YOURS,
} from '../selector';
import { creatureToken } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const ARTIFACT = ofType('Artifact');
const PLUS = '+1/+1';
const X: Value = { kind: 'xValue' };
const DEALT: Value = { kind: 'damageDealt' };
const ATTACKING: Selector = { kind: 'combatRole', role: 'attacking' };
const UP_TO_ONE = { min: 0, max: 1 };
const BASIC_LAND = allOf(LAND, ofSupertype('Basic'));
/** Historic (CR 700.6), of the permanent cards. */
const HISTORIC = anyOf(ofSupertype('Legendary'), ARTIFACT, ofSubtype('Saga'));
const PERMANENT_CARD = not(anyOf(ofType('Instant'), ofType('Sorcery')));

const PRIMO = creatureToken({
  name: 'Primo, the Indivisible',
  subtypes: ['Fractal'],
  colors: ['G', 'U'],
  power: 0,
  toughness: 0,
  legendary: true,
});

const conditional = (condition: Condition, then: Effect[], otherwise: Effect[] = []): Effect => ({
  op: 'conditionalEffect',
  condition,
  then,
  else: otherwise,
});

const atLeast = (left: Value, right: Value): Condition => ({
  kind: 'compareValues',
  left,
  cmp: '>=',
  right,
});

const counterOnSource = (count: Value, counter = PLUS): Effect => ({
  op: 'putCounters',
  target: 'source',
  counter,
  count,
});

// ---------------------------------------------------------------------------------------------
// Heads
// ---------------------------------------------------------------------------------------------

const permanent = (selector: Selector) => ({ kind: 'permanent' as const, selector });
const SELF_HEAD = { kind: 'self' as const };

const YOUR_LANDS: Value = { kind: 'countPermanents', selector: LAND, scope: 'you' };

/** Heads with an event, or a view of one, that nothing else reads. */
const HEADS: readonly (readonly [RegExp, TriggerHead, Condition?])[] = [
  [/^whenever players finish voting, (.*)$/, { when: 'votingFinished', player: 'each' }],
  // Valiant Rescuer.
  [
    /^whenever you cycle another card for the first time each turn, (.*)$/,
    { when: 'discardsCard', player: 'you', cycled: true, filter: OTHER, firstCycleThisTurn: true },
  ],
  // Anje Falkenrath.
  [
    /^whenever you discard a card, if it has madness, (.*)$/,
    { when: 'discardsCard', player: 'you', hasMadness: true },
  ],
  // Gahiji.
  [
    /^whenever a creature attacks one of your opponents or a planeswalker an opponent controls, (.*)$/,
    { when: 'attacks', subject: permanent(allOf(CREATURE, { kind: 'attackingOpponent' })) },
  ],
  // Robber of the Rich.
  [
    /^whenever (?:~|this creature) attacks, if defending player has more cards in hand than you, (.*)$/,
    { when: 'attacks', subject: SELF_HEAD, defendingPlayerIsEventPlayer: true },
    atLeast(
      { kind: 'cardsInTargetHand', target: 'eventPlayer' },
      {
        kind: 'plus',
        of: { kind: 'countCardsInZone', zone: 'hand', selector: allOf(), owner: 'you' },
        n: 1,
      },
    ),
  ],
  // Avengers Assemble!
  [
    /^at the beginning of each end step, if you attacked with a hero this turn or a hero entered the battlefield under your control this turn, (.*)$/,
    { when: 'endStep', player: 'each' },
    {
      kind: 'anyOf',
      of: (['attacked', 'entered'] as const).map((event) => ({
        kind: 'turnHistoryCount' as const,
        event,
        selector: ofSubtype('Hero'),
        cmp: '>=' as const,
        n: 1,
      })),
    },
  ],
  // Zimone, All-Questioning.
  [
    /^at the beginning of your end step, if a land entered the battlefield under your control this turn and you control a prime number of lands, (.*)$/,
    { when: 'endStep', player: 'you' },
    {
      kind: 'allOf',
      of: [
        { kind: 'turnHistoryCount', event: 'entered', selector: LAND, cmp: '>=', n: 1 },
        { kind: 'isPrime', number: YOUR_LANDS },
      ],
    },
  ],
  // Martyr's Bond: itself a nonland permanent you control.
  [
    /^whenever (?:~|this enchantment) or another nonland permanent you control is put into a graveyard from the battlefield, (.*)$/,
    {
      when: 'leavesBattlefield',
      subject: permanent(allOf(YOURS, not(LAND))),
      leavesTo: ['graveyard'],
    },
  ],
  // Invisible Woman.
  [
    /^whenever you put one or more \+1\/\+1 counters on one or more other heroes you control, (.*)$/,
    {
      when: 'countersPut',
      subject: permanent(allOf(OTHER, YOURS, ofSubtype('Hero'))),
      counter: PLUS,
      byYou: true,
      aggregate: true,
    },
  ],
  // Vesuvan Duplimancy.
  [
    /^whenever you cast a spell that targets only a single artifact or creature you control, (.*)$/,
    {
      when: 'castsSpell',
      caster: 'you',
      targetFilter: allOf(YOURS, anyOf(ARTIFACT, CREATURE)),
      onlyTarget: true,
    },
  ],
];

export function parseTriggerMoveHead(
  line: string,
): (EventHead & { implicitCondition?: Condition }) | null {
  for (const [phrase, head, implicitCondition] of HEADS) {
    const m = line.match(phrase);
    if (m !== null)
      return {
        heads: [head],
        body: m[1] as string,
        ...(implicitCondition === undefined ? {} : { implicitCondition }),
      };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------------------------

const every = (r: Reading, test: (head: TriggerHead) => boolean): boolean => r.heads.every(test);
const watchesOne = (head: TriggerHead): boolean =>
  'subject' in head && head.subject.kind === 'permanent' && head.aggregate === undefined;
const when = (r: Reading, event: TriggerHead['when']): boolean =>
  every(r, (head) => head.when === event);

const triggered = (effects: Effect[], more: Partial<Ability> = {}): Ability => ({
  kind: 'triggered',
  targets: [],
  effects,
  ...more,
});

/** "At end of combat", about the event's object while it stays that object. */
const atEndOfCombat = (effect: Effect, description: string): Effect => ({
  op: 'registerDelayedTrigger',
  when: 'endOfCombat',
  expiry: 'onFire',
  target: 'triggerObject',
  sameObject: true,
  ability: triggered([effect], { description }),
});

type Body = readonly [string, (r: Reading) => Result];

const SEARCH_BASIC =
  'may search their library for a basic land card, put it onto the battlefield tapped, then shuffle';

/** Cards exiled, revealed or found, and permission to play them. */
const LIBRARY: readonly Body[] = [
  [
    'exile the top card of your library. during any turn you attacked with a token, you may play that card',
    () => [
      { op: 'exileTopsForAttackTurns', count: constant(1), attackedWith: { kind: 'isToken' } },
    ],
  ],
  [
    'exile a number of cards from the top of your library equal to the number of differently named tokens you control. during any turn you attacked with a commander, you may play those cards',
    () => [
      {
        op: 'exileTopsForAttackTurns',
        count: {
          kind: 'differentAmong',
          by: 'name',
          selector: { kind: 'isToken' },
          scope: 'you',
        },
        attackedWith: { kind: 'isCommander' },
      },
    ],
  ],
  [
    'exile the top card of their library. during any turn you attacked with a rogue, you may cast that card and you may spend mana as though it were mana of any color to cast that spell',
    (r) =>
      when(r, 'attacks')
        ? [
            {
              op: 'exileTopsForAttackTurns',
              count: constant(1),
              attackedWith: ofSubtype('Rogue'),
              library: 'eventPlayer',
              castOnly: true,
              spend: 'anyColor',
            },
          ]
        : null,
  ],
  [
    'exile the top x cards of your library, where x is their total power. you may play those cards this turn',
    (r) =>
      when(r, 'attackDeclared')
        ? [
            {
              op: 'exileTopNPlayableUntilEot',
              count: { kind: 'totalPowerAmong', selector: CREATURE, scope: 'you', ofEvent: true },
            },
          ]
        : null,
  ],
  [
    'exile the top four cards of your library. until end of turn, you may cast noncreature spells from among those cards without paying their mana costs',
    () => [
      {
        op: 'exileTopsForPlay',
        count: constant(4),
        playUntil: 'endOfTurn',
        free: true,
        castOnly: true,
        filter: not(CREATURE),
      },
    ],
  ],
  [
    "reveal the top card of your library. if it's an artifact, creature, or land card, you may put it onto the battlefield with a manifestation counter on it. that permanent is an enchantment in addition to its other types",
    () => [
      {
        op: 'revealTopMayPutChanged',
        filter: anyOf(ARTIFACT, CREATURE, LAND),
        counter: 'manifestation',
        changes: [{ op: { layer: 4, addTypes: ['Enchantment'] } }],
      },
    ],
  ],
  [
    'look at the top three cards of your library. you may put one of those cards back on top of your library. put the rest into your graveyard',
    () => [
      {
        op: 'lookAtTopN',
        count: 3,
        mayPut: { filter: allOf(), destination: { zone: 'libraryTop' } },
        rest: 'graveyard',
      },
    ],
  ],
  [
    'look at the top six cards of your library. you may reveal up to two creature cards with mana value x or less from among them, where x is the number of creatures that convoked ~. put the revealed cards into your hand, then shuffle',
    () => [
      {
        op: 'lookAtTopN',
        count: 6,
        mayPut: {
          filter: CREATURE,
          destination: { zone: 'hand' },
          reveal: true,
          pick: 'any',
          count: 2,
          maxManaValue: { kind: 'creaturesThatConvoked' },
        },
        rest: 'shuffle',
      },
    ],
  ],
  [
    "target opponent reveals cards from the top of their library until they reveal a historic permanent card. you put that card onto the battlefield under your control and lose life equal to that permanent's mana value. that player puts the rest of the revealed cards on the bottom of their library in a random order",
    ({ alloc }) => [
      {
        op: 'takeUntilFromLibrary',
        target: alloc('player', undefined, 'opponent'),
        filter: allOf(PERMANENT_CARD, HISTORIC),
      },
    ],
  ],
  [
    "look at the top card of your library. if it's an artifact or creature card, you may reveal it and put it into your hand. if you put a card into your hand this way, create a food token and transform ~",
    (r) => {
      const food = r.say('create a food token');
      return food === null
        ? null
        : [
            {
              op: 'mayTakeTopThen',
              filter: anyOf(ARTIFACT, CREATURE),
              then: [...food, { op: 'transformSelf' }],
            },
          ];
    },
  ],
  [
    'surveil 1. if you put a card with mana value less than or equal to the amount of life you gained this turn into your graveyard this way, put that card into your hand',
    () => [{ op: 'surveilThenTake', maxManaValue: { kind: 'lifeGainedThisTurn' } }],
  ],
  [
    "exile the top card of that player's library. then you may sacrifice another creature or artifact. if you do, you may play the exiled card this turn, and mana of any type can be spent to cast it",
    (r) =>
      when(r, 'dealsCombatDamageToPlayer')
        ? [
            {
              op: 'exileTopThenSacrificeToPlay',
              selector: allOf(OTHER, YOURS, anyOf(CREATURE, ARTIFACT)),
            },
          ]
        : null,
  ],
  [
    'each player exiles the top card of their library. until end of turn, you may play the card you own exiled this way and each other card exiled this way with lesser mana value than it without paying their mana costs',
    () => [{ op: 'eachExilesTopYouPlayLesser' }],
  ],
  [
    'you may reveal your hand and put all land cards from it onto the battlefield. if you do, discard your hand',
    () => ({
      optional: true,
      effects: [{ op: 'revealHandLandsEnter' }, { op: 'discardHand' }],
    }),
  ],
  [
    'each player who controls fewer lands than the player who controls the most lands searches their library for a number of basic land cards less than or equal to the difference, puts those cards onto the battlefield tapped, then shuffles',
    () => [{ op: 'catchUpOnBasics', filter: BASIC_LAND }],
  ],
];

/** Graveyards, casting and copies. */
const GRAVEYARD: readonly Body[] = [
  ...(['artifact', 'enchantment'] as const).map((type): Body => [
    `you may cast target ${type} card from your graveyard this turn`,
    ({ alloc }) => [
      {
        op: 'grantCastFromGraveyardThisTurn',
        target: alloc('cardInGraveyard', ofType(type === 'artifact' ? 'Artifact' : 'Enchantment')),
      },
    ],
  ]),
  [
    'each player exiles a card from their graveyard. when one or more nonland cards are exiled this way, put that many +1/+1 counters on target attacking creature',
    () => [
      {
        op: 'eachExilesFromGraveyardThen',
        counted: not(LAND),
        then: triggered([{ op: 'putCounters', target: 0, counter: PLUS, count: X }], {
          targets: [{ kind: 'creature', filter: ATTACKING }],
          description: 'Put that many +1/+1 counters on target attacking creature',
        }),
      },
    ],
  ],
  [
    'you may exile another creature card from your graveyard. when you do, put a +1/+1 counter on each creature you control other than ~ that shares a creature type with the exiled card',
    () => [{ op: 'exileKinThenCounters', counter: PLUS }],
  ],
  [
    "return target creature card with mana value less than or equal to ~'s power from your graveyard to the battlefield. if a hero enters this way, it enters with an additional +1/+1 counter on it",
    ({ alloc }) => [
      {
        op: 'graveyardToBattlefield',
        target: alloc('cardInGraveyard', allOf(CREATURE, { kind: 'manaValueAtMostSourcePower' })),
        counterIfMatching: ofSubtype('Hero'),
      },
    ],
  ],
  [
    "choose a creature card in an opponent's graveyard, then that player chooses a creature card in your graveyard. you may return those cards to the battlefield under their owners' control",
    () => [{ op: 'tradeGraveyardChoices', filter: CREATURE }],
  ],
  [
    'copy the next spell you cast this turn when you cast it. you may choose new targets for the copy',
    () => [
      {
        op: 'nextCastThisTurn',
        filter: allOf(),
        ability: triggered([{ op: 'copyCastSpell' }], { description: 'Copy that spell' }),
      },
    ],
  ],
  [
    "create a token that's a copy of that artifact or creature, except it's not legendary",
    (r) =>
      every(
        r,
        (head) =>
          head.when === 'castsSpell' &&
          head.targetFilter !== undefined &&
          head.onlyTarget === true &&
          head.caster === 'you',
      )
        ? [
            {
              op: 'createTokenCopyOf',
              ref: 'triggerObject',
              count: constant(1),
              exceptNonLegendary: true,
            },
          ]
        : null,
  ],
  [
    "for each card you've discarded this turn, create a token that's a copy of ~, except the token isn't legendary. the tokens enter tapped and attacking. exile the tokens at the beginning of the next end step",
    () => [
      {
        op: 'createTokenCopyOf',
        ref: 'source',
        count: { kind: 'cardsDiscardedThisTurn' },
        exceptNonLegendary: true,
        attacking: true,
      },
      { op: 'exileCreatedTokensAtNextEndStep' },
    ],
  ],
  [
    'you may create a 1/1 black and green insect creature token, then put a number of +1/+1 counters on it equal to the greatest mana value among those cards',
    (r) => {
      const token = r.say('create a 1/1 black and green insect creature token');
      return token === null || !when(r, 'leavesGraveyard')
        ? null
        : {
            optional: true,
            effects: [
              ...token,
              {
                op: 'putCountersOnCreatedTokens',
                counter: PLUS,
                count: X,
              },
            ],
          };
    },
  ],
];

/** Costs, coins, votes and what players do in turn. */
const TABLE: readonly Body[] = [
  [
    'you may tap two untapped creatures and/or treasures you control. if you do, draw a card. otherwise, sacrifice ~',
    () => [
      {
        op: 'mayTapThen',
        count: 2,
        selector: allOf(YOURS, anyOf(CREATURE, ofSubtype('Treasure'))),
        then: [{ op: 'draw', count: constant(1) }],
        otherwise: [{ op: 'sacrifice', target: 'source' }],
      },
    ],
  ],
  [
    'you may tap two untapped artifacts and/or creatures you control. if you do, discover 3',
    () => [
      {
        op: 'mayTapThen',
        count: 2,
        selector: allOf(YOURS, anyOf(CREATURE, ARTIFACT)),
        then: [{ op: 'discover', count: constant(3) }],
        otherwise: [],
      },
    ],
  ],
  [
    'you may collect evidence 4. if you do, create two 2/1 black and green spider creature tokens with reach and menace',
    (r) => {
      const then = r.say(
        'create two 2/1 black and green spider creature tokens with reach and menace',
      );
      return then === null ? null : [{ op: 'mayCollectEvidenceThen', amount: 4, then }];
    },
  ],
  [
    'each player flips a coin. each player whose coin comes up tails sacrifices a creature of their choice',
    () => [{ op: 'eachFlipsOrSacrifices', selector: CREATURE }],
  ],
  [
    'choose a number between 1 and 5. flip that many coins. for each flip you win, draw a card. for each flip you lose, ~ deals 2 damage to you. if you won five flips this way, you may cast spells from your hand this turn without paying their mana costs',
    () => [
      {
        op: 'flipUpTo',
        most: 5,
        damagePerLoss: 2,
        ifAllWon: [
          {
            op: 'thisTurnAbility',
            abilities: [],
            ruleStatics: [{ kind: 'castWithoutPayingManaCost', from: 'hand' }],
          },
        ],
      },
    ],
  ],
  [
    "each opponent who voted for a choice you didn't vote for loses 2 life",
    () => [{ op: 'settleVotes', verdict: 'othersLoseLife', amount: 2 }],
  ],
  [
    "each opponent who voted for a choice you voted for creates a treasure token. you scry x, where x is the number of opponents who voted for a choice you didn't vote for. draw a card",
    () => [
      { op: 'settleVotes', verdict: 'treasuresAndScry' },
      { op: 'draw', count: constant(1) },
    ],
  ],
  [
    'you and each opponent who voted for a choice you voted for may scry 2',
    () => [{ op: 'settleVotes', verdict: 'allMayScry', amount: 2 }],
  ],
  [
    'that player may put a +1/+1 counter on ~. if they do, they add {c} for each counter on it',
    (r) => (when(r, 'precombatMain') ? [{ op: 'eventPlayerMayCheer', counter: PLUS }] : null),
  ],
  [
    'that player may draw an additional card. if they do, spells they cast this turn cost {2} more to cast',
    (r) => (when(r, 'drawStep') ? [{ op: 'eventPlayerMayDrawForTax', tax: 2 }] : null),
  ],
  [
    'remove all flood counters from ~. if no counters were removed this way, put a flood counter on ~ and draw a card. otherwise, add {c}{g}{u}',
    () => [
      conditional(
        { kind: 'sourceHasCounters', counter: 'flood', cmp: '>=', n: 1 },
        [
          {
            op: 'removeCounters',
            target: 'source',
            counter: 'flood',
            count: { kind: 'countersOnSelf', counter: 'flood' },
          },
          { op: 'addMana', amount: constant(3), colors: ['C'], fixedSymbols: ['C', 'G', 'U'] },
        ],
        [counterOnSource(constant(1), 'flood'), { op: 'draw', count: constant(1) }],
      ),
    ],
  ],
  [
    'target opponent chooses a permanent they control at random and sacrifices it. if a nonland permanent is sacrificed this way, repeat this process',
    ({ alloc }) => [
      { op: 'sacrificeAtRandomUntilLand', target: alloc('player', undefined, 'opponent') },
    ],
  ],
  [
    'each opponent sacrifices a permanent of their choice that shares a card type with it',
    (r) => (when(r, 'leavesBattlefield') ? [{ op: 'opponentsSacrificeSharingType' }] : null),
  ],
  [
    `for each player, destroy up to one nonbasic land that player controls. for each land destroyed this way, its controller ${SEARCH_BASIC}`,
    () => [{ op: 'destroyOneLandEach', filter: BASIC_LAND }],
  ],
  [
    'you may remove all of them. if you do, exile each other nonland permanent with mana value less than or equal to the number of counters removed this way',
    () => ({ optional: true, effects: [{ op: 'spendCountersToExile', counter: PLUS }] }),
  ],
  [
    'you may remove any number of +1/+1 counters from among creatures you control. if you do, put twice that many +1/+1 counters on ~',
    () => [
      {
        op: 'removeFromAnyNumberThen',
        perCounter: true,
        selector: allOf(CREATURE, YOURS),
        counter: PLUS,
        then: [counterOnSource({ kind: 'times', of: X, n: 2 })],
      },
    ],
  ],
  [
    'you get that many additional upkeep steps after this phase',
    (r) =>
      when(r, 'dealsCombatDamageToPlayer')
        ? [{ op: 'extraUpkeepsAfterPhase', count: DEALT }]
        : null,
  ],
  [
    'the next spell you cast this turn costs {1} less to cast',
    () => [
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [{ kind: 'costReduction', amount: constant(1), nextMatchingSpell: true }],
      },
    ],
  ],
];

/** Creatures, counters and combat. */
const BOARD: readonly Body[] = [
  [
    'you may discard a card. if you do, choose a creature. whenever that creature deals combat damage to a player this turn, you draw two cards',
    () => [
      {
        op: 'discardOneThen',
        optional: true,
        then: [
          {
            op: 'chooseThen',
            selector: CREATURE,
            then: [
              {
                op: 'registerDelayedTrigger',
                when: 'dealsCombatDamageToPlayer',
                expiry: 'cleanup',
                target: 'triggerObject',
                sameObject: true,
                ability: triggered([{ op: 'draw', count: constant(2) }], {
                  description: 'Draw two cards',
                }),
              },
            ],
          },
        ],
      },
    ],
  ],
  [
    "target creature you control can't be blocked this turn. whenever that creature deals combat damage this turn, you may exile it. if you do, return it to the battlefield under its owner's control",
    ({ alloc }) => {
      const target = alloc('creature', undefined, 'you');
      return [
        { op: 'cantBeBlockedUntilEot', target },
        {
          op: 'registerDelayedTrigger',
          when: 'dealsCombatDamage',
          expiry: 'cleanup',
          target,
          sameObject: true,
          ability: triggered(
            [{ op: 'blinkTarget', target: 'triggerObject', returnUnder: 'owner' }],
            {
              optional: true,
              description: "Exile that creature, then return it under its owner's control",
            },
          ),
        },
      ];
    },
  ],
  [
    'put a shield counter on target attacking creature. until end of turn, it gains "whenever this creature deals combat damage to a player, remove a shield counter from it. if you do, draw a card."',
    ({ alloc }) => {
      const target = alloc('creature', ATTACKING);
      return [
        { op: 'putCounters', target, counter: 'shield', count: constant(1) },
        {
          op: 'grantAbilityUntilEot',
          target,
          ability: triggered(
            [
              conditional({ kind: 'sourceHasCounters', counter: 'shield', cmp: '>=', n: 1 }, [
                { op: 'removeCounters', target: 'source', counter: 'shield', count: constant(1) },
                { op: 'draw', count: constant(1) },
              ]),
            ],
            {
              trigger: { when: 'dealsCombatDamageToPlayer', subject: SELF_HEAD },
              description: 'Remove a shield counter from it. If you do, draw a card.',
            },
          ),
        },
      ];
    },
  ],
  [
    "goad up to one target creature you don't control and put a +1/+1 counter on ~. ~ phases out",
    ({ targets }) => {
      const slot = targets.push({ kind: 'creature', controller: 'opponent', count: UP_TO_ONE });
      return [
        { op: 'goadEachChosen', targetSlot: slot - 1 },
        counterOnSource(constant(1)),
        { op: 'phaseOutTarget', target: 'source' },
      ];
    },
  ],
  [
    'it phases out at end of combat',
    (r) =>
      every(r, watchesOne)
        ? [atEndOfCombat({ op: 'phaseOutTarget', target: 'triggerObject' }, 'It phases out')]
        : null,
  ],
  [
    "return that creature to its owner's hand at end of combat",
    (r) =>
      when(r, 'blocks')
        ? [
            atEndOfCombat(
              { op: 'returnToHand', target: 'triggerObject' },
              "Return that creature to its owner's hand",
            ),
          ]
        : null,
  ],
  [
    'target creature an opponent controls gets -x/-0 until your next turn, where x is the number of different mana values among cards in your graveyard',
    ({ alloc }) => [
      {
        op: 'changeCharacteristics',
        target: alloc('creature', undefined, 'opponent'),
        duration: 'untilYourNextTurn',
        changes: [
          {
            op: {
              layer: 7,
              sublayer: 'd',
              power: { kind: 'negate', of: { kind: 'manaValuesInYourGraveyard' } },
              toughness: 0,
            },
          },
        ],
      },
    ],
  ],
  [
    'it connives x, where x is the amount of damage it dealt to that player',
    (r) =>
      when(r, 'dealsCombatDamageToPlayer') && every(r, watchesOne)
        ? [{ op: 'connive', target: 'triggerObject', count: DEALT }]
        : null,
  ],
  [
    "scry 1. if that spell's mana value is 5 or greater, create a 4/4 blue and red elemental creature token. if that spell's mana value is 10 or greater, ~ deals 10 damage to an opponent chosen at random",
    (r) => {
      const token = r.say('create a 4/4 blue and red elemental creature token');
      const worth: Value = { kind: 'spellManaValue' };
      return token === null || !when(r, 'castsSpell')
        ? null
        : [
            { op: 'scry', count: 1 },
            conditional(atLeast(worth, constant(5)), token),
            conditional(atLeast(worth, constant(10)), [
              { op: 'damageRandomOpponent', amount: constant(10) },
            ]),
          ];
    },
  ],
  [
    'create primo, the indivisible, a legendary 0/0 green and blue fractal creature token, then put that many +1/+1 counters on it',
    () => [
      { op: 'createToken', spec: PRIMO, count: constant(1) },
      { op: 'putCountersOnCreatedTokens', counter: PLUS, count: YOUR_LANDS },
    ],
  ],
  [
    '~ deals 1 damage to each opponent. if that land is a mountain, add {r}',
    (r) =>
      when(r, 'enters') && every(r, watchesOne)
        ? [
            { op: 'eachOpponentDamage', amount: constant(1) },
            conditional({ kind: 'triggerObjectMatches', selector: ofSubtype('Mountain') }, [
              { op: 'addMana', amount: constant(1), colors: ['R'] },
            ]),
          ]
        : null,
  ],
  [
    '~ explores. then you may have it become a copy of another creature you control until end of turn',
    () => [
      { op: 'explore', target: 'source' },
      { op: 'mayCopyAnother', selector: allOf(CREATURE, YOURS, OTHER) },
    ],
  ],
  [
    "attach up to one target equipment to her. then up to one other target attacking creature gets +x/+0 until end of turn, where x is ~'s power",
    ({ targets }) => {
      const gear = targets.push({
        kind: 'permanent',
        count: UP_TO_ONE,
        filter: ofSubtype('Equipment'),
      });
      const friend = targets.push({
        kind: 'creature',
        count: UP_TO_ONE,
        filter: allOf(ATTACKING, OTHER),
      });
      return [
        {
          op: 'forEachChosen',
          targetSlot: gear - 1,
          then: [{ op: 'attachTarget', first: 'triggerObject', second: 'source' }],
        },
        {
          op: 'pumpEachChosenUntilEot',
          targetSlot: friend - 1,
          power: { kind: 'powerOfSource' },
          toughness: 0,
        },
      ];
    },
  ],
  [
    'attach up to one target equipment you control to that creature',
    ({ targets, heads }) => {
      if (!heads.every((head) => head.when === 'enters')) return null;
      const gear = targets.push({
        kind: 'permanent',
        controller: 'you',
        count: UP_TO_ONE,
        filter: ofSubtype('Equipment'),
      });
      return [{ op: 'attachChosenToEventObject', targetSlot: gear - 1 }];
    },
  ],
  [
    "target attacking creature can't be blocked this turn. it connives. then choose another attacking creature with lesser power. that creature gains double strike until end of turn",
    ({ alloc }) => {
      const target = alloc('creature', ATTACKING);
      return [
        { op: 'cantBeBlockedUntilEot', target },
        { op: 'connive', target },
        { op: 'weakerAttackerGains', target, keyword: 'double strike' },
      ];
    },
  ],
  [
    'choose up to that many target creatures you control. put a +1/+1 counter on each of them',
    (r) => {
      if (!when(r, 'gainsLife')) return null;
      const slot = r.targets.push({
        kind: 'creature',
        controller: 'you',
        count: { min: 0, max: Infinity },
        xTargets: 'upTo',
      });
      return {
        targetsX: DEALT,
        effects: [
          { op: 'putCountersEachChosen', targetSlot: slot - 1, counter: PLUS, count: constant(1) },
        ],
      };
    },
  ],
  [
    'put a flying counter on each creature that convoked it',
    () => [{ op: 'convokersGetCounter', counter: 'flying' }],
  ],
  [
    "you may destroy target artifact. if that artifact is put into a graveyard this way, ~ deals damage to that artifact's controller equal to the number of allies you control",
    ({ alloc }) => {
      const target = alloc('permanent', ARTIFACT);
      return {
        optional: true,
        effects: [
          {
            op: 'destroyThenBurnController',
            target,
            amount: { kind: 'countPermanents', selector: ofSubtype('Ally'), scope: 'you' },
          },
        ],
      };
    },
  ],
];

const TABLES: ReadonlyMap<string, (r: Reading) => Result> = new Map([
  ...LIBRARY,
  ...GRAVEYARD,
  ...TABLE,
  ...BOARD,
]);

/** "You may pay {1}{W} any number of times. When you pay this cost one or more times, …". */
function adversaryBody(r: Reading): Result {
  const paid = r.body.match(
    /^you may pay ((?:\{[^}]+\})+) any number of times\. when you pay this cost one or more times, put that many (valor|\+1\/\+1) counters on ~(?:, then (.+))?$/,
  );
  if (paid === null) return null;
  const { cost } = parseManaCost((paid[1] as string).toUpperCase() as never);
  if (cost === null) return null;
  const effects: Effect[] = [counterOnSource(X, paid[2] as string)];
  const targets: Ability['targets'] = [];
  const more = paid[3];
  if (more === 'create twice that many 2/2 black zombie creature tokens with decayed') {
    const [token, ...rest] = r.say('create a 2/2 black zombie creature token with decayed') ?? [];
    if (token?.op !== 'createToken' || rest.length > 0) return null;
    effects.push({ ...token, count: { kind: 'times', of: X, n: 2 } });
  } else if (
    more ===
    'up to that many target lands you control become 3/3 wolf creatures with haste that are still lands'
  ) {
    targets.push({
      kind: 'permanent',
      controller: 'you',
      filter: LAND,
      count: { min: 0, max: Infinity },
      xTargets: 'upTo',
    });
    effects.push({
      op: 'changeCharacteristics',
      targetSlot: 0,
      duration: 'permanent',
      changes: [
        { op: { layer: 4, addTypes: ['Creature'], addSubtypes: ['Wolf'] } },
        { op: { layer: 6, addKeyword: 'haste' } },
        { op: { layer: 7, sublayer: 'b', power: constant(3), toughness: constant(3) } },
      ],
    });
  } else if (more !== undefined) return null;
  return [
    {
      op: 'mayPayManaThenReflexive',
      cost,
      anyNumber: true,
      then: triggered(effects, {
        targets,
        ...(targets.length > 0 ? { targetsX: X } : {}),
        description: `Put that many ${paid[2] as string} counters on it${more === undefined ? '' : `, then ${more}`}`,
      }),
    },
  ];
}

export const MOVE_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => TABLES.get(r.body)?.(r) ?? null,
  adversaryBody,
];
