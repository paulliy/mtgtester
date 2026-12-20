/**
 * Batch 15 readings:
 * - artifact and enchantment types as subjects (CR 205.3g, 205.3h): "whenever you sacrifice a
 *   Treasure" (Captain Lannery Storm), "Sacrifice a Food: …" (Gilded Goose), "Vehicles you
 *   control have flying" (Aeronaut Admiral), "an Aura you control" (Tanglespan Lookout);
 * - land mana riders, triggered mana abilities that add mana as the land's ability resolves (CR
 *   605.1b): "whenever a player taps a land for mana, that player adds one mana of any type that
 *   land produced" (Mana Flare), "its controller adds an additional one mana of any color" /
 *   "two mana in any combination of colors" (Fertile Ground, Dawn's Reflection), "whenever you
 *   tap a Swamp for mana, add an additional {B}" (Nirkana Revenant);
 * - "put that many … counters on …" after a head that names an amount: the life gained (Sunbond,
 *   Light of Promise) or the combat damage dealt (Necropolis Regent).
 * The normal cast and activation paths for one card of each are in the scenario files named in
 * the card verification manifest.
 */
import { readFileSync } from 'node:fs';
import type { OracleCard } from '@mtg/shared';
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import { interpretCard } from '../src/cards/interpret';
import { priorityCheckpoint } from '../src/sba/sba';
import { resolveTopOfStack } from '../src/stack/stack';
import { createGame } from '../src/state/game';
import { computeCharacteristics } from '../src/effects/continuous';
import { playerById } from '../src/state/objects';
import type { GameContext } from '../src/state/types';
import {
  bear,
  conjure,
  copies,
  forest,
  gameConfig,
  island,
  oracle,
  pump,
  pumpStrict,
  spawn,
  swamp,
} from './fixtures';
import { combat } from './pr11-helpers';
import { script } from './script';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/batch15-oracle.json', import.meta.url), 'utf8'),
) as { cards: { card: OracleCard }[] };
const pinned = (name: string): OracleCard => {
  const entry = fixture.cards.find((candidate) => candidate.card.name === name);
  if (entry === undefined) throw new Error(`missing pin for ${name}`);
  return entry.card;
};

