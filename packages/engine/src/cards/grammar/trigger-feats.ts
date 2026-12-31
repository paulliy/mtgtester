/**
 * A third set of one-off triggered abilities read whole, after `trigger-forms.ts` and
 * `trigger-rites.ts`: heads such as "whenever a player attacks", and bodies such as "flip a coin
 * until you lose a flip. For each flip you won, …" (Mirror March). Every reading covers the whole
 * body, or none of it.
 */

import { parseManaCost, type ParsedManaCost } from '../../mana/cost';

import type { CharacteristicChange, Effect, TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  not,
  ofSubtype,
  ofSupertype,
  ofType,
  type Selector,
  YOURS,
} from '../selector';
import { TREASURE } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const X: Value = { kind: 'xValue' };
const NONTOKEN = not({ kind: 'isToken' });
const UP_TO_ONE = { min: 0, max: 1 };
const ANY_NUMBER = { min: 0, max: Number.POSITIVE_INFINITY };
const PLUS = '+1/+1';

type Head = EventHead & { implicitCondition?: Condition };

const mana = (text: string): ParsedManaCost => {
  const { cost } = parseManaCost(text as never);
  if (cost === null) throw new Error(`unreadable cost ${text}`);
  return cost;
};

const conditional = (condition: Condition, then: Effect[], otherwise: Effect[] = []): Effect => ({
  op: 'conditionalEffect',
  condition,
  then,
  else: otherwise,
});

const mayPay = (cost: string, then: Effect[]): Effect =>
  conditional({ kind: 'mayPayMana', cost: mana(cost) }, then);

const compare = (left: Value, cmp: '>=' | '<=', right: Value): Condition => ({
  kind: 'compareValues',
  left,
  cmp,
  right,
});

const permanent = (selector: Selector) => ({ kind: 'permanent' as const, selector });

/** Carpet of Flowers: yes to it is adding the mana, so after one yes it is done for the turn. */
const ONCE_ADDED =
  /^at the beginning of each of your main phases, if you haven't added mana with this ability this turn, (you may .*)$/;

/** Heads with an event, or a view of one, that nothing else reads. */
export const FEAT_HEADS: readonly [
  RegExp,
  TriggerHead | readonly TriggerHead[],
  (Condition | undefined)?,
  Condition?,
][] = [
  // Owlbear Cub: not one of their planeswalkers.
  [
    /^whenever (?:~|this creature) attacks a player who controls eight or more lands, (.*)$/,
    {
      when: 'attacks',
      subject: { kind: 'self' },
      attacksPlayer: true,
      defendingPlayerIsEventPlayer: true,
    },
    undefined,
    compare(
      { kind: 'countPermanentsControlledByTarget', target: 'eventPlayer', selector: LAND },
      '>=',
      constant(8),
    ),
  ],
  // Avatar Roku.
  [/^whenever a player attacks, (.*)$/, { when: 'attackDeclared', attacker: 'any' }],
  // Calix: an enchanted creature, or Calix whether enchanted or not.
  [
    /^whenever ~ or an enchanted creature you control deals combat damage to a player, (.*)$/,
    {
      when: 'dealsCombatDamageToPlayer',
      subject: permanent(anyOf({ kind: 'self' }, allOf(CREATURE, YOURS, { kind: 'isEnchanted' }))),
    },
  ],
  // The Lost and the Damned: a land that came from anywhere else, a token land included.
  [
    /^whenever a land you control enters from anywhere other than your hand or you cast a spell from anywhere other than your hand, (.*)$/,
    [
      { when: 'enters', subject: permanent(allOf(LAND, YOURS)), entersNotFromYourHand: true },
      { when: 'castsSpell', caster: 'you', castFrom: 'notHand' },
    ],
  ],
  // Carpet of Flowers.
  [ONCE_ADDED, { when: 'mainPhase', player: 'you' }],
  // Maddening Hex.
  [
    /^whenever enchanted player casts a noncreature spell, (.*)$/,
    { when: 'castsSpell', caster: 'enchanted', filter: not(CREATURE) },
  ],
];

