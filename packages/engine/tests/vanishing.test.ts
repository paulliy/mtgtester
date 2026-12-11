/**
 * Vanishing N (CR 702.63a): "This permanent enters with N time counters on it," "At the beginning
 * of your upkeep, if this permanent has a time counter on it, remove a time counter from it," and
 * "When the last time counter is removed from this permanent, sacrifice it." The last ability
 * triggers however the last counter comes off, not only through the upkeep trigger.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { executeAbility, permanentSource } from '../src/effects/resolve';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { moveObject, playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { queueStepTriggers } from '../src/turn/turn';
import {
  conjure,
  copies,
  gameConfig,
  keywordCreature,
  oracle,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/vanishing-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const fourKnocks = pinned('Four Knocks');
const roamingThrone = (
  JSON.parse(
    readFileSync(new URL('./fixtures/coverage-pr10-oracle.json', import.meta.url), 'utf8'),
  ) as { cards: { card: OracleCard }[] }
).cards.find((entry) => entry.card.name === 'Roaming Throne')!.card;

function pod(seed: string): GameContext {
  const basic = () =>
    oracle({ name: 'Basic Plains', typeLine: 'Basic Land — Plains', manaCost: null, cmc: 0 });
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

function enter(ctx: GameContext, card: OracleCard): EnginePermanent {
  const object = conjure(ctx, 'P1', card, 'hand');
  pumpStrict(moveObject(ctx, object, { zone: 'battlefield', controllerId: 'P1' }));
  return ctx.state.battlefield.find((perm) => perm.cardId === object.cardId)!;
}

function resolveStack(ctx: GameContext): void {
  pumpStrict(priorityCheckpoint(ctx));
  while (ctx.state.stack.length > 0) {
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
  }
}

/** Run `seat`'s upkeep triggers. */
function upkeep(ctx: GameContext, seat: string): void {
  Object.assign(ctx.state, {
    currentTurnPlayer: seat,
    activePlayerIndex: ctx.state.turnOrder.indexOf(seat),
    turnNumber: ctx.state.turnNumber + 1,
    phase: 'beginning',
    step: 'upkeep',
  });
  queueStepTriggers(ctx, 'upkeep');
  resolveStack(ctx);
}
const inGraveyard = (ctx: GameContext, perm: EnginePermanent) =>
  playerById(ctx, 'P1').graveyard.some((card) => card.cardId === perm.cardId);

