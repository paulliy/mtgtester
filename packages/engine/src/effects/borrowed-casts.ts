/**
 * Cards cast or played from somewhere other than your hand because an instruction said so: the top
 * of a library (Rashmi, Powerbalance), a graveyard (Sword of Once and Future, Diluvian Primordial),
 * another player's hand (Mindleech Mass), copies of cards made in exile (Spelltwine), and cards
 * exiled with a permission to play them later (Hurl Through Hell, Dire Fleet Daredevil).
 */
import type { ObjectId, OracleId, PlayerId } from '@mtg/shared';

import type { AbilityCost, Effect, ExilePlayTerms } from '../cards/ability';
import { CREATURE_TYPES } from '../cards/creature-types';
import type { CardDefinition } from '../cards/definition';
import { selectMatches, type Selector } from '../cards/selector';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { copyData } from '../state/copy-data';
import {
  moveObject,
  moveObjects,
  movePermanentsTogether,
  newObjectId,
  playerById,
  spellManaValue,
} from '../state/objects';
import {
  cardZoneCandidate,
  findObjectByCardId,
  findPermanent,
  getDefByOracleId,
} from '../state/queries';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';
import { offBattlefieldCandidate } from '../targets/legality';
import { chooseCard } from './choose';
import { computeCharacteristics, matchesSelector } from './continuous';
import { bottomCards, revealCard } from './library-reveal';
import { findCardInAnyGraveyard, type EffectSource } from './resolve';

/** Limits on the spell being cast; both speak of its mana value (CR 202.3). */
export interface CastLimits {
  /** Less than this. */
  below?: number;
  /** Exactly this. */
  equal?: number;
}

const sourceOf = (source: EffectSource) => ({
  cardId: source.cardId,
  controllerId: source.controllerId,
  ...(source.id === undefined ? {} : { objectId: source.id }),
});

const withinLimits =
  (limits: CastLimits) =>
  (definition: CardDefinition): boolean =>
    limits.equal === undefined || spellManaValue(definition, 0) === limits.equal;

/**
 * "You may cast that card without paying its mana cost" about one card, while this ability resolves
 * (CR 608.2g). Whether it was cast: the card is a spell now, no longer where it was.
 */
export function* mayCastFree(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId,
  card: EngineCardObject,
  options: CastLimits & {
    exileInstead?: true;
    mandatory?: true;
    /** Costs paid rather than the mana cost (The Infamous Cruelclaw, Amped Raptor). */
    costs?: (definition: CardDefinition) => readonly AbilityCost[];
    /** Those costs in words: "by discarding a card". */
    costText?: string;
  } = {},
): GameGen<boolean> {
  const below = options.below ?? Infinity;
  const allowed = withinLimits(options);
  if (!freeCardIsCastable(ctx, card, playerId, below, 0, allowed, undefined, options.costs))
    return false;
  const how = options.costText ?? 'without paying its mana cost';
  const chosen =
    options.mandatory === true
      ? card
      : yield* chooseCard(ctx, {
          player: playerId,
          prompt: `${source.name}: you may cast ${card.name} ${how}.`,
          cards: [card],
          type: 'castFree',
          verb: options.costs === undefined ? 'Cast for free' : 'Cast',
          describe: (one) => `Cast ${one.name} ${how}`,
          decline: { type: 'stopCasting', description: "Don't cast it", verb: 'Decline' },
        });
  if (chosen === null) return false;
  yield* resolveFreeCard(
    ctx,
    card,
    playerId,
    below,
    0,
    allowed,
    options.exileInstead,
    undefined,
    options.costs,
  );
  return !zoneHolds(ctx, card);
}

/** Whether this exact card object is still in a library, hand, graveyard or exile. */
function zoneHolds(ctx: GameContext, card: EngineCardObject): boolean {
  return (
    ctx.state.exile.includes(card) ||
    ctx.state.players.some(
      (player) =>
        player.library.includes(card) ||
        player.hand.includes(card) ||
        player.graveyard.includes(card),
    )
  );
}

