/**
 * The Ring tempts you (CR 701.54).
 *
 * - 701.54a: each time the Ring tempts you, choose a creature you control; it becomes your
 *   Ring-bearer until another creature does or another player gains control of it.
 * - 701.54c: the first temptation gives you The Ring emblem. Its abilities grow with the count:
 *   1) your Ring-bearer is legendary and can't be blocked by creatures with greater power;
 *   2) whenever it attacks, draw a card, then discard a card;
 *   3) whenever it becomes blocked by a creature, that creature's controller sacrifices it at end
 *      of combat;
 *   4) whenever it deals combat damage to a player, each opponent loses 3 life.
 * - 701.54d: the Ring tempts you even when you control no creature.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import type { PendingDecision } from '../src/decisions';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { computeCharacteristics } from '../src/effects/continuous';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { changeController, playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { runCombatAndExtraCombats } from '../src/turn/turn';
import { buildPlayerView } from '../src/view/view';
import { buildSpectatorState, formatSpectatorLog } from '../src/view/spectator';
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
  readFileSync(new URL('./fixtures/ring-tempts-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};
const birthdayEscape = pinned('Birthday Escape');

const wall = (name: string) =>
  oracle({ name, typeLine: 'Creature — Wall', oracleText: 'Defender', power: '0', toughness: '4' });
const giant = oracle({
  name: 'Lab Giant',
  typeLine: 'Creature — Giant',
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
    turnNumber: 4,
    phase: 'precombatMain',
    step: null,
  });
  for (const player of ctx.state.players) player.hand = [];
  return ctx;
}

const p = (ctx: GameContext, id: string) => playerById(ctx, id);
const legendary = (ctx: GameContext, perm: EnginePermanent) =>
  computeCharacteristics(ctx, perm).supertypes.includes('Legendary');

/** Answer the Ring-bearer choice with `bearer`; pass or take the first option otherwise. */
function respond(bearer: EnginePermanent | undefined, seen?: string[]) {
  return (decision: PendingDecision) => {
    if (decision.prompt.includes('Choose your Ring-bearer')) {
      seen?.push(...decision.options.map((option) => option.description));
      const index = decision.options.findIndex(
        (option) =>
          bearer !== undefined && option.description === `Make ${bearer.name} your Ring-bearer`,
      );
      if (index < 0) throw new Error(`no option for ${bearer?.name}`);
      return { index, targets: new Map() };
    }
    const pass = decision.options.findIndex((option) => option.type === 'pass');
    return { index: Math.max(pass, 0), targets: new Map() };
  };
}

/** Cast Birthday Escape ("Draw a card. The Ring tempts you.") through the normal cast path. */
function tempt(ctx: GameContext, bearer?: EnginePermanent, seen?: string[]) {
  Object.assign(ctx.state, { phase: 'precombatMain', step: null, combat: null });
  const inHand = conjure(ctx, 'P1', birthdayEscape, 'hand');
  addMana(p(ctx, 'P1'), [{ symbol: 'U' }] as never);
  const option = computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === 'castSpell' && payload.objectId === inHand.id;
  });
  expect(option, 'Birthday Escape is castable').toBeDefined();
  pump(
    applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
      index: 0,
      targets: new Map(),
    }),
    respond(bearer),
    { strict: true },
  );
  expect(ctx.state.stack).toHaveLength(1);
  pump(resolveTopOfStack(ctx), respond(bearer, seen), { strict: true });
}

/**
 * P1's combat: `attacks` maps attacker ids to P2, `blocks` maps P2's blocker ids to attacker ids.
 * Returns the attackers each blocker could block, as P2's declaration offered them.
 */
function combat(
  ctx: GameContext,
  attackers: readonly EnginePermanent[],
  blocks: ReadonlyMap<string, string> = new Map(),
) {
  Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat', combat: null });
  for (const attacker of attackers) attacker.enteredTurnNumber = 1;
  const blockable = new Map<string, string[]>();
  pump(
    runCombatAndExtraCombats(ctx),
    (decision) => {
      if (decision.presentationAttackDeclaration !== undefined)
        return declareAttacks(decision, (id) =>
          attackers.some((attacker) => attacker.id === id) ? 'P2' : null,
        );
      if (decision.presentationBlockDeclaration !== undefined) {
        for (const subject of decision.presentationBlockDeclaration.subjects)
          blockable.set(
            subject.subjectId,
            subject.attackers.map((attacker) => attacker.attackerId),
          );
        return declareBlocks(decision, (id) => blocks.get(id) ?? null);
      }
      return respond(undefined)(decision);
    },
    { strict: true },
  );
  return { blockable };
}

