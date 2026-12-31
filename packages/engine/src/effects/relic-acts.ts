/**
 * What the triggered abilities of artifacts and enchantments make players do: a creature's
 * controller deciding for it (Pandemonium), permanents traded because one entered (Confusion in the
 * Ranks), the creatures that crewed a Vehicle (Golden Argosy), and rules that hold for a turn (Web
 * of Inertia, Veilstone Amulet).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';
import type { Ability, Effect, EffectRef, TargetSpec } from '../cards/ability';
import { allOf, anyOf, not, ofType, type Selector } from '../cards/selector';
import type { TriggerScope, Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption, presentedSource } from '../present';
import { moveObject, movePermanentsTogether } from '../state/objects';
import { findPermanent } from '../state/queries';
import type {
  EngineCardObject,
  EngineObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { computeCharacteristics } from './continuous';
import { grantExiledPlay } from './borrowed-casts';
import { playerLifeLocked } from '../state/phasing';
import { drawCards, payLife, type EffectSource } from './resolve';

type RelicAct = Extract<
  Effect,
  {
    op:
      | 'eventPlayerMay'
      | 'exchangeSharingCardType'
      | 'exileCrewOfSource'
      | 'cantBeAttackedThisTurn'
      | 'mustBlockTriggerObject'
      | 'creaturesCantBeTargetedThisTurn'
      | 'holdBackWhileYouControlSource'
      | 'chosenPlayersDraw'
      | 'playerExilesTopToPlay'
      | 'sacrificeIfYours';
  }
>;

export interface RelicTools {
  run: (effects: Effect[]) => GameGen<unknown>;
  ref: (ref: EffectRef) => ObjectId | null;
  amount: (value: Value) => number;
  /** The legal players chosen for a counted slot. */
  players: (slot: number) => EnginePlayerState[];
  exchange: (first: EnginePermanent, second: EnginePermanent) => void;
  /** Remember what an instruction exiled, for "return them". */
  exiled: (permanents: EnginePermanent[], cards: (EngineObject | null)[]) => void;
}

const PERMANENT_TYPES = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Land',
  'Planeswalker',
  'Kindred',
];

/** The object id this ability's source has, or had as it left. */
const sourceIdOf = (source: EffectSource): ObjectId | undefined =>
  source.id ?? (source.lastKnownFacts?.objectId as ObjectId | undefined);

export function* resolveRelicAct(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: RelicAct,
  tools: RelicTools,
): GameGen<void> {
  switch (effect.op) {
    case 'eventPlayerMay': {
      const id = tools.ref(effect.player ?? 'eventPlayer') as unknown as PlayerId | null;
      const player = ctx.state.players.find((one) => one.id === id && !one.hasLost);
      if (player === undefined) {
        if (effect.otherwise !== undefined) yield* tools.run(effect.otherwise);
        return;
      }
      // An instruction that can't be followed isn't offered: it wasn't done (CR 608.2d).
      const lifeCost = effect.paysLife ?? 0;
      const possible =
        (effect.needsGraveyardCard !== true || player.graveyard.length > 0) &&
        (lifeCost === 0 || (player.life >= lifeCost && !playerLifeLocked(ctx, player.id)));
      const accepted =
        possible &&
        (yield {
          decisionType: 'general' as const,
          player: player.id,
          prompt: `${source.name}: ${effect.description}?`,
          presentationSource: presentedSource(ctx, source),
          options: [
            plainOption({
              type: 'accept',
              description: effect.description.replace(/^./, (first) => first.toUpperCase()),
              verb: effect.description.replace(/^./, (first) => first.toUpperCase()),
            }),
            plainOption({ type: 'decline', description: 'Decline', verb: 'Decline' }),
          ],
        }).index === 0;
      if (accepted && lifeCost > 0) payLife(ctx, player, lifeCost);
      if (accepted) yield* tools.run(effect.then);
      else if (effect.otherwise !== undefined) yield* tools.run(effect.otherwise);
      return;
    }
    case 'exchangeSharingCardType': {
      const first = idToPermanent(ctx, tools.ref('triggerObject'));
      const second = idToPermanent(ctx, tools.ref(effect.target));
      if (first === undefined || second === undefined) return;
      // "They have to share a permanent type both as the target is chosen and as this resolves."
      const types = computeCharacteristics(ctx, first).types;
      if (
        !computeCharacteristics(ctx, second).types.some(
          (type) => PERMANENT_TYPES.includes(type) && types.includes(type),
        )
      )
        return;
      tools.exchange(first, second);
      return;
    }
    case 'exileCrewOfSource': {
      const crew = crewOf(ctx, sourceIdOf(source)).flatMap((id) => findPermanent(ctx, id) ?? []);
      const gone = yield* movePermanentsTogether(ctx, crew, { zone: 'exile' });
      tools.exiled(crew, gone);
      return;
    }
    case 'cantBeAttackedThisTurn':
      (ctx.state.attackedOnlyBy ??= []).push({
        playerId: controller.id,
        sourceCardId: source.cardId,
        attackers: anyOf(),
        expires: { kind: 'thisTurn', turn: ctx.state.turnNumber },
      });
      emit(ctx, 'attackersLimited', { source: source.name, player: controller.id }, controller.id);
      return;
    case 'mustBlockTriggerObject': {
      const blocker = idToPermanent(ctx, tools.ref(effect.target));
      const attacker = tools.ref('triggerObject');
      if (blocker === undefined || attacker === null) return;
      (blocker.mustBlockAttackersThisTurn ??= []).push(attacker);
      emit(ctx, 'mustBlockThisTurn', { source: source.name, target: blocker.name });
      return;
    }
    case 'creaturesCantBeTargetedThisTurn':
      (ctx.state.creaturesUntargetableTurn ??= {})[controller.id] = ctx.state.turnNumber;
      emit(ctx, 'creaturesUntargetable', { source: source.name, player: controller.id });
      return;
    case 'holdBackWhileYouControlSource': {
      const held = idToPermanent(ctx, tools.ref(effect.target));
      const holder = ctx.state.battlefield.find(
        (perm) => perm.id === source.id && perm.controllerId === controller.id,
      );
      if (held === undefined || holder === undefined) return;
      (ctx.state.heldBack ??= []).push({
        objectId: held.id,
        sourceObjectId: holder.id,
        playerId: controller.id,
      });
      emit(ctx, 'cantAttackOrBlockThisTurn', { source: source.name, target: held.name });
      return;
    }
    case 'chosenPlayersDraw': {
      const count = tools.amount(effect.count);
      for (const player of tools.players(effect.targetSlot)) yield* drawCards(ctx, player, count);
      return;
    }
    case 'playerExilesTopToPlay': {
      const id = tools.ref(effect.player) as unknown as PlayerId | null;
      const player = ctx.state.players.find((one) => one.id === id && !one.hasLost);
      if (player === undefined) return;
      for (let n = tools.amount(effect.count); n > 0; n--) {
        const top = player.library[0];
        if (top === undefined) return;
        const moved = yield* moveObject(ctx, top, { zone: 'exile' });
        if (moved?.zone === 'exile')
          grantExiledPlay(ctx, player.id, moved as EngineCardObject, {
            until: 'endOfYourNextTurn',
          });
      }
      return;
    }
    case 'sacrificeIfYours': {
      const perm = idToPermanent(ctx, tools.ref('triggerObject'));
      if (perm !== undefined && perm.controllerId === controller.id)
        yield* moveObject(ctx, perm, { zone: 'graveyard', reason: 'sacrifice' });
      return;
    }
  }
}

