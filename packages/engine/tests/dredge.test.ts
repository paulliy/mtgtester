/**
 * Dredge N (CR 702.52a): "As long as you have at least N cards in your library, if you would draw
 * a card, you may instead mill N cards and return this card from your graveyard to your hand."
 * A player with fewer than N cards in library can't dredge (CR 702.52b). A dredge is not a draw.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { drawCards } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { conjure, copies, gameConfig, oracle, pump } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/dredge-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const lifeFromTheLoam = pinned('Life from the Loam');
const shenanigans = pinned('Shenanigans');

function pod(seed: string, libraryCards = 8): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Forest', typeLine: 'Basic Land — Forest', manaCost: null, cmc: 0 });
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(libraryCards, basic) })),
      { seed },
    ),
  );
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

/** P1 draws `count`, answering the dredge offer with `pickName` (or drawing when null). */
function draw(ctx: GameContext, count: number, pickName: string | null) {
  const player = playerById(ctx, 'P1');
  return pump(
    drawCards(ctx, player, count),
    (decision) => {
      const index = decision.options.findIndex((option) =>
        pickName === null
          ? option.type === 'drawInstead'
          : option.type === 'dredge' && option.description.includes(pickName),
      );
      return index >= 0 ? { index, targets: new Map() } : undefined;
    },
    { strict: true },
  );
}

describe('dredge', () => {
  it('dredge-pinned-interpret — each pinned card records its dredge number', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const [, n] = entry.card.oracleText.match(/Dredge (\d+)/)!;
      expect(def.dredge).toBe(Number(n));
    }
  });

  it('dredge-replaces-draw — Life from the Loam mills three and returns instead of a draw', () => {
    const ctx = pod('dredge-replace');
    const p1 = playerById(ctx, 'P1');
    const loam = conjure(ctx, 'P1', lifeFromTheLoam, 'graveyard');
    const libraryBefore = p1.library.length;
    const drawnBefore = p1.cardsDrawnThisTurn;
    const { value, decisions } = draw(ctx, 1, 'Life from the Loam');
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.player).toBe('P1');
    expect(value).toBe(0);
    expect(p1.hand.map((card) => card.cardId)).toEqual([loam.cardId]);
    expect(p1.library.length).toBe(libraryBefore - 3);
    expect(p1.graveyard).toHaveLength(3);
    // Not a draw (CR 702.52a, 121.6).
    expect(p1.cardsDrawnThisTurn).toBe(drawnBefore);
  });

  it('dredge-decline-draws — declining draws the top card normally', () => {
    const ctx = pod('dredge-decline');
    const p1 = playerById(ctx, 'P1');
    const loam = conjure(ctx, 'P1', lifeFromTheLoam, 'graveyard');
    const top = p1.library[0]!;
    const { value } = draw(ctx, 1, null);
    expect(value).toBe(1);
    expect(p1.hand.map((card) => card.cardId)).toEqual([top.cardId]);
    expect(p1.graveyard.map((card) => card.cardId)).toEqual([loam.cardId]);
  });

  it('dredge-each-draw — every draw of a multi-card draw gets its own replacement', () => {
    const ctx = pod('dredge-each');
    const p1 = playerById(ctx, 'P1');
    conjure(ctx, 'P1', shenanigans, 'graveyard');
    // Draw two: dredge Shenanigans for the first, then it is in hand, so the second is a draw.
    const { value, decisions } = draw(ctx, 2, 'Shenanigans');
    expect(decisions).toHaveLength(1);
    expect(value).toBe(1);
    expect(p1.hand).toHaveLength(2);
  });

  it('dredge-library-too-small — fewer than N library cards: no offer, the draw happens', () => {
    const ctx = pod('dredge-small', 2);
    const p1 = playerById(ctx, 'P1');
    conjure(ctx, 'P1', lifeFromTheLoam, 'graveyard');
    expect(p1.library).toHaveLength(2);
    const { value, decisions } = draw(ctx, 1, null);
    expect(decisions).toHaveLength(0);
    expect(value).toBe(1);
  });

  it('dredge-only-own-graveyard — a dredge card in another player’s graveyard does nothing', () => {
    const ctx = pod('dredge-other');
    conjure(ctx, 'P2', lifeFromTheLoam, 'graveyard');
    const { decisions, value } = draw(ctx, 1, null);
    expect(decisions).toHaveLength(0);
    expect(value).toBe(1);
  });
});