describe('the Ring tempts you', () => {
  it('ring-pinned-interpret — each pinned card is modeled and carries the temptation', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(JSON.stringify(def), entry.card.name).toContain('"op":"ringTemptsYou"');
    }
    expect(interpretCard(birthdayEscape).spellAbility?.effects).toEqual([
      { op: 'draw', count: { kind: 'const', n: 1 } },
      { op: 'ringTemptsYou' },
    ]);
  });

  it('ring-first-temptation — the emblem arrives and the chosen creature becomes a legendary Ring-bearer', () => {
    const ctx = pod('ring-first');
    const giantPerm = spawn(ctx, 'P1', giant);
    const bearPerm = spawn(ctx, 'P1', bear());
    spawn(ctx, 'P2', bear());
    const seen: string[] = [];
    tempt(ctx, bearPerm, seen);
    // Only creatures P1 controls are offered.
    expect(seen.sort()).toEqual(
      [`Make ${bearPerm.name} your Ring-bearer`, `Make ${giantPerm.name} your Ring-bearer`].sort(),
    );
    expect(p(ctx, 'P1').emblems.map((emblem) => emblem.name)).toEqual(['The Ring']);
    expect(p(ctx, 'P1').ringTemptations).toBe(1);
    expect(p(ctx, 'P1').hand).toHaveLength(1);
    expect(legendary(ctx, bearPerm)).toBe(true);
    expect(legendary(ctx, giantPerm)).toBe(false);
  });

  it('ring-public-view — the Ring-bearer and its temptation count reach players, spectators and the log', () => {
    const ctx = pod('ring-view');
    const bearPerm = spawn(ctx, 'P1', bear());
    const giantPerm = spawn(ctx, 'P1', giant);
    tempt(ctx, bearPerm);
    tempt(ctx, bearPerm);
    const opponentView = buildPlayerView(ctx, 'P2').battlefield;
    expect(opponentView.find((perm) => perm.id === bearPerm.id)?.ringBearer).toBe(2);
    expect(opponentView.find((perm) => perm.id === giantPerm.id)?.ringBearer).toBeUndefined();
    const spectator = buildSpectatorState(ctx).battlefield;
    expect(spectator.find((perm) => perm.id === bearPerm.id)?.ringBearer).toBe(2);
    expect(
      formatSpectatorLog(ctx.state.eventLog)
        .map((line) => line.text)
        .filter((text) => text.includes('Ring')),
    ).toEqual([
      `is tempted by the Ring (1 time); ${bearPerm.name} is the Ring-bearer`,
      `is tempted by the Ring (2 times); ${bearPerm.name} is the Ring-bearer`,
    ]);
  });

  it('ring-face-down-bearer — the public temptation event does not name a face-down Ring-bearer', () => {
    const ctx = pod('ring-face-down');
    const hidden = spawn(ctx, 'P1', giant);
    hidden.faceDown = true;
    tempt(ctx, hidden);
    expect(legendary(ctx, hidden)).toBe(true);
    const lines = formatSpectatorLog(ctx.state.eventLog).map((line) => line.text);
    expect(lines.filter((text) => text.includes('Ring'))).toEqual([
      'is tempted by the Ring (1 time); a face-down creature is the Ring-bearer',
    ]);
    expect(JSON.stringify(ctx.state.eventLog)).not.toContain(giant.name);
  });

  it('ring-new-bearer — a second temptation moves the designation and keeps one emblem', () => {
    const ctx = pod('ring-second');
    const giantPerm = spawn(ctx, 'P1', giant);
    const bearPerm = spawn(ctx, 'P1', bear());
    tempt(ctx, bearPerm);
    tempt(ctx, giantPerm);
    expect(p(ctx, 'P1').emblems).toHaveLength(1);
    expect(p(ctx, 'P1').ringTemptations).toBe(2);
    expect(legendary(ctx, giantPerm)).toBe(true);
    expect(legendary(ctx, bearPerm)).toBe(false);
  });

  it('ring-no-creature — the Ring still tempts a player with no creature (701.54d)', () => {
    const ctx = pod('ring-empty');
    tempt(ctx);
    expect(p(ctx, 'P1').ringTemptations).toBe(1);
    expect(p(ctx, 'P1').emblems.map((emblem) => emblem.name)).toEqual(['The Ring']);
    expect(ctx.state.battlefield.some((perm) => perm.ringBearer !== undefined)).toBe(false);
  });

  it('ring-control-change — another player gaining control ends the designation for good', () => {
    const ctx = pod('ring-control');
    const bearPerm = spawn(ctx, 'P1', bear());
    tempt(ctx, bearPerm);
    expect(legendary(ctx, bearPerm)).toBe(true);
    changeController(ctx, bearPerm, 'P2');
    expect(legendary(ctx, bearPerm)).toBe(false);
    changeController(ctx, bearPerm, 'P1');
    expect(legendary(ctx, bearPerm)).toBe(false);
  });

  it('ring-evasion — creatures with greater power cannot block the Ring-bearer; they can block others', () => {
    const ctx = pod('ring-evasion');
    const bearer = spawn(ctx, 'P1', bear());
    const other = spawn(ctx, 'P1', oracle({ ...bear(), name: 'Lab Other Bear' }));
    tempt(ctx, bearer);
    const bigBlocker = spawn(ctx, 'P2', giant);
    const smallBlocker = spawn(ctx, 'P2', oracle({ ...bear(), name: 'Lab Blocker Bear' }));
    const { blockable } = combat(ctx, [bearer, other]);
    expect(blockable.get(bigBlocker.id)).toEqual([other.id]);
    expect(blockable.get(smallBlocker.id)?.sort()).toEqual([bearer.id, other.id].sort());
  });

  it('ring-level-2-loot — at two temptations the attacking Ring-bearer draws, then discards', () => {
    const ctx = pod('ring-loot');
    const bearer = spawn(ctx, 'P1', bear());
    tempt(ctx, bearer);
    // One temptation: attacking draws nothing.
    combat(ctx, [bearer]);
    expect(p(ctx, 'P1').hand).toHaveLength(1);
    bearer.tapped = false;
    tempt(ctx, bearer);
    const graveyard = p(ctx, 'P1').graveyard.length;
    combat(ctx, [bearer]);
    // Birthday Escape drew 2; the loot drew one and discarded one.
    expect(p(ctx, 'P1').hand).toHaveLength(2);
    expect(p(ctx, 'P1').graveyard.length).toBe(graveyard + 1);
  });

  it('ring-level-3-blocker-sacrificed — a creature blocking the Ring-bearer is sacrificed at end of combat', () => {
    const ctx = pod('ring-block');
    const bearer = spawn(ctx, 'P1', bear());
    const other = spawn(ctx, 'P1', oracle({ ...bear(), name: 'Lab Other Bear' }));
    for (let i = 0; i < 3; i++) tempt(ctx, bearer);
    const blocksBearer = spawn(ctx, 'P2', wall('Lab Wall One'));
    const blocksOther = spawn(ctx, 'P2', wall('Lab Wall Two'));
    combat(
      ctx,
      [bearer, other],
      new Map([
        [blocksBearer.id, bearer.id],
        [blocksOther.id, other.id],
      ]),
    );
    expect(ctx.state.battlefield).not.toContain(blocksBearer);
    expect(p(ctx, 'P2').graveyard.map((card) => card.name)).toContain('Lab Wall One');
    // A creature blocking another attacker stays.
    expect(ctx.state.battlefield).toContain(blocksOther);
  });

  it('ring-level-4-drain — combat damage to a player makes each opponent lose 3 life', () => {
    const ctx = pod('ring-drain');
    const bearer = spawn(ctx, 'P1', bear());
    for (let i = 0; i < 3; i++) tempt(ctx, bearer);
    combat(ctx, [bearer]);
    // Three temptations: no drain.
    expect(p(ctx, 'P3').life).toBe(40);
    bearer.tapped = false;
    tempt(ctx, bearer);
    combat(ctx, [bearer]);
    expect(p(ctx, 'P2').life).toBe(40 - 2 - 2 - 3);
    expect(p(ctx, 'P3').life).toBe(37);
    expect(p(ctx, 'P4').life).toBe(37);
    expect(p(ctx, 'P1').life).toBe(40);
  });
});
