/**
 * Miracle [cost] (CR 702.94a): "You may reveal this card from your hand as you draw it if it's
 * the first card you've drawn this turn. When you reveal this card this way, you may cast it by
 * paying [cost] rather than its mana cost." The cast happens as the trigger resolves, whatever
 * the card's normal timing; the miracle cost replaces the mana cost.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import type { PendingDecision } from '../src/decisions';
import { interpretCard } from '../src/cards/interpret';
import { drawCards } from '../src/effects/resolve';
import { parseManaCost } from '../src/mana/cost';
import { addMana } from '../src/mana/pool';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { runOpeningHands } from '../src/turn/mulligan';
import { playerById } from '../src/state/objects';
import type { EngineCardObject, GameContext } from '../src/state/types';
import {
  conjure,
  copies,
  gameConfig,
  keywordCreature,
  oracle,
  pick,
  pump,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/miracle-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const devastationTide = pinned('Devastation Tide');

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Island', typeLine: 'Basic Land — Island', manaCost: null, cmc: 0 });
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, basic) })),
      { seed },
    ),
  );
  // The miracle card is drawn on an opponent's turn: its timing does not matter.
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P2',
    activePlayerIndex: 1,
    turnNumber: 3,
    phase: 'beginning',
    step: 'upkeep',
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p1 = (ctx: GameContext) => playerById(ctx, 'P1');

/**
 * P1 draws `count` cards and everything resolves. `answers` maps an option type to take when
 * offered (reveal, cast or decline); returns the decisions seen.
 */
function drawAndResolve(ctx: GameContext, count: number, answers: string[]): PendingDecision[] {
  const seen: PendingDecision[] = [];
  const respond = (decision: PendingDecision) => {
    seen.push(decision);
    const index = decision.options.findIndex((option) => answers.includes(option.type));
    return index < 0 ? undefined : { index, targets: new Map() };
  };
  pump(drawCards(ctx, p1(ctx), count), respond, { strict: true });
  pump(priorityCheckpoint(ctx), respond, { strict: true });
  while (ctx.state.stack.length > 0) {
    pump(resolveTopOfStack(ctx), respond, { strict: true });
    pump(priorityCheckpoint(ctx), respond, { strict: true });
  }
  return seen;
}
const inHand = (ctx: GameContext, card: EngineCardObject) =>
  p1(ctx).hand.some((candidate) => candidate.cardId === card.cardId);

describe('miracle', () => {
  it('miracle-pinned-interpret — each pinned card records its miracle cost', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const [, cost] = entry.card.oracleText.match(/Miracle ((?:\{[^}]+\})+)/)!;
      expect(def.miracle).toEqual(parseManaCost(cost as never).cost);
    }
  });

  it('miracle-cast — the first draw reveals Devastation Tide and it is cast for {1}{U}', () => {
    const ctx = pod('miracle-cast');
    const tide = conjure(ctx, 'P1', devastationTide, 'library');
    const bear = spawn(ctx, 'P2', keywordCreature('Miracle Test Bear', ''));
    addMana(p1(ctx), [{ symbol: 'U' }, { symbol: 'C' }]);
    const seen = drawAndResolve(ctx, 1, ['revealMiracle', 'castMiracle', 'castFree']);
    expect(seen.some((decision) => /miracle cost \{1\}\{U\}/.test(decision.prompt))).toBe(true);
    expect(ctx.state.battlefield).not.toContain(bear);
    expect(playerById(ctx, 'P2').hand.some((card) => card.cardId === bear.cardId)).toBe(true);
    expect(p1(ctx).graveyard.some((card) => card.cardId === tide.cardId)).toBe(true);
    expect(p1(ctx).manaEntries).toHaveLength(0);
  });

  it("miracle-not-opening-hand — drawing the opening hand is not a turn's first draw", () => {
    const ctx = pod('miracle-opening-hand');
    ctx.state.turnNumber = 0;
    // The opening hand shuffles the library first, so make the miracle card the only card.
    p1(ctx).library = [];
    const tide = conjure(ctx, 'P1', devastationTide, 'library');
    const seen: PendingDecision[] = [];
    pump(
      runOpeningHands(ctx),
      (decision) => {
        seen.push(decision);
        return decision.decisionType === 'mulligan' ? pick(decision, 'Keep') : undefined;
      },
      { strict: true },
    );
    expect(inHand(ctx, tide)).toBe(true);
    expect(seen.some((decision) => /miracle/i.test(decision.prompt))).toBe(false);
    expect(ctx.state.pendingTriggers).toHaveLength(0);
  });

  it('miracle-not-first-draw — a miracle card that is not the first draw of the turn is not offered', () => {
    const ctx = pod('miracle-second');
    const tide = conjure(ctx, 'P1', devastationTide, 'library');
    p1(ctx).cardsDrawnThisTurn = 1;
    addMana(p1(ctx), [{ symbol: 'U' }, { symbol: 'C' }]);
    const seen = drawAndResolve(ctx, 1, ['revealMiracle', 'castMiracle', 'castFree']);
    expect(seen.some((decision) => /miracle/.test(decision.prompt))).toBe(false);
    expect(inHand(ctx, tide)).toBe(true);
  });

  it('miracle-second-card-of-a-draw — only the first card of a multi-card draw can be revealed', () => {
    const ctx = pod('miracle-multi');
    const tide = conjure(ctx, 'P1', devastationTide, 'library');
    // Drawn second: the filler on top is the first card drawn this turn.
    conjure(ctx, 'P1', keywordCreature('Miracle Test Filler', ''), 'library');
    addMana(p1(ctx), [{ symbol: 'U' }, { symbol: 'C' }]);
    const seen = drawAndResolve(ctx, 2, ['revealMiracle', 'castMiracle', 'castFree']);
    expect(seen.some((decision) => /miracle/.test(decision.prompt))).toBe(false);
    expect(inHand(ctx, tide)).toBe(true);
  });

  it('miracle-declined — not revealing it keeps it in hand and nothing is cast', () => {
    const ctx = pod('miracle-decline');
    const tide = conjure(ctx, 'P1', devastationTide, 'library');
    const bear = spawn(ctx, 'P2', keywordCreature('Miracle Test Bear', ''));
    addMana(p1(ctx), [{ symbol: 'U' }, { symbol: 'C' }]);
    drawAndResolve(ctx, 1, ['decline']);
    expect(inHand(ctx, tide)).toBe(true);
    expect(ctx.state.battlefield).toContain(bear);
    expect(p1(ctx).manaEntries).toHaveLength(2);
  });

  it('miracle-unpayable — revealed without the mana for its miracle cost, it stays in hand', () => {
    const ctx = pod('miracle-unpayable');
    const tide = conjure(ctx, 'P1', devastationTide, 'library');
    addMana(p1(ctx), [{ symbol: 'C' }, { symbol: 'C' }]);
    const seen = drawAndResolve(ctx, 1, ['revealMiracle', 'castMiracle', 'castFree']);
    expect(seen.some((decision) => /miracle cost/.test(decision.prompt))).toBe(false);
    expect(inHand(ctx, tide)).toBe(true);
  });
});
