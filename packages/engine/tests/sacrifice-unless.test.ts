/**
 * "When this land enters, sacrifice it unless you return an untapped Plains you control to its
 * owner's hand" (Karoo and the other Visions karoos), "…a non-Lair land you control…" (the
 * Lairs), "…another creature you control…" (Quickling), and "…unless you tap an untapped
 * permanent you control" (Command Bridge). The return or tap is the controller's choice on
 * resolution even when it is possible (CR 608.2); with nothing to return or tap the source is
 * sacrificed.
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
import { priorityCheckpoint } from '../src/sba/sba';
import { createGame } from '../src/state/game';
import { changeController, playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import {
  bear,
  conjure,
  copies,
  forest,
  gameConfig,
  island,
  plains,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/sacrifice-unless-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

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
    turnNumber: 3,
    phase: 'precombatMain',
    step: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const onBattlefield = (ctx: GameContext, name: string) =>
  ctx.state.battlefield.filter((perm) => perm.name === name);
const inZone = (ctx: GameContext, zone: 'hand' | 'graveyard', name: string) =>
  p(ctx, 'P1')[zone].filter((card) => card.name === name).length;

/**
 * Answer the sacrifice-unless choice: pick the option naming `pick`, or the sacrifice option when
 * `pick` is null. Records the descriptions offered.
 */
function choose(pick: string | null, offered: string[][] = []) {
  return (decision: PendingDecision): DecisionOutcome => {
    const descriptions = decision.options.map((option) => option.description);
    offered.push(descriptions);
    const index =
      pick === null
        ? decision.options.findIndex((option) => option.type === 'decline')
        : descriptions.findIndex((text) => text.includes(pick));
    expect(index, `option for ${pick ?? 'sacrifice'} in ${descriptions.join(' | ')}`).not.toBe(-1);
    return { index, targets: new Map() };
  };
}

/** Play `card` as P1's land for the turn, then put its enters trigger on the stack. */
function playLand(ctx: GameContext, card: OracleCard) {
  const inHand = conjure(ctx, 'P1', card, 'hand');
  const option = computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'playLand' && payload.objectId === inHand.id;
  });
  expect(option, `${card.name} is playable`).toBeDefined();
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
  );
  pumpStrict(priorityCheckpoint(ctx));
  expect(ctx.state.stack).toHaveLength(1);
}

