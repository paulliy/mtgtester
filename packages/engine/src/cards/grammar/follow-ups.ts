/**
 * Sentences about what an earlier sentence of the same ability just did: "Its controller creates
 * a 4/4 … token", "For each creature destroyed this way, …", "If it was a creature card, …", and
 * the ones that act on each permanent of a group or on the revealed top card of a library. Each
 * reads only the referent it names, and returns null when no earlier sentence supplies one.
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, RevealedCardMove } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  manaValueAtLeast,
  manaValueAtMost,
  not,
  ofType,
  YOURS,
  type Selector,
} from '../selector';
import { constant, type Value } from '../value';

import { parseConditionClause } from './condition';
import { parseCreateTokenSentence } from './effect';
import { knowsX, parseScope, type PlayerVerbOptions } from './player-verb';
import { parseSpellSentence } from './spell-sentences';
import { parseMassSubject, parseSearchFilter, type SlotAllocator } from './subject';
import { parseAmount } from './words';

/** What the last effect so far did, for the sentence after it. */
export interface EarlierEffects {
  /** It destroyed or exiled permanents; `chosen` when they were chosen targets. */
  lastRemoval?: { how: 'destroyed' | 'exiled'; chosen: boolean; cards?: true };
  /** It moved or countered this one targeted card or spell. */
  lastCardTarget?: number;
  lastSpellTarget?: number;
}

const REMOVALS: Partial<Record<Effect['op'], NonNullable<EarlierEffects['lastRemoval']>>> = {
  exileTargetPlayerGraveyard: { how: 'exiled', chosen: false, cards: true },
  destroyEach: { how: 'destroyed', chosen: false },
  exileEach: { how: 'exiled', chosen: false },
  destroyEachChosen: { how: 'destroyed', chosen: true },
  exileEachChosen: { how: 'exiled', chosen: true },
};

export function earlierEffects(effects: readonly Effect[]): EarlierEffects {
  const last = effects[effects.length - 1];
  if (last === undefined) return {};
  const removal = REMOVALS[last.op];
  if (removal !== undefined) return { lastRemoval: removal };
  if (
    (last.op === 'counter' || last.op === 'exileCard' || last.op === 'graveyardToHand') &&
    typeof last.target === 'number'
  )
    return {
      lastCardTarget: last.target,
      ...(last.op === 'counter' ? { lastSpellTarget: last.target } : {}),
    };
  return {};
}

/** Whether an effect creates tokens that a later "it" or "those tokens" may name. */
export function createsTokens(effect: Effect): boolean {
  return (
    effect.op === 'createToken' ||
    effect.op === 'populate' ||
    effect.op === 'createTokenAttacking' ||
    effect.op === 'createTokenCopyOf' ||
    effect.op === 'createTokenCopiesOfEach'
  );
}

export interface FollowUpOptions extends PlayerVerbOptions, EarlierEffects {
  lastTargetHere?: boolean;
  afterCreateToken?: boolean;
  triggerObject?: boolean;
}

type Sentence = (text: string) => Effect[] | null;

export function parseFollowUpSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: FollowUpOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseTheirTokens(s, alloc, card, opts) ??
    parseForEachRemoved(s, card, opts) ??
    parseReturnExiled(s, opts) ??
    parseForEachPermanent(s, card, sentence) ??
    parseIfXIsAtLeast(s, card, opts, sentence) ??
    parseIfNow(s, card, opts, sentence) ??
    parseIfItWas(s, card, opts, sentence) ??
    parseTopCard(s, card, opts, sentence) ??
    parseDiscardUnless(s, card) ??
    parseLoseLifeUnless(s, card) ??
    parseTheyIncubate(s, alloc, card, opts) ??
    parseCopyOfTarget(s, opts) ??
    parseSpellSentence(s, alloc, card, opts) ??
    parseThen(s, sentence)
  );
}

/**
 * "Discard your hand. Then draw X cards, …" (Peer Past the Veil): effects run in the order written
 * (CR 608.2c), so a leading "then" adds nothing. A condition or a choice after it is left to the
 * readings that own those shapes.
 */
