/**
 * Things that last only a while, and what is attached to them: "Exile up to one other target
 * creature you control. Return it … at the beginning of the next end step" (Skyskipper Duo),
 * "creatures you control gain flying until end of turn if a creature you control has flying. The
 * same is true for …" (Odric), copies of chosen creatures that leave at the next end step (Hate
 * Mirage) and Role tokens (CR 111.10).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, TokenSpec } from '../ability';
import type { Condition } from '../condition';
import { allOf, ofType, YOURS, type Selector } from '../selector';
import { MONSTER_ROLE, ROYAL_ROLE, SORCERER_ROLE, WICKED_ROLE } from '../tokens';
import { constant } from '../value';

import { parseExileReturnAtNextEndStepBlock } from './effect';
import {
  parseMassSubject,
  parseTargetClause,
  type CountSlotAllocator,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

type Fragments = [merged: string, printed: string][];
type Keywords = (
  text: string,
) => Extract<Effect, { op: 'grantKeywordEachUntilEot' }>['keyword'][] | null;

const RETURN_LATER =
  /^((?:.*?[,—] |.*? — )?)((?:you may )?exile (?:up to one )?(?:another )?(?:other )?target [^."]+?)\. (If you do, )?return (?:it|that card) to the battlefield under its owner's control( with an? [a-z]+ counter on it)? at the beginning of the next end step(?=\.|$)/i;

/** Sentences of these cards that only mean something read together, as one sentence. */
export function mergeTemporary(line: string, fragments: Fragments): string {
  const merge = (whole: string, merged: string): string => {
    fragments.push([merged, whole]);
    return merged;
  };
  return line
    .replace(
      /\b(You may sacrifice (?:an?|two|three) [a-z ]+)\. (If you do, [^."]+)\. (Otherwise, [^."]+)(?=\.|$)/gi,
      (whole, sacrifice: string, then: string, otherwise: string) =>
        merge(whole, `${sacrifice}; ${then}; ${otherwise}`),
    )
    .replace(
      RETURN_LATER,
      (whole, lead: string, exile: string, ifDone: string | undefined, counter?: string) => {
        // "If you do" answers a "you may", and only that.
        if ((ifDone !== undefined) !== /^you may /i.test(exile)) return whole;
        // The plain "exile target creature" form has a reader of its own.
        if (ifDone === undefined && counter === undefined && !/up to one/i.test(exile))
          return whole;
        return `${lead}${merge(whole.slice(lead.length), `${exile}; back${counter ?? ''} at the next end step`)}`;
      },
    )
    .replace(
      /\bcreatures you control gain ([a-z ]+?) until end of turn if (a creature you control|a creature card in your graveyard) has \1\. The same is true for ([a-z, ]+?)(?=\.|$)/gi,
      (whole, first: string, where: string, rest: string) =>
        merge(
          whole,
          `creatures you control share ${first}, ${rest} until end of turn with ${where}`,
        ),
    )
    .replace(
      /\bChoose up to (\w+) target (creatures [^."]*?)\. For each of those creatures, create a token that's a copy of that creature(?=\.)/gi,
      (whole, count: string, group: string) =>
        merge(whole, `create a token copy of each of up to ${count} target ${group}`),
    );
}

export interface TemporaryOptions {
  allocCount?: CountSlotAllocator;
  /** The one object an earlier sentence targeted. */
  lastTarget?: number;
  lastTargetHere?: boolean;
  /** The trigger watches this object leave the battlefield, and to a graveyard. */
  departedSelf?: boolean;
  departedToGraveyard?: boolean;
}

export function parseTemporarySentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: TemporaryOptions,
  sentence: (text: string, lastTarget?: number) => Effect[] | null,
  keywords: Keywords,
): Effect[] | null {
  return (
    parseRoleSentence(s, alloc, card, opts) ??
    parseReturnDeparted(s, opts) ??
    parseBackLater(s, alloc, opts) ??
    parseShared(s, keywords) ??
    parseSacrificeElse(s, card, sentence) ??
    parseCopyEachChosen(s, opts, sentence)
  );
}

const ROLES: Record<string, TokenSpec> = {
  monster: MONSTER_ROLE,
  royal: ROYAL_ROLE,
  sorcerer: SORCERER_ROLE,
  wicked: WICKED_ROLE,
};

/** "Return it to the battlefield tapped under its owner's control, then create a Role" for it. */
function parseReturnDeparted(s: string, opts: TemporaryOptions): Effect[] | null {
  const m = s.match(
    /^return (?:it|this card) to the battlefield (tapped )?under its owner's control(?:, then create an? ([a-z]+) role token attached to it)?$/,
  );
  if (m === null || opts.departedSelf !== true || opts.departedToGraveyard !== true) return null;
  const spec = m[2] === undefined ? undefined : ROLES[m[2]];
  if (m[2] !== undefined && spec === undefined) return null;
  return [
    {
      op: 'returnDiedSourceToBattlefield',
      ...(m[1] === undefined ? {} : { tapped: true as const }),
      ...(spec === undefined ? {} : { attachToken: spec }),
    },
  ];
}

/** "Create a Royal Role token attached to that creature." */
function parseRoleSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: TemporaryOptions,
): Effect[] | null {
  const each = s.match(
    /^(?:then )?for each ([a-z ]+ you control), create an? ([a-z]+) role token attached to that ([a-z]+)$/,
  );
  if (each !== null) {
    const spec = ROLES[each[2] as string];
    const group = parseMassSubject(each[1] as string, card);
    // "That Rat" is the same word the group was named by.
    if (spec === undefined || group === null || !(each[1] as string).startsWith(each[3] as string))
      return null;
    return [{ op: 'createAttachedToken', spec, each: allOf(ofType('Creature'), group) }];
  }
  const m = s.match(/^create an? ([a-z]+) role token attached to (.+)$/);
  const spec = m === null ? undefined : ROLES[m[1] as string];
  if (m === null || spec === undefined) return null;
  const host = m[2] as string;
  if (host === 'it' || host === 'that creature')
    return opts.lastTarget === undefined || opts.lastTargetHere !== true
      ? null
      : [{ op: 'createAttachedToken', spec, target: opts.lastTarget }];
  const target = host.match(/^(up to one )?target (.+)$/);
  const clause = target === null ? null : parseTargetClause(target[2] as string);
  if (target === null || clause === null || clause.kind !== 'creature') return null;
  if (target[1] === undefined)
    return [
      {
        op: 'createAttachedToken',
        spec,
        target: alloc(clause.kind, clause.filter, clause.controller),
      },
    ];
  if (opts.allocCount === undefined) return null;
  const targetSlot = opts.allocCount(
    clause.kind,
    { min: 0, max: 1 },
    clause.controller,
    clause.filter,
  );
  return [{ op: 'createAttachedToken', spec, targetSlot }];
}

