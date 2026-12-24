/**
 * Keyword actions and keyword abilities of single sets that are more than one plain instruction:
 * earthbend, airbend and firebending (CR 701.65, 701.66, 702.189), amass with a follow-up about
 * the Army (CR 701.47), and echo and cumulative upkeep (CR 702.30, 702.24).
 */

import type { ManaCostString, OracleCard } from '@mtg/shared';
import { parseManaCost } from '../../mana/cost';
import type { Ability, CumulativeUpkeepCost, Effect, TargetSpec } from '../ability';
import type { RuleStatic } from '../rule-statics';
import { allOf, not, ofType, type Selector } from '../selector';
import { WARRIOR_1_1_RED } from '../tokens';
import { constant, type Value } from '../value';

import { parseDynamicCountValue } from './amount';
import { knowsX, type PlayerVerbOptions } from './player-verb';
import { type CountSlotAllocator, parseTargetClause, type SlotAllocator } from './subject';
import { parseAmount } from './words';

const ARMY_TYPES: Record<string, string> = { orcs: 'Orc', zombies: 'Zombie', goblins: 'Goblin' };
const ARMY_POWER: Value = { kind: 'powerOfTriggerObject' };

/** "3", or "x" with its printed definition, or the X the ability already knows. */
function printedCount(
  word: string,
  where: string | undefined,
  card: OracleCard,
  opts: PlayerVerbOptions,
): Value | null {
  if (word !== 'x') {
    const n = where === undefined ? parseAmount(word) : null;
    return n === null ? null : constant(n);
  }
  const twice = where?.match(/^twice (.+)$/)?.[1];
  if (twice !== undefined) {
    const of = parseDynamicCountValue(twice, card, opts);
    return of === null ? null : { kind: 'times', of, n: 2 };
  }
  if (where !== undefined) return parseDynamicCountValue(where, card, opts);
  return knowsX(card, opts) ? { kind: 'xValue' } : null;
}

export interface SetMechanicOptions extends PlayerVerbOptions {
  triggerObject?: boolean;
  allocCount?: CountSlotAllocator;
}

type Reflexive = (text: string) => Ability | null;

export function parseSetMechanicSentence(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: SetMechanicOptions,
  reflexive: Reflexive,
): Effect[] | null {
  return (
    parseEarthbend(s, alloc, card, opts, reflexive) ??
    parseAirbend(s, alloc, opts) ??
    parseAmassThen(s, alloc, card, opts) ??
    parseRepeatedAction(s, card, opts) ??
    parseExchangeControl(s, alloc)
  );
}

function parseEarthbend(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: SetMechanicOptions,
  reflexive: Reflexive,
): Effect[] | null {
  const m = s.match(/^(?:then )?earthbend (\w+)(?:, where x is ([^;]+))?(?:; when you do, (.+))?$/);
  if (m === null) return null;
  const count = printedCount(m[1] as string, m[2], card, opts);
  if (count === null) return null;
  const then = m[3] === undefined ? undefined : reflexive(m[3]);
  if (then === null) return null;
  return [
    { op: 'earthbend', target: alloc('land', undefined, 'you'), count },
    ...(then === undefined ? [] : [{ op: 'reflexiveTrigger' as const, then }]),
  ];
}

function parseAirbend(s: string, alloc: SlotAllocator, opts: SetMechanicOptions): Effect[] | null {
  const m = s.match(/^airbend (up to one )?(another )?target (.+)$/);
  if (m === null)
    return /^airbend that (?:creature|permanent)$/.test(s) && opts.triggerObject === true
      ? [{ op: 'airbend', target: 'triggerObject' }]
      : null;
  const clause = parseTargetClause(`${m[2] ?? ''}${m[3] as string}`);
  // A spell or a card in another zone is airbent too (Aang), which this effect does not do.
  if (
    clause === null ||
    clause.kind === 'player' ||
    clause.kind === 'spell' ||
    clause.kind === 'cardInGraveyard'
  )
    return null;
  if (m[1] === undefined)
    return [{ op: 'airbend', target: alloc(clause.kind, clause.filter, clause.controller) }];
  if (opts.allocCount === undefined) return null;
  return [
    {
      op: 'airbend',
      targetSlot: opts.allocCount(
        clause.kind,
        { min: 0, max: 1 },
        clause.controller,
        clause.filter,
      ),
    },
  ];
}

