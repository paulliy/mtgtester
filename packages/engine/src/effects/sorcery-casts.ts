/**
 * What one-off sorceries do with cards they exile to be cast: later in the turn (Glimpse the
 * Impossible, Mind's Desire), out of every opponent's graveyard (Mnemonic Betrayal), or at once from
 * a pile an opponent had a hand in (Abstract Performance, Brilliant Ultimatum).
 */
import type { ObjectId } from '@mtg/shared';

import type { CharacteristicChange, Effect } from '../cards/ability';
import { not, ofType, type Selector } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { createTokenGroups, moveObject, moveObjects, queueLandPlayed } from '../state/objects';
import { landPlayLimitFor, opponentsOf } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { castExiledCopies, grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { dealDamageToObject, findCardInAnyGraveyard, type EffectSource } from './resolve';
import type { ActTools } from './sorcery-acts';
import {
  ask,
  cardMatches,
  chooseAny,
  choosePlayerOf,
  creaturesOf,
  inExile,
  livingPlayer,
  manaValueOf,
  mayCastFree,
} from './trigger-gambits';

/** Effects this module carries out. */
export type SorceryCastEffect = Extract<
  Effect,
  {
    op:
      | 'exileTopsForPlay'
      | 'exileGraveyardsToCast'
      | 'buryExiled'
      | 'castOrBurnChoice'
      | 'castFromUnchosenPile'
      | 'playFromOnePile'
      | 'exileTopPerTarget'
      | 'plotOneOfTop'
      | 'copyExiledOnDamage'
      | 'castCopyOfExiled';
  }
>;

const LAND = ofType('Land');
const NONLAND: Selector = not(LAND);

/** The top `count` cards of a library, exiled together. */
function* exileTop(
  ctx: GameContext,
  owner: EnginePlayerState,
  count: number,
  faceDown = false,
): GameGen<EngineCardObject[]> {
  return inExile(
    ctx,
    yield* moveObjects(ctx, owner.library.slice(0, Math.max(0, count)), {
      zone: 'exile',
      ...(faceDown ? { faceDown: true } : {}),
    }),
  );
}

/** Cards exiled from the top one at a time until `enough` says to stop, or none are left. */
function* exileUntil(
  ctx: GameContext,
  owner: EnginePlayerState,
  enough: (exiled: readonly EngineCardObject[]) => boolean,
): GameGen<EngineCardObject[]> {
  const exiled: EngineCardObject[] = [];
  while (!enough(exiled) && owner.library.length > 0)
    exiled.push(...(yield* exileTop(ctx, owner, 1)));
  return exiled;
}

const total = (ctx: GameContext, cards: readonly EngineCardObject[]): number =>
  cards.reduce((sum, card) => sum + manaValueOf(ctx, card), 0);

/** These objects are changed until end of turn, or for as long as they last. */
export function change(
  ctx: GameContext,
  source: EffectSource,
  perms: readonly EnginePermanent[],
  changes: CharacteristicChange[],
  permanent = false,
): void {
  if (perms.length === 0) return;
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: source.cardId,
    description: `${source.name}: ${perms.map((perm) => perm.name).join(', ')} changed`,
    targetCardIds: perms.map((perm) => perm.cardId),
    targetObjectIds: perms.map((perm) => perm.id),
    kind: 'changeCharacteristics',
    changes,
    ...(permanent ? { duration: 'permanent' as const } : {}),
    timestamp: ctx.state.nextTimestamp++,
  });
  for (const perm of perms)
    emit(ctx, 'changeCharacteristics', { source: source.name, target: perm.name });
}

/** What the spell or ability says at the beginning of the next end step (CR 603.7). */
export function atNextEndStep(
  ctx: GameContext,
  source: EffectSource,
  effects: Effect[],
  description: string,
): void {
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    when: 'endStep',
    ability: { kind: 'triggered', targets: [], effects, description },
    expiry: 'onFire',
  });
}

