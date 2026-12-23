/**
 * Whole one-shot instructions, mostly of instants and sorceries: "Target creature becomes red and
 * gains haste until end of turn", "Return target creature card from a graveyard to its owner's
 * hand", "Regenerate each creature you control". Each is read from its full wording or not at all.
 */

import type { Color, OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { allOf, anyOf, ofType, powerAtMost, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseGrantedKeywordList } from './effect';
import {
  parseMassSubject,
  parseSearchFilter,
  parseTargetClause,
  type SlotAllocator,
} from './subject';
import { COLOR_WORDS, parseAmount } from './words';

export function parseSpellSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: { triggerObject?: boolean; eventPlayer?: boolean; thatMany?: Value },
): Effect[] | null {
  return (
    parseBecomesColor(s, alloc) ??
    parseTrampleAndPump(s, alloc, card, opts) ??
    parseGraveyardToOwnersHand(s, alloc, card) ??
    parseMillThenReturn(s, card) ??
    parseCounterSmall(s, alloc) ??
    parseGroupOnce(s, card) ??
    parseVortex(s, alloc)
  );
}

/** "Target creature becomes red [and gains haste] until end of turn" (Crimson Wisps). */
function parseBecomesColor(s: string, alloc: SlotAllocator): Effect[] | null {
  const m = s.match(/^target (.+?) becomes (\w+)(?: and gains (.+))? until end of turn$/);
  const color = m === null ? undefined : (COLOR_WORDS[m[2] as string] as Color | undefined);
  if (m === null || color === undefined) return null;
  const clause = parseTargetClause(m[1] as string);
  const keywords = m[3] === undefined ? [] : parseGrantedKeywordList(m[3]);
  if (clause?.kind !== 'creature' || keywords === null) return null;
  const target = alloc('creature', clause.filter, clause.controller);
  return [
    { op: 'rewriteUntilEot', target, colors: [color] },
    ...keywords.map((keyword): Effect => ({ op: 'grantKeywordUntilEot', target, keyword })),
  ];
}

/**
 * "Until end of turn, target creature gains trample and gets +1/+0 for each card you've drawn this
 * turn" (Fists of Flame): the bonus is fixed as it resolves (CR 608.2h).
 */
function parseTrampleAndPump(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: { triggerObject?: boolean; eventPlayer?: boolean; thatMany?: Value },
): Effect[] | null {
  const m = s.match(
    /^until end of turn, target (.+?) gains (.+?) and gets \+1\/\+0 for each (card you've drawn this turn)$/,
  );
  const clause = m === null ? null : parseTargetClause(m[1] as string);
  const keywords = m === null ? null : parseGrantedKeywordList(m[2] as string);
  if (m === null || clause?.kind !== 'creature' || keywords === null) return null;
  const power = parseDynamicCountValue(
    `the number of ${(m[3] as string).replace('card', 'cards')}`,
    card,
    opts,
  );
  if (power === null) return null;
  const target = alloc('creature', clause.filter, clause.controller);
  return [
    ...keywords.map((keyword): Effect => ({ op: 'grantKeywordUntilEot', target, keyword })),
    { op: 'pumpUntilEot', target, power, toughness: 0 },
  ];
}

/** "Return target creature or land card from a graveyard to its owner's hand" (Pulse of Murasa). */
function parseGraveyardToOwnersHand(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const m = s.match(/^return target (.+? card) from a graveyard to its owner's hand$/);
  const filter = m === null ? null : parseSearchFilter(m[1] as string, card);
  if (filter === null) return null;
  return [{ op: 'graveyardToHand', target: alloc('cardInGraveyard', filter, undefined, 'any') }];
}

/**
 * "Mill three cards, then you may return a creature or land card from your graveyard to your hand"
 * (Grapple with the Past): any such card in the graveyard, milled now or there before.
 */
function parseMillThenReturn(s: string, card: OracleCard): Effect[] | null {
  const m = s.match(
    /^mill (\w+) cards, then you may return an? (.+? card) from your graveyard to your hand$/,
  );
  const count = m === null ? null : parseAmount(m[1] as string);
  const filter = m === null ? null : parseSearchFilter(m[2] as string, card);
  if (count === null || filter === null) return null;
  return [
    { op: 'mill', count: constant(count) },
    { op: 'returnCardFromGraveyardToHand', filter, optional: true },
  ];
}

/** "Counter target creature spell with power or toughness 2 or less" (Stern Scolding). */
function parseCounterSmall(s: string, alloc: SlotAllocator): Effect[] | null {
  const m = s.match(/^counter target creature spell with power or toughness (\d+) or less$/);
  if (m === null) return null;
  const n = Number(m[1]);
  const filter = allOf(ofType('Creature'), anyOf(powerAtMost(n), { kind: 'toughnessAtMost', n }));
  return [{ op: 'counter', target: alloc('spell', filter) }];
}

const role = (combatRole: 'blocking' | 'blocked'): Selector =>
  allOf(ofType('Creature'), { kind: 'combatRole', role: combatRole });

/** Instructions to a whole group with no choice in them. */
function parseGroupOnce(s: string, card: OracleCard): Effect[] | null {
  if (s === 'discard your hand') return [{ op: 'discardHand' }];
  // Fight to the Death: an attacker stays blocked when its blocker leaves (CR 509.1h).
  if (s === 'destroy all blocking creatures and all blocked creatures')
    return [{ op: 'destroyEach', selector: anyOf(role('blocking'), role('blocked')) }];
  // "Regenerate each creature you control" (Wrap in Vigor).
  const m = s.match(/^regenerate (each .+)$/);
  const selector = m === null ? null : parseMassSubject(m[1] as string, card);
  return selector === null ? null : [{ op: 'regenerateEach', selector }];
}

/** Cerebral Vortex: the draw counts toward the damage. */
function parseVortex(s: string, alloc: SlotAllocator): Effect[] | null {
  const m = s.match(
    /^target player draws (\w+) cards, then ~ deals damage to that player equal to the number of cards they've drawn this turn$/,
  );
  const count = m === null ? null : parseAmount(m[1] as string);
  if (count === null) return null;
  const target = alloc('player');
  return [
    { op: 'drawTarget', target, count: constant(count) },
    { op: 'dealDamage', target, amount: { kind: 'cardsDrawnThisTurnByTarget', target } },
  ];
}
