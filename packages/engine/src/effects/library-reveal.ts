import type { Color, PlayerId } from '@mtg/shared';
import { computeTargetOptions } from '../actions/legal';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { Effect } from '../cards/ability';
import type { CardDefinition } from '../cards/definition';
import { ofColor, selectMatches, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { cardOption, plainOption } from '../present';
import { chooseCard } from './choose';
import { emit } from '../log/log';
import { moveObject, spellManaValue, playerById } from '../state/objects';
import { getDefByOracleId, hasProtectionFrom, playersInApnapOrder } from '../state/queries';
import type { EngineCardObject, GameContext } from '../state/types';
import { offBattlefieldCandidate } from '../targets/legality';
import type { EffectSource } from './resolve';

/**
 * Randomize a set of cards onto the bottoms of their libraries.
 *
 * A card already in a library stays the same zone object and only participates in an in-zone
 * reorder. A card in exile changes zones through `moveObject`, which creates its new library
 * object and honors replacements. Membership checks use exact object identity throughout; a
 * later incarnation of the same physical card is never swept into this operation.
 */
export function* bottomCards(ctx: GameContext, cards: readonly EngineCardObject[]): GameGen<void> {
  const unique = [...new Set(cards)];
  const inLibraries = new Map<PlayerId, EngineCardObject[]>();
  const inExile: EngineCardObject[] = [];

  for (const card of unique) {
    if (ctx.state.exile.includes(card) && card.zone === 'exile') {
      inExile.push(card);
      continue;
    }
    const owner = ctx.state.players.find(
      (player) => player.library.includes(card) && card.zone === 'library',
    );
    if (owner === undefined) continue;
    const group = inLibraries.get(owner.id) ?? [];
    group.push(card);
    inLibraries.set(owner.id, group);
  }

  for (const [ownerId, group] of inLibraries) {
    const library = playerById(ctx, ownerId).library;
    const members = new Set(group);
    const current = group.filter((card) => library.includes(card));
    ctx.rng.shuffle(current);
    // zone-mutation: reorders the library in place: the revealed cards go back to its bottom, and nothing changes zone
    playerById(ctx, ownerId).library = library.filter((card) => !members.has(card));
    playerById(ctx, ownerId).library.push(...current);
  }

  ctx.rng.shuffle(inExile);
  for (const card of inExile) {
    if (!ctx.state.exile.includes(card) || card.zone !== 'exile') continue;
    yield* moveObject(ctx, card, { zone: 'library', libraryPosition: 'bottom' });
  }
}

export function revealCard(ctx: GameContext, playerId: PlayerId, card: EngineCardObject): void {
  emit(
    ctx,
    'revealCard',
    { player: playerId, cardId: card.cardId, name: card.name, revealed: true },
    playerId,
  );
}

/**
 * Reveal cards from the top of a player's library, one at a time, until `wanted` of them match or
 * the library runs out (CR 701.20). Nothing changes zone: a revealed card stays in the library
 * until the effect moves it.
 */
export function revealFromTopUntil(
  ctx: GameContext,
  playerId: PlayerId,
  wanted: number,
  matches: (card: EngineCardObject) => boolean,
): { hits: EngineCardObject[]; rest: EngineCardObject[] } {
  const hits: EngineCardObject[] = [];
  const rest: EngineCardObject[] = [];
  for (const card of playerById(ctx, playerId).library) {
    if (hits.length >= wanted) break;
    revealCard(ctx, playerId, card);
    (matches(card) ? hits : rest).push(card);
  }
  return { hits, rest };
}

/**
 * "Reveal the top ten cards of your library. Put a creature card from among them onto the
 * battlefield with three +1/+1 counters on it. It gains hexproof until your next turn"
 * (Undercity's Throne of the Dead Three). The put isn't optional while a card matches, and the
 * other cards stay in the library for the shuffle that follows.
 */
export function* revealTopPutOntoBattlefield(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  effect: Extract<Effect, { op: 'revealTopPutOntoBattlefield' }>,
): GameGen<void> {
  const revealed = playerById(ctx, controllerId).library.slice(0, effect.count);
  for (const card of revealed) revealCard(ctx, controllerId, card);
  const chosen = yield* chooseCard(ctx, {
    player: controllerId,
    prompt: `${source.name}: choose a card to put onto the battlefield.`,
    cards: revealed.filter((card) =>
      selectMatches(offBattlefieldCandidate(ctx, card, controllerId), effect.filter, {
        cardId: source.cardId,
        controllerId,
      }),
    ),
    type: 'putFromTop',
    verb: 'Put onto the battlefield',
  });
  if (chosen === null) return;
  const moved = yield* moveObject(ctx, chosen, {
    zone: 'battlefield',
    controllerId,
    ...(effect.withCounters === undefined ? {} : { withCounters: effect.withCounters }),
  });
  if (moved?.zone !== 'battlefield' || effect.keywordUntilYourNextTurn === undefined) return;
  ctx.state.effects.push({
    id: `eff-${ctx.state.nextObjectNum++}`,
    sourceId: source.cardId,
    description: `${moved.name} has ${effect.keywordUntilYourNextTurn} until ${controllerId}'s next turn`,
    targetCardIds: [moved.cardId],
    targetObjectIds: [moved.id],
    kind: 'changeCharacteristics',
    changes: [{ op: { layer: 6, addKeyword: effect.keywordUntilYourNextTurn } }],
    duration: 'untilNextTurn',
    expires: {
      kind: 'untilNextTurn',
      playerId: controllerId,
      setTurn: ctx.state.turnNumber,
    },
    timestamp: ctx.state.nextTimestamp++,
  });
}

function cardDefinition(ctx: GameContext, card: EngineCardObject): CardDefinition {
  return getDefByOracleId(ctx, card.oracleId, card.name);
}

function mayCastDiscoverHit(maximum: number) {
  return (definition: CardDefinition): boolean =>
    !definition.types.includes('Land') && spellManaValue(definition, 0) <= maximum;
}

/**
 * Reveal until the first Aura, revealing every card encountered.
 *
 * The Aura can be put onto the battlefield only when the current battlefield has a legal
 * enchantment host. If there is no such host, the Aura goes to hand; otherwise the controller
 * chooses between battlefield and hand. All other revealed cards are randomized onto the
 * library bottom without changing zones.
 */
export function* revealUntilAura(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
): GameGen<void> {
  const player = playerById(ctx, controllerId);
  const revealed: EngineCardObject[] = [];
  let aura: EngineCardObject | undefined;

  while (revealed.length < player.library.length) {
    const card = player.library[revealed.length];
    if (card === undefined) break;
    revealCard(ctx, controllerId, card);
    revealed.push(card);
    if (cardDefinition(ctx, card).subtypes.includes('Aura')) {
      aura = card;
      break;
    }
  }

  if (aura === undefined) {
    yield* bottomCards(ctx, revealed);
    return;
  }

  const definition = cardDefinition(ctx, aura);
  const enchant = definition.spellAbility?.targets[0];
  const hosts =
    enchant === undefined
      ? []
      : computeTargetOptions(
          ctx,
          enchant,
          controllerId,
          undefined,
          undefined,
          undefined,
          aura.cardId,
          false,
        ).filter((id) => {
          const host = ctx.state.battlefield.find((permanent) => permanent.id === id);
          return host === undefined || !hasProtectionFrom(ctx, host, definition);
        });
  let destination: 'battlefield' | 'hand' = 'hand';
  if (hosts.length > 0) {
    const outcome = yield {
      decisionType: 'general' as const,
      player: controllerId,
      prompt: `${source.name}: you may put ${aura.name} onto the battlefield. Otherwise, put it into your hand.`,
      options: [
        cardOption(ctx, aura, {
          viewerId: controllerId,
          type: 'putAuraOntoBattlefield',
          description: `Put ${aura.name} onto the battlefield`,
          verb: 'Put onto battlefield',
        }),
        cardOption(ctx, aura, {
          viewerId: controllerId,
          type: 'putAuraIntoHand',
          description: `Put ${aura.name} into your hand`,
          verb: 'Put into hand',
        }),
      ],
    };
    destination = outcome.index === 0 ? 'battlefield' : 'hand';
  }

  if (destination === 'battlefield') {
    const moved = yield* moveObject(ctx, aura, { zone: 'battlefield', controllerId });
    if (moved === null && player.library.includes(aura)) {
      yield* moveObject(ctx, aura, { zone: 'hand' });
    }
  } else {
    yield* moveObject(ctx, aura, { zone: 'hand' });
  }
  yield* bottomCards(
    ctx,
    revealed.filter((card) => card !== aura),
  );
}

/**
 * Discover a maximum mana value from the controller's library.
 *
 * Cards are exiled one at a time until the first nonland card with mana value at most
 * `maximum`. The controller may cast that hit for free if a legal selected spell face also
 * meets the same bound; otherwise the hit must go to hand. Remaining encountered cards that
 * are still in exile are randomized onto their owner's library bottoms.
 */
export function* discover(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  maximum: number,
): GameGen<number | undefined> {
  const player = playerById(ctx, controllerId);
  const exiled: EngineCardObject[] = [];
  let hitManaValue: number | undefined;
  let hit: EngineCardObject | undefined;

  while (player.library.length > 0) {
    const top = player.library[0];
    if (top === undefined) break;
    const moved = (yield* moveObject(ctx, top, { zone: 'exile' })) as EngineCardObject | null;
    if (moved === null) break;
    exiled.push(moved);
    const definition = cardDefinition(ctx, moved);
    if (!definition.types.includes('Land') && spellManaValue(definition, 0) <= maximum) {
      hit = moved;
      hitManaValue = spellManaValue(definition, 0);
      break;
    }
  }

  if (hit !== undefined) {
    const allowed = mayCastDiscoverHit(maximum);
    if (freeCardIsCastable(ctx, hit, controllerId, Infinity, 0, allowed)) {
      const outcome = yield {
        decisionType: 'general' as const,
        player: controllerId,
        prompt: `${source.name}: you may cast ${hit.name} without paying its mana cost.`,
        options: [
          cardOption(ctx, hit, {
            viewerId: controllerId,
            type: 'castFree',
            description: `Cast ${hit.name} without paying its mana cost`,
            verb: 'Cast for free',
          }),
          plainOption({
            type: 'decline',
            description: `Put ${hit.name} into your hand`,
            verb: 'Put into hand',
            role: 'decline',
          }),
        ],
      };
      if (outcome.index === 0) {
        yield* resolveFreeCard(ctx, hit, controllerId, Infinity, 0, allowed);
      } else {
        yield* moveObject(ctx, hit, { zone: 'hand' });
      }
    } else {
      yield* moveObject(ctx, hit, { zone: 'hand' });
    }
  }

  yield* bottomCards(
    ctx,
    exiled.filter((card) => card !== hit),
  );
  return hitManaValue;
}

/**
 * Resolve Etali's enter trigger for every living player in APNAP order.
 *
 * Each player exiles cards from their own library until their first nonland card, and all
 * players finish before the controller is offered any casts. The controller may cast any
 * number of still-exiled hits in a chosen order, stopping at any time. Lands and uncast hits
 * remain exiled.
 */
/**
 * Exile cards from the top of `ownerId`'s library until one matches `until`, then `controllerId`
 * may cast that card without paying its mana cost. `restToBottom`: what wasn't cast goes to the
 * bottom of that library in a random order.
 */
export function* exileUntilThenCastFree(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  ownerId: PlayerId,
  until: Selector,
  restToBottom: boolean,
): GameGen<void> {
  const owner = playerById(ctx, ownerId);
  const exiled: EngineCardObject[] = [];
  let hit: EngineCardObject | undefined;
  while (hit === undefined) {
    const top = owner.library[0];
    if (top === undefined) break;
    const moved = (yield* moveObject(ctx, top, { zone: 'exile' })) as EngineCardObject | null;
    if (moved === null) break;
    exiled.push(moved);
    if (
      selectMatches(offBattlefieldCandidate(ctx, moved, ownerId), until, {
        cardId: source.cardId,
        controllerId,
      })
    )
      hit = moved;
  }
  if (
    hit !== undefined &&
    ctx.state.exile.includes(hit) &&
    freeCardIsCastable(ctx, hit, controllerId)
  ) {
    const chosen = yield* chooseCard(ctx, {
      player: controllerId,
      cards: [hit],
      type: 'castFree',
      verb: 'Cast for free',
      describe: (card) => `Cast ${card.name} without paying its mana cost`,
      prompt: `${source.name}: you may cast ${hit.name} without paying its mana cost.`,
      decline: { type: 'stopCasting', description: "Don't cast it", verb: 'Decline' },
    });
    if (chosen !== null) yield* resolveFreeCard(ctx, chosen, controllerId);
  }
  if (restToBottom)
    yield* bottomCards(
      ctx,
      exiled.filter((card) => ctx.state.exile.includes(card)),
    );
}

export function* exileEachUntilNonlandAndCast(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  opponentsOnly = false,
): GameGen<void> {
  const hits: EngineCardObject[] = [];

  for (const player of playersInApnapOrder(ctx)) {
    if (opponentsOnly && player.id === controllerId) continue;
    while (player.library.length > 0) {
      const top = player.library[0];
      if (top === undefined) break;
      const moved = (yield* moveObject(ctx, top, { zone: 'exile' })) as EngineCardObject | null;
      if (moved === null) break;
      if (cardDefinition(ctx, moved).types.includes('Land')) continue;
      hits.push(moved);
      break;
    }
  }

  for (;;) {
    const castable = hits.filter(
      (card) => ctx.state.exile.includes(card) && freeCardIsCastable(ctx, card, controllerId),
    );
    if (castable.length === 0) return;
    const chosen = yield* chooseCard(ctx, {
      player: controllerId,
      cards: castable,
      type: 'castFree',
      verb: 'Cast for free',
      describe: (card) => `Cast ${card.name} without paying its mana cost`,
      prompt: `${source.name}: you may cast a card exiled this way without paying its mana cost.`,
      decline: { type: 'stopCasting', description: 'Stop casting cards', verb: 'Stop' },
    });
    if (chosen === null) return;
    yield* resolveFreeCard(ctx, chosen, controllerId);
  }
}

/**
 * Reveal the top card. Put a creature onto the battlefield; otherwise the controller may
 * randomize it to the library bottom or leave it on top. This operation never draws.
 */
export function* revealCreatureOrBottom(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
): GameGen<void> {
  const player = playerById(ctx, controllerId);
  const top = player.library[0];
  if (top === undefined) return;
  revealCard(ctx, controllerId, top);
  if (cardDefinition(ctx, top).types.includes('Creature')) {
    yield* moveObject(ctx, top, { zone: 'battlefield', controllerId });
    return;
  }

  const outcome = yield {
    decisionType: 'general' as const,
    player: controllerId,
    prompt: `${source.name}: you may put ${top.name} on the bottom of your library.`,
    options: [
      plainOption({
        type: 'bottom',
        description: `Put ${top.name} on the bottom`,
        verb: 'Put on bottom',
      }),
      plainOption({
        type: 'keepTop',
        description: `Leave ${top.name} on top`,
        verb: 'Keep on top',
        role: 'decline',
      }),
    ],
  };
  if (outcome.index === 0) yield* bottomCards(ctx, [top]);
}

/**
 * "Look at the top X cards of your library. You may cast a spell with mana value N or less from
 * among them without paying its mana cost. Put the rest on the bottom … in a random order"
 * (Perception Bobblehead). The rest move once the spell is on the stack (CR 608.2g).
 */
export function* lookAtTopCastOneFree(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  count: number,
  manaValueAtMost: number,
): GameGen<void> {
  const looked = playerById(ctx, controllerId).library.slice(0, count);
  const castable = looked.filter((card) =>
    freeCardIsCastable(ctx, card, controllerId, manaValueAtMost + 1),
  );
  const chosen = yield* chooseCard(ctx, {
    player: controllerId,
    cards: castable,
    type: 'castFree',
    verb: 'Cast for free',
    describe: (card) => `Cast ${card.name} without paying its mana cost`,
    prompt: `${source.name}: you may cast a spell with mana value ${manaValueAtMost} or less from among the cards you looked at.`,
    decline: { type: 'stopCasting', description: "Don't cast a spell", verb: 'Decline' },
  });
  if (chosen !== null) yield* resolveFreeCard(ctx, chosen, controllerId, manaValueAtMost + 1);
  yield* bottomCards(
    ctx,
    looked.filter((card) => card !== chosen),
  );
}

/**
 * Ripple N (CR 702.60a), for a spell named `name`. A split card has both halves' names (CR 709.4a);
 * any other card has only its front face's off the stack. Returns the revealed cards still in the
 * library, which go to its bottom.
 */
export function* resolveRipple(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  count: number,
  name: string,
): GameGen<EngineCardObject[]> {
  const player = playerById(ctx, controllerId);
  if (player.library.length === 0) return [];
  const decision = yield {
    decisionType: 'general',
    player: controllerId,
    prompt: `${source.name}: reveal the top ${count} cards of your library?`,
    options: [
      plainOption({
        type: 'accept',
        description: `Reveal the top ${count} cards`,
        verb: 'Reveal',
        role: 'affirm',
      }),
      plainOption({
        type: 'decline',
        description: "Don't reveal them",
        verb: 'Decline',
        role: 'decline',
      }),
    ],
  };
  if (decision.index !== 0) return [];
  const revealed = player.library.slice(0, count);
  for (const card of revealed)
    emit(ctx, 'revealCard', { player: controllerId, name: card.name }, controllerId);
  const spellNames = name.split(' // ');
  const namedAlike = (card: EngineCardObject): boolean => {
    const faces = card.name.split(' // ');
    const split = getDefByOracleId(ctx, card.oracleId, card.name).alternativeCasts?.some(
      (alternative) => alternative.kind === 'split',
    );
    return (split === true ? faces : faces.slice(0, 1)).some((face) => spellNames.includes(face));
  };
  for (;;) {
    const castable = revealed.filter(
      (card) =>
        player.library.includes(card) &&
        namedAlike(card) &&
        freeCardIsCastable(ctx, card, controllerId),
    );
    const chosen = yield* chooseCard(ctx, {
      player: controllerId,
      cards: castable,
      type: 'castFree',
      verb: 'Cast for free',
      describe: (card) => `Cast ${card.name} without paying its mana cost`,
      prompt: `${source.name}: you may cast the revealed cards with the same name.`,
      decline: { type: 'stopCasting', description: 'Cast no more of them', verb: 'Done' },
    });
    if (chosen === null) break;
    yield* resolveFreeCard(ctx, chosen, controllerId);
    // A cast that couldn't be finished would be offered forever.
    if (player.library.includes(chosen)) break;
  }
  return revealed.filter((card) => player.library.includes(card));
}

/** "Target opponent exiles the top X cards of their library": the cards of one color among them. */
export function* exileTopCountingColor(
  ctx: GameContext,
  controllerId: PlayerId,
  ownerId: PlayerId,
  count: number,
  color: Color,
): GameGen<number> {
  let matching = 0;
  for (const card of playerById(ctx, ownerId).library.slice(0, count)) {
    // The card's own color counts, wherever a replacement sends it (CR 608.2h).
    const isColor = selectMatches(offBattlefieldCandidate(ctx, card, ownerId), ofColor(color), {
      cardId: '',
      controllerId,
    });
    const moved = yield* moveObject(ctx, card, { zone: 'exile' });
    if (moved?.zone !== 'exile') continue;
    emit(ctx, 'exile', { player: ownerId, name: card.name, cardId: card.cardId }, ownerId);
    if (isColor) matching += 1;
  }
  return matching;
}
