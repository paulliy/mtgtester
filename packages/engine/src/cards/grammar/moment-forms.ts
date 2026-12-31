/**
 * Instructions about one moment of a turn: damage prevention over an area (Moonmist, Loyal
 * Unicorn), spells cast for free as something resolves (Buster Sword, Geode Golem), groups of
 * targets with a limit on the whole group (Reunion of the House, V.A.T.S.), and pairs of
 * instructions about the same creatures (Motivated Pony, Fangs of Kalonia).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, TargetSpec } from '../ability';
import {
  allOf,
  anyOf,
  IS_TOKEN,
  not,
  ofColor,
  ofSubtype,
  ofType,
  YOURS,
  type Selector,
} from '../selector';
import { CLUE } from '../tokens';
import { constant, type Value } from '../value';

import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseSearchFilter, parseSpellFilter, parseSubject, type SlotAllocator } from './subject';
import { COLOR_WORDS, parseAmount } from './words';

const ATTACKING: Selector = { kind: 'combatRole', role: 'attacking' };
const ANY_NUMBER = Number.POSITIVE_INFINITY;

const FORMS: readonly RegExp[] = [
  /\b(put two \+1\/\+1 counters on up to one target creature or Vehicle)\. (It gains trample and indestructible until end of turn)(?=\.|$)/i,
  /\b(choose land or nonland)\. (Reveal cards from the top of your library until you reveal a card of the chosen kind; [^."\n]+)(?=\.|$)/i,
  /\b(choose artifact, creature, or land)\. (Tap all untapped permanents of the chosen type target player controls, or untap all tapped permanents of that type that player controls)(?=\.|$)/i,
  /\b(attacking creatures get [^."\n]+ until end of turn)\. (If a [a-z]+ entered the battlefield under your control this turn, untap those creatures and they get an additional [^."\n]+ until end of turn)(?=\.|$)/i,
  /\b(you may cast a permanent spell with equal or lesser mana value from your hand without paying its mana cost)\. (If you don't, you may put a land card from your hand onto the battlefield)(?=\.|$)/i,
  /\b(each opponent exiles cards from the top of their library until they exile a nonland card)\. (You may cast any number of spells from among those nonland cards without paying their mana costs)(?=\.|$)/i,
  /\b(that player exiles cards from the top of their library until they exile an instant or sorcery card)\. (You may cast that card without paying its mana cost)\. (Then that player puts the exiled cards that weren't cast this way on the bottom of their library in a random order)(?=\.|$)/i,
  /\b(choose any number of target creatures with equal toughness)\. (Destroy the chosen creatures)(?=\.|$)/i,
  /\b(exile X target creatures, then investigate X times)\. (Return the exiled cards to the battlefield tapped under their owners' control at the beginning of the next end step)(?=\.|$)/i,
];

export function mergeMomentForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseMomentSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parsePrevention(s, card) ??
    parseFreeCasts(s, card, opts) ??
    parsePairs(s, alloc, card, opts, sentence) ??
    parsePlayers(s, card, opts, sentence)
  );
}

/** Shields over an area for the turn (CR 615.1), and what else those cards say. */
function parsePrevention(s: string, card: OracleCard): Effect[] | null {
  if (s === 'transform all humans') return [{ op: 'transformEach', selector: ofSubtype('Human') }];
  const by = s.match(
    /^prevent all combat damage that would be dealt this turn by (?:non-([a-z]+) creatures|creatures other than ([a-z]+) and ([a-z]+))$/,
  );
  if (by !== null) {
    const spared = (by[1] === undefined ? [by[2], by[3]] : [`${by[1]}s`]).map((noun) =>
      parseSubject(noun as string, card),
    );
    if (spared.some((one) => one === null)) return null;
    return [
      {
        op: 'createDamageShield',
        anyRecipient: true,
        combatOnly: true,
        sourceFilter: allOf(ofType('Creature'), not(anyOf(...(spared as Selector[])))),
      },
    ];
  }
  const to = s.match(
    /^prevent all combat damage that would be dealt (?:to (.+ you control) this turn|this turn to (.+ you control))$/,
  );
  if (to !== null) {
    const recipients = parseSubject((to[1] ?? to[2]) as string, card);
    return recipients === null
      ? null
      : [{ op: 'createDamageShield', recipients, combatOnly: true }];
  }
  const colors = s.match(
    /^prevent all damage that ([a-z]+) and\/or ([a-z]+) sources would deal to (.+ you control) this turn$/,
  );
  if (colors === null) return null;
  const named = [colors[1], colors[2]].map((word) => COLOR_WORDS[word as string]);
  const recipients = parseSubject(colors[3] as string, card);
  if (recipients === null || named.some((color) => color === undefined)) return null;
  return [
    {
      op: 'createDamageShield',
      recipients,
      sourceFilter: anyOf(...named.map((color) => ofColor(color as NonNullable<typeof color>))),
    },
  ];
}

