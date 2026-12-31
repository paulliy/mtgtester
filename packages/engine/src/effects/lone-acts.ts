/**
 * Whole instructions of single cards about one object: a permanent put just beneath the top of a
 * library (Underdark Rift), what a sacrificed creature hands on (Zack Fair), a creature that comes
 * back now or later (Gilraen), a card revealed from hand or library (Eladamri), a card cast from
 * the graveyard for its cost (Conduit of Worlds), and craft's return from exile.
 */
import type { Effect } from '../cards/ability';
import { freeCardIsCastable, resolveFreeCard } from '../casting/free';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { cardOption, plainOption } from '../present';
import { attachPermanent, canAttach, moveObject } from '../state/objects';
import { cardZoneCandidate, getDefByOracleId } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { chooseCard } from './choose';
import { addCounterPlacements, type EffectSource } from './resolve';

/**
 * "Put … into its owner's library just beneath the top X cards of that library" (Underdark Rift):
 * with fewer cards than that, it goes on the bottom.
 */
export function* putBeneathLibraryTop(
  ctx: GameContext,
  source: EffectSource,
  target: EnginePermanent,
  above: number,
): GameGen<void> {
  emit(ctx, 'putIntoLibrary', { target: target.name, source: source.name });
  yield* moveObject(ctx, target, { zone: 'library', libraryCardsAbove: above });
}

/**
 * "Put ~'s counters on that creature and attach an Equipment that was attached to ~ to that
 * creature" (Zack Fair): the counters and Equipment it last had on the battlefield (CR 608.2h).
 */
export function* passOnCountersAndEquipment(
  ctx: GameContext,
  source: EffectSource,
  controllerId: string,
  target: EnginePermanent,
): GameGen<void> {
  const facts = source.lastKnownFacts;
  if (facts === undefined) return;
  yield* addCounterPlacements(
    ctx,
    source,
    Object.entries(facts.counters).map(([counter, count]) => ({
      perm: target,
      counter,
      count,
      placingPlayerId: source.controllerId,
    })),
  );
  const equipment = ctx.state.battlefield.filter(
    (perm) =>
      facts.attachedEquipmentIds?.includes(perm.id) === true && canAttach(ctx, perm, target),
  );
  const chosen = yield* chooseCard(ctx, {
    player: controllerId,
    prompt: `${source.name}: choose an Equipment to attach to ${target.name}`,
    cards: equipment,
    type: 'attach',
    verb: 'Attach',
  });
  if (chosen !== null) attachPermanent(ctx, chosen, target);
}

/**
 * "Exile another target creature you control. You may return that card to the battlefield under its
 * owner's control. If you don't, at the beginning of the next end step, return that card … with a
 * vigilance counter and a lifelink counter on it" (Gilraen).
 */
export function* exileThenReturnNowOrLater(
  ctx: GameContext,
  source: EffectSource,
  controllerId: string,
  target: EnginePermanent,
  laterCounters: readonly string[],
): GameGen<void> {
  const moved = yield* moveObject(ctx, target, { zone: 'exile' });
  const card =
    moved?.zone === 'exile'
      ? ctx.state.exile.find((candidate) => candidate.id === moved.id)
      : undefined;
  if (card === undefined) return;
  const outcome = yield {
    decisionType: 'general',
    player: controllerId,
    prompt: `${source.name}: return ${card.name} to the battlefield now?`,
    options: [
      plainOption({
        type: 'returnToBattlefield',
        description: `Return ${card.name} now`,
        verb: 'Return now',
      }),
      plainOption({
        type: 'decline',
        description: `Return it at the next end step with ${laterCounters.join(' and ')} counters`,
        verb: 'Return later',
        role: 'decline',
      }),
    ],
  };
  if (outcome.index === 0) {
    yield* moveObject(ctx, card, { zone: 'battlefield', controllerId: card.ownerId });
    return;
  }
  ctx.state.delayedTriggers.push({
    id: `dt-${ctx.state.nextObjectNum++}`,
    sourceCardId: source.cardId,
    sourceOracleId: source.oracleId as never,
    controllerId: source.controllerId,
    when: 'endStep',
    ability: {
      kind: 'triggered',
      targets: [],
      effects: [
        { op: 'returnExiledCards', objectIds: [card.id], withCounters: [...laterCounters] },
      ],
      description: `${source.name}: return ${card.name} to the battlefield`,
    },
    expiry: 'onFire',
  });
}

/**
 * "Reveal a card from your hand or the top card of your library. If you reveal a creature card this
 * way, put it onto the battlefield" (Eladamri). Any other card stays where it is.
 */
export function* revealOneToBattlefield(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: Extract<Effect, { op: 'revealOneToBattlefield' }>,
): GameGen<void> {
  const top = controller.library[0];
  const cards: EngineCardObject[] = [...controller.hand];
  if (cards.length === 0 && top === undefined) return;
  const outcome = yield {
    decisionType: 'general',
    player: controller.id,
    prompt: `${source.name}: reveal a card from your hand or the top card of your library.`,
    options: [
      ...(top === undefined
        ? []
        : [
            plainOption({
              type: 'revealTop',
              description: 'Reveal the top card of your library',
              verb: 'Reveal top card',
            }),
          ]),
      ...cards.map((card) =>
        cardOption(ctx, card, {
          viewerId: controller.id,
          type: 'revealCard',
          description: `Reveal ${card.name} from your hand`,
          verb: 'Reveal',
        }),
      ),
    ],
  };
  const revealed = [...(top === undefined ? [] : [top]), ...cards][outcome.index];
  if (revealed === undefined) return;
  emit(ctx, 'revealCard', { player: controller.id, name: revealed.name });
  const matches = cardZoneCandidate(ctx, revealed, controller.id).types.includes(effect.cardType);
  if (matches)
    yield* moveObject(ctx, revealed, { zone: 'battlefield', controllerId: controller.id });
}

