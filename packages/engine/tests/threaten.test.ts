/**
 * Threaten effects and the sentences that name the previous target again:
 * - "Gain control of target creature until end of turn" (CR 611.2, ending at cleanup, CR 514.2);
 *   without the duration the change lasts indefinitely.
 * - "Untap that creature." / "Untap it." and "It gains haste until end of turn." act on that
 *   same target, which is still the same object because nothing moved it (CR 400.7).
 * - "Commander creatures you control get +2/+2 and have …" (Bastion Protector) follows control,
 *   not ownership.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { hasKeyword } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { runPrioritySequence } from '../src/turn/priority';
import { cleanupStep, queueStepTriggers } from '../src/turn/turn';
import {
  bear,
  conjure,
  copies,
  forest,
  gameConfig,
  oracle,
  pump,
  pumpStrict,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/threaten-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const traitorousBlood = pinned('Traitorous Blood');
const invokeTheWinds = pinned('Invoke the Winds');
const rosa = pinned('Rosa, Resolute White Mage');
const bastion = pinned('Bastion Protector');

const general = oracle({
  name: 'Lab General',
  typeLine: 'Legendary Creature — Human',
  power: '3',
  toughness: '3',
});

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

/** Cast `card` from P1's hand through the normal cast path, targeting `targetId`, and resolve. */
function cast(ctx: GameContext, card: OracleCard, mana: string[], targetId: string) {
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
  pumpStrict(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map([[0, targetId]]),
    }),
  );
  expect(ctx.state.stack).toHaveLength(1);
  pumpStrict(resolveTopOfStack(ctx));
}

describe('threaten and "it" sentences', () => {
  it('threaten-pinned-interpret — each pinned card is modeled by the interpreter alone', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
    expect(interpretCard(traitorousBlood).spellAbility?.effects).toEqual([
      { op: 'gainControlTarget', target: 0, duration: 'untilEndOfTurn' },
      { op: 'untapTarget', target: 0 },
      { op: 'grantKeywordUntilEot', target: 0, keyword: 'trample' },
      { op: 'grantKeywordUntilEot', target: 0, keyword: 'haste' },
    ]);
    expect(interpretCard(invokeTheWinds).spellAbility?.effects).toEqual([
      { op: 'gainControlTarget', target: 0, duration: 'permanent' },
      { op: 'untapTarget', target: 0 },
    ]);
  });

  it('threaten-positive-until-end-of-turn — Traitorous Blood steals, untaps and grants trample and haste until cleanup', () => {
    const ctx = pod('threaten-positive');
    const victim = spawn(ctx, 'P2', bear());
    victim.tapped = true;
    cast(ctx, traitorousBlood, ['C', 'R', 'R'], victim.id);
    expect(victim.controllerId).toBe('P1');
    expect(victim.tapped).toBe(false);
    expect(hasKeyword(ctx, victim, 'haste')).toBe(true);
    expect(hasKeyword(ctx, victim, 'trample')).toBe(true);
    pumpStrict(cleanupStep(ctx));
    expect(victim.controllerId).toBe('P2');
    expect(hasKeyword(ctx, victim, 'haste')).toBe(false);
    expect(hasKeyword(ctx, victim, 'trample')).toBe(false);
  });

  it('threaten-permanent-steal — Invoke the Winds keeps control after the turn ends', () => {
    const ctx = pod('threaten-permanent');
    const victim = spawn(ctx, 'P3', bear());
    victim.tapped = true;
    cast(ctx, invokeTheWinds, ['C', 'U', 'U', 'U', 'U'], victim.id);
    expect(victim.controllerId).toBe('P1');
    expect(victim.tapped).toBe(false);
    pumpStrict(cleanupStep(ctx));
    expect(victim.controllerId).toBe('P1');
  });

  it('threaten-negative-illegal-target — a target gone before resolution changes nothing', () => {
    const ctx = pod('threaten-fizzle');
    const victim = spawn(ctx, 'P2', bear());
    const inHand = conjure(ctx, 'P1', traitorousBlood, 'hand');
    addMana(p(ctx, 'P1'), [{ symbol: 'C' }, { symbol: 'R' }, { symbol: 'R' }] as never);
    const option = computePriorityOptions(ctx, p(ctx, 'P1')).find(
      (candidate) =>
        (candidate.payload as PriorityActionPayload).kind === 'castSpell' &&
        (candidate.payload as { objectId?: string }).objectId === inHand.id,
    )!;
    pumpStrict(
      applyPriorityAction(ctx, p(ctx, 'P1'), option.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map([[0, victim.id]]),
      }),
    );
    // The target leaves the battlefield before resolution: the spell does nothing (CR 608.2b).
    ctx.state.battlefield.splice(ctx.state.battlefield.indexOf(victim), 1);
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.battlefield.some((perm) => perm.controllerId === 'P1')).toBe(false);
  });

  it('threaten-it-names-the-target — Rosa puts the counter and lifelink on the same chosen creature', () => {
    const ctx = pod('threaten-rosa');
    Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat' });
    const self = spawn(ctx, 'P1', rosa);
    const other = spawn(ctx, 'P1', bear());
    queueStepTriggers(ctx, 'beginningOfCombat');
    pump(
      runPrioritySequence(ctx),
      (decision) => {
        const chosen = decision.options.findIndex((option) => option.payload === other.id);
        if (chosen >= 0) return { index: chosen, targets: new Map() };
        const pass = decision.options.findIndex((option) => option.type === 'pass');
        return { index: Math.max(pass, 0), targets: new Map([[0, other.id]]) };
      },
      { strict: true },
    );
    expect(other.counters['+1/+1']).toBe(1);
    expect(hasKeyword(ctx, other, 'lifelink')).toBe(true);
    expect(hasKeyword(ctx, self, 'lifelink')).toBe(false);
  });

  it('commander-anthem-control — Bastion Protector buffs commanders you control, not ones you merely own', () => {
    const ctx = pod('bastion');
    spawn(ctx, 'P1', bastion);
    const mine = spawn(ctx, 'P1', general, { isCommander: true });
    const stolen = spawn(ctx, 'P1', general, { isCommander: true });
    stolen.controllerId = 'P2';
    const borrowed = spawn(ctx, 'P2', general, { isCommander: true });
    borrowed.controllerId = 'P1';
    const plain = spawn(ctx, 'P1', bear());
    const pt = (perm: typeof mine) => {
      const chars = computeCharacteristics(ctx, perm);
      return [chars.power, chars.toughness];
    };
    expect(pt(mine)).toEqual([5, 5]);
    expect(hasKeyword(ctx, mine, 'indestructible')).toBe(true);
    expect(pt(borrowed)).toEqual([5, 5]);
    expect(pt(stolen)).toEqual([3, 3]);
    expect(hasKeyword(ctx, stolen, 'indestructible')).toBe(false);
    expect(pt(plain)).toEqual([2, 2]);
  });
});
