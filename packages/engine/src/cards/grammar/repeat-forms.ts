/**
 * Processes that repeat (Ad Nauseam, Primal Surge), rad counters, the Chain spells, excess damage
 * that goes to a creature's controller, and sentences measured by a comparison between players or
 * between two amounts ("the difference between …", "whichever is greater").
 */

import type { OracleCard } from '@mtg/shared';
import type { Ability, Effect } from '../ability';
import type { RuleStatic } from '../rule-statics';
import { parseManaCost } from '../../mana/cost';
import { allOf, IS_TOKEN, not, ofType, OTHER, SELF, YOURS } from '../selector';
import { CONSTRUCT_0_0_ARTIFACT_COUNT } from '../tokens';
import { constant, type Value } from '../value';

import { bindX, parseForEachCount, scaleByCount } from './amount-forms';
import { parseDynamicCountValue } from './amount';
import { parseConditionClause } from './condition';
import type { EventFormOptions } from './event-forms';
import { mergeForms } from './pile-forms';
import { parseSearchFilter, parseSubject, type SlotAllocator } from './subject';
import { parseAmount } from './words';

/** "This creature can block only creatures with flying", on a token. */
const CAN_BLOCK_ONLY_FLYERS: RuleStatic = {
  kind: 'canBlockOnly',
  blockers: SELF,
  attackers: allOf(ofType('Creature'), { kind: 'hasKeyword', keyword: 'flying' }),
};

