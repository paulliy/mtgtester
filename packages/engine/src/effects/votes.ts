/** Voting (CR 701.38): each player's votes, with the extra ones their permanents give. */
import type { PlayerId } from '@mtg/shared';
import type { EngineActionOption, GameGen } from '../decisions';
import { plainOption } from '../present';
import { queuePlayerTriggersForEvent } from '../state/objects';
import { gatherRuleStatics } from '../state/queries';
import type { GameContext } from '../state/types';

/**
 * One player's votes, as indexes into `options`. "While voting, you get an additional vote"
 * (Brago's Representative) adds one, and "you may vote an additional time" (Ballot Broker) one the
 * player may decline. All of a player's votes are cast before the next player votes, and they may
 * be for different choices or the same one.
 */
export function* castVotes(
  ctx: GameContext,
  voterId: PlayerId,
  prompt: string,
  options: readonly EngineActionOption[],
): GameGen<number[]> {
  const extra = gatherRuleStatics(ctx).flatMap(({ static: rule, controllerId }) =>
    rule.kind === 'additionalVote' && controllerId === voterId ? [rule.optional === true] : [],
  );
  const votes: number[] = [];
  // "You choose how each player votes this turn" (Illusion of Choice): the vote is still theirs.
  const chooser = ctx.state.voteChooser ?? voterId;
  if (chooser !== voterId) prompt = `${voterId}'s vote. ${prompt}`;
  for (const [n, optional] of [false, ...extra.sort()].entries()) {
    const outcome = yield {
      decisionType: 'general',
      player: chooser,
      prompt: n === 0 ? prompt : `${prompt} (${optional ? 'optional ' : ''}additional vote)`,
      options: [
        ...options,
        ...(optional
          ? [
              plainOption({
                type: 'decline',
                description: "Don't vote again",
                verb: 'Decline',
                role: 'decline',
              }),
            ]
          : []),
      ],
    };
    if (outcome.index < options.length) votes.push(outcome.index);
  }
  return votes;
}

/** One vote cast; `choice` names what it was for. */
export interface Vote {
  voter: PlayerId;
  choice: string;
}

/**
 * "Whenever players finish voting" (Grudge Keeper): every vote of one instruction is in. The votes
 * are kept for what triggers, which reads their place in `finishedVotes` as its amount.
 */
export function finishVoting(
  ctx: GameContext,
  controllerId: PlayerId,
  votes: readonly Vote[],
): void {
  if (votes.length === 0) return;
  const finished = (ctx.state.finishedVotes ??= []);
  finished.push([...votes]);
  queuePlayerTriggersForEvent(ctx, 'votingFinished', controllerId, finished.length - 1);
}
