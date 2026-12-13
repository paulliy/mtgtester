/**
 * Batch 19 readings:
 * - "You control enchanted creature" / "enchanted permanent" (Control Magic, Mind Control,
 *   Treachery, Corrupted Conscience, Hypnotic Siren, Confiscate): a layer 2 control effect from a
 *   static ability (CR 613.1b) that follows the Aura's attachment and its controller, with the
 *   Aura's timestamp (CR 613.7a).
 * - "Other creatures you control with flying get +1/+1" (Empyrean Eagle): a keyword qualifier on
 *   an anthem subject, read from computed abilities (CR 613.1f before 613.4).
 * - "Target creature that was dealt damage this turn" (You Are Already Dead): a target filter.
 * - "You can't cast creature spells" (Steel Golem): binds only its controller.
 * - "You have hexproof" (Aegis of the Gods): opponents can't target that player (CR 702.11c).
 * The normal cast paths for one card of each are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { priorityCheckpoint } from '../src/sba/sba';
import { phaseInAtUntap, phaseOutPermanents } from '../src/state/phasing';
import { computePriorityOptions } from '../src/actions/legal';
import { computeCharacteristics } from '../src/effects/continuous';
import { addMana } from '../src/mana/pool';
import { createGame } from '../src/state/game';
import { castingSpellsBlockedFor } from '../src/state/queries';
import { targetIsLegal } from '../src/targets/legality';
import {
  applyAttachedControl,
  changeController,
  moveObject,
  playerById,
  refreshControlEffects,
} from '../src/state/objects';
import type { EnginePermanent, GameContext } from '../src/state/types';
import { bear, conjure, copies, gameConfig, island, oracle, pumpStrict, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch19-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string, players = 2): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: players }, () => ({ cards: copies(20, island) })),
      { seed },
    ),
  );
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  return ctx;
}

const ogre = oracle({
  name: 'Stolen Ogre',
  typeLine: 'Creature — Ogre',
  power: '3',
  toughness: '3',
});
const wolf = oracle({
  name: 'Stolen Wolf',
  typeLine: 'Creature — Wolf',
  power: '2',
  toughness: '2',
});

/** Run the state-based action check a player would see before priority. */
function settle(ctx: GameContext): void {
  pumpStrict(priorityCheckpoint(ctx));
}

/** Control Magic for `seat`, attached to `host`. */
function enchant(ctx: GameContext, seat: string, host: EnginePermanent): EnginePermanent {
  const aura = spawn(ctx, seat, pinned('Control Magic'));
  aura.attachedTo = host.id;
  return aura;
}

