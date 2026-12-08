/**
 * Shield counters (CR 122.1c): "If a permanent with a shield counter on it would be dealt damage or
 * destroyed, instead remove a shield counter from it." Each damage event or destruction removes one
 * counter; the replacement is not prevention; a regeneration shield and a shield counter on the
 * same permanent are both destruction replacements, so its controller chooses which one applies
 * (CR 616.1). Boon of Safety and Protection Magic are pinned; their full cast path is in the Card
 * Test Lab scenario files.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import type { Effect } from '../src/cards/ability';
import { interpretCard } from '../src/cards/interpret';
import { executeAbility } from '../src/effects/resolve';
import { priorityCheckpoint } from '../src/sba/sba';
import { createGame } from '../src/state/game';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, pump, pumpStrict, spawn } from './fixtures';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/shield-counter-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard =>
  fixture.cards.find((entry) => entry.card.name === name)!.card;

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(8, forest) })),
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

const source = {
  cardId: 'shield-test-source',
  oracleId: 'shield-test-source',
  name: 'Shield Test Source',
  controllerId: 'P2' as const,
};

function hit(ctx: GameContext, target: EnginePermanent, effect: Effect): void {
  pumpStrict(
    executeAbility(
      ctx,
      source,
      { kind: 'spell', targets: [{ kind: 'permanent' }], effects: [effect] },
      [target.id],
    ),
  );
}

const bear = () =>
  oracle({ name: 'Shielded Bear', typeLine: 'Creature — Bear', power: '2', toughness: '2' });
const damage = (n: number): Effect => ({
  op: 'dealDamage',
  target: 0,
  amount: { kind: 'const', n },
});
const destroy: Effect = { op: 'destroy', target: 0 };

describe('shield counters (CR 122.1c)', () => {
  it('shield-counter-cards-model — Boon of Safety and Protection Magic put shield counters', () => {
    expect(interpretCard(pinned('Boon of Safety')).modeled).toBe(true);
    expect(interpretCard(pinned('Protection Magic')).modeled).toBe(true);
  });

  it('shield-counter-replaces-damage — the damage is not dealt and one counter is removed', () => {
    const ctx = pod('shield-damage');
    const creature = spawn(ctx, 'P1', bear());
    creature.counters['shield'] = 2;
    hit(ctx, creature, damage(5));
    expect(creature.damageMarked).toBe(0);
    expect(creature.counters['shield']).toBe(1);
    expect(ctx.state.eventLog.some((event) => event.type === 'damage')).toBe(false);
    hit(ctx, creature, damage(5));
    expect(creature.counters['shield']).toBeUndefined();
    hit(ctx, creature, damage(1));
    expect(creature.damageMarked).toBe(1);
  });

  it('shield-counter-replaces-destroy — the permanent stays and loses one counter', () => {
    const ctx = pod('shield-destroy');
    const creature = spawn(ctx, 'P1', bear());
    creature.counters['shield'] = 1;
    hit(ctx, creature, destroy);
    expect(ctx.state.battlefield).toContain(creature);
    expect(creature.counters['shield']).toBeUndefined();
    hit(ctx, creature, destroy);
    expect(ctx.state.battlefield).not.toContain(creature);
  });

  it('shield-counter-planeswalker-loyalty — damage to a shielded planeswalker removes no loyalty', () => {
    const ctx = pod('shield-walker');
    const walker = spawn(
      ctx,
      'P1',
      oracle({ name: 'Shielded Walker', typeLine: 'Legendary Planeswalker — Test', loyalty: '4' }),
    );
    walker.counters['loyalty'] = 4;
    walker.counters['shield'] = 1;
    hit(ctx, walker, damage(3));
    expect(walker.counters['loyalty']).toBe(4);
    expect(walker.counters['shield']).toBeUndefined();
  });

  it('shield-counter-lethal-damage-sba — lethal damage already marked is a destruction it replaces once', () => {
    const ctx = pod('shield-sba');
    const creature = spawn(ctx, 'P1', bear());
    creature.damageMarked = 2;
    creature.counters['shield'] = 1;
    pump(priorityCheckpoint(ctx), undefined, { strict: true });
    // The state-based action is checked again with the damage still marked and no counter left.
    expect(ctx.state.eventLog.some((event) => event.type === 'shieldCounterReplaced')).toBe(true);
    expect(ctx.state.battlefield).not.toContain(creature);
  });

  it('shield-counter-or-regeneration — the controller chooses which destruction replacement applies', () => {
    const ctx = pod('shield-regen');
    const creature = spawn(ctx, 'P1', bear());
    creature.counters['shield'] = 1;
    creature.regenerationShields = 1;
    pump(
      executeAbility(
        ctx,
        source,
        { kind: 'spell', targets: [{ kind: 'permanent' }], effects: [destroy] },
        [creature.id],
      ),
      script([
        { prompt: /would be destroyed: choose which effect replaces it/, choose: /shield counter/ },
      ]),
    );
    expect(ctx.state.battlefield).toContain(creature);
    expect(creature.counters['shield']).toBeUndefined();
    expect(creature.regenerationShields).toBe(1);
    expect(creature.tapped).toBe(false);

    const other = pod('shield-regen-cant');
    const unregenerable = spawn(other, 'P1', bear());
    unregenerable.counters['shield'] = 1;
    unregenerable.regenerationShields = 1;
    hit(other, unregenerable, { op: 'destroy', target: 0, cantRegenerate: true });
    // "Can't be regenerated" leaves the shield counter, which is not regeneration.
    expect(other.state.battlefield).toContain(unregenerable);
    expect(unregenerable.counters['shield']).toBeUndefined();
    expect(unregenerable.regenerationShields).toBe(1);
  });
});