/** Whether a card shares a creature type with a creature `player` controls (CR 205.3m). */
function sharesTypeWithYourCreature(
  ctx: GameContext,
  card: EngineCardObject,
  player: PlayerId,
): boolean {
  const own = cardZoneCandidate(ctx, card, player).subtypes.filter((type) =>
    CREATURE_TYPES.includes(type),
  );
  return ctx.state.battlefield.some((perm) => {
    if (perm.controllerId !== player) return false;
    const chars = computeCharacteristics(ctx, perm);
    return chars.types.includes('Creature') && own.some((type) => chars.subtypes.includes(type));
  });
}

/**
 * "Reveal the top card of your library. You may cast it without paying its mana cost if …"
 * (Rashmi, Powerbalance, Descendants' Path, Yennett), or a look at it (Planetarium of Wan Shi Tong).
 * Returns whether a card was seen and not cast, which is when "if you don't cast it" applies.
 */
export function* castTopCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'castTopCard' }>,
  limits: CastLimits,
): GameGen<'cast' | 'left' | 'none'> {
  const top = player.library[0];
  // With no card to reveal nothing is cast, so "if you don't cast it, draw a card" still happens.
  if (top === undefined) return effect.optional === true ? 'none' : 'left';
  if (effect.optional === true) {
    const reveal = yield* chooseYes(
      ctx,
      player.id,
      `${source.name}: reveal the top card of your library?`,
      ['Reveal it', "Don't reveal it"],
    );
    if (!reveal) return 'none';
  }
  if (effect.see === 'reveal') revealCard(ctx, player.id, top);
  else {
    // The player sees the card even when it can't be cast (CR 701.20a: the event names no card).
    player.knownLibraryTops = [
      ...(player.knownLibraryTops ?? []).filter((entry) => entry.owner !== player.id),
      { owner: player.id, objectId: top.id },
    ];
    emit(ctx, 'lookAtLibraryTop', { player: player.id, target: player.id }, player.id);
  }
  const eligible =
    (effect.filter === undefined ||
      selectMatches(
        offBattlefieldCandidate(ctx, top, player.id),
        effect.filter,
        sourceOf(source),
      )) &&
    (effect.sharesTypeWithYourCreature !== true || sharesTypeWithYourCreature(ctx, top, player.id));
  if (eligible && (yield* mayCastFree(ctx, source, player.id, top, limits))) return 'cast';
  // Nothing is said about a card that was looked at and not cast: it stays on top.
  if (effect.see === 'look' && !eligible) return 'left';
  if (player.library.includes(top)) {
    if (effect.putIfNotCast === 'hand') yield* moveObject(ctx, top, { zone: 'hand' });
    else if (effect.putIfNotCast === 'libraryBottom')
      yield* moveObject(ctx, top, { zone: 'library', libraryPosition: 'bottom' });
  }
  return 'left';
}

function* chooseYes(
  ctx: GameContext,
  player: PlayerId,
  prompt: string,
  [yes, no]: readonly [string, string],
): GameGen<boolean> {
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
 * "Exile cards from the top of your library until you exile a nonland card. You may cast it … if
 * that spell's mana value is 8 or less. If you don't, put that card into your hand" (Breaching
 * Dragonstorm), "… a legendary nonland card with lesser mana value" (Jodah), and the revealing
 * form, whose cards never leave the library (Treasure Keeper, CR 701.20b).
 */
