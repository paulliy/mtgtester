/**
 * Triggers and instructions that ask other players for an answer or watch what they do: "any player
 * may pay 5 life" (Dash Hopes), "look at target player's hand" and take a card (Vendilion Clique),
 * "counter that spell unless its controller discards a card" (Reality Smasher), Curses that watch
 * the enchanted player, and state triggers ("when ~ has no ice counters on it", CR 603.8).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, not, ofType, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import type { EventHead } from './event-heads';
import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseCardFilterPhrase, parseSpellFilter, type SlotAllocator } from './subject';
import { parseAmount } from './words';

const SPELL: Selector = anyOf(ofType('Instant'), ofType('Sorcery'));

const FORMS: readonly RegExp[] = [
  /\b(any (?:player|opponent) may (?:pay \d+ life|pay half their life, rounded up|have (?:it|~|this creature) deal \d+ damage to them))\. (If a player does, [^."\n]+)(?=\.|$)/i,
  /\b(look at target (?:player|opponent)'s hand)\. (You may exile a [^."\n]*?card from it until (?:~|this creature) leaves the battlefield)(?=\.|$)/i,
  /\b(look at target (?:player|opponent)'s hand)\. (You may choose a [^."\n]*?card from it)\. (If you do, that player [^."\n]+)(?=\.|$)/i,
  /\b(target opponent reveals their hand)\. (You may cast an? [^."\n]+? from among those cards without paying its mana cost)(?=\.|$)/i,
  /\b(exile (?:up to one )?target card from a graveyard)\. (If a [a-z]+ card is exiled this way, [^."\n]+)(?:\. (If a [a-z]+ card is exiled this way, [^."\n]+))?(?=\.|$)/i,
  /\b(sacrifice (?:~|it|this [a-z]+))\. (If you do, [^"\n]+?)(?=\.(?:\n|$)|$)/i,
  /\b((?:~|it|this creature) deals that much damage to any other target)\. (If a player is dealt damage this way, they can't gain life for the rest of the game)(?=\.|$)/i,
  /\b(you gain \d+ life)\. (Each opponent attacking that player does the same)(?=\.|$)/i,
  /\b(you may cast an? (?!instant or sorcery spell with mana value \d)[^."\n]+? from (?:your|a) graveyard(?: with mana value [^."\n]+?)? without paying its mana cost)\. (If that spell would be put into (?:your|a) graveyard, exile it instead)(?=\.|$)/i,
  /\b(you may cast an? [^."\n]+? with mana value less than or equal to [^."\n]+? from a graveyard without paying its mana cost)\. (If that spell would be put into a graveyard, exile it instead)(?=\.|$)/i,
  /\b(you may cast target [^."\n]+? card from your graveyard without paying its mana cost)\. (If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead)(?=\.|$)/i,
  /\b(you may exile that card from your graveyard)\. (If you do, until the end of your next turn, you may play that card)(?=\.|$)/i,
  /\b(that player sacrifices a creature of their choice)\. (If the player can't, [^."\n]+)(?=\.|$)/i,
  /\b(that player creates an? [^".\n]+? creature token with "[^"\n]+?\.")(?:\.)? (The token is goaded for the rest of the game)(?=\.|$)/i,
  /\b(counter that spell)\. (That player creates X [^."\n]+? tokens(?: with [a-z, ]+?)?, where X is the spell's mana value)(?=\.|$)/i,
];

export function mergeAnswerForms(line: string, fragments: [string, string][]): string {
  // "You may draw cards equal to its power. If you do, discard that many cards" (Horrid
  // Shadowspinner) is one yes and one instruction.
  const drawn = line.replace(
    /\b(you may draw cards equal to its power)\. If you do, (discard that many cards)(?=\.|$)/i,
    (whole, first: string, then: string) => {
      const merged = `${first}, then ${then}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
  // "Put a +1/+1 counter on him. When you do, he deals damage equal to the number of +1/+1 counters
  // on him to any other target" (Red Hulk): every pronoun is the source.
  const hulk = drawn.replace(
    /\bput a \+1\/\+1 counter on (?:him|her)\. When you do, s?he deals damage equal to the number of \+1\/\+1 counters on (?:him|her) to any other target(?=\.|$)/i,
    (whole) => {
      const merged =
        'put a +1/+1 counter on ~. When you do, it deals damage equal to the number of +1/+1 counters on it to any other target';
      fragments.push([merged, whole]);
      return merged;
    },
  );
  return mergeForms(FORMS, hulk, fragments);
}

type Head = EventHead & { implicitCondition?: Condition };
const SELF_NAME = '(?:~|this (?:creature|artifact|enchantment|land|aura|permanent))';
const AT_UPKEEP = /^at the beginning of enchanted player's upkeep, (.*)$/;
const ATTACKS_ENCHANTED =
  /^whenever a player attacks enchanted player with one or more creatures, (.*)$/;
const COMBAT_DAMAGED = new RegExp(`^whenever ${SELF_NAME} is dealt combat damage, (.*)$`);
const NO_COUNTERS = new RegExp(`^when ${SELF_NAME} has no ([a-z]+) counters on it, (.*)$`);
const MANY_COUNTERS = new RegExp(
  `^when ${SELF_NAME} has ([a-z]+) or more ([a-z]+) counters on it, (.*)$`,
);
const CONTROLS_NO = /^when you control no ([a-z ]+), (.*)$/;
const VALUE_IS_COUNTERS = new RegExp(
  `^whenever a player casts a spell with mana value equal to the number of ([a-z]+) counters on ${SELF_NAME}, (.*)$`,
);

/**
 * "Whenever one or more creatures attack, … each of those creatures …" (Lightmine Field): every
 * attacker one player declares, read before the plainer head that only counts them.
 */