export function parseTriggerFeatHead(line: string): Head | null {
  for (const [phrase, heads, implicitCondition, eventCondition] of FEAT_HEADS) {
    const m = line.match(phrase);
    if (m !== null)
      return {
        heads: (Array.isArray(heads) ? heads : [heads]) as TriggerHead[],
        body:
          phrase === ONCE_ADDED
            ? `${m[1] as string} do this only once each turn`
            : (m[1] as string),
        ...(implicitCondition === undefined ? {} : { implicitCondition }),
        ...(eventCondition === undefined ? {} : { eventCondition }),
      };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------------------------

const every = (r: Reading, test: (head: TriggerHead) => boolean): boolean => r.heads.every(test);
const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const watchesOne = (head: TriggerHead): boolean =>
  'subject' in head && head.subject.kind === 'permanent' && head.aggregate === undefined;
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;

/** What "It's a Treasure artifact with "{T}, Sacrifice …," and it loses all other card types" is. */
const TREASURE_ONLY: CharacteristicChange[] = [
  { op: { layer: 4, setTypes: ['Artifact'], setSubtypes: ['Treasure'] } },
  ...(TREASURE.manaAbilities ?? []).map((ability): CharacteristicChange => ({
    op: { layer: 6, addManaAbility: ability },
  })),
];

/** Attacking, and dealing combat damage. */
function combatBodies(r: Reading): Result {
  const { body } = r;
  if (
    body === "it deals that much damage to each other opponent if ~'s power is 7 or greater" &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer' && isSelf(head))
  )
    return [
      conditional(compare({ kind: 'powerOfSource' }, '>=', constant(7)), [
        { op: 'damageEachOtherOpponent', amount: { kind: 'damageDealt' } },
      ]),
    ];
  if (
    body ===
    'tap target creature that player controls. if that creature has greater power than ~, put a number of +1/+1 counters on ~ equal to the difference'
  ) {
    const tapped = r.say('tap target creature that player controls');
    const more: Value = {
      kind: 'sum',
      of: { kind: 'powerOfTarget', target: 0 },
      addend: { kind: 'negate', of: { kind: 'powerOfSource' } },
    };
    return tapped === null
      ? null
      : [
          ...tapped,
          conditional(compare(more, '>=', constant(1)), [
            { op: 'putCounters', target: 'source', counter: PLUS, count: more },
          ]),
        ];
  }
  if (
    body ===
    "for each creature you control with power greater than that creature's base power, put a number of +1/+1 counters on that creature equal to the difference"
  )
    return [
      {
        op: 'putCountersEach',
        selector: allOf(CREATURE, YOURS, { kind: 'powerGreaterThanBase' }),
        counter: PLUS,
        count: constant(1),
        timesOwn: 'powerOverBase',
      },
    ];
  if (
    body ===
      'you may sacrifice one of them. if you do, reveal cards from the top of your library until you reveal a creature card that shares a creature type with the sacrificed creature. hit battlefield. rest bottom random' &&
    every(r, (head) => 'aggregate' in head && head.aggregate !== undefined)
  )
    return [
      {
        op: 'sacrificeOneThen',
        selector: allOf(CREATURE, YOURS),
        ofEvent: true,
        revealsKin: true,
        optional: true,
        then: [
          {
            op: 'revealUntil',
            who: 'you',
            filter: CREATURE,
            count: constant(1),
            hit: 'battlefield',
            rest: 'bottomRandom',
          },
        ],
      },
    ];
  if (
    body === "you may create a token that's a copy of a nonlegendary enchantment you control" &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer')
  )
    return {
      optional: true,
      effects: [
        {
          op: 'chooseThen',
          selector: allOf(ofType('Enchantment'), YOURS, not(ofSupertype('Legendary'))),
          then: [{ op: 'createTokenCopyOf', ref: 'triggerObject', count: constant(1) }],
        },
      ],
    };
  const clavileno = body.match(
    /^target attacking vampire that isn't a demon becomes a demon in addition to its other types\. it gains "(.+)"$/,
  );
  if (clavileno !== null) {
    const gained = r.triggered(clavileno[1] as string);
    return gained === null
      ? null
      : [
          {
            op: 'changeCharacteristics',
            target: slot(r, {
              kind: 'creature',
              filter: allOf(ofSubtype('Vampire'), not(ofSubtype('Demon')), {
                kind: 'combatRole',
                role: 'attacking',
              }),
            }),
            changes: [
              { op: { layer: 4, addSubtypes: ['Demon'] } },
              { op: { layer: 6, addTrigger: gained } },
            ],
            duration: 'permanent',
          },
        ];
  }
  if (
    body ===
    'you may remove a lore counter from each of any number of sagas you control. put a +1/+1 counter on ~ for each lore counter removed this way'
  )
    return [
      {
        op: 'removeFromAnyNumberThen',
        selector: allOf(ofSubtype('Saga'), YOURS),
        counter: 'lore',
        then: [{ op: 'putCounters', target: 'source', counter: PLUS, count: X }],
      },
    ];
  if (
    body ===
      'sacrifice it and attach ~ to a creature you control. if you do, untap all creatures you control and after this phase, there is an additional combat phase' ||
    body ===
      'sacrifice it and attach this aura to a creature you control. if you do, untap all creatures you control and after this phase, there is an additional combat phase'
  )
    return [
      {
        op: 'sacrificeHostThenReattach',
        then: [{ op: 'untapEach', selector: allOf(CREATURE, YOURS) }, { op: 'extraCombatPhase' }],
      },
    ];
  if (
    body ===
      'exile up to that many target cards from their graveyard. put a +1/+1 counter on ~ for each creature card exiled this way. you gain 1 life for each noncreature card exiled this way' &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer')
  )
    return {
      targetsX: { kind: 'damageDealt' },
      effects: [
        {
          op: 'exileChosenCardsTally',
          targetSlot: slot(r, {
            kind: 'cardInGraveyard',
            graveyardOwnerScope: 'eventPlayer',
            count: ANY_NUMBER,
            xTargets: 'upTo',
          }),
          filter: CREATURE,
          then: [{ op: 'putCounters', target: 'source', counter: PLUS, count: X }],
          otherwise: [{ op: 'gainLife', amount: X }],
        },
      ],
    };
  if (
    body ===
    'look at the top eight cards of your library. you may put a creature card from among them onto the battlefield tapped and attacking that player. put the rest on the bottom of your library in a random order'
  )
    return [
      {
        op: 'lookAtTopN',
        count: 8,
        mayPut: {
          filter: CREATURE,
          destination: { zone: 'battlefield', tapped: true },
          attacking: 'eventPlayer',
        },
        rest: 'bottomRandom',
      },
    ];
  const auron = body.match(
    /^put a \+1\/\+1 counter on (?:it|~)\. when you do, (exile target creature that player controls with power less than ~'s power until ~ leaves the battlefield)$/,
  );
  if (auron !== null && every(r, isSelf)) {
    const then = r.reflexive(auron[1] as string, false);
    return then === null
      ? null
      : [{ op: 'putCountersOnSourceThenReflexive', counter: PLUS, count: 1, then }];
  }
  if (
    body ===
      'roll a d12. if the result is greater than the damage dealt or the result is 12, double the number of +1/+1 counters on that creature' &&
    every(r, watchesOne)
  )
    return [
      { op: 'rollDie', sides: 12 },
      conditional(
        {
          kind: 'anyOf',
          of: [
            compare({ kind: 'dieRolled' }, '>=', {
              kind: 'plus',
              of: { kind: 'damageDealt' },
              n: 1,
            }),
            compare({ kind: 'dieRolled' }, '>=', constant(12)),
          ],
        },
        [{ op: 'doubleCountersTarget', target: 'triggerObject', counter: PLUS }],
      ),
    ];
  if (
    body ===
      'look at that many cards from the top of your library. you may exile a nonland card from among them. put the rest on the bottom of your library in a random order. you may cast the exiled card without paying its mana cost' &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer')
  )
    return [{ op: 'exileOneOfTopThenMayCast', count: { kind: 'damageDealt' }, filter: not(LAND) }];
  if (
    /^look at (?:defending|that) player's hand\. you may put a creature card from it onto the battlefield under your control tapped and attacking that player or a planeswalker they control\. return that creature to its owner's hand at the beginning of the next end step$/.test(
      body,
    ) &&
    every(r, (head) => head.when === 'attacks')
  )
    return [{ op: 'borrowAttackerFromHand' }];
  if (
    body === "add six {r}. until end of combat, you don't lose this mana as steps end" &&
    every(r, (head) => head.when === 'attackDeclared')
  )
    return [
      {
        op: 'addMana',
        amount: constant(6),
        colors: [],
        fixedSymbols: Array.from({ length: 6 }, () => 'R' as const),
        persistent: 'combat',
      },
    ];
  return null;
}

/** Entering, dying and leaving. */
function changeBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    "exile target creature an opponent controls with greater power. legendary creatures you control gain protection from each of that creature's colors until end of turn"
  ) {
    const exiled = slot(r, {
      kind: 'creature',
      controller: 'opponent',
      filter: not({ kind: 'powerAtMostSource' }),
    });
    return [
      // The colors are the creature's own, read before it leaves (CR 608.2h).
      {
        op: 'grantProtectionEachUntilEot',
        selector: allOf(CREATURE, YOURS, ofSupertype('Legendary')),
        colors: [],
        colorsOf: exiled,
      },
      { op: 'exile', target: exiled },
    ];
  }
  if (
    body ===
      'you may reveal cards from the top of your library until you reveal a creature card that shares a creature type with it. hit hand. rest bottom random' &&
    every(r, (head) => head.when === 'dies' && watchesOne(head))
  )
    return {
      optional: true,
      effects: [
        {
          op: 'revealUntil',
          who: 'you',
          filter: CREATURE,
          count: constant(1),
          hit: 'hand',
          rest: 'bottomRandom',
          sharesTypeWithEventObject: true,
        },
      ],
    };
  const car = body.match(
    /^roll x six-sided dice\. for each odd result, (create an? .+ token)\. for each even result, put a \+1\/\+1 counter on ~$/,
  );
  if (car !== null && every(r, (head) => head.when === 'enters' && isSelf(head))) {
    const odd = r.say(car[1] as string);
    return odd === null
      ? null
      : [
          {
            op: 'rollEachDie',
            count: X,
            sides: 6,
            then: odd.map((one) => (one.op === 'createToken' ? { ...one, count: X } : one)),
            otherwise: [{ op: 'putCounters', target: 'source', counter: PLUS, count: X }],
          },
        ];
  }
  if (
    body ===
      "flip a coin until you lose a flip. for each flip you won, create a token that's a copy of that creature. those tokens gain haste. exile them at the beginning of the next end step" &&
    every(r, (head) => head.when === 'enters' && watchesOne(head))
  )
    return [
      {
        op: 'flipUntilLoseThen',
        then: [
          { op: 'createTokenCopyOf', ref: 'triggerObject', count: X },
          { op: 'grantCreatedTokensKeywordUntilEot', keyword: 'haste', permanent: true },
          { op: 'exileCreatedTokensAtNextEndStep' },
        ],
      },
    ];
  if (
    body ===
    "each player sacrifices all other creatures they control. then each player returns all creature cards from their graveyard that weren't put there this way to the battlefield"
  )
    return [{ op: 'sacrificeOthersReturnEarlier' }];
  if (
    body ===
    "return target creature an opponent controls to its owner's hand. that creature's owner can't cast spells with the same name as that creature until your next turn"
  ) {
    const target = slot(r, { kind: 'creature', controller: 'opponent' });
    return [
      { op: 'banNameOfTargetUntilYourNextTurn', target },
      { op: 'returnToHand', target },
    ];
  }
  if (
    body ===
    'you may put an aura or equipment card from your hand or graveyard onto the battlefield attached to ~'
  )
    return [
      {
        op: 'handToBattlefield',
        filter: anyOf(ofSubtype('Aura'), ofSubtype('Equipment')),
        count: 'one',
        orGraveyard: true,
        attachedToSource: true,
      },
    ];
  if (
    body === "return the exiled cards to the battlefield under their owners' control" &&
    every(r, (head) => head.when === 'leavesBattlefield' && isSelf(head))
  )
    return [{ op: 'returnExiledWithSource' }];
  if (
    body ===
      'you may pay {1}. if you do, return that card to the battlefield tapped under your control. it\'s a treasure artifact with "{t}, sacrifice this artifact: add one mana of any color," and it loses all other card types' &&
    every(r, (head) => head.when === 'dies' && watchesOne(head))
  )
    return [
      mayPay('{1}', [
        {
          op: 'returnDiedTriggerObject',
          returnUnder: 'sourceController',
          tapped: true,
          becomes: TREASURE_ONLY,
        },
      ]),
    ];
  if (
    body ===
      "you may pay {2}. if you do, create a token that's a copy of it. if the token isn't a creature, it becomes a 2/2 robot villain creature in addition to its other types" &&
    every(r, (head) => head.when === 'enters' && watchesOne(head))
  )
    return [
      mayPay('{2}', [
        { op: 'createTokenCopyOf', ref: 'triggerObject', count: constant(1) },
        {
          op: 'changeCreatedTokens',
          filter: not(CREATURE),
          changes: [
            { op: { layer: 4, addTypes: ['Creature'], addSubtypes: ['Robot', 'Villain'] } },
            { op: { layer: 7, sublayer: 'b', power: constant(2), toughness: constant(2) } },
          ],
        },
      ]),
    ];
  if (
    body ===
    "create two tokens that are copies of target noncreature permanent, except they're 3/3 dragon creatures in addition to their other types, and they have flying"
  )
    return [
      {
        op: 'createTokenCopyOf',
        ref: slot(r, { kind: 'permanent', filter: not(CREATURE) }),
        count: constant(2),
        addTypes: ['Creature'],
        addSubtypes: ['Dragon'],
        powerOverride: 3,
        toughnessOverride: 3,
        addKeywords: ['flying'],
      },
    ];
  if (
    body ===
    "exchange control of ~ and up to one target creature an opponent controls. if you don't or can't make an exchange, sacrifice ~. this ability still resolves if its target becomes illegal"
  )
    return [
      {
        op: 'exchangeSourceOrSacrifice',
        targetSlot: slot(r, {
          kind: 'creature',
          controller: 'opponent',
          count: UP_TO_ONE,
        }),
      },
    ];
  if (
    body ===
    'target opponent exiles the top four cards of their library, then you may put any number of land cards that player owns from exile onto the battlefield under your control'
  )
    return [
      {
        op: 'exileTopThenTakeOwned',
        target: slot(r, { kind: 'player', controller: 'opponent' }),
        count: 4,
        filter: LAND,
      },
    ];
  return null;
}

/** Steps of the turn, and everything else. */
function otherBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    "look at the top seven cards of your library. then you may sacrifice a creature. if you do, you may put a creature card with mana value x or less from among those cards onto the battlefield, where x is 1 plus the sacrificed creature's mana value. put the rest on the bottom of your library in a random order"
  )
    return [{ op: 'lookThenSacrificeToPut', count: 7, filter: CREATURE }];
  if (
    body ===
    "exile any number of nontoken artifacts and/or creatures you control. return those cards to the battlefield under their owner's control at the beginning of your next upkeep"
  )
    return [
      {
        op: 'exileAnyNumberUntilUpkeep',
        selector: allOf(anyOf(ofType('Artifact'), CREATURE), NONTOKEN, YOURS),
      },
    ];
  if (
    /^roll a d6\. ~ deals damage to that player equal to the result\. then attach (?:~|this aura) to another one of your opponents chosen at random$/.test(
      body,
    )
  )
    return [
      { op: 'rollDie', sides: 6 },
      { op: 'dealDamage', target: 'eventPlayer', amount: { kind: 'dieRolled' } },
      { op: 'attachSourceToRandomOpponent' },
    ];
  if (
    body ===
    'choose a player. they put two +1/+1 counters on a creature they control. choose a second player to draw a card. then choose a third player to create two treasure tokens'
  )
    return [
      {
        op: 'giftThreePlayers',
        cases: [
          {
            n: 1,
            description: 'put two +1/+1 counters on a creature they control',
            effects: [{ op: 'putCountersOnCreatureOfChoice', counter: PLUS, count: 2 }],
          },
          {
            n: 2,
            description: 'draw a card',
            effects: [{ op: 'draw', count: constant(1) }],
          },
          {
            n: 3,
            description: 'create two Treasure tokens',
            effects: [{ op: 'createToken', spec: TREASURE, count: constant(2) }],
          },
        ],
      },
    ];
  if (
    body ===
      'you may add x mana of any one color, where x is the number of islands target opponent controls' &&
    every(r, (head) => head.when === 'mainPhase')
  )
    return {
      optional: true,
      effects: [
        {
          op: 'addMana',
          amount: {
            kind: 'countPermanentsControlledByTarget',
            target: slot(r, { kind: 'player', controller: 'opponent' }),
            selector: ofSubtype('Island'),
          },
          colors: 'any',
          oneColor: true,
        },
      ],
    };
  const victor =
    "surveil 2 if this is the first time this ability has resolved this turn. if it's the second time, each opponent discards a card. if it's the third time, put a creature card from a graveyard onto the battlefield under your control";
  if (body === victor)
    return [
      {
        op: 'byResolutionCountThisTurn',
        key: 'eerie',
        cases: [
          { n: 1, effects: [{ op: 'surveil', count: constant(2) }] },
          {
            n: 2,
            effects: [{ op: 'discardEachPlayer', scope: 'opponents', count: constant(1) }],
          },
          {
            n: 3,
            effects: [
              {
                op: 'graveyardCardsUnderYourControl',
                whose: 'any',
                chooser: 'you',
                filter: CREATURE,
              },
            ],
          },
        ],
        otherwise: [],
      },
    ];
  if (
    body ===
    'create a treasure token if this is the first or second time this ability has resolved this turn. otherwise, you may pay {x}. when you do, ~ deals x damage to any target'
  ) {
    const then = r.reflexive('~ deals x damage to any target', true);
    const treasure: Effect[] = [{ op: 'createToken', spec: TREASURE, count: constant(1) }];
    return then === null
      ? null
      : [
          {
            op: 'byResolutionCountThisTurn',
            key: 'treasurer',
            cases: [
              { n: 1, effects: treasure },
              { n: 2, effects: treasure },
            ],
            otherwise: [
              { op: 'mayPayXThen', cost: mana('{X}'), then: [{ op: 'reflexiveTrigger', then }] },
            ],
          },
        ];
  }
  if (
    body ===
    "put an influence counter on ~ and scry 2. then target opponent may have you draw a card. if that player doesn't, you mill x cards, where x is the number of influence counters on ~, and that player loses life equal to the total mana value of those cards"
  )
    return [
      { op: 'putCounters', target: 'source', counter: 'influence', count: constant(1) },
      { op: 'scry', count: constant(2) },
      {
        op: 'opponentMayDrawOrMillThenDamage',
        target: slot(r, { kind: 'player', controller: 'opponent' }),
        drawCount: 1,
        millCount: { kind: 'countersOnSelf', counter: 'influence' },
        loseLife: true,
      },
    ];
  if (body === 'create a 3/3 red spawn creature token')
    return r.say('create a 3/3 red spawn creature token');
  return null;
}

export const FEAT_BODIES: readonly ((r: Reading) => Result)[] = [
  combatBodies,
  changeBodies,
  otherBodies,
];
