/**
 * Triggered-ability wording outside the sentence grammar: a target bounded by the event ("target
 * creature card with lesser mana value"), a "this turn" trigger a spell sets up, and instructions
 * that mostly appear in triggers (endure, "for each …, create …", permanents put onto the
 * battlefield attacking).
 */

import type { OracleCard } from '@mtg/shared';
import type { Effect, EffectRef, TargetSpec, TriggerHead } from '../ability';
import { allOf, OPPONENTS, type Selector } from '../selector';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { parseTargetClause, type CountSlotAllocator, type SlotAllocator } from './subject';
import { parseAmount } from './words';

type Sentence = (text: string) => Effect[] | null;

/**
 * Two sentences read as one instruction: "Each opponent sacrifices a creature of their choice.
 * Create a Food token for each creature sacrificed this way" (Voracious Fell Beast), "Each opponent
 * discards a card. For each opponent who can't, you draw a card" (Refurbished Familiar).
 */
export function joinedTriggerBody(body: string): string {
  return body
    .replace(
      /^(each opponent sacrifices an? [a-z ]+ of their choice)\. (?:you )?create (an? [^.]+ token for each creature sacrificed this way\.?)$/,
      '$1; you create $2',
    )
    .replace(
      /^(each opponent discards a card)\. (for each opponent who can't, you draw a card\.?)$/,
      '$1; $2',
    )
    .replace(
      /^(create [^."]+ (?:that's|that are) tapped and attacking)\. sacrifice (?:it|them|that token|those tokens) (at the beginning of the next end step\.?)$/,
      '$1; sacrificed $2',
    )
    .replace(
      /^((?:you may )?put an? [^.]+? from your hand onto the battlefield) and attach this equipment to it(\.?)$/,
      '$1; this equipment attached$2',
    );
}

/** Stands for the bound of a target's "mana value X or less" until `bindBoundToX`. */
const BOUND = 999_983;

export interface BoundedBody {
  body: string;
  /** What X is, for `Ability.targetsX`. */
  targetsX?: Value;
}

/**
 * "Return target creature card with lesser mana value …" (Scrap Trawler), "… with mana value less
 * than or equal to that spell's mana value" (Hammerhead Tyrant), "counter target spell with mana
 * value X or less, where X is …" (Spellstutter Sprite): the body as if the bound were a number.
 */
export function boundedTargetBody(
  body: string,
  card: OracleCard,
  cast: boolean,
  damage = false,
): BoundedBody {
  // "Return up to that many target permanents that player controls to their owner's hand"
  // (Cephalid Constable): as many as the damage dealt.
  if (damage && /\bup to that many target /.test(body) && !/\bx\b/.test(body))
    return {
      body: body
        .replace('up to that many target', 'up to x target')
        .replace(/ to their owner's hand$/, " to their owners' hands"),
      targetsX: { kind: 'damageDealt' },
    };
  const lesser = body.match(/ target [^.]*?( with lesser (mana value|toughness))\b/);
  if (lesser !== null) {
    const kind =
      lesser[2] === 'toughness' ? 'toughnessOfTriggerObject' : 'manaValueOfTriggerObject';
    const noun = lesser[1] as string;
    return {
      body: body
        // "Target artifact card in your graveyard with lesser mana value" names the card first.
        .replace(
          /^return to your hand (target .+? card) in your graveyard( with lesser [a-z ]+)$/,
          'return $1$2 from your graveyard to your hand',
        )
        .replace(noun, noun.replace('lesser ', '') + ` ${BOUND} or less`),
      targetsX: { kind: 'plus', of: { kind }, n: -1 },
    };
  }
  const spell = " with mana value less than or equal to that spell's mana value";
  if (cast && body.includes(` target `) && body.split(spell).length === 2)
    return {
      body: body.replace(spell, ` with mana value ${BOUND} or less`),
      targetsX: { kind: 'spellManaValue' },
    };
  // "Gain control of target creature with mana value less than or equal to the number of Vampires you
  // control until end of turn" (Dominating Vampire).
  const counted = body.match(
    /^([^.]* target [^.]*? with mana value )less than or equal to (the number of [a-z ]+? you control)( until end of turn)?(\. .+)?$/,
  );
  if (counted !== null) {
    const targetsX = parseDynamicCountValue(counted[2] as string, card);
    if (targetsX !== null)
      return {
        body: `${counted[1] as string}${BOUND} or less${counted[3] ?? ''}${counted[4] ?? ''}`,
        targetsX,
      };
  }
  const x = body.match(
    /^([^.]* target [^.]*? with (?:mana value|toughness) )x( or less[^.]*?), where x is ([^.]+)$/,
  );
  // "Return up to X target Zombie cards …, where X is the number of opponents you have" (Rot Hulk).
  const upTo = body.match(/^([^.]*?\bup to x (?:other )?targets? [^.]*?), where x is ([^.]+)$/);
  if (upTo !== null) {
    const targetsX = parseDynamicCountValue(upTo[2] as string, card);
    if (targetsX !== null) return { body: upTo[1] as string, targetsX };
  }
  if (x !== null && !/\bx\b/.test(`${x[1] as string}${x[2] as string}`)) {
    const targetsX = parseDynamicCountValue(x[3] as string, card);
    if (targetsX !== null) return { body: `${x[1] as string}${BOUND}${x[2] as string}`, targetsX };
  }
  return { body };
}

/** The targets with their numeric stand-in made X; null when the bound is not a target's. */
export function bindBoundToX(targets: TargetSpec[], effects: Effect[]): TargetSpec[] | null {
  if (JSON.stringify(effects).includes(String(BOUND))) return null;
  // "Up to X target …": the slot's count is what X bounds, not a filter.
  if (targets.filter((target) => target.xTargets !== undefined).length === 1)
    return JSON.stringify(targets).includes(String(BOUND)) ? null : targets;
  let bound = 0;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    if (record['n'] === BOUND) {
      bound++;
      return {
        kind: record['kind'] === 'toughnessAtMost' ? 'toughnessAtMostX' : 'manaValueAtMostX',
      };
    }
    return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, walk(entry)]));
  };
  const result = walk(targets) as TargetSpec[];
  return bound === 1 && !JSON.stringify(result).includes(String(BOUND)) ? result : null;
}

