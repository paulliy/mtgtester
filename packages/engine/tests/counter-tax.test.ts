/**
 * Counterspell taxes beyond a printed number: "Counter target spell unless its controller pays
 * {X}, where X is the greatest power among creatures you control" (Spell Rupture), "…pays {1} for
 * each card in your graveyard" (Countervailing Winds), "…pays {2} plus an additional {1} for each
 * Faerie you control" (Spell Stutter), each counted when the counterspell resolves (CR 608.2h);
 * and "If that spell is countered this way, exile it instead of putting it into its owner's
 * graveyard" (Syncopate, No More Lies).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import type { DecisionOutcome, PendingDecision } from '../src/decisions';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import {
  bear,
  conjure,
  copies,
  forest,
  gameConfig,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/counter-tax-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const ogre = (): OracleCard =>
  oracle({ name: 'Test Ogre', typeLine: 'Creature — Ogre', power: '5', toughness: '5' });
const faerie = (): OracleCard =>
  oracle({ name: 'Test Faerie', typeLine: 'Creature — Faerie', power: '1', toughness: '1' });
const sorcery = (): OracleCard =>
  oracle({
    name: 'Test Sorcery',
    typeLine: 'Sorcery',
    manaCost: '{G}',
    oracleText: 'Draw a card.',
  });

/** P2's turn: P2 casts a one-mana sorcery, which P1 then answers. */
function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P2',
    activePlayerIndex: 1,
    turnNumber: 4,
    phase: 'precombatMain',
    step: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);

function castFrom(
  ctx: GameContext,
  playerId: string,
  card: OracleCard,
  mana: string[],
  opts: { x?: number; target?: string } = {},
) {
  const inHand = conjure(ctx, playerId, card, 'hand');
  addMana(
    p(ctx, playerId),
    mana.map((symbol) => ({ symbol }) as never),
  );
  const option = computePriorityOptions(ctx, p(ctx, playerId)).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === inHand.id;
  });
  expect(option, `${card.name} is castable`).toBeDefined();
  const payload = {
    ...(option!.payload as PriorityActionPayload),
    ...(opts.x !== undefined ? { x: opts.x } : {}),
  } as PriorityActionPayload;
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, playerId), payload, {
      index: 0,
      targets: new Map(opts.target === undefined ? [] : [[0, opts.target]]),
    }),
  );
  return inHand;
}

/** P2 answers the tax: pay it when `pay`, recording the prompt it was shown. */
function taxAnswer(pay: boolean, prompts: string[]) {
  return (decision: PendingDecision): DecisionOutcome => {
    prompts.push(decision.prompt ?? '');
    const index = decision.options.findIndex((option) =>
      pay ? option.type === 'payCost' : option.type === 'decline',
    );
    return { index: Math.max(index, 0), targets: new Map() };
  };
}

/** Put P2's sorcery on the stack, then counter it with `counter` cast by P1. */
function setUp(ctx: GameContext, counter: OracleCard, mana: string[], x?: number) {
  castFrom(ctx, 'P2', sorcery(), ['G']);
  const spell = ctx.state.stack[0]!;
  castFrom(ctx, 'P1', counter, mana, { target: spell.id, ...(x !== undefined ? { x } : {}) });
  expect(ctx.state.stack).toHaveLength(2);
}

const where = (ctx: GameContext, name: string) => {
  const owner = p(ctx, 'P2');
  if (owner.graveyard.some((card) => card.name === name)) return 'graveyard';
  if (ctx.state.exile.some((card) => card.name === name)) return 'exile';
  if (ctx.state.stack.some((entry) => entry.description.includes(name))) return 'stack';
  return 'elsewhere';
};

