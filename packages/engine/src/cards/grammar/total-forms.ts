/**
 * Bodies whose later sentences act on what the first one did to a group: "tap up to eight target
 * permanents. Those permanents don't untap …" (Lorthos), "flip three coins. For each flip you win,
 * …" (Goblin Traprunner), and running totals ("until that player has exiled cards with total mana
 * value 20 or greater", Tasha's Hideous Laughter).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect } from '../ability';
import { allOf, anyOf, not, ofType, OTHER, SELF, YOURS, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseGrantedKeywordList, parseManaSpendClause } from './effect';
import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseSearchFilter, parseSubject, type SlotAllocator } from './subject';
import { parseAmount } from './words';

const X: Value = { kind: 'xValue' };
const CREATURE = ofType('Creature');

const FORMS: readonly RegExp[] = [
  /\b(create a [a-z]+ token|you draw a card)\. (Each opponent attacking that player does the same)(?=\.|$)/i,
  /(?<=^|\n)(Add (?:\{[WUBRGC]\})+)\. (Spend this mana only to cast [^."\n]+)(?=\.|$)/i,
  /\b(put target creature card with mana value \d+ or less from a graveyard onto the battlefield under your control with an? [a-z]+ counter on it)\. (That creature gains [^."\n]+)\. (At the beginning of your next end step, exile that creature)(?=\.|$)/i,
  /\b(tap up to [a-z]+ target [a-z ]+)\. (Those [a-z]+ don't untap during their controllers' next untap steps)(?=\.|$)/i,
  /\b(flip [a-z]+ coins)\. (For each flip you win, [^."\n]+)(?=\.|$)/i,
  /\b(flip a coin for each [^."\n]+)\. (Destroy each creature whose coin comes up tails)(?=\.|$)/i,
  /\b(tap any number of untapped [^."\n]+ you control)\. (Draw a card for each [a-z]+ tapped this way)(?=\.|$)/i,
  /\b(target opponent mills [a-z]+ cards)\. (If two nonland cards that share a color were milled this way, repeat this process)(?=\.|$)/i,
  /\b(defending player may have you draw a card)\. (If they do, untap this creature and remove it from combat)(?=\.|$)/i,
  /\b(draw a card if it was attacking)\. (Otherwise, [^."\n]+)(?=\.|$)/i,
  /\b(return a land you control to its owner's hand)\. (If another [a-z]+ was returned this way, [^."\n]+)(?=\.|$)/i,
  /\b(look at the top X cards of your library, where X is that creature's power)\. (If you do, put one of those cards on top of your library and the rest on the bottom of your library in any order)(?=\.|$)/i,
  /\b(create [A-Z][a-z]+, a legendary [^."\n]+ token)\. ([A-Z][a-z]+ enters tapped and attacking)\. (Exile that token at end of combat)(?=\.|$)/i,
  /\b(exile the top card of your library)\. (If it's an? [^."\n]+ card, you may cast that card until the end of your next turn)(?=\.|$)/i,
  /\b(reveal the top card of your library)\. (If it's a creature card, you gain life equal to that card's toughness, lose life equal to its power, then put it into your hand)(?=\.|$)/i,
  /\b(exile target creature card from a graveyard)\. (If you do, create an? [^."\n]+ token[^."\n]*)\. (Put a \+1\/\+1 counter on it if the exiled card's mana value is \d+ or greater)(?=\.|$)/i,
  /\b(return target nonland permanent card from your graveyard to your hand)\. (If that land is a [A-Z][a-z]+, you may return that nonland permanent card to the battlefield instead)(?=\.|$)/i,
  /\b(for each opponent, goad up to one target creature that opponent controls)\. (Put X \+1\/\+1 counters on (?:~|this [a-z]+), where X is the total power of creatures goaded this way)(?=\.|$)/i,
  /\b(for each player, destroy up to one target creature that player controls)\. (If a creature you controlled was destroyed this way, [^."\n]+)(?=\.|$)/i,
  /\b(exile that many cards from the top of your library)\. (You may play those cards this turn)(?=\.|$)/i,
  /\b(tap up to one target creature)\. (That creature doesn't untap during its controller's untap step for as long as you control this creature)(?=\.|$)/i,
  /\b(return it to the battlefield under your control with an additional \+1\/\+1 counter on it at the beginning of the next end step)\. (That creature is a [a-z]+ [A-Z][a-z]+ in addition to its other colors and types)(?=\.|$)/i,
  /\b(look at the top X cards of your library, where X is your devotion to [a-z]+)\. (Put up to one of them on top of your library and the rest on the bottom of your library in a random order)\. (If X is greater than or equal to the number of cards in your library, you win the game)(?=\.|$)/i,
  /(?<=^|\n)([^."\n]+ gets? \+1\/\+1 until end of turn) and (deals \d+ damage to each opponent)(?=\.|$)/i,
  /\b(Repeat the following process X times)\. (Each opponent [^."\n]+)(?=\.|$)/i,
  /\b(discard a card at random)\. (If an? [a-z]+ card was discarded this way, [^."\n]+)(?=\.|$)/i,
  /\b(Each creature with mana value X or less loses all abilities until end of turn)\. (Destroy those creatures)(?=\.|$)/i,
  /\b(Exile all the cards from your hand, then draw that many cards)\. (Until the end of your next turn, you may play cards exiled this way)(?=\.|$)/i,
  /\b(Search your library for a basic land card or Town card, put it onto the battlefield tapped, then shuffle)\. (When you search your library this way, [^."\n]+)(?=\.|$)/i,
  /\b(Destroy target creature)\. (If that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness)\. (Round up each time)(?=\.|$)/i,
  /\b(destroy up to one target artifact)\. (If you controlled that permanent, [^."\n]+)(?=\.|$)/i,
  /\b(Look at the top six cards of your library)\. (Put up to [a-z]+ land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order)\. (If you put fewer than [a-z]+ lands onto the battlefield this way, proliferate a number of times equal to the difference)(?=\.|$)/i,
  /\b(Sacrifice any number of [^."\n]+)\. (Return that many creature cards from your graveyard to the battlefield)(?=\.|$)/i,
  /\b(Destroy target creature)\. (If a creature card is put into a graveyard this way, return it to the battlefield under your control)\. (Sacrifice it at the beginning of your next end step)(?=\.|$)/i,
  /\b(Exile target [^."\n]+)\. (Return that card to the battlefield under its owner's control at the beginning of the next end step)\. (If it enters as a creature, it enters with an additional \+1\/\+1 counter on it)(?=\.|$)/i,
  /\b(Each player chooses a color)\. (Then exile each permanent unless it's colorless or it's only the color its controller chose)(?=\.|$)/i,
  /\b(Search your library and graveyard for five cards and exile the rest)\. (Put the chosen cards on top of your library in any order)(?=\.|$)/i,
  /\b(Starting with you, each player may pay any amount of mana)\. (Each player [^."\n]+, where X is the total amount of mana paid this way(?:, [^."\n]+)?)(?=\.|$)/i,
  /\b(Look at twice X cards from the top of your library)\. (Put X cards from among them into your hand and the rest into your graveyard)(?=\.|$)/i,
  /\b(Exile target creature)\. (Put X \+1\/\+1 counters on a commander creature you control, where X is the power of the creature exiled this way)(?=\.|$)/i,
  /\b(If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy)(?=\.|$)/i,
];

export function mergeTotalForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

/** Bodies whose own choice of objects is the decline, as in `ASKS_BY_ITSELF_RE`. */
export const CHOICE_IS_DECLINE_RE =
  /^you may (?:tap any number of untapped |attach any number of )/;

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseTotalSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseGroupFollowUps(s, sentence) ??
    parseCoins(s, card, sentence) ??
    parseAboutTrigger(s, alloc, card, opts, sentence) ??
    parseLibraryTotals(s, card, opts, sentence) ??
    parseGraveyards(s, alloc, card, sentence) ??
    parseBoard(s, alloc, card, opts, sentence)
  );
}

