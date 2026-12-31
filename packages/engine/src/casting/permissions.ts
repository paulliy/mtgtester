import type { PlayerId } from '@mtg/shared';
import { evaluateCondition } from '../cards/condition';
import type { AbilityCost, AlternativeCast } from '../cards/ability';
import {
  allOf,
  ofSubtype,
  ofType,
  powerAtLeast,
  powerAtMost,
  selectMatches,
  YOURS,
} from '../cards/selector';
import type { CardDefinition } from '../cards/definition';
import { constant } from '../cards/value';
import type { ParsedManaCost } from '../mana/cost';
import { manaCostTextOf, subtractGeneric } from '../mana/cost';
import {
  cardZoneCandidate,
  effectivePT,
  gatherRuleStatics,
  grantedSpellKeywords,
  isCreaturePermanent,
  spellCandidate,
  type SpellBeingCast,
} from '../state/queries';
import { matchesSelector } from '../effects/continuous';
import { evaluateValueIn } from '../effects/values';
import { retraceCast } from '../cards/grammar/zone-grants';
import type { EngineCardObject, EnginePlayerState, GameContext } from '../state/types';
import { grantedGraveyardCast, grantedWarpCosts } from '../state/zone-grants';

/** CR 903.8: ordinary command-zone casting permission belongs to the designated owner. */
export function mayCastCommanderFromCommand(
  player: EnginePlayerState,
  card: EngineCardObject,
): boolean {
  return (
    card.zone === 'command' &&
    card.ownerId === player.id &&
    card.isCommander &&
    player.commanderCardIds.includes(card.cardId)
  );
}

/**
 * Whether the card's own "you may cast this card from your graveyard" applies now: always, or only
 * while its condition holds ("as long as you control a Zombie", Gravecrawler), read as its owner
 * begins to cast it (CR 601.3).
 */
export function castsItselfFromGraveyard(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
): boolean {
  if (def.castFromGraveyard !== true) return false;
  return (
    def.castFromGraveyardCondition === undefined ||
    evaluateCondition(ctx, def.castFromGraveyardCondition, {
      cardId: card.cardId,
      objectId: card.id,
      controllerId: card.ownerId,
    })
  );
}

/** Whether the card's own "you may cast this card from exile" (Misthollow Griffin) applies now. */
export function castsItselfFromExile(card: EngineCardObject, def: CardDefinition): boolean {
  return card.zone === 'exile' && card.exiledFaceDown !== true && def.castFromExile === true;
}

/**
 * A card's definition with the ways to cast it that effects give it where it is: flashback and
 * retrace in a graveyard, warp in a hand (Tannuk), and prowl anywhere (Hunting Velociraptor).
 */
export function withGrantedCasts(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
  casterId: PlayerId,
): CardDefinition {
  if (def.types.includes('Land') && card.zone !== 'graveyard') return def;
  const counted = withCountedCosts(ctx, def, casterId);
  const costed = withGrantedReplicate(ctx, card, counted, casterId);
  return withGrantedAlternatives(
    ctx,
    card,
    withHarmonize(ctx, withGrantedGraveyardCasts(ctx, card, costed), casterId),
    casterId,
  );
}

/**
 * Harmonize (CR 702.180a): its cost, then that cost less the power of one untapped creature, which
 * is tapped as part of paying it. Creatures with the same power are the same offer.
 */
function withHarmonize(ctx: GameContext, def: CardDefinition, casterId: PlayerId): CardDefinition {
  if (def.alternativeCasts?.some(({ mechanic }) => mechanic === 'harmonize') !== true) return def;
  const powers = [
    ...new Set(
      ctx.state.battlefield.flatMap((perm) =>
        perm.controllerId === casterId && !perm.tapped && isCreaturePermanent(ctx, perm)
          ? [effectivePT(ctx, perm).power]
          : [],
      ),
    ),
  ].sort((a, b) => a - b);
  return {
    ...def,
    alternativeCasts: def.alternativeCasts.flatMap((alt): AlternativeCast[] =>
      alt.mechanic !== 'harmonize'
        ? [alt]
        : [
            { ...alt, description: 'harmonize' },
            ...powers.map((power) => ({
              ...alt,
              discount: constant(power),
              costs: [
                ...(alt.costs ?? []),
                {
                  kind: 'tapOther' as const,
                  selector: allOf(
                    YOURS,
                    ofType('Creature'),
                    powerAtLeast(power),
                    powerAtMost(power),
                  ),
                  allowSelf: true,
                },
              ],
              description: `harmonize, tapping a creature with power ${power}`,
            })),
          ],
    ),
  };
}

