/**
 * One-shot instructions whose sentences lean on each other or on the damage just dealt: "If that
 * creature would die this turn, exile it instead" (Bleed Dry), "When that creature dies this turn,
 * …" (Turn Inside Out), "Destroy the rest" (Duneblast), "Skip the untap step of that turn" (Savor
 * the Moment). Each is read from its full wording or not at all.
 */

import type { Color, OracleCard } from '@mtg/shared';
import type { CharacteristicChange, Effect, EffectRef } from '../ability';
import { allOf, anyOf, IS_TOKEN, named, NONLAND, ofType, OPPONENTS, OTHER } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseCharacteristicPredicates } from './characteristics';
import { parseEffectSentence, parseGrantedKeywordList } from './effect';
import { knowsX, parseScope, type PlayerVerbOptions } from './player-verb';
import {
  parseMassSubject,
  parseSearchFilter,
  parseTargetClause,
  type CountSlotAllocator,
  type SlotAllocator,
} from './subject';
import { COLOR_WORDS, parseAmount } from './words';

type Sentence = (text: string) => Effect[] | null;

export interface InstructionOptions extends PlayerVerbOptions {
  allocCount?: CountSlotAllocator;
}

const X: Value = { kind: 'xValue' };

export function parseInstruction(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: InstructionOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseWouldDie(s, opts) ??
    parseDiesThisTurn(s, alloc, card, opts) ??
    parseDestroyTheRest(s, card) ??
    parseChosenFollowUp(s, sentence) ??
    parseEntersAs(s, sentence) ??
    parsePowerCompared(s, alloc, card) ??
    parseTurnParts(s, alloc) ??
    parsePlayers(s, alloc, card, opts) ??
    parseTargetPlayerList(s, alloc, card, opts) ??
    parseAmounts(s, alloc, card, opts) ??
    parseChosenTargets(s, card, opts) ??
    parseCards(s, alloc, card, opts) ??
    parseMana(s, card) ??
    parseThenConnives(s, sentence) ??
    parseRewordings(s, sentence)
  );
}

function parseWouldDie(s: string, opts: PlayerVerbOptions): Effect[] | null {
  const m = s.match(
    /^if (?:(that creature|that permanent|that creature or planeswalker|it)|an? (creature|permanent) dealt damage this way) would die this turn, exile it instead$/,
  );
  if (m === null) return null;
  if (m[2] !== undefined)
    return [{ op: 'exileDamagedIfWouldDieThisTurn', what: m[2] as 'creature' | 'permanent' }];
  return opts.lastTarget === undefined
    ? null
    : [{ op: 'exileIfWouldDieThisTurn', target: opts.lastTarget }];
}

/** A delayed trigger that remembers the targeted permanent itself (CR 603.7, 400.7). */
function whenItDies(target: EffectRef, effects: Effect[], description: string): Effect[] {
  return [
    {
      op: 'registerDelayedTrigger',
      when: 'dies',
      target,
      sameObject: true,
      expiry: 'cleanup',
      ability: { kind: 'triggered', targets: [], effects, description },
    },
  ];
}

function parseDiesThisTurn(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  const returned = s.match(
    /^when target (.+?)( other than ~| other than this creature)? dies this turn, return that card to the battlefield under your control$/,
  );
  if (returned !== null) {
    const clause = parseTargetClause(returned[1] as string);
    if (clause?.kind !== 'creature') return null;
    const filter =
      returned[2] === undefined
        ? clause.filter
        : clause.filter === undefined
          ? OTHER
          : allOf(OTHER, clause.filter);
    return whenItDies(
      alloc('creature', filter, clause.controller),
      [{ op: 'returnDiedTriggerObject', returnUnder: 'sourceController' }],
      'Return that card to the battlefield under your control',
    );
  }
  const m = s.match(/^when (?:that creature|it) dies this turn, (.+)$/);
  if (m === null || opts.lastTarget === undefined) return null;
  const text = m[1] as string;
  // The result may name neither the creature nor a target of its own.
  if (/\b(?:it|its|that|target|their|they)\b/.test(text)) return null;
  const effects = parseEffectSentence(text, () => -1, card, {});
  if (effects === null) return null;
  return whenItDies(opts.lastTarget, effects, text.charAt(0).toUpperCase() + text.slice(1));
}

