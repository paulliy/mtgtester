/**
 * Paying from "an amount of mana of that color equal to your devotion to that color" (Nyx Lotus,
 * CR 700.5) beside sources that sacrifice (Phyrexian Altar, a Treasure). The mana planner halted
 * the game on such a board whenever a cost could not be paid (random deck 19). On small random
 * boards a cost is payable exactly when some order of activations pays it, and nothing halts.
 */
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { parseManaCost } from '../src/mana/cost';
import { searchPayment } from '../src/mana/stateful-payment';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { allowanceFor, manaSourcesFor } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import {
  conjure,
  copies,
  forest,
  gameConfig,
  mountain,
  oracle,
  pump,
  spawn,
  swamp,
} from './fixtures';

const BOARDS = Number(process.env['DEVOTION_BOARDS'] ?? 150);

const artifact = (name: string, manaCost: string, oracleText: string) =>
  oracle({ name, typeLine: 'Artifact', oracleText, manaCost, power: null, toughness: null });
const lotus = () =>
  artifact(
    'Nyx Lotus',
    '{4}',
    'Nyx Lotus enters tapped.\n{T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color.',
  );
const altar = () =>
  artifact('Phyrexian Altar', '{3}', 'Sacrifice a creature: Add one mana of any color.');
const treasure = () =>
  artifact('Treasure Chest', '{1}', '{T}, Sacrifice this artifact: Add one mana of any color.');
const creature = (name: string, manaCost: string) =>
  oracle({ name, typeLine: 'Creature — Human', manaCost, power: '1', toughness: '1' });
const kormusBell = () =>
  artifact('Kormus Bell', '{4}', 'All Swamps are 1/1 black creatures that are still lands.');

function board(build: (ctx: GameContext) => void): GameContext {
  const ctx = createGame(gameConfig([0, 1].map(() => ({ cards: copies(8, forest) }))));
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  build(ctx);
  return ctx;
}

/** Whether the planner finds a payment; a halt throws. */
function pays(ctx: GameContext, manaCost: string): boolean {
  const player = playerById(ctx, 'P1');
  const allows = allowanceFor(ctx, 'P1', {
    kind: 'castSpell',
    oracleId: 'none',
    isCommander: false,
  });
  const sourcesFor = (context: GameContext, payer: { id: string }) =>
    manaSourcesFor(context, payer.id as 'P1', true);
  const cost = parseManaCost(manaCost).cost!;
  return searchPayment(ctx, player, cost, allows, sourcesFor, new Set(), 0, 0, true) !== null;
}

const CREATURES = [
  { name: 'Red One', cost: '{R}', red: 1, green: 0 },
  { name: 'Red Two', cost: '{1}{R}{R}', red: 2, green: 0 },
  { name: 'Green One', cost: '{2}{G}', red: 0, green: 1 },
  { name: 'Gruul Hybrid', cost: '{R/G}', red: 1, green: 1 },
  { name: 'Colorless', cost: '{2}', red: 0, green: 0 },
];

/** A small deterministic generator, so a failing board can be replayed by its number. */
function generator(seed: number): (below: number) => number {
  let state = (seed * 2654435761) >>> 0;
  return (below) => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) % below;
  };
}

describe('devotion mana beside sacrifices', () => {
  it(`pays exactly what some order of activations can on ${BOARDS} random boards`, () => {
    let payable = 0;
    let unpayable = 0;
    for (let seed = 1; seed <= BOARDS; seed++) {
      const pick = generator(seed);
      const mountains = pick(3);
      const treasures = pick(2);
      const hasAltar = pick(4) > 0;
      const hasBell = pick(2) > 0;
      const creatures = Array.from({ length: pick(4) }, () => CREATURES[pick(CREATURES.length)]!);
      const cost = { generic: pick(6), red: pick(4), green: pick(3) };
      const swamps = pick(3);
      const ownBell = pick(2) > 0;
      const ctx = board((c) => {
        for (let i = 0; i < mountains; i++) spawn(c, 'P1', mountain());
        for (let i = 0; i < treasures; i++) spawn(c, 'P1', treasure());
        spawn(c, 'P1', lotus());
        if (hasAltar) spawn(c, 'P1', altar());
        for (const { name, cost: manaCost } of creatures) spawn(c, 'P1', creature(name, manaCost));
        for (let i = 0; i < swamps; i++) spawn(c, 'P1', swamp());
        if (hasBell) spawn(c, ownBell ? 'P1' : 'P2', kormusBell());
      });
      // A departure only lowers devotion, so tapping the Lotus first is never worse. It makes red
      // or green here (no other color has any devotion); the Altar and the Treasures make any.
      // A Swamp that Kormus Bell makes a creature can be tapped for mana, then sacrificed.
      const victims = creatures.length + (hasBell ? swamps : 0);
      const any = treasures + (hasAltar ? victims : 0);
      const red = creatures.reduce((sum, one) => sum + one.red, 0);
      const green = creatures.reduce((sum, one) => sum + one.green, 0);
      const covered = (reds: number, greens: number): boolean =>
        Math.max(0, cost.red - reds) + Math.max(0, cost.green - greens) <= any &&
        reds + greens + swamps + any >= cost.generic + cost.red + cost.green;
      const expected = covered(mountains + red, 0) || covered(mountains, green);
      const text = `{${cost.generic}}${'{R}'.repeat(cost.red)}${'{G}'.repeat(cost.green)}`;
      const label = `board ${seed}: ${text} from ${ctx.state.battlefield
        .map((permanent) => permanent.name)
        .join(', ')}`;
      let actual: boolean | string;
      try {
        actual = pays(ctx, text);
      } catch (error) {
        actual = String(error);
      }
      expect(actual, label).toBe(expected);
      if (expected) payable++;
      else unpayable++;
    }
    // Both answers come up often enough to mean something.
    expect(Math.min(payable, unpayable)).toBeGreaterThan(BOARDS / 6);
    // About 3 s alone, and more on a busy machine.
  }, 30_000);

  it('casts a spell from the Lotus and one sacrifice, and offers none it cannot pay for', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', lotus());
      spawn(c, 'P1', altar());
      spawn(c, 'P1', creature('Red Two', '{1}{R}{R}'));
      spawn(c, 'P2', kormusBell());
    });
    // Two red devotion and one sacrifice make three mana, not four.
    conjure(ctx, 'P1', creature('Three Drop', '{2}{R}'), 'hand');
    conjure(ctx, 'P1', creature('Four Drop', '{3}{R}'), 'hand');
    const player = playerById(ctx, 'P1');
    const casts = computePriorityOptions(ctx, player).filter((one) => one.type === 'castSpell');
    expect(casts.some((one) => one.description.includes('Four Drop'))).toBe(false);
    const cast = casts.find((one) => one.description.includes('Three Drop'));
    expect(cast).toBeDefined();
    pump(
      applyPriorityAction(ctx, player, cast!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
      () => undefined,
      { strict: true },
    );
    expect(ctx.state.stack.some((entry) => entry.description.includes('Three Drop'))).toBe(true);
    expect(player.graveyard.map((card) => card.name)).toEqual(['Red Two']);
    expect(player.manaEntries).toEqual([]);
  });
});
