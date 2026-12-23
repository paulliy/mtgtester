/**
 * Trigger heads about damage a player is dealt, permanents tapped for mana and permanents put into
 * a graveyard named by its owner. Tried only once every other head failed (see trigger-event.ts).
 */

import type { OracleCard } from '@mtg/shared';
import { SELF_SUBJECT, type TriggerHead, type TriggerSubject } from '../ability';
import { allOf, anyOf, ofType, type Selector } from '../selector';
import { parseTriggerSubject } from './subject';
import { parseAmount } from './words';

export interface EventHead {
  heads: TriggerHead[];
  body: string;
}

const SELF_PHRASE = /^(?:~|this (?:creature|land|artifact|permanent))$/;

const PERMANENT_TYPES: Record<string, string> = {
  artifact: 'Artifact',
  creature: 'Creature',
  enchantment: 'Enchantment',
  land: 'Land',
  planeswalker: 'Planeswalker',
};

const permanent = (selector: Selector): TriggerSubject => ({ kind: 'permanent', selector });

export function parseEventHead(line: string, card: OracleCard): EventHead | null {
  return (
    parseDamageHead(line, card) ??
    parseTappedForMana(line, card) ??
    parseGraveyardOf(line, card) ??
    parseActivates(line)
  );
}

/**
 * "Whenever an opponent activates an ability of a creature or land that isn't a mana ability"
 * (Runic Armasaur) / "… of an artifact, creature, or land on the battlefield, if it isn't a mana
 * ability" (Harsh Mentor). A creature or land is a permanent, so abilities activated from a hand
 * or graveyard don't count.
 */
function parseActivates(line: string): EventHead | null {
  const m = line.match(
    /^whenever (you|an opponent) activates? an ability of an? ([a-z, ]+?)(?: that isn't a mana ability| on the battlefield, if it isn't a mana ability), (.*)$/,
  );
  if (m === null) return null;
  const types = (m[2] as string).split(/, or |, | or /).map((type) => PERMANENT_TYPES[type]);
  if (types.some((type) => type === undefined)) return null;
  const filters = types.map((type) => ofType(type as string));
  return {
    heads: [
      {
        when: 'activatesAbility',
        player: m[1] === 'you' ? 'you' : 'opponent',
        sourceFilter: filters.length === 1 ? (filters[0] as Selector) : anyOf(...filters),
      },
    ],
    body: m[3] as string,
  };
}

function parseDamageHead(line: string, card: OracleCard): EventHead | null {
  // "Whenever a permanent deals damage to you" (Dissipation Field).
  const byPermanent = line.match(/^whenever a permanent deals damage to you, (.*)$/);
  if (byPermanent !== null)
    return {
      heads: [{ when: 'dealsDamageToPlayer', subject: permanent(allOf()), toYou: true }],
      body: byPermanent[1] as string,
    };
  // "Whenever this creature deals combat damage to an opponent" (Hydra Omnivore).
  const toOpponent = line.match(/^whenever (.+?) deals combat damage to an opponent, (.*)$/);
  if (toOpponent !== null) {
    const phrase = toOpponent[1] as string;
    const selector = SELF_PHRASE.test(phrase) ? null : parseTriggerSubject(phrase, card);
    if (selector === null && !SELF_PHRASE.test(phrase)) return null;
    return {
      heads: [
        {
          when: 'dealsCombatDamageToPlayer',
          subject: selector === null ? SELF_SUBJECT : permanent(selector),
          toOpponent: true,
        },
      ],
      body: toOpponent[2] as string,
    };
  }
  // "Whenever a source you control deals 5 or more damage to a player" (Dragonborn Champion): the
  // damage one source deals that player in one event.
  const big = line.match(
    /^whenever a source you control deals (\w+) or more damage to (a player|an opponent), (.*)$/,
  );
  if (big === null) return null;
  const minAmount = parseAmount(big[1] as string);
  if (minAmount === null || minAmount < 1) return null;
  return {
    heads: [
      {
        when: 'playerDealtDamage',
        player: big[2] === 'a player' ? 'each' : 'opponent',
        sourceController: 'you',
        minAmount,
      },
    ],
    body: big[3] as string,
  };
}

/**
 * "Whenever you tap this creature for mana" (Zhur-Taa Druid), "whenever an opponent taps a land for
 * mana" (Vorinclex): a mana ability with {T} in its cost, and the event player tapped it. Only its
 * controller can activate a permanent's abilities (CR 602.2), so "you" is a permanent you control.
 */
function parseTappedForMana(line: string, card: OracleCard): EventHead | null {
  const m = line.match(/^whenever (you|an opponent|a player) taps? (.+?) for mana, (.*)$/);
  if (m === null) return null;
  const phrase = m[2] as string;
  let subject: TriggerSubject;
  if (SELF_PHRASE.test(phrase)) {
    if (m[1] !== 'you') return null;
    subject = SELF_SUBJECT;
  } else {
    if (/ you control$| controls?$/.test(phrase)) return null;
    const suffix = { you: ' you control', 'an opponent': ' an opponent controls', 'a player': '' }[
      m[1] as 'you'
    ];
    const selector = parseTriggerSubject(`${phrase}${suffix}`, card);
    if (selector === null) return null;
    subject = permanent(selector);
  }
  return { heads: [{ when: 'becomesTapped', subject, forMana: true }], body: m[3] as string };
}

/**
 * "Whenever an artifact is put into an opponent's graveyard from the battlefield" (Viridian Revel):
 * whose graveyard it is depends on the card's owner, whoever controlled the permanent.
 */
function parseGraveyardOf(line: string, card: OracleCard): EventHead | null {
  const m = line.match(
    /^whenever (an? .+?) is put into (an opponent's|your) graveyard from the battlefield, (.*)$/,
  );
  if (m === null) return null;
  const selector = parseTriggerSubject(m[1] as string, card);
  if (selector === null) return null;
  const mine: Selector = { kind: 'owner', who: 'you' };
  const whose: Selector = m[2] === 'your' ? mine : { kind: 'not', of: mine };
  return {
    heads: [
      {
        when: 'leavesBattlefield',
        subject: permanent(allOf(selector, whose)),
        leavesTo: ['graveyard'],
      },
    ],
    body: m[3] as string,
  };
}
