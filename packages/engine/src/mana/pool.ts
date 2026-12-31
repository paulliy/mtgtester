/**
 * The engine-side mana pool (ADR 0010, Inc 12; CR 106).
 *
 * Two mana of the same color stopped being interchangeable the moment one of them could carry a
 * spending restriction (CR 106.6), a reflexive spend trigger, or an exemption from the
 * end-of-step drain. So the authoritative pool is a **list of `ManaEntry`**, not the shared
 * `ManaPool`'s per-symbol counts.
 *
 * `PlayerState.manaPool` still exists and is still per-symbol counts — it is the **derived
 * summary** the `PlayerView`, the spectator projection and the web app read, none of which have
 * any use for the distinction. This module is the single place both are mutated, so the summary
 * cannot drift from the entries; `mana-restricted.test.ts` asserts that invariant directly.
 */

import type { Color, ManaPool } from '@mtg/shared';
import { ALL_COLORS } from '@mtg/shared';
import type { ManaEntry } from '../cards/ability';

/** Everything this module needs of a player: the entries, and the summary derived from them. */
export interface ManaPoolHolder {
  manaEntries: ManaEntry[];
  manaPool: ManaPool;
}

export function emptyPool(): ManaPool {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}

/** The flat per-symbol counts implied by `entries`. */
export function summarize(entries: readonly ManaEntry[]): ManaPool {
  const pool = emptyPool();
  for (const entry of entries) pool[entry.symbol] += 1;
  return pool;
}

/** Re-derive the summary. Every mutation below ends here; nothing else writes `manaPool`. */
function resync(holder: ManaPoolHolder): void {
  holder.manaPool = summarize(holder.manaEntries);
}

/** Add produced mana to the pool (CR 106.4). */
export function addMana(holder: ManaPoolHolder, entries: readonly ManaEntry[]): void {
  holder.manaEntries.push(...entries);
  resync(holder);
}

/**
 * Remove exactly the given entries, by identity.
 *
 * By identity and not by value on purpose: two entries can be equal in every field and still be
 * different mana, and the spend trigger has to fire for the one actually consumed.
 */
export function removeMana(holder: ManaPoolHolder, entries: readonly ManaEntry[]): void {
  for (const entry of entries) {
    const i = holder.manaEntries.indexOf(entry);
    if (i < 0) throw new Error('engine bug: spent a mana entry that was not in the pool');
    holder.manaEntries.splice(i, 1);
  }
  resync(holder);
}

/**
 * Empty the pool as a step or phase ends (CR 500.4).
 *
 * Mana marked `persistent` stays — "until end of turn, you don't lose this mana as steps and
 * phases end" (Klauth). Cleanup at end of turn drops it like anything else, which
 * `emptyManaPools(ctx, { includePersistent: true })` expresses.
 */
export function drainPool(
  holder: ManaPoolHolder,
  includePersistent: boolean,
  /** Horizon Stone: the mana that would be lost stays as colorless mana, with its restrictions. */
  becomesColorless = false,
): void {
  if (becomesColorless) {
    // Mana that isn't lost at this step's end (Savage Ventmaw's) isn't replaced, so it keeps its color.
    holder.manaEntries = holder.manaEntries.map((entry) => {
      const { persistent, ...mana } = entry;
      return !includePersistent && (persistent === true || persistent === 'combat')
        ? entry
        : { ...mana, symbol: 'C' as const };
    });
    resync(holder);
    return;
  }
  holder.manaEntries = includePersistent
    ? []
    : holder.manaEntries.filter((e) => e.persistent === true || e.persistent === 'combat');
  resync(holder);
}

/** "Until end of combat, you don't lose this mana" ends with the combat phase (CR 702.189a). */
export function endCombatMana(holder: ManaPoolHolder): void {
  for (const entry of holder.manaEntries)
    if (entry.persistent === 'combat') delete entry.persistent;
}

