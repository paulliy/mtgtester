/**
 * Instructions that cast or play a card from somewhere other than your hand: the top of a library
 * (Rashmi, Powerbalance), a graveyard (Sword of Once and Future), copies of cards made in exile
 * (Spelltwine), and cards exiled with a permission to play them (Hurl Through Hell, Florian).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { allOf, anyOf, not, ofType, OTHER, YOURS, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseCardFilterPhrase, parseSpellFilter, type SlotAllocator } from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };
const SPELL: Selector = anyOf(ofType('Instant'), ofType('Sorcery'));

const FORMS: readonly RegExp[] = [
  /\b(you may reveal the top card of your library)\. (If you do, (?:you may cast that card without paying its mana cost if the two spells have the same mana value|counter that spell if it has the same mana value as the revealed card))(?=\.|$)/i,
  /\b(reveal the top card of your library)\. (You may cast it without paying its mana cost if [^."\n]+|If it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost)\. (If you don't cast it, [^."\n]+)(?=\.|$)/i,
  /\b(look at the top card of your library)\. (You may cast that card without paying its mana cost)(?:\. (Do this only once each turn))?(?=\.|$)/i,
  /\b(exile cards from the top of your library until you exile an? [^."\n]+? card)\. (You may cast (?:it|that card) without paying its mana cost if [^."\n]+)\. (If you don't(?: cast that card this way)?, put (?:it|that card) into your hand)(?=\.|$)/i,
  /\b(exile cards from the top of your library until you exile an? [^."\n]+? card with lesser mana value)\. (You may cast that card without paying its mana cost)\. (Put the rest on the bottom of your library in a random order)(?=\.|$)/i,
  /\b(reveal cards from the top of your library until you reveal a nonland card with mana value \d+ or less)\. (You may cast that card without paying its mana cost)\. (Put all revealed cards not cast this way on the bottom of your library in a random order)(?=\.|$)/i,
  /\b(exile cards from the top of your library until you exile a nonland card)\. (You may cast that card by (?:discarding a card|paying an amount of \{E\} equal to its mana value) rather than paying its mana cost)(?=\.|$)/i,
  /\b(you get (?:\{E\})+) ?\. (Then if you cast it from your hand, exile cards from the top of your library until you exile a nonland card; [^."\n]+)(?=\.|$)/i,
  /\b(exile a [a-z]+ card at random from your graveyard)\. (Copy it)\. (You may cast the copy without paying its mana cost)(?=\.|$)/i,
  /\b(choose a player at random)\. (That player exiles an instant or sorcery card from their graveyard)\. (Copy that card)\. (You may cast the copy without paying its mana cost)(?=\.|$)/i,
  /\b(exile target [^."\n]+ card (?:from a graveyard|in a graveyard that was put there from anywhere this turn))\. (Copy (?:it|that card)(?: [a-z]+ times)?)\. (You may cast the cop(?:y|ies) without paying (?:its mana cost|their mana costs))(?=\.|$)/i,
  /\b(exile target instant or sorcery card from your graveyard and target instant or sorcery card from an opponent's graveyard)\. (Copy those cards)\. (Cast the copies if able without paying their mana costs)(?=\.|$)/i,
  /\b(exile target card that's an instant or sorcery from your graveyard)\. (For each card exiled this way, copy it, and you may cast the copy without paying its mana cost)(?=\.|$)/i,
  /\b(exile target creature(?: card from your graveyard)?)\. (Until the end of your next turn, you may cast that card(?: and you may spend mana as though it were mana of any color to cast that spell)?)(?=\.|$)/i,
  /\b(exile another target creature or artifact until (?:~|this creature) leaves the battlefield)\. (You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell)(?=\.|$)/i,
  /\b(exile target instant or sorcery card from an opponent's graveyard)\. (You may cast it this turn, and mana of any type can be spent to cast that spell)\. (If that spell would be put into a graveyard, exile it instead)(?=\.|$)/i,
  /\b(exile all creatures)\. (For each card exiled this way, you may play that card for as long as it remains exiled, and mana of any type can be spent to cast that spell)(?=\.|$)/i,
  /\b(you may exile that card from your graveyard)\. (If you do, you may play that card this turn)(?=\.|$)/i,
  /\b(look at the top X cards of your library, where X is [^."\n]+)\. (Exile one of those cards and put the rest on the bottom of your library in a random order)\. (You may play the exiled card this turn)(?=\.|$)/i,
  /\b(exile the top card of each opponent's library)\. (Until end of turn, you may cast spells from among those exiled cards, and you may spend mana as though it were mana of any color to cast those spells)(?=\.|$)/i,
  /\b(exile the top card of that player's library)\. (You may cast that card for as long as it remains exiled)(?=\.|$)/i,
  /\b(look at the top card of that player's library, then exile it face down)\. (You may play that card for as long as it remains exiled, and mana of any type can be spent to cast it)(?=\.|$)/i,
  /\b(target opponent exiles the top X cards of their library face down)\. (You may look at and play those cards for as long as they remain exiled)\. (If you cast a spell this way, you may spend mana as though it were mana of any type to cast it)(?=\.|$)/i,
  /\b(exile the top (?:[a-z]+ cards|card) of your library)\. (You may play (?:it|them) until your next end step|Until your next end step, you may play (?:that card|those cards))(?=\.|$)/i,
  /\b(you may look at that player's hand)\. (If you do, you may cast a spell from among those cards without paying its mana cost)(?=\.|$)/i,
  /\b(for each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost)\. (If a spell cast this way would be put into a graveyard, exile it instead)(?=\.|$)/i,
  /\b(you may cast an? [^."\n]*?spell from your hand with mana value equal to 1 plus the greatest mana value among other permanents you control without paying its mana cost)\. (If you don't, [^."\n]+)(?=\.|$)/i,
  /\b(choose an instant or sorcery card in your graveyard)\. (You may cast it this turn)\. (If that spell would be put into your graveyard, exile it instead)(?=\.|$)/i,
];

export function mergeBorrowedForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseBorrowedSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseTopCard(s, card, opts, sentence) ??
    parseUntil(s, card, opts, sentence) ??
    parseCopies(s, alloc, card) ??
    parseExiled(s, alloc, opts) ??
    parseLibraryPlays(s, alloc, card, opts) ??
    parseOtherZones(s, card, opts, sentence)
  );
}

/** "… if [its/that spell's] mana value is …": the bound the spell must be under. */
function parseManaValueBound(text: string, card: OracleCard, opts: EventFormOptions): Value | null {
  if (text === "it's a spell with lesser mana value")
    return opts.castSpellTrigger === true ? { kind: 'spellManaValue' } : null;
  const fixed = text.match(/^(?:that|the) spell's mana value is (\d+) or less$/);
  if (fixed !== null) return constant(Number(fixed[1]) + 1);
  const counted = text.match(/^(?:that|the) spell's mana value is less than (the number of .+)$/);
  return counted === null ? null : parseDynamicCountValue(counted[1] as string, card);
}

function parseTopCard(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  // The first "you may" is the ability's own when it has been read already.
  const matches = s.match(
    /^(you may )?reveal the top card of your library; if you do, (?:you may cast that card without paying its mana cost if the two spells have the same mana value|(counter that spell if it has the same mana value as the revealed card))$/,
  );
  if (matches !== null) {
    if (opts.castSpellTrigger !== true) return null;
    const optional = matches[1] === undefined ? {} : { optional: true as const };
    return matches[2] === undefined
      ? [
          {
            op: 'castTopCard',
            see: 'reveal',
            ...optional,
            castEqual: { kind: 'spellManaValue' },
          },
        ]
      : [{ op: 'counterCastSpellMatchingTop', ...optional }];
  }
  const looks = s.match(
    /^look at the top card of your library; you may cast that card without paying its mana cost(; do this only once each turn)?$/,
  );
  if (looks !== null)
    return [
      {
        op: 'castTopCard',
        see: 'look',
        ...(looks[1] === undefined ? {} : { oncePerTurn: true as const }),
      },
    ];
  const reveals = s.match(
    /^reveal the top card of your library; (?:you may cast it without paying its mana cost if (.+?)|(if it's a creature card that shares a creature type with a creature you control, you may cast it without paying its mana cost)); if you don't cast it, (.+)$/,
  );
  if (reveals === null) return null;
  const rest = reveals[3] as string;
  const put =
    rest === 'put it into your hand'
      ? { putIfNotCast: 'hand' as const }
      : rest === 'put it on the bottom of your library'
        ? { putIfNotCast: 'libraryBottom' as const }
        : null;
  const ifNotCast = put === null ? sentence(rest) : null;
  if (put === null && ifNotCast === null) return null;
  const shared = {
    op: 'castTopCard' as const,
    see: 'reveal' as const,
    ...(put ?? { ifNotCast: ifNotCast as Effect[] }),
  };
  if (reveals[2] !== undefined)
    return [{ ...shared, filter: ofType('Creature'), sharesTypeWithYourCreature: true }];
  if (reveals[1] === 'its mana value is odd')
    return [{ ...shared, filter: { kind: 'manaValueParity', parity: 'odd' } }];
  const castBelow = parseManaValueBound(reveals[1] as string, card, opts);
  return castBelow === null ? null : [{ ...shared, castBelow }];
}

function parseUntil(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const bounded = s.match(
    /^exile cards from the top of your library until you exile an? (.+? card); you may cast (?:it|that card) without paying its mana cost if (.+?); if you don't(?: cast that card this way)?, put (?:it|that card) into your hand$/,
  );
  if (bounded !== null) {
    const until = parseCardFilterPhrase(bounded[1] as string, card);
    const castBelow = parseManaValueBound(bounded[2] as string, card, opts);
    return until === null || castBelow === null
      ? null
      : [{ op: 'exileUntilThenCastFree', until, castBelow, otherwiseHand: true }];
  }
  const lesser = s.match(
    /^exile cards from the top of your library until you exile an? (.+? card) with lesser mana value; you may cast that card without paying its mana cost; put the rest on the bottom of your library in a random order$/,
  );
  if (lesser !== null) {
    const until = parseCardFilterPhrase(lesser[1] as string, card);
    return until === null || opts.castSpellTrigger !== true
      ? null
      : [
          {
            op: 'exileUntilThenCastFree',
            until,
            foundBelow: { kind: 'spellManaValue' },
            restToBottom: true,
          },
        ];
  }
  const revealed = s.match(
    /^reveal cards from the top of your library until you reveal a nonland card with mana value (\d+) or less; you may cast that card without paying its mana cost; put all revealed cards not cast this way on the bottom of your library in a random order$/,
  );
  if (revealed !== null)
    return [
      {
        op: 'exileUntilThenCastFree',
        until: not(ofType('Land')),
        foundBelow: constant(Number(revealed[1]) + 1),
        reveal: true,
        restToBottom: true,
      },
    ];
  const energy = s.match(/^you get ((?:\{e\})+); then if you cast it from your hand, (exile .+)$/);
  if (energy !== null) {
    const then = sentence(energy[2] as string);
    return then === null
      ? null
      : [
          { op: 'gainEnergy', amount: constant((energy[1] as string).length / '{e}'.length) },
          {
            op: 'conditionalEffect',
            condition: { kind: 'sourceWasCast', fromZone: 'hand' },
            then,
            else: [],
          },
        ];
  }
  const paid = s.match(
    /^exile cards from the top of your library until you exile a nonland card; you may cast that card by (discarding a card|paying an amount of \{e\} equal to its mana value) rather than paying its mana cost$/,
  );
  return paid === null
    ? null
    : [
        {
          op: 'exileUntilThenCastFree',
          until: not(ofType('Land')),
          payInstead: paid[1] === 'discarding a card' ? 'discard' : 'energy',
        },
      ];
}

function parseCopies(s: string, alloc: SlotAllocator, card: OracleCard): Effect[] | null {
  const random = s.match(
    /^exile a ([a-z]+ card) at random from your graveyard; copy it; you may cast the copy without paying its mana cost$/,
  );
  if (random !== null) {
    const filter = parseCardFilterPhrase(random[1] as string, card);
    return filter === null
      ? null
      : [{ op: 'castCardCopies', from: 'randomFromYourGraveyard', filter }];
  }
  if (
    s ===
    'choose a player at random; that player exiles an instant or sorcery card from their graveyard; copy that card; you may cast the copy without paying its mana cost'
  )
    return [{ op: 'castCardCopies', from: 'randomPlayersGraveyard', filter: SPELL }];
  const one = s.match(
    /^exile target (.+ card) (from a graveyard|in a graveyard that was put there from anywhere this turn); copy (?:it|that card)(?: ([a-z]+) times)?; you may cast the cop(?:y|ies) without paying (?:its mana cost|their mana costs)$/,
  );
  if (one !== null) {
    const named = parseCardFilterPhrase(one[1] as string, card);
    const times = one[3] === undefined ? 1 : parseAmount(one[3]);
    if (named === null || times === null || times < 1) return null;
    const filter =
      one[2] === 'from a graveyard'
        ? named
        : allOf(named, { kind: 'putIntoGraveyardThisTurn', from: 'anywhere' });
    return [
      {
        op: 'castCardCopies',
        from: 'targets',
        target: alloc('cardInGraveyard', filter, undefined, 'any'),
        ...(times === 1 ? {} : { copiesEach: times }),
      },
    ];
  }
  if (
    s ===
    "exile target instant or sorcery card from your graveyard and target instant or sorcery card from an opponent's graveyard; copy those cards; cast the copies if able without paying their mana costs"
  ) {
    const target = alloc('cardInGraveyard', SPELL);
    return [
      {
        op: 'castCardCopies',
        from: 'targets',
        target,
        secondTarget: alloc('cardInGraveyard', SPELL, undefined, 'opponent'),
        mandatory: true,
      },
    ];
  }
  if (
    s ===
    "exile target card that's an instant or sorcery from your graveyard; for each card exiled this way, copy it, and you may cast the copy without paying its mana cost"
  )
    return [{ op: 'castCardCopies', from: 'targets', target: alloc('cardInGraveyard', SPELL) }];
  return null;
}

function parseExiled(s: string, alloc: SlotAllocator, opts: EventFormOptions): Effect[] | null {
  const target = s.match(
    /^exile target creature( card from your graveyard)?; until the end of your next turn, you may cast that card( and you may spend mana as though it were mana of any color to cast that spell)?$/,
  );
  if (target !== null)
    return [
      {
        op: 'exileToPlay',
        what: 'target',
        target:
          target[1] === undefined
            ? alloc('creature')
            : alloc('cardInGraveyard', ofType('Creature')),
        until: 'endOfYourNextTurn',
        castOnly: true,
        ...(target[2] === undefined ? {} : { spend: 'anyColor' as const }),
      },
    ];
  if (
    /^exile another target creature or artifact until (?:~|this creature) leaves the battlefield; you may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell$/.test(
      s,
    )
  )
    return [
      {
        op: 'exileUntilSourceLeaves',
        targetSlot: alloc(
          'permanent',
          allOf(OTHER, anyOf(ofType('Creature'), ofType('Artifact'))),
        ) as number,
        mayCast: true,
      },
    ];
  if (
    s ===
    "exile target instant or sorcery card from an opponent's graveyard; you may cast it this turn, and mana of any type can be spent to cast that spell; if that spell would be put into a graveyard, exile it instead"
  )
    return [
      {
        op: 'exileToPlay',
        what: 'target',
        target: alloc('cardInGraveyard', SPELL, undefined, 'opponent'),
        until: 'endOfTurn',
        castOnly: true,
        spend: 'anyType',
        exileAfter: true,
      },
    ];
  if (
    s ===
    'exile all creatures; for each card exiled this way, you may play that card for as long as it remains exiled, and mana of any type can be spent to cast that spell'
  )
    return [
      {
        op: 'exileToPlay',
        what: 'each',
        selector: ofType('Creature'),
        until: 'whileExiled',
        spend: 'anyType',
      },
    ];
  // The "you may" is the ability's own when it has been read already.
  if (/^exile that card from your graveyard; if you do, you may play that card this turn$/.test(s))
    return opts.discardTrigger === true
      ? [{ op: 'exileToPlay', what: 'discarded', until: 'endOfTurn' }]
      : null;
  return null;
}

function parseLibraryPlays(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
): Effect[] | null {
  const looks = s.match(
    /^look at the top x cards of your library, where x is (.+); exile one of those cards and put the rest on the bottom of your library in a random order; you may play the exiled card this turn$/,
  );
  if (looks !== null) {
    const count: Value | null =
      looks[1] === 'the total amount of life your opponents lost this turn'
        ? { kind: 'totalLifeLostThisTurn', who: 'opponents' }
        : parseDynamicCountValue(looks[1] as string, card);
    return count === null ? null : [{ op: 'exileOneOfTopToPlay', count }];
  }
  const plays = (
    fields: Omit<Extract<Effect, { op: 'exileTopNPlayableUntilEot' }>, 'op' | 'count'>,
    count: Value = constant(1),
  ): Effect[] => [{ op: 'exileTopNPlayableUntilEot', count, ...fields }];
  switch (s) {
    case "exile the top card of each opponent's library; until end of turn, you may cast spells from among those exiled cards, and you may spend mana as though it were mana of any color to cast those spells":
      return plays({ library: 'eachOpponent', castOnly: true, spendAsAnyColor: true });
    case "exile the top card of that player's library; you may cast that card for as long as it remains exiled":
      return opts.eventPlayer === true
        ? plays({ library: 'eventPlayer', castOnly: true, whileExiled: true })
        : null;
    case "look at the top card of the active player's library, then exile it face down; you may play that card for as long as it remains exiled, and mana of any type can be spent to cast it":
      return plays({
        library: 'activePlayer',
        faceDown: true,
        whileExiled: true,
        spendAsAnyType: true,
      });
    case 'target opponent exiles the top x cards of their library face down; you may look at and play those cards for as long as they remain exiled; if you cast a spell this way, you may spend mana as though it were mana of any type to cast it':
      return card.manaCost?.includes('{X}') === true
        ? plays(
            {
              library: alloc('player', undefined, 'opponent'),
              faceDown: true,
              whileExiled: true,
              spendAsAnyType: true,
            },
            X,
          )
        : null;
  }
  const own = s.match(
    /^exile the top (?:([a-z]+) cards|card) of your library; (?:you may play (?:it|them) until your next end step|until your next end step, you may play (?:that card|those cards))$/,
  );
  if (own !== null) {
    const count = own[1] === undefined ? 1 : parseAmount(own[1]);
    return count === null || count < 1
      ? null
      : plays({ untilYourNextEndStep: true }, constant(count));
  }
  return null;
}

function parseOtherZones(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const grave = s.match(
    /^(?:then )?you may cast an? (.*?spell) with mana value (\d+) or less from your graveyard without paying its mana cost, exiling it if it would be put into your graveyard$/,
  );
  if (grave !== null) {
    const filter = parseSpellFilter(`a ${grave[1] as string}`, card);
    return filter === null
      ? null
      : [
          {
            op: 'castOneFree',
            from: 'yourGraveyard',
            filter,
            castBelow: constant(Number(grave[2]) + 1),
            exileInstead: true,
          },
        ];
  }
  if (
    /^(?:you may )?look at that player's hand; if you do, you may cast a spell from among those cards without paying its mana cost$/.test(
      s,
    )
  )
    return opts.eventPlayer === true
      ? [
          { op: 'lookAtHand', target: 'eventPlayer' },
          { op: 'castOneFree', from: 'eventPlayersHand' },
        ]
      : null;
  if (
    s ===
      "for each opponent, you may cast up to one target instant or sorcery card from that player's graveyard without paying its mana cost; if a spell cast this way would be put into a graveyard, exile it instead" &&
    opts.allocCount !== undefined
  )
    return [
      {
        op: 'castChosenFree',
        targetSlot: opts.allocCount('cardInGraveyard', { min: 0, max: 1 }, undefined, SPELL, {
          perPlayer: true,
          graveyardOwnerScope: 'opponent',
        }),
        exileInstead: true,
      },
    ];
  const exact = s.match(
    /^(?:you may )?cast an? (.*?spell) from your hand with mana value equal to 1 plus the greatest mana value among other permanents you control without paying its mana cost; if you don't, (.+)$/,
  );
  if (exact !== null) {
    const filter = parseSpellFilter(`a ${exact[1] as string}`, card);
    const otherwise = sentence(exact[2] as string);
    return filter === null || otherwise === null
      ? null
      : [
          {
            op: 'castOneFromHandFreeUpTo',
            filter,
            castEqual: {
              kind: 'plus',
              n: 1,
              of: { kind: 'greatestManaValueAmong', selector: allOf(OTHER, YOURS), scope: 'you' },
            },
            otherwise,
          },
        ];
  }
  if (
    /^(?:then )?choose an instant or sorcery card in your graveyard; you may cast it this turn; if that spell would be put into your graveyard, exile it instead$/.test(
      s,
    )
  )
    return [{ op: 'chooseGraveyardCast', filter: SPELL }];
  return null;
}
