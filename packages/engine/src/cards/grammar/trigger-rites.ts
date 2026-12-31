/**
 * More one-off triggered abilities read whole, as `trigger-forms.ts` does: the head's own event
 * ("whenever this Equipment becomes unattached from a permanent", "whenever you pay life") and the
 * body after it ("untap up to X lands, where X is the greatest power among those creatures").
 * Every reading covers the whole body, or none of it.
 */

import { parseManaCost, type ParsedManaCost } from '../../mana/cost';

import type { Effect, TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  not,
  OTHER,
  ofColor,
  ofSubtype,
  ofSupertype,
  ofType,
  type Selector,
  withKeyword,
  YOURS,
} from '../selector';
import { MUTAVAULT_TOKEN, WALKER } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import { parseSubject } from './subject';
import type { Reading, Result } from './trigger-forms';
import { parseAmount } from './words';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const X: Value = { kind: 'xValue' };
const ATTACKING: Selector = { kind: 'combatRole', role: 'attacking' };
const UP_TO_ONE = { min: 0, max: 1 };
const ANY_NUMBER = { min: 0, max: Number.POSITIVE_INFINITY };

type Head = EventHead & { implicitCondition?: Condition };
type ParseHead = (text: string) => { heads: TriggerHead[]; body: string } | null;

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

const compare = (left: Value, cmp: '>=' | '<=', right: Value): Condition => ({
  kind: 'compareValues',
  left,
  cmp,
  right,
});

// ---------------------------------------------------------------------------------------------
// Heads
// ---------------------------------------------------------------------------------------------

/** Heads read as a familiar one with something changed: the phrase, its stand-in, the change. */
const REPHRASED: readonly [
  RegExp,
  string,
  (head: TriggerHead) => TriggerHead | null,
  Condition?,
][] = [
  // Quartzwood Crasher.
  [
    /^whenever one or more creatures you control with trample deal combat damage to a player, /,
    'whenever one or more creatures you control deal combat damage to a player, ',
    (head) => narrowed(head, withKeyword('trample')),
  ],
  // Heroes in a Half Shell.
  [
    /^whenever one or more mutants, ninjas, and\/or turtles you control deal combat damage to a player, /,
    'whenever one or more creatures you control deal combat damage to a player, ',
    (head) => narrowed(head, anyOf(...['Mutant', 'Ninja', 'Turtle'].map(ofSubtype))),
  ],
  // Cartographer's Hawk.
  [
    /^when (~|this creature) deals combat damage to a player who controls more lands than you, /,
    'whenever ~ deals combat damage to a player, ',
    (head) => head,
    {
      kind: 'compareValues',
      left: {
        kind: 'countPermanentsControlledByTarget',
        target: 'eventPlayer',
        selector: LAND,
      },
      cmp: '>=',
      right: {
        kind: 'plus',
        of: { kind: 'countPermanents', selector: LAND, scope: 'you' },
        n: 1,
      },
    },
  ],
  // Shriekwood Devourer.
  [/^whenever you attack with one or more creatures, /, 'whenever you attack, ', (head) => head],
];

function narrowed(head: TriggerHead, extra: Selector): TriggerHead | null {
  return 'subject' in head && head.subject.kind === 'permanent'
    ? { ...head, subject: { kind: 'permanent', selector: allOf(head.subject.selector, extra) } }
    : null;
}

const permanent = (selector: Selector) => ({ kind: 'permanent' as const, selector });

