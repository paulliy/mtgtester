/**
 * Instructions built around a choice someone makes as they are followed: tempting offers ("Each
 * opponent may …. For each opponent who does, …"), penalties a player can buy off ("each opponent
 * loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a
 * card"), and "each player chooses …" sweepers. Also the group and amount wordings those spells
 * share. Multi-sentence forms arrive joined by `mergeLinkedSentences`.
 */

import type { OracleCard } from '@mtg/shared';
import type { AvoidWay, Effect, EffectRef } from '../ability';
import type { Condition } from '../condition';
import { allOf, CHOSEN_SUBTYPE, NONLAND, ofType, type Selector } from '../selector';
import type { Value } from '../value';

import {
  appendSentenceEffects,
  parseEffectSentence,
  parseLookAtTopBlock,
  splitSentences,
} from './effect';
import { knowsX, type PlayerVerbOptions } from './player-verb';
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

type Sentence = (text: string) => Effect[] | null;

export interface ChoiceOptions extends PlayerVerbOptions {
  allocCount?: CountSlotAllocator;
}

const X: Value = { kind: 'xValue' };

export function parseChoiceSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: ChoiceOptions,
  sentence: Sentence,
  condition: (clause: string) => Condition | null,
): Effect[] | null {
  return (
    parseUnless(s, alloc, card, sentence) ??
    parseAnyPlayerTakesDamage(s, sentence) ??
    parseEachPlayerKeeps(s, card) ??
    parseSacrificedThisWay(s, sentence) ??
    parseChosenType(s, alloc, card, sentence) ??
    parseBorrowGroup(s, card) ??
    parsePutThereThisTurn(s, alloc, card, opts) ??
    parseDestroy(s, card, opts) ??
    parseTargetFollowUp(s, opts) ??
    parseOwnCards(s, card, opts) ??
    parseCopyTwice(s, alloc) ??
    parseCounterOntoBattlefield(s, alloc) ??
    parseRevealedCard(s, sentence) ??
    parseCurse(s, card, opts) ??
    parseCounterGroup(s, card) ??
    parseTokenList(s, sentence) ??
    parseTrailingIf(s, sentence, condition)
  );
}

/** Ops whose `count` may be multiplied by how many accepted the offer. */
const MULTIPLIED: ReadonlySet<Effect['op']> = new Set(['draw', 'createToken']);

export function parseTemptingOffer(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^(?:then )?each opponent may (.+); for each opponent who does, (.+)$/);
  if (m === null) return null;
  const description = m[1] as string;
  const offer = sentence(description);
  const reward = sentence((m[2] as string).replace(/\byou (draw|create)\b/g, '$1'));
  if (offer === null || reward === null) return null;
  // The offer is followed with another player as "you", so only what any player can do alone.
  if (![...offer, ...reward].every((effect) => MULTIPLIED.has(effect.op))) return null;
  // Everyone's offered tokens are created at once, which takes plain ones only.
  if (
    offer.some(
      (effect) =>
        effect.op === 'createToken' &&
        (effect.tapped === true ||
          effect.powerOverride !== undefined ||
          effect.toughnessOverride !== undefined ||
          effect.together !== undefined),
    )
  )
    return null;
  return [
    {
      op: 'opponentsMay',
      offer,
      description: description.charAt(0).toUpperCase() + description.slice(1),
      reward,
    },
  ];
}

/** "Sacrifices a creature of their choice", "discard a card", "pays 3 life". */
function parseWay(text: string, card: OracleCard): AvoidWay | null {
  if (/^discards? a card$/.test(text)) return { how: 'discard' };
  const life = text.match(/^pays? (\d+) life$/);
  if (life !== null) return { how: 'payLife', amount: Number(life[1]) };
  const m = text.match(/^sacrifices? an? ([a-z ]+?) of their choice$/);
  if (m === null) return null;
  const filter = m[1] === 'nonland permanent' ? NONLAND : parseMassSubject(m[1] as string, card);
  return filter === null ? null : { how: 'sacrifice', filter };
}