export function parseEachAttackerHead(line: string): Head | null {
  const m = line.match(
    /^whenever one or more creatures attack, (.* deals damage to each of those creatures .*)$/,
  );
  return m === null
    ? null
    : { heads: [{ when: 'attackDeclared', attacker: 'any' }], body: m[1] as string };
}

/** Heads the older readings do not cover. */
export function parseAnswerHead(
  line: string,
  card: OracleCard,
  parseHead: (text: string) => { heads: TriggerHead[]; body: string } | null,
): Head | null {
  const isCurse = card.subtypes.includes('Aura');
  const upkeep = line.match(AT_UPKEEP);
  if (upkeep !== null)
    return isCurse
      ? {
          heads: [{ when: 'upkeep', player: 'enchanted' }],
          body: (upkeep[1] as string).replace(/^this aura /, '~ '),
        }
      : null;
  // The Aura's own event as attackers are declared; the event player is the attacking player.
  const attacked = line.match(ATTACKS_ENCHANTED);
  if (attacked !== null)
    return isCurse
      ? {
          heads: [{ when: 'enchantedPlayerAttacked', subject: { kind: 'self' } }],
          body: (attacked[1] as string).replace(/^that attacking player /, 'that player '),
        }
      : null;
  const damaged = line.match(COMBAT_DAMAGED);
  if (damaged !== null)
    return {
      heads: [{ when: 'dealtDamage', subject: { kind: 'self' }, combat: true }],
      body: damaged[1] as string,
    };
  const state = parseState(line, card);
  if (state !== null) return state;
  const equal = line.match(VALUE_IS_COUNTERS);
  if (equal !== null)
    return {
      heads: [
        {
          when: 'castsSpell',
          caster: 'each',
          manaValueIsCounters: equal[1] as string,
        },
      ],
      body: equal[2] as string,
    };
  // "When a player casts a spell" (Standstill), printed with "when" because it happens only once.
  if (/^when a player casts a spell, /.test(line))
    return parseHead(line.replace(/^when /, 'whenever '));
  // "Whenever another colorless creature you control enters" (Eldrazi Mimic).
  const colorless = line.match(/^whenever another colorless (.+? enters, .*)$/);
  if (colorless !== null) {
    const head = parseHead(`whenever another ${colorless[1] as string}`);
    const [only, ...more] = head?.heads ?? [];
    if (head === null || only?.when !== 'enters' || more.length > 0) return null;
    if (only.subject.kind !== 'permanent') return null;
    return {
      heads: [
        {
          ...only,
          subject: {
            kind: 'permanent',
            selector: allOf(only.subject.selector, { kind: 'isColorless' }),
          },
        },
      ],
      body: head.body,
    };
  }
  return null;
}

