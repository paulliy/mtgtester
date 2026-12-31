/**
 * H7: the stateful mana planner proves an unpayable cast impossible from a capacity bound that
 * gated sources now join, and solves a board of tap-only and self-sacrificing sources statically
 * (#46). The bound must leave every answer as it was: the same plan, the same null, the same error.
 * The static solve picks its own plan, so there the two must agree on whether the cost can be paid.
 * Each agreement test runs the search both ways on one board.
 */
import { describe, expect, it } from 'vitest';
import { applyPriorityAction } from '../src/actions/apply';
import { computePriorityOptions, type PriorityActionPayload } from '../src/actions/legal';
import type { Condition } from '../src/cards/condition';
import { parseManaCost, type ParsedManaCost } from '../src/mana/cost';
import {
  characteristicsFixedDuringPayment,
  departuresCannotAddCapacity,
  gateCannotOpenDuringPayment,
  leavingPermanentsKeepProduction,
} from '../src/mana/payment-stability';
import {
  interchangeablePermanents,
  searchPayment,
  tapOnlySource,
  tapOtherSource,
} from '../src/mana/stateful-payment';
import { engineWork, engineWorkSince } from '../src/work-counters';
import type { AbilityCost } from '../src/cards/ability';
import type { ManaUnit } from '../src/mana/cost';
import { createGame } from '../src/state/game';
import { playerById } from '../src/state/objects';
import { allowanceFor, convokeSourcesFor, manaSourcesFor } from '../src/state/queries';
import type { GameContext } from '../src/state/types';
import {
  conjure,
  copies,
  forest,
  gameConfig,
  bear,
  island,
  mountain,
  oracle,
  plains,
  pump,
  spawn,
  swamp,
} from './fixtures';

const artifact = (name: string, oracleText: string) =>
  oracle({ name, typeLine: 'Artifact', oracleText, manaCost: '{2}', power: null, toughness: null });
const land = (name: string, oracleText: string) =>
  oracle({
    name,
    typeLine: 'Land',
    oracleText,
    manaCost: null,
    cmc: 0,
    power: null,
    toughness: null,
  });

const orchard = () =>
  land(
    'Exotic Orchard',
    '{T}: Add one mana of any color that a land an opponent controls could produce.',
  );
const mox = () =>
  artifact('Gated Mox', '{T}: Add one mana of any color. Activate only if you control a Dragon.');
const dragon = () =>
  oracle({
    name: 'Test Dragon',
    typeLine: 'Creature — Dragon',
    manaCost: '{4}{R}',
    power: '4',
    toughness: '4',
  });
const painland = () =>
  land('Test Painland', '{T}: Add {G} or {U}. This land deals 1 damage to you.');
const treasure = () =>
  artifact('Test Treasure', '{T}, Sacrifice this artifact: Add one mana of any color.');
const dual = () => land('Test Dual', '{T}: Add {W} or {G}.');

function board(build: (ctx: GameContext) => void): GameContext {
  const ctx = createGame(gameConfig([0, 1].map(() => ({ cards: copies(8, forest) }))));
  ctx.state.currentTurnPlayer = 'P1';
  ctx.state.activePlayerIndex = 0;
  ctx.state.turnNumber = 3;
  ctx.state.phase = 'precombatMain';
  ctx.state.step = null;
  spawn(ctx, 'P2', island());
  spawn(ctx, 'P2', plains());
  build(ctx);
  return ctx;
}

type Outcome = { plan: unknown } | { error: string };

function search(
  ctx: GameContext,
  cost: ParsedManaCost,
  current: boolean,
  lifeReserved = 0,
  trace?: { staticSolve?: boolean },
): Outcome {
  const player = playerById(ctx, 'P1');
  const allows = allowanceFor(ctx, 'P1', {
    kind: 'castSpell',
    oracleId: 'none',
    isCommander: false,
  });
  try {
    return {
      plan: searchPayment(
        ctx,
        player,
        cost,
        allows,
        (context, payer) => manaSourcesFor(context, payer.id, true),
        new Set(),
        lifeReserved,
        0,
        current,
        trace,
      ),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Both ways agree on `cost` (exactly, unless the static solve answered); returns the current outcome. */
function agree(ctx: GameContext, manaCost: string, lifeReserved = 0): Outcome {
  const cost = parseManaCost(manaCost).cost!;
  const before = JSON.stringify(ctx.state);
  const trace: { staticSolve?: boolean } = {};
  const legacy = search(ctx, cost, false, lifeReserved);
  const current = search(ctx, cost, true, lifeReserved, trace);
  // The old search ran out of budget: it has no answer to compare.
  if ('error' in legacy && legacy.error.includes('budget exceeded') && !('error' in current))
    return current;
  if (trace.staticSolve) {
    // The static solve picks its own plan (as `planPayment` does on an ordinary board); what
    // must agree is whether the cost can be paid.
    const settled = (outcome: Outcome): string =>
      'error' in outcome ? outcome.error : outcome.plan === null ? 'unpayable' : 'payable';
    expect(settled(current)).toBe(settled(legacy));
  } else expect(JSON.stringify(current)).toBe(JSON.stringify(legacy));
  expect(JSON.stringify(ctx.state)).toBe(before);
  return current;
}

const COSTS = [
  '{G}',
  '{W}',
  '{U}',
  '{1}{W}',
  '{W}{U}',
  '{2}{W}{W}',
  '{B}',
  '{3}{G}{U}',
  '{W/P}',
  '{9}',
];

describe('gate classifier', () => {
  const count = (selector: unknown, cmp: '>=' | '<=' = '>='): Condition =>
    ({ kind: 'countPermanents', selector, scope: 'you', cmp, n: 1 }) as Condition;

  it('stateful-planner-gate-stable — a "you control a Dragon" gate cannot open mid-payment', () => {
    expect(gateCannotOpenDuringPayment(count({ kind: 'subtype', value: 'Dragon' }))).toBe(true);
    expect(
      gateCannotOpenDuringPayment(
        count({
          kind: 'allOf',
          of: [
            { kind: 'type', value: 'Creature' },
            { kind: 'color', value: 'R' },
          ],
        }),
      ),
    ).toBe(true);
  });

  it('stateful-planner-gate-unstable — fewer-than counts, tapped status and other kinds stay out', () => {
    expect(gateCannotOpenDuringPayment(count({ kind: 'subtype', value: 'Dragon' }, '<='))).toBe(
      false,
    );
    expect(gateCannotOpenDuringPayment(count({ kind: 'tapped' }))).toBe(false);
    expect(gateCannotOpenDuringPayment(count({ kind: 'not', of: { kind: 'tapped' } }))).toBe(false);
    expect(gateCannotOpenDuringPayment(count({ kind: 'isEnchanted' }))).toBe(false);
    expect(gateCannotOpenDuringPayment({ kind: 'giftPromised' })).toBe(false);
  });
});

describe('payment premise', () => {
  const holder = (staticEffects: unknown[], ruleStatics: unknown[] = []) => ({
    staticEffects,
    ruleStatics,
  });
  it('stateful-planner-premise — statics reading tapped status or life break it; board counts do not', () => {
    const lands = { kind: 'type', value: 'Land' };
    const op = { layer: 6, loseAllAbilities: true };
    expect(characteristicsFixedDuringPayment([holder([{ affects: lands, op }])])).toBe(true);
    expect(
      characteristicsFixedDuringPayment([
        holder([
          {
            affects: lands,
            op,
            condition: { kind: 'countPermanents', selector: lands, scope: 'you', cmp: '<=', n: 3 },
          },
        ]),
      ]),
    ).toBe(true);
    expect(
      characteristicsFixedDuringPayment([
        holder([{ affects: lands, op, condition: { kind: 'isUntapped' } }]),
      ]),
    ).toBe(false);
    expect(
      characteristicsFixedDuringPayment([
        holder([{ affects: { kind: 'allOf', of: [lands, { kind: 'tapped' }] }, op }]),
      ]),
    ).toBe(false);
    expect(
      characteristicsFixedDuringPayment([
        holder(
          [],
          [{ kind: 'cantActivateAbilities', condition: { kind: 'anyPlayerLifeAtMost', n: 10 } }],
        ),
      ]),
    ).toBe(false);
    // Zurgo and Ojutai: "has hexproof as long as it entered this turn" (fuzz-26, fuzz-169). Turn,
    // step and entry facts cannot change during a payment; inside a combinator, each child counts.
    const fixed = (condition: unknown) =>
      characteristicsFixedDuringPayment([
        holder([
          { affects: { kind: 'self' }, op: { layer: 6, addKeyword: 'hexproof' }, condition },
        ]),
      ]);
    expect(fixed({ kind: 'enteredThisTurn' })).toBe(true);
    expect(fixed({ kind: 'allOf', of: [{ kind: 'yourTurn' }, { kind: 'enteredThisTurn' }] })).toBe(
      true,
    );
    expect(
      fixed({ kind: 'anyOf', of: [{ kind: 'yourTurn' }, { kind: 'anyPlayerLifeAtMost', n: 10 }] }),
    ).toBe(false);
    expect(fixed({ kind: 'not', of: { kind: 'isUntapped' } })).toBe(false);
    // What happened this turn may include the cast the payment belongs to.
    expect(fixed({ kind: 'castSpellThisTurn' })).toBe(false);
    // Death's Shadow: a damage rider lowers life and so raises power, which a gate can read.
    expect(
      characteristicsFixedDuringPayment([
        holder([
          {
            affects: { kind: 'self' },
            op: {
              layer: 7,
              sublayer: 'd',
              power: { kind: 'negate', of: { kind: 'lifeTotal' } },
              toughness: { kind: 'negate', of: { kind: 'lifeTotal' } },
            },
          },
        ]),
      ]),
    ).toBe(false);
    // Iymrith's "ward {4} as long as it's untapped" and a commander-gated cost reduction change
    // nothing a payment reads.
    expect(
      characteristicsFixedDuringPayment([
        holder(
          [
            {
              affects: { kind: 'self' },
              op: { layer: 6, addWard: {} },
              condition: { kind: 'isUntapped' },
            },
          ],
          [{ kind: 'costReduction', condition: { kind: 'controlsYourCommander' } }],
        ),
      ]),
    ).toBe(true);
  });
});

describe('departures and the capacity bound', () => {
  const holder = (staticEffects: unknown[], ruleStatics: unknown[] = []) => ({
    staticEffects,
    ruleStatics,
  });
  const lands = { kind: 'type', value: 'Land' };
  const artifacts = { kind: 'type', value: 'Artifact' };
  const perArtifact = {
    affects: { kind: 'self' },
    op: {
      layer: 7,
      sublayer: 'c',
      power: { kind: 'countPermanents', selector: artifacts, scope: 'you' },
      toughness: { kind: 'const', n: 0 },
    },
  };
  it('stateful-planner-departures — a Treasure may join the bound unless a static reads what leaving changes', () => {
    expect(departuresCannotAddCapacity([holder([])], false)).toBe(true);
    expect(
      departuresCannotAddCapacity(
        [holder([{ affects: lands, op: { layer: 6, loseAllAbilities: true } }])],
        false,
      ),
    ).toBe(true);
    // "As long as you control three or fewer artifacts, lands lose all abilities": a Treasure
    // leaving can switch it on or off, so the copying search decides.
    expect(
      departuresCannotAddCapacity(
        [
          holder([
            {
              affects: lands,
              op: { layer: 6, loseAllAbilities: true },
              condition: {
                kind: 'countPermanents',
                selector: artifacts,
                scope: 'you',
                cmp: '<=',
                n: 3,
              },
            },
          ]),
        ],
        false,
      ),
    ).toBe(false);
    // A pump while you control your commander, or while your devotion is high, ends when the
    // commander or a permanent with mana symbols leaves: departures read those too.
    const pumpWhile = (condition: unknown) => ({
      affects: { kind: 'type', value: 'Creature' },
      op: {
        layer: 7,
        sublayer: 'c',
        power: { kind: 'const', n: 1 },
        toughness: { kind: 'const', n: 1 },
      },
      condition,
    });
    expect(
      departuresCannotAddCapacity([holder([pumpWhile({ kind: 'controlsYourCommander' })])], true),
    ).toBe(false);
    expect(
      departuresCannotAddCapacity(
        [
          holder([
            pumpWhile({
              kind: 'compareValues',
              left: { kind: 'devotionTo', colors: ['G'] },
              cmp: '>=',
              right: { kind: 'const', n: 5 },
            }),
          ]),
        ],
        true,
      ),
    ).toBe(false);
    // Power from a count reaches a payment only through a gate.
    expect(departuresCannotAddCapacity([holder([perArtifact])], false)).toBe(true);
    expect(departuresCannotAddCapacity([holder([perArtifact])], true)).toBe(false);
    // A rule no production reads stays out of it, whatever it counts: Nils, Discipline
    // Enforcer's attack tax counts counters (fuzz-131).
    expect(
      departuresCannotAddCapacity(
        [
          holder(
            [],
            [
              {
                kind: 'attackRestriction',
                filter: {
                  kind: 'allOf',
                  of: [{ kind: 'type', value: 'Creature' }, { kind: 'hasAnyCounter' }],
                },
                cost: { perCounterOnCreature: true },
              },
            ],
          ),
        ],
        false,
      ),
    ).toBe(true);
    // Threshold-style graveyard counts stay out whatever the gates.
    expect(
      departuresCannotAddCapacity(
        [
          holder([
            {
              affects: lands,
              op: { layer: 6, loseAllAbilities: true },
              condition: { kind: 'countCardsInZone', zone: 'graveyard', cmp: '>=', n: 7 },
            },
          ]),
        ],
        false,
      ),
    ).toBe(false);
  });

  it('stateful-planner-treasure-bound — an unpayable cost with Treasures out is null, not a budget halt', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 6; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', painland());
      for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
    });
    const cost = parseManaCost('{6}{W}{W}{W}{W}{W}').cost!;
    const before = JSON.stringify(ctx.state);
    expect(search(ctx, cost, true)).toEqual({ plan: null });
    expect(JSON.stringify(ctx.state)).toBe(before);
    // Payable costs still come out of the copying search, as before.
    for (const payable of ['{G}', '{3}{G}', '{W}{W}{W}'])
      expect(search(ctx, parseManaCost(payable).cost!, true)).not.toEqual({ plan: null });
  });
});

