/**
 * Madness [cost] (CR 702.35a): "If a player would discard this card, that player discards it, but
 * exiles it instead of putting it into their graveyard" and "When this card is exiled this way,
 * its owner may cast it by paying [cost] rather than paying its mana cost. If that player
 * doesn't, they put this card into their graveyard." The cast happens as the trigger resolves,
 * whatever the card's normal timing, and the madness cost is paid like any alternative cost.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { registerWhiteBlackControlTergridOverrides } from '../src/cards/overrides/white-black-control-tergrid';
import { parseManaCost } from '../src/mana/cost';
import { addMana } from '../src/mana/pool';
import { discardCard, playerById } from '../src/state/objects';
import { createGame } from '../src/state/game';
import type { EngineCardObject, GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import type { PendingDecision } from '../src/decisions';
import { conjure, copies, gameConfig, oracle, pump, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/madness-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const fieryTemper = pinned('Fiery Temper');
const tergrid = (
  JSON.parse(
    readFileSync(new URL('./fixtures/white-black-control-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.find((entry) => entry.card.name === "Tergrid, God of Fright // Tergrid's Lantern")!.card;
beforeAll(() => registerWhiteBlackControlTergridOverrides());
const bloodmadVampire = pinned('Bloodmad Vampire');

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Mountain', typeLine: 'Basic Land — Mountain', manaCost: null, cmc: 0 });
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
const inZone = (cards: readonly EngineCardObject[], card: EngineCardObject) =>
  cards.some((candidate) => candidate.cardId === card.cardId);

/**
 * Discard `card` from P1's hand and let everything resolve. `cast` answers the madness offer;
 * a target prompt picks `targetId`.
 */
function discardAndResolve(
  ctx: GameContext,
  card: EngineCardObject,
  cast: boolean,
  targetId?: string,
): PendingDecision[] {
  const decisions: PendingDecision[] = [];
  decisions.push(...pump(discardCard(ctx, card, 'P1'), undefined, { strict: true }).decisions);
  decisions.push(
    ...pump(
      runPrioritySequence(ctx),
      (decision) => {
        const pass = decision.options.findIndex((option) => option.type === 'pass');
        if (pass >= 0) return { index: pass, targets: new Map() };
        const madness = decision.options.findIndex((option) =>
          cast ? option.type === 'castMadness' : option.type === 'decline',
        );
        if (madness >= 0) return { index: madness, targets: new Map() };
        if (decision.decisionType === 'chooseTargets' && decision.options[0]?.type === 'castFree') {
          const index = decision.options.findIndex((option) =>
            (option.targets ?? []).some((slot) => slot.options.includes(targetId as never)),
          );
          const chosen = Math.max(index, 0);
          const option = decision.options[chosen]!;
          return {
            index: chosen,
            targets: new Map(
              (option.targets ?? []).map((slot) => [slot.slot, slot.options[0]!] as const),
            ),
          };
        }
        return undefined;
      },
      { strict: true },
    ).decisions,
  );
  return decisions;
}

