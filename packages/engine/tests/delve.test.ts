/**
 * Delve (CR 702.66a): "For each generic mana in this spell's total cost, you may exile a card
 * from your graveyard rather than pay that mana." It applies only after the total cost is
 * determined (CR 702.66b), pays generic mana only, and the exiled cards are not mana spent.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { addMana } from '../src/mana/pool';
import { playerById } from '../src/state/objects';
import { createGame } from '../src/state/game';
import type { EngineCardObject, EnginePermanent, GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import {
  conjure,
  copies,
  gameConfig,
  island,
  keywordCreature,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/delve-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const treasureCruise = pinned('Treasure Cruise');

const filler = () => keywordCreature('Delve Filler', '', '{1}', '1/1');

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
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p1 = (ctx: GameContext) => playerById(ctx, 'P1');
const castOption = (ctx: GameContext, card: EngineCardObject) =>
  computePriorityOptions(ctx, p1(ctx)).find((option) => {
    const payload = option.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === card.id;
  });
function fillGraveyard(ctx: GameContext, n: number): EngineCardObject[] {
  return Array.from({ length: n }, () => conjure(ctx, 'P1', filler(), 'graveyard'));
}

/** P1 controls an Exotic Orchard and P2 an Island, so the Orchard can make {U}. */
function orchardBoard(ctx: GameContext): EnginePermanent {
  const orchard = spawn(
    ctx,
    'P1',
    oracle({
      name: 'Exotic Orchard',
      typeLine: 'Land',
      manaCost: null,
      cmc: 0,
      power: null,
      toughness: null,
      oracleText: '{T}: Add one mana of any color that a land an opponent controls could produce.',
    }),
  );
  spawn(ctx, 'P2', island());
  return orchard;
}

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

describe('delve', () => {
  it('delve-pinned-interpret — each pinned card is modeled with the delve rule', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(def.ruleStatics.filter((rule) => rule.kind === 'delve')).toHaveLength(1);
    }
  });

  it('delve-pays-generic — Treasure Cruise for {U} with seven graveyard cards exiled', () => {
    const ctx = pod('delve-generic');
    const cruise = conjure(ctx, 'P1', treasureCruise, 'hand');
    const yard = fillGraveyard(ctx, 7);
    addMana(p1(ctx), [{ symbol: 'U' }]);
    const handBefore = p1(ctx).hand.length;
    castAndResolve(ctx, cruise);
    for (const card of yard)
      expect(ctx.state.exile.some((exiled) => exiled.cardId === card.cardId)).toBe(true);
    expect(p1(ctx).graveyard.map((card) => card.cardId)).toEqual([cruise.cardId]);
    expect(p1(ctx).hand.length).toBe(handBefore - 1 + 3);
    expect(p1(ctx).manaEntries).toHaveLength(0);
  });

  it('delve-mixes-with-mana — four graveyard cards and three mana pay the {7}', () => {
    const ctx = pod('delve-mixed');
    const cruise = conjure(ctx, 'P1', treasureCruise, 'hand');
    fillGraveyard(ctx, 4);
    addMana(p1(ctx), [{ symbol: 'U' }, { symbol: 'C' }, { symbol: 'C' }, { symbol: 'C' }]);
    castAndResolve(ctx, cruise);
    expect(ctx.state.exile).toHaveLength(4);
    expect(p1(ctx).manaEntries).toHaveLength(0);
  });

  it('delve-not-colored — graveyard cards never pay the {U}', () => {
    const ctx = pod('delve-colored');
    const cruise = conjure(ctx, 'P1', treasureCruise, 'hand');
    fillGraveyard(ctx, 10);
    addMana(p1(ctx), [{ symbol: 'C' }]);
    expect(castOption(ctx, cruise)).toBeUndefined();
  });

  it('delve-too-few — three graveyard cards and {U} cannot pay {7}{U}', () => {
    const ctx = pod('delve-few');
    const cruise = conjure(ctx, 'P1', treasureCruise, 'hand');
    fillGraveyard(ctx, 3);
    addMana(p1(ctx), [{ symbol: 'U' }]);
    expect(castOption(ctx, cruise)).toBeUndefined();
  });

  it('delve-stateful-planner — an Exotic Orchard on the board does not switch delve off', () => {
    // A variable-production source routes the payment through the stateful planner; its final
    // payment must still offer the graveyard cards.
    const ctx = pod('delve-stateful');
    const orchard = orchardBoard(ctx);
    const cruise = conjure(ctx, 'P1', treasureCruise, 'hand');
    fillGraveyard(ctx, 7);
    addMana(p1(ctx), [{ symbol: 'U' }]);
    castAndResolve(ctx, cruise);
    // The {7} is paid by graveyard cards, plus the Orchard if the payer chose to tap it.
    expect(ctx.state.exile.length + (orchard.tapped ? 1 : 0)).toBe(7);
    expect(ctx.state.exile.length).toBeGreaterThanOrEqual(6);
    expect(p1(ctx).graveyard.map((card) => card.cardId)).toContain(cruise.cardId);
    expect(p1(ctx).graveyard).toHaveLength(1 + 7 - ctx.state.exile.length);
    expect(p1(ctx).manaEntries).toHaveLength(0);
  });

  it('delve-stateful-with-orchard-mana — the Orchard makes the {U} and seven cards pay {7}', () => {
    const ctx = pod('delve-stateful-tap');
    const orchard = orchardBoard(ctx);
    const cruise = conjure(ctx, 'P1', treasureCruise, 'hand');
    fillGraveyard(ctx, 7);
    castAndResolve(ctx, cruise);
    expect(ctx.state.exile).toHaveLength(7);
    expect(orchard.tapped).toBe(true);
    expect(p1(ctx).graveyard.map((card) => card.cardId)).toEqual([cruise.cardId]);
  });

  it('delve-only-delve-spells — a spell without delve cannot use graveyard cards', () => {
    const ctx = pod('delve-other');
    const divination = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Delve Control Draw',
        typeLine: 'Sorcery',
        manaCost: '{2}{U}',
        cmc: 3,
        oracleText: 'Draw two cards.',
      }),
      'hand',
    );
    fillGraveyard(ctx, 5);
    addMana(p1(ctx), [{ symbol: 'U' }]);
    expect(castOption(ctx, divination)).toBeUndefined();
  });
});
