/**
 * A hit asks each of its controller's permanents whether it watches damage. Every ask used to
 * digest the whole board again, so an attack by hundreds of tokens took half a minute (deck 8012).
 */
import { describe, expect, it } from 'vitest';

import { queueSourceDamage } from '../src/effects/source-damage';
import { createGame } from '../src/state/game';
import { engineWork, engineWorkSince } from '../src/work-counters';
import { copies, forest, gameConfig, oracle, spawn } from './fixtures';

describe('queueSourceDamage', () => {
  const digests = (bystanders: number): number => {
    const ctx = createGame(gameConfig([0, 1].map(() => ({ cards: copies(8, forest) }))));
    const squirrel = () =>
      oracle({ name: 'Test Squirrel', typeLine: 'Creature — Squirrel', oracleText: '' });
    const attacker = spawn(ctx, 'P1', squirrel());
    for (let i = 0; i < bystanders; i++) spawn(ctx, 'P1', squirrel());
    const before = engineWork();
    queueSourceDamage(ctx, attacker, attacker.id, 1, { playerId: 'P2' }, undefined);
    return engineWorkSince(before).layerDigests;
  };

  it('reads the board once for each hit, however many permanents there are', () => {
    expect(digests(40)).toBe(digests(5));
  });
});