export function* exileUntilThenCast(
  ctx: GameContext,
  source: EffectSource,
  controllerId: PlayerId,
  ownerId: PlayerId,
  effect: Extract<Effect, { op: 'exileUntilThenCastFree' }>,
  limits: { foundBelow?: number; castBelow?: number },
): GameGen<void> {
  const owner = playerById(ctx, ownerId);
  const isHit = (card: EngineCardObject): boolean => {
    const candidate = offBattlefieldCandidate(ctx, card, ownerId);
    return (
      selectMatches(candidate, effect.until, { cardId: source.cardId, controllerId }) &&
      (candidate.manaValue ?? 0) < (limits.foundBelow ?? Infinity)
    );
  };
  const seen: EngineCardObject[] = [];
  let hit: EngineCardObject | undefined;
  if (effect.reveal === true) {
    for (const card of owner.library) {
      revealCard(ctx, owner.id, card);
      seen.push(card);
      if (isHit(card)) {
        hit = card;
        break;
      }
    }
  } else
    while (hit === undefined) {
      const top = owner.library[0];
      if (top === undefined) break;
      const moved = (yield* moveObject(ctx, top, { zone: 'exile' })) as EngineCardObject | null;
      if (moved === null) break;
      seen.push(moved);
      if (isHit(moved)) hit = moved;
    }
  if (hit !== undefined && zoneHolds(ctx, hit)) {
    const cost = effect.payInstead;
    const cast = yield* mayCastFree(ctx, source, controllerId, hit, {
      ...(limits.castBelow === undefined ? {} : { below: limits.castBelow }),
      ...(cost === undefined
        ? {}
        : {
            costText:
              cost === 'discard'
                ? 'by discarding a card'
                : `by paying ${spellManaValue(getDefByOracleId(ctx, hit.oracleId, hit.name), 0)} {E}`,
            costs: (definition: CardDefinition): AbilityCost[] =>
              cost === 'discard'
                ? [{ kind: 'discardCard' }]
                : [{ kind: 'payEnergy', amount: spellManaValue(definition, 0) }],
          }),
    });
    if (!cast && effect.otherwiseHand === true && zoneHolds(ctx, hit))
      yield* moveObject(ctx, hit, { zone: 'hand' });
  }
  if (effect.restToBottom === true)
    yield* bottomCards(
      ctx,
      seen.filter((card) => zoneHolds(ctx, card) && card.zone !== 'hand'),
    );
}

/** A copy of a card, made in exile (CR 707.12). One that isn't cast ceases to exist (CR 707.12a). */
function copyCardInExile(
  ctx: GameContext,
  player: PlayerId,
  original: EngineCardObject,
  printed: CardDefinition,
): EngineCardObject {
  const objectId = newObjectId(ctx);
  const oracleId = 'card-copy-definition-' + objectId;
  const definition = { ...copyData(printed), oracleId };
  ctx.defs.set(oracleId, definition);
  const card: EngineCardObject = {
    id: objectId,
    cardId: 'card-copy-' + objectId,
    oracleId,
    ownerId: player,
    name: original.name,
    typeLine: original.typeLine,
    oracleText: original.oracleText,
    manaCost: original.manaCost,
    zone: 'exile',
    isToken: false,
    isCommander: false,
    isCardCopy: true,
  };
  // zone-mutation: creates a copy of a card in exile (CR 707.12); nothing moves from another zone
  ctx.state.exile.push(card);
  emit(ctx, 'cardCopied', { name: card.name, cardId: card.cardId, zone: 'exile' }, player);
  return card;
}

/**
 * "Copy that card and you may cast the copy. That copy costs {2} less" (God-Eternal Kefnet): the
 * copy is created in, and cast from, its controller's hand (card ruling).
 */