/** Heads with an event, or a view of one, that nothing else reads. */
const WHOLE: readonly [RegExp, TriggerHead, Condition?][] = [
  // Hammer of Nazahn: itself an Equipment you control.
  [
    /^whenever ~ or another equipment you control enters, (.*)$/,
    { when: 'enters', subject: permanent(allOf(ofSubtype('Equipment'), YOURS)) },
  ],
  [/^whenever you pay life, (.*)$/, { when: 'paysLife', player: 'you' }],
  // Coveted Jewel: "that player" is the attacking one.
  [
    /^whenever one or more creatures an opponent controls attack you and aren't blocked, (.*)$/,
    {
      when: 'attacksUnblocked',
      subject: permanent(allOf(CREATURE, not(YOURS))),
      toYou: true,
      aggregate: true,
      attacksPlayer: true,
      subjectControllerIsEventPlayer: true,
    },
  ],
  // Flourishing Defenses: once for each counter.
  [
    /^whenever a -1\/-1 counter is put on a creature, (.*)$/,
    { when: 'countersPut', subject: permanent(CREATURE), counter: '-1/-1', perCounter: true },
  ],
  // Voracious Bibliophile.
  [
    /^whenever you cast a spell with one or more targets, (.*)$/,
    { when: 'castsSpell', caster: 'you' },
    {
      kind: 'compareValues',
      left: { kind: 'spellTargetCount' },
      cmp: '>=',
      right: constant(1),
    },
  ],
  // Enigma Sphinx: it dies while you own it.
  [
    /^when (?:~|this creature) is put into your graveyard from the battlefield, (.*)$/,
    { when: 'dies', subject: { kind: 'self' } },
    { kind: 'sourceMatches', selector: { kind: 'owner', who: 'you' } },
  ],
  // Bronze Bombshell: whoever controls it is "that player".
  [
    /^when a player other than (?:~|this creature)'s owner controls it, (.*)$/,
    {
      when: 'stateIs',
      state: {
        kind: 'not',
        of: { kind: 'sourceMatches', selector: { kind: 'owner', who: 'you' } },
      },
    },
  ],
];

