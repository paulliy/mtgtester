/**
 * Resolve a `ParsedDeck` against the oracle index (brief §8.2 step 2). Every name — commanders,
 * companion, and main deck — must resolve to a single `OracleCard`. On any failure we return
 * `resolved: null` with the exact unresolved names (original spelling, de-duplicated) so the
 * user can fix them; we never guess a substitute.
 */

import type {
  ParsedDeck,
  ParsedDeckEntry,
  ResolutionResult,
  ResolvedDeck,
  ResolvedDeckEntry,
} from '@mtg/shared';
import type { OracleIndex } from '../cards/oracle-index';
import { isLegalPairing, isLegalSoloCommander } from './validate';

/**
 * Every name `resolveDeck` may look up: commanders, companion, main deck, and the sideboard of a
 * list that marks no commander, because the commander may be there.
 */
export function deckCardNames(parsed: ParsedDeck): string[] {
  const side = parsed.commanderNames.length === 0 ? (parsed.sideboard ?? []) : [];
  return [
    ...parsed.commanderNames,
    ...(parsed.companionName ? [parsed.companionName] : []),
    ...[...parsed.cards, ...side].map((entry) => entry.name),
  ];
}

/**
 * The commanders at the head of `entries`: one legal commander, or two that pair. None when the
 * list doesn't start with one.
 */
function leadingCommanders(entries: readonly ParsedDeckEntry[], index: OracleIndex): string[] {
  const [first, second] = entries;
  if (first?.quantity !== 1) return [];
  const card = index.resolve(first.name);
  if (card === null) return [];
  const partner = second?.quantity === 1 ? index.resolve(second.name) : null;
  if (partner !== null && isLegalPairing(card, partner)) return [first.name, second!.name];
  return isLegalSoloCommander(card) ? [first.name] : [];
}

/**
 * A plain list that marks no commander, with its commander found where the deck sites put it: in
 * the sideboard of an MTGO list (99 cards and one, or 98 and two), or on the first line (Moxfield,
 * and what the import box asks for). A list with neither is returned unchanged, so validation
 * still says that it names no commander.
 */
export function withFoundCommander(parsed: ParsedDeck, index: OracleIndex): ParsedDeck {
  if (parsed.sourceType !== 'plaintext' || parsed.commanderNames.length > 0) return parsed;
  const count = (entries: readonly ParsedDeckEntry[]): number =>
    entries.reduce((sum, entry) => sum + entry.quantity, 0);
  const side = parsed.sideboard ?? [];
  if (side.length <= 2 && count(parsed.cards) + count(side) === 100) {
    const commanderNames = leadingCommanders(side, index);
    if (commanderNames.length > 0 && commanderNames.length === side.length)
      return { ...parsed, commanderNames };
  }
  const commanderNames = leadingCommanders(parsed.cards, index);
  if (commanderNames.length === 0) return parsed;
  return { ...parsed, commanderNames, cards: parsed.cards.slice(commanderNames.length) };
}

export function resolveDeck(source: ParsedDeck, index: OracleIndex): ResolutionResult {
  const parsed = withFoundCommander(source, index);
  const unresolved: string[] = [];
  const seenUnresolved = new Set<string>();
  const noteUnresolved = (name: string): void => {
    const key = name.toLowerCase();
    if (!seenUnresolved.has(key)) {
      seenUnresolved.add(key);
      unresolved.push(name);
    }
  };

  const commanders = parsed.commanderNames.map((name) => {
    const card = index.resolve(name);
    if (!card) noteUnresolved(name);
    return card;
  });

  const companion = parsed.companionName ? index.resolve(parsed.companionName) : null;
  if (parsed.companionName && !companion) noteUnresolved(parsed.companionName);

  const cards: (ResolvedDeckEntry | null)[] = parsed.cards.map((entry) => {
    const card = index.resolve(entry.name);
    if (!card) {
      noteUnresolved(entry.name);
      return null;
    }
    return { quantity: entry.quantity, card };
  });

  if (unresolved.length > 0) {
    return { resolved: null, unresolvedNames: unresolved };
  }

  const resolved: ResolvedDeck = {
    sourceType: parsed.sourceType,
    sourceUrl: parsed.sourceUrl,
    name: parsed.name,
    archetypeTag: parsed.archetypeTag,
    commanders: commanders.filter((c): c is NonNullable<typeof c> => c !== null),
    companion,
    cards: cards.filter((c): c is ResolvedDeckEntry => c !== null),
  };
  return { resolved, unresolvedNames: [] };
}
