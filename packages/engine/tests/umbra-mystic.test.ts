/**
 * Umbra Mystic: "Auras attached to permanents you control have umbra armor." Every Aura on a
 * permanent its controller controls gains umbra armor (CR 702.89a), whoever controls the Aura;
 * Auras on other players' permanents don't, and the Mystic leaving ends it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard, PlayerId } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { ofSubtype } from '../src/cards/selector';
import { computeCharacteristics } from '../src/effects/continuous';
import { executeAbility, permanentSource } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { copies, gameConfig, keywordCreature, oracle, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/umbra-mystic-oracle.json', import.meta.url), 'utf8'),
) as { cards: { sha256: string; card: OracleCard }[] };
const mystic = fixture.cards.find((entry) => entry.card.name === 'Umbra Mystic')!.card;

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

const plainAura = () =>
  oracle({
    name: 'Mystic Test Aura',
    typeLine: 'Enchantment — Aura',
    manaCost: '{W}',
    oracleText: 'Enchant creature\nEnchanted creature gets +1/+1.',
  });

function enchantedBear(
  ctx: GameContext,
  hostController: PlayerId,
  auraController: PlayerId,
): { host: EnginePermanent; aura: EnginePermanent } {
  const host = spawn(ctx, hostController, keywordCreature('Mystic Test Bear', ''));
  const aura = spawn(ctx, auraController, plainAura());
  aura.attachedTo = host.id;
  return { host, aura };
}

function destroyAsP3(ctx: GameContext, target: EnginePermanent): void {
  const holder = spawn(ctx, 'P3', keywordCreature('Mystic Test Destroyer', '', '{1}', '1/1'));
  pumpStrict(
    executeAbility(
      ctx,
      permanentSource(holder),
      {
        kind: 'triggered',
        targets: [{ kind: 'creature' }],
        effects: [{ op: 'destroy', target: 0 }],
        description: 'Test ability',
      },
      [target.id],
    ),
  );
}

const onBattlefield = (ctx: GameContext, perm: EnginePermanent) =>
  ctx.state.battlefield.some((candidate) => candidate.id === perm.id);
const inGraveyard = (ctx: GameContext, perm: EnginePermanent) =>
  playerById(ctx, perm.ownerId).graveyard.some((card) => card.cardId === perm.cardId);

describe('Umbra Mystic', () => {
  it('umbra-mystic-pinned-interpret — the static is modeled', () => {
    for (const entry of fixture.cards) {
      expect(createHash('sha256').update(JSON.stringify(entry.card)).digest('hex')).toBe(
        entry.sha256,
      );
      const def = interpretCard(entry.card);
      expect(def.modeled, `${entry.card.name}: ${def.unmodeledReasons.join('; ')}`).toBe(true);
    }
  });

  it('umbra-mystic-saves-your-creature — an ordinary Aura on your creature is destroyed instead', () => {
    const ctx = pod('umbra-mystic-own');
    spawn(ctx, 'P1', mystic);
    const { host, aura } = enchantedBear(ctx, 'P1', 'P1');
    host.damageMarked = 1;
    destroyAsP3(ctx, host);
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(host.damageMarked).toBe(0);
    expect(inGraveyard(ctx, aura)).toBe(true);
  });

  it("umbra-mystic-opponents-aura — an opponent's Aura on your creature also has umbra armor", () => {
    const ctx = pod('umbra-mystic-opp-aura');
    spawn(ctx, 'P1', mystic);
    const { host, aura } = enchantedBear(ctx, 'P1', 'P2');
    destroyAsP3(ctx, host);
    expect(onBattlefield(ctx, host)).toBe(true);
    expect(inGraveyard(ctx, aura)).toBe(true);
  });

  it("umbra-mystic-not-opponents-creature — your Aura on an opponent's creature gains nothing", () => {
    const ctx = pod('umbra-mystic-opp-host');
    spawn(ctx, 'P1', mystic);
    const { host } = enchantedBear(ctx, 'P2', 'P1');
    destroyAsP3(ctx, host);
    expect(onBattlefield(ctx, host)).toBe(false);
  });

  it('umbra-mystic-grants-the-keyword — the Aura shows umbra armor, and only while attached to your permanent', () => {
    const ctx = pod('umbra-mystic-keyword');
    spawn(ctx, 'P1', mystic);
    const own = enchantedBear(ctx, 'P1', 'P1');
    const theirs = enchantedBear(ctx, 'P2', 'P1');
    expect(computeCharacteristics(ctx, own.aura).keywords).toContain('umbra armor');
    expect(computeCharacteristics(ctx, theirs.aura).keywords).not.toContain('umbra armor');
  });

  it("umbra-mystic-ability-removal — a later effect removing the Aura's abilities removes the granted umbra armor", () => {
    const ctx = pod('umbra-mystic-removal');
    spawn(ctx, 'P1', mystic);
    const { host, aura } = enchantedBear(ctx, 'P1', 'P1');
    const suppressor = spawn(
      ctx,
      'P2',
      oracle({ name: 'Mystic Test Suppressor', typeLine: 'Artifact', manaCost: '{1}' }),
    );
    const def = ctx.defs.get(suppressor.oracleId)!;
    ctx.defs.set(suppressor.oracleId, {
      ...def,
      staticEffects: [{ affects: ofSubtype('Aura'), op: { layer: 6, loseAllAbilities: true } }],
    });
    expect(computeCharacteristics(ctx, aura).keywords).not.toContain('umbra armor');
    destroyAsP3(ctx, host);
    expect(onBattlefield(ctx, host)).toBe(false);
  });

  it('umbra-mystic-gone — without the Mystic the creature is destroyed', () => {
    const ctx = pod('umbra-mystic-absent');
    const { host } = enchantedBear(ctx, 'P1', 'P1');
    destroyAsP3(ctx, host);
    expect(onBattlefield(ctx, host)).toBe(false);
  });
});
