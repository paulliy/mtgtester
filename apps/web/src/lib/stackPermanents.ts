import type { SpectatorPermanent } from '@mtg/shared';

export interface GroupedPermanent {
  permanent: SpectatorPermanent;
  count: number;
}

/**
 * Identity for stacking: two permanents collapse into one tile only when nothing a reader could
 * act on differs. P/T is in the key because a pumped copy is not the same board object as an
 * unpumped one — grouping on name alone hid that.
 */
export function stackKey(p: SpectatorPermanent): string {
  const counters = Object.keys(p.counters)
    .sort()
    .map((kind) => `${kind}:${p.counters[kind] ?? 0}`)
    .join(',');
  return [
    p.name,
    p.scryfallId ?? 'null',
    p.tapped ? 'tapped' : 'untapped',
    p.summoningSick ? 'sick' : 'ready',
    p.attacking ?? 'none',
    p.attackingPlaneswalker ?? 'none',
    p.blocking ?? 'none',
    (p.alsoBlocking ?? []).join(','),
    p.damageMarked,
    p.power ?? '-',
    p.toughness ?? '-',
    counters,
    [...p.keywords].sort().join(','),
    p.ringBearer ?? 0,
  ].join('|');
}

/**
 * `offers`: what each permanent can do now, which also has to be the same for one tile. A token
 * copy with a cheaper equip cost (Firion, Wild Rose Warrior) looks like the card it copies.
 */
export function groupPermanents(
  perms: SpectatorPermanent[],
  offers: (permanent: SpectatorPermanent) => string = () => '',
): GroupedPermanent[] {
  // A Map, not a linear scan that rebuilt every candidate's key on every comparison: a wide
  // board made drawing one seat quadratic in its permanent count, on every state push.
  const groups = new Map<string, GroupedPermanent>();
  for (const perm of perms) {
    const key = `${stackKey(perm)}|${offers(perm)}`;
    const existing = groups.get(key);
    if (existing === undefined) groups.set(key, { permanent: perm, count: 1 });
    else existing.count++;
  }
  return [...groups.values()];
}