function parseFreeCasts(s: string, card: OracleCard, opts: EventFormOptions): Effect[] | null {
  // Buster Sword, Electrodominance: the bound is fixed as the spell is chosen (CR 608.2h).
  const bounded = s.match(
    /^(?:then )?you may cast a spell (?:from your hand with mana value (less than or equal to that damage)|with mana value (x) or less from your hand) without paying its mana cost$/,
  );
  if (bounded !== null) {
    if (bounded[1] !== undefined && opts.thatMany === undefined) return null;
    return [
      {
        op: 'castOneFromHandFreeUpTo',
        maxManaValue: bounded[1] === undefined ? { kind: 'xValue' } : (opts.thatMany as Value),
      },
    ];
  }
  // Kellan, the Kid: the spell that was cast sets the bound.
  if (
    s ===
    "you may cast a permanent spell with equal or lesser mana value from your hand without paying its mana cost; if you don't, you may put a land card from your hand onto the battlefield"
  ) {
    const filter = parseSpellFilter('a permanent spell', card);
    if (opts.castSpellTrigger !== true || filter === null) return null;
    return [
      {
        op: 'castOneFromHandFreeUpTo',
        maxManaValue: { kind: 'spellManaValue' },
        filter,
        otherwise: [{ op: 'handToBattlefield', filter: ofType('Land'), count: 'one' }],
      },
    ];
  }
  if (
    /^(?:you may )?cast your commander from the command zone without paying its mana cost$/.test(s)
  )
    return [{ op: 'castCommanderFree' }];
  if (
    s ===
    'each opponent exiles cards from the top of their library until they exile a nonland card; you may cast any number of spells from among those nonland cards without paying their mana costs'
  )
    return [{ op: 'exileEachUntilNonlandCast', opponentsOnly: true }];
  if (
    s ===
    "that player exiles cards from the top of their library until they exile an instant or sorcery card; you may cast that card without paying its mana cost; then that player puts the exiled cards that weren't cast this way on the bottom of their library in a random order"
  )
    return opts.eventPlayer === true
      ? [
          {
            op: 'exileUntilThenCastFree',
            target: 'eventPlayer',
            until: anyOf(ofType('Instant'), ofType('Sorcery')),
            restToBottom: true,
          },
        ]
      : null;
  return null;
}

/** Any number of targets under one limit shared by the whole group, and X targets with more to do. */
export function parseGroupTargets(s: string, opts: EventFormOptions): Effect[] | null {
  const { allocCount } = opts;
  if (allocCount === undefined) return null;
  const graveyard = (extra: Partial<TargetSpec>, max = ANY_NUMBER): Effect[] => {
    const targetSlot = allocCount(
      'cardInGraveyard',
      { min: 0, max },
      undefined,
      ofType('Creature'),
      extra,
    );
    return [{ op: 'reanimateEachChosen', targetSlot }];
  };
  const power = s.match(
    /^return any number of target creature cards with total power (\d+) or less from your graveyard to the battlefield$/,
  );
  if (power !== null) return graveyard({ totalPowerAtMost: Number(power[1]) });
  const names = s.match(
    /^return up to ([a-z]+) target creature cards with different names from your graveyard to the battlefield$/,
  );
  if (names !== null) {
    const max = parseAmount(names[1] as string);
    return max === null ? null : graveyard({ differentNames: true }, max);
  }
  if (
    s === 'choose any number of target creatures with equal toughness; destroy the chosen creatures'
  )
    return [
      {
        op: 'destroyEachChosen',
        targetSlot: allocCount('creature', { min: 0, max: ANY_NUMBER }, undefined, undefined, {
          equalToughness: true,
        }),
      },
    ];
  if (
    s ===
    "exile x target creatures, then investigate x times; return the exiled cards to the battlefield tapped under their owners' control at the beginning of the next end step"
  )
    return [
      {
        op: 'exileEachChosen',
        targetSlot: allocCount('creature', { min: 0, max: ANY_NUMBER }, undefined, undefined, {
          xTargets: 'exactly',
        }),
      },
      { op: 'returnExiledThisWayAtNextEndStep', tapped: true },
      { op: 'createToken', spec: CLUE, count: { kind: 'xValue' }, investigates: true },
    ];
  return null;
}

