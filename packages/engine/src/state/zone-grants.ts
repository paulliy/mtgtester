/** Abilities that statics give to cards in their owner's hand or graveyard (CR 113.6, 604.3). */
import type { ActivatedAbility } from '../cards/ability';
import { encoreAbility, scavengeAbility } from '../cards/grammar/zone-grants';
import type { RuleStatic } from '../cards/rule-statics';
import { emptyCost } from '../mana/cost';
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
    if (controllerId !== card.ownerId) return [];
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
      case 'flashback':
      case 'retrace':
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