function parseDestroyTheRest(s: string, card: OracleCard): Effect[] | null {
  const m =
    s.match(/^(choose) (?:up to one) (.+?); destroy the rest$/) ??
    s.match(/^(each player) chooses an? (.+?) they control; destroy the rest$/) ??
    s.match(/^(?:choose an? (.+?) at random), then destroy the rest$/);
  if (m === null) return null;
  const random = m[2] === undefined;
  const selector = parseMassSubject(`each ${(random ? m[1] : m[2]) as string}`, card);
  if (selector === null) return null;
  return [
    {
      op: 'destroyAllButChosen',
      selector,
      chooser: random ? 'random' : m[1] === 'choose' ? 'you' : 'eachPlayer',
    },
  ];
}

/** "It gains indestructible" (Fated Return), with no duration: for as long as it stays there. */
function parseLastingKeywords(text: string): CharacteristicChange[] | null {
  const m = text.match(/^gains? ([a-z, ]+)$/);
  const keywords = m === null ? null : parseGrantedKeywordList(m[1] as string);
  return keywords === null
    ? null
    : keywords.map((addKeyword) => ({ op: { layer: 6, addKeyword } }));
}

/**
 * "Return target creature card from your graveyard to the battlefield; it's a black Zombie in
 * addition to its other colors and types": in place as it enters (CR 611.2e), so an enters trigger
 * sees a Zombie. One that takes its abilities away also changes how it enters, which isn't read.
 */
function parseEntersAs(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(
    /^(.+?); (?:it|they|(?:that|the) (?:creature|permanent)|each of (?:them|those creatures)|those (?:creatures|permanents))(?: |')(.+ in addition to (?:its|their) other .+|gains? [a-z, ]+)$/,
  );
  if (m === null) return null;
  const effects = sentence(m[1] as string);
  const last = effects?.[effects.length - 1];
  const predicates = (m[2] as string)
    .replace(/^(?:s|re) /, 'is ')
    .replace(/ in addition to their other /, ' in addition to its other ');
  const becomes = parseLastingKeywords(m[2] as string) ?? parseCharacteristicPredicates(predicates);
  if (effects === null || last === undefined || becomes === null) return null;
  if (becomes.some(({ op }) => 'loseAllAbilities' in op)) return null;
  if (
    last.op !== 'graveyardToBattlefield' &&
    last.op !== 'graveyardToBattlefieldEach' &&
    last.op !== 'reanimateEachChosen' &&
    last.op !== 'returnDiedTriggerObject'
  )
    return null;
  return [...effects.slice(0, -1), { ...last, becomes }];
}

/** "Up to three target creatures can't block this turn; goad them" and stun counters on "each". */
function parseChosenFollowUp(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^(.+); (goad them|put an? (\S+) counter on each of them)$/);
  if (m === null) return null;
  const first = sentence(m[1] as string);
  const last = first?.[first.length - 1];
  if (first === null || last === undefined || !('targetSlot' in last)) return null;
  const targetSlot = last.targetSlot;
  if (typeof targetSlot !== 'number' || !/ target /.test(m[1] as string)) return null;
  return [
    ...first,
    m[3] === undefined
      ? { op: 'goadEachChosen', targetSlot }
      : { op: 'putCountersEachChosen', targetSlot, counter: m[3], count: 1 },
  ];
}