describe('batch 19: you control enchanted creature', () => {
  it('batch19-parse', () => {
    for (const name of [
      'Control Magic',
      'Mind Control',
      'Treachery',
      'Confiscate',
      'Corrupted Conscience',
      'Hypnotic Siren',
    ]) {
      const def = interpretCard(pinned(name));
      expect(def.modeled, name).toBe(true);
      expect(def.ruleStatics, name).toContainEqual({ kind: 'controlsAttached' });
    }
  });

  it('batch19-control-follows-aura-controller', () => {
    const ctx = pod('b19-aura-controller');
    const host = spawn(ctx, 'P2', ogre);
    const aura = enchant(ctx, 'P1', host);
    settle(ctx);
    expect(host.controllerId).toBe('P1');
    expect(host.ownerId).toBe('P2');
    // P2 takes the Aura back: its static now gives P2 the creature.
    changeController(ctx, aura, 'P2');
    settle(ctx);
    expect(host.controllerId).toBe('P2');
  });

  it('batch19-later-steal-wins-then-reverts', () => {
    const ctx = pod('b19-later-steal', 3);
    const host = spawn(ctx, 'P2', ogre);
    enchant(ctx, 'P1', host);
    settle(ctx);
    expect(host.controllerId).toBe('P1');
    // A later "until end of turn" steal has a later timestamp, so it wins (CR 613.7)...
    changeController(ctx, host, 'P3', { kind: 'untilEndOfTurn' });
    settle(ctx);
    expect(host.controllerId).toBe('P3');
    // ...and when it ends, the Aura's effect applies again.
    refreshControlEffects(ctx, host, { expireEndOfTurn: true });
    settle(ctx);
    expect(host.controllerId).toBe('P1');
  });

  it('batch19-earlier-steal-loses-then-returns', () => {
    const ctx = pod('b19-earlier-steal', 3);
    const host = spawn(ctx, 'P2', ogre);
    changeController(ctx, host, 'P3');
    expect(host.controllerId).toBe('P3');
    const aura = enchant(ctx, 'P1', host);
    expect(aura.timestamp).toBeGreaterThan(host.controlChanges![0]!.timestamp);
    settle(ctx);
    expect(host.controllerId).toBe('P1');
    // The Aura leaves: P3's earlier permanent steal decides again.
    ctx.state.battlefield = ctx.state.battlefield.filter((perm) => perm.id !== aura.id);
    settle(ctx);
    expect(host.controllerId).toBe('P3');
  });

  it('batch19-moves-with-attachment', () => {
    const ctx = pod('b19-moves');
    const first = spawn(ctx, 'P2', ogre);
    const second = spawn(ctx, 'P2', wolf);
    const aura = enchant(ctx, 'P1', first);
    settle(ctx);
    expect(first.controllerId).toBe('P1');
    aura.attachedTo = second.id;
    settle(ctx);
    expect(first.controllerId).toBe('P2');
    expect(second.controllerId).toBe('P1');
  });

  it('batch19-confiscate-control-magic-chain', () => {
    // Confiscate takes Control Magic; the creature Control Magic grants follows it at once.
    const ctx = pod('b19-chain', 3);
    const host = spawn(ctx, 'P3', ogre);
    const magic = enchant(ctx, 'P2', host);
    settle(ctx);
    expect(host.controllerId).toBe('P2');
    const confiscate = spawn(ctx, 'P1', pinned('Confiscate'));
    confiscate.attachedTo = magic.id;
    settle(ctx);
    expect(magic.controllerId).toBe('P1');
    expect(host.controllerId).toBe('P1');
    // Confiscate leaves: both go back in one check.
    ctx.state.battlefield = ctx.state.battlefield.filter((perm) => perm.id !== confiscate.id);
    settle(ctx);
    expect(magic.controllerId).toBe('P2');
    expect(host.controllerId).toBe('P2');
  });

  it('batch19-stolen-permanent-sees-the-aura-enter', () => {
    // Confiscate enters attached to P2's Ajani's Chosen: Chosen is P1's as Confiscate enters
    // (its static applies at once), so Chosen triggers for P1's enchantment entering.
    const ctx = pod('b19-chosen');
    const chosen = spawn(ctx, 'P2', pinned("Ajani's Chosen"));
    settle(ctx);
    const aura = conjure(ctx, 'P1', pinned('Confiscate'), 'hand');
    pumpStrict(
      moveObject(ctx, aura, {
        zone: 'battlefield',
        controllerId: 'P1',
        attachedTo: chosen.id,
      }),
    );
    expect(chosen.controllerId).toBe('P1');
    const triggers = ctx.state.pendingTriggers.filter((t) => t.sourceCardId === chosen.cardId);
    expect(triggers.map((t) => t.controllerId)).toEqual(['P1']);
  });

  it('batch19-phasing-keeps-aura-control', () => {
    // The stolen creature phases out with Control Magic attached (CR 702.26d) and phases in
    // still P1's, so P1's untap step untaps it.
    const ctx = pod('b19-phasing');
    const host = spawn(ctx, 'P2', ogre);
    enchant(ctx, 'P1', host);
    settle(ctx);
    host.tapped = true;
    phaseOutPermanents(ctx, [host.id], 'P1');
    settle(ctx);
    expect(host.controllerId).toBe('P1');
    phaseInAtUntap(ctx, 'P1');
    expect(host.controllerId).toBe('P1');
    settle(ctx);
    expect(host.controllerId).toBe('P1');
  });

  it('batch19-ability-loss-keeps-layer-2-control', () => {
    // Song of the Dryads on Control Magic removes its abilities in layer 6, after its layer 2
    // control effect applied (CR 613.1b): control stays until the land is unattached by the
    // state-based action (CR 704.5m), and only then returns.
    const ctx = pod('b19-song');
    const host = spawn(ctx, 'P2', ogre);
    const magic = enchant(ctx, 'P1', host);
    settle(ctx);
    const song = spawn(ctx, 'P2', pinned('Song of the Dryads'));
    song.attachedTo = magic.id;
    expect(computeCharacteristics(ctx, magic).loseAbilities).toBe(true);
    applyAttachedControl(ctx);
    expect(host.controllerId).toBe('P1');
    settle(ctx);
    expect(magic.attachedTo).toBeNull();
    expect(host.controllerId).toBe('P2');
  });

  it('batch19-aura-phases-in-alone', () => {
    // Only Control Magic phases out: the host returns to P2, then is P1's again as soon as the
    // Aura phases in, before P1's untap step reads controllers (CR 502.1, 502.3).
    const ctx = pod('b19-aura-phasing');
    const host = spawn(ctx, 'P2', ogre);
    const magic = enchant(ctx, 'P1', host);
    settle(ctx);
    phaseOutPermanents(ctx, [magic.id], 'P1');
    settle(ctx);
    expect(host.controllerId).toBe('P2');
    phaseInAtUntap(ctx, 'P1');
    expect(host.controllerId).toBe('P1');
  });

  it('batch19-own-creature-unchanged', () => {
    const ctx = pod('b19-own');
    const host = spawn(ctx, 'P1', bear());
    enchant(ctx, 'P1', host);
    settle(ctx);
    expect(host.controllerId).toBe('P1');
    expect(host.summoningSick).toBe(false);
  });
});

