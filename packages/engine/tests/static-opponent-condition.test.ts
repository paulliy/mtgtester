/**
 * "As long as an opponent controls …" on a static ability (Night Revelers, the Scarabs). The
 * condition reads permanents' characteristics, so it is answered inside the layer pass (CR
 * 613.8a). Asked before the pass it started another one, without end, and every game with such a
 * card on the battlefield crashed.
 */
import { describe, expect, it } from 'vitest';
import { validateCardDefinition } from '../src/cards/authoring-validation';
import type { Condition } from '../src/cards/condition';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, spawn } from './fixtures';

const revelers = () =>
  oracle({
    name: 'Night Revelers',
    typeLine: 'Creature — Vampire',
    subtypes: ['Vampire'],
    manaCost: '{4}{B}',
    power: '4',
    toughness: '4',
    oracleText: 'This creature has haste as long as an opponent controls a Human.',
  });

const human = () =>
  oracle({
    name: 'Test Human',
    typeLine: 'Creature — Human',
    subtypes: ['Human'],
    manaCost: '{W}',
    power: '1',
    toughness: '1',
  });

function game(): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1, 2].map(() => ({ cards: copies(3, forest) })),
      { seed: 'opponent-condition' },
    ),
  );
  ctx.strictInvariants = true;
  return ctx;
}

describe('a static ability with "as long as an opponent controls"', () => {
  it('applies only while an opponent controls a match', () => {
    const ctx = game();
    const perm = spawn(ctx, 'P1', revelers());
    const hasHaste = () => computeCharacteristics(ctx, perm).keywords.includes('haste');
    expect(hasHaste()).toBe(false);
    spawn(ctx, 'P1', human());
    expect(hasHaste()).toBe(false);
    const theirs = spawn(ctx, 'P3', human());
    expect(hasHaste()).toBe(true);
    ctx.state.battlefield = ctx.state.battlefield.filter((each) => each !== theirs);
    expect(hasHaste()).toBe(false);
  });

  it('counts each opponent alone', () => {
    const ctx = game();
    const perm = spawn(ctx, 'P1', revelers());
    const def = ctx.defs.get(perm.oracleId)!;
    ctx.defs.set(perm.oracleId, {
      ...def,
      staticEffects: def.staticEffects.map((effect) => ({
        ...effect,
        condition: { ...(effect.condition as Condition & { kind: 'anOpponentControls' }), n: 2 },
      })),
    });
    const hasHaste = () => computeCharacteristics(ctx, perm).keywords.includes('haste');
    spawn(ctx, 'P2', human());
    spawn(ctx, 'P3', human());
    expect(hasHaste()).toBe(false);
    spawn(ctx, 'P3', human());
    expect(hasHaste()).toBe(true);
  });

  it('refuses a static condition that would start another layer pass', () => {
    const def = interpretCard(revelers());
    expect(validateCardDefinition(def)).toEqual([]);
    const opponent = def.staticEffects[0]!.condition!;
    const withCondition = (condition: Condition) =>
      validateCardDefinition({
        ...def,
        staticEffects: def.staticEffects.map((effect) => ({ ...effect, condition })),
      }).map((issue) => issue.message);
    for (const condition of [
      { kind: 'not', of: opponent },
      { kind: 'allOf', of: [{ kind: 'yourTurn' }, opponent] },
      { kind: 'totalCreaturePower', scope: 'you', cmp: '>=', n: 8 },
    ] satisfies Condition[])
      expect(withCondition(condition)).toContain(
        'static condition the layer engine cannot evaluate',
      );
    expect(withCondition({ kind: 'not', of: { kind: 'yourTurn' } })).toEqual([]);
  });
});