describe('tap-only source shapes', () => {
  it('stateful-planner-tap-only — a plain or dynamic {T} source is tap-only; riders and sacrifices are not', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', forest());
      spawn(c, 'P1', painland());
      spawn(c, 'P1', treasure());
    });
    const byName = (name: string) => {
      const perm = ctx.state.battlefield.find((p) => p.name === name)!;
      return manaSourcesFor(ctx, 'P1', true).filter((s) => s.cardId === perm.cardId);
    };
    expect(byName('Exotic Orchard').every(tapOnlySource)).toBe(true);
    expect(byName('Forest').every(tapOnlySource)).toBe(true);
    expect(byName('Test Painland').some(tapOnlySource)).toBe(false);
    expect(byName('Test Treasure').some(tapOnlySource)).toBe(false);
  });
});

describe('old and new planner agree', () => {
  it('stateful-planner-agree-orchard — Exotic Orchard with basics, every cost', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 3; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', dual());
      spawn(c, 'P1', orchard());
    });
    for (const cost of COSTS) agree(ctx, cost);
    expect(agree(ctx, '{W}{W}{U}')).toEqual({ plan: null });
    expect(agree(ctx, '{W}')).not.toEqual({ plan: null });
  });

  it('stateful-planner-agree-gated — a shut and an open Dragon gate', () => {
    const shut = board((c) => {
      for (let i = 0; i < 4; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', mox());
    });
    for (const cost of COSTS) agree(shut, cost);
    expect(agree(shut, '{B}')).toEqual({ plan: null });

    const open = board((c) => {
      for (let i = 0; i < 4; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', mox());
      spawn(c, 'P1', dragon());
    });
    for (const cost of COSTS) agree(open, cost);
    expect(agree(open, '{B}')).not.toEqual({ plan: null });
  });

  it('stateful-planner-agree-riders — a painland and a Treasure go to the copying search', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 2; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', painland());
      spawn(c, 'P1', treasure());
    });
    for (const cost of COSTS) agree(ctx, cost);
    for (const cost of COSTS) agree(ctx, cost, 5);
  });

  it('stateful-planner-agree-life — a life reservation and Phyrexian pips', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 2; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
    });
    for (const cost of COSTS) agree(ctx, cost, 3);
    playerById(ctx, 'P1').life = 2;
    for (const cost of COSTS) agree(ctx, cost, 3);
  });

  it('stateful-planner-agree-pool — mana already floating', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
    });
    playerById(ctx, 'P1').manaEntries.push({ symbol: 'U' }, { symbol: 'C' });
    for (const cost of COSTS) agree(ctx, cost);
  });
});

describe('shortest plan first', () => {
  /** The plan's activations, by name and symbol. */
  const steps = (ctx: GameContext, outcome: Outcome): string[] => {
    const plan = (outcome as { plan: { tapCardIds: string[]; produced: { symbol: string }[] } })
      .plan;
    return plan.tapCardIds.map(
      (cardId, i) =>
        `${ctx.state.battlefield.find((p) => p.cardId === cardId)!.name}:${plan.produced[i]!.symbol}`,
    );
  };

  it('stateful-planner-shortest — {B} from an Orchard and four Treasures sacrifices one Treasure', () => {
    // A depth-first search to full depth made U, W, W, W and then B: four Treasures for {B}.
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      for (let i = 0; i < 4; i++) spawn(c, 'P1', treasure());
    });
    expect(steps(ctx, agree(ctx, '{B}'))).toEqual(['Test Treasure:B']);
    expect(steps(ctx, agree(ctx, '{1}{B}'))).toEqual(['Exotic Orchard:U', 'Test Treasure:B']);
  });

  it('stateful-planner-deep-board — 36 Treasures pay {U} with one, where the search once went 32 deep and halted (fuzz-26)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      for (let i = 0; i < 36; i++) spawn(c, 'P1', treasure());
    });
    expect(steps(ctx, agree(ctx, '{U}'))).toEqual(['Exotic Orchard:U']);
    expect(steps(ctx, agree(ctx, '{B}'))).toEqual(['Test Treasure:B']);
  });
});

