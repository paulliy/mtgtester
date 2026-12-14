/**
 * Batch 20 readings:
 * - "Until the end of your next turn, you may play those cards" (Reckless Impulse): the impulse
 *   grant survives cleanups until one in a later turn of its controller.
 * - "Spells you cast from your graveyard cost {1} less" (Gravebreaker Lamia) applies only to a
 *   cast from a graveyard (CR 601.2a); "During turns other than yours" (Geyser Drake) only on
 *   other players' turns.
 * The normal cast paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { costReductionFor } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { endUntilEotEffects } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { conjure, copies, gameConfig, island, oracle, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch20-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(20, island) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}

const flashbackSpell = oracle({
  name: 'Lab Recollection',
  typeLine: 'Sorcery',
  manaCost: '{2}{U}',
  oracleText: 'Draw a card.\nFlashback {3}{U}',
});

describe('batch 20', () => {
  it('batch20-parse', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.unmodeledReasons, card.name).toEqual([]);
    }
  });

  it('batch20-impulse-through-next-turn', () => {
    const ctx = pod('b20-impulse');
    const card = conjure(ctx, 'P1', island(), 'exile');
    card.playableUntilEotBy = 'P1';
    card.playableThroughNextTurn = { playerId: 'P1', grantedTurn: 3 };
    // This turn's cleanup and the opponent's turn keep it.
    endUntilEotEffects(ctx);
    expect(card.playableUntilEotBy).toBe('P1');
    ctx.state.currentTurnPlayer = 'P2';
    ctx.state.turnNumber = 4;
    endUntilEotEffects(ctx);
    expect(card.playableUntilEotBy).toBe('P1');
    // The cleanup of P1's next turn ends it.
    ctx.state.currentTurnPlayer = 'P1';
    ctx.state.turnNumber = 5;
    endUntilEotEffects(ctx);
    expect(card.playableUntilEotBy).toBeUndefined();
    expect(card.playableThroughNextTurn).toBeUndefined();
  });

  it('batch20-graveyard-reduction-only-from-graveyard', () => {
    const ctx = pod('b20-lamia');
    spawn(ctx, 'P1', pinned('Gravebreaker Lamia'));
    const card = conjure(ctx, 'P1', flashbackSpell, 'graveyard');
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId, undefined, 'graveyard')).toEqual(
      {
        generic: 1,
      },
    );
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId, undefined, 'hand')).toEqual({
      generic: 0,
    });
    // Its controller's only: an opponent's graveyard cast pays full price.
    expect(costReductionFor(ctx, 'P2', card.oracleId, card.cardId, undefined, 'graveyard')).toEqual(
      { generic: 0 },
    );
  });

  it('batch20-other-turn-reduction', () => {
    const ctx = pod('b20-drake');
    spawn(ctx, 'P1', pinned('Geyser Drake'));
    const card = conjure(ctx, 'P1', flashbackSpell, 'hand');
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId).generic).toBe(0);
    ctx.state.currentTurnPlayer = 'P2';
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId).generic).toBe(1);
  });
});
