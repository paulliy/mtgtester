/**
 * "Whenever a creature you control enters, if you cast it, …" (The Sibsig Ceremony): "it" is the
 * creature that entered, so a creature put onto the battlefield, the ability's own token included,
 * does not trigger it (CR 603.4).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import type { GameContext } from '../src/state/types';
import { bear, conjure, oracle, spawn } from './fixtures';
import { battlefield, castFromHand, checkpoint, game, player, resolve } from './pr11-helpers';

const { cards } = JSON.parse(
  readFileSync(new URL('./fixtures/batch31-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const ceremony = cards.find((entry) => entry.card.name === 'The Sibsig Ceremony')!.card;

const raise = () =>
  oracle({
    name: 'Test Raise',
    typeLine: 'Sorcery',
    manaCost: '{B}',
    oracleText: 'Return target creature card from your graveyard to the battlefield.',
  });

/** P1 casts The Sibsig Ceremony itself, so its own cast record is there to be misread. */
function withCeremony(seed: string): GameContext {
  const ctx = game(seed);
  castFromHand(ctx, 'P1', ceremony, new Map(), { B: 3 });
  resolve(ctx);
  checkpoint(ctx);
  expect(battlefield(ctx, ceremony.name)).toHaveLength(1);
  return ctx;
}

describe('The Sibsig Ceremony — "if you cast it" reads the creature that entered', () => {
  it('destroys a creature you cast and makes one Zombie Druid, which does not trigger it', () => {
    const ctx = withCeremony('ceremony-cast');
    castFromHand(ctx, 'P1', bear(), new Map(), { G: 2 });
    resolve(ctx);
    checkpoint(ctx);
    expect(ctx.state.stack).toHaveLength(1);
    resolve(ctx);
    checkpoint(ctx);
    expect(battlefield(ctx, bear().name)).toHaveLength(0);
    expect(player(ctx, 'P1').graveyard.map((card) => card.name)).toContain(bear().name);
    expect(ctx.state.battlefield.filter((p) => p.isToken)).toHaveLength(1);
    expect(ctx.state.stack).toHaveLength(0);
  });

  it('works when the Ceremony itself was never cast', () => {
    const ctx = game('ceremony-put');
    spawn(ctx, 'P1', ceremony);
    castFromHand(ctx, 'P1', bear(), new Map(), { G: 2 });
    resolve(ctx);
    checkpoint(ctx);
    expect(ctx.state.stack).toHaveLength(1);
  });

  it('ignores a creature returned from the graveyard', () => {
    const ctx = withCeremony('ceremony-raise');
    const dead = conjure(ctx, 'P1', bear(), 'graveyard');
    castFromHand(ctx, 'P1', raise(), new Map([[0, dead.id]]), { B: 1 });
    resolve(ctx);
    checkpoint(ctx);
    expect(battlefield(ctx, bear().name)).toHaveLength(1);
    expect(ctx.state.stack).toHaveLength(0);
  });
});
