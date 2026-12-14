/**
 * Batch 21 readings:
 * - "…and all other permanents (creatures) with the same name as that permanent (creature)"
 *   (Maelstrom Pulse, Echoing Truth, Echoing Courage, Bile Blight): the target and the others
 *   sharing its name as the spell resolves, affected together. A face-down permanent has no name
 *   (CR 708.2a), so it neither shares one nor lends its own.
 * - "You may tap or untap target …" (Twiddle): tap, untap, or leave it as it is.
 * The normal cast paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import { effectivePT } from '../src/state/queries';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { copies, gameConfig, island, oracle, pump, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch21-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(20, island) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}

const twin = oracle({
  name: 'Lab Twin',
  typeLine: 'Creature — Bear',
  manaCost: '{1}{G}',
  power: '2',
  toughness: '2',
});
const stranger = oracle({
  name: 'Lab Stranger',
  typeLine: 'Creature — Ogre',
  manaCost: '{2}{R}',
  power: '3',
  toughness: '3',
});

const onBattlefield = (ctx: GameContext, perm: EnginePermanent): boolean =>
  ctx.state.battlefield.includes(perm);

describe('batch 21', () => {
  it('batch21-parse', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.unmodeledReasons, card.name).toEqual([]);
    }
  });

  it('batch21-same-name-destroy-skips-face-down', () => {
    const ctx = pod('b21-pulse');
    const pulse = spawn(ctx, 'P1', pinned('Maelstrom Pulse'));
    const target = spawn(ctx, 'P2', twin);
    const yours = spawn(ctx, 'P1', twin);
    const hidden = spawn(ctx, 'P2', twin);
    hidden.faceDown = true;
    const other = spawn(ctx, 'P2', stranger);
    const def = interpretCard(pinned('Maelstrom Pulse'));
    pump(executeAbility(ctx, pulse, def.spellAbility!, [target.id]), undefined, { strict: true });
    expect(onBattlefield(ctx, target)).toBe(false);
    expect(onBattlefield(ctx, yours)).toBe(false);
    expect(onBattlefield(ctx, hidden)).toBe(true);
    expect(onBattlefield(ctx, other)).toBe(true);
  });

  it('batch21-same-name-bounce-to-owners', () => {
    const ctx = pod('b21-truth');
    const truth = spawn(ctx, 'P1', pinned('Echoing Truth'));
    const target = spawn(ctx, 'P2', twin);
    const yours = spawn(ctx, 'P1', twin);
    const other = spawn(ctx, 'P2', stranger);
    const def = interpretCard(pinned('Echoing Truth'));
    pump(executeAbility(ctx, truth, def.spellAbility!, [target.id]), undefined, { strict: true });
    const hand = (id: 'P1' | 'P2') => ctx.state.players.find((p) => p.id === id)!.hand;
    expect(hand('P2').map((card) => card.name)).toContain('Lab Twin');
    expect(hand('P1').map((card) => card.name)).toContain('Lab Twin');
    expect(onBattlefield(ctx, yours)).toBe(false);
    expect(onBattlefield(ctx, other)).toBe(true);
  });

  it('batch21-same-name-pump-creatures', () => {
    const ctx = pod('b21-courage');
    const courage = spawn(ctx, 'P1', pinned('Echoing Courage'));
    const target = spawn(ctx, 'P1', twin);
    const theirs = spawn(ctx, 'P2', twin);
    const other = spawn(ctx, 'P1', stranger);
    const def = interpretCard(pinned('Echoing Courage'));
    pump(executeAbility(ctx, courage, def.spellAbility!, [target.id]), undefined, {
      strict: true,
    });
    expect(effectivePT(ctx, target)).toMatchObject({ power: 4, toughness: 4 });
    expect(effectivePT(ctx, theirs)).toMatchObject({ power: 4, toughness: 4 });
    expect(effectivePT(ctx, other)).toMatchObject({ power: 3, toughness: 3 });
  });

  it('batch21-tap-or-untap-may-leave', () => {
    const optional = interpretCard(pinned('Twiddle')).spellAbility!.effects[0];
    expect(optional).toMatchObject({ op: 'chooseOne' });
    expect(
      (optional as { options: { description: string }[] }).options.map((o) => o.description),
    ).toEqual(['Tap it', 'Untap it', 'Leave it as it is']);
    // A trigger's "you may" is the trigger's own optional; the choice itself is tap or untap.
    const pestermite = interpretCard(pinned('Pestermite')).triggers[0]!;
    expect(pestermite.optional).toBe(true);
    expect(
      (pestermite.effects[0] as { options: { description: string }[] }).options.map(
        (o) => o.description,
      ),
    ).toEqual(['Tap it', 'Untap it']);
  });
});
