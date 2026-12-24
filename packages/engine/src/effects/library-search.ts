/**
 * Searching a library (CR 701.23), and the static abilities that limit it: "Players can't search
 * libraries" (Leonin Arbiter) and "that player searches the top four cards of that library
 * instead" (Aven Mindcensor).
 */
import type { Ability } from '../cards/ability';
import { queuePlayerTriggersForEvent } from '../state/objects';
import { gatherRuleStatics } from '../state/queries';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';

/** The cards of `owner`'s library that `searcher` may look through, or null if they can't search. */
export function searchableLibrary(
  ctx: GameContext,
  searcher: EnginePlayerState,
  owner: EnginePlayerState = searcher,
): EngineCardObject[] | null {
  let top = Infinity;
  for (const { static: rule, controllerId, sourceCardId } of gatherRuleStatics(ctx)) {
    if (rule.kind === 'playersCantSearch') {
      const source = ctx.state.battlefield.find((perm) => perm.cardId === sourceCardId);
      if (source?.searchTaxPaidByThisTurn?.includes(searcher.id) !== true) return null;
    } else if (rule.kind === 'opponentsSearchTop' && controllerId !== searcher.id)
      top = Math.min(top, rule.cards);
  }
  return owner.library.slice(0, top);
}

/**
 * `searcher` searches `owner`'s library: the cards they look through. A player who can't search
 * finds nothing and hasn't searched, but the rest of the instruction, such as shuffling, still
 * happens (CR 101.3). Call this once for each search.
 */
export function searchedLibrary(
  ctx: GameContext,
  searcher: EnginePlayerState,
  owner: EnginePlayerState = searcher,
): EngineCardObject[] {
  const cards = searchableLibrary(ctx, searcher, owner);
  if (cards === null) return [];
  if (searcher === owner) queuePlayerTriggersForEvent(ctx, 'searchesLibrary', searcher.id);
  return cards;
}

const SEARCHES = new WeakMap<Ability, boolean>();

/** Whether resolving `ability` may search a library: every op that does says so in its name or fields. */
export function searchesLibrary(ability: Ability): boolean {
  let searches = SEARCHES.get(ability);
  if (searches === undefined) {
    searches = /search|schemingSymmetry|huntingWilds/i.test(JSON.stringify(ability));
    SEARCHES.set(ability, searches);
  }
  return searches;
}
