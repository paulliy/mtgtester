/**
 * Instructions that sort cards or count what a player gave up, printed as several sentences that
 * only mean something together: piles (Fact or Fiction), searches an opponent splits (Gifts
 * Ungiven), clash, parley, "sacrifice any number of lands" (Scapeshift), a hand traded for new
 * cards (Snort), and what follows a creature card returned to the battlefield (Defy Death).
 */
import type { OracleCard } from '@mtg/shared';
import type { Effect, SplitSearchPlace } from '../ability';
import { allOf, ofType, type Selector } from '../selector';
import { constant, type Value } from '../value';
import { parseDynamicCountValue } from './amount';
import type { PairedOptions } from './paired-forms';
import {
  ANNOUNCED_X,
  parseCardFilterPhrase,
  parseMassSubject,
  parseSearchFilter,
  parseTargetClause,
  type SlotAllocator,
} from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };

type Fragments = [merged: string, printed: string][];

const FORMS: readonly RegExp[] = [
  /\b(reveal the top [a-z]+ cards of your library)\. (An opponent separates those cards into two piles)\. (Put one pile into your hand and the other into your graveyard)(?=\.|$)/i,
  /\b((?:reveal|look at) the top [a-z ]+? cards of your library and separate them into (?:two piles|a face-down pile and a face-up pile))\. (An opponent chooses one of (?:those|the) piles)\. (Put that pile into your hand and the other into your graveyard)(?=\.|$)/i,
  /\b(choose an opponent)\. (They look at the top [a-z]+ cards of your library and separate them into a face-down pile and a face-up pile)\. (Put one pile into your hand and the other into your graveyard)(?=\.|$)/i,
  /\b(search your library for [^."\n]+? and reveal them)\. ((?:Target|An) opponent chooses (?:one|two of those cards))\. (Put (?:that card|the chosen cards) into your (?:hand|graveyard) and the rest [^."\n]+|Shuffle the chosen cards into your library and put the rest into your hand)(?:\. (Then shuffle))?(?=\.|$)/i,
  /\b(clash with an opponent)\. (If you win, (?!at |repeat )[^."\n]+)(?=\.|$)/i,
  /\b(you [^."\n]+, then clash with an opponent)\. (If you win, repeat this process)(?=\.|$)/i,
  /\b(each player reveals the top card of their library)\. (For each (?:non)?land card revealed this way, you [^."\n]+)(?:\. (Then creatures you control get \+1\/\+1 until end of turn for each nonland card revealed this way))?(?=\.|$)/i,
  /\b(sacrifice any number of [^."\n]+)\. ([^."\n]+ deals that much damage to any target|Draw a card for each permanent sacrificed this way|Search your library for up to that many [^."\n]+, then shuffle)(?=\.|$)/i,
  /\b(each player may discard their hand and draw [a-z]+ cards)\. (Then [^."\n]+ deals \d+ damage to each opponent who discarded their hand this way)(?=\.|$)/i,
  /\b(you may put a card from your hand on the bottom of your library)\. (If you do, draw a card)(?=\.|$)/i,
  /\b(look at the top three cards of your library)\. (Put one of those cards into your hand, one [^,."\n]+, and one on the bottom of your library)(?=\.|$)/i,
  /\b(look at the top [a-z]+ cards of your library)\. (You may put an? [a-z ]+ from among them onto the battlefield(?: tapped)?)\. (If you don't, put a card from among them into your hand)\. (Put the rest on the bottom of your library in a random order)(?=\.|$)/i,
  /\b(target player sacrifices an? [^."\n]+ of their choice)\. (You (?:gain life equal to that creature's toughness|create X [^."\n]+, where X is that creature's toughness))(?=\.|$)/i,
  /\b(tap all [^."\n]+ creatures)\. (Those creatures don't untap during their controllers' next untap steps)(?=\.|$)/i,
  /\b(return target creature card from your graveyard to the battlefield)\. (If it's an? [a-z]+, put [^."\n]+ on it)(?=\.|$)/i,
  /\b(return target [^."\n]+ from your graveyard to the battlefield)\. (If a creature enters this way, it enters with an additional \+1\/\+1 counter on it)(?=\.|$)/i,
  /\b(return target creature card [^."\n]+ to the battlefield)\. (Put an? [a-z]+ counter on it)\. (It's an? [a-z]+ in addition to its other types)(?=\.|$)/i,
  /\b(return up to [a-z]+ target [^."\n]+ from your graveyard to the battlefield)\. (Put an? \+1\/\+1 counter on each of those creatures)(?=\.|$)/i,
  /\b(search your library for a creature card with mana value X or less, where X is [^."\n]+)\. (Put that card onto the battlefield, then shuffle)(?=\.|$)/i,
  /\b(tap target [^."\n]+)\. (That permanent doesn't untap during its controller's next untap step)(?=\.|$)/i,
];

/** Sentences of these forms that only mean something read together, as one sentence. */
export function mergePileForms(line: string, fragments: Fragments): string {
  return mergeForms(FORMS, line, fragments);
}

/** Each match of `forms` in `line` as one sentence, its captured parts joined with "; ". */
export function mergeForms(forms: readonly RegExp[], line: string, fragments: Fragments): string {
  return forms.reduce(
    (text, form) =>
      text.replace(form, (...match: unknown[]) => {
        const whole = match[0] as string;
        // The captured sentences, an absent optional one left out.
        const merged = (match.slice(1, -2) as (string | undefined)[])
          .filter((part): part is string => part !== undefined)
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

type Sentence = (text: string, opts?: PairedOptions) => Effect[] | null;

export function parsePileSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: PairedOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parsePiles(s, card, opts) ??
    parseSplitSearch(s, alloc, card) ??
    parseShared(s, sentence) ??
    parseAnyNumber(s, alloc, card) ??
    parseLibrary(s, card) ??
    parseReturned(s, card, sentence) ??
    parseRest(s, alloc, card, sentence)
  );
}

/**
 * A spell's "target creature with mana value X [or less]" (Repeal, Entrancing Melody), where X is
 * the one announced with it, reworded so the target reader knows which X it is.
 */
export function markSpellX(s: string, card: OracleCard): string | null {
  if (!announcesX(card) || !isSpell(card) || /\bwhere x\b/.test(s)) return null;
  const marked = s.replace(/( target [^."]*? with mana value )x\b/, `$1${ANNOUNCED_X}`);
  return marked === s ? null : marked;
}

const announcesX = (card: OracleCard): boolean => (card.manaCost ?? '').includes('{X}');
const isSpell = (card: OracleCard): boolean =>
  card.types.includes('Instant') || card.types.includes('Sorcery');

function parsePiles(s: string, card: OracleCard, opts: PairedOptions): Effect[] | null {
  const open = s.match(
    /^reveal the top ([a-z]+) cards of your library; an opponent separates those cards into two piles; put one pile into your hand and the other into your graveyard$/,
  );
  const closed = s.match(
    /^choose an opponent; they look at the top ([a-z]+) cards of your library and separate them into a face-down pile and a face-up pile; put one pile into your hand and the other into your graveyard$/,
  );
  const yours = s.match(
    /^(reveal|look at) the top ([a-z]+)( plus one)? cards of your library and separate them into (two piles|a face-down pile and a face-up pile); an opponent chooses one of (?:those|the) piles; put that pile into your hand and the other into your graveyard$/,
  );
  if (yours !== null) {
    // Revealed cards go into two open piles, looked-at ones into a closed and an open one.
    const faceDown = yours[4] !== 'two piles';
    if (faceDown !== (yours[1] === 'look at')) return null;
    const x = yours[2] === 'x';
    if (x && (!announcesX(card) || !isSpell(card) || opts.eventPlayer === true)) return null;
    const n = x ? 0 : parseAmount(yours[2] as string);
    if (n === null || (!x && yours[3] !== undefined)) return null;
    const count: Value = !x
      ? constant(n)
      : yours[3] === undefined
        ? X
        : { kind: 'plus', of: X, n: 1 };
    return [
      { op: 'pilesFromTop', count, separator: 'you', ...(faceDown ? { faceDown: true } : {}) },
    ];
  }
  const m = open ?? closed;
  const n = m === null ? null : parseAmount(m[1] as string);
  if (n === null) return null;
  return [
    {
      op: 'pilesFromTop',
      count: constant(n),
      separator: 'opponent',
      ...(closed === null ? {} : { faceDown: true as const }),
    },
  ];
}

const PLACES: Record<string, SplitSearchPlace> = {
  'into your hand': 'hand',
  'into your graveyard': 'graveyard',
  'onto the battlefield tapped': 'battlefieldTapped',
};

function parseSplitSearch(s: string, alloc: SlotAllocator, card: OracleCard): Effect[] | null {
  const m = s.match(
    /^search your library for (up to )?([a-z]+) (.*?)cards(?: with different (names|powers))? and reveal them; (target|an) opponent chooses (one|two of those cards); (.+?)(?:(?:, |; )then shuffle)$/,
  );
  // "Shuffle the chosen cards into your library" is the shuffle itself.
  const kept = s.match(
    /^search your library for (up to )?([a-z]+) (.*?)cards(?: with different (names|powers))? and reveal them; (target|an) opponent chooses (one|two of those cards); (shuffle the chosen cards into your library and put the rest into your hand)$/,
  );
  const read = m ?? kept;
  if (read === null) return null;
  const max = parseAmount(read[2] as string);
  const noun = (read[3] as string).trim();
  const filter = noun === '' ? allOf() : parseSearchFilter(`a ${noun} card`, card);
  let places: [SplitSearchPlace, SplitSearchPlace] = ['library', 'hand'];
  if (m !== null) {
    const put = (m[7] as string).match(
      /^put (?:that card|the chosen cards) (into your hand|into your graveyard) and the rest (into your hand|into your graveyard|onto the battlefield tapped)$/,
    );
    if (put === null) return null;
    places = [PLACES[put[1] as string]!, PLACES[put[2] as string]!];
  }
  if (max === null || max < 1 || filter === null) return null;
  // Only a search for cards of any kind has to find them all.
  if (read[1] === undefined && noun !== '') return null;
  const target = read[5] === 'target' ? alloc('player', undefined, 'opponent') : undefined;
  return [
    {
      op: 'opponentSplitsSearch',
      filter,
      max,
      ...(read[1] === undefined ? { exact: true as const } : {}),
      ...(read[4] === undefined ? {} : { different: read[4] as 'names' | 'powers' }),
      ...(target === undefined ? {} : { target }),
      opponentChooses: read[6] === 'one' ? 1 : 2,
      chosen: places[0],
      others: places[1],
    },
    { op: 'shuffle' },
  ];
}

/** Clash and parley. */
function parseShared(s: string, sentence: Sentence): Effect[] | null {
  const repeated = s.match(
    /^(you .+), then clash with an opponent; if you win, repeat this process$/,
  );
  if (repeated !== null) {
    const process = sentence(repeated[1] as string);
    return process === null ? null : [{ op: 'clash', process, win: [] }];
  }
  const clash = s.match(/^clash with an opponent; if you win, (.+)$/);
  if (clash !== null) {
    const win = sentence(clash[1] as string);
    return win === null ? null : [{ op: 'clash', win }];
  }
  const parley = s.match(
    /^each player reveals the top card of their library; for each (non)?land card revealed this way, you create an? (.+?) token( with [a-z]+)?(; then creatures you control get \+1\/\+1 until end of turn for each nonland card revealed this way)?$/,
  );
  if (parley === null) return null;
  const tokens = sentence(
    `create x ${parley[2] as string} tokens${parley[3] ?? ''}`,
    // X is this reading's own count, not one the card announces.
    { xBound: true },
  );
  if (tokens === null) return null;
  const pump: Effect[] | undefined =
    parley[4] === undefined
      ? undefined
      : [
          {
            op: 'pumpEachUntilEot',
            selector: allOf({ kind: 'controller', who: 'you' }, ofType('Creature')),
            power: X,
            toughness: X,
          },
        ];
  if (parley[1] !== undefined)
    return pump === undefined ? [{ op: 'parley', perNonland: tokens }] : null;
  return [{ op: 'parley', perLand: tokens, ...(pump === undefined ? {} : { perNonland: pump }) }];
}

/** Any number of permanents or cards given up, and what is counted from them. */
function parseAnyNumber(s: string, alloc: SlotAllocator, card: OracleCard): Effect[] | null {
  if (s === 'discard any number of cards, then draw that many cards')
    return [{ op: 'discardAnyNumberThenDraw', who: 'you' }];
  if (s === 'each player discards any number of cards, then draws that many cards')
    return [{ op: 'discardAnyNumberThenDraw', who: 'each' }];
  const hands = s.match(
    /^each player may discard their hand and draw ([a-z]+) cards(?:; then (?:~|this [a-z]+) deals (\d+) damage to each opponent who discarded their hand this way)?$/,
  );
  if (hands !== null) {
    const count = parseAmount(hands[1] as string);
    return count === null
      ? null
      : [
          {
            op: 'eachPlayerMayDiscardHandThenDraw',
            count,
            ...(hands[2] === undefined ? {} : { damageToOpponents: Number(hands[2]) }),
          },
        ];
  }
  const m = s.match(/^sacrifice any number of ([^;]+); (.+)$/);
  if (m === null) return null;
  const selector = parseMassSubject((m[1] as string).replace(/,? and\/or /, ', and '), card);
  if (selector === null) return null;
  let then: Effect[];
  if (/^(?:~|this [a-z]+) deals that much damage to any target$/.test(m[2] as string))
    then = [{ op: 'dealDamage', target: alloc('anyTarget'), amount: X }];
  else if (m[2] === 'draw a card for each permanent sacrificed this way')
    then = [{ op: 'draw', count: X }];
  else {
    const search = (m[2] as string).match(
      /^search your library for up to that many (.+?) cards, put them onto the battlefield( tapped)?, then shuffle$/,
    );
    const filter =
      search === null ? null : parseSearchFilter(`a ${search[1] as string} card`, card);
    if (search === null || filter === null) return null;
    then = [
      {
        op: 'searchLibraryAnyNumber',
        filter,
        destination: { zone: 'battlefield', ...(search[2] === undefined ? {} : { tapped: true }) },
        max: X,
      },
      { op: 'shuffle' },
    ];
  }
  return [{ op: 'sacrificeAnyNumberThen', selector, then }];
}

function parseLibrary(s: string, card: OracleCard): Effect[] | null {
  if (
    s === 'you may put a card from your hand on the bottom of your library; if you do, draw a card'
  )
    return [{ op: 'putAnyFromHandOnBottomThenDraw', extra: 0, max: 1 }];
  const mill = s.match(/^you may mill (two|three|four|five) cards$/);
  if (mill !== null) return [{ op: 'mayMill', count: parseAmount(mill[1] as string) ?? 0 }];
  // The shuffle comes before the cards go on top, so the search does it itself.
  const onTop = s.match(
    /^search your library for (any number of|up to [a-z]+) (.+?) cards, reveal them, then shuffle and put those cards on top in any order$/,
  );
  if (onTop !== null) {
    const filter = parseSearchFilter(`a ${onTop[2] as string} card`, card);
    const upTo = (onTop[1] as string).match(/^up to (.+)$/);
    const max = upTo === null ? undefined : parseAmount(upTo[1] as string);
    if (filter === null || max === null) return null;
    return [
      {
        op: 'searchLibraryAnyNumber',
        filter,
        destination: { zone: 'libraryTop' },
        ...(max === undefined ? {} : { max: constant(max) }),
        reveal: true,
      },
    ];
  }
  if (s === 'search your library for a card, then shuffle and put that card third from the top')
    return [
      {
        op: 'searchLibraryAnyNumber',
        filter: allOf(),
        destination: { zone: 'libraryTop' },
        max: constant(1),
        onePutAt: 3,
      },
    ];
  const split = s.match(
    /^look at the top three cards of your library; put one of those cards into your hand, one (on top of your library|into your graveyard), and one on the bottom of your library$/,
  );
  if (split !== null)
    return [
      {
        op: 'splitTopCards',
        places: [
          'hand',
          split[1] === 'into your graveyard' ? 'graveyard' : 'libraryTop',
          'libraryBottom',
        ],
      },
    ];
  const orHand = s.match(
    /^look at the top ([a-z]+) cards of your library; you may put (an? [a-z ]+) from among them onto the battlefield( tapped)?; if you don't, put a card from among them into your hand; put the rest on the bottom of your library in a random order$/,
  );
  if (orHand !== null) {
    const count = parseAmount(orHand[1] as string);
    const filter = parseSearchFilter(orHand[2] as string, card);
    if (count === null || filter === null) return null;
    return [
      {
        op: 'lookAtTopN',
        count,
        mayPut: {
          filter,
          destination: {
            zone: 'battlefield',
            ...(orHand[3] === undefined ? {} : { tapped: true }),
          },
        },
        elseOneToHand: true,
        rest: 'bottomRandom',
      },
    ];
  }
  // "… with mana value X or less, where X is 2 plus the sacrificed creature's mana value"
  // (Eldritch Evolution), "… equal to 1 plus … with an additional +1/+1 counter on it" (Neoform).
  const evolve = s.match(
    /^search your library for a creature card with mana value (?:x or less, where x is (.+?); put that card onto the battlefield|equal to (.+?), put that card onto the battlefield with an additional (\+1\/\+1) counter on it), then shuffle$/,
  );
  if (evolve === null) return null;
  const text = ((evolve[1] ?? evolve[2]) as string).match(
    /^(\d+) plus (the sacrificed creature's mana value)$/,
  );
  const of = text === null ? null : parseDynamicCountValue(text[2] as string, card);
  if (text === null || of === null) return null;
  const bound: Value = { kind: 'plus', of, n: Number(text[1]) };
  return [
    {
      op: 'searchLibrary',
      filter: ofType('Creature'),
      destinations: [{ zone: 'battlefield' }],
      ...(evolve[1] === undefined
        ? { exactManaValue: bound, withCounter: '+1/+1' }
        : { maxManaValue: bound }),
    },
    { op: 'shuffle' },
  ];
}

/** What the next sentence says about a card just returned from the graveyard. */
function parseReturned(s: string, card: OracleCard, sentence: Sentence): Effect[] | null {
  const m = s.match(/^(return (?:up to [a-z]+ )?target .+? to the battlefield); (.+)$/);
  if (m === null) return null;
  const more = m[2] as string;
  const enters =
    more === 'if a creature enters this way, it enters with an additional +1/+1 counter on it';
  const each = more === 'put a +1/+1 counter on each of those creatures';
  const being = more.match(/^if it's an? ([a-z]+), (put .+ on it)$/);
  const flying = more.match(
    /^put an? ([a-z]+) counter on it; it's an? ([a-z]+) in addition to its other types$/,
  );
  if (!enters && !each && being === null && flying === null) return null;
  const effects = sentence(
    flying === null
      ? (m[1] as string)
      : `${m[1] as string}; it's a ${flying[2] as string} in addition to its other types`,
  );
  const last = effects?.[0];
  if (effects?.length !== 1 || last === undefined) return null;
  if (each) return last.op === 'reanimateEachChosen' ? [{ ...last, counter: '+1/+1' }] : null;
  if (last.op !== 'graveyardToBattlefield' || typeof last.target !== 'number') return null;
  if (enters) return [{ ...last, counterIfCreature: true }];
  if (being !== null) {
    const put = (being[2] as string).match(/^put (an?|[a-z]+) (\S+) counters? on it$/);
    const matching = parseMassSubject(being[1] as string, card);
    const count =
      put === null ? null : /^an?$/.test(put[1] as string) ? 1 : parseAmount(put[1] as string);
    if (matching === null || put === null || count === null) return null;
    return [{ ...last, thenCounters: { counter: put[2] as string, count, matching } }];
  }
  if (flying === null) return null;
  return [{ ...last, thenCounters: { counter: flying[1] as string, count: 1 } }];
}

function parseRest(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const stuck = s.match(/^(.+? you control) don't untap during your next untap step$/);
  if (stuck !== null) {
    const selector = parseMassSubject(stuck[1] as string, card);
    return selector === null ? null : [{ op: 'skipNextUntapEach', selector }];
  }
  const tapped = s.match(
    /^tap all (.+?); those creatures don't untap during their controllers' next untap steps$/,
  );
  if (tapped !== null) {
    const selector = parseMassSubject(tapped[1] as string, card);
    return selector === null
      ? null
      : [
          { op: 'tapEach', selector },
          { op: 'skipNextUntapEach', selector },
        ];
  }
  const one = s.match(
    /^tap target (.+?); that permanent doesn't untap during its controller's next untap step$/,
  );
  if (one !== null) {
    const clause = parseTargetClause(one[1] as string);
    if (clause === null || clause.kind === 'player') return null;
    const target = alloc(clause.kind, clause.filter, clause.controller);
    return [
      { op: 'tapTarget', target },
      { op: 'skipNextUntapTarget', target },
    ];
  }
  const vapors = s.match(
    /^(target player sacrifices an? .+? of their choice); you (gain life equal to that creature's toughness|create x .+, where x is that creature's toughness)$/,
  );
  if (vapors !== null) {
    const edict = sentence(vapors[1] as string)?.[0];
    const then = sentence(
      `${(vapors[2] as string).startsWith('gain') ? 'you ' : ''}${(vapors[2] as string).replace('that creature', 'the sacrificed creature')}`,
    );
    return edict?.op !== 'sacrificeTargetPlayerCreature' || then === null
      ? null
      : [{ ...edict, then }];
  }
  const mana = s.match(
    /^add x mana in any combination of \{([wubrg])\} and\/or \{([wubrg])\}, where x is (the sacrificed creature's mana value)$/,
  );
  if (mana !== null) {
    const amount = parseDynamicCountValue(mana[3] as string, card);
    const colors = [mana[1], mana[2]].map((c) => (c as string).toUpperCase() as 'B');
    return amount === null ? null : [{ op: 'addMana', amount, colors }];
  }
  const two = s.match(
    /^(?:then )?return up to one ([a-z]+) card and up to one ([a-z]+) card from your graveyard to your hand$/,
  );
  if (two === null) return null;
  const kinds = [two[1], two[2]].map((noun) =>
    parseCardFilterPhrase(`${noun as string} card`, card),
  );
  if (kinds.some((kind) => kind === null)) return null;
  return (kinds as Selector[]).map((filter) => ({
    op: 'returnCardFromGraveyardToHand',
    filter,
    upTo: 1,
  }));
}
