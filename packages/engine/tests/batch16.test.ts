/**
 * Batch 16 readings:
 * - "you win the game" (CR 104.2b) after an upkeep intervening-if (Felidar Sovereign, Test of
 *   Endurance, Revel in Riches, Triskaidekaphile, Mortal Combat, Knuckles the Echidna), and the
 *   statics that stop it or a loss (CR 104.3a): "You can't lose the game and your opponents
 *   can't win the game" (Platinum Angel, Herald of Eternal Dawn) and its mirror (Abyssal
 *   Persecutor);
 * - "put a +1/+1 counter on enchanted/equipped creature", untargeted, with an optional "if it's
 *   <color>" checked as it resolves (Forced Adaptation, Ring of Valkas, Glistening Oil);
 * - "at the beginning of each player's upkeep, that player sacrifices an artifact, creature, or
 *   land of their choice" (Braids, Cabal Minion, Ruthless Winnower).
 * The once-each-turn trigger cap is in once-per-turn-trigger-cap.test.ts. The normal cast paths
 * for one card of each are in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { moveObject, playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { queueStepTriggers } from '../src/turn/turn';
import { GameOverSignal } from '../src/signals';
import {
  bear,
  conjure,
  copies,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';
import { script, type ScriptStep } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch16-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string, seats = 2): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: seats }, () => ({ cards: copies(20, island) })),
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

/** Run `seat`'s upkeep: its triggers go on the stack and resolve, with `steps` answered. */
function upkeep(
  ctx: GameContext,
  seat: string,
  steps: readonly ScriptStep[] = [],
): string | null | undefined {
  Object.assign(ctx.state, {
    currentTurnPlayer: seat,
    activePlayerIndex: ctx.state.turnOrder.indexOf(seat),
    turnNumber: ctx.state.turnNumber + 1,
    phase: 'beginning',
    step: 'upkeep',
  });
  queueStepTriggers(ctx, 'upkeep');
  // A script checks that all its steps were used when its call ends, so the only scripted call
  // is the resolution of the first trigger; every other call is strict.
  let pending = steps;
  try {
    pumpStrict(priorityCheckpoint(ctx));
    while (ctx.state.stack.length > 0) {
      if (pending.length > 0) pump(resolveTopOfStack(ctx), script(pending), { strict: true });
      else pumpStrict(resolveTopOfStack(ctx));
      pending = [];
      pumpStrict(priorityCheckpoint(ctx));
    }
  } catch (signal) {
    // The last player left wins and the game ends (CR 104.2a).
    if (!(signal instanceof GameOverSignal)) throw signal;
    return signal.winner;
  }
  expect(pending, 'scripted upkeep decisions never offered').toHaveLength(0);
  return undefined;
}

/** The state-based check, reporting the winner when it ends the game. */
function checkpoint(ctx: GameContext): string | null | undefined {
  try {
    pumpStrict(priorityCheckpoint(ctx));
  } catch (signal) {
    if (!(signal instanceof GameOverSignal)) throw signal;
    return signal.winner;
  }
  return undefined;
}

const lost = (ctx: GameContext, seat: string): boolean => playerById(ctx, seat).hasLost;
const eliminated = (ctx: GameContext, seat: string): boolean =>
  ctx.state.eliminatedPlayers.includes(seat);
const plusCounters = (ctx: GameContext, id: string): number =>
  ctx.state.battlefield.find((perm) => perm.id === id)?.counters?.['+1/+1'] ?? 0;
const minusCounters = (ctx: GameContext, id: string): number =>
  ctx.state.battlefield.find((perm) => perm.id === id)?.counters?.['-1/-1'] ?? 0;

const treasure = (i: number) =>
  oracle({ name: `Riches Treasure ${i}`, typeLine: 'Artifact — Treasure', manaCost: '{0}' });

