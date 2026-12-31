/**
 * What the last one-off sorceries and creature triggers do that nothing else does: an attacker that
 * must be blocked (Irresistible Prey), one spell of each type from among exiled cards (Aminatou's
 * Augury), two graveyard cards cast and copied (Finale of Promise), day and night.
 */
import type { ObjectId } from '@mtg/shared';

import type { Effect, EffectRef } from '../cards/ability';
import { ofType } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { moveObject, moveObjects } from '../state/objects';
import { findPermanent, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import type { EffectSource } from './resolve';
import { cardMatches, inExile } from './trigger-gambits';

/** Effects this module carries out. */
export type EpilogueAct = Extract<
  Effect,
  {
    op:
      | 'becomeNight'
      | 'castChosenCardsThenCopy'
      | 'exileTopsForArtifact'
      | 'exileTopsOnePerType'
      | 'mustBeBlockedThisTurn'
      | 'mustBlockTriggerObjectThisCombat'
      | 'opponentsExileToPlay'
      | 'pacifyWhileSourceRemains';
  }
>;

export interface EpilogueActTools {
  ref: (ref: EffectRef) => ObjectId | null;
  x: number;
  permanents: (slot: number) => EnginePermanent[];
  /** The graveyard cards a slot names that are still legal targets. */
  cards: (slot: number) => EngineCardObject[];
  copySpell: (spell: EngineStackObject) => GameGen<EngineStackObject | undefined>;
}

/** "Exile the top N cards of your library": the cards that are in exile now. */
function* exileTops(
  ctx: GameContext,
  player: EnginePlayerState,
  count: number,
): GameGen<EngineCardObject[]> {
  return inExile(ctx, yield* moveObjects(ctx, player.library.slice(0, count), { zone: 'exile' }));
}

/** One group of exiled cards whose casts count together (`exiledTypeAllows`). */
function shareCasts(
  ctx: GameContext,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
  free: boolean,
): void {
  const group = `casts-${ctx.state.nextObjectNum++}`;
  for (const card of cards) {
    grantExiledPlay(ctx, player.id, card, {
      until: 'endOfTurn',
      castOnly: true,
      ...(free ? { free: true } : {}),
    });
    card.playableOneOfType = group;
  }
}

/** Finale of Promise: both casts first, then the copies of each (CR 608.2c, 608.2g). */
function* castChosenCardsThenCopy(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'castChosenCardsThenCopy' }>,
  tools: EpilogueActTools,
): GameGen<void> {
  const waiting = effect.targetSlots.flatMap((slot) => tools.cards(slot));
  const cast: ObjectId[] = [];
  for (;;) {
    const ready = waiting.filter(
      (card) => card.zone === 'graveyard' && freeCardIsCastable(ctx, card, player.id),
    );
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: you may cast a chosen card without paying its mana cost`,
      cards: ready,
      type: 'castFree',
      verb: 'Cast for free',
      describe: (card) => `Cast ${card.name} without paying its mana cost`,
      decline: { type: 'stopCasting', description: 'Cast no more of them', verb: 'Done' },
    });
    if (chosen === null) break;
    waiting.splice(waiting.indexOf(chosen), 1);
    const before = new Set(ctx.state.stack.map((entry) => entry.id));
    yield* resolveFreeCard(ctx, chosen, player.id, Infinity, 0, undefined, true);
    const spell = ctx.state.stack.find(
      (entry) => !before.has(entry.id) && entry.sourceCardId === chosen.cardId,
    );
    if (spell !== undefined) cast.push(spell.id);
  }
  if (tools.x < effect.copiesAtX) return;
  for (const id of cast)
    for (let n = 0; n < effect.copies; n++) {
      const spell = ctx.state.stack.find((entry) => entry.id === id);
      if (spell !== undefined) yield* tools.copySpell(spell);
    }
}

export function* resolveEpilogueAct(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: EpilogueAct,
  tools: EpilogueActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'becomeNight':
      if (ctx.state.dayNight?.now === 'night') return;
      ctx.state.dayNight = { now: 'night', turnPlayerId: ctx.state.currentTurnPlayer };
      emit(ctx, 'dayNight', { now: 'night' });
      return;
    case 'castChosenCardsThenCopy':
      yield* castChosenCardsThenCopy(ctx, source, player, effect, tools);
      return;
    case 'exileTopsForArtifact': {
      const exiled = yield* exileTops(ctx, player, effect.count);
      shareCasts(ctx, player, exiled, false);
      for (const card of exiled) {
        card.playableOnceAs = 'Artifact';
        card.castWithAffinity = 'Artifact';
      }
      return;
    }
    case 'exileTopsOnePerType': {
      const exiled = yield* exileTops(ctx, player, effect.count);
      const land = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may put a land card from among them onto the battlefield`,
        cards: exiled.filter((card) => cardMatches(ctx, source, card, ofType('Land'))),
        type: 'putOntoBattlefield',
        verb: 'Put onto the battlefield',
        decline: {
          type: 'decline',
          description: 'Put no land onto the battlefield',
          verb: 'Decline',
        },
      });
      if (land !== null)
        yield* moveObject(ctx, land, { zone: 'battlefield', controllerId: player.id });
      shareCasts(
        ctx,
        player,
        exiled.filter((card) => ctx.state.exile.includes(card)),
        true,
      );
      return;
    }
    case 'mustBeBlockedThisTurn': {
      const perm = findPermanent(ctx, tools.ref(effect.target) ?? '');
      if (perm === undefined) return;
      const { turnNumber: turn } = ctx.state;
      const earlier = perm.mustBeBlocked?.turn === turn ? perm.mustBeBlocked.times : 0;
      perm.mustBeBlocked = { turn, times: earlier + 1 };
      emit(ctx, 'mustBeBlocked', { source: source.name, target: perm.name });
      return;
    }
    case 'mustBlockTriggerObjectThisCombat': {
      const blocker = findPermanent(ctx, tools.ref(effect.target) ?? '');
      const attacker = findPermanent(ctx, tools.ref('triggerObject') ?? '');
      const combatId = ctx.state.currentCombatId;
      if (blocker === undefined || attacker === undefined || combatId === undefined) return;
      (blocker.mustBlockAttackers ??= []).push({ attackerId: attacker.id, combatId });
      emit(ctx, 'mustBlock', { target: blocker.name, attacker: attacker.name });
      return;
    }
    case 'opponentsExileToPlay': {
      // CR 101.4: each chooses in turn order, then the cards are exiled together.
      const chosen: { card: EngineCardObject; by: EnginePlayerState }[] = [];
      for (const by of playersInApnapOrder(ctx)) {
        if (by.id === player.id || by.hasLost) continue;
        const card = yield* chooseCard(ctx, {
          player: by.id,
          prompt: `${source.name}: exile a card from your hand. You may play it for as long as it remains exiled`,
          cards: by.hand,
          type: 'exileCard',
          verb: 'Exile',
        });
        if (card !== null) chosen.push({ card, by });
      }
      const moved = yield* moveObjects(
        ctx,
        chosen.map(({ card }) => card),
        { zone: 'exile' },
      );
      for (const [index, { by }] of chosen.entries())
        for (const card of inExile(ctx, [moved[index] ?? null])) {
          grantExiledPlay(ctx, by.id, card, { until: 'whileExiled' });
          card.castTax = { controllerId: player.id, amount: effect.spellsCostMore };
          card.playedTapped = true;
        }
      return;
    }
    case 'pacifyWhileSourceRemains': {
      const objectId = source.id;
      // CR 611.2b: a duration that is over before it begins does nothing.
      if (objectId === undefined || findPermanent(ctx, objectId) === undefined) return;
      const objectIds = tools.permanents(effect.targetSlot).map((perm) => perm.id);
      if (objectIds.length === 0) return;
      const expires = { kind: 'whileInPlay' as const, objectId };
      (ctx.state.attackRequirements ??= []).push({
        id: `ar-${ctx.state.nextObjectNum++}`,
        controllerId: player.id,
        sourceCardId: source.cardId,
        affects: { kind: 'objects', objectIds },
        requirements: [],
        // Attacking is limited to an empty set of creatures: these can't attack at all.
        restrictions: [{ kind: 'cantAttackExcept', objectIds: [] }],
        expires,
      });
      (ctx.state.blockRestrictions ??= []).push({
        id: `br-${ctx.state.nextObjectNum++}`,
        controllerId: player.id,
        objectIds,
        expires,
      });
      return;
    }
  }
}