function parseUnless(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const ways = (text: string): AvoidWay[] | null => {
    const read = text.split(' or ').map((way) => parseWay(way, card));
    return read.some((way) => way === null) ? null : (read as AvoidWay[]);
  };
  const loses = s.match(
    /^(each opponent|target opponent|target player) loses (\d+) life unless (?:that player|they) (.+)$/,
  );
  if (loses !== null) {
    const out = ways(loses[3] as string);
    // One way out alone has readers of its own.
    if (out === null || out.length < 2) return null;
    const target =
      loses[1] === 'each opponent'
        ? undefined
        : alloc('player', undefined, loses[1] === 'target opponent' ? 'opponent' : undefined);
    return [
      {
        op: 'playersMayAvoid',
        ...(target === undefined ? {} : { target }),
        ways: out,
        loses: { kind: 'const', n: Number(loses[2]) },
      },
    ];
  }
  const instead = s.match(/^(draw (?:a card|\w+ cards)) unless target opponent (.+)$/);
  if (instead === null) return null;
  const out = ways(instead[2] as string);
  const otherwise = sentence(instead[1] as string);
  if (out === null || otherwise === null) return null;
  return [
    { op: 'playersMayAvoid', target: alloc('player', undefined, 'opponent'), ways: out, otherwise },
  ];
}

function parseAnyPlayerTakesDamage(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^any player may have ~ deal (\d+) damage to them; if no one does, (.+)$/);
  const otherwise = m === null ? null : sentence(m[2] as string);
  return m === null || otherwise === null
    ? null
    : [{ op: 'anyPlayerMayTakeDamage', amount: Number(m[1]), otherwise }];
}

function parseEachPlayerKeeps(s: string, card: OracleCard): Effect[] | null {
  const power = s.match(
    /^each player chooses any number of creatures they control with total power (\d+) or less, then sacrifices all other creatures they control$/,
  );
  if (power !== null) return [{ op: 'keepTotalPowerSacrificeRest', max: Number(power[1]) }];
  const bounce = s.match(
    /^each player chooses an? (.+?) they control; return all (.+?)s not chosen this way to their owners' hands$/,
  );
  if (bounce === null || bounce[1] !== bounce[2]) return null;
  const selector =
    bounce[1] === 'nonland permanent' ? NONLAND : parseMassSubject(`each ${bounce[1]}`, card);
  return selector === null
    ? null
    : [{ op: 'destroyAllButChosen', selector, chooser: 'eachPlayer', how: 'returnToHand' }];
}

function parseSacrificedThisWay(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(
    /^(each (?:other player|opponent) sacrifices .+ of their choice); you (create) an? (.+?) token for each creature sacrificed this way$/,
  );
  if (m === null) return null;
  const [first, ...more] = sentence(m[1] as string) ?? [];
  const tokens = sentence(`create a ${m[3] as string} token`);
  const [token] = tokens ?? [];
  if (first?.op !== 'sacrificeOneEachOpponent' || more.length > 0) return null;
  if (tokens?.length !== 1 || token?.op !== 'createToken') return null;
  return [{ ...first, thenX: [{ ...token, count: X }] }];
}

const OF_CHOSEN = / of the chosen type$/;

function parseChosenType(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  if (!s.includes('of the chosen type')) return null;
  const back = s.match(
    /^(?:return|(each player) returns) all (.+?) cards of the chosen type from (your|their) graveyard to the battlefield$/,
  );
  if (back !== null) {
    const filter = parseSearchFilter(`a ${back[2] as string} card of the chosen type`, card);
    const each = back[1] !== undefined;
    if (filter === null || each !== (back[3] === 'their')) return null;
    return [
      {
        op: 'graveyardToBattlefieldEach',
        filter,
        ...(each ? { scope: 'all' as const, under: 'owner' as const } : {}),
      },
    ];
  }
  // Pact of the Serpent: X is worked out before the cards are drawn (CR 608.2h).
  const pact = s.match(
    /^target player draws x cards and loses x life, where x is the number of (.+) they control of the chosen type$/,
  );
  if (pact !== null) {
    const kind = parseSubject(pact[1] as string, card);
    if (kind === null) return null;
    const target = alloc('player');
    return [
      {
        op: 'lockXThen',
        x: {
          kind: 'countPermanentsControlledByTarget',
          target,
          selector: allOf(kind, CHOSEN_SUBTYPE),
        },
        then: [
          { op: 'drawTarget', target, count: X },
          { op: 'loseLifeTarget', target, amount: X },
        ],
      },
    ];
  }
  const taken = s.match(/^you (gain control of all .+ of the chosen type)$/);
  return taken === null || !OF_CHOSEN.test(s) ? null : sentence(taken[1] as string);
}