function parsePairs(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const both = (first: string, second: string): Effect[] | null => {
    const one = sentence(first);
    const two = one === null ? null : sentence(second);
    return one === null || two === null ? null : [...one, ...two];
  };
  // "It and Zombies you control gain deathtouch until end of turn" (Wand of Orcus).
  const itAnd = s.match(/^it and (.+ you control) gain ([a-z ]+) until end of turn$/);
  if (itAnd !== null)
    return both(
      `it gains ${itAnd[2] as string} until end of turn`,
      `${itAnd[1] as string} gain ${itAnd[2] as string} until end of turn`,
    );
  // Agonasaur Rex.
  if (
    s ===
    'put two +1/+1 counters on up to one target creature or vehicle; it gains trample and indestructible until end of turn'
  ) {
    const targetSlot = opts.allocCount?.(
      'permanent',
      { min: 0, max: 1 },
      undefined,
      anyOf(ofType('Creature'), ofSubtype('Vehicle')),
    );
    return targetSlot === undefined
      ? null
      : [
          { op: 'putCountersEachChosen', targetSlot, counter: '+1/+1', count: 2 },
          { op: 'grantKeywordEachChosenUntilEot', targetSlot, keyword: 'trample' },
          { op: 'grantKeywordEachChosenUntilEot', targetSlot, keyword: 'indestructible' },
        ];
  }
  // Legion Loyalist: the creatures are fixed as this resolves (CR 611.2c).
  const evasive = s.match(
    /^(creatures you control gain .+ until end of turn) and can't be blocked by creature tokens this turn$/,
  );
  if (evasive !== null) {
    const gains = sentence(evasive[1] as string);
    return gains === null
      ? null
      : [
          ...gains,
          {
            op: 'cantBeBlockedExceptByThisTurn',
            selector: allOf(ofType('Creature'), YOURS),
            onlyBy: not(IS_TOKEN),
          },
        ];
  }
  // Motivated Pony: "those creatures" are the ones attacking.
  const again = s.match(
    /^attacking creatures get (\+\d+\/\+\d+) until end of turn; if a ([a-z]+) entered the battlefield under your control this turn, untap those creatures and they get an additional (\+\d+\/\+\d+) until end of turn$/,
  );
  if (again !== null) {
    const first = sentence(`attacking creatures get ${again[1] as string} until end of turn`);
    const second = sentence(`attacking creatures get ${again[3] as string} until end of turn`);
    const entered = parseSearchFilter(`${again[2] as string} card`, card);
    if (first === null || second === null || entered === null) return null;
    return [
      ...first,
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'turnHistoryCount',
          event: 'entered',
          selector: entered,
          cmp: '>=',
          n: 1,
        },
        then: [{ op: 'untapEach', selector: allOf(ofType('Creature'), ATTACKING) }, ...second],
        else: [],
      },
    ];
  }
  // "…, then double the number of +1/+1 counters on each creature that had a +1/+1 counter put on
  // it this way" (Fangs of Kalonia), "…, then goad each creature that had …" (Spectacular
  // Showdown); overloaded, on each creature.
  const marked = s.match(
    /^put an? ([a-z+/0-9 ]+) counter on (target|each) (creature(?: you control)?), then (double the number of \+1\/\+1 counters on|goad) each creature that had an? ([a-z+/0-9 ]+) counter put on it this way$/,
  );
  if (marked !== null) {
    const counter = marked[1] as string;
    const doubles = marked[4] !== 'goad';
    if (counter !== marked[5] || (doubles && counter !== '+1/+1')) return null;
    const yours = marked[3] === 'creature you control';
    if (marked[2] === 'target') {
      const target = alloc('creature', undefined, yours ? 'you' : undefined);
      return [
        { op: 'putCounters', target, counter, count: 1 },
        doubles ? { op: 'doubleCountersTarget', target, counter } : { op: 'goad', target },
      ];
    }
    const selector = yours ? allOf(ofType('Creature'), YOURS) : ofType('Creature');
    return [
      { op: 'putCountersEach', selector, counter, count: constant(1) },
      doubles ? { op: 'doubleCountersEach', selector, counter } : { op: 'goadEach', selector },
    ];
  }
  // "Non-Angel creatures you control gain indestructible until your next turn" (Emeria's Call).
  const lasting = s.match(
    /^(?:then )?(.+ you control) gain (indestructible|hexproof|vigilance) until your next turn$/,
  );
  if (lasting !== null) {
    const other = (lasting[1] as string).match(/^non-([a-z]+) (creatures you control)$/);
    const base = parseSubject((other === null ? lasting[1] : other[2]) as string, card);
    const spared = other === null ? null : parseSubject(`${other[1] as string}s`, card);
    if (base === null || (other !== null && spared === null)) return null;
    return [
      {
        op: 'changeCharacteristics',
        selector: spared === null ? base : allOf(base, not(spared)),
        changes: [{ op: { layer: 6, addKeyword: lasting[2] as 'indestructible' } }],
        duration: 'untilYourNextTurn',
      },
    ];
  }
  return null;
}