function* exileTopsForPlay(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'exileTopsForPlay' }>,
  tools: ActTools,
): GameGen<void> {
  const chosen = effect.target === undefined ? player : livingPlayer(ctx, tools.ref(effect.target));
  const owners =
    effect.fromEachOpponent === true
      ? opponentsOf(ctx, player.id)
      : chosen === undefined
        ? []
        : [chosen];
  const exiled: EngineCardObject[] = [];
  for (const owner of owners) {
    const { count, totalReaches } = effect;
    if (count !== undefined) exiled.push(...(yield* exileTop(ctx, owner, tools.amount(count))));
    else if (totalReaches !== undefined)
      exiled.push(...(yield* exileUntil(ctx, owner, (cards) => total(ctx, cards) >= totalReaches)));
    else {
      const nonland = (card: EngineCardObject): boolean => cardMatches(ctx, source, card, NONLAND);
      const cards = yield* exileUntil(ctx, owner, (all) => all.some(nonland));
      exiled.push(...cards.filter(nonland));
    }
  }
  for (const card of exiled.filter(
    (one) => effect.filter === undefined || cardMatches(ctx, source, one, effect.filter),
  ))
    grantExiledPlay(ctx, player.id, card, {
      until: effect.playUntil,
      ...(effect.free === true ? { free: true } : {}),
      ...(effect.forLife === true ? { forLife: true } : {}),
      ...(effect.castOnly === true ? { castOnly: true } : {}),
    });
  if (effect.leftoverToken !== undefined && exiled.length > 0)
    atNextEndStep(
      ctx,
      source,
      [
        {
          op: 'buryExiled',
          objectIds: exiled.map((card) => card.id),
          tokenEach: effect.leftoverToken,
        },
      ],
      `Put those cards that remain exiled into your graveyard, then create a ${effect.leftoverToken.name} for each`,
    );
}

/** Mnemonic Betrayal, Shadow of the Enemy. */
function* exileGraveyardsToCast(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'exileGraveyardsToCast' }>,
  tools: ActTools,
): GameGen<void> {
  const target =
    effect.target === undefined ? undefined : livingPlayer(ctx, tools.ref(effect.target));
  const owners =
    effect.target === undefined
      ? opponentsOf(ctx, player.id)
      : target === undefined
        ? []
        : [target];
  const cards = owners.flatMap((owner) =>
    owner.graveyard.filter(
      (card) => effect.filter === undefined || cardMatches(ctx, source, card, effect.filter),
    ),
  );
  const exiled = inExile(ctx, yield* moveObjects(ctx, cards, { zone: 'exile' }));
  for (const card of exiled)
    grantExiledPlay(ctx, player.id, card, {
      until: effect.stays === true ? 'whileExiled' : 'endOfTurn',
      castOnly: true,
      spend: 'anyType',
    });
  if (effect.stays !== true && exiled.length > 0)
    atNextEndStep(
      ctx,
      source,
      [{ op: 'buryExiled', objectIds: exiled.map((card) => card.id) }],
      "Return those cards that remain exiled to their owners' graveyards",
    );
}

/** Ensnared by the Mara: each opponent's choice and all it does, then the next one's (CR 701.55d). */
function* castOrBurnChoice(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  for (const opponent of opponentsOf(ctx, player.id)) {
    const answer = yield* ask(opponent.id, `${source.name}: face a villainous choice.`, [
      `Exile cards until a nonland card, which ${player.id} may cast for free`,
      `Exile your top ${count} cards and be dealt damage equal to their total mana value`,
    ]);
    if (answer === 0) {
      const nonland = (card: EngineCardObject): boolean => cardMatches(ctx, source, card, NONLAND);
      const hit = (yield* exileUntil(ctx, opponent, (all) => all.some(nonland))).find(nonland);
      if (hit !== undefined) yield* mayCastFree(ctx, source, player, hit);
      continue;
    }
    const amount = total(ctx, yield* exileTop(ctx, opponent, count));
    if (amount > 0) yield* dealDamageToObject(ctx, source, opponent.id as never, amount);
  }
}

const namesOf = (cards: readonly EngineCardObject[]): string =>
  cards.length === 0 ? 'no cards' : cards.map((card) => card.name).join(', ');

