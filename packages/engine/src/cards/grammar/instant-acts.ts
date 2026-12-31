/**
 * More whole instant texts, read like the ones in instant-blocks.ts: what a player does with cards
 * exiled one by one (Tainted Pact), with mana that comes later (Plasm Capture), with counters just
 * placed (Ripples of Potential) or with another target's Equipment (Fiery Annihilation).
 */
import type { Effect } from '../ability';
import { allOf, NONLAND, ofSubtype, ofType, YOURS, type Selector } from '../selector';
import { counterSpellTarget } from '../target-builders';
import { MUTAGEN } from '../tokens';
import { constant, type Value } from '../value';

import type { Block } from './instant-blocks';

const X: Value = { kind: 'xValue' };
const CREATURE = ofType('Creature');

const hexproofAndIndestructible = (selector: Selector): Effect[] => [
  { op: 'grantKeywordEachUntilEot', selector, keyword: 'hexproof' },
  { op: 'grantKeywordEachUntilEot', selector, keyword: 'indestructible' },
];

export const ACT_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Bioshift.
  [
    /^move any number of \+1\/\+1 counters from target creature onto another target creature with the same controller$/,
    (_m, slot) => {
      const from = slot({ kind: 'creature' });
      const to = slot({
        kind: 'creature',
        differentFromSlots: [from],
        relatedTo: { slot: from, how: 'sameController' },
      });
      return [{ op: 'moveAnyNumberOfCounters', from, to, counter: '+1/+1' }];
    },
  ],
  // Faerie Fencing.
  [
    /^target creature gets -x\/-x until end of turn\. that creature gets an additional -(\d+)\/-(\d+) until end of turn if you controlled an? (faerie) as you cast this spell$/,
    (m, slot) => {
      const target = slot({ kind: 'creature' });
      const type = m[3] as string;
      return [
        {
          op: 'pumpUntilEot',
          target,
          power: { kind: 'negate', of: X },
          toughness: { kind: 'negate', of: X },
        },
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'controlledAsYouCast',
            selector: ofSubtype(type[0]!.toUpperCase() + type.slice(1)),
          },
          then: [{ op: 'pumpUntilEot', target, power: -Number(m[1]), toughness: -Number(m[2]) }],
          else: [],
        },
      ];
    },
  ],
  // Fiery Annihilation.
  [
    /^~ deals (\d+) damage to target creature\. exile up to one target equipment attached to that creature\. if that creature would die this turn, exile it instead$/,
    (m, slot) => {
      const target = slot({ kind: 'creature' });
      const targetSlot = slot({
        kind: 'permanent',
        filter: ofSubtype('Equipment'),
        count: { min: 0, max: 1 },
        relatedTo: { slot: target, how: 'attached' },
      });
      return [
        { op: 'dealDamage', target, amount: constant(Number(m[1])) },
        { op: 'exileEachChosen', targetSlot },
        { op: 'exileIfWouldDieThisTurn', target },
      ];
    },
  ],
  // Earthshape.
  [
    /^earthbend (\d+)\. then each creature you control with power less than or equal to that land's power gains hexproof and indestructible until end of turn\. you gain hexproof until end of turn$/,
    (m, slot) => {
      const target = slot({ kind: 'land', controller: 'you' });
      return [
        { op: 'earthbend', target, count: constant(Number(m[1])) },
        {
          op: 'lockXThen',
          x: { kind: 'powerOfTarget', target },
          then: hexproofAndIndestructible(allOf(YOURS, CREATURE, { kind: 'powerAtMostX' })),
        },
        { op: 'controllerHexproofUntilEot' },
      ];
    },
  ],
  // Release to the Wind.
  [
    /^exile target nonland permanent\. for as long as that card remains exiled, its owner may cast it without paying its mana cost$/,
    (_m, slot) => [
      {
        op: 'exileForOwnerToPlay',
        target: slot({ kind: 'permanent', filter: NONLAND }),
        free: true,
      },
    ],
  ],
  // Soul Partition.
  [
    /^exile target nonland permanent\. for as long as that card remains exiled, its owner may play it\. a spell cast by an opponent this way costs \{(\d+)\} more to cast$/,
    (m, slot) => [
      {
        op: 'exileForOwnerToPlay',
        target: slot({ kind: 'permanent', filter: NONLAND }),
        opponentsPayMore: Number(m[1]),
      },
    ],
  ],
  // Everybody Lives!
  [
    /^all creatures gain hexproof and indestructible until end of turn\. players gain hexproof until end of turn\. players can't lose life this turn and players can't lose the game or win the game this turn$/,
    () => [
      ...hexproofAndIndestructible(CREATURE),
      { op: 'controllerHexproofUntilEot', everyone: true },
      {
        op: 'thisTurnAbility',
        abilities: [],
        ruleStatics: [
          { kind: 'cantLoseLife' },
          ...(['you', 'opponents'] as const).flatMap((who) =>
            (['lose', 'win'] as const).map((cant) => ({
              kind: 'gameOutcomeRestriction' as const,
              who,
              cant,
            })),
          ),
        ],
      },
    ],
  ],
  // Semester's End.
  [
    /^exile any number of target creatures and\/or planeswalkers you control\. at the beginning of the next end step, return each of them to the battlefield under its owner's control\. each of them enters with an additional \+1\/\+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker$/,
    (_m, slot) => [
      {
        op: 'exileEachChosenReturnStronger',
        targetSlot: slot({
          kind: 'permanent',
          controller: 'you',
          filter: { kind: 'anyOf', of: [CREATURE, ofType('Planeswalker')] },
          count: { min: 0, max: Infinity },
        }),
      },
    ],
  ],
  // Plasm Capture.
  [
    /^counter target spell\. at the beginning of your next first main phase, add x mana in any combination of colors, where x is that spell's mana value$/,
    (_m, slot) => {
      const target = slot(counterSpellTarget());
      return [
        {
          op: 'lockXThen',
          x: { kind: 'manaValueOfTarget', target },
          then: [
            { op: 'counter', target },
            { op: 'addManaAtNextMain', amount: X, colors: 'any', firstMain: true },
          ],
        },
      ];
    },
  ],
  // Scattering Stroke.
  [
    /^counter target spell\. clash with an opponent[.;,] if you win, at the beginning of your next main phase, you may add an amount of \{c\} equal to that spell's mana value$/,
    (_m, slot) => {
      const target = slot(counterSpellTarget());
      return [
        {
          op: 'lockXThen',
          x: { kind: 'manaValueOfTarget', target },
          then: [
            { op: 'counter', target },
            {
              op: 'clash',
              win: [{ op: 'addManaAtNextMain', amount: X, colors: 'colorless', optional: true }],
            },
          ],
        },
      ];
    },
  ],
  // Read the Runes.
  [
    /^draw x cards\. for each card drawn this way, discard a card unless you sacrifice a permanent$/,
    () => [
      {
        op: 'drawThenEach',
        count: X,
        then: [
          {
            op: 'maySacrificeElse',
            selector: YOURS,
            count: 1,
            then: [],
            otherwise: [{ op: 'discard', count: 1 }],
          },
        ],
      },
    ],
  ],
  // Siphon Insight.
  [
    /^look at the top two cards of target opponent's library\. exile one of them face down and put the other on the bottom of that library\. you may play the exiled card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast that spell$/,
    (_m, slot) => [
      {
        op: 'exileFaceDownPlayable',
        library: slot({ kind: 'player', controller: 'opponent' }),
        from: { look: 2, rest: 'bottomRandom' },
        castOnly: false,
        anyType: false,
        anyColor: true,
      },
    ],
  ],
  // Ripples of Potential.
  [
    /^proliferate, then choose any number of permanents you control that had a counter put on them this way\. those permanents phase out$/,
    () => [{ op: 'proliferate', mayPhaseOut: true }],
  ],
  // Tainted Pact.
  [
    /^exile the top card of your library\. you may put that card into your hand unless it has the same name as another card exiled this way\. repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first$/,
    () => [{ op: 'repeatProcess', loop: 'exileUntilTakenOrNamesakes' }],
  ],
  // Lim-Dûl's Vault.
  [
    /^look at the top five cards of your library\. as many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library\. then shuffle and put the last cards you looked at this way on top in any order$/,
    () => [{ op: 'repeatProcess', loop: 'payLifeToLookDeeper' }],
  ],
  // Change of Plans.
  [
    /^each of x target creatures you control connive\. you may have any number of them phase out$/,
    (_m, slot) => {
      const targetSlot = slot({
        kind: 'creature',
        controller: 'you',
        count: { min: 0, max: Infinity },
        xTargets: 'exactly',
      });
      return [
        { op: 'conniveEachChosen', targetSlot },
        { op: 'phaseOutAnyOfChosen', targetSlot },
      ];
    },
  ],
  // Shellshock.
  [
    /^for each opponent, choose up to one target creature that player controls\. ~ deals x damage to each of those creatures\. you create a mutagen token for each creature dealt damage this way$/,
    (_m, slot) => [
      {
        op: 'damageEachChosenThen',
        targetSlot: slot({
          kind: 'creature',
          controller: 'opponent',
          differentControllers: true,
          count: { min: 0, max: Infinity },
        }),
        amount: X,
        then: [{ op: 'createToken', spec: MUTAGEN, count: constant(1) }],
      },
    ],
  ],
  // Armed and Armored.
  [
    /^vehicles you control become artifact creatures until end of turn\. choose a dwarf you control\. attach any number of equipment you control to it$/,
    () => [
      {
        op: 'changeCharacteristics',
        selector: allOf(YOURS, ofSubtype('Vehicle')),
        changes: [{ op: { layer: 4, addTypes: ['Artifact', 'Creature'] } }],
      },
      {
        op: 'chooseThen',
        selector: allOf(YOURS, ofSubtype('Dwarf')),
        then: [
          {
            op: 'attachAnyNumberTo',
            selector: allOf(YOURS, ofSubtype('Equipment')),
            target: 'triggerObject',
          },
        ],
      },
    ],
  ],
  // Trickbind.
  [
    /^counter target activated or triggered ability\. if a permanent's ability is countered this way, activated abilities of that permanent can't be activated this turn$/,
    (_m, slot) => [
      {
        op: 'counter',
        target: slot({ kind: 'stackObject', stackKind: 'ability' }),
        silencesPermanent: true,
      },
    ],
  ],
  // Signal the Clans.
  [
    /^search your library for three creature cards and reveal them\. if you reveal three cards with different names, choose one of them at random and put that card into your hand\. shuffle the rest into your library$/,
    () => [{ op: 'searchDifferentNamesAtRandom', filter: CREATURE, count: 3 }],
  ],
];