describe('sacrifice it unless you return or tap', () => {
  it('sacrifice-unless-pinned-interpret — each pinned card reads the choice, not a mandatory bounce', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      const ops = def.triggers.flatMap((trigger) => trigger.effects.map((effect) => effect.op));
      expect(ops, entry.card.name).toContain('sacrificeSelfUnless');
    }
  });

  it('karoo-returns-untapped-plains — Karoo stays when an untapped Plains goes back to hand', () => {
    const ctx = pod('karoo-return');
    spawn(ctx, 'P1', plains());
    playLand(ctx, pinned('Karoo'));
    const offered: string[][] = [];
    pump(resolveTopOfStack(ctx), choose('Plains', offered), { strict: true });
    expect(onBattlefield(ctx, 'Karoo')).toHaveLength(1);
    expect(onBattlefield(ctx, 'Plains')).toHaveLength(0);
    expect(inZone(ctx, 'hand', 'Plains')).toBe(1);
    // Karoo itself is not a Plains, so it was never offered as its own return.
    expect(offered[0]).toEqual(['Return Plains to its owner’s hand', 'Sacrifice Karoo']);
  });

  it('karoo-declines — returning is optional: declining sacrifices Karoo and keeps the Plains', () => {
    const ctx = pod('karoo-decline');
    spawn(ctx, 'P1', plains());
    playLand(ctx, pinned('Karoo'));
    pump(resolveTopOfStack(ctx), choose(null), { strict: true });
    expect(onBattlefield(ctx, 'Karoo')).toHaveLength(0);
    expect(inZone(ctx, 'graveyard', 'Karoo')).toBe(1);
    expect(onBattlefield(ctx, 'Plains')).toHaveLength(1);
  });

  it('karoo-tapped-plains-does-not-count — only an UNTAPPED Plains can be returned', () => {
    const ctx = pod('karoo-tapped');
    spawn(ctx, 'P1', plains(), { tapped: true });
    spawn(ctx, 'P1', island());
    playLand(ctx, pinned('Karoo'));
    // No eligible Plains: no question is asked, and Karoo is sacrificed.
    pumpStrict(resolveTopOfStack(ctx));
    expect(onBattlefield(ctx, 'Karoo')).toHaveLength(0);
    expect(inZone(ctx, 'graveyard', 'Karoo')).toBe(1);
    expect(onBattlefield(ctx, 'Plains')).toHaveLength(1);
  });

  it("karoo-opponents-plains-does-not-count — another player's Plains is not yours to return", () => {
    const ctx = pod('karoo-opponent');
    spawn(ctx, 'P2', plains());
    playLand(ctx, pinned('Karoo'));
    pumpStrict(resolveTopOfStack(ctx));
    expect(onBattlefield(ctx, 'Karoo')).toHaveLength(0);
    expect(onBattlefield(ctx, 'Plains')).toHaveLength(1);
  });

  it('karoo-stolen-before-resolution — declining sacrifices nothing once another player controls Karoo', () => {
    const ctx = pod('karoo-stolen');
    playLand(ctx, pinned('Karoo'));
    const karoo = onBattlefield(ctx, 'Karoo')[0]!;
    changeController(ctx, karoo, 'P2');
    // P1 has no Plains, so nothing is asked, and P1 can't sacrifice P2's permanent.
    pumpStrict(resolveTopOfStack(ctx));
    expect(onBattlefield(ctx, 'Karoo')).toHaveLength(1);
  });

  it('lair-returns-non-lair-land — a tapped land counts for a Lair, another Lair does not', () => {
    const ctx = pod('lair');
    spawn(ctx, 'P1', pinned("Dromar's Cavern"));
    spawn(ctx, 'P1', island(), { tapped: true });
    playLand(ctx, pinned("Crosis's Catacombs"));
    const offered: string[][] = [];
    pump(resolveTopOfStack(ctx), choose('Island', offered), { strict: true });
    expect(offered[0]).toEqual([
      'Return Island to its owner’s hand',
      "Sacrifice Crosis's Catacombs",
    ]);
    expect(onBattlefield(ctx, "Crosis's Catacombs")).toHaveLength(1);
    expect(inZone(ctx, 'hand', 'Island')).toBe(1);
  });

  it('command-bridge-taps-a-permanent — tapping an untapped permanent keeps Command Bridge', () => {
    const ctx = pod('bridge');
    const creature = spawn(ctx, 'P1', bear());
    playLand(ctx, pinned('Command Bridge'));
    pump(resolveTopOfStack(ctx), choose('Test Bear'), { strict: true });
    expect(creature.tapped).toBe(true);
    expect(onBattlefield(ctx, 'Command Bridge')).toHaveLength(1);
  });

  it('public-thoroughfare-needs-artifact-or-land — a creature is not offered, so it is sacrificed', () => {
    const ctx = pod('thoroughfare');
    spawn(ctx, 'P1', bear());
    playLand(ctx, pinned('Public Thoroughfare'));
    pumpStrict(resolveTopOfStack(ctx));
    expect(onBattlefield(ctx, 'Public Thoroughfare')).toHaveLength(0);
    expect(inZone(ctx, 'graveyard', 'Public Thoroughfare')).toBe(1);
  });

  it('quickling-returns-another-creature — cast normally, it bounces another creature or itself goes', () => {
    const ctx = pod('quickling');
    spawn(ctx, 'P1', bear());
    const quickling = pinned('Quickling');
    const inHand = conjure(ctx, 'P1', quickling, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'U' }, { symbol: 'C' }] as never);
    const option = computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
      const payload = candidate.payload as PriorityActionPayload;
      return payload.kind === 'castSpell' && payload.objectId === inHand.id;
    });
    expect(option, 'Quickling is castable').toBeDefined();
    pumpStrict(
      applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
    );
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    const offered: string[][] = [];
    pump(resolveTopOfStack(ctx), choose('Test Bear', offered), { strict: true });
    // "another creature": Quickling never offers to return itself.
    expect(offered[0]).toEqual(['Return Test Bear to its owner’s hand', 'Sacrifice Quickling']);
    expect(onBattlefield(ctx, 'Quickling')).toHaveLength(1);
    expect(inZone(ctx, 'hand', 'Test Bear')).toBe(1);
  });
});
