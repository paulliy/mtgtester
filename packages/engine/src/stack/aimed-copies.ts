import type { ObjectId, PlayerId } from '@mtg/shared';

import type { Ability } from '../cards/ability';
import type { GameGen } from '../decisions';
import type { EnginePermanent, GameContext } from '../state/types';
import { targetingSourceFields, type TargetingSource } from '../targets/context';
import { targetDomainCandidates, targetIsLegal, withinGroupLimits } from '../targets/legality';

/** The targets of one spell copy whose every target is the same permanent. */
export interface AimedTargets {
  targets: ObjectId[];
  countTargets: Record<number, ObjectId[]>;
  divisionAmounts: Record<ObjectId, number>;
}

/**
 * A copy that targets `id` with every instance of the word "target" its spell used, or null if
 * `id` isn't legal for each of them: then no copy is created for it (CR 707.10d-e).
 */
export function aimAt(
  ctx: GameContext,
  id: ObjectId,
  request: {
    controllerId: PlayerId;
    ability: Ability;
    source: TargetingSource;
    originalTargets: readonly ObjectId[];
    originalCounted: Readonly<Record<number, readonly ObjectId[]>>;
    originalDivision: Readonly<Record<ObjectId, number>>;
  },
): AimedTargets | null {
  const { controllerId, ability, source, originalTargets, originalCounted } = request;
  // A slot nothing was chosen for ("up to one") stays empty.
  const targets = originalTargets.map((old) => (old === undefined ? old : id));
  const countTargets = Object.fromEntries(
    Object.entries(originalCounted).map(([slot, ids]) => [slot, ids.map(() => id)]),
  );
  const context = {
    controllerId,
    // The copy is a new object, so it can't be its own target.
    sourceCardId: '',
    ...targetingSourceFields(source),
    chosenTargets: targets,
  };
  const legal = ability.targets.every((spec, slot) => {
    const used =
      spec.count === undefined
        ? targets[slot] !== undefined
        : (countTargets[slot] ?? []).length > 0;
    return (
      !used ||
      (targetDomainCandidates(ctx, spec.kind).includes(id) &&
        targetIsLegal(ctx, spec, id, context) &&
        withinGroupLimits(ctx, spec, [], [id]).includes(id))
    );
  });
  if (!legal) return null;
  const amounts = Object.values(request.originalDivision);
  return {
    targets,
    countTargets,
    divisionAmounts:
      amounts.length === 0 ? {} : { [id]: amounts.reduce((sum, amount) => sum + amount, 0) },
  };
}

/**
 * The copies go on the stack in the order their controller chooses (CR 707.10d). The first answer
 * keeps the battlefield's order for all that remain, so nobody has to order copies that act alike.
 */
export function* orderCopies<T extends { perm: Pick<EnginePermanent, 'name'> }>(
  controllerId: PlayerId,
  name: string,
  copies: readonly T[],
): GameGen<T[]> {
  const left = [...copies];
  const ordered: T[] = [];
  while (left.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: controllerId,
      prompt: `${name}: choose which copy goes on the stack next (the last one resolves first).`,
      options: [
        { type: 'chooseOption', description: 'Keep this order' },
        ...left.map(({ perm }) => ({
          type: 'chooseOption',
          description: `Next: the copy for ${perm.name}`,
        })),
      ],
    };
    if (outcome.index === 0) break;
    const [next] = left.splice(outcome.index - 1, 1);
    if (next === undefined) throw new Error('invalid copy order choice');
    ordered.push(next);
  }
  return [...ordered, ...left];
}
