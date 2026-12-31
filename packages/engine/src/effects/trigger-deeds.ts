/**
 * What a fourth set of one-off triggered abilities do that nothing else does: exile a whole hand to
 * play it (Elder Brain), make a copy that brings its original back (Hofri Ghostforge), move counters
 * from everywhere onto one creature (Slippery Bogbonder), phase something out for as long as you
 * have this (Oubliette).
 */
import type { PlayerId } from '@mtg/shared';

import type { Ability, Effect, EffectRef, TokenCopyFields, TokenSpec } from '../cards/ability';
import {
  allOf,
  HAS_ANY_COUNTER,
  ofSubtype,
  ofType,
  selectMatches,
  type Selector,
} from '../cards/selector';
import { constant, type Value } from '../cards/value';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { playerOption } from '../present';
import {
  attachPermanent,
  canAttach,
  createTokensThatMayDevour,
  paysEntersUnlessDiscard,
  type CopyTokenSpec,
  moveObject,
  moveObjects,
} from '../state/objects';
import { phaseOutPermanents } from '../state/phasing';
import {
  cardZoneCandidate,
  getDefByOracleId,
  hasProtectionFrom,
  isCreaturePermanent,
  opponentsOf,
  playersInApnapOrder,
  tokenCreationMultiplierFor,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { isRingBearer } from '../state/ring';
import { computeTargetOptions } from '../actions/legal';
import { castExiledCopies, grantExiledPlay } from './borrowed-casts';
import { chooseCard } from './choose';
import { matchesSelector } from './continuous';
import { revealCard } from './library-reveal';
import { searchedLibrary } from './library-search';
import {
  addCounterPlacements,
  drawCards,
  enterExtrasAttacking,
  removeSomeCounters,
  shuffleLibrary,
  type EffectSource,
} from './resolve';

/** Effects this module carries out. */
export type DeedEffect = Extract<
  Effect,
  {
    op:
      | 'attachOneOf'
      | 'castSharingTypeElse'
      | 'copyDiedAndExileIt'
      | 'copyThenExileEarlierCopies'
      | 'copyTokenAtNextEndStep'
      | 'counterExileThenMayCast'
      | 'createCopiedToken'
      | 'eachExilesNonlandThenCastOthers'
      | 'eventPlayerSkipsChosenPart'
      | 'exileCreatedUnlessRingBearer'
      | 'exileHandThenPlay'
      | 'exileRandomThenCastLinkedCopies'
      | 'exileUnlessRingBearer'
      | 'exileWithCounterThenLose'
      | 'mayRevealTopAttacking'
      | 'moveAnyCountersOnto'
      | 'opponentsSearchForBoth'
      | 'phaseOutUntilSourceLeaves'
      | 'playersMayPutCountersThenHoldOff'
      | 'putTopFaceDownAs'
      | 'putTopThenAttachOne'
      | 'removeAnyCounterThen'
      | 'returnExiledToGraveyard'
      | 'searchAuraOntoSource';
  }
>;

/** What the resolving ability lends: its referents, and running more of its instructions. */
export interface DeedTools {
  run: (effects: Effect[]) => GameGen<void>;
  ref: (ref: EffectRef) => string | null;
  source: () => EnginePermanent | undefined;
  /** The source as it is, or as it last was: what it exiled stays linked to it (CR 607.2a). */
  linkedSource: () => { exiledWithIds?: string[] } | undefined;
  /** Tokens this resolution has created. */
  created: () => EnginePermanent[];
  /** The token a copy of the event's object, as it last existed, would be; undefined when it can't be copied. */
  copyOf: (options: TokenCopyFields) => TokenSpec | undefined;
  amount: (value: Value) => number;
  /** The card the event's creature became in a graveyard, while it is still there. */
  diedCard: () => EngineCardObject | undefined;
}

const CREATURE = ofType('Creature');

const permanentWith = (ctx: GameContext, id: string | null): EnginePermanent | undefined =>
  ctx.state.battlefield.find((permanent) => permanent.id === id);

const inExile = (ctx: GameContext, moved: readonly ({ id: string } | null)[]): EngineCardObject[] =>
  moved.flatMap((card) => {
    const exiled = ctx.state.exile.find((one) => one.id === card?.id);
    return exiled === undefined ? [] : [exiled];
  });

const cardMatches = (
  ctx: GameContext,
  source: EffectSource,
  card: EngineCardObject,
  filter: Selector,
): boolean =>
  selectMatches(cardZoneCandidate(ctx, card, card.ownerId), filter, {
    cardId: source.cardId,
    controllerId: source.controllerId,
  });

const livingPlayer = (ctx: GameContext, id: string | null): EnginePlayerState | undefined =>
  ctx.state.players.find((one) => one.id === (id as unknown) && !one.hasLost);

function* yes(player: PlayerId, prompt: string, accept: string, decline: string): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general' as const,
    player,
    prompt,
    options: [
      { type: 'accept', description: accept },
      { type: 'decline', description: decline },
    ],
  };
  return answer.index === 0;
}