describe('Treasure boards', () => {
  it('stateful-planner-treasure-bound — seven Treasures cannot pay nine pips, and say so without a halt (fuzz-173)', () => {
    // A Treasure sacrifices only itself, so under the leaving premise it keeps the capacity bound.
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      for (let i = 0; i < 7; i++) spawn(c, 'P1', treasure());
    });
    expect(agree(ctx, '{4}{W}{U}{B}{R}{G}')).toEqual({ plan: null });
  });

  /** The plan's sources by name, and whether the static solve answered. */
  function solve(ctx: GameContext, manaCost: string) {
    const trace: { staticSolve?: boolean } = {};
    const outcome = search(ctx, parseManaCost(manaCost).cost!, true, 0, trace);
    const plan = 'plan' in outcome ? (outcome.plan as { tapCardIds: string[] } | null) : null;
    return {
      outcome,
      static: trace.staticSolve === true,
      names: plan?.tapCardIds.map((id) => ctx.state.battlefield.find((p) => p.cardId === id)!.name),
    };
  }

  it('stateful-planner-treasure-static — ten Treasures pay {4}{W}{U}{B}{R}{G} in one solve, where the search halted (fuzz-173)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', forest());
      for (let i = 0; i < 10; i++) spawn(c, 'P1', treasure());
    });
    const { static: wasStatic, names } = solve(ctx, '{4}{W}{U}{B}{R}{G}');
    expect(wasStatic).toBe(true);
    // Both lands, then the seven Treasures the other seven pips need: no Treasure to spare.
    expect(names!.filter((name) => name !== 'Test Treasure').sort()).toEqual([
      'Exotic Orchard',
      'Forest',
    ]);
    expect(names!.filter((name) => name === 'Test Treasure')).toHaveLength(7);
  });

  it('stateful-planner-treasure-many — 33 Treasures and an Orchard pay five colors and four more (fuzz-218)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      for (let i = 0; i < 33; i++) spawn(c, 'P1', treasure());
    });
    const { static: wasStatic, names } = solve(ctx, '{4}{W}{U}{B}{R}{G}');
    expect(wasStatic).toBe(true);
    expect(names).toHaveLength(9);
    expect(names).toContain('Exotic Orchard');
  });

  it('stateful-planner-treasure-keeps — a cast the lands can pay sacrifices no Treasure', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', forest());
      for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
    });
    expect(solve(ctx, '{G}').names).toEqual(['Forest']);
    expect(solve(ctx, '{U}').names).toEqual(['Exotic Orchard']);
    expect(solve(ctx, '{1}{G}').names!.sort()).toEqual(['Exotic Orchard', 'Forest']);
  });

  it('stateful-planner-treasure-departure — a static that reads an artifact count keeps a Treasure board on the search', () => {
    // "As long as you control three or fewer artifacts, lands you control have haste": it strips
    // nothing, so a leaving Treasure gives nothing back, but sacrificing one changes the count it
    // reads (`departuresCannotAddCapacity`). Main's bound refuses that board; so does the static solve.
    const treasures = (withStatic: boolean) =>
      board((c) => {
        spawn(c, 'P1', orchard());
        spawn(c, 'P1', forest());
        for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
        if (!withStatic) return;
        const counter = spawn(c, 'P1', artifact('Test Counter', 'Haste'));
        c.defs.set(counter.oracleId, {
          ...c.defs.get(counter.oracleId)!,
          staticEffects: [
            {
              affects: { kind: 'type', value: 'Land' },
              op: { layer: 6, addKeyword: 'haste' },
              condition: {
                kind: 'countPermanents',
                selector: { kind: 'type', value: 'Artifact' },
                scope: 'you',
                cmp: '<=',
                n: 3,
              },
            },
          ],
        } as never);
      });
    expect(solve(treasures(false), '{1}{G}{B}').static).toBe(true);
    expect(solve(treasures(true), '{1}{G}{B}').static).toBe(false);
  });

  it('stateful-planner-treasure-own-board — a source that reads the payer’s own board pays first, and proves no "no"', () => {
    // Reflecting Pool reads P1's own lands. Tapped before a Treasure leaves, it makes what it makes
    // now, so a plan is exact; a "no" goes back to the search, which tries it after a departure too.
    const pool = () =>
      land('Test Pool', '{T}: Add one mana of any type that a land you control could produce.');
    const withTreasure = board((c) => {
      spawn(c, 'P1', forest());
      spawn(c, 'P1', pool());
      spawn(c, 'P1', treasure());
    });
    expect(solve(withTreasure, '{G}{G}').static).toBe(true);
    expect(solve(withTreasure, '{G}{G}').names!.sort()).toEqual(['Forest', 'Test Pool']);
    expect(solve(withTreasure, '{G}{G}{W}{W}')).toMatchObject({
      static: false,
      outcome: { plan: null },
    });
  });

  const amber = () =>
    oracle({
      name: 'Mox Amber',
      typeLine: 'Legendary Artifact',
      manaCost: '{0}',
      cmc: 0,
      oracleText:
        '{T}: Add one mana of any color among legendary creatures and planeswalkers you control.',
      power: null,
      toughness: null,
    });

  it('stateful-planner-treasure-amber — {34} from forty Treasures beside a Mox Amber (league game repeat93-26)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', amber());
      spawn(
        c,
        'P1',
        oracle({
          name: 'Test Legend',
          typeLine: 'Legendary Creature — Elf',
          manaCost: '{G}',
          colors: ['G'],
        }),
      );
      for (let i = 0; i < 40; i++) spawn(c, 'P1', treasure());
    });
    const before = engineWork();
    const paid = solve(ctx, '{34}');
    expect(paid.names).toHaveLength(34);
    // The Mox costs nothing to use, so it goes before a thirty-fourth Treasure.
    expect(paid.names).toContain('Mox Amber');
    // The searches replay at most 32 activations: they spent 2,048 states and paid nothing.
    expect(engineWorkSince(before).manaPlannerStates).toBe(0);
    expect(solve(ctx, '{42}').outcome).toEqual({ plan: null });
  });

  it('stateful-planner-amber-order — the Mox is tapped before the legend it reads is sacrificed', () => {
    const ctx = board((c) => {
      const legend = spawn(
        c,
        'P1',
        oracle({
          name: 'Test Martyr',
          typeLine: 'Legendary Creature — Elf',
          manaCost: '{G}',
          colors: ['G'],
          oracleText: 'Sacrifice this creature: Add {R}.',
        }),
      );
      legend.summoningSick = false;
      spawn(c, 'P1', amber());
    });
    const spell = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Test Pair',
        typeLine: 'Creature — Elf',
        manaCost: '{R}{G}',
        power: '2',
        toughness: '2',
      }),
      'hand',
    );
    expect(solve(ctx, '{R}{G}').names).toEqual(['Mox Amber', 'Test Martyr']);
    const player = playerById(ctx, 'P1');
    const cast = computePriorityOptions(ctx, player).find(
      (action) => action.type === 'castSpell' && action.description.includes(spell.name),
    );
    pump(
      applyPriorityAction(ctx, player, cast!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
      () => undefined,
      { strict: true },
    );
    expect(ctx.state.stack.some((entry) => entry.description.includes(spell.name))).toBe(true);
    expect(ctx.state.battlefield.some((p) => p.name === 'Test Martyr')).toBe(false);
  });

  it('stateful-planner-by-hand — an ability no payment can activate leaves the bound alone (random deck 7393)', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 5; i++) spawn(c, 'P1', forest());
      for (let i = 0; i < 4; i++) spawn(c, 'P1', treasure());
      spawn(c, 'P1', orchard());
      const wall = spawn(
        c,
        'P1',
        oracle({
          name: 'Wall of Roots',
          typeLine: 'Creature — Plant Wall',
          manaCost: '{1}{G}',
          oracleText:
            'Defender\nPut a -0/-1 counter on this creature: Add {G}. Activate only once each turn.',
          power: '0',
          toughness: '5',
        }),
      );
      expect(c.defs.get(wall.oracleId)!.manaAbilities[0]!.manualOnly).toBe(true);
    });
    const before = engineWork();
    expect(solve(ctx, '{8}{G}{G}{G}').outcome).toEqual({ plan: null });
    expect(solve(ctx, '{8}{G}{G}').names).toHaveLength(10);
    expect(engineWorkSince(before).manaPlannerStates).toBe(0);
  });

  it('stateful-planner-delirium-keyword — a combat keyword that may start keeps the bound, haste does not', () => {
    const deliriumBoard = (keyword: string) =>
      board((c) => {
        for (let i = 0; i < 4; i++) spawn(c, 'P1', forest());
        for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
        spawn(c, 'P1', orchard());
        const swine = spawn(
          c,
          'P1',
          oracle({
            name: `Test ${keyword} Swine`,
            typeLine: 'Creature — Boar',
            oracleText: `Delirium — This creature has ${keyword} as long as there are four or more card types among cards in your graveyard.`,
            power: '6',
            toughness: '6',
          }),
        );
        expect(c.defs.get(swine.oracleId)!.staticEffects).toMatchObject([
          { op: { layer: 6, addKeyword: keyword } },
        ]);
      });
    for (const keyword of ['trample', 'first strike']) {
      const ctx = deliriumBoard(keyword);
      expect(solve(ctx, '{7}{G}{G}')).toMatchObject({ static: true, outcome: { plan: null } });
      expect(solve(ctx, '{6}{G}{G}').names).toHaveLength(8);
    }
    // Haste could let a creature tap for mana, so a departure that starts it is not ruled out.
    expect(solve(deliriumBoard('haste'), '{G}').static).toBe(false);
  });

  it('stateful-planner-treasure-cast — a real cast pays from the static plan and sacrifices only what it used', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', forest());
      for (let i = 0; i < 4; i++) spawn(c, 'P1', treasure());
    });
    const spell = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Test Rainbow',
        typeLine: 'Creature — Shapeshifter',
        manaCost: '{W}{U}{B}{G}',
        power: '2',
        toughness: '2',
      }),
      'hand',
    );
    const player = playerById(ctx, 'P1');
    const cast = computePriorityOptions(ctx, player).find(
      (action) => action.type === 'castSpell' && action.description.includes(spell.name),
    );
    expect(cast).toBeDefined();
    pump(
      applyPriorityAction(ctx, player, cast!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
      () => undefined,
      { strict: true },
    );
    expect(ctx.state.stack.some((entry) => entry.description.includes(spell.name))).toBe(true);
    // Forest makes G, the Orchard U or W, and two Treasures the rest.
    expect(ctx.state.battlefield.filter((p) => p.name === 'Test Treasure')).toHaveLength(2);
    expect(
      ctx.state.battlefield
        .filter((p) => p.name !== 'Test Treasure' && p.controllerId === 'P1')
        .every((p) => p.tapped),
    ).toBe(true);
    expect(player.manaEntries).toEqual([]);
  });

  it('stateful-planner-filter-static — a filter land joins the static solve (fuzz-131, fuzz-144)', () => {
    const cairns = () =>
      land('Test Cairns', '{T}: Add {C}.\n{B/R}, {T}: Add {B}{B}, {B}{R}, or {R}{R}.');
    const lands = (c: GameContext) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', plains());
      spawn(c, 'P1', swamp());
      spawn(c, 'P1', mountain());
      spawn(c, 'P1', cairns());
    };
    // Only the filter makes the second R: it is paid for and used.
    const ctx = board(lands);
    const { static: wasStatic, names } = solve(ctx, '{W}{B}{R}{R}');
    expect(wasStatic).toBe(true);
    expect(names).toContain('Test Cairns');
    expect(agree(ctx, '{W}{B}{R}{R}')).not.toEqual({ plan: null });
    // With Treasures too it stays one static solve, payable or not.
    const withTreasures = board((c) => {
      lands(c);
      for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
    });
    expect(solve(withTreasures, '{1}{W}{B}{R}{R}{G}').static).toBe(true);
    expect(agree(withTreasures, '{1}{W}{B}{R}{R}{G}')).not.toEqual({ plan: null });
    expect(agree(withTreasures, '{5}{W}{B}{R}{R}{G}')).toEqual({ plan: null });
  });
});

describe('restricted mana with a filter source', () => {
  it('stateful-planner-restricted-filter — a creature-only source and a Signet together stay on the search (Codex review)', () => {
    // Ancient Ziggurat's mana pays only for creature spells, and a Signet needs {1} first:
    // {2}{U}{U} takes Wastes into the Signet for G and U, the Forest for G, the Ziggurat for U.
    // `planPayment`'s mana-costing pass sets restricted mana aside, so a static solve said no.
    const ctx = board((c) => {
      spawn(c, 'P1', land('Test Wastes', '{T}: Add {C}.'));
      spawn(c, 'P1', forest());
      spawn(
        c,
        'P1',
        land(
          'Test Ziggurat',
          '{T}: Add one mana of any color. Spend this mana only to cast a creature spell.',
        ),
      );
      spawn(c, 'P1', artifact('Test Signet', '{1}, {T}: Add {G}{U}.'));
    });
    const creature = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Test Drake',
        typeLine: 'Creature — Drake',
        manaCost: '{2}{U}{U}',
        power: '3',
        toughness: '3',
      }),
      'hand',
    );
    const trace: { staticSolve?: boolean } = {};
    const plan = searchPayment(
      ctx,
      playerById(ctx, 'P1'),
      parseManaCost('{2}{U}{U}').cost!,
      allowanceFor(ctx, 'P1', {
        kind: 'castSpell',
        oracleId: creature.oracleId,
        isCommander: false,
      }),
      (context, payer) => manaSourcesFor(context, payer.id, true),
      new Set(),
      0,
      0,
      true,
      trace,
    );
    expect(trace.staticSolve).not.toBe(true);
    expect(plan).not.toBeNull();
    expect(
      plan!.tapCardIds.map((id) => ctx.state.battlefield.find((p) => p.cardId === id)!.name).sort(),
    ).toEqual(['Forest', 'Test Signet', 'Test Wastes', 'Test Ziggurat']);
  });
});

