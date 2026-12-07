/**
 * Suspend N—[cost] (CR 702.62a): any time you could cast the card, you may pay [cost] and exile it
 * from your hand with N time counters (a special action, CR 116.2f). At the beginning of your
 * upkeep, if it is suspended, remove a time counter. When the last is removed, if it's exiled,
 * you may play it without paying its mana cost; a creature spell cast this way gains haste.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { endUntilEotEffects } from '../src/effects/resolve';
import { parseManaCost } from '../src/mana/cost';
import { addMana } from '../src/mana/pool';
import { moveObject, playerById } from '../src/state/objects';
import { createGame } from '../src/state/game';
import type { EngineCardObject, GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { queueSuspendUpkeepTriggers } from '../src/turn/turn';
import { conjure, copies, gameConfig, oracle, pump, pumpStrict, spawn } from './fixtures';
import type { PendingDecision } from '../src/decisions';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/suspend-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const searchForTomorrow = pinned('Search for Tomorrow');
const lotusBloom = pinned('Lotus Bloom');
const starWhale = pinned('Star Whale');
const ancestralVision = pinned('Ancestral Vision');

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Forest', typeLine: 'Basic Land — Forest', manaCost: null, cmc: 0 });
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

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const suspendOf = (ctx: GameContext, objectId: string) =>
  computePriorityOptions(ctx, p(ctx, 'P1')).find((option) => {
    const payload = option.payload as { kind: string; objectId?: string };
    return payload.kind === 'suspend' && payload.objectId === objectId;
  });
const castsOf = (ctx: GameContext, objectId: string) =>
  computePriorityOptions(ctx, p(ctx, 'P1')).filter((option) => {
    const payload = option.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === objectId;
  });

/** Suspend `card` from P1's hand, paying with plenty of mana; returns the exiled object. */
function suspend(ctx: GameContext, card: OracleCard): EngineCardObject {
  const inHand = conjure(ctx, 'P1', card, 'hand');
  addMana(p(ctx, 'P1'), [
    { symbol: 'G' },
    { symbol: 'U' },
    { symbol: 'B' },
    { symbol: 'R' },
    { symbol: 'W' },
    { symbol: 'C' },
  ]);
  const option = suspendOf(ctx, inHand.id);
  if (option === undefined) throw new Error(`suspend not offered for ${card.name}`);
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
  p(ctx, 'P1').manaEntries = [];
  return ctx.state.exile.find((object) => object.cardId === inHand.cardId)!;
}

/** Begin `playerId`'s upkeep and let every trigger resolve; `cast` answers the free-cast offer. */
function upkeep(ctx: GameContext, playerId: string, cast = true): PendingDecision[] {
  const index = ctx.state.turnOrder.indexOf(playerId);
  Object.assign(ctx.state, {
    currentTurnPlayer: playerId,
    activePlayerIndex: index,
    turnNumber: ctx.state.turnNumber + 1,
    phase: 'beginning',
    step: 'upkeep',
  });
  queueSuspendUpkeepTriggers(ctx);
  return pump(
    runPrioritySequence(ctx),
    (decision) => {
      const pass = decision.options.findIndex((option) => option.type === 'pass');
      if (pass >= 0) return { index: pass, targets: new Map() };
      const free = decision.options.findIndex((option) =>
        cast ? option.type === 'castFree' : option.type === 'decline',
      );
      return { index: Math.max(free, 0), targets: new Map() };
    },
    { strict: true },
  ).decisions;
}

