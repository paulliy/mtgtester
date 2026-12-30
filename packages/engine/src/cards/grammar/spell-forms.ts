/**
 * One-off instants and sorceries whose sentences only make sense together: "exile all creatures you
 * control, then reveal cards until you reveal that many creature cards" (Mass Polymorph), "roll two
 * d6 and choose one result" (Valiant Endeavor), "counter all spells your opponents control" (Glen
 * Elendra's Answer). Every reading covers the whole instruction or none of it.
 */

import type { OracleCard } from '@mtg/shared';

import { parseManaCost } from '../../mana/cost';

import type { Effect, TokenSpec } from '../ability';
import type { Condition } from '../condition';
import { allOf, anyOf, NONLAND, ofType, type Selector, YOURS } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { bindX } from './amount-forms';
import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { knowsX } from './player-verb';
import { parseSpellFilter, type SlotAllocator } from './subject';

const CREATURE = ofType('Creature');
const SPELL: Selector = anyOf(ofType('Instant'), ofType('Sorcery'));
const X: Value = { kind: 'xValue' };

const FORMS: readonly RegExp[] = [
  /^(Exile all creatures you control, then reveal cards from the top of your library until you reveal that many creature cards)\. (Put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library)(?=\.|$)/i,
  /^(Choose target creature)\. (When that creature dies this turn, search your library for an? [^."\n]+? with lesser mana value, put it onto the battlefield(?: tapped)?, then shuffle)(?=\.|$)/i,
  /^(Return up to [a-z]+ target [^."\n]+? cards? from your graveyard to the battlefield tapped)\. (Create that many [^."\n]+? tokens(?: with [a-z, ]+)?)(?=\.|$)/i,
  /^(Return each [^."\n]+? from your graveyard to the battlefield)\. (Exile those creatures at the beginning of your next upkeep)(?=\.|$)/i,
  /^(Return up to [a-z]+ target creature cards from your graveyard to the battlefield)\. (Each of those creatures is an? [^."\n]+? in addition to its other colors and types)(?=\.|$)/i,
  /^(Shuffle all cards from your graveyard into your library)\. (Target player mills that many cards)(?=\.|$)/i,
  /^(Return the top creature card of your graveyard to the battlefield)\. (That creature gains haste until end of turn)\. (Exile it at the beginning of the next end step)(?=\.|$)/i,
  /^(Target opponent reveals cards from the top of their library until [a-z]+ [^."\n]+? cards are revealed)\. (That player puts all cards revealed this way into their graveyard)(?=\.|$)/i,
  /^(If an opponent has more cards in hand than you, [^."\n]+)\. ([^."\n]+ instead if an opponent has at least [a-z]+ more cards in hand than you)(?=\.|$)/i,
  /^(Exile target [^."\n]*?card from your graveyard)\. (Search your library for any number of cards with the same name as that card, reveal them, put them into your hand, then shuffle)(?=\.|$)/i,
  /^(Search your library for an? [^."\n]*?card(?:, reveal it,)? and put (?:it|that card) into your hand)\. (If this spell was cast from a graveyard, (?:instead [^."\n]+|[^."\n]+ instead))\. (Then shuffle)(?=\.|$)/i,
  /^(Put target creature card from a graveyard onto the battlefield under your control)\. (That creature deals damage equal to its power to each other creature)(?=\.|$)/i,
  /^(Counter all spells your opponents control and all abilities your opponents control)\. (Create an? [^."\n]+? token(?: with [a-z, ]+)? for each spell and ability countered this way)(?=\.|$)/i,
  /^(Choose target [^."\n]*?card in your graveyard)\. (If it has mana value \d+ or less, you may put it onto the battlefield)\. (If you don't put it onto the battlefield, put it into your hand)(?=\.|$)/i,
  /^(Look at the top X cards of your library, where X is the amount of mana spent to cast this spell)\. (Put [a-z]+ of them into your hand and the rest on the bottom of your library in (?:a random|any) order)(?=\.|$)/i,
  /^(Look at the top [a-z]+ cards of your library)\. (Put one of those cards into your hand and the rest on the bottom of your library in (?:a random|any) order)\. (If this spell was cast from anywhere other than your hand, put each of those cards into your hand instead)(?=\.|$)/i,
  /^(Exile the top card of each player's library)\. (Until the end of your next turn, you may play those cards, and mana of any type can be spent to cast those spells)(?=\.|$)/i,
  /\b((?:Counter|Return) target [^."\n]+)\. (You may cast an? [^."\n]+? with (?:equal or lesser mana value from your hand|mana value less than or equal to that spell's mana value) without paying its mana cost)(?=\.|$)/i,
  /\b(Counter target spell)\. (You may cast an? [^."\n]+? from your graveyard with mana value less than or equal to that spell's mana value without paying its mana cost)(?=\.|$)/i,
  /^(Destroy all [^."\n]+? target (?:player|opponent) controls)\. (For each creature that died this way, that player creates [a-z]+ [^."\n]+? tokens?(?: with [a-z, ]+)?)(?=\.|$)/i,
  /^(Roll two d\d+ and choose one result)\. ([^."\n]+)\. (Then [^."\n]+)(?=\.$)/i,
  /^(Draw X cards)\. (If X is \d+ or more, instead shuffle your graveyard into your library, draw X cards, [^"\n.]+)(?=\.|$)/i,
];

export function mergeSpellForms(line: string, fragments: [string, string][]): string {
  // Read here as a choice between two whole instructions, not by the general "…, instead …" form.
  const forms: [string, string][] = [];
  const merged = mergeForms(FORMS, line, forms).replace(
    /(; if (?:this spell was cast from a graveyard|x is \d+ or more), )instead /i,
    '$1',
  );
  for (const [form, printed] of forms) fragments.push([form.replace(', instead ', ', '), printed]);
  return merged;
}

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

const conditional = (condition: Condition, then: Effect[], otherwise: Effect[]): Effect => ({
  op: 'conditionalEffect',
  condition,
  then,
  else: otherwise,
});

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 };

/** The token "create a 1/1 … token" makes, read by the ordinary sentence. */
function tokenOf(text: string, sentence: Sentence): TokenSpec | null {
  const made = sentence(text);
  const [only] = made ?? [];
  return made?.length === 1 &&
    only?.op === 'createToken' &&
    only.tapped !== true &&
    only.together === undefined &&
    only.powerOverride === undefined
    ? only.spec
    : null;
}

export function parseSpellFormSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  if (!card.types.includes('Instant') && !card.types.includes('Sorcery')) return null;
  return (
    parseLibraries(s, alloc, card, opts, sentence) ??
    parseGraveyards(s, alloc, card, sentence) ??
    parseBoards(s, alloc, card, opts, sentence) ??
    parseStack(s, sentence) ??
    parseCasts(s, alloc, card, sentence) ??
    parseTwoDice(s, sentence)
  );
}

function parseLibraries(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  if (
    s ===
    'exile all creatures you control, then reveal cards from the top of your library until you reveal that many creature cards; put all creature cards revealed this way onto the battlefield, then shuffle the rest of the revealed cards into your library'
  )
    return [
      { op: 'exileEach', selector: allOf(CREATURE, YOURS) },
      {
        op: 'revealUntil',
        who: 'you',
        filter: CREATURE,
        count: { kind: 'exiledThisWay' },
        hit: 'battlefield',
        rest: 'shuffle',
      },
    ];
  const funeral = s.match(
    /^target opponent reveals cards from the top of their library until ([a-z]+) land cards are revealed; that player puts all cards revealed this way into their graveyard$/,
  );
  if (funeral !== null) {
    const n = NUMBERS[funeral[1] as string];
    return n === undefined
      ? null
      : [
          {
            op: 'revealUntil',
            who: 'target',
            target: alloc('player', undefined, 'opponent'),
            filter: ofType('Land'),
            count: constant(n),
            hit: 'rest',
            rest: 'graveyard',
          },
        ];
  }
  const hands = s.match(
    /^if an opponent has more cards in hand than you, (draw [a-z]+ cards); (draw [a-z]+ cards) instead if an opponent has at least ([a-z]+) more cards in hand than you$/,
  );
  if (hands !== null) {
    const less = sentence(hands[1] as string);
    const more = sentence(hands[2] as string);
    const by = NUMBERS[hands[3] as string];
    if (less === null || more === null || by === undefined) return null;
    const ahead = (n: number): Condition => ({ kind: 'opponentHasMoreCardsInHand', by: n });
    return [conditional(ahead(by), more, [conditional(ahead(1), less, [])])];
  }
  const search = s.match(
    /^(search your library for an? .*?card(?:, reveal it,)? and put (?:it|that card) into your hand); if this spell was cast from a graveyard, (.+); then shuffle$/,
  );
  if (search !== null) {
    const wanted = (search[1] as string).replace(
      /(, reveal it)?,? and put (?:it|that card) into your hand$/,
      '',
    );
    const reveals = (search[1] as string).includes(', reveal it');
    const plain = sentence(
      `${wanted}, ${reveals ? 'reveal it, put it' : 'put that card'} into your hand, then shuffle`,
    );
    const again = search[2] as string;
    let better: Effect[] | null = null;
    if (again === 'put that card onto the battlefield instead')
      better = sentence(
        `${wanted}, ${reveals ? 'reveal it, ' : ''}put it onto the battlefield, then shuffle`,
      );
    else if (again === 'search your library for two cards and put those cards into your hand')
      better = [
        {
          op: 'searchLibrary',
          filter: allOf(),
          destinations: [{ zone: 'hand' }],
          count: constant(2),
        },
        { op: 'shuffle' },
      ];
    return plain === null || better === null
      ? null
      : [conditional({ kind: 'castFromGraveyard' }, better, plain)];
  }
  const deluge = s.match(
    /^look at the top x cards of your library, where x is the amount of mana spent to cast this spell; (put [a-z]+ of them into your hand and the rest on the bottom of your library in (?:a random|any) order)$/,
  );
  if (deluge !== null) {
    const taken = lookAndTake({ kind: 'manaSpent' }, deluge[1] as string);
    return taken === null ? null : [taken];
  }
  const truth = s.match(
    /^look at the top ([a-z]+) cards of your library; (put one of those cards into your hand and the rest on the bottom of your library in (?:a random|any) order); if this spell was cast from anywhere other than your hand, put each of those cards into your hand instead$/,
  );
  if (truth !== null) {
    const n = NUMBERS[truth[1] as string];
    const one = n === undefined ? null : lookAndTake(constant(n), truth[2] as string);
    if (one === null) return null;
    const all: Effect = {
      ...one,
      mayPut: { filter: allOf(), destination: { zone: 'hand' }, pick: 'all' },
    };
    return [conditional({ kind: 'castFromElsewhereThanHand' }, [all], [one])];
  }
  if (
    s ===
    "exile the top card of each player's library; until the end of your next turn, you may play those cards, and mana of any type can be spent to cast those spells"
  )
    return [{ op: 'exileTopsToPlay', until: 'endOfYourNextTurn', spend: 'anyType' }];
  if (
    s ===
    'draw three cards, then put two cards from your hand both on top of your library or both on the bottom of your library'
  )
    return [
      { op: 'draw', count: constant(3) },
      { op: 'handCardsTopOrBottom', count: 2 },
    ];
  const finale = s.match(
    /^draw x cards; if x is (\d+) or more, shuffle your graveyard into your library, draw x cards, untap up to five lands, and you have no maximum hand size for the rest of the game$/,
  );
  if (finale !== null && knowsX(card, opts))
    return [
      conditional(
        { kind: 'announcedXAtLeast', n: Number(finale[1]) },
        [
          { op: 'shuffleGraveyardIntoLibrary' },
          { op: 'draw', count: X },
          { op: 'untapUpTo', selector: ofType('Land'), max: 5 },
          { op: 'noMaximumHandSizeForRestOfGame' },
        ],
        [{ op: 'draw', count: X }],
      ),
    ];
  return null;
}

/** "Put two of them into your hand and the rest on the bottom … in a random order." */
function lookAndTake(count: Value, take: string): Extract<Effect, { op: 'lookAtTopN' }> | null {
  const m = take.match(
    /^put ([a-z]+) of (?:them|those cards) into your hand and the rest on the bottom of your library in (a random|any) order$/,
  );
  const n = m === null ? undefined : NUMBERS[m[1] as string];
  if (m === null || n === undefined) return null;
  return {
    op: 'lookAtTopN',
    count,
    mayPut: {
      filter: allOf(),
      destination: { zone: 'hand' },
      required: true,
      ...(n === 1 ? {} : { count: n }),
    },
    rest: m[2] === 'any' ? 'bottomAnyOrder' : 'bottomRandom',
  };
}

function parseGraveyards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const squirming = s.match(
    /^return to the battlefield target nonland permanent card in your graveyard with mana value less than or equal to (the number of .+)$/,
  );
  if (squirming !== null) {
    const most = parseDynamicCountValue(squirming[1] as string, card);
    return most === null
      ? null
      : [
          {
            op: 'graveyardToBattlefield',
            target: alloc(
              'cardInGraveyard',
              anyOf(...PERMANENT_TYPES.map((type) => ofType(type))),
              undefined,
              undefined,
              { manaValueAtMost: most },
            ),
          },
        ];
  }
  const regrowth = s.match(
    /^(return up to [a-z]+ target .+? cards? from your graveyard to the battlefield tapped); create that many (.+? token)s( with [a-z, ]+)?$/,
  );
  if (regrowth !== null) {
    const [back, ...more] = sentence(regrowth[1] as string) ?? [];
    const spec = tokenOf(`create a ${regrowth[2] as string}${regrowth[3] ?? ''}`, sentence);
    if (
      spec === null ||
      more.length > 0 ||
      (back?.op !== 'reanimateEachChosenTapped' && back?.op !== 'reanimateEachChosen')
    )
      return null;
    return [
      { op: 'reanimateEachChosen', targetSlot: back.targetSlot, tapped: true, tokenEach: spec },
    ];
  }
  const rally = s.match(
    /^(return each .+? from your graveyard to the battlefield); exile those creatures at the beginning of your next upkeep$/,
  );
  if (rally !== null) {
    const [back, ...more] = sentence(rally[1] as string) ?? [];
    return back?.op === 'graveyardToBattlefieldEach' && more.length === 0
      ? [{ ...back, exileAtYourNextUpkeep: true }]
      : null;
  }
  const spiral =
    'shuffle all cards from your graveyard into your library; target player mills that many cards';
  if (s === spiral)
    return [
      {
        op: 'lockXThen',
        x: { kind: 'countCardsInZone', zone: 'graveyard', selector: allOf(), owner: 'you' },
        then: [
          { op: 'shuffleGraveyardIntoLibrary' },
          { op: 'millTargetPlayer', target: alloc('player'), count: X },
        ],
      },
    ];
  if (
    s ===
    'return the top creature card of your graveyard to the battlefield; that creature gains haste until end of turn; exile it at the beginning of the next end step'
  )
    return [
      { op: 'returnTopCreatureCard', stay: { haste: 'untilEndOfTurn', atNextEndStep: 'exile' } },
    ];
  if (
    s === 'return any number of cards with different mana values from your graveyard to your hand'
  )
    return [{ op: 'returnDifferentManaValues' }];
  if (s === 'exile all permanents') return [{ op: 'exileEach', selector: allOf() }];
  if (s === "put ~ on the bottom of its owner's library")
    return [{ op: 'resolvingSpellToLibraryBottom' }];
  if (s === 'exile all cards from all hands and graveyards')
    return [{ op: 'exileHandsAndGraveyards' }];
  if (
    s ===
    'exile target nonland card from your graveyard; search your library for any number of cards with the same name as that card, reveal them, put them into your hand, then shuffle'
  ) {
    const target = alloc('cardInGraveyard', NONLAND, undefined, 'controller');
    return [
      { op: 'exileCard', target },
      {
        op: 'searchLibraryAnyNumber',
        filter: allOf(),
        sameNameAs: target,
        destination: { zone: 'hand' },
        reveal: true,
      },
      { op: 'shuffle' },
    ];
  }
  const rebirth = s.match(
    /^choose (target .*?card) in your graveyard; if it has mana value (\d+) or less, you may put it onto the battlefield; if you don't put it onto the battlefield, put it into your hand$/,
  );
  if (rebirth !== null) {
    const [back, ...more] =
      sentence(`return ${rebirth[1] as string} from your graveyard to your hand`) ?? [];
    return back?.op === 'graveyardToHand' && more.length === 0
      ? [{ op: 'battlefieldOrHand', target: back.target, maxManaValue: Number(rebirth[2]) }]
      : null;
  }
  if (
    s ===
    'put target creature card from a graveyard onto the battlefield under your control; that creature deals damage equal to its power to each other creature'
  ) {
    const target = alloc('cardInGraveyard', CREATURE, undefined, 'any');
    return [
      { op: 'graveyardToBattlefield', target },
      {
        op: 'damageEach',
        selector: CREATURE,
        amount: { kind: 'powerOfTarget', target },
        source: target,
        exceptTarget: target,
      },
    ];
  }
  const justice = s.match(
    /^(return target .+? from your graveyard to the battlefield), then distribute ([a-z]+) \+1\/\+1 counters among any number of creatures and\/or vehicles target player controls$/,
  );
  if (justice !== null) {
    const back = sentence(justice[1] as string);
    const total = NUMBERS[justice[2] as string];
    return back === null || total === undefined
      ? null
      : [
          ...back,
          {
            op: 'distributeCounters',
            counter: '+1/+1',
            total: constant(total),
            selector: anyOf(CREATURE, { kind: 'subtype', value: 'Vehicle' }),
            controlledBy: alloc('player'),
          },
        ];
  }
  return null;
}

const PERMANENT_TYPES = ['Artifact', 'Battle', 'Creature', 'Enchantment', 'Planeswalker'] as const;

function parseBoards(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const arms = s.match(
    /^exile target creature with mana value less than or equal to (the number of .+)$/,
  );
  if (arms !== null) {
    const most = parseDynamicCountValue(arms[1] as string, card);
    return most === null
      ? null
      : [
          {
            op: 'exile',
            target: alloc('creature', undefined, undefined, undefined, { manaValueAtMost: most }),
          },
        ];
  }
  const controlled = s.match(/^when it dies under your control this turn, (draw [a-z]+ cards?)$/);
  if (controlled !== null && typeof opts.lastTarget === 'number') {
    const then = sentence(controlled[1] as string);
    return then === null
      ? null
      : whenItDies(
          opts.lastTarget,
          [conditional({ kind: 'triggerObjectMatches', selector: YOURS }, then, [])],
          'If it died under your control, draw two cards',
        );
  }
  const rushed = s.match(
    /^choose target creature; when that creature dies this turn, (search your library for an? .+?) with lesser mana value, (put it onto the battlefield(?: tapped)?), then shuffle$/,
  );
  if (rushed !== null) {
    const found = sentence(`${rushed[1] as string}, ${rushed[2] as string}, then shuffle`);
    const [first, ...rest] = found ?? [];
    if (first?.op !== 'searchLibrary') return null;
    return whenItDies(
      alloc('creature'),
      [
        {
          ...first,
          maxManaValue: { kind: 'plus', of: { kind: 'manaValueOfTriggerObject' }, n: -1 },
        },
        ...rest,
      ],
      'Search your library for a creature card with lesser mana value',
    );
  }
  const upgrade = s.match(
    /^(distribute .+ among .+ target creatures), then double the number of \+1\/\+1 counters on each of those creatures$/,
  );
  if (upgrade !== null) {
    const [first, ...more] = sentence(upgrade[1] as string) ?? [];
    return first?.op === 'putCountersDivided' && more.length === 0
      ? [first, { op: 'doubleCountersEachChosen', targetSlot: first.targetSlot }]
      : null;
  }
  if (s === 'lands you control gain all basic land types until end of turn')
    return [
      {
        op: 'changeCharacteristics',
        selector: allOf(ofType('Land'), YOURS),
        changes: [
          { op: { layer: 4, addSubtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] } },
        ],
      },
    ];
  if (s === 'that creature loses indestructible until end of turn')
    return opts.lastTarget === undefined
      ? null
      : [
          {
            op: 'changeCharacteristics',
            target: opts.lastTarget,
            changes: [{ op: { layer: 6, removeKeywords: ['indestructible'] } }],
          },
        ];
  const colored = s.match(/^add ([a-z]+) mana of any one color$/);
  if (colored !== null) {
    const n = NUMBERS[colored[1] as string];
    return n === undefined
      ? null
      : [{ op: 'addMana', amount: constant(n), colors: 'any', oneColor: true }];
  }
  const infestation = s.match(
    /^(destroy all .+? target (?:player|opponent) controls); for each creature that died this way, that player creates ([a-z]+) (.+? token)s?( with [a-z, ]+)?$/,
  );
  if (infestation !== null) {
    const destroyed = sentence(infestation[1] as string);
    const each = NUMBERS[infestation[2] as string];
    const spec = tokenOf(`create a ${infestation[3] as string}${infestation[4] ?? ''}`, sentence);
    return destroyed === null || each === undefined || spec === null
      ? null
      : [
          ...destroyed,
          {
            op: 'createTokensForRemoved',
            how: 'destroyed',
            buried: true,
            creature: true,
            tokensPerObject: each,
            creator: 'controller',
            spec,
          },
        ];
  }
  if (
    s ===
    'you win the game if you control a land of each basic land type and a creature of each color'
  )
    return [
      conditional(
        {
          kind: 'allOf',
          of: [
            {
              kind: 'compareValues',
              left: { kind: 'basicLandTypesAmongLandsYouControl' },
              cmp: '>=',
              right: constant(5),
            },
            ...(['W', 'U', 'B', 'R', 'G'] as const).map((value): Condition => ({
              kind: 'countPermanents',
              selector: allOf(CREATURE, { kind: 'color', value }),
              scope: 'you',
              cmp: '>=',
              n: 1,
            })),
          ],
        },
        [{ op: 'winGame' }],
        [],
      ),
    ];
  if (
    s === "create a token that's a copy of up to one target creature with mana value x or less" &&
    knowsX(card, opts) &&
    opts.allocCount !== undefined
  )
    return [
      {
        op: 'forEachChosen',
        targetSlot: opts.allocCount('creature', { min: 0, max: 1 }, undefined, {
          kind: 'manaValueAtMostX',
        }),
        then: [{ op: 'createTokenCopyOf', ref: 'triggerObject', count: constant(1) }],
      },
    ];
  return null;
}

/** A delayed trigger that remembers the targeted permanent itself (CR 603.7, 400.7). */
function whenItDies(target: number, effects: Effect[], description: string): Effect[] {
  return [
    {
      op: 'registerDelayedTrigger',
      when: 'dies',
      target,
      sameObject: true,
      expiry: 'cleanup',
      ability: { kind: 'triggered', targets: [], effects, description },
    },
  ];
}

function parseStack(s: string, sentence: Sentence): Effect[] | null {
  if (s === 'exile all other spells and counter all abilities')
    return [{ op: 'clearStack', whose: 'all', exileSpells: true }];
  const answer = s.match(
    /^counter all spells your opponents control and all abilities your opponents control; (create an? .+? token(?: with [a-z, ]+)?) for each spell and ability countered this way$/,
  );
  if (answer !== null) {
    const spec = tokenOf(answer[1] as string, sentence);
    return spec === null ? null : [{ op: 'clearStack', whose: 'opponents', tokenEach: spec }];
  }
  const taxed = s.match(
    /^for each spell and ability your opponents control, counter it unless its controller pays ((?:\{[^}]+\})+)$/,
  );
  if (taxed === null) return null;
  const { cost, unsupportedSymbols } = parseManaCost((taxed[1] as string).toUpperCase() as never);
  return cost === null || unsupportedSymbols.length > 0 || (cost.x ?? 0) > 0
    ? null
    : [{ op: 'clearStack', whose: 'opponents', unlessPays: cost }];
}

/** "Counter target spell. You may cast a spell with equal or lesser mana value from your hand." */
function parseCasts(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const m = s.match(
    /^((?:counter|return) target .+?); you may cast (an? .+?)(?: with equal or lesser mana value from your (hand)| from your (graveyard) with mana value less than or equal to that spell's mana value) without paying its mana cost$/,
  );
  if (m === null) return null;
  const first =
    m[1] === "return target spell or nonland permanent an opponent controls to its owner's hand"
      ? [
          {
            op: 'returnToHand' as const,
            target: alloc('spellOrNonlandPermanent', undefined, 'opponent'),
          },
        ]
      : sentence(m[1] as string);
  const noun = m[2] as string;
  const filter =
    noun === 'a spell'
      ? undefined
      : noun === 'a creature, instant, sorcery, or planeswalker spell'
        ? anyOf(CREATURE, SPELL, ofType('Planeswalker'))
        : parseSpellFilter(noun, card);
  const [only] = first ?? [];
  if (first?.length !== 1 || only === undefined || filter === null) return null;
  if (!('target' in only) || typeof only.target !== 'number') return null;
  return [
    {
      op: 'lockXThen',
      x: { kind: 'manaValueOfTarget', target: only.target },
      then: [
        only,
        {
          op: 'castOneFree',
          from: m[3] === 'hand' ? 'yourHand' : 'yourGraveyard',
          ...(filter === undefined ? {} : { filter }),
          castBelow: { kind: 'plus', of: X, n: 1 },
        },
      ],
    },
  ];
}

/** "Roll two d6 and choose one result": X is the other result, and `dieRolled` the chosen one. */
function parseTwoDice(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^roll two d(\d+) and choose one result; (.+?); then (.+)$/);
  if (m === null) return null;
  const known = { xBound: true };
  const chosen: Value = { kind: 'dieRolled' };
  const one = m[2] as string;
  const two = m[3] as string;
  let first: Effect[] | null = null;
  if (one === 'destroy each creature with power greater than or equal to that result')
    first = [
      { op: 'destroyEach', selector: CREATURE, powerAbove: { kind: 'plus', of: chosen, n: -1 } },
    ];
  else if (
    one ===
    'return a creature card from your graveyard to the battlefield with a number of +1/+1 counters on it equal to that result'
  )
    first = [
      {
        op: 'returnOneFromYourGraveyardToBattlefield',
        filter: CREATURE,
        arrivesWith: { counter: '+1/+1', count: chosen },
      },
    ];
  else if (one === '~ deals damage equal to that result to each creature')
    first = [{ op: 'damageEach', selector: CREATURE, amount: chosen }];
  else {
    const read = sentence(one.replace(/^draw cards equal to that result$/, 'draw x cards'), known);
    const bound = read === null ? null : bindX(read, chosen);
    first = bound?.replaced === 1 ? bound.effects : null;
  }
  let second: Effect[] | null = null;
  const tokens = two.match(/^create a number of (.+?) equal to the other result$/);
  if (tokens !== null) second = sentence(`create x ${tokens[1] as string}`, known);
  else if (
    two ===
    'you may cast an instant or sorcery spell with mana value less than or equal to the other result from your hand without paying its mana cost'
  )
    second = [
      {
        op: 'castOneFree',
        from: 'yourHand',
        filter: SPELL,
        castBelow: { kind: 'plus', of: X, n: 1 },
      },
    ];
  else if (two === 'each opponent loses x life and you gain x life, where x is the other result')
    second = [
      { op: 'eachOpponentLosesLife', amount: X },
      { op: 'gainLife', amount: X },
    ];
  return first === null || second === null
    ? null
    : [{ op: 'rollTwoChooseOne', sides: Number(m[1]), then: [...first, ...second] }];
}