export interface TriggerBodyOptions {
  triggerObject?: boolean;
  selfSubject?: boolean;
  eventPlayer?: boolean;
  allocCount?: CountSlotAllocator;
}

export function parseTriggerBodySentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: TriggerBodyOptions,
  sentence: Sentence,
): Effect[] | null {
  return (
    parseEndures(s, card, opts) ??
    parseForEachFirst(s, sentence) ??
    parseEntersAttacking(s, sentence) ??
    parseTapAndStun(s, card, opts, sentence) ??
    parseSmall(s, alloc, card, opts, sentence)
  );
}

/**
 * "It endures N" (CR 701.63a): its controller puts N +1/+1 counters on it or creates an N/N white
 * Spirit creature token. Enduring 0 does nothing (CR 701.63b).
 */
function parseEndures(s: string, card: OracleCard, opts: TriggerBodyOptions): Effect[] | null {
  const m = s.match(/^(~|it|this creature) endures (\d+|x, where x is .+)$/);
  if (m === null) return null;
  const target: EffectRef | null =
    m[1] !== 'it'
      ? 'source'
      : opts.selfSubject === true
        ? 'source'
        : opts.triggerObject === true
          ? 'triggerObject'
          : null;
  const fixed = /^\d+$/.test(m[2] as string);
  const count: Value | null = fixed
    ? constant(Number(m[2]))
    : parseDynamicCountValue(
        (m[2] as string).slice('x, where x is '.length).replace(/\bthis creature$/, '~'),
        card,
      );
  if (target === null || count === null) return null;
  return [{ op: 'endure', target, count }];
}

/** "For each creature card in your graveyard, create a 2/2 … token" (Bladewing). */
function parseForEachFirst(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^for each ([^,]+), create (an? [^"]+? tokens?(?: with [^"]+)?)$/);
  // "for each opponent" is about players, each reader of its own.
  if (m === null || /\b(?:opponents?|players?|that|this way)\b/.test(m[1] as string)) return null;
  return sentence(`create ${m[2] as string} for each ${m[1] as string}`);
}

