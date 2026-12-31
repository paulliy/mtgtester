import type { ObjectId, PlayerId } from '@mtg/shared';
import { queueBecomesTargetedTriggers, queueWardTriggers } from '../actions/apply';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { findPermanent, spellDefinitionOf, stackSourceTraits } from '../state/queries';
import { targetingSourceFields } from '../targets/context';
import type { EngineStackObject, GameContext } from '../state/types';
import { targetDomainCandidates, targetIsLegal, withinGroupLimits } from '../targets/legality';
import { chooseNewTargets } from './replicate-targets';
import { spellTargetOccurrences } from './target-occurrences';

/** Whether `entry`'s targets are a spell's (a cast spell or a copy of one) or an ability's. */
function targetingKindOf(entry: EngineStackObject): 'spell' | 'ability' {
  return entry.kind === 'spell' ? 'spell' : 'ability';
}

/** The card types of a spell on the stack; none for an ability. */
function spellTypesOf(ctx: GameContext, entry: EngineStackObject): readonly string[] {
  return entry.kind === 'spell' ? spellDefinitionOf(ctx, entry).types : [];
}

/**
 * "You may choose new targets for" a spell or ability already on the stack (Deflecting Swat), or
 * for a copy just put there (Reverberate). This changes the targets of that same object; it never
 * creates another one (CR 115.7d). Every occurrence may keep its target, so choosing nothing new
 * is always possible. Newly chosen targets become targets of that object, which triggers ward and
 * "becomes the target" abilities like an announcement does.
 */
export function* chooseNewStackTargets(
  ctx: GameContext,
  entry: EngineStackObject,
  chooserId: PlayerId,
  sourceName: string,
  /** A new copy's targets all become its targets (CR 707.10c), changed or not. */
  newCopy = false,
): GameGen<void> {
  const ability = entry.ability;
  if (ability === null || spellTargetOccurrences(entry).length === 0) return;
  const before = allStackTargets(entry);
  const selected = yield* chooseNewTargets(ctx, chooserId, {
    name: sourceName,
    subject: entry.description,
    ability,
    source: {
      traits: stackSourceTraits(ctx, entry),
      kind: entry.kind === 'spell' ? 'spell' : 'ability',
    },
    sourceCardId: entry.sourceCardId,
    originalTargets: entry.targets,
    originalCounted: entry.countTargets ?? {},
    originalDivision: entry.divisionAmounts ?? {},
    excluded: new Set([entry.id]),
    objectControllerId: entry.controllerId,
    ...(entry.triggerScope?.eventPlayerId === undefined
      ? {}
      : { eventPlayerId: entry.triggerScope.eventPlayerId }),
    ...(entry.sourceFacts === undefined ? {} : { sourceFacts: entry.sourceFacts }),
  });
  entry.targets = selected.targets;
  if (entry.countTargets !== undefined) entry.countTargets = selected.countTargets;
  if (entry.divisionAmounts !== undefined) entry.divisionAmounts = selected.divisionAmounts;
  const after = allStackTargets(entry);
  const changed = after.filter((id, index) => id !== before[index]);
  const announced = newCopy ? after : changed;
  queueWardTriggers(ctx, entry.controllerId, entry.id, announced);
  queueBecomesTargetedTriggers(
    ctx,
    entry.controllerId,
    announced,
    targetingKindOf(entry),
    spellTypesOf(ctx, entry),
    entry.id,
  );
  if (changed.length === 0) return;
  emit(
    ctx,
    'stackTargetsChanged',
    { description: entry.description, from: before, to: after },
    chooserId,
  );
}

/** What `entry`'s targets are judged against, as an announcement of that object would. */
function targetContextOf(ctx: GameContext, entry: EngineStackObject) {
  return {
    controllerId: entry.controllerId,
    sourceCardId: entry.sourceCardId,
    ...targetingSourceFields({
      traits: stackSourceTraits(ctx, entry),
      kind: entry.kind === 'spell' ? 'spell' : 'ability',
    }),
    chosenTargets: entry.targets,
    ...(entry.triggerScope?.eventPlayerId === undefined
      ? {}
      : { eventPlayerId: entry.triggerScope.eventPlayerId }),
    ...(entry.sourceFacts === undefined ? {} : { sourceFacts: entry.sourceFacts }),
  };
}

/**
 * "Change the target of target spell or ability with a single target" (Bolt Bend, CR 115.7a):
 * the object must change to another legal target if one exists, and keeps its target otherwise.
 * Only an object with exactly one targeting occurrence qualifies (CR 115.9a); that is rechecked
 * here because its targets may have changed since this one was announced.
 */
export function* changeSingleStackTarget(
  ctx: GameContext,
  entry: EngineStackObject,
  chooserId: PlayerId,
): GameGen<void> {
  const positions = spellTargetOccurrences(entry);
  if (entry.ability === null || positions.length !== 1) return;
  const position = positions[0]!;
  const targetSpec = entry.ability.targets[position.slot]!;
  const targetContext = targetContextOf(ctx, entry);
  const choices = withinGroupLimits(
    ctx,
    targetSpec,
    [],
    targetDomainCandidates(ctx, targetSpec.kind),
  ).filter(
    (id) =>
      id !== entry.id && id !== position.id && targetIsLegal(ctx, targetSpec, id, targetContext),
  );
  // CR 115.7a: if it cannot change to another legal target, retain the old target.
  if (choices.length === 0) return;
  const choice = yield {
    decisionType: 'general',
    player: chooserId,
    prompt: `Change the target of ${entry.description}.`,
    options: choices.map((id) => ({
      type: 'changeTarget',
      description: `Target ${
        findPermanent(ctx, id)?.name ??
        ctx.state.stack.find((candidate) => candidate.id === id)?.description ??
        id
      }`,
    })),
  };
  const chosen = choices[choice.index];
  if (chosen === undefined) throw new Error('engine bug: invalid new stack target');
  replaceStackTarget(ctx, entry, position, chosen, chooserId);
}

