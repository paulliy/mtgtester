/**
 * What the last single cards do that no other card does: turn a creature face down (Cyber
 * Conversion, Illithid Harvester), name a card and dig for it (Demonic Consultation), take one
 * point of damage for something else (Martyrdom), and look for a card smaller than a die roll
 * (Priority Boarding).
 */
import type { ObjectId } from '@mtg/shared';

import type { CharacteristicChange, Effect, EffectRef } from '../cards/ability';
import type { GameGen } from '../decisions';
import { optionAt } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import { FACE_DOWN_PERMANENT_NAME, moveObject, moveObjects } from '../state/objects';
import { cardZoneCandidate, findPermanent, getDefByOracleId } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { grantExiledPlay } from './borrowed-casts';
import { revealCard } from './library-reveal';
import type { EffectSource } from './resolve';

export type OneOffEffect = Extract<
  Effect,
  { op: 'nameCardDig' | 'nextDamageToSource' | 'revealTopToExile' | 'turnFaceDown' }
>;

export interface OneOffTools {
  ref: (ref: EffectRef) => string | null;
  chosen: (slot: number) => (string | undefined)[];
  /** The number the event was about: what a die showed. */
  eventAmount: () => number;
  self: () => EnginePermanent | undefined;
}

/**
 * Turn a permanent face down (CR 708.2): a 2/2 creature with no name, text or other types, plus
 * what the effect says it is. It is no new object, so it keeps its counters, damage and Auras. A
 * double-faced permanent can't be turned face down (CR 712.16), and one that already is stays put.
 */
function turnPermanentFaceDown(
  ctx: GameContext,
  source: EffectSource,
  perm: EnginePermanent,
  changes: CharacteristicChange[],
): void {
  const def = getDefByOracleId(ctx, perm.oracleId, perm.name);
  if (
    perm.faceDown === true ||
    def.backFace !== undefined ||
    def.alternativeCasts?.some((alt) => alt.kind === 'mdfc') === true
  )
    return;
  const was = perm.name;
  perm.faceDown = true;
  perm.name = FACE_DOWN_PERMANENT_NAME;
  delete perm.cantBlock;
  delete perm.cantBeBlocked;
  if (changes.length > 0)
    ctx.state.effects.push({
      id: `eff-${ctx.state.nextObjectNum++}`,
      sourceId: source.cardId,
      description: `${was} was turned face down`,
      targetCardIds: [perm.cardId],
      targetObjectIds: [perm.id],
      kind: 'changeCharacteristics',
      changes,
      duration: 'permanent',
      whileFaceDown: true,
      timestamp: ctx.state.nextTimestamp++,
    });
  // Everyone saw which card it is.
  for (const player of ctx.state.players)
    player.knownFaceDownIds = [...new Set([...(player.knownFaceDownIds ?? []), perm.id])];
  emit(ctx, 'turnedFaceDown', { source: source.name, target: was, targetCardId: perm.cardId });
}

/**
 * Choose a card name (CR 201.4). Only the names in the player's own deck can change what happens
 * here, so those are offered, with one choice that stands for every other name.
 */
function* nameCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<string | null> {
  const names = [
    ...new Set(
      player.decklistOracleIds.flatMap((id) => {
        const name = ctx.defs.get(id)?.name;
        return name === undefined ? [] : [name];
      }),
    ),
  ].sort();
  const choices: (string | null)[] = [...names, null];
  const outcome = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: choose a card name.`,
    options: choices.map((name) =>
      plainOption({
        type: 'nameCard',
        description: name === null ? "Name a card that isn't in your deck" : `Name ${name}`,
        verb: name === null ? 'Another card' : name,
      }),
    ),
  };
  const named = optionAt(choices, outcome, 'oneOffs.nameCard');
  emit(
    ctx,
    'cardNamed',
    { player: player.id, source: source.name, name: named ?? "a card that isn't in the deck" },
    player.id,
  );
  return named;
}

/** Demonic Consultation. The name is chosen before any card is seen, and may exile everything. */
function* nameCardDig(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const named = yield* nameCard(ctx, source, player);
  yield* moveObjects(ctx, player.library.slice(0, count), { zone: 'exile' });
  const at = player.library.findIndex(
    (card) => named !== null && cardZoneCandidate(ctx, card, player.id).name === named,
  );
  const revealed = player.library.slice(0, at < 0 ? player.library.length : at + 1);
  for (const card of revealed) revealCard(ctx, player.id, card);
  const found = at < 0 ? undefined : revealed.at(-1);
  if (found !== undefined) yield* moveObject(ctx, found, { zone: 'hand' });
  yield* moveObjects(
    ctx,
    revealed.filter((card) => card !== found),
    { zone: 'exile' },
  );
}

/** Priority Boarding: reveal the top card, and trigger again if it costs less than the roll. */
function* revealTopToExile(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<OneOffEffect, { op: 'revealTopToExile' }>,
  result: number,
): GameGen<void> {
  if (effect.cardId !== undefined) {
    const card = player.library.find(({ id }) => id === effect.cardId);
    if (card === undefined) return;
    const moved = yield* moveObject(ctx, card, { zone: 'exile' });
    if (moved?.zone === 'exile')
      grantExiledPlay(ctx, player.id, moved as EngineCardObject, { until: 'endOfTurn' });
    return;
  }
  const top = player.library[0];
  if (top === undefined) return;
  revealCard(ctx, player.id, top);
  if ((cardZoneCandidate(ctx, top, player.id).manaValue ?? 0) >= result) return;
  ctx.state.pendingTriggers.push({
    controllerId: player.id,
    sourceCardId: source.cardId,
    ...(source.id === undefined ? {} : { sourceObjectId: source.id }),
    sourceOracleId: source.oracleId,
    sourceName: source.name,
    ability: {
      kind: 'triggered',
      optional: true,
      targets: [],
      effects: [{ op: 'revealTopToExile', cardId: top.id }],
      description: `Whenever you reveal a card with mana value less than the result this way, you may exile it (${top.name}). If you do, you may play it this turn.`,
    },
  });
}

export function* resolveOneOff(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: OneOffEffect,
  tools: OneOffTools,
): GameGen<void> {
  switch (effect.op) {
    case 'nameCardDig':
      yield* nameCardDig(ctx, source, player, effect.exile);
      return;
    case 'nextDamageToSource': {
      const recipientId = tools.ref(effect.target);
      const self = tools.self();
      if (recipientId === null || self === undefined) return;
      // Activated twice, it takes the next two: one entry, so nobody orders identical effects.
      const same = ctx.state.peeledDamage?.find(
        (peel) => peel.recipientId === recipientId && peel.toId === self.id,
      );
      if (same !== undefined) same.amount += effect.amount;
      else
        (ctx.state.peeledDamage ??= []).push({
          id: `peel-${ctx.state.nextObjectNum++}`,
          recipientId,
          toId: self.id,
          amount: effect.amount,
        });
      emit(ctx, 'nextDamageWillBeRedirected', {
        source: source.name,
        amount: effect.amount,
        from: findPermanent(ctx, recipientId as ObjectId)?.name ?? recipientId,
        target: self.name,
        targetCardId: self.cardId,
      });
      return;
    }
    case 'revealTopToExile':
      yield* revealTopToExile(ctx, source, player, effect, tools.eventAmount());
      return;
    case 'turnFaceDown':
      for (const id of effect.targetSlot === undefined
        ? [tools.ref(effect.target ?? 0)]
        : tools.chosen(effect.targetSlot)) {
        const perm =
          id === undefined || id === null ? undefined : findPermanent(ctx, id as ObjectId);
        if (perm !== undefined) turnPermanentFaceDown(ctx, source, perm, effect.changes);
      }
  }
}