describe('a counted amount', () => {
  const brigid = () =>
    oracle({
      name: 'Test Brigid',
      typeLine: 'Legendary Creature — Kithkin Druid',
      manaCost: '{1}{G}{W}',
      power: '2',
      toughness: '3',
      oracleText: '{T}: Add X {G} or X {W}, where X is the number of other creatures you control.',
    });
  /** Fuzz-200's board: Brigid, Fellwar Stones that make every color, three Plains. */
  function brigidBoard(tapped: boolean) {
    return board((c) => {
      for (const make of [swamp, mountain, forest]) spawn(c, 'P2', make());
      spawn(c, 'P1', brigid()).tapped = tapped;
      for (let i = 0; i < 2; i++) spawn(c, 'P1', bear());
      // Distinct names, so no two are interchangeable and the search must try each.
      for (let i = 0; i < 7; i++)
        spawn(
          c,
          'P1',
          artifact(
            `Test Stone ${i}`,
            '{T}: Add one mana of any color that a land an opponent controls could produce.',
          ),
        );
      for (let i = 0; i < 3; i++) spawn(c, 'P1', plains());
    });
  }

  it('stateful-planner-counted-bound — "X is the number of other creatures" keeps the bound, and an unpayable cast says so (fuzz-200)', () => {
    const ctx = brigidBoard(true);
    const legacy = search(ctx, parseManaCost('{9}{W}{G}{G}').cost!, false);
    expect('error' in legacy && legacy.error).toContain('budget exceeded');
    expect(search(ctx, parseManaCost('{9}{W}{G}{G}').cost!, true)).toEqual({ plan: null });
  }, 30_000);

  it('stateful-planner-counted-pays — untapped, Brigid adds her two and the cast is paid', () => {
    const ctx = brigidBoard(false);
    const outcome = agree(ctx, '{9}{W}{G}{G}');
    expect(outcome).not.toEqual({ plan: null });
    expect('error' in outcome).toBe(false);
  });

  /** Fuzz-1024's board: Brigid's count (two) beside a Treasure, ten other mana, thirteen in all. */
  function brigidWithTreasure() {
    const ctx = brigidBoard(false);
    spawn(ctx, 'P1', treasure());
    return ctx;
  }

  it('stateful-planner-counted-treasure — a Treasure beside a counted amount keeps the bound (fuzz-1024)', () => {
    const ctx = brigidWithTreasure();
    const cost = parseManaCost('{13}{W}').cost!;
    const legacy = search(ctx, cost, false);
    expect('error' in legacy && legacy.error).toContain('budget exceeded');
    expect(search(ctx, cost, true)).toEqual({ plan: null });
  }, 30_000);

  it('stateful-planner-counted-treasure-pays — the same board still pays for exactly what it can make', () => {
    const outcome = search(brigidWithTreasure(), parseManaCost('{12}{W}').cost!, true);
    expect('error' in outcome).toBe(false);
    expect(outcome).not.toEqual({ plan: null });
  });

  const axe = () =>
    oracle({
      name: 'Test Axe',
      typeLine: 'Artifact — Equipment',
      manaCost: '{2}',
      oracleText: 'Equipped creature gets +1/+1 for each Equipment you control.\nEquip {2}',
      power: null,
      toughness: null,
    });

  it('stateful-planner-block-rule — "can\'t be blocked by more than one creature" at the table keeps the bound (random deck 2179)', () => {
    const ctx = brigidWithTreasure();
    spawn(
      ctx,
      'P2',
      oracle({
        name: 'Test Battlehorns',
        typeLine: 'Artifact — Equipment',
        manaCost: '{2}',
        oracleText:
          "Equipped creature has trample and can't be blocked by more than one creature.\nEquip {1}",
        power: null,
        toughness: null,
      }),
    );
    expect(search(ctx, parseManaCost('{13}{W}').cost!, true)).toEqual({ plan: null });
    expect(search(ctx, parseManaCost('{12}{W}').cost!, true)).not.toEqual({ plan: null });
  }, 30_000);

  it('stateful-planner-counted-power — a bonus that counts Equipment keeps the bound of a count that reads no power (random deck 2208)', () => {
    const ctx = brigidWithTreasure();
    spawn(ctx, 'P2', axe());
    expect(search(ctx, parseManaCost('{13}{W}').cost!, true)).toEqual({ plan: null });
    expect(search(ctx, parseManaCost('{12}{W}').cost!, true)).not.toEqual({ plan: null });
  }, 30_000);

  const background = () =>
    oracle({
      name: 'Test Background',
      typeLine: 'Legendary Enchantment — Background',
      manaCost: '{B}',
      oracleText: 'Commander creatures you own get +3/+3 and have flying.',
      power: null,
      toughness: null,
    });

  it('stateful-planner-background — "commander creatures you own" at the table keeps the bound (random deck 2784)', () => {
    const ctx = brigidWithTreasure();
    spawn(ctx, 'P2', background());
    expect(search(ctx, parseManaCost('{13}{W}').cost!, true)).toEqual({ plan: null });
    expect(search(ctx, parseManaCost('{12}{W}').cost!, true)).not.toEqual({ plan: null });
  }, 30_000);

  it('stateful-planner-background-agrees — on a small board both searches agree on every cost', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', treasure());
      spawn(c, 'P1', plains());
      spawn(c, 'P1', background());
    });
    for (const cost of [...COSTS, '{2}{W}', '{3}', '{4}', '{1}{G}{W}']) agree(ctx, cost);
  });

  const enchantment = (name: string, oracleText: string) =>
    oracle({
      name,
      typeLine: 'Enchantment',
      manaCost: '{3}{W}',
      oracleText,
      power: null,
      toughness: null,
    });
  // Bans every ability but mana abilities (the wording of Faith's Fetters, without an Aura's host).
  const fetters = () =>
    enchantment(
      'Test Fetters',
      "Activated abilities of creatures can't be activated unless they're mana abilities.",
    );
  const wurm = () =>
    oracle({
      name: 'Metamorphic Wurm',
      typeLine: 'Creature — Elephant Wurm',
      manaCost: '{3}{G}{G}',
      power: '3',
      toughness: '3',
      oracleText:
        'Threshold — This creature gets +4/+4 as long as there are seven or more cards in your graveyard.',
    });
  // "{T}: Put a charge counter on this artifact. Add X mana ...": each activation raises its own X.
  const autogenerator = () =>
    artifact(
      'Empowered Autogenerator',
      'This artifact enters tapped.\n{T}: Put a charge counter on this artifact. Add X mana of any one color, where X is the number of charge counters on this artifact.',
    );
  const relic = () =>
    artifact(
      'Relic of Legends',
      '{T}: Add one mana of any color.\nTap an untapped legendary creature you control: Add one mana of any color.',
    );

  it('stateful-planner-spares-mana-abilities — a ban that spares mana abilities keeps the bound (random deck 2972)', () => {
    const ctx = brigidWithTreasure();
    spawn(ctx, 'P2', fetters());
    expect(ctx.state.battlefield.some((p) => p.name === 'Test Fetters')).toBe(true);
    expect(search(ctx, parseManaCost('{13}{W}').cost!, true)).toEqual({ plan: null });
    expect(search(ctx, parseManaCost('{12}{W}').cost!, true)).not.toEqual({ plan: null });
  }, 30_000);

  it('stateful-planner-threshold — a graveyard count is fixed for a payment that only taps (random deck 2979)', () => {
    const definitions = (ctx: GameContext) => [...ctx.defs.values()];
    const ctx = board((c) => void spawn(c, 'P1', wurm()));
    expect(characteristicsFixedDuringPayment(definitions(ctx))).toBe(true);
    // Only a permanent that leaves moves it, and a gate may read the power that gives.
    expect(departuresCannotAddCapacity(definitions(ctx), true)).toBe(false);
    expect(leavingPermanentsKeepProduction(definitions(ctx), true)).toBe(false);
  });

  it('stateful-planner-autogenerator — a counter its own rider adds keeps the bound (random deck 3017)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', island());
      spawn(c, 'P1', relic());
      const generator = spawn(c, 'P1', autogenerator());
      generator.tapped = true;
      const legend = spawn(
        c,
        'P1',
        oracle({
          name: 'Test Legend',
          typeLine: 'Legendary Creature — Human',
          manaCost: '{1}{W}',
          power: '2',
          toughness: '2',
        }),
      );
      legend.tapped = false;
    });
    expect(search(ctx, parseManaCost('{3}{W}').cost!, true)).toEqual({ plan: null });
    expect(search(ctx, parseManaCost('{2}{W}').cost!, true)).not.toEqual({ plan: null });
  });

  it.each([
    [0, '{2}{W}', '{3}{W}'],
    // At 20 counters the Elevator's gate is open, and it makes 20 of one color.
    [20, '{21}{W}', '{23}{W}'],
  ])(
    'stateful-planner-elevator — a gate on its own counters keeps the bound, at %i counters (random deck 3657)',
    (counters, payable, tooMuch) => {
      const ctx = board((c) => {
        spawn(c, 'P1', island());
        spawn(c, 'P1', relic());
        const elevator = spawn(
          c,
          'P1',
          oracle({
            name: 'The Eternity Elevator',
            typeLine: 'Legendary Artifact — Spacecraft',
            manaCost: '{5}',
            oracleText:
              '{T}: Add {C}{C}{C}.\nStation (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery.)\n20+ | {T}: Add X mana of any one color, where X is the number of charge counters on The Eternity Elevator.',
          }),
        );
        if (counters > 0) elevator.counters = { charge: counters };
        else elevator.tapped = true;
        spawn(
          c,
          'P1',
          oracle({
            name: 'Test Legend',
            typeLine: 'Legendary Creature — Human',
            manaCost: '{1}{W}',
            power: '2',
            toughness: '2',
          }),
        );
      });
      expect(search(ctx, parseManaCost(tooMuch).cost!, true)).toEqual({ plan: null });
      expect(search(ctx, parseManaCost(payable).cost!, true)).not.toEqual({ plan: null });
    },
  );

  it('stateful-planner-weather-maker — counters a source removes from itself keep the bound (random deck 3826)', () => {
    const maker = () =>
      artifact(
        'Weather Maker',
        '{T}: Add one mana of any color.\n{T}, Remove two charge counters from this artifact: Add {C}{C}.',
      );
    const treasures = (count: number, counters: number) =>
      board((c) => {
        const perm = spawn(c, 'P1', maker());
        if (counters > 0) perm.counters = { charge: counters };
        for (let i = 0; i < count; i++) spawn(c, 'P1', treasure());
      });
    const before = engineWork();
    expect(search(treasures(4, 0), parseManaCost('{6}').cost!, true)).toEqual({ plan: null });
    expect(engineWorkSince(before).manaPlannerStates).toBeLessThan(20);
    // Both searches agree on small boards, with and without the counters to spend.
    for (const counters of [0, 1, 2, 4])
      for (const cost of ['{2}{U}', '{3}', '{4}', '{5}', '{2}{U}{B}']) {
        const [now, was] = [true, false].map((current) =>
          search(treasures(2, counters), parseManaCost(cost).cost!, current),
        );
        expect([counters, cost, 'plan' in now! && now.plan !== null]).toEqual([
          counters,
          cost,
          'plan' in was! && was.plan !== null,
        ]);
      }
  }, 30_000);

  const refractor = () =>
    artifact(
      'Energy Refractor',
      'When this artifact enters, draw a card.\n{2}: Add one mana of any color.',
    );

  it('stateful-planner-converter — "{2}: Add one mana of any color" adds nothing to the bound (random deck 3331)', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 9; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', refractor());
    });
    const started = performance.now();
    // Ten mana: too many pips, then a color only the Refractor makes, at two mana for each.
    expect(search(ctx, parseManaCost('{11}').cost!, true)).toEqual({ plan: null });
    expect(search(ctx, parseManaCost('{6}{B}{B}{B}').cost!, true)).toEqual({ plan: null });
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 30_000);

  it('stateful-planner-converter-any-color — mana spent as any color needs no converter', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 4; i++) spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', refractor());
    });
    const cost = parseManaCost('{4}{B}').cost!;
    // Five mana: {B} through the Refractor would lose one, but this spell takes the {G} itself.
    expect(search(ctx, cost, true)).toEqual({ plan: null });
    expect(search(ctx, { ...cost, spendAsAnyColor: true }, true)).not.toEqual({ plan: null });
  });

  it('stateful-planner-converter-agrees — both searches agree beside a converter', () => {
    const boards = [
      (c: GameContext) => {
        for (let i = 0; i < 4; i++) spawn(c, 'P1', forest());
      },
      (c: GameContext) => {
        spawn(c, 'P1', orchard());
        spawn(c, 'P1', treasure());
        for (let i = 0; i < 2; i++) spawn(c, 'P1', plains());
      },
    ];
    for (const lands of boards) {
      const ctx = board((c) => {
        lands(c);
        spawn(c, 'P1', refractor());
      });
      for (const cost of [
        ...COSTS,
        '{4}',
        '{5}',
        '{B}{B}',
        '{2}{B}',
        '{3}{B}',
        '{G}{G}{B}',
        '{B}{R}',
      ])
        agree(ctx, cost);
    }
  }, 30_000);

  it('stateful-planner-new-bounds-agree — on small boards both searches agree on every cost', () => {
    for (const extra of [fetters, wurm, autogenerator]) {
      const ctx = board((c) => {
        spawn(c, 'P1', orchard());
        spawn(c, 'P1', treasure());
        spawn(c, 'P1', plains());
        const added = spawn(c, 'P1', extra());
        added.tapped = false;
        added.counters['charge'] = 1;
      });
      for (const cost of [...COSTS, '{2}{W}', '{3}', '{4}', '{5}', '{1}{G}{W}']) agree(ctx, cost);
    }
  });

  it('stateful-planner-counted-power-agrees — on a small board both searches agree on every cost', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', brigid());
      spawn(c, 'P1', bear());
      spawn(c, 'P1', treasure());
      spawn(c, 'P1', plains());
      spawn(c, 'P2', axe());
    });
    for (const cost of [...COSTS, '{2}{W}', '{3}', '{4}', '{1}{G}{W}']) agree(ctx, cost);
  });
});