/**
 * "If you haven't cast a spell this turn, you may cast that card. If you do, you can't cast
 * additional spells this turn" (Conduit of Worlds). The spell is cast as the ability resolves, so
 * its timing doesn't matter (CR 608.2g), and its mana cost is paid.
 */
export function* castFromGraveyardAsOnlySpell(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  targetId: string | null,
): GameGen<void> {
  const card = controller.graveyard.find((candidate) => candidate.id === targetId);
  if (card === undefined || controller.spellsCastThisTurn > 0) return;
  // Each face is cast for its own mana cost (CR 712.11b).
  if (!freeCardIsCastable(ctx, card, controller.id, Infinity, 0, undefined, 'itsManaCost')) return;
  const outcome = yield {
    decisionType: 'general',
    player: controller.id,
    prompt: `${source.name}: cast ${card.name}? You can't cast another spell this turn if you do.`,
    options: [
      plainOption({ type: 'castSpell', description: `Cast ${card.name}`, verb: 'Cast' }),
      plainOption({
        type: 'decline',
        description: 'Leave the card in your graveyard',
        verb: 'Decline',
        role: 'decline',
      }),
    ],
  };
  if (outcome.index !== 0) return;
  yield* resolveFreeCard(
    ctx,
    card,
    controller.id,
    Infinity,
    0,
    undefined,
    undefined,
    'itsManaCost',
  );
  if (controller.spellsCastThisTurn > 0)
    ctx.state.spellsProhibitedPlayers = {
      ...(ctx.state.spellsProhibitedPlayers ?? {}),
      [controller.id]: ctx.state.turnNumber,
    };
}

/** Craft (CR 702.167a): the card its cost exiled returns transformed under its owner's control. */
export function* returnCraftedSource(ctx: GameContext, source: EffectSource): GameGen<void> {
  const card = ctx.state.exile.find(
    (candidate) =>
      candidate.cardId === source.cardId && candidate.leftBattlefieldObjectId === source.id,
  );
  if (card !== undefined && source.id !== undefined)
    yield* moveObject(ctx, card, {
      zone: 'battlefield',
      controllerId: card.ownerId,
      transformed: true,
    });
}

/**
 * "As you cascade, you may put a land card from among the exiled cards onto the battlefield tapped"
 * (Averna): after the last card is exiled, before the nonland card is cast (CR 702.85a), once for
 * each such permanent.
 */
export function* putCascadedLand(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  exiled: readonly EngineCardObject[],
): GameGen<void> {
  const lands = ctx.state.exile.filter(
    (card) =>
      exiled.some((moved) => moved.id === card.id) &&
      getDefByOracleId(ctx, card.oracleId, card.name).types.includes('Land'),
  );
  const land = yield* chooseCard(ctx, {
    player: controller.id,
    prompt: `${source.name}: you may put an exiled land onto the battlefield tapped`,
    cards: lands,
    type: 'putOntoBattlefield',
    verb: 'Put onto battlefield',
    decline: { type: 'decline', description: 'Leave the lands in exile', verb: 'Decline' },
  });
  if (land !== null)
    yield* moveObject(ctx, land, {
      zone: 'battlefield',
      controllerId: controller.id,
      entersTapped: true,
    });
}

/**
 * Collect evidence N (CR 701.59a): exile cards from your graveyard with total mana value N or
 * greater, chosen one at a time. More may be exiled once the total is reached.
 */
export function* collectEvidence(
  ctx: GameContext,
  source: EffectSource,
  payer: EnginePlayerState,
  amount: number,
): GameGen<void> {
  const chosen: EngineCardObject[] = [];
  for (;;) {
    const enough = evidenceIn(ctx, chosen) >= amount;
    const left = payer.graveyard.filter((candidate) => !chosen.includes(candidate));
    if (enough && left.length === 0) break;
    const card = yield* chooseCard(ctx, {
      player: payer.id,
      prompt: `${source.name}: collect evidence ${amount} (${evidenceIn(ctx, chosen)} so far)`,
      cards: left,
      type: 'exile',
      verb: 'Exile',
      ...(enough
        ? { decline: { type: 'done', description: 'Exile no more cards', verb: 'Done' } }
        : {}),
    });
    if (card === null && enough) break;
    if (card === null) throw new Error('engine bug: collect evidence became unpayable');
    chosen.push(card);
  }
  for (const card of chosen) yield* moveObject(ctx, card, { zone: 'exile' });
  emit(ctx, 'collectEvidence', { player: payer.id, cards: chosen.map((card) => card.name) });
}

/** The total mana value of these cards. */
export function evidenceIn(ctx: GameContext, cards: readonly EngineCardObject[]): number {
  return cards.reduce(
    (total, card) => total + (cardZoneCandidate(ctx, card, card.ownerId).manaValue ?? 0),
    0,
  );
}