/** The one effect a sentence reads as, if it is that op. */
function only<Op extends Effect['op']>(
  effects: Effect[] | null,
  op: Op,
): Extract<Effect, { op: Op }> | null {
  const [first, ...rest] = effects ?? [];
  return first?.op === op && rest.length === 0 ? (first as Extract<Effect, { op: Op }>) : null;
}

/** What happens to the targets of a "up to N target" or "for each player, up to one" slot. */
function parseGroupFollowUps(s: string, sentence: Sentence): Effect[] | null {
  const frozen = s.match(
    /^(tap up to [a-z]+ target [a-z ]+); those [a-z]+ don't untap during their controllers' next untap steps$/,
  );
  if (frozen !== null) {
    const tap = only(sentence(frozen[1] as string), 'tapEachChosen');
    return tap === null
      ? null
      : [
          tap,
          {
            op: 'forEachChosen',
            targetSlot: tap.targetSlot,
            then: [{ op: 'skipNextUntapTarget', target: 'triggerObject' }],
          },
        ];
  }
  if (
    s ===
    "tap up to one target creature; that creature doesn't untap during its controller's untap step for as long as you control this creature"
  ) {
    const tap = only(sentence('tap up to one target creature'), 'tapEachChosen');
    return tap === null
      ? null
      : [
          tap,
          {
            op: 'forEachChosen',
            targetSlot: tap.targetSlot,
            then: [{ op: 'holdTappedWhileYouControlSource', target: 'triggerObject' }],
          },
        ];
  }
  return null;
}

/** CR 705: several flips by one instruction happen together, so what they earn does too. */
function parseCoins(s: string, card: OracleCard, sentence: Sentence): Effect[] | null {
  const flips = s.match(/^flip ([a-z]+) coins; for each flip you win, (.+)$/);
  if (flips !== null) {
    const count = parseAmount(flips[1] as string);
    const earned = (flips[2] as string).replace(
      /that's tapped and attacking$/,
      'that is tapped and attacking',
    );
    const attacking = earned.match(/^(create an? .+ token) that is tapped and attacking$/);
    const made = only(sentence(attacking?.[1] ?? earned), 'createToken');
    if (count === null || made === null) return null;
    return [
      {
        op: 'flipCoinsThen',
        count,
        then: [
          attacking === null
            ? { ...made, count: X }
            : { op: 'createTokenAttacking', spec: made.spec, count: X },
        ],
      },
    ];
  }
  const each = s.match(
    /^flip a coin for each creature that isn't an? ([a-z]+(?:, [a-z]+)*,? or [a-z]+|[a-z]+); destroy each creature whose coin comes up tails$/,
  );
  if (each === null) return null;
  const spared = (each[1] as string).split(/,? or |, /).map((kind) => parseSubject(kind, card));
  return spared.some((kind) => kind === null)
    ? null
    : [
        {
          op: 'destroyEachOnTails',
          selector: allOf(CREATURE, not(anyOf(...(spared as Selector[])))),
        },
      ];
}