/** State triggers (CR 603.8): they watch how things are rather than something happening. */
function parseState(line: string, card: OracleCard): Head | null {
  const made = (state: Condition, body: string): Head => ({
    heads: [{ when: 'stateIs', state }],
    body,
  });
  const none = line.match(NO_COUNTERS);
  if (none !== null)
    return made(
      { kind: 'sourceHasCounters', counter: none[1] as string, cmp: '<=', n: 0 },
      none[2] as string,
    );
  const many = line.match(MANY_COUNTERS);
  if (many !== null) {
    const n = parseAmount(many[1] as string);
    return n === null
      ? null
      : made(
          { kind: 'sourceHasCounters', counter: many[2] as string, cmp: '>=', n },
          many[3] as string,
        );
  }
  const lacking = line.match(CONTROLS_NO);
  if (lacking !== null) {
    const noun = (lacking[1] as string).replace(/s$/, '');
    const filter = parseCardFilterPhrase(`${noun} card`, card);
    return filter === null
      ? null
      : made(
          { kind: 'countPermanents', selector: filter, scope: 'you', cmp: '<=', n: 0 },
          lacking[2] as string,
        );
  }
  return null;
}

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseAnswerSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseOffers(s, sentence) ??
    parseHands(s, alloc, card) ??
    parseGraveyards(s, alloc, card, opts, sentence) ??
    parseReplies(s, alloc, card, opts, sentence)
  );
}

function parseOffers(s: string, sentence: Sentence): Effect[] | null {
  const offer = s.match(
    /^any (player|opponent) may (?:pay (\d+|half their) life(?:, rounded up)?|have (?:it|~|this creature) deal (\d+) damage to them); if a player does, (.+)$/,
  );
  if (offer === null) return null;
  const then: Effect[] | null =
    offer[4] === 'counter ~' ? [{ op: 'counterSourceSpell' }] : sentence(offer[4] as string);
  if (then === null) return null;
  const pays: Extract<Effect, { op: 'playersMayPayThen' }>['pays'] =
    offer[3] !== undefined
      ? { damage: Number(offer[3]) }
      : offer[2] === 'half their'
        ? 'halfLife'
        : { life: Number(offer[2]) };
  return [
    { op: 'playersMayPayThen', who: offer[1] === 'player' ? 'any' : 'opponents', pays, then },
  ];
}

/** "Look at target player's hand" and do something with a card in it. */
function parseHands(s: string, alloc: SlotAllocator, card: OracleCard): Effect[] | null {
  const look = s.match(
    /^look at target (player|opponent)'s hand; you may (exile|choose) an? ((?:[a-z]+ )?card) from it( until (?:~|this creature) leaves the battlefield)?(?:; if you do, that player (.+))?$/,
  );
  const cast = s.match(
    /^target opponent reveals their hand; you may cast an? (.+? spell) from among those cards without paying its mana cost$/,
  );
  if (cast !== null) {
    const filter = parseSpellFilter(`a ${cast[1] as string}`, card);
    return filter === null
      ? null
      : [
          {
            op: 'takeFromHand',
            target: alloc('player', undefined, 'opponent'),
            reveal: true,
            filter,
            take: 'castFree',
          },
        ];
  }
  if (look === null) return null;
  const noun = look[3] as string;
  const filter: Selector | null = noun === 'card' ? null : parseCardFilterPhrase(noun, card);
  if (noun !== 'card' && filter === null) return null;
  const take =
    look[2] === 'exile' && look[4] !== undefined && look[5] === undefined
      ? ('exileUntilSourceLeaves' as const)
      : look[2] === 'choose' && look[4] === undefined
        ? look[5] === 'discards that card, then draws a card'
          ? ('discardThenDraw' as const)
          : look[5] ===
              'reveals the chosen card, puts it on the bottom of their library, then draws a card'
            ? ('bottomThenDraw' as const)
            : null
        : null;
  if (take === null) return null;
  const target = look[1] === 'opponent' ? alloc('player', undefined, 'opponent') : alloc('player');
  return [
    { op: 'lookAtHand', target },
    { op: 'takeFromHand', target, ...(filter === null ? {} : { filter }), take },
  ];
}