/** A delayed ability of this one, at the beginning of the next end step. */
function atNextEndStep(
  ctx: GameContext,
  source: EffectSource,
  description: string,
  effects: Effect[],
): void {
  const ability: Ability = { kind: 'triggered', targets: [], effects, description };
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId,
    controllerId: source.controllerId,
    when: 'endStep',
    expiry: 'onFire',
    ability,
  });
}

function* counterToRemove(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  selector: Selector,
): GameGen<{ permanent: EnginePermanent; counter: string } | null> {
  const permanent = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may remove a counter from a permanent you control`,
    cards: ctx.state.battlefield.filter((one) =>
      matchesSelector(ctx, one, allOf(selector, HAS_ANY_COUNTER), source),
    ),
    type: 'pickPermanent',
    verb: 'Choose',
    decline: { type: 'decline', description: 'Remove no counter', verb: 'Decline' },
  });
  if (permanent === null) return null;
  const kinds = Object.keys(permanent.counters).filter((kind) => permanent.counters[kind]! > 0);
  const [only, ...more] = kinds;
  if (only === undefined) return null;
  if (more.length === 0) return { permanent, counter: only };
  const answer = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: which counter do you remove from ${permanent.name}?`,
    options: kinds.map((kind) => ({
      type: 'removeCounter',
      description: `Remove a ${kind} counter from ${permanent.name}`,
    })),
  };
  return { permanent, counter: kinds[answer.index] ?? only };
}

/** Slippery Bogbonder: counters chosen from among your other creatures, then moved at once. */
function* moveAnyCountersOnto(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  target: EnginePermanent,
): GameGen<void> {
  const taken: { from: EnginePermanent; counter: string; count: number }[] = [];
  const left = (from: EnginePermanent, counter: string): number =>
    (from.counters[counter] ?? 0) -
    taken.reduce(
      (sum, one) => sum + (one.from === from && one.counter === counter ? one.count : 0),
      0,
    );
  for (;;) {
    const choices = ctx.state.battlefield
      .filter(
        (one) => one !== target && one.controllerId === player.id && isCreaturePermanent(ctx, one),
      )
      .flatMap((from) =>
        Object.keys(from.counters).flatMap((counter) => {
          const count = left(from, counter);
          if (count <= 0) return [];
          return count === 1
            ? [{ from, counter, count }]
            : [
                { from, counter, count },
                { from, counter, count: 1 },
              ];
        }),
      );
    if (choices.length === 0) break;
    const answer = yield {
      decisionType: 'general' as const,
      player: player.id,
      prompt: `${source.name}: move any number of counters onto ${target.name}`,
      options: [
        ...choices.map(({ from, counter, count }) => ({
          type: 'moveCounter',
          description:
            count === 1
              ? `Move a ${counter} counter from ${from.name}`
              : `Move all ${count} ${counter} counters from ${from.name}`,
        })),
        { type: 'done', description: 'Move no more counters' },
      ],
    };
    const picked = choices[answer.index];
    if (picked === undefined) break;
    taken.push(picked);
  }
  const totals = new Map<string, number>();
  for (const { from, counter, count } of taken) {
    removeSomeCounters(ctx, from, counter, count);
    totals.set(counter, (totals.get(counter) ?? 0) + count);
  }
  yield* addCounterPlacements(
    ctx,
    source,
    [...totals].map(([counter, count]) => ({
      perm: target,
      counter,
      count,
      placingPlayerId: player.id,
    })),
  );
}

