/**
 * Bodies of triggered abilities that Backgrounds and Auras give a creature: several sentences that
 * only mean something together (Tavern Brawler, Haunted One, Custody Battle, Mark of Sakiko).
 */

import type { Color, OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { allOf, YOURS } from '../selector';
import { constant } from '../value';

import { persistAbility } from './activated-sentences';
import { parseSubject, type SlotAllocator } from './subject';

/** `body` is in lower case; `combatDamage` says "that much" is damage dealt to a player. */
export function parseCreatureGiftBody(
  body: string,
  alloc: SlotAllocator,
  card: OracleCard,
  combatDamage: boolean,
): Effect[] | null {
  const text = body.replace(/\.$/, '');
  // Tavern Brawler. X is the exiled card's mana value, 0 when no card was exiled.
  if (
    /^exile the top card of your library\. (?:~|this creature|it) gets \+x\/\+0 until end of turn, where x is that card's mana value\. you may play that card this turn$/.test(
      text,
    )
  )
    return [
      { op: 'exileTopNPlayableUntilEot', count: constant(1), pumpSourceByManaValue: true },
    ];
  // Haunted One.
  const shared = text.match(
    /^it and other creatures you control that share a creature type with it each get \+(\d+)\/\+(\d+) and gain undying until end of turn$/,
  );
  if (shared !== null)
    return [
      {
        op: 'pumpSharingCreatureTypeUntilEot',
        power: Number(shared[1]),
        toughness: Number(shared[2]),
        ability: persistAbility('undying'),
      },
    ];
  // Custody Battle: the controller chooses as this resolves; with nothing to sacrifice, the
  // target opponent gains control.
  const custody = text.match(
    /^target opponent gains control of (?:~|this creature|it) unless you sacrifice an? ([a-z ]+)$/,
  );
  if (custody !== null) {
    const selector = parseSubject(custody[1] as string, card);
    if (selector === null) return null;
    const recipient = alloc('player', undefined, 'opponent');
    return [
      {
        op: 'sacrificeOneThen',
        selector: allOf(selector, YOURS),
        optional: true,
        then: [],
        otherwise: [
          { op: 'gainControlTarget', target: 'source', recipient: { targetPlayer: recipient } },
        ],
      },
    ];
  }
  // Mark of Sakiko.
  const kept = text.match(
    /^add that much \{([wubrg])\}\. until end of turn, you don't lose this mana as steps and phases end$/,
  );
  if (kept !== null && combatDamage)
    return [
      {
        op: 'addMana',
        amount: { kind: 'damageDealt' },
        colors: [(kept[1] as string).toUpperCase() as Color],
        persistent: true,
      },
    ];
  return null;
}