/** "Amass Orcs 2; when you do, …" and "amass Orcs 3, then …" about the Army that was amassed. */
function parseAmassThen(
  s: string,
  alloc: SlotAllocator,
  card: OracleCard,
  opts: SetMechanicOptions,
): Effect[] | null {
  const m = s.match(/^amass (orcs|zombies|goblins) (\w+)(?:; when you do, (.+)|, then (.+))$/);
  if (m === null) return null;
  const count = printedCount(m[2] as string, undefined, card, opts);
  if (count === null) return null;
  const amass = { op: 'amass' as const, subtype: ARMY_TYPES[m[1] as string] as string, count };
  if (m[3] !== undefined) {
    const hit = m[3].match(
      /^~ deals x damage to target (.+), where x is the amassed army's power$/,
    );
    const clause = hit === null ? null : parseTargetClause(hit[1] as string);
    if (clause === null || clause.kind === 'spell' || clause.kind === 'cardInGraveyard')
      return null;
    const target: TargetSpec = {
      kind: clause.kind,
      ...(clause.filter === undefined ? {} : { filter: clause.filter }),
      ...(clause.controller === undefined ? {} : { controller: clause.controller }),
    };
    return [
      {
        ...amass,
        then: {
          kind: 'triggered',
          targets: [target],
          effects: [{ op: 'dealDamage', target: 0, amount: ARMY_POWER }],
          description: `When you do, ${m[3]}`,
        },
      },
    ];
  }
  const next = m[4] as string;
  if (next === 'the army you amassed deals damage equal to its power to each non-army creature') {
    const others: Selector = allOf(ofType('Creature'), not({ kind: 'subtype', value: 'Army' }));
    return [
      {
        ...amass,
        thenWithArmy: [
          { op: 'damageEach', selector: others, amount: ARMY_POWER, source: 'triggerObject' },
        ],
      },
    ];
  }
  if (next === "target player mills x cards, where x is the amassed army's power")
    return [
      {
        ...amass,
        thenWithArmy: [{ op: 'millTargetPlayer', target: alloc('player'), count: ARMY_POWER }],
      },
    ];
  return null;
}

/** "Discover 4", "discover X, where X is …" (CR 701.57), "proliferate twice" (CR 701.34). */
function parseRepeatedAction(
  s: string,
  card: OracleCard,
  opts: SetMechanicOptions,
): Effect[] | null {
  const discover = s.match(/^discover (\w+)(?:, where x is (.+))?$/);
  if (discover !== null) {
    const count = printedCount(discover[1] as string, discover[2], card, opts);
    return count === null ? null : [{ op: 'discover', count }];
  }
  const proliferate = s.match(/^proliferate (?:(twice)|(\w+) times)(?:, where x is (.+))?$/);
  if (proliferate === null) return null;
  const times =
    proliferate[1] === undefined
      ? printedCount(proliferate[2] as string, proliferate[3], card, opts)
      : constant(2);
  return times === null ? null : [{ op: 'proliferate', times }];
}

/**
 * "Exchange control of target land you control and target land an opponent controls" (Vedalken
 * Plotter), "… of this creature and target …" (CR 701.12).
 */
function parseExchangeControl(s: string, alloc: SlotAllocator): Effect[] | null {
  const m = s.match(
    /^exchange control of (~|this (?:creature|enchantment|artifact|land)|target .+?) and target (.+)$/,
  );
  if (m === null) return null;
  const own = m[1] as string;
  const parse = (text: string) => {
    const clause = parseTargetClause(text);
    return clause === null ||
      clause.kind === 'player' ||
      clause.kind === 'spell' ||
      clause.kind === 'cardInGraveyard'
      ? null
      : clause;
  };
  const first = own.startsWith('target ') ? parse(own.slice('target '.length)) : undefined;
  const second = parse(m[2] as string);
  if (first === null || second === null) return null;
  return [
    {
      op: 'exchangeControl',
      first: first === undefined ? 'source' : alloc(first.kind, first.filter, first.controller),
      second: alloc(second.kind, second.filter, second.controller),
    },
  ];
}

/** Firebending N (CR 702.189a): "Whenever this creature attacks, add N {R}." */
export function firebendingAbility(amount: Value, printed: string): Ability {
  return {
    kind: 'triggered',
    trigger: { when: 'attacks', subject: { kind: 'self' } },
    optional: false,
    targets: [],
    effects: [{ op: 'addMana', amount, colors: ['R'], persistent: 'combat' }],
    description: printed,
  };
}

/** Prowess (CR 702.108a), for a token created with it. */
export function prowessAbility(): Ability {
  return {
    kind: 'triggered',
    trigger: {
      when: 'castsSpell',
      caster: 'you',
      filter: { kind: 'not', of: { kind: 'type', value: 'Creature' } },
    },
    optional: false,
    targets: [],
    effects: [{ op: 'pumpEachUntilEot', selector: { kind: 'self' }, power: 1, toughness: 1 }],
    description: 'Prowess',
  };
}

/** "Firebending 2" / "firebending X, where X is …" as the ability it is, or null. */
export function parseFirebending(line: string, card: OracleCard): Ability | null {
  const m = line
    .toLowerCase()
    .replace(/\.$/, '')
    .match(/^firebending (\w+)(?:, where x is (.+))?$/);
  if (m === null) return null;
  const amount = printedCount(m[1] as string, m[2], card, {});
  return amount === null || (m[1] === 'x' && m[2] === undefined)
    ? null
    : firebendingAbility(amount, line);
}

