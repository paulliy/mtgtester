/**
 * One-off triggered abilities whose sentences only make sense together: "you may sacrifice one or
 * more Treasures. When you do, up to that many target creatures …" (Swashbuckler Extraordinaire),
 * "for each card type, you may put a card of that type … into your hand" (Atraxa, Grand Unifier),
 * "destroy target permanent unless its controller has ~ deal damage to them" (Combustion Man).
 * Every reading covers the whole body after the trigger's own event and conditions, or none of it.
 */

import type { Color, OracleCard } from '@mtg/shared';

import { parseManaCost } from '../../mana/cost';

import type { Ability, Effect, TargetSpec, TokenSpec, TriggerHead } from '../ability';
import type { Condition } from '../condition';
import {
  allOf,
  anyOf,
  NONLAND,
  not,
  ofColor,
  ofSubtype,
  ofSupertype,
  ofType,
  OTHER,
  type Selector,
  YOURS,
} from '../selector';
import { artifactToken } from '../tokens';
import { constant, type Value } from '../value';

import type { EventHead } from './event-heads';
import type { EventFormOptions } from './event-forms';
import { graveyardCardTarget } from '../target-builders';
import { parseSubject, type SlotAllocator } from './subject';
import type { CountSlotAllocator } from './subject';
import { readTokenAbility } from './token-abilities';
import { DEED_BODIES } from './trigger-deeds';
import { GAMBIT_BODIES } from './trigger-gambits';
import { CREATURE_ACT_BODIES } from './creature-acts';
import { CREATURE_FEAT_BODIES } from './creature-feats';
import { CODA_BODIES } from './coda-acts';
import { CURTAIN_BODIES } from './curtain-acts';
import { FINALE_BODIES } from './finale-acts';
import { EPILOGUE_BODIES } from './epilogue-acts';
import { MOVE_BODIES } from './trigger-moves';
import { NAMED_BODIES, parseNamedAbilityCondition } from './named-abilities';
import { FEAT_BODIES } from './trigger-feats';
import { RITE_BODIES } from './trigger-rites';
import { FINAL_BODIES } from './final-acts';
import { LOOSE_BODIES } from './loose-ends';
import { LAST_BODIES } from './last-acts';
import { RELIC_BODIES } from './relic-triggers';
import { parseAmount } from './words';

const CREATURE = ofType('Creature');
const X: Value = { kind: 'xValue' };
const SELF_NAME = '(?:~|this (?:creature|artifact|enchantment|land|aura|vehicle|permanent))';
const HAS_X: Selector = { kind: 'hasXInCost' };
const TO_BOTTOM = 'put the rest on the bottom of your library in a random order';

type Head = EventHead & { implicitCondition?: Condition };
type ParseHead = (text: string) => { heads: TriggerHead[]; body: string } | null;

const conditional = (condition: Condition, then: Effect[], otherwise: Effect[] = []): Effect => ({
  op: 'conditionalEffect',
  condition,
  then,
  else: otherwise,
});

const compare = (left: Value, cmp: '>=' | '<=', right: Value): Condition => ({
  kind: 'compareValues',
  left,
  cmp,
  right,
});

// ---------------------------------------------------------------------------------------------
// Heads
// ---------------------------------------------------------------------------------------------

