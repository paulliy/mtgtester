/**
 * The last one-off sorceries and creature triggers, read whole: an attacker that must be blocked
 * (Irresistible Prey, Tolsimir), exiled cards cast one of each type (Aminatou's Augury) or for life
 * (Inside Information), day and night (Into the Night), and the like. Every reading covers the
 * whole line, or none of it.
 */
import { emptyCost } from '../../mana/cost';
import type { Ability, Effect, TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { allOf, not, ofSubtype, ofType, YOURS } from '../selector';
import { SMOKE_BLESSING } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Block } from './instant-blocks';
import { VOID, VOID_TEXT } from './sorcery-rites';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const X: Value = { kind: 'xValue' };
const ANY_NUMBER = { min: 0, max: Infinity };
const UP_TO_ONE = { min: 0, max: 1 };
const THEIRS = not(YOURS);

const triggered = (effects: Effect[], more: Partial<Ability> = {}): Ability => ({
  kind: 'triggered',
  targets: [],
  effects,
  ...more,
});

const spent = (kind: 'blackManaSpent' | 'redManaSpent'): Condition => ({
  kind: 'compareValues',
  left: { kind },
  cmp: '>=',
  right: constant(1),
});

export const EPILOGUE_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Irresistible Prey.
  [
    /^target creature must be blocked this turn if able$/,
    (_m, slot) => [{ op: 'mustBeBlockedThisTurn', target: slot({ kind: 'creature' }) }],
  ],
  // Into the Night.
  [
    /^it becomes night\. discard any number of cards, then draw that many cards plus one$/,
    () => [{ op: 'becomeNight' }, { op: 'discardAnyNumberThenDraw', who: 'you', extra: 1 }],
  ],
  // Tragic Trajectory.
  [
    new RegExp(
      `^target creature gets -2/-2 until end of turn; ${VOID_TEXT}, instead that creature gets -10/-10 until end of turn$`,
    ),
    (_m, slot) => {
      const target = slot({ kind: 'creature' });
      const shrink = (by: number): Effect => ({
        op: 'pumpUntilEot',
        target,
        power: -by,
        toughness: -by,
      });
      return [{ op: 'conditionalEffect', condition: VOID, then: [shrink(10)], else: [shrink(2)] }];
    },
  ],
  // Unnatural Moonrise.
  [
    /^it becomes night\. until end of turn, target creature gets \+1\/\+0 and gains trample and "whenever this creature deals combat damage to a player, draw a card\."$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature' });
      return [
        { op: 'becomeNight' },
        { op: 'pumpUntilEot', target, power: 1, toughness: 0 },
        { op: 'grantKeywordUntilEot', target, keyword: 'trample' },
        {
          op: 'grantAbilityUntilEot',
          target,
          ability: triggered([{ op: 'draw', count: constant(1) }], {
            trigger: { when: 'dealsCombatDamageToPlayer', subject: { kind: 'self' } },
            description: 'Whenever this creature deals combat damage to a player, draw a card.',
          }),
        },
      ];
    },
  ],
  // Sorceress's Schemes.
  [
    /^return target instant or sorcery card from your graveyard or exiled card with flashback you own to your hand\. add \{r\}$/,
    (_m, slot) => [
      {
        op: 'graveyardToHand',
        target: slot({
          kind: 'cardInGraveyard',
          filter: { kind: 'anyOf', of: [ofType('Instant'), ofType('Sorcery')] },
          orExiledWithFlashback: true,
        }),
      },
      { op: 'addMana', amount: constant(1), colors: ['R'] },
    ],
  ],
  // Pelakka Predation.
  [
    /^target opponent reveals their hand\. you choose a card from it with mana value (\d+) or greater\. that player discards that card$/,
    (m, slot) => [
      {
        op: 'revealHandAndDiscard',
        target: slot({ kind: 'player', controller: 'opponent' }),
        filter: { kind: 'manaValueAtLeast', n: Number(m[1]) },
      },
    ],
  ],
  // Smoke Spirits' Aid.
  [
    /^for each of up to x target creatures, create a red aura enchantment token named smoke blessing attached to that creature\. those tokens have enchant creature and "when enchanted creature dies, it deals 1 damage to its controller and you create a treasure token\."$/,
    (_m, slot) => [
      {
        op: 'createAttachedToken',
        spec: SMOKE_BLESSING,
        targetSlot: slot({ kind: 'creature', count: ANY_NUMBER, xTargets: 'upTo' }),
      },
    ],
  ],
  // Inside Information.
  [
    /^exile the top x cards of target opponent's library\. you may play those cards this turn\. if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost$/,
    (_m, slot) => [
      {
        op: 'exileTopsForPlay',
        target: slot({ kind: 'player', controller: 'opponent' }),
        count: X,
        playUntil: 'endOfTurn',
        forLife: true,
      },
    ],
  ],
  // Mythos of Snapdax.
  [
    /^each player chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest; if \{b\}\{r\} was spent to cast this spell, instead you choose the permanents for each player$/,
    () => {
      const keep = (youChoose: boolean): Effect => ({
        op: 'keepChosenSacrificeRest',
        players: 'each',
        pool: not(ofType('Land')),
        keep: ['Artifact', 'Creature', 'Enchantment', 'Planeswalker'].map(ofType),
        ...(youChoose ? { youChoose: true } : {}),
      });
      return [
        {
          op: 'conditionalEffect',
          condition: { kind: 'allOf', of: [spent('blackManaSpent'), spent('redManaSpent')] },
          then: [keep(true)],
          else: [keep(false)],
        },
      ];
    },
  ],
  // Geth's Summons.
  [
    /^(?:corrupted — )?for each opponent who has three or more poison counters as you cast this spell, put up to one target creature card from that player's graveyard onto the battlefield under your control$/,
    (_m, slot) => [
      {
        op: 'reanimateEachChosen',
        targetSlot: slot({
          kind: 'cardInGraveyard',
          graveyardOwnerScope: 'opponent',
          filter: CREATURE,
          count: ANY_NUMBER,
          differentOwners: true,
          ownerPoisonAtLeast: 3,
        }),
      },
    ],
  ],
  // Aminatou's Augury.
  [
    /^exile the top eight cards of your library\. you may put a land card from among them onto the battlefield\. until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards without paying its mana cost$/,
    () => [{ op: 'exileTopsOnePerType', count: 8 }],
  ],
  // Aggressive Biomancy.
  [
    /^create x tokens that are copies of target creature you control, except they have "when this token enters, it fights up to one target creature you don't control\."$/,
    (_m, slot) => [
      {
        op: 'createTokenCopyOf',
        ref: slot({ kind: 'creature', controller: 'you' }),
        count: X,
        addTriggers: [
          triggered([{ op: 'fightUpToOne', first: 'source', secondSlot: 0 }], {
            trigger: { when: 'enters', subject: { kind: 'self' } },
            targets: [{ kind: 'creature', filter: THEIRS, count: UP_TO_ONE }],
            description:
              "When this token enters, it fights up to one target creature you don't control.",
          }),
        ],
      },
    ],
  ],
  // Finale of Promise.
  [
    /^you may cast up to one target instant card and\/or up to one target sorcery card from your graveyard each with mana value x or less without paying their mana costs\. if a spell cast this way would be put into your graveyard, exile it instead\. if x is 10 or more, copy each of those spells twice\. you may choose new targets for the copies$/,
    (_m, slot) => {
      const card = (type: string): TargetSpec => ({
        kind: 'cardInGraveyard',
        filter: allOf(ofType(type), { kind: 'manaValueAtMostX' }),
        count: UP_TO_ONE,
      });
      return [
        {
          op: 'castChosenCardsThenCopy',
          targetSlots: [slot(card('Instant')), slot(card('Sorcery'))],
          copies: 2,
          copiesAtX: 10,
        },
      ];
    },
  ],
];

