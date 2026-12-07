/**
 * Contract tests for the `rollDie` primitive, started with card:new --primitive: "Roll a d20"
 * (CR 706). The controller rolls a die with `sides` faces; the public result is emitted as a
 * `dieRolled` event and recorded in the resolution's scope, where later effects of the same
 * ability read it as the `dieRolled` Value. Contract tests may not use the scenario runner (their
 * evidence hashes this file's closure).
 */
import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/cards/ability';
import { validateCardDefinition } from '../src/cards/authoring-validation';
import { deriveCardCapabilities } from '../src/cards/capabilities';
import { EFFECT_REFERENCE_CONTRACTS } from '../src/cards/effect-reference-contracts';
import { interpretCard } from '../src/cards/interpret';
import { spell } from '../src/cards/templates';
import { executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, pumpStrict, spawn } from './fixtures';

const roll: Effect = { op: 'rollDie', sides: 20 };
const gainResult: Effect = { op: 'gainLife', amount: { kind: 'dieRolled' } };
const ability = spell({ effects: [roll, gainResult], description: 'Roll a d20, gain that much' });

function game(seed: string): GameContext {
  return createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(6, forest) })),
      { seed },
    ),
  );
}

const source = (ctx: GameContext) =>
  spawn(ctx, 'P1', oracle({ name: 'Contract Roller', typeLine: 'Artifact', manaCost: '{1}' }));
const life = (ctx: GameContext, seat: string) =>
  ctx.state.players.find((player) => player.id === seat)!.life;
const rolls = (ctx: GameContext) =>
  ctx.state.eventLog.filter((event) => event.type === 'dieRolled').map((event) => event.payload);
const sorcery = () =>
  interpretCard(oracle({ name: 'Contract Card', typeLine: 'Sorcery', manaCost: '{R}' }));

describe('rollDie primitive contract', () => {
  it('executes through a real spell or ability, with the engine path', () => {
    const seen = new Set<number>();
    for (const seed of ['roll-a', 'roll-b', 'roll-c', 'roll-d', 'roll-e', 'roll-f']) {
      const ctx = game(seed);
      const before = life(ctx, 'P1');
      pumpStrict(executeAbility(ctx, source(ctx), ability, []));
      const [event] = rolls(ctx);
      expect(rolls(ctx)).toHaveLength(1);
      expect(event!['player']).toBe('P1');
      expect(event!['sides']).toBe(20);
      const result = event!['result'] as number;
      expect(Number.isInteger(result)).toBe(true);
      expect(result).toBeGreaterThanOrEqual(1);
      expect(result).toBeLessThanOrEqual(20);
      // The later effect reads the same result the event made public.
      expect(life(ctx, 'P1') - before).toBe(result);
      seen.add(result);
    }
    // The die is random, not a fixed number.
    expect(seen.size).toBeGreaterThan(1);
  });

  it('does nothing it should not: the negative case', () => {
    // Rolling alone changes no life, zone, or other player; a d6 never rolls above 6.
    for (const seed of ['d6-a', 'd6-b', 'd6-c', 'd6-d', 'd6-e', 'd6-f', 'd6-g', 'd6-h']) {
      const ctx = game(seed);
      const lives = ctx.state.players.map((player) => player.life);
      const hands = ctx.state.players.map((player) => player.hand.length);
      const libraries = ctx.state.players.map((player) => player.library.length);
      const onField = ctx.state.battlefield.length;
      pumpStrict(
        executeAbility(
          ctx,
          source(ctx),
          spell({ effects: [{ op: 'rollDie', sides: 6 }], description: 'Roll a d6' }),
          [],
        ),
      );
      const [event] = rolls(ctx);
      expect(event!['sides']).toBe(6);
      expect(event!['result'] as number).toBeLessThanOrEqual(6);
      expect(ctx.state.players.map((player) => player.life)).toEqual(lives);
      expect(ctx.state.players.map((player) => player.hand.length)).toEqual(hands);
      expect(ctx.state.players.map((player) => player.library.length)).toEqual(libraries);
      expect(ctx.state.battlefield.length).toBe(onField + 1);
    }
  });

  it('validation rejects malformed IR for it', () => {
    const withEffects = (effects: unknown[]) =>
      validateCardDefinition({
        ...sorcery(),
        modeled: true,
        unmodeledReasons: [],
        spellAbility: spell({ effects: effects as Effect[], description: 'Roll' }),
      });
    expect(withEffects([roll, gainResult])).toEqual([]);
    expect(withEffects([{ op: 'rollDie' }]).length).toBeGreaterThan(0);
    expect(withEffects([{ op: 'rollDie', sides: 'twenty' }]).length).toBeGreaterThan(0);
    // The result exists only after a roll in the same ability.
    expect(withEffects([gainResult]).length).toBeGreaterThan(0);
    expect(withEffects([gainResult, roll]).length).toBeGreaterThan(0);
  });

  it('every reference it reads or writes resolves (effect-reference-contracts)', () => {
    // It reads no target slot or earlier result; it writes the `dieRolled` scope fact.
    expect(EFFECT_REFERENCE_CONTRACTS.rollDie).toEqual({});
  });

  it('its capability tag matches what the executor supports', () => {
    expect(deriveCardCapabilities({ ...sorcery(), spellAbility: ability })).toContain(
      'Effect.rollDie',
    );
  });
});
