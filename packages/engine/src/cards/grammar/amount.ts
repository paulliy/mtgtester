/**
 * Amount phrases for the card grammar (ADR 0038): the counts and quantities rules text writes in
 * an amount position ("two", "X", "that many", "the number of creatures you control", "your
 * devotion to black"), parsed to a `Value`. A phrase this module does not know returns null, and
 * null leaves the card unmodeled.
 */

import type { Color, OracleCard } from '@mtg/shared';
import { COLOR_WORDS, parseAmount } from './words';
import {
  ANY_SPELL,
  parseCardFilterPhrase,
  parseMassSubject,
  parseSpellFilter,
  parseSubject,
} from './subject';
import { ENTERED_THIS_TURN, YOURS, allOf, anyOf, ofType } from '../selector';
import type { Selector } from '../selector';
import type { Value } from '../value';
import { constant } from '../value';
import { noteSlotFailure } from './diagnostics';

/**
 * A count as rules text writes it, including the back-references only an event can answer.
 *
 * **"That many" is not one thing.** It refers back to the most recent quantity in the trigger
 * head, and which quantity that is depends on the head:
 *
 *   "Whenever one or more Dragons you control attack, draw **that many** cards"   → how many
 *   "Whenever a creature deals combat damage to a player, create **that many**    → how much
 *    Treasure tokens"
 *
 * So the referent is supplied by the caller (`thatMany`) rather than guessed here. Guessing
 * would make Old Gnawbone produce one Treasure per hit instead of one per damage — a silent
 * undercount, not an error.
 */
function parseCountPhraseUntraced(phrase: string, thatMany?: Value): Value | null {
  if (phrase === 'that many' || phrase === 'that much' || phrase === 'that damage') {
    return thatMany ?? null;
  }
  if (phrase === 'x') return { kind: 'xValue' };
  const n = parseAmount(phrase);
  return n === null ? null : constant(n);
}