/** Heads the older readings do not cover. */
export function parseTriggerFormHead(line: string, parseHead: ParseHead): Head | null {
  /** `line` read without the words `part`, with one change to its only head. */
  const changed = (
    text: string,
    change: (head: TriggerHead) => TriggerHead | null,
    implicitCondition?: Condition,
  ): Head | null => {
    const head = parseHead(text);
    const [only, ...more] = head?.heads ?? [];
    if (head === null || only === undefined || more.length > 0) return null;
    const next = change(only);
    return next === null
      ? null
      : {
          heads: [next],
          body: head.body,
          ...(implicitCondition === undefined ? {} : { implicitCondition }),
        };
  };
  const narrowed =
    (extra: Selector, more: { ordinal?: number } = {}) =>
    (head: TriggerHead) =>
      head.when === 'castsSpell' && head.filter === undefined
        ? { ...head, filter: extra, ...more }
        : null;
  // "Whenever you cast [a / your first] spell with {X} in its mana cost [each turn]" (Geometer's
  // Arthropod, Owlin Spiralmancer).
  const withX = line.match(/^whenever you cast a spell with \{x\} in its mana cost, (.*)$/);
  if (withX !== null)
    return changed(`whenever you cast a spell, ${withX[1] as string}`, narrowed(HAS_X));
  const firstX = line.match(
    /^(when (?:~|this enchantment) enters and )?whenever you cast your first spell with \{x\} in its mana cost each turn, (.*)$/,
  );
  if (firstX !== null) {
    const first = changed(
      `whenever you cast a spell, ${firstX[2] as string}`,
      narrowed(HAS_X, { ordinal: 1 }),
    );
    return first === null || firstX[1] === undefined
      ? first
      : { ...first, heads: [{ when: 'enters', subject: { kind: 'self' } }, ...first.heads] };
  }
  // "Whenever you cast a spell that's one or more colors" (Ancient Cornucopia).
  const colored = line.match(/^whenever you cast a spell that's one or more colors, (.*)$/);
  if (colored !== null)
    return changed(
      `whenever you cast a spell, ${colored[1] as string}`,
      narrowed(not({ kind: 'isColorless' })),
    );
  // "… with the same name as a card in their graveyard" (Dragonlord Kolaghan).
  const named = line.match(
    /^(whenever an opponent casts an? [a-z ]+ spell) with the same name as a card in their graveyard(, .*)$/,
  );
  if (named !== null)
    return changed(`${named[1] as string}${named[2] as string}`, (head) =>
      head.when === 'castsSpell' ? { ...head, sameNameInGraveyard: true } : null,
    );
  // "At the beginning of each postcombat main phase" (Belbe): everyone's.
  const postcombat = line.match(/^at the beginning of each postcombat main phase, (.*)$/);
  if (postcombat !== null)
    return {
      heads: [{ when: 'mainPhase', player: 'each' }],
      body: postcombat[1] as string,
      implicitCondition: { kind: 'postcombatMainPhase' },
    };
  // "When a player casts a spell or a creature attacks" (Norin the Wary).
  const wary = line.match(/^when a player casts a spell or a creature attacks, (.*)$/);
  if (wary !== null)
    return {
      heads: [
        { when: 'castsSpell', caster: 'each' },
        { when: 'attacks', subject: { kind: 'permanent', selector: CREATURE } },
      ],
      body: wary[1] as string,
    };
  // "… while this creature has a -1/-1 counter on it" (Moonshadow).
  const shadowed = line.match(
    new RegExp(
      `^(whenever [^,]+? are put into your graveyard from anywhere) while ${SELF_NAME} has an? ([+-]1/[+-]1) counter on it(, .*)$`,
    ),
  );
  if (shadowed !== null)
    return changed(`${shadowed[1] as string}${shadowed[3] as string}`, (head) => head, {
      kind: 'sourceHasCounters',
      counter: shadowed[2] as string,
      cmp: '>=',
      n: 1,
    });
  // "Whenever enchanted creature or another modified creature you control dies" (One with the
  // Kami).
  const kami = line.match(
    /^whenever enchanted creature or another modified creature you control dies, (.*)$/,
  );
  if (kami !== null)
    return {
      heads: [
        {
          when: 'dies',
          subject: {
            kind: 'permanent',
            selector: anyOf(
              { kind: 'attachedToSource' },
              allOf(CREATURE, YOURS, { kind: 'isModified' }),
            ),
          },
        },
      ],
      body: kami[1] as string,
    };
  return null;
}

const isSelf = (head: TriggerHead): boolean => 'subject' in head && head.subject.kind === 'self';
const watchesOne = (head: TriggerHead): boolean =>
  'subject' in head && head.subject.kind === 'permanent' && head.aggregate === undefined;

/** Intervening "if" clauses (CR 603.4) about the card itself, the spell cast or this turn. */
export function parseTriggerFormCondition(
  text: string,
  heads: readonly TriggerHead[],
  card: OracleCard,
): Condition | null {
  const own = heads.every((head) => head.when === 'endStep')
    ? parseNamedAbilityCondition(text)
    : null;
  if (own !== null) return own;
  const hand = text.match(/^you have fewer than ([a-z]+) cards in hand$/);
  if (hand !== null) {
    const n = parseAmount(hand[1] as string);
    return n === null
      ? null
      : { kind: 'playerStat', who: 'you', stat: 'cardsInHand', cmp: '<=', n: n - 1 };
  }
  // Confounding Conundrum: the entering land counts as one of the two.
  if (
    text === 'that player had another land enter the battlefield under their control this turn' &&
    heads.every((head) => head.when === 'enters')
  )
    return {
      kind: 'turnHistoryCount',
      event: 'entered',
      ofEventPlayer: true,
      selector: ofType('Land'),
      cmp: '>=',
      n: 2,
    };
  if (text === 'one or more creatures died this turn')
    return compare({ kind: 'creaturesDiedThisTurn' }, '>=', constant(1));
  const spent = text.match(/^([a-z]+) or more mana was spent to cast it$/);
  const least = text.match(/^at least ([a-z]+) mana was spent to cast it$/);
  if ((spent ?? least) !== null && heads.every((head) => head.when === 'castsSpell')) {
    const n = parseAmount((spent ?? least)?.[1] as string);
    return n === null ? null : compare({ kind: 'manaSpent' }, '>=', constant(n));
  }
  if (heads.every(isSelf)) {
    const counters = sourceCounters(text);
    if (counters !== null) return counters;
  }
  const loyalty = anyLoyalty(text);
  if (loyalty !== null) return loyalty;
  const entered = text.match(
    /^another ([a-z]+) entered the battlefield under your control this turn$/,
  );
  if (entered !== null) {
    const kind = parseSubject(`${entered[1] as string}s`, card);
    return kind === null
      ? null
      : {
          kind: 'turnHistoryCount',
          event: 'entered',
          selector: allOf(OTHER, kind),
          cmp: '>=',
          n: 1,
        };
  }
  return null;
}

/** "~ has loyalty counters on it" (Gatewatch Beacon): one or more of them. */
function anyLoyalty(text: string): Condition | null {
  return /^(?:~|this artifact) has loyalty counters on it$/.test(text)
    ? { kind: 'sourceHasCounters', counter: 'loyalty', cmp: '>=', n: 1 }
    : null;
}

/** "It has fewer than / exactly / N or more … counters on it", where "it" is the card itself. */
function sourceCounters(text: string): Condition | null {
  const m = text.match(
    /^(?:it|~) has (?:(fewer than|exactly) ([a-z]+)|([a-z]+) or more) ([a-z]+|[+-]\d\/[+-]\d) counters on it$/,
  );
  if (m === null) return null;
  const n = parseAmount((m[2] ?? m[3]) as string);
  if (n === null) return null;
  const has = (cmp: '>=' | '<=', bound: number): Condition => ({
    kind: 'sourceHasCounters',
    counter: m[4] as string,
    cmp,
    n: bound,
  });
  if (m[1] === 'fewer than') return has('<=', n - 1);
  return m[1] === 'exactly' ? { kind: 'allOf', of: [has('>=', n), has('<=', n)] } : has('>=', n);
}

// ---------------------------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------------------------

export interface TriggerFormBody {
  effects: Effect[];
  targets: TargetSpec[];
  /** "You may …" about the whole ability. */
  optional?: true;
  /** What X is as the targets are chosen. */
  targetsX?: Value;
}

export interface TriggerFormTools {
  card: OracleCard;
  heads: readonly TriggerHead[];
  /** The whole printed line, for a number its intervening "if" named. */
  line: string;
  /** One sentence, read by the ordinary grammar. */
  sentence: (
    text: string,
    alloc: SlotAllocator,
    opts: EventFormOptions & { allocCount: CountSlotAllocator },
  ) => Effect[] | null;
  condition: (text: string) => Condition | null;
  /** The ability "when you do, …" makes; its X is what the instruction before it counted. */
  reflexive: (text: string, xBound: boolean) => Ability | null;
  /** One whole triggered ability, for an effect that grants it. */
  triggered: (text: string) => Ability | null;
}

export interface Reading extends TriggerFormTools {
  body: string;
  targets: TargetSpec[];
  alloc: SlotAllocator;
  allocCount: CountSlotAllocator;
  say: (text: string, more?: EventFormOptions) => Effect[] | null;
}

export type Result =
  | Effect[]
  | { effects: Effect[]; optional: true }
  | { effects: Effect[]; targetsX: Value; optional?: true }
  | null;

export function parseTriggerFormBody(
  body: string,
  tools: TriggerFormTools,
): TriggerFormBody | null {
  // Printed as separate sentences, about the card itself outside any quoted ability.
  const plain = body
    .replace(/\.$/, '')
    .split('"')
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(/; /g, '. ')
            .replace(/\bthis (?:creature|artifact|enchantment|vehicle|permanent)\b/g, '~'),
    )
    .join('"');
  for (const form of [
    ...BODIES,
    ...RITE_BODIES,
    ...FEAT_BODIES,
    ...DEED_BODIES,
    ...GAMBIT_BODIES,
    ...MOVE_BODIES,
    ...CREATURE_ACT_BODIES,
    ...CREATURE_FEAT_BODIES,
    ...EPILOGUE_BODIES,
    ...FINALE_BODIES,
    ...CODA_BODIES,
    ...CURTAIN_BODIES,
    ...NAMED_BODIES,
    ...LAST_BODIES,
    ...FINAL_BODIES,
    ...LOOSE_BODIES,
    ...RELIC_BODIES,
  ]) {
    const targets: TargetSpec[] = [];
    const alloc: SlotAllocator = (kind, filter, controller, scope, extra) => {
      const narrowed = filter === undefined ? {} : { filter };
      targets.push(
        kind === 'cardInGraveyard'
          ? { ...graveyardCardTarget(scope ?? 'controller', narrowed), ...extra }
          : { kind, ...narrowed, ...(controller === undefined ? {} : { controller }), ...extra },
      );
      return targets.length - 1;
    };
    const allocCount: CountSlotAllocator = (kind, count, controller, filter, extra) => {
      targets.push({
        kind,
        count,
        ...(controller === undefined ? {} : { controller }),
        ...(filter === undefined ? {} : { filter }),
        ...extra,
      });
      return targets.length - 1;
    };
    const say = (text: string, more: EventFormOptions = {}): Effect[] | null =>
      tools.sentence(text, alloc, {
        allocCount,
        selfSubject: tools.heads.every(isSelf),
        triggerObject: tools.heads.every(watchesOne),
        ...more,
      });
    const read = form({
      ...tools,
      body: plain,
      targets,
      alloc,
      allocCount,
      say,
    });
    if (read !== null)
      return Array.isArray(read) ? { effects: read, targets } : { ...read, targets };
  }
  return null;
}

