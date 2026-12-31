/**
 * A fifth set of one-off triggered abilities read whole, after `trigger-deeds.ts`: "that player
 * guesses whether the card's mana value is greater than 4" (Master of Predicaments), "choose any
 * number of creatures with different powers" (Sigarda's Vanguard). Every reading covers the whole
 * body, or none of it.
 */

import type { TargetSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, not, ofSubtype, ofSupertype, ofType, YOURS } from '../selector';
import { creatureToken } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const PLUS = '+1/+1';

const MOOGLE_1_2_LIFELINK = creatureToken({
  name: 'Moogle',
  subtypes: ['Moogle'],
  colors: ['W'],
  power: 1,
  toughness: 2,
  keywords: ['lifelink'],
});

/** "When ~ enters during the declare attackers step, …" (Portal Mage). */
export function parseTriggerGambitHead(
  line: string,
): (EventHead & { implicitCondition?: Condition }) | null {
  const during = line.match(
    /^when (?:~|this creature|this artifact) enters during the declare attackers step, (.*)$/,
  );
  if (during === null) return null;
  return {
    heads: [{ when: 'enters', subject: { kind: 'self' } }],
    body: during[1] as string,
    implicitCondition: { kind: 'duringStep', step: 'declareAttackers' },
  };
}

const every = (r: Reading, test: (head: TriggerHead) => boolean): boolean => r.heads.every(test);
const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const watchesOne = (head: TriggerHead): boolean =>
  'subject' in head && head.subject.kind === 'permanent' && head.aggregate === undefined;
const hitsPlayer = (r: Reading): boolean =>
  every(r, (head) => head.when === 'dealsCombatDamageToPlayer');
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;

/** Life, damage, and what another player guesses, gives up or chooses. */
function wagerBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
      "draw cards equal to the number of cards in that player's hand minus the number of cards in your hand. if you didn't draw cards this way, you may put a creature card from your hand onto the battlefield" &&
    every(r, (head) => head.when === 'attacks' && isSelf(head))
  )
    return [
      {
        op: 'drawHandDifferenceElse',
        otherwise: [{ op: 'handToBattlefield', filter: CREATURE, count: 'one' }],
      },
    ];
  if (
    body ===
    'sacrifice it unless you sacrifice any number of creatures with total power 12 or greater'
  )
    return [{ op: 'sacrificeUnlessTotalPower', atLeast: 12 }];
  if (
    body ===
    "exile the top card of your library. target opponent loses life equal to its mana value. if it's an instant or sorcery card, you may cast it without paying its mana cost"
  )
    return [
      {
        op: 'exileTopDrainThenCast',
        target: slot(r, { kind: 'player', controller: 'opponent' }),
        filter: anyOf(ofType('Instant'), ofType('Sorcery')),
      },
    ];
  if (
    body ===
    'you may exchange life totals with target opponent. if you lost life this way, draw that many cards'
  )
    return {
      optional: true,
      effects: [
        {
          op: 'exchangeLifeThenDrawLost',
          target: slot(r, { kind: 'player', controller: 'opponent' }),
        },
      ],
    };
  if (
    body ===
      'you may reveal your hand. if cards with at least six different mana values are revealed this way, that player loses the game' &&
    every(r, (head) => 'subject' in head && isSelf(head))
  )
    return { optional: true, effects: [{ op: 'revealHandThenLose', different: 6 }] };
  if (
    /^look at the top two cards of your library, put them back in any order, then choose land or nonland\. an opponent guesses whether the top card of your library is the chosen kind\. reveal that card\. if they guessed right, remove ~ from combat\. otherwise, you draw a card and ~ can't be blocked this turn$/.test(
      body,
    )
  )
    return [{ op: 'lookAtTopN', count: 2, rest: 'topAnyOrder' }, { op: 'guessTopKind' }];
  if (
    body ===
      "choose a card in your hand. that player guesses whether the card's mana value is greater than 4. if the player guessed wrong, you may cast the card without paying its mana cost" &&
    hitsPlayer(r)
  )
    return [{ op: 'guessHandManaValueThenCast', over: 4 }];
  if (
    body ===
      "that player reveals a card at random from their hand. if it's a land card, the player puts it onto the battlefield. otherwise, the player casts it without paying its mana cost if able" &&
    every(r, (head) => !('subject' in head) || !isSelf(head))
  )
    return [{ op: 'eventPlayerUsesRandomCard' }];
  if (
    body ===
    'each player secretly votes for a player, then those votes are revealed. each player draws a card for each vote they received. each player who received no votes may put a permanent card from their hand onto the battlefield'
  )
    return [{ op: 'secretVoteForPlayers' }];
  if (
    body ===
    'target enchantment deals damage equal to its mana value to its controller unless that player sacrifices it'
  )
    return [
      {
        op: 'damageControllerUnlessSacrificed',
        target: slot(r, { kind: 'permanent', filter: ofType('Enchantment') }),
      },
    ];
  if (
    body ===
    'each player may discard a card. each player who discarded a card this way draws a card. if a creature card was discarded this way, you create a 1/2 white moogle creature token with lifelink. then if a noncreature card was discarded this way, put a +1/+1 counter on each moogle you control'
  )
    return [
      {
        op: 'eachMayDiscardThenDraw',
        ifCreature: [{ op: 'createToken', spec: MOOGLE_1_2_LIFELINK, count: constant(1) }],
        ifOther: [
          {
            op: 'putCountersEach',
            selector: allOf(ofSubtype('Moogle'), YOURS),
            counter: PLUS,
            count: constant(1),
          },
        ],
      },
    ];
  const spare = body.match(
    /^each opponent may (?:sacrifice (?<some>a nonland permanent) of their choice or discard a card\. then ~ deals damage equal to its power to each opponent who didn't sacrifice a permanent or discard a card this way|discard a card or sacrifice (?<any>a permanent) of their choice\. (?:~|[a-z'-]+) deals 3 damage to each opponent who didn't)$/,
  );
  if (spare !== null) {
    const nonland = spare.groups?.['some'] !== undefined;
    const amount: Value = nonland ? { kind: 'powerOfSource' } : constant(3);
    return [
      {
        op: 'playersMayAvoid',
        ways: [{ how: 'sacrifice', filter: nonland ? not(LAND) : allOf() }, { how: 'discard' }],
        damagesRest: amount,
      },
    ];
  }
  if (
    body ===
    'sacrifice ~ unless you discard a card. when you discard a card this way, destroy target nonland permanent an opponent controls with mana value less than or equal to the mana value of the discarded card'
  )
    return [{ op: 'sacrificeUnlessDiscardThenDestroy' }];
  return null;
}

