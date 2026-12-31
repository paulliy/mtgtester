/**
 * More whole instant texts, read like the ones in instant-blocks.ts: spells that trade creatures,
 * cards, control or a lost game for something else.
 */
import { allOf, anyOf, IS_TOKEN, not, ofSubtype, ofType, YOURS, type Selector } from '../selector';
import { constant } from '../value';
import { PERMANENT_CARD_TYPES } from '../definition';
import type { Block } from './instant-blocks';
import { parseAmount } from './words';

const CREATURE = ofType('Creature');
const YOUR_CREATURES = allOf(YOURS, CREATURE);
const PERMANENT_CARD: Selector = anyOf(...PERMANENT_CARD_TYPES.map((type) => ofType(type)));
const ANY_NUMBER = { min: 0, max: Infinity };

export const TRADE_BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Domineering Will.
  [
    /^target player gains control of up to (\w+) target nonattacking creatures until end of turn\. untap those creatures\. they block this turn if able$/,
    (m, slot) => {
      const max = parseAmount(m[1] as string);
      if (max === null) return null;
      const newController = slot({ kind: 'player' });
      const targetSlot = slot({
        kind: 'creature',
        filter: not({ kind: 'combatRole', role: 'attacking' }),
        count: { min: 0, max },
      });
      return [
        {
          op: 'gainControlEachChosen',
          targetSlot,
          duration: 'untilEndOfTurn',
          untap: true,
          newController,
          mustBlock: true,
        },
      ];
    },
  ],
  // This Is How It Ends.
  [
    /^target creature's owner shuffles it into their library, then faces a villainous choice — they lose (\d+) life, or they shuffle another creature they own into their library$/,
    (m, slot) => [
      {
        op: 'shuffleTargetIntoLibrary',
        target: slot({ kind: 'creature' }),
        ownerThen: [
          {
            op: 'villainousChoice',
            target: 'eventPlayer',
            options: [
              {
                description: `Lose ${m[1]} life`,
                effects: [
                  { op: 'loseLifeTarget', target: 'eventPlayer', amount: constant(Number(m[1])) },
                ],
              },
              {
                description: 'Shuffle another creature you own into your library',
                effects: [{ op: 'eventPlayerShufflesOwnCreature' }],
              },
            ],
          },
        ],
      },
    ],
  ],
  // Chaos Mutation.
  [
    /^exile any number of target creatures controlled by different players\. for each creature exiled this way, its controller reveals cards from the top of their library until they reveal a creature card; hit battlefield; rest bottom random$/,
    (_m, slot) => [
      {
        op: 'swapForRevealed',
        targetSlot: slot({ kind: 'creature', count: ANY_NUMBER, differentControllers: true }),
        how: 'exile',
        find: CREATURE,
      },
    ],
  ],
  // Wild Magic Surge.
  [
    /^destroy target permanent an opponent controls\. its controller reveals cards from the top of their library until they reveal a permanent card that shares a card type with that permanent; hit battlefield; rest bottom random$/,
    (_m, slot) => [
      {
        op: 'swapForRevealed',
        target: slot({ kind: 'permanent', controller: 'opponent' }),
        how: 'destroy',
        find: PERMANENT_CARD,
        sharesCardType: true,
      },
    ],
  ],
  // Synthetic Destiny.
  [
    /^exile all creatures you control\. at the beginning of the next end step, reveal cards from the top of your library until you reveal that many creature cards; hit battlefield; rest shuffle$/,
    () => [{ op: 'exileEachRevealLater', selector: YOUR_CREATURES, find: CREATURE }],
  ],
  // Stunning Reversal.
  [
    /^the next time you would lose the game this turn, instead draw (\w+) cards and your life total becomes (\d+)$/,
    (m) => {
      const draw = parseAmount(m[1] as string);
      return draw === null
        ? null
        : [{ op: 'replaceNextGameLoss', draw, becomesLife: Number(m[2]) }];
    },
  ],
  // Fleeting Reflection.
  [
    /^target creature you control gains hexproof until end of turn\. untap that creature\. until end of turn, it becomes a copy of up to one other target creature$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', controller: 'you' });
      const targetSlot = slot({
        kind: 'creature',
        differentFromSlots: [target],
        count: { min: 0, max: 1 },
      });
      return [
        { op: 'grantKeywordUntilEot', target, keyword: 'hexproof' },
        { op: 'untapTarget', target },
        {
          op: 'forEachChosen',
          targetSlot,
          then: [{ op: 'becomeCopyOfTarget', target, ref: 'triggerObject', untilEot: true }],
        },
      ];
    },
  ],
  // Pair o' Dice Lost.
  [
    /^roll (\w+) six-sided dice\. return any number of cards with total mana value x or less from your graveyard to your hand, where x is the total of those results\. exile ~$/,
    (m) => {
      const dice = parseAmount(m[1] as string);
      return dice === null
        ? null
        : [{ op: 'rollToReturnCards', dice, sides: 6 }, { op: 'resolvingSpellExile' }];
    },
  ],
  // Showstopping Surprise.
  [
    /^choose target creature you control\. turn it face up if it's face down\. then it deals damage equal to its power to each other creature$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', controller: 'you' });
      return [
        { op: 'turnTargetFaceUp', target },
        {
          op: 'damageEach',
          selector: CREATURE,
          amount: { kind: 'powerOfTarget', target },
          source: target,
          exceptTarget: target,
        },
      ];
    },
  ],
  // Rescue from the Underworld.
  [
    /^choose target creature card in your graveyard\. return that card and the sacrificed card to the battlefield under your control at the beginning of your next upkeep\. exile ~$/,
    (_m, slot) => [
      {
        op: 'returnWithCostCardAtUpkeep',
        target: slot({ kind: 'cardInGraveyard', filter: CREATURE }),
      },
      { op: 'resolvingSpellExile' },
    ],
  ],
  // Fumble.
  [
    /^return target creature to its owner's hand\. gain control of all auras and equipment that were attached to it, then attach them to another creature$/,
    (_m, slot) => [{ op: 'bounceKeepingAttachments', target: slot({ kind: 'creature' }) }],
  ],
  // Hostile Negotiations.
  [
    /^exile the top (\w+) cards of your library in a face-down pile, then exile the top \1 cards of your library in another face-down pile\. look at the cards in each pile, then turn a pile of your choice face up\. an opponent chooses one of those piles\. put that pile into your hand and the other into your graveyard\. you lose (\d+) life$/,
    (m) => {
      const count = parseAmount(m[1] as string);
      return count === null
        ? null
        : [
            { op: 'twoFaceDownPiles', count },
            { op: 'loseLife', amount: constant(Number(m[2])) },
          ];
    },
  ],
  // Trap the Trespassers.
  [
    /^each player secretly votes for a creature you don't control, then those votes are revealed\. for each creature with one or more votes, put that many stun counters on it, then tap it$/,
    () => [{ op: 'secretVoteToStun', selector: allOf(CREATURE, not(YOURS)) }],
  ],
  // Inventory Management.
  [
    /^for each aura and equipment you control, you may attach it to a creature you control$/,
    () => [
      {
        op: 'mayAttachEach',
        selector: allOf(YOURS, anyOf(ofSubtype('Aura'), ofSubtype('Equipment'))),
        hosts: YOUR_CREATURES,
      },
    ],
  ],
  // Invoke Calamity.
  [
    /^you may cast up to (\w+) instant and\/or sorcery spells with total mana value (\d+) or less from your graveyard and\/or hand without paying their mana costs\. if those spells would be put into your graveyard, exile them instead\. exile ~$/,
    (m) => {
      const most = parseAmount(m[1] as string);
      return most === null
        ? null
        : [
            {
              op: 'castSeveralFree',
              most,
              totalManaValue: Number(m[2]),
              filter: anyOf(ofType('Instant'), ofType('Sorcery')),
            },
            { op: 'resolvingSpellExile' },
          ];
    },
  ],
  // Aurelia's Fury.
  [
    /^~ deals x damage divided as you choose among any number of targets\. tap each creature dealt damage this way\. players dealt damage this way can't cast noncreature spells this turn$/,
    (_m, slot) => [
      {
        op: 'dealDamageDivided',
        targetSlot: slot({ kind: 'anyTarget', count: ANY_NUMBER }),
        total: { kind: 'xValue' },
        stunsDamaged: true,
      },
    ],
  ],
  // Unexplained Absence.
  [
    /^for each player, exile up to one target nonland permanent that player controls\. for each permanent exiled this way, its controller cloaks the top card of their library$/,
    (_m, slot) => [
      {
        op: 'exileEachChosenCloakTops',
        targetSlot: slot({
          kind: 'nonlandPermanent',
          count: ANY_NUMBER,
          differentControllers: true,
        }),
      },
    ],
  ],
  // Become Anonymous.
  [
    /^exile target nontoken creature you own and the top (\w+) cards of your library in a face-down pile, shuffle that pile, then cloak those cards\. they enter tapped$/,
    (m, slot) => {
      const count = parseAmount(m[1] as string);
      return count === null
        ? null
        : [
            {
              op: 'cloakTargetAmongTops',
              target: slot({
                kind: 'creature',
                filter: allOf(not(IS_TOKEN), { kind: 'owner', who: 'you' }),
              }),
              count,
            },
          ];
    },
  ],
];
