/**
 * Instructions that total something up over a group: "exile cards until that player has exiled cards
 * with total mana value 20 or greater" (Tasha's Hideous Laughter), join forces (Minds Aglow), and
 * choices of any number of permanents or cards made as the effect resolves.
 */
import type { ObjectId, PlayerId } from '@mtg/shared';
import type { Effect } from '../cards/ability';
import type { Selector } from '../cards/selector';
import { selectMatches } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { canPay, parseManaCost, withX } from '../mana/cost';
import { plainOption, pickOf } from '../present';
import {
  attachPermanent,
  canAttach,
  moveObject,
  moveObjects,
  movePermanentsToGraveyard,
  playerById,
  queueTriggersForEvent,
  spellManaValue,
} from '../state/objects';
import {
  allowanceFor,
  canBeSacrificed,
  cardZoneCandidate,
  effectivePT,
  findPermanent,
  getDefByOracleId,
  isCreaturePermanent,
  lifeBudget,
  manaSourcesFor,
  playersInApnapOrder,
} from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { offBattlefieldCandidate } from '../targets/legality';
import { computeCharacteristics, matchesSelector } from './continuous';
import { revealCard } from './library-reveal';
import { drawCards, gainLife, loseLife, payManaCost, type EffectSource } from './resolve';

/** Cards or permanents picked one at a time until the player stops. */
export function* pickAnyNumber<T extends EngineCardObject | EnginePermanent>(
  ctx: GameContext,
  player: PlayerId,
  eligible: (chosen: readonly T[]) => readonly T[],
  ask: { prompt: string; type: string; verb: string; done: string },
): GameGen<T[]> {
  const chosen: T[] = [];
  for (;;) {
    const pick = yield* chooseCard<T>(ctx, {
      player,
      prompt: `${ask.prompt} (${chosen.length} chosen)`,
      cards: eligible(chosen),
      type: ask.type,
      verb: ask.verb,
      decline: { type: 'done', description: ask.done, verb: 'Done' },
    });
    if (pick === null) return chosen;
    chosen.push(pick);
  }
}

/** The player's own choice among the creatures they control with the least power (Witch-king). */
export function* sacrificeLeastPower(
  ctx: GameContext,
  source: EffectSource,
  playerId: PlayerId | null,
): GameGen<void> {
  if (playerId === null) return;
  const creatures = ctx.state.battlefield.filter(
    (perm) => perm.controllerId === playerId && isCreaturePermanent(ctx, perm),
  );
  const power = new Map(creatures.map((perm) => [perm.id, effectivePT(ctx, perm).power]));
  const least = Math.min(...power.values());
  const weakest = creatures.filter(
    (perm) => power.get(perm.id) === least && canBeSacrificed(ctx, perm),
  );
  const chosen =
    weakest.length <= 1
      ? (weakest[0] ?? null)
      : yield* chooseCard(ctx, {
          player: playerId,
          prompt: `${source.name}: sacrifice a creature with the least power`,
          cards: weakest,
          type: 'sacrifice',
          verb: 'Sacrifice',
        });
  if (chosen !== null) yield* movePermanentsToGraveyard(ctx, [chosen], 'sacrifice');
}

/** Tap any number of untapped permanents you control, together; how many were tapped. */
export function* tapAnyNumber(
  ctx: GameContext,
  source: EffectSource,
  selector: Selector,
): GameGen<readonly EnginePermanent[]> {
  const candidates = ctx.state.battlefield.filter(
    (perm) => !perm.tapped && matchesSelector(ctx, perm, selector, source),
  );
  const chosen = yield* pickAnyNumber(
    ctx,
    source.controllerId,
    (taken: readonly EnginePermanent[]) => candidates.filter((perm) => !taken.includes(perm)),
    {
      prompt: `${source.name}: tap any number of permanents`,
      type: 'tapPermanent',
      verb: 'Tap',
      done: 'Tap no more',
    },
  );
  for (const perm of chosen) perm.tapped = true;
  if (chosen.length > 0)
    queueTriggersForEvent(
      ctx,
      'becomesTapped',
      chosen.map((permanent) => ({ permanent })),
    );
  return chosen;
}