/** "Destroy all creatures with power greater than target creature's power" (Fell the Mighty). */
function parsePowerCompared(s: string, alloc: SlotAllocator, card: OracleCard): Effect[] | null {
  const own = s.match(
    /^choose target (.+?); destroy all (.+?) with power (greater|less) than that creature's power$/,
  );
  const m =
    own ?? s.match(/^destroy all (.+?) with power (greater|less) than target (.+?)'s power$/);
  if (m === null) return null;
  const [noun, group, than] =
    own === null ? [m[3], m[1], m[2]] : ([m[1], m[2], m[3]] as (string | undefined)[]);
  const clause = parseTargetClause(noun as string);
  const selector = parseMassSubject(group as string, card);
  if (clause?.kind !== 'creature' || selector === null) return null;
  const power: Value = {
    kind: 'powerOfTarget',
    target: alloc('creature', clause.filter, clause.controller),
  };
  return [
    {
      op: 'destroyEach',
      selector,
      ...(than === 'greater' ? { powerAbove: power } : { powerBelow: power }),
    },
  ];
}

function parseTurnParts(s: string, alloc: SlotAllocator): Effect[] | null {
  if (s === 'take an extra turn after this one; skip the untap step of that turn')
    return [{ op: 'takeExtraTurn', skipsUntapStep: true }];
  if (s === 'target player takes two extra turns after this one') {
    const player = alloc('player');
    return [
      { op: 'takeExtraTurn', player },
      { op: 'takeExtraTurn', player },
    ];
  }
  const noncreature = s.match(
    /^(your opponents|each opponent|players) can't cast noncreature spells this turn$/,
  );
  if (noncreature !== null)
    return [
      {
        op: 'prohibitSpellsThisTurn',
        noncreature: true,
        ...(noncreature[1] === 'players' ? {} : { who: 'opponents' as const }),
      },
    ];
  const counters = s.match(/^remove all counters from all permanents( and exile all tokens)?$/);
  if (counters !== null)
    return [
      { op: 'removeAllCountersEach', selector: allOf() },
      ...(counters[1] === undefined ? [] : [{ op: 'exileEach' as const, selector: IS_TOKEN }]),
    ];
  return null;
}

function parsePlayers(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  const untaps = s.match(/^target (player|opponent) untaps all (.+) they control$/);
  if (untaps !== null) {
    const selector = parseMassSubject(untaps[2] as string, card);
    if (selector === null) return null;
    const controlledBy = alloc(
      'player',
      undefined,
      untaps[1] === 'opponent' ? 'opponent' : undefined,
    );
    return [{ op: 'untapEach', selector, controlledBy }];
  }
  const sleep = s.match(
    /^tap all (.+) target player controls; those creatures don't untap during that player's next untap step$/,
  );
  if (sleep !== null) {
    const selector = parseMassSubject(sleep[1] as string, card);
    if (selector === null) return null;
    return [{ op: 'tapEach', selector, controlledBy: alloc('player'), skipNextUntap: true }];
  }
  if (/^(?:its controller|that creature's controller) manifests dread$/.test(s))
    return opts.lastTarget === undefined
      ? null
      : [{ op: 'manifestDread', player: { controllerOf: opts.lastTarget } }];
  const discards = s.match(
    /^(that player|target player) discards (two|three) cards unless they discard an? (.+ card)$/,
  );
  if (discards !== null) {
    const filter = parseSearchFilter(discards[3] as string, card);
    const count = parseAmount(discards[2] as string);
    if (filter === null || count === null) return null;
    const scope = parseScope(discards[1] as string, alloc, opts);
    return scope?.kind === 'one'
      ? [{ op: 'discardUnlessDiscard', count, filter, player: scope.ref }]
      : null;
  }
  const holders = s.match(/^each player who controls (an? .+?) draws a card$/);
  if (holders !== null) {
    // "… a permanent named Bonder's Ornament": the card's own name, whichever copy asks.
    if (holders[1] === 'a permanent named ~')
      return [
        { op: 'eachPlayerDraws', scope: 'all', count: constant(1), controlling: named(card.name) },
      ];
    const controlling = parseMassSubject((holders[1] as string).replace(/^an? /, 'each '), card);
    return controlling === null
      ? null
      : [{ op: 'eachPlayerDraws', scope: 'all', count: constant(1), controlling }];
  }
  const exiles = s.match(
    /^target (player|opponent) exiles a (creature|permanent) they control and their graveyard$/,
  );
  if (exiles !== null) {
    const player = alloc('player', undefined, exiles[1] === 'opponent' ? 'opponent' : undefined);
    return [
      {
        op: 'playersMoveChosen',
        player,
        from: 'battlefield',
        ...(exiles[2] === 'creature' ? { filter: ofType('Creature') } : {}),
        count: 1,
        to: 'exile',
      },
      { op: 'exileTargetPlayerGraveyard', target: player },
    ];
  }
  return null;
}

/** "Target player mills two cards, draws two cards, and loses 2 life" (Atrocious Experiment). */
function parseTargetPlayerList(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  const m = s.match(/^(target (?:player|opponent)) ([^,]+), ([^,]+), and ([^,]+)$/);
  if (m === null || !/^(?:mills|draws|discards|loses|gains) /.test(m[2] as string)) return null;
  const slots: number[] = [];
  const effects = parseEffectSentence(
    `${m[1] as string} ${m[2] as string}`,
    (...args) => {
      const slot = alloc(...args);
      slots.push(slot);
      return slot;
    },
    card,
    opts,
  );
  if (effects === null || slots.length !== 1) return null;
  const out = [...effects];
  for (const verb of [m[3], m[4]] as string[]) {
    if (!/^(?:mills|draws|discards|loses|gains) /.test(verb)) return null;
    const next = parseEffectSentence(`that player ${verb}`, () => -1, card, {
      ...opts,
      lastPlayerTarget: slots[0] as number,
    });
    if (next === null) return null;
    out.push(...next);
  }
  return out;
}

function parseAmounts(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  const damage = s.match(
    /^~ deals damage to each player equal to (twice )?(the number of .+?) (?:that player controls|they control)$/,
  );
  if (damage !== null) {
    const count = parseDynamicCountValue(`${damage[2] as string} you control`, card);
    if (count === null) return null;
    const amount: Value = damage[1] === undefined ? count : { kind: 'times', of: count, n: 2 };
    return [{ op: 'damageEachPlayer', amount, perPlayer: true }];
  }
  if (s === 'populate x times') return knowsX(card, opts) ? [{ op: 'populate', count: X }] : null;
  const doubled = s.match(
    /^until end of turn, double target (creature)(?: (you control))?'s power x times$/,
  );
  if (doubled !== null) {
    if (!knowsX(card, opts)) return null;
    const target = alloc('creature', undefined, doubled[2] === undefined ? undefined : 'you');
    return [{ op: 'doublePowerTarget', target, times: X }];
  }
  if (
    s ===
    "you draw cards equal to the sacrificed creature's power, then you gain life equal to its toughness"
  )
    return [
      { op: 'draw', count: { kind: 'sacrificedPower' } },
      { op: 'gainLife', amount: { kind: 'sacrificedToughness' } },
    ];
  if (
    s ===
    'target player draws x cards and loses x life, where x is the number of cards in their graveyard'
  ) {
    const target = alloc('player');
    const count: Value = { kind: 'cardsInTargetGraveyard', target };
    return [
      {
        op: 'lockXThen',
        x: count,
        then: [
          { op: 'drawTarget', target, count: X },
          { op: 'loseLifeTarget', target, amount: X },
        ],
      },
    ];
  }
  if (s === 'count the number of cards in your library; your life total becomes that number') {
    const amount = parseDynamicCountValue('the number of cards in your library', card);
    return amount === null ? null : [{ op: 'setLifeTotal', who: 'you', amount }];
  }
  return null;
}

/** The same instruction in the words another parser already reads. */
function parseRewordings(s: string, sentence: Sentence): Effect[] | null {
  // "Each non-Vampire creature gets -X/-X until end of turn, …" (Olivia's Wrath)
  const each = s.match(/^each (.+?) creature gets ([+-].+)$/);
  if (each !== null) return sentence(`${each[1] as string} creatures get ${each[2] as string}`);
  // "~ deals 4 damage to target creature you don't control and 2 damage to target creature you
  // control" (Reckless Rage)
  const two = s.match(/^(~ deals) (\d+ damage to target [^,]+?) and (\d+ damage to target [^,]+)$/);
  if (two !== null) {
    const first = sentence(`${two[1] as string} ${two[2] as string}`);
    const second = first === null ? null : sentence(`${two[1] as string} ${two[3] as string}`);
    return first === null || second === null ? null : [...first, ...second];
  }
  return null;
}

/** "Target player draws a card, then up to one target … connives" (Unstable Experiment). */
function parseThenConnives(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^(target player [^,]+), then (up to one target [^,]+ connives)$/);
  const first = m === null ? null : sentence(m[1] as string);
  const second = first === null ? null : sentence((m as RegExpMatchArray)[2] as string);
  return first === null || second === null ? null : [...first, ...second];
}

/** Variable-count targets: "Tap one or two target creatures", "up to one target … connives". */
function parseChosenTargets(
  s: string,
  card: OracleCard,
  opts: InstructionOptions,
): Effect[] | null {
  if (opts.allocCount === undefined) return null;
  const tap = s.match(/^tap one or two target (.+)$/);
  const block = s.match(/^(any number of|up to \w+) target (.+) can't block this turn$/);
  const connive = s.match(/^up to one target (.+) connives$/);
  const phrase = tap?.[1] ?? block?.[2] ?? connive?.[1];
  if (phrase === undefined) return null;
  const clause =
    parseTargetClause(phrase) ??
    parseTargetClause(phrase.replace(/\b(creature|permanent|artifact|land)s\b/, '$1'));
  if (clause === null || (tap === null && clause.kind !== 'creature')) return null;
  if (/^(?:player|spell|cardInGraveyard|anyTarget)$/.test(clause.kind)) return null;
  const most =
    block === null
      ? 1
      : block[1] === 'any number of'
        ? Infinity
        : parseAmount((block[1] as string).slice('up to '.length));
  if (most === null) return null;
  const count = tap === null ? { min: 0, max: most } : { min: 1, max: 2 };
  const targetSlot = opts.allocCount(clause.kind, count, clause.controller, clause.filter);
  if (tap !== null) return [{ op: 'tapEachChosen', targetSlot }];
  if (block !== null) return [{ op: 'cantBlockEachChosenThisTurn', targetSlot }];
  return [{ op: 'conniveEachChosen', targetSlot }];
}

/** Cards moved between hands, libraries, graveyards and the stack. */
function parseCards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  if (s === 'exile target creature you own, then return it to the battlefield under your control')
    return [
      {
        op: 'blinkTarget',
        target: alloc('creature', { kind: 'owner', who: 'you' }),
        returnUnder: 'you',
      },
    ];
  if (s === "return target spell to its owner's hand")
    return [{ op: 'returnSpellToOwnerHand', target: alloc('spell') }];
  const colored = s.match(/^return target (\w+) card from your graveyard to your hand$/);
  const color = colored === null ? undefined : COLOR_WORDS[colored[1] as string];
  if (color !== undefined)
    return [
      {
        op: 'graveyardToHand',
        target: alloc('cardInGraveyard', { kind: 'color', value: color as Color }),
      },
    ];
  if (
    s ===
    "you may cast target instant or sorcery card from an opponent's graveyard without paying its mana cost"
  )
    return [
      {
        op: 'castTargetFromGraveyardFree',
        target: alloc(
          'cardInGraveyard',
          anyOf(ofType('Instant'), ofType('Sorcery')),
          undefined,
          'opponent',
        ),
        optional: true,
      },
    ];
  // Mandatory once the player looks (Pilfer, Duress's wording): one matching card if there is one.
  const reveals = s.match(
    /^target (player|opponent) reveals their hand; you choose an? (.+ card) from it; that player discards that card$/,
  );
  if (reveals !== null) {
    const filter = parseSearchFilter(reveals[2] as string, card);
    if (filter === null) return null;
    return [
      {
        op: 'revealHandAndDiscard',
        target: alloc('player', undefined, reveals[1] === 'opponent' ? 'opponent' : undefined),
        filter,
      },
    ];
  }
  const mill = s.match(
    /^mill (\w+) cards, then you may return an? (.+ card) from among them to your hand$/,
  );
  if (mill !== null) {
    const count = parseAmount(mill[1] as string);
    const filter = parseSearchFilter(mill[2] as string, card);
    return count === null || filter === null
      ? null
      : [{ op: 'millThenReturnMilledCard', count, filter, optional: true }];
  }
  if (
    s === 'search your library for up to x cards, put those cards into your hand, then shuffle' &&
    knowsX(card, opts)
  )
    return [
      { op: 'searchLibrary', filter: allOf(), destinations: [{ zone: 'hand' }], count: X },
      { op: 'shuffle' },
    ];
  if (s === "destroy each creature you don't control that was dealt damage this turn")
    return [
      {
        op: 'destroyEach',
        selector: allOf(OPPONENTS, ofType('Creature'), { kind: 'dealtDamageThisTurn' }),
      },
    ];
  if (s === 'draw a card for each different mana value among nonland permanents you control')
    return [
      {
        op: 'draw',
        count: { kind: 'differentAmong', by: 'manaValue', selector: NONLAND, scope: 'you' },
      },
    ];
  const lessons = s.match(
    /^~ deals damage equal to (\d+) plus (the number of [^,]+) to target creature$/,
  );
  if (lessons !== null) {
    const of = parseDynamicCountValue(lessons[2] as string, card);
    if (of === null) return null;
    const amount: Value = { kind: 'plus', of, n: Number(lessons[1]) };
    return [{ op: 'dealDamage', target: alloc('creature'), amount }];
  }
  return null;
}

/** Mana a resolving spell adds, counted as it resolves (CR 608.2h). */
function parseMana(s: string, card: OracleCard): Effect[] | null {
  const amountOf = s.match(
    /^add an amount of \{([wubrgc])\} equal to the sacrificed creature's mana value$/,
  );
  if (amountOf !== null)
    return [
      {
        op: 'addMana',
        amount: { kind: 'sacrificedManaValue' },
        colors: [(amountOf[1] as string).toUpperCase() as Color | 'C'],
      },
    ];
  if (s === 'add {r} for each card in your hand') {
    const amount = parseDynamicCountValue('the number of cards in your hand', card);
    return amount === null ? null : [{ op: 'addMana', amount, colors: ['R'] }];
  }
  return null;
}