const flier = oracle({
  name: 'Test Flier',
  typeLine: 'Creature — Bird',
  power: '1',
  toughness: '1',
  oracleText: 'Flying',
});

describe('batch 19: anthems, damage targets, cast bans and player hexproof', () => {
  it('batch19-flying-anthem', () => {
    const ctx = pod('b19-anthem');
    const eagle = spawn(ctx, 'P1', pinned('Empyrean Eagle'));
    const mine = spawn(ctx, 'P1', flier);
    const ground = spawn(ctx, 'P1', bear());
    const theirs = spawn(ctx, 'P2', flier);
    expect(computeCharacteristics(ctx, mine).power).toBe(2);
    expect(computeCharacteristics(ctx, ground).power).toBe(2);
    expect(computeCharacteristics(ctx, theirs).power).toBe(1);
    // "Other": the Eagle does not pump itself.
    expect(computeCharacteristics(ctx, eagle).power).toBe(2);
  });

  it('batch19-dealt-damage-target', () => {
    const ctx = pod('b19-damaged');
    const card = interpretCard(pinned('You Are Already Dead'));
    const spec = card.spellAbility!.targets![0]!;
    const hurt = spawn(ctx, 'P2', bear());
    const fresh = spawn(ctx, 'P2', bear());
    hurt.dealtDamageTurn = ctx.state.turnNumber;
    const context = { controllerId: 'P1', sourceKind: 'spell' as const };
    expect(targetIsLegal(ctx, spec, hurt.id, context)).toBe(true);
    expect(targetIsLegal(ctx, spec, fresh.id, context)).toBe(false);
    // Damage from an earlier turn does not count.
    hurt.dealtDamageTurn = ctx.state.turnNumber - 1;
    expect(targetIsLegal(ctx, spec, hurt.id, context)).toBe(false);
  });

  it('batch19-steel-golem-binds-controller', () => {
    const ctx = pod('b19-golem');
    spawn(ctx, 'P1', pinned('Steel Golem'));
    const creature = { types: ['Creature' as const] };
    const sorcery = { types: ['Sorcery' as const] };
    expect(castingSpellsBlockedFor(ctx, 'P1', creature)).toBe(true);
    expect(castingSpellsBlockedFor(ctx, 'P1', sorcery)).toBe(false);
    expect(castingSpellsBlockedFor(ctx, 'P2', creature)).toBe(false);
  });

  it('batch19-player-hexproof', () => {
    const ctx = pod('b19-aegis');
    spawn(ctx, 'P1', pinned('Aegis of the Gods'));
    const spec = { kind: 'player' as const };
    expect(targetIsLegal(ctx, spec, 'P1', { controllerId: 'P2', sourceKind: 'spell' })).toBe(false);
    expect(targetIsLegal(ctx, spec, 'P1', { controllerId: 'P1', sourceKind: 'spell' })).toBe(true);
    expect(targetIsLegal(ctx, spec, 'P2', { controllerId: 'P1', sourceKind: 'spell' })).toBe(true);
    // A choice is not a target.
    expect(
      targetIsLegal(ctx, spec, 'P1', { controllerId: 'P2', sourceKind: 'spell', targeting: false }),
    ).toBe(true);
  });

  it('batch19-steel-golem-blocks-face-down-casts', () => {
    // A face-down spell is a creature spell (CR 708.4), so Steel Golem stops a morph cast too.
    const ctx = pod('b19-golem-morph');
    ctx.state.priorityPlayerIndex = ctx.state.turnOrder.indexOf('P1');
    const morph = conjure(
      ctx,
      'P1',
      oracle({ name: 'Lab Morph', manaCost: '{4}{G}', oracleText: 'Morph {G}' }),
      'hand',
    );
    addMana(playerById(ctx, 'P1'), [{ symbol: 'C' }, { symbol: 'C' }, { symbol: 'C' }]);
    const faceDown = () =>
      computePriorityOptions(ctx, playerById(ctx, 'P1')).find(
        (option) =>
          (option.payload as { objectId?: string }).objectId === morph.id &&
          (option.payload as { alternativeCast?: string }).alternativeCast === 'faceDown',
      );
    expect(faceDown()).toBeDefined();
    spawn(ctx, 'P1', pinned('Steel Golem'));
    expect(faceDown()).toBeUndefined();
  });
});
