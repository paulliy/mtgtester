/**
 * Whole static sentences the single-line shapes don't reach (CR 604, 611.3a): several predicates
 * about one subject ("gets +2/+2, has flying, and attacks each combat if able"), a condition in
 * front of or behind them ("as long as you control three or more artifacts"), and a condition
 * that names the object it then talks about ("As long as equipped creature is legendary, it has
 * hexproof").
 *
 * Each predicate is read on its own through the ordinary static grammar, as if it were said of an
 * enchanted creature, and its affected set is then moved to the sentence's real subject. A
 * predicate, subject or condition nobody reads returns null, which leaves the card unmodeled.
 */

import type { OracleCard } from '@mtg/shared';
import type { Condition } from '../condition';
import { countPermanents } from '../condition';
import type { ContinuousOp, StaticEffect } from '../continuous-types';
import type { RuleStatic } from '../rule-statics';
import type { Selector } from '../selector';
import {
  IS_COMMANDER,
  SELF,
  allOf,
  anyOf,
  ofColor,
  ofSubtype,
  ofSupertype,
  ofType,
  selectorIsEventOnlyInLayer,
} from '../selector';
import { parseAfflict } from './set-mechanics';
import { CARD_TYPE_SINGULARS, COLOR_WORDS, resolveSubtype, titleCase } from './words';
import { parseConditionClause } from './condition';
import { parseKeywordLine } from './effect';
import { parseSubject } from './subject';

export interface StaticSentence {
  statics: StaticEffect[];
  rules: RuleStatic[];
}

/** The readers `interpret.ts` lends this module, each null for text it doesn't know. */
export interface StaticSentenceReaders {
  /** One static line about permanents ("enchanted creature gets +1/+1"). */
  statics: (text: string) => StaticEffect[] | null;
  /** One rule-modifying line ("noncreature spells you cast cost {1} less to cast"). */
  rules: (text: string) => RuleStatic[] | null;
  /** The layer 6 grants of a quoted ability, given its text without the quotes. */
  quoted: (text: string) => ContinuousOp[] | null;
}

const VERB = "(?:gets?|has|have|is|are|can't|attacks?)";
const SUBJECT_RE = new RegExp(`^(.+?) (?=${VERB} )`);
const NEXT_PREDICATE_RE = new RegExp(`(?:, and |, | and )(?=${VERB} )`, 'g');
const NEXT_ITEM_RE = /, and |, | and /g;
const ATTACHED: Selector = { kind: 'attachedToSource' };

/** The text with every quoted ability blanked, so a split never lands inside one. */
function maskQuotes(text: string): string {
  return text.replace(/"[^"]*"/g, (quote) => `"${'_'.repeat(quote.length - 2)}"`);
}

function splitOutsideQuotes(text: string, separator: RegExp): string[] {
  const out: string[] = [];
  let from = 0;
  for (const match of maskQuotes(text).matchAll(separator)) {
    out.push(text.slice(from, match.index));
    from = match.index + match[0].length;
  }
  out.push(text.slice(from));
  return out;
}

/** "legendary", "a human", "red": what a condition says an attached creature is. */
function parseQuality(text: string, card: OracleCard): Selector | null {
  const word = text.replace(/^an? /, '');
  if (word === 'legendary') return ofSupertype('Legendary');
  const color = COLOR_WORDS[word];
  if (color !== undefined) return ofColor(color);
  const type = CARD_TYPE_SINGULARS[word];
  if (type !== undefined) return ofType(type);
  if (!/^[a-z]+$/.test(word)) return null;
  const subtype = resolveSubtype(titleCase(word), card);
  return subtype === null ? null : ofSubtype(subtype);
}

function parseStaticSubject(text: string, card: OracleCard): Selector | null {
  if (/^(?:~|this (?:creature|artifact|enchantment|land|vehicle|permanent))$/.test(text))
    return SELF;
  if (/^(?:enchanted|equipped) (?:creature|permanent)$/.test(text)) return ATTACHED;
  // Ownership, not control (CR 108.3).
  if (text === 'commander creatures you own')
    return allOf(IS_COMMANDER, ofType('Creature'), { kind: 'owner', who: 'you' });
  // "This creature and other Vampire creatures you control" (Vampire Nocturnus).
  const withSelf = text.match(/^(?:~|this creature) and (other .+ you control)$/);
  if (withSelf !== null) {
    const others = parseSubject(withSelf[1] as string, card);
    return others === null ? null : anyOf(SELF, others);
  }
  // "Skeletons you control and other Zombies you control" (Death Baron): "other" belongs to the
  // second group alone.
  const pair = text.match(/^(.+ you control) and (other .+ you control)$/);
  if (pair !== null) {
    const sides = [parseSubject(pair[1] as string, card), parseSubject(pair[2] as string, card)];
    return sides.some((side) => side === null) ? null : anyOf(...(sides as Selector[]));
  }
  return parseSubject(text, card);
}