/** Rootweaver Druid: up to three basics each, one for you and the others for the searcher. */
function* opponentsSearchForBoth(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'opponentsSearchForBoth' }>,
): GameGen<void> {
  const entering: { card: EngineCardObject; controllerId: PlayerId }[] = [];
  const searched: EnginePlayerState[] = [];
  const opponents = new Set(opponentsOf(ctx, player.id).map((one) => one.id));
  for (const opponent of playersInApnapOrder(ctx)) {
    if (opponent.hasLost || !opponents.has(opponent.id)) continue;
    if (
      !(yield* yes(
        opponent.id,
        `${source.name}: search your library for up to ${effect.count} basic land cards? ${player.id} gets one of them.`,
        'Search',
        "Don't search",
      ))
    )
      continue;
    searched.push(opponent);
    const cards = searchedLibrary(ctx, opponent).filter((card) =>
      cardMatches(ctx, source, card, effect.filter),
    );
    const found: EngineCardObject[] = [];
    while (found.length < effect.count) {
      const card = yield* chooseCard(ctx, {
        player: opponent.id,
        prompt: `${source.name}: find a basic land card (${found.length} found)`,
        cards: cards.filter((one) => !found.includes(one)),
        type: 'findCard',
        verb: 'Find',
        decline: { type: 'findNothing', description: 'Find no more', verb: 'Find no more' },
      });
      if (card === null) break;
      found.push(card);
    }
    const given = yield* chooseCard(ctx, {
      player: opponent.id,
      prompt: `${source.name}: which land goes onto the battlefield under ${player.id}'s control?`,
      cards: found,
      type: 'pickCard',
      verb: 'Give',
    });
    for (const card of found)
      entering.push({ card, controllerId: card === given ? player.id : opponent.id });
  }
  for (const controllerId of new Set(entering.map((one) => one.controllerId)))
    yield* moveObjects(
      ctx,
      entering.filter((one) => one.controllerId === controllerId).map((one) => one.card),
      { zone: 'battlefield', controllerId, entersTapped: true },
    );
  for (const searcher of searched) shuffleLibrary(ctx, searcher);
}