function parseThen(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^then (?!if |when |you may |for each )(.+)$/);
  return m === null ? null : sentence(m[1] as string);
}

/** "Then discard a card unless you attacked this turn." (Chart a Course): checked as it is reached. */
function parseDiscardUnless(s: string, card: OracleCard): Effect[] | null {
  const m = s.match(/^(?:then )?discard a card unless (.+)$/);
  const condition = m === null ? null : parseConditionClause(m[1] as string, card);
  if (condition === null) return null;
  return [{ op: 'conditionalEffect', condition, then: [], else: [{ op: 'discard', count: 1 }] }];
}

/** "You lose 2 life unless you control a Villain." (The Spot's Portal) */
function parseLoseLifeUnless(s: string, card: OracleCard): Effect[] | null {
  const m = s.match(/^you lose (\w+) life unless (you control .+)$/);
  const amount = m === null ? null : parseAmount(m[1] as string);
  const condition = m === null ? null : parseConditionClause(m[2] as string, card);
  if (amount === null || condition === null) return null;
  return [
    {
      op: 'conditionalEffect',
      condition,
      then: [],
      else: [{ op: 'loseLife', amount: constant(amount) }],
    },
  ];
}

/** "[Exile target nonland permanent.] Its controller incubates X, …" (Excise the Imperfect). */
function parseTheyIncubate(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: FollowUpOptions,
): Effect[] | null {
  const m = s.match(/^its controller incubates (\w+)$/);
  if (m === null) return null;
  const n = parseAmount(m[1] as string);
  if (n === null && !(m[1] === 'x' && knowsX(card, opts))) return null;
  const scope = parseScope('its controller', alloc, opts);
  return scope?.kind === 'one'
    ? [{ op: 'incubate', player: scope.ref, count: n === null ? { kind: 'xValue' } : constant(n) }]
    : null;
}