/** One item of a "has A, B, and C" list. */
function parseGrant(item: string, readers: StaticSentenceReaders): ContinuousOp[] | null {
  const quote = item.match(/^"([^"]+)"$/);
  if (quote !== null) {
    const text = (quote[1] as string).replace(/[.,]$/, '');
    const wardLife = text.toLowerCase().match(/^ward\s*[—–-]\s*pay (\d+) life$/);
    if (wardLife !== null)
      return [{ layer: 6, addWard: { kind: 'life', amount: Number(wardLife[1]) } }];
    return readers.quoted(text);
  }
  // "Has toxic 1" (Prosthetic Injector).
  const toxic = item.match(/^toxic (\d+)$/);
  if (toxic !== null) return [{ layer: 6, addToxic: Number(toxic[1]) }];
  // "Has afflict 3" (Cyberman Patrol).
  const afflict = parseAfflict(item);
  if (afflict !== null) return [{ layer: 6, addTrigger: afflict }];
  const parsed = parseKeywordLine(item);
  if (parsed === null) return null;
  return [
    ...parsed.keywords.map((keyword): ContinuousOp => ({ layer: 6, addKeyword: keyword })),
    ...(parsed.ward === undefined
      ? []
      : [{ layer: 6 as const, addWard: { kind: 'mana' as const, cost: parsed.ward } }]),
    ...(parsed.protectionFrom === undefined
      ? []
      : [{ layer: 6 as const, addProtection: parsed.protectionFrom }]),
  ];
}

/** What one predicate does to the subject, as layer operations. */
function parsePredicate(
  predicate: string,
  attached: boolean,
  readers: StaticSentenceReaders,
): ContinuousOp[] | null {
  const text = predicate
    .replace(/^get /, 'gets ')
    .replace(/^have /, 'has ')
    .replace(/^are /, 'is ')
    .replace(/^attack /, 'attacks ');
  // "+1/+1 for each creature you control and each creature card in your graveyard" (Moon-Vigil
  // Adherents): each count is a bonus of its own.
  const counts = text.match(/^(gets \S+ for each )(.+) and (?:for )?each (.+)$/);
  if (counts !== null) {
    const first = parsePredicate(`${counts[1]}${counts[2]}`, attached, readers);
    const second = parsePredicate(`${counts[1]}${counts[3]}`, attached, readers);
    return first === null || second === null ? null : [...first, ...second];
  }
  // A quoted ability is read below, where it keeps its printed casing.
  const effects = text.includes('"') ? null : readers.statics(`enchanted creature ${text}`);
  if (effects !== null) {
    if (effects.some((effect) => effect.affects.kind !== 'attachedToSource' || effect.condition))
      return null;
    // "For each Aura attached to it" was read of the attached creature, not of another subject.
    if (!attached && JSON.stringify(effects).includes('"attachedTo"')) return null;
    return effects.map((effect) => effect.op);
  }
  const list = text.match(/^has ([^]+)$/)?.[1];
  if (list === undefined) return null;
  const ops: ContinuousOp[] = [];
  for (const item of splitOutsideQuotes(list, NEXT_ITEM_RE)) {
    const grant = parseGrant(item, readers);
    if (grant === null) return null;
    ops.push(...grant);
  }
  return ops;
}

/** "<subject> <predicate>[, <predicate>]…", with `quality` narrowing the affected set. */
function parseClauses(
  text: string,
  card: OracleCard,
  readers: StaticSentenceReaders,
  quality?: Selector,
): StaticEffect[] | null {
  const subject = maskQuotes(text).match(SUBJECT_RE)?.[1];
  if (subject === undefined || subject.includes('"')) return null;
  const base = parseStaticSubject(subject, card);
  if (base === null) return null;
  const affects = quality === undefined ? base : allOf(base, quality);
  const out: StaticEffect[] = [];
  for (const predicate of splitOutsideQuotes(text.slice(subject.length + 1), NEXT_PREDICATE_RE)) {
    const ops = parsePredicate(predicate, base.kind === 'attachedToSource', readers);
    if (ops === null) return null;
    out.push(...ops.map((op) => ({ affects, op })));
  }
  const fixed = base.kind === 'attachedToSource' || base.kind === 'self';
  for (const { op } of out) {
    if (selectorIsEventOnlyInLayer(affects, op.layer)) return null;
    // A characteristic-defining ability can't be conditional or said of others (CR 604.3).
    if (op.layer === 7 && op.sublayer === 'a') return null;
    // A type change that decides who the rest applies to needs the set it started with (CR 613.6).
    if (op.layer === 4 && (quality !== undefined || !fixed)) return null;
  }
  return out;
}

