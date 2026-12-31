/**
 * Instructions printed as several sentences that only mean something read together: "Reveal cards
 * from the top of your library until you reveal a creature card. Put that card into your hand and
 * the rest on the bottom …", "Flip a coin. If you win the flip, …". `mergeLinkedSentences` turns
 * each into one sentence before the text is split, and the parsers here read the merged form, so
 * the same words work in a spell, a trigger and an activated ability.
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, EffectRef } from '../ability';
import type { Condition } from '../condition';
import { CREATURE_TYPE_BY_LOWER } from '../creature-types';
import { constant, type Value } from '../value';

import {
  parseMassSubject,
  parseSearchFilter,
  parseTargetClause,
  type SlotAllocator,
} from './subject';

import { mergePairedForms } from './paired-forms';
import { mergeEventForms } from './event-forms';
import { mergeCopyForms } from './copy-forms';
import { mergeMomentForms } from './moment-forms';
import { mergeRepeatForms } from './repeat-forms';
import { mergeTotalForms } from './total-forms';
import { mergeAnswerForms } from './answer-forms';
import { mergeSpellForms } from './spell-forms';
import { mergeBorrowedForms } from './borrowed-forms';
import { mergeEchoForms } from './echo-forms';
import { mergeShareForms } from './share-forms';
import { mergeGroupForms } from './group-forms';
import { mergeForms, mergePileForms } from './pile-forms';
import { SORCERY_FORMS } from './sorcery-acts';
import { mergeTemporary } from './temporary';
import { mergeVotes } from './votes';
import { COLOR_WORDS, parseAmount } from './words';

const REVEALED_REST =
  '(?:the rest(?: of the revealed cards)?|all other cards revealed this way)(?: of the revealed cards)?';

/** "reveal cards … until you reveal <filter>", up to the punctuation that ends the clause. */
const REVEAL_HEAD =
  /\b(reveals? cards from the top of (?:your|their) library until (?:you|they) reveal [^.,;"]+?)(, where X is [^.;"]+?)?((?:, |\. )[^"\n]+)$/i;

const HIT_RE = new RegExp(
  '^(?:, |\\. )(?:then )?(?:(?:you|they|that player|the player) )?puts? ' +
    '(?:that card|it|those cards|those [a-z ]+? cards|all [a-z ]+? cards revealed this way) ' +
    '(into (?:your|their) hand|onto the battlefield(?: tapped)?(?: and attacking)?(?: under your control)?)' +
    `(?:(?: and|, then)(?: puts?)? ${REVEALED_REST} (on the bottom of (?:your|their) library in (?:a random|any) order|into (?:your|their) graveyard)` +
    `|\\. (?:that player|they|you) puts? ${REVEALED_REST} (into (?:your|their) graveyard|on the bottom of (?:your|their) library in (?:a random|any) order)` +
    `|, then (shuffles?) ${REVEALED_REST} into (?:your|their) library)(?=\\.|$)`,
  'i',
);

const ALL_TO_GRAVEYARD_RE =
  /^, then puts? (?:those cards|all cards revealed this way) into (?:your|their) graveyard(?=\.|$)/i;

/**
 * "Put two +1/+1 counters on target creature and untap it. It gains hexproof until end of turn"
 * (Scale Deflection): the untap as its own sentence, so "it gains" follows a list of instructions
 * about one target.
 */
function splitUntapIt(line: string, fragments: Fragments): string {
  const m = line.match(
    /^(put [a-z]+ \+1\/\+1 counters? on target creature) and (untap it\. it gains )/i,
  );
  if (m === null) return line;
  const merged = `${m[1] as string}. Untap it. It gains `;
  fragments.push([merged, m[0]]);
  return merged + line.slice(m[0].length);
}

type Fragments = [merged: string, printed: string][];

function mergeRevealUntil(line: string, fragments: Fragments): string {
  const head = line.match(REVEAL_HEAD);
  if (head === null || head.index === undefined) return line;
  const tail = head[3] as string;
  const all = tail.match(ALL_TO_GRAVEYARD_RE);
  const hit = tail.match(HIT_RE);
  const read = all ?? hit;
  if (read === null) return line;
  const place = hit === null ? 'rest' : (hit[1] as string).replace(/^into (?:your|their) /i, '');
  const rest =
    hit === null
      ? 'graveyard'
      : hit[4] !== undefined
        ? 'shuffle'
        : /graveyard/i.test((hit[2] ?? hit[3]) as string)
          ? 'graveyard'
          : /any order/i.test((hit[2] ?? hit[3]) as string)
            ? 'bottom any order'
            : 'bottom random';
  const zone = place.replace(/^onto the /i, '').replace(' and attacking', ' attacking');
  const merged = `${head[1] as string}; hit ${zone}; rest ${rest}${head[2] ?? ''}`;
  const after = tail.slice(read[0].length);
  fragments.push([merged, line.slice(head.index, line.length - after.length)]);
  return line.slice(0, head.index) + merged + after;
}

/** "Flip a coin. If you win the flip, A. If you lose the flip, B." becomes one sentence. */
function mergeCoinFlip(line: string, fragments: Fragments): string {
  return line.replace(
    /\b(flip a coin)\. If you (win|lose) the flip, ([^."]+)(?:\. If you (win|lose) the flip, ([^."]+))?(?=\.|$)/gi,
    (whole, flip: string, first: string, one: string, second?: string, two?: string) => {
      if (second !== undefined && second.toLowerCase() === first.toLowerCase()) return whole;
      const merged =
        `${flip}; on a ${first.toLowerCase()} ${one}` +
        (second === undefined ? '' : `; on a ${second.toLowerCase()} ${two as string}`);
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/** "Any opponent may sacrifice … . If a player does, …" and "you may gain control of … . If you do, …". */
function mergeSharedChoices(line: string, fragments: Fragments): string {
  const merge = (whole: string, merged: string): string => {
    fragments.push([merged, whole]);
    return merged;
  };
  return line
    .replace(
      /\b(copy target instant or sorcery spell you control)\. If this spell was cast from a graveyard, copy that spell twice instead\. You may choose new targets for the copies(?=\.|$)/i,
      (whole, copy: string) =>
        merge(
          whole,
          `${copy}, twice if cast from a graveyard, choosing new targets for the copies`,
        ),
    )
    .replace(
      /\b(gain control of all [^."]+? until end of turn)\. Untap them\. They gain haste until end of turn(?=\.|$)/i,
      (whole, gain: string) => merge(whole, `${gain}, untapping them with haste`),
    )
    .replace(
      /\b(any opponent may sacrifice [^."]+)\. If a player does, ([^."]+)(?=\.|$)/i,
      (whole, first: string, then: string) => merge(whole, `${first}; if a player does, ${then}`),
    )
    .replace(
      // Choosing not to gain control skips the rest too, as one optional ability does.
      /\b(you may gain control of target [^."]+? until end of turn)\. If you do, (untap it) and (it gains haste until end of turn)(?=\.|$)/i,
      (whole, first: string, untap: string, haste: string) =>
        merge(whole, `${first}. ${untap}. ${haste}`),
    );
}

/** What may follow "reveal the top card of your library." and still be about that card. */
const TOP_CARD_FOLLOW_UP =
  "(?:If (?:it's an? |an? [^.\"]+? card is revealed this way, |you don't put (?:it|that card) onto the battlefield, )|You may put (?:it|that card) onto the battlefield if it's |Otherwise, )[^.\"]+";
const TOP_CARD_RE = new RegExp(
  `\\b((?:reveals?|look at) the top card of (?:your|their) library)((?:\\. ${TOP_CARD_FOLLOW_UP})+)(?=\\.$|\\. |$)`,
  'i',
);

/**
 * "Reveal the top card of your library. If it's a creature card, put it onto the battlefield.
 * Otherwise, …" (Coiling Oracle, Lurking Predators): `parseEffectText` reads this wording whole, as
 * a one-card `lookAtTopN`, except for "a permanent card", which its search filters don't know.
 */
export const TOP_CARD_IF_RE =
  /^(look at|reveal) the top card of your library\. if it's (?:a|an) (.+?), (you may )?(reveal it and )?put (?:it|that card) (onto the battlefield( tapped)?|into your hand)(?:\. (?:if you don't put the card (onto the battlefield|into your hand), (you may )?put it|otherwise, (you may )?put (?:it|that card)) (into your hand|into your graveyard|on the bottom of your library))?$/;

/** "Reveal the top card of your library. If it's a creature card, A. Otherwise, B." */
function mergeTopCard(line: string, fragments: Fragments): string {
  return line.replace(TOP_CARD_RE, (whole, head: string, rest: string) => {
    // Every other "look at the top card" wording is read whole by its own parser (Herald's Horn,
    // Risen Reef, Lantern of Revealing).
    if (
      /^look/i.test(head) &&
      !/^\. If it's a permanent card, you may put (?:it|that card) onto the battlefield\./.test(
        rest,
      )
    )
      return whole;
    const single = TOP_CARD_IF_RE.exec(whole.toLowerCase());
    if (single !== null && single[2]?.startsWith('permanent card') !== true) return whole;
    const merged = head + rest.replace(/\. (?=If |You may |Otherwise, )/g, '; ');
    fragments.push([merged, whole]);
    return merged;
  });
}

/** "If it was a creature card, A. Otherwise, B." about the previous sentence's target. */
function mergeOtherwise(line: string, fragments: Fragments): string {
  return line.replace(
    /\b(If it was an? [^."]+? card, [^."]+)((?:\. If it was an? [^."]+? card, [^."]+)*)\. (Otherwise, [^."]+)(?=\.|$)/,
    (whole, first: string, more: string, otherwise: string) => {
      const merged = `${first}${more.replace(/\. (?=If )/g, '; ')}; ${otherwise}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/**
 * "Draw two cards. If the sacrificed creature was legendary, draw three cards instead." (Nasty
 * End): the second sentence replaces the first when its condition holds. A replacement of what
 * would happen to an object ("would be put into a graveyard, exile it instead") is another thing.
 */
function mergeInstead(line: string, fragments: Fragments): string {
  return line.replace(
    /([^."\n]+)\. (If (?!you do\b|you don't\b|x is\b)[^,."]+), (?:instead ([^."]+)|([^."]+) instead)(?=\.|$)/gi,
    (whole, first: string, condition: string, fronted?: string, trailing?: string) => {
      // Mana abilities, resolution counts, landfall types and Scute Swarm's copy have readers of
      // their own that take both sentences.
      if (
        /\bwould\b|\bthis way\b|^if this is the\b|^if that land is\b|^if you control a commander as\b/i.test(
          condition,
        ) ||
        /\badd (?:\{|one mana)/i.test(first) ||
        /\bthat's a copy\b/i.test(fronted ?? trailing ?? '')
      )
        return whole;
      const merged = `${first}; ${condition}, instead ${(fronted ?? trailing) as string}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/**
 * "Draw a card if your life total is greater than your starting life total. Otherwise, you gain 2
 * life." (Cosmos Elixir): one of the two happens, which is what the merged "instead" says.
 */
function mergeIfOtherwise(line: string, fragments: Fragments): string {
  return line.replace(
    /(^|, )([^,."\n]+) (if (?:you|your|an opponent)\b[^,."]+)\. Otherwise, ([^,."]+)(?=\.$)/i,
    (whole, lead: string, then: string, condition: string, otherwise: string) => {
      const merged = `${lead}${otherwise}; ${condition}, instead ${then}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/**
 * The merged "instead": either sentence happens, never both. What the second calls "that creature"
 * or "those tokens" is what the first names, so it is read with the first one's wording and must
 * reuse exactly the target slots the first one announced.
 */
export function parseInsteadSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  condition: (clause: string) => Condition | null,
  sentence: (text: string, alloc: SlotAllocator) => Effect[] | null,
): Effect[] | null {
  const m = s.match(/^(.+); if ([^,]+), instead (.+)$/);
  if (m === null) return null;
  const [, plain, clause, instead] = m as unknown as [string, string, string, string];
  const when = condition(clause);
  if (when === null) return null;
  const slots: { args: string; slot: number }[] = [];
  const otherwise = sentence(plain, (...args) => {
    const slot = alloc(...args);
    slots.push({ args: JSON.stringify(args), slot });
    return slot;
  });
  if (otherwise === null) return null;

  let text = instead;
  // "that creature": the whole phrase the first sentence targets it with.
  const named = text.match(/\bthat (creature|player|spell|permanent|artifact)\b/);
  if (named !== null) {
    const target = plain.match(new RegExp(`\\btarget (?:[a-z]+ )*?${named[1] as string}\\b`));
    if (target === null) return null;
    text = text.replace(named[0], target[0]);
    if (named[1] === 'spell')
      text = text.replace(/ unless its controller pays \{\d+\}/, (tax) =>
        tax.replace('its', "@'s"),
      );
  }
  const tokens = plain.match(/^create (?:an?|\w+) (.+ tokens?(?: with .+)?)$/);
  if (/\bof those tokens\b/.test(text)) {
    if (tokens === null) return null;
    text = text.replace('of those tokens', (tokens[1] as string).replace(/\btoken\b/, 'tokens'));
  }
  // "Target player mills X cards. … that player mills twice that many cards" (Increasing Confusion).
  if (/\bx cards$/.test(plain)) text = text.replace('twice that many cards', 'twice x cards');
  if (/ on equipped creature$/.test(plain)) text = text.replace(/ on it$/, ' on equipped creature');
  if (/\b(?:that|those|it|its|them|they)\b/.test(text)) return null;
  text = text.replace("@'s controller", 'its controller');
  let next = 0;
  let same = true;
  const then = sentence(text, (...args) => {
    const slot = slots[next++];
    if (slot === undefined || slot.args !== JSON.stringify(args)) same = false;
    return slot?.slot ?? -1;
  });
  if (then === null || !same) return null;
  return [{ op: 'conditionalEffect', condition: when, then, else: otherwise }];
}

/** "Earthbend 2. When you do, …" / "Amass Orcs 2. When you do, … the amassed Army …". */
function mergeWhenYouDo(line: string, fragments: Fragments): string {
  return line.replace(
    /\b(earthbend \w+|amass \w+ \w+)\. When you do, ([^."\n]+)(?=\.|$)/gi,
    (whole, action: string, then: string) => {
      if (/^amass/i.test(action) && !/the amassed Army's power$/.test(then)) return whole;
      const merged = `${action}; when you do, ${then}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/** "Each player who can't discards a card." (Plaguecrafter) depends on the sentence before it. */
function mergeWhoCant(line: string, fragments: Fragments): string {
  return line.replace(
    /\b(each player sacrifices [^."]+)\. Each player who can't discards a card(?=\.|$)/i,
    (whole, first: string) => {
      const merged = `${first}; each player who can't discards a card`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/** Two sentences whose second one names what the first chose, tapped, targeted or scheduled. */
const PAIRS: readonly RegExp[] = [
  /\b((?:choose up to one|each player chooses an?) [^."\n]+)\. (Destroy the rest)(?=\.|$)/i,
  /\b(take an extra turn after this one)\. (Skip the untap step of that turn)(?=\.|$)/i,
  /\b(tap all [^."\n]+ target player controls)\. (Those creatures don't untap during that player's next untap step)(?=\.|$)/i,
  /\b((?:up to|tap one or two|tap up to) [^."\n]*\btarget creatures [^."\n]+)\. (Goad them|Put a stun counter on each of them)(?=\.|$)/i,
  /\b(choose target creature you control)\. (Destroy all creatures with power (?:less|greater) than that creature's power)(?=\.|$)/i,
  /\b(target (?:player|opponent) reveals their hand)\. (You choose an? [^."\n]+ card from it\. That player discards that card)(?=\.|$)/i,
  /\b((?:then )?each opponent may [^."\n]+)\. (For each opponent who does, [^."\n]+)(?=\.|$)/i,
  /\b(any player may have ~ deal \d+ damage to them)\. (If no one does, [^."\n]+)(?=\.|$)/i,
  /\b(each player chooses an? [^."\n]+ they control)\. (Return all [^."\n]+ not chosen this way to their owners' hands)(?=\.|$)/i,
  /\b(each other player sacrifices [^."\n]+)\. (You create [^."\n]+ for each creature sacrificed this way)(?=\.|$)/i,
  /\b(choose (?:up to \w+ )?target [^."\n]+ put there from the battlefield this turn)\. ((?:Return them to|Put that card onto) the battlefield(?: tapped| under your control)?)(?=\.|$)/i,
  /\b(destroy all lands or all creatures)\. (Creatures destroyed this way can't be regenerated)(?=\.|$)/i,
  /\b(counter target spell)\. (If an artifact or creature spell is countered this way, [^."\n]+)(?=\.|$)/i,
  /\b((?:you may )?reveal the top card of your library)\. (If you do, [^."\n]+ equal to that card's mana value)(?=\.|$)/i,
  /\b(that player sacrifices [^."\n]+ of their choice)\. (If the player can't, they lose \d+ life)(?=\.|$)/i,
  /\b(count the number of cards in your library)\. (Your life total becomes that number)(?=\.|$)/i,
];

function mergePairs(line: string, fragments: Fragments): string {
  return PAIRS.reduce(
    (text, pair) =>
      text.replace(pair, (whole, first: string, second: string) => {
        const merged = `${first}; ${second.charAt(0).toLowerCase()}${second.slice(1).replace('. That player', '; that player')}`;
        fragments.push([merged, whole]);
        return merged;
      }),
    line,
  );
}

/**
 * A labelled second paragraph that replaces the first: "~ deals 2 damage to any target.\n
 * Metalcraft — ~ deals 4 damage instead if you control three or more artifacts." (Galvanic Blast).
 * Only an instruction can be replaced, never a triggered or activated ability's own line.
 */
function mergeInsteadParagraph(text: string, fragments: Fragments): string {
  return text.replace(
    /^((?:~ deals|Create|Draw|Destroy|Target|You) [^."\n:]+)\.\n[A-Z][a-z]+(?: [a-z]+)? — (?:If ([^,."\n]+), ([^."\n]+) instead|([^."\n]+) instead if ([^."\n]+))(?=\.(?:\n|$))/m,
    (
      whole,
      first: string,
      fronted?: string,
      then?: string,
      leading?: string,
      trailing?: string,
    ) => {
      let instead = (then ?? leading) as string;
      // A random discard is not read, so its two printed lines stay apart (Whispers of Emrakul).
      if (/ at random$/.test(first)) return whole;
      // "4 damage" alone is dealt to whatever the first sentence targets.
      const to = first.match(/^~ deals \d+ damage( to [^,]+)$/);
      if (/^~ deals \d+ damage$/.test(instead)) {
        if (to === null) return whole;
        instead += to[1] as string;
      }
      const merged = `${first}; If ${(fronted ?? trailing) as string}, instead ${instead}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/** Merge every linked form in `text`; `fragments` records each merged form with its printed one. */
export function mergeLinkedSentences(text: string, fragments: Fragments): string {
  // In this order: a later merge may read a form an earlier one made.
  const merges = [
    // First: a whole procedure, before another form takes a part of it.
    (line: string, found: Fragments) => mergeForms(SORCERY_FORMS, line, found),
    splitUntapIt,
    // First: "A. You may cast it. If you don't, B" is one instruction, not a general "if you don't".
    mergeBorrowedForms,
    mergeSpellForms,
    mergeAnswerForms,
    mergeWhoCant,
    mergeWhenYouDo,
    mergeRevealUntil,
    mergeCoinFlip,
    mergeSharedChoices,
    mergePairs,
    mergeTopCard,
    mergeOtherwise,
    mergeIfOtherwise,
    mergeInstead,
    mergeTemporary,
    mergeVotes,
    mergePairedForms,
    mergePileForms,
    mergeGroupForms,
    mergeEventForms,
    mergeShareForms,
    mergeCopyForms,
    mergeMomentForms,
    mergeRepeatForms,
    mergeTotalForms,
    mergeEchoForms,
  ];
  return mergeInsteadParagraph(text, fragments)
    .split('\n')
    .map((line) => merges.reduce((merged, merge) => merge(merged, fragments), line))
    .join('\n');
}

/** The text as printed: every merged form in `text` put back into its own sentences. */
export function printedWording(text: string, fragments: Fragments): string {
  return fragments.reduce((line, [merged, printed]) => line.replace(merged, () => printed), text);
}

/** `value` with the printed wording in every description and resolution-count key inside it. */
export function withPrintedDescriptions<T>(value: T, fragments: Fragments): T {
  if (fragments.length === 0) return value;
  // Copied by hand: a JSON round trip would turn an unlimited target count into null.
  const copy = (entry: unknown, key: string): unknown => {
    if (typeof entry === 'string')
      return key === 'description' || key === 'key' ? printedWording(entry, fragments) : entry;
    if (Array.isArray(entry)) return entry.map((item) => copy(item, ''));
    if (entry === null || typeof entry !== 'object') return entry;
    return Object.fromEntries(
      Object.entries(entry).map(([name, item]) => [name, copy(item, name)]),
    );
  };
  return copy(value, '') as T;
}

export interface LinkedOptions {
  lastTarget?: number;
  xBound?: boolean;
}

type RevealUntil = Extract<Effect, { op: 'revealUntil' }>;

/** The merged reveal clause after its subject: "reveals cards …; hit hand; rest bottom random". */
export function parseRevealUntilVerb(
  rest: string,
  card: OracleCard,
  knownX: boolean,
): Omit<RevealUntil, 'who' | 'target'> | null {
  const m = rest.match(
    /^reveals? cards from the top of (?:your|their) library until (?:you|they) reveal (.+?); hit (hand|rest|battlefield)( tapped)?( attacking)?( under your control)?; rest (bottom random|bottom any order|graveyard|shuffle)$/,
  );
  if (m === null) return null;
  const noun = (m[1] as string).match(/^(an?|x|two|three|four|five) (.+)$/);
  // A permanent's chosen type and "shares a creature type with it" are read off the source or the
  // event, which this effect does not carry. A spell's own choice is bound in (Kindred Summons).
  const spell = card.types.includes('Instant') || card.types.includes('Sorcery');
  if (noun === null || /\bshares?\b/.test(noun[2] as string)) return null;
  if (!spell && /\bchosen\b/.test(noun[2] as string)) return null;
  const word = noun[1] as string;
  if (word === 'x' && !knownX) return null;
  const n = /^an?$/.test(word) ? 1 : word === 'x' ? null : parseAmount(word);
  const count: Value | null = word === 'x' ? { kind: 'xValue' } : n === null ? null : constant(n);
  const filter = parseSearchFilter(noun[2] as string, card);
  if (count === null || filter === null) return null;
  return {
    op: 'revealUntil',
    filter,
    count,
    hit: m[2] as RevealUntil['hit'],
    ...(m[3] === undefined ? {} : { tapped: true as const }),
    ...(m[4] === undefined ? {} : { attacking: true as const }),
    ...(m[5] === undefined ? {} : { underYourControl: true as const }),
    rest: (
      {
        'bottom random': 'bottomRandom',
        'bottom any order': 'bottomAnyOrder',
        graveyard: 'graveyard',
        shuffle: 'shuffle',
      } as const
    )[m[6] as 'bottom random' | 'bottom any order' | 'graveyard' | 'shuffle'],
  };
}

/** The merged coin flip; `sentence` parses each branch in the surrounding ability. */
export function parseCoinFlipSentence(
  s: string,
  sentence: (text: string) => Effect[] | null,
): Effect[] | null {
  const m = s.match(/^flip a coin; on a (win|lose) (.+?)(?:; on a (?:win|lose) (.+))?$/);
  if (m === null) return null;
  const first = sentence(m[2] as string);
  const second = m[3] === undefined ? [] : sentence(m[3]);
  if (first === null || second === null) return null;
  return [
    m[1] === 'win'
      ? { op: 'flipCoin', onWin: first, onLose: second }
      : { op: 'flipCoin', onWin: second, onLose: first },
  ];
}

/** "Target player's life total becomes 10" (Magister Sphinx) and the forms of CR 119.5. */
export function parseLifeTotalSentence(
  s: string,
  alloc: SlotAllocator,
  count: (phrase: string) => Value | null,
): Effect[] | null {
  // "If your life total is less than your starting life total, it becomes equal to …" (Resolute
  // Archangel): only a life total is ever compared with a starting life total.
  if (s === 'it becomes equal to your starting life total')
    return [{ op: 'setLifeTotal', who: 'you', amount: 'startingLife' }];
  const m = s.match(
    /^(target player's|target opponent's|each player's|your) life total becomes (.+)$/,
  );
  if (m === null) return null;
  const phrase = m[2] as string;
  const each = m[1] === "each player's";
  let amount: Extract<Effect, { op: 'setLifeTotal' }>['amount'] | null;
  if (/^\d+$/.test(phrase)) amount = constant(Number(phrase));
  else if (/^equal to (?:your|their) starting life total$/.test(phrase)) amount = 'startingLife';
  else if (each && phrase === 'the lowest life total among all players') amount = 'lowestLife';
  else if (each && /^the number of [a-z ]+ they control$/.test(phrase))
    amount = count(phrase.replace(/ they control$/, ' you control'));
  else if (m[1] === 'your' && phrase.startsWith('the number of ')) amount = count(phrase);
  else return null;
  if (amount === null) return null;
  if (each) return [{ op: 'setLifeTotal', who: 'each', amount }];
  if (m[1] === 'your') return [{ op: 'setLifeTotal', who: 'you', amount }];
  const target = m[1]!.includes('opponent')
    ? alloc('player', undefined, 'opponent')
    : alloc('player');
  return [{ op: 'setLifeTotal', who: 'target', target, amount }];
}

/**
 * "[Until end of turn, ]<permanents> lose all abilities[ and become a blue Frog][ with base power
 * and toughness 1/1][ until end of turn]" (Turn to Frog, Merfolk Trickster, Warkite Marauder).
 */
export function parseLoseAbilitiesSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: LinkedOptions,
): Effect[] | null {
  const fronted = s.match(/^until end of turn, (.+)$/);
  const trailing = s.match(/^(.+) until end of turn$/);
  if ((fronted === null) === (trailing === null)) return null;
  const body = (fronted ?? trailing)![1] as string;
  const m = body.match(
    /^(.+?) loses? all abilities(?: and becomes? an? ((?:[a-z]+ )+?)creatures? with base power and toughness (\d+)\/(\d+)| and becomes? an? ((?:[a-z]+ )*[a-z]+) with base power and toughness (\d+)\/(\d+)| and ha(?:s|ve) base power and toughness (\d+)\/(\d+))?$/,
  );
  if (m === null) return null;
  const words = (m[2] ?? m[5])?.trim().split(' ');
  const power = m[3] ?? m[6] ?? m[8];
  const toughness = m[4] ?? m[7] ?? m[9];
  const colors: ('W' | 'U' | 'B' | 'R' | 'G')[] = [];
  const creatureTypes: string[] = [];
  for (const word of words ?? []) {
    if (word === 'and') continue;
    const color = COLOR_WORDS[word];
    const type = CREATURE_TYPE_BY_LOWER.get(word);
    if (color !== undefined) colors.push(color as (typeof colors)[number]);
    else if (type !== undefined) creatureTypes.push(type);
    else return null;
  }
  const changes = {
    loseAbilities: true as const,
    ...(creatureTypes.length > 0 ? { creatureTypes } : {}),
    ...(colors.length > 0 ? { colors } : {}),
    ...(power === undefined ? {} : { power: Number(power), toughness: Number(toughness) }),
  };
  const subject = m[1] as string;
  if (subject === 'it' || subject === 'that creature') {
    if (opts.lastTarget === undefined) return null;
    return [{ op: 'rewriteUntilEot', target: opts.lastTarget, ...changes }];
  }
  const targeted = subject.match(/^target (.+)$/);
  if (targeted !== null) {
    const clause = parseTargetClause(targeted[1] as string);
    if (clause === null || clause.kind === 'player') return null;
    const target: EffectRef = alloc(clause.kind, clause.filter, clause.controller);
    return [{ op: 'rewriteUntilEot', target, ...changes }];
  }
  // "Creatures target player controls" (Sudden Spoiling), "each creature target player controls".
  const theirs = subject.match(/^(?:each )?([a-z ]+?) target (player|opponent) controls$/);
  const phrase = theirs === null ? subject : (theirs[1] as string);
  if (/\btarget\b/.test(phrase)) return null;
  const selector =
    parseMassSubject(phrase.replace(/^each /, ''), card) ??
    parseMassSubject(phrase.replace(/^each creature\b/, 'creatures'), card);
  if (selector === null) return null;
  if (theirs === null) return [{ op: 'rewriteUntilEot', selector, ...changes }];
  const controlledBy = alloc(
    'player',
    undefined,
    theirs[2] === 'opponent' ? 'opponent' : undefined,
  );
  return [{ op: 'rewriteUntilEot', selector, controlledBy, ...changes }];
}