/** `effects` when every part was read. */
function joined(...parts: (Effect[] | null)[]): Effect[] | null {
  return parts.some((part) => part === null) ? null : parts.flatMap((part) => part as Effect[]);
}

const lookFor = (
  filter: Selector,
  more: Partial<Extract<Effect, { op: 'lookAtTopN' }>>,
): Effect => ({
  op: 'lookAtTopN',
  count: 1,
  mayPut: { filter, destination: { zone: 'hand' } },
  rest: 'bottomRandom',
  ...more,
});

/** "You may sacrifice one or more Treasures. When you do, …", "you may discard one or more …". */
function giveUp(r: Reading): Result {
  const sacrifice = r.body.match(
    /^you may sacrifice (one or more|up to three) ([a-z]+)s\. when you (?:do|sacrifice one or more ([a-z]+)s this way), (.+)$/,
  );
  const discard = r.body.match(/^you may discard one or more ([a-z]+) cards\. when you do, (.+)$/);
  const loot = r.body.match(
    /^draw a card, then discard a card\. when you discard a card this way, (.+)$/,
  );
  if (loot !== null) {
    const then = r.reflexive(loot[1] as string, false);
    return then === null
      ? null
      : [
          { op: 'draw', count: constant(1) },
          { op: 'giveUpThenReflexive', what: 'discard', selector: allOf(), required: true, then },
        ];
  }
  const noun = sacrifice?.[2] ?? discard?.[1];
  if (noun === undefined) return null;
  if (sacrifice?.[3] !== undefined && sacrifice[3] !== noun) return null;
  const selector = parseSubject(`${noun}s`, r.card);
  const text = ((sacrifice?.[4] ?? discard?.[2]) as string)
    .replace('up to that many target ', (_, at: number) =>
      at === 0 ? 'any number of target ' : 'up to three target ',
    )
    .replace(' sacrifices that many ', ' sacrifices x ');
  const read = r.reflexive(text, true);
  if (selector === null || read === null || /that many/.test(text)) return null;
  // "Up to that many": as many as were given up, at most.
  const then: Ability =
    text.startsWith('any number of target ') || text.startsWith('return up to three target ')
      ? {
          ...read,
          targets: read.targets.map((target) => ({
            ...target,
            count: { min: 0, max: Infinity },
            xTargets: 'upTo' as const,
          })),
          targetsX: X,
        }
      : read;
  return [
    {
      op: 'giveUpThenReflexive',
      what: sacrifice === null ? 'discard' : 'sacrifice',
      selector,
      ...(sacrifice?.[1] === 'up to three' ? { max: 3 } : {}),
      then,
    },
  ];
}

const KEEPS_MANA = "until end of turn, you don't lose this mana as steps and phases end";

