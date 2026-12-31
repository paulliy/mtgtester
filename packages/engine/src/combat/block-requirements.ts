/**
 * The blocks that obey as many blocking requirements as possible (CR 509.1c). "All creatures able
 * to block this creature do so" (Lure) is one requirement for each creature and each such effect,
 * and "blocks this turn if able" is one for its creature. Restrictions come first (CR 509.1b): an
 * attacker with menace is blocked by two or more creatures or by none, so which requirements can
 * be obeyed is a property of the whole declaration, not of one blocker.
 */
import type { ObjectId } from '@mtg/shared';

export interface BlockRequirementProblem {
  /**
   * Each blocker, and how many requirements blocking each attacker it can block obeys. A block
   * that obeys none still counts: it can fill another creature's group or keep it company.
   */
  blockers: readonly { id: ObjectId; weights: ReadonlyMap<ObjectId, number> }[];
  /** How many creatures may block each attacker: none, or from `min` to `max`. */
  groups: ReadonlyMap<ObjectId, { min: number; max: number | null }>;
  /** Blockers that can't block alone (CR 506.5). */
  cantBlockAlone: ReadonlySet<ObjectId>;
  /** Attackers that "must be blocked if able", and by how many effects: any one block obeys each. */
  mustBeBlocked?: ReadonlyMap<ObjectId, number>;
}

export interface BlockRequirementSolution {
  /** The most requirements any legal declaration obeys. */
  obeyed: number;
  /** One declaration that does; blockers missing from it are free. */
  blocks: Map<ObjectId, ObjectId>;
}

/** Requirements outrank agreeing with the proposal; filling an open group outranks both. */
const REQUIREMENT = 1_000;
const FILL_GROUP = 1_000_000_000;
/** A blocker this search insists on outranks its requirements, not the groups' minimums. */
const INSIST = 1_000_000;
/**
 * The best assignment with every group in `open` filled to its minimum and every group in `closed`
 * left unblocked; a group in neither may end up too small. A maximum-weight flow found by repeated
 * best augmenting paths, whose gains never increase, so it stops at the first path that gains
 * nothing.
 */
function assign(
  problem: BlockRequirementProblem,
  open: ReadonlySet<ObjectId>,
  closed: ReadonlySet<ObjectId>,
  prefer: ReadonlyMap<ObjectId, ObjectId | null>,
  insist: readonly ObjectId[],
): Map<ObjectId, ObjectId> | null {
  const blocks = new Map<ObjectId, ObjectId>();
  const size = (attacker: ObjectId): number =>
    [...blocks.values()].filter((id) => id === attacker).length;
  const bounds = (attacker: ObjectId) => problem.groups.get(attacker) ?? { min: 1, max: null };
  const gain = (blocker: ObjectId, attacker: ObjectId, weight: number): number =>
    weight * REQUIREMENT +
    (prefer.get(blocker) === attacker ? 1 : 0) +
    (insist.includes(blocker) ? INSIST : 0);
  const edges = problem.blockers.map(({ id, weights }) => ({
    id,
    options: [...weights].flatMap(([attacker, weight]) =>
      !closed.has(attacker) ? [{ attacker, gain: gain(id, attacker, weight) }] : [],
    ),
  }));

  for (;;) {
    // Longest path from a free blocker, through blockers that switch attacker, to an open place.
    const reach = new Map<ObjectId, { gain: number; blocker: ObjectId }>();
    const start = new Map<ObjectId, number>(
      edges.filter(({ id }) => !blocks.has(id)).map(({ id }) => [id, 0]),
    );
    for (let changed = true; changed;) {
      changed = false;
      for (const { id, options } of edges) {
        const held = blocks.get(id);
        const into = held === undefined ? undefined : reach.get(held);
        const loses =
          held === undefined ? 0 : (options.find(({ attacker }) => attacker === held)?.gain ?? 0);
        const from = held === undefined ? start.get(id) : into && into.gain - loses;
        if (from === undefined) continue;
        for (const option of options) {
          if (option.attacker === held) continue;
          const best = reach.get(option.attacker);
          if (best !== undefined && best.gain >= from + option.gain) continue;
          reach.set(option.attacker, { gain: from + option.gain, blocker: id });
          changed = true;
        }
      }
    }
    let end: { attacker: ObjectId; gain: number } | undefined;
    for (const [attacker, { gain: along }] of reach) {
      const { min, max } = bounds(attacker);
      const count = size(attacker);
      if (max !== null && count >= max) continue;
      const wanted = count === 0 ? (problem.mustBeBlocked?.get(attacker) ?? 0) : 0;
      const total =
        along + wanted * REQUIREMENT + (open.has(attacker) && count < min ? FILL_GROUP : 0);
      if (total > 0 && (end === undefined || total > end.gain)) end = { attacker, gain: total };
    }
    if (end === undefined) break;
    for (let attacker: ObjectId | undefined = end.attacker; attacker !== undefined;) {
      const { blocker }: { blocker: ObjectId } = reach.get(attacker)!;
      const previous = blocks.get(blocker);
      blocks.set(blocker, attacker);
      attacker = previous;
    }
  }
  const legal =
    insist.every((id) => blocks.has(id)) &&
    [...open].every((attacker) => size(attacker) >= bounds(attacker).min);
  return legal ? blocks : null;
}

