import type { ObjectId, PlayerId } from '@mtg/shared';
import type { TargetSpec } from '../cards/ability';
import type { GameContext } from '../state/types';
import type { TargetContext } from './context';
import {
  haveDifferentControllers,
  haveEqualToughness,
  shareAPermanentType,
  shareACreatureType,
  targetIsLegal,
  targetManaValue,
} from './legality';

/** Ephemeral resolution context, never serialized into a player view. */
export interface ResolutionTargets {
  anyChosen: boolean;
  anyLegal: boolean;
  slotLegality: ReadonlyMap<number, ReadonlyMap<ObjectId, boolean>>;
  legality: ReadonlyMap<TargetSpec, ReadonlyMap<ObjectId, boolean>>;
  /**
   * Who controlled each target as the resolution began. A branch of the same resolution ("If you
   * control an artifact, ~ deals 3 damage to that creature's controller") still knows it after an
   * earlier sentence destroyed the target (CR 608.2h).
   */
  controllers?: Map<number, PlayerId>;
}

/** CR 608.2b: capture all selected targets before any instruction changes game state. */
export function captureResolutionTargets(
  ctx: GameContext,
  specs: readonly TargetSpec[],
  ordinary: readonly ObjectId[],
  counted: Readonly<Record<number, readonly ObjectId[]>>,
  context: TargetContext,
): ResolutionTargets {
  const legality = new Map<TargetSpec, Map<ObjectId, boolean>>();
  const anyChosen =
    ordinary.some((id) => id !== undefined) || Object.values(counted).some((ids) => ids.length > 0);
  const slotLegality = new Map<number, Map<ObjectId, boolean>>();
  for (const [slot, spec] of specs.entries()) {
    const chosen =
      spec.count === undefined
        ? ordinary[slot] === undefined
          ? []
          : [ordinary[slot]!]
        : (counted[slot] ?? []);
    const results = new Map<ObjectId, boolean>();
    for (const id of chosen) {
      const legal = targetIsLegal(ctx, spec, id, {
        ...context,
        chosenTargets: ordinary,
        phase: 'resolution',
      });
      results.set(id, legal);
    }
    const budget = spec.totalManaValueAtMost;
    if (budget !== undefined) {
      const total = chosen.reduce(
        (sum, id) => sum + (results.get(id) === true ? targetManaValue(ctx, id) : 0),
        0,
      );
      if (total > budget) for (const id of chosen) results.set(id, false);
    }
    // "Two target creatures you control that share a creature type" (Secret Tunnel): the ones still
    // legal must still share one, or none of them is what the ability asked for.
    if (spec.shareCreatureType === true) {
      const legal = chosen.filter((id) => results.get(id) === true);
      if (legal.length > 1 && !shareACreatureType(ctx, legal))
        for (const id of chosen) results.set(id, false);
    }
    // Exchanging control of two that no longer share a type (Role Reversal) does nothing.
    if (spec.sharePermanentType === true) {
      const legal = chosen.filter((id) => results.get(id) === true);
      if (!shareAPermanentType(ctx, legal)) for (const id of chosen) results.set(id, false);
    }
    // "Any number of target creatures with equal toughness" (V.A.T.S.): likewise.
    if (spec.equalToughness === true) {
      const legal = chosen.filter((id) => results.get(id) === true);
      if (!haveEqualToughness(ctx, legal)) for (const id of chosen) results.set(id, false);
    }
    // "Controlled by different players" (Run Away Together): one that changed hands since leaves
    // the pair no longer what the spell asked for (CR 608.2b), though it be illegal itself. "That
    // player controls" (Mass Mutiny) asks each creature about its own player instead.
    if (spec.differentControllers === true && spec.controller === undefined) {
      const here = chosen.filter((id) => ctx.state.battlefield.some((perm) => perm.id === id));
      if (here.length > 1 && !haveDifferentControllers(ctx, here))
        for (const id of chosen) results.set(id, false);
    }
    slotLegality.set(slot, results);
    // Compatibility for ordinary references; counted groups use their occurrence identity.
    const merged = legality.get(spec) ?? new Map<ObjectId, boolean>();
    for (const [id, legal] of results) merged.set(id, legal);
    legality.set(spec, merged);
  }
  const anyLegal = [...slotLegality.values()].some((results) =>
    [...results.values()].some(Boolean),
  );
  return { anyChosen, anyLegal, legality, slotLegality };
}
