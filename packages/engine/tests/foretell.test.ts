/**
 * Printed foretell (CR 702.143a): "During your turn, you may pay {2} and exile this card from
 * your hand face down. Cast it on a later turn for its foretell cost." The exile is a special
 * action; the later cast is the printed foretell cost, not the card's mana cost, and a Dream
 * Devourer's reduction applies only to cards *without* foretell.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { parseManaCost } from '../src/mana/cost';
import { addMana } from '../src/mana/pool';
import { playerById } from '../src/state/objects';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { bear, conjure, copies, forest, gameConfig, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/foretell-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const departTheRealm = pinned('Depart the Realm');
const vengefulReaper = pinned('Vengeful Reaper');
const dreamDevourer = pinned('Dream Devourer');
const PRINTED = fixture.cards.map((entry) => entry.card).filter((card) => card !== dreamDevourer);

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
const options = (ctx: GameContext, playerId = 'P1') =>
  computePriorityOptions(ctx, p(ctx, playerId));
const foretellOf = (ctx: GameContext, objectId: string, playerId = 'P1') =>
  options(ctx, playerId).find((option) => {
    const payload = option.payload as { kind: string; objectId?: string };
    return payload.kind === 'foretell' && payload.objectId === objectId;
  });
const castsOf = (ctx: GameContext, objectId: string) =>
  options(ctx).filter((option) => {
    const payload = option.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === objectId;
  });
const take = (
  ctx: GameContext,
  payload: PriorityActionPayload,
  targets: ReadonlyMap<number, string> = new Map(),
) => pumpStrict(applyPriorityAction(ctx, p(ctx, 'P1'), payload, { index: 0, targets }));
const generic = (n: number) => Array.from({ length: n }, () => ({ symbol: 'C' as const }));

function foretell(ctx: GameContext, card: OracleCard) {
  const inHand = conjure(ctx, 'P1', card, 'hand');
  addMana(p(ctx, 'P1'), generic(2));
  take(ctx, foretellOf(ctx, inHand.id)!.payload as PriorityActionPayload);
  return { inHand, exiled: ctx.state.exile.find((object) => object.cardId === inHand.cardId)! };
}

describe('printed foretell', () => {
  it('foretell-pinned-interpret — each pinned card records its printed foretell cost', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
    }
    for (const card of PRINTED) {
      const def = interpretCard(card);
      expect(def.modeled, `${card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const printed = card.oracleText.match(/Foretell ((?:\{[^}]+\})+)/)![1]!;
      expect(def.foretellCost).toEqual(parseManaCost(printed as never).cost);
    }
    expect(interpretCard(dreamDevourer).foretellCost).toBeUndefined();
  });

  it('foretell-special-action — on your turn, pay {2} and exile it face down, with no stack object', () => {
    const ctx = pod('foretell-exile');
    const { inHand, exiled } = foretell(ctx, departTheRealm);
    expect(p(ctx, 'P1').hand.some((card) => card.id === inHand.id)).toBe(false);
    expect(exiled.exiledFaceDown).toBe(true);
    expect(exiled.foretold).toEqual({ turn: 3, cost: parseManaCost('{U}').cost });
    expect(ctx.state.stack).toHaveLength(0);
    expect(p(ctx, 'P1').manaEntries).toEqual([]);
  });

  it('foretell-only-your-turn-and-with-two-mana — not on another turn, not without {2}', () => {
    const ctx = pod('foretell-timing');
    const inHand = conjure(ctx, 'P1', departTheRealm, 'hand');
    expect(foretellOf(ctx, inHand.id)).toBeUndefined();
    addMana(p(ctx, 'P1'), generic(1));
    expect(foretellOf(ctx, inHand.id)).toBeUndefined();
    addMana(p(ctx, 'P1'), generic(1));
    expect(foretellOf(ctx, inHand.id)).toBeDefined();
    ctx.state.currentTurnPlayer = 'P2';
    ctx.state.activePlayerIndex = 1;
    expect(foretellOf(ctx, inHand.id)).toBeUndefined();
  });

  it('foretell-cast-later-turn — cast only on a later turn, for the printed foretell cost', () => {
    const ctx = pod('foretell-cast');
    const { exiled } = foretell(ctx, departTheRealm);
    const target = spawn(ctx, 'P2', bear());
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }]);
    // Not the turn it was foretold.
    expect(castsOf(ctx, exiled.id)).toEqual([]);
    ctx.state.turnNumber += 4;
    const casts = castsOf(ctx, exiled.id);
    expect(casts.map((option) => option.description)).toEqual([
      'Cast Depart the Realm ({U}) (foretold)',
    ]);
    take(ctx, casts[0]!.payload as PriorityActionPayload, new Map([[0, target.id]]));
    expect(p(ctx, 'P1').manaEntries).toEqual([]);
    pumpStrict(resolveTopOfStack(ctx));
    expect(p(ctx, 'P2').hand.some((card) => card.cardId === target.cardId)).toBe(true);
    expect(p(ctx, 'P1').graveyard.some((card) => card.cardId === exiled.cardId)).toBe(true);
  });

  it('foretell-creature-enters — a foretold creature resolves onto the battlefield', () => {
    const ctx = pod('foretell-creature');
    const { exiled } = foretell(ctx, vengefulReaper);
    ctx.state.turnNumber += 4;
    addMana(p(ctx, 'P1'), [{ symbol: 'B' }]);
    expect(castsOf(ctx, exiled.id)).toEqual([]);
    addMana(p(ctx, 'P1'), generic(1));
    const cast = castsOf(ctx, exiled.id)[0]!;
    expect(cast.description).toBe('Cast Vengeful Reaper ({1}{B}) (foretold)');
    take(ctx, cast.payload as PriorityActionPayload);
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.battlefield.some((perm) => perm.cardId === exiled.cardId)).toBe(true);
  });

  it('foretell-hand-cast-unchanged — the card is still cast from hand for its mana cost', () => {
    const ctx = pod('foretell-hand');
    const inHand = conjure(ctx, 'P1', departTheRealm, 'hand');
    spawn(ctx, 'P2', bear());
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }]);
    expect(castsOf(ctx, inHand.id)).toEqual([]);
    addMana(p(ctx, 'P1'), generic(1));
    expect(castsOf(ctx, inHand.id).length).toBeGreaterThan(0);
  });

  it('foretell-printed-wins-over-devourer — Dream Devourer does not reduce a card that already has foretell', () => {
    const ctx = pod('foretell-devourer');
    spawn(ctx, 'P1', dreamDevourer);
    // {5}{U}{U} less {2} would be {3}{U}{U}; the printed foretell cost is {4}{U}{U}.
    const epiphany = foretell(ctx, pinned("Alrund's Epiphany")).exiled;
    expect(epiphany.foretold?.cost).toEqual(parseManaCost('{4}{U}{U}').cost);
  });
});
