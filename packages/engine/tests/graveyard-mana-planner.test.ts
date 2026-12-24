/**
 * Paying for spells while a static in play counts card types in a graveyard ("delirium", Foul
 * Watcher), looks at what an opponent controls (Black Scarab) or at counters (Station). The mana
 * planner treated each of these as something a tapped land could change, dropped its bounds, and
 * halted the game on ten lands and a spell they could not pay for (random deck 1254). A tap changes
 * none of them. A sacrifice does fill the graveyard, so on small random boards a cost is payable
 * exactly when some order of activations pays it.
 */
import { describe, expect, it } from 'vitest';
import { parseManaCost } from '../src/mana/cost';
import { searchPayment } from '../src/mana/stateful-payment';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { allowanceFor, manaSourcesFor } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { conjure, copies, forest, gameConfig, mountain, oracle, spawn } from './fixtures';

const BOARDS = 150;

const permanent = (
  name: string,
  typeLine: string,
  oracleText: string,
  size: { power: string; toughness: string } | null = null,
) =>
  oracle({
    name,
    typeLine,
    oracleText,
    manaCost: '{2}',
    power: size?.power ?? null,
    toughness: size?.toughness ?? null,
  });

/** 3/3, and 4/3 with four card types in the graveyard. */
const watcher = () =>
  permanent(
    'Test Watcher',
    'Creature — Bird',
    'Delirium — This creature gets +1/+0 as long as there are four or more card types among cards in your graveyard.',
    { power: '3', toughness: '3' },
  );
const treasure = () =>
  permanent(
    'Treasure Chest',
    'Artifact',
    '{T}, Sacrifice this artifact: Add one mana of any color.',
  );
const den = () =>
  permanent(
    'Test Den',
    'Land',
    '{T}: Add {G}{G}. Activate only if you control a creature with power 4 or greater.',
  );
const station = () =>
  permanent(
    'Test Station',
    'Artifact',
    'As long as this artifact has eight or more charge counters on it, it has flying.',
  );
const scarab = () =>
  permanent(
    'Test Scarab',
    'Creature — Insect',
    'This creature gets +1/+1 as long as an opponent controls a black permanent.',
    { power: '1', toughness: '1' },
  );

function board(build: (ctx: GameContext) => void): GameContext {
  const ctx = createGame(gameConfig([0, 1].map(() => ({ cards: copies(8, forest) }))));
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  build(ctx);
  for (const { name, oracleId } of ctx.state.battlefield)
    expect(ctx.defs.get(oracleId)?.modeled, name).toBe(true);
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

/** A small deterministic generator, so a failing board can be replayed by its number. */
function generator(seed: number): (below: number) => number {
  let state = (seed * 2654435761) >>> 0;
  return (below) => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) % below;
  };
}

describe('paying while a static reads a graveyard, counters or an opponent', () => {
  it.each([
    ['a graveyard', watcher],
    ['its counters', station],
    ["an opponent's permanents", scarab],
  ])(
    'proves a cost unpayable from twelve different lands beside one that reads %s',
    (_, reader) => {
      // Each land has its own name, so the search can't treat two of them as the same choice.
      const ctx = board((c) => {
        for (let i = 0; i < 12; i++)
          spawn(c, 'P1', permanent(`Test Land ${i}`, 'Land', `{T}: Add {${'BRG'[i % 3]}}.`));
        spawn(c, 'P1', reader());
      });
      expect(pays(ctx, '{4}{W}{W}')).toBe(false);
      expect(pays(ctx, '{8}{B}{B}{R}{G}')).toBe(true);
    },
  );

  it(`pays exactly what some order of activations can on ${BOARDS} random boards`, () => {
    let payable = 0;
    let unpayable = 0;
    let openedByTreasure = 0;
    for (let seed = 1; seed <= BOARDS; seed++) {
      const pick = generator(seed);
      const mountains = pick(4);
      const treasures = pick(3);
      const dens = pick(3);
      const delirium = pick(3) === 0;
      const cost = { generic: pick(4), red: pick(3), green: pick(4) };
      const ctx = board((c) => {
        for (let i = 0; i < mountains; i++) spawn(c, 'P1', mountain());
        for (let i = 0; i < treasures; i++) spawn(c, 'P1', treasure());
        for (let i = 0; i < dens; i++) spawn(c, 'P1', den());
        spawn(c, 'P1', watcher());
        if (pick(2) === 0) spawn(c, 'P1', scarab());
        if (pick(2) === 0) spawn(c, 'P1', station());
        for (const typeLine of ['Creature — Human', 'Instant', 'Enchantment'])
          conjure(c, 'P1', permanent(`Old ${typeLine}`, typeLine, ''), 'graveyard');
        if (delirium) conjure(c, 'P1', permanent('Old Artifact', 'Artifact', ''), 'graveyard');
      });
      // One Treasure in the graveyard is the fourth card type: the Watcher grows and opens the Dens.
      const green = delirium || treasures > 0 ? 2 * dens : 0;
      const covered = (greens: number): boolean =>
        Math.max(0, cost.red - mountains) + Math.max(0, cost.green - greens) <= treasures &&
        mountains + greens + treasures >= cost.generic + cost.red + cost.green;
      const expected = covered(green);
      const text = `{${cost.generic}}${'{R}'.repeat(cost.red)}${'{G}'.repeat(cost.green)}`;
      const label = `board ${seed}: ${text} from ${ctx.state.battlefield
        .map(({ name }) => name)
        .join(', ')}${delirium ? ' with delirium' : ''}`;
      let actual: boolean | string;
      try {
        actual = pays(ctx, text);
      } catch (error) {
        actual = String(error);
      }
      expect(actual, label).toBe(expected);
      if (expected) payable++;
      else unpayable++;
      if (expected && !delirium && !covered(0)) openedByTreasure++;
    }
    // Both answers come up often enough to mean something, and so does the order that matters.
    expect(Math.min(payable, unpayable)).toBeGreaterThan(BOARDS / 6);
    expect(openedByTreasure).toBeGreaterThan(5);
  }, 30_000);
});