function parseGraveyards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  // "Exile up to one target card from a graveyard. If a creature card is exiled this way, …".
  const exiles = s.match(
    /^exile (up to one )?target card from a graveyard; (if a [a-z]+ card is exiled this way, .+)$/,
  );
  if (exiles !== null) {
    const branches: { filter: Selector; effects: Effect[] }[] = [];
    for (const part of (exiles[2] as string).split('; ')) {
      const one = part.match(/^if a ([a-z]+ card) is exiled this way, (.+)$/);
      const filter = one === null ? null : parseCardFilterPhrase(one[1] as string, card);
      const effects =
        one === null ? null : sentence((one[2] as string).replace(/^this creature /, '~ '));
      if (filter === null || effects === null) return null;
      branches.push({ filter, effects });
    }
    if (exiles[1] === undefined)
      return [
        {
          op: 'exileCardThenByType',
          target: alloc('cardInGraveyard', undefined, undefined, 'any'),
          branches,
        },
      ];
    if (opts.allocCount === undefined) return null;
    return [
      {
        op: 'exileCardThenByType',
        targetSlot: opts.allocCount('cardInGraveyard', { min: 0, max: 1 }, undefined, undefined, {
          graveyardOwnerScope: 'any',
        }),
        branches,
      },
    ];
  }
  const cast = s.match(
    /^(?:you may )?cast an? (.+?)( from your graveyard)?(?: with mana value (?:(\d+) or less|less than or equal to (.+?)))?( from (?:your|a) graveyard)? without paying its mana cost; if that spell would be put into (?:your|a) graveyard, exile it instead$/,
  );
  if (cast !== null) {
    const filter = parseSpellFilter(`a ${cast[1] as string}`, card);
    const from = (cast[2] ?? cast[5]) as string | undefined;
    if (filter === null || from === undefined || (cast[2] !== undefined && cast[5] !== undefined))
      return null;
    const bound =
      cast[4] === undefined ? undefined : parseDynamicCountValue(cast[4] as string, card);
    if (bound === null) return null;
    const castBelow: Value | undefined =
      cast[3] !== undefined
        ? constant(Number(cast[3]) + 1)
        : bound === undefined
          ? undefined
          : { kind: 'plus', n: 1, of: bound };
    return [
      {
        op: 'castOneFree',
        from: from === ' from a graveyard' ? 'anyGraveyard' : 'yourGraveyard',
        filter,
        ...(castBelow === undefined ? {} : { castBelow }),
        exileInstead: true,
      },
    ];
  }
  if (
    /^(?:you may )?cast target instant, sorcery, or artifact card from your graveyard without paying its mana cost; if an instant or sorcery spell cast this way would be put into your graveyard, exile it instead$/.test(
      s,
    )
  )
    return [
      {
        op: 'castTargetFromGraveyardFree',
        target: alloc('cardInGraveyard', anyOf(SPELL, ofType('Artifact')), undefined, 'controller'),
        exileInstead: 'instantOrSorcery',
        ...(s.startsWith('you may') ? { optional: true as const } : {}),
      },
    ];
  // Moonstone, Harsh Mistress. The first "you may" is the ability's own when already read.
  if (
    /^(?:you may )?exile that card from your graveyard; if you do, until the end of your next turn, you may play that card$/.test(
      s,
    ) &&
    opts.discardTrigger === true
  )
    return [{ op: 'exileToPlay', what: 'discarded', until: 'endOfYourNextTurn' }];
  return null;
}

