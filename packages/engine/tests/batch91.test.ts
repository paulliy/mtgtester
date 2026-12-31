/**
 * Batch 91: mana abilities that trade one color for another at a colored price (Blood Celebrant),
 * checked against every order of activations, and life rules beside a Phyrexian Altar.
 */
import { describe, expect, it } from 'vitest';
import { computePriorityOptions } from '../src/actions/legal';
import { type ManaSource, parseManaCost, planPayment, type ParsedManaCost } from '../src/mana/cost';
import type { ManaEntry } from '../src/cards/ability';
import { createGame } from '../src/state/game';
import {
  conjure,
  copies,
  forest,
  gameConfig,
  mountain,
  oracle,
  plains,
  spawn,
  swamp,
} from './fixtures';

const BOARDS = Number(process.env['TRADE_BOARDS'] ?? 250);

type Symbol = ManaEntry['symbol'];
const cost = (text: string): ParsedManaCost => parseManaCost(text).cost!;
const COLORS: Symbol[] = ['W', 'U', 'B', 'R', 'G'];

const land = (id: string, symbol: Symbol): ManaSource => ({
  cardId: id,
  units: [[symbol]],
  costs: [{ kind: 'tap' }],
});

/** "`price`, Pay 1 life: Add one mana of any color", listed once for each life point. */
function celebrant(id: string, price: string, life: number): ManaSource[] {
  return Array.from({ length: life }, (_, activation) => ({
    cardId: id,
    activation,
    units: [COLORS],
    costs: [
      { kind: 'mana', cost: cost(price) },
      { kind: 'payLife', amount: 1 },
    ],
    manaCost: cost(price),
    resources: [{ key: 'life', amount: 1, available: life }],
  })) as ManaSource[];
}

/** A filter that taps: "`price`, {T}: Add ...". */
const filter = (id: string, price: string, units: Symbol[][]): ManaSource =>
  ({
    cardId: id,
    units,
    costs: [{ kind: 'mana', cost: cost(price) }, { kind: 'tap' }],
    manaCost: cost(price),
  }) as ManaSource;

/** The fewest life payments that pay `due` in some order of activations, or null when none does. */
function fewestByForce(
  due: ParsedManaCost,
  sources: readonly ManaSource[],
  life: number,
  pool: Symbol[],
) {
  let states: Map<string, { pool: Symbol[]; used: Set<number>; paid: number }> = new Map([
    ['', { pool, used: new Set<number>(), paid: 0 }],
  ]);
  const pips = due.generic + COLORS.reduce((sum, color) => sum + due.colored[color as 'W'], 0);
  const seen = new Set<string>();
  let best: number | null = null;
  while (states.size > 0) {
    const next: typeof states = new Map();
    for (const { pool, used, paid } of states.values()) {
      const covered = COLORS.every(
        (color) => pool.filter((symbol) => symbol === color).length >= due.colored[color as 'W'],
      );
      if (covered && pool.length >= pips) best = Math.min(best ?? Infinity, paid);
      sources.forEach((source, index) => {
        if (used.has(index)) return;
        // Repeats are alike, so they are used in order.
        if ((source.activation ?? 0) > 0 && !used.has(index - 1)) return;
        const pays = source.resources !== undefined ? 1 : 0;
        if (paid + pays > life) return;
        const prices: Symbol[][] = [];
        if (source.manaCost === undefined) prices.push(pool);
        else {
          // Every way to pay the activation, one mana at a time.
          const wanted: Symbol[][] = COLORS.flatMap((color) =>
            Array.from({ length: source.manaCost!.colored[color as 'W'] }, () => [color]),
          ).concat(Array.from({ length: source.manaCost.generic }, () => [...COLORS, 'C']));
          const pay = (left: Symbol[], at: number): void => {
            if (at === wanted.length) return void prices.push(left);
            for (const symbol of new Set(left))
              if (wanted[at]!.includes(symbol)) {
                const rest = [...left];
                rest.splice(rest.indexOf(symbol), 1);
                pay(rest, at + 1);
              }
          };
          pay(pool, 0);
        }
        const makes = source.units.reduce<Symbol[][]>(
          (all, unit) => all.flatMap((made) => unit.map((symbol) => [...made, symbol])),
          [[]],
        );
        for (const left of prices)
          for (const made of makes) {
            const after = [...left, ...made].sort();
            const nowUsed = new Set([...used, index]);
            const key = `${after.join('')}|${[...nowUsed].sort((a, b) => a - b).join(',')}`;
            if (seen.has(key)) continue;
            seen.add(key);
            next.set(key, { pool: after, used: nowUsed, paid: paid + pays });
          }
      });
    }
    states = next;
  }
  return best;
}