/** "Exile … ; back at the next end step", from `mergeTemporary`. */
function parseBackLater(s: string, alloc: SlotAllocator, opts: TemporaryOptions): Effect[] | null {
  const m = s.match(
    /^(?:you may )?exile (up to one )?(another |other )?target (.+?); back(?: with an? ([a-z]+) counter on it)? at the next end step$/,
  );
  if (m === null) return null;
  const withCounter = m[4] === undefined ? {} : { withCounter: m[4] };
  const noun = m[3] as string;
  if (m[1] === undefined) {
    const made = parseExileReturnAtNextEndStepBlock(
      `exile ${m[2] === undefined ? '' : 'another '}target ${noun}. return that card to the battlefield under its owner's control at the beginning of the next end step`,
      alloc,
    );
    const [only] = made ?? [];
    return made?.length === 1 && only?.op === 'exileTargetReturnAtNextEndStep'
      ? [{ ...only, ...withCounter }]
      : null;
  }
  const clause = parseTargetClause(`${m[2] === undefined ? '' : 'another '}${noun}`);
  if (clause === null || opts.allocCount === undefined) return null;
  if (clause.kind === 'player' || clause.kind === 'spell' || clause.kind === 'cardInGraveyard')
    return null;
  const targetSlot = opts.allocCount(
    clause.kind,
    { min: 0, max: 1 },
    clause.controller,
    clause.filter,
  );
  return [
    { op: 'exileEachChosen', targetSlot },
    { op: 'returnExiledThisWayAtNextEndStep', ...withCounter },
  ];
}

