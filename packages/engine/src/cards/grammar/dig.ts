/**
 * Library digs whose size or pick the older `parseLookAtTopBlock` readings do not cover: "the top
 * X cards" (announced, or "where X is …"), "any number of" and "up to N" picks, "all … revealed
 * this way", and "with mana value X or less". Everything becomes one `lookAtTopN`.
 */
import type { OracleCard } from '@mtg/shared';
import type { Effect, SearchDestination } from '../ability';
import { allOf, CHOSEN_SUBTYPE, manaValueAtMost, NONLAND, type Selector } from '../selector';
import type { Value } from '../value';
import { parseDynamicCountValue } from './amount';
import { parseSearchFilter } from './subject';
import { parseAmount } from './words';

type Dig = Extract<Effect, { op: 'lookAtTopN' }>;
type MayPut = NonNullable<Dig['mayPut']>;

const HEAD =
  /^(look at|reveal) the top (\w+) cards of your library(?:, where x is (.+?))?(?:\. |, then |, )(.+)$/;
const TAKE_MAY =
  /^(?:then )?(?:you may )?(put|reveal) (an?|any number of|up to \w+) (.+?)(?: cards?)?( with mana value x or less)? from among (?:them|those cards)(?: and put (?:it|them|that card|those cards) (into your hand)| (onto the battlefield)( tapped)?| (into your hand))?(?:\. | and |, )(?:put )?(?:then )?(.+)$/;
const TAKE_ALL =
  /^put all (.+?) cards revealed this way into your hand and (?:put )?(the rest .+)$/;
const TAKE_COUNT = /^put (\w+) of (?:them|those cards) into your hand and (the rest .+)$/;

function parseRest(text: string): Dig['rest'] | null {
  if (/^(?:put )?the rest on the bottom of your library in a random order$/.test(text))
    return 'bottomRandom';
  if (/^(?:put )?the rest on the bottom of your library in any order$/.test(text))
    return 'bottomAnyOrder';
  if (
    /^(?:put )?the rest into your graveyard$/.test(text) ||
    text ===
      "put all cards revealed this way that weren't put onto the battlefield into your graveyard"
  )
    return 'graveyard';
  if (text === 'shuffle' || text === 'shuffle the rest into your library') return 'shuffle';
  return null;
}

/** "A nonland permanent card" (Genesis Hydra). */
function nonlandPermanentCard(card: OracleCard): Selector | null {
  const permanent = parseSearchFilter('a permanent card', card);
  return permanent === null ? null : allOf(NONLAND, permanent);
}

export function parseDig(
  normalized: string,
  card: OracleCard,
  opts: Parameters<typeof parseDynamicCountValue>[2] & { thatMany?: Value } = {},
): Effect[] | null {
  // "Reveal that many cards from the top of your library" (Gishath): the head's own amount.
  const thatMany = normalized.replace(
    /^(look at|reveal) that many cards from the top of your library(?=\.|,)/,
    '$1 the top thatmany cards of your library',
  );
  const head = thatMany.match(HEAD);
  if (head === null) return null;
  let count: number | Value | null;
  if (head[2] === 'x') {
    // X is the phrase's own, or the one the spell was cast with; nothing else defines it.
    if (head[3] !== undefined) count = parseDynamicCountValue(head[3], card, opts);
    else if ((card.manaCost ?? '').includes('{X}')) count = { kind: 'xValue' };
    else return null;
  } else if (head[2] === 'thatmany') count = opts.thatMany ?? null;
  else count = head[3] === undefined ? parseAmount(head[2] as string) : null;
  if (count === null) return null;
  const revealAll = head[1] === 'reveal' ? { revealAll: true as const } : {};
  const body = head[4] as string;

  const all = body.match(TAKE_ALL);
  if (all !== null) {
    // Only revealed cards can be checked ("cards revealed this way").
    const filter = parseSearchFilter(`${all[1]} card`, card);
    const rest = parseRest(all[2] as string);
    if (head[1] !== 'reveal' || filter === null || rest === null) return null;
    const mayPut: MayPut = { filter, destination: { zone: 'hand' }, pick: 'all' };
    return [{ op: 'lookAtTopN', count, mayPut, rest, ...revealAll }];
  }

  const fixed = body.match(TAKE_COUNT);
  if (fixed !== null) {
    const take = parseAmount(fixed[1] as string);
    const rest = parseRest(fixed[2] as string);
    if (take === null || take < 1 || rest === null) return null;
    const mayPut: MayPut = {
      filter: { kind: 'allOf', of: [] },
      destination: { zone: 'hand' },
      required: true,
      ...(take > 1 ? { count: take } : {}),
    };
    return [{ op: 'lookAtTopN', count, mayPut, rest, ...revealAll }];
  }

  const may = body.match(TAKE_MAY);
  if (may === null) return null;
  const amount = may[2] as string;
  // "creature cards with mana value 3 or less" (Collected Company): a printed bound.
  const bounded = (may[3] as string).match(/^(.+?) cards? with mana value (\d+) or less$/);
  // "Any number of cards of the chosen type" (For the Ancestors).
  const kind = /^cards? of the chosen type$/.test(may[3] as string)
    ? CHOSEN_SUBTYPE
    : may[3] === 'nonland permanent'
      ? nonlandPermanentCard(card)
      : parseSearchFilter(`${bounded === null ? may[3] : bounded[1]} card`, card);
  const filter =
    kind === null || bounded === null ? kind : allOf(kind, manaValueAtMost(Number(bounded[2])));
  const rest = parseRest(may[9] as string);
  if (filter === null || rest === null) return null;
  const toHand = may[5] !== undefined || may[8] !== undefined;
  if (toHand === (may[6] !== undefined)) return null;
  // "You may put" and "put any number / up to" can take nothing; a bare "put a …" can not.
  const optional = body.replace(/^then /, '').startsWith('you may ');
  if (/^an?$/.test(amount) && !optional) return null;
  // "Reveal …" shows the card on its way to the hand; a "reveal" that goes nowhere is not read.
  if ((may[1] === 'reveal') !== (may[5] !== undefined)) return null;
  const upTo = amount.startsWith('up to ') ? parseAmount(amount.slice('up to '.length)) : undefined;
  if (upTo === null) return null;
  // "Mana value X" is the announced X, not a "where X is" of the count.
  if (may[4] !== undefined && !(card.manaCost ?? '').includes('{X}')) return null;
  const destination: SearchDestination = toHand
    ? { zone: 'hand' }
    : { zone: 'battlefield', ...(may[7] === undefined ? {} : { tapped: true }) };
  const mayPut: MayPut = {
    filter,
    destination,
    ...(may[1] === 'reveal' ? { reveal: true as const } : {}),
    ...(may[4] === undefined ? {} : { maxManaValue: { kind: 'xValue' as const } }),
    ...(/^an?$/.test(amount) ? {} : { pick: 'any' as const }),
    ...(upTo === undefined ? {} : { count: upTo }),
  };
  return [{ op: 'lookAtTopN', count, mayPut, rest, ...revealAll }];
}