/** Cards "that were put there from the battlefield this turn", chosen and then returned. */
function parsePutThereThisTurn(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: ChoiceOptions,
): Effect[] | null {
  const many = s.match(
    /^choose up to (\w+) target (.+?) cards (in your graveyard that were put there from the battlefield this turn); return them to the battlefield( tapped)?$/,
  );
  const one = s.match(
    /^choose target (.+?) card (in a graveyard that was put there from the battlefield this turn); put that card onto the battlefield under your control$/,
  );
  const noun = many?.[2] ?? one?.[1];
  if (noun === undefined) return null;
  const kind = parseCardFilterPhrase(`${noun} card`, card);
  const { arrival } = splitPutThereThisTurn(
    `${noun} card ${((many?.[3] ?? one?.[2]) as string).replace(' were ', ' was ')}`,
  );
  if (kind === null || arrival === undefined) return null;
  const filter = allOf(kind, arrival);
  if (many === null)
    return [
      { op: 'graveyardToBattlefield', target: alloc('cardInGraveyard', filter, undefined, 'any') },
    ];
  const max = parseAmount(many[1] as string);
  if (max === null || opts.allocCount === undefined) return null;
  return [
    {
      op: 'reanimateEachChosen',
      targetSlot: opts.allocCount('cardInGraveyard', { min: 0, max }, undefined, filter),
      ...(many[4] === undefined ? {} : { tapped: true as const }),
    },
  ];
}

function parseDestroy(s: string, card: OracleCard, opts: ChoiceOptions): Effect[] | null {
  // Finale of Eternity: X is the one announced with the spell.
  const small = s.match(/^destroy up to (\w+) target ([a-z]+?)s with toughness x or less$/);
  if (small !== null) {
    const max = parseAmount(small[1] as string);
    const clause = parseTargetClause(small[2] as string);
    if (max === null || clause?.kind !== 'creature' || !knowsX(card, opts)) return null;
    if (opts.allocCount === undefined) return null;
    const bound: Selector = { kind: 'toughnessAtMostX' };
    const filter = clause.filter === undefined ? bound : allOf(clause.filter, bound);
    return [
      {
        op: 'destroyEachChosen',
        targetSlot: opts.allocCount('creature', { min: 0, max }, undefined, filter),
      },
    ];
  }
  if (s === "destroy all lands or all creatures; creatures destroyed this way can't be regenerated")
    return [
      {
        op: 'chooseOne',
        options: [
          {
            description: 'Destroy all lands',
            effects: [{ op: 'destroyEach', selector: ofType('Land'), cantRegenerate: 'creatures' }],
          },
          {
            description: 'Destroy all creatures',
            effects: [{ op: 'destroyEach', selector: ofType('Creature'), cantRegenerate: true }],
          },
        ],
      },
    ];
  if (
    s ===
    'each player loses life equal to the number of creatures they controlled that were destroyed this way'
  )
    return [
      {
        op: 'eachPlayerLosesLife',
        perPlayer: true,
        amount: { kind: 'destroyedThisWay', creature: true, controlledByYou: true },
      },
    ];
  return null;
}

/** What follows an instruction that chose one target, about that target. */
function parseTargetFollowUp(s: string, opts: ChoiceOptions): Effect[] | null {
  const target: EffectRef | undefined = opts.lastTarget;
  if (target === undefined) return null;
  if (s === 'you gain 1 life for each of its colors')
    return [{ op: 'gainLife', amount: { kind: 'colorsOfTarget', target } }];
  if (/^it deals damage equal to its power to each other creature$/.test(s))
    return [
      {
        op: 'damageEach',
        selector: ofType('Creature'),
        amount: { kind: 'powerOfTarget', target },
        source: target,
        exceptSource: true,
      },
    ];
  return null;
}