/** Light-Paws: an Aura that can enchant this creature, found and put there attached to it. */
function* searchAuraOntoSource(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  host: EnginePermanent | undefined,
  mostManaValue: number,
): GameGen<void> {
  if (
    !(yield* yes(
      player.id,
      `${source.name}: search your library for an Aura card?`,
      'Search',
      "Don't search",
    ))
  )
    return;
  const names = new Set(
    ctx.state.battlefield
      .filter((one) => matchesSelector(ctx, one, ofSubtype('Aura'), source))
      .filter((one) => one.controllerId === player.id)
      .map((one) => one.name),
  );
  const canEnchantIt = (card: EngineCardObject): boolean => {
    const definition = getDefByOracleId(ctx, card.oracleId, card.name);
    const enchant = definition.spellAbility?.targets[0];
    return (
      host !== undefined &&
      enchant !== undefined &&
      !hasProtectionFrom(ctx, host, definition) &&
      computeTargetOptions(
        ctx,
        enchant,
        player.id,
        undefined,
        undefined,
        undefined,
        card.cardId,
        false,
      ).includes(host.id)
    );
  };
  const found = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: find an Aura card with mana value ${mostManaValue} or less.`,
    cards: searchedLibrary(ctx, player).filter(
      (card) =>
        cardMatches(ctx, source, card, ofSubtype('Aura')) &&
        (cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0) <= mostManaValue &&
        !names.has(card.name) &&
        canEnchantIt(card),
    ),
    type: 'findCard',
    verb: 'Find',
    decline: { type: 'findNothing', description: 'Find nothing', verb: 'Find nothing' },
  });
  if (found !== null && host !== undefined)
    yield* moveObject(ctx, found, {
      zone: 'battlefield',
      controllerId: player.id,
      attachedTo: host.id,
    });
  shuffleLibrary(ctx, player);
}

/** Plargg and Nassari: every player exiles down to a nonland card, and an opponent takes one away. */
function* eachExilesNonlandThenCastOthers(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  most: number,
): GameGen<void> {
  const hits: EngineCardObject[] = [];
  for (const each of playersInApnapOrder(ctx)) {
    if (each.hasLost) continue;
    for (;;) {
      const top = each.library[0];
      if (top === undefined) break;
      const [card] = inExile(ctx, [yield* moveObject(ctx, top, { zone: 'exile' })]);
      if (card === undefined) break;
      if (cardMatches(ctx, source, card, ofType('Land'))) continue;
      hits.push(card);
      break;
    }
  }
  if (hits.length === 0) return;
  const chooser = yield* chooseOpponent(ctx, source, player, 'to choose one of the exiled cards');
  if (chooser === null) return;
  const denied = yield* chooseCard(ctx, {
    player: chooser,
    prompt: `${source.name}: choose a nonland card that ${player.id} may not cast.`,
    cards: hits,
    type: 'pickCard',
    verb: 'Choose',
  });
  for (let cast = 0; cast < most; cast++) {
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: you may cast a card exiled this way without paying its mana cost (${cast} of ${most}).`,
      cards: hits.filter(
        (card) =>
          card !== denied &&
          ctx.state.exile.includes(card) &&
          freeCardIsCastable(ctx, card, player.id),
      ),
      type: 'castFree',
      verb: 'Cast for free',
      describe: (card) => `Cast ${card.name} without paying its mana cost`,
      decline: { type: 'stopCasting', description: 'Cast no more spells', verb: 'Done' },
    });
    if (chosen === null) return;
    yield* resolveFreeCard(ctx, chosen, player.id);
  }
}

function* chooseOpponent(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  why: string,
): GameGen<PlayerId | null> {
  const opponents = opponentsOf(ctx, player.id).filter((one) => !one.hasLost);
  const [only, ...more] = opponents;
  if (only === undefined || more.length === 0) return only?.id ?? null;
  const answer = yield {
    decisionType: 'general' as const,
    player: player.id,
    prompt: `${source.name}: choose an opponent ${why}`,
    options: opponents.map((one) =>
      playerOption(one.id, one.id, {
        type: 'choosePlayer',
        description: `Choose ${one.id}`,
        verb: 'Choose',
      }),
    ),
  };
  return opponents[answer.index]?.id ?? null;
}