/** Instructions about the object or player of a trigger's event. */
function parseAboutTrigger(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  // "Each opponent attacking that player does the same" (the Curses of Verbosity and Opulence):
  // only one player attacks at a time, so it is the attacking player, if they are your opponent.
  const same = s.match(/^(.+); each opponent attacking that player does the same$/);
  if (same !== null && opts.enchantedPlayerAttacked === true) {
    const yours = sentence(same[1] as string);
    const made = only(yours, 'createToken');
    const drawn = only(yours, 'draw');
    if (made !== null)
      return [
        made,
        {
          op: 'createTokenForPlayer',
          target: 'eventPlayer',
          spec: made.spec,
          count: made.count,
          opponentsOnly: true,
        },
      ];
    return drawn === null
      ? null
      : [
          drawn,
          {
            op: 'conditionalEffect',
            condition: { kind: 'yourTurn' },
            then: [],
            else: [{ op: 'drawTarget', target: 'eventPlayer', count: drawn.count }],
          },
        ];
  }
  if (
    s ===
    'that player may have you draw a card; if they do, untap this creature and remove it from combat'
  )
    return opts.selfSubject !== true || opts.eventPlayer !== true
      ? null
      : [
          {
            op: 'playerMayLet',
            player: 'eventPlayer',
            description: `Have ${card.name}'s controller draw a card`,
            then: [
              { op: 'draw', count: constant(1) },
              { op: 'removeTargetFromCombat', target: 'source', untap: true },
            ],
          },
        ];
  if (
    s === 'that player sacrifices a creature with the least power among creatures they control' &&
    opts.eventPlayer === true
  )
    return [{ op: 'sacrificeLeastPower', player: 'eventPlayer' }];
  const wasAttacking = s.match(/^draw a card if it was attacking; otherwise, (.+)$/);
  if (wasAttacking !== null) {
    const otherwise = sentence(wasAttacking[1] as string);
    return opts.diedTriggerObject !== true || otherwise === null
      ? null
      : [
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'triggerObjectMatches',
              selector: { kind: 'combatRole', role: 'attacking' },
            },
            then: [{ op: 'draw', count: constant(1) }],
            else: otherwise,
          },
        ];
  }
  const bounty = s.match(
    /^each of its controller's opponents draws (a|[a-z]+) cards? and gains (\d+) life$/,
  );
  if (bounty !== null) {
    const cards = parseAmount(bounty[1] as string);
    return cards === null || opts.diedTriggerObject !== true
      ? null
      : [
          {
            op: 'opponentsOfDrawAndGain',
            player: { controllerOf: 'triggerObject' },
            cards,
            life: constant(Number(bounty[2])),
          },
        ];
  }
  // "Exile it and put a +1/+1 counter on each Vampire you control" (Patron of the Vein): the rest
  // happens whether or not the card was still there to exile.
  const exiles = s.match(/^exile it and (?:you )?((?:put|create) .+)$/);
  if (exiles !== null && opts.diedTriggerObject === true) {
    const rest = sentence(exiles[1] as string);
    return rest === null ? null : [{ op: 'exileDiedTriggerObjectThen', then: [] }, ...rest];
  }
  const random = s.match(
    /^exile it, then (return [a-z]+ .+ cards? at random from your graveyard .+)$/,
  );
  if (random !== null && opts.departedToGraveyard === true) {
    const rest = sentence(random[1] as string);
    return rest === null ? null : [{ op: 'exileDepartedSourceThen', then: [] }, ...rest];
  }
  if (s === 'return that card to the battlefield' && opts.departedTriggerObject === true)
    return [{ op: 'returnDiedTriggerObject', returnUnder: 'owner' }];
  const rises = s.match(
    /^return it to the battlefield under your control with an additional (\+1\/\+1) counter on it at the beginning of the next end step; that creature is a ([a-z]+) ([a-z]+) in addition to its other colors and types$/,
  );
  if (rises !== null) {
    const subtype = parseSubject(rises[3] as string, card);
    const color = COLORS[rises[2] as string];
    return opts.diedTriggerObject !== true || subtype?.kind !== 'subtype' || color === undefined
      ? null
      : [
          {
            op: 'returnDiedTriggerObjectAtNextEndStep',
            returnUnder: 'sourceController',
            counter: rises[1] as string,
            becomes: [
              { op: { layer: 4, addSubtypes: [subtype.value] } },
              { op: { layer: 5, setColors: [color], add: true } },
            ],
          },
        ];
  }
  if (s === "return it to its owner's hand at end of combat" && opts.selfSubject === true)
    return [
      {
        op: 'registerDelayedTrigger',
        when: 'endOfCombat',
        expiry: 'onFire',
        target: 'source',
        sameObject: true,
        ability: {
          kind: 'triggered',
          targets: [],
          effects: [{ op: 'returnToHand', target: 'triggerObject' }],
          description: `Return ${card.name} to its owner's hand`,
        },
      },
    ];
  const landed = s.match(
    /^(return target nonland permanent card from your graveyard to your hand); if that land is a ([a-z]+), you may return that nonland permanent card to the battlefield instead$/,
  );
  if (landed !== null) {
    const kind = parseSubject(landed[2] as string, card);
    if (kind === null || opts.triggerObject !== true) return null;
    const hand = only(sentence(landed[1] as string), 'graveyardToHand');
    return hand === null
      ? null
      : [
          {
            op: 'conditionalEffect',
            condition: { kind: 'triggerObjectMatches', selector: kind },
            then: [
              {
                op: 'chooseOne',
                options: [
                  {
                    effects: [{ op: 'graveyardToBattlefield', target: hand.target }],
                    description: 'Return it to the battlefield',
                  },
                  { effects: [hand], description: 'Return it to your hand' },
                ],
              },
            ],
            else: [hand],
          },
        ];
  }
  const havoc =
    /^for each opponent, goad up to one target creature that opponent controls; put x \+1\/\+1 counters on (?:~|this [a-z]+), where x is the total power of creatures goaded this way$/;
  if (havoc.test(s) && opts.allocCount !== undefined) {
    const targetSlot = opts.allocCount('creature', { min: 0, max: 1 }, 'opponent', undefined, {
      perPlayer: true,
    });
    return [
      { op: 'goadEachChosen', targetSlot },
      {
        op: 'chosenPowerThen',
        targetSlot,
        then: [{ op: 'putCountersEach', selector: SELF, counter: '+1/+1', count: X }],
      },
    ];
  }
  const junk = s.match(
    /^for each player, destroy up to one target creature that player controls; if a creature you controlled was destroyed this way, (.+)$/,
  );
  if (junk !== null && opts.allocCount !== undefined) {
    const then = sentence((junk[1] as string).replace(/\bon this vehicle\b/, 'on ~'));
    if (then === null) return null;
    const targetSlot = opts.allocCount('creature', { min: 0, max: 1 }, undefined, undefined, {
      perPlayer: true,
    });
    return [
      { op: 'destroyEachChosen', targetSlot },
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'compareValues',
          left: { kind: 'destroyedThisWay', controlledByYou: true, creature: true },
          cmp: '>=',
          right: constant(1),
        },
        then,
        else: [],
      },
    ];
  }
  if (
    /^(?:you may )?attach any number of target equipment to (?:it|~)$/.test(s) &&
    opts.selfSubject === true &&
    opts.allocCount !== undefined
  ) {
    const equipment = parseSubject('equipment', card);
    return equipment === null
      ? null
      : [
          {
            op: 'forEachChosen',
            targetSlot: opts.allocCount(
              'permanent',
              { min: 0, max: Infinity },
              undefined,
              equipment,
            ),
            then: [{ op: 'attachTarget', first: 'triggerObject', second: 'source' }],
          },
        ];
  }
  if (s === 'it connives' && opts.triggerObject === true)
    return [{ op: 'connive', target: 'triggerObject' }];
  if (s === 'that creature loses all abilities until end of turn' && opts.triggerObject === true)
    return [{ op: 'rewriteUntilEot', target: 'triggerObject', loseAbilities: true }];
  if (
    s === "that creature doesn't untap during its controller's next untap step" &&
    opts.triggerObject === true &&
    opts.lastTarget === undefined
  )
    return [{ op: 'skipNextUntapTarget', target: 'triggerObject' }];
  const owned = s.match(
    /^destroy up to one target artifact; if you controlled that permanent, (.+)$/,
  );
  if (owned !== null) {
    const then = sentence(owned[1] as string);
    return then === null || opts.allocCount === undefined
      ? null
      : [
          {
            op: 'forEachChosen',
            targetSlot: opts.allocCount('artifact', { min: 0, max: 1 }),
            then: [
              { op: 'destroy', target: 'triggerObject' },
              {
                op: 'conditionalEffect',
                condition: { kind: 'triggerObjectMatches', selector: YOURS },
                then,
                else: [],
              },
            ],
          },
        ];
  }
  if (
    /^cast target instant or sorcery card with mana value less than or equal to (?:~|this creature)'s power from your graveyard without paying its mana cost, exiling it if it would be put into your graveyard$/.test(
      s,
    )
  )
    return [
      {
        op: 'castTargetFromGraveyardFree',
        target: alloc(
          'cardInGraveyard',
          allOf(anyOf(ofType('Instant'), ofType('Sorcery')), {
            kind: 'manaValueAtMostSourcePower',
          }),
        ),
        exileInstead: true,
      },
    ];
  const fetched = s.match(
    /^(search your library .+), shuffle, then (discard a card at random; if .+)$/,
  );
  if (fetched !== null) {
    const search = sentence(`${fetched[1] as string}, then shuffle`);
    const rest = sentence(fetched[2] as string);
    return search === null || rest === null ? null : [...search, ...rest];
  }
  const revived = s.match(
    /^put (target creature card with mana value (\d+) or less from a graveyard) onto the battlefield under your control with an? ([a-z]+) counter on it; that creature gains ([a-z]+(?: [a-z]+)?(?:, [a-z]+)*,? and [a-z]+); at the beginning of your next end step, exile that creature$/,
  );
  if (revived !== null) {
    const keywords = parseGrantedKeywordList(revived[4] as string);
    if (keywords === null) return null;
    return [
      {
        op: 'reanimateTargetHasteExileAtYourNextEndStep',
        target: alloc(
          'cardInGraveyard',
          allOf(CREATURE, { kind: 'manaValueAtMost', n: Number(revived[2]) }),
          undefined,
          'any',
        ),
        keywords,
        withCounter: revived[3] as string,
      },
    ];
  }
  const discards = s.match(
    /^exile that many cards from the top of your library; you may play those cards this turn$/,
  );
  if (discards !== null)
    return opts.thatMany === undefined
      ? null
      : [{ op: 'exileTopNPlayableUntilEot', count: opts.thatMany }];
  return null;
}