const FORMS: readonly RegExp[] = [
  /\b(reveal the top card of your library and put that card into your hand)\. (You lose life equal to its mana value)\. (You may repeat this process any number of times)(?=\.|$)/i,
  /\b(exile the top card of your library)\. (If it's a permanent card, you may put it onto the battlefield)\. (If you do, repeat this process)(?=\.|$)/i,
  /\b(exile cards from the top of your library until you exile a nonland card, then put that card into your hand)\. (If the card's mana value is 4 or greater, repeat this process)\. ([^."\n]+ deals 1 damage to you for each card put into your hand this way)(?=\.|$)/i,
  /\b(put a land card from your hand onto the battlefield tapped)\. (If you do, draw a card and repeat this process)(?=\.|$)/i,
  /\b(you and target opponent each flip a coin)\. ([^."\n]+ deals 1 damage to each player whose coin comes up tails)\. (Repeat this process until both players' coins come up heads on the same flip)(?=\.|$)/i,
  /\b(then that permanent's controller may sacrifice a land of their choice)\. (If the player does, they may copy this spell and may choose a new target for that copy)(?=\.|$)/i,
  /\b(then that player or that permanent's controller may pay (?:\{[^}]+\})+)\. (If the player does, they may copy this spell and may choose a new target for that copy)(?=\.|$)/i,
  /\b(target player discards [a-z]+ cards)\. (That player may copy this spell and may choose a new target for that copy)(?=\.|$)/i,
  /([^."\n]+ deals X damage to target creature, where X is [^."\n]+)\. (Excess damage is dealt to that creature's controller instead)(?=\.|$)/i,
  /\b(target creature you control deals damage equal to its power to target creature you don't control)\. (If the creature you control has trample, excess damage is dealt to that creature's controller instead)(?=\.|$)/i,
  /\b(reveal the top X cards of your library, where X is the greatest mana value of a commander you own on the battlefield or in the command zone)\. (You may put any number of permanent cards from among them onto the battlefield)\. (Put the rest on the bottom of your library in a random order)(?=\.|$)/i,
  /\b(you gain half X life and draw half X cards)\. (Round down each time)(?=\.|$)/i,
  /\b(choose an opponent)\. (If that player has more cards in hand than you, draw cards equal to the difference)(?=\.|$)/i,
  /\b(choose exactly two creatures you control)\. (You draw X cards and the chosen creatures get \+X\/\+X and gain trample until end of turn, where X is the difference between the chosen creatures' powers)(?=\.|$)/i,
  /\b(each opponent may sacrifice a nontoken creature of their choice)\. (Each opponent who doesn't loses [^."\n]+)(?=\.|$)/i,
  /\b(search your library for up to X [a-z ]+ cards, where X is the number of players who control more lands than you)\. (Reveal those cards, put them into your hand, then shuffle)(?=\.|$)/i,
  /\b(search your library for a [a-z]+ card)\. (If target opponent controls more lands than you, you may search your library for an additional [a-z]+ card)\. (Reveal those cards, put them into your hand, then shuffle)(?=\.|$)/i,
  /\b(then you may discard two cards)\. (When you do, [^."\n]+ deals X damage to each creature, where X is the greatest mana value among cards discarded this way)(?=\.|$)/i,
  /\b(sacrifice a creature)\. (When you do, all creatures get -X\/-X until end of turn, where X is the sacrificed creature's toughness)(?=\.|$)/i,
  /\b(roll a d20)\. (When you do, put X \+1\/\+1 counters on each of up to two target creatures, where X is the result)(?=\.|$)/i,
  /\b(return all nonland permanents to their owners' hands)\. (If you return four or more nontoken permanents you control this way, you may put a permanent card from your hand onto the battlefield)(?=\.|$)/i,
  /\b(for each creature your opponents control, create an? [^."\n]+ token)\. (Each of those tokens fights a different one of those creatures)(?=\.|$)/i,
  /\b(discover \d+)\. (If the discovered card's mana value is less than \d+, create a number of tapped Treasure tokens equal to the difference)(?=\.|$)/i,
  /\b(exile the top two cards of your library)\. (You may play them this turn)\. (If you exiled a land card this way, [^."\n]+)\. (If you exiled a nonland card this way, [^."\n]+)(?=\.|$)/i,
  /\b(return another creature you control to its owner's hand)\. (If you do, put a \+1\/\+1 counter on this creature)\. (Otherwise, you may return this creature to its owner's hand)(?=\.|$)/i,
  /\b(search your library for an? [a-z]+ card, reveal it, then shuffle)\. (Put that card into your hand if you control an? [a-z]+)\. (Otherwise, put that card on top of your library)(?=\.|$)/i,
  /\b(exchange control of two target creatures controlled by different players)\. (If you control neither creature, draw three cards)(?=\.|$)/i,
  /\b(two rad counters if they don't have any rad counters)\. (Otherwise, proliferate)(?=\.|$)/i,
  /\b(sacrifice another nonland permanent)\. (If you do, draw two cards and each opponent loses life equal to the mana value of the sacrificed permanent)(?=\.|$)/i,
];

export function mergeRepeatForms(line: string, fragments: [string, string][]): string {
  return mergeForms(FORMS, line, fragments);
}

/**
 * "You may …" bodies whose own choice of an object is the decline, so the trigger does not ask
 * "use this ability?" as well (Cultivator Colossus, Cloudstone Curio, Shadow).
 */
export const ASKS_BY_ITSELF_RE =
  /^you may (?:put a land card from your hand onto the battlefield tapped; if you do, draw a card and repeat this process|return another permanent you control that shares a permanent type with it|sacrifice another nonland permanent; if you do, draw two cards)/;

type Sentence = (text: string, opts?: EventFormOptions) => Effect[] | null;

export function parseRepeatSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseProcess(s, alloc) ??
    parseRad(s, opts, sentence) ??
    parseChain(s, alloc, sentence) ??
    parseExcess(s, alloc, card, sentence) ??
    parseMeasured(s, card, opts, sentence) ??
    parseCompared(s, alloc, card, sentence) ??
    parseReflexive(s) ??
    parseFollowUps(s, alloc, card, opts, sentence)
  );
}

function parseProcess(s: string, alloc: SlotAllocator): Effect[] | null {
  if (
    s ===
    'reveal the top card of your library and put that card into your hand; you lose life equal to its mana value; you may repeat this process any number of times'
  )
    return [{ op: 'repeatProcess', loop: 'revealToHandLosingLife' }];
  if (
    s ===
    "exile the top card of your library; if it's a permanent card, you may put it onto the battlefield; if you do, repeat this process"
  )
    return [{ op: 'repeatProcess', loop: 'exilePuttingPermanents' }];
  if (
    /^exile cards from the top of your library until you exile a nonland card, then put that card into your hand; if the card's mana value is 4 or greater, repeat this process; (?:~|.+) deals 1 damage to you for each card put into your hand this way$/.test(
      s,
    )
  )
    return [{ op: 'repeatProcess', loop: 'exileNonlandToHand' }];
  if (
    /^(?:you may )?put a land card from your hand onto the battlefield tapped; if you do, draw a card and repeat this process$/.test(
      s,
    )
  )
    return [{ op: 'repeatProcess', loop: 'landThenDraw' }];
  if (s === 'for each creature, its controller sacrifices it unless they pay x life')
    return [{ op: 'sacrificeEachUnlessLifePaid', amount: { kind: 'xValue' } }];
  if (
    /^you and target opponent each flip a coin; (?:~|.+) deals 1 damage to each player whose coin comes up tails; repeat this process until both players' coins come up heads on the same flip$/.test(
      s,
    )
  )
    return [{ op: 'flipUntilBothHeads', target: alloc('player', undefined, 'opponent') }];
  return null;
}

/** Rad counters are given like any other player counter; what they do is a rule (CR 728). */
function parseRad(s: string, opts: EventFormOptions, sentence: Sentence): Effect[] | null {
  const rad = (
    who: Extract<Effect, { op: 'givePlayerCounters' }>['who'],
    count: Value,
  ): Effect => ({ op: 'givePlayerCounters', who, counter: 'rad', count });
  const drink = s.match(/^(draw x cards), then you get half x rad counters, rounded (up|down)$/);
  if (drink !== null) {
    const draw = sentence(drink[1] as string);
    return draw === null
      ? null
      : [
          ...draw,
          rad('you', { kind: 'half', of: { kind: 'xValue' }, round: drink[2] as 'up' | 'down' }),
        ];
  }
  const each = s.match(
    /^(you get|each player gets|each opponent gets|that player gets|defending player gets) (?:(x|an?|[a-z]+) rad counters?|a number of rad counters equal to its power)$/,
  );
  if (each !== null) {
    const who = {
      'you get': 'you',
      'each player gets': 'eachPlayer',
      'each opponent gets': 'eachOpponent',
      'that player gets': 'eventPlayer',
      'defending player gets': 'eventPlayer',
    }[each[1] as string] as 'you';
    if ((who as string) === 'eventPlayer' && opts.eventPlayer !== true) return null;
    if (each[2] === undefined)
      return opts.selfSubject === true || opts.diedTriggerObject === true
        ? [rad(who, { kind: 'powerOfSource' })]
        : null;
    const n = each[2] === 'x' ? null : parseAmount(each[2]);
    if (each[2] === 'x') return [rad(who, { kind: 'xValue' })];
    return n === null ? null : [rad(who, constant(n))];
  }
  if (
    s ===
    "that player gets two rad counters if they don't have any rad counters; otherwise, proliferate"
  ) {
    const proliferate = sentence('proliferate');
    return opts.eventPlayer !== true || proliferate === null
      ? null
      : [
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'compareValues',
              left: { kind: 'eventPlayerCounters', counter: 'rad' },
              cmp: '<=',
              right: constant(0),
            },
            then: [rad('eventPlayer', constant(2))],
            else: proliferate,
          },
        ];
  }
  if (s === 'each creature gets twice -x/-x until end of turn') {
    const once = sentence('each creature gets -x/-x until end of turn');
    if (once === null) return null;
    const { effects, replaced } = bindX(once, { kind: 'times', of: { kind: 'xValue' }, n: 2 });
    return replaced > 0 ? effects : null;
  }
  return null;
}

/** "If the player does, they may copy this spell and may choose a new target for that copy." */
function parseChain(s: string, alloc: SlotAllocator, sentence: Sentence): Effect[] | null {
  const copy =
    '; if the player does, they may copy this spell and may choose a new target for that copy';
  // Each Chain has one target, the first slot; the sentence before this one allocated it.
  if (s === `then that permanent's controller may sacrifice a land of their choice${copy}`)
    return [{ op: 'mayCopyThisSpell', target: 0, sacrificeLand: true }];
  const pays = s.match(
    /^then that player or that permanent's controller may pay ((?:\{[^}]+\})+); if the player does, they may copy this spell and may choose a new target for that copy$/,
  );
  if (pays !== null) {
    const { cost, unsupportedSymbols } = parseManaCost((pays[1] as string).toUpperCase() as never);
    return cost === null || unsupportedSymbols.length > 0
      ? null
      : [{ op: 'mayCopyThisSpell', target: 0, cost }];
  }
  const smog = s.match(
    /^(target player discards [a-z]+ cards); that player may copy this spell and may choose a new target for that copy$/,
  );
  if (smog === null) return null;
  void alloc;
  const discard = sentence(smog[1] as string);
  const only = discard?.[0];
  return discard?.length !== 1 || only === undefined || !('target' in only) || only.target !== 0
    ? null
    : [only, { op: 'mayCopyThisSpell', target: 0 }];
}

function parseExcess(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  /** "<sentence with x>, where x is <amount>", the amount put in the place of every x. */
  const whereX = (body: string, amount: string): Effect[] | null => {
    const value = parseDynamicCountValue(amount, card);
    const read = value === null ? null : sentence(body, { xBound: true });
    if (value === null || read === null) return null;
    const { effects, replaced } = bindX(read, value);
    return replaced > 0 ? effects : null;
  };
  const redirected = s.match(
    /^(.+ deals x damage to target creature), where x is (.+); excess damage is dealt to that creature's controller instead$/,
  );
  if (redirected !== null) {
    const [hit, ...rest] = whereX(redirected[1] as string, redirected[2] as string) ?? [];
    return hit?.op !== 'dealDamage' || rest.length > 0
      ? null
      : [{ ...hit, excessToController: 'always' }];
  }
  if (
    s ===
    "target creature you control deals damage equal to its power to target creature you don't control; if the creature you control has trample, instead excess damage is dealt to that creature's controller"
  ) {
    const source = alloc('creature', undefined, 'you');
    const target = alloc('creature', undefined, 'opponent');
    return [
      {
        op: 'dealDamage',
        target,
        source,
        amount: { kind: 'powerOfTarget', target: source },
        excessToController: 'ifTrample',
      },
    ];
  }
  if (
    s === 'target creature you control deals damage equal to its power to another target creature'
  ) {
    const source = alloc('creature', undefined, 'you');
    const target = alloc('creature', undefined, undefined, undefined, {
      differentFromSlots: [source],
    });
    return [
      { op: 'dealDamage', target, source, amount: { kind: 'powerOfTarget', target: source } },
    ];
  }
  const EXCESS: Value = { kind: 'excessDamageDealtThisWay' };
  if (s === 'if excess damage was dealt this way, discover x, where x is that excess damage')
    return [
      {
        op: 'conditionalEffect',
        condition: { kind: 'compareValues', left: EXCESS, cmp: '>=', right: constant(1) },
        then: [{ op: 'discover', count: EXCESS }],
        else: [],
      },
    ];
  // "Deals X damage …, where X is …": the amount is put in here, as the clause ends the sentence.
  // Overwhelming Victory's order: the keyword before the numbers.
  const victory = s.match(
    /^each creature you control gains trample and gets \+x\/\+0 until end of turn, where x is (.+)$/,
  );
  if (victory === null) return null;
  const power = parseDynamicCountValue(victory[1] as string, card);
  const selector = allOf(ofType('Creature'), YOURS);
  return power === null
    ? null
    : [
        { op: 'pumpEachUntilEot', selector, power, toughness: constant(0) },
        { op: 'grantKeywordEachUntilEot', selector, keyword: 'trample' },
      ];
}

/** Sentences whose X is something the announced X never names. */
function parseMeasured(
  s: string,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const X: Value = { kind: 'xValue' };
  if (
    s ===
    'you draw x cards and you lose x life, where x is the mana value of a commander you own on the battlefield or in the command zone'
  )
    return [
      {
        op: 'commanderManaValueThen',
        then: [
          { op: 'draw', count: X },
          { op: 'loseLife', amount: X },
        ],
      },
    ];
  if (
    s ===
    'reveal the top x cards of your library, where x is the greatest mana value of a commander you own on the battlefield or in the command zone; you may put any number of permanent cards from among them onto the battlefield; put the rest on the bottom of your library in a random order'
  ) {
    const filter = parseSearchFilter('permanent card', card);
    return filter === null
      ? null
      : [
          {
            op: 'commanderManaValueThen',
            greatest: true,
            then: [
              {
                op: 'lookAtTopN',
                count: X,
                mayPut: { filter, destination: { zone: 'battlefield' }, pick: 'any' },
                rest: 'bottomRandom',
                revealAll: true,
              },
            ],
          },
        ];
  }
  // Hydroid Krasis: a "when you cast this spell" trigger, whose X is the spell's.
  if (s === 'you gain half x life and draw half x cards; round down each time') {
    const half: Value = { kind: 'half', of: X, round: 'down' };
    return [
      { op: 'gainLife', amount: half },
      { op: 'draw', count: half },
    ];
  }
  if (
    s ===
    'choose an opponent; if that player has more cards in hand than you, draw cards equal to the difference'
  )
    return [{ op: 'drawUpToOpponentsHand' }];
  if (
    s ===
    "choose exactly two creatures you control; you draw x cards and the chosen creatures get +x/+x and gain trample until end of turn, where x is the difference between the chosen creatures' powers"
  )
    return [{ op: 'chosenPairByDifference' }];
  if (
    s ===
    "target opponent loses life equal to the difference between that creature's power and its toughness"
  ) {
    if (opts.triggerObject !== true) return null;
    const lost = sentence('target opponent loses x life', { xBound: true });
    if (lost === null) return null;
    const { effects, replaced } = bindX(lost, {
      kind: 'sum',
      of: { kind: 'powerOfTriggerObject' },
      addend: { kind: 'toughnessOfTriggerObject' },
      how: 'difference',
    });
    return replaced === 1 ? effects : null;
  }
  const greater = s.match(
    /^draw cards equal to (the number of .+) or (the number of .+), whichever is greater$/,
  );
  if (greater !== null) {
    const of = parseDynamicCountValue(greater[1] as string, card);
    const addend = parseDynamicCountValue(greater[2] as string, card);
    return of === null || addend === null
      ? null
      : [{ op: 'draw', count: { kind: 'sum', of, addend, how: 'greater' } }];
  }
  // "… for each card type among cards discarded this way" (Occult Epiphany).
  const types = s.match(
    /^(create an? .+ token.*) for each card type among cards discarded this way$/,
  );
  if (types !== null) {
    const [made, ...rest] = sentence(types[1] as string) ?? [];
    return made?.op !== 'createToken' || rest.length > 0
      ? null
      : [{ ...made, count: { kind: 'discardedThisWay', measure: 'cardTypes' } }];
  }
  const epiphany = s.match(/^(draw x cards), then discard x cards$/);
  if (epiphany !== null) {
    const draw = sentence(epiphany[1] as string);
    return draw === null ? null : [...draw, { op: 'discard', count: X }];
  }
  return null;
}

function parseCompared(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  sentence: Sentence,
): Effect[] | null {
  const poorer = s.match(
    /^(?:then )?for each opponent who has less life than you, (create an? .+ token.*)$/,
  );
  if (poorer !== null) {
    const [made, ...rest] = sentence(poorer[1] as string) ?? [];
    return made?.op !== 'createToken' || rest.length > 0
      ? null
      : [{ ...made, count: { kind: 'opponentsWithLife', than: 'less' } }];
  }
  const doesnt = s.match(
    /^each opponent may sacrifice a nontoken creature of their choice; each opponent who doesn't (loses .+)$/,
  );
  if (doesnt !== null) {
    const scaled = (doesnt[1] as string).match(/^(loses \d+ life) for each (.+)$/);
    const per = scaled === null ? null : parseForEachCount(scaled[2] as string, card);
    const loses = sentence(`each opponent ${(scaled?.[1] ?? doesnt[1]) as string}`);
    const [lost, ...rest] =
      (scaled === null || loses === null
        ? loses
        : per === null
          ? null
          : scaleByCount(loses, per)) ?? [];
    if (lost?.op !== 'eachOpponentLosesLife' || rest.length > 0) return null;
    return [
      {
        op: 'playersMayAvoid',
        ways: [{ how: 'sacrifice', filter: allOf(ofType('Creature'), not(IS_TOKEN)) }],
        loses: typeof lost.amount === 'number' ? constant(lost.amount) : lost.amount,
      },
    ];
  }
  const search = (noun: string, max: Value): Effect | null => {
    const filter = parseSearchFilter(`${noun} card`, card);
    return filter === null
      ? null
      : {
          op: 'searchLibrary',
          filter,
          destinations: [{ zone: 'hand' }],
          count: max,
          reveal: true,
        };
  };
  const upTo = s.match(
    /^search your library for up to x ([a-z ]+) cards, where x is the number of players who control more lands than you; reveal those cards, put them into your hand, then shuffle$/,
  );
  if (upTo !== null) {
    const found = search(upTo[1] as string, {
      kind: 'opponentsControllingMore',
      selector: ofType('Land'),
    });
    return found === null ? null : [found, { op: 'shuffle' }];
  }
  // Tithe: both cards are found in one search, the second only if the target is ahead on lands.
  const tithe = s.match(
    /^search your library for a ([a-z]+) card; if target opponent controls more lands than you, you may search your library for an additional ([a-z]+) card; reveal those cards, put them into your hand, then shuffle$/,
  );
  if (tithe === null || tithe[1] !== tithe[2]) return null;
  const one = search(tithe[1] as string, constant(1));
  const two = search(tithe[1] as string, constant(2));
  if (one === null || two === null) return null;
  const target = alloc('player', undefined, 'opponent');
  return [
    {
      op: 'conditionalEffect',
      condition: {
        kind: 'compareValues',
        left: { kind: 'countPermanentsControlledByTarget', target, selector: ofType('Land') },
        cmp: '>=',
        right: {
          kind: 'plus',
          of: { kind: 'countPermanents', selector: ofType('Land'), scope: 'you' },
          n: 1,
        },
      },
      then: [two],
      else: [one],
    },
    { op: 'shuffle' },
  ];
}

/** "<Do something>. When you do, …, where X is …": X is fixed as the action is done (CR 603.12). */
function parseReflexive(s: string): Effect[] | null {
  const reflexive = (
    x: Value,
    ability: Pick<Ability, 'targets' | 'effects'> & { description: string },
  ): Effect => ({
    op: 'lockXThen',
    x,
    then: [{ op: 'reflexiveTrigger', then: { kind: 'triggered', optional: false, ...ability } }],
  });
  const X: Value = { kind: 'xValue' };
  if (
    /^then you may discard two cards; when you do, (?:~|.+) deals x damage to each creature, where x is the greatest mana value among cards discarded this way$/.test(
      s,
    )
  )
    return [
      {
        op: 'discardOneThen',
        count: 2,
        optional: true,
        then: [
          reflexive(
            { kind: 'discardedThisWay', measure: 'greatestManaValue' },
            {
              targets: [],
              effects: [{ op: 'damageEach', selector: ofType('Creature'), amount: X }],
              description: 'Deal X damage to each creature.',
            },
          ),
        ],
      },
    ];
  if (
    s ===
    "sacrifice a creature; when you do, all creatures get -x/-x until end of turn, where x is the sacrificed creature's toughness"
  ) {
    const shrink: Value = { kind: 'negate', of: X };
    return [
      {
        op: 'sacrificeOneThen',
        selector: ofType('Creature'),
        then: [
          reflexive(
            { kind: 'sacrificedToughness' },
            {
              targets: [],
              effects: [
                {
                  op: 'pumpEachUntilEot',
                  selector: ofType('Creature'),
                  power: shrink,
                  toughness: shrink,
                },
              ],
              description: 'All creatures get -X/-X until end of turn.',
            },
          ),
        ],
      },
    ];
  }
  if (
    s ===
    'roll a d20; when you do, put x +1/+1 counters on each of up to two target creatures, where x is the result'
  )
    return [
      { op: 'rollDie', sides: 20 },
      reflexive(
        { kind: 'dieRolled' },
        {
          targets: [{ kind: 'creature', count: { min: 0, max: 2 } }],
          effects: [{ op: 'putCountersEachChosen', targetSlot: 0, counter: '+1/+1', count: X }],
          description: 'Put X +1/+1 counters on each of up to two target creatures.',
        },
      ),
    ];
  return null;
}

/** What a mass move, a discover or an exile says about the cards it moved. */
function parseFollowUps(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: EventFormOptions,
  sentence: Sentence,
): Effect[] | null {
  const buried = s.match(
    /^for each permanent put into a graveyard this way, (its controller creates .+)$/,
  );
  if (buried !== null) {
    const [made, ...rest] =
      sentence(`for each permanent destroyed this way, ${buried[1] as string}`) ?? [];
    return made?.op !== 'createTokensForRemoved' || made.how !== 'destroyed' || rest.length > 0
      ? null
      : [{ ...made, buried: true }];
  }
  if (
    s ===
    "return all nonland permanents to their owners' hands; if you return four or more nontoken permanents you control this way, you may put a permanent card from your hand onto the battlefield"
  ) {
    const filter = parseSearchFilter('permanent card', card);
    return filter === null
      ? null
      : [
          {
            op: 'returnToHandEach',
            selector: not(ofType('Land')),
            ifYoursReturned: {
              atLeast: 4,
              then: [{ op: 'handToBattlefield', filter, count: 'one' }],
            },
          },
        ];
  }
  const faeries = s.match(
    /^for each opponent who controlled a creature returned this way, you (create ([a-z]+) .+ tokens .+)$/,
  );
  if (faeries !== null) {
    // "~ can block only creatures with flying" in quotes is the token's own ability.
    const flyers = / and "(?:~|this (?:token|creature)) can block only creatures with flying\.?"$/;
    const [made, ...rest] = sentence((faeries[1] as string).replace(flyers, '')) ?? [];
    const n = parseAmount(faeries[2] as string);
    return made?.op !== 'createToken' || rest.length > 0 || n === null
      ? null
      : [
          {
            op: 'createTokensForRemoved',
            how: 'returned',
            creature: true,
            perOpponent: n,
            spec: flyers.test(faeries[1] as string)
              ? { ...made.spec, ruleStatics: [CAN_BLOCK_ONLY_FLYERS] }
              : made.spec,
            creator: 'you',
          },
        ];
  }
  const predation = s.match(
    /^for each creature your opponents control, (create an? .+ token); each of those tokens fights a different one of those creatures$/,
  );
  if (predation !== null) {
    const [made, ...rest] = sentence(predation[1] as string) ?? [];
    return made?.op !== 'createToken' || rest.length > 0
      ? null
      : [{ op: 'tokensFightEach', spec: made.spec }];
  }
  const lode = s.match(
    /^discover (\d+); if the discovered card's mana value is less than (\d+), create a number of tapped treasure tokens equal to the difference$/,
  );
  if (lode !== null)
    return lode[1] !== lode[2]
      ? null
      : [{ op: 'discover', count: constant(Number(lode[1])), treasuresForDifference: true }];
  const hoard = s.match(
    /^exile the top two cards of your library; you may play them this turn; if you exiled a land card this way, (.+); if you exiled a nonland card this way, (.+)$/,
  );
  if (hoard !== null) {
    const land = sentence(hoard[1] as string);
    const nonland = sentence(hoard[2] as string);
    return land === null || nonland === null
      ? null
      : [
          {
            op: 'exileTopNPlayableUntilEot',
            count: constant(2),
            ifExiled: [
              { land: true, then: land },
              { land: false, then: nonland },
            ],
          },
        ];
  }
  if (
    s ===
    "return another creature you control to its owner's hand; if you do, put a +1/+1 counter on this creature; otherwise, you may return this creature to its owner's hand"
  ) {
    const grow = sentence('put a +1/+1 counter on this creature');
    return grow === null
      ? null
      : [
          {
            op: 'doThen',
            action: 'returnToHand',
            selector: allOf(ofType('Creature'), OTHER, YOURS),
            then: grow,
            otherwise: [
              {
                op: 'doThen',
                action: 'returnToHand',
                selector: { kind: 'self' },
                optional: true,
                then: [],
              },
            ],
          },
        ];
  }
  const inventor = s.match(
    /^(?:you may )?search your library for an? ([a-z]+) card, reveal it, then shuffle; put that card into your hand if you control an? ([a-z]+); otherwise, put that card on top of your library$/,
  );
  if (inventor !== null) {
    const base = `search your library for an ${inventor[1] as string} card, reveal it, `;
    const hand = sentence(`${base}put it into your hand, then shuffle`);
    const top = sentence(`${base}then shuffle and put that card on top`);
    const wanted = parseSubject(`${inventor[2] as string}s you control`, card);
    return hand === null || top === null || wanted === null
      ? null
      : [
          {
            op: 'conditionalEffect',
            condition: {
              kind: 'countPermanents',
              selector: wanted,
              scope: 'you',
              cmp: '>=',
              n: 1,
            },
            then: hand,
            // The card is revealed whichever way it goes.
            else: top.map((effect) =>
              effect.op === 'searchLibrary' ? { ...effect, reveal: true } : effect,
            ),
          },
        ];
  }
  if (
    /^(?:you may )?sacrifice another nonland permanent; if you do, draw two cards and each opponent loses life equal to the mana value of the sacrificed permanent$/.test(
      s,
    )
  )
    return [
      {
        op: 'sacrificeOneThen',
        selector: allOf(not(ofType('Land')), OTHER, YOURS),
        ...(s.startsWith('you may') ? { optional: true as const } : {}),
        then: [
          { op: 'draw', count: constant(2) },
          { op: 'eachOpponentLosesLife', amount: { kind: 'sacrificedManaValue' } },
        ],
      },
    ];
  // Prize Pig: "those counters" are every ribbon counter on it.
  const ribbon = s.match(
    /^then if there are ([a-z]+) or more ([a-z]+) counters on this creature, remove those counters and untap it$/,
  );
  if (ribbon !== null) {
    const n = parseAmount(ribbon[1] as string);
    const counter = ribbon[2] as string;
    return n === null
      ? null
      : [
          {
            op: 'conditionalEffect',
            condition: { kind: 'sourceHasCounters', counter, cmp: '>=', n },
            then: [
              {
                op: 'removeCounters',
                target: 'source',
                counter,
                count: { kind: 'countersOnSelf', counter },
              },
              { op: 'untapTarget', target: 'source' },
            ],
            else: [],
          },
        ];
  }
  if (
    s ===
    "if it's the first combat phase of the turn, there is an additional combat phase after this phase"
  )
    return [
      {
        op: 'conditionalEffect',
        condition: { kind: 'firstCombatPhaseThisTurn' },
        then: [{ op: 'extraCombatPhase' }],
        else: [],
      },
    ];
  if (s === 'you may cast the discarded card without paying its mana cost')
    return [{ op: 'castDiscardedFree' }];
  // Simulacrum Synthesizer.
  if (
    /^create a 0\/0 colorless construct artifact creature token with "~ gets \+1\/\+1 for each artifact you control\.?"$/.test(
      s,
    )
  )
    return [{ op: 'createToken', spec: CONSTRUCT_0_0_ARTIFACT_COUNT, count: constant(1) }];
  // Modify Memory: the condition looks at both creatures once they have changed hands.
  if (
    s ===
    'exchange control of two target creatures controlled by different players; if you control neither creature, draw three cards'
  ) {
    const targetSlot = opts.allocCount?.('creature', { min: 2, max: 2 }, undefined, undefined, {
      differentControllers: true,
    });
    return targetSlot === undefined
      ? null
      : [
          {
            op: 'exchangeControl',
            targetSlot,
            ifNeitherYours: [{ op: 'draw', count: constant(3) }],
          },
        ];
  }
  // Cloudstone Curio.
  if (
    /^(?:you may )?return another permanent you control that shares a permanent type with it to its owner's hand$/.test(
      s,
    )
  )
    return opts.triggerObject !== true
      ? null
      : [
          {
            op: 'doThen',
            action: 'returnToHand',
            selector: YOURS,
            sharesTypeWithEventObject: true,
            optional: true,
            then: [],
          },
        ];
  // The one conditional of a sentence, whichever end it is at (Beza, Transpose, Malcolm).
  const conditional =
    s.match(/^()(.+) if (an opponent (?:has|controls) more [a-z ]+ than you)$/) ??
    s.match(
      /^if (this spell was cast from your hand|there are [a-z]+ or more [a-z]+ counters on ~), (.+)$/,
    );
  if (conditional !== null) {
    const clause = (conditional[3] ?? conditional[1]) as string;
    const condition = parseConditionClause(clause, card);
    const then = condition === null ? null : sentence(conditional[2] as string);
    return condition === null || then === null
      ? null
      : [{ op: 'conditionalEffect', condition, then, else: [] }];
  }
  return null;
}
