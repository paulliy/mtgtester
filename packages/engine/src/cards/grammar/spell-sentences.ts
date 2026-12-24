/**
 * Whole one-shot instructions, mostly of instants and sorceries: "Target creature becomes red and
 * gains haste until end of turn", "Return target creature card from a graveyard to its owner's
 * hand", "Regenerate each creature you control". Each is read from its full wording or not at all.
 */

import type { Color, OracleCard } from '@mtg/shared';
import { KEYWORD_COUNTERS } from '../../state/counters';
import type { Effect } from '../ability';
import { allOf, anyOf, ofType, powerAtMost, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseEffectSentence, parseGrantedKeywordList } from './effect';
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
    parseVortex(s, alloc) ??
    parseReturnToHand(s, card) ??
    parseExileGraveyardCards(s, alloc, card) ??
    parseCounterOnYourChoice(s) ??
    parseSmallRewrites(s, alloc, card, opts)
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
  const m = s.match(/^regenerate ((?:each|all) .+)$/);
  const selector = m === null ? null : parseMassSubject(m[1] as string, card);
  return selector === null ? null : [{ op: 'regenerateEach', selector }];
}

/**
 * Cards chosen from your graveyard as the instruction is followed, not targeted: "Return an instant
 * or sorcery card at random from your graveyard to your hand" (Charmbreaker Devils), "return up to
 * two creature cards from your graveyard to your hand" (Unseal the Necropolis), "Return all cards
 * from your graveyard to your hand" (Praetor's Counsel).
 */
function parseReturnToHand(s: string, card: OracleCard): Effect[] | null {
  if (s === 'return all cards from your graveyard to your hand')
    return [{ op: 'graveyardToHandEach', filter: allOf() }];
  // CR 402.2: the hand size rule, not a one-turn effect (Praetor's Counsel).
  if (s === 'you have no maximum hand size for the rest of the game')
    return [{ op: 'noMaximumHandSizeForRestOfGame' }];
  if (s === 'return a card from your graveyard to your hand')
    return [{ op: 'returnCardFromGraveyardToHand', filter: allOf() }];
  const random = s.match(/^return (an? .+? card) at random from your graveyard to your hand$/);
  if (random !== null) {
    const filter = parseSearchFilter(random[1] as string, card);
    return filter === null ? null : [{ op: 'returnCardFromGraveyardToHand', filter, random: true }];
  }
  const m = s.match(/^(?:you )?return up to (\w+) (.+?) cards from your graveyard to your hand$/);
  const upTo = m === null ? null : parseAmount(m[1] as string);
  // A targeted return announces its cards; this one does not.
  if (m === null || upTo === null || /\btarget\b/.test(m[2] as string)) return null;
  const filter = parseSearchFilter(`a ${(m[2] as string).replace(' and/or ', ' or ')} card`, card);
  return filter === null ? null : [{ op: 'returnCardFromGraveyardToHand', filter, upTo }];
}

/** "Exile all creature cards from target player's graveyard" (Crypt Incursion). */
function parseExileGraveyardCards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
): Effect[] | null {
  const m = s.match(/^exile all (.+?) cards from target (player|opponent)'s graveyard$/);
  const filter = m === null ? null : parseSearchFilter(`a ${m[1] as string} card`, card);
  if (m === null || filter === null) return null;
  const target = alloc('player', undefined, m[2] === 'opponent' ? 'opponent' : undefined);
  return [{ op: 'exileTargetPlayerGraveyard', target, filter }];
}

/** "Put a menace counter on a creature you control" (Blood Curdle): chosen as it resolves. */
function parseCounterOnYourChoice(s: string): Effect[] | null {
  const m = s.match(/^put (\w+) ([+-]1\/[+-]1|[a-z ]+) counters? on a creature you control$/);
  const count = m === null ? null : parseAmount(m[1] as string);
  const counter = m?.[2];
  if (count === null || counter === undefined) return null;
  if (!/^[+-]/.test(counter) && !Object.hasOwn(KEYWORD_COUNTERS, counter)) return null;
  return [{ op: 'putCountersOnCreatureOfChoice', counter, count }];
}

/** Short instructions, and wordings that say what another reading already says. */
function parseSmallRewrites(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: Parameters<typeof parseSpellSentence>[3],
): Effect[] | null {
  const again = (text: string): Effect[] | null => parseEffectSentence(text, alloc, card, opts);
  // "Put target creature on the bottom of its owner's library." (Condemn)
  const bottom = s.match(/^put target (.+) on the bottom of its owner's library$/);
  const tucked = bottom === null ? null : parseTargetClause(bottom[1] as string);
  if (tucked?.kind === 'creature' || tucked?.kind === 'permanent')
    return [
      {
        op: 'targetToLibraryBottom',
        target: alloc(tucked.kind, tucked.filter, tucked.controller),
      },
    ];
  // "Put target permanent you own on the bottom of your library" (Tel-Jilad Stylus): ownership, not
  // control (CR 108.3).
  if (s === 'put target permanent you own on the bottom of your library')
    return [
      { op: 'targetToLibraryBottom', target: alloc('permanent', { kind: 'owner', who: 'you' }) },
    ];
  // "Tap this creature and put a +1/+1 counter on it" (Desecration Demon): the ability's own source.
  const spell = card.types.includes('Instant') || card.types.includes('Sorcery');
  const tapSelf = s.match(/^tap this creature( and put an? ([+-]1\/[+-]1) counter on it)?$/);
  if (tapSelf !== null && !spell)
    return [
      { op: 'tapTarget', target: 'source' },
      ...(tapSelf[1] === undefined
        ? []
        : (again(`put a ${tapSelf[2] as string} counter on this creature`) ?? [])),
    ];
  // "Target creature gains vigilance and gets +X/+X …" (Treeguard Duo): the bonus reads first.
  const bonusLast = s.match(
    /^(target .+?) gains ([a-z ,]+?) and gets (\+x\/\+x) until end of turn, (where x is .+)$/,
  );
  if (bonusLast !== null) {
    const [, who, keywords, bonus, where] = bonusLast as unknown as string[];
    return again(`${who} gets ${bonus} and gains ${keywords} until end of turn, ${where}`);
  }
  // "You untap up to six lands." (Time Spiral)
  if (/^you untap up to \w+ lands$/.test(s)) return again(s.slice('you '.length));
  // "You may play an additional land this turn." (Scale the Heights)
  if (s === 'you may play an additional land this turn')
    return [{ op: 'additionalLandPlaysThisTurn', count: constant(1) }];
  // "Target opponent discards a card for each Shrine you control." (Honden of Night's Reach)
  const discard = s.match(
    /^(target (?:player|opponent)) discards a card for each (.+ you control)$/,
  );
  if (discard !== null) {
    const count = parseDynamicCountValue(`the number of ${discard[2] as string}`, card, opts);
    if (count === null) return null;
    const target = alloc(
      'player',
      undefined,
      discard[1] === 'target opponent' ? 'opponent' : undefined,
    );
    return [{ op: 'discardTarget', target, count }];
  }
  // "Create a 1/1 white Soldier creature token, then attach this Equipment to it." (Ancestral Blade)
  const armed = s.match(/^(create an? .+ token), then attach (?:~|this equipment) to it$/);
  if (armed !== null && card.subtypes.includes('Equipment')) {
    const made = again(armed[1] as string);
    return made?.length === 1 && made[0]?.op === 'createToken'
      ? [...made, { op: 'attach', what: 'source', to: 'createdToken' }]
      : null;
  }
  return null;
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
