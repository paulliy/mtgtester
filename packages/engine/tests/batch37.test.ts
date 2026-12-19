/**
 * Batch 37 readings:
 * - "Whenever this creature attacks a player, if no opponent has more life than that player"
 *   (Guild Artisan, Agent of the Shadow Thieves, Sword Coast Sailor, Veteran Soldier, all
 *   Backgrounds granting it to your commander): attacking the player, not a planeswalker; the
 *   attacked player's life is at least every opponent's, checked as it triggers and as it
 *   resolves (CR 603.4). Your own life doesn't count.
 * - "~ can't be blocked this turn" from its own ability, "It gains …" after a sentence that acted
 *   only on the source, and "for each opponent, create … attacking that opponent".
 * - "Whenever you gain life for the first time each turn" (Vanguard Seraph) and "… for the first
 *   time during each of your turns" (Cat Collector).
 * - "Equipped/Enchanted creature gets +N/+N and has \"…\"" (Candlestick, Ceremonial Knife).
 * - "Create a … token … that's attacking" (Sigiled Sword of Valeron, Parhelion II): attacking but
 *   not tapped.
 * A scenario has no commander seat, so the Background reading is proved here; the other features'
 * normal paths are in the scenario files named in the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { interpretCard } from '../src/cards/interpret';
import { runCombatPhase } from '../src/combat/combat';
import { createGame } from '../src/state/game';
import { playerById, queueTriggersForEvent, removeFromCombat } from '../src/state/objects';
import { runPrioritySequence } from '../src/turn/priority';
import type { GameContext } from '../src/state/types';
import {
  copies,
  declareAttacks,
  declareBlocks,
  declareNoAttacks,
  gameConfig,
  island,
  oracle,
  pick,
  pump,
  spawn,
} from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch37-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

const probe = (oracleText: string, typeLine = 'Creature — Human', types = ['Creature']) =>
  interpretCard({
    ...pinned('Vanguard Seraph'),
    name: 'Probe',
    oracleId: 'probe',
    manaCost: '{2}',
    oracleText,
    typeLine,
    types,
    subtypes: [],
  } as OracleCard);

const general = oracle({
  name: 'Lab General',
  typeLine: 'Legendary Creature — Human',
  power: '3',
  toughness: '3',
});

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 4 }, () => ({ cards: copies(20, island) })),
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

/** P1's combat: its commander attacks `defender`; every other decision passes. */
function attackWithGeneral(ctx: GameContext, generalId: string, defender: string): void {
  let declared = false;
  pump(
    runCombatPhase(ctx),
    (decision) => {
      if (decision.decisionType === 'declareAttackers') {
        if (declared) return declareNoAttacks(decision);
        declared = true;
        return declareAttacks(decision, (id) => (id === generalId ? defender : null));
      }
      if (decision.decisionType === 'declareBlockers') return declareBlocks(decision, () => null);
      return pick(decision, /Pass|does not|Decline|No/);
    },
    { strict: true },
  );
}

const treasures = (ctx: GameContext) =>
  ctx.state.battlefield.filter((perm) => perm.name === 'Treasure' && perm.controllerId === 'P1');