describe('counterspell taxes', () => {
  it('counter-tax-pinned-interpret — each pinned card reads one counter-unless with its tax', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const ops = def.spellAbility?.effects.map((effect) => effect.op);
      expect(ops, entry.card.name).toEqual(['counterUnlessControllerPays']);
    }
  });

  it('spell-rupture-greatest-power — the tax is the greatest power among your creatures', () => {
    const ctx = pod('rupture');
    spawn(ctx, 'P1', ogre());
    spawn(ctx, 'P1', bear());
    setUp(ctx, pinned('Spell Rupture'), ['U', 'C']);
    addMana(
      p(ctx, 'P2'),
      ['C', 'C', 'C', 'C', 'C'].map((symbol) => ({ symbol }) as never),
    );
    const prompts: string[] = [];
    pump(resolveTopOfStack(ctx), taxAnswer(true, prompts), { strict: true });
    expect(prompts[0]).toContain('{5}');
    // Paid in full: the sorcery is still on the stack and P2's pool is empty.
    expect(where(ctx, 'Test Sorcery')).toBe('stack');
    expect(p(ctx, 'P2').manaEntries).toHaveLength(0);
  });

  it('spell-rupture-unaffordable — four mana cannot pay a tax of five, so it is countered', () => {
    const ctx = pod('rupture-short');
    spawn(ctx, 'P1', ogre());
    setUp(ctx, pinned('Spell Rupture'), ['U', 'C']);
    addMana(
      p(ctx, 'P2'),
      ['C', 'C', 'C', 'C'].map((symbol) => ({ symbol }) as never),
    );
    pumpStrict(resolveTopOfStack(ctx));
    expect(where(ctx, 'Test Sorcery')).toBe('graveyard');
  });

  it('countervailing-winds-counts-your-graveyard — one per card in the caster’s graveyard', () => {
    const ctx = pod('winds');
    for (let i = 0; i < 3; i++) conjure(ctx, 'P1', forest(), 'graveyard');
    // Cards in P2's graveyard are not counted.
    for (let i = 0; i < 4; i++) conjure(ctx, 'P2', forest(), 'graveyard');
    setUp(ctx, pinned('Countervailing Winds'), ['U', 'C', 'C']);
    addMana(
      p(ctx, 'P2'),
      ['C', 'C', 'C', 'C', 'C'].map((symbol) => ({ symbol }) as never),
    );
    const prompts: string[] = [];
    pump(resolveTopOfStack(ctx), taxAnswer(true, prompts), { strict: true });
    // The Winds go to P1's graveyard only after resolving, so they don't count themselves.
    expect(prompts[0]).toContain('{3}');
    expect(where(ctx, 'Test Sorcery')).toBe('stack');
    expect(p(ctx, 'P2').manaEntries).toHaveLength(2);
  });

  it('spell-stutter-two-plus-faeries — {2} plus {1} per Faerie you control, declined', () => {
    const ctx = pod('stutter');
    spawn(ctx, 'P1', faerie());
    spawn(ctx, 'P1', faerie());
    spawn(ctx, 'P2', faerie());
    setUp(ctx, pinned('Spell Stutter'), ['U', 'C']);
    addMana(
      p(ctx, 'P2'),
      ['C', 'C', 'C', 'C', 'C'].map((symbol) => ({ symbol }) as never),
    );
    const prompts: string[] = [];
    pump(resolveTopOfStack(ctx), taxAnswer(false, prompts), { strict: true });
    expect(prompts[0]).toContain('{4}');
    expect(where(ctx, 'Test Sorcery')).toBe('graveyard');
  });

  it('no-more-lies-exiles-unpaid — an unpaid spell is exiled instead of going to the graveyard', () => {
    const ctx = pod('no-more-lies');
    setUp(ctx, pinned('No More Lies'), ['W', 'U']);
    pump(resolveTopOfStack(ctx), taxAnswer(false, []), { strict: true });
    expect(where(ctx, 'Test Sorcery')).toBe('exile');
  });

  it('no-more-lies-paid — a paid tax leaves the spell on the stack and nothing is exiled', () => {
    const ctx = pod('no-more-lies-paid');
    setUp(ctx, pinned('No More Lies'), ['W', 'U']);
    addMana(
      p(ctx, 'P2'),
      ['C', 'C', 'C'].map((symbol) => ({ symbol }) as never),
    );
    pump(resolveTopOfStack(ctx), taxAnswer(true, []), { strict: true });
    expect(where(ctx, 'Test Sorcery')).toBe('stack');
  });

  it('syncopate-x-exiles — the announced X is the tax, and an unpaid spell is exiled', () => {
    const ctx = pod('syncopate');
    setUp(ctx, pinned('Syncopate'), ['U', 'C', 'C'], 2);
    addMana(p(ctx, 'P2'), [{ symbol: 'C' }] as never);
    // One mana can't pay {2}: no question, the sorcery is exiled.
    pumpStrict(resolveTopOfStack(ctx));
    expect(where(ctx, 'Test Sorcery')).toBe('exile');
  });
});
