/**
 * One-shot sentences printed mostly on activated abilities: a cantrip on the next turn's upkeep
 * (Mishra's Bauble), a card returned at random (Haunted Fengraf), "the next spell you cast this
 * turn has convoke" (Wand of the Worldsoul), a copied ability read by its source (Weaver of
 * Harmony), and persist or undying granted until end of turn (Undying Evil).
 */

import type { OracleCard } from '@mtg/shared';
import type { Ability, Effect } from '../ability';
import {
  allOf,
  IS_COLORLESS,
  not,
  OTHER,
  ofSupertype,
  ofType,
  YOURS,
  type Selector,
} from '../selector';
import { onDies, triggered } from '../templates';
import { constant } from '../value';

import { parseForEachCount } from './amount-forms';
import {
  parseCardFilterPhrase,
  parseMassSubject,
  parseTargetClause,
  type CountSlotAllocator,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

/**
 * Persist and undying (CR 702.79a, 702.93a): each is a dies trigger with an intervening-if read
 * from the permanent's last-known counters, returning the card it became.
 */
export function persistAbility(keyword: 'persist' | 'undying'): Ability {
  const counter = keyword === 'persist' ? '-1/-1' : '+1/+1';
  return triggered(onDies(), {
    condition: { kind: 'sourceHasCounters', counter, cmp: '<=', n: 0 },
    effects: [{ op: 'returnDiedSourceToBattlefield', counter }],
    description: keyword === 'persist' ? 'Persist' : 'Undying',
  });
}

/** "an enchantment", "a colorless", "another legendary … that's not a commander". */
const ABILITY_SOURCES: Record<string, Selector> = {
  'an enchantment source': ofType('Enchantment'),
  'a colorless source': IS_COLORLESS,
  'a creature source': ofType('Creature'),
  "another legendary source that's not a commander": allOf(
    OTHER,
    ofSupertype('Legendary'),
    not({ kind: 'isCommander' }),
  ),
};

export function parseActivatedSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: { allocCount?: CountSlotAllocator; eventPlayer?: boolean },
  read: (sentence: string) => Effect[] | null,
): Effect[] | null {
  if (s === "look at the top card of target player's library")
    return [{ op: 'lookAtTopCardOf', target: alloc('player') }];
  if (s === "look at a card at random in target player's hand")
    return [{ op: 'lookAtHand', target: alloc('player'), atRandom: true }];

  // "The next turn's upkeep" is the first upkeep to begin, whoever's turn it is (CR 603.7).
  if (/^(?:you )?draw a card at the beginning of the next turn's upkeep$/.test(s))
    return [
      {
        op: 'registerDelayedTrigger',
        when: 'upkeep',
        expiry: 'onFire',
        controller: 'source',
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'draw', count: constant(1) }],
          description: 'Draw a card',
        },
      },
    ];

  const random = s.match(
    /^return (an?|\w+) (.+?) at random from your graveyard to (your hand|the battlefield)$/,
  );
  if (random !== null) {
    const count = /^an?$/.test(random[1] as string) ? 1 : parseAmount(random[1] as string);
    const filter = parseCardFilterPhrase((random[2] as string).replace(/ cards$/, ' card'), card);
    if (count === null || filter === null) return null;
    return [
      {
        op: 'returnRandomFromGraveyard',
        filter,
        count,
        to: random[3] === 'your hand' ? 'hand' : 'battlefield',
      },
    ];
  }

  const aid = s.match(/^the next spell you cast this turn has (convoke|improvise)$/);
  if (aid !== null)
    return [{ op: 'nextSpellHasPaymentAid', aid: aid[1] as 'convoke' | 'improvise' }];

  const copied = s.match(
    /^copy target activated or triggered ability you control from (.+ source.*?), choosing new targets for the copy$/,
  );
  const stackSource = copied === null ? undefined : ABILITY_SOURCES[copied[1] as string];
  if (stackSource !== undefined)
    return [
      {
        op: 'copyTargetAbility',
        target: alloc('stackObject', undefined, 'you', undefined, {
          stackKind: 'ability',
          stackSource,
        }),
        count: 1,
        newTargets: true,
      },
    ];

  if (s === 'goad target creature that player controls' && opts.eventPlayer === true)
    return [{ op: 'goad', target: alloc('creature', undefined, 'eventPlayer') }];

  // "Each non-Vampire creature gets -X/-X until end of turn" (Olivia's Wrath) names the same set as
  // "non-Vampire creatures get …".
  const each = s.match(/^each (non-[a-z]+) creature gets (.+)$/);
  if (each !== null) return read(`${each[1] as string} creatures get ${each[2] as string}`);

  // "Target player mills a card for each Locus you control" (Trenchpost).
  const mills = s.match(/^target player mills a card for each (.+)$/);
  if (mills !== null) {
    const count = parseForEachCount(mills[1] as string, card);
    return count === null ? null : [{ op: 'millTargetPlayer', target: alloc('player'), count }];
  }

  // "…, put it onto the battlefield, attach it to a creature you control, then shuffle"
  // (Stonehewer Giant). The host is chosen as it is attached; one it can't be attached to isn't.
  const armed = s.match(
    /^(search your library for .+? card, put it onto the battlefield), attach it to (a creature you control), then shuffle$/,
  );
  if (armed !== null) {
    const search = read(`${armed[1] as string}, then shuffle`);
    const only = search?.[0];
    if (search?.length !== 2 || only?.op !== 'searchLibrary' || search[1]?.op !== 'shuffle')
      return null;
    return [
      { ...only, bind: 'found' },
      { op: 'attachFoundTo', bind: 'found', selector: allOf(ofType('Creature'), YOURS) },
      search[1],
    ];
  }

  const gains = s.match(/^(.+?) gains? (persist|undying) until end of turn$/);
  if (gains !== null) {
    const ability = persistAbility(gains[2] as 'persist' | 'undying');
    const who = gains[1] as string;
    if (who === 'any number of target creatures each')
      return opts.allocCount === undefined
        ? null
        : [
            {
              op: 'grantAbilityEachChosenUntilEot',
              targetSlot: opts.allocCount('creature', { min: 0, max: Infinity }),
              ability,
            },
          ];
    const target = who.match(/^target (.+)$/);
    if (target !== null) {
      const clause = parseTargetClause(target[1] as string);
      return clause === null || clause.kind !== 'creature'
        ? null
        : [
            {
              op: 'grantAbilityUntilEot',
              target: alloc(clause.kind, clause.filter, clause.controller),
              ability,
            },
          ];
    }
    const selector = parseMassSubject(who, card);
    return selector === null ? null : [{ op: 'grantAbilityEachUntilEot', selector, ability }];
  }
  return null;
}