// ---------------------------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------------------------

const permanent = (
  selector: ReturnType<typeof ofType>,
): { kind: 'permanent'; selector: ReturnType<typeof ofType> } => ({ kind: 'permanent', selector });

const HEADS: readonly (readonly [RegExp, readonly TriggerHead[], Condition?])[] = [
  // Tolsimir, Midnight's Light.
  [
    /^whenever a wolf you control attacks, if ~ attacked this combat, (.*)$/,
    [{ when: 'attacks', subject: permanent(allOf(YOURS, ofSubtype('Wolf'))) }],
    { kind: 'sourceAttackedThisCombat' },
  ],
  // Imodane, the Pyrohammer.
  [
    /^whenever an instant or sorcery spell you control that targets only a single creature deals damage to that creature, (.*)$/,
    [{ when: 'sourceDealsDamage', player: 'you', eachHit: true, spellTargetsOnlyIt: true }],
  ],
  // Loki, God of Mischief.
  [
    /^whenever a player or permanent becomes the target of an ability you control, (.*)$/,
    [
      {
        when: 'becomesTargeted',
        subject: permanent({ kind: 'allOf', of: [] }),
        targetedBy: 'yourAbility',
        orAnyPlayerTargeted: true,
      },
    ],
  ],
  // Arni Metalbrow.
  [
    /^whenever a creature you control attacks or enters attacking, (.*)$/,
    [
      { when: 'attacks', subject: permanent(allOf(YOURS, CREATURE)) },
      { when: 'entersAttacking', subject: permanent(allOf(YOURS, CREATURE)) },
    ],
  ],
  // Edgar's Awakening.
  [
    /^when you discard (?:~|this card), (.*)$/,
    [{ when: 'discardsCard', player: 'you', filter: { kind: 'self' } }],
  ],
];