/** Echo [cost] (CR 702.30a): a mana cost only. */
export function parseEcho(line: string): Ability | null {
  const m = line.match(/^echo ((?:\{[^}]+\})+)$/i);
  if (m === null) return null;
  const parsed = parseManaCost((m[1] as string).toUpperCase() as ManaCostString);
  if (parsed.cost === null || parsed.unsupportedSymbols.length > 0 || parsed.cost.x !== undefined)
    return null;
  return {
    kind: 'triggered',
    trigger: { when: 'upkeep', player: 'you', condition: { kind: 'controlledSinceLastUpkeep' } },
    optional: false,
    targets: [],
    effects: [
      {
        op: 'unlessPays',
        payer: 'controller',
        cost: parsed.cost,
        then: [{ op: 'sacrifice', target: 'source' }],
      },
    ],
    description: line,
  };
}

const CUMULATIVE_COSTS: Record<string, CumulativeUpkeepCost> = {
  'add {r}': 'addRed',
  'sacrifice a creature': 'sacrificeCreature',
  'an opponent gains 1 life': 'opponentGainsLife',
  'put a +1/+1 counter on a creature an opponent controls': 'counterOnOpposingCreature',
};

/** "Cumulative upkeep—[cost]" (CR 702.24a) for the costs that aren't mana. */
export function parseCumulativeUpkeep(line: string): Ability | null {
  const m = line.match(/^cumulative upkeep—(.+?)\.?$/i);
  const pay = m === null ? undefined : CUMULATIVE_COSTS[(m[1] as string).toLowerCase()];
  if (pay === undefined) return null;
  return {
    kind: 'triggered',
    trigger: { when: 'upkeep', player: 'you' },
    optional: false,
    targets: [],
    effects: [{ op: 'cumulativeUpkeep', pay }],
    description: line,
  };
}

/** Afflict N (CR 702.130a): "Whenever this creature becomes blocked, defending player loses N life." */
export function parseAfflict(text: string): Ability | null {
  const m = text.toLowerCase().match(/^afflict (\d+)$/);
  if (m === null) return null;
  return {
    kind: 'triggered',
    trigger: {
      when: 'becomesBlocked',
      subject: { kind: 'self' },
      defendingPlayerIsEventPlayer: true,
    },
    optional: false,
    targets: [],
    effects: [{ op: 'loseLifeTarget', target: 'eventPlayer', amount: constant(Number(m[1])) }],
    description: `Afflict ${m[1] as string}`,
  };
}

/**
 * Decayed (CR 702.147a): "This creature can't block" and "When this creature attacks, sacrifice it
 * at end of combat."
 */
export const DECAYED: { triggers: Ability[]; ruleStatics: RuleStatic[] } = {
  ruleStatics: [{ kind: 'cantBlockMatching', filter: { kind: 'self' } }],
  triggers: [
    {
      kind: 'triggered',
      trigger: { when: 'attacks', subject: { kind: 'self' } },
      optional: false,
      targets: [],
      effects: [
        {
          op: 'registerDelayedTrigger',
          when: 'endOfCombat',
          expiry: 'onFire',
          target: 'source',
          sameObject: true,
          ability: {
            kind: 'triggered',
            targets: [],
            effects: [{ op: 'sacrifice', target: 'triggerObject' }],
            description: 'Decayed: sacrifice it at end of combat',
          },
        },
      ],
      description: 'Decayed: when this creature attacks, sacrifice it at end of combat',
    },
  ],
};

/**
 * Mobilize N (CR 702.181a): "Whenever this creature attacks, create N tapped and attacking 1/1 red
 * Warrior creature tokens. Sacrifice them at the beginning of the next end step." Each token's
 * controller chooses what it attacks as it enters (CR 508.4).
 */
export function parseMobilize(line: string, card: OracleCard): Ability | null {
  const m = line.toLowerCase().match(/^mobilize (?:x, where x is (.+?)|(\w+))(?:\s*\(.*\))?\.?$/);
  if (m === null) return null;
  const fixed = m[2] === undefined ? null : parseAmount(m[2]);
  const count =
    m[1] !== undefined
      ? parseDynamicCountValue(m[1], card)
      : fixed !== null && fixed > 0
        ? constant(fixed)
        : null;
  if (count === null) return null;
  return {
    kind: 'triggered',
    trigger: { when: 'attacks', subject: { kind: 'self' } },
    optional: false,
    targets: [],
    effects: [{ op: 'createTokenAttacking', spec: WARRIOR_1_1_RED, count, sacrificeAt: 'endStep' }],
    description: line,
  };
}