/**
 * Choose which specific entries pay `cost`, given a pool already known to be able to.
 *
 * Deliberately mirrors the deduction order `payManaCost` used before entries existed — exact
 * colored pips, then hybrid pips, then {C}, then generic (colorless first, then WUBRG) — so the
 * mana actually spent is unchanged for every card that has no restrictions.
 *
 * Within each of those buckets, **restricted mana is spent first**. Restricted mana is strictly
 * less useful than unrestricted mana of the same symbol, so spending it first can never lose a
 * payment the player could otherwise have made, and it is what a human does by reflex. Returns
 * null when the pool cannot cover the cost, which is a caller bug — `planPayment` decided
 * payability already.
 */
export function selectEntriesToSpend(
  entries: readonly ManaEntry[],
  cost: {
    generic: number;
    colored: Record<Color, number>;
    colorless: number;
    hybrid?: Color[][];
    spendAsAnyColor?: true;
    snow?: number;
  },
): ManaEntry[] | null {
  if ((cost.snow ?? 0) > 0) return selectWithSnow(entries, cost);
  if (cost.spendAsAnyColor === true) {
    const available = [...entries].sort(sortRestrictedFirst);
    // Convoke is payment, not mana: a red creature can pay a red or generic pip,
    // even when the spell lets actual mana pay colored pips as any color.
    const taken = available
      .filter((entry) => entry.symbol === 'C' && entry.convoked !== true)
      .slice(0, cost.colorless);
    if (taken.length !== cost.colorless) return null;
    const demands = [
      ...ALL_COLORS.flatMap((color) => Array.from({ length: cost.colored[color] }, () => [color])),
      ...(cost.hybrid ?? []),
    ];
    const assign = (index: number): boolean => {
      if (index === demands.length) return available.length - taken.length >= cost.generic;
      const tried = new Set<string>();
      // Preserve flexible real mana for demands that no remaining convoker can pay.
      for (const entry of [
        ...available.filter((entry) => entry.convoked === true),
        ...available.filter((entry) => entry.convoked !== true),
      ]) {
        const key = entry.convoked === true ? entry.symbol : 'mana';
        if (
          taken.includes(entry) ||
          tried.has(key) ||
          (entry.convoked === true && !demands[index]!.includes(entry.symbol as Color))
        )
          continue;
        tried.add(key);
        taken.push(entry);
        if (assign(index + 1)) return true;
        taken.pop();
      }
      return false;
    };
    if (!assign(0)) return null;
    for (const symbol of ['C', ...ALL_COLORS] as const) {
      for (const entry of available) {
        if (taken.length === cost.colorless + demands.length + cost.generic) return taken;
        if (entry.symbol === symbol && !taken.includes(entry)) taken.push(entry);
      }
    }
    return taken;
  }
  const available = [...entries].sort(sortRestrictedFirst);
  const taken: ManaEntry[] = [];

  const take = (n: number, matches: (e: ManaEntry) => boolean): boolean => {
    let left = n;
    for (const entry of available) {
      if (left === 0) break;
      if (taken.includes(entry) || !matches(entry)) continue;
      taken.push(entry);
      left -= 1;
    }
    return left === 0;
  };

  for (const c of ALL_COLORS) {
    if (!take(cost.colored[c], (e) => e.symbol === c)) return null;
  }
  // Backtrack only across hybrid assignments. Entries of the same symbol are
  // interchangeable here; preserve restricted-first preference within that symbol.
  const hybrid = cost.hybrid ?? [];
  const coverHybrid = (index: number): boolean => {
    if (index === hybrid.length) return true;
    const tried = new Set<string>();
    for (const entry of available) {
      if (
        taken.includes(entry) ||
        tried.has(entry.symbol) ||
        !(hybrid[index]! as string[]).includes(entry.symbol)
      )
        continue;
      tried.add(entry.symbol);
      taken.push(entry);
      if (coverHybrid(index + 1)) return true;
      taken.pop();
    }
    return false;
  };
  if (!coverHybrid(0)) return null;
  if (!take(cost.colorless, (e) => e.symbol === 'C' && e.convoked !== true)) return null;
  // Generic prefers colorless, then WUBRG — the same order the pre-entry code deducted in.
  let generic = cost.generic;
  for (const sym of ['C', ...ALL_COLORS] as const) {
    if (generic === 0) break;
    const before = taken.length;
    take(generic, (e) => e.symbol === sym);
    generic -= taken.length - before;
  }
  return generic === 0 ? taken : null;
}