/** "Attach any number of Equipment you control to target creature you control" (Beatrix). */
export function* attachAnyNumberTo(
  ctx: GameContext,
  source: EffectSource,
  selector: Selector,
  hostId: ObjectId | null,
): GameGen<void> {
  const host = hostId === null ? undefined : findPermanent(ctx, hostId);
  if (host === undefined) return;
  const candidates = ctx.state.battlefield.filter(
    (perm) =>
      perm.attachedTo !== host.id &&
      matchesSelector(ctx, perm, selector, source) &&
      canAttach(ctx, perm, host),
  );
  const chosen = yield* pickAnyNumber(
    ctx,
    source.controllerId,
    (taken: readonly EnginePermanent[]) => candidates.filter((perm) => !taken.includes(perm)),
    {
      prompt: `${source.name}: attach any number of Equipment to ${host.name}`,
      type: 'attachEquipment',
      verb: 'Attach',
      done: 'Attach no more',
    },
  );
  for (const equipment of chosen)
    if (canAttach(ctx, equipment, host)) attachPermanent(ctx, equipment, host);
}

/** Each opponent exiles from the top one card at a time until the total is reached. */
export function* opponentsExileUntilTotal(
  ctx: GameContext,
  source: EffectSource,
  total: number,
): GameGen<void> {
  for (const player of playersInApnapOrder(ctx)) {
    if (player.id === source.controllerId) continue;
    let exiled = 0;
    while (exiled < total) {
      const top = player.library[0];
      if (top === undefined) break;
      exiled += spellManaValue(getDefByOracleId(ctx, top.oracleId, top.name), undefined);
      const moved = yield* moveObject(ctx, top, { zone: 'exile' });
      if (moved === null && player.library[0] === top) break;
    }
  }
}

const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' } as const;
type ColorLetter = keyof typeof COLOR_NAMES;

/** Every color is chosen before anything is exiled, and it is all exiled at once. */
export function* exileAllButChosenColors(ctx: GameContext, source: EffectSource): GameGen<void> {
  const letters = Object.keys(COLOR_NAMES) as ColorLetter[];
  const kept = new Map<PlayerId, ColorLetter>();
  for (const player of playersInApnapOrder(ctx)) {
    const outcome = yield {
      decisionType: 'general',
      player: player.id,
      prompt: `${source.name}: choose a color. Your permanents of other colors are exiled.`,
      options: letters.map((letter) =>
        plainOption({
          type: 'chooseColor',
          description: COLOR_NAMES[letter],
          verb: COLOR_NAMES[letter],
        }),
      ),
    };
    kept.set(player.id, letters[outcome.index] ?? 'W');
  }
  const gone = ctx.state.battlefield.filter((perm) => {
    const { colors } = computeCharacteristics(ctx, perm);
    return colors.some((color) => color !== kept.get(perm.controllerId));
  });
  yield* moveObjects(ctx, gone, { zone: 'exile' });
}

/** Cards of the controller's graveyard, chosen now and put onto the battlefield together. */
export function* returnFromGraveyard(
  ctx: GameContext,
  source: EffectSource,
  effect: Extract<Effect, { op: 'returnFromGraveyard' }>,
  count: number | undefined,
): GameGen<void> {
  const player = playerById(ctx, source.controllerId);
  const cards = player.graveyard.filter((card) =>
    selectMatches(cardZoneCandidate(ctx, card, card.ownerId), effect.filter, {
      cardId: source.cardId,
      controllerId: source.controllerId,
    }),
  );
  let chosen: EngineCardObject[] = [];
  if (count === undefined)
    chosen = yield* pickAnyNumber(
      ctx,
      player.id,
      (taken: readonly EngineCardObject[]) =>
        cards.filter(
          (card) =>
            !taken.includes(card) &&
            (effect.differentNames !== true || taken.every((other) => other.name !== card.name)),
        ),
      {
        prompt: `${source.name}: return any number of cards from your graveyard to the battlefield`,
        type: 'chooseCard',
        verb: 'Return',
        done: 'Return no more',
      },
    );
  else if (cards.length <= count) chosen = cards;
  else
    while (chosen.length < count) {
      const card = yield* chooseCard(ctx, {
        player: player.id,
        prompt: `${source.name}: return a card from your graveyard to the battlefield${pickOf(chosen.length, count)}`,
        cards: cards.filter((candidate) => !chosen.includes(candidate)),
        type: 'chooseCard',
        verb: 'Return',
      });
      if (card === null) break;
      chosen.push(card);
    }
  yield* moveObjects(ctx, chosen, { zone: 'battlefield', controllerId: player.id });
}

