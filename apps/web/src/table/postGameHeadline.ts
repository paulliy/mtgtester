import type { PlayerId, TableResultsPayload } from '@mtg/shared';

/** The post-game title. A player sees it from their own seat; someone without a seat sees a win. */
export function postGameHeadline(
  results: Pick<TableResultsPayload, 'ending' | 'result'> | null,
  mySeat: PlayerId | null,
): string {
  if (results === null || results.ending !== 'gameOver' || results.result?.halted === true)
    return 'Game over';
  const winner = results.result?.winnerSeat ?? null;
  if (winner === null) return 'A draw';
  return mySeat === null || mySeat === winner ? 'Victory' : 'Defeat';
}
