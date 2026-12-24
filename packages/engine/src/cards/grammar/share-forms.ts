/**
 * Instructions each player follows for a share of what they have ("each player loses a third of
 * their life, then discards a third of the cards in their hand", Pox), cards taken from each
 * graveyard (Ghouls' Night Out), and follow-ups about an "up to one" target or the creature that
 * was dealt damage ("tap up to one target creature. You gain life equal to that creature's power",
 * Brightmare).
 */

import type { OracleCard } from '@mtg/shared';
import type { CharacteristicChange, Effect } from '../ability';
import {
  allOf,
  anyOf,
  ofType,
  OPPONENTS,
  OTHER,
  powerAtMost,
  withKeyword,
  YOURS,
  type Selector,
} from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import type { EventFormOptions } from './event-forms';
import type { EventHead } from './event-heads';
import { mergeForms } from './pile-forms';
import {
  parseCardFilterPhrase,
  parseSubject,
  parseTargetClause,
  type SlotAllocator,
} from './subject';

const UP_TO_ONE = { min: 0, max: 1 };

const FORMS: readonly RegExp[] = [
  /\b(each player loses (?:a third of|half) their life, then [^."\n]+)\. (Round (?:up|down) each time)(?=\.|$)/i,
  /\b(choose a number between 0 and 13)\. (Each player sacrifices that many creatures of their choice)(?=\.|$)/i,
  /\b(each opponent chooses an? [^."\n]+ card in their graveyard|for each player, choose an? [^."\n]+ card in that player's graveyard)\. (Put those cards onto the battlefield under your control)(?=\.|$)/i,
  /\b(each player sacrifices an? [^."\n]+ of their choice)\. (If you sacrificed a (?:creature|permanent) this way, you may return another permanent card from your graveyard to (?:the battlefield|your hand))(?=\.|$)/i,
  /\b(tap up to one target creature(?: and put [a-z]+ stun counters on it)?)\. (You gain life equal to that creature's power|If you control that creature, [^."\n]+)(?=\.|$)/i,
  /\b(return up to one other target nonland permanent you control to its owner's hand)\. (If it was a token, [^."\n]+)(?=\.|$)/i,
  /\b(put an? [a-z]+ counter on another target creature you control)\. (Draw a card if that creature's power is \d+ or less)(?=\.|$)/i,
  /\b(choose up to one other target creature)\. (Until end of turn, that creature has base power and toughness \d+\/\d+ and gains all creature types)(?=\.|$)/i,
  /\b(attach it to target creature you control)\. (That creature deals damage equal to its power to up to one target creature you don't control)(?=\.|$)/i,
  /\b(attach it to up to one target creature you control)\. (Destroy up to one other target creature)(?=\.|$)/i,
  /\b(each player may search their library for a card and put that card into their hand|each opponent may search their library for a creature card and put it onto the battlefield)\. (Then each player who searched their library this way shuffles)(?=\.|$)/i,
  /\b(choose target creature you don't control)\. (Each creature you control that's [^."\n]+ deals damage equal to its power to that creature)(?=\.|$)/i,
  /\b(choose target creature you control)\. (It deals damage equal to its power to each other creature)(?=\.|$)/i,
  /\b(return any number of target nonland, nontoken permanents you control to their owners' hands)\. (Draw a card for each card returned to your hand this way)(?=\.|$)/i,
  /\b(return target card from your graveyard to your hand, then choose an opponent)\. (That player returns a card from their graveyard to their hand)(?=\.|$)/i,
];

export function mergeShareForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

/** Damage events that name the creature dealt it, its source's controller, or a Curse's player. */
export function parseShareHead(
  line: string,
  parseHead: (line: string) => EventHead | null,
): EventHead | null {
  // "Whenever a source deals damage to this creature, that source's controller …" (Reaper of
  // Sheoldred, Phyrexian Obliterator).
  const source = line.match(
    /^whenever a source deals damage to (?:~|this creature), that source's controller (.*)$/,
  );
  if (source !== null)
    return {
      heads: [{ when: 'dealtDamageBySource', subject: { kind: 'self' } }],
      body: `that player ${source[1] as string}`,
    };
  const cursed = line.match(/^(whenever .+? deals combat damage to )enchanted player(, .*)$/);
  if (cursed !== null) {
    const head = parseHead(`${cursed[1] as string}a player${cursed[2] as string}`);
    const [only, ...more] = head?.heads ?? [];
    if (head === null || only?.when !== 'dealsCombatDamageToPlayer' || more.length > 0) return null;
    return { ...head, heads: [{ ...only, toEnchantedPlayer: true }] };
  }
  return null;
}

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseShareSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseShares(s, card) ??
    parseGraveyards(s, alloc, card, opts) ??
    parseChosen(s, opts, sentence) ??
    parseOneTarget(s, alloc, card, opts, sentence) ??
    parseEveryPlayer(s, card, opts) ??
    parseDamagedOrDamaging(s, alloc, opts)
  );
}

function parseShares(s: string, card: OracleCard): Effect[] | null {
  const shares = s.match(
    /^each player loses (a third of|half) their life, then (.+); round (up|down) each time$/,
  );
  if (shares !== null) {
    const share = shares[1] as string;
    const parts: ('life' | 'hand' | Selector)[] = ['life'];
    for (const text of (shares[2] as string).split(', then ')) {
      if (text === `discards ${share} the cards in their hand`) {
        parts.push('hand');
        continue;
      }
      const prefix = `sacrifices ${share} the `;
      const suffix = ' they control of their choice';
      if (!text.startsWith(prefix) || !text.endsWith(suffix)) return null;
      const noun = text.slice(prefix.length, -suffix.length);
      const selector = noun === 'permanents' ? allOf() : parseSubject(noun, card);
      if (selector === null) return null;
      parts.push(selector);
    }
    return [
      {
        op: 'eachPlayerLosesFraction',
        divisor: share === 'half' ? 2 : 3,
        round: shares[3] as 'up' | 'down',
        parts,
      },
    ];
  }
  if (
    s ===
    'choose a number between 0 and 13; each player sacrifices that many creatures of their choice'
  )
    return [
      {
        op: 'chooseOne',
        options: Array.from({ length: 14 }, (_, count) => ({
          effects: [{ op: 'sacrificeEachPlayer' as const, count, filter: 'creature' as const }],
          description: `Each player sacrifices ${count} creature${count === 1 ? '' : 's'}`,
        })),
      },
    ];
  return null;
}

const BLACK_ZOMBIE: CharacteristicChange[] = [
  { op: { layer: 5, setColors: ['B'], add: true } },
  { op: { layer: 4, addSubtypes: ['Zombie'] } },
];

function parseGraveyards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  const each = s.match(
    /^(?:(each opponent) chooses|for each player, choose) an? (.+? card) in (?:their|that player's) graveyard; put those cards onto the battlefield under your control(; they're black zombies in addition to their other colors and types and they gain decayed)?$/,
  );
  if (each !== null) {
    const filter = parseCardFilterPhrase(each[2] as string, card);
    if (filter === null) return null;
    return [
      {
        op: 'graveyardCardsUnderYourControl',
        whose: each[1] === undefined ? 'each' : 'opponents',
        chooser: each[1] === undefined ? 'you' : 'owner',
        filter,
        ...(each[3] === undefined
          ? {}
          : { becomes: [...BLACK_ZOMBIE, { op: { layer: 6, addKeyword: 'decayed' } }] }),
      },
    ];
  }
  const any = s.match(
    /^(?:then )?you put an? (.+? card) from a graveyard onto the battlefield under your control$/,
  );
  if (any !== null) {
    const filter = parseCardFilterPhrase(any[1] as string, card);
    return filter === null
      ? null
      : [{ op: 'graveyardCardsUnderYourControl', whose: 'any', chooser: 'you', filter }];
  }
  if (
    /^(?:then )?each creature you control becomes a phyrexian in addition to its other types$/.test(
      s,
    )
  )
    return [
      {
        op: 'changeCharacteristics',
        selector: allOf(ofType('Creature'), YOURS),
        changes: [{ op: { layer: 4, addSubtypes: ['Phyrexian'] } }],
        duration: 'permanent',
      },
    ];
  const destroyed = s.match(
    /^(destroy all creatures, then )?return a creature card put into a graveyard this way to the battlefield under your control(; it's a black zombie in addition to its other colors and types)?$/,
  );
  if (destroyed !== null)
    return [
      ...(destroyed[1] === undefined
        ? []
        : [{ op: 'destroyEach' as const, selector: ofType('Creature') }]),
      {
        op: 'returnDestroyedCard',
        filter: ofType('Creature'),
        ...(destroyed[2] === undefined ? {} : { becomes: BLACK_ZOMBIE }),
      },
    ];
  const sacrificed = s.match(
    /^each player sacrifices an? (.+?) of their choice; if you sacrificed a (creature|permanent) this way, you may return another permanent card from your graveyard to (the battlefield|your hand)$/,
  );
  if (sacrificed !== null) {
    const noun = sacrificed[1] as string;
    const kinds = noun.split(' or ').map((kind) => parseSubject(kind, card));
    if (kinds.some((kind) => kind === null)) return null;
    const filter = kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[]));
    if (sacrificed[2] === 'creature' && noun !== 'creature') return null;
    return [
      {
        op: 'sacrificeEachPlayer',
        count: 1,
        filter,
        youMayReturn: {
          zone: sacrificed[3] === 'your hand' ? 'hand' : 'battlefield',
          filter: parseCardFilterPhrase('permanent card', card) as Selector,
        },
      },
    ];
  }
  // "Return a creature card with mana value X or less from your graveyard to the battlefield
  // tapped" (Black Sun's Twilight): chosen as the spell resolves.
  if (
    s ===
    'return a creature card with mana value x or less from your graveyard to the battlefield tapped'
  )
    return opts.xBound === true || card.manaCost?.includes('{X}') === true
      ? [
          {
            op: 'returnOneFromYourGraveyardToBattlefield',
            filter: allOf(ofType('Creature'), { kind: 'manaValueAtMostX' }),
            tapped: true,
          },
        ]
      : null;
  if (s === 'return target creature card with infect from your graveyard to your hand')
    return [
      {
        op: 'graveyardToHand',
        target: alloc('cardInGraveyard', allOf(ofType('Creature'), withKeyword('infect'))),
      },
    ];
  if (
    s ===
    'return target card from your graveyard to your hand, then choose an opponent; that player returns a card from their graveyard to their hand'
  )
    return [
      { op: 'graveyardToHand', target: alloc('cardInGraveyard') },
      { op: 'chosenOpponentReturnsCard' },
    ];
  // "… from that player's graveyard" (Scion of Darkness): the player dealt the damage.
  if (
    s ===
      "put target creature card from that player's graveyard onto the battlefield under your control" &&
    opts.eventPlayer === true
  )
    return [
      {
        op: 'graveyardToBattlefield',
        target: alloc('cardInGraveyard', ofType('Creature'), undefined, 'eventPlayer'),
      },
    ];
  return null;
}

/** "Up to one target …" followed by a sentence about the one chosen, if any. */
function parseChosen(s: string, opts: EventFormOptions, sentence: Sentence): Effect[] | null {
  const { allocCount } = opts;
  if (allocCount === undefined) return null;
  const about = (targetSlot: number, text: string): Effect[] | null => {
    const mine = text.match(/^if you control that creature, (.+)$/);
    const then = sentence(mine === null ? text : (mine[1] as string), {
      ...opts,
      triggerObject: true,
    });
    if (then === null) return null;
    return [
      {
        op: 'forEachChosen',
        targetSlot,
        then:
          mine === null
            ? then
            : [
                {
                  op: 'conditionalEffect',
                  condition: { kind: 'triggerObjectMatches', selector: YOURS },
                  then,
                  else: [],
                },
              ],
      },
    ];
  };
  const taps = s.match(
    /^(tap up to one target creature(?: and put [a-z]+ stun counters on it)?); (.+)$/,
  );
  if (taps !== null) {
    const first = sentence(taps[1] as string);
    if (first?.[0]?.op !== 'tapEachChosen') return null;
    const then = about(first[0].targetSlot, taps[2] as string);
    return then === null ? null : [...first, ...then];
  }
  const bounced = s.match(/^(return up to one other target .+?); if it was a token, (.+)$/);
  if (bounced !== null) {
    const [first, ...more] = sentence(bounced[1] as string) ?? [];
    const ifToken = sentence(bounced[2] as string);
    return first?.op !== 'returnToHandEachChosen' || more.length > 0 || ifToken === null
      ? null
      : [{ ...first, ifToken }];
  }
  const shaped = s.match(
    /^choose up to one other target creature; until end of turn, that creature has base power and toughness (\d+)\/(\d+) and gains all creature types$/,
  );
  if (shaped !== null)
    return [
      {
        op: 'changeCharacteristics',
        targetSlot: allocCount('creature', UP_TO_ONE, undefined, OTHER),
        changes: [
          { op: { layer: 4, addAllCreatureTypes: true } },
          {
            op: {
              layer: 7,
              sublayer: 'b',
              power: constant(Number(shaped[1])),
              toughness: constant(Number(shaped[2])),
            },
          },
        ],
      },
    ];
  // "Attach it to up to one target creature you control. Destroy up to one other target creature"
  // (Phantom Blade): a trigger's later count slots never offer what an earlier slot chose.
  if (
    s ===
      'attach it to up to one target creature you control; destroy up to one other target creature' &&
    opts.selfSubject === true
  ) {
    const host = allocCount('creature', UP_TO_ONE, 'you');
    return [
      {
        op: 'forEachChosen',
        targetSlot: host,
        then: [{ op: 'attachSelfTo', target: 'triggerObject' }],
      },
      { op: 'destroyEachChosen', targetSlot: allocCount('creature', UP_TO_ONE) },
    ];
  }
  if (
    s ===
    "return any number of target nonland, nontoken permanents you control to their owners' hands; draw a card for each card returned to your hand this way"
  )
    return [
      {
        op: 'returnToHandEachChosen',
        targetSlot: allocCount('nonlandPermanent', { min: 0, max: Infinity }, 'you', {
          kind: 'not',
          of: { kind: 'isToken' },
        }),
        drawForYours: true,
      },
    ];
  if (s === 'any number of target opponents each discard their hands, then draw seven cards')
    return [
      {
        op: 'chosenPlayersDiscardHandsThenDraw',
        targetSlot: allocCount('player', { min: 0, max: Infinity }, 'opponent'),
        count: constant(7),
      },
    ];
  const salvation = s.match(
    /^(target player creates .+), then up to one target creature gets -1\/-1 until end of turn for each (zombie) that player controls$/,
  );
  if (salvation !== null) {
    const [made, ...more] = sentence(salvation[1] as string) ?? [];
    if (made?.op !== 'createTokenForPlayer' || more.length > 0) return null;
    const amount: Value = {
      kind: 'negate',
      of: {
        kind: 'countPermanentsControlledByTarget',
        target: made.target,
        selector: { kind: 'subtype', value: 'Zombie' },
      },
    };
    return [
      made,
      {
        op: 'pumpEachChosenUntilEot',
        targetSlot: allocCount('creature', UP_TO_ONE),
        power: amount,
        toughness: amount,
      },
    ];
  }
  return null;
}

/** Forms with one ordinary target and more than one thing said about it. */
function parseOneTarget(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const counter = s.match(
    /^(put an? [a-z]+ counter on another target creature you control); draw a card if that creature's power is (\d+) or less$/,
  );
  if (counter !== null) {
    const [put, ...more] = sentence(counter[1] as string) ?? [];
    if (put?.op !== 'putCounters' || more.length > 0) return null;
    return [
      put,
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'triggerObjectMatches',
          selector: powerAtMost(Number(counter[2])),
        },
        checkTarget: put.target,
        then: [{ op: 'draw', count: constant(1) }],
        else: [],
      },
    ];
  }
  if (
    s ===
    "attach it to target creature you control; that creature deals damage equal to its power to up to one target creature you don't control"
  ) {
    if (opts.selfSubject !== true || opts.allocCount === undefined) return null;
    const host = alloc('creature', undefined, 'you');
    return [
      { op: 'attachSelfTo', target: host },
      {
        op: 'dealDamageEachChosen',
        targetSlot: opts.allocCount('creature', UP_TO_ONE, 'opponent'),
        amount: { kind: 'powerOfTarget', target: host },
        source: host,
      },
    ];
  }
  const fights = s.match(/^enchanted creature fight (target creature .+)$/);
  if (fights !== null) {
    const clause = parseTargetClause((fights[1] as string).replace(/^target /, ''));
    if (clause?.kind !== 'creature' || !card.subtypes.includes('Aura')) return null;
    return [
      {
        op: 'fight',
        first: 'attachedToSource',
        second: alloc(clause.kind, clause.filter, clause.controller),
      },
    ];
  }
  const hunt = s.match(
    /^choose target creature you don't control; each creature you control that's (?:an? )?([a-z]+) or (?:an? )?([a-z]+) deals damage equal to its power to that creature$/,
  );
  if (hunt !== null) {
    const kinds = [hunt[1], hunt[2]].map((noun) => parseSubject(noun as string, card));
    if (kinds.some((kind) => kind === null)) return null;
    return [
      {
        op: 'creaturesDealPowerDamage',
        target: alloc('creature', undefined, 'opponent'),
        selector: allOf(ofType('Creature'), YOURS, anyOf(...(kinds as Selector[]))),
      },
    ];
  }
  if (
    s ===
    'choose target creature you control; it deals damage equal to its power to each other creature'
  ) {
    const target = alloc('creature', undefined, 'you');
    return [
      {
        op: 'damageEach',
        selector: ofType('Creature'),
        amount: { kind: 'powerOfTarget', target },
        source: target,
        exceptTarget: target,
      },
    ];
  }
  if (
    s ===
    'target creature you control deals x damage to any other target and x damage to itself, where x is its power'
  ) {
    const source = alloc('creature', undefined, 'you');
    const other = alloc('anyTarget', undefined, undefined, undefined, {
      differentFromSlots: [source],
    });
    const amount: Value = { kind: 'powerOfTarget', target: source };
    return [
      { op: 'dealDamage', target: other, amount, source },
      { op: 'dealDamage', target: source, amount, source },
    ];
  }
  if (s === 'remove a counter from target permanent')
    return [{ op: 'removeCounterOfAnyKind', target: alloc('permanent') }];
  if (
    s ===
    'target player returns each commander they control from the battlefield to the command zone'
  )
    return [{ op: 'commandersToCommandZone', target: alloc('player') }];
  return null;
}

function parseEveryPlayer(s: string, card: OracleCard, opts: EventFormOptions): Effect[] | null {
  if (
    s ===
    'each player discards all the cards in their hand, then creates that many 2/2 black zombie creature tokens'
  )
    return [
      {
        op: 'eachPlayerDiscardsHandForTokens',
        spec: {
          name: 'Zombie',
          typeLine: 'Creature — Zombie',
          types: ['Creature'],
          subtypes: ['Zombie'],
          colors: ['B'],
          power: 2,
          toughness: 2,
        },
      },
    ];
  if (
    /^(?:then )?each creature your opponents control gets -1\/-1 until end of turn for each poison counter its controller has$/.test(
      s,
    )
  )
    return [
      {
        op: 'pumpEachUntilEot',
        selector: allOf(ofType('Creature'), OPPONENTS),
        power: -1,
        toughness: -1,
        timesControllerPoison: true,
      },
    ];
  const wither = s.match(
    /^(?:then )?all creatures get -1\/-1 until end of turn for each (.+? you control)$/,
  );
  if (wither !== null) {
    const of = parseDynamicCountValue(
      `the number of ${(wither[1] as string).replace(' you control', 's you control')}`,
      card,
      opts,
    );
    return of === null
      ? null
      : [
          {
            op: 'pumpEachUntilEot',
            selector: ofType('Creature'),
            power: { kind: 'negate', of },
            toughness: { kind: 'negate', of },
          },
        ];
  }
  if (s === 'then each opponent may scry 1' || s === 'each opponent may scry 1')
    return [
      {
        op: 'opponentsMay',
        offer: [{ op: 'scry', count: 1 }],
        description: 'Scry 1',
        reward: [],
      },
    ];
  if (
    s ===
    'each player may search their library for a card and put that card into their hand; then each player who searched their library this way shuffles'
  )
    return [
      {
        op: 'playersSearchLibrary',
        players: 'each',
        filter: allOf(),
        destination: { zone: 'hand' },
        optional: true,
      },
    ];
  if (
    s ===
    'each opponent may search their library for a creature card and put it onto the battlefield; then each player who searched their library this way shuffles'
  )
    return [
      {
        op: 'playersSearchLibrary',
        players: 'eachOpponent',
        filter: ofType('Creature'),
        destination: { zone: 'battlefield' },
        optional: true,
      },
    ];
  return null;
}

/** Bodies of a damage trigger: about the creature dealt it, or the player dealt or dealing it. */
function parseDamagedOrDamaging(
  s: string,
  alloc: SlotAllocator,
  opts: EventFormOptions,
): Effect[] | null {
  if (s === 'destroy that creature at end of combat')
    return opts.triggerObject === true
      ? [
          {
            op: 'registerDelayedTrigger',
            when: 'endOfCombat',
            expiry: 'onFire',
            target: 'triggerObject',
            sameObject: true,
            ability: {
              kind: 'triggered',
              targets: [],
              effects: [{ op: 'destroy', target: 'triggerObject' }],
              description: 'Destroy that creature',
            },
          },
        ]
      : null;
  if (opts.eventPlayer !== true) return null;
  if (s === 'that player sacrifices that many permanents of their choice')
    return opts.thatMany === undefined
      ? null
      : [{ op: 'eventPlayerSacrificesPermanents', count: opts.thatMany }];
  if (s === 'that player discards a card for each poison counter they have')
    return [
      {
        op: 'discardTarget',
        target: 'eventPlayer',
        count: { kind: 'poisonCountersOfEventPlayer' },
      },
    ];
  return null;
}

/** "Forage. If you do, draw a card" (Treetop Sentries), once an ability's "you may" is taken. */
export function parseForageBlock(body: string, sentence: Sentence): Effect[] | null {
  const m = body.match(/^forage[.;] if you do, ([^.]+?)\.?$/);
  const then = m === null ? null : sentence(m[1] as string);
  return then === null ? null : [{ op: 'forageThen', then }];
}

/** "Sacrifice another creature. If you do, you gain X life and draw X cards …" (Disciple of Freyalise). */
export function parseSacrificeForPowerBlock(body: string): Effect[] | null {
  return /^sacrifice another creature\. if you do, you gain x life and draw x cards, where x is that creature's power\.?$/.test(
    body,
  )
    ? [{ op: 'sacrificeAndDrawForPower' }]
    : null;
}