/**
 * A spell whose additional cost is half of what its caster controls, with that number worked out
 * (CR 601.2f, before mana abilities are activated): half of nothing is no cost.
 */
export function withCountedCosts(
  ctx: GameContext,
  def: CardDefinition,
  casterId: PlayerId,
): CardDefinition {
  const costs = def.spellAdditionalCosts;
  if (costs?.some((cost) => cost.kind === 'sacrificeOther' && cost.halfRoundedUp) !== true)
    return def;
  return {
    ...def,
    spellAdditionalCosts: costs.flatMap((cost) => {
      if (cost.kind !== 'sacrificeOther' || cost.halfRoundedUp !== true) return [cost];
      const { halfRoundedUp: _half, ...rest } = cost;
      const matching = ctx.state.battlefield.filter((permanent) =>
        matchesSelector(ctx, permanent, cost.selector, { cardId: '', controllerId: casterId }),
      );
      const count = Math.ceil(matching.length / 2);
      return count === 0 ? [] : [{ ...rest, count }];
    }),
  };
}

/**
 * Prowl is a cost and no permission (CR 118.9, 702.76a): it can be paid for a card cast from a
 * graveyard or library while something else lets it be cast from there.
 */
export function isProwlCost(alt: AlternativeCast): boolean {
  return alt.mechanic === 'prowl' && alt.from === undefined;
}

/**
 * Replicate for a spell a static gives it to, its cost equal to the spell's mana cost (Hatchery
 * Sliver). A spell with no mana cost can't pay it (CR 118.6), and one with another optional cost
 * keeps that one: in print only Hatchery Sliver itself has both, and its two costs are the same.
 */
export function withGrantedReplicate(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
  casterId: PlayerId,
): CardDefinition {
  if (def.manaCost === null || def.optionalAdditionalCost !== undefined) return def;
  return grantedSpellKeywords(ctx, casterId, { def, cardId: card.cardId }).some(
    (grant) => grant.ability === 'replicate',
  )
    ? {
        ...def,
        optionalAdditionalCost: { mechanic: 'replicate', cost: def.manaCost, repeatable: true },
      }
    : def;
}

/** Warp for a card in hand, and prowl. */
function withGrantedAlternatives(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
  casterId: PlayerId,
): CardDefinition {
  const granted: AlternativeCast[] = [
    ...(card.zone === 'hand' ? grantedWarpCosts(ctx, card) : []).map((manaCost) => ({
      kind: 'nonMana' as const,
      from: 'hand' as const,
      manaCost,
      mechanic: 'warp' as const,
      description: `Warp ${manaCostTextOf(manaCost)}`,
    })),
    ...grantedSpellKeywords(ctx, casterId, { def, cardId: card.cardId }).flatMap((grant) =>
      grant.ability === 'prowl' && prowled(ctx, casterId, def)
        ? [
            {
              kind: 'nonMana' as const,
              manaCost: grant.cost,
              mechanic: 'prowl' as const,
              description: `Prowl ${manaCostTextOf(grant.cost)}`,
            },
          ]
        : [],
    ),
  ];
  if (granted.length === 0) return def;
  return { ...def, alternativeCasts: [...(def.alternativeCasts ?? []), ...granted] };
}

/**
 * Prowl's condition (CR 702.76a): a source its caster controlled, with any of the spell's creature
 * types as it dealt the damage, dealt combat damage to a player this turn.
 */
function prowled(ctx: GameContext, casterId: PlayerId, def: CardDefinition): boolean {
  const types = ctx.state.turnHistory?.combatDamageCreatureTypes?.[casterId] ?? [];
  if (types.length === 0) return false;
  return spellCandidate(ctx, casterId, def, '').subtypes.some((type) => types.includes(type));
}

/** Flashback, then retrace for a card a static gives it to (Deeproot Historian; CR 702.81a). */
function withGrantedGraveyardCasts(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
): CardDefinition {
  if (card.zone !== 'graveyard') return def;
  const flashback = withTemporaryCasts(
    ctx,
    card,
    withAdventureCast(card, withCastThisTurn(ctx, card, withGrantedFlashback(ctx, card, def))),
  );
  if (def.manaCost === null || !grantedGraveyardCast(ctx, card, 'retrace')) return flashback;
  return {
    ...flashback,
    alternativeCasts: [...(flashback.alternativeCasts ?? []), retraceCast(def.manaCost)],
  };
}

