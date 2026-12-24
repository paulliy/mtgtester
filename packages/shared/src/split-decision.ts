import type { DecisionRequest, DecisionResponse } from './engine';

type Request = Pick<DecisionRequest, 'manaSplit' | 'combatDamageSplit'>;
type Splits = Pick<DecisionResponse, 'manaSplit' | 'combatDamageSplit'>;

/** Which part of a response answers this request's split, if it asks for one. */
export function splitKindOf(request: Request): 'manaSplit' | 'combatDamageSplit' | null {
  if (request.combatDamageSplit !== undefined) return 'combatDamageSplit';
  return request.manaSplit !== undefined ? 'manaSplit' : null;
}

/**
 * Why a player's split of mana or combat damage can't be used, or null when it can. The engine
 * replaces an unusable split with a default instead of refusing it, so the table and the server
 * check it first. A response without a split is left to that default.
 */
export function splitProblem(request: Request, response: Splits): string | null {
  const kind = splitKindOf(request);
  if (response.manaSplit !== undefined && kind !== 'manaSplit')
    return 'This decision does not divide mana.';
  if (response.combatDamageSplit !== undefined && kind !== 'combatDamageSplit')
    return 'This decision does not divide combat damage.';
  const split = kind === null ? undefined : response[kind];
  if (split === undefined) return null;

  const damage = request.combatDamageSplit;
  const amount = damage?.amount ?? request.manaSplit!.amount;
  const recipients = damage?.targets ?? request.manaSplit!.colors;
  const entries = Object.entries(split);
  if (!entries.every(([id, n]) => recipients.includes(id) && Number.isInteger(n) && n >= 0))
    return 'That split names something it cannot go to.';
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  if (total !== amount) return `Divide exactly ${amount}; this divides ${total}.`;

  // Trample (CR 702.19b): what isn't a blocker gets damage only once every blocker has lethal.
  const lethal = damage?.lethal;
  if (lethal === undefined) return null;
  const pastBlockers = entries.some(([id, n]) => n > 0 && !Object.hasOwn(lethal, id));
  const short = Object.entries(lethal).some(([id, needed]) => (split[id] ?? 0) < needed);
  return pastBlockers && short
    ? 'Every blocker needs lethal damage before any goes past them.'
    : null;
}
