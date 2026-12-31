/**
 * A fourth set of one-off triggered abilities read whole, after `trigger-feats.ts`: "exile all cards
 * from that player's hand, then they draw that many cards" (Elder Brain), "becomes a copy of that
 * card, except its name is …" (Lazav, Dimir Mastermind). Every reading covers the whole body, or
 * none of it.
 */

import { parseManaCost, type ParsedManaCost } from '../../mana/cost';

import type { Effect, TargetSpec, TriggerHead } from '../ability';
import { countPermanents, type Condition } from '../condition';
import {
  allOf,
  anyOf,
  not,
  ofColor,
  ofSubtype,
  ofSupertype,
  ofType,
  type Selector,
  YOURS,
} from '../selector';
import { CITIZEN_1_1_GREEN_WHITE, creatureToken } from '../tokens';
import { graveyardCardTarget } from '../target-builders';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { Reading, Result } from './trigger-forms';

const CREATURE = ofType('Creature');
const LAND = ofType('Land');
const CREATURE_YOU_CONTROL = allOf(CREATURE, YOURS);
const X: Value = { kind: 'spellManaValue' };
const PLUS = '+1/+1';

const INSECT_1_1_GREEN = creatureToken({
  name: 'Insect',
  subtypes: ['Insect'],
  colors: ['G'],
  power: 1,
  toughness: 1,
});
const HERO_1_1 = creatureToken({
  name: 'Hero',
  subtypes: ['Hero'],
  colors: [],
  power: 1,
  toughness: 1,
});
const RAGAVAN_2_1 = creatureToken({
  name: 'First Mate Ragavan',
  subtypes: ['Monkey', 'Pirate'],
  colors: ['R'],
  power: 2,
  toughness: 1,
  legendary: true,
});

const permanent = (selector: Selector) => ({ kind: 'permanent' as const, selector });

/** Heads with an event, or a view of one, that nothing else reads. */
export const DEED_HEADS: readonly (readonly [RegExp, TriggerHead])[] = [
  // Mindblade Render: once for all the combat damage dealt at once, whoever controls the Warrior.
  [
    /^whenever your opponents are dealt combat damage, if any of that damage was dealt by a warrior, (.*)$/,
    {
      when: 'dealsCombatDamageToPlayer',
      subject: permanent(ofSubtype('Warrior')),
      aggregate: true,
      toOpponent: true,
    },
  ],
  // Deep Gnome Terramancer.
  [
    /^whenever one or more lands enter under an opponent's control without being played, (.*)$/,
    {
      when: 'enters',
      subject: permanent(allOf(LAND, not(YOURS))),
      aggregate: true,
      entersWithoutBeingPlayed: true,
    },
  ],
  // Fall of Cair Andros: the amount is the excess.
  [
    /^whenever a creature an opponent controls is dealt excess noncombat damage, (.*)$/,
    {
      when: 'dealtDamage',
      subject: permanent(allOf(CREATURE, not(YOURS))),
      noncombat: true,
      excess: true,
    },
  ],
  // Crawling Sensation.
  [
    /^whenever one or more land cards are put into your graveyard from anywhere for the first time each turn, (.*)$/,
    {
      when: 'putIntoGraveyardFromAnywhere',
      subject: permanent(allOf(LAND, YOURS)),
      fromAnyOrigin: true,
      aggregate: true,
      firstLandsThisTurn: true,
    },
  ],
];

