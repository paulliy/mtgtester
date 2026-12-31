/**
 * What stands between a player and losing the game (CR 104.3): effects that replace the loss
 * (Exquisite Archangel, The Golden Throne), and those that stop damage at 1 life (Worship).
 */

import type { PlayerId } from '@mtg/shared';
import { STARTING_LIFE } from '../cards/condition';
import type { GameGen } from '../decisions';
import { emit } from '../log/log';
import { plainOption } from '../present';
import { moveObject } from '../state/objects';
import { gatherRuleStatics } from '../state/queries';
import type { EnginePermanent, EnginePlayerState, GameContext } from '../state/types';
import { chooseCard } from './choose';
import { matchesSelector } from './continuous';
import { drawCards, gainLife, loseLife } from './resolve';

/**
 * "If you would lose the game, instead exile this and your life total becomes N" (CR 614.1a).
 * The losing player picks one when several apply (CR 616.1). Returns true when the loss was
 * replaced; if the reason to lose is still there, the next check asks again.
 */
export function* replaceGameLoss(ctx: GameContext, player: EnginePlayerState): GameGen<boolean> {
  const found: { permanent: EnginePermanent; life: number }[] = [];
  for (const { static: rule, sourceCardId, controllerId } of gatherRuleStatics(ctx)) {
    if (rule.kind !== 'loseGameReplacement' || controllerId !== player.id) continue;
    const permanent = ctx.state.battlefield.find((perm) => perm.cardId === sourceCardId);
    if (permanent !== undefined)
      found.push({ permanent, life: rule.life === 'startingLife' ? STARTING_LIFE : rule.life });
  }
  const spells = ctx.state.gameLossReplacements ?? [];
  const spell = spells.find((entry) => entry.playerId === player.id);
  if (spell !== undefined && (found.length === 0 || (yield* prefersSpell(player, spell.source)))) {
    spells.splice(spells.indexOf(spell), 1);
    emit(ctx, 'gameLossReplaced', { player: player.id, source: spell.source }, player.id);
    yield* drawCards(ctx, player, spell.draw);
    yield* setLife(ctx, player, spell.life);
    return true;
  }
  if (found.length === 0) return false;
  const chosen =
    found.length === 1
      ? found[0]!.permanent
      : yield* chooseCard(ctx, {
          player: player.id,
          prompt: 'You would lose the game: choose what to exile instead',
          cards: found.map(({ permanent }) => permanent),
          type: 'exile',
          verb: 'Exile',
        });
  const used = found.find(({ permanent }) => permanent === chosen);
  if (used === undefined) return false;
  emit(ctx, 'gameLossReplaced', { player: player.id, source: used.permanent.name }, player.id);
  yield* moveObject(ctx, used.permanent, { zone: 'exile' });
  yield* setLife(ctx, player, used.life);
  return true;
}

/** CR 119.5: a life total "becomes" a number by gaining or losing the difference. */
function* setLife(ctx: GameContext, player: EnginePlayerState, life: number): GameGen<void> {
  if (player.life < life) yield* gainLife(ctx, player, life - player.life);
  else loseLife(ctx, player, player.life - life);
}

/** Two replacements apply to the same loss: the player losing picks one (CR 616.1). */
function* prefersSpell(player: EnginePlayerState, source: string): GameGen<boolean> {
  const answer = yield {
    decisionType: 'general',
    player: player.id,
    prompt: 'You would lose the game: which effect applies instead?',
    options: [
      plainOption({ type: 'accept', description: `Use ${source}`, verb: source }),
      plainOption({
        type: 'decline',
        description: 'Exile a permanent instead',
        verb: 'Exile a permanent',
      }),
    ],
  };
  return answer.index === 0;
}

/** Does damage stop at 1 life for this player ("if you control a creature", Worship)? */
export function hasDamageLifeFloor(ctx: GameContext, playerId: PlayerId): boolean {
  return gatherRuleStatics(ctx).some(({ static: rule, sourceCardId, controllerId }) => {
    if (rule.kind !== 'damageLifeFloor' || controllerId !== playerId) return false;
    const from = { cardId: sourceCardId, controllerId };
    return ctx.state.battlefield.some(
      (perm) =>
        perm.controllerId === playerId && matchesSelector(ctx, perm, rule.whileYouControl, from),
    );
  });
}
