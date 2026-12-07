/**
 * Encore (CR 702.141a): "[Cost], Exile this card from your graveyard: For each opponent, create a
 * token copy of this card that attacks that opponent this turn if able. They gain haste.
 * Sacrifice them at the beginning of the next end step. Activate only as a sorcery."
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { hasKeyword } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { runPrioritySequence } from '../src/turn/priority';
import { queueStepTriggers, runCombatAndExtraCombats } from '../src/turn/turn';
import {
  conjure,
  copies,
  declareAttacks,
  declareNoBlocks,
  forest,
  gameConfig,
  pump,
  pumpStrict,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/encore-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const pilferer = pinned('Impulsive Pilferer');
const ENCORE_MANA = ['C', 'C', 'C', 'R'];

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
const copiesOf = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) => perm.isToken && perm.name === pilferer.name);

function encoreOption(ctx: GameContext, objectId: string) {
  return computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'activateAbility' && payload.objectId === objectId;
  });
}

/** Activate Impulsive Pilferer's encore from P1's graveyard and resolve it. */
function encore(ctx: GameContext) {
  const card = conjure(ctx, 'P1', pilferer, 'graveyard');
  addMana(
    p(ctx, 'P1'),
    ENCORE_MANA.map((symbol) => ({ symbol }) as never),
  );
  const option = encoreOption(ctx, card.id);
  expect(option, 'encore is offered from the graveyard').toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
  // Exiling the card is part of the cost (CR 602.2b).
  expect(p(ctx, 'P1').graveyard.some((entry) => entry.id === card.id)).toBe(false);
  expect(ctx.state.exile.some((entry) => entry.cardId === card.cardId)).toBe(true);
  expect(ctx.state.stack).toHaveLength(1);
  pumpStrict(resolveTopOfStack(ctx));
  return card;
}

describe('encore', () => {
  it('encore-pinned-interpret — each pinned card gets a sorcery-speed graveyard ability', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const ability = def.activatedAbilities.find((candidate) =>
        candidate.ability.effects.some((effect) => effect.op === 'encore'),
      );
      expect(ability, entry.card.name).toMatchObject({
        timing: 'sorcery',
        zone: 'graveyard',
        costs: [{ kind: 'mana' }, { kind: 'exileSelfFromGraveyard' }],
      });
    }
  });

  it('encore-positive-one-copy-per-opponent — hasty copies that must attack their opponent', () => {
    const ctx = pod('encore-positive');
    encore(ctx);
    const tokens = copiesOf(ctx);
    expect(tokens).toHaveLength(3);
    for (const token of tokens) {
      expect(token.controllerId).toBe('P1');
      expect(hasKeyword(ctx, token, 'haste')).toBe(true);
    }
    // Each copy must attack a different opponent this turn.
    const required = (ctx.state.attackRequirements ?? []).flatMap((entry) =>
      entry.affects.kind === 'objects' ? entry.requirements : [],
    );
    expect(
      required.map((rule) => (rule.kind === 'player' ? rule.playerId : rule.kind)).sort(),
    ).toEqual(['P2', 'P3', 'P4']);
    // In combat, each attacks, and each deals its damage to its own opponent only.
    Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat', combat: null });
    const assigned = new Map<string, string>();
    for (const entry of ctx.state.attackRequirements ?? [])
      if (entry.affects.kind === 'objects' && entry.requirements[0]?.kind === 'player')
        assigned.set(entry.affects.objectIds[0]!, entry.requirements[0].playerId);
    const mustAttack: boolean[] = [];
    pump(
      runCombatAndExtraCombats(ctx),
      (decision) => {
        if (decision.presentationAttackDeclaration !== undefined) {
          for (const subject of decision.presentationAttackDeclaration.subjects)
            mustAttack.push(subject.mustAttack);
          return declareAttacks(decision, (id) => assigned.get(id) ?? null);
        }
        if (decision.presentationBlockDeclaration !== undefined) return declareNoBlocks(decision);
        const pass = decision.options.findIndex((option) => option.type === 'pass');
        return { index: Math.max(pass, 0), targets: new Map() };
      },
      { strict: true },
    );
    // Every copy is required to attack, so a declaration (if one is asked) shows each as forced.
    expect(mustAttack.every(Boolean)).toBe(true);
    for (const id of ['P2', 'P3', 'P4']) expect(p(ctx, id).life).toBe(39);
  });

  it('encore-sacrificed-at-end-step — the copies are sacrificed together and each dies', () => {
    const ctx = pod('encore-end-step');
    encore(ctx);
    expect(copiesOf(ctx)).toHaveLength(3);
    Object.assign(ctx.state, { phase: 'ending', step: 'end' });
    queueStepTriggers(ctx, 'endStep');
    pump(
      runPrioritySequence(ctx),
      (decision) => {
        const pass = decision.options.findIndex((option) => option.type === 'pass');
        return { index: Math.max(pass, 0), targets: new Map() };
      },
      { strict: true },
    );
    expect(copiesOf(ctx)).toHaveLength(0);
    // Each copy's own "when this creature dies" made a Treasure.
    expect(
      ctx.state.battlefield.filter(
        (perm) => perm.controllerId === 'P1' && perm.name === 'Treasure',
      ),
    ).toHaveLength(3);
  });

  it('encore-negative-sorcery-speed — not offered with a spell on the stack or on an opponent turn', () => {
    const ctx = pod('encore-timing');
    const card = conjure(ctx, 'P1', pilferer, 'graveyard');
    addMana(
      p(ctx, 'P1'),
      ENCORE_MANA.map((symbol) => ({ symbol }) as never),
    );
    expect(encoreOption(ctx, card.id)).toBeDefined();
    Object.assign(ctx.state, { currentTurnPlayer: 'P2', activePlayerIndex: 1 });
    expect(encoreOption(ctx, card.id)).toBeUndefined();
    Object.assign(ctx.state, { currentTurnPlayer: 'P1', activePlayerIndex: 0, phase: 'combat' });
    expect(encoreOption(ctx, card.id)).toBeUndefined();
  });

  it('encore-negative-not-from-hand — the ability works only from the graveyard', () => {
    const ctx = pod('encore-hand');
    const card = conjure(ctx, 'P1', pilferer, 'hand');
    addMana(
      p(ctx, 'P1'),
      ENCORE_MANA.map((symbol) => ({ symbol }) as never),
    );
    expect(
      computePriorityOptions(ctx, p(ctx, 'P1')).some((candidate) => {
        const payload = candidate.payload as PriorityActionPayload;
        return payload.kind === 'activateAbility' && payload.objectId === card.id;
      }),
    ).toBe(false);
  });
});
