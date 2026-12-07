/**
 * Mobilize N (CR 702.181a): "Whenever this creature attacks, create N tapped and attacking 1/1
 * red Warrior creature tokens. Sacrifice them at the beginning of the next end step." Mobilize X
 * counts X as the trigger resolves.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { runPrioritySequence } from '../src/turn/priority';
import { queueStepTriggers, runCombatAndExtraCombats } from '../src/turn/turn';
import {
  bear,
  conjure,
  copies,
  declareAttacks,
  declareNoBlocks,
  forest,
  gameConfig,
  pump,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/mobilize-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const packbeasts = pinned('Dalkovan Packbeasts');
const avenger = pinned('Avenger of the Fallen');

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
    phase: 'combat',
    step: 'beginCombat',
    combat: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const warriors = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) => perm.isToken && perm.name === 'Warrior');

/** Run P1's combat: `attackerId` attacks P2, nobody blocks, tokens attack `tokenDefender`. */
function combat(ctx: GameContext, attackerId: string, tokenDefender = 'Attack P2') {
  const asked: string[][] = [];
  pump(
    runCombatAndExtraCombats(ctx),
    (decision) => {
      if (decision.presentationAttackDeclaration !== undefined)
        return declareAttacks(decision, (id) => (id === attackerId ? 'P2' : null));
      if (decision.presentationBlockDeclaration !== undefined) return declareNoBlocks(decision);
      const descriptions = decision.options.map((option) => option.description);
      const attack = descriptions.indexOf(tokenDefender);
      if (attack >= 0) {
        asked.push(descriptions);
        return { index: attack, targets: new Map() };
      }
      const pass = decision.options.findIndex((option) => option.type === 'pass');
      return { index: Math.max(pass, 0), targets: new Map() };
    },
    { strict: true },
  );
  return asked;
}

/** Begin the end step and resolve its triggers. */
function endStep(ctx: GameContext) {
  Object.assign(ctx.state, { phase: 'ending', step: 'end', combat: null });
  queueStepTriggers(ctx, 'endStep');
  pump(
    runPrioritySequence(ctx),
    (decision) => {
      const pass = decision.options.findIndex((option) => option.type === 'pass');
      return { index: Math.max(pass, 0), targets: new Map() };
    },
    { strict: true },
  );
}

describe('mobilize', () => {
  it('mobilize-pinned-interpret — each pinned mobilize card has its attack trigger', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const mobilize = def.triggers.find((trigger) => /^Mobilize/.test(trigger.description ?? ''));
      expect(mobilize?.trigger).toEqual({ when: 'attacks', subject: { kind: 'self' } });
      expect(mobilize?.effects[0]).toMatchObject({
        op: 'createTokenAttacking',
        sacrificeAt: 'endStep',
      });
    }
  });

  it('mobilize-positive-tokens-attack — attacking creates N tapped attacking Warriors that deal damage', () => {
    const ctx = pod('mobilize-positive');
    const beasts = spawn(ctx, 'P1', packbeasts);
    beasts.enteredTurnNumber = 1;
    const asked = combat(ctx, beasts.id);
    // One "what does this token attack" choice per token (CR 508.4).
    expect(asked).toHaveLength(3);
    expect(warriors(ctx)).toHaveLength(3);
    expect(warriors(ctx).every((token) => token.tapped && token.controllerId === 'P1')).toBe(true);
    // The 0/4 Packbeasts deal nothing; each Warrior deals 1.
    expect(p(ctx, 'P2').life).toBe(40 - 3);
  });

  it('mobilize-sacrifice-end-step — the Warriors are sacrificed at the beginning of the next end step', () => {
    const ctx = pod('mobilize-sacrifice');
    const beasts = spawn(ctx, 'P1', packbeasts);
    beasts.enteredTurnNumber = 1;
    const otherToken = spawn(ctx, 'P1', bear());
    combat(ctx, beasts.id);
    expect(warriors(ctx)).toHaveLength(3);
    endStep(ctx);
    expect(warriors(ctx)).toHaveLength(0);
    expect(ctx.state.battlefield).toContain(beasts);
    expect(ctx.state.battlefield).toContain(otherToken);
  });

  it('mobilize-no-attack-no-tokens — a creature that does not attack makes no tokens', () => {
    const ctx = pod('mobilize-no-attack');
    const beasts = spawn(ctx, 'P1', packbeasts);
    beasts.enteredTurnNumber = 1;
    const bystander = spawn(ctx, 'P1', bear());
    bystander.enteredTurnNumber = 1;
    combat(ctx, bystander.id);
    expect(warriors(ctx)).toHaveLength(0);
  });

  it('mobilize-x-counts-on-resolution — Avenger of the Fallen makes one Warrior per creature card in your graveyard', () => {
    const ctx = pod('mobilize-x');
    const self = spawn(ctx, 'P1', avenger);
    self.enteredTurnNumber = 1;
    for (let i = 0; i < 2; i++) conjure(ctx, 'P1', bear(), 'graveyard');
    conjure(ctx, 'P1', forest(), 'graveyard');
    conjure(ctx, 'P2', bear(), 'graveyard');
    combat(ctx, self.id);
    expect(warriors(ctx)).toHaveLength(2);
  });

  it('mobilize-one-sacrifice-trigger — one delayed trigger sacrifices the group; a Warrior an opponent took is kept', () => {
    const ctx = pod('mobilize-group');
    const beasts = spawn(ctx, 'P1', packbeasts);
    beasts.enteredTurnNumber = 1;
    combat(ctx, beasts.id);
    expect(warriors(ctx)).toHaveLength(3);
    const removal = ctx.state.delayedTriggers.filter((trigger) =>
      trigger.ability.effects.some((effect) => effect.op === 'removeCreatedObjects'),
    );
    expect(removal).toHaveLength(1);
    // Each Warrior is named once, so three die, not six.
    expect((removal[0]!.ability.effects[0] as { objectIds: string[] }).objectIds).toHaveLength(3);
    // A player can sacrifice only what they control (CR 701.21a).
    const stolen = warriors(ctx)[0]!;
    stolen.controllerId = 'P2';
    endStep(ctx);
    expect(warriors(ctx)).toEqual([stolen]);
  });
});