/** Parse count clauses that depend on the source, trigger object, or current battlefield. */
function parseDynamicCountValueUntraced(
  clause: string,
  card: OracleCard,
  /** `eventPlayerHand`: "their" is the player the trigger's event names ("that player"). */
  opts: {
    triggerObject?: boolean;
    eventPlayerHand?: boolean;
    departedSelf?: boolean;
    castSpellTrigger?: boolean;
  } = {},
): Value | null {
  // Scryfall prints the typographic apostrophe; every literal below is written with the
  // straight one, and "~’s power" would otherwise miss.
  const text = clause.trim().toLowerCase().replace(/’/g, "'");
  // "For each creature destroyed this way" (Fumigate), "the number of creatures you controlled
  // that were destroyed this way" (Kaya's Wrath): what an earlier mass destroy of the same
  // resolution destroyed. Validation refuses it without one (`destroyedThisWay` scope).
  const destroyed = text.match(
    /^the number of (nontoken )?(creature|permanent)s?(?: (you controlled) that (?:were|was))? destroyed this way$/,
  );
  if (destroyed !== null) {
    return {
      kind: 'destroyedThisWay',
      ...(destroyed[1] !== undefined ? { nontoken: true } : {}),
      ...(destroyed[2] === 'creature' ? { creature: true } : {}),
      ...(destroyed[3] !== undefined ? { controlledByYou: true } : {}),
    };
  }
  // "The number of creatures exiled this way" (Sunfall), "for each card exiled this way" (Crypt
  // Incursion): what an earlier exile of the same resolution exiled (`exiledThisWay` scope).
  const exiled = text.match(
    /^the number of (creature cards?|creatures?|cards?|permanents?) exiled this way$/,
  );
  if (exiled !== null)
    return {
      kind: 'exiledThisWay',
      ...((exiled[1] as string).startsWith('creature') ? { creature: true as const } : {}),
    };
  // "Half the number of Zombies you control, rounded down" (Endless Ranks of the Dead).
  const half = text.match(/^half (.+), rounded (up|down)$/);
  if (half !== null) {
    const of = parseDynamicCountValue(half[1] as string, card, opts);
    return of === null ? null : { kind: 'half', of, round: half[2] as 'up' | 'down' };
  }
  // "The number of creatures that died under your control this turn" (Liliana's Standard Bearer),
  // "each nontoken creature put into your graveyard from the battlefield this turn" (Caller of the
  // Claw): the turn's record of deaths. Only creatures are recorded.
  const died = text.match(
    /^the number of ((?:[a-z]+ )?creatures?)(?: that)? (died under your control|(?:were )?put into your graveyard from the battlefield) this turn$/,
  );
  if (died !== null) {
    const selector = parseSubject(died[1] as string, card);
    if (selector !== null)
      return {
        kind: 'turnHistoryCount',
        event: 'died',
        selector,
        who: (died[2] as string).startsWith('died') ? 'yourControl' : 'yourGraveyard',
      };
  }
  // "You gain life equal to the damage dealt this way" (Creeping Bloodsucker, Corrupt): the damage
  // an earlier instruction of the same resolution actually dealt. Validation refuses it without
  // one (`damageDealtThisWay` scope).
  if (text === 'the damage dealt this way') return { kind: 'damageDealtThisWay' };
  // "equal to the amount of excess damage dealt to that creature this way" (Hell to Pay, Goblin
  // Negotiation): the excess part of that damage (CR 120.10).
  if (
    text === 'the amount of excess damage dealt to that creature this way' ||
    text === 'the amount of excess damage dealt this way'
  )
    return { kind: 'excessDamageDealtThisWay' };
  // "the number of creatures that died this turn" (Spymaster's Vault): the state-level tally of
  // creatures put into a graveyard from the battlefield this turn, whoever controlled them
  // (CR 700.4).
  if (
    text === 'the number of creatures that died this turn' ||
    text === 'creature that died this turn'
  )
    return { kind: 'creaturesDiedThisTurn' };
  const totalPower = text.match(/^the total power of (.+)$/);
  if (totalPower !== null) {
    const selector = parseSubject(totalPower[1] as string, card);
    if (selector !== null) return { kind: 'totalPowerAmong', selector, scope: 'all' };
  }
  const devotion = text.match(/^your devotion to (white|blue|black|red|green)$/);
  if (devotion !== null)
    return { kind: 'devotionTo', color: COLOR_WORDS[devotion[1] as string] as Color };
  // The singular reaches here from the "gets +1/+1 **for each color** among permanents you
  // control" buff parse (Faeburrow Elder), which prefixes its clause with "the number of ".
  if (/^the number of colou?rs? among permanents you control$/.test(text)) {
    return { kind: 'colorsAmongPermanents' };
  }
  // Domain: "for each basic land type among lands you control" reaches here as "the number of
  // basic land type among …" from the per-each cost and buff parses.
  if (/^the number of basic land types? among lands you control$/.test(text)) {
    return { kind: 'basicLandTypesAmongLandsYouControl' };
  }
  if (
    /^the number of colors among permanents you control and spells you've cast this turn$/.test(
      text,
    )
  ) {
    return { kind: 'colorsAmongPermanentsAndSpellsCastThisTurn' };
  }
  // Party (CR 700.8): "the number of creatures in your party", or "for each creature in your
  // party" from the per-each cost parse.
  if (/^the number of creatures? in your party$/.test(text)) return { kind: 'partySize' };
  const opponents = text.match(/^(?:the )?number of opponents$/);
  if (opponents !== null) return { kind: 'countOpponents' };
  // "the number of creature cards you own in exile and in your graveyard" (Huskburster Swarm).
  const ownedAway = text.match(
    /^the number of (.+? cards?) you own in exile and in your graveyard$/,
  );
  if (ownedAway !== null) {
    const selector = parseCardFilterPhrase(ownedAway[1] as string, card);
    return selector === null
      ? null
      : { kind: 'countCardsInZone', zone: 'exileAndGraveyard', selector, owner: 'you' };
  }
  // "the greatest number of creatures a player controls" (Investigator's Journal).
  const mostControlled = text.match(/^the greatest number of (.+) a player controls$/);
  if (mostControlled !== null) {
    const selector = parseMassSubject(mostControlled[1] as string, card);
    return selector === null ? null : { kind: 'mostOnePlayerControls', selector };
  }
  // "the number of creature types among creatures you control" (Valiant Changeling).
  const creatureTypes = text.match(/^the number of creature types? among (.+) you control$/);
  if (creatureTypes !== null) {
    const selector = parseMassSubject(creatureTypes[1] as string, card);
    return selector === null
      ? null
      : { kind: 'differentAmong', by: 'creatureType', selector, scope: 'you' };
  }
  // "… among creatures you control and creature cards in your graveyard" (Ambitious Dragonborn).
  if (
    text === 'the greatest power among creatures you control and creature cards in your graveyard'
  ) {
    const selector = ofType('Creature');
    return {
      kind: 'sum',
      of: { kind: 'greatestPowerAmong', selector, scope: 'you' },
      addend: { kind: 'greatestPowerInYourGraveyard', selector },
      how: 'greater',
    };
  }
  const graveyardPower = text.match(/^the greatest power among (.+ cards) in your graveyard$/);
  if (graveyardPower !== null) {
    const selector = parseCardFilterPhrase(graveyardPower[1] as string, card);
    return selector === null ? null : { kind: 'greatestPowerInYourGraveyard', selector };
  }
  const cardsInYourZone = text.match(
    /^the number of (.+ cards?) in your (graveyard|hand|library)$/,
  );
  if (cardsInYourZone !== null) {
    const selector = parseCardFilterPhrase(cardsInYourZone[1] as string, card);
    if (selector !== null) {
      return {
        kind: 'countCardsInZone',
        zone: cardsInYourZone[2] as 'graveyard' | 'hand' | 'library',
        selector,
        owner: 'you',
      };
    }
  }
  // "The number of nontoken creatures you control that entered this turn" (Tromell).
  const enteredYours = text.match(/^the number of (.+ you control) that entered this turn$/);
  if (enteredYours !== null) {
    const selector = parseSubject(enteredYours[1] as string, card);
    return selector === null
      ? null
      : { kind: 'countPermanents', selector: allOf(selector, ENTERED_THIS_TURN), scope: 'all' };
  }
  const entered = text.match(
    /^(?:the )?number of (.+) that entered the battlefield under your control this turn$/,
  );
  if (entered !== null) {
    // "the number of Mounts and/or Vehicles": each permanent that is either, counted once.
    const sides = (entered[1] as string).split(' and/or ').map((side) => parseSubject(side, card));
    const selector =
      sides.length === 1 ? sides[0]! : anyOf(...sides.filter((side) => side !== null));
    if (sides.every((side) => side !== null) && selector !== null)
      return {
        kind: 'countPermanents',
        selector: allOf(selector, YOURS, ENTERED_THIS_TURN),
        scope: 'all',
      };
  }
  const plus = text.match(/^one plus the number of (.+)$/);
  if (plus !== null) {
    const base = parseDynamicCountValue('the number of ' + (plus[1] as string), card, opts);
    return base === null ? null : { kind: 'plus', of: base, n: 1 };
  }
  // "for each tapped land your opponents control" (Mana Geyser): tapped permanents, scoped by
  // the subject the same way the untapped count below is.
  const tapped = text.match(/^(?:the )?number of tapped (.+)$/);
  if (tapped !== null) {
    const noun = tapped[1] as string;
    const selector = parseSubject(noun, card);
    if (selector !== null)
      return {
        kind: 'countTappedPermanents',
        selector,
        scope: /\byour opponents control\b|\ban opponent controls\b/.test(noun)
          ? 'opponents'
          : /\byou control\b/.test(noun)
            ? 'you'
            : 'all',
      };
  }
  // "for each creature and/or enchantment you control" (Strength of the Harvest), "for each
  // Dwarf, Equipment, and/or Vehicle you control" (Bearded Axe): one object counts once.
  const either = text.match(/^the number of ([a-z, ]+?),? and\/or ([a-z]+) you control$/);
  if (either !== null) {
    const kinds = [...(either[1] as string).split(', '), either[2] as string].map((word) =>
      parseSubject(word, card),
    );
    if (kinds.some((kind) => kind === null)) return null;
    return {
      kind: 'countPermanents',
      selector: allOf(anyOf(...(kinds as Selector[])), YOURS),
      scope: 'you',
    };
  }
  // "for each Aura and Equipment attached to it / to ~" (Thran Power Suit, Kellan).
  const attachments = text.match(
    /^the number of aura and equipment attached to (?:~|this creature)$/,
  );
  if (attachments !== null) return { kind: 'aurasAttachedToSource', subtype: 'AuraOrEquipment' };
  const number = text.match(/^(?:the )?number of (.+)$/);
  if (number !== null) {
    const noun = number[1] as string;
    const selector = parseSubject(noun, card);
    if (selector !== null) {
      // The scope has to follow the subject. Defaulting to 'you' intersects an explicitly
      // opposing subject ("creatures your opponents control") with a you-only filter and counts
      // a constant 0 — silently, with the card still reporting modeled.
      const scope: 'you' | 'opponents' | 'all' =
        /\byour opponents control\b|\ban opponent controls\b/.test(noun)
          ? 'opponents'
          : /\byou control\b/.test(noun)
            ? 'you'
            : 'all';
      return { kind: 'countPermanents', selector, scope };
    }
  }
  // "the sacrificed creature's power" (Fling, Greater Good): the one creature the spell's or
  // ability's cost sacrificed, as it last existed. The validator refuses it on an ability whose
  // cost does not sacrifice exactly one permanent.
  if (text === "the sacrificed creature's power") return { kind: 'sacrificedPower' };
  if (/^the mana value of the sacrificed (?:creature|artifact|permanent)$/.test(text))
    return { kind: 'sacrificedManaValue' };
  if (text === "the sacrificed creature's toughness") return { kind: 'sacrificedToughness' };
  {
    const sacrificedMv = text.match(
      /^(?:(\w+) plus )?the sacrificed (?:creature|artifact|permanent)'s mana value$/,
    );
    const plus = sacrificedMv?.[1] === undefined ? 0 : parseAmount(sacrificedMv[1]);
    if (sacrificedMv !== null && plus !== null)
      return plus === 0
        ? { kind: 'sacrificedManaValue' }
        : { kind: 'plus', of: { kind: 'sacrificedManaValue' }, n: plus };
  }
  if (text === "~'s power" || text === "this creature's power") return { kind: 'powerOfSource' };
  if (text === "~'s toughness" || text === "this creature's toughness")
    return { kind: 'toughnessOfSource' };
  // "When this creature dies, … X, where X is its power" (Bloated Processor): its own, as it last
  // existed on the battlefield (CR 603.10a).
  if (opts.departedSelf === true && text === 'its power') return { kind: 'powerOfSource' };
  if (opts.departedSelf === true && text === 'its toughness') return { kind: 'toughnessOfSource' };
  if (
    opts.castSpellTrigger === true &&
    /^(?:that spell's mana value|the mana value of that spell)$/.test(text)
  )
    return { kind: 'spellManaValue' };
  if (opts.triggerObject === true && (text === 'its power' || text === "that creature's power")) {
    return { kind: 'powerOfTriggerObject' };
  }
  if (
    opts.triggerObject === true &&
    (text === 'its toughness' || text === "that creature's toughness")
  ) {
    return { kind: 'toughnessOfTriggerObject' };
  }
  const counters = text.match(
    /^(?:the number of )?([+-][0-9]+[/][+-][0-9]+|[a-z]+) counters? on (?:~|this (?:creature|artifact|enchantment|land|permanent|equipment|aura)|it)$/,
  );
  if (counters !== null) {
    return opts.triggerObject === true && text.endsWith('on it')
      ? { kind: 'countersOnTriggerObject', counter: counters[1] as string }
      : { kind: 'countersOnSelf', counter: counters[1] as string };
  }
  // "For each counter on Kyler", "the number of counters on Hancock": every kind counts.
  if (/^the number of counters? on ~$/.test(text)) return { kind: 'allCountersOnSelf' };
  if (
    text === 'the amount of life you gained this turn' ||
    text === 'the life you gained this turn'
  )
    return { kind: 'lifeGainedThisTurn' };
  if (/^the number of cards you(?:'ve| have) drawn this turn$/.test(text))
    return { kind: 'cardsDrawnThisTurn' };
  // "The life you've lost this turn" (Children of Korlis): every loss, whatever was gained since.
  if (/^the (?:amount of )?life you(?:'ve)? lost this turn$/.test(text))
    return { kind: 'mostLifeLostThisTurn', who: 'you' };
  if (text === 'the number of opponents who lost life this turn')
    return { kind: 'opponentsLostLifeThisTurn' };
  // EDHREC plan Phase 4 batch 5: value phrases the amount forms reach most often.
  // "The number of differently named lands you control" (All-Fates Scroll).
  const named = text.match(/^the number of differently named (.+) you control$/);
  if (named !== null) {
    const selector = parseMassSubject(named[1] as string, card);
    return selector === null
      ? null
      : { kind: 'differentAmong', by: 'name', selector, scope: 'you' };
  }
  if (text === 'the number of opponents you have') return { kind: 'countOpponents' };
  if (text === 'the amount of mana spent to cast that spell' && opts.castSpellTrigger === true)
    return { kind: 'manaSpent' };
  const yourSpells = text.match(/^the number of (.+) spells you've cast this turn$/);
  if (yourSpells !== null) {
    // "Instant and sorcery spells" are the spells of either type.
    const filter = parseSpellFilter(
      `${(yourSpells[1] as string).replace(' and ', ' or ')} spells`,
      card,
    );
    return filter === null || filter === ANY_SPELL ? null : { kind: 'spellsCastThisTurn', filter };
  }
  // "The amount of {S} spent to cast this spell" (Blessing of Frost, CR 107.4h).
  if (/^the (?:amount|number) of \{s\} spent to cast this spell$/i.test(text))
    return { kind: 'snowManaSpent' };
  if (text === 'the number of colors of mana spent to cast this spell')
    return { kind: 'colorsOfManaSpent' };
  if (text === 'your life total') return { kind: 'lifeTotal', scope: 'you' };
  if (text === 'the number of card types among cards in your graveyard')
    return { kind: 'cardTypesInYourGraveyard' };
  // "the number of cards in your hand minus 4" (Ivory Tower), at least zero (CR 107.1b).
  const minus = text.match(/^(.+) minus (\d+|one|two|three|four)$/);
  if (minus !== null) {
    const of = parseDynamicCountValue(minus[1] as string, card, opts);
    const n = parseAmount(minus[2] as string);
    return of === null || n === null ? null : { kind: 'minus', of, n };
  }
  {
    const hands = text.match(/^the number of your opponents with (\w+) or more cards in hand$/);
    const n = hands === null ? null : parseAmount(hands[1] as string);
    if (n !== null) return { kind: 'opponentsWithCardsInHand', n };
  }
  // "the number of noncreature spells they've cast this turn" (Magebane Lizard): the trigger's
  // player, whom the caller has checked "they" names.
  const theirSpells = text.match(/^the number of (?:(.+) )?spells they've cast this turn$/);
  if (theirSpells !== null && opts.eventPlayerHand === true) {
    if (theirSpells[1] === undefined) return { kind: 'spellsCastThisTurn', player: 'eventPlayer' };
    const filter = parseSpellFilter(`${theirSpells[1]} spells`, card);
    return filter === null ? null : { kind: 'spellsCastThisTurn', player: 'eventPlayer', filter };
  }
  // "the number of untapped lands they control" (Citadel of Pain): the trigger's player.
  const theirs = text.match(/^the number of (.+) they control$/);
  if (theirs !== null && opts.eventPlayerHand === true) {
    const selector = parseMassSubject(theirs[1] as string, card);
    return selector === null
      ? null
      : { kind: 'countPermanentsControlledByTarget', target: 'eventPlayer', selector };
  }
  if (text === 'the number of cards in their hand' && opts.eventPlayerHand === true)
    return {
      kind: 'countCardsInZone',
      zone: 'hand',
      selector: { kind: 'allOf', of: [] },
      owner: 'eventPlayer',
    };
  // "the number of cards in your hand": every card there (an empty `allOf` matches anything).
  const cardsInZone = text.match(/^the number of cards in your (graveyard|hand|library)$/);
  if (cardsInZone !== null)
    return {
      kind: 'countCardsInZone',
      zone: cardsInZone[1] as 'graveyard' | 'hand' | 'library',
      selector: { kind: 'allOf', of: [] },
      owner: 'you',
    };
  // "the greatest power among creatures you control" (Overwhelming Stampede); 0 with none.
  const greatest = text.match(/^the greatest (power|toughness|mana value) among (.+)$/);
  if (greatest !== null) {
    const noun = greatest[2] as string;
    const selector = parseSubject(noun, card);
    if (selector !== null) {
      const scope: 'you' | 'opponents' | 'all' =
        /\byour opponents control\b|\ban opponent controls\b/.test(noun)
          ? 'opponents'
          : /\byou control\b/.test(noun)
            ? 'you'
            : 'all';
      return {
        kind:
          greatest[1] === 'power'
            ? 'greatestPowerAmong'
            : greatest[1] === 'toughness'
              ? 'greatestToughnessAmong'
              : 'greatestManaValueAmong',
        selector,
        scope,
      };
    }
  }
  return null;
}

/**
 * A damage amount as printed: a number word, or `X` (the announced value, CR 601.2b).
 *
 * Returns a `Value` rather than a number so "X damage" and "3 damage" take the same executor
 * path — the alternative is a parallel set of ops that differ only in how the number arrives.
 */
function parseDamageAmountUntraced(word: string, card: OracleCard): Value | null {
  if (word === 'x') {
    // Only meaningful on a card whose own cost contains {X}; anything else is a different X
    // (an ability's X, a counted quantity) that this grammar has not read.
    return (card.manaCost ?? '').includes('{X}') ? { kind: 'xValue' } : null;
  }
  const amount = parseAmount(word);
  return amount === null ? null : constant(amount);
}

/** `parseCountPhraseUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseCountPhrase(
  ...args: Parameters<typeof parseCountPhraseUntraced>
): ReturnType<typeof parseCountPhraseUntraced> {
  const result = parseCountPhraseUntraced(...args);
  if (result === null) noteSlotFailure('amount', args[0]);
  return result;
}

/** `parseDynamicCountValueUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseDynamicCountValue(
  ...args: Parameters<typeof parseDynamicCountValueUntraced>
): ReturnType<typeof parseDynamicCountValueUntraced> {
  const result = parseDynamicCountValueUntraced(...args) ?? parseMoreCounts(args[0], args[1]);
  if (result === null) noteSlotFailure('amount', args[0]);
  return result;
}

/** Counted phrases tried once the readings above fail. */
function parseMoreCounts(text: string, card: OracleCard): Value | null {
  if (
    text ===
    'the greatest mana value of a commander you own on the battlefield or in the command zone'
  )
    return { kind: 'greatestCommanderManaValue' };
  if (text === 'the greatest mana value among your commanders')
    return { kind: 'greatestCommanderManaValue', anyZone: true };
  const more = text.match(/^the number of opponents who control more (.+) than you$/);
  if (more !== null) {
    const selector = parseSubject(more[1] as string, card);
    return selector === null ? null : { kind: 'opponentsControllingMore', selector };
  }
  // "Instant and sorcery cards": a card of either type counts once.
  if (text === 'the number of instant and sorcery cards in your graveyard')
    return parseDynamicCountValue('the number of instant or sorcery cards in your graveyard', card);
  const onePlus = text.match(/^(one|two|three|\d) plus (the number of .+)$/);
  if (onePlus !== null)
    return parseMoreCounts(`${onePlus[2] as string} plus ${onePlus[1] as string}`, card);
  const plus = text.match(/^(the number of .+) plus (one|two|three|\d)$/);
  if (plus !== null) {
    const of = parseDynamicCountValue(plus[1] as string, card);
    const n = parseAmount(plus[2] as string);
    return of === null || n === null ? null : { kind: 'plus', of, n };
  }
  if (/^the number of tokens you(?:'ve)? created this turn$/.test(text))
    return {
      kind: 'turnHistoryCount',
      event: 'created',
      selector: { kind: 'isToken' },
      who: 'yourControl',
    };
  if (/^the number of cards? you(?:'ve| have) discarded this turn$/.test(text))
    return { kind: 'cardsDiscardedThisTurn' };
  // The cards an "up to X target" trigger on scrying counts (Elrond, Master of Healing).
  // "… where X is the amount of damage this creature dealt to that player" (Venerable Warsinger).
  if (/^the amount of damage (?:~|this creature) dealt to that player$/.test(text))
    return { kind: 'damageDealt' };
  // Arachnogenesis: attacking the player, not a planeswalker they control (CR 508.1b).
  if (text === 'the number of creatures attacking you')
    return { kind: 'countPermanents', selector: { kind: 'attackingYou' }, scope: 'all' };
  if (text === 'the number of cards looked at while scrying this way')
    return { kind: 'damageDealt' };
  // "The number of creatures you control plus the number of Foods you control": a permanent that is
  // both counts for each (Hobbit's Sting).
  const sum = text.match(/^(the number of .+) plus (the number of .+)$/);
  if (sum !== null) {
    const of = parseDynamicCountValue(sum[1] as string, card);
    const addend = parseDynamicCountValue(sum[2] as string, card);
    return of === null || addend === null ? null : { kind: 'sum', of, addend };
  }
  if (/^the number of equipment attached to (?:~|this creature)$/.test(text))
    return { kind: 'aurasAttachedToSource', subtype: 'Equipment' };
  return null;
}

/** `parseDamageAmountUntraced`, recording a failure for slot diagnostics (ADR 0038 decision 2). */
export function parseDamageAmount(
  ...args: Parameters<typeof parseDamageAmountUntraced>
): ReturnType<typeof parseDamageAmountUntraced> {
  const result = parseDamageAmountUntraced(...args);
  if (result === null) noteSlotFailure('amount', args[0]);
  return result;
}
