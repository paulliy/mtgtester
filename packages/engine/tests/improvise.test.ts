/**
 * Improvise (CR 702.126a): "For each generic mana in this spell's total cost, you may tap an
 * untapped artifact you control rather than pay that mana." Tapping one is not a mana ability,
 * pays only generic mana, and is not mana spent.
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
import { conjure, copies, gameConfig, oracle, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/improvise-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const kappa = pinned('Kappa Cannoneer');
const trinket = () =>
  oracle({
    name: 'Improvise Trinket',
    typeLine: 'Artifact',
    manaCost: '{1}',
    cmc: 1,
    oracleText: '',
  });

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
const artifacts = (ctx: GameContext, n: number, tapped = false): EnginePermanent[] =>
  Array.from({ length: n }, () => spawn(ctx, 'P1', trinket(), { tapped }));

describe('improvise', () => {
  it('improvise-pinned-interpret — each pinned card is modeled with the improvise rule', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(def.ruleStatics.filter((rule) => rule.kind === 'improvise')).toHaveLength(1);
    }
  });

  it('improvise-taps-artifacts — five artifacts pay Kappa Cannoneer’s {5}', () => {
    const ctx = pod('improvise-pays');
    const card = conjure(ctx, 'P1', kappa, 'hand');
    const rocks = artifacts(ctx, 5);
    addMana(p1(ctx), [{ symbol: 'U' }]);
    const option = castOption(ctx, card);
    expect(option).toBeDefined();
    pumpStrict(
      applyPriorityAction(ctx, p1(ctx), option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
    );
    expect(rocks.every((rock) => rock.tapped)).toBe(true);
    expect(p1(ctx).manaEntries).toHaveLength(0);
    expect(ctx.state.stack.some((entry) => entry.card?.cardId === card.cardId)).toBe(true);
  });

  it('improvise-untapped-only — tapped artifacts do not help', () => {
    const ctx = pod('improvise-tapped');
    const card = conjure(ctx, 'P1', kappa, 'hand');
    artifacts(ctx, 5, true);
    addMana(p1(ctx), [{ symbol: 'U' }]);
    expect(castOption(ctx, card)).toBeUndefined();
  });

  it('improvise-not-colored — artifacts never pay the {U}', () => {
    const ctx = pod('improvise-colored');
    const card = conjure(ctx, 'P1', kappa, 'hand');
    artifacts(ctx, 8);
    addMana(p1(ctx), [{ symbol: 'C' }]);
    expect(castOption(ctx, card)).toBeUndefined();
  });
});
