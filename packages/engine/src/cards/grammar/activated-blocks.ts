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
  not,
  ofColor,
  ofSubtype,
  ofSupertype,
  ofType,
  OTHER,
  YOURS,
  type Selector,
} from '../selector';
import { takesOneObject } from '../source-identity';
import { TREASURE } from '../tokens';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseCounterList } from './counter-lists';
import { parseSearchFilter, parseSpellFilter } from './subject';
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

type Block = (match: RegExpMatchArray, slot: Slot, card: OracleCard) => Effect[] | null;

const whenCostObject = (selector: Selector, then: Effect[], otherwise: Effect[]): Effect => ({
  op: 'conditionalEffect',
  condition: { kind: 'costObjectMatches', selector },
  then,
  else: otherwise,
});

const thisTurn = (rule: RuleStatic): Effect[] => [
  { op: 'thisTurnAbility', abilities: [], ruleStatics: [rule] },
];

/** The instruction needs exactly one object to have paid for the ability. */
function readsCostObject(effects: readonly Effect[]): boolean {
  return effects.some(
    (effect) =>
      effect.op === 'createTokenCopyOfCostObject' ||
      (effect.op === 'searchLibrary' && effect.sharesCreatureTypeWithCostObject === true) ||
      (effect.op === 'conditionalEffect' && effect.condition.kind === 'costObjectMatches'),
  );
}

const BLOCKS: readonly (readonly [RegExp, Block])[] = [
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
];

const COLOR_LETTERS: Record<string, Color> = {
  white: 'W',
  blue: 'U',
  black: 'B',
  red: 'R',
  green: 'G',
};

export function parseActivatedBlock(
  text: string,
  card: OracleCard,
  costs: readonly AbilityCost[],
  targets: TargetSpec[],
): Effect[] | null {
  const body = text.toLowerCase().trim().replace(/\.$/, '');
  for (const [pattern, read] of BLOCKS) {
    const match = body.match(pattern);
    if (match === null) continue;
    const slots: TargetSpec[] = [];
    const effects = read(match, (spec) => targets.length + slots.push(spec) - 1, card);
    if (effects === null || (readsCostObject(effects) && !takesOneObject(costs))) continue;
    targets.push(...slots);
    return effects;
  }
  return null;
}