/** "You may sacrifice …; if you do, …; otherwise, …", from `mergeTemporary`. */
function parseSacrificeElse(
  s: string,
  card: OracleCard,
  sentence: (text: string, lastTarget?: number) => Effect[] | null,
): Effect[] | null {
  const m = s.match(
    /^(?:you may )?sacrifice (an?|two|three) ([a-z ]+); if you do, (.+); otherwise, (.+)$/,
  );
  if (m === null) return null;
  const count = /^an?$/.test(m[1] as string) ? 1 : parseAmount(m[1] as string);
  const selector = parseMassSubject(
    count === 1 ? `each ${m[2] as string}` : (m[2] as string),
    card,
  );
  const then = sentence(m[3] as string);
  if (count === null || selector === null || then === null) return null;
  const targets = then.flatMap((effect) =>
    'target' in effect && typeof effect.target === 'number' ? [effect.target] : [],
  );
  const shared = new Set(targets).size === 1 ? targets[0] : undefined;
  const otherwise = sentence(m[4] as string, shared);
  // "Otherwise, target …" would announce a second target.
  if (otherwise === null || /\btarget\b/.test(m[4] as string)) return null;
  return [{ op: 'maySacrificeElse', selector: allOf(selector, YOURS), count, then, otherwise }];
}

/** Each keyword of the list is granted only if the named place has a creature with it. */
function parseShared(s: string, keywords: Keywords): Effect[] | null {
  const m = s.match(
    /^creatures you control share ([a-z, ]+) until end of turn with (a creature you control|a creature card in your graveyard)$/,
  );
  if (m === null) return null;
  const list = keywords(m[1] as string);
  if (list === null || new Set(list).size !== list.length) return null;
  const selector = allOf(ofType('Creature'), YOURS);
  return list.map((keyword): Effect => {
    const having: Selector = allOf({ kind: 'hasKeyword', keyword }, ofType('Creature'));
    const condition: Condition =
      m[2] === 'a creature you control'
        ? { kind: 'countPermanents', selector: having, scope: 'you', cmp: '>=', n: 1 }
        : {
            kind: 'compareValues',
            left: { kind: 'countCardsInZone', zone: 'graveyard', selector: having, owner: 'you' },
            cmp: '>=',
            right: constant(1),
          };
    return {
      op: 'conditionalEffect',
      condition,
      then: [{ op: 'grantKeywordEachUntilEot', selector, keyword }],
      else: [],
    };
  });
}

/** "For each of those creatures, create a token that's a copy of that creature" (Hate Mirage). */
function parseCopyEachChosen(
  s: string,
  opts: TemporaryOptions,
  sentence: (text: string) => Effect[] | null,
): Effect[] | null {
  const m = s.match(/^create a token copy of each of (up to \w+ target creatures .+)$/);
  if (m === null) return null;
  // Allocates the counted slot the way every "tap up to two target …" does.
  const tapped = sentence(`tap ${m[1] as string}`);
  const [only] = tapped ?? [];
  if (tapped?.length !== 1 || only?.op !== 'tapEachChosen' || opts.allocCount === undefined)
    return null;
  return [
    {
      op: 'createTokenCopiesOfEach',
      selector: ofType('Creature'),
      targetSlot: only.targetSlot,
      creator: 'you',
    },
  ];
}
