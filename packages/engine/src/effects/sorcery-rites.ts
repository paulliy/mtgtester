/**
 * What the last one-off sorceries do: time travel (CR 701.56a), a spell card encoded on a creature
 * (cipher, CR 702.99a), a graveyard manifested in a shuffled pile (Ghastly Conscription), and
 * permanents traded for whatever their controllers' libraries hold (Chaotic Transformation).
 */
import type { ObjectId } from '@mtg/shared';

import type { Effect } from '../cards/ability';
import { isPermanentCard } from '../cards/definition';
import { NONBASIC_LAND_TYPES } from '../cards/creature-types';
import { ofType } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { pickOf, plainOption } from '../present';
import { counterCount } from '../state/counters';
import { applyCopy, moveObject, moveObjects } from '../state/objects';
import { findPermanent, getDefByOracleId, playersInApnapOrder } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { computeCharacteristics } from './continuous';
import { CLOAKED, exileTogether } from './instant-trades';
import { bottomCards, revealFromTopUntil } from './library-reveal';
import {
  addCounterPlacements,
  removeSomeCounters,
  removeSuspendCounter,
  shuffleLibrary,
  type EffectSource,
} from './resolve';
import type { ActTools } from './sorcery-acts';
import { atNextEndStep, change } from './sorcery-casts';
import { cardMatches, creaturesOf, inExile, livingPlayer } from './trigger-gambits';

/** Effects this module carries out. */
export type SorceryRiteEffect = Extract<
  Effect,
  {
    op:
      | 'cipherEncode'
      | 'cloakChosenFromTop'
      | 'copyOntoLandsOfType'
      | 'exileForLibraryKin'
      | 'fightForExcess'
      | 'manifestGraveyardPile'
      | 'timeTravel'
      | 'topCreatureForTheTurn';
  }
>;

const CREATURE = ofType('Creature');
const HASTE = [{ op: { layer: 6, addKeyword: 'haste' } }] as const;

/** Every choice is made first, then the counters go on and come off together. */
function* timeTravel(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const suspended = ctx.state.exile.filter(
    (card) => card.ownerId === player.id && (card.timeCounters ?? 0) > 0,
  );
  const permanents = ctx.state.battlefield.filter(
    (perm) => perm.controllerId === player.id && counterCount(perm.counters, 'time') > 0,
  );
  const more: (EngineCardObject | EnginePermanent)[] = [];
  const fewer: (EngineCardObject | EnginePermanent)[] = [];
  const objects = [...suspended, ...permanents];
  for (const [index, object] of objects.entries()) {
    const answer = yield {
      decisionType: 'general' as const,
      player: player.id,
      prompt: `Time travel: add or remove a time counter on ${object.name}?${pickOf(index, objects.length)}`,
      options: [
        plainOption({
          type: 'removeCounter',
          description: `Remove a time counter from ${object.name}`,
          verb: 'Remove one',
        }),
        plainOption({
          type: 'addCounter',
          description: `Put a time counter on ${object.name}`,
          verb: 'Add one',
        }),
        plainOption({
          type: 'decline',
          description: `Leave ${object.name} as it is`,
          verb: 'Leave it',
          role: 'decline',
        }),
      ],
    };
    if (answer.index === 0) fewer.push(object);
    else if (answer.index === 1) more.push(object);
  }
  yield* addCounterPlacements(
    ctx,
    source,
    permanents
      .filter((perm) => more.includes(perm))
      .map((perm) => ({ perm, counter: 'time', count: 1, placingPlayerId: player.id })),
  );
  for (const card of suspended) {
    if (more.includes(card)) {
      card.timeCounters = (card.timeCounters ?? 0) + 1;
      emit(
        ctx,
        'suspendTimeCounterAdded',
        { player: player.id, name: card.name, counters: card.timeCounters },
        player.id,
      );
    } else if (fewer.includes(card)) removeSuspendCounter(ctx, card);
  }
  for (const perm of permanents) if (fewer.includes(perm)) removeSomeCounters(ctx, perm, 'time', 1);
}