/**
 * "… onto the battlefield tapped and attacking" (Alesha, Preeminent Captain): it enters attacking
 * without having been declared, whoever its controller chooses (CR 508.4).
 */
function parseEntersAttacking(s: string, sentence: Sentence): Effect[] | null {
  const m = s.match(/^([^"]+ battlefield tapped) and attacking(, where x is .+)?$/);
  if (m === null) return null;
  // An optional trigger has taken its "you may" off; the bounded reading wants it.
  const text = `${m[1] as string}${m[2] ?? ''}`;
  const parsed = sentence(text) ?? (text.startsWith('put ') ? sentence(`you may ${text}`) : null);
  const [only] = parsed ?? [];
  if (parsed?.length !== 1 || only === undefined) return null;
  if (only.op !== 'handToBattlefield' && only.op !== 'graveyardToBattlefield') return null;
  return only.tapped === true ? [{ ...only, attacking: true }] : null;
}

/** "Tap all creatures your opponents control, then put a stun counter on each of those creatures". */
function parseTapAndStun(
  s: string,
  card: OracleCard,
  opts: TriggerBodyOptions,
  sentence: Sentence,
): Effect[] | null {
  const all = s.match(/^(tap all .+?),? then put a (stun) counter on each of those creatures$/);
  if (all !== null) {
    const tapped = sentence(all[1] as string);
    const [only] = tapped ?? [];
    if (tapped?.length !== 1 || only?.op !== 'tapEach') return null;
    // The same creatures: tapping them changes nothing the group is about unless it says so.
    if (/\buntapped\b/.test(all[1] as string)) return null;
    return [
      only,
      { op: 'putCountersEach', selector: only.selector, counter: 'stun', count: constant(1) },
    ];
  }
  const upTo = s.match(/^tap up to one target ([^,]+?) and put (an?|\w+) stun counters? on it$/);
  if (upTo === null || opts.allocCount === undefined) return null;
  const clause = parseTargetClause(upTo[1] as string);
  const count = parseAmount(upTo[2] as string);
  if (clause === null || count === null || clause.kind !== 'creature') return null;
  const targetSlot = opts.allocCount(
    'creature',
    { min: 0, max: 1 },
    clause.controller,
    clause.filter,
  );
  return [
    { op: 'tapEachChosen', targetSlot },
    { op: 'putCountersEachChosen', targetSlot, counter: 'stun', count: constant(count) },
  ];
}

function parseSmall(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: TriggerBodyOptions,
  sentence: Sentence,
): Effect[] | null {
  if (s === "each opponent discards a card; for each opponent who can't, you draw a card")
    return [
      {
        op: 'discardEachPlayer',
        scope: 'opponents',
        count: constant(1),
        opponentsUnableDraw: true,
      },
    ];
  // "That creature gains double strike until end of turn" (Reyav): the one that triggered this.
  if (opts.triggerObject === true && /^that creature gains [a-z, ]+ until end of turn$/.test(s))
    return sentence(s.replace(/^that creature/, 'it'));
  // "Create a … token that's tapped and attacking for each …" (Kessig Cagebreakers).
  const each = s.match(/^(create .+ token) that's tapped and attacking (for each .+)$/);
  if (each !== null) {
    const made = sentence(`${each[1] as string} ${each[2] as string}`);
    const [only] = made ?? [];
    if (made?.length !== 1 || only?.op !== 'createToken' || only.tapped === true) return null;
    return [{ op: 'createTokenAttacking', spec: only.spec, count: only.count }];
  }
  // "Create a … token that's tapped and attacking. Sacrifice it at the beginning of the next end
  // step" (War Effort).
  const brief = s.match(
    /^(create .+ tapped and attacking); sacrificed at the beginning of the next end step$/,
  );
  if (brief !== null) {
    const made = sentence(brief[1] as string);
    const [only] = made ?? [];
    if (made?.length !== 1 || only?.op !== 'createTokenAttacking') return null;
    return [{ ...only, sacrificeAt: 'endStep' }];
  }
  if (s === 'exile all cards from your library')
    return [{ op: 'exileLibraryTop', player: 'you', all: true }];
  if (s === "double target creature's power and toughness until end of turn")
    return [{ op: 'doublePowerTarget', target: alloc('creature'), toughness: true }];
  if (s === "double its controller's life total" && opts.triggerObject === true)
    return [{ op: 'doubleLifeTotal', target: { controllerOf: 'triggerObject' } }];
  // "Put a creature card from your hand onto the battlefield and attach this Equipment to it"
  // (Deathrender): the creature that entered, not the one that died.
  const armed = s.match(/^(?:you may )?(put .+ onto the battlefield); this equipment attached$/);
  if (armed !== null) {
    const put = sentence(armed[1] as string) ?? sentence(`you may ${armed[1] as string}`);
    const [only] = put ?? [];
    if (put?.length !== 1 || only?.op !== 'handToBattlefield' || only.count !== 'one') return null;
    return [{ ...only, attachSource: true }];
  }
  if (
    s === 'attach this equipment to it' &&
    opts.triggerObject === true &&
    opts.selfSubject !== true
  )
    return [{ op: 'attachSelfTo', target: 'triggerObject' }];
  // "They create a Treasure token" (Pain Distributor): the event's player, by name.
  const they = s.match(/^they (create|draw|lose|gain|discard|mill) (.+)$/);
  if (they !== null && opts.eventPlayer === true)
    return sentence(`that player ${they[1] as string}s ${they[2] as string}`);
  const creates = s.match(/^that player creates an? (.+ token)$/);
  if (creates !== null && opts.eventPlayer === true) {
    const made = sentence(`create a ${creates[1] as string}`);
    const [only] = made ?? [];
    if (made?.length !== 1 || only?.op !== 'createToken' || only.tapped === true) return null;
    return [
      { op: 'createTokenForPlayer', target: 'eventPlayer', spec: only.spec, count: only.count },
    ];
  }
  // "Each player loses a third of their life, rounded up" (Dire Fleet Ravager).
  if (s === 'each player loses a third of their life, rounded up')
    return [
      {
        op: 'eachPlayerLosesLife',
        amount: { kind: 'half', of: { kind: 'lifeTotal' }, round: 'up', by: 3 },
        perPlayer: true,
      },
    ];
  // "Draw a card for each Aura and Equipment attached to it" (Wyleth).
  if (
    s === 'draw a card for each aura and equipment attached to ~' ||
    (s === 'draw a card for each aura and equipment attached to it' && opts.selfSubject === true)
  )
    return [{ op: 'draw', count: { kind: 'aurasAttachedToSource', subtype: 'AuraOrEquipment' } }];
  return null;
}

const ENCHANTED_PLAYER: Selector = { kind: 'controller', who: 'enchantedPlayer' };

/**
 * "Whenever a creature enchanted player controls enters" (Trespasser's Curse): read as "a creature
 * an opponent controls", then narrowed to the player this Aura enchants, who is "that player".
 */
export function enchantedPlayerHeads(heads: readonly TriggerHead[]): TriggerHead[] | null {
  let narrowed = 0;
  const walk = (selector: Selector): Selector => {
    if (JSON.stringify(selector) === JSON.stringify(OPPONENTS)) {
      narrowed++;
      return ENCHANTED_PLAYER;
    }
    if (selector.kind === 'allOf') return allOf(...selector.of.map(walk));
    return selector;
  };
  const result = heads.map((head) => {
    if (!('subject' in head) || head.subject.kind !== 'permanent') return null;
    if (head.when !== 'enters' && head.when !== 'dies') return null;
    if (head.aggregate !== undefined) return null;
    return {
      ...head,
      subject: { ...head.subject, selector: walk(head.subject.selector) },
      subjectControllerIsEventPlayer: true as const,
    };
  });
  if (result.some((head) => head === null) || narrowed !== heads.length) return null;
  return result as TriggerHead[];
}