/**
 * Doomsday: the cards kept come from the library and the graveyard together, and everything else
 * there is exiled. The first card chosen ends up on top.
 */
export function* keepCardsOnLibrary(
  ctx: GameContext,
  source: EffectSource,
  count: number,
): GameGen<void> {
  const player = playerById(ctx, source.controllerId);
  const kept: EngineCardObject[] = [];
  while (kept.length < count) {
    const pool = [...player.graveyard, ...player.library].filter((card) => !kept.includes(card));
    const card = yield* chooseCard(ctx, {
      player: player.id,
      prompt: `${source.name}: choose the card to go ${kept.length === 0 ? 'on top' : `at number ${kept.length + 1}`} of your library`,
      cards: pool,
      type: 'chooseCard',
      verb: 'Choose',
    });
    if (card === null) break;
    kept.push(card);
  }
  yield* moveObjects(
    ctx,
    [...player.library, ...player.graveyard].filter((card) => !kept.includes(card)),
    { zone: 'exile' },
  );
  for (const card of [...kept].reverse()) {
    if (card.zone === 'graveyard') yield* moveObject(ctx, card, { zone: 'library' });
    const at = player.library.findIndex((candidate) => candidate.cardId === card.cardId);
    if (at > 0) player.library.unshift(...player.library.splice(at, 1));
  }
}

/** Join forces: what one player pays of "any amount of mana", 0 included. */
export function* paysAnyAmount(
  ctx: GameContext,
  source: EffectSource,
  player: EnginePlayerState,
): GameGen<number> {
  if (player.hasLost) return 0;
  const { cost } = parseManaCost('{X}' as never);
  if (cost === null) return 0;
  const mana = manaSourcesFor(ctx, player.id);
  const allows = allowanceFor(ctx, player.id, { kind: 'other' });
  const life = lifeBudget(ctx, player);
  const payable = [0];
  while (canPay(withX(cost, payable.length), player.manaEntries, mana, allows, life))
    payable.push(payable.length);
  if (payable.length === 1) return 0;
  const outcome = yield {
    decisionType: 'general',
    player: player.id,
    prompt: `${source.name}: pay any amount of mana?`,
    options: payable.map((x) =>
      x === 0
        ? plainOption({ type: 'decline', description: "Don't pay", verb: 'Decline' })
        : { type: 'payX', description: `Pay {${x}}` },
    ),
  };
  const paid = payable[outcome.index] ?? 0;
  if (paid > 0) yield* payManaCost(ctx, player, withX(cost, paid));
  return paid;
}

/** Sapling of Colfenor: the numbers are the revealed card's, before it moves. */
export function* revealCreatureForLife(ctx: GameContext, source: EffectSource): GameGen<void> {
  const player = playerById(ctx, source.controllerId);
  const top = player.library[0];
  if (top === undefined) return;
  revealCard(ctx, player.id, top);
  // A "*" is worked out in the library too (CR 604.3).
  const candidate = offBattlefieldCandidate(ctx, top, player.id);
  if (!candidate.types.includes('Creature')) return;
  yield* gainLife(ctx, player, Math.max(0, candidate.toughness ?? 0));
  const lost = Math.max(0, candidate.power ?? 0);
  if (lost > 0) loseLife(ctx, player, lost);
  yield* moveObject(ctx, top, { zone: 'hand' });
}

/** Hex Magic: the cards stay playable until the end of your next turn. */
export function* exileHandThenDraw(ctx: GameContext, source: EffectSource): GameGen<void> {
  const player = playerById(ctx, source.controllerId);
  const hand = [...player.hand];
  const exiled = yield* moveObjects(ctx, hand, { zone: 'exile' });
  for (const card of exiled) {
    if (card?.zone !== 'exile') continue;
    const object = card as EngineCardObject;
    object.playableUntilEotBy = player.id;
    object.playableThroughNextTurn = { playerId: player.id, grantedTurn: ctx.state.turnNumber };
  }
  emit(ctx, 'exile', { target: `${hand.length} cards`, source: source.name }, player.id);
  yield* drawCards(ctx, player, hand.length);
}
