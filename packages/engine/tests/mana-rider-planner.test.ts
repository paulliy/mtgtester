/**
 * A land another permanent adds mana to (Overgrowth on a Forest), beside a source whose amount is
 * counted (Circle of Dreams Druid). The counted source needs the mana planner that replays
 * activations, and that planner refused every land with a bonus, so a spell the board could not
 * pay for without that land halted the game while the menu was built (random-deck game 118).
 */
import { describe, expect, it } from 'vitest';
import { computePriorityOptions } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { createGame } from '../src/state/game';
import { manaSourcesFor } from '../src/state/queries';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import { conjure, copies, forest, gameConfig, oracle, spawn } from './fixtures';

/** A tapped Overgrowth Forest makes {G}{G}{G}, each Plains {W}, and the Druid {G} (itself). */
function board(plains: number): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(3, forest) })),
      { seed: 'rider-planner' },
    ),
  );
  ctx.strictInvariants = true;
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 4;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  const land = spawn(ctx, 'P1', forest());
  const growth = spawn(
    ctx,
    'P1',
    oracle({
      name: 'Overgrowth',
      typeLine: 'Enchantment — Aura',
      subtypes: ['Aura'],
      manaCost: '{2}{G}',
      power: null,
      toughness: null,
      oracleText:
        'Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional {G}{G}.',
    }),
  );
  growth.attachedTo = land.id;
  spawn(
    ctx,
    'P1',
    oracle({
      name: 'Circle of Dreams Druid',
      typeLine: 'Creature — Elf Druid',
      manaCost: '{G}{G}{G}',
      power: '2',
      toughness: '1',
      oracleText: '{T}: Add {G} for each creature you control.',
    }),
  );
  for (let i = 0; i < plains; i++)
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Plains',
        typeLine: 'Basic Land — Plains',
        supertypes: ['Basic'],
        subtypes: ['Plains'],
        manaCost: null,
        power: null,
        toughness: null,
        oracleText: '({T}: Add {W}.)',
      }),
    );
  return ctx;
}

function offers(ctx: GameContext, manaCost: string): boolean {
  const card = oracle({
    name: 'Test Giant',
    typeLine: 'Creature — Giant',
    manaCost,
    power: '5',
    toughness: '5',
  });
  expect(interpretCard(card).modeled).toBe(true);
  conjure(ctx, 'P1', card, 'hand');
  return computePriorityOptions(ctx, playerById(ctx, 'P1')).some(
    (action) => action.type === 'castSpell' && action.description.includes('Test Giant'),
  );
}

describe('a land with a mana bonus in the replaying planner', () => {
  it('lists the enchanted land at its whole amount', () => {
    const units = manaSourcesFor(board(0), 'P1').map((source) => source.units.length);
    expect(units.sort()).toEqual([1, 3]);
  });

  it('offers a spell that needs the bonus', () => {
    expect(offers(board(3), '{4}{W}{W}{W}')).toBe(true);
  });

  it('does not offer a spell one mana above the board, and does not halt', () => {
    expect(offers(board(3), '{5}{W}{W}{W}')).toBe(false);
  });

  it('does not offer a spell whose colors the board lacks', () => {
    expect(offers(board(2), '{3}{W}{W}{W}')).toBe(false);
  });
});