export function parseTriggerRiteHead(line: string, parseHead: ParseHead): Head | null {
  for (const [phrase, stand, change, eventCondition] of REPHRASED) {
    if (!phrase.test(line)) continue;
    const head = parseHead(line.replace(phrase, stand));
    const heads = head?.heads.map(change);
    if (head === null || heads === undefined || heads.some((one) => one === null)) return null;
    return {
      heads: heads as TriggerHead[],
      body: head.body,
      ...(eventCondition === undefined ? {} : { eventCondition }),
    };
  }
  for (const [phrase, head, implicitCondition] of WHOLE) {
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
const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const watchesOne = (head: TriggerHead): boolean =>
  'subject' in head && head.subject.kind === 'permanent' && head.aggregate === undefined;

/** "Up to one target …", as a slot of its own. */
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;

/** "You may search your library for a Plains card, put it onto the battlefield tapped", then more. */
const mayFindPlains = (then: Effect[]): Effect => ({
  op: 'youMay',
  description: 'search your library for a Plains card',
  then: [
    {
      op: 'searchLibrary',
      filter: ofSubtype('Plains'),
      destinations: [{ zone: 'battlefield', tapped: true }],
    },
    ...then,
  ],
});

/** Attacking, and dealing combat damage. */
function combatBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    "exile up to one other target nonland permanent. at the beginning of the next end step, return that card to the battlefield under its owner's control. if it entered under your control, put a +1/+1 counter on ~"
  ) {
    return [
      {
        op: 'exileEachChosen',
        targetSlot: slot(r, { kind: 'nonlandPermanent', count: UP_TO_ONE, filter: OTHER }),
      },
      {
        op: 'returnExiledThisWayAtNextEndStep',
        thenIfYours: [
          { op: 'putCounters', target: 'source', counter: '+1/+1', count: constant(1) },
        ],
      },
    ];
  }
  if (
    body ===
      'create an x/x green dinosaur beast creature token with trample, where x is the amount of damage those creatures dealt to that player' &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer')
  ) {
    const made = r.say('create a 1/1 green dinosaur beast creature token with trample');
    const [token, ...more] = made ?? [];
    return token?.op === 'createToken' && more.length === 0
      ? [
          {
            ...token,
            powerOverride: { kind: 'damageDealt' },
            toughnessOverride: { kind: 'damageDealt' },
          },
        ]
      : null;
  }
  const anduril = body.match(
    /^(create two) tapped (1\/1 white spirit creature tokens with flying)[.;] if that creature is legendary, (?:instead )?create two of those tokens that are tapped and attacking(?: instead)?$/,
  );
  if (anduril !== null && every(r, watchesOne)) {
    const [token, ...more] = r.say(`${anduril[1] as string} ${anduril[2] as string}`) ?? [];
    return token?.op === 'createToken' && more.length === 0
      ? [
          conditional(
            { kind: 'triggerObjectMatches', selector: ofSupertype('Legendary') },
            [{ op: 'createTokenAttacking', spec: token.spec, count: token.count }],
            [{ ...token, tapped: true }],
          ),
        ]
      : null;
  }
  if (
    body ===
    'return target artifact card from your graveyard to the battlefield if its mana value is less than or equal to their total power'
  ) {
    const back = r.say('return target artifact card from your graveyard to the battlefield');
    const [head] = r.heads;
    if (back === null || head?.when !== 'attacks' || head.subject.kind !== 'permanent') return null;
    return [
      conditional(
        compare({ kind: 'manaValueOfTarget', target: 0 }, '<=', {
          kind: 'totalPowerAmong',
          selector: head.subject.selector,
          scope: 'you',
          ofEvent: true,
        }),
        back,
      ),
    ];
  }
  const myr = body.match(
    /^you may tap x untapped ([a-z]+) you control\. if you do, ~ gets \+x\/\+0 until end of turn and deals x damage to the player or planeswalker it's attacking$/,
  );
  if (myr !== null && every(r, (head) => head.when === 'attacks' && isSelf(head))) {
    const kind = parseSubject(`${myr[1] as string}`, r.card);
    return kind === null
      ? null
      : [
          {
            op: 'tapAnyNumberThen',
            selector: allOf(kind, YOURS, not({ kind: 'tapped' })),
            then: [
              { op: 'pumpUntilEot', target: 'source', power: X, toughness: 0 },
              { op: 'dealDamageToAttackedDefender', amount: X },
            ],
          },
        ];
  }
  if (
    body === 'untap up to x lands, where x is the greatest power among those creatures' &&
    every(r, (head) => head.when === 'attackDeclared')
  )
    return [
      {
        op: 'untapUpTo',
        selector: LAND,
        max: {
          kind: 'greatestPowerAmong',
          selector: CREATURE,
          scope: 'you',
          ofEvent: true,
        },
      },
    ];
  if (
    body ===
    'untap one or two target attacking creatures. after this phase, there is an additional combat phase'
  )
    return [
      {
        op: 'untapEachChosen',
        targetSlot: slot(r, { kind: 'creature', count: { min: 1, max: 2 }, filter: ATTACKING }),
      },
      { op: 'extraCombatPhase' },
    ];
  if (
    body === 'put a +1/+1 counter on it. then surveil x, where x is the number of counters on it' &&
    every(r, watchesOne)
  )
    return [
      { op: 'putCounters', target: 'triggerObject', counter: '+1/+1', count: constant(1) },
      { op: 'surveil', count: { kind: 'countersOnTriggerObject', counter: 'any' } },
    ];
  if (
    body === 'put a +1/+1 counter on each of those creatures and draw a card' &&
    every(r, (head) => 'aggregate' in head && head.aggregate !== undefined)
  )
    return [
      { op: 'putCountersEventGroup', counter: '+1/+1' },
      { op: 'draw', count: constant(1) },
    ];
  if (body === 'that player draws three cards and gains control of ~. untap it')
    return [
      { op: 'drawTarget', target: 'eventPlayer', count: constant(3) },
      { op: 'gainControlTarget', target: 'source', recipient: { eventPlayer: true } },
      { op: 'untapTarget', target: 'source' },
    ];
  if (
    body ===
    'choose a creature type. create a treasure token for each creature you control of that type'
  ) {
    const [token, ...more] = r.say('create a treasure token') ?? [];
    return token?.op === 'createToken' && more.length === 0
      ? [
          {
            op: 'chooseCreatureTypeThen',
            then: [
              {
                ...token,
                count: {
                  kind: 'countPermanents',
                  selector: allOf(CREATURE, { kind: 'chosenSubtype' }),
                  scope: 'you',
                },
              },
            ],
          },
        ]
      : null;
  }
  if (
    body ===
    "return it to its owner's hand. if you do, you may search your library for a plains card, put it onto the battlefield tapped, then shuffle"
  ) {
    return [
      {
        op: 'doThen',
        action: 'returnToHand',
        selector: { kind: 'self' },
        then: [mayFindPlains([{ op: 'shuffle' }])],
      },
    ];
  }
  if (
    body ===
    'exile up to one target creature you own, then search your library for a basic land card. put both cards onto the battlefield under your control, then shuffle'
  )
    return [
      {
        op: 'exileThenSearchBoth',
        targetSlot: slot(r, {
          kind: 'creature',
          count: UP_TO_ONE,
          filter: { kind: 'owner', who: 'you' },
        }),
        filter: allOf(ofSupertype('Basic'), LAND),
      },
    ];
  const gear = body.match(
    /^exile the top card of that player's library\. if it's a permanent card, you may put it onto the battlefield under your control\. if you don't, (create .+)$/,
  );
  if (gear !== null && every(r, (head) => head.when === 'dealsCombatDamageToPlayer')) {
    const otherwise = r.say(gear[1] as string);
    return otherwise === null ? null : [{ op: 'exileTopMayPut', otherwise }];
  }
  if (
    body ===
    "you may discard any number of cards. if you do, draw that many cards and add that much {r}. until end of turn, you don't lose this mana as steps and phases end"
  )
    return [
      {
        op: 'discardAnyNumberThenDraw',
        who: 'you',
        then: [{ op: 'addMana', amount: X, colors: ['R'], persistent: true }],
      },
    ];
  if (
    body ===
    'roll a d20. when you do, put any number of target creature cards with total mana value x or less from graveyards onto the battlefield under your control, where x is the result'
  )
    return [
      { op: 'rollDie', sides: 20 },
      {
        op: 'lockXThen',
        x: { kind: 'dieRolled' },
        then: [
          {
            op: 'reflexiveTrigger',
            then: {
              kind: 'triggered',
              optional: false,
              targets: [
                {
                  kind: 'cardInGraveyard',
                  graveyardOwnerScope: 'any',
                  filter: CREATURE,
                  count: ANY_NUMBER,
                  totalManaValueAtMostX: true,
                },
              ],
              targetsX: X,
              effects: [{ op: 'reanimateEachChosen', targetSlot: 0 }],
              description:
                'Put any number of target creature cards with total mana value X or less from graveyards onto the battlefield under your control.',
            },
          },
        ],
      },
    ];
  return null;
}