describe('batch 37', () => {
  it('batch37-parse', () => {
    for (const { card: input } of fixture.cards) {
      const def = interpretCard(input);
      expect(def.unmodeledReasons, input.name).toEqual([]);
    }
  });

  it('guild-artisan-most-life-makes-treasures — attacking the opponent tied for most life makes two Treasures', () => {
    const ctx = pod('artisan-most');
    spawn(ctx, 'P1', pinned('Guild Artisan'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    // Your own higher life doesn't matter: only opponents are compared.
    playerById(ctx, 'P1').life = 50;
    attackWithGeneral(ctx, commander.id, 'P2');
    expect(playerById(ctx, 'P2').life).toBe(37);
    expect(treasures(ctx)).toHaveLength(2);
  });

  it('guild-artisan-not-most-life-no-treasures — another opponent with more life means no Treasures', () => {
    const ctx = pod('artisan-less');
    spawn(ctx, 'P1', pinned('Guild Artisan'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    playerById(ctx, 'P3').life = 41;
    attackWithGeneral(ctx, commander.id, 'P2');
    expect(playerById(ctx, 'P2').life).toBe(37);
    expect(treasures(ctx)).toHaveLength(0);
  });

  it('guild-artisan-attacker-left-combat-still-makes-treasures — the attacked player is kept when the commander leaves combat before the trigger resolves', () => {
    const ctx = pod('artisan-left');
    spawn(ctx, 'P1', pinned('Guild Artisan'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    commander.attacking = 'P2';
    commander.attackingPlaneswalker = null;
    queueTriggersForEvent(ctx, 'attacks', [{ permanent: commander, playerId: 'P1' }]);
    expect(ctx.state.pendingTriggers).toHaveLength(1);
    removeFromCombat(ctx, commander);
    expect(commander.attacking).toBeNull();
    pump(runPrioritySequence(ctx), (decision) => pick(decision, /Pass|Decline|No/), {
      strict: true,
    });
    expect(treasures(ctx)).toHaveLength(2);
  });

  it('guild-artisan-recheck-uses-current-life — the attacked player falling behind before resolution means no Treasures', () => {
    const ctx = pod('artisan-recheck');
    spawn(ctx, 'P1', pinned('Guild Artisan'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    commander.attacking = 'P2';
    commander.attackingPlaneswalker = null;
    queueTriggersForEvent(ctx, 'attacks', [{ permanent: commander, playerId: 'P1' }]);
    expect(ctx.state.pendingTriggers).toHaveLength(1);
    removeFromCombat(ctx, commander);
    playerById(ctx, 'P2').life = 39;
    pump(runPrioritySequence(ctx), (decision) => pick(decision, /Pass|Decline|No/), {
      strict: true,
    });
    expect(treasures(ctx)).toHaveLength(0);
  });

  it('veteran-soldier-tokens-can-be-blocked — each opponent a Soldier attacks may block it, even one nobody declared an attack on', () => {
    const ctx = pod('soldier-blocks');
    spawn(ctx, 'P1', pinned('Veteran Soldier'));
    const commander = spawn(ctx, 'P1', general, { isCommander: true });
    const wall = spawn(
      ctx,
      'P3',
      oracle({ name: 'Lab Wall', typeLine: 'Creature — Wall', power: '0', toughness: '4' }),
    );
    let declared = false;
    const blockersAsked: string[] = [];
    pump(
      runCombatPhase(ctx),
      (decision) => {
        if (decision.decisionType === 'declareAttackers') {
          if (declared) return declareNoAttacks(decision);
          declared = true;
          return declareAttacks(decision, (id) => (id === commander.id ? 'P2' : null));
        }
        if (decision.decisionType === 'declareBlockers') {
          blockersAsked.push(decision.player);
          const soldierAtP3 = ctx.state.battlefield.find(
            (perm) => perm.name === 'Soldier' && perm.attacking === 'P3',
          );
          return declareBlocks(decision, (id) =>
            id === wall.id && soldierAtP3 !== undefined ? soldierAtP3.id : null,
          );
        }
        return pick(decision, /Pass|does not|Decline|No/);
      },
      { strict: true },
    );
    expect(ctx.state.battlefield.filter((perm) => perm.name === 'Soldier')).toHaveLength(3);
    // Only P3 has a creature to block with, and it is asked although only P2 was attacked.
    expect(blockersAsked).toEqual(['P3']);
    // P3's Wall blocked the Soldier attacking P3, so only P2 and P4 took a point.
    expect(playerById(ctx, 'P2').life).toBe(36);
    expect(playerById(ctx, 'P3').life).toBe(40);
    expect(playerById(ctx, 'P4').life).toBe(39);
  });

  it('guild-artisan-non-commander-no-treasures — a creature that isn’t your commander doesn’t have it', () => {
    const ctx = pod('artisan-plain');
    spawn(ctx, 'P1', pinned('Guild Artisan'));
    const plain = spawn(ctx, 'P1', general);
    attackWithGeneral(ctx, plain.id, 'P2');
    expect(treasures(ctx)).toHaveLength(0);
  });

  it('batch37-refusals', () => {
    // "For the first time during each of your turns" is only about your own gains.
    expect(
      probe(
        'Whenever an opponent gains life for the first time during each of your turns, draw a card.',
      ).modeled,
    ).toBe(false);
    // The "no opponent has more life" check needs the attacked player of an "attacks a player" head.
    expect(
      probe(
        'Whenever this creature attacks, if no opponent has more life than that player, draw a card.',
      ).modeled,
    ).toBe(false);
    // "It" after a sentence about another object is not the source.
    expect(
      probe(
        'Whenever this creature attacks, put a +1/+1 counter on target creature you control. It gains deathtouch and indestructible until end of turn. Draw a card.',
      ).triggers[0]?.effects.some(
        (effect) => effect.op === 'grantKeywordEachUntilEot' && effect.selector.kind === 'self',
      ) ?? false,
    ).toBe(false);
  });

  it('batch37-ir', () => {
    const artisan = interpretCard(pinned('Guild Artisan')).staticEffects[0]!;
    expect(artisan.op).toMatchObject({
      layer: 6,
      addTrigger: {
        trigger: {
          when: 'attacks',
          subject: { kind: 'self' },
          attacksPlayer: true,
          condition: { kind: 'attackedPlayerHasMostLifeAmongOpponents' },
        },
      },
    });
    expect(interpretCard(pinned('Vanguard Seraph')).triggers[0]!.trigger).toEqual({
      when: 'gainsLife',
      player: 'you',
      firstTimeEachTurn: true,
    });
    const sword = interpretCard(pinned('Sigiled Sword of Valeron')).triggers[0]!;
    expect(sword.effects[0]).toMatchObject({ op: 'createTokenAttacking', untapped: true });
    const sailor = interpretCard(pinned('Sword Coast Sailor')).staticEffects[0]!.op;
    expect(sailor).toMatchObject({
      addTrigger: { effects: [{ op: 'cantBeBlockedUntilEot', target: 'source' }] },
    });
  });
});