describe('madness', () => {
  it('madness-pinned-interpret — each pinned card records its madness cost', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const [, cost] = entry.card.oracleText.match(/Madness ((?:\{[^}]+\})+)/)!;
      expect(def.madness).toEqual(parseManaCost(cost as never).cost);
    }
  });

  it('madness-cast-for-cost — Fiery Temper discarded is exiled and cast for {R}', () => {
    const ctx = pod('madness-cast');
    const temper = conjure(ctx, 'P1', fieryTemper, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'R' }]);
    const decisions = discardAndResolve(ctx, temper, true, 'P2');
    expect(decisions.some((decision) => /madness cost \{R\}/.test(decision.prompt))).toBe(true);
    expect(p(ctx, 'P2').life).toBe(37);
    expect(p(ctx, 'P1').manaEntries).toHaveLength(0);
    // It resolved from the stack into its owner's graveyard, as a cast instant does.
    expect(inZone(p(ctx, 'P1').graveyard, temper)).toBe(true);
    expect(inZone(ctx.state.exile, temper)).toBe(false);
  });

  it('madness-decline-to-graveyard — declining puts the exiled card into the graveyard', () => {
    const ctx = pod('madness-decline');
    const temper = conjure(ctx, 'P1', fieryTemper, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'R' }]);
    discardAndResolve(ctx, temper, false);
    expect(p(ctx, 'P2').life).toBe(40);
    expect(inZone(p(ctx, 'P1').graveyard, temper)).toBe(true);
    expect(p(ctx, 'P1').manaEntries).toHaveLength(1);
  });

  it('madness-unpayable — without the madness cost there is no offer, and it goes to the graveyard', () => {
    const ctx = pod('madness-unpayable');
    const temper = conjure(ctx, 'P1', fieryTemper, 'hand');
    const decisions = discardAndResolve(ctx, temper, true, 'P2');
    expect(decisions.some((decision) => /madness cost/.test(decision.prompt))).toBe(false);
    expect(inZone(p(ctx, 'P1').graveyard, temper)).toBe(true);
    expect(p(ctx, 'P2').life).toBe(40);
  });

  it('madness-is-exiled-on-discard — the discard puts it in exile, not the graveyard, and is still a discard', () => {
    const ctx = pod('madness-exile');
    const temper = conjure(ctx, 'P1', fieryTemper, 'hand');
    pump(discardCard(ctx, temper, 'P1'), undefined, { strict: true });
    expect(inZone(ctx.state.exile, temper)).toBe(true);
    expect(inZone(p(ctx, 'P1').graveyard, temper)).toBe(false);
    expect(p(ctx, 'P1').discardedCardsThisTurn).toBe(1);
    expect(ctx.state.pendingTriggers.some((t) => t.ability.effects[0]?.op === 'madnessCast')).toBe(
      true,
    );
  });

  it('madness-creature-any-time — a creature cast with madness on an opponent’s turn enters', () => {
    const ctx = pod('madness-creature');
    Object.assign(ctx.state, { currentTurnPlayer: 'P2', activePlayerIndex: 1 });
    const vampire = conjure(ctx, 'P1', bloodmadVampire, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'R' }, { symbol: 'C' }]);
    discardAndResolve(ctx, vampire, true);
    expect(ctx.state.battlefield.some((perm) => perm.cardId === vampire.cardId)).toBe(true);
    expect(p(ctx, 'P1').manaEntries).toHaveLength(0);
  });
  it('madness-declined-card-still-found — Tergrid finds a declined madness card in the graveyard (CR 400.7k)', () => {
    const ctx = pod('madness-tergrid');
    spawn(ctx, 'P1', tergrid);
    const vampire = conjure(ctx, 'P2', bloodmadVampire, 'hand');
    addMana(p(ctx, 'P2'), [{ symbol: 'R' }, { symbol: 'C' }]);
    pump(discardCard(ctx, vampire, 'P2'), undefined, { strict: true });
    // Tergrid's trigger (active player) goes on the stack first; the madness trigger resolves
    // first, and its owner declines the cast.
    pump(priorityCheckpoint(ctx), undefined, { strict: true });
    const prompts: string[] = [];
    while (ctx.state.stack.length > 0)
      pump(
        resolveTopOfStack(ctx),
        (decision) => {
          prompts.push(decision.prompt);
          const decline = decision.options.findIndex((option) => option.type === 'decline');
          const madness = decision.options.some((option) => option.type === 'castMadness');
          return { index: madness ? decline : 0, targets: new Map() };
        },
        { strict: true },
      );
    expect(prompts.some((prompt) => /madness cost/.test(prompt))).toBe(true);
    const recovered = ctx.state.battlefield.find((perm) => perm.cardId === vampire.cardId);
    expect(recovered?.controllerId).toBe('P1');
    expect(inZone(p(ctx, 'P2').graveyard, vampire)).toBe(false);
  });
});