function parsePlayers(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  if (s === 'each opponent loses life equal to the number of creatures attacking them')
    return [
      {
        op: 'eachOpponentLosesLife',
        amount: {
          kind: 'countPermanents',
          selector: { kind: 'attackingEventPlayer' },
          scope: 'all',
        },
        perOpponent: true,
      },
    ];
  // Smuggler's Share.
  const shares = s.match(
    /^draw a card for each opponent who drew (\w+) or more cards this turn, then create a treasure token for each opponent who had (\w+) or more lands enter the battlefield under their control this turn$/,
  );
  if (shares !== null) {
    const [drew, lands] = [shares[1], shares[2]].map((word) => parseAmount(word as string));
    const treasures = sentence('create a treasure token');
    if (drew == null || lands == null || treasures?.length !== 1) return null;
    const made = treasures[0] as Effect;
    if (made.op !== 'createToken') return null;
    return [
      { op: 'draw', count: { kind: 'opponentsThisTurn', event: 'cardsDrawn', atLeast: drew } },
      { ...made, count: { kind: 'opponentsThisTurn', event: 'landsEntered', atLeast: lands } },
    ];
  }
  // Fevered Visions: in the player's own end step, so an opponent's is any but yours.
  const crowded = s.match(
    /^if the player is your opponent and has (\w+) or more cards in hand, (.+ to that player)$/,
  );
  if (crowded !== null) {
    const n = parseAmount(crowded[1] as string);
    const then = sentence((crowded[2] as string).replace(/^this enchantment /, '~ '));
    if (
      n === null ||
      then === null ||
      opts.eventPlayer !== true ||
      !/^At the beginning of each player's end step, /m.test(card.oracleText)
    )
      return null;
    return [
      {
        op: 'conditionalEffect',
        condition: {
          kind: 'allOf',
          of: [{ kind: 'notYourTurn' }, { kind: 'eventPlayerHandSize', cmp: '>=', n }],
        },
        then,
        else: [],
      },
    ];
  }
  // Abundant Harvest: the choice is made as the spell resolves.
  const kinds = s.match(/^choose land or nonland; (.+)$/);
  if (kinds !== null) {
    const [land, ...rest] =
      sentence((kinds[1] as string).replace('a card of the chosen kind', 'a land card')) ?? [];
    if (land?.op !== 'revealUntil' || rest.length > 0) return null;
    return [
      {
        op: 'chooseOne',
        options: [
          { description: 'Land', effects: [{ ...land, filter: ofType('Land') }] },
          { description: 'Nonland', effects: [{ ...land, filter: not(ofType('Land')) }] },
        ],
      },
    ];
  }
  return null;
}

/** Turnabout: one target player, a type, then tap or untap (all chosen on resolution). */
export function parseTurnabout(s: string, alloc: SlotAllocator): Effect[] | null {
  if (
    s !==
    'choose artifact, creature, or land; tap all untapped permanents of the chosen type target player controls, or untap all tapped permanents of that type that player controls'
  )
    return null;
  const controlledBy = alloc('player');
  return [
    {
      op: 'chooseOne',
      options: (['Artifact', 'Creature', 'Land'] as const).flatMap((type) => [
        {
          description: `Tap all untapped ${`${type.toLowerCase()}s`} that player controls`,
          effects: [{ op: 'tapEach' as const, selector: ofType(type), controlledBy }],
        },
        {
          description: `Untap all tapped ${`${type.toLowerCase()}s`} that player controls`,
          effects: [{ op: 'untapEach' as const, selector: ofType(type), controlledBy }],
        },
      ]),
    },
  ];
}
