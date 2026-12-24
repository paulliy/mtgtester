/**
 * Instructions that act on a group chosen together, or that count what an earlier sentence did:
 * "up to two target creatures you control each deal damage equal to their power to another target
 * creature" (Band Together), "return target creature card and all other cards with the same name"
 * (Echoing Return), "the owner of target nonland permanent puts it into their library second from
 * the top or on the bottom" (Temporal Cleansing), "each player mills X cards. For each creature card
 * put into a graveyard this way, …" (Dread Summons).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { allOf, anyOf, NONLAND, not, type Selector } from '../selector';
import { constant, type Value } from '../value';

import type { PairedOptions } from './paired-forms';
import { mergeForms } from './pile-forms';
import {
  parseCardFilterPhrase,
  parseMassSubject,
  parseSearchFilter,
  parseSubject,
  parseTargetClause,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };

const FORMS: readonly RegExp[] = [
  /\b(each player mills X cards)\. (For each [a-z]+ card put into a graveyard this way, you create a [^."\n]+ token)(?=\.|$)/i,
  /\b(exile target [^."\n]+)\. (Put X \+1\/\+1 counters on target creature you control, where X is the (?:mana value|power) of the (?:permanent|creature) exiled this way)(?=\.|$)/i,
  /(~ deals \d+ damage to any target)\. (If a player is dealt damage this way, [^."\n]+)(?=\.|$)/i,
];

export function mergeGroupForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

type Sentence = (text: string, opts?: PairedOptions) => Effect[] | null;

export function parseGroupSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parsePowerDamage(s, alloc, card, opts, sentence) ??
    parseSameAs(s, alloc, card) ??
    parseIntoLibrary(s, alloc) ??
    parseMilled(s, alloc, card, opts, sentence) ??
    parseSearches(s, alloc, card, sentence) ??
    parseEveryone(s, card, opts, sentence) ??
    parseCreatures(s, alloc, card, opts, sentence)
  );
}

function parsePowerDamage(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  const { allocCount } = opts;
  if (allocCount === undefined) return null;
  const recipient = (noun: string): number | null => {
    const clause = parseTargetClause(noun);
    return clause?.kind === 'creature'
      ? alloc(clause.kind, clause.filter, clause.controller)
      : null;
  };
  if (
    s ===
    'up to two target creatures you control each deal damage equal to their power to another target creature'
  ) {
    const target = recipient('creature');
    if (target === null) return null;
    const targetSlot = allocCount('creature', { min: 0, max: 2 }, 'you', undefined, {
      differentFromSlots: [target],
    });
    return [{ op: 'creaturesDealPowerDamage', target, targetSlot }];
  }
  const rivals = s.match(
    /^target creature you control and up to one other target (.+? you control) each deal damage equal to their power to target (creature you don't control)$/,
  );
  if (rivals !== null) {
    const other = parseTargetClause(rivals[1] as string);
    if (other?.kind !== 'creature') return null;
    const first = alloc('creature', undefined, 'you');
    const target = recipient(rivals[2] as string);
    if (target === null) return null;
    const targetSlot = allocCount('creature', { min: 0, max: 1 }, 'you', other.filter, {
      differentFromSlots: [first],
    });
    return [{ op: 'creaturesDealPowerDamage', first, target, targetSlot }];
  }
  const all = s.match(
    /^(put a \+1\/\+1 counter on target creature you control), then each (.+? you control) deals damage equal to its power to target (creature you don't control)$/,
  );
  if (all !== null) {
    const before = sentence(all[1] as string);
    const selector = parseSubject(all[2] as string, card);
    const target = recipient(all[3] as string);
    return before === null || selector === null || target === null
      ? null
      : [...before, { op: 'creaturesDealPowerDamage', target, selector }];
  }
  const kicks = s.match(
    /^target creature you control deals damage equal to its power to each of (up to 1000000|up to two|two) target creatures( and\/or planeswalkers)?$/,
  );
  if (kicks !== null) {
    const source = alloc('creature', undefined, 'you');
    const targetSlot = allocCount(
      kicks[2] === undefined ? 'creature' : 'permanent',
      // "X target …" arrives as its stand-in count, which the caller turns into the announced X.
      { min: kicks[1] === 'two' ? 2 : 0, max: kicks[1]?.endsWith('two') === true ? 2 : 1_000_000 },
      undefined,
      kicks[2] === undefined
        ? undefined
        : anyOf({ kind: 'type', value: 'Creature' }, { kind: 'type', value: 'Planeswalker' }),
    );
    return [
      {
        op: 'dealDamageEachChosen',
        targetSlot,
        amount: { kind: 'powerOfTarget', target: source },
        source,
      },
    ];
  }
  return null;
}

function parseSameAs(s: string, alloc: SlotAllocator, card: OracleCard): Effect[] | null {
  const cards = s.match(
    /^return target ([a-z ]+ card) and all other cards with the same name as that card from your graveyard to your hand$/,
  );
  if (cards !== null) {
    const filter = parseCardFilterPhrase(cards[1] as string, card);
    return filter === null
      ? null
      : [
          {
            op: 'graveyardToHand',
            target: alloc('cardInGraveyard', filter),
            sameNameCards: true,
          },
        ];
  }
  const tokens = s.match(
    /^exile target (.+?) and all tokens that player controls with the same name as that permanent$/,
  );
  if (tokens !== null) {
    const clause = parseTargetClause(tokens[1] as string);
    if (clause === null || clause.kind === 'player' || clause.kind === 'spell') return null;
    return [
      {
        op: 'exile',
        target: alloc(clause.kind, clause.filter, clause.controller),
        sameNameTokens: true,
      },
    ];
  }
  if (
    s ===
    "return target nonland permanent and each other nonland permanent with the same mana value as that permanent to their owners' hands"
  ) {
    const clause = parseTargetClause('nonland permanent');
    if (clause === null) return null;
    const target = alloc(clause.kind, clause.filter, clause.controller);
    // The target has that mana value itself, so the one group holds it too.
    return [
      {
        op: 'returnToHandEach',
        selector: NONLAND,
        minManaValue: { kind: 'manaValueOfTarget', target },
        maxManaValue: { kind: 'manaValueOfTarget', target },
      },
    ];
  }
  return null;
}

function parseIntoLibrary(s: string, alloc: SlotAllocator): Effect[] | null {
  const permanent = (noun: string): number | null => {
    const clause = parseTargetClause(noun);
    return clause === null || clause.kind === 'player' || clause.kind === 'spell'
      ? null
      : alloc(clause.kind, clause.filter, clause.controller);
  };
  const either = s.match(
    /^the owner of target (.+?) puts it into their library second from the top or on the bottom$/,
  );
  const fourth = s.match(/^put target (.+?) into its owner's library fourth from the top$/);
  const noun = either?.[1] ?? fourth?.[1];
  if (noun !== undefined) {
    const target = permanent(noun);
    return target === null
      ? null
      : [
          {
            op: 'targetIntoOwnersLibrary',
            target,
            places: either === null ? ['fourth'] : ['second', 'bottom'],
          },
        ];
  }
  const draws = s.match(
    /^the owner of target (.+?) shuffles it into their library, then draws (a|two|three) cards?$/,
  );
  if (draws === null) return null;
  const target = permanent(draws[1] as string);
  const ownerDraws = draws[2] === 'a' ? 1 : parseAmount(draws[2] as string);
  return target === null || ownerDraws === null
    ? null
    : [{ op: 'shuffleTargetIntoLibrary', target, ownerDraws }];
}

function parseMilled(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  const zombies = s.match(
    /^each player mills x cards; for each ([a-z]+) card put into a graveyard this way, you create an? (.+) token$/,
  );
  if (zombies !== null && (card.manaCost ?? '').includes('{X}')) {
    const filter = parseCardFilterPhrase(`${zombies[1] as string} card`, card);
    const then = sentence(`create x ${zombies[2] as string} tokens`);
    return filter === null || then === null
      ? null
      : [{ op: 'millEachPlayer', scope: 'all', count: X, milledX: { filter, then } }];
  }
  const rebuilding = s.match(
    /^target opponent mills ([a-z]+) cards, then you draw a card for each ([a-z]+) card put into their graveyard this way$/,
  );
  if (rebuilding !== null) {
    const count = parseAmount(rebuilding[1] as string);
    const filter = parseCardFilterPhrase(`${rebuilding[2] as string} card`, card);
    if (count === null || filter === null) return null;
    return [
      {
        op: 'millTargetPlayer',
        target: alloc('player', undefined, 'opponent'),
        count,
        milledX: { filter, then: [{ op: 'draw', count: X }] },
      },
    ];
  }
  const halves = s.match(
    /^(destroy all creatures), then any number of target players each mill half their library, rounded (up|down)$/,
  );
  if (halves !== null && opts.allocCount !== undefined) {
    const before = sentence(halves[1] as string);
    if (before === null) return null;
    const targetSlot = opts.allocCount('player', { min: 0, max: Infinity });
    return [
      ...before,
      { op: 'millHalfLibraryEachChosen', targetSlot, round: halves[2] as 'up' | 'down' },
    ];
  }
  return null;
}

function parseSearches(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const ramp = s.match(
    /^target player gains (\d+) life, then searches their library for an? (.+? card), puts it onto the battlefield( tapped)?, then shuffles$/,
  );
  if (ramp !== null) {
    const filter = parseSearchFilter(`a ${ramp[2] as string}`, card);
    if (filter === null) return null;
    const target = alloc('player');
    return [
      { op: 'gainLifeTarget', target, amount: constant(Number(ramp[1])) },
      {
        op: 'playersSearchLibrary',
        players: target,
        filter,
        destination: { zone: 'battlefield', ...(ramp[3] === undefined ? {} : { tapped: true }) },
      },
    ];
  }
  const total = s.match(
    /^search your library for any number of (.+?) cards with total mana value (\d+) or less, put them onto the battlefield, then shuffle$/,
  );
  if (total !== null) {
    const filter = parseSearchFilter(`a ${total[1] as string} card`, card);
    return filter === null
      ? null
      : [
          {
            op: 'searchLibraryAnyNumber',
            filter,
            maxTotalManaValue: Number(total[2]),
            destination: { zone: 'battlefield' },
          },
          { op: 'shuffle' },
        ];
  }
  // "Sacrifice this enchantment, search your library …" (Defense of the Heart), "sacrifice this
  // artifact and create …" (Monkey Cage): two instructions in the order written.
  const spent = s.match(
    /^(sacrifice (?:~|this (?:enchantment|artifact|creature)))(?:, | and )((?:search|create) .+)$/,
  );
  if (spent !== null) {
    const first = sentence(spent[1] as string);
    const rest = sentence(
      (spent[2] as string).replace(', put those cards onto', ', put them onto'),
    );
    return first === null || rest === null ? null : [...first, ...rest];
  }
  // "Return up to two target … to your hand, then return up to two target …" (Pull Through the
  // Weft).
  const twice = s.match(/^(return up to [a-z]+ target .+?), then (return up to [a-z]+ target .+)$/);
  if (twice !== null) {
    const first = sentence(twice[1] as string);
    const rest = first === null ? null : sentence(twice[2] as string);
    return first === null || rest === null ? null : [...first, ...rest];
  }
  return null;
}

function parseEveryone(
  s: string,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  const creates = s.match(/^each player who controls an? ([a-z ]+?) (creates .+)$/);
  if (creates !== null) {
    const kinds = (creates[1] as string)
      .split(' or ')
      .map((noun) => parseMassSubject(`all ${noun}s`, card));
    const [made, ...more] = sentence(`each player ${creates[2] as string}`) ?? [];
    if (made?.op !== 'eachOpponentCreatesTokens' || more.length > 0) return null;
    if (kinds.some((kind) => kind === null)) return null;
    return [
      {
        ...made,
        whoControls: kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[])),
      },
    ];
  }
  const malboro = s.match(
    /^each opponent discards a card, loses (\d+) life, and exiles the top ([a-z]+) cards of their library$/,
  );
  if (malboro !== null) {
    const discards = sentence('each opponent discards a card');
    const loses = sentence(`each opponent loses ${malboro[1] as string} life`);
    const count = parseAmount(malboro[2] as string);
    return discards === null || loses === null || count === null
      ? null
      : [...discards, ...loses, { op: 'eachOpponentExilesTop', count }];
  }
  const history = s.match(
    /^(each player|exile it and) returns? to the battlefield all (.+?) cards in (?:their|your) graveyard that were put there from the battlefield this turn$/,
  );
  if (history !== null) {
    const kinds = (history[2] as string)
      .split(/, and |, | and /)
      .map((noun) => parseCardFilterPhrase(`${noun} card`, card));
    if (kinds.some((kind) => kind === null)) return null;
    const filter = allOf(
      kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[])),
      {
        kind: 'putIntoGraveyardThisTurn',
        from: 'battlefield',
      },
    );
    if (history[1] === 'each player')
      return [{ op: 'graveyardToBattlefieldEach', filter, scope: 'all', under: 'owner' }];
    // Only the dying creature itself is exiled first, so it can't return with the rest.
    if (opts.selfSubject !== true) return null;
    return [
      { op: 'exileDepartedSourceThen', then: [] },
      { op: 'graveyardToBattlefieldEach', filter },
    ];
  }
  return null;
}

function parseCreatures(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  if (
    s ===
    'put a -1/-1 counter on target creature, two -1/-1 counters on another target creature, and three -1/-1 counters on a third target creature'
  ) {
    const first = alloc('creature');
    const second = alloc('creature', undefined, undefined, undefined, {
      differentFromSlots: [first],
    });
    const third = alloc('creature', undefined, undefined, undefined, {
      differentFromSlots: [first, second],
    });
    return [first, second, third].map((target, index) => ({
      op: 'putCounters',
      target,
      counter: '-1/-1',
      count: index + 1,
    }));
  }
  // "Exile target artifact; put X +1/+1 counters on …, where X is the power of the creature exiled
  // this way" (Ruinous Intrusion): what it last was on the battlefield (CR 608.2h).
  const thirst = s.match(
    /^(exile target .+?); put x \+1\/\+1 counters on target creature you control, where x is the (mana value|power) of the (?:permanent|creature) exiled this way$/,
  );
  if (thirst !== null) {
    const [exile, ...more] = sentence(thirst[1] as string) ?? [];
    if (exile?.op !== 'exile' || more.length > 0 || typeof exile.target !== 'number') return null;
    return [
      exile,
      {
        op: 'putCounters',
        target: alloc('creature', undefined, 'you'),
        counter: '+1/+1',
        count: {
          kind: thirst[2] === 'power' ? 'powerOfTarget' : 'manaValueOfTarget',
          target: exile.target,
        },
      },
    ];
  }
  const choice = s.match(
    /^target (creature you control|creature) gains your choice of ([a-z ]+) or ([a-z ]+) until end of turn$/,
  );
  if (choice !== null) {
    const target = alloc('creature', undefined, choice[1] === 'creature' ? undefined : 'you');
    const options = [choice[2] as string, choice[3] as string].map((keyword) => ({
      effects: sentence(`that creature gains ${keyword} until end of turn`, { lastTarget: target }),
      description: `It gains ${keyword}`,
    }));
    if (options.some(({ effects }) => effects === null)) return null;
    return [{ op: 'chooseOne', options: options as { effects: Effect[]; description: string }[] }];
  }
  const discarded = s.match(/^if the discarded card was(n't)? an? ([a-z]+) card, (.+)$/);
  if (discarded !== null) {
    const was = parseCardFilterPhrase(`${discarded[2] as string} card`, card);
    const then = sentence(discarded[3] as string);
    if (was === null || then === null) return null;
    return [
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'costObjectMatches',
          selector: discarded[1] === undefined ? was : not(was),
        },
        then,
        else: [],
      },
    ];
  }
  // "~ deals 2 damage to any target; if a player is dealt damage this way, scry 1" (Play with Fire).
  const dealt = s.match(
    /^(.+ deals \d+ damage to any target); if a player is dealt damage this way, (.+)$/,
  );
  if (dealt !== null) {
    const [damage, ...more] = sentence(dealt[1] as string) ?? [];
    if (damage?.op !== 'dealDamage' || typeof damage.target !== 'number' || more.length > 0)
      return null;
    const then = sentence(dealt[2] as string);
    if (then === null) return null;
    return [
      damage,
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'allOf',
          of: [
            { kind: 'targetIsPlayer', target: damage.target },
            {
              kind: 'compareValues',
              left: { kind: 'damageDealtThisWay' },
              cmp: '>=',
              right: constant(1),
            },
          ],
        },
        then,
        else: [],
      },
    ];
  }
  const each = s.match(
    /^(?:until end of turn, )?((?:up to one )?target creature[a-z ']*?) gets \+(\d+)\/\+(\d+)(?: until end of turn)? for each (.+? you control)( until end of turn)?$/,
  );
  if (each !== null && /until end of turn/.test(s)) {
    const [pump, ...more] =
      sentence(
        `${each[1] as string} gets +x/+x until end of turn, where x is the number of ${each[4] as string}`,
      ) ?? [];
    if (more.length > 0 || pump === undefined || each[2] !== each[3]) return null;
    if (pump.op !== 'pumpUntilEot' && pump.op !== 'pumpEachChosenUntilEot') return null;
    const n = Number(each[2]);
    const scaled = (value: number | Value): Value => ({
      kind: 'times',
      of: typeof value === 'number' ? constant(value) : value,
      n,
    });
    return [{ ...pump, power: scaled(pump.power), toughness: scaled(pump.toughness) }];
  }
  const foes = s.match(
    /^~ deals x damage to target creature and (\d+) damage to each other creature with the same controller$/,
  );
  if (foes !== null && (card.manaCost ?? '').includes('{X}')) {
    const target = alloc('creature');
    return [
      { op: 'dealDamage', target, amount: X },
      {
        op: 'damageEach',
        selector: { kind: 'type', value: 'Creature' },
        amount: constant(Number(foes[1])),
        controlledBy: { controllerOf: target },
        exceptTarget: target,
      },
    ];
  }
  const avatar = s.match(
    /^(it|~) deals (\d+) damage to target opponent or planeswalker and (\d+) damage to up to one target creature$/,
  );
  if (avatar !== null) {
    const first = sentence(
      `~ deals ${avatar[2] as string} damage to target opponent or planeswalker`,
    );
    const second = sentence(`~ deals ${avatar[3] as string} damage to up to one target creature`);
    return first === null || second === null ? null : [...first, ...second];
  }
  return null;
}
