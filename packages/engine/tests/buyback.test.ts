/**
 * Buyback (CR 702.27a): "You may pay an additional [cost] as you cast this spell" and "If the
 * buyback cost was paid, put this spell into its owner's hand instead of into that player's
 * graveyard as it resolves." A spell that doesn't resolve (all its targets illegal, CR 608.2b)
 * goes to the graveyard as usual.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { bear, conjure, copies, forest, gameConfig, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/buyback-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const searingTouch = pinned('Searing Touch');
const labRats = pinned('Lab Rats');

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, forest) })),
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
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);

/** Offer of casting `objectId` with the buyback paid (`count` 1) or not (`count` 0). */
function castOption(ctx: GameContext, objectId: string, count: 0 | 1) {
  return computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return (
      payload.kind === 'castSpell' &&
      payload.objectId === objectId &&
      ((payload as { optionalCostCount?: number }).optionalCostCount ?? 0) === count
    );
  });
}

function cast(
  ctx: GameContext,
  card: OracleCard,
  mana: string[],
  buyback: 0 | 1,
  targetId?: string,
) {
  const inHand = conjure(ctx, 'P1', card, 'hand');
  addMana(
    p(ctx, 'P1'),
    mana.map((symbol) => ({ symbol }) as never),
  );
  const option = castOption(ctx, inHand.id, buyback);
  expect(option, `${card.name} castable with buyback ${buyback}`).toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: targetId === undefined ? new Map() : new Map([[0, targetId]]),
    }),
  );
  expect(ctx.state.stack).toHaveLength(1);
  return inHand;
}

const inHand = (ctx: GameContext, name: string) =>
  p(ctx, 'P1').hand.filter((card) => card.name === name).length;
const inGraveyard = (ctx: GameContext, name: string) =>
  p(ctx, 'P1').graveyard.filter((card) => card.name === name).length;

describe('buyback', () => {
  it('buyback-pinned-interpret — each pinned card has an optional buyback mana cost', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(def.optionalAdditionalCost?.mechanic, entry.card.name).toBe('buyback');
      expect(def.optionalAdditionalCost?.repeatable, entry.card.name).toBeUndefined();
    }
  });

  it('buyback-paid-returns-to-hand — Searing Touch with buyback deals its damage and comes back', () => {
    const ctx = pod('buyback-paid');
    cast(ctx, searingTouch, ['R', 'C', 'C', 'C', 'C'], 1, 'P2');
    pumpStrict(resolveTopOfStack(ctx));
    expect(p(ctx, 'P2').life).toBe(39);
    expect(inHand(ctx, searingTouch.name)).toBe(1);
    expect(inGraveyard(ctx, searingTouch.name)).toBe(0);
  });

  it('buyback-not-paid — without the extra cost the spell goes to the graveyard', () => {
    const ctx = pod('buyback-unpaid');
    cast(ctx, labRats, ['B'], 0);
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.battlefield.filter((perm) => perm.name === 'Rat')).toHaveLength(1);
    expect(inHand(ctx, labRats.name)).toBe(0);
    expect(inGraveyard(ctx, labRats.name)).toBe(1);
  });

  it('buyback-unaffordable — the buyback option is offered only when the extra cost can be paid', () => {
    const ctx = pod('buyback-cost');
    const card = conjure(ctx, 'P1', searingTouch, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'R' }, { symbol: 'C' }] as never);
    expect(castOption(ctx, card.id, 0)).toBeDefined();
    expect(castOption(ctx, card.id, 1)).toBeUndefined();
  });

  it('buyback-fizzle — a spell whose target is gone does not resolve and is not bought back', () => {
    const ctx = pod('buyback-fizzle');
    const victim = spawn(ctx, 'P2', bear());
    cast(ctx, searingTouch, ['R', 'C', 'C', 'C', 'C'], 1, victim.id);
    ctx.state.battlefield.splice(ctx.state.battlefield.indexOf(victim), 1);
    pumpStrict(resolveTopOfStack(ctx));
    expect(inHand(ctx, searingTouch.name)).toBe(0);
    expect(inGraveyard(ctx, searingTouch.name)).toBe(1);
  });
});