function idToPermanent(ctx: GameContext, id: ObjectId | null): EnginePermanent | undefined {
  return id === null ? undefined : findPermanent(ctx, id);
}

/** The creatures tapped this turn to crew this Vehicle, by object id (CR 702.122c). */
export function crewOf(ctx: GameContext, vehicleId: ObjectId | undefined): ObjectId[] {
  return vehicleId === undefined ? [] : [...(ctx.state.turnHistory?.crewedBy?.[vehicleId] ?? [])];
}

/** Remember that these creatures crewed the Vehicle this turn. */
export function noteCrew(ctx: GameContext, vehicleId: ObjectId, crew: readonly ObjectId[]): void {
  const crewedBy = ((ctx.state.turnHistory ??= {}).crewedBy ??= {});
  // One that crewed it, untapped and crewed it again is still one creature.
  crewedBy[vehicleId] = [...new Set([...(crewedBy[vehicleId] ?? []), ...crew])];
}

/** Whether "can't attack or block for as long as you control this Vehicle" holds a creature. */
export function isHeldBack(ctx: GameContext, creature: EnginePermanent): boolean {
  return (ctx.state.heldBack ?? []).some(
    (entry) => entry.objectId === creature.id && holds(ctx, entry),
  );
}

const holds = (
  ctx: GameContext,
  entry: { sourceObjectId: ObjectId; playerId: PlayerId },
): boolean =>
  ctx.state.battlefield.some(
    (perm) => perm.id === entry.sourceObjectId && perm.controllerId === entry.playerId,
  );

/** That duration is over once the Vehicle left or changed hands, and doesn't resume (CR 611.2b). */
export function endHeldBack(ctx: GameContext): void {
  if (ctx.state.heldBack === undefined) return;
  const left = ctx.state.heldBack.filter((entry) => holds(ctx, entry));
  if (left.length === 0) delete ctx.state.heldBack;
  else ctx.state.heldBack = left;
}

/**
 * `ability` with the targets its trigger names filled in as it goes on the stack: the creatures that
 * crewed the source, the creatures of this attack, or permanents sharing a card type with the one
 * that entered.
 */
export function bindTriggerTargets(
  ctx: GameContext,
  ability: Ability,
  scope: TriggerScope | undefined,
  sourceObjectId: ObjectId | undefined,
): Ability {
  const targets = ability.targets.map((spec) => {
    if (spec.crewedSource === true) {
      const { crewedSource: _, ...rest } = spec;
      return { ...rest, permanentIds: crewOf(ctx, sourceObjectId) };
    }
    if (spec.inAttackGroup === true) {
      const { inAttackGroup: _, ...rest } = spec;
      return { ...rest, permanentIds: [...(scope?.attackGroupIds ?? [])] as ObjectId[] };
    }
    if (spec.notTriggerObject === true) {
      const { notTriggerObject: _, ...rest } = spec;
      const ids = [scope?.eventObjectId, scope?.eventObjectDestinationId];
      return { ...rest, exceptIds: ids.flatMap((id) => (id == null ? [] : [id as ObjectId])) };
    }
    if (spec.sharesCardTypeWithTriggerObject === true) return sharingCardType(spec, scope);
    return spec;
  });
  return targets.every((spec, slot) => spec === ability.targets[slot])
    ? ability
    : { ...ability, targets };
}

function sharingCardType(
  { sharesCardTypeWithTriggerObject: _, ...spec }: TargetSpec,
  scope: TriggerScope | undefined,
): TargetSpec {
  const types = (scope?.triggerObjectFacts?.candidate.types ?? []).filter((type) =>
    PERMANENT_TYPES.includes(type),
  );
  const others: Selector = not({ kind: 'controller', who: 'eventPlayer' });
  return {
    ...spec,
    filter: allOf(others, anyOf(...types.map((type) => ofType(type)))),
  };
}
