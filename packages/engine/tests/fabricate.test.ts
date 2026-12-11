/**
 * Fabricate N (CR 702.123a): "When this permanent enters, you may put N +1/+1 counters on it. If
 * you don't, create N 1/1 colorless Servo artifact creature tokens." Counters need the permanent
 * still on the battlefield; if it has left, only the Servos can be made.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import type { PendingDecision } from '../src/decisions';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { moveObject } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { conjure, copies, gameConfig, oracle, pump, pumpStrict } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/fabricate-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const enthusiast = pinned('Weaponcraft Enthusiast');

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Swamp', typeLine: 'Basic Land — Swamp', manaCost: null, cmc: 0 });
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, basic) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 3,
    phase: 'precombatMain',
    step: null,
  });
  return ctx;
}

function enterEnthusiast(ctx: GameContext): EnginePermanent {
  const card = conjure(ctx, 'P1', enthusiast, 'hand');
  pumpStrict(moveObject(ctx, card, { zone: 'battlefield', controllerId: 'P1' }));
  pumpStrict(priorityCheckpoint(ctx));
  return ctx.state.battlefield.find((perm) => perm.cardId === card.cardId)!;
}

/** Resolve the stack, answering the fabricate choice with `type`; returns the decisions seen. */
function resolveWith(ctx: GameContext, type: string): PendingDecision[] {
  const seen: PendingDecision[] = [];
  while (ctx.state.stack.length > 0)
    pump(
      resolveTopOfStack(ctx),
      (decision) => {
        seen.push(decision);
        const index = decision.options.findIndex((option) => option.type === type);
        return index < 0 ? undefined : { index, targets: new Map() };
      },
      { strict: true },
    );
  return seen;
}
const servos = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) => perm.isToken && perm.name === 'Servo');

describe('fabricate', () => {
  it('fabricate-pinned-interpret — each pinned card has a fabricate 2 enters trigger', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const effects = def.triggers.flatMap((ability) => ability.effects);
      expect(effects).toContainEqual({ op: 'fabricate', count: 2 });
    }
  });

  it('fabricate-counters — choosing counters makes Weaponcraft Enthusiast a 2/2 and no Servos', () => {
    const ctx = pod('fabricate-counters');
    const perm = enterEnthusiast(ctx);
    resolveWith(ctx, 'fabricateCounters');
    expect(perm.counters['+1/+1']).toBe(2);
    expect(computeCharacteristics(ctx, perm).power).toBe(2);
    expect(servos(ctx)).toHaveLength(0);
  });

  it('fabricate-servos — declining the counters creates two 1/1 Servo artifact creatures', () => {
    const ctx = pod('fabricate-servos');
    const perm = enterEnthusiast(ctx);
    resolveWith(ctx, 'fabricateServos');
    expect(perm.counters['+1/+1'] ?? 0).toBe(0);
    const tokens = servos(ctx);
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      const chars = computeCharacteristics(ctx, token);
      expect(chars.types).toEqual(expect.arrayContaining(['Artifact', 'Creature']));
      expect(chars.colors).toEqual([]);
      expect([chars.power, chars.toughness]).toEqual([1, 1]);
      expect(token.controllerId).toBe('P1');
    }
  });

  it('fabricate-source-gone — if it left the battlefield, the Servos are made without a choice', () => {
    const ctx = pod('fabricate-gone');
    const perm = enterEnthusiast(ctx);
    pumpStrict(moveObject(ctx, perm, { zone: 'hand' }));
    const seen = resolveWith(ctx, 'fabricateCounters');
    expect(seen.some((decision) => /fabricate/i.test(decision.prompt))).toBe(false);
    expect(servos(ctx)).toHaveLength(2);
  });
});