export function* castCopyOfHandCard(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  original: Extract<Effect, { op: 'castCopyOfDrawnCard' }>['card'],
  costsLess: number,
): GameGen<void> {
  const copy = copyCardInExile(
    ctx,
    player.id,
    original as EngineCardObject,
    getDefByOracleId(ctx, original.oracleId as OracleId, original.name),
  );
  // zone-mutation: the copy is created in hand (CR 707.12), so it never was in exile
  ctx.state.exile.splice(ctx.state.exile.indexOf(copy), 1);
  copy.zone = 'hand';
  copy.castForLess = costsLess;
  // zone-mutation: see above
  player.hand.push(copy);
  const cost = 'itsManaCost' as const;
  if (freeCardIsCastable(ctx, copy, player.id, Infinity, 0, undefined, cost)) {
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: you may cast the copy of ${copy.name} for {${costsLess}} less.`,
      cards: [copy],
      type: 'castFree',
      verb: 'Cast',
      describe: (one) => `Cast the copy of ${one.name}`,
      decline: { type: 'stopCasting', description: "Don't cast it", verb: 'Decline' },
    });
    if (chosen !== null)
      yield* resolveFreeCard(ctx, copy, player.id, Infinity, 0, undefined, undefined, cost);
  }
  // zone-mutation: a copy that isn't cast ceases to exist (CR 707.12a)
  player.hand = player.hand.filter((card) => card !== copy);
}

/** The cards a `castCardCopies` exiles before it copies them, chosen as it resolves. */
function* cardsToCopy(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'castCardCopies' }>,
  targets: readonly (ObjectId | null)[],
): GameGen<EngineCardObject[]> {
  const matching = (owner: EnginePlayerState, filter: Selector): EngineCardObject[] =>
    owner.graveyard.filter((card) =>
      selectMatches(cardZoneCandidate(ctx, card, owner.id), filter, sourceOf(source)),
    );
  if (effect.from === 'targets')
    return targets.flatMap((id) => {
      const card = id === null ? undefined : findCardInAnyGraveyard(ctx, id);
      return card === undefined ? [] : [card];
    });
  const filter = effect.filter as Selector;
  if (effect.from === 'yourGraveyard') return matching(player, filter);
  if (effect.from === 'randomFromYourGraveyard') {
    const cards = matching(player, filter);
    return cards.length === 0 ? [] : [cards[ctx.rng.nextInt(cards.length)] as EngineCardObject];
  }
  // Wildfire Devils: a player at random, who chooses the card.
  const players = ctx.state.players.filter((one) => !one.hasLost);
  const picked = players[ctx.rng.nextInt(players.length)] as EnginePlayerState;
  const card = yield* chooseCard<EngineCardObject>(ctx, {
    player: picked.id,
    prompt: `${source.name}: exile a card from your graveyard.`,
    cards: matching(picked, filter),
    type: 'pickCard',
    verb: 'Exile',
  });
  return card === null ? [] : [card];
}

/**
 * "Exile target instant or sorcery card from a graveyard. Copy that card three times. You may cast
 * the copies without paying their mana costs" (Mnemonic Deluge, Spelltwine, Mizzix's Mastery,
 * Wondrous Crucible). Each copy is cast, onto the stack, before the next is chosen (CR 608.2g).
 */
export function* castCardCopies(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'castCardCopies' }>,
  targets: readonly (ObjectId | null)[],
): GameGen<boolean> {
  const originals = yield* cardsToCopy(ctx, source, player, effect, targets);
  const exiled = (yield* moveObjects(ctx, originals, { zone: 'exile' })).filter(
    (card): card is EngineCardObject => card?.zone === 'exile',
  );
  const copies = exiled.flatMap((card) => {
    const printed = getDefByOracleId(ctx, card.oracleId, card.name);
    return Array.from({ length: effect.copiesEach ?? 1 }, () =>
      copyCardInExile(ctx, player.id, card, printed),
    );
  });
  return yield* castCopies(
    ctx,
    source,
    player,
    copies,
    effect.mandatory === true,
    effect.payingMana,
  );
}

/** Copy each of these exiled cards, then cast any number of the copies (Arcane Bombardment). */
export function* castExiledCopies(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
): GameGen<void> {
  yield* castCopies(
    ctx,
    source,
    player,
    cards.map((card) =>
      copyCardInExile(ctx, player.id, card, getDefByOracleId(ctx, card.oracleId, card.name)),
    ),
    false,
  );
}

/** Offer the copies one after another; whether any was cast. */
function* castCopies(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  copies: readonly EngineCardObject[],
  mandatory: boolean,
  payingMana?: true,
): GameGen<boolean> {
  let cast = false;
  const paid = payingMana === true ? ('itsManaCost' as const) : undefined;
  const how = payingMana === true ? 'by paying its mana cost' : 'without paying its mana cost';
  for (;;) {
    // Copies of one card are alike, so offer only the first of them.
    const eligible = copies.filter(
      (card, index) =>
        ctx.state.exile.includes(card) &&
        freeCardIsCastable(ctx, card, player.id, Infinity, 0, undefined, paid) &&
        !copies
          .slice(0, index)
          .some((other) => other.oracleId === card.oracleId && ctx.state.exile.includes(other)),
    );
    if (eligible.length === 0) return cast;
    const chosen = yield* chooseCard(ctx, {
      player: player.id,
      prompt: mandatory
        ? `${source.name}: choose the next copy to cast ${how}.`
        : `${source.name}: you may cast the copy ${how}.`,
      cards: eligible,
      type: 'castFree',
      verb: payingMana === true ? 'Cast' : 'Cast for free',
      describe: (card) => `Cast the copy of ${card.name} ${how}`,
      ...(mandatory
        ? {}
        : {
            decline: { type: 'stopCasting', description: 'Cast no more copies', verb: 'Done' },
          }),
    });
    if (chosen === null) return cast;
    yield* resolveFreeCard(ctx, chosen, player.id, Infinity, 0, undefined, undefined, paid);
    // A cast that couldn't be completed leaves its copy in exile: don't offer it forever.
    if (ctx.state.exile.includes(chosen)) return cast;
    cast = true;
  }
}

/** Let `player` play an exiled card on these terms (CR 611.2, 118.9). */
export function grantExiledPlay(
  ctx: GameContext,
  player: PlayerId,
  card: EngineCardObject,
  terms: ExilePlayTerms,
): void {
  card.playableUntilEotBy = player;
  if (terms.castOnly === true) card.castOnlyUntilEot = true;
  if (terms.until === 'whileExiled') card.playableWhileExiled = true;
  if (terms.until === 'yourNextEndStep') card.playableUntilEndStepOf = player;
  if (terms.until === 'endOfYourNextTurn')
    card.playableThroughNextTurn = { playerId: player, grantedTurn: ctx.state.turnNumber };
  if (terms.until === 'yourNextTurn')
    card.playableThroughNextTurn = {
      playerId: player,
      grantedTurn: ctx.state.turnNumber,
      onlyThen: true,
    };
  if (terms.free === true || terms.forLife === true) card.playableFree = true;
  if (terms.forLife === true) card.playableForLife = true;
  if (terms.spend === 'anyColor') card.spendAsAnyColorUntilEot = true;
  if (terms.spend === 'anyType') card.spendAsAnyTypeWhileExiled = true;
  // Read only while the card is on the stack, which it reaches as this object's spell.
  if (terms.exileAfter === true) card.exileIfGraveyardFromStack = true;
}

/** "Until your next end step" has ended for every card `player` was let play that way. */
export function endPlayUntilEndStep(ctx: GameContext, player: PlayerId): void {
  for (const card of ctx.state.exile) {
    if (card.playableUntilEndStepOf !== player) continue;
    delete card.playableUntilEndStepOf;
    delete card.playableUntilEotBy;
    delete card.castOnlyUntilEot;
    delete card.playableFree;
    delete card.playableForLife;
    delete card.playableOneOfType;
    delete card.spendAsAnyColorUntilEot;
    delete card.spendAsAnyTypeWhileExiled;
  }
}

/** Exile a permanent, a graveyard card, a group or the card just discarded, then let you play it. */
export function* exileToPlay(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  effect: Extract<Effect, { op: 'exileToPlay' }>,
  found: { target: ObjectId | null; discarded: string | undefined },
): GameGen<void> {
  const moved: (EngineCardObject | null)[] = [];
  if (effect.what === 'each') {
    const group = ctx.state.battlefield.filter((perm) =>
      matchesSelector(ctx, perm, effect.selector as Selector, source),
    );
    const exiled = yield* movePermanentsTogether(ctx, group, { zone: 'exile' });
    moved.push(...(exiled as (EngineCardObject | null)[]));
  } else {
    const object =
      effect.what === 'discarded'
        ? found.discarded === undefined
          ? undefined
          : findObjectByCardId(ctx, found.discarded)
        : found.target === null
          ? undefined
          : (findPermanent(ctx, found.target) ?? findCardInAnyGraveyard(ctx, found.target));
    // "Exile that card from your graveyard": madness or a replacement may have put it elsewhere.
    if (object === undefined || (effect.what === 'discarded' && object.zone !== 'graveyard'))
      return;
    emit(ctx, 'exile', { target: object.name, source: source.name });
    moved.push((yield* moveObject(ctx, object, { zone: 'exile' })) as EngineCardObject | null);
  }
  for (const card of moved)
    if (card !== null && card.zone === 'exile' && !card.isToken)
      grantExiledPlay(ctx, player.id, card, effect);
}

/**
 * "Look at the top X cards of your library. Exile one of those cards and put the rest on the bottom
 * of your library in a random order. You may play the exiled card this turn" (Florian).
 */
export function* exileOneOfTopToPlay(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  count: number,
  exileAll: boolean,
): GameGen<void> {
  const top = player.library.slice(0, Math.max(0, count));
  const looked = exileAll
    ? (yield* moveObjects(ctx, top, { zone: 'exile' })).flatMap((card) =>
        card?.zone === 'exile' ? [card as EngineCardObject] : [],
      )
    : top;
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: exileAll
      ? `${source.name}: choose one of the exiled cards. You may play it this turn.`
      : `${source.name}: choose a card to exile. You may play it this turn.`,
    cards: looked,
    type: 'pickCard',
    verb: exileAll ? 'Choose' : 'Exile',
  });
  if (exileAll) {
    if (chosen !== null) grantExiledPlay(ctx, player.id, chosen, { until: 'endOfTurn' });
    return;
  }
  if (chosen !== null) {
    const moved = (yield* moveObject(ctx, chosen, { zone: 'exile' })) as EngineCardObject | null;
    if (moved?.zone === 'exile') grantExiledPlay(ctx, player.id, moved, { until: 'endOfTurn' });
  }
  yield* bottomCards(
    ctx,
    looked.filter((card) => card !== chosen),
  );
}

/**
 * "You may cast an instant or sorcery spell with mana value 2 or less from your graveyard without
 * paying its mana cost" (Sword of Once and Future), or from the hand you just looked at (Mindleech
 * Mass). The filter and the limit are judged for the face being cast.
 */
export function* castOneFrom(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  cards: readonly EngineCardObject[],
  effect: Pick<Extract<Effect, { op: 'castOneFree' }>, 'filter' | 'exileInstead'>,
  below: number,
): GameGen<void> {
  const allowed =
    (card: EngineCardObject) =>
    (definition: CardDefinition): boolean =>
      effect.filter === undefined ||
      selectMatches(
        cardZoneCandidate(ctx, card, player.id, definition),
        effect.filter,
        sourceOf(source),
      );
  const chosen = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: you may cast one spell without paying its mana cost.`,
    cards: cards.filter((card) =>
      freeCardIsCastable(ctx, card, player.id, below, 0, allowed(card)),
    ),
    type: 'castFree',
    verb: 'Cast for free',
    describe: (card) => `Cast ${card.name} without paying its mana cost`,
    decline: { type: 'decline', description: 'Cast no spell', verb: 'Done' },
  });
  if (chosen !== null)
    yield* resolveFreeCard(ctx, chosen, player.id, below, 0, allowed(chosen), effect.exileInstead);
}