/** The card goes to exile as the spell finishes resolving (`finishSpellCard`), encoded or not. */
function* cipherEncode(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<void> {
  const spell = source.resolvingStackObject;
  // "If this spell is represented by a card": a copy isn't.
  if (spell?.card == null || spell.card.isCardCopy === true) return;
  const host = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may exile it encoded on a creature you control.`,
    cards: creaturesOf(ctx, player.id),
    type: 'encode',
    verb: 'Encode on',
    decline: { type: 'decline', description: "Don't encode it", verb: 'Decline' },
  });
  if (host === null) return;
  spell.exileOnResolution = true;
  spell.encodeOn = host.id;
}

/** Hide in Plain Sight. */
function* cloakChosenFromTop(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  look: number,
  count: number,
): GameGen<void> {
  const seen = player.library.slice(0, look);
  const chosen: EngineCardObject[] = [];
  const wanted = Math.min(count, seen.length);
  while (chosen.length < wanted) {
    const card: EngineCardObject | null = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose a card to cloak${pickOf(chosen.length, wanted)}.`,
      cards: seen.filter((one) => !chosen.includes(one)),
      type: 'pickCard',
      verb: 'Cloak',
    });
    if (card === null) break;
    chosen.push(card);
  }
  yield* moveObjects(ctx, chosen, {
    zone: 'battlefield',
    controllerId: player.id,
    ...CLOAKED,
  });
  yield* bottomCards(
    ctx,
    seen.filter((card) => player.library.includes(card)),
  );
}