describe('vanishing', () => {
  it('vanishing-pinned-interpret — each pinned card enters with its time counters', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const [, n] = entry.card.oracleText.match(/Vanishing (\d+)/)!;
      expect(def.entersWithCounters?.['time']).toBe(Number(n));
      expect(def.vanishing).toBe(1);
    }
  });

  it('vanishing-counts-down — Four Knocks loses a counter each of your upkeeps and is sacrificed at the last', () => {
    const ctx = pod('vanishing-count');
    const knocks = enter(ctx, fourKnocks);
    expect(knocks.counters['time']).toBe(4);
    upkeep(ctx, 'P2');
    expect(knocks.counters['time']).toBe(4);
    for (const left of [3, 2, 1]) {
      upkeep(ctx, 'P1');
      expect(knocks.counters['time']).toBe(left);
      expect(ctx.state.battlefield).toContain(knocks);
    }
    upkeep(ctx, 'P1');
    expect(ctx.state.battlefield).not.toContain(knocks);
    expect(inGraveyard(ctx, knocks)).toBe(true);
  });

  it('vanishing-other-removal — removing the last counter another way also sacrifices it', () => {
    const ctx = pod('vanishing-other');
    const knocks = enter(ctx, fourKnocks);
    const remover = spawn(ctx, 'P2', keywordCreature('Vanishing Test Remover', '', '{1}', '1/1'));
    pumpStrict(
      executeAbility(
        ctx,
        permanentSource(remover),
        {
          kind: 'triggered',
          targets: [{ kind: 'permanent' }],
          effects: [{ op: 'removeCounters', target: 0, counter: 'time', count: 4 }],
          description: 'Remove four time counters',
        },
        [knocks.id],
      ),
    );
    resolveStack(ctx);
    expect(inGraveyard(ctx, knocks)).toBe(true);
  });

  it('vanishing-no-counters-no-trigger — a permanent with no time counter is not sacrificed by its upkeep', () => {
    const ctx = pod('vanishing-empty');
    const knocks = enter(ctx, fourKnocks);
    delete knocks.counters['time'];
    upkeep(ctx, 'P1');
    expect(ctx.state.battlefield).toContain(knocks);
  });

  it('vanishing-face-down — a face-down permanent has no vanishing, so losing its last time counter does nothing', () => {
    const ctx = pod('vanishing-face-down');
    const hermit = spawn(ctx, 'P1', pinned('Deep Forest Hermit'));
    hermit.faceDown = true;
    hermit.counters['time'] = 1;
    const remover = spawn(ctx, 'P2', keywordCreature('Vanishing Test Remover', '', '{1}', '1/1'));
    pumpStrict(
      executeAbility(
        ctx,
        permanentSource(remover),
        {
          kind: 'triggered',
          targets: [{ kind: 'permanent' }],
          effects: [{ op: 'removeCounters', target: 0, counter: 'time', count: 1 }],
          description: 'Remove a time counter',
        },
        [hermit.id],
      ),
    );
    expect(ctx.state.pendingTriggers).toHaveLength(0);
    resolveStack(ctx);
    expect(ctx.state.battlefield).toContain(hermit);
  });

  it("vanishing-trigger-copies — Roaming Throne naming Elf makes the Hermit's sacrifice trigger twice", () => {
    const ctx = pod('vanishing-throne');
    const throne = spawn(ctx, 'P1', roamingThrone);
    throne.chosenOption = 'Elf';
    const hermit = spawn(ctx, 'P1', pinned('Deep Forest Hermit'));
    hermit.counters['time'] = 1;
    const remover = spawn(ctx, 'P2', keywordCreature('Vanishing Test Remover', '', '{1}', '1/1'));
    pumpStrict(
      executeAbility(
        ctx,
        permanentSource(remover),
        {
          kind: 'triggered',
          targets: [{ kind: 'permanent' }],
          effects: [{ op: 'removeCounters', target: 0, counter: 'time', count: 1 }],
          description: 'Remove a time counter',
        },
        [hermit.id],
      ),
    );
    expect(
      ctx.state.pendingTriggers.filter((trigger) => trigger.sourceObjectId === hermit.id),
    ).toHaveLength(2);
  });

  it('vanishing-control-changed — if another player gains control before the trigger resolves, it is not sacrificed', () => {
    const ctx = pod('vanishing-stolen');
    const hermit = spawn(ctx, 'P1', pinned('Deep Forest Hermit'));
    hermit.counters['time'] = 1;
    const remover = spawn(ctx, 'P2', keywordCreature('Vanishing Test Remover', '', '{1}', '1/1'));
    pumpStrict(
      executeAbility(
        ctx,
        permanentSource(remover),
        {
          kind: 'triggered',
          targets: [{ kind: 'permanent' }],
          effects: [{ op: 'removeCounters', target: 0, counter: 'time', count: 1 }],
          description: 'Remove a time counter',
        },
        [hermit.id],
      ),
    );
    expect(ctx.state.pendingTriggers).toHaveLength(1);
    hermit.controllerId = 'P2';
    resolveStack(ctx);
    expect(ctx.state.battlefield).toContain(hermit);
  });

  it('vanishing-only-with-vanishing — losing the last time counter does not sacrifice a permanent without vanishing', () => {
    const ctx = pod('vanishing-without');
    const other = spawn(ctx, 'P1', keywordCreature('Vanishing Test Plain', '', '{1}', '1/1'));
    other.counters['time'] = 1;
    pumpStrict(
      executeAbility(
        ctx,
        permanentSource(other),
        {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'removeCounters', target: 'source', counter: 'time', count: 1 }],
          description: 'Remove a time counter',
        },
        [],
      ),
    );
    resolveStack(ctx);
    expect(ctx.state.battlefield).toContain(other);
  });
});
