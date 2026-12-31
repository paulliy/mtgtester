/**
 * Whole activated-ability texts whose sentences refer to each other: "the sacrificed creature"
 * (Cleaver Skaab), "the discarded card" (Moria Scavenger), "that player's graveyard" (Goblin
 * Welder), "if that card is legendary" (Instrument of the Bards). Each is matched whole, so a
 * wording this file doesn't know stays unread.
 */

import type { Color, OracleCard } from '@mtg/shared';
import type { AbilityCost, Effect, TargetSpec } from '../ability';
import type { Condition } from '../condition';
import { LAND_TYPES } from '../creature-types';
import type { RuleStatic } from '../rule-statics';
import {
  allOf,
  anyOf,
  hasCounter,
  IS_TOKEN,
  not,
  ofColor,
  ofSubtype,
  ofSupertype,
  ofType,
  OTHER,
  SELF as THIS,
  YOURS,
  type Selector,
} from '../selector';
import { takesOneObject } from '../source-identity';
import { creatureToken, FAERIE_ROGUE_1_1, TREASURE } from '../tokens';
import { parseManaCost } from '../../mana/cost';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseCounterList } from './counter-lists';
import { FINAL_ACTIVATED } from './final-acts';
import { LOOSE_ACTIVATED } from './loose-ends';
import { ANNOUNCED_X, parseSearchFilter, parseSpellFilter } from './subject';
import { parseAmount } from './words';

const BASIC_LAND_TYPES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
/** Land types other than the five of CR 305.6: Desert, Gate, Locus … */
const HAS_NONBASIC_LAND_TYPE = anyOf(
  ...LAND_TYPES.filter((type) => !BASIC_LAND_TYPES.includes(type)).map(ofSubtype),
);
const ANY_CARD: Selector = { kind: 'allOf', of: [] };
const SHUFFLE: Effect = { op: 'shuffle' };
const SELF = '(?:~|this (?:creature|artifact|land|enchantment))';

/** Pushes a slot and returns its index. */
type Slot = (spec: TargetSpec) => number;

/** What a block reads as: its effects and, when a target's bound is an X, what X is. */
interface BlockReading {
  effects: Effect[];
  targetsX?: Value;
}

type Block = (
  match: RegExpMatchArray,
  slot: Slot,
  card: OracleCard,
) => Effect[] | BlockReading | null;

const whenCostObject = (selector: Selector, then: Effect[], otherwise: Effect[]): Effect => ({
  op: 'conditionalEffect',
  condition: { kind: 'costObjectMatches', selector },
  then,
  else: otherwise,
});

/** A name read off the lowercased line, in the card's own capitals. */
function printedName(name: string, card: OracleCard): string {
  const at = card.oracleText.toLowerCase().indexOf(name);
  return at < 0 ? name : card.oracleText.slice(at, at + name.length);
}

const thisTurn = (rule: RuleStatic): Effect[] => [
  { op: 'thisTurnAbility', abilities: [], ruleStatics: [rule] },
];

/** The instruction needs exactly one object to have paid for the ability. */
function readsCostObject(effects: readonly Effect[]): boolean {
  return effects.some(
    (effect) =>
      effect.op === 'createTokenCopyOfCostObject' ||
      effect.op === 'suspendCostObject' ||
      (effect.op === 'searchLibrary' && effect.sharesCreatureTypeWithCostObject === true) ||
      (effect.op === 'conditionalEffect' && effect.condition.kind === 'costObjectMatches'),
  );
}

const CONSTRUCTS_YOU_CONTROL: Value = {
  kind: 'countPermanents',
  selector: ofSubtype('Construct'),
  scope: 'you',
};

const CREATURE = ofType('Creature');