/** March from Velis Vel. */
function* copyOntoLandsOfType(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  copied: EnginePermanent | undefined,
): GameGen<void> {
  const landsOf = (type: string): EnginePermanent[] =>
    ctx.state.battlefield.filter((perm) => {
      if (perm.controllerId !== player.id) return false;
      const { types, subtypes } = computeCharacteristics(ctx, perm);
      return types.includes('Land') && subtypes.includes(type);
    });
  // The types that would do something come first.
  const types = [...NONBASIC_LAND_TYPES].sort((a, b) => landsOf(b).length - landsOf(a).length);
  const answer = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: choose a nonbasic land type.`,
    options: types.map((type) =>
      plainOption({ type: 'chooseLandType', description: `Choose ${type}`, verb: type }),
    ),
  };
  const lands = landsOf(types[answer.index] as string);
  if (copied === undefined) return;
  // The copied permanent changes last, so that the others copy the values it had before.
  for (const land of [
    ...lands.filter((one) => one !== copied),
    ...lands.filter((one) => one === copied),
  ]) {
    const { name } = land;
    applyCopy(ctx, land, copied, { untilEot: true });
    emit(ctx, 'becomeCopy', { source: name, target: copied.name, untilEot: true });
  }
  change(ctx, source, lands, [...HASTE]);
}

/** Chaotic Transformation. */
function* exileForLibraryKin(
  ctx: GameContext,
  source: EffectSource,
  targets: readonly ObjectId[],
): GameGen<void> {
  const leaving = [...new Set(targets)].flatMap((id) => findPermanent(ctx, id) ?? []);
  // Who controlled each, and what it was, before anything leaves (CR 608.2h).
  const facts = new Map(
    leaving.map((perm) => [
      perm.id,
      { player: perm.controllerId, types: computeCharacteristics(ctx, perm).types },
    ]),
  );
  const gone = yield* exileTogether(ctx, source, leaving);
  for (const player of playersInApnapOrder(ctx))
    for (const perm of gone) {
      const was = facts.get(perm.id);
      if (was?.player !== player.id) continue;
      const { hits } = revealFromTopUntil(ctx, player.id, 1, (card) =>
        getDefByOracleId(ctx, card.oracleId, card.name).types.some((type) =>
          was.types.includes(type),
        ),
      );
      const [hit] = hits;
      // An instant can share a type (Kindred), and stays where it is.
      if (hit !== undefined && isPermanentCard(getDefByOracleId(ctx, hit.oracleId, hit.name)))
        yield* moveObject(ctx, hit, { zone: 'battlefield', controllerId: player.id });
      shuffleLibrary(ctx, player);
    }
}

/** Rhino's Rampage. */
function* fightForExcess(
  ctx: GameContext,
  effect: Extract<Effect, { op: 'fightForExcess' }>,
  tools: ActTools,
): GameGen<void> {
  const foe = tools.ref(effect.second);
  const outer = ctx.excessDealt;
  const dealt = new Map<ObjectId, number>();
  ctx.excessDealt = dealt;
  try {
    yield* tools.run([{ op: 'fight', first: effect.first, second: effect.second }]);
  } finally {
    if (outer === undefined) delete ctx.excessDealt;
    else ctx.excessDealt = outer;
  }
  if (foe !== null && dealt.has(foe as ObjectId))
    yield* tools.run([{ op: 'reflexiveTrigger', then: effect.then }]);
}

/** Ghastly Conscription: nobody knows which face-down creature is which. */
function* manifestGraveyardPile(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  owner: EnginePlayerState | undefined,
): GameGen<void> {
  if (owner === undefined) return;
  const pile = inExile(
    ctx,
    yield* moveObjects(
      ctx,
      owner.graveyard.filter((card) => cardMatches(ctx, source, card, CREATURE)),
      { zone: 'exile', faceDown: true },
    ),
  );
  for (const card of pile) card.faceDownVisibleTo = [];
  ctx.rng.shuffle(pile);
  yield* moveObjects(ctx, pile, {
    zone: 'battlefield',
    controllerId: player.id,
    faceDown: true,
    manifested: true,
  });
}

/** Anzrag's Rampage. */
function* topCreatureForTheTurn(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
): GameGen<void> {
  const exiled = inExile(
    ctx,
    yield* moveObjects(ctx, player.library.slice(0, Math.max(0, count)), { zone: 'exile' }),
  );
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may put a creature card exiled this way onto the battlefield.`,
    cards: exiled.filter((one) => cardMatches(ctx, source, one, CREATURE)),
    type: 'pickCard',
    verb: 'Put onto the battlefield',
    decline: { type: 'decline', description: 'Put none of them', verb: 'Decline' },
  });
  if (card === null) return;
  const entered = yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: player.id });
  if (entered?.zone !== 'battlefield') return;
  const perm = entered as EnginePermanent;
  change(ctx, source, [perm], [...HASTE], true);
  atNextEndStep(
    ctx,
    source,
    [{ op: 'removeCreatedObjects', objectIds: [perm.id], how: 'returnToHand' }],
    `Return ${perm.name} to your hand`,
  );
}

export function* resolveSorceryRite(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: SorceryRiteEffect,
  tools: ActTools,
): GameGen<void> {
  switch (effect.op) {
    case 'cipherEncode':
      yield* cipherEncode(ctx, source, player);
      return;
    case 'cloakChosenFromTop':
      yield* cloakChosenFromTop(ctx, source, player, effect.look, effect.count);
      return;
    case 'copyOntoLandsOfType': {
      const id = tools.ref(effect.target);
      yield* copyOntoLandsOfType(
        ctx,
        source,
        player,
        id === null ? undefined : findPermanent(ctx, id),
      );
      return;
    }
    case 'exileForLibraryKin':
      yield* exileForLibraryKin(
        ctx,
        source,
        Array.from({ length: effect.slotsInARow }, (_, offset) =>
          tools.chosen(effect.targetSlot + offset),
        ).flat(),
      );
      return;
    case 'fightForExcess':
      yield* fightForExcess(ctx, effect, tools);
      return;
    case 'manifestGraveyardPile':
      yield* manifestGraveyardPile(
        ctx,
        source,
        player,
        livingPlayer(ctx, tools.ref(effect.target)),
      );
      return;
    case 'timeTravel':
      yield* timeTravel(ctx, source, player);
      return;
    case 'topCreatureForTheTurn':
      yield* topCreatureForTheTurn(ctx, source, player, tools.amount(effect.count));
      return;
  }
}
