/**
 * An eighth set of one-off triggered abilities read whole, after `trigger-moves.ts`: detaining
 * (Lavinia of the Tenth), goaded Birds (Rendmaw), a second end step (Y'shtola Rhul), copies that
 * are something else besides (Donal). Every reading covers the whole body, or none of it.
 */

import type { Ability, Effect, TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  manaValueAtMost,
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
const ARTIFACT = ofType('Artifact');
const LAND = ofType('Land');
const PLUS = '+1/+1';
const X: Value = { kind: 'xValue' };
const DEALT: Value = { kind: 'damageDealt' };
const ATTACKING: Selector = { kind: 'combatRole', role: 'attacking' };
const UP_TO_ONE = { min: 0, max: 1 };
const ANY_NUMBER = { min: 0, max: Infinity };

const permanent = (selector: Selector) => ({ kind: 'permanent' as const, selector });
const SELF_HEAD = { kind: 'self' as const };

const BIRD = creatureToken({
  name: 'Bird',
  subtypes: ['Bird'],
  colors: ['B'],
  power: 2,
  toughness: 2,
  keywords: ['flying'],
});

// ---------------------------------------------------------------------------------------------
// Heads
// ---------------------------------------------------------------------------------------------

const TWO_CARD_TYPES: Selector = { kind: 'cardTypesAtLeast', n: 2 };

/** Heads with an event, or a view of one, that nothing else reads. */
const HEADS: readonly (readonly [RegExp, TriggerHead[], Condition?])[] = [
  // Rendmaw: a card played is a spell cast or a land put down as the turn's land (CR 701.14b).
  [
    /^when ~ enters and whenever you play a card with two or more card types, (.*)$/,
    [
      { when: 'enters', subject: SELF_HEAD },
      { when: 'castsSpell', caster: 'you', filter: TWO_CARD_TYPES },
      { when: 'playsLand', player: 'you', filter: TWO_CARD_TYPES },
    ],
  ],
  [/^whenever you discover, (.*)$/, [{ when: 'discovers', player: 'you' }]],
  [/^whenever you manifest dread, (.*)$/, [{ when: 'manifestsDread', player: 'you' }]],
  // Narci.
  [
    /^whenever the final chapter ability of a saga you control resolves, (.*)$/,
    [{ when: 'finalChapterResolved', subject: permanent(allOf(YOURS, ofSubtype('Saga'))) }],
  ],
  // Flesh Reaver.
  [
    /^whenever (?:~|this creature) deals damage to a creature or opponent, (.*)$/,
    [
      { when: 'dealsDamageToCreature', subject: SELF_HEAD },
      { when: 'dealsDamageToOpponent', subject: SELF_HEAD },
    ],
  ],
  // O-Kagachi.
  [
    /^whenever ~ deals combat damage to a player, if that player attacked you during their last turn, (.*)$/,
    [{ when: 'dealsCombatDamageToPlayer', subject: SELF_HEAD }],
    { kind: 'eventPlayerAttackedYouLastTurn' },
  ],
  // Desert Were-Worm.
  [
    /^whenever you attack with creatures with total power 12 or greater for the first time each turn, (.*)$/,
    [{ when: 'attackDeclared', attacker: 'you', minAttackers: 1 }],
    { kind: 'justAttackedWithTotalPower', atLeast: 12 },
  ],
  // Donal.
  [
    /^whenever you cast a nonlegendary creature spell with flying, (.*)$/,
    [
      {
        when: 'castsSpell',
        caster: 'you',
        filter: allOf(CREATURE, not(ofSupertype('Legendary')), {
          kind: 'hasKeyword',
          keyword: 'flying',
        }),
      },
    ],
  ],
  // Feather.
  [
    /^whenever you cast an instant or sorcery spell that targets a creature you control, (exile that card instead of .*)$/,
    [
      {
        when: 'castsSpell',
        caster: 'you',
        filter: anyOf(ofType('Instant'), ofType('Sorcery')),
        targetFilter: allOf(CREATURE, YOURS),
      },
    ],
  ],
  // Unsettled Mariner.
  [
    /^whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, (.*)$/,
    [{ when: 'becomesTargeted', subject: permanent(YOURS), orYouTargeted: true }],
  ],
  // Surrak, Elusive Hunter.
  [
    /^whenever a creature you control or a creature spell you control becomes the target of a spell or ability an opponent controls, (.*)$/,
    [
      {
        when: 'becomesTargeted',
        subject: permanent(allOf(CREATURE, YOURS)),
        orYourSpellTargeted: CREATURE,
      },
    ],
  ],
];

export function parseCreatureActHead(
  line: string,
): (EventHead & { implicitCondition?: Condition }) | null {
  for (const [phrase, heads, implicitCondition] of HEADS) {
    const m = line.match(phrase);
    if (m !== null)
      return {
        heads,
        body: m[1] as string,
        ...(implicitCondition === undefined ? {} : { implicitCondition }),
      };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------------------------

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

type Body = readonly [string, (r: Reading) => Result];

const BODIES: ReadonlyMap<string, (r: Reading) => Result> = new Map<string, (r: Reading) => Result>(
  [
    [
      "exile target creature you control, then return it to the battlefield under its owner's control. then if it's the first end step of the turn, there is an additional end step after this step",
      (r) =>
        when(r, 'endStep')
          ? [
              {
                op: 'blinkTarget',
                target: r.alloc('creature', undefined, 'you'),
                returnUnder: 'owner',
              },
              { op: 'additionalEndStep' },
            ]
          : null,
    ],
    [
      'detain each nonland permanent your opponents control with mana value 4 or less',
      () => [{ op: 'detainEach', selector: allOf(not(LAND), not(YOURS), manaValueAtMost(4)) }],
    ],
    [
      'you may search your library for a curse card, put it onto the battlefield attached to target player, then shuffle',
      (r) => [{ op: 'searchCurseOntoEnchantedPlayer', player: r.alloc('player') }],
    ],
    [
      'exile the top card of your library. you may play that card for as long as you control ~',
      () => [{ op: 'exileTopPlayableWhileControlled' }],
    ],
    [
      "destroy up to one other target creature. its controller amasses goblins x, where x is that creature's power. if you controlled that creature, draw a card",
      (r) => [
        {
          op: 'destroyThenAmass',
          targetSlot: several(r, { kind: 'creature', count: UP_TO_ONE, filter: OTHER }),
          subtype: 'Goblin',
          ifYours: [{ op: 'draw', count: constant(1) }],
        },
      ],
    ],
    [
      'each player creates a tapped 2/2 black bird creature token with flying. the tokens are goaded for the rest of the game',
      () => [{ op: 'eachPlayerGetsGoadedToken', spec: BIRD }],
    ],
    [
      "create a tapped and attacking token that's a copy of up to one other target nontoken creature you control. you get {e}{e}. at the beginning of the next end step, sacrifice that token unless you pay an amount of {e} equal to its mana value",
      (r) => [
        {
          op: 'forEachChosen',
          targetSlot: several(r, {
            kind: 'creature',
            controller: 'you',
            count: UP_TO_ONE,
            filter: allOf(OTHER, not({ kind: 'isToken' })),
          }),
          then: [
            { op: 'createTokenCopyOf', ref: 'triggerObject', count: constant(1), attacking: true },
            { op: 'sacrificeCreatedUnlessEnergy' },
          ],
        },
        { op: 'gainEnergy', amount: constant(2) },
      ],
    ],
    [
      'create a 3/3 blue illusion villain creature token for each nontoken villain you control. exile those tokens when ~ leaves the battlefield',
      (r) => {
        const tokens = r.say(
          'create a 3/3 blue illusion villain creature token for each nontoken villain you control',
        );
        return tokens === null ? null : [...tokens, { op: 'exileCreatedWhenSourceLeaves' }];
      },
    ],
    [
      'put a bounty counter on target creature an opponent controls. for as long as that creature has a bounty counter on it, it has "when this creature dies, each opponent draws a card and gains 2 life."',
      (r) => {
        const dies = triggered(
          [
            { op: 'eachPlayerDraws', scope: 'opponents', count: constant(1) },
            { op: 'eachOpponentGainsLife', amount: constant(2) },
          ],
          {
            trigger: { when: 'dies', subject: SELF_HEAD },
            optional: false,
            description: 'When this creature dies, each opponent draws a card and gains 2 life.',
          },
        );
        const target = r.alloc('creature', undefined, 'opponent');
        return [
          { op: 'putCounters', target, counter: 'bounty', count: constant(1) },
          { op: 'grantAbilityWhileCounter', target, counter: 'bounty', ability: dies },
        ];
      },
    ],
    [
      'another target permanent gains indestructible for as long as you control ~',
      (r) => [
        {
          op: 'grantKeywordWhileYouControl',
          target: r.alloc('permanent', OTHER),
          keyword: 'indestructible',
        },
      ],
    ],
    [
      "look at the top five cards of your library. you may reveal a creature card with mana value 3 or less from among them. you may put it onto the battlefield if it's your turn. if you don't put it onto the battlefield, put it into your hand. put the rest on the bottom of your library in a random order",
      () => [
        {
          op: 'revealToHandOrBattlefield',
          count: 5,
          filter: allOf(CREATURE, manaValueAtMost(3)),
        },
      ],
    ],
    [
      'exile that card instead of putting it into your graveyard as it resolves. if you do, return it to your hand at the beginning of the next end step',
      (r) => (when(r, 'castsSpell') ? [{ op: 'returnAfterResolving' }] : null),
    ],
    [
      'that creature enters with an additional +1/+1 counter on it for each dog and/or wolf you control',
      (r) =>
        when(r, 'castsSpell')
          ? [
              {
                op: 'moreCountersOnCastSpell',
                counter: PLUS,
                count: {
                  kind: 'countPermanents',
                  selector: anyOf(ofSubtype('Dog'), ofSubtype('Wolf')),
                  scope: 'you',
                },
              },
            ]
          : null,
    ],
    [
      'put a card you put into your graveyard this way into your hand',
      (r) => (when(r, 'manifestsDread') ? [{ op: 'takeManifestLeftover' }] : null),
    ],
    [
      'discover again for the same value',
      (r) => (when(r, 'discovers') ? [{ op: 'discover', count: DEALT }] : null),
    ],
    [
      'attach any number of target equipment you control to target creature you control. when one or more equipment become attached to that creature this way, that creature deals damage equal to its power to up to one target creature',
      (r) => {
        const target = r.alloc('creature', undefined, 'you');
        return [
          {
            op: 'attachChosenThenReflexive',
            target,
            targetSlot: several(r, {
              kind: 'permanent',
              controller: 'you',
              filter: ofSubtype('Equipment'),
              count: ANY_NUMBER,
            }),
            then: triggered(
              [
                {
                  op: 'forEachChosen',
                  targetSlot: 0,
                  then: [
                    {
                      op: 'dealDamage',
                      target: 'triggerObject',
                      source: 'triggerObject',
                      amount: { kind: 'powerOfTriggerObject' },
                    },
                  ],
                },
              ],
              {
                targets: [{ kind: 'creature', count: UP_TO_ONE }],
                description:
                  'That creature deals damage equal to its power to up to one target creature',
              },
            ),
          },
        ];
      },
    ],
    [
      'gain control of target creature an opponent controls until end of turn. untap that creature. it gains flying and haste until end of turn. at the beginning of the next end step, target land deals 3 damage to that creature',
      (r) => {
        const target = r.alloc('creature', undefined, 'opponent');
        return [
          { op: 'gainControlTarget', target, duration: 'untilEndOfTurn' },
          { op: 'untapTarget', target },
          { op: 'grantKeywordUntilEot', target, keyword: 'flying' },
          { op: 'grantKeywordUntilEot', target, keyword: 'haste' },
          {
            op: 'registerDelayedTrigger',
            when: 'endStep',
            expiry: 'onFire',
            target: 0,
            sameObject: true,
            ability: triggered(
              [{ op: 'dealDamage', target: 'triggerObject', source: 0, amount: constant(3) }],
              {
                targets: [{ kind: 'permanent', filter: LAND }],
                description: 'Target land deals 3 damage to that creature',
              },
            ),
          },
        ];
      },
    ],
    [
      '~ deals that much damage to you',
      (r) =>
        r.heads.some((head) => head.when === 'dealsDamageToCreature')
          ? [{ op: 'damageController', amount: DEALT }]
          : null,
    ],
    [
      "each opponent loses x life and you gain x life, where x is that saga's mana value",
      (r) =>
        when(r, 'finalChapterResolved')
          ? [
              { op: 'eachOpponentLosesLife', amount: { kind: 'manaValueOfTriggerObject' } },
              { op: 'gainLife', amount: { kind: 'manaValueOfTriggerObject' } },
            ]
          : null,
    ],
    [
      "create a 1/1 green insect creature token for each +1/+1 counter you've put on creatures under your control this turn",
      (r) => {
        const [token, ...rest] = r.say('create a 1/1 green insect creature token') ?? [];
        return token?.op !== 'createToken' || rest.length > 0
          ? null
          : [{ ...token, count: { kind: 'plusCountersYouPutOnYours' } }];
      },
    ],
    [
      'untap all attacking creatures. after this phase, there is an additional combat phase',
      () => [{ op: 'untapEach', selector: allOf(CREATURE, ATTACKING) }, { op: 'extraCombatPhase' }],
    ],
    [
      'you may copy it, except the copy is a 1/1 spirit in addition to its other types',
      (r) =>
        when(r, 'castsSpell')
          ? {
              optional: true,
              effects: [
                {
                  op: 'copyCastSpell',
                  copyAlso: { addSubtypes: ['Spirit'], power: 1, toughness: 1 },
                },
              ],
            }
          : null,
    ],
    [
      'you may copy it, except the copy is an artifact in addition to its other types',
      (r) =>
        when(r, 'castsSpell')
          ? [{ op: 'copyCastSpell', optional: true, copyAlso: { addTypes: ['Artifact'] } }]
          : null,
    ],
    [
      "you may cast target nonland permanent card from that player's graveyard, and mana of any type can be spent to cast that spell",
      (r) =>
        when(r, 'dealsCombatDamageToPlayer')
          ? [
              {
                op: 'castTargetFromGraveyardPaying',
                target: r.alloc(
                  'cardInGraveyard',
                  not(anyOf(LAND, ofType('Instant'), ofType('Sorcery'))),
                  undefined,
                  'eventPlayer',
                ),
                notExiled: true,
              },
            ]
          : null,
    ],
    [
      'gain control of that artifact until the end of your next turn',
      (r) =>
        when(r, 'becomesTapped')
          ? [
              {
                op: 'gainControlTarget',
                target: 'triggerObject',
                duration: 'untilEndOfYourNextTurn',
              },
            ]
          : null,
    ],
    [
      "put a shield counter on target noncommander creature you don't control. you gain control of that creature for as long as it has a shield counter on it",
      (r) => {
        const target = r.alloc('creature', not({ kind: 'isCommander' }), 'opponent');
        return [
          { op: 'putCounters', target, counter: 'shield', count: constant(1) },
          { op: 'gainControlTarget', target, duration: 'whileItHasShieldCounter' },
        ];
      },
    ],
    [
      'you may exile it. you may play that card from exile this turn',
      (r) =>
        when(r, 'becomesBlocked')
          ? {
              optional: true,
              effects: [
                { op: 'exileToPlay', what: 'target', target: 'triggerObject', until: 'endOfTurn' },
              ],
            }
          : null,
    ],
    [
      'choose target face-up exiled card. its owner shuffles it into their library',
      (r) => [{ op: 'shuffleExiledIntoLibrary', target: r.alloc('cardInExile') }],
    ],
    [
      'target player skips their next untap step. tap up to five target permanents that player controls',
      (r) => {
        const player = r.alloc('player');
        return [
          { op: 'skipNext', part: 'untapStep', count: 1, player },
          {
            op: 'tapEachChosen',
            targetSlot: several(r, {
              kind: 'permanent',
              count: { min: 0, max: 5 },
              relatedTo: { slot: player, how: 'controlledByPlayer' },
            }),
          },
        ];
      },
    ],
    [
      'put two +1/+1 counters on target creature. when you do, destroy up to one target creature with mana value less than or equal to the number of counters among permanents you control',
      (r) => [
        { op: 'putCounters', target: r.alloc('creature'), counter: PLUS, count: constant(2) },
        {
          op: 'reflexiveTrigger',
          then: triggered([{ op: 'destroyEachChosen', targetSlot: 0 }], {
            targets: [{ kind: 'creature', count: UP_TO_ONE, filter: { kind: 'manaValueAtMostX' } }],
            targetsX: { kind: 'countersAmong', selector: allOf(), scope: 'you' },
            description:
              'Destroy up to one target creature with mana value less than or equal to the number of counters among permanents you control',
          }),
        },
      ],
    ],
    [
      'destroy up to x target artifacts',
      (r) =>
        r.heads.every((head) => head.when === 'discardsCard' && head.cycled === true)
          ? {
              targetsX: X,
              effects: [
                {
                  op: 'destroyEachChosen',
                  targetSlot: several(r, {
                    kind: 'permanent',
                    filter: ARTIFACT,
                    count: ANY_NUMBER,
                    xTargets: 'upTo',
                  }),
                },
              ],
            }
          : null,
    ],
    [
      "amass orcs 2. when you do, until end of turn, gain control of target nonlegendary creature an opponent controls with power less than or equal to the amassed army's power. untap that creature. it gains haste until end of turn",
      () => [
        {
          op: 'amass',
          subtype: 'Orc',
          count: constant(2),
          then: triggered(
            [
              { op: 'gainControlTarget', target: 0, duration: 'untilEndOfTurn' },
              { op: 'untapTarget', target: 0 },
              { op: 'grantKeywordUntilEot', target: 0, keyword: 'haste' },
            ],
            {
              targets: [
                {
                  kind: 'creature',
                  controller: 'opponent',
                  filter: allOf(not(ofSupertype('Legendary')), { kind: 'powerAtMostX' }),
                },
              ],
              targetsX: { kind: 'powerOfTriggerObject' },
              description:
                "Gain control of target nonlegendary creature an opponent controls with power less than or equal to the amassed Army's power until end of turn. Untap it. It gains haste",
            },
          ),
        },
      ],
    ],
    [
      'you may choose a color. if you do, allies you control gain protection from the chosen color until end of turn',
      () => ({
        optional: true,
        effects: [
          {
            op: 'grantProtectionEachUntilEot',
            selector: allOf(YOURS, ofSubtype('Ally')),
            colors: [],
            chosenColor: true,
          },
        ],
      }),
    ],
  ] satisfies readonly Body[],
);

export const CREATURE_ACT_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => BODIES.get(r.body.replace(/ \./g, '.'))?.(r) ?? null,
];