/** Cards in your hand, and how many you may hold. */
function parseOwnCards(s: string, card: OracleCard, opts: ChoiceOptions): Effect[] | null {
  if (s === 'you have no maximum hand size until your next turn')
    return [{ op: 'noMaximumHandSizeUntilYourNextTurn' }];
  if (s === 'choose x cards in your hand and discard the rest')
    return knowsX(card, opts) ? [{ op: 'discardDownTo', keep: X }] : null;
  const put = s.match(
    /^(?:then )?you may put an? (.+?) card with mana value x or less from your hand onto the battlefield( tapped)?$/,
  );
  if (put === null || !knowsX(card, opts)) return null;
  const filter = parseCardFilterPhrase(`${put[1] as string} card`, card);
  return filter === null
    ? null
    : [
        {
          op: 'handToBattlefield',
          filter,
          maxManaValue: X,
          count: 'one',
          ...(put[2] === undefined ? {} : { tapped: true as const }),
        },
      ];
}

/** Increasing Vengeance, as `mergeLinkedSentences` joins its three sentences. */
function parseCopyTwice(s: string, alloc: SlotAllocator): Effect[] | null {
  if (
    s !==
    'copy target instant or sorcery spell you control, twice if cast from a graveyard, choosing new targets for the copies'
  )
    return null;
  const target = alloc(
    'spell',
    { kind: 'anyOf', of: [ofType('Instant'), ofType('Sorcery')] },
    'you',
  );
  const copy: Effect = { op: 'copyTargetSpell', target, newTargets: true };
  return [
    copy,
    { op: 'conditionalEffect', condition: { kind: 'castFromGraveyard' }, then: [copy], else: [] },
  ];
}

function parseCounterOntoBattlefield(s: string, alloc: SlotAllocator): Effect[] | null {
  return s ===
    "counter target spell; if an artifact or creature spell is countered this way, put that card onto the battlefield under your control instead of into its owner's graveyard"
    ? [
        {
          op: 'counter',
          target: alloc('spell'),
          ontoBattlefieldIf: { kind: 'anyOf', of: [ofType('Artifact'), ofType('Creature')] },
        },
      ]
    : null;
}

/** "You may reveal the top card of your library. If you do, … that card's mana value." */
function parseRevealedCard(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(
    /^(you may )?reveal the top card of your library; if you do, (each opponent loses|you gain|you lose) life equal to that card's mana value$/,
  );
  if (m === null) return null;
  const amount: Value = { kind: 'revealedManaValue' };
  const [effect] = sentence(`${m[2] as string} 1 life`) ?? [];
  if (effect === undefined || !('amount' in effect)) return null;
  return [
    {
      op: 'revealTopThen',
      // An optional trigger has already asked (Baneful Omen).
      ...(m[1] === undefined ? {} : { optional: true as const }),
      who: 'you',
      branches: [],
      elseBranch: { effects: [{ ...effect, amount } as Effect] },
    },
  ];
}

function parseCurse(s: string, card: OracleCard, opts: ChoiceOptions): Effect[] | null {
  if (opts.eventPlayer !== true || opts.lastPlayerTarget !== undefined) return null;
  if (
    /^(?:~|this aura) deals damage to that player equal to the number of curses attached to them$/.test(
      s,
    )
  )
    return [{ op: 'dealDamage', target: 'eventPlayer', amount: { kind: 'cursesOnEventPlayer' } }];
  const m = s.match(
    /^that player sacrifices an? (.+?) of their choice; if the player can't, they lose (\d+) life$/,
  );
  const filter = m === null ? null : parseMassSubject(m[1] as string, card);
  return m === null || filter === null
    ? null
    : [
        {
          op: 'sacrificeTargetPlayerCreature',
          target: 'eventPlayer',
          filter,
          unableLosesLife: Number(m[2]),
        },
      ];
}

/** "… on each other creature you control equal to that creature's toughness" (Canopy Gargantuan). */
function parseCounterGroup(s: string, card: OracleCard): Effect[] | null {
  const m = s.match(
    /^put a number of (\S+) counters on (each .+?) equal to that creature's (power|toughness)$/,
  );
  const selector = m === null ? null : parseMassSubject(m[2] as string, card);
  return m === null || selector === null
    ? null
    : [
        {
          op: 'putCountersEach',
          selector,
          counter: m[1] as string,
          count: 1,
          timesOwn: m[3] as 'power' | 'toughness',
        },
      ];
}