/** Abstract Performance. */
function* castFromUnchosenPile(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const hidden = yield* exileTop(ctx, player, count, true);
  // Nobody has looked at them: the pile is judged blind.
  for (const card of hidden) card.faceDownVisibleTo = [];
  const shown = yield* exileTop(ctx, player, count);
  const rival = yield* choosePlayerOf(
    player.id,
    `${source.name}: choose the opponent who picks a pile`,
    opponentsOf(ctx, player.id),
  );
  if (rival === undefined) return;
  const answer = yield* ask(
    rival.id,
    `${source.name}: choose the pile that goes to ${player.id}'s graveyard`,
    [`The face-down pile of ${hidden.length}`, `The face-up pile: ${namesOf(shown)}`],
  );
  const [buried, kept] = answer === 0 ? [hidden, shown] : [shown, hidden];
  yield* moveObjects(ctx, buried, { zone: 'graveyard' });
  for (const card of kept)
    if (card.faceDownVisibleTo !== undefined) card.faceDownVisibleTo = [player.id];
  const spell = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may cast one of these without paying its mana cost. The rest go to your hand.`,
    cards: kept.filter((card) => freeCardIsCastable(ctx, card, player.id)),
    type: 'castFree',
    verb: 'Cast for free',
    describe: (card) => `Cast ${card.name} without paying its mana cost`,
    decline: { type: 'stopCasting', description: 'Cast none of them', verb: 'Done' },
  });
  if (spell !== null) {
    delete spell.exiledFaceDown;
    delete spell.faceDownVisibleTo;
    yield* resolveFreeCard(ctx, spell, player.id);
  }
  yield* moveObjects(
    ctx,
    kept.filter((card) => ctx.state.exile.includes(card)),
    { zone: 'hand' },
  );
}

/** Brilliant Ultimatum: a land among them is played, which takes a land play on your own turn. */
function* playFromOnePile(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const exiled = yield* exileTop(ctx, player, count);
  if (exiled.length === 0) return;
  const rival = yield* choosePlayerOf(
    player.id,
    `${source.name}: choose the opponent who makes the piles`,
    opponentsOf(ctx, player.id),
  );
  if (rival === undefined) return;
  const first = yield* chooseAny(ctx, {
    player: rival.id,
    prompt: `${source.name}: choose the cards of the first pile. The others are the second.`,
    cards: exiled,
    type: 'pickCard',
    verb: 'First pile',
    done: 'The rest are the second pile',
  });
  const second = exiled.filter((card) => !first.includes(card));
  const answer = yield* ask(player.id, `${source.name}: play cards from which pile?`, [
    `The first pile: ${namesOf(first)}`,
    `The second pile: ${namesOf(second)}`,
  ]);
  let left = answer === 0 ? first : second;
  const landPlayable = (): boolean =>
    ctx.state.currentTurnPlayer === player.id &&
    player.landsPlayedThisTurn < landPlayLimitFor(ctx, player.id);
  for (;;) {
    left = left.filter((card) => ctx.state.exile.includes(card));
    const isLand = (card: EngineCardObject): boolean => cardMatches(ctx, source, card, LAND);
    const card: EngineCardObject | null = yield* chooseCard<EngineCardObject>(ctx, {
      player: player.id,
      prompt: `${source.name}: play a card from this pile without paying its mana cost?`,
      cards: left.filter((one) =>
        isLand(one) ? landPlayable() : freeCardIsCastable(ctx, one, player.id),
      ),
      type: 'castFree',
      verb: 'Play for free',
      describe: (one) =>
        isLand(one) ? `Play ${one.name}` : `Cast ${one.name} without paying its mana cost`,
      decline: { type: 'stopCasting', description: 'Play no more', verb: 'Done' },
    });
    if (card === null) return;
    left = left.filter((one) => one !== card);
    if (!isLand(card)) {
      yield* resolveFreeCard(ctx, card, player.id);
      continue;
    }
    player.landsPlayedThisTurn++;
    emit(ctx, 'playLand', { player: player.id, name: card.name, cardId: card.cardId }, player.id);
    const played = yield* moveObject(ctx, card, {
      zone: 'battlefield',
      controllerId: player.id,
      played: true,
    });
    queueLandPlayed(ctx, player.id, played, 'exile');
  }
}

/** Soulfire Eruption: one card for each target, in the order they were chosen. */
function* exileTopPerTarget(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  targets: readonly ObjectId[],
): GameGen<void> {
  for (const id of targets) {
    const [card] = yield* exileTop(ctx, player, 1);
    if (card === undefined) return;
    const amount = manaValueOf(ctx, card);
    grantExiledPlay(ctx, player.id, card, { until: 'endOfYourNextTurn' });
    if (amount > 0) yield* dealDamageToObject(ctx, source, id, amount);
  }
}

/** Make Your Own Luck. */
function* plotOneOfTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const looked = player.library.slice(0, count);
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may exile a nonland card. It becomes plotted.`,
    cards: looked.filter((card) => cardMatches(ctx, source, card, NONLAND)),
    type: 'pickCard',
    verb: 'Plot',
    decline: { type: 'decline', description: 'Plot none of them', verb: 'Decline' },
  });
  if (chosen !== null)
    for (const card of inExile(ctx, [yield* moveObject(ctx, chosen, { zone: 'exile' })])) {
      card.plottedTurn = ctx.state.turnNumber;
      emit(ctx, 'plotted', { name: card.name, cardId: card.cardId }, player.id);
    }
  yield* moveObjects(
    ctx,
    looked.filter((card) => card !== chosen && player.library.includes(card)),
    { zone: 'hand' },
  );
}

