/**
 * What one-off triggered abilities do that nothing else does: give up any number of things and
 * count them (Loamcrafter Faun), ask one player to take damage instead (Combustion Man, Pia's
 * Revolution), choose something at random (Chaos Defiler, Crystalline Giant).
 */
import type { PlayerId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { CREATURE_TYPES } from '../cards/creature-types';
import { allOf, selectMatches, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import {
  discardCard,
  moveObject,
  movePermanentsToGraveyard,
  queueTriggersForObject,
} from '../state/objects';
import {
  canBeSacrificed,
  cardZoneCandidate,
  findPermanent,
  isCreaturePermanent,
  opponentsOf,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import { revealCard } from './library-reveal';
import { dealDamageToObject, placeCountersOn, type EffectSource } from './resolve';

const sourceOf = (source: EffectSource) => ({
  cardId: source.cardId,
  controllerId: source.controllerId,
  ...(source.id === undefined ? {} : { objectId: source.id }),
});

function* accepts(player: PlayerId, prompt: string, yes: string, no: string): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: [
      { type: 'accept', description: yes },
      { type: 'decline', description: no },
    ],
  };
  return answer.index === 0;
}

/**
 * "You may sacrifice one or more Treasures", "you may discard one or more land cards", "discard a
 * card": how many were given up at once.
 */
export function* giveUp(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'giveUpThenReflexive' }>,
  permanents: readonly EnginePermanent[],
): GameGen<number> {
  const sacrifices = effect.what === 'sacrifice';
  const candidates: (EnginePermanent | EngineCardObject)[] = sacrifices
    ? permanents.filter((one) => one.controllerId === player.id && canBeSacrificed(ctx, one))
    : player.hand.filter((card) =>
        selectMatches(cardZoneCandidate(ctx, card, player.id), effect.selector, sourceOf(source)),
      );
  const verb = sacrifices ? 'Sacrifice' : 'Discard';
  const most = effect.required === true ? 1 : (effect.max ?? Infinity);
  const chosen: (EnginePermanent | EngineCardObject)[] = [];
  while (chosen.length < most) {
    const pick: EnginePermanent | EngineCardObject | null = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: ${verb.toLowerCase()} ${effect.required === true ? 'a card' : `as many as you like (${chosen.length} chosen)`}`,
      cards: candidates.filter((one) => !chosen.includes(one)),
      type: sacrifices ? 'sacrifice' : 'discard',
      verb,
      ...(effect.required === true
        ? {}
        : { decline: { type: 'done', description: `${verb} no more`, verb: 'Done' } }),
    });
    if (pick === null) break;
    chosen.push(pick);
  }
  if (chosen.length === 0) return 0;
  if (sacrifices) yield* movePermanentsToGraveyard(ctx, chosen as EnginePermanent[], 'sacrifice');
  else for (const card of chosen as EngineCardObject[]) yield* discardCard(ctx, card, player.id);
  return chosen.length;
}

/** "… unless that player has ~ deal N damage to them": whether they took it. */
export function* takesDamage(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId | undefined,
  amount: number,
): GameGen<boolean> {
  const player = ctx.state.players.find((one) => one.id === playerId);
  if (player === undefined || player.hasLost) return false;
  if (
    !(yield* accepts(
      player.id,
      `${source.name}: have it deal ${amount} damage to you?`,
      `Take ${amount} damage`,
      'Decline',
    ))
  )
    return false;
  yield* dealDamageToObject(ctx, source, player.id, amount);
  return true;
}

/**
 * Sin Prodder: each opponent in turn order may have the revealed card put into the graveyard, and
 * the first who does is dealt its mana value in damage; otherwise it goes to hand.
 */
export function* revealTopOpponentsMayBin(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const top = player.library[0];
  if (top === undefined) return;
  revealCard(ctx, player.id, top);
  const manaValue = cardZoneCandidate(ctx, top, player.id).manaValue ?? 0;
  for (const opponent of opponentsInOrder(ctx, player.id)) {
    if (
      !(yield* accepts(
        opponent.id,
        `${source.name}: have ${top.name} put into its owner's graveyard and take ${manaValue} damage?`,
        `Put ${top.name} into the graveyard`,
        'Decline',
      ))
    )
      continue;
    yield* moveObject(ctx, top, { zone: 'graveyard' });
    yield* dealDamageToObject(ctx, source, opponent.id, manaValue);
    return;
  }
  yield* moveObject(ctx, top, { zone: 'hand' });
}