const BLOCKS: readonly (readonly [RegExp, Block])[] = [
  // Golden Guardian.
  [
    /^~ fights another target creature you control\. when (?:this creature|~) dies this turn, return it to the battlefield transformed under your control$/,
    (_m, slot) => [
      {
        op: 'fight',
        first: 'source',
        second: slot({ kind: 'creature', controller: 'you', filter: OTHER }),
      },
      {
        op: 'registerDelayedTrigger',
        when: 'dies',
        target: 'source',
        sameObject: true,
        expiry: 'cleanup',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [
            { op: 'returnDiedTriggerObject', returnUnder: 'sourceController', transformed: true },
          ],
          description: 'Return it to the battlefield transformed under your control',
        },
      },
    ],
  ],
  // Underdark Rift.
  [
    /^roll a d(\d+)\. put target artifact, creature, or planeswalker into its owner's library just beneath the top x cards of that library, where x is the result$/,
    (m, slot) => [
      { op: 'rollDie', sides: Number(m[1]) },
      {
        op: 'putBeneathLibraryTop',
        target: slot({
          kind: 'permanent',
          filter: anyOf(ofType('Artifact'), CREATURE, ofType('Planeswalker')),
        }),
        above: { kind: 'dieRolled' },
      },
    ],
  ],
  // Gogo, Master of Mimicry.
  [
    /^copy target activated or triggered ability you control x times(?:\. you may choose new targets for the copies|, choosing new targets for the copies)$/,
    (_m, slot) => [
      {
        op: 'copyTargetAbility',
        target: slot({ kind: 'stackObject', controller: 'you', stackKind: 'ability' }),
        count: { kind: 'xValue' },
        newTargets: true,
      },
    ],
  ],
  // Zack Fair.
  [
    /^target creature you control gains indestructible until end of turn\. put ~'s counters on that creature and attach an equipment that was attached to ~ to that creature$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', controller: 'you' });
      return [
        { op: 'grantKeywordUntilEot', target, keyword: 'indestructible' },
        { op: 'passOnCountersAndEquipment', target },
      ];
    },
  ],
  // Gilraen, Dúnedain Protector.
  [
    /^exile another target creature you control\. you may return that card to the battlefield under its owner's control\. if you don't, at the beginning of the next end step, return that card to the battlefield under its owner's control with a vigilance counter and a lifelink counter on it$/,
    (_m, slot) => [
      {
        op: 'exileThenReturnNowOrLater',
        target: slot({ kind: 'creature', controller: 'you', filter: OTHER }),
        laterCounters: ['vigilance', 'lifelink'],
      },
    ],
  ],
  // Eladamri, Korvecdal.
  [
    /^reveal a card from your hand or the top card of your library\. if you reveal a creature card this way, put it onto the battlefield$/,
    () => [{ op: 'revealOneToBattlefield', cardType: 'Creature' }],
  ],
  // Hidetsugu, Devouring Chaos.
  [
    /^exile the top card of your library\. you may play that card this turn\. when you exile a nonland card this way, ~ deals damage equal to the exiled card's mana value to any target$/,
    () => [
      {
        op: 'exileTopNPlayableUntilEot',
        count: constant(1),
        ifExiled: [
          {
            land: false,
            then: [
              {
                op: 'reflexiveTrigger',
                then: {
                  kind: 'triggered',
                  targets: [{ kind: 'anyTarget' }],
                  effects: [{ op: 'dealDamage', target: 0, amount: { kind: 'xValue' } }],
                  description:
                    "It deals damage equal to the exiled card's mana value to any target",
                },
              },
            ],
          },
        ],
      },
    ],
  ],
  // Minas Morgul, Dark Fortress.
  [
    /^put a shadow counter on target creature\. for as long as that creature has a shadow counter on it, it's a wraith in addition to its other types$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature' });
      return [
        { op: 'putCounters', target, counter: 'shadow', count: 1 },
        { op: 'addSubtypeWhileCounter', target, counter: 'shadow', subtype: 'Wraith' },
      ];
    },
  ],
  // Wishing Well.
  [
    new RegExp(
      `^put a coin counter on ${SELF}\\. when you do, you may cast target instant or sorcery card with mana value equal to the number of coin counters on ${SELF} from your graveyard without paying its mana cost, exiling it if it would be put into your graveyard$`,
    ),
    () => [
      {
        op: 'putCountersOnSourceThenReflexive',
        counter: 'coin',
        count: 1,
        then: {
          kind: 'triggered',
          targets: [
            {
              kind: 'cardInGraveyard',
              graveyardOwnerScope: 'controller',
              filter: allOf(anyOf(ofType('Instant'), ofType('Sorcery')), { kind: 'manaValueIsX' }),
            },
          ],
          targetsX: { kind: 'countersOnSelf', counter: 'coin' },
          effects: [
            {
              op: 'castTargetFromGraveyardFree',
              target: 0,
              exileInstead: true,
              optional: true,
            },
          ],
          description: 'You may cast target instant or sorcery card without paying its mana cost',
        },
      },
    ],
  ],
  // Conduit of Worlds.
  [
    /^choose target nonland permanent card in your graveyard\. if you haven't cast a spell this turn, you may cast that card\. if you do, you can't cast additional spells this turn$/,
    (_m, slot) => [
      {
        op: 'castFromGraveyardAsOnlySpell',
        target: slot({
          kind: 'cardInGraveyard',
          graveyardOwnerScope: 'controller',
          filter: allOf(
            not(ofType('Land')),
            anyOf(...['Artifact', 'Battle', 'Creature', 'Enchantment', 'Planeswalker'].map(ofType)),
          ),
        }),
      },
    ],
  ],
  // Scholar of New Horizons.
  [
    /^search your library for a plains card and reveal it\. if an opponent controls more lands than you, you may put that card onto the battlefield tapped\. if you don't put the card onto the battlefield, put it into your hand\. then shuffle$/,
    () => [
      {
        op: 'searchLibrary',
        filter: ofSubtype('Plains'),
        destinations: [
          {
            zone: 'hand',
            battlefieldTappedIf: { kind: 'opponentControlsMore', selector: ofType('Land') },
          },
        ],
        reveal: true,
      },
      SHUFFLE,
    ],
  ],
  // Stardew Valley. Each opponent is "another player", since every player is on their own side.
  [
    /^choose target permanent you control\. draw a card, then another player of your choice may gain control of that permanent$/,
    (_m, slot) => {
      const target = slot({ kind: 'permanent', controller: 'you' });
      return [
        { op: 'draw', count: constant(1) },
        {
          op: 'gainControlTarget',
          target,
          recipient: { chooseOpponent: true },
          recipientMay: true,
        },
      ];
    },
  ],
  // Jhoira of the Ghitu.
  [
    /^put (\w+) time counters on the exiled card\. if it doesn't have suspend, it gains suspend$/,
    (m) => {
      const timeCounters = parseAmount(m[1] as string);
      return timeCounters === null ? null : [{ op: 'suspendCostObject', timeCounters }];
    },
  ],
  // Marshland Bloodcaster.
  [
    /^rather than pay the mana cost of the next spell you cast this turn, you may pay life equal to that spell's mana value$/,
    () =>
      thisTurn({
        kind: 'castWithoutPayingManaCost',
        paidWith: 'lifeEqualToManaValue',
        nextMatchingSpell: true,
      }),
  ],
  // Thawing Glaciers.
  [
    new RegExp(
      `^search your library for a basic land card, put that card onto the battlefield tapped, then shuffle\\. return ${SELF} to its owner's hand at the beginning of the next cleanup step$`,
    ),
    () => [
      {
        op: 'searchLibrary',
        filter: allOf(ofSupertype('Basic'), ofType('Land')),
        destinations: [{ zone: 'battlefield', tapped: true }],
      },
      SHUFFLE,
      { op: 'returnSourceAtNextCleanup' },
    ],
  ],
  // Helm of Obedience.
  [
    new RegExp(
      `^target opponent mills a card, then repeats this process until a creature card or x cards have been put into their graveyard this way, whichever comes first\\. if one or more creature cards were put into that graveyard this way, sacrifice ${SELF} and put one of them onto the battlefield under your control$`,
    ),
    (_m, slot) => [
      {
        op: 'millForCreature',
        target: slot({ kind: 'player', controller: 'opponent' }),
        atMost: { kind: 'xValue' },
      },
    ],
  ],
  // Memory Jar.
  [
    /^each player exiles all cards from their hand face down and draws (\w+) cards\. at the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way$/,
    (m) => {
      const draw = parseAmount(m[1] as string);
      return draw === null ? null : [{ op: 'setHandsAside', draw }];
    },
  ],
  // Keys to the House.
  [
    /^lock or unlock a door of target room you control$/,
    (_m, slot) => [
      {
        op: 'turnRoomDoor',
        target: slot({ kind: 'permanent', controller: 'you', filter: ofSubtype('Room') }),
      },
    ],
  ],
  // Hope of Ghirapur.
  [
    /^until your next turn, target player who was dealt combat damage by ~ this turn can't cast noncreature spells$/,
    (_m, slot) => [
      {
        op: 'prohibitSpellsThisTurn',
        player: slot({ kind: 'player', dealtCombatDamageBySource: true }),
        noncreature: true,
        untilYourNextTurn: true,
      },
    ],
  ],
  // Radiant Lotus: X is how many artifacts were sacrificed.
  [
    /^choose a color\. target player adds (\w+) mana of the chosen color for each artifact sacrificed this way$/,
    (m, slot) => {
      const each = parseAmount(m[1] as string);
      return each === null
        ? null
        : [
            {
              op: 'addMana',
              amount: { kind: 'times', of: { kind: 'xValue' }, n: each },
              colors: 'any',
              oneColor: true,
              targetPlayer: slot({ kind: 'player' }),
            },
          ];
    },
  ],
  // Master of the Wild Hunt.
  [
    /^tap all untapped wolf creatures you control\. each wolf tapped this way deals damage equal to its power to target creature\. that creature deals damage equal to its power divided as its controller chooses among any number of those wolves$/,
    (_m, slot) => [
      {
        op: 'packStrike',
        selector: allOf(YOURS, ofType('Creature'), ofSubtype('Wolf')),
        target: slot({ kind: 'creature' }),
      },
    ],
  ],
  // Flickerform.
  [
    /^exile enchanted creature and all auras attached to it\. at the beginning of the next end step, return that card to the battlefield under its owner's control\. if you do, return the other cards exiled this way to the battlefield under their owners' control attached to that creature$/,
    () => [{ op: 'flickerHostWithAuras' }],
  ],
  // Mogg Assassin.
  [
    /^you choose target creature an opponent controls, and that opponent chooses target creature\. flip a coin; on a win destroy the creature you chose; on a lose destroy the creature your opponent chose$/,
    (_m, slot) => {
      const yours = slot({ kind: 'creature', controller: 'opponent' });
      const theirs = slot({
        kind: 'creature',
        count: { min: 1, max: 1 },
        chosenByControllerOf: yours,
      });
      return [
        {
          op: 'flipCoin',
          onWin: [{ op: 'destroy', target: yours }],
          onLose: [{ op: 'destroyEachChosen', targetSlot: theirs }],
        },
      ];
    },
  ],
  // Arena.
  [
    /^tap target creature you control and target creature of an opponent's choice they control\. those creatures fight each other$/,
    (_m, slot) => {
      const mine = slot({ kind: 'creature', controller: 'you' });
      const theirs = slot({
        kind: 'creature',
        controller: 'opponent',
        count: { min: 1, max: 1 },
        opponentChooses: true,
      });
      return [
        { op: 'tapTarget', target: mine },
        { op: 'tapEachChosen', targetSlot: theirs },
        { op: 'fightUpToOne', first: mine, secondSlot: theirs },
      ];
    },
  ],
  // Cryptic Gateway.
  [
    /^you may put a creature card from your hand that shares a creature type with each creature tapped this way onto the battlefield$/,
    () => [
      {
        op: 'handToBattlefield',
        filter: ofType('Creature'),
        count: 'one',
        sharesTypeWithEachTapped: true,
      },
    ],
  ],
  // Errant, Street Artist.
  [
    /^copy target spell you control that wasn't cast(?:\.|;) you may choose new targets for the copy$/,
    (_m, slot) => [
      {
        op: 'copyTargetSpell',
        target: slot({ kind: 'spell', controller: 'you', spellWasntCast: true }),
        newTargets: true,
      },
    ],
  ],
  // Urban Retreat: the ability functions only from the hand.
  [
    /^put this card from your hand onto the battlefield$/,
    () => [{ op: 'putSourceFromHandOntoBattlefield' }],
  ],
  // Black Panther, Wakandan King.
  [
    /^move all \+1\/\+1 counters from target land you control onto target creature\. if one or more \+1\/\+1 counters are moved this way, you gain that much life and draw a card$/,
    (_m, slot) => [
      {
        op: 'moveAllCounters',
        from: slot({ kind: 'land', controller: 'you' }),
        to: slot({ kind: 'creature' }),
        counter: '+1/+1',
        ifMoved: [
          { op: 'gainLife', amount: { kind: 'xValue' } },
          { op: 'draw', count: constant(1) },
        ],
      },
    ],
  ],
  // Cleaver Skaab. The creature is copied as it last existed on the battlefield (CR 608.2h).
  [
    /^create (a token that's a copy|(\w+) tokens that are copies) of the sacrificed creature$/,
    (m) => {
      const count = m[2] === undefined ? 1 : parseAmount(m[2]);
      return count === null
        ? null
        : [{ op: 'createTokenCopyOfCostObject', count: constant(count) }];
    },
  ],
  // Osgir, the Reconstructor.
  [
    /^create (\w+) tokens that are copies of the exiled card$/,
    (m) => {
      const count = parseAmount(m[1] as string);
      return count === null
        ? null
        : [{ op: 'createTokenCopyOfCostObject', count: constant(count) }];
    },
  ],
  // Dollhouse of Horrors.
  [
    /^create a token that's a copy of the exiled card, except it's a 0\/0 construct artifact in addition to its other types and it has "~ gets \+1\/\+1 for each construct you control\.?"\.? it gains haste until end of turn$/,
    () => [
      {
        op: 'createTokenCopyOfCostObject',
        count: constant(1),
        powerOverride: 0,
        toughnessOverride: 0,
        addTypes: ['Artifact'],
        addSubtypes: ['Construct'],
        addStaticEffects: [
          {
            affects: THIS,
            op: {
              layer: 7,
              sublayer: 'd',
              power: CONSTRUCTS_YOU_CONTROL,
              toughness: CONSTRUCTS_YOU_CONTROL,
            },
          },
        ],
      },
      { op: 'grantCreatedTokensKeywordUntilEot', keyword: 'haste' },
    ],
  ],
  // Lazotep Quarry: the token copies the card as it is in exile (CR 707.2).
  [
    new RegExp(
      `^exile target creature card with mana value ${ANNOUNCED_X} from your graveyard\\. create a token that's a copy of it, except it's a 4\\/4 black zombie$`,
    ),
    (_m, slot) => {
      const target = slot({
        kind: 'cardInGraveyard',
        graveyardOwnerScope: 'controller',
        filter: allOf(ofType('Creature'), { kind: 'manaValueIsX' }),
      });
      return [
        { op: 'exileCard', target },
        {
          op: 'createTokenCopyOf',
          ref: target,
          count: constant(1),
          powerOverride: 4,
          toughnessOverride: 4,
          setColors: ['B'],
          setCreatureSubtypes: ['Zombie'],
        },
      ];
    },
  ],
  // Pyre of Heroes.
  [
    /^search your library for a creature card that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value\. put that card onto the battlefield, then shuffle$/,
    () => [
      {
        op: 'searchLibrary',
        filter: ofType('Creature'),
        destinations: [{ zone: 'battlefield' }],
        exactManaValue: { kind: 'plus', of: { kind: 'sacrificedManaValue' }, n: 1 },
        sharesCreatureTypeWithCostObject: true,
      },
      SHUFFLE,
    ],
  ],
  // Wonderscape Sage: the land is checked as it last existed on the battlefield.
  [
    /^draw a card\. then discard a card unless that land had a nonbasic land type$/,
    () => [
      { op: 'draw', count: constant(1) },
      whenCostObject(HAS_NONBASIC_LAND_TYPE, [], [{ op: 'discard', count: 1 }]),
    ],
  ],
  // Moria Scavenger.
  [
    /^draw a card\. if the discarded card was a creature card, amass orcs (\d+)$/,
    (m) => [
      { op: 'draw', count: constant(1) },
      whenCostObject(
        ofType('Creature'),
        [{ op: 'amass', subtype: 'Orc', count: constant(Number(m[1])) }],
        [],
      ),
    ],
  ],
  // Instrument of the Bards.
  [
    new RegExp(
      `^search your library for a creature card with mana value equal to the number of ([a-z]+) counters on ${SELF}, reveal it, and put it into your hand\\. if that card is legendary, create a treasure token\\. then shuffle$`,
    ),
    (m) => [
      {
        op: 'searchLibrary',
        filter: ofType('Creature'),
        destinations: [{ zone: 'hand' }],
        reveal: true,
        exactManaValue: { kind: 'countersOnSelf', counter: m[1] as string },
        ifFound: {
          filter: ofSupertype('Legendary'),
          then: [{ op: 'createToken', spec: TREASURE, count: constant(1) }],
        },
      },
      SHUFFLE,
    ],
  ],
  // Oriq Loremage.
  [
    new RegExp(
      `^search your library for a card, put it into your graveyard, then shuffle\\. if it's an instant or sorcery card, put a \\+1/\\+1 counter on ${SELF}$`,
    ),
    () => [
      {
        op: 'searchLibrary',
        filter: ANY_CARD,
        destinations: [{ zone: 'graveyard' }],
        ifFound: {
          filter: anyOf(ofType('Instant'), ofType('Sorcery')),
          then: [{ op: 'putCounters', target: 'source', counter: '+1/+1', count: 1 }],
        },
      },
      SHUFFLE,
    ],
  ],
  // Axgard Armory: up to one card of each kind.
  [
    /^search your library for an? (.+ card) and\/or an? (.+ card), reveal them, put them into your hand, then shuffle$/,
    (m, _slot, card) => {
      const kinds = [m[1], m[2]].map((phrase) => parseSearchFilter(phrase as string, card));
      const [first, second] = kinds;
      if (first === null || first === undefined || second === null || second === undefined)
        return null;
      return [
        {
          op: 'searchLibrary',
          filter: anyOf(first, second),
          destinations: [
            { zone: 'hand', filter: first },
            { zone: 'hand', filter: second },
          ],
          reveal: true,
        },
        SHUFFLE,
      ];
    },
  ],
  // Loot, Exuberant Explorer.
  [
    /^look at the top (\w+) cards of your library\. you may reveal an? (.+ card) with mana value less than or equal to the number of (.+) from among them and put it onto the battlefield\. put the rest on the bottom (?:of your library )?in a random order$/,
    (m, _slot, card) => {
      const count = parseAmount(m[1] as string);
      const filter = parseSearchFilter(m[2] as string, card);
      const bound = parseDynamicCountValue(`the number of ${m[3] as string}`, card);
      if (count === null || filter === null || bound === null) return null;
      return [
        {
          op: 'lookAtTopN',
          count,
          mayPut: {
            filter,
            destination: { zone: 'battlefield' },
            reveal: true,
            maxManaValue: bound,
          },
          rest: 'bottomRandom',
        },
      ];
    },
  ],
  // Grindstone.
  [
    /^target player mills (\w+) cards\. if two cards that share a color were milled this way, repeat this process$/,
    (m, slot) => {
      const count = parseAmount(m[1] as string);
      return count !== 2
        ? null
        : [
            {
              op: 'millTargetPlayer',
              target: slot({ kind: 'player' }),
              count,
              repeatIfShareColor: true,
            },
          ];
    },
  ],
  // Audacious Reshapers. The linked sentences arrive merged (see `linked-sentences.ts`).
  [
    new RegExp(
      `^reveal cards from the top of your library until you reveal an? (.+ card); hit battlefield; rest bottom random\\. ${SELF} deals damage to you equal to the number of cards revealed this way$`,
    ),
    (m, _slot, card) => {
      const filter = parseSearchFilter(m[1] as string, card);
      return filter === null
        ? null
        : [
            {
              op: 'revealUntil',
              filter,
              count: constant(1),
              hit: 'battlefield',
              rest: 'bottomRandom',
              who: 'you',
              damageYouPerCard: true,
            },
          ];
    },
  ],
  // Goblin Charbelcher: the damage counts the cards revealed before the land card.
  [
    new RegExp(
      `^reveal cards from the top of your library until you reveal a land card\\. ${SELF} deals damage equal to the number of nonland cards revealed this way to any target; if the revealed land card was a mountain, instead ${SELF} deals double that damage\\. put the revealed cards on the bottom of your library in any order$`,
    ),
    (_m, slot) => [
      {
        op: 'revealUntil',
        filter: ofType('Land'),
        count: constant(1),
        hit: 'rest',
        rest: 'bottomAnyOrder',
        who: 'you',
        damageTarget: slot({ kind: 'anyTarget' }),
        damageDoubledIfHit: ofSubtype('Mountain'),
      },
    ],
  ],
  // Nico Minoru, Runaway.
  [
    /^exile cards from the top of your library until you exile an? (.+ card)\. you may cast that card without paying its mana cost$/,
    (m, _slot, card) => {
      const until =
        m[1] === 'nonland card' ? not(ofType('Land')) : parseSearchFilter(m[1] as string, card);
      return until === null ? null : [{ op: 'exileUntilThenCastFree', until }];
    },
  ],
  // Chaos Wand.
  [
    /^target opponent exiles cards from the top of their library until they exile an? (.+ card)\. you may cast that card without paying its mana cost\. then put the exiled cards that weren't cast this way on the bottom of that library in a random order$/,
    (m, slot, card) => {
      const until = parseSearchFilter(m[1] as string, card);
      return until === null
        ? null
        : [
            {
              op: 'exileUntilThenCastFree',
              target: slot({ kind: 'player', controller: 'opponent' }),
              until,
              restToBottom: true,
            },
          ];
    },
  ],
  // Goblin Welder: both are chosen on activation, and nothing happens unless both are still legal.
  [
    /^choose target artifact a player controls and target artifact card in that player's graveyard\. if both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield$/,
    (_m, slot) => {
      const first = slot({ kind: 'artifact' });
      return [
        {
          op: 'sacrificeAndReturnTogether',
          first,
          second: slot({
            kind: 'cardInGraveyard',
            graveyardOwnerSlot: first,
            filter: ofType('Artifact'),
          }),
        },
      ];
    },
  ],
  // Inferno of the Star Mounts.
  [
    new RegExp(
      `^${SELF} gets \\+1/\\+0 until end of turn\\. when its power becomes (\\d+) this way, it deals (\\d+) damage to any target$`,
    ),
    (m) => [
      { op: 'pumpUntilEot', target: 'source', power: 1, toughness: 0 },
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'allOf',
          of: [
            // One that has left the battlefield got no bonus, whatever power it last had.
            { kind: 'countPermanents', selector: THIS, scope: 'all', cmp: '>=', n: 1 },
            {
              kind: 'compareValues',
              left: { kind: 'powerOfSource' },
              cmp: '==',
              right: constant(Number(m[1])),
            },
          ],
        },
        then: [
          {
            op: 'reflexiveTrigger',
            then: {
              kind: 'triggered',
              targets: [{ kind: 'anyTarget' }],
              effects: [{ op: 'dealDamage', target: 0, amount: constant(Number(m[2])) }],
              description: `It deals ${m[2] as string} damage to any target`,
            },
          },
        ],
        else: [],
      },
    ],
  ],
  // Cursecloth Wrappings.
  [
    /^target creature card in your graveyard gains embalm until end of turn\. the embalm cost is equal to its mana cost$/,
    (_m, slot) => [
      {
        op: 'grantEmbalmUntilEot',
        target: slot({
          kind: 'cardInGraveyard',
          graveyardOwnerScope: 'controller',
          filter: ofType('Creature'),
        }),
      },
    ],
  ],
  // The Grim Captain's Locker.
  [
    /^until end of turn, each creature card in your graveyard gains "escape—((?:\{[^}]+\})+), exile (\w+) other cards from your graveyard\."?"?$/,
    (m) => {
      const { cost, unsupportedSymbols } = parseManaCost((m[1] as string).toUpperCase());
      const exileOthers = parseAmount(m[2] as string);
      return cost === null || unsupportedSymbols.length > 0 || exileOthers === null
        ? null
        : [{ op: 'grantEscapeUntilEotEach', selector: ofType('Creature'), cost, exileOthers }];
    },
  ],
  // Osteomancer Adept.
  [
    /^until end of turn, you may cast creature spells from your graveyard by foraging in addition to paying their other costs\. if you cast a spell this way, that creature enters with a finality counter on it$/,
    () => [
      {
        op: 'castFromGraveyardByForagingUntilEot',
        filter: ofType('Creature'),
        entersWithCounter: 'finality',
      },
    ],
  ],
  // Helm of Kaldra.
  [
    /^if you control equipment named (.+), (.+), and (.+), create kaldra, a legendary 4\/4 colorless avatar creature token\. attach those equipment to it$/,
    (m, _slot, card) => {
      const names = m
        .slice(1, 4)
        .map((name) => (name === '~' ? card.name : printedName(name, card)));
      const equipment = (name: string): Selector =>
        allOf({ kind: 'name', value: name }, ofSubtype('Equipment'), YOURS);
      return [
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'allOf',
            of: names.map((name) => ({
              kind: 'countPermanents',
              selector: equipment(name),
              scope: 'you',
              cmp: '>=',
              n: 1,
            })),
          },
          then: [
            {
              op: 'createToken',
              spec: creatureToken({
                name: 'Kaldra',
                subtypes: ['Avatar'],
                colors: [],
                power: 4,
                toughness: 4,
                legendary: true,
              }),
              count: constant(1),
            },
            // The effect names every Equipment with those names, however many there are.
            {
              op: 'attach',
              what: { matching: anyOf(...names.map(equipment)) },
              to: 'createdToken',
            },
          ],
          else: [],
        },
      ];
    },
  ],
  // Emry, Lurker of the Loch.
  [
    /^choose target (.+ card) in your graveyard\. you may cast that card this turn$/,
    (m, slot, card) => {
      const filter = parseSearchFilter(m[1] as string, card);
      return filter === null
        ? null
        : [
            {
              op: 'grantCastFromGraveyardThisTurn',
              target: slot({
                kind: 'cardInGraveyard',
                graveyardOwnerScope: 'controller',
                filter,
              }),
            },
          ];
    },
  ],
  // Tariel, Reckoner of Souls: the player is the target; the card is random as it resolves.
  [
    /^choose an? (.+ card) at random from target opponent's graveyard\. put that card onto the battlefield under your control$/,
    (m, slot, card) => {
      const filter = parseSearchFilter(m[1] as string, card);
      return filter === null
        ? null
        : [
            {
              op: 'returnRandomFromGraveyard',
              filter,
              count: 1,
              to: 'battlefield',
              target: slot({ kind: 'player', controller: 'opponent' }),
            },
          ];
    },
  ],
  // Nesting Grounds.
  [
    /^move a counter from target permanent you control onto a second target permanent$/,
    (_m, slot) => {
      const first = slot({ kind: 'permanent', controller: 'you' });
      return [
        {
          op: 'moveCounterOfAnyKind',
          first,
          second: slot({ kind: 'permanent', differentFromSlots: [first] }),
        },
      ];
    },
  ],
  // Scavenged Brawler.
  [
    /^choose target creature\. put (.+ counters?) on that creature$/,
    (m, slot) => {
      const groups = parseCounterList(m[1] as string);
      if (groups === null) return null;
      const target = slot({ kind: 'creature' });
      return groups.map((group) => ({ op: 'putCounters', target, ...group }));
    },
  ],
  // Diamond City.
  [
    new RegExp(`^move an? ([a-z]+|[+-]1/[+-]1) counter from ${SELF} onto target creature$`),
    (m, slot) => [
      {
        op: 'moveCounters',
        from: 'source',
        to: slot({ kind: 'creature' }),
        counter: m[1] as string,
        count: 1,
      },
    ],
  ],
  // Gilt-Leaf Archdruid: the lands that player controls as the ability resolves (CR 611.2c).
  [
    /^gain control of all lands target player controls$/,
    (_m, slot) => [
      {
        op: 'gainControl',
        selector: ofType('Land'),
        controlledBy: slot({ kind: 'player' }),
      },
    ],
  ],
  // Stiltzkin, Moogle Merchant.
  [
    /^target opponent gains control of another target permanent you control\. if they do, you draw a card$/,
    (_m, slot) => {
      const targetPlayer = slot({ kind: 'player', controller: 'opponent' });
      return [
        {
          op: 'gainControlTarget',
          target: slot({ kind: 'permanent', controller: 'you', filter: OTHER }),
          recipient: { targetPlayer },
          ifChanged: [{ op: 'draw', count: constant(1) }],
        },
      ];
    },
  ],
  // Willowdusk, Essence Seer: whichever amount is greater as the ability resolves.
  [
    /^choose another target creature\. put a number of \+1\/\+1 counters on it equal to the amount of life you gained this turn or the amount of life you lost this turn, whichever is greater$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', filter: OTHER });
      const gained: Value = { kind: 'lifeGainedThisTurn' };
      const lost: Value = { kind: 'mostLifeLostThisTurn', who: 'you' };
      const put = (count: Value): Effect[] => [
        { op: 'putCounters', target, counter: '+1/+1', count },
      ];
      const condition: Condition = { kind: 'compareValues', left: gained, cmp: '>=', right: lost };
      return [{ op: 'conditionalEffect', condition, then: put(gained), else: put(lost) }];
    },
  ],
  // Sly Instigator.
  [
    /^until your next turn, target creature an opponent controls can't be blocked\. goad that creature$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', controller: 'opponent' });
      return [
        { op: 'cantBeBlockedUntilEot', target, duration: 'untilYourNextTurn' },
        { op: 'goad', target },
      ];
    },
  ],
  // Elsewhere Flask: each land loses its other land types and its own abilities (CR 305.7).
  [
    /^choose a basic land type\. each land you control becomes that type until end of turn$/,
    () => [
      {
        op: 'chooseOne',
        options: BASIC_LAND_TYPES.map((type) => ({
          description: `Your lands become ${type}`,
          effects: [
            {
              op: 'changeCharacteristics',
              selector: allOf(YOURS, ofType('Land')),
              changes: [{ op: { layer: 4, setLandSubtype: type, loseAbilities: true } }],
            },
          ],
        })),
      },
    ],
  ],
  // Will, Scion of Peace, and Kaza, Roil Chaser: X is worked out once, as the ability resolves.
  [
    /^spells you cast this turn that are (white|blue|black|red|green) and\/or (white|blue|black|red|green) cost \{x\} less to cast, where x is the amount of life you gained this turn$/,
    (m) =>
      thisTurn({
        kind: 'costReduction',
        amount: { kind: 'lifeGainedThisTurn' },
        filter: anyOf(
          ...[m[1], m[2]].map((name) => ofColor(COLOR_LETTERS[name as string] as Color)),
        ),
      }),
  ],
  [
    /^the next (.+ )spell you cast this turn costs \{x\} less to cast, where x is (the number of .+?)(?: as this ability resolves)?$/,
    (m, _slot, card) => {
      const filter = parseSpellFilter(`${m[1] as string}spells`, card);
      const amount = parseDynamicCountValue(m[2] as string, card);
      return filter === null || amount === null
        ? null
        : thisTurn({ kind: 'costReduction', amount, filter, nextMatchingSpell: true });
    },
  ],
  // Scroll Rack.
  [
    /^exile any number of cards from your hand face down\. put that many cards from the top of your library into your hand\. then look at the exiled cards and put them on top of your library in any order$/,
    () => [{ op: 'swapHandCardsWithLibraryTop' }],
  ],
  // Baba Lysaga, Night Witch.
  [
    /^if there were (\w+) or more card types among the sacrificed permanents, each opponent loses (\d+) life, you gain (\d+) life, and you draw (\w+) cards$/,
    (m) => {
      const types = parseAmount(m[1] as string);
      const cards = parseAmount(m[4] as string);
      return types === null || cards === null
        ? null
        : [
            {
              op: 'conditionalEffect',
              condition: {
                kind: 'compareValues',
                left: { kind: 'sacrificedCardTypes' },
                cmp: '>=',
                right: constant(types),
              },
              then: [
                { op: 'eachOpponentLosesLife', amount: Number(m[2]) },
                { op: 'gainLife', amount: constant(Number(m[3])) },
                { op: 'draw', count: constant(cards) },
              ],
              else: [],
            },
          ];
    },
  ],
  // Forsworn Paladin.
  [
    /^target creature gets \+(\d+)\/\+(\d+) until end of turn\. if mana from a treasure was spent to activate this ability, that creature also gains deathtouch until end of turn$/,
    (m, slot) => {
      const target = slot({ kind: 'creature' });
      return [
        { op: 'pumpUntilEot', target, power: Number(m[1]), toughness: Number(m[2]) },
        {
          op: 'conditionalEffect',
          condition: {
            kind: 'compareValues',
            left: { kind: 'treasureManaSpent' },
            cmp: '>=',
            right: constant(1),
          },
          then: [{ op: 'grantKeywordUntilEot', target, keyword: 'deathtouch' }],
          else: [],
        },
      ];
    },
  ],
  // Dark Apostle.
  [
    /^the next (.+ )?spell you cast this turn has cascade$/,
    (m, _slot, card) => {
      const filter = m[1] === undefined ? undefined : parseSpellFilter(`${m[1]}spells`, card);
      return filter === null
        ? null
        : thisTurn({
            kind: 'spellsHaveCascade',
            nextMatchingSpell: true,
            ...(filter === undefined ? {} : { filter }),
          });
    },
  ],
  // Priest of Forgotten Gods.
  [
    /^any number of target players each lose (\w+) life and sacrifice a creature of their choice\. you add \{b\}\{b\} and draw a card$/,
    (m, slot) => {
      const life = parseAmount(m[1] as string);
      return life === null
        ? null
        : [
            {
              op: 'chosenPlayersLoseLifeAndSacrifice',
              targetSlot: slot({ kind: 'player', count: { min: 0, max: Infinity } }),
              life: constant(life),
              filter: ofType('Creature'),
            },
            { op: 'addMana', amount: constant(2), colors: ['B'] },
            { op: 'draw', count: constant(1) },
          ];
    },
  ],
  // Windbrisk Heights: the card this permanent's Hideaway exiled (CR 607.2a).
  [
    /^you may play the exiled card without paying its mana cost if you attacked with (\w+) or more creatures this turn$/,
    (m, _slot, card) => {
      const n = parseAmount(m[1] as string);
      return n === null || !/^Hideaway \d/m.test(card.oracleText)
        ? null
        : [
            {
              op: 'conditionalEffect',
              condition: { kind: 'youAttackedWithThisTurn', n },
              then: [{ op: 'playExiledCardFree' }],
              else: [],
            },
          ];
    },
  ],
  // Martyr's Cause, Penance and Dark Sphere: the source is chosen as the ability resolves.
  [
    /^the next time a (?:(black|red|white|blue|green) or (black|red|white|blue|green) )?source of your choice would deal damage (?:(to any target|to you) )?this turn, prevent (that|half that) damage(, rounded down)?$/,
    (m, slot) => {
      if ((m[4] === 'half that') !== (m[5] !== undefined)) return null;
      return [
        {
          op: 'createDamageShield',
          chosenSource: true,
          oneShot: true,
          ...(m[3] === 'to you'
            ? { player: 'you' as const }
            : m[3] === 'to any target'
              ? { target: slot({ kind: 'anyTarget' }), dealtTo: true as const }
              : { anyRecipient: true as const }),
          ...(m[1] === undefined
            ? {}
            : {
                sourceColors: [
                  COLOR_LETTERS[m[1]] as Color,
                  COLOR_LETTERS[m[2] as string] as Color,
                ],
              }),
          ...(m[4] === 'half that' ? { half: true as const } : {}),
        },
      ];
    },
  ],
  // Eiganjo Castle.
  [
    /^prevent the next (\d+) damage that would be dealt to target (legendary )?creature this turn$/,
    (m, slot) => [
      {
        op: 'createDamageShield',
        target: slot({
          kind: 'creature',
          ...(m[2] === undefined ? {} : { filter: ofSupertype('Legendary') }),
        }),
        dealtTo: true,
        next: constant(Number(m[1])),
      },
    ],
  ],
  // Luck Bobblehead.
  [
    /^roll x six-sided dice, where x is (the number of .+?)\. create a tapped treasure token for each even result\. if you rolled 6 exactly seven times, you win the game$/,
    (m, _slot, card) => {
      const count = parseDynamicCountValue(m[1] as string, card);
      return count === null
        ? null
        : [
            {
              op: 'rollDice',
              count,
              sides: 6,
              tokenPerEven: TREASURE,
              winIfRolled: { result: 6, times: 7 },
            },
          ];
    },
  ],
  // Agility Bobblehead and Endurance Bobblehead: X is counted once, as the ability is activated.
  [
    /^up to x target creatures you control each gain haste until end of turn and can't be blocked this turn except by creatures with haste, where x is (the number of .+?) as you activate this ability$/,
    (m, slot, card) => {
      const atMost = parseDynamicCountValue(m[1] as string, card);
      if (atMost === null) return null;
      const targetSlot = slot(upToYourCreatures(atMost));
      return [
        { op: 'grantKeywordEachChosenUntilEot', targetSlot, keyword: 'haste' },
        {
          op: 'cantBeBlockedEachChosen',
          targetSlot,
          exceptBy: allOf(ofType('Creature'), { kind: 'hasKeyword', keyword: 'haste' }),
        },
      ];
    },
  ],
  [
    /^up to x target creatures you control get \+(\d+)\/\+(\d+) and gain indestructible until end of turn, where x is (the number of .+?) as you activate this ability$/,
    (m, slot, card) => {
      const atMost = parseDynamicCountValue(m[3] as string, card);
      if (atMost === null) return null;
      const targetSlot = slot(upToYourCreatures(atMost));
      return [
        {
          op: 'pumpEachChosenUntilEot',
          targetSlot,
          power: Number(m[1]),
          toughness: Number(m[2]),
        },
        { op: 'grantKeywordEachChosenUntilEot', targetSlot, keyword: 'indestructible' },
      ];
    },
  ],
  // Perception Bobblehead.
  [
    /^look at the top x cards of your library, where x is (the number of .+?)\. you may cast a spell with mana value (\d+) or less from among them without paying its mana cost\. put the rest on the bottom of your library in a random order$/,
    (m, _slot, card) => {
      const count = parseDynamicCountValue(m[1] as string, card);
      return count === null
        ? null
        : [{ op: 'lookAtTopCastOneFree', count, manaValueAtMost: Number(m[2]) }];
    },
  ],
  // Oona, Queen of the Fae.
  [
    /^choose a color\. target opponent exiles the top x cards of their library\. for each card of the chosen color exiled this way, create a 1\/1 blue and black faerie rogue creature token with flying$/,
    (_m, slot) => [
      {
        op: 'exileTopTokenPerChosenColor',
        target: slot({ kind: 'player', controller: 'opponent' }),
        count: { kind: 'xValue' },
        token: FAERIE_ROGUE_1_1,
      },
    ],
  ],
  // Hex Parasite.
  [
    new RegExp(
      `^remove up to x counters from target permanent\\. for each counter removed this way, ${SELF} gets \\+1/\\+0 until end of turn$`,
    ),
    (_m, slot) => [
      {
        op: 'removeUpToCountersPumpSource',
        target: slot({ kind: 'permanent' }),
        count: { kind: 'xValue' },
      },
    ],
  ],
  // Gristle Glutton: the discard isn't optional; with an empty hand nothing is drawn.
  [
    /^discard a card\. if you do, draw a card$/,
    () => [{ op: 'discardOneThen', then: [{ op: 'draw', count: constant(1) }] }],
  ],
  // Horde of Notions. No Elemental card is a land, so "play" only ever casts a spell.
  [
    /^you may play target (.+ card) from your graveyard without paying its mana cost$/,
    (m, slot, card) => {
      const filter = parseSearchFilter(m[1] as string, card);
      return filter === null || m[1] !== 'elemental card'
        ? null
        : [
            {
              op: 'castTargetFromGraveyardFree',
              target: slot({ kind: 'cardInGraveyard', graveyardOwnerScope: 'controller', filter }),
              optional: true,
            },
          ];
    },
  ],
  // Elven Passage. An Elf you control is beheld without asking which (CR 701.4a).
  [
    /^search your library for a basic land card, put it onto the battlefield tapped, then shuffle\. you may behold an? ([a-z]+)\. if you do, untap that land$/,
    (m, _slot, card) => {
      const kind = parseSearchFilter(`${m[1] as string} card`, card);
      if (kind?.kind !== 'subtype') return null;
      return [
        {
          op: 'searchLibrary',
          filter: allOf(ofSupertype('Basic'), ofType('Land')),
          destinations: [{ zone: 'battlefield', tapped: true }],
          bind: 'found',
        },
        SHUFFLE,
        {
          op: 'untapBoundIf',
          binding: 'found',
          condition: {
            kind: 'anyOf',
            of: [
              { kind: 'countPermanents', selector: kind, scope: 'you', cmp: '>=', n: 1 },
              { kind: 'mayRevealCardFromHand', subtypes: [kind.value], behold: true },
            ],
          },
        },
      ];
    },
  ],
  // Lena, Selfless Champion: her power as she last existed on the battlefield.
  [
    new RegExp(
      `^creatures you control with power less than ${SELF}'s power gain indestructible until end of turn$`,
    ),
    () => [
      {
        op: 'grantKeywordEachUntilEot',
        selector: allOf(ofType('Creature'), YOURS, { kind: 'powerAtMostSource', strict: true }),
        keyword: 'indestructible',
      },
    ],
  ],
  // Beguiler of Wills: the bound is counted on activation and again on resolution.
  [
    /^gain control of target creature with power less than or equal to (the number of .+)$/,
    (m, slot, card) => {
      const targetsX = parseDynamicCountValue(m[1] as string, card);
      return targetsX === null
        ? null
        : {
            effects: [
              {
                op: 'gainControlTarget',
                target: slot({ kind: 'creature', filter: { kind: 'powerAtMostX' } }),
              },
            ],
            targetsX,
          };
    },
  ],
  // Liliana, Dreadhorde General: one permanent may be kept for several of its types.
  [
    /^each opponent chooses a permanent they control of each permanent type and sacrifices the rest$/,
    () => [
      {
        op: 'keepChosenSacrificeRest',
        players: 'opponents',
        pool: ANY_CARD,
        keep: ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Land', 'Planeswalker'].map(ofType),
      },
    ],
  ],
  // Oblivion Stone.
  [
    /^destroy each nonland permanent without an? ([a-z]+) counter on it, then remove all ([a-z]+) counters from all permanents$/,
    (m) => {
      const counter = m[1] as string;
      return m[2] !== counter
        ? null
        : [
            { op: 'destroyEach', selector: allOf(not(ofType('Land')), not(hasCounter(counter))) },
            { op: 'removeCountersEach', selector: ANY_CARD, counter, count: 'all' },
          ];
    },
  ],
  // Endless Sands and Ghost Vacuum: linked to the card's other ability (`linkExiledWithSource`).
  [
    new RegExp(
      `^return each creature card exiled with ${SELF} to the battlefield under its owner's control$`,
    ),
    () => [{ op: 'returnExiledWithSource', filter: ofType('Creature') }],
  ],
  [
    new RegExp(
      `^put each creature card exiled with ${SELF} onto the battlefield under your control with a ([a-z]+) counter on it\\. each of them is a (\\d+)/(\\d+) spirit in addition to its other types$`,
    ),
    (m) => [
      {
        op: 'returnExiledWithSource',
        filter: ofType('Creature'),
        under: 'you',
        withCounter: m[1] as string,
        becomes: [
          { op: { layer: 4, addSubtypes: ['Spirit'] } },
          {
            op: {
              layer: 7,
              sublayer: 'b',
              power: constant(Number(m[2])),
              toughness: constant(Number(m[3])),
            },
          },
        ],
      },
    ],
  ],
  // Papalymo Totolymo.
  [
    /^each opponent who lost life this turn sacrifices a creature with the greatest power among creatures they control$/,
    () => [
      {
        op: 'sacrificeGreatestEachOpponent',
        selector: 'creature',
        metric: 'power',
        action: 'sacrifice',
        lostLifeThisTurn: true,
      },
    ],
  ],
  // Soulbright Flamekin.
  [
    /^target creature gains trample until end of turn\. if this is the third time this ability has resolved this turn, you may add ((?:\{r\})+)$/,
    (m, slot) => [
      {
        op: 'grantKeywordUntilEot',
        target: slot({ kind: 'creature' }),
        keyword: 'trample',
      },
      {
        op: 'byResolutionCountThisTurn',
        key: 'activated',
        cases: [
          {
            n: 3,
            effects: [
              {
                op: 'chooseOne',
                options: [
                  {
                    description: `Add ${(m[1] as string).toUpperCase()}`,
                    effects: [
                      {
                        op: 'addMana',
                        amount: constant((m[1] as string).length / 3),
                        colors: ['R'],
                      },
                    ],
                  },
                  { description: "Don't add mana", effects: [] },
                ],
              },
            ],
          },
        ],
        otherwise: [],
      },
    ],
  ],
  // Sorin the Mirthless.
  [
    /^look at the top card of your library\. you may reveal that card and put it into your hand\. if you do, you lose life equal to its mana value$/,
    () => [
      {
        op: 'revealTopThen',
        look: true,
        who: 'you',
        branches: [
          {
            filter: ANY_CARD,
            put: { to: 'hand', may: true, reveal: true, declined: 'nothing' },
            effects: [{ op: 'loseLife', amount: { kind: 'revealedManaValue' } }],
          },
        ],
        elseBranch: { effects: [] },
      },
    ],
  ],
  // Moonsilver Key.
  [
    /^search your library for an artifact card with a mana ability or a basic land card, reveal it, put it into your hand, then shuffle$/,
    () => [
      {
        op: 'searchLibrary',
        filter: anyOf(
          allOf(ofType('Artifact'), { kind: 'hasManaAbility' }),
          allOf(ofSupertype('Basic'), ofType('Land')),
        ),
        destinations: [{ zone: 'hand' }],
        reveal: true,
      },
      SHUFFLE,
    ],
  ],
  // Campfire.
  [
    /^put all commanders you own from the command zone and from your graveyard into your hand\. then shuffle your graveyard into your library$/,
    () => [{ op: 'commandZoneToHand', andGraveyard: true }, { op: 'shuffleGraveyardIntoLibrary' }],
  ],
  // Dakra Mystic.
  [
    /^each player reveals the top card of their library\. you may put the revealed cards into their owners' graveyards\. if you don't, each player draws a card$/,
    () => [{ op: 'revealTopsMillOrDraw' }],
  ],
  // The Black Gate.
  [
    /^choose a player with the most life or tied for most life\. target creature can't be blocked by creatures that player controls this turn$/,
    (_m, slot) => [{ op: 'mostLifePlayerCantBlockTarget', target: slot({ kind: 'creature' }) }],
  ],
  // Bucknard's Everfull Purse.
  [
    new RegExp(
      `^roll a d(\\d+) and create a number of treasure tokens equal to the result\\. the player to your right gains control of ${SELF}$`,
    ),
    (m) => [
      { op: 'rollDie', sides: Number(m[1]) },
      { op: 'createToken', spec: TREASURE, count: { kind: 'dieRolled' } },
      { op: 'playerToRightGainsControl' },
    ],
  ],
  // Dwarven Scorcher.
  [
    new RegExp(
      `^${SELF} deals (\\d+) damage to target creature unless that creature's controller has ${SELF} deal (\\d+) damage to them$`,
    ),
    (m, slot) => {
      const target = slot({ kind: 'creature' });
      return [
        {
          op: 'anyPlayerMayTakeDamage',
          amount: Number(m[2]),
          controllerOfTarget: target,
          otherwise: [{ op: 'dealDamage', target, amount: constant(Number(m[1])) }],
        },
      ];
    },
  ],
  // Surveyor's Scope. You never control two more lands than yourself, so only opponents count.
  [
    /^search your library for up to x basic land cards, where x is the number of players who control at least (\w+) more lands than you\. put those cards onto the battlefield, then shuffle$/,
    (m) => {
      const atLeast = parseAmount(m[1] as string);
      return atLeast === null
        ? null
        : [
            {
              op: 'searchLibrary',
              filter: allOf(ofSupertype('Basic'), ofType('Land')),
              destinations: [{ zone: 'battlefield' }],
              count: { kind: 'opponentsControllingMore', selector: ofType('Land'), atLeast },
            },
            SHUFFLE,
          ];
    },
  ],
  // Abyssal Harvester: the token copies the card as it is in exile (CR 707.2).
  [
    /^exile target creature card from a graveyard that was put there this turn\. create a token that's a copy of it, except it's a nightmare in addition to its other types\. then exile all other nightmare tokens you control$/,
    (_m, slot) => {
      const target = slot({
        kind: 'cardInGraveyard',
        graveyardOwnerScope: 'any',
        filter: allOf(ofType('Creature'), { kind: 'putIntoGraveyardThisTurn', from: 'anywhere' }),
      });
      return [
        { op: 'exileCard', target },
        {
          op: 'createTokenCopyOf',
          ref: target,
          count: constant(1),
          addSubtypes: ['Nightmare'],
        },
        {
          op: 'exileEach',
          selector: allOf(YOURS, IS_TOKEN, ofSubtype('Nightmare')),
          exceptCreatedThisWay: true,
        },
      ];
    },
  ],
  // Yenna, Redtooth Regent. What the copied Aura enchants can hold the copy too, so a token is
  // always created.
  [
    new RegExp(
      `^choose target enchantment you control that doesn't have the same name as another permanent you control\\. create a token that's a copy of it, except it isn't legendary\\. if the token is an aura, untap ${SELF}, then scry (\\d+)$`,
    ),
    (m, slot) => {
      const target = slot({
        kind: 'enchantment',
        controller: 'you',
        filter: not({ kind: 'sharesNameWithAnother' }),
      });
      return [
        { op: 'createTokenCopyOf', ref: target, count: constant(1), exceptNonLegendary: true },
        {
          op: 'conditionalEffect',
          condition: { kind: 'triggerObjectMatches', selector: ofSubtype('Aura') },
          checkTarget: target,
          then: [
            { op: 'untapTarget', target: 'source' },
            { op: 'scry', count: constant(Number(m[1])) },
          ],
          else: [],
        },
      ];
    },
  ],
  // Xu-Ifit, Osteoharmonist: it enters without its abilities (CR 614.12).
  [
    /^return target creature card from your graveyard to the battlefield\. it's a skeleton in addition to its other types and has no abilities$/,
    (_m, slot) => [
      {
        op: 'graveyardToBattlefield',
        target: slot({
          kind: 'cardInGraveyard',
          graveyardOwnerScope: 'controller',
          filter: ofType('Creature'),
        }),
        becomes: [
          { op: { layer: 4, addSubtypes: ['Skeleton'] } },
          { op: { layer: 6, loseAllAbilities: true } },
        ],
      },
    ],
  ],
  // Scuttlemutt: every set of one or more colors.
  [
    /^target creature becomes the color or colors of your choice until end of turn$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature' });
      return [
        {
          op: 'chooseOne',
          options: COLOR_SETS.map((names) => ({
            description: `Make it ${names.join(', ')}`,
            effects: [
              {
                op: 'changeCharacteristics',
                target,
                changes: [
                  {
                    op: { layer: 5, setColors: names.map((name) => COLOR_LETTERS[name] as Color) },
                  },
                ],
              },
            ],
          })),
        },
      ];
    },
  ],
  // Hourglass of the Lost: X is the number of counters removed (CR 107.3a).
  [
    new RegExp(
      `^return each nonland permanent card with mana value ${ANNOUNCED_X} from your graveyard to the battlefield$`,
    ),
    (_m, _slot, card) => {
      const permanent = parseSearchFilter('permanent card', card);
      return permanent === null
        ? null
        : [
            {
              op: 'graveyardToBattlefieldEach',
              filter: allOf(permanent, not(ofType('Land'))),
              minManaValue: { kind: 'xValue' },
              maxManaValue: { kind: 'xValue' },
            },
          ];
    },
  ],
  // Legion's Initiative.
  [
    /^exile all creatures you control\. at the beginning of the next combat, return those cards to the battlefield under their owner's control and those creatures gain haste until end of turn$/,
    () => [
      { op: 'exileEach', selector: allOf(ofType('Creature'), YOURS) },
      { op: 'returnExiledThisWayAtNextEndStep', at: 'beginningOfCombat', haste: true },
    ],
  ],
  // Saffi Eriksdotter.
  [
    /^when target creature is put into your graveyard this turn, return that card to the battlefield$/,
    (_m, slot) => [
      {
        op: 'registerDelayedTrigger',
        when: 'dies',
        target: slot({ kind: 'creature' }),
        sameObject: true,
        ownedByYou: true,
        expiry: 'cleanup',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'returnDiedTriggerObject', returnUnder: 'sourceController' }],
          description: 'Return that card to the battlefield',
        },
      },
    ],
  ],
  // Mount Doom.
  [
    /^choose up to (\w+) creatures, then destroy the rest$/,
    (m) => {
      const upTo = parseAmount(m[1] as string);
      return upTo === null
        ? null
        : [{ op: 'destroyAllButChosen', selector: ofType('Creature'), chooser: 'you', upTo }];
    },
  ],
  // Arcum Dagsson: the search doesn't depend on the sacrifice.
  [
    /^target artifact creature's controller sacrifices it\. that player may search their library for a noncreature artifact card, put it onto the battlefield, then shuffle$/,
    (_m, slot) => {
      const target = slot({ kind: 'creature', filter: ofType('Artifact') });
      return [
        { op: 'sacrifice', target },
        {
          op: 'playersSearchLibrary',
          players: { controllerOf: target },
          filter: allOf(ofType('Artifact'), not(ofType('Creature'))),
          destination: { zone: 'battlefield' },
          optional: true,
        },
      ];
    },
  ],
  // Eden, Seat of the Sanctum.
  [
    new RegExp(
      `^mill (\\w+) cards\\. then you may sacrifice ${SELF}\\. when you do, return another target permanent card from your graveyard to your hand$`,
    ),
    (m, _slot, card) => {
      const count = parseAmount(m[1] as string);
      const permanent = parseSearchFilter('permanent card', card);
      if (count === null || permanent === null) return null;
      return [
        { op: 'mill', count: constant(count) },
        {
          op: 'chooseOne',
          options: [
            {
              description: `Sacrifice ${card.name}`,
              effects: [
                {
                  op: 'sacrificeSourceThenReflexive',
                  then: {
                    kind: 'triggered',
                    targets: [
                      {
                        kind: 'cardInGraveyard',
                        graveyardOwnerScope: 'controller',
                        filter: allOf(OTHER, permanent),
                      },
                    ],
                    effects: [{ op: 'graveyardToHand', target: 0 }],
                    description:
                      'Return another target permanent card from your graveyard to your hand',
                  },
                },
              ],
            },
            { description: "Don't sacrifice it", effects: [] },
          ],
        },
      ];
    },
  ],
];

