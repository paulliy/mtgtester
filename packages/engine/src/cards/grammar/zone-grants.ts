/**
 * Keyword abilities that function from the hand or the graveyard, and the statics that give them
 * to cards there: "Each land card in your hand has cycling {R}" (Tectonic Reformation), "Each
 * Sliver creature card in your graveyard has unearth {2}" (Dregscape Sliver).
 */
import type { OracleCard } from '@mtg/shared';
import { parseManaCost, type ParsedManaCost } from '../../mana/cost';
import type { ActivatedAbility, AlternativeCast } from '../ability';
import type { RuleStatic } from '../rule-statics';
import { allOf, anyOf, ofType, type Selector } from '../selector';
import { constant } from '../value';
import { parseSearchFilter } from './subject';

/** Cycling (CR 702.29a): "{cost}, Discard this card: Draw a card." */
export function cyclingAbility(cost: ParsedManaCost, description: string): ActivatedAbility {
  return {
    costs: [{ kind: 'mana', cost }, { kind: 'discardSelf' }],
    timing: 'any',
    zone: 'hand',
    ability: {
      kind: 'activated',
      targets: [],
      effects: [{ op: 'draw', count: constant(1) }],
      description,
    },
  };
}

/** Unearth (CR 702.84a). */
export function unearthAbility(cost: ParsedManaCost, description: string): ActivatedAbility {
  return {
    costs: [{ kind: 'mana', cost }],
    timing: 'sorcery',
    zone: 'graveyard',
    ability: { kind: 'activated', targets: [], effects: [{ op: 'unearth' }], description },
  };
}

/**
 * Encore (CR 702.141a): "{cost}, Exile this card from your graveyard: For each opponent, create a
 * token copy that attacks that opponent this turn if able. They gain haste. Sacrifice them at the
 * beginning of the next end step. Activate only as a sorcery."
 */
export function encoreAbility(cost: ParsedManaCost, description: string): ActivatedAbility {
  return {
    costs: [{ kind: 'mana', cost }, { kind: 'exileSelfFromGraveyard' }],
    timing: 'sorcery',
    zone: 'graveyard',
    ability: { kind: 'activated', targets: [], effects: [{ op: 'encore' }], description },
  };
}

/**
 * Scavenge (CR 702.97a): "{cost}, Exile this card from your graveyard: Put a number of +1/+1
 * counters equal to this card's power on target creature. Activate only as a sorcery." The card is
 * in exile once the cost is paid, so its printed `power` is passed in.
 */
export function scavengeAbility(
  cost: ParsedManaCost,
  power: number,
  description: string,
): ActivatedAbility {
  return {
    costs: [{ kind: 'mana', cost }, { kind: 'exileSelfFromGraveyard' }],
    timing: 'sorcery',
    zone: 'graveyard',
    ability: {
      kind: 'activated',
      targets: [{ kind: 'creature' }],
      effects: [{ op: 'putCounters', target: 0, counter: '+1/+1', count: constant(power) }],
      description,
    },
  };
}

/**
 * Retrace (CR 702.81a): cast it from the graveyard for its other costs plus discarding a land
 * card. It isn't exiled, so it can be retraced again.
 */
export function retraceCast(manaCost: ParsedManaCost): AlternativeCast {
  return {
    kind: 'nonMana',
    from: 'graveyard',
    manaCost,
    costs: [{ kind: 'discardCard', selector: ofType('Land') }],
    description: 'Retrace — cast from your graveyard by discarding a land card',
  };
}

/** The mana cost `text` prints, or null when it has a symbol the engine can't pay. */
function printedCost(text: string): ParsedManaCost | null {
  const { cost, unsupportedSymbols } = parseManaCost(text.toUpperCase() as never);
  return unsupportedSymbols.length > 0 ? null : cost;
}

/** "creature card", "merfolk and druid cards", "creature card … that's a cleric, rogue, and/or wizard". */
function cardFilter(noun: string, among: string | undefined, card: OracleCard): Selector | null {
  const one = (text: string): Selector | null =>
    parseSearchFilter(text.trim().replace(/ ?cards?$/, '') + ' card', card);
  const either = (words: string[]): Selector | null => {
    const filters = words.map(one);
    if (filters.some((filter) => filter === null)) return null;
    return filters.length === 1 ? filters[0]! : anyOf(...(filters as Selector[]));
  };
  const base = either(noun.split(/ and /));
  if (base === null || among === undefined) return base;
  const kinds = either(among.split(/, and\/or |, or |, | or /));
  return kinds === null ? null : allOf(base, kinds);
}

const GRANT_RE =
  /^(during your turn, )?(?:each )?(.+? cards?) in your (hand|graveyard)(?: that's an? (.+?))? ha(?:s|ve) (.+)$/;

/** "[During your turn, ][each] <cards> in your hand/graveyard has/have <keyword>". */
export function parseZoneGrant(lower: string, card: OracleCard): RuleStatic[] | null {
  const m = GRANT_RE.exec(lower.replace(/\.$/, ''));
  if (m === null) return null;
  const zone = m[3] as 'hand' | 'graveyard';
  const filter = cardFilter(m[2] as string, m[4], card);
  if (filter === null) return null;
  const rule = (grant: Extract<RuleStatic, { kind: 'cardsInZoneHave' }>['grant']): RuleStatic[] => [
    {
      kind: 'cardsInZoneHave',
      zone,
      filter,
      ...(m[1] === undefined ? {} : { yourTurnOnly: true as const }),
      grant,
    },
  ];
  const keyword = m[5] as string;
  const priced = /^(cycling|unearth) ((?:\{[^}]+\})+)$/.exec(keyword);
  if (priced !== null) {
    const cost = printedCost(priced[2] as string);
    if (cost === null || (priced[1] === 'cycling') !== (zone === 'hand')) return null;
    const label = `${priced[1] === 'cycling' ? 'Cycling' : 'Unearth'} ${(priced[2] as string).toUpperCase()}`;
    const activatedAbility =
      priced[1] === 'cycling' ? cyclingAbility(cost, label) : unearthAbility(cost, label);
    return rule({ kind: 'activated', activatedAbility });
  }
  if (zone !== 'graveyard') return null;
  switch (keyword) {
    case 'retrace':
      return rule({ kind: 'retrace' });
    case 'flashback. its flashback cost is equal to its mana cost':
    case 'flashback. the flashback cost is equal to its mana cost':
      return rule({ kind: 'flashback' });
    case 'scavenge. the scavenge cost is equal to its mana cost':
      return rule({ kind: 'scavenge' });
    case 'encore {x}, where x is its mana value':
      return rule({ kind: 'encore' });
    default:
      return null;
  }
}
