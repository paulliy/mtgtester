/**
 * "If it doesn't have suspend, it gains suspend" (Delay, Suspend, Doom's Time Platform): the card
 * is exiled with time counters and, having suspend, is suspended (CR 702.62b). At the beginning
 * of its owner's upkeep a counter comes off; when the last does, they may play it without paying
 * its mana cost, and a creature spell cast this way has haste (CR 702.62a).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { executeAbility, permanentSource } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { queueSuspendUpkeepTriggers } from '../src/turn/turn';
import { copies, gameConfig, keywordCreature, oracle, pump, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/gains-suspend-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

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
  return ctx;
}

/** Begin `playerId`'s upkeep and resolve everything; the free cast is taken when offered. */
function upkeep(ctx: GameContext, playerId: string) {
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
      const free = decision.options.findIndex(
        (option) => option.type === 'castFree' || option.type === 'playFree',
      );
      return free >= 0 ? { index: free, targets: new Map() } : undefined;
    },
    { strict: true },
  ).decisions;
}

const bear = () => keywordCreature('Suspend Test Bear', '');

describe('gains suspend', () => {
  it('gains-suspend-pinned-interpret — each pinned card is modeled with its time counters', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
    const suspend = interpretCard(pinned('Suspend'));
    expect(suspend.spellAbility?.effects).toEqual([
      { op: 'exileWithTimeCounters', target: 0, count: 2 },
    ]);
    const delay = interpretCard(pinned('Delay'));
    expect(delay.spellAbility?.effects).toEqual([
      { op: 'counter', target: 0, exileWithTimeCounters: 3 },
    ]);
    const platform = interpretCard(pinned("Doom's Time Platform"));
    expect(platform.triggers[0]?.effects).toEqual([
      { op: 'exileWithTimeCounters', target: 0, count: 2 },
    ]);
  });

  it('gains-suspend-creature-returns — Suspend exiles a creature that comes back with haste two upkeeps later', () => {
    const ctx = pod('gains-suspend-creature');
    const victim = spawn(ctx, 'P2', bear());
    const caster = spawn(ctx, 'P1', keywordCreature('Suspend Test Caster', '', '{1}', '1/1'));
    pump(
      executeAbility(
        ctx,
        permanentSource(caster),
        {
          kind: 'spell',
          targets: [{ kind: 'creature' }],
          effects: [{ op: 'exileWithTimeCounters', target: 0, count: 2 }],
        },
        [victim.id],
      ),
      undefined,
      { strict: true },
    );
    const exiled = ctx.state.exile.find((card) => card.cardId === victim.cardId)!;
    expect(exiled.timeCounters).toBe(2);
    expect(exiled.gainedSuspend).toBe(true);
    // Not on another player's upkeep: only its owner's.
    upkeep(ctx, 'P1');
    expect(exiled.timeCounters).toBe(2);
    upkeep(ctx, 'P2');
    expect(exiled.timeCounters).toBe(1);
    upkeep(ctx, 'P2');
    const returned = ctx.state.battlefield.find((perm) => perm.cardId === victim.cardId);
    expect(returned?.controllerId).toBe('P2');
    expect(computeCharacteristics(ctx, returned!).keywords).toContain('haste');
  });

  it('gains-suspend-token — an exiled token ceases to exist and is not suspended', () => {
    const ctx = pod('gains-suspend-token');
    const token = spawn(ctx, 'P2', bear(), { isToken: true });
    const caster = spawn(ctx, 'P1', keywordCreature('Suspend Test Caster', '', '{1}', '1/1'));
    pump(
      executeAbility(
        ctx,
        permanentSource(caster),
        {
          kind: 'spell',
          targets: [{ kind: 'creature' }],
          effects: [{ op: 'exileWithTimeCounters', target: 0, count: 2 }],
        },
        [token.id],
      ),
      undefined,
      { strict: true },
    );
    expect(ctx.state.battlefield.some((perm) => perm.id === token.id)).toBe(false);
    expect(ctx.state.exile.some((card) => card.cardId === token.cardId)).toBe(false);
  });

  it('gains-suspend-plain-exile — a card exiled without gaining suspend keeps no upkeep trigger', () => {
    const ctx = pod('gains-suspend-plain');
    const victim = spawn(ctx, 'P2', bear());
    const caster = spawn(ctx, 'P1', keywordCreature('Suspend Test Caster', '', '{1}', '1/1'));
    pump(
      executeAbility(
        ctx,
        permanentSource(caster),
        { kind: 'spell', targets: [{ kind: 'creature' }], effects: [{ op: 'exile', target: 0 }] },
        [victim.id],
      ),
      undefined,
      { strict: true },
    );
    const exiled = ctx.state.exile.find((card) => card.cardId === victim.cardId)!;
    exiled.timeCounters = 1;
    upkeep(ctx, 'P2');
    expect(exiled.timeCounters).toBe(1);
    expect(playerById(ctx, 'P2').graveyard).toHaveLength(0);
  });
  it('gains-suspend-land-played — a suspended land is played at its last counter, using the land play', () => {
    const dryadArbor = () =>
      oracle({
        name: 'Suspend Test Arbor',
        typeLine: 'Land Creature — Forest Dryad',
        manaCost: null,
        cmc: 0,
        power: '1',
        toughness: '1',
        colors: ['G'],
      });
    for (const landPlayUsed of [false, true]) {
      const ctx = pod(`gains-suspend-land-${landPlayUsed}`);
      const arbor = spawn(ctx, 'P2', dryadArbor());
      const caster = spawn(ctx, 'P1', keywordCreature('Suspend Test Caster', '', '{1}', '1/1'));
      pump(
        executeAbility(
          ctx,
          permanentSource(caster),
          {
            kind: 'spell',
            targets: [{ kind: 'creature' }],
            effects: [{ op: 'exileWithTimeCounters', target: 0, count: 1 }],
          },
          [arbor.id],
        ),
        undefined,
        { strict: true },
      );
      playerById(ctx, 'P2').landsPlayedThisTurn = landPlayUsed ? 1 : 0;
      upkeep(ctx, 'P2');
      const played = ctx.state.battlefield.find((perm) => perm.cardId === arbor.cardId);
      if (landPlayUsed) {
        expect(played).toBeUndefined();
        expect(ctx.state.exile.some((card) => card.cardId === arbor.cardId)).toBe(true);
      } else {
        expect(played?.controllerId).toBe('P2');
        expect(playerById(ctx, 'P2').landsPlayedThisTurn).toBe(1);
      }
    }
  });
});
