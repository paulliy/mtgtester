/**
 * Instructions that act on one target for each player, or that a later sentence follows up on:
 * "for each opponent, gain control of up to one target creature that player controls" (Mass
 * Mutiny), "exile target creature you control, then return it … If it's a Spirit, …" (Essence
 * Flux), "each player may search their library for up to two basic land cards" (Veteran Explorer),
 * "copy that ability. You may choose new targets for the copy" (Rings of Brighthearth), and cards
 * put into a graveyard together that go on to the battlefield (Hedge Shredder).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, TargetSpec } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, NONLAND, not, IS_TOKEN, type Selector } from '../selector';
import { constant, type Value } from '../value';

import {
  parseCardFilterPhrase,
  parseMassSubject,
  parseSearchFilter,
  parseSubject,
  parseTargetClause,
  splitPutThereThisTurn,
  type CountSlotAllocator,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };

type Fragments = [merged: string, printed: string][];

const PAIRS: readonly RegExp[] = [
  /\b(for each opponent, gain control of up to one target [^."\n]+ that player controls until end of turn)\. (Untap those creatures)\. (They gain haste until end of turn)(?=\.|$)/i,
  /\b(choose two target creatures controlled by different players)\. (Return those creatures to their owners' hands)(?=\.|$)/i,
  /\b(exile (?:another )?target [^."\n]+, then return (?:it|that card) to the battlefield under [^."\n]+ control)\. (If (?:it's an?|that creature is an?|an?) [^."\n]+|It gains [a-z ,]+ until end of turn)(?=\.|$)/i,
  /\b(copy that ability)\. (You may choose new targets for the copy)(?=\.|$)/i,
  /\b(target opponent may sacrifice [^."\n]+ of their choice)\. (If they don't, [^."\n]+)(?=\.|$)/i,
  /\b(choose a card at random in your graveyard)\. (If it's an? [a-z ]+ card, put it onto the battlefield)\. (Otherwise, put it into your hand)(?=\.|$)/i,
  /\b(destroy up to one target [^."\n]+)\. (Its controller (?:may )?search(?:es)? their library for [^."\n]+)(?=\.|$)/i,
  /\b(then you may discard (?:a card|two cards|three cards))\. (If you do, draw [a-z]+ cards?)(?=\.|$)/i,
  /\b(choose a creature type)\. (Other permanents you control of that type gain [a-z ,]+ until end of turn)(?=\.|$)/i,
];

/** Sentences of these cards that only mean something read together, as one sentence. */
export function mergePairedForms(line: string, fragments: Fragments): string {
  return PAIRS.reduce(
    (text, pair) =>
      text.replace(pair, (...match: unknown[]) => {
        const whole = match[0] as string;
        // The captured sentences; `match` ends with the offset and the whole text.
        const sentences = match.slice(1, -2) as string[];
        const merged = sentences
          .map((part, index) =>
            index === 0 ? part : `${part.charAt(0).toLowerCase()}${part.slice(1)}`,
          )
          .join('; ');
        fragments.push([merged, whole]);
        return merged;
      }),
    line,
  );
}

export interface PairedOptions {
  allocCount?: CountSlotAllocator;
  /** The one object, or player, an earlier sentence targeted. */
  lastTarget?: number;
  lastPlayerTarget?: number;
  eventPlayer?: boolean;
  triggerObject?: boolean;
  /** The trigger's own subject is the card itself. */
  selfSubject?: boolean;
  diedTriggerObject?: boolean;
  subjectController?: boolean;
  castSpellTrigger?: boolean;
  /** "Whenever enchanted player is attacked": the event player is the attacking player. */
  enchantedPlayerAttacked?: boolean;
  /** The event object, or the card itself, went to the graveyard. */
  departedToGraveyard?: boolean;
  departedTriggerObject?: boolean;
  /** X is a number the surrounding reading supplies. */
  xBound?: boolean;
}

type Sentence = (text: string, opts?: PairedOptions) => Effect[] | null;

export function parsePairedSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseOnePerPlayer(s, card, opts) ??
    parseSearches(s, card, opts, sentence) ??
    parseGraveyardGroups(s, card) ??
    parseEdicts(s, alloc, card, opts, sentence) ??
    parseCounted(s, alloc, card, opts) ??
    parseShort(s, alloc, card, opts, sentence)
  );
}

/** No count slot can hold more than one permanent for each player, so this never binds. */
export const EVERY_OPPONENT = 99;

