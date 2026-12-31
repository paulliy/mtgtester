/**
 * Battles (CR 310). Every battle printed so far is a Siege: as it enters, its controller chooses an
 * opponent to protect it, everyone but that protector can attack it, and when its last defense
 * counter is removed its controller exiles it, then may cast it transformed for free.
 */
import type { PlayerId } from '@mtg/shared';
import type { Ability } from '../cards/ability';
import type { Characteristics } from '../cards/continuous-types';
import type { GameGen } from '../decisions';
import { optionAt } from '../decisions';
import { debug, emit } from '../log/log';
import { playerOption } from '../present';
import { opponentsOf } from './queries';
import type { EnginePermanent, GameContext } from './types';

const DEFEATED: Ability = {
  kind: 'triggered',
  targets: [],
  effects: [{ op: 'castDefeatedSiege' }],
  description:
    'When the last defense counter is removed from this permanent, exile it, then you may cast it transformed without paying its mana cost',
};

/** The battle's controller chooses an opponent to protect it (CR 310.8a, 310.11a). */
export function* chooseProtector(ctx: GameContext, battle: EnginePermanent): GameGen<void> {
  const opponents = opponentsOf(ctx, battle.controllerId).filter((player) => !player.hasLost);
  if (opponents.length === 0) {
    delete battle.protectorId;
    return;
  }
  let chosen = opponents[0]!;
  if (opponents.length > 1) {
    const outcome = yield {
      decisionType: 'general',
      player: battle.controllerId,
      prompt: `${battle.name}: choose an opponent to protect it. Everyone else can attack it.`,
      options: opponents.map((player) =>
        playerOption(player.id, player.id, {
          type: 'choosePlayer',
          description: `${player.id} protects ${battle.name}`,
          payload: player.id,
          verb: 'Choose',
        }),
      ),
    };
    chosen = optionAt(opponents, outcome, 'battles.chooseProtector');
  }
  battle.protectorId = chosen.id;
  emit(ctx, 'battleProtector', { battle: battle.name, player: chosen.id }, battle.controllerId);
}

/** Whether an ability of this permanent waits to go on the stack, or is on it (CR 704.5v). */
function hasAbilityWaiting(ctx: GameContext, perm: EnginePermanent): boolean {
  return (
    ctx.state.pendingTriggers.some((pending) => pending.sourceObjectId === perm.id) ||
    ctx.state.stack.some((entry) => entry.sourceId === perm.id && entry.kind !== 'spell')
  );
}

const outOfDefense = (perm: EnginePermanent): boolean => (perm.counters['defense'] ?? 0) <= 0;

/** Its last defense counter is gone and its own trigger for that hasn't been put to use yet. */
export function siegeJustDefeated(perm: EnginePermanent, chars: Characteristics): boolean {
  return (
    outOfDefense(perm) &&
    perm.siegeSpent !== true &&
    chars.subtypes.includes('Siege') &&
    chars.loseAbilities !== true
  );
}

/** CR 310.7: a battle with no defense goes to the graveyard once no ability of it is waiting. */
export function battleDies(
  ctx: GameContext,
  perm: EnginePermanent,
  chars: Characteristics,
): boolean {
  return outOfDefense(perm) && !siegeJustDefeated(perm, chars) && !hasAbilityWaiting(ctx, perm);
}

/** CR 310.11b: exile it, then you may cast it transformed without paying its mana cost. */
export function queueSiegeDefeated(ctx: GameContext, perm: EnginePermanent): void {
  perm.siegeSpent = true;
  ctx.state.pendingTriggers.push({
    controllerId: perm.controllerId,
    sourceCardId: perm.cardId,
    sourceObjectId: perm.id,
    sourceOracleId: perm.oracleId,
    sourceName: perm.name,
    ability: DEFEATED,
  });
  emit(ctx, 'battleDefeated', { battle: perm.name }, perm.controllerId);
  debug(ctx, 'stack', `${perm.name} is defeated`);
}

/**
 * Whether this battle needs a new protector (CR 704.5w-x): it has none left in the game while
 * nothing attacks it, or a Siege's protector has come to control it.
 */
export function needsProtector(ctx: GameContext, perm: EnginePermanent): boolean {
  const protector: PlayerId | undefined = perm.protectorId;
  if (protector === perm.controllerId) return true;
  if (
    protector !== undefined &&
    ctx.state.players.some((player) => player.id === protector && !player.hasLost)
  )
    return false;
  return !ctx.state.battlefield.some(
    (other) => other.attackingPlaneswalker === perm.id && !other.attackedPlaneswalkerRemoved,
  );
}