describe('suspend', () => {
  it('suspend-pinned-interpret — each pinned card records its time counters and suspend cost', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const [, n, cost] = entry.card.oracleText.match(/Suspend (\d+)—((?:\{[^}]+\})+)/)!;
      expect(def.suspend).toEqual({
        timeCounters: Number(n),
        cost: parseManaCost(cost as never).cost,
      });
    }
  });

  it('suspend-special-action — pays the suspend cost and exiles the card face up with its time counters, using no stack', () => {
    const ctx = pod('suspend-action');
    const exiled = suspend(ctx, searchForTomorrow);
    expect(exiled.timeCounters).toBe(2);
    expect(exiled.exiledFaceDown).toBeUndefined();
    expect(ctx.state.stack).toHaveLength(0);
    expect(p(ctx, 'P1').hand).toHaveLength(0);
  });

  it('suspend-timing-and-cost — offered when you could cast it and can pay the suspend cost', () => {
    const ctx = pod('suspend-timing');
    const card = conjure(ctx, 'P1', searchForTomorrow, 'hand');
    expect(suspendOf(ctx, card.id)).toBeUndefined();
    addMana(p(ctx, 'P1'), [{ symbol: 'G' }]);
    expect(suspendOf(ctx, card.id)?.description).toBe(
      'Suspend Search for Tomorrow ({G}, 2 time counters)',
    );
    // A sorcery: not during combat, and not on another player's turn.
    ctx.state.phase = 'combat';
    ctx.state.step = 'declareAttackers';
    expect(suspendOf(ctx, card.id)).toBeUndefined();
    Object.assign(ctx.state, {
      phase: 'precombatMain',
      step: null,
      currentTurnPlayer: 'P2',
      activePlayerIndex: 1,
    });
    expect(suspendOf(ctx, card.id)).toBeUndefined();
  });

  it('suspend-no-mana-cost — a card with no mana cost is never cast from hand, only suspended', () => {
    const ctx = pod('suspend-no-cost');
    const bloom = conjure(ctx, 'P1', lotusBloom, 'hand');
    const vision = conjure(ctx, 'P1', ancestralVision, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }, { symbol: 'C' }]);
    expect(castsOf(ctx, bloom.id)).toEqual([]);
    expect(castsOf(ctx, vision.id)).toEqual([]);
    expect(suspendOf(ctx, bloom.id)).toBeDefined();
    expect(suspendOf(ctx, vision.id)).toBeDefined();
  });

  it('suspend-upkeep-counter — removes one time counter at its owner’s upkeep only', () => {
    const ctx = pod('suspend-upkeep');
    const exiled = suspend(ctx, searchForTomorrow);
    upkeep(ctx, 'P2');
    expect(exiled.timeCounters).toBe(2);
    upkeep(ctx, 'P1');
    expect(exiled.timeCounters).toBe(1);
    expect(ctx.state.exile).toContain(exiled);
  });

  it('suspend-last-counter-cast — when the last counter is removed, it is cast for free and resolves', () => {
    const ctx = pod('suspend-cast');
    const exiled = suspend(ctx, searchForTomorrow);
    upkeep(ctx, 'P1');
    const lands = ctx.state.battlefield.filter((perm) => perm.controllerId === 'P1').length;
    const decisions = upkeep(ctx, 'P1');
    expect(decisions.some((decision) => /last time counter/.test(decision.prompt))).toBe(true);
    expect(ctx.state.exile.some((card) => card.cardId === exiled.cardId)).toBe(false);
    expect(p(ctx, 'P1').graveyard.some((card) => card.cardId === exiled.cardId)).toBe(true);
    expect(ctx.state.battlefield.filter((perm) => perm.controllerId === 'P1')).toHaveLength(
      lands + 1,
    );
    // Nothing left to trigger on later upkeeps.
    upkeep(ctx, 'P1');
    expect(ctx.state.stack).toHaveLength(0);
  });

  it('suspend-decline — declining leaves it exiled with no counters, and it never triggers again', () => {
    const ctx = pod('suspend-decline');
    const exiled = suspend(ctx, lotusBloom);
    upkeep(ctx, 'P1', false);
    upkeep(ctx, 'P1', false);
    upkeep(ctx, 'P1', false);
    expect(exiled.timeCounters).toBe(0);
    expect(ctx.state.exile).toContain(exiled);
    expect(upkeep(ctx, 'P1')).toEqual([]);
    expect(ctx.state.battlefield.some((perm) => perm.cardId === exiled.cardId)).toBe(false);
  });

  it('suspend-left-exile — a card that left exile is no longer suspended and does nothing', () => {
    const ctx = pod('suspend-left');
    const exiled = suspend(ctx, searchForTomorrow);
    pumpStrict(moveObject(ctx, exiled, { zone: 'graveyard' }));
    expect(upkeep(ctx, 'P1')).toEqual([]);
    expect(p(ctx, 'P1').graveyard.some((card) => card.cardId === exiled.cardId)).toBe(true);
  });

  it('suspend-creature-haste — a creature cast with suspend has haste past the end of the turn', () => {
    const ctx = pod('suspend-haste');
    const exiled = suspend(ctx, starWhale);
    exiled.timeCounters = 1;
    upkeep(ctx, 'P1');
    const whale = ctx.state.battlefield.find((perm) => perm.cardId === exiled.cardId)!;
    expect(whale).toBeDefined();
    expect(computeCharacteristics(ctx, whale).keywords).toContain('haste');
    endUntilEotEffects(ctx);
    expect(computeCharacteristics(ctx, whale).keywords).toContain('haste');
  });

  it('suspend-noncreature-no-haste — a noncreature permanent gets no haste', () => {
    const ctx = pod('suspend-bloom');
    const exiled = suspend(ctx, lotusBloom);
    exiled.timeCounters = 1;
    upkeep(ctx, 'P1');
    const bloom = ctx.state.battlefield.find((perm) => perm.cardId === exiled.cardId)!;
    expect(bloom).toBeDefined();
    expect(computeCharacteristics(ctx, bloom).keywords).not.toContain('haste');
  });

  it("suspend-card-prohibition — Deafening Silence's one noncreature spell also stops suspending one (CR 702.62c)", () => {
    const ctx = pod('suspend-silence');
    const silence = oracle({
      name: 'Lab Silence',
      typeLine: 'Enchantment',
      manaCost: '{W}',
      oracleText: "Each player can't cast more than one noncreature spell each turn.",
    });
    expect(interpretCard(silence).modeled).toBe(true);
    spawn(ctx, 'P2', silence);
    const sorcery = conjure(ctx, 'P1', searchForTomorrow, 'hand');
    const creature = conjure(ctx, 'P1', starWhale, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'G' }, { symbol: 'U' }, { symbol: 'U' }, { symbol: 'C' }]);
    expect(suspendOf(ctx, sorcery.id)).toBeDefined();
    p(ctx, 'P1').noncreatureSpellsCastThisTurn = 1;
    expect(suspendOf(ctx, sorcery.id)).toBeUndefined();
    // A creature card is not a noncreature spell: still suspendable.
    expect(suspendOf(ctx, creature.id)).toBeDefined();
  });
});