/** An entering permanent's own X, which its targets are chosen by. */
const bounded = (effects: Effect[]): Result => ({ effects, targetsX: X });

/** Entering. */
function enterBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    'you may change the target of target instant or sorcery spell with a single target to ~'
  )
    return {
      optional: true,
      effects: [
        {
          op: 'changeTargetToSource',
          target: slot(r, {
            kind: 'spell',
            filter: anyOf(ofType('Instant'), ofType('Sorcery')),
            spellHasSingleTarget: true,
          }),
        },
      ],
    };
  if (
    body === 'you may attach that equipment to target creature you control' &&
    every(r, watchesOne)
  )
    return {
      optional: true,
      effects: [
        {
          op: 'attachTarget',
          first: 'triggerObject',
          second: slot(r, { kind: 'creature', controller: 'you' }),
        },
      ],
    };
  if (body === 'create a tapped mutavault token')
    return [{ op: 'createToken', spec: MUTAVAULT_TOKEN, count: constant(1), tapped: true }];
  if (body === 'counter target spell. its controller manifests dread') {
    const countered = r.say('counter target spell');
    return countered === null
      ? null
      : [...countered, { op: 'manifestDread', player: { controllerOf: 0 } }];
  }
  const forager = body.match(/^you may pay \{x\}\. when you do, (.+)$/);
  if (forager !== null) {
    if (
      forager[1] !==
      'you may cast target instant or sorcery card with mana value x from a graveyard without paying its mana cost. if that spell would be put into a graveyard, exile it instead'
    )
      return null;
    return [
      {
        op: 'mayPayXThen',
        cost: mana('{X}'),
        then: [
          {
            op: 'reflexiveTrigger',
            then: {
              kind: 'triggered',
              optional: true,
              targets: [
                {
                  kind: 'cardInGraveyard',
                  graveyardOwnerScope: 'any',
                  filter: allOf(anyOf(ofType('Instant'), ofType('Sorcery')), {
                    kind: 'manaValueIsX',
                  }),
                },
              ],
              targetsX: X,
              effects: [{ op: 'castTargetFromGraveyardFree', target: 0, exileInstead: true }],
              description:
                'You may cast target instant or sorcery card with mana value X from a graveyard without paying its mana cost.',
            },
          },
        ],
      },
    ];
  }
  if (
    body ===
      'you may search your library for a plains card and put it onto the battlefield tapped. then if an opponent controls more lands than you, repeat this process once. if you search your library this way, shuffle' &&
    /, if an opponent controls more lands than you, /.test(r.line)
  ) {
    const again = r.condition('an opponent controls more lands than you');
    return again === null
      ? null
      : [mayFindPlains([conditional(again, [mayFindPlains([])]), { op: 'shuffle' }])];
  }
  if (
    body ===
    'destroy any number of target artifacts and/or enchantments with total mana value x or less'
  )
    return every(r, (head) => head.when === 'enters' && isSelf(head))
      ? bounded([
          {
            op: 'destroyEachChosen',
            targetSlot: slot(r, {
              kind: 'permanent',
              filter: anyOf(ofType('Artifact'), ofType('Enchantment')),
              count: ANY_NUMBER,
              totalManaValueAtMostX: true,
            }),
          },
        ])
      : null;
  if (
    body ===
    'destroy up to one target artifact or enchantment with mana value x or less. if x is 5 or more, you draw a card. if x is 10 or more, double the number of +1/+1 counters on any number of other target creatures'
  ) {
    if (!every(r, (head) => head.when === 'enters' && isSelf(head))) return null;
    const doomed = slot(r, {
      kind: 'permanent',
      count: UP_TO_ONE,
      filter: allOf(anyOf(ofType('Artifact'), ofType('Enchantment')), {
        kind: 'manaValueAtMostX',
      }),
    });
    const doubled = slot(r, { kind: 'creature', count: ANY_NUMBER, filter: OTHER });
    return bounded([
      { op: 'destroyEachChosen', targetSlot: doomed },
      conditional(compare(X, '>=', constant(5)), [{ op: 'draw', count: constant(1) }]),
      conditional(compare(X, '>=', constant(10)), [
        { op: 'doubleCountersEachChosen', targetSlot: doubled },
      ]),
    ]);
  }
  if (
    body ===
    'up to one other target creature loses all abilities. put a flying counter, a first strike counter, and a lifelink counter on that creature'
  ) {
    const targetSlot = slot(r, { kind: 'creature', count: UP_TO_ONE, filter: OTHER });
    return [
      {
        op: 'changeCharacteristics',
        targetSlot,
        changes: [{ op: { layer: 4, loseAbilities: true } }],
        duration: 'permanent',
      },
      ...['flying', 'first strike', 'lifelink'].map((counter): Effect => ({
        op: 'putCountersEachChosen',
        targetSlot,
        counter,
        count: constant(1),
      })),
    ];
  }
  if (
    body ===
    'you may discard your hand and draw cards equal to the damage dealt to target opponent this turn'
  )
    return {
      optional: true,
      effects: [
        { op: 'discardHand' },
        {
          op: 'draw',
          count: {
            kind: 'damageDealtToTargetThisTurn',
            target: slot(r, { kind: 'player', controller: 'opponent' }),
          },
        },
      ],
    };
  const bottom = body.match(
    /^each player exiles all but the bottom ([a-z]+) cards of their library face down$/,
  );
  if (bottom !== null) {
    const keep = parseAmount(bottom[1] as string);
    return keep === null ? null : [{ op: 'exileLibrariesDownTo', keep: constant(keep) }];
  }
  if (
    body ===
    'you may search your library for an artifact card and reveal it. put it onto the battlefield if its mana value is 2 or less. otherwise, put it into your hand. if you search your library this way, shuffle'
  )
    return {
      optional: true,
      effects: [
        {
          op: 'searchBattlefieldOrHand',
          filter: ofType('Artifact'),
          battlefieldIf: { kind: 'manaValueAtMost', n: 2 },
        },
      ],
    };
  if (
    body ===
    'search your library for a black card, a green card, and a blue card. put those cards into your graveyard, then shuffle'
  )
    return [
      {
        op: 'searchOneEachToGraveyard',
        filters: [ofColor('B'), ofColor('G'), ofColor('U')],
      },
    ];
  return null;
}