describe('the static solve, widened (#46)', () => {
  function staticOf(
    ctx: GameContext,
    manaCost: string,
    lifeReserved = 0,
    sourcesFor = (context: GameContext, payer: { id: string }) =>
      manaSourcesFor(context, payer.id as 'P1', true),
  ) {
    const trace: { staticSolve?: boolean } = {};
    const player = playerById(ctx, 'P1');
    const plan = searchPayment(
      ctx,
      player,
      parseManaCost(manaCost).cost!,
      allowanceFor(ctx, 'P1', { kind: 'castSpell', oracleId: 'none', isCommander: false }),
      sourcesFor,
      new Set(),
      lifeReserved,
      0,
      true,
      trace,
    );
    return { plan, static: trace.staticSolve === true };
  }

  it('stateful-planner-static-pain — a painland rides along when no life is reserved, and keeps the search when it is (fuzz-131, fuzz-144)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', painland());
      for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
    });
    const free = staticOf(ctx, '{G}{U}');
    expect(free.static).toBe(true);
    expect(free.plan).not.toBeNull();
    expect(staticOf(ctx, '{G}{U}', 5).static).toBe(false);
    expect(staticOf(ctx, '{G}{W/P}').static).toBe(false);
  });

  it('stateful-planner-static-convoke — convoke creatures join the static solve (fuzz-200)', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', forest());
      for (let i = 0; i < 2; i++) spawn(c, 'P1', bear());
    });
    const withConvoke = (context: GameContext, payer: { id: string }) => [
      ...manaSourcesFor(context, payer.id as 'P1', true),
      ...convokeSourcesFor(context, payer.id as 'P1'),
    ];
    // The fixture bears are colorless: each convokes for one generic.
    const paid = staticOf(ctx, '{2}{G}{U}', 0, withConvoke);
    expect(paid.static).toBe(true);
    expect(paid.plan).not.toBeNull();
    expect(staticOf(ctx, '{3}{G}{U}', 0, withConvoke).plan).toBeNull();
    expect(staticOf(ctx, '{1}{G}{G}', 0, withConvoke).plan).toBeNull();
  });

  it('stateful-planner-static-conditional — "two mana instead if you control a 4-power creature" keeps the bound (fuzz-169, fuzz-173, fuzz-185)', () => {
    const caryatid = () =>
      oracle({
        name: 'Test Caryatid',
        typeLine: 'Creature — Plant',
        manaCost: '{1}{G}',
        power: '0',
        toughness: '2',
        oracleText:
          '{T}: Add one mana of any color. If you control a creature with power 4 or greater, add two mana of any one color instead.',
      });
    const giant = () =>
      oracle({
        name: 'Test Giant',
        typeLine: 'Creature — Giant',
        manaCost: '{4}',
        power: '4',
        toughness: '4',
      });
    const ctx = board((c) => {
      for (const make of [swamp, mountain, forest]) spawn(c, 'P2', make());
      spawn(c, 'P1', caryatid()).tapped = true;
      spawn(c, 'P1', giant());
      for (let i = 0; i < 7; i++)
        spawn(
          c,
          'P1',
          artifact(
            `Test Stone ${i}`,
            '{T}: Add one mana of any color that a land an opponent controls could produce.',
          ),
        );
      for (let i = 0; i < 3; i++) spawn(c, 'P1', plains());
    });
    const legacy = search(ctx, parseManaCost('{9}{W}{G}{G}').cost!, false);
    expect('error' in legacy && legacy.error).toContain('budget exceeded');
    expect(staticOf(ctx, '{9}{W}{G}{G}').plan).toBeNull();
    // Untapped, she makes two of one color: the bound counts her at that.
    const untapped = board((c) => {
      spawn(c, 'P1', caryatid());
      spawn(c, 'P1', giant());
      spawn(c, 'P1', orchard());
    });
    expect(staticOf(untapped, '{G}{G}{U}').plan).not.toBeNull();
    expect(staticOf(untapped, '{G}{G}{G}{U}').plan).toBeNull();
  }, 30_000);
});

describe('interchangeable permanents', () => {
  /** P1's Treasures on a fresh board, and the classes the planner puts them in. */
  function classes(edit?: (ctx: GameContext, treasures: string[]) => void) {
    const ctx = board((c) => {
      for (let i = 0; i < 3; i++) spawn(c, 'P1', treasure());
    });
    const ids = ctx.state.battlefield
      .filter((p) => p.name === 'Test Treasure')
      .map((p) => p.cardId);
    edit?.(ctx, ids);
    const byCard = interchangeablePermanents(ctx, ids);
    return ids.map((id) => byCard.get(id) ?? null);
  }

  it('stateful-planner-interchangeable — identical, unreferenced Treasures share a class', () => {
    const [a, b, c] = classes();
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('stateful-planner-not-interchangeable — a counter or a reference keeps a Treasure apart', () => {
    const withCounter = classes((ctx, ids) => {
      ctx.state.battlefield.find((p) => p.cardId === ids[1])!.counters['charge'] = 1;
    });
    expect(withCounter[1]).not.toBe(withCounter[0]);
    expect(withCounter[2]).toBe(withCounter[0]);

    // An effect that names the third Treasure: anything could read that one in particular.
    const referenced = classes((ctx, ids) => {
      ctx.state.effects.push({
        id: 'eff-test',
        sourceId: 'test',
        description: 'names one Treasure',
        targetCardIds: [ids[2]!],
        kind: 'grantKeyword',
        keyword: 'hexproof',
        timestamp: ctx.state.nextTimestamp++,
      } as never);
    });
    expect(referenced[2]).toBeNull();
    expect(referenced[1]).toBe(referenced[0]);
  });
});

describe('a tap that changes other sources', () => {
  /**
   * Found in review: artifact A taps for {G}, and while A is untapped lands P1 controls lose all
   * abilities. Tapping A for {G} gives the Island back its {U}, so {G}{U} is payable. A gated
   * source routes the payment through the stateful planner, and the bound must not count only
   * what is available before any tap.
   */
  function suppressorBoard(gated: boolean): GameContext {
    return board((c) => {
      spawn(c, 'P1', island());
      spawn(c, 'P1', plains());
      const suppressor = spawn(c, 'P1', artifact('Suppressor', '{T}: Add {G}.'));
      c.defs.set(suppressor.oracleId, {
        ...c.defs.get(suppressor.oracleId)!,
        staticEffects: [
          {
            affects: {
              kind: 'allOf',
              of: [
                { kind: 'type', value: 'Land' },
                { kind: 'controller', who: 'you' },
              ],
            },
            op: { layer: 6, loseAllAbilities: true },
            condition: { kind: 'isUntapped' },
          },
        ],
      });
      spawn(c, 'P1', gated ? mox() : orchard());
      if (!gated) return;
      const moxPerm = c.state.battlefield.find((p) => p.name === 'Gated Mox')!;
      const def = c.defs.get(moxPerm.oracleId)!;
      c.defs.set(moxPerm.oracleId, {
        ...def,
        manaAbilities: def.manaAbilities.map((ability) => ({
          ...ability,
          units: [],
          dynamic: 'opponentLandColors' as const,
        })),
      });
    });
  }

  for (const gated of [true, false])
    it(`stateful-planner-tap-restores-abilities${gated ? '-gated' : ''} — the payment taps A, then the Island`, () => {
      const ctx = suppressorBoard(gated);
      const outcome = search(ctx, parseManaCost('{G}{U}').cost!, true);
      expect('plan' in outcome && outcome.plan).toBeTruthy();
      const plan = (outcome as { plan: { tapCardIds: string[] } }).plan;
      const names = plan.tapCardIds.map(
        (cardId) => ctx.state.battlefield.find((p) => p.cardId === cardId)!.name,
      );
      expect(names).toEqual(['Suppressor', 'Island']);
    });
});

describe('a damage rider that opens a gate', () => {
  /**
   * Found in review: at 10 life, a 13/13 that gets -X/-X for its controller's life total is 3/3.
   * A land taps for {G} and deals 1 damage, making it 4/4, which opens a {U} source gated on a
   * creature with power 4 or more; Exotic Orchard makes the other {U}. {G}{U}{U} is payable only
   * through that order.
   */
  it('stateful-planner-life-opens-gate — the payment taps the painland, then the gated source', () => {
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', land('Pain Forest', '{T}: Add {G}. This land deals 1 damage to you.'));
      const shadow = spawn(
        c,
        'P1',
        oracle({
          name: 'Shadow',
          typeLine: 'Creature — Avatar',
          manaCost: '{B}',
          power: '13',
          toughness: '13',
        }),
      );
      c.defs.set(shadow.oracleId, {
        ...c.defs.get(shadow.oracleId)!,
        staticEffects: [
          {
            affects: { kind: 'self' },
            op: {
              layer: 7,
              sublayer: 'd',
              power: { kind: 'negate', of: { kind: 'lifeTotal' } },
              toughness: { kind: 'negate', of: { kind: 'lifeTotal' } },
            },
          },
        ],
      });
      const gate = spawn(c, 'P1', artifact('Power Gate', '{T}: Add {U}.'));
      c.defs.set(gate.oracleId, {
        ...c.defs.get(gate.oracleId)!,
        manaAbilities: [
          {
            units: [['U']],
            condition: {
              kind: 'countPermanents',
              selector: {
                kind: 'allOf',
                of: [
                  { kind: 'type', value: 'Creature' },
                  { kind: 'powerAtLeast', n: 4 },
                ],
              },
              scope: 'you',
              cmp: '>=',
              n: 1,
            },
          },
        ],
      });
    });
    playerById(ctx, 'P1').life = 10;
    const outcome = search(ctx, parseManaCost('{G}{U}{U}').cost!, true);
    expect(JSON.stringify(outcome)).toBe(
      JSON.stringify(search(ctx, parseManaCost('{G}{U}{U}').cost!, false)),
    );
    expect('plan' in outcome && outcome.plan).toBeTruthy();
  });
});

