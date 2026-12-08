/**
 * Life gained this turn (CR 119.10): the per-player total every life-gain event adds to, cleared
 * as each turn begins. It backs the intervening-if "if you gained life this turn" / "gained N or
 * more life this turn" / "gained or lost life this turn", the amount "the amount of life you
 * gained this turn", and Mortality Spear's conditional self cost reduction. The end-step and
 * cast-path behavior is in the scenario files for The Gaffer, Mortality Spear, Starlit
 * Soothsayer, Defiling Daemogoth and Courier Bat.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { gainLife, loseLife } from '../src/effects/resolve';
import { evaluateValueIn } from '../src/effects/values';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { copies, forest, gameConfig, pump } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/life-gained-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };

const game = () =>
  createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(8, forest) })),
      { seed: 'life-gained' },
    ),
  );

describe('life gained this turn', () => {
  it('life-gained-pinned-interpret — each pinned card is modeled and reads the turn total', () => {
    for (const { card } of fixture.cards) {
      const definition = interpretCard(card);
      expect(definition.modeled, `${card.name}: ${definition.unmodeledReasons.join('; ')}`).toBe(
        true,
      );
      expect(JSON.stringify(definition), card.name).toMatch(
        /lifeGainedThisTurn|youLostLifeThisTurn/,
      );
    }
  });

  it('life-gained-sums-events — two gains add up, and only for the player who gained', () => {
    const ctx = game();
    const p1 = playerById(ctx, 'P1');
    pump(gainLife(ctx, p1, 3), undefined, { strict: true });
    pump(gainLife(ctx, p1, 1), undefined, { strict: true });
    expect(evaluateValueIn(ctx, { kind: 'lifeGainedThisTurn' }, { controllerId: 'P1' })).toBe(4);
    expect(evaluateValueIn(ctx, { kind: 'lifeGainedThisTurn' }, { controllerId: 'P2' })).toBe(0);
  });

  it('life-gained-ignores-loss — losing life is not gaining it, but youLostLifeThisTurn sees it', () => {
    const ctx = game();
    loseLife(ctx, playerById(ctx, 'P1'), 2);
    expect(evaluateValueIn(ctx, { kind: 'lifeGainedThisTurn' }, { controllerId: 'P1' })).toBe(0);
    expect(evaluateValueIn(ctx, { kind: 'youLostLifeThisTurn' }, { controllerId: 'P1' })).toBe(1);
    expect(evaluateValueIn(ctx, { kind: 'youLostLifeThisTurn' }, { controllerId: 'P2' })).toBe(0);
  });

  it('life-gained-zero-gain — a gain of 0 does not count as gaining life', () => {
    const ctx = game();
    pump(gainLife(ctx, playerById(ctx, 'P1'), 0), undefined, { strict: true });
    expect(evaluateValueIn(ctx, { kind: 'lifeGainedThisTurn' }, { controllerId: 'P1' })).toBe(0);
  });
});
