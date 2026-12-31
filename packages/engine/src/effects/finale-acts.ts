/**
 * What the last one-off cards do that nothing else does: suspecting (Agrus Kos), the counters an
 * event put, put again (Captain Marvel), a counter on the Ring-bearer (Galadriel).
 */
import type { Effect } from '../cards/ability';
import type { Selector } from '../cards/selector';
import type { TriggerScope } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import { applyCopyOfCard, moveObject, moveObjects } from '../state/objects';
import { isRingBearer } from '../state/ring';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { lasting } from './creature-acts';
import type { EffectSource } from './resolve';
import { cardMatches } from './trigger-gambits';

/** Effects this module carries out. */
export type FinaleAct = Extract<
  Effect,
  {
    op:
      | 'becomeCopyOfEventCard'
      | 'preventCombatDamageToYouThisCombat'
      | 'exileChosenCards'
      | 'planarEvent'
      | 'putCounterOnRingBearer'
      | 'putSameCountersOnSource'
      | 'suspectOrExile';
  }
>;

export interface FinaleActTools {
  permanents: (slot: number) => EnginePermanent[];
  source: () => EnginePermanent | undefined;
  /** The graveyard cards a slot names that are still legal targets. */
  cards: (slot: number) => EngineCardObject[];
  cardsThatLeft: TriggerScope['cardsThatLeft'];
  countersPut: Readonly<Record<string, number>> | undefined;
  addCounters: (perm: EnginePermanent, counter: string, count: number) => GameGen<number>;
}

/** Suspected (CR 701.60): it has menace and can't block for as long as it stays suspected. */
function suspect(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  perm: EnginePermanent,
): void {
  perm.suspected = true;
  lasting(ctx, source, perm, `${perm.name} is suspected`, {
    kind: 'grantKeyword',
    keyword: 'menace',
  });
  (ctx.state.blockRestrictions ??= []).push({
    id: `br-${ctx.state.nextObjectNum++}`,
    controllerId: player.id,
    objectIds: [perm.id],
    expires: { kind: 'whileInPlay', objectId: perm.id },
  });
  emit(ctx, 'suspected', { source: source.name, target: perm.name });
}

/** Spirit of Resilience: the cards are copied as they were in the graveyard, wherever they went. */
function* becomeCopyOfEventCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
  tools: FinaleActTools,
): GameGen<void> {
  const perm = tools.source();
  if (perm === undefined) return;
  const cards = (tools.cardsThatLeft ?? []).filter((card) =>
    cardMatches(ctx, source, card as EngineCardObject, filter),
  );
  if (cards.length === 0) return;
  const choice = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: you may have it become a copy of one of the cards that left your graveyard, until end of turn`,
    options: [
      ...cards.map((card) =>
        plainOption({
          type: 'becomeCopy',
          description: `Become a copy of ${card.name}`,
          verb: `Copy ${card.name}`,
        }),
      ),
      plainOption({
        type: 'decline',
        description: 'Copy none of them',
        verb: 'Decline',
        role: 'decline',
      }),
    ],
  };
  const chosen = cards[choice.index];
  if (chosen === undefined) return;
  applyCopyOfCard(ctx, perm, chosen as EngineCardObject, { untilEot: true });
  emit(ctx, 'becomeCopy', { source: source.name, target: chosen.name, untilEot: true });
}

export function* resolveFinaleAct(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: FinaleAct,
  tools: FinaleActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'becomeCopyOfEventCard':
      yield* becomeCopyOfEventCard(ctx, source, player, effect.filter, tools);
      return;
    case 'preventCombatDamageToYouThisCombat':
      if (ctx.state.currentCombatId !== undefined)
        (ctx.state.combatDamagePrevention.duringCombat ??= {})[player.id] =
          ctx.state.currentCombatId;
      emit(ctx, 'combatDamageShield', { source: source.name, player: player.id });
      return;
    case 'exileChosenCards':
      yield* moveObjects(ctx, tools.cards(effect.targetSlot), { zone: 'exile' });
      return;
    case 'planarEvent':
      // Only a Planechase game has a planar deck (CR 901): nobody can planeswalk away from a plane
      // (CR 701.31a), and no plane has a chaos ability to trigger.
      emit(ctx, 'planarEvent', { source: source.name, event: effect.event });
      return;
    case 'putCounterOnRingBearer': {
      const bearer = ctx.state.battlefield.find(
        (perm) => perm.controllerId === player.id && isRingBearer(perm),
      );
      if (bearer !== undefined) yield* tools.addCounters(bearer, '+1/+1', 1);
      return;
    }
    case 'putSameCountersOnSource': {
      const perm = tools.source();
      if (perm === undefined) return;
      for (const [counter, count] of Object.entries(tools.countersPut ?? {}))
        yield* tools.addCounters(perm, counter, count);
      return;
    }
    case 'suspectOrExile':
      for (const perm of tools.permanents(effect.targetSlot))
        if (perm.suspected === true) yield* moveObject(ctx, perm, { zone: 'exile' });
        else suspect(ctx, source, player, perm);
  }
}