const COLORS: Record<string, 'W' | 'U' | 'B' | 'R' | 'G'> = {
  white: 'W',
  blue: 'U',
  black: 'B',
  red: 'R',
  green: 'G',
};

/** Cards looked at, exiled or milled from a library, counted against something. */
function parseLibraryTotals(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const tutelage = s.match(
    /^(target opponent mills [a-z]+ cards); if two nonland cards that share a color were milled this way, repeat this process$/,
  );
  if (tutelage !== null) {
    const mill = only(sentence(tutelage[1] as string), 'millTargetPlayer');
    return mill === null ? null : [{ ...mill, repeatIfShareColor: true, sharedColorNonland: true }];
  }
  if (
    s ===
    "look at the top x cards of your library, where x is that creature's power; if you do, put one of those cards on top of your library and the rest on the bottom of your library in any order"
  )
    return opts.triggerObject !== true
      ? null
      : [
          {
            op: 'lookAtTopN',
            count: { kind: 'powerOfTriggerObject' },
            mayPut: { filter: allOf(), destination: { zone: 'libraryTop' }, required: true },
            rest: 'bottomAnyOrder',
          },
        ];
  const oracle = s.match(
    /^look at the top x cards of your library, where x is (your devotion to [a-z]+); put up to one of them on top of your library and the rest on the bottom of your library in a random order; if x is greater than or equal to the number of cards in your library, you win the game$/,
  );
  if (oracle !== null) {
    const devotion = parseDynamicCountValue(oracle[1] as string, card);
    return devotion === null
      ? null
      : [
          {
            op: 'lockXThen',
            x: devotion,
            then: [
              {
                op: 'lookAtTopN',
                count: X,
                mayPut: { filter: allOf(), destination: { zone: 'libraryTop' } },
                rest: 'bottomRandom',
              },
              {
                op: 'conditionalEffect',
                condition: {
                  kind: 'compareValues',
                  left: X,
                  cmp: '>=',
                  right: {
                    kind: 'countCardsInZone',
                    zone: 'library',
                    selector: allOf(),
                    owner: 'you',
                  },
                },
                then: [{ op: 'winGame' }],
                else: [],
              },
            ],
          },
        ];
  }
  const casts = s.match(
    /^exile the top card of your library; if it's an? (.+ card), you may cast that card until the end of your next turn$/,
  );
  if (casts !== null) {
    const playable = parseSearchFilter(`a ${casts[1] as string}`, card);
    return playable === null
      ? null
      : [
          {
            op: 'exileTopNPlayableUntilEot',
            count: constant(1),
            castOnly: true,
            throughNextTurn: true,
            playable,
          },
        ];
  }
  if (
    s ===
    "reveal the top card of your library; if it's a creature card, you gain life equal to that card's toughness, lose life equal to its power, then put it into your hand"
  )
    return [{ op: 'revealCreatureForLife' }];
  const total = s.match(
    /^each opponent exiles cards from the top of their library until that player has exiled cards with total mana value (\d+) or greater$/,
  );
  if (total !== null)
    return [{ op: 'opponentsExileUntilTotal', total: constant(Number(total[1])) }];
  if (
    s ===
    'look at the top six cards of your library; put up to two land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order; if you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference'
  )
    return [
      {
        op: 'lookAtTopN',
        count: 6,
        mayPut: {
          filter: ofType('Land'),
          destination: { zone: 'battlefield', tapped: true },
          pick: 'any',
          count: 2,
        },
        rest: 'bottomRandom',
        shortfall: { of: 2, then: [{ op: 'proliferate', times: X }] },
      },
    ];
  if (
    s ===
    'exile all the cards from your hand, then draw that many cards; until the end of your next turn, you may play cards exiled this way'
  )
    return [{ op: 'exileHandThenDraw' }];
  if (
    s ===
    'search your library for a basic land card or town card, put it onto the battlefield tapped, then shuffle; when you search your library this way, put a +1/+1 counter on target creature you control'
  )
    return [
      {
        op: 'searchLibrary',
        filter: anyOf(allOf({ kind: 'supertype', value: 'Basic' }, ofType('Land')), {
          kind: 'subtype',
          value: 'Town',
        }),
        destinations: [{ zone: 'battlefield', tapped: true }],
      },
      { op: 'shuffle' },
      {
        op: 'reflexiveTrigger',
        then: {
          kind: 'triggered',
          optional: false,
          targets: [{ kind: 'creature', controller: 'you' }],
          effects: [{ op: 'putCounters', target: 0, counter: '+1/+1', count: 1 }],
          description: 'Put a +1/+1 counter on target creature you control.',
        },
      },
    ];
  if (
    s ===
    'look at twice x cards from the top of your library; put x cards from among them into your hand and the rest into your graveyard'
  )
    return [
      {
        op: 'lookAtTopN',
        count: { kind: 'times', of: X, n: 2 },
        mayPut: { filter: allOf(), destination: { zone: 'hand' }, required: true, count: X },
        rest: 'graveyard',
      },
    ];
  const random = s.match(
    /^discard a card at random; if an? ([a-z]+) card was discarded this way, (.+)$/,
  );
  if (random !== null) {
    const type = `${(random[1] as string).charAt(0).toUpperCase()}${(random[1] as string).slice(1)}`;
    const then = sentence(random[2] as string);
    return then === null || !/^(?:Artifact|Creature|Land|Enchantment|Instant|Sorcery)$/.test(type)
      ? null
      : [
          { op: 'discardAtRandom', count: constant(1) },
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'compareValues',
              left: { kind: 'discardedThisWay', measure: 'ofType', type },
              cmp: '>=',
              right: constant(1),
            },
            then,
            else: [],
          },
        ];
  }
  return null;
}

