/**
 * Backgrounds whose granted ability is not a plain trigger: "Commander creatures you own have
 * \"{2}, Sacrifice an artifact: Put a +1/+1 counter on this creature and draw a card.\"" (Clan
 * Crafter), an activated ability the commander itself activates (CR 113.3b, 602.1), and "…have
 * \"Whenever this creature attacks, it gains double strike until end of turn.\"" (Flaming Fist),
 * where "it" is the commander that has the ability. Ownership, not control (CR 108.3), picks the
 * commanders that have it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import type { PendingDecision } from '../src/decisions';
import { computeCharacteristics } from '../src/effects/continuous';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { resolveTopOfStack } from '../src/stack/stack';
import { runCombatAndExtraCombats } from '../src/turn/turn';
import {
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
  readFileSync(new URL('./fixtures/background-grants-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const general = oracle({
  name: 'Lab General',
  typeLine: 'Legendary Creature — Human',
  power: '3',
  toughness: '3',
});
const soldier = oracle({
  name: 'Lab Soldier',
  typeLine: 'Creature — Human',
  power: '2',
  toughness: '2',
});
const trinket = oracle({ name: 'Lab Trinket', typeLine: 'Artifact', oracleText: '' });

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

/** First option, or a pass: the sacrifice choice has only the one artifact to offer. */
const firstOrPass = (decision: PendingDecision) => {
  const pass = decision.options.findIndex((option) => option.type === 'pass');
  return { index: Math.max(pass, 0), targets: new Map() };
};

const crafterOption = (ctx: GameContext, perm: EnginePermanent) =>
  computePriorityOptions(ctx, p(ctx, 'P1')).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return (
      payload.kind === 'activateAbility' &&
      (payload as { objectId?: string }).objectId === perm.id &&
      /put a \+1\/\+1 counter/i.test(candidate.description)
    );
  });

describe('Background grants beyond triggers', () => {
  it('background-grants-pinned-interpret — each pinned Background grants its ability to commander creatures you own', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
      expect(def.staticEffects.map((effect) => effect.affects)).toEqual([
        {
          kind: 'allOf',
          of: [
            { kind: 'isCommander' },
            { kind: 'type', value: 'Creature' },
            { kind: 'owner', who: 'you' },
          ],
        },
      ]);
    }
  });

  it('clan-crafter-commander-activates — the commander pays {2} and an artifact, gets a counter, and you draw', () => {
    const ctx = pod('crafter');
    spawn(ctx, 'P1', pinned('Clan Crafter'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    spawn(ctx, 'P1', trinket);
    const before = p(ctx, 'P1').hand.length;
    addMana(p(ctx, 'P1'), [{ symbol: 'C' }, { symbol: 'C' }] as never);
    const option = crafterOption(ctx, commander);
    expect(option, 'the commander has the granted ability').toBeDefined();
    pump(
      applyPriorityAction(ctx, p(ctx, 'P1'), option!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
      firstOrPass,
      { strict: true },
    );
    expect(ctx.state.battlefield.some((perm) => perm.name === 'Lab Trinket')).toBe(false);
    pump(resolveTopOfStack(ctx), firstOrPass, { strict: true });
    expect(commander.counters['+1/+1']).toBe(1);
    expect(p(ctx, 'P1').hand.length).toBe(before + 1);
  });

  it('clan-crafter-not-for-others — a non-commander creature, or an opponent’s commander, has no such ability', () => {
    const ctx = pod('crafter-negative');
    spawn(ctx, 'P1', pinned('Clan Crafter'));
    const plain = spawn(ctx, 'P1', soldier);
    const theirs = spawn(ctx, 'P2', general, { isCommander: true });
    const mine = spawn(ctx, 'P1', general, { isCommander: true });
    spawn(ctx, 'P1', trinket);
    addMana(p(ctx, 'P1'), [{ symbol: 'C' }, { symbol: 'C' }] as never);
    expect(crafterOption(ctx, plain)).toBeUndefined();
    expect(
      computeCharacteristics(ctx, theirs).activatedAbilities?.length ?? 0,
      "P2's commander isn't a commander P1 owns",
    ).toBe(0);
    expect(computeCharacteristics(ctx, mine).activatedAbilities?.length).toBe(1);
  });

  it('flaming-fist-attack-double-strike — the attacking commander gains double strike; a plain attacker does not', () => {
    const ctx = pod('fist');
    spawn(ctx, 'P1', pinned('Flaming Fist'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    const plain = spawn(ctx, 'P1', soldier);
    Object.assign(ctx.state, { phase: 'combat', step: 'beginCombat', combat: null });
    pump(
      runCombatAndExtraCombats(ctx),
      (decision) => {
        if (decision.presentationAttackDeclaration !== undefined)
          return declareAttacks(decision, (id) =>
            id === commander.id || id === plain.id ? 'P2' : null,
          );
        if (decision.presentationBlockDeclaration !== undefined)
          return declareBlocks(decision, () => null);
        return firstOrPass(decision);
      },
      { strict: true },
    );
    // 3 first-strike + 3 regular from the commander, 2 from the plain attacker.
    expect(p(ctx, 'P2').life).toBe(40 - 3 * 2 - 2);
  });
});