/** Surge to Victory: the copying ability remembers the exiled card as this object. */
function* copyExiledOnDamage(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'copyExiledOnDamage' }>,
  tools: ActTools,
): GameGen<void> {
  const target = tools.ref(effect.target);
  const card = target === null ? undefined : findCardInAnyGraveyard(ctx, target as ObjectId);
  if (card === undefined) return;
  const [exiled] = inExile(ctx, [yield* moveObject(ctx, card, { zone: 'exile' })]);
  if (exiled === undefined) return;
  change(ctx, source, creaturesOf(ctx, source.controllerId), [
    { op: { layer: 7, sublayer: 'd', power: manaValueOf(ctx, exiled), toughness: 0 } },
  ]);
  yield* tools.run([
    {
      op: 'thisTurnAbility',
      abilities: [
        { ...effect.whenDamage, effects: [{ op: 'castCopyOfExiled', objectId: exiled.id }] },
      ],
    },
  ]);
}

export function* resolveSorceryCast(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: SorceryCastEffect,
  tools: ActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'exileTopsForPlay':
      yield* exileTopsForPlay(ctx, source, player, effect, tools);
      return;
    case 'exileGraveyardsToCast':
      yield* exileGraveyardsToCast(ctx, source, player, effect, tools);
      return;
    case 'buryExiled': {
      const left = ctx.state.exile.filter((card) => effect.objectIds.includes(card.id));
      const moved = yield* moveObjects(ctx, left, { zone: 'graveyard' });
      const count = moved.filter((card) => card?.zone === 'graveyard').length;
      if (effect.tokenEach !== undefined && count > 0)
        yield* createTokenGroups(ctx, [
          { id: player.id, tokens: [{ spec: effect.tokenEach, count }] },
        ]);
      return;
    }
    case 'castOrBurnChoice':
      yield* castOrBurnChoice(ctx, source, player, effect.count);
      return;
    case 'castFromUnchosenPile':
      yield* castFromUnchosenPile(ctx, source, player, effect.count);
      return;
    case 'playFromOnePile':
      yield* playFromOnePile(ctx, source, player, effect.count);
      return;
    case 'exileTopPerTarget':
      yield* exileTopPerTarget(ctx, source, player, tools.chosen(effect.targetSlot));
      return;
    case 'plotOneOfTop':
      yield* plotOneOfTop(ctx, source, player, effect.count);
      return;
    case 'copyExiledOnDamage':
      yield* copyExiledOnDamage(ctx, source, effect, tools);
      return;
    case 'castCopyOfExiled': {
      const card = ctx.state.exile.find((one) => one.id === effect.objectId);
      if (card !== undefined) yield* castExiledCopies(ctx, source, player, [card]);
      return;
    }
  }
}
