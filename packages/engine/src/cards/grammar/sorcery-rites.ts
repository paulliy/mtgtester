/**
 * The last one-off sorceries, read like the texts in instant-blocks.ts: a line's sentences are one
 * procedure, or none of them are read. Their keywords (awaken, harmonize, cipher, paradigm,
 * casualty and gravestorm) are read in `interpret.ts`.
 */
import type { Effect } from '../ability';
import type { Condition } from '../condition';
import { allOf, not, ofType, YOURS, type Selector } from '../selector';
import { creatureToken, FOOD, TREASURE } from '../tokens';
import { constant, type Value } from '../value';

import type { Block } from './instant-blocks';
import { EVERY_OPPONENT } from './paired-forms';

const CREATURE = ofType('Creature');
const ARTIFACT = ofType('Artifact');
const UP_TO_ONE = { min: 0, max: 1 };
export const VOID: Condition = { kind: 'voidThisTurn' };
const ZOMBIE_DRUID = creatureToken({
  name: 'Zombie Druid',
  subtypes: ['Zombie', 'Druid'],
  colors: ['B'],
  power: 2,
  toughness: 2,
});

const draw = (n: number): Effect => ({ op: 'draw', count: constant(n) });
const when = (condition: Condition, then: Effect[], otherwise: Effect[] = []): Effect => ({
  op: 'conditionalEffect',
  condition,
  then,
  else: otherwise,
});
const atLeast = (left: Value, n: number): Condition => ({
  kind: 'compareValues',
  left,
  cmp: '>=',
  right: constant(n),
});

export const VOID_TEXT =
  'if a nonland permanent left the battlefield this turn or a spell was warped this turn';

/** "Void — … instead …" (Decode Transmissions): the line before it is what happens otherwise. */
export function parseVoidInstead(body: string, effects: Effect[]): Effect[] | null {
  if (body !== `${VOID_TEXT}, instead you draw two cards and each opponent loses 2 life`)
    return null;
  return [
    when(VOID, [draw(2), { op: 'eachOpponentLosesLife', amount: constant(2) }], effects.splice(0)),
  ];
}

