/**
 * The blocks that obey as many blocking requirements as possible (CR 509.1c). "All creatures able
 * to block this creature do so" (Lure) is one requirement for each creature and each such effect,
 * and "blocks this turn if able" is one for its creature. Restrictions come first (CR 509.1b): an
 * attacker with menace is blocked by two or more creatures or by none, so which requirements can
 * be obeyed is a property of the whole declaration, not of one blocker.
 */
import type { ObjectId } from '@mtg/shared';

export interface BlockRequirementProblem {
  /** Each blocker, and how many requirements blocking each of these attackers obeys. */
  blockers: readonly { id: ObjectId; weights: ReadonlyMap<ObjectId, number> }[];
  /** How many creatures may block each attacker: none, or from `min` to `max`. */
  groups: ReadonlyMap<ObjectId, { min: number; max: number | null }>;
  /** Blockers that can't block alone (CR 506.5), unless `partners` offers another block. */
  cantBlockAlone: ReadonlySet<ObjectId>;
  /** Blocks that obey no requirement but keep a lone blocker company: blocker to attacker. */
  partners: ReadonlyMap<ObjectId, ObjectId>;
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
/** Menace-like groups tried open and closed; past this many the least demanding stay unblocked. */
const MAX_OPEN_CHOICES = 8;

/**
 * The best assignment when `open` names every group that must be filled and the rest of the
 * minimum-bound groups stay unblocked: a maximum-weight flow found by repeated best augmenting
 * paths, whose gains never increase, so it stops at the first path that gains nothing.
 */
function assign(
  problem: BlockRequirementProblem,
  open: ReadonlySet<ObjectId>,
  prefer: ReadonlyMap<ObjectId, ObjectId | null>,
  insist: readonly ObjectId[],
): Map<ObjectId, ObjectId> | null {
  const blocks = new Map<ObjectId, ObjectId>();
  const size = (attacker: ObjectId): number =>
    [...blocks.values()].filter((id) => id === attacker).length;
  const bounds = (attacker: ObjectId) => problem.groups.get(attacker) ?? { min: 1, max: null };
  const usable = (attacker: ObjectId): boolean => bounds(attacker).min < 2 || open.has(attacker);
  const gain = (blocker: ObjectId, attacker: ObjectId, weight: number): number =>
    weight * REQUIREMENT +
    (prefer.get(blocker) === attacker ? 1 : 0) +
    (insist.includes(blocker) ? INSIST : 0);
  const edges = problem.blockers.map(({ id, weights }) => ({
    id,
    options: [...weights].flatMap(([attacker, weight]) =>
      usable(attacker) ? [{ attacker, gain: gain(id, attacker, weight) }] : [],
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
      const total = along + (open.has(attacker) && count < min ? FILL_GROUP : 0);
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

/** The best declaration with every `insist`ed blocker in it, or null when there is none. */
function search(
  problem: BlockRequirementProblem,
  prefer: ReadonlyMap<ObjectId, ObjectId | null>,
  insist: readonly ObjectId[],
): (BlockRequirementSolution & { score: number }) | null {
  const demand = (attacker: ObjectId): number =>
    problem.blockers.reduce((sum, { weights }) => sum + (weights.get(attacker) ?? 0), 0);
  const choices = [...problem.groups]
    .filter(([attacker, { min }]) => min >= 2 && demand(attacker) > 0)
    .map(([attacker]) => attacker)
    .sort((a, b) => demand(b) - demand(a))
    .slice(0, MAX_OPEN_CHOICES);
  const weightOf = new Map(problem.blockers.map(({ id, weights }) => [id, weights]));
  let best: (BlockRequirementSolution & { score: number }) | null = null;
  for (let mask = 0; mask < 1 << choices.length; mask++) {
    const open = new Set(choices.filter((_, i) => (mask & (1 << i)) !== 0));
    const blocks = assign(problem, open, prefer, insist);
    if (blocks === null) continue;
    let obeyed = 0;
    let agreed = 0;
    for (const [blocker, attacker] of blocks) {
      obeyed += weightOf.get(blocker)?.get(attacker) ?? 0;
      if (prefer.get(blocker) === attacker) agreed++;
    }
    const score = obeyed * REQUIREMENT + agreed;
    if (best === null || score > best.score) best = { obeyed, blocks, score };
  }
  return best;
}

/** The declaration that obeys the most requirements, agreeing with `prefer` where it may. */
export function mostRequirements(
  problem: BlockRequirementProblem,
  prefer: ReadonlyMap<ObjectId, ObjectId | null> = new Map(),
): BlockRequirementSolution {
  const nothing: BlockRequirementSolution = { obeyed: 0, blocks: new Map() };
  /** The one blocker of a declaration that isn't legal for that reason (CR 506.5). */
  const stranded = ({ blocks }: BlockRequirementSolution): ObjectId | undefined => {
    const [lone] = blocks.size === 1 ? [...blocks.keys()] : [];
    return lone !== undefined && problem.cantBlockAlone.has(lone) ? lone : undefined;
  };
  const best = search(problem, prefer, []) ?? nothing;
  const lone = stranded(best);
  if (lone === undefined) return best;
  const partner = [...problem.partners].find(([blocker]) => blocker !== lone);
  if (partner !== undefined)
    return { obeyed: best.obeyed, blocks: new Map([...best.blocks, partner]) };
  // No free creature keeps it company: every other declaration has a blocker that may block alone,
  // or two blockers.
  const ids = problem.blockers.map(({ id }) => id);
  const groups = [
    ...ids.filter((id) => !problem.cantBlockAlone.has(id)).map((id) => [id]),
    ...ids.flatMap((a, at) => ids.slice(at + 1).map((b) => [a, b])),
  ];
  return groups.reduce<BlockRequirementSolution & { score: number }>(
    (most, insist) => {
      const found = search(problem, prefer, insist);
      return found !== null && found.score > most.score ? found : most;
    },
    { ...nothing, score: 0 },
  );
}