/**
 * A graveyard card that "gains flashback until end of turn" with "the flashback cost equal to its
 * mana cost" (Snapcaster Mage, Past in Flames; CR 702.34a), or has it from a static (Return the
 * Past): its definition gains that one
 * graveyard alternative cost, exiled as it leaves the stack like any flashback spell. A card with
 * no mana cost has no flashback cost to pay, so it gains nothing castable.
 */
function withGrantedFlashback(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
): CardDefinition {
  if (
    ctx.state.temporaryFlashback?.[card.cardId] !== true &&
    !grantedGraveyardCast(ctx, card, 'flashback')
  )
    return def;
  // A split card is cast as one of its halves (CR 709.3), each for that half's mana cost
  // (CR 709.3a): flashback offers each half from the graveyard, never fused, which only a
  // hand allows (CR 702.102a).
  const halves = (def.alternativeCasts ?? []).filter(
    (alt) => alt.kind === 'split' && alt.fused !== true,
  );
  if (halves.length > 0)
    return {
      ...def,
      alternativeCasts: [
        ...(def.alternativeCasts ?? []),
        // `from: 'graveyard'` marks the flashback half: no printed split half has it, and the
        // cast is exiled as it leaves the stack (see `proposeCast`).
        ...halves.map((half) => ({ ...half, from: 'graveyard' as const })),
      ],
    };
  if (def.manaCost === null) return def;
  return {
    ...def,
    alternativeCasts: [
      ...(def.alternativeCasts ?? []),
      {
        kind: 'nonMana',
        from: 'graveyard',
        manaCost: def.manaCost,
        exileOnResolution: true,
        description: 'Flashback (its mana cost)',
      },
    ],
  };
}

/**
 * "You may cast that card this turn" about a graveyard card (Emry, Lurker of the Loch): it is cast
 * for its costs at its usual time, and goes where it usually would afterwards.
 */
function withCastThisTurn(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
): CardDefinition {
  if (ctx.state.graveyardCastThisTurn?.[card.cardId] === undefined || def.manaCost === null)
    return def;
  return {
    ...def,
    alternativeCasts: [
      ...(def.alternativeCasts ?? []),
      {
        kind: 'nonMana',
        from: 'graveyard',
        manaCost: def.manaCost,
        description: 'Cast from your graveyard this turn',
      },
    ],
  };
}

/** "You may cast it from your graveyard as an Adventure" (Mosswood Dreadknight): that face only. */
function withAdventureCast(card: EngineCardObject, def: CardDefinition): CardDefinition {
  if (card.castableAsAdventure === undefined) return def;
  return {
    ...def,
    alternativeCasts: (def.alternativeCasts ?? []).flatMap((alt) =>
      alt.kind === 'adventure' ? [alt, { ...alt, from: 'graveyard' as const }] : [alt],
    ),
  };
}

/**
 * The ways to cast a graveyard card that last this turn: escape it was given (The Grim Captain's
 * Locker), and foraging in addition to its mana cost (Osteomancer Adept), one way for each way to
 * forage (CR 701.61a). A spell with no mana cost can't be cast by paying it (CR 118.6).
 */
function withTemporaryCasts(
  ctx: GameContext,
  card: EngineCardObject,
  def: CardDefinition,
): CardDefinition {
  const { manaCost } = def;
  const foraged = (ctx.state.forageCastsThisTurn ?? []).filter(
    (one) =>
      one.playerId === card.ownerId &&
      selectMatches(cardZoneCandidate(ctx, card, card.ownerId), one.filter, {
        cardId: card.cardId,
        controllerId: card.ownerId,
      }),
  );
  const granted: AlternativeCast[] = [
    ...(ctx.state.temporaryGraveyardCasts?.[card.cardId] ?? []),
    ...foraged.slice(0, 1).flatMap(({ entersWithCounter }) =>
      FORAGE_WAYS.flatMap(({ cost, text }): AlternativeCast[] => [
        ...(manaCost === null
          ? []
          : [
              {
                kind: 'nonMana' as const,
                from: 'graveyard' as const,
                manaCost,
                costs: [cost],
                entersWithCounter,
                description: `Forage: ${text}`,
              },
            ]),
        // Foraging is an additional cost, so it's paid beside an alternative one (Mulldrifter's
        // evoke, CR 118.9d).
        ...(def.alternativeCasts ?? []).flatMap((own): AlternativeCast[] =>
          own.kind !== 'nonMana' || own.from !== undefined
            ? []
            : [
                {
                  ...own,
                  from: 'graveyard',
                  costs: [...(own.costs ?? []), cost],
                  entersWithCounter,
                  description: `${own.evoked === true ? 'Evoke' : own.dashed === true ? 'Dash' : own.impended === true ? 'Impending' : (own.mechanic ?? 'Alternate cost')}, and forage: ${text}`,
                },
              ],
        ),
      ]),
    ),
  ];
  if (granted.length === 0) return def;
  return { ...def, alternativeCasts: [...(def.alternativeCasts ?? []), ...granted] };
}

