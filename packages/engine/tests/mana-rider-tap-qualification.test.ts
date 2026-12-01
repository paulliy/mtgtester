/**
 * Issue #95: "A land's tapped-for-mana rider also augments its non-tap mana abilities."
 *
 * "Tap [a permanent] for mana" is to activate a mana ability of it with {T} in its activation
 * cost (CR 106.12). A `manaActivationRider` used to add its bonus to every mana ability of a
 * matching land, so "Sacrifice this land: Add {G}" also got Wild Growth's extra {G}. It now
 * applies only to abilities with {T} in their cost, unless the rider says any mana ability
 * (Caged Sun: "whenever a land's ability causes you to add one or more mana").
 *
 * Oracle text of the riders is the pinned EDHREC text (packages/server/fixtures/
 * edhrec-pinned-oracle.json). The two-ability test land is synthetic: no printed land pairs a
 * {T} mana ability with a sacrifice-only one, and the pairing is what isolates the qualifier.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OracleCard } from '@mtg/shared';
import { interpretCard } from '../src/cards/interpret';
import { createGame } from '../src/state/game';
import { manaSourcesFor } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import { copies, forest, gameConfig, oracle, spawn } from './fixtures';

const pinnedOracle = JSON.parse(
  readFileSync(new URL('../../server/fixtures/edhrec-pinned-oracle.json', import.meta.url), 'utf8'),
) as Array<{ card: OracleCard }>;
const pinned = (name: string): OracleCard => {
  const found = pinnedOracle.find((pin) => pin.card.name === name);
  if (found === undefined) throw new Error(`Missing pinned card ${name}`);
  return found.card;
};

const WILD_GROWTH = pinned('Wild Growth');
const ZENDIKAR_RESURGENT = pinned('Zendikar Resurgent');
const CAGED_SUN = pinned('Caged Sun');

/** A land with one {T} mana ability and one that only sacrifices it. */
const groveLand = () =>
  oracle({
    name: 'Test Sacrifice Grove',
    typeLine: 'Land',
    manaCost: null,
    power: null,
    toughness: null,
    oracleText: '{T}: Add {G}.\nSacrifice this land: Add {G}.',
  });

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1, 2, 3].map(() => ({ cards: copies(3, forest) })),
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
  return ctx;
}

/** Each mana ability of `cardId` that P1 can use, as (does it tap?, units it makes). */
function abilitiesOf(ctx: GameContext, cardId: string) {
  return manaSourcesFor(ctx, 'P1')
    .filter((source) => source.cardId === cardId)
    .map((source) => ({
      taps: source.costs.some((cost) => cost.kind === 'tap'),
      units: source.units,
    }));
}

describe('mana riders fire only when the land is tapped for mana (CR 106.12)', () => {
  it('the test land models both of its mana abilities', () => {
    const ctx = pod('rider-tap-baseline');
    const grove = spawn(ctx, 'P1', groveLand());
    expect(interpretCard(groveLand()).modeled).toBe(true);
    expect(abilitiesOf(ctx, grove.cardId)).toEqual([
      { taps: true, units: [['G']] },
      { taps: false, units: [['G']] },
    ]);
  });

  it('Wild Growth adds {G} to the enchanted land tapped for mana, not to its sacrifice ability', () => {
    expect(interpretCard(WILD_GROWTH).modeled).toBe(true);
    const ctx = pod('rider-tap-wild-growth');
    const grove = spawn(ctx, 'P1', groveLand());
    const growth = spawn(ctx, 'P1', WILD_GROWTH);
    growth.attachedTo = grove.id;
    expect(abilitiesOf(ctx, grove.cardId)).toEqual([
      { taps: true, units: [['G'], ['G']] },
      { taps: false, units: [['G']] },
    ]);
  });

  it('Wild Growth does nothing for a land it is not attached to', () => {
    const ctx = pod('rider-tap-wild-growth-other');
    const enchanted = spawn(ctx, 'P1', forest());
    const other = spawn(ctx, 'P1', groveLand());
    const growth = spawn(ctx, 'P1', WILD_GROWTH);
    growth.attachedTo = enchanted.id;
    expect(abilitiesOf(ctx, other.cardId)).toEqual([
      { taps: true, units: [['G']] },
      { taps: false, units: [['G']] },
    ]);
  });

  it('Zendikar Resurgent adds one produced type to a land tapped for mana, not to its sacrifice ability', () => {
    expect(interpretCard(ZENDIKAR_RESURGENT).modeled).toBe(true);
    const ctx = pod('rider-tap-resurgent');
    const grove = spawn(ctx, 'P1', groveLand());
    spawn(ctx, 'P1', ZENDIKAR_RESURGENT);
    expect(abilitiesOf(ctx, grove.cardId)).toEqual([
      { taps: true, units: [['G'], ['G']] },
      { taps: false, units: [['G']] },
    ]);
  });

  it("Zendikar Resurgent does nothing for an opponent's land", () => {
    const ctx = pod('rider-tap-resurgent-theirs');
    spawn(ctx, 'P1', ZENDIKAR_RESURGENT);
    const theirs = spawn(ctx, 'P2', groveLand());
    const p2Sources = manaSourcesFor(ctx, 'P2').filter((s) => s.cardId === theirs.cardId);
    expect(p2Sources.map((source) => source.units)).toEqual([[['G']], [['G']]]);
  });

  it("Caged Sun still adds to a land's non-tap mana ability: its trigger is any land ability", () => {
    const ctx = pod('rider-tap-caged-sun');
    const grove = spawn(ctx, 'P1', groveLand());
    const sun = spawn(ctx, 'P1', CAGED_SUN);
    sun.chosenOption = 'G';
    expect(abilitiesOf(ctx, grove.cardId)).toEqual([
      { taps: true, units: [['G'], ['G']] },
      { taps: false, units: [['G'], ['G']] },
    ]);
  });
});
