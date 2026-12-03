/**
 * Contract tests for the `noMaximumHandSizeForRestOfGame` primitive, started with card:new
 * --primitive: "You have no maximum hand size for the rest of the game" (Ancient Silver Dragon;
 * CR 402.2, 514.1). It sets a rule for its controller for good: it lives on no permanent, so it
 * survives its source leaving. Contract tests may not use the scenario runner (their evidence
 * hashes this file's closure).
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
import { hasNoMaximumHandSize } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, pumpStrict, spawn } from './fixtures';

const effect: Effect = { op: 'noMaximumHandSizeForRestOfGame' };
const ability = spell({ effects: [effect], description: 'No maximum hand size' });

function game(): GameContext {
  return createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(6, forest) })),
      { seed: 'no-max-hand-contract' },
    ),
  );
}

const sorcery = () =>
  interpretCard(oracle({ name: 'Contract Card', typeLine: 'Sorcery', manaCost: '{U}' }));

describe('noMaximumHandSizeForRestOfGame primitive contract', () => {
  it('executes through a real spell or ability, with the engine path', () => {
    const ctx = game();
    const source = spawn(
      ctx,
      'P1',
      oracle({ name: 'Contract Source', typeLine: 'Artifact', manaCost: '{1}' }),
    );
    expect(hasNoMaximumHandSize(ctx, 'P1')).toBe(false);
    pumpStrict(executeAbility(ctx, source, ability, []));
    expect(hasNoMaximumHandSize(ctx, 'P1')).toBe(true);
    expect(ctx.state.eventLog.some((event) => event.type === 'noMaximumHandSize')).toBe(true);
    // It is not tied to its source: removing the source leaves the rule in place.
    ctx.state.battlefield.splice(ctx.state.battlefield.indexOf(source), 1);
    expect(hasNoMaximumHandSize(ctx, 'P1')).toBe(true);
  });

  it('does nothing it should not: the negative case', () => {
    // Only the controller is freed; the opponent keeps a maximum hand size, and nothing else
    // about the game changes.
    const ctx = game();
    const source = spawn(
      ctx,
      'P1',
      oracle({ name: 'Contract Source', typeLine: 'Artifact', manaCost: '{1}' }),
    );
    const hands = ctx.state.players.map((player) => player.hand.length);
    const lives = ctx.state.players.map((player) => player.life);
    pumpStrict(executeAbility(ctx, source, ability, []));
    expect(hasNoMaximumHandSize(ctx, 'P2')).toBe(false);
    expect(
      ctx.state.players.find((player) => player.id === 'P2')!.noMaximumHandSizeForRestOfGame,
    ).toBeUndefined();
    expect(ctx.state.players.map((player) => player.hand.length)).toEqual(hands);
    expect(ctx.state.players.map((player) => player.life)).toEqual(lives);
  });

  it('validation rejects malformed IR for it', () => {
    const withEffect = (candidate: unknown) =>
      validateCardDefinition({
        ...sorcery(),
        modeled: true,
        unmodeledReasons: [],
        spellAbility: spell({ effects: [candidate as Effect], description: 'No max' }),
      });
    expect(withEffect(effect)).toEqual([]);
    expect(withEffect({ op: 'noMaximumHandSizeForRestOfGames' }).length).toBeGreaterThan(0);
  });

  it('every reference it reads or writes resolves (effect-reference-contracts)', () => {
    expect(EFFECT_REFERENCE_CONTRACTS.noMaximumHandSizeForRestOfGame).toEqual({});
  });

  it('its capability tag matches what the executor supports', () => {
    expect(deriveCardCapabilities({ ...sorcery(), spellAbility: ability })).toContain(
      'Effect.noMaximumHandSizeForRestOfGame',
    );
  });
});
