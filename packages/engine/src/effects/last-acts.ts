/**
 * One-off effects of artifacts, enchantments and instants: a coin flip riding on an attacker
 * (Impulsive Maneuvers), a stranger's card to play for the turn (The Ruinous Powers), lands that tap
 * each other (Mana Web) and keywords shared around (Concerted Effort).
 */
import type { OracleId } from '@mtg/shared';
import type { Effect, KeywordAbility } from '../cards/ability';
import { allOf, OPPONENTS, ofType, YOURS, type Selector } from '../cards/selector';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { moveObject, queueTriggersForObject } from '../state/objects';
import { opponentsOf, producibleTypes } from '../state/queries';
import type {
  EngineCardObject,
  EnginePermanent,
  EnginePlayerState,
  GameContext,
} from '../state/types';
import { grantExiledPlay } from './borrowed-casts';
import { computeCharacteristics } from './continuous';
import type { ObjectFacts } from '../cards/source-identity';
import type { EffectSource } from './resolve';

type LastAct = Extract<
  Effect,
  {
    op:
      | 'gambleTriggerObject'
      | 'nextAttackThisTurn'
      | 'exileRandomOpponentsTop'
      | 'tapLandsSharingMana'
      | 'opposingPermanentsGainAgainstYou'
      | 'creaturesShareKeywords';
  }
>;

interface LastTools {
  triggerObject: () => EnginePermanent | undefined;
  /** The trigger object as it last existed, when it has left the battlefield. */
  departed: () => ObjectFacts | undefined;
  matching: (selector: Selector) => EnginePermanent[];
}

const YOUR_CREATURES = allOf(ofType('Creature'), YOURS);
const LANDWALKS: readonly KeywordAbility[] = [
  'plainswalk',
  'islandwalk',
  'swampwalk',
  'mountainwalk',
  'forestwalk',
  'nonbasic landwalk',
];

export function* resolveLastAct(
  ctx: GameContext,
  source: EffectSource,
  controller: EnginePlayerState,
  effect: LastAct,
  tools: LastTools,
): GameGen<void> {
  const { state } = ctx;
  const affecting = (affected: readonly EnginePermanent[], description: string) => ({
    id: `eff-${state.nextObjectNum++}`,
    sourceId: source.cardId,
    description,
    targetCardIds: affected.map((perm) => perm.cardId),
    targetObjectIds: affected.map((perm) => perm.id),
    timestamp: state.nextTimestamp++,
  });
  switch (effect.op) {
    case 'gambleTriggerObject': {
      const creature = tools.triggerObject();
      if (creature === undefined) return;
      (state.gambledDamage ??= []).push({
        id: `gamble-${state.nextObjectNum++}`,
        source: source.name,
        sourceObjectId: creature.id,
        won: effect.won,
        combatOnly: true,
      });
      return;
    }
    case 'nextAttackThisTurn':
      state.delayedTriggers.push({
        id: `dt-${state.nextObjectNum++}`,
        sourceCardId: source.cardId,
        sourceOracleId: source.oracleId as OracleId,
        controllerId: controller.id,
        when: 'attackDeclared',
        ability: effect.ability,
        expiry: 'cleanup',
        once: true,
      });
      emit(ctx, 'delayedTriggerCreated', { source: source.name }, controller.id);
      return;
    case 'exileRandomOpponentsTop': {
      const opponents = opponentsOf(ctx, controller.id);
      if (opponents.length === 0) return;
      const chosen = opponents[ctx.rng.nextInt(opponents.length)] as EnginePlayerState;
      const top = chosen.library[0];
      if (top === undefined) return;
      emit(ctx, 'exile', { target: top.name, source: source.name });
      const card = (yield* moveObject(ctx, top, { zone: 'exile' })) as EngineCardObject | null;
      if (card === null || card.zone !== 'exile') return;
      grantExiledPlay(ctx, controller.id, card, { until: 'endOfTurn', spend: 'anyColor' });
      card.whenCastThisWay = {
        ability: effect.whenCast,
        controllerId: controller.id,
        sourceCardId: source.cardId,
        sourceOracleId: source.oracleId as OracleId,
        sourceName: source.name,
      };
      return;
    }
    case 'tapLandsSharingMana': {
      // The land as it is, or as it last was if it has left (CR 608.2h).
      const land = tools.triggerObject();
      const gone = tools.departed();
      const types = land === undefined ? new Set(gone?.producibleMana) : producibleTypes(ctx, land);
      const tapper = land?.controllerId ?? gone?.candidate.controllerId;
      const tapping = state.battlefield.filter(
        (perm) =>
          perm.controllerId === tapper &&
          !perm.tapped &&
          computeCharacteristics(ctx, perm).types.includes('Land') &&
          [...producibleTypes(ctx, perm)].some((type) => types.has(type)),
      );
      for (const perm of tapping) perm.tapped = true;
      for (const perm of tapping) queueTriggersForObject(ctx, 'becomesTapped', perm);
      return;
    }
    case 'opposingPermanentsGainAgainstYou': {
      const affected = tools.matching(OPPONENTS);
      const { trigger } = effect.ability;
      if (affected.length === 0 || trigger?.when !== 'dealsDamageToPlayer') return;
      state.effects.push({
        ...affecting(affected, `permanents ${controller.id}'s opponents control gain an ability`),
        kind: 'grantAbility',
        ability: { ...effect.ability, trigger: { ...trigger, toPlayerId: controller.id } },
      });
      return;
    }
    case 'creaturesShareKeywords': {
      const affected = tools.matching(YOUR_CREATURES);
      const have = affected.map((perm) => computeCharacteristics(ctx, perm));
      for (const keyword of [...effect.keywords, ...LANDWALKS]) {
        if (!have.some((chars) => chars.keywords.includes(keyword))) continue;
        state.effects.push({
          ...affecting(affected, `creatures gain ${keyword}`),
          kind: 'grantKeyword',
          keyword,
        });
      }
      const qualities = [...new Set(have.flatMap((chars) => chars.protectionFrom))];
      if (qualities.length > 0)
        state.effects.push({
          ...affecting(affected, `creatures gain protection from ${qualities.join(' and ')}`),
          kind: 'grantProtection',
          protectionFrom: qualities,
        });
      return;
    }
  }
}