export function parseOnePerPlayer(
  s: string,
  card: OracleCard,
  opts: PairedOptions,
): Effect[] | null {
  const spell = card.types.includes('Instant') || card.types.includes('Sorcery');
  /** One optional target for each opponent; a triggered ability expands a slot per player. */
  const slot = (noun: string): number | null => {
    const clause = parseTargetClause(noun);
    if (clause === null || clause.controller !== undefined || clause.kind === 'player') return null;
    return (
      opts.allocCount?.(
        clause.kind,
        { min: 0, max: spell ? EVERY_OPPONENT : 1 },
        'opponent',
        clause.filter,
        spell ? { differentControllers: true } : { perPlayer: true },
      ) ?? null
    );
  };
  const stolen = s.match(
    /^for each opponent, gain control of up to one target (creature) that player controls until end of turn; untap those creatures; they gain haste until end of turn$/,
  );
  if (stolen !== null) {
    const targetSlot = slot(stolen[1] as string);
    return targetSlot === null
      ? null
      : [
          {
            op: 'gainControlEachChosen',
            targetSlot,
            duration: 'untilEndOfTurn',
            untap: true,
            grantHaste: true,
          },
        ];
  }
  // Luminate Primordial: each exiled creature's controller gains life equal to its power.
  if (
    s ===
    'for each opponent, exile up to one target creature that player controls and that player gains life equal to its power'
  ) {
    const targetSlot = spell ? null : slot('creature');
    return targetSlot === null
      ? null
      : [{ op: 'exileEachChosen', targetSlot, controllersGainPower: true }];
  }
  if (!spell) return null;
  const destroyed = s.match(
    /^for any number of opponents, destroy target (.+) that player controls$/,
  );
  if (destroyed !== null) {
    const targetSlot = slot(destroyed[1] as string);
    return targetSlot === null ? null : [{ op: 'destroyEachChosen', targetSlot }];
  }
  const copied = s.match(
    /^for each opponent, you create a token that's a copy of up to one target (.+) that player controls$/,
  );
  if (copied !== null) {
    const targetSlot = slot(copied[1] as string);
    return targetSlot === null
      ? null
      : [{ op: 'createTokenCopiesOfEach', selector: allOf(), targetSlot, creator: 'you' }];
  }
  if (
    s ===
    "choose two target creatures controlled by different players; return those creatures to their owners' hands"
  ) {
    const targetSlot = opts.allocCount?.(
      'creature',
      { min: 2, max: 2 },
      undefined,
      undefined,
      DIFFERENT_CONTROLLERS,
    );
    return targetSlot === undefined ? null : [{ op: 'returnToHandEachChosen', targetSlot }];
  }
  return null;
}

const DIFFERENT_CONTROLLERS: Pick<TargetSpec, 'differentControllers'> = {
  differentControllers: true,
};

/** "Bird, Frog, Otter, or Rat": any of the listed creature types. */
function parseTypeList(text: string, card: OracleCard): Selector | null {
  const kinds = text.split(/, or |, | or /).map((noun) => parseSubject(noun, card));
  if (kinds.some((kind) => kind === null)) return null;
  return kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[]));
}

/**
 * "Exile target creature you control, then return that card …. If it's a Spirit, put a +1/+1
 * counter on it." The returned permanent is a new object (CR 400.7) that the later instruction
 * follows; "if a Pirate was exiled this way" asks what the creature was as it left.
 */