/** Cards found, revealed or exiled from a library. */
function libraryBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    'choose an opponent who controls more lands than you. search your library for a number of plains cards equal to the difference, reveal those cards, put one of them onto the battlefield tapped and the rest into your hand, then shuffle'
  )
    return [{ op: 'searchDifferenceInLands', filter: ofSubtype('Plains') }];
  if (
    body ===
    'mill three cards. then if your library has no cards in it, exile ~ and put five cards from your graveyard on top of your library in any order'
  )
    return [
      { op: 'mill', count: constant(3) },
      { op: 'restockEmptyLibrary', count: 5 },
    ];
  if (
    body ===
    'reveal the top card of your library. if a creature card is revealed this way, you may have creatures you control other than ~ become copies of that card until end of turn. you may put that card on the bottom of your library'
  )
    return [{ op: 'revealTopThenCopy', becomers: allOf(CREATURE, YOURS, { kind: 'other' }) }];
  if (
    body ===
    'you may reveal the top card of your library. if you reveal a creature card this way, ~ becomes a copy of that card until end of turn, except it has flying'
  )
    return [{ op: 'revealTopThenCopy' }];
  if (
    body ===
    'each player mills three cards. you may exile a creature card from among the cards milled this way. if you do, ~ becomes a copy of that card, except it has this ability'
  )
    return [{ op: 'millEachThenCopySource', count: 3, hasThisAbility: true }];
  if (
    body ===
    "you may search your library for a basic land card and put it onto the battlefield tapped. if you search your library this way, put ~ on the bottom of its owner's library, then shuffle"
  )
    return [{ op: 'searchThenTuckSource', filter: allOf(ofSupertype('Basic'), LAND) }];
  if (
    body ===
    'exile the top card of your library. you may play that card until you exile another card with ~'
  )
    return [{ op: 'exileTopPlayableUntilNext' }];
  if (
    body ===
    "you may search your library for a curse card that doesn't have the same name as a curse attached to enchanted player, put it onto the battlefield attached to that player, then shuffle"
  )
    return [{ op: 'searchCurseOntoEnchantedPlayer' }];
  if (
    body ===
      "look at the top x cards of your library, where x is that creature's mana value. you may reveal a creature card that doesn't share a creature type with a creature you control from among those cards and put it into your hand. put the rest on the bottom of your library in a random order" &&
    every(r, (head) => head.when === 'enters')
  )
    return [{ op: 'lookForKinless', count: { kind: 'manaValueOfTriggerObject' } }];
  if (
    body ===
    'reveal cards from the top of your library until you reveal x permanent cards, where x is the number of colors among permanents you control. put any number of those permanent cards onto the battlefield, then put the rest of the revealed cards on the bottom of your library in a random order'
  )
    return [{ op: 'revealUntilManyMayPut', count: { kind: 'colorsAmongPermanents' } }];
  if (
    body ===
      "each opponent mills x cards. put all creature cards milled this way onto the battlefield face down under your control. they're 2/2 cyberman artifact creatures" &&
    every(r, (head) => head.when === 'enters' && isSelf(head))
  )
    return [
      {
        op: 'opponentsMillThenTake',
        count: { kind: 'xValue' },
        changes: [{ op: { layer: 4, addTypes: ['Artifact'], addSubtypes: ['Cyberman'] } }],
      },
    ];
  if (
    body ===
    'you may look at the top card of your library. if it shares a creature type with ~, you may reveal it. if you do, you may play that card without paying its mana cost'
  )
    return [{ op: 'kinshipPlayTop' }];
  if (
    body ===
    'you may look at the top five cards of your library. if you do, you may put a creature card that shares a creature type with enchanted creature from among them onto the battlefield, then you put the rest of those cards on the bottom of your library in any order'
  )
    return [{ op: 'lookTopPutKindred', count: 5 }];
  if (
    body ===
      'sacrifice it. if you do, reveal cards from the top of your library until you reveal a creature card. hit battlefield. rest shuffle. if that creature is a demon, it deals damage equal to its power to each opponent' &&
    every(r, isSelf)
  )
    return [
      {
        op: 'sacrificeSourceThen',
        then: [{ op: 'revealCreatureThenDamage', damageIf: ofSubtype('Demon') }],
      },
    ];
  if (
    body ===
      "you may put it on the bottom of its owner's library. if you do, reveal cards from the top of your library until you reveal a nonland card. you may cast that card without paying its mana cost. then put all revealed cards not cast this way on the bottom of your library in a random order" &&
    every(r, (head) => head.when === 'castsSpell')
  )
    return [{ op: 'tuckSpellThenRevealFree' }];
  if (
    body ===
      "exile cards equal to its power from the top of its owner's library. you may cast spells from among those cards for as long as they remain exiled, and mana of any type can be spent to cast them" &&
    every(r, (head) => head.when === 'dies')
  )
    return [{ op: 'exileTopsOfOwnerToCast', count: { kind: 'powerOfTriggerObject' } }];
  if (
    body ===
      'you may search your library for a creature card with the same total power and toughness, put it onto the battlefield, then shuffle' &&
    every(r, (head) => head.when === 'enters' && watchesOne(head))
  )
    return [
      {
        op: 'searchSameTotal',
        total: {
          kind: 'sum',
          of: { kind: 'powerOfTriggerObject' },
          addend: { kind: 'toughnessOfTriggerObject' },
        },
      },
    ];
  if (
    body ===
    'reveal the top x cards of your library, where x is its power. put any number of creature and/or vehicle cards with different powers from among them into your hand. put the rest on the bottom of your library in a random order'
  )
    return [
      {
        op: 'revealTopDifferentPowers',
        count: { kind: 'powerOfSource' },
        filter: anyOf(CREATURE, ofSubtype('Vehicle')),
      },
    ];
  if (
    body ===
    'each player chooses a creature type and returns any number of cards of that type from their graveyard to their hand'
  )
    return [{ op: 'playersReturnChosenType' }];
  return null;
}