export function parseEpilogueHead(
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

/** {1}{R} (Arni). */
const RAID_COST = { ...emptyCost(), generic: 1, colored: { ...emptyCost().colored, R: 1 } };

type Body = readonly [string, (r: Reading) => Result];

const BODIES: ReadonlyMap<string, (r: Reading) => Result> = new Map<string, (r: Reading) => Result>(
  [
    [
      'target creature an opponent controls blocks that wolf this combat if able',
      (r) =>
        when(r, 'attacks')
          ? [
              {
                op: 'mustBlockTriggerObjectThisCombat',
                target: r.alloc('creature', undefined, 'opponent'),
              },
            ]
          : null,
    ],
    [
      '~ deals that much damage to each opponent',
      (r) =>
        when(r, 'sourceDealsDamage')
          ? [{ op: 'eachOpponentDamage', amount: { kind: 'damageDealt' } }]
          : null,
    ],
    [
      'you choose which creatures block this combat and how those creatures block',
      (r) => (when(r, 'attacks') ? [{ op: 'chooseAttackersAndBlockers', blocksOnly: true }] : null),
    ],
    [
      'until end of turn, you may look at the top card of your library any time and you may play cards from the top of your library. if you cast a spell this way, pay life equal to its mana value rather than pay its mana cost',
      () => [
        {
          op: 'thisTurnAbility',
          abilities: [],
          ruleStatics: [
            { kind: 'lookTopLibrary' },
            { kind: 'playFromZone', zone: 'libraryTop', filter: ofType('Land') },
            { kind: 'castFromZone', zone: 'libraryTop', lifeInsteadOfMana: true },
          ],
        },
      ],
    ],
    [
      "choose target human or artifact an opponent controls. for as long as ~ remains on the battlefield, gain control of that permanent, it loses all abilities, and it can't attack or block",
      (r) => {
        const targetSlot =
          r.targets.push({
            kind: 'permanent',
            controller: 'opponent',
            filter: { kind: 'anyOf', of: [ofSubtype('Human'), ofType('Artifact')] },
            count: { min: 1, max: 1 },
          }) - 1;
        return [
          { op: 'gainControlEachChosen', targetSlot, duration: 'whileSourceOnBattlefield' },
          { op: 'silenceWhileSourceRemains', targetSlot },
          { op: 'pacifyWhileSourceRemains', targetSlot },
        ];
      },
    ],
    [
      "you may pay {1}{r}. if you do, you may put a creature card with mana value less than that creature's mana value from your hand onto the battlefield tapped and attacking",
      () => [
        {
          op: 'conditionalEffect',
          condition: { kind: 'mayPayMana', cost: RAID_COST },
          then: [
            {
              op: 'handToBattlefield',
              filter: CREATURE,
              // Below zero for a mana value of 0: nothing fits, not a card with mana value 0.
              maxManaValue: {
                kind: 'sum',
                of: { kind: 'manaValueOfTriggerObject' },
                addend: { kind: 'negate', of: constant(1) },
              },
              count: 'one',
              tapped: true,
              attacking: true,
            },
          ],
          else: [],
        },
      ],
    ],
    [
      'each opponent exiles a card from their hand and may play that card for as long as it remains exiled. each spell cast this way costs {1} more to cast. each land played this way enters tapped',
      () => [{ op: 'opponentsExileToPlay', spellsCostMore: 1, landsTapped: true }],
    ],
    [
      'exile the top five cards of your library. you may cast an artifact spell from among them this turn. if you do, it has affinity for artifacts',
      () => [{ op: 'exileTopsForArtifact', count: 5 }],
    ],
  ] satisfies readonly Body[],
);

export const EPILOGUE_BODIES: readonly ((r: Reading) => Result)[] = [
  (r) => BODIES.get(r.body.replace(/ \./g, '.'))?.(r) ?? null,
];
