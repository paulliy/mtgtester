/** Abilities that statics give to cards in their owner's hand or graveyard (CR 113.6, 604.3). */
import type { ActivatedAbility } from '../cards/ability';
import { encoreAbility, scavengeAbility } from '../cards/grammar/zone-grants';
import type { RuleStatic } from '../cards/rule-statics';
import { emptyCost, manaCostTextOf, subtractGeneric, type ParsedManaCost } from '../mana/cost';
import { selectMatches } from '../cards/selector';
import { cardZoneCandidate, gatherRuleStatics, getDefByOracleId, spellPower } from './queries';
import { spellManaValue } from './objects';
import type { EngineCardObject, GameContext } from './types';

type ZoneGrant = Extract<RuleStatic, { kind: 'cardsInZoneHave' }>['grant'];

function grantsFor(
  ctx: GameContext,
  card: EngineCardObject,
  zone: 'hand' | 'graveyard',
): ZoneGrant[] {
  return gatherRuleStatics(ctx).flatMap(({ static: rule, controllerId, sourceCardId }) => {
    if (rule.kind !== 'cardsInZoneHave' || rule.zone !== zone) return [];
    if (controllerId !== card.ownerId && rule.everyPlayer !== true) return [];
    if (rule.yourTurnOnly === true && ctx.state.currentTurnPlayer !== controllerId) return [];
    const candidate = cardZoneCandidate(ctx, card, card.ownerId);
    return selectMatches(candidate, rule.filter, { cardId: sourceCardId, controllerId })
      ? [rule.grant]
      : [];
  });
}

/**
 * The activated abilities of a card in its owner's hand or graveyard: its own, then those an
 * effect gave it for the turn, then those statics give it now. An activation names one by its
 * place in this list, so offering and applying both read it here.
 */
export function zoneActivatedAbilities(
  ctx: GameContext,
  card: EngineCardObject,
  zone: 'hand' | 'graveyard',
): ActivatedAbility[] {
  const def = getDefByOracleId(ctx, card.oracleId, card.name);
  const granted = grantsFor(ctx, card, zone).flatMap((grant): ActivatedAbility[] => {
    switch (grant.kind) {
      case 'activated':
        return [grant.activatedAbility];
      case 'scavenge':
        // Without a mana cost there is no scavenge cost to pay (CR 118.6).
        return def.manaCost === null
          ? []
          : [
              scavengeAbility(
                def.manaCost,
                Math.max(0, spellPower(ctx, def, card.ownerId)),
                'Scavenge',
              ),
            ];
      case 'encore':
        return [
          encoreAbility({ ...emptyCost(), generic: spellManaValue(def, undefined) }, 'Encore'),
        ];
      // Not activated abilities: ways to cast the card, or what happens as it's drawn or discarded.
      case 'flashback':
      case 'retrace':
      case 'madness':
      case 'miracle':
      case 'warp':
        return [];
    }
  });
  return [
    ...def.activatedAbilities,
    ...(zone === 'graveyard' ? (ctx.state.temporaryGraveyardAbilities[card.cardId] ?? []) : []),
    ...granted,
  ];
}

/** Whether a static gives this graveyard card flashback for its mana cost, or retrace. */
export function grantedGraveyardCast(
  ctx: GameContext,
  card: EngineCardObject,
  kind: 'flashback' | 'retrace',
): boolean {
  return grantsFor(ctx, card, 'graveyard').some((grant) => grant.kind === kind);
}

/** The costs in `costs`, each different one once. */
function distinctCosts(costs: (ParsedManaCost | null | undefined)[]): ParsedManaCost[] {
  const found = new Map<string | null, ParsedManaCost>();
  for (const cost of costs)
    if (cost !== null && cost !== undefined && !found.has(manaCostTextOf(cost)))
      found.set(manaCostTextOf(cost), cost);
  return [...found.values()];
}

/**
 * The madness costs of a card being discarded from its owner's hand: its own, then those statics
 * give it (Falkenrath Gorger). A card discarded with several is exiled by the one its owner picks.
 */
export function madnessCostsOf(ctx: GameContext, card: EngineCardObject): ParsedManaCost[] {
  const def = ctx.defs.get(card.oracleId);
  return distinctCosts([
    def?.madness,
    ...grantsFor(ctx, card, 'hand').map((grant) =>
      grant.kind === 'madness' ? def?.manaCost : null,
    ),
  ]);
}

/**
 * The miracle costs of a card just drawn: its own, then those statics give it. A card with no mana
 * cost has none that is worked out from its mana cost (CR 118.6).
 */
export function miracleCostsOf(ctx: GameContext, card: EngineCardObject): ParsedManaCost[] {
  const def = ctx.defs.get(card.oracleId);
  return distinctCosts([
    def?.miracle,
    ...grantsFor(ctx, card, 'hand').map((grant) => {
      if (grant.kind !== 'miracle') return null;
      if ('cost' in grant) return grant.cost;
      return def === undefined || def.manaCost === null
        ? null
        : subtractGeneric(def.manaCost, grant.reducedBy);
    }),
  ]);
}

/** The warp costs statics give a card in its owner's hand (Tannuk, CR 702.185a). */
export function grantedWarpCosts(ctx: GameContext, card: EngineCardObject): ParsedManaCost[] {
  return distinctCosts(
    grantsFor(ctx, card, 'hand').map((grant) => (grant.kind === 'warp' ? grant.cost : null)),
  );
}
