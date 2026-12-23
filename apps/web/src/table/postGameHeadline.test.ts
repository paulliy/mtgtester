import type { GameResult } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { postGameHeadline } from './postGameHeadline';

const result = (winnerSeat: GameResult['winnerSeat'], halted = false): GameResult =>
  ({ winnerSeat, halted, turnCount: 12 }) as GameResult;

describe('postGameHeadline', () => {
  it('names the outcome from your own seat', () => {
    const results = { ending: 'gameOver' as const, result: result('P3') };
    expect(postGameHeadline(results, 'P3')).toBe('Victory');
    expect(postGameHeadline(results, 'P1')).toBe('Defeat');
    expect(postGameHeadline(results, null)).toBe('Victory');
  });

  it('claims no win or loss for a draw, a halt or an interrupted game', () => {
    expect(postGameHeadline({ ending: 'gameOver', result: result(null) }, 'P1')).toBe('A draw');
    expect(postGameHeadline({ ending: 'gameOver', result: result(null, true) }, 'P1')).toBe(
      'Game over',
    );
    expect(postGameHeadline({ ending: 'hostAbandoned', result: null }, 'P1')).toBe('Game over');
    expect(postGameHeadline(null, 'P1')).toBe('Game over');
  });
});
