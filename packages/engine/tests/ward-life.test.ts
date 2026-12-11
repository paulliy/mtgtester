/**
 * "Ward—Pay N life." (CR 702.21a): ward whose cost is a life payment. Whenever the permanent
 * becomes the target of a spell or ability an opponent controls, counter it unless that player
 * pays N life; a player can't pay more life than they have (CR 119.4).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ObjectId, OracleCard, PlayerId } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EngineCardObject, GameContext } from '../src/state/types';
import { conjure, copies, forest, gameConfig, oracle, pump, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/ward-life-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const sire = fixture.cards.find((entry) => entry.card.name === 'Sire of Seven Deaths')!.card;

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(8, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P2',
    activePlayerIndex: 1,
    turnNumber: 3,
    phase: 'precombatMain',
    step: null,
  });
  return ctx;
}

const removal = () =>
  oracle({
    name: 'Ward Life Test Removal',
    typeLine: 'Instant',
    manaCost: '{0}',
    oracleText: 'Destroy target creature.',
  });

function castTargeting(ctx: GameContext, casterId: PlayerId, targetId: ObjectId): EngineCardObject {
  const spell = conjure(ctx, casterId, removal(), 'hand');
  const option = computePriorityOptions(ctx, playerById(ctx, casterId)).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === spell.id;
  });
  if (option === undefined) throw new Error('cast not offered');
  pumpStrict(
    applyPriorityAction(ctx, playerById(ctx, casterId), option.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map([[0, targetId]]),
    }),
  );
  return spell;
}

/** Puts the ward trigger on the stack and resolves it, answering its payment with `choice`. */
function resolveWard(ctx: GameContext, choice: 'payCost' | 'decline') {
  pumpStrict(priorityCheckpoint(ctx));
  return pump(
    resolveTopOfStack(ctx),
    (decision) => {
      const index = decision.options.findIndex((option) => option.type === choice);
      return index >= 0 ? { index, targets: new Map() } : undefined;
    },
    { strict: true },
  );
}
const onStack = (ctx: GameContext, spell: EngineCardObject) =>
  ctx.state.stack.some((entry) => entry.sourceCardId === spell.cardId);

describe('ward — pay life', () => {
  it('ward-life-pinned-interpret — Sire of Seven Deaths has ward with a 7 life cost', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
    expect(interpretCard(sire).ward).toEqual({ kind: 'life', amount: 7 });
  });

  it('ward-life-paid — an opponent who pays 7 life keeps the spell', () => {
    const ctx = pod('ward-life-paid');
    const permanent = spawn(ctx, 'P1', sire);
    const spell = castTargeting(ctx, 'P2', permanent.id);
    resolveWard(ctx, 'payCost');
    expect(playerById(ctx, 'P2').life).toBe(33);
    expect(onStack(ctx, spell)).toBe(true);
  });

  it('ward-life-declined — declining counters the spell and costs no life', () => {
    const ctx = pod('ward-life-declined');
    const permanent = spawn(ctx, 'P1', sire);
    const spell = castTargeting(ctx, 'P2', permanent.id);
    resolveWard(ctx, 'decline');
    expect(playerById(ctx, 'P2').life).toBe(40);
    expect(onStack(ctx, spell)).toBe(false);
    expect(playerById(ctx, 'P2').graveyard.some((card) => card.cardId === spell.cardId)).toBe(true);
  });

  it('ward-life-not-enough-life — a player with less than 7 life cannot pay, so the spell is countered', () => {
    const ctx = pod('ward-life-short');
    playerById(ctx, 'P2').life = 6;
    const permanent = spawn(ctx, 'P1', sire);
    const spell = castTargeting(ctx, 'P2', permanent.id);
    resolveWard(ctx, 'payCost');
    expect(playerById(ctx, 'P2').life).toBe(6);
    expect(onStack(ctx, spell)).toBe(false);
  });

  it('ward-life-own-spell — its controller targeting it triggers nothing', () => {
    const ctx = pod('ward-life-own');
    const permanent = spawn(ctx, 'P1', sire);
    castTargeting(ctx, 'P1', permanent.id);
    expect(ctx.state.pendingTriggers).toHaveLength(0);
  });
});