/**
 * "Create a Clue token, a Food token, and a Treasure token" (Fae Offering), "create a 3/3 colorless
 * Phyrexian Wurm artifact creature token with deathtouch and a … token with lifelink" (Wurmcoil
 * Engine): different tokens in one creation event.
 */
function parseTokenList(s: string, sentence: Sentence): Effect[] | null {
  if (!s.startsWith('create ') || /["']|\bcop(?:y|ies)\b/.test(s)) return null;
  const items = s
    .slice('create '.length)
    .split(/(?:, and|,| and) (?=(?:an?|x|two|three|four) [^,]+? tokens?\b)/);
  if (
    items.length < 2 ||
    !items.every((item) => /^(?:an?|x|two|three|four) .* tokens?\b/.test(item))
  )
    return null;
  const made: Extract<Effect, { op: 'createToken' }>[] = [];
  for (const item of items) {
    const [one, ...more] = sentence(`create ${item}`) ?? [];
    if (one?.op !== 'createToken' || more.length > 0) return null;
    if (one.tapped === true || one.powerOverride !== undefined) return null;
    if (one.toughnessOverride !== undefined) return null;
    made.push(one);
  }
  const [first, ...rest] = made;
  if (first === undefined) return null;
  return [{ ...first, together: rest.map(({ spec, count }) => ({ spec, count })) }];
}

/** "You gain 10 life if you control a creature with power 10 or greater" (Mayael's Aria). */
function parseTrailingIf(
  s: string,
  sentence: Sentence,
  condition: (clause: string) => Condition | null,
): Effect[] | null {
  const m = s.match(/^(?:then )?([^;]+?) if ((?:you control|there are) [^;]+)$/);
  if (m === null || /\b(?:instead|only|target)\b/.test(m[1] as string)) return null;
  const when = condition(m[2] as string);
  const then = when === null ? null : sentence(m[1] as string);
  return when === null || then === null
    ? null
    : [{ op: 'conditionalEffect', condition: when, then, else: [] }];
}

/** "Then gain control of all creatures until end of turn. Untap them. They gain haste …". */
function parseBorrowGroup(s: string, card: OracleCard): Effect[] | null {
  const m = s.match(
    /^(?:then )?gain control of (all .+) until end of turn, untapping them with haste$/,
  );
  const selector = m === null ? null : parseMassSubject(m[1] as string, card);
  return selector === null
    ? null
    : [{ op: 'gainControl', selector, duration: 'untilEndOfTurn', untap: true, grantHaste: true }];
}

/**
 * "Choose odd or even. Exile each creature with mana value of the chosen quality." (Extinction
 * Event), "Choose creature or land. … Put all cards of the chosen type revealed this way into your
 * hand …" (Winding Way): the rest is read once for each answer, and the caster picks between the
 * readings as the spell resolves (CR 608.2d). A reading that targets is refused.
 */
export function parseChosenKindLine(line: string, card: OracleCard): Effect | null {
  const m = line.match(/^Choose (odd|creature|land) or (even|land|nonland)\. (.+)$/i);
  if (m === null) return null;
  const rest = m[3] as string;
  const options: Extract<Effect, { op: 'chooseOne' }>['options'] = [];
  for (const kind of [m[1] as string, m[2] as string]) {
    const text = rest
      .replace(/\bwith mana value of the chosen quality\b/g, `with ${kind} mana value`)
      .replace(/\ball cards of the chosen type\b/g, `all ${kind} cards`)
      .replace(/\ba card of the chosen kind\b/g, `a ${kind} card`);
    if (text === rest || /\bchosen\b/.test(text)) return null;
    const effects = readWithoutTargets(text, card);
    if (effects === null) return null;
    options.push({ description: kind.charAt(0).toUpperCase() + kind.slice(1), effects });
  }
  return { op: 'chooseOne', options };
}

function readWithoutTargets(text: string, card: OracleCard): Effect[] | null {
  const dig = parseLookAtTopBlock(text.toLowerCase(), card);
  if (dig !== null) return dig;
  const effects: Effect[] = [];
  let targets = false;
  for (const each of splitSentences(text)) {
    const parsed = parseEffectSentence(
      each,
      () => {
        targets = true;
        return -1;
      },
      card,
      {},
    );
    if (parsed === null || targets) return null;
    appendSentenceEffects(effects, each, parsed);
  }
  return effects.length === 0 ? null : effects;
}