type Scored = BlockRequirementSolution & { score: number };

/**
 * The best legal declaration with every `insist`ed blocker in it, or null when there is none:
 * branch and bound over the groups that come out too small. Ignoring a minimum can only raise the
 * score, so a branch that scores no better than the best found so far holds nothing better.
 */
function search(
  problem: BlockRequirementProblem,
  prefer: ReadonlyMap<ObjectId, ObjectId | null>,
  insist: readonly ObjectId[],
): Scored | null {
  const weightOf = new Map(problem.blockers.map(({ id, weights }) => [id, weights]));
  let best: Scored | null = null;
  const visit = (open: ReadonlySet<ObjectId>, closed: ReadonlySet<ObjectId>): void => {
    const blocks = assign(problem, open, closed, prefer, insist);
    if (blocks === null) return;
    let obeyed = 0;
    let agreed = 0;
    const sizes = new Map<ObjectId, number>();
    for (const [blocker, attacker] of blocks) {
      obeyed += weightOf.get(blocker)?.get(attacker) ?? 0;
      if (prefer.get(blocker) === attacker) agreed++;
      sizes.set(attacker, (sizes.get(attacker) ?? 0) + 1);
    }
    for (const attacker of sizes.keys()) obeyed += problem.mustBeBlocked?.get(attacker) ?? 0;
    const score = obeyed * REQUIREMENT + agreed;
    if (best !== null && score <= best.score) return;
    const short = [...sizes].find(([id, size]) => size < (problem.groups.get(id)?.min ?? 1))?.[0];
    if (short === undefined) {
      best = { obeyed, blocks, score };
      return;
    }
    visit(new Set(open).add(short), closed);
    visit(open, new Set(closed).add(short));
  };
  visit(new Set(), new Set());
  return best;
}

/**
 * The declaration that obeys the most requirements, agreeing with `prefer` where it may, among
 * those with every `insist`ed blocker in them. Null when no legal declaration has them all.
 */
export function mostRequirements(
  problem: BlockRequirementProblem,
  prefer: ReadonlyMap<ObjectId, ObjectId | null> = new Map(),
  insist: readonly ObjectId[] = [],
): BlockRequirementSolution | null {
  const best = search(problem, prefer, insist);
  const [lone] = best?.blocks.size === 1 ? [...best.blocks.keys()] : [];
  if (best === null || lone === undefined || !problem.cantBlockAlone.has(lone)) return best;
  // CR 506.5: the one blocker can't block alone. A legal declaration has no blockers, or one that
  // may block alone, or two. None scores above `best`, so one that equals it ends the search.
  const others = problem.blockers.map(({ id }) => id).filter((id) => id !== lone);
  const pairs = [lone, ...others].flatMap((a, at) => others.slice(at).map((b) => [a, b]));
  const single = others.filter((id) => !problem.cantBlockAlone.has(id)).map((id) => [id]);
  let most: Scored | null = insist.length === 0 ? { obeyed: 0, blocks: new Map(), score: 0 } : null;
  for (const group of [...pairs, ...single]) {
    const found = search(problem, prefer, [...new Set([...insist, ...group])]);
    if (found !== null && found.score > (most?.score ?? -1)) most = found;
    if (most?.score === best.score) break;
  }
  return most;
}
