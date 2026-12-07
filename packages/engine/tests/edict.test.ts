/**
 * Edicts read by the sentence grammar: "Target player sacrifices a creature of their choice"
 * (Diabolic Edict, Sudden Edict), "Target opponent sacrifices a creature of their choice" (Cornered
 * by Black Mages, Blighted Fen), and "that player sacrifices a creature of their choice" naming the
 * player a combat-damage trigger's event names (Demon of Loathing). The sacrificing player chooses
 * (CR 701.21a); a player with no creature sacrifices nothing.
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
import { runCombatAndExtraCombats } from '../src/turn/turn';
import {
  bear,
  conjure,
  copies,
  declareAttacks,
  declareBlocks,
  forest,
  gameConfig,
  oracle,
  pump,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/edict-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const named = (name: string) =>
  oracle({ name, typeLine: 'Creature — Beast', power: '1', toughness: '1' });

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(8, forest) })),
      { seed },
    ),
  );
  Object.assign(ctx.state, {
    currentTurnPlayer: 'P1',
    activePlayerIndex: 0,
    turnNumber: 4,
    phase: 'precombatMain',
    step: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const names = (ctx: GameContext, id: string) =>
  ctx.state.battlefield
    .filter((perm) => perm.controllerId === id)
    .map((perm) => perm.name)
    .sort();

/** The sacrificing player picks `pick`; records who was asked and what was offered. */
function sacrificeAnswer(pick: string, seen: { player: string; offered: string[] }[]) {
  return (decision: PendingDecision): DecisionOutcome => {
    if (decision.options.some((option) => option.type === 'sacrifice')) {
      seen.push({
        player: decision.player,
        offered: decision.options.map((option) => option.description),
      });
      const index = decision.options.findIndex((option) => option.description.includes(pick));
      expect(index, `${pick} offered`).not.toBe(-1);
      return { index, targets: new Map() };
    }
    const pass = decision.options.findIndex((option) => option.type === 'pass');
    return { index: Math.max(pass, 0), targets: new Map() };
  };
}

function cast(
  ctx: GameContext,
  card: OracleCard,
  mana: string[],
  target: string,
  answer: (decision: PendingDecision) => DecisionOutcome,
) {
  const inHand = conjure(ctx, 'P1', card, 'hand');
  addMana(
    p(ctx, 'P1'),
    mana.map((symbol) => ({ symbol }) as never),
  );
  const option = computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === inHand.id;
  });
  expect(option, `${card.name} is castable`).toBeDefined();
  expect(option!.targets?.[0]?.options ?? []).toContain(target);
  pump(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map([[0, target]]),
    }),
    answer,
    { strict: true },
  );
  pump(resolveTopOfStack(ctx), answer, { strict: true });
  return option!;
}

describe('edict sentences', () => {
  it('edict-pinned-interpret — each pinned card is modeled and reads sacrificeTargetPlayerCreature', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(JSON.stringify(def), entry.card.name).toContain('"sacrificeTargetPlayerCreature"');
    }
  });

  it('diabolic-edict-target-chooses — the target player picks which creature to sacrifice', () => {
    const ctx = pod('edict');
    spawn(ctx, 'P2', named('Keep Me'));
    spawn(ctx, 'P2', named('Lose Me'));
    spawn(ctx, 'P1', named('Mine'));
    const seen: { player: string; offered: string[] }[] = [];
    cast(ctx, pinned('Diabolic Edict'), ['B', 'C'], 'P2', sacrificeAnswer('Lose Me', seen));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.player).toBe('P2');
    expect(seen[0]!.offered.every((text) => !text.includes('Mine'))).toBe(true);
    expect(names(ctx, 'P2')).toEqual(['Keep Me']);
    expect(names(ctx, 'P1')).toEqual(['Mine']);
  });

  it('cornered-by-black-mages-opponent-only — only an opponent is a legal target; it still makes its Wizard', () => {
    const ctx = pod('cornered');
    spawn(ctx, 'P2', named('Lone Foe'));
    const seen: { player: string; offered: string[] }[] = [];
    const option = cast(
      ctx,
      pinned('Cornered by Black Mages'),
      ['B', 'B', 'C'],
      'P2',
      sacrificeAnswer('Lone Foe', seen),
    );
    expect(option.targets?.[0]?.options).not.toContain('P1');
    expect(names(ctx, 'P2')).toEqual([]);
    expect(names(ctx, 'P1')).toEqual(['Wizard']);
  });

  it('edict-no-creature — a target player with no creature sacrifices nothing', () => {
    const ctx = pod('edict-empty');
    spawn(ctx, 'P1', named('Mine'));
    const seen: { player: string; offered: string[] }[] = [];
    cast(ctx, pinned('Diabolic Edict'), ['B', 'C'], 'P3', sacrificeAnswer('none', seen));
    expect(seen).toHaveLength(0);
    expect(names(ctx, 'P1')).toEqual(['Mine']);
  });

  it('demon-of-loathing-that-player — the damaged player sacrifices a creature of their choice', () => {
    const ctx = pod('demon');
    const demon = spawn(ctx, 'P1', pinned('Demon of Loathing'));
    spawn(ctx, 'P2', named('Foe A'));
    spawn(ctx, 'P2', named('Foe B'));
    spawn(ctx, 'P3', bear());
    Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat', combat: null });
    const seen: { player: string; offered: string[] }[] = [];
    const answer = sacrificeAnswer('Foe B', seen);
    pump(
      runCombatAndExtraCombats(ctx),
      (decision) => {
        if (decision.presentationAttackDeclaration !== undefined)
          return declareAttacks(decision, (id) => (id === demon.id ? 'P2' : null));
        if (decision.presentationBlockDeclaration !== undefined)
          return declareBlocks(decision, () => null);
        return answer(decision);
      },
      { strict: true },
    );
    expect(p(ctx, 'P2').life).toBe(33);
    expect(seen.map((entry) => entry.player)).toEqual(['P2']);
    expect(names(ctx, 'P2')).toEqual(['Foe A']);
    // Only the damaged player sacrifices.
    expect(names(ctx, 'P3')).toEqual(['Test Bear']);
  });
});