function manaBodies(r: Reading): Result {
  const cave = r.body.match(new RegExp(`^add ([a-z]+) \\{c\\}\\. ${KEEPS_MANA}$`));
  if (cave !== null) {
    const n = parseAmount(cave[1] as string);
    return n === null
      ? null
      : [
          {
            op: 'addMana',
            amount: constant(n),
            colors: [],
            fixedSymbols: Array.from({ length: n }, () => 'C' as const),
            persistent: true,
          },
        ];
  }
  const warlord = r.body.match(
    new RegExp(
      `^add that much mana in any combination of \\{([wubrg])\\} and/or \\{([wubrg])\\}\\. ${KEEPS_MANA}$`,
    ),
  );
  if (warlord !== null)
    return r.heads.every((head) => head.when === 'attacks' && head.aggregate === true)
      ? [
          {
            op: 'addMana',
            amount: { kind: 'triggerCount' },
            colors: [warlord[1], warlord[2]].map((color) => color?.toUpperCase() as Color),
            persistent: true,
          },
        ]
      : null;
  if (
    r.body === 'the active player adds {c}{c} for each of your opponents who lost life this turn' &&
    r.heads.every((head) => head.when === 'mainPhase')
  )
    return [
      {
        op: 'addMana',
        amount: { kind: 'times', of: { kind: 'opponentsLostLifeThisTurn' }, n: 2 },
        colors: ['C'],
        player: 'eventPlayer',
      },
    ];
  return null;
}

const COLORS: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
/** Every card type a Commander deck can hold (CR 205.2a); the reminder text leaves out Kindred. */
const CARD_TYPES = [
  'Artifact',
  'Battle',
  'Creature',
  'Enchantment',
  'Instant',
  'Kindred',
  'Land',
  'Planeswalker',
  'Sorcery',
];