/** Orzhov Advokist: everyone decides, then the counters go on, then those players hold off. */
function* playersMayPutCountersThenHoldOff(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'playersMayPutCountersThenHoldOff' }>,
): GameGen<void> {
  const chosen: { by: EnginePlayerState; perm: EnginePermanent }[] = [];
  for (const each of playersInApnapOrder(ctx)) {
    if (each.hasLost) continue;
    const perm = yield* chooseCard(ctx, {
      player: each.id,
      prompt:
        each.id === player.id
          ? `${source.name}: you may put ${effect.count} ${effect.counter} counters on a creature you control.`
          : `${source.name}: you may put ${effect.count} ${effect.counter} counters on a creature you control. If you do, ${effect.protection === true ? `${player.id} gains protection from you` : `your creatures can't attack ${player.id}`} until ${player.id}'s next turn.`,
      cards: ctx.state.battlefield.filter(
        (one) => one.controllerId === each.id && isCreaturePermanent(ctx, one),
      ),
      type: 'putCounters',
      verb: 'Choose',
      decline: { type: 'decline', description: 'Put no counters', verb: 'Decline' },
    });
    if (perm !== null) chosen.push({ by: each, perm });
  }
  const placed = yield* addCounterPlacements(
    ctx,
    source,
    chosen.map(({ by, perm }) => ({
      perm,
      counter: effect.counter,
      count: effect.count,
      placingPlayerId: by.id,
    })),
  );
  for (const { by, perm } of chosen)
    if (by.id === player.id || (placed.get(perm.id) ?? 0) === 0) continue;
    else if (effect.protection === true) {
      (ctx.state.playerProtectionFromPlayers ??= []).push({
        playerId: player.id,
        from: by.id,
        turn: ctx.state.turnNumber,
      });
      emit(ctx, 'playerProtectionFromPlayer', { player: player.id, from: by.id }, player.id);
    } else
      (ctx.state.attackRequirements ??= []).push({
        id: `ar-${ctx.state.nextObjectNum++}`,
        controllerId: player.id,
        sourceCardId: source.cardId,
        // Read live: creatures that come under that player's control later are held off too.
        affects: {
          kind: 'selector',
          selector: allOf(CREATURE, { kind: 'controller', who: 'you' }),
          viewpointId: by.id,
        },
        requirements: [],
        restrictions: [{ kind: 'cantAttackPlayer', playerId: player.id }],
        expires: { kind: 'untilNextTurn', playerId: player.id, setTurn: ctx.state.turnNumber },
      });
}

/** The top cards that match, any number of them put onto the battlefield, the rest bottomed. */
function* putTopThenAttachOne(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'putTopThenAttachOne' }>,
  tools: DeedTools,
): GameGen<void> {
  const before = new Set(ctx.state.battlefield.map((one) => one.id));
  yield* tools.run([
    {
      op: 'lookAtTopN',
      count: effect.count,
      mayPut: {
        filter: effect.filter,
        destination: { zone: 'battlefield' },
        pick: 'any',
        count: effect.count,
      },
      rest: 'bottomRandom',
    },
  ]);
  const put = ctx.state.battlefield.filter(
    (one) =>
      !before.has(one.id) &&
      one.controllerId === player.id &&
      !one.isToken &&
      matchesSelector(ctx, one, effect.filter, source),
  );
  if (put.length === 0) return;
  yield* tools.run([
    {
      op: 'reflexiveTrigger',
      then: {
        kind: 'triggered',
        targets: [],
        effects: [
          { op: 'attachOneOf', objectIds: put.map((one) => one.id), selector: effect.host },
        ],
        description: 'You may attach one of them',
      },
    },
  ]);
}

function* attachOneOf(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'attachOneOf' }>,
): GameGen<void> {
  const hosts = ctx.state.battlefield.filter((one) =>
    matchesSelector(ctx, one, effect.selector, source),
  );
  if (hosts.length === 0) return;
  const equipment = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may attach one of them`,
    cards: ctx.state.battlefield.filter((one) => effect.objectIds.includes(one.id)),
    type: 'pickPermanent',
    verb: 'Attach',
    decline: { type: 'decline', description: 'Attach none', verb: 'Decline' },
  });
  if (equipment === null) return;
  const host = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: attach ${equipment.name} to a creature you control`,
    cards: hosts.filter((one) => canAttach(ctx, equipment, one)),
    type: 'pickPermanent',
    verb: 'Attach to',
  });
  if (host !== null) attachPermanent(ctx, equipment, host);
}

export function* resolveTriggerDeed(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: DeedEffect,
  tools: DeedTools,
): GameGen<void> {
  switch (effect.op) {
    case 'attachOneOf':
      yield* attachOneOf(ctx, source, player, effect);
      return;
    case 'castSharingTypeElse': {
      const below = tools.amount(effect.below);
      const shares = (card: EngineCardObject) => (definition: { types: readonly string[] }) =>
        card.zone === 'hand' &&
        definition.types.some((type) => (effect.types ?? []).includes(type));
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may cast a spell from your hand without paying its mana cost.`,
        cards: player.hand.filter((card) =>
          freeCardIsCastable(ctx, card, player.id, below, 0, shares(card)),
        ),
        type: 'castFree',
        verb: 'Cast for free',
        describe: (card) => `Cast ${card.name} without paying its mana cost`,
        decline: { type: 'decline', description: 'Cast no spell', verb: 'Done' },
      });
      if (chosen !== null) yield* resolveFreeCard(ctx, chosen, player.id, below, 0, shares(chosen));
      if (chosen === null || player.hand.includes(chosen)) yield* tools.run(effect.otherwise);
      return;
    }
    case 'copyDiedAndExileIt': {
      const died = tools.diedCard();
      if (died === undefined) return;
      const exiled = inExile(ctx, [yield* moveObject(ctx, died, { zone: 'exile' })]);
      if (exiled.length === 0) return;
      const spec = tools.copyOf({
        ...effect.copy,
        addTriggers: [
          {
            kind: 'triggered',
            trigger: { when: 'leavesBattlefield', subject: { kind: 'self' } },
            targets: [],
            effects: [{ op: 'returnExiledToGraveyard', objectIds: exiled.map((card) => card.id) }],
            description:
              "When this token leaves the battlefield, return the exiled card to its owner's graveyard.",
          },
        ],
      });
      if (spec !== undefined) yield* tools.run([{ op: 'createCopiedToken', spec }]);
      return;
    }
    case 'copyThenExileEarlierCopies': {
      const maker = source.id ?? source.lastKnownFacts?.objectId;
      const before = new Set(ctx.state.battlefield.map((one) => one.id));
      yield* tools.run([
        { op: 'createTokenCopyOf', ref: 'triggerObject', count: constant(1), ...effect.copy },
      ]);
      if (maker === undefined) return;
      const earlier = ctx.state.battlefield.filter(
        (one) => one.isToken && before.has(one.id) && one.createdBySourceId === maker,
      );
      for (const one of ctx.state.battlefield)
        if (one.isToken && !before.has(one.id) && one.controllerId === player.id)
          one.createdBySourceId = maker;
      yield* moveObjects(ctx, earlier, { zone: 'exile' });
      return;
    }
    case 'copyTokenAtNextEndStep': {
      const halved =
        effect.halfCounters === undefined
          ? undefined
          : Math.floor((source.lastKnownFacts?.counters[effect.halfCounters] ?? 0) / 2);
      const spec = tools.copyOf({
        ...(halved === undefined || halved === 0
          ? {}
          : { withCounters: { [effect.halfCounters as string]: halved } }),
      });
      if (spec !== undefined)
        atNextEndStep(ctx, source, `Create a token that's a copy of ${spec.name}`, [
          { op: 'createCopiedToken', spec },
        ]);
      return;
    }
    case 'createCopiedToken': {
      const { spec } = effect;
      // Each token pays the entry cost it copied (Mox Diamond), or is never created (CR 707.5).
      const cost = (spec as CopyTokenSpec).copyDefinition?.entersUnlessDiscard;
      const copied = { ...source, name: spec.name } as unknown as EnginePermanent;
      let entering = tokenCreationMultiplierFor(ctx, player.id);
      if (cost !== undefined)
        for (let n = entering; n > 0; n--)
          if (!(yield* paysEntersUnlessDiscard(ctx, copied, player.id, cost))) entering--;
      yield* createTokensThatMayDevour(ctx, spec, entering, player.id, false, true);
      return;
    }
    case 'counterExileThenMayCast': {
      const targetId = tools.ref(effect.target);
      const cardId = ctx.state.stack.find((entry) => entry.id === targetId)?.card?.cardId;
      yield* tools.run([{ op: 'counter', target: effect.target, exileIfCountered: true }]);
      const card = ctx.state.exile.find((one) => one.cardId === cardId);
      if (
        cardId === undefined ||
        card === undefined ||
        ctx.state.stack.some((entry) => entry.id === targetId) ||
        !freeCardIsCastable(ctx, card, player.id)
      )
        return;
      const chosen = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: you may cast ${card.name} without paying its mana cost.`,
        cards: [card],
        type: 'castFree',
        verb: 'Cast for free',
        describe: (one) => `Cast ${one.name} without paying its mana cost`,
        decline: { type: 'stopCasting', description: "Don't cast it", verb: 'Decline' },
      });
      if (chosen !== null) yield* resolveFreeCard(ctx, chosen, player.id);
      return;
    }
    case 'eachExilesNonlandThenCastOthers':
      yield* eachExilesNonlandThenCastOthers(ctx, source, player, effect.casts);
      return;
    case 'eventPlayerSkipsChosenPart': {
      const chooser = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (chooser === undefined) return;
      const parts = ['drawStep', 'mainPhase', 'combatPhase'] as const;
      const names = ['draw step', 'main phase', 'combat phase'];
      const answer = yield {
        decisionType: 'general' as const,
        player: chooser.id,
        prompt: `${source.name}: choose a step or phase to skip this turn`,
        options: names.map((name) => ({
          type: 'chooseOption',
          description: `Skip each ${name} this turn`,
        })),
      };
      (ctx.state.skippedThisTurn ??= []).push({
        playerId: chooser.id,
        part: parts[answer.index] ?? 'drawStep',
        turn: ctx.state.turnNumber,
      });
      emit(
        ctx,
        'willSkip',
        { player: chooser.id, part: parts[answer.index], count: 1, source: source.name },
        chooser.id,
      );
      return;
    }
    case 'exileCreatedUnlessRingBearer': {
      const objectIds = tools.created().map((token) => token.id);
      const bearerId = source.id ?? source.lastKnownFacts?.objectId;
      if (objectIds.length > 0)
        atNextEndStep(ctx, source, 'Exile the token unless this is your Ring-bearer', [
          {
            op: 'exileUnlessRingBearer',
            objectIds,
            ...(bearerId === undefined ? {} : { bearerId }),
          },
        ]);
      return;
    }
    case 'exileUnlessRingBearer': {
      const bearer = permanentWith(ctx, effect.bearerId ?? null);
      if (bearer !== undefined && bearer.controllerId === player.id && isRingBearer(bearer)) return;
      yield* moveObjects(
        ctx,
        ctx.state.battlefield.filter((one) => effect.objectIds.includes(one.id)),
        { zone: 'exile' },
      );
      return;
    }
    case 'exileHandThenPlay': {
      const owner = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (owner === undefined) return;
      const hand = [...owner.hand];
      const exiled = inExile(ctx, yield* moveObjects(ctx, hand, { zone: 'exile' }));
      yield* drawCards(ctx, owner, hand.length);
      for (const card of exiled)
        grantExiledPlay(ctx, player.id, card, { until: 'whileExiled', spend: 'anyColor' });
      return;
    }
    case 'exileRandomThenCastLinkedCopies': {
      const cards = player.graveyard.filter((card) =>
        cardMatches(ctx, source, card, effect.filter),
      );
      const picked = cards[ctx.rng.nextInt(Math.max(1, cards.length))];
      const holder = tools.linkedSource();
      const exiled =
        picked === undefined
          ? []
          : inExile(ctx, [yield* moveObject(ctx, picked, { zone: 'exile' })]);
      if (holder !== undefined)
        holder.exiledWithIds = [...(holder.exiledWithIds ?? []), ...exiled.map((card) => card.id)];
      const linked = new Set(holder?.exiledWithIds ?? exiled.map((card) => card.id));
      yield* castExiledCopies(
        ctx,
        source,
        player,
        ctx.state.exile.filter((card) => linked.has(card.id)),
      );
      return;
    }
    case 'exileWithCounterThenLose': {
      const target = permanentWith(ctx, tools.ref(effect.target));
      const damaged = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (target !== undefined)
        for (const card of inExile(ctx, [yield* moveObject(ctx, target, { zone: 'exile' })]))
          if (!card.isToken)
            card.exileCounters = {
              ...card.exileCounters,
              [effect.counter]: (card.exileCounters?.[effect.counter] ?? 0) + 1,
            };
      if (
        damaged !== undefined &&
        ctx.state.exile.filter(
          (card) => card.ownerId === damaged.id && (card.exileCounters?.[effect.counter] ?? 0) > 0,
        ).length >= effect.atLeast
      )
        yield* tools.run([{ op: 'loseGame', target: 'eventPlayer' }]);
      const self = tools.source();
      if (self !== undefined) {
        const owner = livingPlayer(ctx, self.ownerId);
        yield* moveObject(ctx, self, { zone: 'library', libraryPosition: 'top' });
        if (owner !== undefined) shuffleLibrary(ctx, owner);
      }
      return;
    }
    case 'mayRevealTopAttacking': {
      const top = player.library[0];
      if (
        top === undefined ||
        !(yield* yes(
          player.id,
          `${source.name}: reveal the top card of your library?`,
          'Reveal it',
          "Don't reveal it",
        ))
      )
        return;
      revealCard(ctx, player.id, top);
      if (!cardMatches(ctx, source, top, effect.filter)) return;
      const entered = permanentWith(
        ctx,
        (yield* moveObject(ctx, top, {
          zone: 'battlefield',
          controllerId: player.id,
          entersTapped: true,
        }))?.id ?? null,
      );
      if (entered === undefined) return;
      if (player.id === ctx.state.currentTurnPlayer)
        yield* enterExtrasAttacking(
          ctx,
          player,
          source.name,
          [entered],
          opponentsOf(ctx, player.id).map((one) => one.id),
          true,
        );
      const keywords = effect.gains
        .filter(({ ifYouControl }) =>
          ctx.state.battlefield.some((one) => matchesSelector(ctx, one, ifYouControl, source)),
        )
        .map(({ keyword }) => keyword);
      if (keywords.length === 0) return;
      ctx.state.effects.push({
        id: `eff-${ctx.state.nextObjectNum++}`,
        sourceId: source.cardId,
        description: `${entered.name} has ${keywords.join(' and ')} until ${player.id}'s next turn`,
        targetCardIds: [entered.cardId],
        targetObjectIds: [entered.id],
        kind: 'changeCharacteristics',
        changes: keywords.map((keyword) => ({ op: { layer: 6, addKeyword: keyword } })),
        duration: 'untilNextTurn',
        expires: { kind: 'untilNextTurn', playerId: player.id, setTurn: ctx.state.turnNumber },
        timestamp: ctx.state.nextTimestamp++,
      });
      return;
    }
    case 'moveAnyCountersOnto': {
      const target = permanentWith(ctx, tools.ref(effect.target));
      if (target !== undefined) yield* moveAnyCountersOnto(ctx, source, player, target);
      return;
    }
    case 'opponentsSearchForBoth':
      yield* opponentsSearchForBoth(ctx, source, player, effect);
      return;
    case 'phaseOutUntilSourceLeaves': {
      const target = permanentWith(ctx, tools.ref(effect.target));
      // Already gone: the duration never starts (CR 611.2b).
      const holder = tools.source();
      if (target === undefined || holder === undefined) return;
      phaseOutPermanents(ctx, [target.id], target.controllerId, holder.id);
      return;
    }
    case 'playersMayPutCountersThenHoldOff':
      yield* playersMayPutCountersThenHoldOff(ctx, source, player, effect);
      return;
    case 'putTopFaceDownAs': {
      const owner = livingPlayer(ctx, tools.ref('eventPlayer'));
      if (owner === undefined) return;
      yield* moveObjects(ctx, owner.library.slice(0, effect.count), {
        zone: 'battlefield',
        controllerId: player.id,
        faceDown: true,
        becomes: effect.changes,
      });
      return;
    }
    case 'putTopThenAttachOne':
      yield* putTopThenAttachOne(ctx, source, player, effect, tools);
      return;
    case 'removeAnyCounterThen': {
      const removed = yield* counterToRemove(ctx, source, player, effect.selector);
      if (removed === null) return;
      removeSomeCounters(ctx, removed.permanent, removed.counter, 1);
      yield* tools.run(effect.then);
      return;
    }
    case 'returnExiledToGraveyard':
      yield* moveObjects(
        ctx,
        ctx.state.exile.filter((card) => effect.objectIds.includes(card.id)),
        { zone: 'graveyard' },
      );
      return;
    case 'searchAuraOntoSource':
      yield* searchAuraOntoSource(
        ctx,
        source,
        player,
        tools.source(),
        tools.amount(effect.maxManaValue),
      );
      return;
  }
}
