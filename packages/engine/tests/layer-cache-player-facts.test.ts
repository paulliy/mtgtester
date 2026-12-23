/**
 * The layer cache is keyed on what a pass reads. A static that reads a player's poison counters or
 * the life gained this turn kept its old answer when only that fact changed: Apostle of Invasion
 * had no double strike after an opponent's third poison counter (random-deck game 319).
 */
import { describe, expect, it } from 'vitest';
import { computeCharacteristics } from '../src/effects/continuous';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, spawn } from './fixtures';

function game(): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(3, forest) })),
      { seed: 'layer-player-facts' },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.turnNumber = 4;
  return ctx;
}

const keywords = (ctx: GameContext, perm: EnginePermanent): readonly string[] =>
  computeCharacteristics(ctx, perm).keywords;

describe('a static that reads a fact about a player', () => {
  it('Apostle of Invasion — follows an opponent up to three poison counters and back', () => {
    const ctx = game();
    const apostle = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Apostle of Invasion',
        typeLine: 'Creature — Phyrexian Angel',
        manaCost: '{4}{W}{W}',
        power: '4',
        toughness: '4',
        oracleText:
          'Flying\nCorrupted — As long as an opponent has three or more poison counters, this creature has double strike.',
      }),
    );
    const poison = (id: 'P1' | 'P2', n: number) => {
      playerById(ctx, id).poisonCounters = n;
      return keywords(ctx, apostle).includes('double strike');
    };
    expect(keywords(ctx, apostle)).toEqual(['flying']);
    expect(poison('P2', 2)).toBe(false);
    expect(poison('P2', 3)).toBe(true);
    expect(poison('P2', 0)).toBe(false);
    // Your own poison is not an opponent's.
    expect(poison('P1', 3)).toBe(false);
  });

  it('life gained this turn — is seen when the life total ends where it began', () => {
    const ctx = game();
    const shopkeep = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Ulna Alley Shopkeep',
        typeLine: 'Creature — Goblin Warlock',
        manaCost: '{2}{B}',
        power: '2',
        toughness: '3',
        oracleText:
          'Menace\nInfusion — This creature gets +2/+0 as long as you gained life this turn.',
      }),
    );
    expect(computeCharacteristics(ctx, shopkeep).power).toBe(2);
    // Gain 3, then pay 3: the life total is the same number again.
    ctx.state.lifeGainedThisTurn['P1'] = 3;
    ctx.state.lifeLostThisTurn['P1'] = 3;
    expect(computeCharacteristics(ctx, shopkeep).power).toBe(4);
  });
});
