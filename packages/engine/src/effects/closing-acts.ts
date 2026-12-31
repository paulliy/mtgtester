/**
 * Instructions that reach across zones: a spell traded for a creature (Sudden Substitution), a card
 * put into its owner's library from the stack, the battlefield or a graveyard (Endless Detour), and
 * cards exiled so another ability can use them (Espers to Magicite).
 */
import type { ObjectId, PlayerId } from '@mtg/shared';
import type { Effect, EffectRef } from '../cards/ability';
import type { Value } from '../cards/value';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption, presentedSource } from '../present';
import { changeController, moveObject, moveObjects } from '../state/objects';
import { findPermanent, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { dealDamageToObject, findCardInAnyGraveyard, type EffectSource } from './resolve';

type ClosingAct = Extract<
  Effect,
  {
    op:
      | 'exiledCardToGraveyard'
      | 'dealDamageToDamaged'
      | 'exchangeSpellAndPermanent'
      | 'exileOpponentsGraveyardsThen'
      | 'rollPlanarDie';
  }
>;

interface Tools {
  target: (ref: EffectRef) => ObjectId | null;
  amount: (value: Value) => number;
  chooseNewTargets: (spell: EngineStackObject) => GameGen<unknown>;
  /** What the damage that fired this trigger was dealt to. */
  damaged: ObjectId | PlayerId | undefined;
}

export function* resolveClosingAct(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: ClosingAct,
  tools: Tools,
): GameGen<void> {
  const { target, chooseNewTargets } = tools;
  switch (effect.op) {
    case 'exiledCardToGraveyard': {
      const id = target(effect.target);
      const card = ctx.state.exile.find((entry) => entry.id === id);
      if (card !== undefined) yield* moveObject(ctx, card, { zone: 'graveyard' });
      return;
    }
    case 'dealDamageToDamaged':
      if (tools.damaged !== undefined)
        yield* dealDamageToObject(ctx, source, tools.damaged, tools.amount(effect.amount));
      return;
    case 'exchangeSpellAndPermanent': {
      const spellId = target(effect.target);
      const permanentId = target(effect.secondTarget);
      const spell = ctx.state.stack.find((entry) => entry.id === spellId);
      const permanent = permanentId === null ? undefined : findPermanent(ctx, permanentId);
      if (spell === undefined) return;
      if (permanent !== undefined && permanent.controllerId !== spell.controllerId) {
        const [spellTo, permanentTo] = [permanent.controllerId, spell.controllerId];
        spell.controllerId = spellTo;
        changeController(ctx, permanent, permanentTo);
        for (const [what, newController] of [
          [spell.description, spellTo],
          [permanent.name, permanentTo],
        ] as const)
          emit(ctx, 'gainControl', { source: source.name, target: what, newController });
      }
      yield* chooseNewTargets(spell);
      return;
    }
    case 'exileOpponentsGraveyardsThen': {
      const cards = playersInApnapOrder(ctx).flatMap((player) =>
        player.id === controller.id || player.hasLost ? [] : [...player.graveyard],
      );
      const moved = yield* moveObjects(ctx, cards, { zone: 'exile' });
      const exiledIds = moved.flatMap((card) => (card?.zone === 'exile' ? [card.id] : []));
      // CR 603.12: no opponent had a graveyard to exile, so nothing was done.
      if (exiledIds.length === 0) return;
      ctx.state.pendingTriggers.push({
        controllerId: source.controllerId,
        sourceCardId: source.cardId,
        ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
        sourceOracleId: source.oracleId,
        sourceName: source.name,
        ability: {
          ...effect.then,
          targets: effect.then.targets.map((spec) =>
            spec.kind === 'cardInExile' ? { ...spec, exiledIds } : spec,
          ),
        },
      });
      return;
    }
    case 'rollPlanarDie':
      emit(ctx, 'planarDieUnused', { player: controller.id, source: source.name }, controller.id);
      return;
  }
}

/** The owner of a spell or a card in a graveyard puts it on the top or bottom of their library. */
export function* spellOrCardToLibraryEnd(
  ctx: GameContext,
  source: EffectSource,
  id: ObjectId,
): GameGen<void> {
  const spell = ctx.state.stack.find((entry) => entry.id === id && entry.kind === 'spell');
  const card: EngineCardObject | null | undefined =
    spell === undefined ? findCardInAnyGraveyard(ctx, id) : spell.card;
  if (spell === undefined && (card === null || card === undefined)) return;
  if (card === null || card === undefined) {
    // A copy of a spell has no card: it leaves the stack and ceases to exist (CR 704.5e).
    ctx.state.stack.splice(ctx.state.stack.indexOf(spell!), 1);
    return;
  }
  const outcome = yield {
    decisionType: 'general',
    player: card.ownerId,
    prompt: `${source.name}: put ${card.name} on the top or bottom of your library`,
    presentationSource: presentedSource(ctx, source),
    options: [
      plainOption({ type: 'chooseTop', description: `Put ${card.name} on top`, verb: 'Top' }),
      plainOption({
        type: 'chooseBottom',
        description: `Put ${card.name} on bottom`,
        verb: 'Bottom',
      }),
    ],
  };
  // It isn't countered, so "can't be countered" doesn't matter.
  if (spell !== undefined) ctx.state.stack.splice(ctx.state.stack.indexOf(spell), 1);
  yield* moveObject(ctx, card, {
    zone: 'library',
    libraryPosition: outcome.index === 0 ? 'top' : 'bottom',
  });
}
