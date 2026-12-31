/**
 * Activated abilities of emblems (CR 114.4), which work from the command zone: Ob Nixilis of the
 * Black Oath's "{1}{B}, Sacrifice a creature: You gain X life and draw X cards". An emblem is
 * neither a card nor a permanent, so it can't be tapped, sacrificed or targeted; what it charges is
 * planned the way a graveyard card's ability is. The parser accepts only abilities with no target.
 */
import type { ObjectId, OracleId } from '@mtg/shared';

import type { GameGen, EngineActionOption } from '../decisions';
import { EngineInvariantError } from '../errors';
import { payManaCost, paySpellAdditionalCosts } from '../effects/resolve';
import { debug, emit } from '../log/log';
import { chooseSpellPayment, planSpellPayment } from '../mana/spell-payment';
import { describeManaCost } from '../mana/cost';
import { queueActivationTriggers, queueStackPutTriggers } from '../state/objects';
import { activationPurpose } from '../state/queries';
import type {
  EngineEmblem,
  EnginePlayerState,
  EngineStackObject,
  GameContext,
} from '../state/types';
import { breakYieldsForStop } from '../turn/stops';
import { graveyardOtherCosts, manaPortionOf } from './legal';

const NO_CARD = '' as OracleId;

const request = (emblem: EngineEmblem, index: number) => {
  const { costs } = emblem.activatedAbilities![index]!;
  return {
    mana: manaPortionOf(costs),
    costs: graveyardOtherCosts(costs),
    sourceCardId: emblem.id,
    sourceOracleId: NO_CARD,
    sourceIsCommander: false,
    activation: true as const,
  };
};

export function emblemAbilityOptions(
  ctx: GameContext,
  player: EnginePlayerState,
  sorcerySpeed: boolean,
): EngineActionOption[] {
  return player.emblems.flatMap((emblem) =>
    (emblem.activatedAbilities ?? []).flatMap((activated, index): EngineActionOption[] => {
      if (activated.timing === 'sorcery' && !sorcerySpeed) return [];
      const asked = request(emblem, index);
      if (planSpellPayment(ctx, player, asked) === null) return [];
      const description = activated.ability.description ?? 'activate ability';
      return [
        {
          type: 'activateAbility',
          description: `${emblem.name}: ${description}`,
          payload: { kind: 'activateEmblem', emblemId: emblem.id, index },
          data: {
            sourceName: emblem.name,
            sourceZone: 'command',
            abilityDescription: description,
            manaCost: describeManaCost(asked.mana),
            abilityCosts: activated.costs,
          },
        },
      ];
    }),
  );
}

export function* activateEmblem(
  ctx: GameContext,
  player: EnginePlayerState,
  emblemId: string,
  index: number,
): GameGen<void> {
  const emblem = player.emblems.find(({ id }) => id === emblemId);
  const activated = emblem?.activatedAbilities?.[index];
  if (emblem === undefined || activated === undefined)
    throw new EngineInvariantError('emblem ability', `${emblemId} has no ability ${index}`);
  const asked = request(emblem, index);
  // Chosen together, mana first, then the sacrifice (CR 601.2g-h).
  const payment = yield* chooseSpellPayment(ctx, player, asked);
  yield* payManaCost(
    ctx,
    player,
    asked.mana,
    activationPurpose(NO_CARD, activated.costs),
    [],
    payment.reservedObjectIds,
    payment.manaPlan,
  );
  const paid = yield* paySpellAdditionalCosts(
    ctx,
    player,
    payment.lockedCosts,
    emblem.id,
    false,
    0,
    payment.choices,
  );
  const description = activated.ability.description ?? 'activated ability';
  const entry: EngineStackObject = {
    id: `o-${ctx.state.nextObjectNum++}` as ObjectId,
    sourceId: emblem.id as ObjectId,
    controllerId: player.id,
    kind: 'activatedAbility',
    description: `${emblem.name} — ${description}`,
    targets: [],
    card: null,
    ability: activated.ability,
    sourceOracleId: NO_CARD,
    sourceCardId: emblem.id,
    isCommanderCast: false,
    ...(Object.keys(paid).length > 0 ? { triggerScope: paid } : {}),
  };
  ctx.state.stack.push(entry);
  breakYieldsForStop(ctx, entry);
  queueStackPutTriggers(ctx, entry);
  emit(
    ctx,
    'activateAbility',
    { player: player.id, source: emblem.name, cardId: emblem.id, description, targets: [] },
    player.id,
  );
  queueActivationTriggers(ctx, entry, payment.lifePaid);
  debug(ctx, 'stack', `${player.id} activates ${emblem.name} — ${description}`);
}