describe('batch 91: trading one color for another', () => {
  it('pays for a color no land makes with "{B}, Pay 1 life: Add one mana of any color"', () => {
    const lands = [...'WWWUUUBBBBRR'].map((symbol, i) => land(`l${i}`, symbol as Symbol));
    const started = performance.now();
    const plan = planPayment(
      cost('{4}{W}{U}{B}{R}{G}'),
      [],
      [...lands, ...celebrant('c', '{B}', 26)],
      () => true,
      26,
    );
    // Nine for the spell and one for the trade. Trying every set of 26 took five seconds.
    expect(plan?.tapSources).toHaveLength(10);
    expect(plan?.tapSources.filter((source) => source.cardId === 'c')).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('activates Cabal Coffers for one black, with floating mana or with lands', () => {
    const coffers: ManaSource = {
      ...land('coffers', 'B'),
      units: [['B'], ['B'], ['B'], ['B']],
      manaCost: cost('{2}'),
    };
    const colorless = [{ symbol: 'C' as const }, { symbol: 'C' as const }];
    const pay = (pool: typeof colorless, sources: ManaSource[], due = '{B}') =>
      planPayment(cost(due), pool, sources, () => true, 0)?.tapSources.length;
    expect(pay(colorless, [coffers])).toBe(1);
    expect(pay([], [land('l0', 'C'), land('l1', 'C'), coffers])).toBe(3);
    expect(pay([colorless[0]!], [land('l0', 'C'), coffers])).toBe(2);
    expect(pay([colorless[0]!], [coffers])).toBeUndefined();
    expect(pay(colorless, [coffers], '{W}')).toBeUndefined();
  });

  it('agrees with every order of activations on small boards, and pays the least life', () => {
    let seed = Number(process.env['TRADE_SEED'] ?? 91);
    const random = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const pick = <T>(items: readonly T[]): T => items[random(items.length)]!;
    let payable = 0;
    let traded = 0;
    for (let board = 0; board < BOARDS; board++) {
      const life = random(3) + 1;
      // Not generated, because it is refused (`solveWithCostly`): the repeating ability making {R}
      // for a "{R}, {T}" filter and then using that filter's mana.
      const sources: ManaSource[] = [
        ...Array.from({ length: random(4) + 1 }, (_, i) => land(`l${i}`, pick(['W', 'B', 'R']))),
        ...celebrant('c', pick(['{B}', '{B}', '{1}', '{W}']), life),
        ...(random(2) === 0
          ? [
              filter(
                'f',
                pick(life === 1 ? ['{1}', '{R}'] : ['{1}']),
                pick([[COLORS], [['G'], ['B']]]),
              ),
            ]
          : []),
        ...(random(3) === 0
          ? [
              filter(
                'g',
                pick(['{2}', '{1}']),
                pick([
                  [['B'], ['B'], ['B']],
                  [['G'], ['U'], ['G']],
                ]),
              ),
            ]
          : []),
      ];
      const due = pick(['{G}', '{U}{G}', '{1}{G}', '{W}{U}', '{2}{G}', '{B}{G}', '{1}{U}{R}']);
      const pool = Array.from({ length: random(3) }, () => pick(['W', 'B', 'R', 'C'] as const));
      const force = fewestByForce(cost(due), sources, life, pool);
      const entries = pool.map((symbol) => ({ symbol }));
      const plan = planPayment(cost(due), entries, sources, () => true, life);
      const text = `${board}: ${due} with ${pool.join('')} from ${JSON.stringify(sources)}`;
      expect(plan !== null, text).toBe(force !== null);
      if (plan === null) continue;
      payable++;
      const paid = plan.tapSources.filter((source) => source.resources !== undefined).length;
      expect(paid, text).toBeLessThanOrEqual(life);
      if (paid > 0) traded++;
    }
    expect(payable).toBeGreaterThan(50);
    expect(traded).toBeGreaterThan(30);
  }, 60_000);
});

describe('batch 91: life rules beside a Phyrexian Altar', () => {
  it.each([
    ['Boon Reflection', 'If you would gain life, you gain twice that much life instead.'],
    ['Sulfuric Vortex', "Players can't gain life."],
    ['Tainted Remedy', 'If an opponent would gain life, that player loses that much life instead.'],
  ])('an unpayable spell beside %s is only not offered (random deck 5247)', (name, oracleText) => {
    const ctx = createGame(gameConfig([0, 1].map(() => ({ cards: copies(8, forest) }))));
    ctx.state.currentTurnPlayer = 'P1';
    ctx.state.activePlayerIndex = 0;
    ctx.state.turnNumber = 3;
    ctx.state.phase = 'precombatMain';
    ctx.state.step = null;
    const player = ctx.state.players[0]!;
    player.hand.length = 0;
    for (const card of [plains(), swamp(), mountain(), forest()])
      spawn(ctx, 'P1', card).tapped = true;
    const altar = 'Sacrifice a creature: Add one mana of any color.';
    spawn(
      ctx,
      'P1',
      oracle({
        name: 'Phyrexian Altar',
        typeLine: 'Artifact',
        manaCost: '{3}',
        oracleText: altar,
        power: null,
        toughness: null,
      }),
    );
    spawn(
      ctx,
      'P1',
      oracle({
        name,
        typeLine: 'Enchantment',
        manaCost: '{4}{W}',
        oracleText,
        power: null,
        toughness: null,
      }),
    );
    spawn(ctx, 'P1', oracle({ name: 'Test Bear', typeLine: 'Creature — Bear' }));
    const spell = (manaCost: string, title: string) =>
      conjure(ctx, 'P1', oracle({ name: title, typeLine: 'Creature — Human', manaCost }), 'hand');
    spell('{1}{W}', 'Too Dear');
    spell('{W}', 'Just Right');
    const offered = JSON.stringify(computePriorityOptions(ctx, player));
    expect(offered).toContain('Just Right');
    expect(offered).not.toContain('Too Dear');
  });
});
