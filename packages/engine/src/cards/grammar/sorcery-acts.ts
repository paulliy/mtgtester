/**
 * One-off sorceries whose whole text is one procedure: every player picks a number (Wheel of
 * Misfortune), bids life (Pain's Reward), sorts friends from foes (Pir's Whim), or trades the board
 * (Scrambleverse). Each reading covers all of its sentences, or none of them.
 */

import type { OracleCard } from '@mtg/shared';

import type { Effect, TargetSpec } from '../ability';
import { allOf, anyOf, not, ofSubtype, ofType, NONBASIC_LANDS, type Selector } from '../selector';
import { TREASURE } from '../tokens';
import { constant, type Value } from '../value';

import type { EventFormOptions } from './event-forms';
import { EVERY_OPPONENT } from './paired-forms';
import { SORCERY_DEEDS } from './sorcery-deeds';
import type { CountSlotAllocator, SlotAllocator } from './subject';

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export interface ActTools {
  groups: Record<string, string>;
  alloc: SlotAllocator;
  /** One slot of `count` targets. */
  many: (kind: TargetSpec['kind'], count: number, filter?: Selector) => number | null;
  /** "For each opponent, … up to one target … that player controls." */
  onePerOpponent: (kind: TargetSpec['kind']) => number | null;
  /** One count slot with whatever else its target spec says. */
  slot: (...spec: Parameters<CountSlotAllocator>) => number | null;
  sentence: Sentence;
}

export type Act = readonly [sentences: string, read: (tools: ActTools) => Effect[] | null];

const CREATURE = ofType('Creature');
const ARTIFACT = ofType('Artifact');
const ENCHANTMENT = ofType('Enchantment');
const X: Value = { kind: 'xValue' };
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, nine: 9 };
const number = (word: string | undefined): number => {
  const n = /^\d+$/.test(word ?? '') ? Number(word) : NUMBERS[word ?? ''];
  if (n === undefined) throw new Error(`engine bug: no number for ${word ?? 'nothing'}`);
  return n;
};
const N = '(?:one|two|three|four|five|nine)';

/** The first effects, then the rest, or nothing when any part can't be read. */
const all = (...parts: (Effect[] | null)[]): Effect[] | null =>
  parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);

const FRIENDS = {
  'searches their library for a land card, puts it onto the battlefield tapped, then shuffles':
    'searchLand',
  'returns a creature card from their graveyard to their hand': 'returnCreature',
  'discards all cards from their hand, then draws that many cards plus one': 'renewHand',
} as const;

const FOES = {
  'each foe sacrifices an artifact or enchantment of their choice':
    'sacrificeArtifactOrEnchantment',
  'each foe sacrifices a creature of their choice': 'sacrificeCreature',
  '~ deals damage to each foe equal to the number of cards in their hand': 'damagePerCardInHand',
} as const;

/**
 * Sentences joined with "; ", as `mergeSorceryActs` leaves them. What varies is a named group; the
 * rest is the text as printed, in lower case.
 */
