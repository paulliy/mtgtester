/**
 * Evoke [cost] (CR 702.74a): "You may cast this card by paying [cost] rather than paying its mana
 * cost" and "When this permanent enters, if its evoke cost was paid, its controller sacrifices
 * it." The sacrifice is its own intervening-if trigger, so the card's other enters triggers still
 * happen, and a creature cast for its mana cost stays.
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
import type { EngineCardObject, GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { conjure, copies, gameConfig, oracle, pump, pumpStrict } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/evoke-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const mulldrifter = pinned('Mulldrifter');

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

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const castOptions = (ctx: GameContext, objectId: string) =>
  computePriorityOptions(ctx, p(ctx, 'P1')).filter((option) => {
    const payload = option.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === objectId;
  });

/** Cast `card` from P1's hand with the chosen option and resolve the whole stack. */
function castAndResolve(ctx: GameContext, card: EngineCardObject, evoke: boolean): void {
  const option = castOptions(ctx, card.id).find(
    (candidate) =>
      ((candidate.payload as { alternativeCast?: string }).alternativeCast === 'nonMana') === evoke,
  );
  if (option === undefined) throw new Error(`no ${evoke ? 'evoke' : 'normal'} cast offered`);
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
  pump(
    runPrioritySequence(ctx),
    (decision) => {
      const pass = decision.options.findIndex((candidate) => candidate.type === 'pass');
      if (pass >= 0) return { index: pass, targets: new Map() };
      // Order the simultaneous enters triggers: the draw goes on the stack first.
      if (/triggered simultaneously/.test(decision.prompt)) return { index: 0, targets: new Map() };
      return undefined;
    },
    { strict: true },
  );
}

describe('evoke', () => {
  it('evoke-pinned-interpret — each pinned card has the evoke cost and its sacrifice trigger', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const evoke = def.alternativeCasts?.filter((alt) => alt.evoked === true) ?? [];
      expect(evoke).toHaveLength(1);
      const [, cost] = entry.card.oracleText.match(/Evoke ((?:\{[^}]+\})+)/)!;
      expect(evoke[0]!.description).toBe(`Evoke ${cost}`);
      expect(
        def.triggers.filter(
          (trigger) =>
            trigger.kind === 'triggered' &&
            trigger.trigger?.condition?.kind === 'evoked' &&
            trigger.effects.some((effect) => effect.op === 'sacrifice'),
        ),
      ).toHaveLength(1);
    }
  });

  it('evoke-cast-sacrificed — Mulldrifter cast for {2}{U} draws two cards and is sacrificed', () => {
    const ctx = pod('evoke-sacrificed');
    const card = conjure(ctx, 'P1', mulldrifter, 'hand');
    // Exactly the evoke cost: the {4}{U} mana cost is not payable.
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }, { symbol: 'C' }]);
    const options = castOptions(ctx, card.id);
    expect(options).toHaveLength(1);
    expect(options[0]!.description).toContain('(evoke)');
    const handBefore = p(ctx, 'P1').hand.length;
    castAndResolve(ctx, card, true);
    expect(ctx.state.battlefield.some((perm) => perm.cardId === card.cardId)).toBe(false);
    expect(p(ctx, 'P1').graveyard.some((c) => c.cardId === card.cardId)).toBe(true);
    // The card left the hand; two were drawn.
    expect(p(ctx, 'P1').hand.length).toBe(handBefore - 1 + 2);
  });

  it('evoke-normal-cast-stays — Mulldrifter cast for its mana cost stays on the battlefield', () => {
    const ctx = pod('evoke-normal');
    const card = conjure(ctx, 'P1', mulldrifter, 'hand');
    addMana(p(ctx, 'P1'), [
      { symbol: 'U' },
      { symbol: 'C' },
      { symbol: 'C' },
      { symbol: 'C' },
      { symbol: 'C' },
    ]);
    const handBefore = p(ctx, 'P1').hand.length;
    castAndResolve(ctx, card, false);
    const perm = ctx.state.battlefield.find((candidate) => candidate.cardId === card.cardId);
    expect(perm).toBeDefined();
    expect(perm!.evoked).toBeUndefined();
    expect(p(ctx, 'P1').hand.length).toBe(handBefore - 1 + 2);
  });
});