const FORAGE_WAYS: { cost: AbilityCost; text: string }[] = [
  {
    cost: { kind: 'exileOtherCardsFromGraveyard', count: 3 },
    text: 'exile three other cards from your graveyard',
  },
  { cost: { kind: 'sacrificeOther', selector: ofSubtype('Food') }, text: 'sacrifice a Food' },
];

/** Mayhem (CR 702.187b): its owner discarded this graveyard card this turn. */
export function discardedThisTurn(ctx: GameContext, card: EngineCardObject): boolean {
  return card.zone === 'graveyard' && card.discardedTurn === ctx.state.turnNumber;
}

/**
 * A card its warp ability exiled: its owner may cast it after that turn has ended, for as long as
 * it remains exiled (CR 702.185a).
 */
export function mayCastWarped(
  ctx: GameContext,
  card: EngineCardObject,
  playerId: PlayerId,
): boolean {
  return (
    card.zone === 'exile' &&
    card.ownerId === playerId &&
    card.warpedTurn !== undefined &&
    card.warpedTurn < ctx.state.turnNumber
  );
}

/**
 * The counter a card gets when it's cast from exile because a permanent its owner controls exiled
 * it and lets such spells be cast (Intrepid Paleontologist, CR 607.2a), or undefined when nothing
 * does. Read as the cast begins (CR 601.3).
 */
export function castWithExiler(
  ctx: GameContext,
  card: EngineCardObject,
  playerId: PlayerId,
): string | undefined {
  if (card.zone !== 'exile' || card.ownerId !== playerId || card.exiledFaceDown === true)
    return undefined;
  for (const { static: rule, controllerId, sourceCardId } of gatherRuleStatics(ctx)) {
    if (rule.kind !== 'castOwnExiledWithSource' || controllerId !== playerId) continue;
    const exiler = ctx.state.battlefield.find((perm) => perm.cardId === sourceCardId);
    if (
      exiler?.exiledWithIds?.includes(card.id) === true &&
      selectMatches(cardZoneCandidate(ctx, card, playerId), rule.filter, {
        cardId: sourceCardId,
        controllerId,
      })
    )
      return rule.entersWithCounter;
  }
  return undefined;
}

/** What casting `cardId` by `alternative` costs in mana, with that way's own discount taken off. */
export function alternativeManaCost(
  ctx: GameContext,
  playerId: PlayerId,
  cardId: string,
  alternative: AlternativeCast,
): ParsedManaCost {
  const { manaCost, discount } = alternative;
  if (discount === undefined) return manaCost;
  const amount = evaluateValueIn(ctx, discount, { controllerId: playerId, sourceCardId: cardId });
  return subtractGeneric(manaCost, Math.max(0, amount));
}

/**
 * What is left of that discount once the printed generic mana is gone. A cost is raised before it
 * is reduced (CR 601.2f), so the rest still comes off a tax or an additional cost.
 */
export function spareAlternativeDiscount(
  ctx: GameContext,
  playerId: PlayerId,
  cardId: string,
  { manaCost, discount }: AlternativeCast,
): number {
  if (discount === undefined) return 0;
  const amount = evaluateValueIn(ctx, discount, { controllerId: playerId, sourceCardId: cardId });
  return Math.max(0, amount - manaCost.generic);
}

/**
 * What each casualty ability statics give `spell` asks for (CR 702.153a): "As an additional cost to
 * cast this spell, you may sacrifice a creature with power N or greater." The lowest N comes first,
 * so paying some of them is paying the easiest ones.
 */
export function casualtyCosts(
  ctx: GameContext,
  casterId: PlayerId,
  spell: SpellBeingCast,
): AbilityCost[] {
  return grantedSpellKeywords(ctx, casterId, spell)
    .flatMap((grant) => (grant.ability === 'casualty' ? [grant.power] : []))
    .sort((a, b) => a - b)
    .map((power) => ({
      kind: 'sacrificeOther',
      selector: allOf(ofType('Creature'), powerAtLeast(power)),
      allowSelf: true,
    }));
}

export function casualtyLabel(paid: number): string {
  return paid === 1 ? 'casualty' : `casualty paid ${paid} times`;
}
