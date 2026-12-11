/**
 * Evolve (CR 702.100a): "Whenever a creature you control enters, if that creature's power is
 * greater than this creature's power and/or that creature's toughness is greater than this
 * creature's toughness, put a +1/+1 counter on this creature." An intervening-if, checked as the
 * creature enters and again on resolution, comparing the entered creature (last known
 * information once it has left) with this creature as it is then.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { moveObject } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import {
  conjure,
  copies,
  gameConfig,
  keywordCreature,
  oracle,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/evolve-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const cloudfinRaptor = pinned('Cloudfin Raptor');

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Island', typeLine: 'Basic Land — Island', manaCost: null, cmc: 0 });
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

/** A creature card put onto the battlefield from `seat`'s hand. */
function enter(ctx: GameContext, seat: string, pt: string): void {
  const card = conjure(ctx, seat, keywordCreature(`Evolve Test ${pt}`, '', '{2}', pt), 'hand');
  pumpStrict(moveObject(ctx, card, { zone: 'battlefield', controllerId: seat }));
}

/** Put pending triggers on the stack. */
const checkpoint = (ctx: GameContext) => pumpStrict(priorityCheckpoint(ctx));
function resolveStack(ctx: GameContext): void {
  checkpoint(ctx);
  while (ctx.state.stack.length > 0) pumpStrict(resolveTopOfStack(ctx));
}
const plusOnes = (perm: EnginePermanent) => perm.counters['+1/+1'] ?? 0;

describe('evolve', () => {
  it('evolve-pinned-interpret — each pinned card has one evolve trigger', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const evolve = def.triggers.filter((ability) => ability.description === 'Evolve');
      expect(evolve).toHaveLength(1);
      expect(evolve[0]?.trigger?.condition).toEqual({ kind: 'evolves' });
    }
  });

  it('evolve-greater-power — a 2/2 entering evolves Cloudfin Raptor (0/1)', () => {
    const ctx = pod('evolve-greater');
    const raptor = spawn(ctx, 'P1', cloudfinRaptor);
    enter(ctx, 'P1', '2/2');
    resolveStack(ctx);
    expect(plusOnes(raptor)).toBe(1);
    expect(computeCharacteristics(ctx, raptor).power).toBe(1);
  });

  it('evolve-toughness-only — a 0/2 has greater toughness, so it evolves too', () => {
    const ctx = pod('evolve-toughness');
    const raptor = spawn(ctx, 'P1', cloudfinRaptor);
    enter(ctx, 'P1', '0/2');
    resolveStack(ctx);
    expect(plusOnes(raptor)).toBe(1);
  });

  it('evolve-not-greater — an equal-or-smaller creature does not trigger it', () => {
    const ctx = pod('evolve-smaller');
    const raptor = spawn(ctx, 'P1', cloudfinRaptor);
    raptor.counters['+1/+1'] = 1;
    enter(ctx, 'P1', '1/2');
    checkpoint(ctx);
    expect(ctx.state.stack).toHaveLength(0);
    expect(plusOnes(raptor)).toBe(1);
  });

  it('evolve-rechecked — no counter if the Raptor grew past it before resolution', () => {
    const ctx = pod('evolve-recheck');
    const raptor = spawn(ctx, 'P1', cloudfinRaptor);
    enter(ctx, 'P1', '2/2');
    checkpoint(ctx);
    expect(ctx.state.stack).toHaveLength(1);
    raptor.counters['+1/+1'] = 2;
    while (ctx.state.stack.length > 0) pumpStrict(resolveTopOfStack(ctx));
    expect(plusOnes(raptor)).toBe(2);
  });

  it('evolve-opponent-creature — a creature an opponent controls does not evolve it', () => {
    const ctx = pod('evolve-opponent');
    const raptor = spawn(ctx, 'P1', cloudfinRaptor);
    enter(ctx, 'P2', '4/4');
    checkpoint(ctx);
    expect(ctx.state.stack).toHaveLength(0);
    expect(plusOnes(raptor)).toBe(0);
  });
});
