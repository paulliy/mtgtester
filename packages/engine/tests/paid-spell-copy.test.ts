/**
 * "Whenever you cast an instant or sorcery spell, you may pay {N}. If you do, copy that spell."
 * (Mirari, Riku of Two Reflections): the copy sits inside the "if you do" branch, and is still
 * bound to the spell that was cast (CR 707.10).
 */
import { describe, expect, it } from 'vitest';
import type { PendingDecision } from '../src/decisions';
import { addMana } from '../src/mana/pool';
import { resolveTopOfStack } from '../src/stack/stack';
import { oracle, pump, spawn } from './fixtures';
import { castFromHand, checkpoint, game, player, resolve } from './pr11-helpers';

const mirari = () =>
  oracle({
    name: 'Mirari',
    typeLine: 'Legendary Artifact',
    manaCost: '{5}',
    oracleText:
      'Whenever you cast an instant or sorcery spell, you may pay {3}. If you do, copy that spell. You may choose new targets for the copy.',
  });
const riku = () =>
  oracle({
    name: 'Riku of Two Reflections',
    typeLine: 'Legendary Creature — Human Wizard',
    manaCost: '{2}{G}{U}{R}',
    power: '2',
    toughness: '2',
    oracleText:
      'Whenever you cast an instant or sorcery spell, you may pay {U}{R}. If you do, copy that spell. You may choose new targets for the copy.',
  });
const shock = () =>
  oracle({
    name: 'Test Shock',
    typeLine: 'Instant',
    manaCost: '{R}',
    oracleText: 'Test Shock deals 2 damage to any target.',
  });

/** P1 casts Test Shock at P2 beside `permanent`, with its trigger left on top of the stack. */
function castBeside(permanent: ReturnType<typeof oracle>, seed: string) {
  const ctx = game(seed);
  spawn(ctx, 'P1', permanent);
  castFromHand(ctx, 'P1', shock(), new Map([[0, 'P2']]), { R: 1 });
  checkpoint(ctx);
  expect(ctx.state.stack).toHaveLength(2);
  return ctx;
}

const answer = (pays: boolean) => (decision: PendingDecision) => ({
  index: Math.max(
    0,
    decision.options.findIndex((option) => (option.type === 'decline') !== pays),
  ),
  targets: new Map(),
});

describe('"you may pay. If you do, copy that spell"', () => {
  for (const [name, card, mana] of [
    ['Mirari', mirari, ['C', 'C', 'C']],
    ['Riku of Two Reflections', riku, ['U', 'R']],
  ] as const) {
    it(`${name} — paying copies the spell that was cast`, () => {
      const ctx = castBeside(card(), `paid-copy-${name}`);
      addMana(
        player(ctx, 'P1'),
        mana.map((symbol) => ({ symbol })),
      );
      const life = player(ctx, 'P2').life;
      pump(resolveTopOfStack(ctx), answer(true));
      expect(ctx.state.stack).toHaveLength(2);
      const copy = ctx.state.stack.at(-1)!;
      expect(copy.description).toContain('Test Shock');
      expect(copy.controllerId).toBe('P1');
      expect(copy.card).toBeNull();
      resolve(ctx);
      resolve(ctx);
      expect(player(ctx, 'P2').life).toBe(life - 4);
    });

    it(`${name} — declining makes no copy`, () => {
      const ctx = castBeside(card(), `declined-copy-${name}`);
      addMana(
        player(ctx, 'P1'),
        mana.map((symbol) => ({ symbol })),
      );
      const { decisions } = pump(resolveTopOfStack(ctx), answer(false));
      expect(decisions.length).toBeGreaterThan(0);
      expect(ctx.state.stack.map((entry) => entry.card?.name)).toEqual(['Test Shock']);
    });
  }
});