/** Cards moved out of a graveyard, chosen as the spell or ability resolves. */
function parseGraveyards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const spirit = s.match(
    /^(exile target creature card from a graveyard); if you do, (create .+); put a (\+1\/\+1) counter on it if the exiled card's mana value is (\d+) or greater$/,
  );
  if (spirit !== null) {
    const made = only(sentence(spirit[2] as string), 'createToken');
    if (made === null) return null;
    const target = alloc('cardInGraveyard', CREATURE, undefined, 'any');
    return [
      { op: 'exileCard', target },
      made,
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'targetWas',
          target,
          selector: { kind: 'manaValueAtLeast', n: Number(spirit[4]) },
        },
        then: [{ op: 'putCountersOnCreatedTokens', counter: spirit[3] as string, count: 1 }],
        else: [],
      },
    ];
  }
  const traded = s.match(
    /^sacrifice any number of (.+); return that many creature cards from your graveyard to the battlefield$/,
  );
  if (traded !== null) {
    const kinds = (traded[1] as string)
      .split(/, and\/or |, /)
      .map((kind) =>
        kind === 'tokens' ? ({ kind: 'isToken' } as Selector) : parseSubject(kind, card),
      );
    return kinds.some((kind) => kind === null)
      ? null
      : [
          {
            op: 'sacrificeAnyNumberThen',
            selector: allOf(anyOf(...(kinds as Selector[])), YOURS),
            then: [{ op: 'returnFromGraveyard', filter: CREATURE, count: X }],
          },
        ];
  }
  if (
    s ===
    'return any number of permanent cards with different names from your graveyard to the battlefield'
  ) {
    const filter = parseSearchFilter('a permanent card', card);
    return filter === null ? null : [{ op: 'returnFromGraveyard', filter, differentNames: true }];
  }
  if (
    s ===
    'destroy target creature; if a creature card is put into a graveyard this way, return it to the battlefield under your control; sacrifice it at the beginning of your next end step'
  ) {
    const target = alloc('creature');
    return [
      { op: 'destroy', target },
      { op: 'returnDestroyedCard', filter: CREATURE, sacrificeAtYourNextEndStep: true },
    ];
  }
  const twist = s.match(
    /^(exile target .+; return that card to the battlefield under its owner's control at the beginning of the next end step); if it enters as a creature, it enters with an additional (\+1\/\+1) counter on it$/,
  );
  if (twist !== null) {
    const target = alloc('permanent', undefined, 'you');
    return !/^exile target permanent you control;/.test(s)
      ? null
      : [
          {
            op: 'exileTargetReturnAtNextEndStep',
            target,
            returnUnder: 'owner',
            withCounter: twist[2] as string,
            counterIfCreature: true,
          },
        ];
  }
  if (
    s ===
    'search your library and graveyard for five cards and exile the rest; put the chosen cards on top of your library in any order'
  )
    return [{ op: 'keepCardsOnLibrary', count: 5 }];
  if (
    s ===
    'if this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy'
  )
    return [
      {
        op: 'conditionalEffect',
        condition: { kind: 'castFromGraveyard' },
        then: [{ op: 'mayCopyThisSpell', target: 0, by: 'you' }],
        else: [],
      },
    ];
  return null;
}