export function parseBlinkFollowUp(
  s: string,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const m = s.match(
    /^(exile (?:another )?target .+?, then return (?:it|that card) to the battlefield under .+? control); (.+)$/,
  );
  if (m === null) return null;
  const blink = sentence(m[1] as string);
  const [first] = blink ?? [];
  if (blink?.length !== 1 || first?.op !== 'blinkTarget' || typeof first.target !== 'number')
    return null;
  const target = first.target;
  const gains = (m[2] as string).match(/^it (gains [a-z ,]+ until end of turn)$/);
  if (gains !== null) {
    const granted = sentence(`that creature ${gains[1] as string}`, { lastTarget: target });
    return granted === null ? null : [first, ...granted];
  }
  const then = (m[2] as string).match(
    /^if (?:(it's|that creature is) an? (.+)|an? (.+) was exiled this way), (.+)$/,
  );
  if (then === null) return null;
  const kind = parseTypeList((then[2] ?? then[3]) as string, card);
  const inner = sentence((then[4] as string).replace(/ on it$/, ' on that creature'), {
    lastTarget: target,
  });
  if (kind === null || inner === null) return null;
  const was: Condition = { kind: 'targetWas', target, selector: kind };
  // "It" and "that creature" are the permanent that came back, as it is now; "exiled this way" is
  // the one that left, token or not (rulings of Splash Portal and Siren's Ruse).
  return then[1] !== undefined
    ? [
        first,
        {
          op: 'conditionalEffect',
          condition: { kind: 'triggerObjectMatches', selector: kind },
          checkTarget: target,
          then: inner,
          else: [],
        },
      ]
    : [first, { op: 'conditionalEffect', condition: was, then: inner, else: [] }];
}

/**
 * "Each player may search their library for up to two basic land cards, put them onto the
 * battlefield, then shuffle", "that creature's controller may search …", "its controller searches
 * …, puts it onto the battlefield tapped with a stun counter on it, then shuffles".
 */
function parseSearches(
  s: string,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  const removed = s.match(/^(destroy up to one target .+?); (its controller .+)$/);
  const search = (removed?.[2] ?? s).match(
    /^(each player|its controller|that creature's controller) (may )?search(?:es)? their library for (an?|up to \w+) (.+? cards?), puts? (?:it|them|that card) onto the battlefield( tapped)?( with a stun counter on it)?, then shuffles?$/,
  );
  if (search === null) return null;
  // The plain "its controller may search …" after one target has a reading of its own
  // (`removeTargetAndControllerMaySearchBasicLand`), which asks one question instead of two.
  if (search[1] === 'its controller' && removed === null && search[6] === undefined) return null;
  const count = /^an?$/.test(search[3] as string)
    ? 1
    : parseAmount((search[3] as string).slice('up to '.length));
  const filter = parseSearchFilter(`a ${(search[4] as string).replace(/cards$/, 'card')}`, card);
  if (count === null || count < 1 || filter === null) return null;
  const who = search[1] as string;
  let players: Extract<Effect, { op: 'playersSearchLibrary' }>['players'];
  const before: Effect[] = [];
  if (who === 'each player') players = 'each';
  else if (who === "that creature's controller") {
    // The event player is the dying creature's controller as it last was (CR 603.10a).
    if (opts.subjectController !== true) return null;
    players = 'eventPlayer';
  } else if (removed !== null) {
    const destroy = sentence(removed[1] as string);
    if (destroy === null) return null;
    before.push(...destroy);
    players = 'removedControllers';
  } else {
    if (opts.lastTarget === undefined) return null;
    players = { controllerOf: opts.lastTarget };
  }
  return [
    ...before,
    {
      op: 'playersSearchLibrary',
      players,
      filter,
      destination: { zone: 'battlefield', ...(search[5] === undefined ? {} : { tapped: true }) },
      ...(search[2] === undefined ? {} : { optional: true as const }),
      ...(count === 1 ? {} : { count }),
      ...(search[6] === undefined ? {} : { withCounter: 'stun' }),
    },
  ];
}

function parseGraveyardGroups(s: string, card: OracleCard): Effect[] | null {
  const back = s
    .replace(/^return (to your hand|to the battlefield) (all .+)$/, 'return $2 $1')
    .replace(/^put (onto the battlefield under your control) (all .+)$/, 'return $2 $1')
    .match(
      /^return all (.+?) cards (in your graveyard|in all graveyards) (that were put there from .+? this turn) (to your hand|to the battlefield|onto the battlefield under your control)$/,
    );
  if (back !== null) {
    const kind = parseCardFilterPhrase(`${back[1] as string} card`, card);
    const { arrival } = splitPutThereThisTurn(`cards ${back[2] as string} ${back[3] as string}`);
    const all = back[2] === 'in all graveyards';
    if (kind === null || arrival === undefined) return null;
    // Only "under your control" says what happens to other players' cards.
    if (all !== (back[4] === 'onto the battlefield under your control')) return null;
    return [
      {
        op: back[4] === 'to your hand' ? 'graveyardToHandEach' : 'graveyardToBattlefieldEach',
        filter: allOf(kind, arrival),
        ...(all ? { scope: 'all' as const } : {}),
      },
    ];
  }
  const random = s.match(
    /^choose a card at random in your graveyard; if it's an? ([a-z]+) card, put it onto the battlefield; otherwise, put it into your hand$/,
  );
  if (random !== null) {
    const battlefieldIf = parseCardFilterPhrase(`${random[1] as string} card`, card);
    return battlefieldIf === null
      ? null
      : [
          {
            op: 'returnRandomFromGraveyard',
            filter: allOf(),
            count: 1,
            to: 'hand',
            battlefieldIf,
          },
        ];
  }
  return null;
}

/** "Two nonland, nontoken permanents": how many, and which. */
function parseSacrificed(text: string, card: OracleCard): { filter: Selector; n: number } | null {
  const m = text.match(/^(an?|\w+) (.+)$/);
  const n = m === null ? null : /^an?$/.test(m[1] as string) ? 1 : parseAmount(m[1] as string);
  if (m === null || n === null || n < 1) return null;
  if (/^nonland, nontoken permanents?$/.test(m[2] as string))
    return { filter: allOf(NONLAND, not(IS_TOKEN)), n };
  const filter = parseMassSubject(m[2] as string, card);
  return filter === null ? null : { filter, n };
}

function parseEdicts(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  const unless = s.match(
    /^target opponent may sacrifice (.+?) of their choice; if they don't, (.+)$/,
  );
  if (unless !== null) {
    const what = parseSacrificed(unless[1] as string, card);
    const target = alloc('player', undefined, 'opponent');
    const otherwise = sentence(unless[2] as string);
    if (what === null || otherwise === null || typeof target !== 'number') return null;
    return [
      {
        op: 'playersMayAvoid',
        target,
        ways: [
          { how: 'sacrifice', filter: what.filter, ...(what.n === 1 ? {} : { count: what.n }) },
        ],
        otherwise,
      },
    ];
  }
  // "Target opponent sacrifices a creature or planeswalker of their choice, discards a card, and
  // loses 3 life" (Archon of Cruelty): one player, in the order written (CR 608.2c).
  const edict = s.match(
    /^target (opponent|player) sacrifices an? ([^,]+?) of their choice(?:, (discards [a-z]+ cards?), and (loses \d+ life))?$/,
  );
  if (edict === null) return null;
  const kinds = (edict[2] as string).split(' or ').map((noun) => parseMassSubject(noun, card));
  if (kinds.some((kind) => kind === null)) return null;
  const target = alloc('player', undefined, edict[1] === 'opponent' ? 'opponent' : undefined);
  if (typeof target !== 'number') return null;
  const effects: Effect[] = [
    {
      op: 'sacrificeTargetPlayerCreature',
      target,
      filter: kinds.length === 1 ? (kinds[0] as Selector) : anyOf(...(kinds as Selector[])),
    },
  ];
  for (const more of [edict[3], edict[4]]) {
    if (more === undefined) continue;
    const then = sentence(`that player ${more}`, { lastPlayerTarget: target });
    if (then === null) return null;
    effects.push(...then);
  }
  return effects;
}

/** Amounts counted in one player's graveyard, or among the creatures attacking alongside. */
function parseCounted(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
): Effect[] | null {
  const inGraveyard = (kinds: string, target: number): Value | null => {
    // "Instant and sorcery cards" are the cards of either type.
    const filter = parseCardFilterPhrase(`${kinds.replace(' and ', ' or ')} card`, card);
    return filter === null ? null : { kind: 'cardsInTargetGraveyard', target, filter };
  };
  const drawn = s.match(
    /^you draw x cards and you lose x life, where x is the number of (.+?) cards in target player's graveyard$/,
  );
  if (drawn !== null) {
    const target = alloc('player');
    const x = typeof target === 'number' ? inGraveyard(drawn[1] as string, target) : null;
    return x === null
      ? null
      : [
          {
            op: 'lockXThen',
            x,
            then: [
              { op: 'draw', count: X },
              { op: 'loseLife', amount: X },
            ],
          },
        ];
  }
  const army = s.match(
    /^(?:then )?amass ([a-z]+)s x, where x is the number of (.+?) cards in that player's graveyard$/,
  );
  if (army !== null) {
    const { lastPlayerTarget } = opts;
    const count =
      lastPlayerTarget === undefined ? null : inGraveyard(army[2] as string, lastPlayerTarget);
    if (count === null) return null;
    const subtype = `${(army[1] as string).charAt(0).toUpperCase()}${(army[1] as string).slice(1)}`;
    return [{ op: 'amass', subtype, count }];
  }
  if (
    s ===
      'it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it' &&
    opts.triggerObject === true
  )
    return [
      {
        op: 'pumpUntilEot',
        target: 'triggerObject',
        power: { kind: 'attackersSharingTypeWithTriggerObject' },
        toughness: 0,
      },
    ];
  return null;
}

function parseShort(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  // A copy's controller always may choose new targets for it (CR 707.10c).
  if (s === 'copy that ability; you may choose new targets for the copy')
    return [{ op: 'copyActivatedAbility' }];
  if (s === 'each other player draws a card' && opts.eventPlayer === true)
    return [{ op: 'eachPlayerDraws', scope: 'all', count: constant(1), exceptEventPlayer: true }];
  if (s === "each of that player's opponents may draw a card" && opts.eventPlayer === true)
    return [{ op: 'eachPlayerMayDraw', exceptEventPlayer: true }];
  if (
    s ===
      'that player puts the cards in their hand on the bottom of their library in any order, then draws that many cards' &&
    opts.eventPlayer === true
  )
    return [{ op: 'handToLibraryBottomThenDraw', target: 'eventPlayer' }];

  const rummage = s.match(
    /^then you may discard (a|two|three) cards?; if you do, (draw [a-z]+ cards?)$/,
  );
  if (rummage !== null) {
    const then = sentence(rummage[2] as string);
    const count = rummage[1] === 'a' ? 1 : (parseAmount(rummage[1] as string) ?? 0);
    return then === null || count < 1
      ? null
      : [{ op: 'discardOneThen', then, optional: true, ...(count === 1 ? {} : { count }) }];
  }

  // "Choose a creature type. Other permanents you control of that type gain …" (Selfless
  // Safewright).
  const typed = s.match(
    /^choose a creature type; other permanents you control of that type (gain [a-z ,]+ until end of turn)$/,
  );
  if (typed !== null) {
    const then = sentence(`other permanents you control of the chosen type ${typed[1] as string}`);
    return then === null ? null : [{ op: 'chooseCreatureTypeThen', then }];
  }

  // "For each creature target player controls, create a token that's a copy of that creature."
  const legion = s.match(
    /^for each ([a-z]+) target player controls, create a token that's a copy of that \1$/,
  );
  if (legion !== null) {
    const selector = parseMassSubject(legion[1] as string, card);
    return selector === null
      ? null
      : [
          {
            op: 'createTokenCopiesOfEach',
            selector,
            creator: 'you',
            controlledBy: alloc('player'),
          },
        ];
  }

  // "Return all permanents to their owners' hands except for Giants, Wizards, and lands."
  const except = s.match(/^return all permanents to their owners' hands except for (.+)$/);
  if (except !== null) {
    const spared = (except[1] as string)
      .split(/, and |, | and /)
      .map((noun) => parseMassSubject(noun, card));
    if (spared.some((kind) => kind === null)) return null;
    return [{ op: 'returnToHandEach', selector: not(anyOf(...(spared as Selector[]))) }];
  }

  const { lastTarget } = opts;
  // "Until end of turn, it gains haste and becomes a Pirate in addition to its other types."
  const becomes = s.match(
    /^(?:until end of turn, )?it (gains [a-z ,]+?) and becomes an? ([a-z]+) in addition to its other types(?: until end of turn)?$/,
  );
  if (becomes !== null && lastTarget !== undefined) {
    const granted = sentence(`that creature ${becomes[1] as string} until end of turn`);
    const kind = parseSubject(becomes[2] as string, card);
    if (granted === null || kind?.kind !== 'subtype') return null;
    return [...granted, { op: 'addSubtypesUntilEot', target: lastTarget, subtypes: [kind.value] }];
  }
  // Finding fewer than the printed number is always allowed (CR 701.23b).
  const exact = s.match(/^search your library for (two|three|four|five) (basic land cards, .+)$/);
  if (exact !== null)
    return sentence(`search your library for up to ${exact[1] as string} ${exact[2] as string}`);

  return null;
}

/** "Target creature you control other than ~" (Rosie Cotton) is "another target creature …". */
export function otherThanSelf(body: string): string {
  return body.replace(/\b(?:a )?target ([a-z ]+? you control) other than ~/, 'another target $1');
}

/** "Put one of them onto the battlefield" / "put them onto the battlefield tapped", in a trigger. */
export function parseEventCardsToBattlefield(body: string): Effect[] | null {
  const m = body.match(/^put (one of them|them) onto the battlefield( tapped)?\.?$/);
  return m === null
    ? null
    : [
        {
          op: 'graveyardEventCardsToBattlefield',
          pick: m[1] === 'them' ? 'all' : 'one',
          ...(m[2] === undefined ? {} : { tapped: true as const }),
        },
      ];
}