const both = (a: Condition, b: Condition | undefined): Condition =>
  b === undefined ? a : { kind: 'allOf', of: [a, b] };

/** "At least three other snow permanents": relative to the source here, unlike in a trigger. */
function parseStaticCondition(text: string, card: OracleCard): Condition | null {
  const known = parseConditionClause(
    text.replace(/\bat least (\w+) other\b/, '$1 or more other'),
    card,
  );
  if (known !== null) return known;
  // "You control another snow permanent" (Winter's Rest).
  const another = text.match(/^you control another (.+)$/);
  const selector = another === null ? null : parseSubject(`other ${another[1] as string}s`, card);
  return selector === null ? null : countPermanents(selector, 'you', '>=', 1);
}

export function parseStaticSentence(
  lower: string,
  card: OracleCard,
  readers: StaticSentenceReaders,
): StaticSentence | null {
  // "You, planeswalkers you control, and other creatures you control have hexproof" (Shalai).
  const you = lower.match(/^you(?:, (.+?),)? and (.+?) have hexproof$/);
  if (you !== null) {
    const statics: StaticEffect[] = [];
    for (const subject of [you[1], you[2]]) {
      if (subject === undefined) continue;
      const affects = parseStaticSubject(subject, card);
      if (affects === null) return null;
      statics.push({ affects, op: { layer: 6, addKeyword: 'hexproof' } });
    }
    return { statics, rules: [{ kind: 'controllerHexproof' }] };
  }
  // "During your turn, Allies you control have double strike and lifelink" (Sokka's Charge).
  if (lower.startsWith('during your turn, '))
    return parseStaticSentence(
      `as long as it's your turn, ${lower.slice('during your turn, '.length)}`,
      card,
      readers,
    );
  const masked = maskQuotes(lower);
  const fronted = masked.match(/^as long as (.+?), /);
  const trailing = fronted === null ? masked.match(/^(.+) as long as ([^"]+)$/) : null;
  if (fronted === null && trailing === null) {
    const statics = parseClauses(lower, card, readers);
    return statics === null ? null : { statics, rules: [] };
  }
  const clause = (fronted?.[1] ?? trailing?.[2]) as string;
  let text =
    fronted === null
      ? lower.slice(0, (trailing?.[1] as string).length)
      : lower.slice(fronted[0].length);

  // "As long as equipped creature is legendary, it …": the quality narrows the affected set, so
  // it is judged with the layers rather than before them.
  const host = clause.match(/^((?:enchanted|equipped) creature) is (.+)$/);
  if (host !== null) {
    const quality = parseQuality(host[2] as string, card);
    if (quality === null) return null;
    if (fronted !== null) text = text.replace(/^it /, `${host[1] as string} `);
    if (!text.startsWith(`${host[1] as string} `)) return null;
    const statics = parseClauses(text, card, readers, quality);
    return statics === null ? null : { statics, rules: [] };
  }

  // "As long as another Aura is attached to enchanted creature, it …" (Face of Divinity).
  if (clause === 'another aura is attached to enchanted creature') {
    text = text.replace(/^it /, 'enchanted creature ');
    if (!text.startsWith('enchanted creature ')) return null;
    const statics = parseClauses(text, card, readers, { kind: 'enchantedByAnotherAura' });
    return statics === null ? null : { statics, rules: [] };
  }

  const condition = parseStaticCondition(clause, card);
  if (condition === null) return null;
  if (fronted !== null && /^it /.test(text)) {
    // "It" is the object the condition is about, which has to be the source itself.
    if (!/^(?:~|this (?:creature|artifact|enchantment|land|vehicle|permanent)) /.test(clause))
      return null;
    text = text.replace(/^it /, '~ ');
  }
  const statics = parseClauses(text, card, readers);
  if (statics !== null)
    return {
      statics: statics.map((effect) => ({
        ...effect,
        condition: both(condition, effect.condition),
      })),
      rules: [],
    };
  const rules = readers.rules(text);
  if (rules === null) return null;
  const conditional: RuleStatic[] = [];
  for (const rule of rules) {
    // Only these rules check a condition as they apply; any other would ignore it.
    if (
      rule.kind !== 'costReduction' &&
      rule.kind !== 'doesntUntapMatching' &&
      rule.kind !== 'untapLimit' &&
      rule.kind !== 'untapDuringOthersUntapSteps'
    )
      return null;
    conditional.push({ ...rule, condition: both(condition, rule.condition) });
  }
  return { statics: [], rules: conditional };
}