type TargetPosition = ReturnType<typeof spellTargetOccurrences>[number];

/** `entry` now targets `chosen` at `position`, which announces it like a cast would. */
function replaceStackTarget(
  ctx: GameContext,
  entry: EngineStackObject,
  position: TargetPosition,
  chosen: ObjectId,
  chooserId: PlayerId,
): void {
  if (position.ordinal === undefined) entry.targets[position.slot] = chosen;
  else entry.countTargets![position.slot]![position.ordinal] = chosen;
  if (entry.divisionAmounts?.[position.id] !== undefined) {
    entry.divisionAmounts[chosen] = entry.divisionAmounts[position.id]!;
    delete entry.divisionAmounts[position.id];
  }
  queueWardTriggers(ctx, entry.controllerId, entry.id, [chosen]);
  queueBecomesTargetedTriggers(
    ctx,
    entry.controllerId,
    [chosen],
    targetingKindOf(entry),
    spellTypesOf(ctx, entry),
    entry.id,
  );
  emit(
    ctx,
    'spellTargetChanged',
    { spell: entry.description, from: position.id, to: chosen },
    chooserId,
  );
}

/**
 * "Reselect its target at random" (Grip of Chaos, Chef's Kiss): each target becomes one of its legal
 * choices at random, the present one among them when `allowed` lets it stay. Without a legal choice
 * a target is unchanged.
 */
export function reselectTargetsAtRandom(
  ctx: GameContext,
  entry: EngineStackObject,
  chooserId: PlayerId,
  allowed: (id: ObjectId) => boolean = () => true,
): void {
  const { ability } = entry;
  if (ability === null) return;
  for (const [index] of spellTargetOccurrences(entry).entries()) {
    const positions = spellTargetOccurrences(entry);
    const position = positions[index]!;
    const spec = ability.targets[position.slot]!;
    const context = targetContextOf(ctx, entry);
    // One instance of the word "target" can't choose the same object twice (CR 115.3).
    const beside = positions.flatMap((other) =>
      other.slot === position.slot && other !== position ? [other.id as ObjectId] : [],
    );
    const choices = withinGroupLimits(
      ctx,
      spec,
      beside,
      targetDomainCandidates(ctx, spec.kind),
    ).filter(
      (id) =>
        id !== entry.id &&
        !beside.includes(id) &&
        allowed(id) &&
        targetIsLegal(ctx, spec, id, context),
    );
    const chosen = choices[ctx.rng.nextInt(Math.max(1, choices.length))];
    if (chosen !== undefined && chosen !== position.id)
      replaceStackTarget(ctx, entry, position, chosen, chooserId);
  }
}

/**
 * "Change a target of target spell or ability to this creature" (Spellskite, CR 115.7b): exactly
 * one target becomes `newTarget`, chosen by `chooserId` when several could. A change that would
 * make `newTarget` or another of the object's targets illegal can't be made.
 */
export function* changeStackTargetTo(
  ctx: GameContext,
  entry: EngineStackObject,
  chooserId: PlayerId,
  newTarget: ObjectId,
): GameGen<void> {
  const { ability } = entry;
  if (ability === null) return;
  const context = targetContextOf(ctx, entry);
  const positions = spellTargetOccurrences(entry);
  const legalAt = (at: TargetPosition, id: ObjectId, targets: ObjectId[]): boolean =>
    targetIsLegal(ctx, ability.targets[at.slot]!, id, { ...context, chosenTargets: targets });
  const changeable = positions.filter((position) => {
    const spec = ability.targets[position.slot]!;
    if (position.id === newTarget) return false;
    const after = [...entry.targets];
    if (position.ordinal === undefined) after[position.slot] = newTarget;
    const others = positions.filter((other) => other !== position);
    // One instance of the word "target" can't choose the same object twice (CR 115.3).
    const sameSlot = others.filter((other) => other.slot === position.slot);
    if (sameSlot.some((other) => other.id === newTarget)) return false;
    return (
      targetDomainCandidates(ctx, spec.kind).includes(newTarget) &&
      legalAt(position, newTarget, after) &&
      withinGroupLimits(
        ctx,
        spec,
        sameSlot.map((other) => other.id as ObjectId),
        [newTarget],
      ).length > 0 &&
      others.every(
        (other) =>
          !legalAt(other, other.id as ObjectId, entry.targets) ||
          legalAt(other, other.id as ObjectId, after),
      )
    );
  });
  if (changeable.length === 0) return;
  let position = changeable[0]!;
  if (changeable.length > 1) {
    const choice = yield {
      decisionType: 'general',
      player: chooserId,
      prompt: `Choose which target of ${entry.description} to change to ${targetName(ctx, newTarget)}.`,
      options: changeable.map((at) => ({
        type: 'changeTarget',
        description: `Change ${targetName(ctx, at.id as ObjectId)}`,
      })),
    };
    const picked = changeable[choice.index];
    if (picked === undefined) throw new Error('engine bug: invalid target to change');
    position = picked;
  }
  replaceStackTarget(ctx, entry, position, newTarget, chooserId);
}

/** What a target is called in a prompt: a permanent, an object on the stack or a player. */
function targetName(ctx: GameContext, id: ObjectId): string {
  return (
    findPermanent(ctx, id)?.name ??
    ctx.state.stack.find((candidate) => candidate.id === id)?.description ??
    id
  );
}

export function allStackTargets(entry: EngineStackObject): ObjectId[] {
  return spellTargetOccurrences(entry).map((position) => position.id as ObjectId);
}
