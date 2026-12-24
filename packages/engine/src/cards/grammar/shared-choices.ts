/**
 * Instructions several players answer, or whose amount is split between targets: "Each player may
 * put a … card from their hand onto the battlefield" (Show and Tell), "Any opponent may sacrifice a
 * creature of their choice. If a player does, …" (Desecration Demon), "Distribute four +1/+1
 * counters among any number of target creatures" (Verdurous Gearhulk).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, TargetSpec } from '../ability';
import { allOf, OTHER } from '../selector';
import { constant } from '../value';

import { parseDynamicCountValue } from './amount';
import { knowsX, type PlayerVerbOptions } from './player-verb';
import { parseMassSubject, parseSearchFilter, parseTargetClause } from './subject';
import { parseAmount } from './words';

/** The slot allocator for "up to N" and "any number of" targets. */
type CountAlloc = (
  kind: TargetSpec['kind'],
  count: { min: number; max: number },
  controller?: TargetSpec['controller'],
  filter?: TargetSpec['filter'],
) => number;

export interface SharedChoiceOptions extends PlayerVerbOptions {
  allocCount?: CountAlloc;
}

type Sentence = (text: string) => Effect[] | null;

export function parseSharedChoice(
  s: string,
  card: OracleCard,
  opts: SharedChoiceOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parsePutFromHand(s, card, opts) ??
    parseAnyOpponentSacrifices(s, card, sentence) ??
    parseDistributeCounters(s, card, opts) ??
    parseDistributeUntargeted(s, card) ??
    parsePhaseOutGroup(s, opts)
  );
}

function parsePutFromHand(s: string, card: OracleCard, opts: PlayerVerbOptions): Effect[] | null {
  const m = s.match(
    /^(each player|each opponent|that player) may put (an?|any number of) (.+?) cards? from their hand onto the battlefield$/,
  );
  if (m === null) return null;
  const any = m[2] === 'any number of';
  const noun = (m[3] as string).replace(', and/or ', ', or ').replace(' and/or ', ' or ');
  const filter = parseSearchFilter(`${any ? 'a' : (m[2] as string)} ${noun} card`, card);
  if (filter === null) return null;
  const count = any ? 'any' : 'one';
  if (m[1] !== 'that player')
    return [
      {
        op: 'playersPutFromHand',
        scope: m[1] === 'each player' ? 'all' : 'opponents',
        filter,
        count,
      },
    ];
  if (opts.eventPlayer !== true || opts.lastPlayerTarget !== undefined) return null;
  return [{ op: 'playersPutFromHand', player: 'eventPlayer', filter, count }];
}

/** The two sentences, joined by `mergeLinkedSentences`. */
function parseAnyOpponentSacrifices(
  s: string,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const m = s.match(
    /^any opponent may sacrifice an? (.+?) of their choice; if a player does, (.+)$/,
  );
  const filter = m === null ? null : parseMassSubject(`each ${m[1] as string}`, card);
  if (m === null || filter === null) return null;
  const text = m[2] as string;
  // "That player" would be whoever sacrificed, which the result does not carry.
  if (/\b(?:that player|they|their)\b/.test(text)) return null;
  const list = text.split(/, (?:and )?/);
  const parts = list.length > 2 ? list : [text];
  const then: Effect[] = [];
  for (const part of parts) {
    const effects = sentence(part);
    if (effects === null) return null;
    then.push(...effects);
  }
  return [{ op: 'anyOpponentMaySacrifice', filter, then }];
}

function parseDistributeCounters(
  s: string,
  card: OracleCard,
  opts: SharedChoiceOptions,
): Effect[] | null {
  const m = s.match(
    /^distribute (\w+) ([+-]1\/[+-]1) counters among (any number of|one or two|one, two, or three|up to \w+) target (.+)$/,
  );
  if (m === null || opts.allocCount === undefined) return null;
  const word = m[1] as string;
  const n = parseAmount(word);
  if (n === null && !(word === 'x' && knowsX(card, opts))) return null;
  const clause = parsePlural(m[4] as string);
  if (clause === null) return null;
  const among = m[3] as string;
  const upTo = among.startsWith('up to ') ? parseAmount(among.slice('up to '.length)) : undefined;
  if (upTo === null) return null;
  const count =
    among === 'any number of'
      ? { min: 0, max: Infinity }
      : among === 'one or two'
        ? { min: 1, max: 2 }
        : upTo === undefined
          ? { min: 1, max: 3 }
          : { min: 0, max: upTo };
  return [
    {
      op: 'putCountersDivided',
      targetSlot: opts.allocCount(clause.kind, count, clause.controller, clause.filter),
      counter: m[2] as string,
      total: n === null ? { kind: 'xValue' } : constant(n),
    },
  ];
}

/**
 * "Distribute X +1/+1 counters among any number of creatures you control, where X is …"
 * (Blessing of Frost): no targets, so the division is made as it resolves.
 */
function parseDistributeUntargeted(s: string, card: OracleCard): Effect[] | null {
  const m = s.match(
    /^distribute (\w+) ([+-]1\/[+-]1) counters among any number of (?!target )(.+? you control)(?:, where x is (.+))?$/,
  );
  if (m === null) return null;
  const selector = parseMassSubject((m[3] as string).replace(/ you control$/, ''), card);
  const n = parseAmount(m[1] as string);
  const total =
    m[4] === undefined
      ? n === null
        ? null
        : constant(n)
      : m[1] === 'x'
        ? parseDynamicCountValue(m[4], card)
        : null;
  if (selector === null || total === null) return null;
  return [{ op: 'distributeCounters', counter: m[2] as string, total, selector }];
}

/** "Any number of other target creatures you control phase out" (Guardian of Faith). */
function parsePhaseOutGroup(s: string, opts: SharedChoiceOptions): Effect[] | null {
  const m = s.match(/^(any number of|up to \w+) (other )?target (.+?) phases? out$/);
  if (m === null || opts.allocCount === undefined) return null;
  const max =
    m[1] === 'any number of' ? Infinity : parseAmount((m[1] as string).slice('up to '.length));
  const clause = parsePlural(m[3] as string);
  if (max === null || clause === null) return null;
  const filter =
    m[2] === undefined
      ? clause.filter
      : clause.filter === undefined
        ? OTHER
        : allOf(OTHER, clause.filter);
  return [
    {
      op: 'phaseOutEachChosen',
      targetSlot: opts.allocCount(clause.kind, { min: 0, max }, clause.controller, filter),
    },
  ];
}

/** A permanent target clause whose noun may be plural ("creatures you control"). */
function parsePlural(noun: string): ReturnType<typeof parseTargetClause> {
  const clause =
    parseTargetClause(noun) ??
    parseTargetClause(noun.replace(/\b(creature|artifact|land|permanent)s\b/, '$1'));
  return clause !== null && (clause.kind === 'creature' || clause.kind === 'permanent')
    ? clause
    : null;
}