const opponentsInOrder = (ctx: GameContext, playerId: PlayerId): EnginePlayerState[] => {
  const opponents = new Set(opponentsOf(ctx, playerId).map((one) => one.id));
  return playersInApnapOrder(ctx).filter((one) => opponents.has(one.id) && !one.hasLost);
};

/** Crystalline Giant: one of the kinds of counter it doesn't have, at random. */
export function* putRandomMissingCounter(
  ctx: GameContext,
  source: EffectSource,
  counters: readonly string[],
): GameGen<void> {
  const permanent = source.id === undefined ? undefined : findPermanent(ctx, source.id);
  if (permanent === undefined) return;
  const missing = counters.filter((kind) => (permanent.counters[kind] ?? 0) === 0);
  const kind = missing[missing.length === 0 ? 0 : ctx.rng.nextInt(missing.length)];
  if (kind !== undefined) yield* placeCountersOn(ctx, permanent, kind, 1);
}

/** Chaos Defiler: one chosen permanent for each opponent, then one of those at random. */
export function* chooseOneEachThenRandom(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  matching: readonly EnginePermanent[],
): GameGen<EnginePermanent | undefined> {
  const chosen: EnginePermanent[] = [];
  for (const opponent of opponentsInOrder(ctx, player.id)) {
    const pick = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose a nonland permanent ${opponent.id} controls. One chosen permanent is destroyed at random.`,
      cards: matching.filter((one) => one.controllerId === opponent.id),
      type: 'pickPermanent',
      verb: 'Choose',
    });
    if (pick !== null) chosen.push(pick);
  }
  return chosen[chosen.length === 0 ? 0 : ctx.rng.nextInt(chosen.length)];
}

/** Reservoir Kraken: the first opponent, in turn order, to tap an untapped creature of theirs. */
export function* opponentTapsCreature(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
): GameGen<boolean> {
  for (const opponent of opponentsInOrder(ctx, playerId)) {
    const pick = yield* chooseCard(ctx, {
      player: opponent.id,
      prompt: `${source.name}: you may tap an untapped creature you control.`,
      cards: ctx.state.battlefield.filter(
        (one) => one.controllerId === opponent.id && !one.tapped && isCreaturePermanent(ctx, one),
      ),
      type: 'tap',
      verb: 'Tap',
      decline: { type: 'decline', description: 'Tap nothing', verb: 'Decline' },
    });
    if (pick === null) continue;
    pick.tapped = true;
    queueTriggersForObject(ctx, 'becomesTapped', pick);
    return true;
  }
  return false;
}

/** Drana: the attacked player chooses which card in your graveyard comes back to you. */
export function* chosenByThemReturns(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  chooserId: PlayerId | undefined,
  effect: Extract<Effect, { op: 'eventPlayerChoosesReturn' }>,
): GameGen<void> {
  const chooser = ctx.state.players.find((one) => one.id === chooserId);
  if (chooser === undefined || chooser.hasLost) return;
  const card = yield* chooseCard(ctx, {
    player: chooser.id,
    prompt: `${source.name}: choose a card in ${player.id}'s graveyard to return to the battlefield.`,
    cards: player.graveyard.filter((one) =>
      selectMatches(cardZoneCandidate(ctx, one, player.id), effect.filter, sourceOf(source)),
    ),
    type: 'pickCard',
    verb: 'Choose',
  });
  if (card === null) return;
  emit(ctx, 'graveyardToBattlefield', { target: card.name, source: source.name });
  yield* moveObject(ctx, card, {
    zone: 'battlefield',
    controllerId: player.id,
    withCounters: { [effect.counter]: 1 },
    becomes: effect.becomes,
  });
}

/** `filter`, and sharing a creature type with an object that has these subtypes (CR 205.3m). */
export function sharingCreatureType(filter: Selector, subtypes: readonly string[]): Selector {
  return allOf(filter, {
    kind: 'anyOf',
    of: subtypes
      .filter((value) => CREATURE_TYPES.includes(value))
      .map((value) => ({ kind: 'subtype', value })),
  });
}

/** Basalt Ravager: the most creatures the player controls that all have one creature type. */
export function mostSharingCreatureType(ctx: GameContext, playerId: PlayerId): number {
  const counts = new Map<string, number>();
  for (const permanent of ctx.state.battlefield) {
    if (permanent.controllerId !== playerId) continue;
    const { types, subtypes } = computeCharacteristics(ctx, permanent);
    if (!types.includes('Creature')) continue;
    for (const type of new Set(subtypes))
      if (CREATURE_TYPES.includes(type)) counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return Math.max(0, ...counts.values());
}