describe('sacrifice mana sources', () => {
  /**
   * Found in the bot league (seeds league-0, -7, -15, -17): a player with a source whose symbols
   * depend on the board (Exotic Orchard, Fellwar Stone, Mox Amber) and a "sacrifice a creature: add
   * mana" source (Ashnod's Altar, Phyrexian Altar) made the planner skip the Altar, fail to find a
   * payment, and halt the whole game with an unmodeled-mana-payment error. That happened for a
   * cast that no creature could pay for just as for one only a sacrifice could.
   */
  const altar = () => artifact("Ashnod's Altar", 'Sacrifice a creature: Add {C}{C}.');
  const fodder = (name: string) =>
    oracle({ name, typeLine: 'Creature — Human', manaCost: '{1}', power: '1', toughness: '1' });
  it('stateful-planner-sacrifice-sooner — a cost only the Altar completes skips the search without it (random deck 3401)', () => {
    const ctx = board((c) => {
      for (let i = 0; i < 6; i++) spawn(c, 'P1', island());
      spawn(
        c,
        'P1',
        artifact(
          'Nyx Lotus',
          'This artifact enters tapped.\n{T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color.',
        ),
      ).tapped = false;
      spawn(c, 'P1', altar());
      spawn(c, 'P1', fodder('Fodder A'));
      spawn(c, 'P1', fodder('Fodder B'));
    });
    const before = engineWork();
    // Six Islands make six, so the Altar has to join in.
    const outcome = search(ctx, parseManaCost('{7}{U}').cost!, true);
    // One creature is enough, so the other stays.
    expect(names(ctx, outcome).filter((name) => name === "Ashnod's Altar")).toHaveLength(1);
    // It was 64 states and more: every set of the Islands, then the answer.
    expect(engineWorkSince(before).manaPlannerStates).toBeLessThan(40);
    expect(search(ctx, parseManaCost('{10}{U}').cost!, true)).toEqual({ plan: null });
  });
  const names = (ctx: GameContext, outcome: Outcome): string[] =>
    (outcome as { plan: { tapCardIds: string[] } }).plan.tapCardIds.map(
      (cardId) => ctx.state.battlefield.find((p) => p.cardId === cardId)!.name,
    );

  function altarBoard(creatures: number, extra?: (c: GameContext) => void): GameContext {
    return board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', altar());
      for (let i = 0; i < creatures; i++) spawn(c, 'P1', fodder(`Fodder ${i + 1}`));
      extra?.(c);
    });
  }

  it('stateful-planner-sacrifice-unpayable — a cast no sacrifice can pay for is unpayable, not a halt', () => {
    // One creature gives the Altar one activation: {C}{C} and the Orchard's one mana make three.
    const ctx = altarBoard(1);
    expect(agree(ctx, '{W}{4}')).toEqual({ plan: null });
    // Enough mana, wrong colors: the Altar and the Orchard make no {B}.
    expect(agree(ctx, '{B}')).toEqual({ plan: null });
    // Each creature is one more activation, so the same cost becomes payable.
    expect(agree(altarBoard(2), '{W}{4}')).not.toEqual({ plan: null });
    // The Orchard makes one mana, not both of {W}{U}, however many creatures the Altar has.
    expect(agree(altarBoard(5), '{W}{U}')).toEqual({ plan: null });
  });

  it('stateful-planner-mana-only-repeats — an ability paid only with mana can fire again and again', () => {
    // Review finding: counting a mana-only cost as fixed capacity let the bound see one activation
    // of a source that can be activated twice from floating mana, and rule out a legal payment.
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', artifact('Test Converter', '{1}: Add {W}.'));
    });
    const player = playerById(ctx, 'P1');
    for (let i = 0; i < 4; i++) player.manaEntries.push({ symbol: 'C' });
    // {W}{W}{W}: the Orchard makes one W, so the Converter must fire twice. The plan is exactly
    // those three activations (the shortest), where a depth-first order once also tapped the
    // Orchard for a U nothing spent.
    const outcome = agree(ctx, '{W}{W}{W}');
    expect(outcome).not.toEqual({ plan: null });
    const tapped = (outcome as { plan: { tapCardIds: string[] } }).plan.tapCardIds.map(
      (cardId) => ctx.state.battlefield.find((p) => p.cardId === cardId)!.name,
    );
    expect(tapped).toEqual(['Exotic Orchard', 'Test Converter', 'Test Converter']);
  });

  it('stateful-planner-sacrifice-payable — a cast only a sacrifice can pay for is found, victim unpinned', () => {
    const ctx = altarBoard(3);
    const outcome = agree(ctx, '{W}{2}');
    expect(outcome).not.toEqual({ plan: null });
    expect(names(ctx, outcome)).toEqual(['Exotic Orchard', "Ashnod's Altar"]);
    const plan = (
      outcome as {
        plan: {
          tapSources: { costs: { kind: string; onlyCardId?: string }[]; sacrifices?: string[][] }[];
        };
      }
    ).plan;
    const altarSource = plan.tapSources.find((source) =>
      source.costs.some((cost) => cost.kind === 'sacrificeOther'),
    )!;
    // Who is sacrificed is the player's choice: the plan names no victim and offers all three.
    expect(altarSource.costs.some((cost) => cost.onlyCardId !== undefined)).toBe(false);
    expect(altarSource.sacrifices?.map((group) => group.length)).toEqual([3]);
  });

  it('stateful-planner-sacrifice-last-resort — a cast the lands can pay never sacrifices anything', () => {
    const withAltar = board((c) => {
      spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
      spawn(c, 'P1', altar());
      spawn(c, 'P1', fodder('Fodder 1'));
    });
    const without = board((c) => {
      spawn(c, 'P1', forest());
      spawn(c, 'P1', orchard());
    });
    const [a, b] = [agree(withAltar, '{G}'), agree(without, '{G}')];
    expect(names(withAltar, a)).not.toContain("Ashnod's Altar");
    // The Altar and its creature change nothing about how this cast was already paid.
    expect(names(withAltar, a)).toEqual(names(without, b));
  });

  it('stateful-planner-sacrifice-opponents-ban — your own Grand Abolisher does not halt the Altar (league-46)', () => {
    // It bars only opponents' abilities, so sacrificing it gives none of your own sources back.
    const abolisher = (c: GameContext) =>
      spawn(
        c,
        'P1',
        oracle({
          name: 'Grand Abolisher',
          typeLine: 'Creature — Human Cleric',
          manaCost: '{W}{W}',
          power: '2',
          toughness: '2',
          oracleText:
            "During your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments.",
        }),
      );
    // The Abolisher itself is the one creature: {C}{C} and the Orchard's mana make three.
    expect(agree(altarBoard(0, abolisher), '{B}')).toEqual({ plan: null });
    expect(agree(altarBoard(0, abolisher), '{W}{4}')).toEqual({ plan: null });
    const ctx = altarBoard(0, abolisher);
    expect(names(ctx, agree(ctx, '{W}{2}'))).toEqual(['Exotic Orchard', "Ashnod's Altar"]);
  });

  it('stateful-planner-sacrifice-sleeping-god — a God that is not a creature does not halt the Altar (league b21-20)', () => {
    const god = (devotion: string) => (c: GameContext) =>
      spawn(
        c,
        'P1',
        oracle({
          name: 'Xenagos, God of Revels',
          typeLine: 'Legendary Enchantment Creature — God',
          manaCost: devotion,
          power: '6',
          toughness: '5',
          oracleText:
            "Indestructible\nAs long as your devotion to red and green is less than seven, Xenagos isn't a creature.\nAt the beginning of combat on your turn, another target creature you control gains haste and gets +X/+X until end of turn, where X is that creature's power.",
        }),
      );
    // Asleep at devotion 2: no sacrifice can raise it, so {B} is unpayable, and only the one
    // Fodder can feed the Altar.
    const asleep = god('{3}{R}{G}');
    expect(agree(altarBoard(1, asleep), '{B}')).toEqual({ plan: null });
    expect(agree(altarBoard(1, asleep), '{W}{4}')).toEqual({ plan: null });
    const ctx = altarBoard(1, asleep);
    const outcome = agree(ctx, '{W}{2}');
    expect(names(ctx, outcome)).toEqual(['Exotic Orchard', "Ashnod's Altar"]);
    const { tapSources } = (outcome as { plan: { tapSources: { sacrifices?: string[][] }[] } })
      .plan;
    expect(tapSources.flatMap((source) => source.sacrifices ?? []).map((g) => g.length)).toEqual([
      1,
    ]);
    // Awake at devotion 7, a departure could put it to sleep, so that board still halts.
    const awake = agree(altarBoard(1, god('{R}{R}{R}{R}{G}{G}{G}')), '{B}');
    expect((awake as { error: string }).error).toMatch(/Unmodeled card "mana payment"/);
  });

  it("stateful-planner-sacrifice-opponents-aura — an opponent's Darksteel Mutation does not halt the Altar (league b22-8)", () => {
    const mutated = (controller: 'P1' | 'P2') => (c: GameContext) => {
      const host = spawn(
        c,
        'P1',
        oracle({
          name: 'Llanowar Elves',
          typeLine: 'Creature — Elf Druid',
          manaCost: '{G}',
          power: '1',
          toughness: '1',
          oracleText: '{T}: Add {G}.',
        }),
      );
      spawn(
        c,
        controller,
        oracle({
          name: 'Darksteel Mutation',
          typeLine: 'Enchantment — Aura',
          manaCost: '{1}{W}',
          power: null,
          toughness: null,
          oracleText:
            'Enchant creature\nEnchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.',
        }),
      ).attachedTo = host.id;
    };
    // You cannot sacrifice their Aura, so the Elves never make mana again: they are only fodder.
    expect(agree(altarBoard(0, mutated('P2')), '{B}')).toEqual({ plan: null });
    expect(agree(altarBoard(0, mutated('P2')), '{W}{4}')).toEqual({ plan: null });
    const ctx = altarBoard(0, mutated('P2'));
    expect(names(ctx, agree(ctx, '{W}{2}'))).toEqual(['Exotic Orchard', "Ashnod's Altar"]);
    // Nor can Ashnod's Altar take your own Aura: it sacrifices only creatures.
    expect(agree(altarBoard(0, mutated('P1')), '{B}')).toEqual({ plan: null });
    // A source that can would give the Elves their mana back, so that board still halts.
    const own = agree(
      altarBoard(0, (c) => {
        mutated('P1')(c);
        spawn(c, 'P1', artifact('Aura Furnace', 'Sacrifice an enchantment: Add {C}.'));
      }),
      '{B}',
    );
    expect((own as { error: string }).error).toMatch(/Unmodeled card "mana payment"/);
  });

  it('stateful-planner-artifact-gate-beside-power-static — Mox Opal reads no power, so Elesh Norn does not halt the Altar (league b23-40)', () => {
    const build = (gate: string) => (c: GameContext) => {
      spawn(c, 'P1', artifact('Mox Opal', `Metalcraft — {T}: Add one mana of any color. ${gate}`));
      spawn(c, 'P1', artifact('Trinket', ''));
      spawn(
        c,
        'P1',
        oracle({
          name: 'Elesh Norn, Grand Cenobite',
          typeLine: 'Legendary Creature — Phyrexian Praetor',
          manaCost: '{5}{W}{W}',
          power: '4',
          toughness: '7',
          oracleText:
            'Vigilance\nOther creatures you control get +2/+2.\nCreatures your opponents control get -2/-2.',
        }),
      );
    };
    const metalcraft = build('Activate only if you control three or more artifacts.');
    // The Opal, the Orchard's {W} and {C}{C} for Elesh Norn make four mana.
    expect(agree(altarBoard(0, metalcraft), '{5}')).toEqual({ plan: null });
    const ctx = altarBoard(0, metalcraft);
    expect(names(ctx, agree(ctx, '{4}')).sort()).toEqual([
      "Ashnod's Altar",
      'Exotic Orchard',
      'Mox Opal',
    ]);
    // A gate that does read power could be opened by her leaving, so that board still halts.
    const power = build('Activate only if you control a creature with power 4 or greater.');
    const gated = agree(altarBoard(0, power), '{5}');
    expect((gated as { error: string }).error).toMatch(/Unmodeled card "mana payment"/);
  });

  describe('a Signet that only the Altar can feed (random deck 6188)', () => {
    const signet = () => artifact('Simic Signet', '{1}, {T}: Add {G}{U}.');
    const elevator = (c: GameContext) => {
      spawn(
        c,
        'P1',
        oracle({
          name: 'The Eternity Elevator',
          typeLine: 'Legendary Artifact — Spacecraft',
          manaCost: '{5}',
          oracleText:
            '{T}: Add {C}{C}{C}.\nStation (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery.)\n20+ | {T}: Add X mana of any one color, where X is the number of charge counters on The Eternity Elevator.',
        }),
      ).tapped = true;
    };
    // Two artifacts beside it: the Signet and the Altar.
    const opal = (c: GameContext) => {
      spawn(
        c,
        'P1',
        artifact(
          'Mox Opal',
          'Metalcraft — {T}: Add one mana of any color. Activate only if you control three or more artifacts.',
        ),
      ).tapped = true;
    };
    const signetBoard = (gated: (c: GameContext) => void): GameContext =>
      board((c) => {
        gated(c);
        spawn(c, 'P1', signet());
        spawn(c, 'P1', altar());
        spawn(c, 'P1', fodder('Fodder'));
      });

    it.each([
      ['The Eternity Elevator', elevator],
      ['Mox Opal', opal],
    ])('stateful-planner-altar-feeds-signet — beside %s', (_name, gated) => {
      // {C}{C} from the creature: one feeds the Signet, which leaves {C}{G}{U}.
      const ctx = signetBoard(gated);
      expect(names(ctx, search(ctx, parseManaCost('{1}{U}').cost!, true))).toEqual([
        "Ashnod's Altar",
        'Simic Signet',
      ]);
      expect(search(ctx, parseManaCost('{G}{U}').cost!, true)).not.toEqual({ plan: null });
      expect(search(ctx, parseManaCost('{3}{U}').cost!, true)).toEqual({ plan: null });
      expect(search(ctx, parseManaCost('{B}').cost!, true)).toEqual({ plan: null });
    });

    it('stateful-planner-altar-feeds-signet-cast — the cast is offered and paid that way', () => {
      const ctx = signetBoard(elevator);
      const spell = conjure(
        ctx,
        'P1',
        oracle({
          name: 'Test Idea',
          typeLine: 'Sorcery',
          manaCost: '{1}{U}',
          oracleText: 'Draw a card.',
        }),
        'hand',
      );
      const player = playerById(ctx, 'P1');
      const cast = computePriorityOptions(ctx, player).find(
        (option) => option.type === 'castSpell' && option.description.includes('Test Idea'),
      );
      expect(cast).toBeDefined();
      pump(
        applyPriorityAction(ctx, player, cast!.payload as PriorityActionPayload, {
          index: 0,
          targets: new Map(),
        }),
        () => undefined,
        { strict: true },
      );
      expect(ctx.state.stack.at(-1)?.sourceCardId).toBe(spell.cardId);
      expect(ctx.state.battlefield.some((perm) => perm.name === 'Fodder')).toBe(false);
      expect(ctx.state.battlefield.find((perm) => perm.name === 'Simic Signet')?.tapped).toBe(true);
    });
  });

  describe('boards from mana-heavy random decks', () => {
    /** Two Druids that make no mana themselves, for Seton to tap. */
    const druid = (name: string) =>
      oracle({ name, typeLine: 'Creature — Elf Druid', manaCost: '{G}', oracleText: '' });
    const seton = () =>
      oracle({
        name: 'Seton, Krosan Protector',
        typeLine: 'Legendary Creature — Centaur Druid',
        manaCost: '{G}{G}{G}',
        oracleText: 'Tap an untapped Druid you control: Add {G}.',
      });
    const nomadicElf = () =>
      oracle({
        name: 'Nomadic Elf',
        typeLine: 'Creature — Elf Nomad',
        manaCost: '{1}{G}',
        oracleText: '{1}{G}: Add one mana of any color.',
      });

    it('stateful-planner-elf-beside-druids — Seton pays {1}{G} with a Nomadic Elf in play (deck 8027)', () => {
      const ctx = board((c) => {
        spawn(c, 'P1', seton()).tapped = true;
        spawn(c, 'P1', druid('First Druid'));
        spawn(c, 'P1', druid('Second Druid'));
        spawn(c, 'P1', nomadicElf());
      });
      expect(names(ctx, search(ctx, parseManaCost('{1}{G}').cost!, true))).toEqual([
        'Seton, Krosan Protector',
        'Seton, Krosan Protector',
      ]);
      // {R} needs the Elf: two Druids feed it. Either that plan or an honest halt, never "no".
      expect(search(ctx, parseManaCost('{R}').cost!, true)).not.toEqual({ plan: null });
    });

    it('stateful-planner-elf-price — a Nomadic Elf never makes mana, so {9} from eight lands is a quick no', () => {
      const ctx = board((c) => {
        for (let i = 0; i < 7; i++) spawn(c, 'P1', forest());
        spawn(c, 'P1', orchard());
        spawn(c, 'P1', nomadicElf());
      });
      const before = engineWork();
      expect(search(ctx, parseManaCost('{9}').cost!, true)).toEqual({ plan: null });
      expect(engineWorkSince(before).manaPlannerStates).toBeLessThan(20);
      expect(search(ctx, parseManaCost('{7}{U}').cost!, true)).not.toEqual({ plan: null });
    });

    it('stateful-planner-tapped-keyword — Adept Watershaper keeps the bound (deck 8087)', () => {
      const build = (extra?: (c: GameContext) => void) =>
        board((c) => {
          spawn(
            c,
            'P1',
            oracle({
              name: 'Adept Watershaper',
              typeLine: 'Creature — Merfolk Cleric',
              manaCost: '{2}{W}',
              oracleText: 'Other tapped creatures you control have indestructible.',
            }),
          );
          spawn(c, 'P1', orchard());
          for (let i = 0; i < 9; i++)
            spawn(c, 'P1', artifact('Darksteel Ingot', '{T}: Add one mana of any color.'));
          extra?.(c);
        });
      const before = engineWork();
      expect(search(build(), parseManaCost('{11}').cost!, true)).toEqual({ plan: null });
      expect(engineWorkSince(before).manaPlannerStates).toBeLessThan(20);
      expect(search(build(), parseManaCost('{10}').cost!, true)).not.toEqual({ plan: null });
    });

    it.each([
      [
        'Linvala, Keeper of Silence',
        () =>
          oracle({
            name: 'Linvala, Keeper of Silence',
            typeLine: 'Legendary Creature — Angel',
            manaCost: '{2}{W}{W}',
            keywords: ['Flying'],
            oracleText:
              "Flying\nActivated abilities of creatures your opponents control can't be activated.",
          }),
        10,
      ],
      [
        'Glistening Sphere',
        () =>
          artifact(
            'Glistening Sphere',
            'This artifact enters tapped.\nWhen this artifact enters, proliferate.\n{T}: Add one mana of any color.\nCorrupted — {T}: Add three mana of any one color. Activate only if an opponent has three or more poison counters.',
          ),
        11,
      ],
    ] as const)('stateful-planner-bound-beside — %s keeps the bound', (_name, card, most) => {
      const build = () =>
        board((c) => {
          spawn(c, 'P1', card());
          spawn(c, 'P1', orchard());
          spawn(c, 'P1', altar());
          for (let i = 0; i < 7; i++) spawn(c, 'P1', treasure());
          if (most === 11) spawn(c, 'P1', fodder('Fodder'));
        });
      const before = engineWork();
      const ctx = build();
      expect(search(ctx, parseManaCost(`{${most + 1}}`).cost!, true)).toEqual({ plan: null });
      expect(engineWorkSince(before).manaPlannerStates).toBeLessThan(40);
      expect(search(build(), parseManaCost(`{${most}}`).cost!, true)).not.toEqual({ plan: null });
    });
  });

  it('stateful-planner-inert-counter-rider — a nest counter on Twitching Doll keeps the bound (league b23-35)', () => {
    const doll = () =>
      oracle({
        name: 'Twitching Doll',
        typeLine: 'Artifact Creature — Spider Toy',
        manaCost: '{1}{G}',
        power: '2',
        toughness: '2',
        oracleText:
          '{T}: Add one mana of any color. Put a nest counter on this creature.\n{T}, Sacrifice this creature: Create a 2/2 green Spider creature token with reach for each counter on this creature. Activate only as a sorcery.',
      });
    const build = (extra?: (c: GameContext) => void) =>
      board((c) => {
        spawn(c, 'P1', orchard());
        spawn(c, 'P1', doll());
        spawn(
          c,
          'P1',
          artifact('Lotus Petal', '{T}, Sacrifice this artifact: Add one mana of any color.'),
        );
        spawn(
          c,
          'P1',
          oracle({
            name: 'Ilysian Caryatid',
            typeLine: 'Creature — Plant',
            manaCost: '{1}{G}',
            power: '1',
            toughness: '1',
            oracleText:
              '{T}: Add one mana of any color. If you control a creature with power 4 or greater, add two mana of any one color instead.',
          }),
        );
        for (let i = 0; i < 4; i++) spawn(c, 'P1', forest());
        extra?.(c);
      });
    const ctx = build();
    // Four Forests, the Doll, the Petal, the Caryatid and the Orchard make eight.
    expect(names(ctx, search(ctx, parseManaCost('{8}').cost!, true))).toHaveLength(8);
    expect(search(build(), parseManaCost('{9}').cost!, true)).toEqual({ plan: null });
    // A static that reads any counter makes the rider matter again: the static solve steps aside,
    // and the search still answers this small board.
    const watched = build((c) =>
      spawn(
        c,
        'P1',
        oracle({
          name: 'Counter Watcher',
          typeLine: 'Creature — Human',
          manaCost: '{G}',
          power: '1',
          toughness: '1',
          oracleText: 'Creatures you control with counters on them have trample.',
        }),
      ),
    );
    expect(names(watched, search(watched, parseManaCost('{3}').cost!, true))).toHaveLength(3);
  });

  it('stateful-planner-same-name-gate — a same-name land gate beside a tap-another source does not halt (league b21-37)', () => {
    const sentinel = () =>
      oracle({
        name: 'Jaspera Sentinel',
        typeLine: 'Creature — Elf Rogue',
        manaCost: '{G}',
        power: '1',
        toughness: '2',
        oracleText: 'Reach\n{T}, Tap an untapped creature you control: Add one mana of any color.',
      });
    const sceptre = () =>
      artifact(
        'Sceptre of Eternal Glory',
        '{T}: Add one mana of any color.\n{T}: Add three mana of any one color. Activate only if you control three or more lands with the same name.',
      );
    const build = (forests: number) =>
      board((c) => {
        spawn(c, 'P1', orchard());
        spawn(c, 'P1', sentinel());
        spawn(c, 'P1', fodder('Fodder 1'));
        spawn(c, 'P1', sceptre());
        for (let i = 0; i < forests; i++) spawn(c, 'P1', forest()).tapped = true;
      });
    // The search as it was halts on this gate, so only the current one is asked.
    const solve = (ctx: GameContext, cost: string) => search(ctx, parseManaCost(cost).cost!, true);
    // Orchard, Sentinel and Sceptre: one each with the gate shut, and the Sceptre's three with it open.
    expect(solve(build(2), '{4}')).toEqual({ plan: null });
    expect(solve(build(2), '{3}')).not.toEqual({ plan: null });
    expect(solve(build(3), '{6}')).toEqual({ plan: null });
    expect(solve(build(3), '{5}')).not.toEqual({ plan: null });
  });

  it('stateful-planner-sacrifice-suppressor — with a static that could give production back, it still halts', () => {
    // Blood Moon-style: while the Suppressor is in play, P1's lands lose their abilities. Sacrificing
    // it would give the Orchard back; the bound cannot assume sacrifices only take things away.
    const ctx = altarBoard(1, (c) => {
      const suppressor = spawn(c, 'P1', artifact('Suppressor', 'Flying'));
      c.defs.set(suppressor.oracleId, {
        ...c.defs.get(suppressor.oracleId)!,
        staticEffects: [
          {
            affects: {
              kind: 'allOf',
              of: [
                { kind: 'type', value: 'Land' },
                { kind: 'controller', who: 'you' },
              ],
            },
            op: { layer: 6, loseAllAbilities: true },
          },
        ],
      });
    });
    const outcome = agree(ctx, '{B}');
    expect(outcome).toHaveProperty('error');
    expect((outcome as { error: string }).error).toMatch(/Unmodeled card "mana payment"/);
  });

  it('stateful-planner-sacrifice-same-permanent — a tap ability and a sacrifice ability of one permanent never share an activation', () => {
    // Phyrexian Tower's shape. Its {T} ability and its sacrifice ability share one {T}, so a
    // plan uses one of them; the planner must not hand back two activations with one identity.
    const ctx = board((c) => {
      spawn(c, 'P1', orchard());
      spawn(
        c,
        'P1',
        land('Two Way Tower', '{T}: Add {C}.\n{T}, Sacrifice a creature: Add {B}{B}.'),
      );
      spawn(c, 'P1', fodder('Fodder 1'));
      spawn(c, 'P1', fodder('Fodder 2'));
    });
    const tower = ctx.state.battlefield.find((p) => p.name === 'Two Way Tower')!;
    // Both abilities are listed, or this test would prove nothing.
    expect(manaSourcesFor(ctx, 'P1', true).filter((s) => s.cardId === tower.cardId).length).toBe(2);
    // {B}{B} can only come from the Tower's sacrifice ability, {W} only from the Orchard.
    const outcome = agree(ctx, '{B}{B}{W}');
    expect(names(ctx, outcome)).toEqual(['Exotic Orchard', 'Two Way Tower']);
    const identities = (
      outcome as { plan: { tapSources: { cardId: string; activation?: number }[] } }
    ).plan.tapSources.map((source) => `${source.cardId}/${source.activation ?? '-'}`);
    expect(new Set(identities).size).toBe(identities.length);
    // One {T} cannot pay for both of the Tower's abilities.
    expect(agree(ctx, '{B}{B}{W}{C}')).toEqual({ plan: null });
  });

  describe('the guard behind the bound', () => {
    const holder = (
      staticEffects: unknown[],
      ruleStatics: unknown[] = [],
    ): Parameters<typeof leavingPermanentsKeepProduction>[0][number] => ({
      staticEffects,
      ruleStatics,
    });
    const effect = (op: Record<string, unknown>) => ({ affects: { kind: 'self' }, op });

    it('stateful-planner-leaving-guard — what a permanent leaving could give back', () => {
      const keeps = (definition: ReturnType<typeof holder>, powerGated = false) =>
        leavingPermanentsKeepProduction([definition], powerGated);
      expect(keeps(holder([]))).toBe(true);
      // Adding never gives anything back when it ends.
      expect(keeps(holder([effect({ layer: 6, addKeyword: 'flying' })]))).toBe(true);
      expect(keeps(holder([effect({ layer: 4, addTypes: ['Creature'] })]))).toBe(true);
      // Stripping, setting and denying do.
      for (const op of [
        { layer: 6, loseAllAbilities: true },
        { layer: 6, denyKeywords: ['flying'] },
        { layer: 6, removeKeywords: ['flying'] },
        { layer: 5, setColors: ['W'] },
        { layer: 4, setLandSubtype: 'Mountain' },
        { layer: 4, setTypes: ['Artifact'] },
        { layer: 4, removeCreatureType: true },
        { layer: 4, loseAbilities: true },
      ])
        expect(keeps(holder([effect(op)])), JSON.stringify(op)).toBe(false);
      // Power and toughness matter only when a mana ability is gated on them.
      const pumped = (power: unknown) =>
        holder([effect({ layer: 7, sublayer: 'd', power, toughness: 1 })]);
      expect(keeps(pumped(1), true)).toBe(true);
      expect(keeps(pumped(-1), true)).toBe(false);
      expect(keeps(pumped({ kind: 'negate', of: { kind: 'lifeTotal' } }), true)).toBe(false);
      expect(keeps(pumped({ kind: 'negate', of: { kind: 'lifeTotal' } }), false)).toBe(true);
      // Rule statics are listed as irrelevant or they count against it.
      expect(keeps(holder([], [{ kind: 'attackTax' }]))).toBe(true);
      expect(keeps(holder([], [{ kind: 'triggerAdditionalTime' }]))).toBe(true);
      // Damage modifiers change only damage (Neriv, Heart of the Storm on a Treasure board, fuzz-26).
      for (const kind of [
        'damageDoubled',
        'damageDoubledToOpponents',
        'damageHalvedToYou',
        'preventCombatDamageToSelf',
        // Terror of the Peaks (fuzz-26) and other rules no source's production reads.
        'targetLifeTax',
        'graveyardToExile',
        'tokenCountMultiplier',
        'untapDuringOthersUntapSteps',
        // Boon Reflection (random deck 5247) and the other rules about life gained or lost.
        'lifeGainReplacement',
        'cantGainLife',
        'opponentLifeGainBecomesLoss',
        'opponentLossMultiplier',
        'activateAsThoughHaste',
      ])
        expect(keeps(holder([], [{ kind }])), kind).toBe(true);
      expect(keeps(holder([], [{ kind: 'cantActivateAbilities' }]))).toBe(false);
      // Its end lets life be paid again (Platinum Emperion).
      expect(keeps(holder([], [{ kind: 'lifeTotalCantChange' }]))).toBe(false);
      expect(keeps(holder([], [{ kind: 'aKindThatDoesNotExistYet' }]))).toBe(false);
    });
  });

  it('stateful-planner-sacrifice-cast — a real cast asks who to sacrifice and sacrifices only that one', () => {
    const ctx = altarBoard(3);
    const hulk = conjure(
      ctx,
      'P1',
      oracle({
        name: 'Test Hulk',
        typeLine: 'Creature — Hulk',
        manaCost: '{2}{W}',
        power: '2',
        toughness: '2',
      }),
      'hand',
    );
    const player = playerById(ctx, 'P1');
    const cast = computePriorityOptions(ctx, player).find(
      (action) => action.type === 'castSpell' && action.description.includes(hulk.name),
    );
    // Before the fix the game halted here, while working out what could be cast.
    expect(cast).toBeDefined();
    const { decisions } = pump(
      applyPriorityAction(ctx, player, cast!.payload as PriorityActionPayload, {
        index: 0,
        targets: new Map(),
      }),
      (decision) => {
        const choice = decision.options.findIndex((option) =>
          option.description.includes('Sacrifice Fodder 2'),
        );
        return choice < 0 ? undefined : { index: choice, targets: new Map() };
      },
      { strict: true },
    );
    const asked = decisions.filter((decision) =>
      decision.options.some((option) => option.description.includes('Sacrifice Fodder')),
    );
    expect(asked).toHaveLength(1);
    expect(
      asked[0]!.options.filter((o) => o.description.includes('Sacrifice Fodder')),
    ).toHaveLength(3);
    expect(player.graveyard.map((card) => card.name)).toEqual(['Fodder 2']);
    expect(
      ctx.state.battlefield.filter((p) => p.name.startsWith('Fodder')).map((p) => p.name),
    ).toEqual(['Fodder 1', 'Fodder 3']);
    expect(ctx.state.stack.some((entry) => entry.description.includes(hulk.name))).toBe(true);
    expect(player.manaEntries).toEqual([]);
  });
});

describe('tap-a-creature sources the final payment solves', () => {
  it('leaves out a source that costs mana: the final solver sets restricted mana aside there (Codex review)', () => {
    const cost = parseManaCost('{1}').cost!;
    const source = {
      cardId: 'engine',
      units: [['U'], ['U']] as ManaUnit[],
      costs: [
        { kind: 'tap' },
        { kind: 'tapOther', selector: { kind: 'type', value: 'Creature' } },
      ] as AbilityCost[],
      taps: [['bear']],
    };
    expect(tapOtherSource(source)).toBe(true);
    expect(
      tapOtherSource({
        ...source,
        costs: [...source.costs, { kind: 'mana', cost }] as AbilityCost[],
        manaCost: cost,
      }),
    ).toBe(false);
  });
});