/** Steps of the turn. */
function stepBodies(r: Reading): Result {
  const { body } = r;
  const brudiclad = body.match(
    /^(create .+ token)\. then you may choose a token you control\. if you do, each other token you control becomes a copy of that token$/,
  );
  if (brudiclad !== null) {
    const made = r.say(brudiclad[1] as string);
    return made === null ? null : [...made, { op: 'tokensCopyChosenToken' }];
  }
  if (
    body ===
    'exile the top two cards of your library. choose one of them. until end of turn, you may play that card'
  )
    return [{ op: 'exileOneOfTopToPlay', count: constant(2), exileAll: true }];
  if (/^sacrifice (?:~|it) unless you tap an untapped creature you control$/.test(body))
    return [
      {
        op: 'sacrificeSelfUnless',
        action: 'tap',
        selector: allOf(CREATURE, YOURS, not({ kind: 'tapped' })),
      },
    ];
  if (
    body ===
    "repeat the following process for each opponent in turn order. reveal the top card of your library. that player may pay life equal to that card's mana value. if they do, exile that card. otherwise, put it into your hand"
  )
    return [{ op: 'opponentsPayLifeOrYouTake' }];
  if (
    body ===
    'two target players each reveal the top card of their library. they each lose life equal to the mana value of the card revealed by the other player. then they each put the card they revealed into their hand'
  )
    return [
      {
        op: 'tradeRevealedTops',
        targetSlot: slot(r, { kind: 'player', count: { min: 2, max: 2 } }),
      },
    ];
  if (body === 'creatures you control with defender gain exalted until end of turn') {
    const exalted = r.triggered(
      'Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.',
    );
    return exalted === null
      ? null
      : [
          {
            op: 'grantAbilityEachUntilEot',
            selector: allOf(CREATURE, withKeyword('defender'), YOURS),
            ability: { ...exalted, description: 'Exalted' },
          },
        ];
  }
  if (
    body ===
    'mill three cards. then you may pay {1} and 3 life. if you do, put a card from among those cards into your hand'
  )
    return [
      {
        op: 'millThenReturnMilledCard',
        count: 3,
        filter: allOf(),
        mayPay: { cost: mana('{1}'), life: 3 },
      },
    ];
  return null;
}

