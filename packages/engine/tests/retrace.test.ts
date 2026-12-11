/**
 * Retrace (CR 702.81a): "You may cast this card from your graveyard by discarding a land card as
 * an additional cost to cast it." It pays its mana cost as usual; a nonland card can't be
 * discarded for it, and the card goes back to the graveyard as it resolves, so it can be
 * retraced again.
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
import type { EngineCardObject, GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { conjure, copies, gameConfig, keywordCreature, oracle, pump, pumpStrict } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/retrace-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const wormHarvest = pinned('Worm Harvest');

const forest = () =>
  oracle({ name: 'Basic Forest', typeLine: 'Basic Land — Forest', manaCost: null, cmc: 0 });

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

const p1 = (ctx: GameContext) => playerById(ctx, 'P1');
const castOption = (ctx: GameContext, card: EngineCardObject) =>
  computePriorityOptions(ctx, p1(ctx)).find((option) => {
    const payload = option.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === card.id;
  });
const harvestMana = (ctx: GameContext) =>
  addMana(p1(ctx), [
    { symbol: 'B' },
    { symbol: 'B' },
    { symbol: 'G' },
    { symbol: 'C' },
    { symbol: 'C' },
  ]);

function castAndResolve(ctx: GameContext, card: EngineCardObject): void {
  const option = castOption(ctx, card);
  if (option === undefined) throw new Error('cast not offered');
  pumpStrict(
    applyPriorityAction(ctx, p1(ctx), option.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
  pump(
    runPrioritySequence(ctx),
    (decision) => {
      const pass = decision.options.findIndex((candidate) => candidate.type === 'pass');
      return pass >= 0 ? { index: pass, targets: new Map() } : undefined;
    },
    { strict: true },
  );
}
const worms = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) => perm.isToken && perm.name === 'Worm');

describe('retrace', () => {
  it('retrace-pinned-interpret — each pinned card can be cast from the graveyard by discarding a land', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const retrace = def.alternativeCasts?.find((alt) => alt.description.startsWith('Retrace'));
      expect(retrace?.from).toBe('graveyard');
      expect(retrace?.costs).toEqual([
        { kind: 'discardCard', selector: { kind: 'type', value: 'Land' } },
      ]);
    }
  });

  it('retrace-cast — Worm Harvest is cast from the graveyard, the discarded land counts, and it returns there', () => {
    const ctx = pod('retrace-cast');
    const harvest = conjure(ctx, 'P1', wormHarvest, 'graveyard');
    conjure(ctx, 'P1', forest(), 'graveyard');
    const land = conjure(ctx, 'P1', forest(), 'hand');
    harvestMana(ctx);
    castAndResolve(ctx, harvest);
    expect(p1(ctx).graveyard.some((card) => card.cardId === land.cardId)).toBe(true);
    expect(p1(ctx).hand).toHaveLength(0);
    // Two land cards in the graveyard as it resolves: the one there and the one discarded.
    expect(worms(ctx)).toHaveLength(2);
    expect(p1(ctx).graveyard.some((card) => card.cardId === harvest.cardId)).toBe(true);
    expect(p1(ctx).manaEntries).toHaveLength(0);
  });

  it('retrace-needs-a-land — with only a nonland card in hand it cannot be retraced', () => {
    const ctx = pod('retrace-nonland');
    const harvest = conjure(ctx, 'P1', wormHarvest, 'graveyard');
    conjure(ctx, 'P1', keywordCreature('Retrace Test Bear', ''), 'hand');
    harvestMana(ctx);
    expect(castOption(ctx, harvest)).toBeUndefined();
  });

  it('retrace-needs-the-mana — a land in hand is not enough without its mana cost', () => {
    const ctx = pod('retrace-mana');
    const harvest = conjure(ctx, 'P1', wormHarvest, 'graveyard');
    conjure(ctx, 'P1', forest(), 'hand');
    addMana(p1(ctx), [{ symbol: 'B' }]);
    expect(castOption(ctx, harvest)).toBeUndefined();
  });
});
