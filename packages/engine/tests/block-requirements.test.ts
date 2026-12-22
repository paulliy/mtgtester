/**
 * Blocking requirements over a whole declaration (CR 509.1c): the solver's answer against an
 * exhaustive search of every legal declaration, on small random boards.
 */
import { describe, expect, it } from 'vitest';
import { mostRequirements, type BlockRequirementProblem } from '../src/combat/block-requirements';

/** A small deterministic generator, so a failing board can be run again. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

function board(seed: number): BlockRequirementProblem {
  const next = randomFrom(seed);
  const attackers = Array.from({ length: 1 + next(4) }, (_, i) => `a${i}`);
  const groups = new Map(
    attackers.map((id) => {
      const min = [1, 1, 2, 3][next(4)]!;
      return [id, { min, max: next(3) === 0 ? min + next(2) : null }];
    }),
  );
  const lures = new Map(attackers.map((id) => [id, next(4)]));
  const blockers = Array.from({ length: 1 + next(5) }, (_, i) => ({
    id: `b${i}`,
    weights: new Map(
      attackers.flatMap((id) => {
        const weight = lures.get(id)!;
        return weight > 0 && next(3) > 0 ? [[id, weight] as const] : [];
      }),
    ),
  }));
  const cantBlockAlone = new Set(blockers.filter(() => next(4) === 0).map(({ id }) => id));
  return { blockers, groups, cantBlockAlone, partners: new Map() };
}

function isLegal(problem: BlockRequirementProblem, blocks: ReadonlyMap<string, string>): boolean {
  const lone = blocks.size === 1 ? [...blocks.keys()][0]! : undefined;
  if (lone !== undefined && problem.cantBlockAlone.has(lone)) return false;
  return [...problem.groups].every(([attacker, { min, max }]) => {
    const size = [...blocks.values()].filter((id) => id === attacker).length;
    return size === 0 || (size >= min && (max === null || size <= max));
  });
}

const obeyedBy = (problem: BlockRequirementProblem, blocks: ReadonlyMap<string, string>): number =>
  problem.blockers.reduce(
    (sum, { id, weights }) => sum + (weights.get(blocks.get(id) ?? '') ?? 0),
    0,
  );

function exhaustive(problem: BlockRequirementProblem, at = 0, blocks = new Map()): number {
  const blocker = problem.blockers[at];
  if (blocker === undefined) return isLegal(problem, blocks) ? obeyedBy(problem, blocks) : -1;
  let most = exhaustive(problem, at + 1, blocks);
  for (const attacker of blocker.weights.keys())
    most = Math.max(most, exhaustive(problem, at + 1, new Map(blocks).set(blocker.id, attacker)));
  return most;
}

describe('block requirements', () => {
  it('finds a legal declaration that obeys as many as an exhaustive search does', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const problem = board(seed * 7919);
      const { obeyed, blocks } = mostRequirements(problem);
      expect(isLegal(problem, blocks), `seed ${seed}: legal`).toBe(true);
      expect(obeyedBy(problem, blocks), `seed ${seed}: count`).toBe(obeyed);
      expect(obeyed, `seed ${seed}: most`).toBe(exhaustive(problem));
    }
  });

  it('is exact past many groups that nothing can fill, and quick on a wide board', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `a${i}`);
    const menace = new Map(ids.map((id) => [id, { min: 2, max: null }]));
    const lone = ids.slice(1).map((id, i) => ({ id: `b${i}`, weights: new Map([[id, 3]]) }));
    const pair = ['c0', 'c1'].map((id) => ({ id, weights: new Map([['a0', 1]]) }));
    const problem = { groups: menace, cantBlockAlone: new Set<string>(), partners: new Map() };
    expect(mostRequirements({ ...problem, blockers: [...lone, ...pair] }).obeyed).toBe(2);
    const wide = Array.from({ length: 23 }, (_, i) => ({
      id: `b${i}`,
      weights: new Map(ids.map((id) => [id, 1])),
    }));
    expect(mostRequirements({ ...problem, blockers: wide }).obeyed).toBe(23);
  });

  it('keeps the proposed blocks among equally good declarations', () => {
    const lured = new Map([
      ['a0', 1],
      ['a1', 1],
    ]);
    const problem: BlockRequirementProblem = {
      blockers: ['b0', 'b1', 'b2'].map((id) => ({ id, weights: lured })),
      groups: new Map([
        ['a0', { min: 1, max: null }],
        ['a1', { min: 1, max: null }],
      ]),
      cantBlockAlone: new Set(),
      partners: new Map(),
    };
    const proposal = new Map([
      ['b0', 'a1'],
      ['b1', 'a0'],
      ['b2', 'a1'],
    ]);
    expect(mostRequirements(problem, proposal).blocks).toEqual(proposal);
  });
});
