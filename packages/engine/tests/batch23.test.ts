/**
 * Batch 23 readings:
 * - "Any number of target … cards from your graveyard" (Gravepurge, Perpetual Timepiece) and
 *   "exile any number of target nonland permanents you control, then return those cards" (Brago):
 *   a 0..any variable-count slot (CR 115.1d). Cards put on top together go in the order their
 *   owner chooses (CR 401.4).
 * - "Exile this artifact" as an activation cost (Perpetual Timepiece, Perilous Vault, Nyx Weaver).
 * - "…deals 1 damage to the player or planeswalker that creature is attacking" (Hellrider, Raid
 *   Bombardment, Mage Slayer): the attack as it stood when the ability triggered, even after the
 *   attacker has left (Raid Bombardment ruling); a planeswalker attack hits only the planeswalker
 *   (CR 506.2). "With power 2 or less" is read at the event.
 * - "At the beginning of each player's first main phase, that player adds {G}{G}" (Eladamri's
 *   Vineyard): the mana goes to that player.
 * - "Your opponents can't cast spells this turn" (Silence): the opponents as it resolves, until
 *   the turn ends (CR 514.2).
 * The normal cast paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { endUntilEotEffects, executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import { castingSpellsBlockedFor } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';
import { copies, gameConfig, island, oracle, pump, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch23-oracle.json', import.meta.url), 'utf8'),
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
  ctx.state.phase = 'combat';
  ctx.state.step = 'declareAttackers';
  return ctx;
}

const walker = oracle({
  name: 'Lab Walker',
  typeLine: 'Legendary Planeswalker — Lab',
  manaCost: '{3}',
  loyalty: '5',
  oracleText: '+1: You gain 1 life.',
});

const life = (ctx: GameContext, id: string) =>
  ctx.state.players.find((player) => player.id === id)!.life;

describe('batch 23', () => {
  it('batch23-parse', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.unmodeledReasons, card.name).toEqual([]);
    }
  });

  it('batch23-attacked-planeswalker-only', () => {
    const ctx = pod('b23-walker');
    const hellrider = spawn(ctx, 'P1', pinned('Hellrider'));
    const pw = spawn(ctx, 'P2', walker);
    pw.counters['loyalty'] = 5;
    const trigger = interpretCard(pinned('Hellrider')).triggers[0]!;
    pump(
      executeAbility(ctx, hellrider, trigger, [], undefined, {
        attackDefender: { playerId: 'P2', planeswalkerId: pw.id },
      }),
      undefined,
      { strict: true },
    );
    expect(pw.counters['loyalty']).toBe(4);
    expect(life(ctx, 'P2')).toBe(40);
  });

  it('batch23-attacked-planeswalker-gone-deals-nothing', () => {
    const ctx = pod('b23-walker-gone');
    const hellrider = spawn(ctx, 'P1', pinned('Hellrider'));
    const trigger = interpretCard(pinned('Hellrider')).triggers[0]!;
    pump(
      executeAbility(ctx, hellrider, trigger, [], undefined, {
        attackDefender: { playerId: 'P2', planeswalkerId: 'gone' },
      }),
      undefined,
      { strict: true },
    );
    expect(life(ctx, 'P2')).toBe(40);
  });

  it('batch23-attacked-player-without-trigger-scope-deals-nothing', () => {
    const ctx = pod('b23-no-scope');
    const hellrider = spawn(ctx, 'P1', pinned('Hellrider'));
    const trigger = interpretCard(pinned('Hellrider')).triggers[0]!;
    pump(executeAbility(ctx, hellrider, trigger, []), undefined, { strict: true });
    expect(life(ctx, 'P2')).toBe(40);
    pump(
      executeAbility(ctx, hellrider, trigger, [], undefined, {
        attackDefender: { playerId: 'P2' },
      }),
      undefined,
      { strict: true },
    );
    expect(life(ctx, 'P2')).toBe(39);
  });

  it('batch23-vineyard-mana-to-event-player', () => {
    const ctx = pod('b23-vineyard');
    ctx.state.phase = 'precombatMain';
    ctx.state.step = null;
    const vineyard = spawn(ctx, 'P1', pinned("Eladamri's Vineyard"));
    const trigger = interpretCard(pinned("Eladamri's Vineyard")).triggers[0]!;
    pump(
      executeAbility(ctx, vineyard, trigger, [], undefined, { eventPlayerId: 'P2' }),
      undefined,
      { strict: true },
    );
    const pool = (id: string) => ctx.state.players.find((player) => player.id === id)!.manaEntries;
    expect(pool('P2').map((entry) => entry.symbol)).toEqual(['G', 'G']);
    expect(pool('P1')).toEqual([]);
  });

  it('batch23-silence-blocks-opponents-this-turn', () => {
    const ctx = pod('b23-silence');
    ctx.state.phase = 'precombatMain';
    ctx.state.step = null;
    const silence = spawn(ctx, 'P1', pinned('Silence'));
    const def = interpretCard(pinned('Silence'));
    pump(executeAbility(ctx, silence, def.spellAbility!, []), undefined, { strict: true });
    expect(castingSpellsBlockedFor(ctx, 'P2')).toBe(true);
    expect(castingSpellsBlockedFor(ctx, 'P1')).toBe(false);
    endUntilEotEffects(ctx);
    expect(castingSpellsBlockedFor(ctx, 'P2')).toBe(false);
  });

  it('batch23-hellrider-attack-on-planeswalker', () => {
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: 'Hellrider',
        supportCards: [
          {
            name: 'Scenario Walker',
            typeLine: 'Planeswalker — Test',
            manaCost: '{2}',
            loyalty: '5',
          },
        ],
        scenarios: [
          {
            id: 'hellrider-pings-attacked-planeswalker',
            title:
              'Hellrider: a creature attacking a planeswalker pings the planeswalker, not its controller',
            clauses: [2],
            instructions: ["Attack P2's Scenario Walker with Hellrider."],
            expectedOutcome:
              'The trigger deals 1 to Scenario Walker and combat deals 3 more: loyalty 1, P2 still at 40.',
            seats: {
              P1: { battlefield: ['Hellrider'] },
              P2: { battlefield: ['Scenario Walker'] },
            },
            script: [{ player: 'P1', choose: 'Declare attackers', targets: ['Scenario Walker'] }],
            continue: { throughCombat: true },
            expect: [
              { counters: { card: 'Scenario Walker', counter: 'loyalty', equals: 1 } },
              { life: { player: 'P2', equals: 40 } },
            ],
          },
        ],
      },
      'Hellrider',
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });
});
