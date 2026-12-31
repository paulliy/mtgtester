import { describe, expect, it } from 'vitest';
import type { GameEvent } from '@mtg/shared';
import { recentVisibleEvents } from '../src/view/view';

const event = (sequence: number, type = 'lifeChange'): GameEvent =>
  ({ sequence, turn: 1, type, actorSeat: 'P1', payload: { sequence } }) as unknown as GameEvent;
const sequences = (events: GameEvent[]) => events.map((entry) => entry.payload['sequence']);

describe('recentVisibleEvents', () => {
  it('returns the last visible events, oldest first, and skips the hidden ones', () => {
    const log = [event(1), event(2), event(3, 'draw'), event(4), event(5, 'decision')];
    expect(sequences(recentVisibleEvents(log, 'P1', 2))).toEqual([2, 4]);
    expect(sequences(recentVisibleEvents(log, 'P1', 15))).toEqual([1, 2, 4]);
  });

  it('reads only the end of a long log', () => {
    let reads = 0;
    const log = new Proxy(
      Array.from({ length: 10_000 }, (_, index) => event(index)),
      {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
          return Reflect.get(target, key, receiver) as unknown;
        },
      },
    );
    expect(sequences(recentVisibleEvents(log, 'P1', 3))).toEqual([9997, 9998, 9999]);
    expect(reads).toBe(3);
  });
});