/** "[Gain control of target creature.] … create a token that's a copy of that creature." */
function parseCopyOfTarget(s: string, opts: FollowUpOptions): Effect[] | null {
  if (!/^create a token that's a copy of (?:that (?:creature|permanent)|it)$/.test(s)) return null;
  // Only while it is still that object on the battlefield (Blue Sun's Twilight).
  if (opts.lastTarget === undefined || opts.lastTargetHere !== true) return null;
  return [{ op: 'createTokenCopyOf', ref: opts.lastTarget, count: constant(1) }];
}

/** The one plain token creation in "create …", or null. */
function plainToken(text: string, card: OracleCard, opts: { thatMany?: Value }) {
  const parsed = parseCreateTokenSentence(text, card, {
    ...(opts.thatMany === undefined ? {} : { thatMany: opts.thatMany }),
  });
  return parsed?.length === 1 && parsed[0]?.op === 'createToken' ? parsed[0] : null;
}

/** "[Exile target creature.] Its controller creates a 4/4 … token." (Resculpt, Get Lost). */
function parseTheirTokens(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: FollowUpOptions,
): Effect[] | null {
  const m = s.match(/^(its controller|that creature's controller) (creates|may create) (.+)$/);
  if (m !== null) {
    const token = plainToken(`create ${m[3] as string}`, card, opts);
    if (token === null) return null;
    // "Destroy up to one target nonland permanent. Its controller creates …" (Cavalier of Dawn):
    // the slot is a list, so there is one token for each target chosen.
    if (opts.lastRemoval?.chosen === true) {
      if (m[2] !== 'creates' || token.count.kind !== 'const' || token.count.n !== 1) return null;
      return [
        { op: 'createTokensForRemoved', how: 'targets', spec: token.spec, creator: 'controller' },
      ];
    }
    const scope = parseScope(m[1] as string, alloc, opts);
    if (scope?.kind !== 'one') return null;
    return [
      {
        op: 'createTokenForPlayer',
        target: scope.ref,
        spec: token.spec,
        count: token.count,
        ...(m[2] === 'may create' ? { optional: true as const } : {}),
      },
    ];
  }
  // "Its controller may draw a card." (Edric, Spymaster of Trest)
  const draw = s.match(/^its controller may draw a card$/);
  if (draw === null) return null;
  const scope = parseScope('its controller', alloc, opts);
  return scope?.kind === 'one'
    ? [{ op: 'drawTarget', target: scope.ref, count: constant(1), optional: true }]
    : null;
}

/** "Return those cards to the battlefield … at the beginning of the next end step." (Ghostway) */
function parseReturnExiled(s: string, opts: FollowUpOptions): Effect[] | null {
  const m =
    s.match(
      /^return (?:those|the exiled) cards to the battlefield( tapped)? under their owners?'?s?'? control at the beginning of the next end step$/,
    ) ??
    s.match(
      /^at the beginning of the next end step, return (?:those|the exiled) cards to the battlefield( tapped)? under their owners?'?s?'? control$/,
    );
  if (m === null || opts.lastRemoval?.how !== 'exiled') return null;
  return [
    {
      op: 'returnExiledThisWayAtNextEndStep',
      ...(m[1] === undefined ? {} : { tapped: true as const }),
    },
  ];
}

/** "For each creature destroyed this way, its controller creates …" (Descent of the Dragons). */
function parseForEachRemoved(s: string, card: OracleCard, opts: FollowUpOptions): Effect[] | null {
  const m = s.match(
    /^for each (creature(?: card)?|permanent) (destroyed|exiled) this way, (its controller creates|you create|create) (.+)$/,
  );
  if (m === null || opts.lastRemoval === undefined || opts.lastRemoval.how !== m[2]) return null;
  // Only cards from a graveyard are "creature cards"; permanents are "creatures".
  if ((m[1] === 'creature card') !== (opts.lastRemoval.cards === true)) return null;
  const token = plainToken(`create ${m[4] as string}`, card, {});
  if (token === null || token.count.kind !== 'const' || token.count.n !== 1) return null;
  return [
    {
      op: 'createTokensForRemoved',
      how: m[2] as 'destroyed' | 'exiled',
      ...(m[1] !== 'permanent' ? { creature: true as const } : {}),
      spec: token.spec,
      creator: m[3] === 'its controller creates' ? 'controller' : 'you',
    },
  ];
}

/** A singular group ("nontoken creature you control") as its selector. */
function eachSubject(phrase: string, card: OracleCard): Selector | null {
  return parseMassSubject(`each ${phrase}`, card) ?? parseMassSubject(pluralNoun(phrase), card);
}

function pluralNoun(phrase: string): string {
  return phrase.replace(
    /\b(creature|artifact|land|enchantment|permanent|token)(?= |$)(?!.*\b(?:creature|artifact|land|enchantment|permanent|token)\b)/,
    '$1s',
  );
}

/**
 * "For each token you control, create a token that's a copy of that permanent" (Second Harvest),
 * "For each land you control, create a Treasure token" (Brass's Bounty).
 */
function parseForEachPermanent(s: string, card: OracleCard, sentence: Sentence): Effect[] | null {
  const copy = s.match(
    /^for each (.+?)( on the battlefield)?, (its controller creates|create) a token that's a copy of (?:that (?:creature|permanent|token|artifact|enchantment|land)|it)(, except (?:it isn't|the token isn't) legendary)?$/,
  );
  if (copy !== null) {
    const yours = (copy[1] as string).match(/^(.+?) you control( of the chosen type)?$/);
    const theirs = copy[3] === 'its controller creates';
    if ((yours === null) === (copy[2] === undefined) || theirs !== (yours === null)) return null;
    const noun = yours === null ? (copy[1] as string) : `${yours[1] as string}${yours[2] ?? ''}`;
    const group = eachSubject(noun, card);
    if (group === null) return null;
    return [
      {
        op: 'createTokenCopiesOfEach',
        selector: yours === null ? group : allOf(group, YOURS),
        creator: theirs ? 'controller' : 'you',
        ...(copy[4] === undefined ? {} : { exceptNonLegendary: true as const }),
      },
    ];
  }
  const plain = s.match(/^for each ([^,]+ you control), (create an? [^,"]+ tokens?)$/);
  if (plain === null || /\b(?:that|it|copy|attacking)\b/.test(plain[2] as string)) return null;
  return sentence(`${plain[2] as string} for each ${plain[1] as string}`);
}

/** "If X is 5 or more, destroy all other creatures." (Martial Coup): the announced X. */
function parseIfXIsAtLeast(
  s: string,
  card: OracleCard,
  opts: FollowUpOptions,
  sentence: Sentence,
): Effect[] | null {
  const m = s.match(/^if x is (\d+) or more, (.+)$/);
  // "Instead" replaces an earlier instruction, which this only adds to.
  if (m === null || /\binstead\b/.test(m[2] as string) || !knowsX(card, opts)) return null;
  const then = sentence(m[2] as string);
  if (then === null) return null;
  // "Create X … tokens. … destroy all OTHER creatures": other than those tokens.
  const only = then.length === 1 ? then[0] : undefined;
  const sparing = /^destroy all other /.test(m[2] as string);
  if (sparing && (only?.op !== 'destroyEach' || opts.afterCreateToken !== true)) return null;
  return [
    {
      op: 'conditionalEffect',
      condition: {
        kind: 'compareValues',
        left: { kind: 'xValue' },
        cmp: '>=',
        right: constant(Number(m[1])),
      },
      then:
        sparing && only?.op === 'destroyEach' ? [{ ...only, exceptCreatedThisWay: true }] : then,
      else: [],
    },
  ];
}

/**
 * "If it's your turn, scry 2." (Fated Infatuation), "If you control an Eldrazi, you gain 3 life."
 * (Horrific Assault): a fact checked as this sentence is reached (CR 608.2c). "If you controlled
 * that artifact, …" (Gleeful Demolition) is about the target as it was when this began to resolve.
 */
function parseIfNow(
  s: string,
  card: OracleCard,
  opts: FollowUpOptions,
  sentence: Sentence,
): Effect[] | null {
  const m = s.match(
    /^if (it's (?:not )?your turn|you (?:don't )?control(?:led)? [^,]+|this spell was cast from (?:a graveyard|anywhere other than your hand)|that (?:permanent|creature|artifact|enchantment) had mana value \d+ or (?:less|greater)), (.+)$/,
  );
  // "Instead" replaces an earlier instruction, which this only adds to.
  if (m === null || /\b(?:instead|end the turn)\b/.test(m[2] as string)) return null;
  const clause = m[1] as string;
  let condition: Condition | null;
  // "If that permanent had mana value 3 or less, …" (Serum Snare): the same earlier facts.
  const manaValue = clause.match(/ had mana value (\d+) or (less|greater)$/);
  if (manaValue !== null) {
    if (typeof opts.lastTarget !== 'number') return null;
    const n = Number(manaValue[1]);
    condition = {
      kind: 'targetWas',
      target: opts.lastTarget,
      selector: manaValue[2] === 'less' ? manaValueAtMost(n) : manaValueAtLeast(n),
    };
  } else if (clause.startsWith('you controlled ')) {
    if (
      !/^you controlled that (?:artifact|creature|enchantment|land|permanent)$/.test(clause) ||
      typeof opts.lastTarget !== 'number'
    )
      return null;
    condition = { kind: 'targetWas', target: opts.lastTarget, selector: YOURS };
  } else if (/\b(?:it|that|those|neither|this way|returned)\b/.test(clause.replace(/^it's /, ''))) {
    return null;
  } else
    condition = parseConditionClause(clause.replace(/^you don't control /, 'you control '), card);
  const then = condition === null ? null : sentence(m[2] as string);
  if (condition === null || then === null) return null;
  // "If you don't control a Human, …" (Dire Tactics): the printed effect is the other branch.
  return clause.startsWith("you don't control ")
    ? [{ op: 'conditionalEffect', condition, then: [], else: then }]
    : [{ op: 'conditionalEffect', condition, then, else: [] }];
}

/**
 * "If it was a creature card, you gain 3 life[; otherwise, …]" (Cling to Dust), "If it was a
 * legendary spell, …" (Glorious Gale), "If that spell's mana value was 3 or less, …": the previous
 * sentence's target, as it was when this began to resolve (CR 608.2h).
 */
function parseIfItWas(
  s: string,
  card: OracleCard,
  opts: FollowUpOptions,
  sentence: Sentence,
): Effect[] | null {
  const target = opts.lastCardTarget;
  // "If a creature card is exiled this way, …" (Feral Appetite) after exiling that one target.
  s = s.replace(/^if an? ([^,]+? card) (?:is|was) exiled this way, /, 'if it was a $1, ');
  if (target === undefined || !/^if (?:it|that spell)\b/.test(s)) return null;
  const parts = s.split('; ');
  const branches: { condition: Condition; then: Effect[] }[] = [];
  let otherwise: Effect[] | undefined;
  for (const part of parts) {
    const last = part.match(/^otherwise, (.+)$/);
    const m = part.match(
      /^if (?:it was an? (.+?) (?:card|spell)|it's an? (.+?) card|that spell's mana value was (\d+) or less), (.+)$/,
    );
    const text = (last === null ? m?.[4] : last[1]) as string | undefined;
    // The branches act on something else: "it" there would need the moved object itself.
    if (text === undefined || /\b(?:it|its|that card|that spell)\b/.test(text)) return null;
    const effects = sentence(text.replace(/^you create /, 'create '));
    if (effects === null || otherwise !== undefined) return null;
    if (last !== null) {
      otherwise = effects;
      continue;
    }
    const noun = m?.[1] ?? m?.[2];
    const selector: Selector | null =
      noun === undefined
        ? manaValueAtMost(Number(m?.[3]))
        : (parseSearchFilter(`an ${noun} card`, card) ?? parseSearchFilter(`${noun} card`, card));
    if (selector === null) return null;
    branches.push({ condition: { kind: 'targetWas', target, selector }, then: effects });
  }
  if (branches.length === 0) return null;
  if (otherwise === undefined || branches.length === 1)
    return branches.map((branch) => ({
      op: 'conditionalEffect' as const,
      ...branch,
      else: otherwise ?? [],
    }));
  // Each printed case applies on its own; "otherwise" is when none of them did.
  const any: Condition = {
    kind: 'targetWas',
    target,
    selector: anyOf(
      ...branches.flatMap(({ condition }) =>
        condition.kind === 'targetWas' ? [condition.selector] : [],
      ),
    ),
  };
  return [
    ...branches.map((branch) => ({ op: 'conditionalEffect' as const, ...branch, else: [] })),
    { op: 'conditionalEffect', condition: any, then: [], else: otherwise },
  ];
}

const CARD_TYPES: Record<string, string> = {
  artifact: 'Artifact',
  creature: 'Creature',
  enchantment: 'Enchantment',
  land: 'Land',
  planeswalker: 'Planeswalker',
};

/** "a creature card", "a noncreature, nonland card" (Druidic Satchel), "an artifact, …, or land card". */
function revealedFilter(noun: string, card: OracleCard): Selector | null {
  const both = noun.match(/^a non([a-z]+), non([a-z]+) card$/);
  if (both === null) return parseSearchFilter(noun, card);
  const types = both.slice(1).map((word) => CARD_TYPES[word]);
  return types.some((type) => type === undefined)
    ? null
    : allOf(...types.map((type) => not(ofType(type as string))));
}

/** "put it onto the battlefield tapped" and the other places the revealed card itself goes. */
function revealedMove(text: string): RevealedCardMove | null {
  const m = text.match(
    /^(?:(you|that player|the player) (may ))?put (?:it|that card) (onto the battlefield|into your hand|into your graveyard|on the bottom of your library)( tapped)?(?: under your control)?$/,
  );
  if (m === null) return null;
  const to = (
    {
      'onto the battlefield': 'battlefield',
      'into your hand': 'hand',
      'into your graveyard': 'graveyard',
      'on the bottom of your library': 'libraryBottom',
    } as const
  )[m[3] as 'onto the battlefield'];
  if (m[4] !== undefined && to !== 'battlefield') return null;
  return {
    to,
    ...(m[4] === undefined ? {} : { tapped: true as const }),
    ...(m[2] === undefined ? {} : { may: true as const }),
  };
}

/**
 * "Reveal the top card of your library; if it's a creature card, A; otherwise, B" (Druidic
 * Satchel, Matter Reshaper, Gate to the Aether), as `mergeLinkedSentences` joins it.
 */
function parseTopCard(
  s: string,
  card: OracleCard,
  opts: FollowUpOptions,
  sentence: Sentence,
): Effect[] | null {
  const m = s.match(
    /^(?:(.+?), then )?(you may |that player |you )?(reveals?|look at) the top card of (your|their) library; (.+)$/,
  );
  if (m === null) return null;
  const theirs = m[2] === 'that player ';
  if (theirs !== (m[4] === 'their') || (theirs && opts.eventPlayer !== true)) return null;
  const before = m[1] === undefined ? [] : sentence(m[1]);
  if (before === null) return null;
  type Branch = Extract<Effect, { op: 'revealTopThen' }>['branches'][number];
  const action = (text: string): Omit<Branch, 'filter'> | null => {
    const put = revealedMove(text);
    if (put !== null) return { put, effects: [] };
    // Any other instruction must stand on its own: it can't name the card or another player.
    if (theirs || /\b(?:it|its|that card|that card's|they|their|the player)\b/.test(text))
      return null;
    const effects = sentence(text);
    return effects === null ? null : { effects };
  };
  const branches: Branch[] = [];
  let elseBranch: Omit<Branch, 'filter'> | undefined;
  let namesDecline = false;
  for (const part of (m[5] as string).split('; ')) {
    if (elseBranch !== undefined) return null;
    const trailing = part.match(
      /^(you may put (?:it|that card) onto the battlefield) if it's (.+)$/,
    );
    const leading =
      part.match(/^if it's (an? .+? card(?: with mana value \d+ or less)?), (.+)$/) ??
      part.match(/^if (an? .+? card) is revealed this way, (.+)$/);
    const fallback = part.match(
      /^(?:otherwise|if you don't put (?:it|that card) onto the battlefield), (.+)$/,
    );
    if (fallback !== null) {
      const read = action(fallback[1] as string);
      if (read === null) return null;
      elseBranch = read;
      namesDecline = !part.startsWith('otherwise');
      continue;
    }
    const [noun, text] =
      trailing !== null
        ? [trailing[2] as string, trailing[1] as string]
        : leading !== null
          ? [leading[1] as string, leading[2] as string]
          : [undefined, undefined];
    if (noun === undefined || text === undefined) return null;
    const filter = revealedFilter(noun, card);
    const read = action(text);
    if (filter === null || read === null) return null;
    branches.push({ filter, ...read });
  }
  if (branches.length === 0) return null;
  // A "no" to "you may put it onto the battlefield" is followed by the else branch, whether that
  // says "Otherwise" (Matter Reshaper, Aid from the Cowl; see their rulings) or "If you don't put
  // it onto the battlefield" (N'Yami-Class Mother Ship), which needs a put that can be declined.
  if (elseBranch !== undefined)
    for (const branch of branches) {
      if (branch.put?.may === true) branch.put = { ...branch.put, declined: 'else' };
      else if (namesDecline) return null;
    }
  return [
    ...before,
    {
      op: 'revealTopThen',
      ...(m[2] === 'you may ' ? { optional: true as const } : {}),
      ...(m[3] === 'look at' ? { look: true as const } : {}),
      who: theirs ? 'eventPlayer' : 'you',
      branches,
      elseBranch: elseBranch ?? { effects: [] },
    },
  ];
}
