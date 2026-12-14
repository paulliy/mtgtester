/**
 * Batch 22 readings:
 * - "Creatures your opponents control can't block this turn" (Hazardous Blast) is a rule for the
 *   turn, not a locked set: a creature that arrives later can't block either (CR 611.2c).
 * - "Of the chosen type" in a trigger's subject or spell filter (Kindred Discovery, Vanquisher's
 *   Banner, Species Specialist) reads the watcher's own as-enters choice.
 * - "The second spell you cast each turn costs {2} less" (Uthros Psionicist): only while the
 *   caster has cast exactly one spell this turn (CR 601.2f).
 * - "Exile target creature. At the beginning of the next end step, return that card … with a
 *   +1/+1 counter on it" (Otherworldly Journey) on a spell.
 * The normal cast paths for one card of each feature are in the scenario files named in the card
 * verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { costReductionFor } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { canBlock } from '../src/combat/combat';
import { executeAbility } from '../src/effects/resolve';
import { createGame } from '../src/state/game';
import type { GameContext } from '../src/state/types';
import { parseCardScenarioFile } from '../src/testing/card-scenario';
import { runScenario, scenarioFailures } from './scenario/runner';
import { conjure, copies, gameConfig, island, oracle, pump, spawn } from './fixtures';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch22-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      Array.from({ length: 2 }, () => ({ cards: copies(20, island) })),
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

const brute = oracle({
  name: 'Lab Brute',
  typeLine: 'Creature — Ogre',
  manaCost: '{2}{R}',
  power: '3',
  toughness: '3',
});
const study = oracle({
  name: 'Lab Study',
  typeLine: 'Sorcery',
  manaCost: '{3}{U}',
  oracleText: 'Draw a card.',
});

describe('batch 22', () => {
  it('batch22-parse', () => {
    for (const { card } of fixture.cards) {
      const def = interpretCard(card);
      expect(def.unmodeledReasons, card.name).toEqual([]);
    }
  });

  it('batch22-cant-block-covers-later-creatures', () => {
    const ctx = pod('b22-blast');
    const blast = spawn(ctx, 'P1', pinned('Hazardous Blast'));
    const attacker = spawn(ctx, 'P1', brute);
    const early = spawn(ctx, 'P2', brute);
    const def = interpretCard(pinned('Hazardous Blast'));
    pump(executeAbility(ctx, blast, def.spellAbility!, []), undefined, { strict: true });
    // A creature that arrives after the spell resolved is covered too (CR 611.2c).
    const late = spawn(ctx, 'P2', brute);
    const yours = spawn(ctx, 'P1', brute);
    expect(canBlock(ctx, early, attacker)).toBe(false);
    expect(canBlock(ctx, late, attacker)).toBe(false);
    expect(canBlock(ctx, yours, early)).toBe(true);
  });

  it('batch22-second-spell-reduction', () => {
    const ctx = pod('b22-psionicist');
    spawn(ctx, 'P1', pinned('Uthros Psionicist'));
    const card = conjure(ctx, 'P1', study, 'hand');
    const p1 = ctx.state.players.find((player) => player.id === 'P1')!;
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId).generic).toBe(0);
    p1.spellsCastThisTurn = 1;
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId).generic).toBe(2);
    p1.spellsCastThisTurn = 2;
    expect(costReductionFor(ctx, 'P1', card.oracleId, card.cardId).generic).toBe(0);
    // Its controller's spells only.
    const theirs = conjure(ctx, 'P2', study, 'hand');
    ctx.state.players.find((player) => player.id === 'P2')!.spellsCastThisTurn = 1;
    expect(costReductionFor(ctx, 'P2', theirs.oracleId, theirs.cardId).generic).toBe(0);
  });

  it('batch22-chosen-type-cast-trigger', () => {
    const file = parseCardScenarioFile(
      {
        schemaVersion: 1,
        card: "Vanquisher's Banner",
        supportCards: [
          {
            name: 'Scenario Elf',
            typeLine: 'Creature — Elf',
            manaCost: '{G}',
            power: '1',
            toughness: '1',
          },
          {
            name: 'Scenario Mite',
            typeLine: 'Creature — Insect',
            manaCost: '{G}',
            power: '1',
            toughness: '1',
          },
        ],
        scenarios: [
          {
            id: 'banner-chosen-type-cast-draws',
            title: "Vanquisher's Banner: casting a creature spell of the chosen type draws",
            clauses: [3],
            instructions: ["Cast Vanquisher's Banner choosing Elf, then cast Scenario Elf."],
            expectedOutcome: 'P1 draws a card.',
            seats: {
              P1: {
                hand: ["Vanquisher's Banner", 'Scenario Elf'],
                battlefield: ['Plains', 'Plains', 'Plains', 'Plains', 'Plains', 'Forest'],
              },
              P2: { battlefield: ['Scenario Mite'] },
            },
            script: [
              { player: 'P1', choose: "/^Cast Vanquisher's Banner/" },
              { player: 'P1', choose: 'Elf' },
              { player: 'P1', choose: '/^Cast Scenario Elf/' },
            ],
            expect: [{ event: { type: 'draw', count: 1 } }],
          },
        ],
      },
      "Vanquisher's Banner",
    );
    const entry = file.scenarios[0]!;
    expect(scenarioFailures(runScenario(file, entry), entry)).toEqual([]);
  });
});