function libraryBodies(r: Reading): Result {
  const each = r.body.match(
    /^reveal the top ([a-z]+) cards of your library\. (?:(for each card type, you may put a card of that type from among the revealed cards into your hand\. put the rest)|for each color pair, choose a card that's exactly those colors from among them\. put the chosen cards into your hand and the rest) on the bottom of your library in a random order$/,
  );
  if (each !== null) {
    const n = parseAmount(each[1] as string);
    if (n === null) return null;
    const byType = each[2] !== undefined;
    const kinds = byType
      ? CARD_TYPES.map(ofType)
      : COLORS.flatMap((first, i) =>
          COLORS.slice(i + 1).map((second) =>
            allOf(
              ...COLORS.map((color) =>
                color === first || color === second ? ofColor(color) : not(ofColor(color)),
              ),
            ),
          ),
        );
    return [
      lookFor(allOf(), {
        count: n,
        revealAll: true,
        mayPut: {
          filter: anyOf(...kinds),
          destination: { zone: 'hand' },
          pick: 'oneEach',
          oneEach: kinds,
          ...(byType ? {} : { required: true as const }),
        },
      }),
    ];
  }
  if (
    r.body ===
    'you may look at the top four cards of your library. if you do, reveal up to one land card from among them, then put that card on top of your library and the rest on the bottom in a random order'
  )
    return {
      optional: true,
      effects: [
        lookFor(allOf(), {
          count: 4,
          mayPut: { filter: ofType('Land'), destination: { zone: 'libraryTop' }, reveal: true },
        }),
      ],
    };
  const mantle = r.body.match(
    new RegExp(
      `^look at the top ([a-z]+) cards of your library\\. you may reveal a card that shares a creature type with that creature from among them and put it into your hand\\. ${TO_BOTTOM}$`,
    ),
  );
  if (mantle !== null) {
    const n = parseAmount(mantle[1] as string);
    return n === null || !r.heads.every(watchesOne)
      ? null
      : [
          lookFor(allOf(), {
            count: n,
            mayPut: {
              filter: allOf(),
              destination: { zone: 'hand' },
              reveal: true,
              sharesTypeWithEventObject: true,
            },
          }),
        ];
  }
  if (
    r.body ===
      'look at the top x cards of your library. put one of them into your hand and the rest on the bottom of your library in a random order' &&
    watchesSpellX(r.heads)
  )
    return [
      lookFor(allOf(), {
        count: X,
        mayPut: { filter: allOf(), destination: { zone: 'hand' }, required: true },
      }),
    ];
  const blade =
    'that player reveals cards from the top of their library until they reveal a land card. the creature gets +1/+0 until end of turn for each card revealed this way. that player puts the revealed cards into their graveyard';
  if (r.body === blade && r.heads.every((head) => head.when === 'attacks' && watchesOne(head)))
    return [
      {
        op: 'revealUntil',
        who: 'target',
        target: 'eventPlayer',
        filter: ofType('Land'),
        count: constant(1),
        hit: 'rest',
        rest: 'graveyard',
        pumpPerCard: 'triggerObject',
      },
    ];
  const prodder =
    /^reveal the top card of your library\. any opponent may have you put that card into your graveyard\. if a player does, (?:~|this creature) deals damage to that player equal to that card's mana value\. otherwise, put that card into your hand$/;
  if (prodder.test(r.body)) return [{ op: 'revealTopOpponentsMayBin' }];
  return null;
}

const watchesSpellX = (heads: readonly TriggerHead[]): boolean =>
  heads.every((head) => head.when === 'castsSpell' && head.filter?.kind === 'hasXInCost');

/** "You may sacrifice a creature. If you do, …" about that creature's mana value. */
function sacrificeBodies(r: Reading): Result {
  const m = r.body.match(
    /^((?:create an? [a-z]+ token, then )?)you may sacrifice (an?|another) ([a-z ]+)\. if you do, (.+)$/,
  );
  if (m === null) return null;
  const noun =
    m[3] === 'noncreature artifact'
      ? allOf(ofType('Artifact'), not(CREATURE))
      : parseSubject(`${m[3] as string}s`, r.card);
  const first = m[1] === '' ? [] : r.say((m[1] as string).replace(', then ', ''));
  if (noun === null || first === null) return null;
  const spent: Value = { kind: 'sacrificedManaValue' };
  const then = m[4] as string;
  const dig = then.match(
    new RegExp(
      `^look at the top x cards of your library, where x is that creature's mana value\\. you may put a creature card from among them onto the battlefield\\. ${TO_BOTTOM}$`,
    ),
  );
  const flip = then.match(
    /^reveal cards from the top of your library until you reveal a nonlegendary creature card with lesser mana value(?:, put it onto the battlefield, then put the rest on the bottom of your library in a random order|\. hit battlefield\. rest bottom random)$/,
  );
  const pod = then.match(
    /^search your library for an artifact card with mana value equal to 1 plus the sacrificed artifact's mana value, put it onto the battlefield tapped, then shuffle$/,
  );
  const result: Effect[] | null =
    dig !== null
      ? [
          lookFor(allOf(), {
            count: spent,
            mayPut: { filter: CREATURE, destination: { zone: 'battlefield' } },
          }),
        ]
      : flip !== null
        ? [
            {
              op: 'revealUntil',
              who: 'you',
              filter: allOf(CREATURE, not(ofSupertype('Legendary'))),
              lesserThan: spent,
              count: constant(1),
              hit: 'battlefield',
              rest: 'bottomRandom',
            },
          ]
        : pod !== null
          ? [
              {
                op: 'searchLibrary',
                filter: ofType('Artifact'),
                destinations: [{ zone: 'battlefield', tapped: true }],
                exactManaValue: { kind: 'plus', of: spent, n: 1 },
              },
              { op: 'shuffle' },
            ]
          : null;
  if (result === null) return null;
  return [
    ...first,
    {
      op: 'sacrificeOneThen',
      selector: allOf(...(m[2] === 'another' ? [OTHER] : []), noun, YOURS),
      optional: true,
      then: result,
    },
  ];
}

/** Counters on the card itself, and what follows once there are enough. */
function counterBodies(r: Reading): Result {
  if (
    r.body ===
    'double the number of +1/+1 counters on ~ if its power is 16 or less. otherwise, remove all but one +1/+1 counter from it, then you gain 1 life for each +1/+1 counter removed this way'
  )
    return [
      conditional(
        compare({ kind: 'powerOfSource' }, '<=', constant(16)),
        [{ op: 'doubleCountersTarget', target: 'source', counter: '+1/+1' }],
        [
          {
            op: 'lockXThen',
            x: { kind: 'minus', of: { kind: 'countersOnSelf', counter: '+1/+1' }, n: 1 },
            then: [
              { op: 'removeCounters', target: 'source', counter: '+1/+1', count: X },
              { op: 'gainLife', amount: X },
            ],
          },
        ],
      ),
    ];
  const oathsworn = r.body.match(
    /^put a \+1\/\+1 counter on (?:it|~)\. then if ((?:it|~) has exactly [a-z]+ \+1\/\+1 counters on it), (search your library for a card, put it into your hand, then shuffle)$/,
  );
  if (oathsworn !== null && r.heads.every(isSelf)) {
    const enough = sourceCounters(oathsworn[1] as string);
    const then = r.say(oathsworn[2] as string);
    return enough === null || then === null
      ? null
      : [
          { op: 'putCounters', target: 'source', counter: '+1/+1', count: constant(1) },
          conditional(enough, then),
        ];
  }
  const egg = r.body.match(
    /^(put a number of ([a-z]+) counters on (?:~|this creature) equal to the amount of mana spent to cast that spell)\. then if (?:~|this creature) (has [a-z]+ or more ([a-z]+) counters on it), remove them and transform (?:~|this creature)$/,
  );
  if (egg !== null && egg[2] === egg[4]) {
    const counter = egg[2] as string;
    const put = r.say((egg[1] as string).replace('this creature', '~'), { castSpellTrigger: true });
    const enough = sourceCounters(`~ ${egg[3] as string}`);
    return put === null || enough === null
      ? null
      : [
          ...put,
          conditional(enough, [
            {
              op: 'removeCounters',
              target: 'source',
              counter,
              count: { kind: 'countersOnSelf', counter },
            },
            { op: 'transformSelf' },
          ]),
        ];
  }
  const wedding = r.body.match(
    /^(put an? [a-z]+ counter on ~)\. if you attacked with ([a-z]+) or more creatures this turn, ([^.]+)\. otherwise, ([^.]+)\. then if (~ has [a-z]+ or more [a-z]+ counters on it), transform (?:it|~)$/,
  );
  if (wedding !== null) {
    const put = r.say(wedding[1] as string);
    const n = parseAmount(wedding[2] as string);
    const then = r.say(wedding[3] as string);
    const otherwise = r.say(wedding[4] as string);
    const enough = sourceCounters(wedding[5] as string);
    if (put === null || n === null || then === null || otherwise === null || enough === null)
      return null;
    return [
      ...put,
      conditional({ kind: 'youAttackedWithThisTurn', n }, then, otherwise),
      conditional(enough, [{ op: 'transformSelf' }]),
    ];
  }
  const grove = r.body.match(
    /^(put a \+1\/\+1 counter on target creature you control)\. then if that creature has toughness (\d+) or greater, transform (?:~|this enchantment)$/,
  );
  if (grove !== null) {
    const put = r.say(grove[1] as string);
    return put === null || r.targets.length !== 1
      ? null
      : [
          ...put,
          conditional(
            compare({ kind: 'toughnessOfTarget', target: 0 }, '>=', constant(Number(grove[2]))),
            [{ op: 'transformSelf' }],
          ),
        ];
  }
  const giant = r.body.match(
    /^choose a kind of counter at random that (?:~|this creature) doesn't have on it from among ([^.]+)\. put a counter of that kind on (?:~|this creature)$/,
  );
  if (giant !== null) {
    const kinds = (giant[1] as string).split(/, and |, /);
    return kinds.every((kind) => /^(?:[a-z]+(?: strike)?|\+1\/\+1)$/.test(kind))
      ? [{ op: 'putRandomMissingCounter', counters: kinds }]
      : null;
  }
  return null;
}

/** Cards coming back from a graveyard, and what they are once they do. */
function graveyardBodies(r: Reading): Result {
  const samwise = r.body.match(
    /^choose up to one target permanent card in your graveyard that was put there from the battlefield this turn\. return it to your hand\. then (the ring tempts you)$/,
  );
  if (samwise !== null) {
    const read = joined(
      r.say('return up to one target permanent card from your graveyard to your hand'),
      r.say(samwise[1] as string),
    );
    return read !== null &&
      narrowOnlyTarget(r, { kind: 'putIntoGraveyardThisTurn', from: 'battlefield' })
      ? read
      : null;
  }
  if (
    r.body ===
    "exile target creature card from an opponent's graveyard that was put there from the battlefield this turn, then create x treasure tokens, where x is the exiled card's power"
  ) {
    const exiled = r.say("exile target card from an opponent's graveyard");
    const made = r.say('create two treasure tokens');
    const [token, ...more] = made ?? [];
    const [target] = r.targets;
    if (exiled === null || token?.op !== 'createToken' || more.length > 0 || target === undefined)
      return null;
    target.filter = allOf(CREATURE, { kind: 'putIntoGraveyardThisTurn', from: 'battlefield' });
    return [
      {
        op: 'lockXThen',
        x: { kind: 'powerOfTarget', target: 0 },
        then: [...exiled, { ...token, count: X }],
      },
    ];
  }
  const hand = 'return target creature card from your graveyard to your hand';
  const golbez = r.body.match(
    /^return target creature card from your graveyard to your hand\. then if (you control [a-z]+ or more [a-z]+), each opponent loses life equal to that card's power$/,
  );
  if (golbez !== null) {
    const back = r.say(hand);
    const enough = r.condition(golbez[1] as string);
    return back === null || enough === null
      ? null
      : [
          {
            op: 'lockXThen',
            x: { kind: 'powerOfTarget', target: 0 },
            then: [...back, conditional(enough, [{ op: 'eachOpponentLosesLife', amount: X }])],
          },
        ];
  }
  const aerith = r.body.match(
    /^return target creature card from your graveyard to your hand[.;] if (you gained \d+ or more life this turn), (?:instead )?return that card to the battlefield(?: instead)?$/,
  );
  if (aerith !== null) {
    const back = r.say(hand);
    const enough = r.condition(aerith[1] as string);
    return back === null || enough === null
      ? null
      : [conditional(enough, [{ op: 'graveyardToBattlefield', target: 0 }], back)];
  }
  if (
    r.body ===
    'put a number of +1/+1 counters on up to one other target creature you control equal to the amount of life you gained this turn. return up to one target creature card with mana value less than or equal to the amount of life you lost this turn from your graveyard to the battlefield'
  ) {
    r.allocCount('creature', { min: 0, max: 1 }, 'you', OTHER);
    const back = r.say(
      'return up to one target creature card from your graveyard to the battlefield',
    );
    const card = r.targets[1];
    if (back === null || card === undefined) return null;
    card.manaValueAtMost = { kind: 'mostLifeLostThisTurn', who: 'you' };
    return [
      {
        op: 'putCountersEachChosen',
        targetSlot: 0,
        counter: '+1/+1',
        count: { kind: 'lifeGainedThisTurn' },
      },
      ...back,
    ];
  }
  const brass = r.body.match(
    /^you may return target ([a-z]+) creature card from your graveyard to the battlefield with a finality counter on it\. it has base power and toughness (\d+)\/(\d+)\. it gains haste until end of turn$/,
  );
  if (brass !== null) {
    const kind = parseSubject(`${brass[1] as string}s`, r.card);
    if (kind === null) return null;
    const target = r.alloc('cardInGraveyard', allOf(CREATURE, kind));
    return {
      optional: true,
      effects: [
        {
          op: 'graveyardToBattlefield',
          target,
          withCounter: 'finality',
          becomes: [
            {
              op: {
                layer: 7,
                sublayer: 'b',
                power: constant(Number(brass[2])),
                toughness: constant(Number(brass[3])),
              },
            },
          ],
        },
        { op: 'grantKeywordUntilEot', target, keyword: 'haste' },
      ],
    };
  }
  if (
    r.body ===
    "return up to one target artifact, creature, or non-aura enchantment card with mana value 3 or less from your graveyard to the battlefield with a finality counter on it. it's a 1/1 spirit creature with flying in addition to its other types"
  ) {
    const back = r.say(
      'return up to one target creature card from your graveyard to the battlefield',
    );
    const [only, ...more] = back ?? [];
    const [target] = r.targets;
    if (more.length > 0 || target === undefined) return null;
    if (only?.op !== 'graveyardToBattlefield' && only?.op !== 'reanimateEachChosen') return null;
    target.filter = allOf(
      anyOf(ofType('Artifact'), CREATURE, allOf(ofType('Enchantment'), not(ofSubtype('Aura')))),
      { kind: 'manaValueAtMost', n: 3 },
    );
    const becomes = [
      { op: { layer: 4 as const, addTypes: ['Creature'], addSubtypes: ['Spirit'] } },
      { op: { layer: 6 as const, addKeyword: 'flying' as const } },
      {
        op: {
          layer: 7 as const,
          sublayer: 'b' as const,
          power: constant(1),
          toughness: constant(1),
        },
      },
    ];
    return only.op === 'graveyardToBattlefield'
      ? [{ ...only, withCounter: 'finality', becomes }]
      : [{ ...only, counter: 'finality', becomes }];
  }
  if (
    /^return target creature card from your graveyard to the battlefield tapped and attacking\. it gains "when you don't control a legendary vampire, exile (?:~|this creature)\.?"$/.test(
      r.body,
    )
  ) {
    const target = r.alloc('cardInGraveyard', CREATURE);
    const bound: Ability = {
      kind: 'triggered',
      trigger: {
        when: 'stateIs',
        state: {
          kind: 'countPermanents',
          selector: allOf(ofSupertype('Legendary'), ofSubtype('Vampire')),
          scope: 'you',
          cmp: '<=',
          n: 0,
        },
      },
      optional: false,
      targets: [],
      effects: [{ op: 'exile', target: 'source' }],
      description: "When you don't control a legendary Vampire, exile this creature.",
    };
    return [
      {
        op: 'graveyardToBattlefield',
        target,
        tapped: true,
        attacking: true,
        becomes: [{ op: { layer: 6, addTrigger: bound } }],
      },
    ];
  }
  const drana = r.body.match(
    /^that player chooses a nonlegendary creature card in your graveyard\. you return that card to the battlefield with an additional \+1\/\+1 counter on it\. the creature is a ([a-z]+) in addition to its other types$/,
  );
  if (drana !== null) {
    const kind = parseSubject(`${drana[1] as string}s`, r.card);
    return kind?.kind !== 'subtype'
      ? null
      : [
          {
            op: 'eventPlayerChoosesReturn',
            filter: allOf(CREATURE, not(ofSupertype('Legendary'))),
            counter: '+1/+1',
            becomes: [{ op: { layer: 4, addSubtypes: [kind.value] } }],
          },
        ];
  }
  const samurai = r.body.match(
    /^return that card to the battlefield under your control if it's an? ([a-z]+) card$/,
  );
  if (samurai !== null && r.heads.every((head) => head.when === 'dies' && watchesOne(head))) {
    const kind = parseSubject(`${samurai[1] as string}s`, r.card);
    return kind === null
      ? null
      : [{ op: 'returnDiedTriggerObject', returnUnder: 'sourceController', onlyIf: kind }];
  }
  const leaves = r.heads.every(
    (head) =>
      watchesOne(head) &&
      (head.when === 'dies' ||
        (head.when === 'leavesBattlefield' &&
          head.leavesTo?.length === 1 &&
          head.leavesTo[0] === 'graveyard')),
  );
  if (!leaves) return null;
  if (
    r.body === "you may return that card to its owner's hand at the beginning of the next end step"
  )
    return [
      {
        op: 'returnDiedTriggerObjectAtNextEndStep',
        returnUnder: 'owner',
        toHand: true,
        optional: true,
      },
    ];
  const pia = r.body.match(
    /^return that card to your hand unless target opponent has (?:~|this enchantment) deal (\d+) damage to them$/,
  );
  if (pia !== null)
    return [
      {
        op: 'takesDamageOr',
        target: r.alloc('player', undefined, 'opponent'),
        amount: constant(Number(pia[1])),
        otherwise: [{ op: 'returnDiedTriggerObject', returnUnder: 'owner', toHand: true }],
      },
    ];
  return null;
}

function narrowOnlyTarget(r: Reading, extra: Selector): boolean {
  const [target, ...more] = r.targets;
  if (target === undefined || more.length > 0) return false;
  target.filter = target.filter === undefined ? extra : allOf(target.filter, extra);
  return true;
}

/** Leaving and coming back, dice, coins and other players' answers. */
function otherBodies(r: Reading): Result {
  if (
    /^exile (?:~|it)\. return it to the battlefield under its owner's control at the beginning of the next end step$/.test(
      r.body,
    )
  )
    return [{ op: 'exileTargetReturnAtNextEndStep', target: 'source', returnUnder: 'owner' }];
  if (
    /^you may exile (?:~|this creature)\. if you do, return it to the battlefield under its owner's control at the beginning of your next upkeep\. it gains haste$/.test(
      r.body,
    )
  )
    return {
      optional: true,
      effects: [
        {
          op: 'exileTargetReturnAtNextEndStep',
          target: 'source',
          returnUnder: 'owner',
          atYourUpkeep: true,
          becomes: [{ op: { layer: 6, addKeyword: 'haste' } }],
        },
      ],
    };
  if (
    r.body ===
      'roll a six-sided die. that creature gets +x/+0 until end of turn, where x is the result. then if it has the greatest power or is tied for greatest power among creatures on the battlefield, draw a card' &&
    r.heads.every(watchesOne)
  )
    return [
      { op: 'rollDie', sides: 6 },
      {
        op: 'pumpUntilEot',
        target: 'triggerObject',
        power: { kind: 'dieRolled' },
        toughness: 0,
      },
      conditional(
        compare({ kind: 'powerOfTriggerObject' }, '>=', {
          kind: 'greatestPowerAmong',
          selector: CREATURE,
          scope: 'all',
        }),
        [{ op: 'draw', count: constant(1) }],
      ),
    ];
  const vortex = r.body.match(
    /^flip a coin for each opponent you have\. for each flip you win, (draw a card)\. for each flip you lose, (?:~|this creature) deals (\d+) damage to that player$/,
  );
  if (vortex !== null) {
    const onWin = r.say(vortex[1] as string);
    return onWin === null
      ? null
      : [
          {
            op: 'flipCoinEachOpponent',
            onWin,
            onLose: [
              { op: 'dealDamage', target: 'eventPlayer', amount: constant(Number(vortex[2])) },
            ],
          },
        ];
  }
  const mine = r.body.match(
    /^create a colorless artifact token named ([a-z ]+) with "([^"]+)"\.? then flip a coin\. (?:if you lose the flip,|on a lose) ~ deals (\d+) damage to itself$/,
  );
  if (mine !== null) {
    const abilities = readTokenAbility((mine[2] as string).replace(/~/g, 'this token'), r.card);
    if (abilities === null) return null;
    const name = (mine[1] as string).replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    const spec: TokenSpec = { ...artifactToken({ name, subtypes: [] }), ...abilities };
    return [
      { op: 'createToken', spec, count: constant(1) },
      {
        op: 'flipCoin',
        onWin: [],
        onLose: [{ op: 'dealDamage', target: 'source', amount: constant(Number(mine[3])) }],
      },
    ];
  }
  if (
    /^destroy target permanent unless its controller has ~ deal damage to them equal to (?:his|its|her) power$/.test(
      r.body,
    )
  ) {
    const target = r.alloc('permanent');
    return [
      {
        op: 'takesDamageOr',
        target: { controllerOf: target },
        amount: { kind: 'powerOfSource' },
        otherwise: [{ op: 'destroy', target }],
      },
    ];
  }
  if (
    r.body ===
    'for each opponent, choose a nonland permanent that player controls. destroy one of them chosen at random'
  )
    return [{ op: 'destroyRandomOfChosen', filter: NONLAND }];
  const kraken = r.body.match(
    /^any opponent may tap an untapped creature they control\. if they do, tap (?:~|this creature) and (create .+)$/,
  );
  if (kraken !== null) {
    const made = r.say(kraken[1] as string);
    return made === null
      ? null
      : [{ op: 'opponentsMayTapThen', then: [{ op: 'tapTarget', target: 'source' }, ...made] }];
  }
  if (r.body === 'you and that player each draw that many cards')
    return r.heads.every((head) => head.when === 'dealsCombatDamageToPlayer')
      ? [
          { op: 'draw', count: { kind: 'damageDealt' } },
          { op: 'drawTarget', target: 'eventPlayer', count: { kind: 'damageDealt' } },
        ]
      : null;
  if (r.body === 'draw cards equal to the difference') {
    const short = r.line.match(/, if you have fewer than ([a-z]+) cards in hand, draw cards /);
    const n = short === null ? null : parseAmount(short[1] as string);
    return n === null
      ? null
      : [
          {
            op: 'draw',
            count: {
              kind: 'sum',
              how: 'difference',
              of: constant(n),
              addend: { kind: 'countCardsInZone', zone: 'hand', selector: allOf(), owner: 'you' },
            },
          },
        ];
  }
  if (
    r.body ===
    'you gain that much life and distribute that many +1/+1 counters among any number of creatures you control'
  )
    return /, if one or more creatures died this turn, /.test(r.line)
      ? [
          { op: 'gainLife', amount: { kind: 'creaturesDiedThisTurn' } },
          {
            op: 'distributeCounters',
            counter: '+1/+1',
            total: { kind: 'creaturesDiedThisTurn' },
            selector: CREATURE,
          },
        ]
      : null;
  if (
    /^prevent all combat damage that other creatures would deal this turn$/.test(r.body) &&
    r.heads.every(isSelf)
  )
    return [{ op: 'preventCombatDamageAll', exceptSource: true }];
  const swarm = r.body.match(
    /^(create a tapped token that's a copy of (?:~|this creature)) if ([a-z]+) or more land cards are in your graveyard\. otherwise, (create .+)$/,
  );
  if (swarm !== null) {
    const copy = r.say(swarm[1] as string);
    const n = parseAmount(swarm[2] as string);
    const otherwise = r.say(swarm[3] as string);
    if (copy === null || n === null || otherwise === null) return null;
    const lands: Value = {
      kind: 'countCardsInZone',
      zone: 'graveyard',
      selector: ofType('Land'),
      owner: 'you',
    };
    return [conditional(compare(lands, '>=', constant(n)), copy, otherwise)];
  }
  const beorn = r.body.match(
    /^(put a [a-z]+ counter on up to one target creature you control)\. it becomes a ([a-z]+) in addition to its other types\. then if ([^,]+), ([^.]+)$/,
  );
  if (beorn !== null) {
    const put = r.say(beorn[1] as string);
    const kind = parseSubject(`${beorn[2] as string}s`, r.card);
    const enough = r.condition(beorn[3] as string);
    const then = r.say(beorn[4] as string);
    const [first] = put ?? [];
    if (put === null || kind?.kind !== 'subtype' || enough === null || then === null) return null;
    if (first?.op !== 'putCounters' && first?.op !== 'putCountersEachChosen') return null;
    return [
      ...put,
      {
        op: 'changeCharacteristics',
        ...(first.op === 'putCounters'
          ? { target: first.target }
          : { targetSlot: first.targetSlot }),
        changes: [{ op: { layer: 4, addSubtypes: [kind.value] } }],
        duration: 'permanent',
      },
      conditional(enough, then),
    ];
  }
  const puppets = r.body.match(
    /^you may have it become a red dragon with base power and toughness (\d+)\/(\d+) in addition to its other colors and types until end of turn$/,
  );
  if (puppets !== null && r.heads.every(watchesOne))
    return {
      optional: true,
      effects: [
        {
          op: 'changeCharacteristics',
          target: 'triggerObject',
          changes: [
            { op: { layer: 4, addSubtypes: ['Dragon'] } },
            { op: { layer: 5, setColors: ['R'], add: true } },
            {
              op: {
                layer: 7,
                sublayer: 'b',
                power: constant(Number(puppets[1])),
                toughness: constant(Number(puppets[2])),
              },
            },
          ],
        },
      ],
    };
  if (
    /^(?:~|it|this creature) deals x damage to any target, where x is the greatest number of creatures you control that have a creature type in common$/.test(
      r.body,
    )
  )
    return [
      {
        op: 'dealDamage',
        target: r.alloc('anyTarget'),
        amount: { kind: 'mostSharingCreatureType' },
      },
    ];
  if (
    r.body === "you may gain 1 life for each of that spell's colors" &&
    r.heads.every((head) => head.when === 'castsSpell')
  )
    return {
      optional: true,
      effects: [{ op: 'gainLife', amount: { kind: 'spellColorCount' } }],
    };
  if (
    r.body === 'put a +1/+1 counter on that hero for each creature blocking it' &&
    r.heads.every((head) => head.when === 'becomesBlocked' && watchesOne(head))
  )
    return [
      {
        op: 'putCounters',
        target: 'triggerObject',
        counter: '+1/+1',
        count: { kind: 'blockersOfTriggerObject' },
      },
    ];
  return null;
}