describe('batch 16: winning the game, attached counters, upkeep sacrifices', () => {
  it('batch16-parse — every pinned card reads with no unmodeled line', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.modeled, `${card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
    expect(interpretCard(pinned('Platinum Angel')).ruleStatics).toEqual([
      { kind: 'gameOutcomeRestriction', who: 'you', cant: 'lose' },
      { kind: 'gameOutcomeRestriction', who: 'opponents', cant: 'win' },
    ]);
    expect(interpretCard(pinned('Abyssal Persecutor')).ruleStatics).toEqual([
      { kind: 'gameOutcomeRestriction', who: 'you', cant: 'win' },
      { kind: 'gameOutcomeRestriction', who: 'opponents', cant: 'lose' },
    ]);
  });

  it('batch16-felidar — Felidar Sovereign: at 40 life its controller wins in their upkeep; at 39 nothing happens', () => {
    const ctx = pod('felidar', 3);
    spawn(ctx, 'P1', pinned('Felidar Sovereign'));
    playerById(ctx, 'P1').life = 39;
    upkeep(ctx, 'P1');
    expect(lost(ctx, 'P2') || lost(ctx, 'P3')).toBe(false);

    playerById(ctx, 'P1').life = 40;
    // Every other player loses together (CR 104.2b), so P1 is the last one left.
    expect(upkeep(ctx, 'P1')).toBe('P1');
    expect(lost(ctx, 'P2')).toBe(true);
    expect(lost(ctx, 'P3')).toBe(true);
    expect(eliminated(ctx, 'P2') && eliminated(ctx, 'P3')).toBe(true);
    expect(lost(ctx, 'P1')).toBe(false);
  });

  it("batch16-felidar-opponents-upkeep — Felidar Sovereign does nothing in an opponent's upkeep", () => {
    const ctx = pod('felidar-opponent');
    spawn(ctx, 'P1', pinned('Felidar Sovereign'));
    playerById(ctx, 'P1').life = 45;
    upkeep(ctx, 'P2');
    expect(lost(ctx, 'P2')).toBe(false);
  });

  it('batch16-revel-and-counts — Revel in Riches needs ten Treasures; Triskaidekaphile exactly thirteen cards', () => {
    const ctx = pod('revel');
    spawn(ctx, 'P1', pinned('Revel in Riches'));
    for (let i = 0; i < 9; i++) spawn(ctx, 'P1', treasure(i));
    upkeep(ctx, 'P1');
    expect(lost(ctx, 'P2')).toBe(false);
    spawn(ctx, 'P1', treasure(9));
    expect(upkeep(ctx, 'P1')).toBe('P1');

    const trisk = pod('trisk');
    spawn(trisk, 'P1', pinned('Triskaidekaphile'));
    playerById(trisk, 'P1').hand.length = 0;
    for (let i = 0; i < 14; i++) conjure(trisk, 'P1', bear(), 'hand');
    upkeep(trisk, 'P1');
    expect(lost(trisk, 'P2')).toBe(false);
    playerById(trisk, 'P1').hand.pop();
    expect(playerById(trisk, 'P1').hand).toHaveLength(13);
    expect(upkeep(trisk, 'P1')).toBe('P1');
  });

  it("batch16-platinum-angel — Platinum Angel: its controller survives 0 life, and an opponent's Felidar Sovereign can't win", () => {
    const ctx = pod('platinum');
    spawn(ctx, 'P2', pinned('Platinum Angel'));
    spawn(ctx, 'P1', pinned('Felidar Sovereign'));
    playerById(ctx, 'P1').life = 50;
    upkeep(ctx, 'P1');
    expect(lost(ctx, 'P2')).toBe(false);

    playerById(ctx, 'P2').life = 0;
    expect(checkpoint(ctx)).toBeUndefined();
    expect(lost(ctx, 'P2')).toBe(false);
    // Once the Angel is gone, the state-based check finds P2 at 0 life.
    ctx.state.battlefield = ctx.state.battlefield.filter((perm) => perm.name !== 'Platinum Angel');
    expect(checkpoint(ctx)).toBe('P1');
    expect(lost(ctx, 'P2')).toBe(true);
  });

  it("batch16-abyssal-persecutor — Abyssal Persecutor: its controller can't win, and its opponents can't lose", () => {
    const ctx = pod('persecutor');
    spawn(ctx, 'P1', pinned('Abyssal Persecutor'));
    spawn(ctx, 'P1', pinned('Felidar Sovereign'));
    playerById(ctx, 'P1').life = 50;
    upkeep(ctx, 'P1');
    expect(lost(ctx, 'P2')).toBe(false);
    playerById(ctx, 'P2').life = -3;
    expect(checkpoint(ctx)).toBeUndefined();
    expect(lost(ctx, 'P2')).toBe(false);
    // The Persecutor's controller is not protected by it.
    playerById(ctx, 'P1').life = 0;
    expect(checkpoint(ctx)).toBe('P2');
    expect(lost(ctx, 'P1')).toBe(true);
  });

  it("batch16-angels-grace-stops-win — Angel's Grace this turn: its caster's opponents can't win the game", () => {
    const ctx = pod('grace-win');
    spawn(ctx, 'P1', pinned('Felidar Sovereign'));
    playerById(ctx, 'P1').life = 50;
    // P2 cast Angel's Grace during the turn whose upkeep comes next (upkeep() advances a turn).
    (ctx.state.cantLoseTurn ??= {})['P2'] = ctx.state.turnNumber + 1;
    expect(upkeep(ctx, 'P1')).toBeUndefined();
    expect(lost(ctx, 'P2')).toBe(false);
    // The next turn the Grace is over, and the Sovereign wins.
    expect(upkeep(ctx, 'P1')).toBe('P1');
  });

  it('batch16-forced-adaptation — Forced Adaptation: a +1/+1 counter on the enchanted creature each upkeep', () => {
    const ctx = pod('forced-adaptation');
    const host = spawn(ctx, 'P1', bear());
    const other = spawn(ctx, 'P1', bear());
    const aura = spawn(ctx, 'P1', pinned('Forced Adaptation'));
    aura.attachedTo = host.id;
    upkeep(ctx, 'P1');
    expect(plusCounters(ctx, host.id)).toBe(1);
    expect(plusCounters(ctx, other.id)).toBe(0);
    upkeep(ctx, 'P2');
    expect(plusCounters(ctx, host.id)).toBe(1);

    // Glistening Oil: a -1/-1 counter instead.
    const oil = pod('glistening-oil');
    const victim = spawn(
      oil,
      'P2',
      oracle({ name: 'Oiled', typeLine: 'Creature — Ox', power: '3', toughness: '3' }),
    );
    const glisten = spawn(oil, 'P1', pinned('Glistening Oil'));
    glisten.attachedTo = victim.id;
    upkeep(oil, 'P1');
    expect(minusCounters(oil, victim.id)).toBe(1);
  });

  it('batch16-aura-gone-in-response — Forced Adaptation and Ring of Valkas leave with their trigger on the stack: the counter still goes on the creature they were attached to', () => {
    const ctx = pod('aura-gone');
    const host = spawn(ctx, 'P1', bear());
    const aura = spawn(ctx, 'P1', pinned('Forced Adaptation'));
    aura.attachedTo = host.id;
    const red = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Red Bear',
        typeLine: 'Creature — Bear',
        manaCost: '{1}{R}',
        colors: ['R'],
        power: '2',
        toughness: '2',
      }),
    );
    const ring = spawn(ctx, 'P1', pinned('Ring of Valkas'));
    ring.attachedTo = red.id;
    Object.assign(ctx.state, {
      turnNumber: ctx.state.turnNumber + 1,
      phase: 'beginning',
      step: 'upkeep',
    });
    queueStepTriggers(ctx, 'upkeep');
    pump(
      priorityCheckpoint(ctx),
      script([{ prompt: 'triggered simultaneously', choose: /^Forced Adaptation/ }]),
    );
    expect(ctx.state.stack).toHaveLength(2);
    // Both sources are destroyed in response (CR 608.2h: their last known attachment counts).
    pumpStrict(moveObject(ctx, aura, { zone: 'graveyard' }));
    pumpStrict(moveObject(ctx, ring, { zone: 'graveyard' }));
    while (ctx.state.stack.length > 0) {
      pumpStrict(resolveTopOfStack(ctx));
      pumpStrict(priorityCheckpoint(ctx));
    }
    expect(plusCounters(ctx, host.id)).toBe(1);
    expect(plusCounters(ctx, red.id)).toBe(1);
  });

  it("batch16-ring-of-valkas — Ring of Valkas: a counter on the equipped creature only if it's red; unattached it does nothing", () => {
    const ctx = pod('ring-valkas');
    const red = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Red Bear',
        typeLine: 'Creature — Bear',
        manaCost: '{1}{R}',
        colors: ['R'],
        power: '2',
        toughness: '2',
      }),
    );
    const green = spawn(
      ctx,
      'P1',
      oracle({
        name: 'Green Bear',
        typeLine: 'Creature — Bear',
        manaCost: '{1}{G}',
        colors: ['G'],
        power: '2',
        toughness: '2',
      }),
    );
    const ring = spawn(ctx, 'P1', pinned('Ring of Valkas'));
    upkeep(ctx, 'P1');
    expect(plusCounters(ctx, red.id) + plusCounters(ctx, green.id)).toBe(0);
    ring.attachedTo = green.id;
    upkeep(ctx, 'P1');
    expect(plusCounters(ctx, green.id)).toBe(0);
    ring.attachedTo = red.id;
    upkeep(ctx, 'P1');
    expect(plusCounters(ctx, red.id)).toBe(1);
    expect(plusCounters(ctx, green.id)).toBe(0);
  });

  it('batch16-braids — Braids, Cabal Minion: each player sacrifices an artifact, creature, or land of their choice in their own upkeep', () => {
    const ctx = pod('braids');
    spawn(ctx, 'P1', pinned('Braids, Cabal Minion'));
    const enchantment = spawn(
      ctx,
      'P2',
      oracle({ name: 'Kept Enchantment', typeLine: 'Enchantment', manaCost: '{1}' }),
    );
    spawn(ctx, 'P2', oracle({ name: 'Rock One', typeLine: 'Artifact', manaCost: '{1}' }));
    spawn(ctx, 'P2', bear());
    // P2's upkeep: P2 chooses, and an enchantment is never offered.
    upkeep(ctx, 'P2', [{ prompt: 'sacrifice', choose: 'Rock One' }]);
    const names = ctx.state.battlefield.map((perm) => perm.name);
    expect(names).not.toContain('Rock One');
    expect(names).toContain('Test Bear');
    expect(names).toContain(enchantment.name);
    // P1's upkeep: Braids is P1's only artifact, creature, or land, so P1 sacrifices it.
    upkeep(ctx, 'P1');
    expect(ctx.state.battlefield.some((perm) => perm.name === 'Braids, Cabal Minion')).toBe(false);
  });

  it('batch16-ruthless-winnower — Ruthless Winnower: an Elf is never offered', () => {
    const ctx = pod('winnower');
    spawn(ctx, 'P1', pinned('Ruthless Winnower'));
    spawn(
      ctx,
      'P2',
      oracle({ name: 'Safe Elf', typeLine: 'Creature — Elf', power: '1', toughness: '1' }),
    );
    upkeep(ctx, 'P2');
    expect(ctx.state.battlefield.some((perm) => perm.name === 'Safe Elf')).toBe(true);
  });
});
