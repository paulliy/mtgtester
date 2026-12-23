/**
 * Mass effects whose group a selector alone can't name: "all creatures target opponent controls",
 * "all artifacts target player owns", "each artifact with mana value X or less", "all creatures
 * with toughness less than or equal to the number of Islands you control". The limit is read once
 * as the effect resolves and fixes the group (CR 611.2c). Also mass returns from the graveyard
 * bounded by an announced X.
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, MassLimits } from '../ability';
import { allOf, anyOf, NONLAND, type Selector } from '../selector';

import { parseDynamicCountValue } from './amount';
import { knowsX, type PlayerVerbOptions } from './player-verb';
import { parseCardFilterPhrase, parseMassSubject, type SlotAllocator } from './subject';

const HAND = String.raw`(?:to (?:its owner's|their owners'|their owner's|their) hands?)`;

const VERBS = {
  destroy: 'destroyEach',
  exile: 'exileEach',
  return: 'returnToHandEach',
  tap: 'tapEach',
  'gain control of': 'gainControl',
} as const;

export function parseMassEffect(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  return parseScopedMass(s, alloc, card, opts) ?? parseGraveyardMass(s, card, opts);
}

function parseScopedMass(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Effect[] | null {
  // "Return to their owners' hands all creatures with …" (Engulf the Shore) is the same sentence
  // with its destination first.
  const text = s.replace(new RegExp(`^return (${HAND}) (all .+)$`), 'return $2 $1');
  const m = text.match(
    new RegExp(`^(destroy|exile|return|tap|gain control of) (?:all|each) (.+?)( ${HAND})?$`),
  );
  if (m === null) return null;
  const verb = m[1] as keyof typeof VERBS;
  if ((verb === 'return') !== (m[3] !== undefined)) return null;
  let noun = m[2] as string;
  let whose: { field: 'controlledBy' | 'ownedBy'; opponent: boolean } | undefined;
  const limits: MassLimits = {};

  const player = noun.match(/^(.+) target (player|opponent) (controls|owns)$/);
  if (player !== null) {
    noun = player[1] as string;
    whose = {
      field: player[3] === 'owns' ? 'ownedBy' : 'controlledBy',
      opponent: player[2] === 'opponent',
    };
  }
  // "to their hand" is only the owner's hand when the group is named by its owner.
  if (/ to their hand$/.test(m[3] ?? '') && whose?.field !== 'ownedBy') return null;

  const byManaValue = noun.match(/^(.+) with mana value x or less$/);
  if (byManaValue !== null) {
    if (!knowsX(card, opts)) return null;
    noun = byManaValue[1] as string;
    limits.maxManaValue = { kind: 'xValue' };
  }
  const byToughness = noun.match(/^(.+) with toughness less than or equal to (the number of .+)$/);
  if (byToughness !== null) {
    const value = parseDynamicCountValue(byToughness[2] as string, card);
    if (value === null) return null;
    noun = byToughness[1] as string;
    limits.maxToughness = value;
  }

  // "each creature your opponents control with toughness X or less" (Scourge of Fleets).
  const smallToughness = noun.match(/^(.+) with toughness x or less$/);
  if (smallToughness !== null) {
    if (!knowsX(card, opts)) return null;
    noun = smallToughness[1] as string;
    limits.maxToughness = { kind: 'xValue' };
  }

  // "Each creature with odd mana value" (Extinction Event).
  const parity = noun.match(/^(.+) with (odd|even) mana value$/);
  if (parity !== null) noun = parity[1] as string;

  const plain =
    noun === 'nonland permanents' || noun === 'nonland permanent'
      ? NONLAND
      : parseMassSubject(noun, card);
  if (plain === null) return null;
  const selector =
    parity === null
      ? plain
      : allOf(plain, { kind: 'manaValueParity', parity: parity[2] as 'odd' | 'even' });
  if (whose !== undefined)
    limits[whose.field] = alloc('player', undefined, whose.opponent ? 'opponent' : undefined);
  const op = VERBS[verb];
  // Control changes take the plain group only.
  if (op === 'gainControl')
    return Object.keys(limits).length === 0 ? [{ op: 'gainControl', selector }] : null;
  return [{ op, selector, ...limits } as Effect];
}

/**
 * "Return each creature card with mana value X from your graveyard to the battlefield." (Immortal
 * Servitude), "Return all creature and planeswalker cards with mana value X or less from your
 * graveyard to the battlefield." (Ascend from Avernus).
 */
function parseGraveyardMass(s: string, card: OracleCard, opts: PlayerVerbOptions): Effect[] | null {
  const m = s.match(
    /^return (?:all|each) (.+?) cards? with mana value x( or less)? from your graveyard to the battlefield$/,
  );
  if (m === null || !knowsX(card, opts)) return null;
  const parts = (m[1] as string)
    .split(' and ')
    .map((part) => parseCardFilterPhrase(`${part} card`, card));
  if (parts.some((part) => part === null)) return null;
  const filters = parts as Selector[];
  return [
    {
      op: 'graveyardToBattlefieldEach',
      filter: filters.length === 1 ? (filters[0] as Selector) : anyOf(...filters),
      ...(m[2] === undefined ? { minManaValue: { kind: 'xValue' } } : {}),
      maxManaValue: { kind: 'xValue' },
    },
  ];
}