/** Groups of attackers "attacking your opponents" (Roar of Resistance) or modified ones. */
function attackerBodies(r: Reading): Result {
  const swap = (effects: Effect[] | null, to: Selector): Effect[] | null => {
    const attacking = JSON.stringify({ kind: 'combatRole', role: 'attacking' });
    const text = JSON.stringify(effects);
    return effects === null || text.split(attacking).length !== 2
      ? null
      : (JSON.parse(text.replace(attacking, JSON.stringify(to))) as Effect[]);
  };
  const machine = r.body.match(/^attacking modified creatures you control (gain .+)$/);
  if (machine !== null)
    return swap(
      r.say(`attacking creatures you control ${machine[1] as string}`),
      allOf({ kind: 'combatRole', role: 'attacking' }, { kind: 'isModified' }),
    );
  const roar = r.body.match(
    /^you may pay ((?:\{[^}]+\})+)\. if you do, creatures attacking your opponents and\/or planeswalkers they control (get [+-]\d\/[+-]\d until end of turn)$/,
  );
  if (roar === null) return null;
  const { cost, unsupportedSymbols } = parseManaCost((roar[1] as string).toUpperCase() as never);
  if (cost === null || unsupportedSymbols.length > 0 || (cost.x ?? 0) > 0) return null;
  const pump = swap(r.say(`attacking creatures ${roar[2] as string}`), {
    kind: 'attackingOpponent',
  });
  return pump === null ? null : [conditional({ kind: 'mayPayMana', cost }, pump)];
}

const BODIES: readonly ((r: Reading) => Result)[] = [
  giveUp,
  manaBodies,
  libraryBodies,
  sacrificeBodies,
  counterBodies,
  graveyardBodies,
  otherBodies,
  attackerBodies,
];