export function parseTriggerDeedHead(
  line: string,
): (EventHead & { implicitCondition?: Condition }) | null {
  for (const [phrase, head] of DEED_HEADS) {
    const m = line.match(phrase);
    if (m !== null)
      return {
        heads: [head],
        body: m[1] as string,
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
const castHead = (r: Reading): boolean => every(r, (head) => head.when === 'castsSpell');
const slot = (r: Reading, spec: TargetSpec): number => r.targets.push(spec) - 1;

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

/** Copies that keep a name, and tokens that are copies. */
function copyBodies(r: Reading): Result {
  const { body, card } = r;
  const kept = card.name.toLowerCase();
  const named = (text: string): string => text.replaceAll(kept, '~');
  const own = { nameOverride: card.name, hasThisAbility: true as const };
  const said = named(body);
  if (
    /^~ becomes a copy of up to one other target creature you control, except (?:her|his|its|their) name is ~ and (?:she|he|it|they) (?:has|have) this ability\. then put a \+1\/\+1 counter on (?:her|him|it|them)$/.test(
      said,
    )
  ) {
    const target = slot(r, {
      kind: 'creature',
      filter: { kind: 'other' },
      controller: 'you',
      count: { min: 0, max: 1 },
    });
    const counted = r.say('put a +1/+1 counter on ~');
    return counted === null
      ? null
      : [
          {
            op: 'forEachChosen',
            targetSlot: target,
            then: [{ op: 'becomeCopyOf', ref: 'triggerObject', ...own }],
          },
          ...counted,
        ];
  }
  if (
    said ===
    'put a +1/+1 counter on ~ and tap target creature an opponent controls. then you may have ~ become a copy of that creature, except its name is ~ and it has vigilance and this ability'
  ) {
    const first = r.say('put a +1/+1 counter on ~');
    const tap = r.say('tap target creature an opponent controls');
    return first === null || tap === null
      ? null
      : [
          ...first,
          ...tap,
          {
            op: 'youMay',
            description: `have ${card.name} become a copy of that creature`,
            then: [{ op: 'becomeCopyOf', ref: 0, addKeywords: ['vigilance'], ...own }],
          },
        ];
  }
  if (
    said ===
      "you may have ~ become a copy of that card, except its name is ~, it's legendary in addition to its other types, and it has hexproof and this ability" &&
    every(r, (head) => head.when === 'putIntoGraveyardFromAnywhere')
  )
    return {
      optional: true,
      effects: [
        {
          op: 'becomeCopyOf',
          ref: 'triggerObject',
          addSupertypes: ['Legendary'],
          addKeywords: ['hexproof'],
          ...own,
        },
      ],
    };
  if (
    body ===
    "you may pay {1}{g} if ~ is attached to a creature you control. if you do, create a token that's a copy of that creature. if you didn't create a token this way, create a 1/1 green insect creature token"
  ) {
    const insect: Effect[] = [{ op: 'createToken', spec: INSECT_1_1_GREEN, count: constant(1) }];
    const host = allOf(CREATURE_YOU_CONTROL, { kind: 'attachedToSource' });
    return [
      conditional(
        countPermanents(host, 'all', '>=', 1),
        [
          conditional(
            { kind: 'mayPayMana', cost: mana('{1}{G}') },
            [{ op: 'createTokenCopyOf', ref: 'attachedToSource', count: constant(1) }],
            insect,
          ),
        ],
        insect,
      ),
    ];
  }
  if (
    body ===
      "create a token that's a copy of that creature except it's an artifact in addition to its other types. then exile all other tokens created with ~" &&
    every(r, (head) => head.when === 'enters' && watchesOne(head))
  )
    return [{ op: 'copyThenExileEarlierCopies', copy: { addTypes: ['Artifact'] } }];
  if (
    body ===
      `exile it. if you do, create a token that's a copy of that creature, except it's a spirit in addition to its other types and it has "when this token leaves the battlefield, return the exiled card to its owner's graveyard."` &&
    every(r, (head) => head.when === 'dies' && watchesOne(head))
  )
    return [{ op: 'copyDiedAndExileIt', copy: { addSubtypes: ['Spirit'] } }];
  if (
    body ===
      "you may pay {2}. if you do, at the beginning of the next end step, create a token that's a copy of that artifact" &&
    every(r, (head) => head.when === 'sacrificed')
  )
    return [
      conditional({ kind: 'mayPayMana', cost: mana('{2}') }, [{ op: 'copyTokenAtNextEndStep' }]),
    ];
  if (
    body ===
      "create a token that's a copy of it at the beginning of the next end step. the token enters with half that many +1/+1 counters on it, rounded down" &&
    every(r, (head) => head.when === 'dies' && isSelf(head))
  )
    return [{ op: 'copyTokenAtNextEndStep', halfCounters: PLUS }];
  if (
    body ===
      "exile target creature card from your graveyard. create a tapped and attacking token that's a copy of that card, except it's a 3/3 black wraith with menace. at the beginning of the next end step, exile that token unless ~ is your ring-bearer" &&
    every(r, isSelf)
  ) {
    const target = slot(r, graveyardCardTarget('controller', { filter: CREATURE }));
    return [
      { op: 'exileCard', target },
      {
        op: 'createTokenCopyOf',
        ref: target,
        count: constant(1),
        setColors: ['B'],
        setCreatureSubtypes: ['Wraith'],
        powerOverride: 3,
        toughnessOverride: 3,
        addKeywords: ['menace'],
        attacking: true,
      },
      { op: 'exileCreatedUnlessRingBearer' },
    ];
  }
  return null;
}

/** Spells cast, and cards to cast. */
function castBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
      "you may pay x life, where x is that spell's mana value. if you do, create a 1/1 colorless hero creature token and put x +1/+1 counters on it" &&
    castHead(r)
  )
    return {
      optional: true,
      effects: [
        {
          op: 'mayPayLifeThen',
          amount: X,
          required: true,
          then: [
            { op: 'createToken', spec: HERO_1_1, count: constant(1) },
            { op: 'putCountersOnCreatedTokens', counter: PLUS, count: X },
          ],
        },
      ],
    };
  if (
    body ===
      "you may return target creature card with mana value equal to that spell's mana value from your graveyard to your hand" &&
    castHead(r)
  ) {
    const target = r.alloc(
      'cardInGraveyard',
      allOf(CREATURE, { kind: 'manaValueIsX' }),
      undefined,
      'controller',
    );
    return { effects: [{ op: 'graveyardToHand', target }], optional: true, targetsX: X };
  }
  if (
    body.startsWith(
      "you may cast a spell with lesser mana value that shares a card type with it from your hand without paying its mana cost. if you don't, create first mate ragavan, a legendary 2/1 red monkey pirate creature token. it gains haste until end of turn",
    ) &&
    castHead(r)
  )
    return [
      {
        op: 'castSharingTypeElse',
        below: X,
        otherwise: [
          { op: 'createToken', spec: RAGAVAN_2_1, count: constant(1) },
          { op: 'grantCreatedTokensKeywordUntilEot', keyword: 'haste' },
        ],
      },
    ];
  if (
    body ===
      'exile an instant or sorcery card at random from your graveyard. then copy each card exiled with ~. you may cast any number of the copies without paying their mana costs' &&
    castHead(r)
  )
    return [
      {
        op: 'exileRandomThenCastLinkedCopies',
        filter: anyOf(ofType('Instant'), ofType('Sorcery')),
      },
    ];
  if (
    /^exile up to one target black card from your graveyard and copy it\. you may cast the copy\. if you do, you lose 2 life$/.test(
      body,
    )
  ) {
    const target = slot(r, {
      ...graveyardCardTarget('controller', { filter: ofColor('B') }),
      count: { min: 0, max: 1 },
    });
    const loss = r.say('you lose 2 life');
    if (loss === null) return null;
    return [
      {
        op: 'castCardCopies',
        from: 'targets',
        targetSlot: target,
        payingMana: true,
        ifCast: loss,
      },
    ];
  }
  if (
    body ===
    "counter target spell. if that spell is countered this way, exile it instead of putting it into its owner's graveyard, then you may cast it without paying its mana cost"
  ) {
    const target = slot(r, { kind: 'spell' });
    return [{ op: 'counterExileThenMayCast', target }];
  }
  if (
    body ===
    'each player exiles cards from the top of their library until they exile a nonland card. an opponent chooses a nonland card exiled this way. you may cast up to two spells from among the other cards exiled this way without paying their mana costs'
  )
    return [{ op: 'eachExilesNonlandThenCastOthers', casts: 2 }];
  if (
    body ===
      "exile all cards from that player's hand, then they draw that many cards. you may play lands and cast spells from among the exiled cards for as long as they remain exiled. if you cast a spell this way, you may spend mana as though it were mana of any color to cast it" &&
    every(r, (head) => head.when === 'attacks' && isSelf(head))
  )
    return [{ op: 'exileHandThenPlay' }];
  if (
    body ===
    "look at the top nine cards of target opponent's library, exile two of them face down, then put the rest on the bottom of their library in a random order. you may play the exiled cards for as long as they remain exiled. mana of any type can be spent to cast spells this way"
  )
    return [
      {
        op: 'exileFaceDownPlayable',
        library: slot(r, { kind: 'player', controller: 'opponent' }),
        from: { look: 9, rest: 'bottomRandom' },
        castOnly: false,
        anyType: true,
        count: 2,
      },
    ];
  return null;
}

/** Libraries searched, and cards put from them onto the battlefield. */
function libraryBodies(r: Reading): Result {
  const { body } = r;
  const demon = body.match(
    /^you may search your library for exactly two cards not named ~ that have different names\. if you do, reveal those cards\. an opponent chooses one of them\. put the chosen card into your hand and the other into your graveyard, then shuffle$/,
  );
  if (demon !== null)
    return {
      optional: true,
      effects: [
        {
          op: 'opponentSplitsSearch',
          filter: not({ kind: 'name', value: r.card.name }),
          max: 2,
          exact: true,
          different: 'names',
          opponentChooses: 1,
          chosen: 'hand',
          others: 'graveyard',
        },
      ],
    };
  if (
    body ===
    'each opponent may search their library for up to three basic land cards. they each put one of those cards onto the battlefield tapped under your control and the rest onto the battlefield tapped under their control. then each player who searched their library this way shuffles'
  )
    return [{ op: 'opponentsSearchForBoth', filter: allOf(ofSupertype('Basic'), LAND), count: 3 }];
  if (
    /^you may search your library for an aura card with mana value less than or equal to that aura and with a different name than each aura you control, put that card onto the battlefield attached to [^.,]+, then shuffle$/.test(
      body,
    ) &&
    every(r, (head) => head.when === 'enters' && watchesOne(head))
  )
    return [
      {
        op: 'searchAuraOntoSource',
        maxManaValue: { kind: 'manaValueOfTarget', target: 'triggerObject' },
      },
    ];
  if (
    body ===
    'look at the top six cards of your library. you may put any number of equipment cards from among them onto the battlefield. put the rest on the bottom of your library in a random order. when you put one or more equipment onto the battlefield this way, you may attach one of them to a samurai you control'
  )
    return [
      {
        op: 'putTopThenAttachOne',
        count: 6,
        filter: ofSubtype('Equipment'),
        host: allOf(ofSubtype('Samurai'), CREATURE_YOU_CONTROL),
      },
    ];
  if (
    body ===
    'scry 2, then you may reveal the top card of your library. if a creature card is revealed this way, put it onto the battlefield tapped and attacking. until your next turn, it gains trample if you control a dwarf and hexproof if you control an elf'
  )
    return [
      { op: 'scry', count: 2 },
      {
        op: 'mayRevealTopAttacking',
        filter: CREATURE,
        gains: [
          { keyword: 'trample', ifYouControl: allOf(ofSubtype('Dwarf'), YOURS) },
          { keyword: 'hexproof', ifYouControl: allOf(ofSubtype('Elf'), YOURS) },
        ],
      },
    ];
  if (
    body ===
      "put the top two cards of that player's library onto the battlefield face down under your control. they're 2/2 cyberman artifact creatures" &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer')
  )
    return [
      {
        op: 'putTopFaceDownAs',
        count: 2,
        changes: [{ op: { layer: 4, addTypes: ['Artifact'], addSubtypes: ['Cyberman'] } }],
      },
    ];
  if (
    body ===
      "you may return it to the battlefield face down under its owner's control. it's a forest land" &&
    every(r, (head) => head.when === 'dies' && watchesOne(head))
  )
    return {
      optional: true,
      effects: [
        {
          op: 'returnDiedTriggerObject',
          returnUnder: 'owner',
          faceDown: true,
          becomes: [{ op: { layer: 4, setTypes: ['Land'], setSubtypes: ['Forest'] } }],
        },
      ],
    };
  return null;
}

/** Counters, phasing, and everything else. */
function otherBodies(r: Reading): Result {
  const { body } = r;
  if (
    body ===
    'you may remove a counter from a creature or planeswalker you control. if you do, draw a card and create a 1/1 green and white citizen creature token'
  )
    return [
      {
        op: 'removeAnyCounterThen',
        selector: allOf(anyOf(CREATURE, ofType('Planeswalker')), YOURS),
        then: [
          { op: 'draw', count: constant(1) },
          { op: 'createToken', spec: CITIZEN_1_1_GREEN_WHITE, count: constant(1) },
        ],
      },
    ];
  if (
    body ===
    "each player may put two +1/+1 counters on a creature they control. if a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn"
  )
    return [{ op: 'playersMayPutCountersThenHoldOff', counter: PLUS, count: 2 }];
  // Noble Heritage.
  if (
    body ===
    'each player may put two +1/+1 counters on a creature they control. for each opponent who does, you gain protection from that player until your next turn'
  )
    return [
      { op: 'playersMayPutCountersThenHoldOff', counter: PLUS, count: 2, protection: true },
    ];
  if (
    body ===
    'put a hexproof counter on target creature. then move any number of counters from among creatures you control onto that creature'
  ) {
    const first = r.say('put a hexproof counter on target creature');
    return first === null ? null : [...first, { op: 'moveAnyCountersOnto', target: 0 }];
  }
  if (
    /^exile target creature that player controls and put a hit counter on that card\. that player loses the game if they own three or more exiled cards with hit counters on them\. ~'s owner shuffles ~ into their library$/.test(
      body,
    ) &&
    every(r, (head) => head.when === 'dealsCombatDamageToPlayer' && isSelf(head))
  ) {
    const target = slot(r, { kind: 'creature', controller: 'eventPlayer' });
    return [{ op: 'exileWithCounterThenLose', target, counter: 'hit', atLeast: 3 }];
  }
  if (
    body ===
    'that player chooses draw step, main phase, or combat phase. the player skips each instance of the chosen step or phase this turn'
  )
    return [{ op: 'eventPlayerSkipsChosenPart' }];
  if (
    body ===
    'target creature phases out until ~ leaves the battlefield. tap that creature as it phases in this way'
  )
    return [{ op: 'phaseOutUntilSourceLeaves', target: slot(r, { kind: 'creature' }) }];
  if (body === 'amass orcs x, where x is that excess damage')
    return every(r, (head) => head.when === 'dealtDamage' && head.excess === true)
      ? [{ op: 'amass', subtype: 'Orc', count: { kind: 'damageDealt' } }]
      : null;
  return null;
}

export const DEED_BODIES: readonly ((r: Reading) => Result)[] = [
  copyBodies,
  castBodies,
  libraryBodies,
  otherBodies,
];