const ACTS: readonly Act[] = [
  [
    'search your library for a land card and put it onto the battlefield; each opponent may search their library for a land card and put it onto the battlefield; for each opponent who searches a library this way, search your library for a land card and put it onto the battlefield; then each player who searched a library this way shuffles',
    () => [{ op: 'temptingLandSearch' }],
  ],
  [
    "choose target creature you control; create a token that's a copy of that creature; each opponent may create a token that's a copy of that creature; for each opponent who does, create a token that's a copy of that creature",
    ({ alloc }) => {
      const copy: Effect = {
        op: 'createTokenCopyOf',
        ref: alloc('creature', undefined, 'you'),
        count: constant(1),
      };
      return [
        copy,
        {
          op: 'opponentsMay',
          offer: [copy],
          description: "Create a token that's a copy of that creature",
          reward: [copy],
        },
      ];
    },
  ],
  [
    "each player secretly chooses a number 0 or greater, then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way; ~ deals damage equal to the highest number to each player who chose that number; each player who didn't choose the lowest number discards their hand, then draws seven cards",
    () => [{ op: 'secretNumbersWheel', draw: 7 }],
  ],
  [
    'each opponent chooses fame or fortune; for each player who chose fame, gain control of a creature that player controls until end of turn; untap those creatures and they gain haste until end of turn; for each player who chose fortune, you draw a card and create a treasure token',
    () => [
      {
        op: 'fameOrFortune',
        fortune: [
          { op: 'draw', count: constant(1) },
          { op: 'createToken', spec: TREASURE, count: constant(1) },
        ],
      },
    ],
  ],
  [
    'the ring tempts you; search your library for a card that shares a color with a legendary creature you control, reveal it, put it into your hand, then shuffle',
    () => [{ op: 'ringTemptsYou' }, { op: 'searchSharingLegendColor' }],
  ],
  [
    '(?<damage>~ deals x damage to any target); put up to x land cards from your hand and/or graveyard onto the battlefield tapped',
    ({ groups, sentence }) =>
      all(sentence(groups['damage'] as string), [{ op: 'putLandsFromHandAndGraveyard', count: X }]),
  ],
  [
    `each opponent secretly chooses silence or snitch, then the choices are revealed; if each opponent chose silence, ~ deals (?<silence>\\d+) damage to each of them; if each opponent chose snitch, ~ deals (?<snitch>\\d+) damage to each of them; otherwise, ~ deals (?<betrayed>\\d+) damage to each opponent who chose silence`,
    ({ groups }) => [
      {
        op: 'silenceOrSnitch',
        silence: number(groups['silence']),
        snitch: number(groups['snitch']),
        betrayed: number(groups['betrayed']),
      },
    ],
  ],
  [
    'return each aura card from your graveyard to the battlefield; only creatures can be enchanted this way',
    () => [{ op: 'returnAurasOntoCreatures' }],
  ],
  [
    "sacrifice an artifact; if you do, search your library for an artifact card; if that card's mana value is less than or equal to the sacrificed artifact's mana value, put it onto the battlefield; if it's greater, you may pay {x}, where x is the difference; if you do, put it onto the battlefield; if you don't, put it into its owner's graveyard; then shuffle",
    () => [{ op: 'tradeForCostlierArtifact' }],
  ],
  [
    "exile any number of creatures you control, then return them to the battlefield under their owner's control; then repeat this process x more times",
    () => [{ op: 'blinkAnyRepeatedly', moreTimes: X }],
  ],
  [
    'starting with you, each player votes for wild or free; reveal cards from the top of your library until you reveal a creature card for each wild vote; put those creature cards onto the battlefield, then shuffle the rest into your library; you may put a permanent card from your hand onto the battlefield for each free vote',
    () => [{ op: 'wildOrFree' }],
  ],
  [
    'shuffle your library; as many times as you choose, you may exile the top card of your library; if the total mana value of the cards exiled this way is (?<total>\\d+) or less, you may cast any number of spells from among those cards without paying their mana costs',
    ({ groups }) => [{ op: 'pressLuckThenCast', totalAtMost: number(groups['total']) }],
  ],
  [
    'each opponent separates the creatures they control into two piles; for each opponent, you choose one of their piles; each opponent sacrifices the creatures in their chosen pile',
    () => [{ op: 'opponentsPileCreatures' }],
  ],
  [
    'search your library for a creature, instant, or sorcery card with mana value less than or equal to the number of colors of mana spent to cast this spell, exile that card, then shuffle; you may cast that card without paying its mana cost',
    () => [
      {
        op: 'searchThenCastFree',
        filter: anyOf(CREATURE, ofType('Instant'), ofType('Sorcery')),
        maxManaValue: { kind: 'colorsOfManaSpent' },
      },
    ],
  ],
  [
    'for each opponent, choose up to one target artifact or enchantment that player controls; for each permanent chosen this way, its controller may exile it; then if one or more of the chosen permanents are still on the battlefield, you search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle',
    ({ onePerOpponent }) => {
      const targetSlot = onePerOpponent('artifactOrEnchantment');
      return targetSlot === null ? null : [{ op: 'exileOrGrantLands', targetSlot }];
    },
  ],
  [
    `for each player, choose friend or foe; each friend (?<friend>${Object.keys(FRIENDS).join('|')}); (?<foe>${Object.keys(FOES).join('|')})`,
    ({ groups }) => [
      {
        op: 'friendOrFoe',
        friend: FRIENDS[groups['friend'] as keyof typeof FRIENDS],
        foe: FOES[groups['foe'] as keyof typeof FOES],
      },
    ],
  ],
  [
    "for each player, you choose a creature that player controls; then each player sacrifices all other creatures they control that don't share a creature type with the chosen creature they control",
    () => [{ op: 'winnowCreatures' }],
  ],
  [
    'each player chooses a party from among creatures they control, then sacrifices the rest',
    () => [{ op: 'keepParties' }],
  ],
  [
    'each player may discard their hand and draw cards equal to the greatest mana value of a commander they own on the battlefield or in the command zone',
    () => [{ op: 'mayRenewHandForCommander' }],
  ],
  [
    "two target players exchange life totals; you create an x/x colorless horror artifact creature token, where x is the difference between those players' life totals",
    ({ many }) => {
      const targetSlot = many('player', 2);
      return targetSlot === null
        ? null
        : [
            { op: 'exchangeChosenLifeTotals', targetSlot },
            { op: 'horrorOfLifeDifference', targetSlot },
          ];
    },
  ],
  [
    "each player shuffles all permanents they own into their library, then reveals that many cards from the top of their library; each player puts all artifact, creature, and land cards revealed this way onto the battlefield, then does the same for enchantment cards, then puts all cards revealed this way that weren't put onto the battlefield on the bottom of their library",
    () => [{ op: 'shuffleAwayThenReveal' }],
  ],
  [
    'starting with you, each player may pay any amount of life; repeat this process until no one pays life; each player (?<makes>creates a 1/1 black rat creature token) for each 1 life they paid this way',
    ({ groups, sentence }) => {
      const made = sentence((groups['makes'] as string).replace('creates', 'create'));
      const [only] = made ?? [];
      return made?.length === 1 && only?.op === 'createToken'
        ? [{ op: 'payLifeForTokens', spec: only.spec }]
        : null;
    },
  ],
  [
    'each player secretly votes for another player, then those votes are revealed; for each vote an opponent received, ~ deals (?<damage>\\d+) damage to that player and each creature that player controls; for each vote you received, draw a card',
    ({ groups }) => [{ op: 'secretVerdict', damage: number(groups['damage']) }],
  ],
  [
    'each player secretly votes for truth or consequences, then those votes are revealed; you draw cards equal to the number of truth votes; then choose an opponent at random; ~ deals (?<damage>\\d+) damage to that player for each consequences vote',
    ({ groups }) => [{ op: 'votesDrawOrDamage', damage: number(groups['damage']) }],
  ],
  [
    'flip a coin; if you win the flip, you gain 1 life and target opponent loses 1 life, and you decide whether to flip again; if you lose the flip, you lose 1 life and that opponent gains 1 life, and that player decides whether to flip again; double the life stakes with each flip',
    ({ alloc }) => [{ op: 'doublingCoinDuel', target: alloc('player', undefined, 'opponent') }],
  ],
  [
    'remove any number of counters from among permanents on the battlefield; you draw cards and lose life equal to the number of counters removed this way',
    () => [
      {
        op: 'removeAnyCountersThen',
        then: [
          { op: 'draw', count: X },
          { op: 'loseLife', amount: X },
        ],
      },
    ],
  ],
  [
    'choose target creature; roll x six-sided dice; for each even result, put two -1/-1 counters on that creature; for each odd result, (?<odd>create a 1/2 blue bird creature token with flying named storm crow)',
    ({ groups, alloc, sentence }) => {
      const target = alloc('creature');
      const odd = sentence(groups['odd'] as string);
      return odd === null
        ? null
        : [
            {
              op: 'rollEvensAndOdds',
              count: X,
              sides: 6,
              even: [{ op: 'putCounters', target, counter: '-1/-1', count: constant(2) }],
              odd,
            },
          ];
    },
  ],
  [
    `roll (?<dice>${N}) six-sided dice; for each different result, (?<makes>create a 1/1 white clown robot artifact creature token)`,
    ({ groups, sentence }) => {
      const then = sentence(groups['makes'] as string);
      return then === null
        ? null
        : [{ op: 'rollDifferentResults', count: number(groups['dice']), sides: 6, then }];
    },
  ],
  [
    '(?<makes>create two 1/1 white clown robot artifact creature tokens), then roll a six-sided die; if the result is equal to or less than the number of robots you control, (?<again>create a 1/1 white clown robot artifact creature token)',
    ({ groups, sentence }) => {
      const then = sentence(groups['again'] as string);
      return then === null
        ? null
        : all(sentence(groups['makes'] as string), [
            {
              op: 'rollAtMost',
              sides: 6,
              rollLimit: {
                kind: 'countPermanents',
                selector: ofSubtype('Robot'),
                scope: 'you',
              },
              then,
            },
          ]);
    },
  ],
  [
    "(?<mill>mill three cards); then starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard that hasn't been chosen; return each card chosen this way to the battlefield under your control",
    ({ groups, sentence }) =>
      all(sentence(groups['mill'] as string), [{ op: 'opponentsPickReturns', filter: CREATURE }]),
  ],
  [
    "target opponent sacrifices a creature of their choice; if they can't, they lose (?<life>\\d+) life and you draw a card; then repeat this process for an enchantment and a planeswalker",
    ({ groups, alloc }) => [
      {
        op: 'sacrificeEachKindOrPay',
        target: alloc('player', undefined, 'opponent'),
        kinds: ['Creature', 'Enchantment', 'Planeswalker'],
        orLoses: number(groups['life']),
      },
    ],
  ],
  [
    'choose a number; flip a coin that many times or until you lose a flip, whichever comes first; if you win all the flips, draw two cards for each flip',
    () => [{ op: 'flipChosenTimes', drawPerFlip: 2 }],
  ],
  [
    'flip a coin until you lose a flip or choose to stop flipping; if you lose a flip, ~ has no effect; if you win one or more flips, (?<one>~ deals 3 damage to target creature); if you win two or more flips, (?<two>~ deals 6 damage to each opponent); if you win three or more flips, (?<three>draw nine cards) and (?<also>untap all lands you control)',
    ({ groups, sentence }) => {
      const one = sentence(groups['one'] as string);
      const two = sentence(groups['two'] as string);
      const three = all(sentence(groups['three'] as string), sentence(groups['also'] as string));
      return one === null || two === null || three === null
        ? null
        : [{ op: 'flipUntilStopped', one, two, three }];
    },
  ],
  [
    'reveal the top five cards of your library; put one of them into your hand; then choose an opponent; they put one on the bottom of your library; then you put one into your hand; then they put one on the bottom of your library; put the other into your hand',
    () => [{ op: 'alternatePicks', count: 5 }],
  ],
  [
    "shuffle your library, then reveal the top card; if it's a nonland card, you may cast it without paying its mana cost; if it's a land card, you may put it onto the battlefield and (?<back>return ~ to its owner's hand)",
    ({ groups, sentence }) => {
      const ifLand = sentence(groups['back'] as string);
      return ifLand === null ? null : [{ op: 'shuffleThenPlayTop', ifLand }];
    },
  ],
  [
    'reveal a card in your hand, then put that card onto the battlefield if it has the same name as a permanent',
    () => [{ op: 'revealNamesakeOntoBattlefield' }],
  ],
  [
    'destroy target artifact, enchantment, or land; if a land was destroyed this way, its controller may search their library for up to two basic land cards, put them onto the battlefield tapped, then shuffle; otherwise, its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle',
    ({ alloc }) => [
      {
        op: 'destroyThenBasics',
        target: alloc('permanent', anyOf(ARTIFACT, ENCHANTMENT, ofType('Land'))),
      },
    ],
  ],
  [
    'choose a creature at random; you gain control of that creature until end of turn; untap it; it gains haste until end of turn; then destroy all other creatures',
    () => [{ op: 'stealRandomDestroyRest' }],
  ],
  [
    "(?<wrath>destroy all creatures), then search target opponent's library for up to three creature cards and put them into their graveyard; then that player shuffles",
    ({ groups, sentence, alloc }) =>
      all(sentence(groups['wrath'] as string), [
        {
          op: 'searchLibraryIntoGraveyard',
          target: alloc('player', undefined, 'opponent'),
          count: 3,
          what: 'creature',
        },
      ]),
  ],
  [
    "search target player's library for up to three cards with flashback and put them into that player's graveyard; then the player shuffles",
    ({ alloc }) => [
      { op: 'searchLibraryIntoGraveyard', target: alloc('player'), count: 3, what: 'flashback' },
    ],
  ],
  [
    'create x (?<crew>2/1 red dwarf berserker creature tokens), where x is the number of vehicles you control plus the number of equipment you control; for each of those tokens, you may attach an equipment you control to it',
    ({ groups, sentence }) => {
      const made = sentence(`create two ${groups['crew'] as string}`);
      const [only] = made ?? [];
      return made?.length === 1 && only?.op === 'createToken'
        ? [
            {
              op: 'createEquippedCrew',
              spec: only.spec,
              count: {
                kind: 'countPermanents',
                selector: ofSubtype('Vehicle'),
                scope: 'you',
              },
              plus: {
                kind: 'countPermanents',
                selector: ofSubtype('Equipment'),
                scope: 'you',
              },
            },
          ]
        : null;
    },
  ],
  [
    'each player shuffles all cards from their hand and all permanents they own into their library, then draws that many cards; each player may put any number of land cards from their hand onto the battlefield',
    () => [{ op: 'shuffleAwayThenDraw' }],
  ],
  [
    'reveal the cards in your library; an opponent chooses from among them a creature card, a land card, and a noncreature, nonland card; you put the chosen cards into your hand; then shuffle',
    () => [
      {
        op: 'opponentPicksFromLibrary',
        kinds: [CREATURE, ofType('Land'), allOf(not(CREATURE), not(ofType('Land')))],
      },
    ],
  ],
  [
    'choose three target creature cards in your graveyard; return two of them at random to the battlefield and put the other on the bottom of your library',
    ({ many }) => {
      const targetSlot = many('cardInGraveyard', 3, CREATURE);
      return targetSlot === null ? null : [{ op: 'returnSomeAtRandom', targetSlot, count: 2 }];
    },
  ],
  [
    'search your library for up to x basic land cards, where x is the number of different powers among creatures you control; put those cards onto the battlefield tapped, then shuffle',
    () => [{ op: 'searchBasicsPerPower' }],
  ],
  [
    "target opponent chooses a number; you may have that player lose that much life; if you don't, that player sacrifices all but that many permanents of their choice",
    ({ alloc }) => [{ op: 'nameLifeOrPermanents', target: alloc('player', undefined, 'opponent') }],
  ],
  [
    'destroy all nonbasic lands; for each land destroyed this way, its controller may search their library for a basic land card and put it onto the battlefield; then each player who searched their library this way shuffles',
    () => [{ op: 'clearThenBasics', how: 'destroy', selector: NONBASIC_LANDS }],
  ],
  [
    'each player sacrifices all artifacts, enchantments, and nonbasic lands they control; for each land sacrificed this way, its controller may search their library for a basic land card and put it onto the battlefield tapped; then each player who searched their library this way shuffles',
    () => [
      {
        op: 'clearThenBasics',
        how: 'sacrifice',
        selector: anyOf(ARTIFACT, ENCHANTMENT, NONBASIC_LANDS),
        tapped: true,
      },
    ],
  ],
  [
    'choose any number of creatures target player controls; choose the same number of creatures another target player controls; those players exchange control of those creatures',
    ({ many }) => {
      const targetSlot = many('player', 2);
      return targetSlot === null ? null : [{ op: 'exchangeChosenCreatures', targetSlot }];
    },
  ],
  [
    "target player reveals a card at random from their hand; ~ deals damage to that player equal to that card's mana value",
    ({ alloc }) => [{ op: 'revealRandomThenDamage', target: alloc('player') }],
  ],
  [
    'each player may bid life; you start the bidding with a bid of any number; in turn order, each player may top the high bid; the bidding ends if the high bid stands; the high bidder loses life equal to the high bid and draws (?<cards>[a-z]+) cards',
    ({ groups, sentence }) => {
      const then = sentence(`draw ${groups['cards'] as string} cards`);
      return then === null ? null : [{ op: 'bidLife', opening: 'any', then }];
    },
  ],
  [
    'each player may bid life for control of target creature; you start the bidding with a bid of 0; in turn order, each player may top the high bid; the bidding ends if the high bid stands; the high bidder loses life equal to the high bid and gains control of the creature',
    ({ alloc }) => [
      {
        op: 'bidLife',
        opening: 'zero',
        then: [{ op: 'gainControlTarget', target: alloc('creature') }],
      },
    ],
  ],
  [
    "choose target creature; exile the top card of your library; you may have ~ deal damage to that creature equal to the exiled card's mana value; if you don't, you may play that card until end of turn",
    ({ alloc }) => [{ op: 'burnOrPlayTop', target: alloc('creature') }],
  ],
  [
    'exile all nontoken permanents; starting with you, each player chooses one of the exiled cards and puts it onto the battlefield tapped under their control; repeat this process until all cards exiled this way have been chosen',
    () => [{ op: 'draftThePermanents' }],
  ],
  [
    'for each nonland permanent, choose a player at random; then each player gains control of each permanent for which they were chosen; untap those permanents',
    () => [{ op: 'scramblePermanents' }],
  ],
  [
    'target opponent chooses x cards from their hand; look at those cards; you may cast a spell from among them without paying its mana cost',
    ({ alloc }) => [
      { op: 'castOneTheyOffer', target: alloc('player', undefined, 'opponent'), count: X },
    ],
  ],
  [
    'reveal the top x plus one cards of your library; choose a creature card and/or a land card from among them; put those cards into your hand and the rest on the bottom of your library in a random order; if x is (?<least>\\d+) or more, (?:instead )?put the chosen cards onto the battlefield or into your hand and the rest on the bottom of your library in a random order',
    ({ groups }) => [{ op: 'revealForCreatureAndLand', x: X, fieldFrom: number(groups['least']) }],
  ],
  [
    'sacrifice x zombies, then reveal cards from the top of your library until you reveal a number of zombie creature cards equal to the number of zombies sacrificed this way; put those cards onto the battlefield and the rest on the bottom of your library in a random order',
    () => [{ op: 'tradeForRevealed', selector: ofSubtype('Zombie'), count: X }],
  ],
  [
    'search your library for up to three monocolored cards with different names and exile them; an opponent chooses one of those cards; shuffle that card into your library; you may cast the other cards without paying their mana costs',
    () => [{ op: 'ultimatumSearch' }],
  ],
  [
    'search your library and graveyard for up to four creature cards with different names that each have mana value x or less and reveal them; an opponent chooses two of those cards; shuffle the chosen cards into your library and put the rest onto the battlefield',
    () => [{ op: 'searchBothOpponentSplits', maxManaValue: X }],
  ],
  [
    'reveal the top x cards of your library; for each card type, you may exile a card of that type from among them; put the rest into your graveyard; you may cast a spell from among the exiled cards without paying its mana cost if you exiled four or more cards this way; then put the rest of the exiled cards into your hand',
    () => [{ op: 'exileOneOfEachType', count: X }],
  ],
];

