/**
 * Votes (CR 701.38): "each player votes for grace or condemnation. If grace gets more votes, …. If
 * condemnation gets more votes or the vote is tied, …" (will of the council) and the ones that act
 * on every vote, "Each opponent sacrifices a creature … for each death vote" (council's dilemma).
 * The outcomes are ordinary effect sentences, without targets, since how the vote goes is unknown
 * when targets would be chosen.
 */

import type { Effect } from '../ability';
import { bindX } from './amount-forms';

type Fragments = [merged: string, printed: string][];

const NEXT = ' // ';

/** The whole vote as one sentence: its outcomes are only read together. */
export function mergeVotes(line: string, fragments: Fragments): string {
  return line.replace(
    /\b(starting with you, each player votes for [a-z ]+? or [a-z ]+?)\. ([^"]+?)(?=\.?$)/i,
    (whole, vote: string, rest: string) => {
      const merged = `${vote}; votes: ${rest.replace(/\. /g, NEXT)}`;
      fragments.push([merged, whole]);
      return merged;
    },
  );
}

/** One outcome's sentence; with `votes`, "x" in it is the number of votes for that choice. */
export type VoteSentence = (text: string, votes: boolean) => Effect[] | null;

/** `printed` is the sentence in its own case, for the names of the choices. */
export function parseVoteSentence(
  s: string,
  printed: string,
  sentence: VoteSentence,
): Effect[] | null {
  const m = s.match(
    /^starting with you, each player votes for ([a-z ]+?) or ([a-z ]+?); votes: (.+)$/,
  );
  if (m === null) return null;
  const choices: [string, string] = [m[1] as string, m[2] as string];
  const rest = m[3] as string;
  const effects = parseMajority(choices, rest, sentence) ?? parseEachVote(choices, rest, sentence);
  const named = choices.map((choice) => {
    const at = printed.toLowerCase().indexOf(choice);
    return at < 0 ? choice : printed.slice(at, at + choice.length);
  }) as [string, string];
  return (
    (effects?.map((effect) => ('choices' in effect ? { ...effect, choices: named } : effect)) as
      Effect[] | undefined) ?? null
  );
}

function all(sentences: string[], read: (text: string) => Effect[] | null): Effect[] | null {
  const effects: Effect[] = [];
  for (const text of sentences) {
    const parsed = read(text);
    if (parsed === null) return null;
    effects.push(...parsed);
  }
  return effects;
}

function parseMajority(
  choices: [string, string],
  rest: string,
  sentence: VoteSentence,
): Effect[] | null {
  const [first, second] = choices;
  const m = rest.match(
    /^if ([a-z ]+?) gets more votes, (.+?) \/\/ if ([a-z ]+?) gets more votes or the vote is tied, (.+)$/,
  );
  if (m === null || m[1] !== first || m[3] !== second) return null;
  const outcome = (text: string): Effect[] | null =>
    all(text.split(NEXT), (one) =>
      sentence(
        one.replace(/^each player returns each (.+? card) /, 'each player returns all $1s '),
        false,
      ),
    );
  const more = outcome(m[2] as string);
  const otherwise = outcome(m[4] as string);
  return more === null || otherwise === null
    ? null
    : [{ op: 'councilVote', choices, more, otherwise }];
}

/** What is done for each vote, written as one instruction about "x", the number of votes. */
const COUNTED: Record<string, string> = {
  'each opponent sacrifices a creature of their choice':
    'each opponent sacrifices x creatures of their choice',
  'each opponent discards a card': 'each opponent discards x cards',
  'create a number of treasure tokens': 'create x treasure tokens',
  'put a number of +1/+1 counters on each creature you control':
    'put x +1/+1 counters on each creature you control',
};

/** What is done once for each vote, one after another. */
const REPEATED: Record<string, string> = {
  'search your library for a basic land card and put it onto the battlefield tapped':
    'search your library for a basic land card, put it onto the battlefield tapped, then shuffle',
  'return a card from your graveyard to your hand':
    'return a card from your graveyard to your hand',
};

function parseEachVote(
  choices: [string, string],
  rest: string,
  sentence: VoteSentence,
): Effect[] | null {
  const perVote: [Effect[], Effect[]] = [[], []];
  const sentences = rest
    // "Each opponent sacrifices … for each death vote and discards a card for each taxes vote".
    .replace(
      /^(each opponent) (.+? for each [a-z ]+? vote) and (discards .+? for each [a-z ]+? vote)$/,
      `$1 $2${NEXT}$1 $3`,
    )
    // Each search shuffles, so the sentence that says so adds nothing.
    .replace(`${NEXT}if you search your library this way, shuffle`, '')
    .split(NEXT);
  for (const text of sentences) {
    const leading = text.match(/^for each ([a-z ]+?) vote, (.+)$/);
    const trailing = text.match(/^(.+?) for each ([a-z ]+?) vote$/);
    const equal = text.match(/^(?:you )?(.+?) equal to (twice )?the number of ([a-z ]+?) votes$/);
    const choice = leading?.[1] ?? trailing?.[2] ?? equal?.[3];
    const what = leading?.[2] ?? trailing?.[1] ?? equal?.[1];
    const branch = choices[0] === choice ? perVote[0] : choices[1] === choice ? perVote[1] : null;
    if (branch === null || what === undefined) return null;
    const repeated = REPEATED[what];
    const counted = COUNTED[what];
    if (repeated !== undefined && equal === null) {
      const then = sentence(repeated, false);
      if (then === null) return null;
      branch.push({ op: 'repeatX', then });
    } else if (counted !== undefined) {
      const read = sentence(counted, true);
      if (read === null) return null;
      const votes = { kind: 'xValue' as const };
      const { effects, replaced } = bindX(
        read,
        equal?.[2] === undefined ? votes : { kind: 'times', of: votes, n: 2 },
      );
      if (replaced === 0) return null;
      branch.push(...effects);
    } else return null;
  }
  return perVote.some((effects) => effects.length === 0)
    ? null
    : [{ op: 'tallyVote', choices, perVote }];
}