/** Creatures, counters and combat. */
function boardBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    "you may exile another target nontoken creature. if you do, ~ becomes a copy of that creature until end of turn. return the exiled card to the battlefield under its owner's control at the beginning of the next end step"
  ) {
    const target = slot(r, {
      kind: 'creature',
      filter: allOf({ kind: 'other' }, not({ kind: 'isToken' })),
    });
    return {
      optional: true,
      effects: [
        // Copied as it last was on the battlefield, so before it is exiled.
        { op: 'becomeCopyOf', ref: target, untilEot: true },
        { op: 'exileTargetReturnAtNextEndStep', target, returnUnder: 'owner' },
      ],
    };
  }
  if (
    body ===
    'choose creatures you control one at a time until each creature you control has been chosen. each of those creatures gets +1/+1 until end of turn for each creature chosen before it'
  )
    return [{ op: 'paradePump' }];
  if (
    body ===
    "choose a counter on a permanent you control. put a counter of that kind on target permanent you control if it doesn't have a counter of that kind on it"
  )
    return [
      {
        op: 'copyCounterKindOnto',
        target: slot(r, { kind: 'permanent', controller: 'you' }),
      },
    ];
  if (body === 'you may move any number of +1/+1 counters from ~ onto another target creature')
    return [
      {
        op: 'moveSourceCountersOnto',
        target: slot(r, { kind: 'creature', filter: { kind: 'other' } }),
        counter: PLUS,
      },
    ];
  if (
    body ===
    'tap target creature that player controls and put a stun counter on it. then you may remove up to three stun counters from among all permanents. draw cards equal to the number of stun counters removed this way'
  ) {
    const first = r.say('tap target creature that player controls and put a stun counter on it');
    return first === null
      ? null
      : [...first, { op: 'removeCountersThenDraw', counter: 'stun', max: 3 }];
  }
  if (
    body ===
    'choose any number of creatures with different powers. those creatures gain double strike until end of turn'
  )
    return [{ op: 'chooseDifferentPowers', keyword: 'double strike' }];
  if (body === 'you may reselect which player or permanent target attacking creature is attacking')
    return {
      optional: true,
      effects: [
        {
          op: 'reselectAttacked',
          target: slot(r, { kind: 'creature', filter: { kind: 'combatRole', role: 'attacking' } }),
        },
      ],
    };
  if (
    body ===
    'for each attacking creature, you may reselect which player or permanent that creature is attacking'
  )
    return [{ op: 'reselectAttacked' }];
  return null;
}

export const GAMBIT_BODIES: readonly ((r: Reading) => Result)[] = [
  wagerBodies,
  libraryBodies,
  boardBodies,
];