const READERS = [...ACTS, ...SORCERY_DEEDS].map(([text, read]) => ({
  whole: new RegExp(`^${text}$`),
  // The same sentences as printed, each its own; their groups only matter once read.
  printed: new RegExp(
    `(?<=^(?:[A-Z][a-z' ]+ — )?)(${text
      .replace(/\(\?<\w+>/g, '(?:')
      .split('; ')
      .join(')\\. (')})(?=\\.|$)`,
    'i',
  ),
  read,
}));

export const SORCERY_FORMS: readonly RegExp[] = READERS.map(({ printed }) => printed);

export function parseSorceryAct(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  if (!card.types.includes('Instant') && !card.types.includes('Sorcery')) return null;
  for (const { whole, read } of READERS) {
    const m = s.match(whole);
    if (m === null) continue;
    return read({
      groups: m.groups ?? {},
      alloc,
      sentence,
      slot: (...spec) => {
        const slot = opts.allocCount?.(...spec) ?? -1;
        return slot < 0 ? null : slot;
      },
      many: (kind, count, filter) => {
        const slot = opts.allocCount?.(kind, { min: count, max: count }, undefined, filter) ?? -1;
        return slot < 0 ? null : slot;
      },
      onePerOpponent: (kind) => {
        const slot =
          opts.allocCount?.(kind, { min: 0, max: EVERY_OPPONENT }, 'opponent', undefined, {
            differentControllers: true,
          }) ?? -1;
        return slot < 0 ? null : slot;
      },
    });
  }
  return null;
}