/** Diluvian Primordial: any of the chosen graveyard cards, one after another. */
export function* castChosenFree(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  chosenIds: readonly ObjectId[],
  exileInstead: true | undefined,
): GameGen<void> {
  const left = chosenIds.flatMap((id) => {
    const card = findCardInAnyGraveyard(ctx, id);
    return card === undefined ? [] : [card];
  });
  for (;;) {
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: you may cast these cards without paying their mana costs. Choose one or Done.`,
      cards: left.filter((one) => zoneHolds(ctx, one) && freeCardIsCastable(ctx, one, player.id)),
      type: 'castFree',
      verb: 'Cast for free',
      describe: (one) => `Cast ${one.name} without paying its mana cost`,
      decline: { type: 'stopCasting', description: 'Cast no more spells', verb: 'Done' },
    });
    if (card === null) return;
    yield* resolveFreeCard(ctx, card, player.id, Infinity, 0, undefined, exileInstead);
    left.splice(left.indexOf(card), 1);
  }
}

/** Mission Briefing: a card in your graveyard you may cast this turn, exiled if it would return. */
export function* chooseGraveyardCast(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
  filter: Selector,
): GameGen<void> {
  const card = yield* chooseCard(ctx, {
    player: player.id,
    prompt: `${source.name}: choose a card in your graveyard. You may cast it this turn.`,
    cards: player.graveyard.filter((one) =>
      selectMatches(cardZoneCandidate(ctx, one, player.id), filter, sourceOf(source)),
    ),
    type: 'pickCard',
    verb: 'Choose',
  });
  if (card === null) return;
  (ctx.state.graveyardCastThisTurn ??= {})[card.cardId] = 'exileAfter';
  emit(ctx, 'mayCastThisTurn', { card: card.name, source: source.name });
}