export const RITE_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Hymn of the Faller.
  [new RegExp(`^${VOID_TEXT}, draw another card$`), () => [when(VOID, [draw(1)])]],
  [/^time travel$/, () => [{ op: 'timeTravel' }]],
  // Volcanic Fissure's front.
  [
    /^destroy target land\. its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle\. creatures without flying can't block this turn$/,
    (_m, slot) => [
      {
        op: 'removeTargetAndControllerMaySearchBasicLand',
        target: slot({ kind: 'land' }),
        action: 'destroy',
        entersTapped: true,
      },
      {
        op: 'cantBlockThisTurnRule',
        selector: allOf(CREATURE, not({ kind: 'hasKeyword', keyword: 'flying' })),
      },
    ],
  ],
  // Ignite the Future.
  [
    /^exile the top three cards of your library\. until the end of your next turn, you may play those cards\. if this spell was cast from a graveyard, you may play cards this way without paying their mana costs$/,
    () => {
      const exile = (free: boolean): Effect => ({
        op: 'exileTopsForPlay',
        count: constant(3),
        playUntil: 'endOfYourNextTurn',
        ...(free ? { free: true as const } : {}),
      });
      return [when({ kind: 'castFromGraveyard' }, [exile(true)], [exile(false)])];
    },
  ],
  // Forth Eorlingas!: one trigger however many players the creatures damage together.
  [
    /^(whenever one or more creatures you control deal combat damage to one or more players this turn, you become the monarch)$/,
    (m) => [
      {
        op: 'thisTurnAbility',
        abilities: [
          {
            kind: 'triggered',
            trigger: {
              when: 'dealsCombatDamageToPlayer',
              subject: { kind: 'permanent', selector: allOf(YOURS, CREATURE) },
              aggregate: true,
            },
            targets: [],
            effects: [{ op: 'becomeMonarch' }],
            description: `W${(m[1] as string).slice(1)}.`,
          },
        ],
      },
    ],
  ],
  // Welcome the Dead.
  [
    /^draw two cards, then discard a card and you lose 2 life\. create x tapped 2\/2 black zombie druid creature tokens, where x is the number of cards that were put into your graveyard from your hand or library this turn$/,
    () => [
      draw(2),
      { op: 'discard', count: constant(1) },
      { op: 'loseLife', amount: constant(2) },
      {
        op: 'createToken',
        spec: ZOMBIE_DRUID,
        count: { kind: 'turnTally', tally: 'cardsToYourGraveyard' },
        tapped: true,
      },
    ],
  ],
  // Don't Move.
  [
    /^destroy all tapped creatures\. until your next turn, whenever a creature becomes tapped, destroy it$/,
    () => [
      { op: 'destroyEach', selector: allOf(CREATURE, { kind: 'tapped' }) },
      {
        op: 'thisTurnAbility',
        untilYourNextTurn: true,
        abilities: [
          {
            kind: 'triggered',
            trigger: { when: 'becomesTapped', subject: { kind: 'permanent', selector: CREATURE } },
            targets: [],
            effects: [{ op: 'destroy', target: 'triggerObject' }],
            description: 'Whenever a creature becomes tapped, destroy it.',
          },
        ],
      },
    ],
  ],
  // Foreboding Fruit.
  [
    /^if at least three black mana was spent to cast this spell, create a food token$/,
    () => [
      when(atLeast({ kind: 'blackManaSpent' }, 3), [
        { op: 'createToken', spec: FOOD, count: constant(1) },
      ]),
    ],
  ],
  // Cataclysmic Prospecting.
  [
    /^~ deals x damage to each creature\. for each mana from a desert spent to cast this spell, create a tapped treasure token$/,
    () => [
      { op: 'damageEach', selector: CREATURE, amount: { kind: 'xValue' } },
      { op: 'createToken', spec: TREASURE, count: { kind: 'desertManaSpent' }, tapped: true },
    ],
  ],
  // Breaking of the Fellowship.
  [
    /^target creature an opponent controls deals damage equal to its power to another target creature that player controls\. the ring tempts you$/,
    (_m, slot) => {
      const source = slot({ kind: 'creature', controller: 'opponent' });
      const target = slot({
        kind: 'creature',
        differentFromSlots: [source],
        relatedTo: { slot: source, how: 'sameController' },
      });
      return [
        {
          op: 'dealDamage',
          target,
          amount: { kind: 'powerOfTarget', target: source },
          source,
        },
        { op: 'ringTemptsYou' },
      ];
    },
  ],
  // Rhino's Rampage.
  [
    /^target creature you control gets \+1\/\+0 until end of turn\. it fights target creature an opponent controls\. when excess damage is dealt to the creature an opponent controls this way, (destroy up to one target noncreature artifact with mana value 3 or less)$/,
    (m, slot) => {
      const first = slot({ kind: 'creature', controller: 'you' });
      const second = slot({ kind: 'creature', controller: 'opponent' });
      const cheap: Selector = { kind: 'manaValueAtMost', n: 3 };
      return [
        { op: 'pumpUntilEot', target: first, power: 1, toughness: 0 },
        {
          op: 'fightForExcess',
          first,
          second,
          then: {
            kind: 'triggered',
            targets: [
              {
                kind: 'permanent',
                count: UP_TO_ONE,
                filter: allOf(ARTIFACT, not(CREATURE), cheap),
              },
            ],
            effects: [{ op: 'destroyEachChosen', targetSlot: 0 }],
            description: `When excess damage is dealt this way, ${m[1] as string}.`,
          },
        },
      ];
    },
  ],
  // Chaotic Transformation.
  [
    /^exile up to one target artifact, up to one target creature, up to one target enchantment, up to one target planeswalker, and\/or up to one target land\. for each permanent exiled this way, its controller reveals cards from the top of their library until they reveal a card that shares a card type with it, puts that card onto the battlefield, then shuffles$/,
    (_m, slot) => {
      const kinds = ['artifact', 'creature', 'enchantment', 'planeswalker', 'land'] as const;
      const [targetSlot] = kinds.map((kind) => slot({ kind, count: UP_TO_ONE }));
      return [
        {
          op: 'exileForLibraryKin',
          targetSlot: targetSlot as number,
          slotsInARow: kinds.length,
        },
      ];
    },
  ],
  // March from Velis Vel.
  [
    /^choose a nonbasic land type\. each land you control of that type becomes a copy of target creature you control until end of turn and gains haste until end of turn$/,
    (_m, slot) => [
      { op: 'copyOntoLandsOfType', target: slot({ kind: 'creature', controller: 'you' }) },
    ],
  ],
  // Hide in Plain Sight.
  [
    /^look at the top five cards of your library, cloak two of them, and put the rest on the bottom of your library in a random order$/,
    () => [{ op: 'cloakChosenFromTop', look: 5, count: 2 }],
  ],
  // Ghastly Conscription.
  [
    /^exile all creature cards from target player's graveyard in a face-down pile, shuffle that pile, then manifest those cards$/,
    (_m, slot) => [{ op: 'manifestGraveyardPile', target: slot({ kind: 'player' }) }],
  ],
  // Anzrag's Rampage.
  [
    /^destroy all artifacts you don't control, then exile the top x cards of your library, where x is the number of artifacts that were put into graveyards from the battlefield this turn\. you may put a creature card exiled this way onto the battlefield\. it gains haste\. return it to your hand at the beginning of the next end step$/,
    () => [
      { op: 'destroyEach', selector: allOf(ARTIFACT, not(YOURS)) },
      { op: 'topCreatureForTheTurn', count: { kind: 'turnTally', tally: 'artifactsToGraveyards' } },
    ],
  ],
  // Blatant Thievery.
  [
    /^for each opponent, gain control of target permanent that player controls$/,
    (_m, slot) => [
      {
        op: 'gainControlEachChosen',
        targetSlot: slot({
          kind: 'permanent',
          controller: 'opponent',
          count: { min: 0, max: EVERY_OPPONENT },
          differentControllers: true,
          oneFromEach: true,
        }),
      },
    ],
  ],
];