/** "Up to X target creatures you control", X worked out as the ability is activated. */
function upToYourCreatures(atMost: Value): TargetSpec {
  return { kind: 'creature', controller: 'you', count: { min: 0, max: Infinity }, atMost };
}

const COLOR_LETTERS: Record<string, Color> = {
  white: 'W',
  blue: 'U',
  black: 'B',
  red: 'R',
  green: 'G',
};

/** Every nonempty set of colors, the fewest colors first. */
const COLOR_SETS: readonly (readonly string[])[] = Array.from({ length: 31 }, (_, index) =>
  ['white', 'blue', 'black', 'red', 'green'].filter((_name, bit) => ((index + 1) >> bit) & 1),
).sort((a, b) => a.length - b.length);

export function parseActivatedBlock(
  text: string,
  card: OracleCard,
  costs: readonly AbilityCost[],
  targets: TargetSpec[],
): BlockReading | null {
  const body = text.toLowerCase().trim().replace(/\.$/, '');
  for (const [pattern, read] of [...BLOCKS, ...FINAL_ACTIVATED, ...LOOSE_ACTIVATED]) {
    const match = body.match(pattern);
    if (match === null) continue;
    const slots: TargetSpec[] = [];
    const reading = read(match, (spec) => targets.length + slots.push(spec) - 1, card);
    if (reading === null) continue;
    const block = Array.isArray(reading) ? { effects: reading } : reading;
    if (readsCostObject(block.effects) && !takesOneObject(costs)) continue;
    targets.push(...slots);
    return block;
  }
  return null;
}