/** Answers to the spell, damage or attack that caused the trigger. */
function parseReplies(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  // "Target opponent creates The Void, a legendary 5/5 …" (The Sentry, Golden Guardian).
  const gives = s.match(/^target opponent creates ([a-z ]+, a legendary .+)$/);
  if (gives !== null) {
    const name = (gives[1] as string).split(',')[0] as string;
    const [made, ...more] =
      sentence(`create ${(gives[1] as string).replace(`"${name} `, '"~ ')}`) ?? [];
    if (made?.op !== 'createToken' || more.length > 0) return null;
    return [
      {
        op: 'createTokenForPlayer',
        target: alloc('player', undefined, 'opponent'),
        spec: made.spec,
        count: made.count,
      },
    ];
  }
  if (s === 'counter that spell unless its controller discards a card')
    return opts.targetedTrigger === true || opts.castSpellTrigger === true
      ? [{ op: 'counterTriggeringObject', unlessDiscards: true }]
      : null;
  const birds = s.match(
    /^counter that spell; that player creates x (.+? tokens(?: with [a-z, ]+)?), where x is the spell's mana value$/,
  );
  if (birds !== null) {
    if (opts.castSpellTrigger !== true) return null;
    const [made, ...more] = sentence(`create two ${birds[1] as string}`) ?? [];
    if (made?.op !== 'createToken' || more.length > 0) return null;
    return [
      { op: 'counterTriggeringObject' },
      {
        op: 'createTokenForPlayer',
        target: 'eventPlayer',
        spec: made.spec,
        count: { kind: 'spellManaValue' },
      },
    ];
  }
  // "That player creates a 4/2 red Pirate creature token with …. The token is goaded for the rest of
  // the game" (Nettling Nuisance); "that player may create a tapped 2/2 …" (Shallow Graves).
  const theirs = s.match(
    /^that player (may create|creates) (a (tapped )?.+? tokens?(?: with ".+")?)(; the token is goaded for the rest of the game)?$/,
  );
  if (theirs !== null && opts.eventPlayer === true && (theirs[3] ?? theirs[4]) !== undefined) {
    const [made, ...more] = sentence(`create ${theirs[2] as string}`) ?? [];
    if (made?.op !== 'createToken' || more.length > 0) return null;
    return [
      {
        op: 'createTokenForPlayer',
        target: 'eventPlayer',
        spec: made.spec,
        count: made.count,
        ...(theirs[1] === 'may create' ? { optional: true as const } : {}),
        ...(made.tapped === true ? { tapped: true as const } : {}),
        ...(theirs[4] === undefined ? {} : { goadedForRestOfGame: true as const }),
      },
    ];
  }
  const nemesis = s.match(
    /^(?:~|it|this creature) deals that much damage to any other target; if a player is dealt damage this way, they can't gain life for the rest of the game$/,
  );
  if (nemesis !== null && opts.thatMany !== undefined)
    return [
      {
        op: 'dealDamage',
        target: alloc('anyTarget', not({ kind: 'self' })),
        amount: opts.thatMany,
        noLifeGainForRestOfGame: true,
      },
    ];
  const curse = s.match(/^you gain (\d+) life; each opponent attacking that player does the same$/);
  if (curse !== null)
    return opts.enchantedPlayerAttacked === true
      ? [
          { op: 'gainLife', amount: constant(Number(curse[1])) },
          {
            op: 'gainLifeTarget',
            target: 'eventPlayer',
            amount: constant(Number(curse[1])),
            onlyOpponent: true,
          },
        ]
      : null;
  // "Sacrifice this enchantment. If you do, …" (Standstill, Dark Depths).
  const sacrifices = s.match(/^sacrifice (?:~|it|this [a-z]+); if you do, (.+)$/);
  if (sacrifices !== null) {
    if (/^sacrifice it;/.test(s) && opts.selfSubject !== true) return null;
    const rest = sacrifices[1] as string;
    const draws = rest.match(/^each of that player's opponents draws (\w+) cards?$/);
    const n = draws === null ? null : parseAmount(draws[1] as string);
    const then =
      draws !== null
        ? n === null || opts.eventPlayer !== true
          ? null
          : ([
              { op: 'opponentsOfDrawAndGain', player: 'eventPlayer', cards: n, life: constant(0) },
            ] satisfies Effect[])
        : sentence(rest);
    return then === null ? null : [{ op: 'sacrificeSourceThen', then }];
  }
  const wasitora = s.match(
    /^that player sacrifices a creature of their choice; if the player can't, (?:you )?(.+)$/,
  );
  if (wasitora !== null && opts.eventPlayer === true) {
    const otherwise = sentence(wasitora[1] as string);
    return otherwise === null ? null : [{ op: 'eventPlayerSacrificesCreatureOrElse', otherwise }];
  }
  if (
    opts.attackGroup === true &&
    /^(?:~|this enchantment) deals damage to each of those creatures equal to the number of attacking creatures$/.test(
      s,
    )
  )
    return [
      {
        op: 'damageAttackGroup',
        amount: {
          kind: 'countPermanents',
          selector: { kind: 'combatRole', role: 'attacking' },
          scope: 'all',
        },
      },
    ];
  // Eldrazi Mimic, Belligerent Yearling.
  const mimic = s.match(
    /^(?:you may )?(?:have )?(?:~|this creature)'s base power (and toughness )?become equal to that creature's power( and toughness)? until end of turn$/,
  );
  if (mimic !== null && (mimic[1] === undefined) === (mimic[2] === undefined)) {
    if (opts.triggerObject !== true) return null;
    return [
      {
        op: 'changeCharacteristics',
        target: 'source',
        changes: [
          {
            op:
              mimic[1] === undefined
                ? { layer: 7, sublayer: 'b', setPower: { kind: 'powerOfTriggerObject' } }
                : {
                    layer: 7,
                    sublayer: 'b',
                    power: { kind: 'powerOfTriggerObject' },
                    toughness: { kind: 'toughnessOfTriggerObject' },
                  },
          },
        ],
      },
    ];
  }
  if (
    s === 'draw cards equal to its power, then discard that many cards' &&
    opts.selfSubject === true
  )
    return [
      { op: 'draw', count: { kind: 'powerOfSource' } },
      { op: 'discard', count: { kind: 'powerOfSource' } },
    ];
  // "~ deals 1 damage to that player or a planeswalker that player controls" (Pierced Heart).
  const pierced = s.match(
    /^(?:~|this aura) deals (\d+) damage to that player or a planeswalker that player controls$/,
  );
  if (pierced !== null)
    return opts.eventPlayer === true
      ? [{ op: 'damageEventPlayerOrPlaneswalker', amount: constant(Number(pierced[1])) }]
      : null;
  // "If that spell has mana value 5 or greater, …" (Herald of Ilharg).
  const big = s.match(/^if that spell has mana value (\d+) or greater, (.+)$/);
  if (big !== null && opts.castSpellTrigger === true) {
    const then = sentence(
      (big[2] as string).replace(
        /^this creature deals damage equal to the number of counters on it /,
        '~ deals damage equal to the number of counters on ~ ',
      ),
    );
    return then === null
      ? null
      : [
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'compareValues',
              left: { kind: 'spellManaValue' },
              cmp: '>=',
              right: constant(Number(big[1])),
            },
            then,
            else: [],
          },
        ];
  }
  // "Sacrifice this artifact and create X 2/2 green Monkey creature tokens, where X is that
  // creature's mana value" (Monkey Cage): made even when it could not be sacrificed.
  const cage = s.match(
    /^sacrifice (?:~|this artifact) and create x (.+? tokens), where x is that creature's mana value$/,
  );
  if (cage !== null && opts.triggerObject === true) {
    const [made, ...more] = sentence(`create two ${cage[1] as string}`) ?? [];
    if (made?.op !== 'createToken' || more.length > 0) return null;
    return [
      { op: 'sacrifice', target: 'source' },
      { ...made, count: { kind: 'manaValueOfTriggerObject' } },
    ];
  }
  // "Put a +1/+1 counter on target creature for each 1 life you gained" (Cradle of Vitality).
  if (s === 'put a +1/+1 counter on target creature for each 1 life you gained')
    return opts.thatMany === undefined
      ? null
      : [
          {
            op: 'putCounters',
            target: alloc('creature'),
            counter: '+1/+1',
            count: opts.thatMany,
          },
        ];
  // "Put a +1/+1 counter on that creature, it gains haste until end of turn, and it becomes a
  // Vampire in addition to its other types" (Olivia, Mobilized for War).
  const olivia = s.match(
    /^(put a \+1\/\+1 counter on that creature), it (gains haste until end of turn), and it becomes an? ([a-z]+) in addition to its other types$/,
  );
  if (olivia !== null && opts.triggerObject === true) {
    const counters = sentence(olivia[1] as string);
    const subtype = parseCardFilterPhrase(`${olivia[3] as string} card`, card);
    if (counters === null || subtype?.kind !== 'subtype') return null;
    return [
      ...counters,
      { op: 'grantKeywordUntilEot', target: 'triggerObject', keyword: 'haste' },
      {
        op: 'changeCharacteristics',
        target: 'triggerObject',
        changes: [{ op: { layer: 4, addSubtypes: [subtype.value] } }],
        duration: 'permanent',
      },
    ];
  }
  return null;
}