/** Spells cast, and everything else. */
function otherBodies(r: Reading): Result {
  const { body } = r;
  const casting = every(r, (head) => head.when === 'castsSpell');
  if (
    casting &&
    body === "copy it, except the copy isn't legendary. you may choose new targets for the copy"
  )
    return [{ op: 'copyCastSpell', exceptNonLegendary: true }];
  if (casting && body === 'draw that many cards' && /with one or more targets, /.test(r.line))
    return [{ op: 'draw', count: { kind: 'spellTargetCount' } }];
  if (
    casting &&
    body ===
      "copy it for each other instant and sorcery spell you've cast this turn. you may choose new targets for the copies"
  )
    return [
      {
        op: 'copyCastSpell',
        times: {
          kind: 'minus',
          of: {
            kind: 'spellsCastThisTurn',
            filter: anyOf(ofType('Instant'), ofType('Sorcery')),
          },
          n: 1,
        },
      },
    ];
  if (
    casting &&
    body ===
      "put a +1/+1 counter on ~. if that spell's power is 4 or greater, draw a card. if that spell's power is 6 or greater, ~ deals damage equal to ~'s power to each opponent"
  ) {
    const power: Value = { kind: 'spellPower' };
    return [
      { op: 'putCounters', target: 'source', counter: '+1/+1', count: constant(1) },
      conditional(compare(power, '>=', constant(4)), [{ op: 'draw', count: constant(1) }]),
      conditional(compare(power, '>=', constant(6)), [
        { op: 'eachOpponentDamage', amount: { kind: 'powerOfSource' } },
      ]),
    ];
  }
  if (
    body === "they return a land they control to its owner's hand" &&
    every(r, (head) => 'subjectControllerIsEventPlayer' in head)
  )
    return [
      {
        op: 'playersMoveChosen',
        player: 'eventPlayer',
        from: 'battlefield',
        filter: LAND,
        count: 1,
        to: 'hand',
      },
    ];
  if (
    body === 'put it into your library third from the top' &&
    every(r, (head) => head.when === 'dies' && isSelf(head))
  )
    return [{ op: 'putDepartedSourceIntoLibrary', fromTop: 3 }];
  if (body === "~ gets +1/+0 until end of turn and can't be blocked this turn")
    return [
      { op: 'pumpUntilEot', target: 'source', power: 1, toughness: 0 },
      { op: 'cantBeBlockedUntilEot', target: 'source' },
    ];
  if (
    /^that player sacrifices it\. if the player does, ~ deals 7 damage to the player$/.test(body) &&
    every(r, (head) => head.when === 'stateIs')
  )
    return [
      {
        op: 'sacrificeSourceThen',
        then: [{ op: 'damageController', amount: 7 }],
      } as Effect,
    ];
  if (body === 'put that many blood counters on ~' && every(r, (head) => head.when === 'paysLife'))
    return [
      { op: 'putCounters', target: 'source', counter: 'blood', count: { kind: 'damageDealt' } },
    ];
  if (
    body ===
    'up to one other target vehicle you control becomes an artifact creature until end of turn'
  )
    return [
      {
        op: 'changeCharacteristics',
        targetSlot: slot(r, {
          kind: 'permanent',
          count: UP_TO_ONE,
          controller: 'you',
          filter: allOf(ofSubtype('Vehicle'), OTHER),
        }),
        changes: [{ op: { layer: 4, addTypes: ['Artifact', 'Creature'] } }],
      },
    ];
  if (
    body ===
    'you may sacrifice a food. if you do, mill three cards. you may put a permanent card from among them into your hand'
  )
    return [
      {
        op: 'sacrificeOneThen',
        selector: allOf(ofSubtype('Food'), YOURS),
        optional: true,
        then: [
          {
            op: 'millThenReturnMilledCard',
            count: 3,
            filter: not(anyOf(ofType('Instant'), ofType('Sorcery'))),
            optional: true,
          },
        ],
      },
    ];
  if (
    /^(?:defending|that) player sacrifices a creature of their choice\. if they do, you create a walker token$/.test(
      body,
    )
  )
    return every(r, (head) => head.when === 'attacks')
      ? [
          {
            op: 'eventPlayerSacrificesThen',
            selector: CREATURE,
            then: [{ op: 'createToken', spec: WALKER, count: constant(1) }],
          },
        ]
      : null;
  return null;
}

export const RITE_BODIES: readonly ((r: Reading) => Result)[] = [
  combatBodies,
  enterBodies,
  stepBodies,
  otherBodies,
];