/** Permanents, players and spells. */
function parseBoard(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  if (s === 'untap each creature you control')
    return [{ op: 'untapEach', selector: allOf(CREATURE, YOURS) }];
  const spent = s.match(/^(add (?:\{[wubrgc]\})+); spend this mana only to (cast .+)$/);
  if (spent !== null) {
    const made = only(sentence(spent[1] as string), 'addMana');
    const restriction = parseManaSpendClause(spent[2] as string, card);
    return made === null || restriction === null ? null : [{ ...made, restriction }];
  }
  const upgraded = s.match(/^(other attacking) modified (creatures gain .+)$/);
  if (upgraded !== null) {
    const gains = only(
      sentence(`${upgraded[1] as string} ${upgraded[2] as string}`),
      'grantKeywordEachUntilEot',
    );
    return gains === null
      ? null
      : [{ ...gains, selector: allOf(gains.selector, { kind: 'isModified' }) }];
  }
  const own = s.match(/^you lose half your life, rounded (up|down)$/);
  if (own !== null)
    return [
      {
        op: 'eachPlayerLosesFraction',
        divisor: 2,
        round: own[1] as 'up' | 'down',
        parts: ['life'],
        scope: 'you',
      },
    ];
  const half = s.match(/^each opponent loses half their life, rounded (up|down)$/);
  if (half !== null)
    return [
      {
        op: 'eachPlayerLosesFraction',
        divisor: 2,
        round: half[1] as 'up' | 'down',
        parts: ['life'],
        scope: 'opponents',
      },
    ];
  const culls = s.match(
    /^each player sacrifices half the (non-)?([a-z]+)( creatures)? they control of their choice, rounded (up|down)$/,
  );
  if (culls !== null) {
    const kind = parseSubject(culls[2] as string, card);
    return kind === null || (culls[1] !== undefined && culls[3] === undefined)
      ? null
      : [
          {
            op: 'eachPlayerLosesFraction',
            divisor: 2,
            round: culls[4] as 'up' | 'down',
            parts: [
              culls[1] === undefined
                ? culls[3] === undefined
                  ? kind
                  : allOf(CREATURE, kind)
                : allOf(CREATURE, not(kind)),
            ],
          },
        ];
  }
  const pumps = s.match(
    /^~ and ([a-z]+) you control each get \+x\/\+x until end of turn, where x is (.+)$/,
  );
  if (pumps !== null) {
    const tribe = parseSubject(pumps[1] as string, card);
    const count = parseDynamicCountValue(pumps[2] as string, card);
    return tribe === null || count === null
      ? null
      : [
          {
            op: 'pumpEachUntilEot',
            selector: anyOf(SELF, allOf(tribe, YOURS)),
            power: count,
            toughness: count,
          },
        ];
  }
  const taps = s.match(
    /^(?:you may )?tap any number of untapped ([a-z]+) you control; draw a card for each [a-z]+ tapped this way$/,
  );
  if (taps !== null) {
    const kind = parseSubject(taps[1] as string, card);
    return kind === null
      ? null
      : [
          {
            op: 'tapAnyNumberThen',
            selector: allOf(kind, YOURS),
            then: [{ op: 'draw', count: X }],
          },
        ];
  }
  const returned = s.match(
    /^return a land you control to its owner's hand; if another ([a-z]+) was returned this way, (.+)$/,
  );
  if (returned !== null) {
    const kind = parseSubject(returned[1] as string, card);
    const then = sentence(returned[2] as string);
    return kind === null || then === null
      ? null
      : [
          {
            op: 'returnOneToHand',
            selector: allOf(ofType('Land'), YOURS),
            ifReturned: { filter: allOf(OTHER, kind), then },
          },
        ];
  }
  const legend = s.match(
    /^(create ([a-z]+), a legendary .+ token); \2 enters tapped and attacking; exile that token at end of combat$/,
  );
  if (legend !== null) {
    const made = only(sentence(legend[1] as string), 'createToken');
    return made === null
      ? null
      : [
          {
            op: 'createTokenAttacking',
            spec: made.spec,
            count: made.count,
            exileAt: 'endOfCombat',
          },
        ];
  }
  if (
    /^(?:you may )?attach any number of equipment you control to target creature you control$/.test(
      s,
    )
  ) {
    const equipment = parseSubject('equipment', card);
    return equipment === null
      ? null
      : [
          {
            op: 'attachAnyNumberTo',
            selector: allOf(equipment, YOURS),
            target: alloc('creature', undefined, 'you'),
          },
        ];
  }
  const pumpAndHit = s.match(/^((?:~|it) gets \+1\/\+1 until end of turn); (deals \d+ damage .+)$/);
  if (pumpAndHit !== null) {
    const pump = sentence(pumpAndHit[1] as string);
    const hit = sentence(`~ ${pumpAndHit[2] as string}`);
    return pump === null || hit === null ? null : [...pump, ...hit];
  }
  const repeats = s.match(/^repeat the following process x times; (each opponent .+)$/);
  if (repeats !== null) {
    const then = sentence(repeats[1] as string);
    return then === null ? null : [{ op: 'repeatX', then }];
  }
  if (
    s ===
    'each creature with mana value x or less loses all abilities until end of turn; destroy those creatures'
  )
    return [
      {
        op: 'rewriteUntilEot',
        selector: allOf(CREATURE, { kind: 'manaValueAtMostX' }),
        loseAbilities: true,
      },
      { op: 'destroyEach', selector: CREATURE, maxManaValue: X },
    ];
  if (
    s ===
    "each player chooses a color; then exile each permanent unless it's colorless or it's only the color its controller chose"
  )
    return [{ op: 'exileAllButChosenColors' }];
  const joined = s.match(
    /^starting with you, each player may pay any amount of mana; (each player .+), where x is the total amount of mana paid this way(, .+)?$/,
  );
  if (joined !== null) {
    if (joined[1] === 'each player draws x cards' && joined[2] === undefined)
      return [{ op: 'joinForces', then: [{ op: 'eachPlayerDraws', scope: 'all', count: X }] }];
    if (
      joined[1] === 'each player searches their library for up to x basic land cards' &&
      joined[2] === ', puts them onto the battlefield tapped, then shuffles'
    )
      return [
        {
          op: 'joinForces',
          then: [
            {
              op: 'playersSearchLibrary',
              players: 'each',
              filter: allOf({ kind: 'supertype', value: 'Basic' }, ofType('Land')),
              destination: { zone: 'battlefield', tapped: true },
              count: X,
            },
          ],
        },
      ];
    return null;
  }
  const pests =
    s.match(/^(create x .+? tokens with "[^"]+?),?", where x is (.+)$/) ??
    s.match(/^(create x .+? tokens with "[^"]+?),?" where x is (.+)$/);
  if (pests !== null) {
    const count = parseDynamicCountValue(pests[2] as string, card);
    const made = only(sentence(`${pests[1] as string}."`, { xBound: true }), 'createToken');
    return count === null || made === null ? null : [{ ...made, count }];
  }
  if (
    s ===
    "destroy target creature; if that creature dies this way, its controller creates two tokens that are copies of that creature, except their power is half that creature's power and their toughness is half that creature's toughness; round up each time"
  ) {
    const target = alloc('creature');
    return [
      { op: 'destroy', target },
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'compareValues',
          left: { kind: 'destroyedThisWay', died: true },
          cmp: '>=',
          right: constant(1),
        },
        then: [
          {
            op: 'createTokenCopyOf',
            ref: target,
            count: constant(2),
            forPlayer: { controllerOf: target },
            powerOverride: { kind: 'half', of: { kind: 'powerOfTarget', target }, round: 'up' },
            toughnessOverride: {
              kind: 'half',
              of: { kind: 'toughnessOfTarget', target },
              round: 'up',
            },
          },
        ],
        else: [],
      },
    ];
  }
  const copies = s.match(
    /^for each of up to (\d+) target permanents, create x tokens that are copies of that permanent$/,
  );
  if (copies !== null)
    return opts.allocCount === undefined
      ? null
      : [
          {
            op: 'forEachChosen',
            targetSlot: opts.allocCount('permanent', { min: 0, max: Number(copies[1]) }),
            then: [{ op: 'createTokenCopyOf', ref: 'triggerObject', count: X }],
          },
        ];
  const five = s.match(
    /^return (up to one target [a-z]+ card(?:, (?:and )?up to one target [a-z]+ card)+) from your graveyard to your hand$/,
  );
  if (five !== null) {
    const { allocCount } = opts;
    if (allocCount === undefined) return null;
    const filters = (five[1] as string)
      .split(/, (?:and )?/)
      .map((part) => parseSearchFilter(`a ${part.replace(/^up to one target /, '')}`, card));
    if (filters.some((filter) => filter === null)) return null;
    return filters.map((filter) => ({
      op: 'graveyardToHandEachChosen' as const,
      targetSlot: allocCount('cardInGraveyard', { min: 0, max: 1 }, undefined, filter as Selector),
    }));
  }
  if (
    s === 'up to one target creature you control fights target creature an opponent controls' &&
    opts.allocCount !== undefined
  ) {
    const first = alloc('creature', undefined, 'opponent');
    return [
      {
        op: 'fightUpToOne',
        first,
        secondSlot: opts.allocCount('creature', { min: 0, max: 1 }, 'you'),
      },
    ];
  }
  const next = s.match(
    /^the next (instant or sorcery) spell you cast this turn can't be countered$/,
  );
  if (next !== null)
    return [
      {
        op: 'nextSpellCantBeCountered',
        filter: anyOf(ofType('Instant'), ofType('Sorcery')),
      },
    ];
  if (s === 'target player draws 2ˣ cards')
    return [{ op: 'drawTarget', target: alloc('player'), count: { kind: 'powerOfTwo', of: X } }];
  if (
    s ===
    'exile target creature; put x +1/+1 counters on a commander creature you control, where x is the power of the creature exiled this way'
  ) {
    const target = alloc('creature');
    return [
      {
        op: 'lockXThen',
        x: { kind: 'powerOfTarget', target },
        then: [
          { op: 'exile', target },
          {
            op: 'putCountersOnCreatureOfChoice',
            counter: '+1/+1',
            count: X,
            filter: { kind: 'isCommander' },
          },
        ],
      },
    ];
  }
  return null;
}