/**
 * `selectEntriesToSpend` for a mana ability's own cost, with its generic part paid from the colors
 * most to spare once `later` is paid too. The usual order would pay the {1} of a second
 * "{1}, Pay 1 life: Add one mana of any color" with the {W} the first one made for {W}{U}.
 */
export function selectSparing(
  entries: readonly ManaEntry[],
  cost: Parameters<typeof selectEntriesToSpend>[1],
  later: ReadonlyArray<{ colored: Record<Color, number>; colorless: number }>,
): ManaEntry[] | null {
  const taken = selectEntriesToSpend(entries, { ...cost, generic: 0 });
  if (taken === null) return null;
  const left = entries.filter((entry) => !taken.includes(entry));
  if (left.length < cost.generic) return null;
  const spare = (symbol: Color | 'C'): number =>
    left.filter((entry) => entry.symbol === symbol).length -
    later.reduce((sum, due) => sum + (symbol === 'C' ? due.colorless : due.colored[symbol]), 0);
  for (let n = 0; n < cost.generic; n++) {
    const symbol = (['C', ...ALL_COLORS] as const)
      .filter((each) => left.some((entry) => entry.symbol === each))
      .reduce((best, each) => (spare(each) > spare(best) ? each : best));
    const at = left.findIndex((entry) => entry.symbol === symbol);
    taken.push(...left.splice(at, 1));
  }
  return taken;
}

/** The entries with these symbols, or null when some symbol has none left. */
export function entriesOf(
  entries: readonly ManaEntry[],
  symbols: ReadonlyArray<Color | 'C'>,
): ManaEntry[] | null {
  const left = [...entries];
  const taken: ManaEntry[] = [];
  for (const symbol of symbols) {
    const at = left.findIndex((entry) => entry.symbol === symbol);
    if (at === -1) return null;
    taken.push(...left.splice(at, 1));
  }
  return taken;
}

/**
 * Pay the {S} pips with snow mana first (CR 107.4h), trying each kind of it for each pip until the
 * rest can still be paid. Convoke isn't mana, so it never pays {S}.
 */
function selectWithSnow(
  entries: readonly ManaEntry[],
  cost: Parameters<typeof selectEntriesToSpend>[1],
): ManaEntry[] | null {
  const { snow = 0, ...rest } = cost;
  const candidates = entries
    .filter((entry) => entry.snow === true && entry.convoked !== true)
    .sort(sortRestrictedFirst);
  const aside: ManaEntry[] = [];
  const choose = (from: number): ManaEntry[] | null => {
    if (aside.length === snow) {
      const others = selectEntriesToSpend(
        entries.filter((entry) => !aside.includes(entry)),
        rest,
      );
      return others === null ? null : [...aside, ...others];
    }
    const passed = new Set<string>();
    for (let i = from; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      const kind = JSON.stringify(candidate);
      if (passed.has(kind)) continue;
      passed.add(kind);
      aside.push(candidate);
      const spent = choose(i + 1);
      if (spent !== null) return spent;
      aside.pop();
    }
    return null;
  };
  return choose(0);
}

/** Restricted mana sorts before unrestricted; otherwise the pool's existing order is kept. */
function sortRestrictedFirst(a: ManaEntry, b: ManaEntry): number {
  const rank = (e: ManaEntry): number => (e.restriction === undefined ? 1 : 0);
  return rank(a) - rank(b);
}