function pod(seed: string): GameContext {
  const ctx = createGame(
    gameConfig(
      [0, 1].map(() => ({ cards: copies(20, island) })),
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

const asActive = (ctx: GameContext, seat: 'P1' | 'P2'): void => {
  ctx.state.currentTurnPlayer = seat;
  ctx.state.activePlayerIndex = seat === 'P1' ? 0 : 1;
};

const lands = (ctx: GameContext, color: string, n: number, seat: 'P1' | 'P2' = 'P1'): void => {
  for (let i = 0; i < n; i++)
    spawn(
      ctx,
      seat,
      oracle({
        name: `Cost Land ${seat}${color}${i}`,
        typeLine: 'Land',
        oracleText: `{T}: Add {${color}}.`,
      }),
    );
};

/** A sorcery that costs exactly `cost` and does nothing a test reads. */
const probe = (cost: string): OracleCard =>
  oracle({
    name: `Probe ${cost}`,
    typeLine: 'Sorcery',
    manaCost: cost,
    oracleText: 'Draw a card.',
  });

function option(
  ctx: GameContext,
  seat: 'P1' | 'P2',
  sourceId: string,
  kind: 'castSpell' | 'activateAbility',
) {
  return computePriorityOptions(ctx, playerById(ctx, seat)).find((candidate) => {
    const payload = candidate.payload as PriorityActionPayload;
    return payload.kind === kind && payload.objectId === sourceId;
  });
}

/** Can `seat` cast a sorcery costing `cost` with what it has untapped? */
const canCast = (ctx: GameContext, seat: 'P1' | 'P2', cost: string): boolean =>
  option(ctx, seat, conjure(ctx, seat, probe(cost), 'hand').id, 'castSpell') !== undefined;

function act(
  ctx: GameContext,
  seat: 'P1' | 'P2',
  sourceId: string,
  kind: 'castSpell' | 'activateAbility',
  targets: Map<number, string> = new Map(),
) {
  const found = option(ctx, seat, sourceId, kind);
  expect(found, `${kind} ${sourceId}`).toBeDefined();
  return applyPriorityAction(ctx, playerById(ctx, seat), found!.payload as PriorityActionPayload, {
    index: 0,
    targets,
  });
}

const counters = (ctx: GameContext, id: string): number =>
  ctx.state.battlefield.find((perm) => perm.id === id)?.counters?.['+1/+1'] ?? 0;

describe('batch 15: artifact and enchantment types, land mana riders, "that many" counters', () => {
  it('batch15-parse — the pinned cards read their new shapes; the lines they cannot read stay out', () => {
    for (const name of [
      'Mana Flare',
      'Heartbeat of Spring',
      'Dictate of Karametra',
      'Zhur-Taa Ancient',
      'Fertile Ground',
      "Dawn's Reflection",
      'Market Festival',
      'Verdant Haven',
      'Trace of Abundance',
      'Buried in the Garden',
      'Nirkana Revenant',
      'Groundchuck & Dirtbag',
      "Mirari's Wake",
      'Sunbond',
      'Light of Promise',
      'Necropolis Regent',
      'Captain Lannery Storm',
      'Gilded Goose',
      'Magda, Brazen Outlaw',
      'Trail of Crumbs',
      'Tanglespan Lookout',
      'Adelbert Steiner',
      'Seedship Broodtender',
      'Aeronaut Admiral',
      'Ruthless Knave',
      'Broodheart Engine',
      'Stimulus Package',
    ]) {
      expect(interpretCard(pinned(name)).unmodeledReasons, name).toEqual([]);
    }
    // "an Aura card and/or an Equipment card" finds one of EACH: one either-or search would
    // find only one card. "target Halfling or Treefolk" is still unread. (Nykthos Paragon's "do
    // this only once each turn" is read since batch 43.)
    for (const name of ['Axgard Armory', 'Treebeard, Gracious Host']) {
      expect(interpretCard(pinned(name)).unmodeledReasons, name).not.toEqual([]);
    }
    const flare = interpretCard(pinned('Mana Flare'));
    expect(flare.ruleStatics).toEqual([
      {
        kind: 'manaActivationRider',
        source: { kind: 'type', value: 'Land' },
        add: { kind: 'oneOfProducedTypes' },
      },
    ]);
  });

  it("batch15-mana-flare — Mana Flare: every player's land taps for one more mana of a type it produced", () => {
    const ctx = pod('mana-flare');
    spawn(ctx, 'P1', pinned('Mana Flare'));
    spawn(ctx, 'P2', forest());
    asActive(ctx, 'P2');
    // One Forest makes {G}{G} for its controller, the opponent of Mana Flare's controller.
    expect(canCast(ctx, 'P2', '{G}{G}')).toBe(true);
    expect(canCast(ctx, 'P2', '{G}{G}{G}')).toBe(false);
    // The extra mana is of a type the land produced, not any color.
    expect(canCast(ctx, 'P2', '{G}{U}')).toBe(false);

    const without = pod('mana-flare-absent');
    spawn(without, 'P2', forest());
    asActive(without, 'P2');
    expect(canCast(without, 'P2', '{G}{G}')).toBe(false);
  });

  it('batch15-fertile-ground — Fertile Ground: cast on a land, it taps for one more mana of any color', () => {
    const ctx = pod('fertile-ground');
    lands(ctx, 'G', 2);
    const land = spawn(ctx, 'P1', forest());
    const aura = conjure(ctx, 'P1', pinned('Fertile Ground'), 'hand');
    pumpStrict(act(ctx, 'P1', aura.id, 'castSpell', new Map([[0, land.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    expect(ctx.state.battlefield.find((perm) => perm.name === 'Fertile Ground')?.attachedTo).toBe(
      land.id,
    );
    // Only the enchanted Forest is untapped: it makes {G} plus one mana of any color.
    expect(canCast(ctx, 'P1', '{G}{U}')).toBe(true);
    expect(canCast(ctx, 'P1', '{G}{U}{U}')).toBe(false);

    // Dawn's Reflection: two more mana, each its own color.
    const ctx2 = pod('dawns-reflection');
    const land2 = spawn(ctx2, 'P1', forest());
    const reflection = spawn(ctx2, 'P1', pinned("Dawn's Reflection"));
    reflection.attachedTo = land2.id;
    expect(canCast(ctx2, 'P1', '{G}{W}{U}')).toBe(true);
    expect(canCast(ctx2, 'P1', '{G}{W}{U}{B}')).toBe(false);
  });

  it('batch15-rider-order — Mana Flare and Fertile Ground on one Forest: each reads only the land, in either order', () => {
    for (const flareFirst of [true, false]) {
      const ctx = pod(`rider-order-${flareFirst}`);
      const land = spawn(ctx, 'P1', forest());
      const place = (): void => {
        const aura = spawn(ctx, 'P1', pinned('Fertile Ground'));
        aura.attachedTo = land.id;
      };
      if (!flareFirst) place();
      spawn(ctx, 'P1', pinned('Mana Flare'));
      if (flareFirst) place();
      // {G} from the Forest, {G} from Mana Flare (a type the Forest made), one color from
      // Fertile Ground: {G}{G}{U} is payable, {G}{U}{U} is not (Flare's bonus is never the
      // Aura's color), and nor is a fourth mana.
      expect(canCast(ctx, 'P1', '{G}{G}{U}'), `flare first: ${flareFirst}`).toBe(true);
      expect(canCast(ctx, 'P1', '{G}{U}{U}'), `flare first: ${flareFirst}`).toBe(false);
      expect(canCast(ctx, 'P1', '{G}{G}{G}{U}'), `flare first: ${flareFirst}`).toBe(false);
    }
    // A land whose own mana is a choice: Mana Flare's bonus follows that choice.
    const ctx = pod('rider-choice');
    spawn(
      ctx,
      'P1',
      oracle({ name: 'Choice Land', typeLine: 'Land', oracleText: '{T}: Add {W} or {U}.' }),
    );
    spawn(ctx, 'P1', pinned('Mana Flare'));
    expect(canCast(ctx, 'P1', '{W}{W}')).toBe(true);
    expect(canCast(ctx, 'P1', '{U}{U}')).toBe(true);
    expect(canCast(ctx, 'P1', '{W}{U}')).toBe(false);

    // A land whose own mana is linked ("two mana of any one color"): the link covers only the
    // land's own mana, so Fertile Ground's bonus is still any color.
    const linked = pod('rider-linked');
    const twoLand = spawn(
      linked,
      'P1',
      oracle({
        name: 'Twin Land',
        typeLine: 'Land',
        oracleText: '{T}: Add two mana of any one color.',
      }),
    );
    const aura = spawn(linked, 'P1', pinned('Fertile Ground'));
    aura.attachedTo = twoLand.id;
    expect(canCast(linked, 'P1', '{U}{U}{G}')).toBe(true);
    expect(canCast(linked, 'P1', '{U}{U}{U}')).toBe(true);
    expect(canCast(linked, 'P1', '{U}{G}{B}')).toBe(false);
    expect(canCast(linked, 'P1', '{U}{U}{U}{U}')).toBe(false);
  });

  it('batch15-nirkana — Nirkana Revenant: a Swamp taps for an additional {B}, another black land does not', () => {
    const ctx = pod('nirkana');
    spawn(ctx, 'P1', pinned('Nirkana Revenant'));
    spawn(ctx, 'P1', swamp());
    expect(canCast(ctx, 'P1', '{B}{B}')).toBe(true);
    expect(canCast(ctx, 'P1', '{B}{B}{B}')).toBe(false);

    const ctx2 = pod('nirkana-other-land');
    spawn(ctx2, 'P1', pinned('Nirkana Revenant'));
    lands(ctx2, 'B', 1);
    expect(canCast(ctx2, 'P1', '{B}{B}')).toBe(false);

    // An opponent's Swamp is not "you tap".
    const ctx3 = pod('nirkana-opponent');
    spawn(ctx3, 'P1', pinned('Nirkana Revenant'));
    spawn(ctx3, 'P2', swamp());
    asActive(ctx3, 'P2');
    expect(canCast(ctx3, 'P2', '{B}{B}')).toBe(false);
  });

  it('batch15-sunbond — Sunbond: the enchanted creature gets a +1/+1 counter for each life its controller gains', () => {
    const ctx = pod('sunbond');
    lands(ctx, 'W', 5);
    const creature = spawn(ctx, 'P1', bear());
    const aura = conjure(ctx, 'P1', pinned('Sunbond'), 'hand');
    pumpStrict(act(ctx, 'P1', aura.id, 'castSpell', new Map([[0, creature.id]])));
    pumpStrict(resolveTopOfStack(ctx));
    const heal = oracle({
      name: 'Quick Heal',
      typeLine: 'Instant',
      manaCost: '{W}',
      oracleText: 'You gain 3 life.',
    });
    pumpStrict(act(ctx, 'P1', conjure(ctx, 'P1', heal, 'hand').id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    pumpStrict(resolveTopOfStack(ctx));
    expect(counters(ctx, creature.id)).toBe(3);

    // The opponent gaining life is not "you gain life".
    const ctx2 = pod('sunbond-opponent');
    lands(ctx2, 'W', 1, 'P2');
    const creature2 = spawn(ctx2, 'P1', bear());
    const aura2 = spawn(ctx2, 'P1', pinned('Sunbond'));
    aura2.attachedTo = creature2.id;
    asActive(ctx2, 'P2');
    pumpStrict(act(ctx2, 'P2', conjure(ctx2, 'P2', heal, 'hand').id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx2));
    pumpStrict(priorityCheckpoint(ctx2));
    expect(ctx2.state.stack).toHaveLength(0);
    expect(counters(ctx2, creature2.id)).toBe(0);
  });

  it('batch15-necropolis-regent — Necropolis Regent: a creature gets a counter for each combat damage it dealt to a player', () => {
    const ctx = pod('necropolis-regent');
    const regent = spawn(ctx, 'P1', pinned('Necropolis Regent'));
    const attacker = spawn(ctx, 'P1', bear());
    combat(ctx, attacker, 'P2');
    expect(counters(ctx, attacker.id)).toBe(2);
    expect(counters(ctx, regent.id)).toBe(0);
  });

  it('batch15-lannery-storm — Captain Lannery Storm: sacrificing a Treasure pumps her; an opponent sacrificing one does not', () => {
    const ctx = pod('lannery-storm');
    lands(ctx, 'G', 2);
    lands(ctx, 'R', 2);
    const captain = spawn(ctx, 'P1', pinned('Captain Lannery Storm'));
    const stimulus = conjure(ctx, 'P1', pinned('Stimulus Package'), 'hand');
    pumpStrict(act(ctx, 'P1', stimulus.id, 'castSpell'));
    pumpStrict(resolveTopOfStack(ctx));
    pumpStrict(priorityCheckpoint(ctx));
    pumpStrict(resolveTopOfStack(ctx));
    const treasures = ctx.state.battlefield.filter((perm) => perm.name === 'Treasure');
    expect(treasures).toHaveLength(2);
    const pkg = ctx.state.battlefield.find((perm) => perm.name === 'Stimulus Package')!;
    // "Sacrifice a Treasure: Create a 1/1 … Citizen": the sacrifice is a cost, and the Captain sees it.
    pump(
      act(ctx, 'P1', pkg.id, 'activateAbility'),
      script([
        {
          prompt: 'to sacrifice as an activation cost',
          // Two identical Treasures: sacrifice the first one by its id.
          answer: (decision) => {
            const index = decision.options.findIndex((candidate) =>
              JSON.stringify(candidate).includes(treasures[0]!.id),
            );
            expect(index).toBeGreaterThanOrEqual(0);
            return { index, targets: new Map() };
          },
        },
      ]),
    );
    pumpStrict(priorityCheckpoint(ctx));
    expect(ctx.state.stack.map((entry) => entry.description)).toEqual([
      expect.stringMatching(/Citizen/),
      expect.stringMatching(/\+1\/\+0/),
    ]);
    pumpStrict(resolveTopOfStack(ctx));
    expect(computeCharacteristics(ctx, captain).power).toBe(3);

    const ctx2 = pod('lannery-storm-opponent');
    spawn(ctx2, 'P1', pinned('Captain Lannery Storm'));
    const theirs = spawn(ctx2, 'P2', pinned('Stimulus Package'));
    spawn(
      ctx2,
      'P2',
      oracle({
        name: 'Treasure',
        typeLine: 'Token Artifact — Treasure',
        oracleText: '{T}, Sacrifice this token: Add one mana of any color.',
      }),
      { isToken: true },
    );
    asActive(ctx2, 'P2');
    pumpStrict(act(ctx2, 'P2', theirs.id, 'activateAbility'));
    pumpStrict(priorityCheckpoint(ctx2));
    expect(ctx2.state.stack.map((entry) => entry.description)).toEqual([
      expect.stringMatching(/Citizen/),
    ]);
  });
});
